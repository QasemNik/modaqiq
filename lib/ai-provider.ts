import { GoogleGenAI, Schema, ThinkingLevel } from '@google/genai';
import {
  AiProviderType,
  ClassifiedAiError,
  OcrEngineId,
  OcrEnginesStatusPayload,
  OcrEngineStatusItem,
  PreferredAiProvider,
  ProviderEndpointStatus,
  ReasoningDepth,
  ServerAiStatus,
  TashkeelEngineId,
  TashkeelEngineStatus,
  TashkeelLevel,
} from './types';
import { maskProtectedQuotesForTashkeel } from './tashkeel-utils';

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const DEFAULT_OLLAMA_GEC_MODEL = 'qwen2.5';
const DEFAULT_OLLAMA_TASHKEEL_MODEL = 'qwen-ar-gec';

/** Explicit timeouts (ms) separating quick connection checks from full document processing */
export const CONNECTION_TEST_TIMEOUT_MS = 15_000;
export const PROCESSING_TIMEOUT_MS = 45_000;
export const OCR_TIMEOUT_MS = 50_000;

export const QWEN_AR_GEC_SYSTEM_PROMPT =
  'صحّح الأخطاء النحوية والصرفية والإملائية فقط إن وُجدت. لا تُغيّر أي كلمة أو اسم أو رقم أو بنية جملة إلا لتصحيح خطأ لغوي واضح. إذا لم يكن هناك خطأ، أعد إنتاج النص كما هو تماماً دون شروحات أو مقدمات أو تكرار.';

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  '100.100.100.200',
  '0.0.0.0',
  '::',
  '0:0:0:0:0:0:0:0',
]);

/**
 * Blocks cloud metadata endpoints and link-local / ULA IPv6 or IPv4-mapped IPv6 bypasses
 * while intentionally keeping localhost, 127.0.0.1, and ::1 permitted for offline Ollama / Python OCR.
 */
export function isBlockedMetadataHost(rawHostname: string): boolean {
  const host = rawHostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (!host) return true;
  if (BLOCKED_METADATA_HOSTS.has(host)) return true;
  // IPv4 link-local 169.254.0.0/16 (AWS/GCP/Azure metadata subnet)
  if (host.startsWith('169.254.')) return true;
  // IPv6 link-local fe80::/10 (fe80..febf)
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true;
  // IPv6 unique local addresses fc00::/7 (fc00..fdff)
  if (/^f[cd][0-9a-f]{2}:/.test(host)) return true;
  // IPv4-mapped IPv6 forms (e.g. ::ffff:169.254.169.254, ::ffff:a9fe:a9fe, ::ffff:100.100.100.200, ::ffff:6464:64c8)
  if (host.startsWith('::ffff:') || host.startsWith('0:0:0:0:0:ffff:')) {
    const mapped = host.replace(/^(?:::ffff:|0:0:0:0:0:ffff:)/, '');
    if (
      BLOCKED_METADATA_HOSTS.has(mapped) ||
      mapped.startsWith('169.254.') ||
      mapped.startsWith('a9fe:') ||
      mapped === '6464:64c8' ||
      mapped === '0:0'
    ) {
      return true;
    }
  }
  return false;
}

interface ResolvedProviderConfig {
  provider: AiProviderType;
  model: string;
  baseUrl: string;
  apiKey: string;
  configured: boolean;
  isLocal: boolean;
  host: string;
  label: string;
}

function getDefaultServerProvider(): AiProviderType {
  const rawProvider = (process.env.AI_PROVIDER ?? '').trim().toLowerCase();
  if (
    rawProvider === 'ollama_gec' ||
    rawProvider === 'ollama' ||
    rawProvider === 'qwen2.5' ||
    rawProvider === 'qwen-ar-gec'
  ) {
    return 'ollama_gec';
  }
  // Free-only default: Google Gemini free tier (or local Ollama Qwen 2.5 when configured above)
  return 'gemini';
}

function sanitizeEndpointHost(urlStr: string): {
  host: string;
  isLocal: boolean;
  validHttpUrl: boolean;
} {
  if (!urlStr) return { host: 'غير مضبوط', isLocal: false, validHttpUrl: false };
  try {
    const parsed = new URL(urlStr);
    const validHttpUrl = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const isLocal =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname.startsWith('192.168.') ||
      hostname.startsWith('10.');
    return {
      host: parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname,
      isLocal,
      validHttpUrl,
    };
  } catch {
    return { host: 'عنوان غير صالح', isLocal: false, validHttpUrl: false };
  }
}


function normalizeGeminiModelName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^models\//, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-');
  if (!cleaned) return '';
  if (
    cleaned === 'gemini-flash' ||
    cleaned === 'gemini-4-flash' ||
    cleaned === 'gemini-hydrogen' ||
    cleaned === 'gemini-4-hydrogen'
  ) {
    return 'gemini-4-hydrogen';
  }
  if (cleaned === 'gemini-lite' || cleaned === 'flash-lite') {
    return 'gemini-3.1-flash-lite';
  }
  // Automatically upgrade deprecated/retired Gemini 1.x / 2.x model names to active gemini-4-hydrogen
  if (
    cleaned === 'gemini-pro' ||
    cleaned.startsWith('gemini-1.') ||
    cleaned.startsWith('gemini-2.')
  ) {
    return DEFAULT_GEMINI_MODEL;
  }
  // Reject non-Gemini or invalid characters
  if (!/^gemini-[a-z0-9.-]+$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function resolveGeminiConfig(): ResolvedProviderConfig {
  const explicitGeminiModel = normalizeGeminiModelName(
    process.env.GEMINI_MODEL ?? ''
  );
  const model = explicitGeminiModel || DEFAULT_GEMINI_MODEL;
  const apiKey = (
    process.env.GEMINI_API_KEY ??
    process.env.GOOGLE_API_KEY ??
    process.env.API_KEY ??
    ''
  ).trim();

  return {
    provider: 'gemini',
    model,
    baseUrl: 'https://generativelanguage.googleapis.com',
    apiKey,
    configured: Boolean(apiKey),
    isLocal: false,
    host: 'generativelanguage.googleapis.com',
    label: 'Google Gemini API (مباشر)',
  };
}

function resolveOllamaGecConfig(): ResolvedProviderConfig {
  const ollama = resolveOllamaRootUrl();
  const model = (process.env.OLLAMA_GEC_MODEL ?? '').trim() || DEFAULT_OLLAMA_GEC_MODEL;
  return {
    provider: 'ollama_gec',
    model,
    baseUrl: ollama.v1Url,
    apiKey: '',
    configured: ollama.valid && Boolean(model),
    isLocal: true,
    host: ollama.host,
    label: 'Qwen 2.5 محلي عبر Ollama (مجاني 100%)',
  };
}

function toPublicStatus(cfg: ResolvedProviderConfig): ProviderEndpointStatus {
  return {
    provider: cfg.provider,
    label: cfg.label,
    model: cfg.model,
    endpointHost: cfg.host,
    configured: cfg.configured,
    isLocalEndpoint: cfg.isLocal,
  };
}

function getGeminiClient(apiKey: string): GoogleGenAI {
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY غير مضبوط في متغيرات بيئة الخادم (.env).');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function sanitizePreferredProvider(raw: unknown): PreferredAiProvider {
  if (raw === 'gemini' || raw === 'ollama_gec' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

function resolveEffectiveProviderType(
  preferredProvider: PreferredAiProvider,
  geminiCfg: ResolvedProviderConfig,
  ollamaGecCfg: ResolvedProviderConfig
): AiProviderType {
  if (preferredProvider === 'gemini' || preferredProvider === 'ollama_gec') {
    return preferredProvider;
  }
  const defaultType = getDefaultServerProvider();
  const byType: Record<AiProviderType, ResolvedProviderConfig> = {
    gemini: geminiCfg,
    ollama_gec: ollamaGecCfg,
  };

  if (byType[defaultType].configured) {
    return defaultType;
  }
  if (geminiCfg.configured) return 'gemini';
  if (ollamaGecCfg.configured) return 'ollama_gec';
  return defaultType;
}

function resolveProviderExecutionOrder(
  preferredProvider: PreferredAiProvider,
  enableFallback: boolean
): ResolvedProviderConfig[] {
  const geminiCfg = resolveGeminiConfig();
  const ollamaGecCfg = resolveOllamaGecConfig();

  const byType: Record<AiProviderType, ResolvedProviderConfig> = {
    gemini: geminiCfg,
    ollama_gec: ollamaGecCfg,
  };

  const primaryType = resolveEffectiveProviderType(
    preferredProvider,
    geminiCfg,
    ollamaGecCfg
  );

  const primary = byType[primaryType];
  if (!enableFallback) {
    return [primary];
  }

  const fallbackOrder: ResolvedProviderConfig[] = [primary];
  const candidates: AiProviderType[] = ['gemini', 'ollama_gec'];
  for (const type of candidates) {
    if (type !== primaryType && byType[type].configured) {
      fallbackOrder.push(byType[type]);
    }
  }
  return fallbackOrder;
}

/**
 * Returns non-secret server AI configuration metadata for free providers, safe for UI inspection.
 */
export function getServerAiConfigStatus(
  preferredProvider: PreferredAiProvider = 'auto'
): ServerAiStatus {
  const defaultProvider = getDefaultServerProvider();
  const geminiCfg = resolveGeminiConfig();
  const ollamaGecCfg = resolveOllamaGecConfig();

  const byType: Record<AiProviderType, ResolvedProviderConfig> = {
    gemini: geminiCfg,
    ollama_gec: ollamaGecCfg,
  };

  const activeType = resolveEffectiveProviderType(
    preferredProvider,
    geminiCfg,
    ollamaGecCfg
  );
  const activeCfg = byType[activeType];

  return {
    defaultProvider,
    provider: activeCfg.provider,
    providerLabel: activeCfg.label,
    model: activeCfg.model,
    endpointHost: activeCfg.host,
    configured: activeCfg.configured,
    isLocalEndpoint: activeCfg.isLocal,
    providers: {
      gemini: toPublicStatus(geminiCfg),
      ollama_gec: toPublicStatus(ollamaGecCfg),
    },
  };
}

/**
 * Async variant that also probes local Ollama (/api/tags) to verify live Qwen-Ar-GEC availability.
 */
export async function getServerAiConfigStatusAsync(
  preferredProvider: PreferredAiProvider = 'auto'
): Promise<ServerAiStatus> {
  const base = getServerAiConfigStatus(preferredProvider);
  const ollamaRoot = resolveOllamaRootUrl();
  const targetModel =
    (process.env.OLLAMA_GEC_MODEL ?? '').trim() || DEFAULT_OLLAMA_GEC_MODEL;

  const probe = ollamaRoot.valid
    ? await probeLocalOllamaModels(ollamaRoot.rootUrl)
    : { reachable: false, models: [] };

  const match = matchInstalledOllamaModel(probe.models, targetModel, [
    'qwen2.5',
    'qwen3',
    'qwen-ar-gec',
    'qwen',
  ]);

  const enrichedOllama: ProviderEndpointStatus = {
    ...base.providers.ollama_gec,
    model: match.matchedModel,
    configured: probe.reachable && match.installed,
    ollamaReachable: probe.reachable,
    modelInstalled: match.installed,
    installedModels: probe.models.slice(0, 12),
  };

  const providers = {
    ...base.providers,
    ollama_gec: enrichedOllama,
  };

  const activeProvider = base.provider;
  const activeMeta = providers[activeProvider];

  return {
    ...base,
    model: activeMeta.model,
    configured: activeMeta.configured,
    providers,
  };
}

/**
 * Redacts potential secrets/API keys and normalizes raw provider errors for safe UI diagnostics.
 */
export function sanitizeErrorDetail(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/([?&](?:key|api_key|token)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
}

/**
 * Extracts an HTTP status code from Error objects, @google/genai ApiError payloads, or "HTTP XXX:" strings.
 */
function extractHttpStatusCode(error: unknown, rawMessage: string): number | null {
  if (error && typeof error === 'object') {
    const rec = error as { status?: unknown; statusCode?: unknown; code?: unknown };
    const candidate = rec.status ?? rec.statusCode ?? rec.code;
    if (typeof candidate === 'number' && candidate >= 400 && candidate <= 599) {
      return candidate;
    }
  }
  const httpMatch = rawMessage.match(/\bHTTP\s+(\d{3})\b/i);
  if (httpMatch) {
    return Number(httpMatch[1]);
  }
  const jsonCodeMatch = rawMessage.match(/"(?:code|status)"\s*:\s*(\d{3})\b/);
  if (jsonCodeMatch) {
    return Number(jsonCodeMatch[1]);
  }
  const bareStatusMatch = rawMessage.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
  if (bareStatusMatch) {
    return Number(bareStatusMatch[1]);
  }
  return null;
}

/**
 * Granular classification for HTTP 400, 401, 403, 404, 429, 502, 503, 504, timeout, network,
 * configuration, and format errors with intelligible Arabic explanations and safe server details.
 */
export function classifyAiProviderError(
  error: unknown,
  context: { model?: string; host?: string } = {}
): ClassifiedAiError {
  const rawMessage =
    error instanceof Error ? error.message : String(error ?? 'خطأ غير معروف');
  const lower = rawMessage.toLowerCase();
  const safeDetail = sanitizeErrorDetail(rawMessage);
  const modelLabel = context.model ? ` «${context.model}»` : '';
  const hostLabel = context.host ? ` (${context.host})` : '';

  if (error instanceof ModelResponseFormatError) {
    return {
      code: 'FORMAT_ERROR',
      httpStatus: 502,
      retryable: false,
      title: 'استجابة غير مكتملة من النموذج',
      message: 'أعاد النموذج استجابة فارغة أو خارج الصيغة البنيوية المطلوبة.',
      hint: 'أعد المحاولة أو قلّل حجم الفقرات أو اختر نموذجاً يدعم الإخراج المنظّم.',
      details: safeDetail,
    };
  }

  // Configuration / local service missing errors
  if (
    rawMessage.includes('GEMINI_API_KEY غير مضبوط') ||
    rawMessage.includes('غير مثبّت في Ollama') ||
    rawMessage.includes('غير مثبّت حالياً في Ollama') ||
    rawMessage.includes('غير مثبّت عليها حالياً') ||
    rawMessage.includes('غير صالح في إعدادات الخادم')
  ) {
    return {
      code: 'NOT_CONFIGURED',
      httpStatus: 503,
      retryable: false,
      title: 'إعدادات المحرّك غير مكتملة',
      message: rawMessage,
      hint: 'راجع إعدادات ملف .env.local أو تثبيت النموذج في صفحة «إعدادات المحرّك».',
      details: safeDetail,
    };
  }

  // Explicit request timeout (AbortError / TimeoutError / ETIMEDOUT / REQUEST_TIMEOUT)
  const errName = error instanceof Error ? error.name : '';
  if (
    errName === 'AbortError' ||
    errName === 'TimeoutError' ||
    (error instanceof DOMException &&
      (error.name === 'AbortError' || error.name === 'TimeoutError')) ||
    lower.includes('request_timeout') ||
    lower.includes('etimedout') ||
    lower.includes('timed out') ||
    rawMessage.includes('انتهت مهلة انتظار')
  ) {
    return {
      code: 'TIMEOUT',
      httpStatus: 504,
      retryable: true,
      title: 'انتهاء مهلة الانتظار (Timeout)',
      message: `انتهت المهلة الزمنية المحدّدة لانتظار ردّ المحرّك${modelLabel}${hostLabel} دون اكتمال الاستجابة.`,
      hint: 'قد يكون الخادم مشغولاً أو الاتصال بطيئاً؛ أعد المحاولة بعد قليل أو اختر وضع «سريع ومتوازن».',
      details: safeDetail,
    };
  }

  const statusCode = extractHttpStatusCode(error, rawMessage);

  // 401 Unauthorized — invalid/missing API key (distinct from 403 permission/region!)
  if (
    statusCode === 401 ||
    rawMessage.includes('UNAUTHENTICATED') ||
    rawMessage.includes('API_KEY_INVALID') ||
    lower.includes('invalid api key') ||
    lower.includes('api key not valid') ||
    lower.includes('incorrect api key')
  ) {
    return {
      code: 'HTTP_401',
      httpStatus: 401,
      retryable: false,
      title: 'خطأ في مفتاح API (401 Unauthorized)',
      message:
        'مفتاح API المضبوط على الخادم غير صالح أو منتهي الصلاحية أو يحتوي على مسافات زائدة.',
      hint: 'تحقّق من صحة GEMINI_API_KEY في ملف .env.local على الخادم ثم أعد تشغيل الخادم.',
      details: safeDetail,
    };
  }

  // 403 Forbidden — permission, quota-project, billing restriction, or geo-block
  if (
    statusCode === 403 ||
    rawMessage.includes('PERMISSION_DENIED') ||
    lower.includes('forbidden') ||
    lower.includes('location is not supported') ||
    lower.includes('user location')
  ) {
    return {
      code: 'HTTP_403',
      httpStatus: 403,
      retryable: false,
      title: 'رفض الوصول أو الصلاحية (403 Forbidden)',
      message:
        'تم رفض الوصول إلى الخدمة رغم وجود المفتاح — غالباً بسبب قيود الصلاحيات أو تقييد المنطقة الجغرافية (IP) أو عدم تفعيل الواجهة.',
      hint: 'تحقّق من صلاحيات المفتاح وتوفر الخدمة في شبكتك، أو استخدم محرّك Qwen 2.5 المحلي عبر Ollama.',
      details: safeDetail,
    };
  }

  // 404 Not Found — wrong model name or endpoint path
  if (
    statusCode === 404 ||
    rawMessage.includes('NOT_FOUND') ||
    lower.includes('model not found') ||
    lower.includes('does not exist')
  ) {
    return {
      code: 'HTTP_404',
      httpStatus: 404,
      retryable: false,
      title: 'النموذج أو المسار غير موجود (404 Not Found)',
      message: `النموذج${modelLabel} أو مسار الاستدعاء غير موجود لدى المزوّد${hostLabel}.`,
      hint: 'راجع اسم النموذج في GEMINI_MODEL أو OLLAMA_GEC_MODEL وتأكّد من تثبيته أو دعمه حالياً.',
      details: safeDetail,
    };
  }

  // 429 Too Many Requests — free-tier rate limit / quota exhausted
  if (
    statusCode === 429 ||
    rawMessage.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('quota exceeded')
  ) {
    return {
      code: 'HTTP_429',
      httpStatus: 429,
      retryable: true,
      title: 'تجاوز حدّ الطلبات المؤقت (429 Rate Limit)',
      message:
        'تم تجاوز الحدّ المجاني المسموح به للطلبات في الدقيقة أو اليوم لدى المزوّد.',
      hint: 'انتظر 15–30 ثانية ثم أعد المحاولة، أو فعّل «التصفية الذكية» أو استخدم Qwen 2.5 المحلي بلا حدود.',
      details: safeDetail,
    };
  }

  // 400 Bad Request — invalid parameters / unsupported mode / oversized payload
  if (
    statusCode === 400 ||
    rawMessage.includes('INVALID_ARGUMENT') ||
    lower.includes('bad request')
  ) {
    return {
      code: 'HTTP_400',
      httpStatus: 400,
      retryable: false,
      title: 'طلب غير مقبول لدى المحرّك (400 Bad Request)',
      message:
        'رفض المحرّك صيغة الطلب أو أحد معاملاته (مثل طول النص أو عدم دعم خيار معيّن في النموذج المختار).',
      hint: 'تأكّد من ملاءمة النموذج للعملية وجرّب إرسال فقرة أقصر أو تبديل عمق التحليل إلى «سريع ومتوازن».',
      details: safeDetail,
    };
  }

  // 502 Bad Gateway
  if (statusCode === 502 || lower.includes('bad gateway')) {
    return {
      code: 'HTTP_502',
      httpStatus: 502,
      retryable: true,
      title: 'خطأ بوابة الخادم (502 Bad Gateway)',
      message: `أعاد الخادم الوسيط${hostLabel} استجابة غير صالحة مؤقتاً.`,
      hint: 'هذا عطل شبكي عابر غالباً؛ أعد المحاولة بعد بضع ثوانٍ.',
      details: safeDetail,
    };
  }

  // 503 Service Unavailable
  if (
    statusCode === 503 ||
    rawMessage.includes('UNAVAILABLE') ||
    lower.includes('service unavailable') ||
    lower.includes('overloaded')
  ) {
    return {
      code: 'HTTP_503',
      httpStatus: 503,
      retryable: true,
      title: 'الخدمة غير متاحة مؤقتاً (503 Service Unavailable)',
      message: `الخدمة أو النموذج${modelLabel} مثقل بالطلبات أو متوقف مؤقتاً للصيانة.`,
      hint: 'انتظر بضع ثوانٍ وأعد المحاولة، أو انتقل مؤقتاً إلى المحرّك المحلي.',
      details: safeDetail,
    };
  }

  // 504 Gateway Timeout
  if (
    statusCode === 504 ||
    rawMessage.includes('DEADLINE_EXCEEDED') ||
    lower.includes('gateway timeout')
  ) {
    return {
      code: 'HTTP_504',
      httpStatus: 504,
      retryable: true,
      title: 'انتهاء مهلة البوابة (504 Gateway Timeout)',
      message: `استغرق الخادم البعيد${hostLabel} وقتاً أطول من الحدّ المسموح قبل إعادة النتيجة.`,
      hint: 'أعد المحاولة أو اختبر فقرة واحدة بدلاً من دفعة كبيرة.',
      details: safeDetail,
    };
  }

  // Network / DNS / local connection refused
  if (
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('enotfound') ||
    lower.includes('fetch failed') ||
    lower.includes('network') ||
    rawMessage.includes('تعذّر الاتصال بخادم Ollama') ||
    rawMessage.includes('تعذّر الاتصال بخدمة بايثون')
  ) {
    return {
      code: 'NETWORK_ERROR',
      httpStatus: 502,
      retryable: true,
      title: 'تعذّر الاتصال الشبكي بالمحرّك',
      message: `لم يتمكن الخادم من الوصول إلى نقطة الاتصال${hostLabel}.`,
      hint: 'تحقّق من الاتصال بالإنترنت أو من تشغيل خدمة Ollama المحلية على جهازك.',
      details: safeDetail,
    };
  }

  // Generic 5xx transient server error
  if (statusCode === 500) {
    return {
      code: 'HTTP_503',
      httpStatus: 503,
      retryable: true,
      title: 'خطأ داخلي مؤقت في الخادم البعيد (500)',
      message: `واجه مزوّد الذكاء الاصطناعي${hostLabel} خطأً داخلياً مؤقتاً أثناء المعالجة.`,
      hint: 'أعد المحاولة بعد لحظات.',
      details: safeDetail,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    httpStatus: 502,
    retryable: false,
    title: 'خطأ غير متوقع من المحرّك',
    message: 'تعذّر إتمام الطلب بسبب خطأ غير مصنّف من الخادم أو المزوّد.',
    hint: 'راجع تفاصيل الخطأ أدناه أو إعدادات المحرّك ثم أعد المحاولة.',
    details: safeDetail,
  };
}

/**
 * Enforces an explicit AbortController timeout on any async operation (fetch or SDK call).
 */
async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  timeoutLabel: string
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(
        new Error(
          `REQUEST_TIMEOUT: انتهت مهلة انتظار ${timeoutLabel} (${Math.round(timeoutMs / 1000)} ثانية).`
        )
      );
    }, timeoutMs);
  });

  try {
    return await Promise.race([operation(controller.signal), timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function isTransientError(error: unknown): boolean {
  return classifyAiProviderError(error).retryable;
}

async function callWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  const delays = [1200, 3000];
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries && isTransientError(error)) {
        const classified = classifyAiProviderError(error);
        const isQuota = classified.code === 'HTTP_429';
        const baseDelay = isQuota
          ? attempt === 0
            ? 2400
            : 4800
          : (delays[attempt] ?? 2800);
        const jitter = Math.floor(Math.random() * 350);
        await new Promise((res) => setTimeout(res, baseDelay + jitter));
        continue;
      }
      break;
    }
  }
  throw lastError;
}

export class ModelResponseFormatError extends SyntaxError {
  constructor(message: string) {
    super(message);
    this.name = 'ModelResponseFormatError';
  }
}

function stripReasoningTags(text: string): string {
  const withoutThink = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  return withoutThink || text.trim();
}

/**
 * Extracts text across varied OpenAI-compatible and Ollama response formats:
 * - choices[0].message.content (string or array of { type: 'text', text } / { content } parts)
 * - choices[0].text / choices[0].delta.content
 * - message.content (native Ollama /api/chat)
 * - response (native Ollama /api/generate) / output_text (Responses API)
 */
export function extractChatCompletionText(payload: unknown): string {
  const readContentField = (value: unknown): string => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) {
      const parts: string[] = [];
      for (const item of value) {
        if (typeof item === 'string') {
          parts.push(item);
        } else if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          if (typeof obj.text === 'string') {
            parts.push(obj.text);
          } else if (typeof obj.content === 'string') {
            parts.push(obj.content);
          } else if (typeof obj.value === 'string') {
            parts.push(obj.value);
          }
        }
      }
      return parts.join('');
    }
    return '';
  };

  if (typeof payload === 'string') {
    return stripReasoningTags(payload);
  }
  if (!payload || typeof payload !== 'object') {
    return '';
  }

  const data = payload as Record<string, unknown>;

  // Standard OpenAI-compatible choices array
  if (Array.isArray(data.choices) && data.choices.length > 0) {
    const first = data.choices[0] as Record<string, unknown> | null;
    if (first && typeof first === 'object') {
      const message = first.message as Record<string, unknown> | undefined;
      const fromMessage = readContentField(message?.content);
      if (fromMessage.trim()) return stripReasoningTags(fromMessage);

      const delta = first.delta as Record<string, unknown> | undefined;
      const fromDelta = readContentField(delta?.content);
      if (fromDelta.trim()) return stripReasoningTags(fromDelta);

      if (typeof first.text === 'string' && first.text.trim()) {
        return stripReasoningTags(first.text);
      }
    }
  }

  // Native Ollama /api/chat shape: { message: { content } }
  if (data.message && typeof data.message === 'object') {
    const msg = data.message as Record<string, unknown>;
    const fromNative = readContentField(msg.content);
    if (fromNative.trim()) return stripReasoningTags(fromNative);
  }

  // Native Ollama /api/generate or Responses API shapes
  if (typeof data.response === 'string' && data.response.trim()) {
    return stripReasoningTags(data.response);
  }
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return stripReasoningTags(data.output_text);
  }

  return '';
}

export function parseSafeJson<T>(rawText: string | undefined): T {
  const trimmed = stripReasoningTags((rawText ?? '').trim());
  if (!trimmed) {
    throw new ModelResponseFormatError('EMPTY_MODEL_RESPONSE');
  }

  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        throw new ModelResponseFormatError('JSON_PARSE_FAILED');
      }
    }
    throw new ModelResponseFormatError('JSON_PARSE_FAILED');
  }
}

function isJsonModeUnsupportedError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  const hasBadStatus = msg.includes('400') || msg.includes('422') || msg.includes('invalid_argument');
  if (!hasBadStatus) return false;
  return (
    msg.includes('response_format') ||
    msg.includes('json_object') ||
    msg.includes('json_schema') ||
    msg.includes('responseschema') ||
    msg.includes('responsemimetype') ||
    msg.includes('unsupported') ||
    msg.includes('not supported') ||
    msg.includes('format')
  );
}

async function callLocalOllamaJson(params: {
  baseUrl: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  timeoutMs?: number;
}): Promise<string> {
  const parsedUrl = new URL(params.baseUrl);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('بروتوكول OLLAMA_BASE_URL غير مدعوم؛ يجب أن يبدأ بـ http:// أو https://');
  }
  if (isBlockedMetadataHost(parsedUrl.hostname)) {
    throw new Error('عنوان خادم Ollama المضبوط غير مسموح به لأسباب أمنية.');
  }

  const endpoint = `${params.baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const timeoutMs = params.timeoutMs ?? PROCESSING_TIMEOUT_MS;

  const performFetch = async (includeResponseFormat: boolean) => {
    const payload: Record<string, unknown> = {
      model: params.model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.userPrompt },
      ],
    };
    if (includeResponseFormat) {
      payload.response_format = { type: 'json_object' };
    }

    const res = await withTimeout(
      (signal) =>
        fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal,
        }),
      timeoutMs,
      'خادم Ollama المحلي'
    );

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 260)}`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ModelResponseFormatError('INVALID_COMPLETION_ENVELOPE');
    }
    return extractChatCompletionText(parsed);
  };

  // Preserve JSON Mode first for structured extraction; fall back cleanly without it if unsupported
  try {
    const jsonModeOutput = await callWithRetry(() => performFetch(true), 2);
    if (!jsonModeOutput.trim()) {
      return await callWithRetry(() => performFetch(false), 1);
    }
    return jsonModeOutput;
  } catch (err) {
    if (isJsonModeUnsupportedError(err)) {
      return await callWithRetry(() => performFetch(false), 1);
    }
    throw err;
  }
}

function buildGeminiThinkingConfig(
  model: string,
  reasoningDepth: ReasoningDepth
): { thinkingLevel?: ThinkingLevel; thinkingBudget?: number } | undefined {
  const lower = model.toLowerCase();
  if (lower.startsWith('gemini-2.5')) {
    return {
      thinkingBudget: reasoningDepth === 'deep' ? 2048 : 0,
    };
  }
  if (lower.startsWith('gemini-3') || lower.startsWith('gemini-4')) {
    return {
      thinkingLevel:
        reasoningDepth === 'deep' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
    };
  }
  return undefined;
}

async function executeStructuredOnProvider<T>(
  cfg: ResolvedProviderConfig,
  params: {
    systemInstruction: string;
    userPrompt: string;
    responseSchema: Schema;
    reasoningDepth: ReasoningDepth;
  }
): Promise<T> {
  if (cfg.provider === 'ollama_gec') {
    const ollamaRoot = resolveOllamaRootUrl();
    if (!ollamaRoot.valid || !ollamaRoot.rootUrl) {
      throw new Error('عنوان خادم Ollama المحلي غير صالح في إعدادات الخادم.');
    }
    const probe = await probeLocalOllamaModels(ollamaRoot.rootUrl);
    if (!probe.reachable) {
      throw new Error(
        `تعذّر الاتصال بخادم Ollama المحلي على ${ollamaRoot.host}. تأكّد من تشغيل Ollama أولاً.`
      );
    }
    const match = matchInstalledOllamaModel(probe.models, cfg.model, [
      'qwen2.5',
      'qwen3',
      'qwen-ar-gec',
      'qwen',
    ]);
    if (!match.installed) {
      throw new Error(
        `نموذج «${cfg.model}» غير مثبّت في Ollama المحلي. ثبّت Qwen 2.5 محلياً عبر الأمر: ollama pull qwen2.5`
      );
    }

    const rawText = await callLocalOllamaJson({
      baseUrl: ollamaRoot.v1Url,
      model: match.matchedModel,
      systemInstruction: `${params.systemInstruction}\n\nمهم جدّاً: أعد كائن JSON صالحاً فقط دون أي نص تمهيدي أو تعليق خارجه.`,
      userPrompt: params.userPrompt,
      timeoutMs: PROCESSING_TIMEOUT_MS,
    });

    return parseSafeJson<T>(rawText);
  }

  const ai = getGeminiClient(cfg.apiKey);
  const runGeminiWithModel = async (modelName: string, useJsonSchema = true) => {
    const thinkingConfig = buildGeminiThinkingConfig(
      modelName,
      params.reasoningDepth
    );
    const isGemini4Family = modelName.toLowerCase().startsWith('gemini-4');

    const response = await callWithRetry(
      () =>
        withTimeout(
          () =>
            ai.models.generateContent({
              model: modelName,
              contents: params.userPrompt,
              config: {
                systemInstruction: useJsonSchema
                  ? params.systemInstruction
                  : `${params.systemInstruction}\n\nمهم جدّاً: أعد كائن JSON صالحاً فقط دون أي نص خارجه.`,
                ...(!isGemini4Family ? { temperature: 0.1 } : {}),
                ...(thinkingConfig ? { thinkingConfig } : {}),
                ...(useJsonSchema
                  ? {
                      responseMimeType: 'application/json',
                      responseSchema: params.responseSchema,
                    }
                  : {}),
              },
            }),
          PROCESSING_TIMEOUT_MS,
          `نموذج ${modelName}`
        ),
      2
    );
    return parseSafeJson<T>(response.text);
  };

  try {
    return await runGeminiWithModel(cfg.model, true);
  } catch (err) {
    if (isJsonModeUnsupportedError(err)) {
      return await runGeminiWithModel(cfg.model, false);
    }
    const classified = classifyAiProviderError(err, { model: cfg.model, host: cfg.host });
    if (cfg.model !== DEFAULT_GEMINI_MODEL && classified.code === 'HTTP_404') {
      return await runGeminiWithModel(DEFAULT_GEMINI_MODEL, true);
    }
    throw err;
  }
}

export async function generateStructuredJson<T>(params: {
  systemInstruction: string;
  userPrompt: string;
  responseSchema: Schema;
  reasoningDepth: ReasoningDepth;
  preferredProvider?: PreferredAiProvider;
  enableProviderFallback?: boolean;
}): Promise<T> {
  const preferred = params.preferredProvider ?? 'auto';
  const fallback = params.enableProviderFallback ?? false;
  const order = resolveProviderExecutionOrder(preferred, fallback);

  let lastError: unknown;
  for (let i = 0; i < order.length; i++) {
    try {
      return await executeStructuredOnProvider<T>(order[i], params);
    } catch (error) {
      lastError = error;
      if (i < order.length - 1) {
        continue;
      }
    }
  }
  throw lastError;
}

function stripOuterMarkdownFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:markdown|md|text|arabic)?\s*\n?([\s\S]*?)\n?```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

const VALID_OCR_ENGINES = new Set<OcrEngineId>([
  'gemini',
  'ollama_nuqta',
  'ollama_qari',
  'ollama_gemma4',
  'python_surya',
  'python_paddle',
]);

export function sanitizeOcrEngineId(raw: unknown): OcrEngineId {
  if (typeof raw === 'string' && VALID_OCR_ENGINES.has(raw as OcrEngineId)) {
    return raw as OcrEngineId;
  }
  return 'gemini';
}

function resolveOllamaRootUrl(): {
  rootUrl: string;
  v1Url: string;
  host: string;
  valid: boolean;
} {
  const explicit = (process.env.OLLAMA_BASE_URL ?? '').trim().replace(/\/+$/, '');
  const rawRoot = explicit || 'http://localhost:11434';
  const normalizedRoot = rawRoot.replace(/\/v1$/i, '');
  const info = sanitizeEndpointHost(normalizedRoot);
  if (!info.validHttpUrl) {
    return {
      rootUrl: 'http://localhost:11434',
      v1Url: 'http://localhost:11434/v1',
      host: 'localhost:11434',
      valid: false,
    };
  }
  const parsed = new URL(normalizedRoot);
  if (isBlockedMetadataHost(parsed.hostname)) {
    return {
      rootUrl: '',
      v1Url: '',
      host: 'عنوان غير مسموح',
      valid: false,
    };
  }
  return {
    rootUrl: normalizedRoot,
    v1Url: `${normalizedRoot}/v1`,
    host: info.host,
    valid: true,
  };
}

function resolvePythonOcrConfig(): {
  rootUrl: string;
  apiKey: string;
  host: string;
  valid: boolean;
  isLocal: boolean;
} {
  const raw =
    (process.env.PYTHON_OCR_URL ?? '').trim().replace(/\/+$/, '') ||
    'http://127.0.0.1:8000';
  const apiKey = (process.env.PYTHON_OCR_API_KEY ?? '').trim();
  const info = sanitizeEndpointHost(raw);
  if (!info.validHttpUrl) {
    return {
      rootUrl: '',
      apiKey,
      host: 'عنوان غير صالح',
      valid: false,
      isLocal: true,
    };
  }
  const parsed = new URL(raw);
  if (isBlockedMetadataHost(parsed.hostname)) {
    return {
      rootUrl: '',
      apiKey,
      host: 'عنوان غير مسموح',
      valid: false,
      isLocal: false,
    };
  }
  return {
    rootUrl: raw,
    apiKey,
    host: info.host,
    valid: true,
    isLocal: info.isLocal,
  };
}

async function probePythonOcrHealth(rootUrl: string): Promise<{
  reachable: boolean;
  installedBackends: string[];
  cudaAvailable: boolean;
}> {
  if (!rootUrl) {
    return { reachable: false, installedBackends: [], cudaAvailable: false };
  }
  try {
    const parsed = new URL(rootUrl);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      isBlockedMetadataHost(parsed.hostname)
    ) {
      return { reachable: false, installedBackends: [], cudaAvailable: false };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1600);
    try {
      const res = await fetch(`${rootUrl}/health`, {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!res.ok) {
        return { reachable: false, installedBackends: [], cudaAvailable: false };
      }
      const data = (await res.json()) as {
        installed_backends?: unknown;
        cuda_available?: unknown;
      };
      const installedBackends = Array.isArray(data.installed_backends)
        ? data.installed_backends
            .filter((b): b is string => typeof b === 'string')
            .map((b) => b.toLowerCase())
        : [];
      return {
        reachable: true,
        installedBackends,
        cudaAvailable: Boolean(data.cuda_available),
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { reachable: false, installedBackends: [], cudaAvailable: false };
  }
}

async function probeLocalOllamaModels(rootUrl: string): Promise<{
  reachable: boolean;
  models: string[];
}> {
  if (!rootUrl) return { reachable: false, models: [] };
  try {
    const parsed = new URL(rootUrl);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      isBlockedMetadataHost(parsed.hostname)
    ) {
      return { reachable: false, models: [] };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1600);
    try {
      const res = await fetch(`${rootUrl}/api/tags`, {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!res.ok) return { reachable: false, models: [] };
      const data = (await res.json()) as {
        models?: Array<{ name?: string; model?: string }>;
      };
      const names = (data.models ?? [])
        .map((m) => (m.name || m.model || '').trim())
        .filter(Boolean);
      return { reachable: true, models: names };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { reachable: false, models: [] };
  }
}

function matchInstalledOllamaModel(
  installed: string[],
  configuredName: string,
  keywords: string[]
): { matchedModel: string; installed: boolean } {
  const lowerCfg = configuredName.toLowerCase();
  const exact = installed.find(
    (m) => m.toLowerCase() === lowerCfg || m.toLowerCase().startsWith(`${lowerCfg}:`)
  );
  if (exact) return { matchedModel: exact, installed: true };

  const fuzzy = installed.find((m) => {
    const low = m.toLowerCase();
    return keywords.some((k) => low.includes(k));
  });
  if (fuzzy) return { matchedModel: fuzzy, installed: true };

  return { matchedModel: configuredName, installed: false };
}

export async function getOcrEnginesStatus(): Promise<OcrEnginesStatusPayload> {
  const geminiCfg = resolveGeminiConfig();
  const ollamaCfg = resolveOllamaRootUrl();
  const pythonCfg = resolvePythonOcrConfig();

  const [ollamaProbe, pythonProbe] = await Promise.all([
    ollamaCfg.valid
      ? probeLocalOllamaModels(ollamaCfg.rootUrl)
      : Promise.resolve({ reachable: false, models: [] }),
    pythonCfg.valid
      ? probePythonOcrHealth(pythonCfg.rootUrl)
      : Promise.resolve({
          reachable: false,
          installedBackends: [],
          cudaAvailable: false,
        }),
  ]);

  const nuqtaTarget = (process.env.OLLAMA_NUQTA_MODEL ?? '').trim() || 'nuqta-arabic-ocr';
  const qariTarget = (process.env.OLLAMA_QARI_MODEL ?? '').trim() || 'qari-ocr';
  const gemma4Target = (process.env.OLLAMA_GEMMA4_MODEL ?? '').trim() || 'gemma4';

  const nuqtaMatch = matchInstalledOllamaModel(ollamaProbe.models, nuqtaTarget, ['nuqta']);
  const qariMatch = matchInstalledOllamaModel(ollamaProbe.models, qariTarget, ['qari']);
  const gemma4Match = matchInstalledOllamaModel(ollamaProbe.models, gemma4Target, [
    'gemma4',
    'gemma-4',
  ]);

  const hasSurya = pythonProbe.reachable && pythonProbe.installedBackends.includes('surya');
  const hasPaddle =
    pythonProbe.reachable && pythonProbe.installedBackends.includes('paddleocr');

  const engines: OcrEngineStatusItem[] = [
    {
      id: 'gemini',
      label: 'Google Gemini (مباشر)',
      shortLabel: 'Gemini',
      category: 'cloud',
      description: 'استخراج سحابي عالي الدقة للصور وملفات PDF العربية مع حفظ التشكيل والهوامش.',
      configured: geminiCfg.configured,
      available: geminiCfg.configured,
      engineState: geminiCfg.configured ? 'active' : 'unconfigured',
      stateLabel: geminiCfg.configured ? 'فعّال' : 'غير مضبوط',
      isLocal: false,
      model: geminiCfg.model,
      promptStrategy: 'strict_vlm',
      setupHint: geminiCfg.configured
        ? undefined
        : 'أضف GEMINI_API_KEY في متغيرات بيئة الخادم (.env.local).',
    },
    {
      id: 'ollama_nuqta',
      label: 'Ollama محلي — Nuqta 0.8B',
      shortLabel: 'Nuqta 0.8B',
      category: 'local_ollama',
      description: 'نموذج عربي خفيف وأوفلاين للأجهزة المحدودة مع حفظ التشكيل المرئي.',
      configured: ollamaCfg.valid,
      available: ollamaProbe.reachable && nuqtaMatch.installed,
      engineState: !ollamaProbe.reachable
        ? 'inactive_service'
        : nuqtaMatch.installed
          ? 'active'
          : 'inactive_model',
      stateLabel: !ollamaProbe.reachable
        ? 'Ollama متوقف'
        : nuqtaMatch.installed
          ? 'فعّال'
          : 'غير مثبّت',
      isLocal: true,
      model: nuqtaMatch.matchedModel,
      promptStrategy: 'compact_specialized',
      setupHint: !ollamaProbe.reachable
        ? `شغّل خدمة Ollama محلياً على ${ollamaCfg.host} لتفعيل Nuqta أوفلاين.`
        : !nuqtaMatch.installed
          ? `ثبّت النموذج داخل Ollama (أو عيّن OLLAMA_NUQTA_MODEL): ollama run ${nuqtaTarget}`
          : undefined,
    },
    {
      id: 'ollama_qari',
      label: 'Ollama محلي — Qari-OCR 0.2.2.1',
      shortLabel: 'Qari-OCR',
      category: 'local_ollama',
      description: 'أوفلاين متخصّص في دقة الحركات والتشكيل التراثي والكتب الكلاسيكية.',
      configured: ollamaCfg.valid,
      available: ollamaProbe.reachable && qariMatch.installed,
      engineState: !ollamaProbe.reachable
        ? 'inactive_service'
        : qariMatch.installed
          ? 'active'
          : 'inactive_model',
      stateLabel: !ollamaProbe.reachable
        ? 'Ollama متوقف'
        : qariMatch.installed
          ? 'فعّال'
          : 'غير مثبّت',
      isLocal: true,
      model: qariMatch.matchedModel,
      promptStrategy: 'compact_specialized',
      setupHint: !ollamaProbe.reachable
        ? `شغّل خدمة Ollama محلياً على ${ollamaCfg.host} لتفعيل Qari-OCR أوفلاين.`
        : !qariMatch.installed
          ? `ثبّت النموذج داخل Ollama (أو عيّن OLLAMA_QARI_MODEL): ollama run ${qariTarget}`
          : undefined,
    },
    {
      id: 'ollama_gemma4',
      label: 'Ollama محلي — Gemma 4',
      shortLabel: 'Gemma 4',
      category: 'local_ollama',
      description: 'نموذج بصري محلي متكامل (أوفلاين) للنصوص العربية والهوامش المعقّدة.',
      configured: ollamaCfg.valid,
      available: ollamaProbe.reachable && gemma4Match.installed,
      engineState: !ollamaProbe.reachable
        ? 'inactive_service'
        : gemma4Match.installed
          ? 'active'
          : 'inactive_model',
      stateLabel: !ollamaProbe.reachable
        ? 'Ollama متوقف'
        : gemma4Match.installed
          ? 'فعّال'
          : 'غير مثبّت',
      isLocal: true,
      model: gemma4Match.matchedModel,
      promptStrategy: 'strict_vlm',
      setupHint: !ollamaProbe.reachable
        ? `شغّل خدمة Ollama محلياً على ${ollamaCfg.host} لتفعيل Gemma 4 أوفلاين.`
        : !gemma4Match.installed
          ? `حمّل النموذج في Ollama: ollama pull ${gemma4Target}`
          : undefined,
    },
    {
      id: 'python_surya',
      label: 'بايثون أوفلاين — Surya OCR (FastAPI)',
      shortLabel: 'Surya OCR',
      category: 'local_python',
      description: 'خدمة بايثون مؤسسية أوفلاين مع معالجة مسبقة للصور وتفكيك أعمدة الكتب العربية.',
      configured: pythonCfg.valid,
      available: hasSurya,
      engineState: !pythonProbe.reachable
        ? 'inactive_service'
        : hasSurya
          ? 'active'
          : 'inactive_model',
      stateLabel: !pythonProbe.reachable
        ? 'FastAPI متوقف'
        : hasSurya
          ? 'فعّال'
          : 'Surya غير مثبّت',
      isLocal: pythonCfg.isLocal,
      model: pythonProbe.cudaAvailable ? 'surya-ocr (GPU)' : 'surya-ocr (CPU)',
      promptStrategy: 'native_ocr',
      setupHint: !pythonProbe.reachable
        ? `شغّل خدمة FastAPI في مجلد services/python-ocr على ${pythonCfg.host} (أو اضبط PYTHON_OCR_URL).`
        : !hasSurya
          ? 'الخدمة متصلة لكن مكتبة surya-ocr غير مثبّتة؛ نفّذ: pip install surya-ocr'
          : undefined,
    },
    {
      id: 'python_paddle',
      label: 'بايثون أوفلاين — PaddleOCR (FastAPI)',
      shortLabel: 'PaddleOCR',
      category: 'local_python',
      description: 'محرّك PaddleOCR عربي سريع أوفلاين للخوادم المؤسسية عبر واجهة FastAPI.',
      configured: pythonCfg.valid,
      available: hasPaddle,
      engineState: !pythonProbe.reachable
        ? 'inactive_service'
        : hasPaddle
          ? 'active'
          : 'inactive_model',
      stateLabel: !pythonProbe.reachable
        ? 'FastAPI متوقف'
        : hasPaddle
          ? 'فعّال'
          : 'Paddle غير مثبّت',
      isLocal: pythonCfg.isLocal,
      model: pythonProbe.cudaAvailable ? 'paddleocr-ar (GPU)' : 'paddleocr-ar (CPU)',
      promptStrategy: 'native_ocr',
      setupHint: !pythonProbe.reachable
        ? `شغّل خدمة FastAPI في مجلد services/python-ocr على ${pythonCfg.host} (أو اضبط PYTHON_OCR_URL).`
        : !hasPaddle
          ? 'الخدمة متصلة لكن مكتبة paddleocr غير مثبّتة؛ نفّذ: pip install paddlepaddle paddleocr'
          : undefined,
    },
  ];

  return {
    engines,
    ollamaReachable: ollamaProbe.reachable,
    ollamaHost: ollamaCfg.host,
    ollamaInstalledModels: ollamaProbe.models,
    pythonOcrReachable: pythonProbe.reachable,
    pythonOcrHost: pythonCfg.host,
    pythonInstalledBackends: pythonProbe.installedBackends,
    pythonCudaAvailable: pythonProbe.cudaAvailable,
    checkedAt: new Date().toISOString(),
  };
}

async function callLocalOllamaVisionOcr(params: {
  baseUrl: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  mimeType: string;
  base64Data: string;
}): Promise<string> {
  if (params.mimeType === 'application/pdf') {
    throw new Error(
      'محرّكات Ollama المحلية تعالج صور الصفحات (PNG / JPG / WebP)؛ يقوم المتصفح تلقائياً بتصيير صفحات PDF بدقة 300 DPI قبل إرسالها.'
    );
  }

  const parsedUrl = new URL(params.baseUrl);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('بروتوكول عنوان الخادم غير مدعوم؛ يجب أن يبدأ بـ http:// أو https://');
  }
  if (isBlockedMetadataHost(parsedUrl.hostname)) {
    throw new Error('عنوان الخادم المضبوط غير مسموح به لأسباب أمنية.');
  }

  const endpoint = `${params.baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const dataUrl = `data:${params.mimeType};base64,${params.base64Data}`;

  const performFetch = async () => {
    const res = await withTimeout(
      (signal) =>
        fetch(endpoint, {
          method: 'POST',
          headers,
          signal,
          body: JSON.stringify({
            model: params.model,
            temperature: 0,
            messages: [
              { role: 'system', content: params.systemInstruction },
              {
                role: 'user',
                content: [
                  { type: 'text', text: params.userPrompt },
                  {
                    type: 'image_url',
                    image_url: { url: dataUrl },
                  },
                ],
              },
            ],
          }),
        }),
      OCR_TIMEOUT_MS,
      'محرّك Ollama البصري (OCR)'
    );

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 260)}`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return text;
    }
    return extractChatCompletionText(parsed);
  };

  return await callWithRetry(performFetch, 2);
}

async function callPythonFastApiOcr(params: {
  rootUrl: string;
  apiKey: string;
  backend: 'surya' | 'paddleocr';
  mimeType: string;
  base64Data: string;
  dpi?: number;
  grayscale?: boolean;
  enhanceContrast?: boolean;
}): Promise<{ text: string; backendUsed: string }> {
  const bytes = Buffer.from(params.base64Data, 'base64');
  const ext =
    params.mimeType === 'application/pdf'
      ? 'pdf'
      : params.mimeType === 'image/png'
        ? 'png'
        : params.mimeType === 'image/webp'
          ? 'webp'
          : 'jpg';

  const headers: Record<string, string> = {};
  if (params.apiKey) {
    headers.Authorization = `Bearer ${params.apiKey}`;
  }

  return await callWithRetry(async () => {
    const form = new FormData();
    const blob = new Blob([bytes], { type: params.mimeType });
    form.append('file', blob, `page.${ext}`);
    form.append('backend', params.backend);
    form.append('dpi', String(params.dpi ?? 300));
    form.append('grayscale', String(params.grayscale ?? true));
    form.append('enhance_contrast', String(params.enhanceContrast ?? true));
    form.append('deskew', 'true');

    const res = await withTimeout(
      (signal) =>
        fetch(`${params.rootUrl}/ocr`, {
          method: 'POST',
          headers,
          body: form,
          cache: 'no-store',
          signal,
        }),
      OCR_TIMEOUT_MS,
      'خدمة بايثون OCR'
    );

    const rawBody = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${rawBody.slice(0, 260)}`);
    }

    const parsed = JSON.parse(rawBody) as {
      text?: string;
      backend_used?: string;
    };
    return {
      text: typeof parsed.text === 'string' ? parsed.text : '',
      backendUsed: parsed.backend_used || params.backend,
    };
  }, 1);
}

async function runSingleOcrEngine(
  engineId: OcrEngineId,
  params: {
    systemInstruction: string;
    userPrompt: string;
    mimeType: string;
    base64Data: string;
    dpi?: number;
    grayscale?: boolean;
    enhanceContrast?: boolean;
  }
): Promise<{ text: string; engineUsed: OcrEngineId; modelUsed: string }> {
  if (engineId === 'gemini') {
    const cfg = resolveGeminiConfig();
    const ai = getGeminiClient(cfg.apiKey);
    const thinkingConfig = buildGeminiThinkingConfig(cfg.model, 'fast');

    const response = await callWithRetry(
      () =>
        withTimeout(
          () =>
            ai.models.generateContent({
              model: cfg.model,
              contents: {
                parts: [
                  {
                    inlineData: {
                      mimeType: params.mimeType,
                      data: params.base64Data,
                    },
                  },
                  { text: params.userPrompt },
                ],
              },
              config: {
                systemInstruction: params.systemInstruction,
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            }),
          OCR_TIMEOUT_MS,
          `محرّك Gemini OCR (${cfg.model})`
        ),
      2
    );

    return {
      text: stripOuterMarkdownFences(response.text ?? ''),
      engineUsed: 'gemini',
      modelUsed: cfg.model,
    };
  }


  if (engineId === 'python_surya' || engineId === 'python_paddle') {
    const pyCfg = resolvePythonOcrConfig();
    if (!pyCfg.valid || !pyCfg.rootUrl) {
      throw new Error('عنوان خدمة بايثون FastAPI (PYTHON_OCR_URL) غير صالح.');
    }

    const health = await probePythonOcrHealth(pyCfg.rootUrl);
    if (!health.reachable) {
      throw new Error(
        `تعذّر الاتصال بخدمة بايثون FastAPI المحلية (${pyCfg.host}). شغّل الخدمة من مجلد services/python-ocr أو اختر محرّكاً آخر فعّالاً.`
      );
    }

    const targetBackend = engineId === 'python_surya' ? 'surya' : 'paddleocr';
    if (!health.installedBackends.includes(targetBackend)) {
      throw new Error(
        `خدمة بايثون متصلة لكن محرّك «${targetBackend}» غير مثبّت عليها حالياً.`
      );
    }

    const pyResult = await callPythonFastApiOcr({
      rootUrl: pyCfg.rootUrl,
      apiKey: pyCfg.apiKey,
      backend: targetBackend,
      mimeType: params.mimeType,
      base64Data: params.base64Data,
      dpi: params.dpi,
      grayscale: params.grayscale,
      enhanceContrast: params.enhanceContrast,
    });

    return {
      text: stripOuterMarkdownFences(pyResult.text),
      engineUsed: engineId,
      modelUsed: `${pyResult.backendUsed} (FastAPI)`,
    };
  }

  if (
    engineId === 'ollama_nuqta' ||
    engineId === 'ollama_qari' ||
    engineId === 'ollama_gemma4'
  ) {
    const ollama = resolveOllamaRootUrl();
    if (!ollama.valid || !ollama.v1Url) {
      throw new Error('عنوان خادم Ollama المحلي (OLLAMA_BASE_URL) غير صالح.');
    }

    const probe = await probeLocalOllamaModels(ollama.rootUrl);
    if (!probe.reachable) {
      throw new Error(
        `تعذّر الاتصال بخادم Ollama المحلي (${ollama.host}). تأكد من تشغيل Ollama على جهازك أو اختر Google Gemini المجاني.`
      );
    }

    const targetEnvModel =
      engineId === 'ollama_nuqta'
        ? (process.env.OLLAMA_NUQTA_MODEL ?? '').trim() || 'nuqta-arabic-ocr'
        : engineId === 'ollama_qari'
          ? (process.env.OLLAMA_QARI_MODEL ?? '').trim() || 'qari-ocr'
          : (process.env.OLLAMA_GEMMA4_MODEL ?? '').trim() || 'gemma4';
    const keywords =
      engineId === 'ollama_nuqta'
        ? ['nuqta']
        : engineId === 'ollama_qari'
          ? ['qari']
          : ['gemma4', 'gemma-4'];

    const matched = matchInstalledOllamaModel(probe.models, targetEnvModel, keywords);
    if (!matched.installed) {
      throw new Error(
        `النموذج «${targetEnvModel}» غير مثبّت حالياً في Ollama. ثبّته بالأمر: ollama pull ${targetEnvModel} (أو اضبط اسمه في ملف .env).`
      );
    }

    const rawText = await callLocalOllamaVisionOcr({
      baseUrl: ollama.v1Url,
      model: matched.matchedModel,
      systemInstruction: params.systemInstruction,
      userPrompt: params.userPrompt,
      mimeType: params.mimeType,
      base64Data: params.base64Data,
    });

    return {
      text: stripOuterMarkdownFences(rawText),
      engineUsed: engineId,
      modelUsed: matched.matchedModel,
    };
  }

  throw new Error('محرّك استخراج النصوص (OCR) المختار غير مدعوم.');
}

export async function runArabicOcrWithEngine(params: {
  engineId: OcrEngineId;
  systemInstruction: string;
  userPrompt: string;
  mimeType: string;
  base64Data: string;
  dpi?: number;
  grayscale?: boolean;
  enhanceContrast?: boolean;
  enableProviderFallback?: boolean;
}): Promise<{ text: string; engineUsed: OcrEngineId; modelUsed: string }> {
  try {
    return await runSingleOcrEngine(params.engineId, params);
  } catch (primaryError) {
    if (!params.enableProviderFallback) {
      throw primaryError;
    }

    // Opt-in free fallback: Google Gemini free tier (only if configured and different from primary)
    if (params.engineId !== 'gemini' && resolveGeminiConfig().configured) {
      try {
        return await runSingleOcrEngine('gemini', params);
      } catch {
        // Fall through to original error
      }
    }
    throw primaryError;
  }
}

/**
 * Runs Qwen-Ar-GEC natively on local Ollama (/api/chat, temperature 0.0) using its trained
 * Arabic GEC system instruction, returning the corrected plain Arabic text for diff extraction.
 */
export async function runNativeQwenArGecText(params: {
  text: string;
  glossaryTerms?: string[];
  timeoutMs?: number;
  maxRetries?: number;
}): Promise<{ correctedText: string; modelUsed: string }> {
  const ollamaRoot = resolveOllamaRootUrl();
  if (!ollamaRoot.valid || !ollamaRoot.rootUrl) {
    throw new Error('عنوان خادم Ollama المحلي غير صالح في إعدادات الخادم.');
  }

  const targetModel =
    (process.env.OLLAMA_GEC_MODEL ?? '').trim() || DEFAULT_OLLAMA_GEC_MODEL;
  const probe = await probeLocalOllamaModels(ollamaRoot.rootUrl);
  if (!probe.reachable) {
    throw new Error(
      `تعذّر الاتصال بخادم Ollama المحلي (${ollamaRoot.host}). تأكّد من تشغيل Ollama أولاً.`
    );
  }

  const match = matchInstalledOllamaModel(probe.models, targetModel, [
    'qwen2.5',
    'qwen3',
    'qwen-ar-gec',
    'qwen',
  ]);
  if (!match.installed) {
    throw new Error(
      `النموذج «${targetModel}» غير مثبّت في Ollama المحلي. ثبّت Qwen 2.5 محلياً عبر: ollama pull qwen2.5`
    );
  }

  const glossaryNote =
    params.glossaryTerms && params.glossaryTerms.length > 0
      ? `\nالمصطلحات والأعلام المعتمدة في هذا الكتاب (يُمنع تغييرها): ${params.glossaryTerms.slice(0, 60).join('، ')}.`
      : '';
  const timeoutMs = params.timeoutMs ?? PROCESSING_TIMEOUT_MS;
  const maxRetries = params.maxRetries ?? 2;

  const rawText = await callWithRetry(async () => {
    const res = await withTimeout(
      (signal) =>
        fetch(`${ollamaRoot.rootUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            model: match.matchedModel,
            stream: false,
            options: {
              temperature: 0,
            },
            messages: [
              {
                role: 'system',
                content: `${QWEN_AR_GEC_SYSTEM_PROMPT}${glossaryNote}`,
              },
              {
                role: 'user',
                content: params.text,
              },
            ],
          }),
        }),
      timeoutMs,
      'نموذج Qwen 2.5 المحلي على Ollama'
    );

    const raw = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${raw.slice(0, 260)}`);
    }
    const parsed = JSON.parse(raw) as unknown;
    return extractChatCompletionText(parsed);
  }, maxRetries);

  const correctedText = stripOuterMarkdownFences(rawText).trim();
  return {
    correctedText: correctedText || params.text,
    modelUsed: match.matchedModel,
  };
}

/**
 * Checks whether the effective resolved provider for a request is local Qwen-Ar-GEC.
 */
export function isEffectiveProviderOllamaGec(
  preferredProvider: PreferredAiProvider = 'auto'
): boolean {
  const status = getServerAiConfigStatus(preferredProvider);
  return status.provider === 'ollama_gec';
}

export async function testServerAiConnection(
  preferredProvider: PreferredAiProvider = 'auto'
): Promise<{
  ok: boolean;
  testedProvider: AiProviderType;
  latencyMs: number;
  status: ServerAiStatus;
  message: string;
  httpStatus: number;
  errorCode?: ClassifiedAiError['code'];
  errorTitle?: string;
  errorHint?: string;
  errorDetails?: string;
}> {
  const status = await getServerAiConfigStatusAsync(preferredProvider);
  const targetType: AiProviderType = status.provider;
  const cfg =
    targetType === 'ollama_gec' ? resolveOllamaGecConfig() : resolveGeminiConfig();
  const startedAt = Date.now();

  if (targetType === 'ollama_gec') {
    const gecStatus = status.providers.ollama_gec;
    if (!gecStatus.ollamaReachable) {
      return {
        ok: false,
        testedProvider: 'ollama_gec',
        latencyMs: Date.now() - startedAt,
        status,
        httpStatus: 503,
        errorCode: 'NETWORK_ERROR',
        errorTitle: 'خدمة Ollama المحلية غير مشغّلة',
        message: `تعذّر الوصول إلى خدمة Ollama المحلية على ${gecStatus.endpointHost}.`,
        errorHint: 'شغّل تطبيق Ollama على جهازك وتأكّد من عمله على المنفذ 11434 ثم أعد الاختبار.',
        errorDetails: `ECONNREFUSED ${gecStatus.endpointHost}/api/tags`,
      };
    }
    if (!gecStatus.modelInstalled) {
      return {
        ok: false,
        testedProvider: 'ollama_gec',
        latencyMs: Date.now() - startedAt,
        status,
        httpStatus: 404,
        errorCode: 'HTTP_404',
        errorTitle: 'النموذج غير مثبّت في Ollama (404)',
        message: `خدمة Ollama تعمل على ${gecStatus.endpointHost} لكن النموذج «${gecStatus.model}» غير مثبّت بعد.`,
        errorHint: 'ثبّت نموذج Qwen 2.5 في Ollama محلياً (مثل ollama pull qwen2.5) ثم أعد الاختبار.',
        errorDetails: `Model not found in local Ollama tags: ${gecStatus.model}`,
      };
    }
    try {
      // Plain-text test (zero JSON Mode dependency) with explicit connection-test timeout
      const res = await runNativeQwenArGecText({
        text: 'إنّ المؤمنون صادقون.',
        timeoutMs: CONNECTION_TEST_TIMEOUT_MS,
        maxRetries: 1,
      });
      const latencyMs = Date.now() - startedAt;
      return {
        ok: true,
        testedProvider: 'ollama_gec',
        latencyMs,
        status,
        httpStatus: 200,
        message: `الاتصال ناجح مع «${res.modelUsed}» محلياً عبر ${gecStatus.endpointHost} (${latencyMs} مللي ثانية · مجاني 100%).`,
      };
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      const classified = classifyAiProviderError(err, {
        model: gecStatus.model,
        host: gecStatus.endpointHost,
      });
      return {
        ok: false,
        testedProvider: 'ollama_gec',
        latencyMs,
        status,
        httpStatus: classified.httpStatus,
        errorCode: classified.code,
        errorTitle: classified.title,
        message: classified.message,
        errorHint: classified.hint,
        errorDetails: classified.details,
      };
    }
  }

  if (!cfg.configured) {
    return {
      ok: false,
      testedProvider: targetType,
      latencyMs: 0,
      status,
      httpStatus: 503,
      errorCode: 'NOT_CONFIGURED',
      errorTitle: 'مفتاح GEMINI_API_KEY غير مضبوط',
      message: 'مفتاح GEMINI_API_KEY غير مُعرّف في متغيرات بيئة الخادم (.env.local).',
      errorHint: 'أضف مفتاح Google AI Studio المجاني في .env.local على الخادم ثم أعد التشغيل.',
      errorDetails: 'Missing GEMINI_API_KEY in server environment',
    };
  }

  try {
    // Plain-text connection test (no JSON Mode / responseSchema dependency) with explicit 15s timeout & 1 transient retry
    const ai = getGeminiClient(cfg.apiKey);
    const thinkingConfig = buildGeminiThinkingConfig(cfg.model, 'fast');
    await callWithRetry(
      () =>
        withTimeout(
          () =>
            ai.models.generateContent({
              model: cfg.model,
              contents: 'أجب بكلمة واحدة: جاهز',
              config: thinkingConfig ? { thinkingConfig } : undefined,
            }),
          CONNECTION_TEST_TIMEOUT_MS,
          `اختبار اتصال ${cfg.model}`
        ),
      1
    );

    const latencyMs = Date.now() - startedAt;
    return {
      ok: true,
      testedProvider: targetType,
      latencyMs,
      status,
      httpStatus: 200,
      message: `الاتصال ناجح مع «${cfg.model}» عبر ${cfg.host} (${latencyMs} مللي ثانية).`,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const classified = classifyAiProviderError(err, {
      model: cfg.model,
      host: cfg.host,
    });

    return {
      ok: false,
      testedProvider: targetType,
      latencyMs,
      status,
      httpStatus: classified.httpStatus,
      errorCode: classified.code,
      errorTitle: classified.title,
      message: classified.message,
      errorHint: classified.hint,
      errorDetails: classified.details,
    };
  }
}

// ---------------------------------------------------------------------------
// Dedicated Arabic Diacritization («التشكيل») powered by Qwen-Ar-GEC (Ollama)
// ---------------------------------------------------------------------------

export function buildTashkeelSystemPrompt(level: TashkeelLevel): string {
  const baseRules =
    'أنت خبير متخصص في التشكيل والنحو والصرف العربي التراثي والعلمي. ' +
    'مهمتك الوحيدة هي إضافة حركات التشكيل العربية الصحيحة إلى النص المُدخل فقط. ' +
    'قواعد صارمة: ' +
    '(1) لا تُغيّر أي كلمة ولا تحذف ولا تُضف أي حرف أو كلمة أو شرح أو مقدمة. ' +
    '(2) حافظ على علامات الترقيم والأقواس والأسطر والرموز المحجوزة مثل __QURAN_0__ و __MASOOM_0__ كما هي تماماً دون أي تعديل. ' +
    '(3) أعد النص العربي المشكول فقط.';

  if (level === 'case_endings') {
    return (
      `${baseRules} ` +
      'مستوى التشكيل المطلوب: ضبط أواخر الكلمات (علامات الإعراب والبناء) والشدّة والحروف الملتبسة فقط مع ترك الحركات الداخلية غير الضرورية.'
    );
  }
  if (level === 'light') {
    return (
      `${baseRules} ` +
      'مستوى التشكيل المطلوب: تشكيل تخفيفي ذكي يرفع اللبس فقط (الشدّة، الأفعال المبنية للمجهول، والكلمات الملتبسة نحوياً أو دلالياً).'
    );
  }
  return (
    `${baseRules} ` +
    'مستوى التشكيل المطلوب: تشكيل كامل ودقيق لجميع حروف الكلمات العربية (البنية الصرفية وأواخر الإعراب والشدّة والتنوين).'
  );
}

export function maskQuranQuotesForTashkeel(
  text: string,
  options: {
    protectQuranQuotes?: boolean;
    protectMasoomQuotes?: boolean;
  } = {}
): {
  maskedText: string;
  restore: (output: string) => string;
  restoreDetailed: (output: string) => {
    text: string;
    restoredCount: number;
    unrestoredCount: number;
  };
  protectedQuranCount: number;
  protectedMasoomCount: number;
  protectedCount: number;
} {
  const masked = maskProtectedQuotesForTashkeel(text, {
    protectQuranQuotes: options.protectQuranQuotes ?? true,
    protectMasoomQuotes: options.protectMasoomQuotes ?? false,
  });
  return {
    maskedText: masked.maskedText,
    protectedQuranCount: masked.protectedQuranCount,
    protectedMasoomCount: masked.protectedMasoomCount,
    protectedCount: masked.protectedCount,
    restoreDetailed: masked.restore,
    restore: (output: string) => masked.restore(output).text,
  };
}

export async function getTashkeelEngineStatus(): Promise<TashkeelEngineStatus> {
  const ollamaRoot = resolveOllamaRootUrl();
  const targetModel =
    (process.env.OLLAMA_TASHKEEL_MODEL ?? '').trim() ||
    DEFAULT_OLLAMA_TASHKEEL_MODEL;

  const probe = ollamaRoot.valid
    ? await probeLocalOllamaModels(ollamaRoot.rootUrl)
    : { reachable: false, models: [] };

  const match = matchInstalledOllamaModel(probe.models, targetModel, [
    'qwen-ar-gec',
    'ar-gec',
    'arabic-gec',
  ]);

  const geminiCfg = resolveGeminiConfig();

  return {
    qwenArGec: {
      model: match.matchedModel,
      endpointHost: ollamaRoot.host,
      ollamaReachable: probe.reachable,
      modelInstalled: match.installed,
      available: probe.reachable && match.installed,
      installedModels: probe.models.slice(0, 12),
    },
    gemini: {
      model: geminiCfg.model,
      endpointHost: geminiCfg.host,
      configured: geminiCfg.configured,
    },
  };
}

export async function diacritizeArabicTextWithEngine(params: {
  text: string;
  level: TashkeelLevel;
  protectQuranQuotes: boolean;
  protectMasoomQuotes?: boolean;
  engine: TashkeelEngineId;
}): Promise<{
  diacritizedText: string;
  modelUsed: string;
  engineUsed: TashkeelEngineId;
  protectedQuranCount: number;
  protectedMasoomCount: number;
  unrestoredCount: number;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const systemPrompt = buildTashkeelSystemPrompt(params.level);
  const masked =
    params.protectQuranQuotes || params.protectMasoomQuotes
      ? maskQuranQuotesForTashkeel(params.text, {
          protectQuranQuotes: params.protectQuranQuotes,
          protectMasoomQuotes: Boolean(params.protectMasoomQuotes),
        })
      : {
          maskedText: params.text,
          restore: (s: string) => s,
          restoreDetailed: (s: string) => ({
            text: s,
            restoredCount: 0,
            unrestoredCount: 0,
          }),
          protectedQuranCount: 0,
          protectedMasoomCount: 0,
          protectedCount: 0,
        };

  if (params.engine === 'gemini') {
    const geminiCfg = resolveGeminiConfig();
    if (!geminiCfg.configured) {
      throw new Error('مفتاح GEMINI_API_KEY غير مضبوط على الخادم.');
    }
    const ai = getGeminiClient(geminiCfg.apiKey);
    const thinkingConfig = buildGeminiThinkingConfig(geminiCfg.model, 'fast');
    const response = await callWithRetry(
      () =>
        withTimeout(
          () =>
            ai.models.generateContent({
              model: geminiCfg.model,
              contents: masked.maskedText,
              config: {
                systemInstruction: systemPrompt,
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            }),
          PROCESSING_TIMEOUT_MS,
          `التشكيل عبر ${geminiCfg.model}`
        ),
      1
    );
    const rawOut = stripOuterMarkdownFences(response.text ?? '').trim();
    const restored = masked.restoreDetailed(rawOut || masked.maskedText);
    return {
      diacritizedText: restored.text,
      modelUsed: geminiCfg.model,
      engineUsed: 'gemini',
      protectedQuranCount: masked.protectedQuranCount,
      protectedMasoomCount: masked.protectedMasoomCount,
      unrestoredCount: restored.unrestoredCount,
      latencyMs: Date.now() - startedAt,
    };
  }

  // Primary engine: Qwen-Ar-GEC via local Ollama
  const ollamaRoot = resolveOllamaRootUrl();
  if (!ollamaRoot.valid || !ollamaRoot.rootUrl) {
    throw new Error('عنوان خادم Ollama المحلي غير صالح في إعدادات الخادم.');
  }

  const targetModel =
    (process.env.OLLAMA_TASHKEEL_MODEL ?? '').trim() ||
    DEFAULT_OLLAMA_TASHKEEL_MODEL;
  const probe = await probeLocalOllamaModels(ollamaRoot.rootUrl);
  if (!probe.reachable) {
    throw new Error(
      `تعذّر الاتصال بخادم Ollama المحلي (${ollamaRoot.host}) لتشغيل Qwen-Ar-GEC. تأكّد من تشغيل Ollama أولاً.`
    );
  }

  const match = matchInstalledOllamaModel(probe.models, targetModel, [
    'qwen-ar-gec',
    'ar-gec',
    'arabic-gec',
  ]);
  if (!match.installed) {
    throw new Error(
      `HTTP 404: نموذج «${targetModel}» (Qwen-Ar-GEC) غير مثبّت في Ollama المحلي. ثبّت نموذج Qwen-Ar-GEC أو حدّد اسمه في OLLAMA_TASHKEEL_MODEL.`
    );
  }

  const rawText = await callWithRetry(async () => {
    const res = await withTimeout(
      (signal) =>
        fetch(`${ollamaRoot.rootUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            model: match.matchedModel,
            stream: false,
            options: { temperature: 0 },
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: masked.maskedText },
            ],
          }),
        }),
      PROCESSING_TIMEOUT_MS,
      'التشكيل عبر Qwen-Ar-GEC المحلي'
    );

    const raw = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${raw.slice(0, 260)}`);
    }
    const parsed = JSON.parse(raw) as unknown;
    return extractChatCompletionText(parsed);
  }, 1);

  const cleaned = stripOuterMarkdownFences(rawText).trim();
  const restored = masked.restoreDetailed(cleaned || masked.maskedText);

  return {
    diacritizedText: restored.text,
    modelUsed: match.matchedModel,
    engineUsed: 'qwen_ar_gec',
    protectedQuranCount: masked.protectedQuranCount,
    protectedMasoomCount: masked.protectedMasoomCount,
    unrestoredCount: restored.unrestoredCount,
    latencyMs: Date.now() - startedAt,
  };
}
