import { ClassifiedAiError } from '../types';

/** Explicit timeouts (ms) separating quick connection checks from full document processing */
export const CONNECTION_TEST_TIMEOUT_MS = 15_000;
export const PROCESSING_TIMEOUT_MS = 45_000;
export const OCR_TIMEOUT_MS = 50_000;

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

export class ModelResponseFormatError extends SyntaxError {
  constructor(message: string) {
    super(message);
    this.name = 'ModelResponseFormatError';
  }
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
export function extractHttpStatusCode(error: unknown, rawMessage: string): number | null {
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
export async function withTimeout<T>(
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

export function isTransientError(error: unknown): boolean {
  return classifyAiProviderError(error).retryable;
}

export async function callWithRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 2
): Promise<T> {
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
