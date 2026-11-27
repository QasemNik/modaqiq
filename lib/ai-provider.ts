import { GoogleGenAI, Schema, ThinkingLevel } from '@google/genai';
import {
  AiProviderType,
  PreferredAiProvider,
  ProviderEndpointStatus,
  ReasoningDepth,
  ServerAiStatus,
} from './types';

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const DEFAULT_OPENAI_COMPAT_MODEL = 'gpt-4o';

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  '100.100.100.200',
]);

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
  const rawProvider = (process.env.AI_PROVIDER ?? 'openai_compatible')
    .trim()
    .toLowerCase();
  return rawProvider === 'gemini' ? 'gemini' : 'openai_compatible';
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
    const hostname = parsed.hostname.toLowerCase();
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

function resolveOpenAiCompatConfig(): ResolvedProviderConfig {
  const baseUrl = (process.env.AI_BASE_URL ?? '').trim().replace(/\/+$/, '');
  const model = (process.env.AI_MODEL ?? '').trim() || DEFAULT_OPENAI_COMPAT_MODEL;
  const apiKey = (process.env.AI_API_KEY ?? '').trim();
  const { host, isLocal, validHttpUrl } = sanitizeEndpointHost(baseUrl);

  return {
    provider: 'openai_compatible',
    model,
    baseUrl,
    apiKey,
    configured: validHttpUrl && Boolean(model) && (isLocal || Boolean(apiKey)),
    isLocal,
    host,
    label: isLocal
      ? 'خادم محلي متوافق مع OpenAI (أوفلاين — مثل Ollama)'
      : 'خادم متوافق مع OpenAI (مثل GapGPT / بوابة وسيطة)',
  };
}

function resolveGeminiConfig(): ResolvedProviderConfig {
  const explicitGeminiModel = (process.env.GEMINI_MODEL ?? '').trim();
  const sharedAiModel = (process.env.AI_MODEL ?? '').trim();
  // Never accidentally send a non-Gemini model (e.g. gpt-4o) to the Google Gemini SDK
  const model =
    explicitGeminiModel ||
    (sharedAiModel.toLowerCase().startsWith('gemini') ? sharedAiModel : '') ||
    DEFAULT_GEMINI_MODEL;
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();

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
  return new GoogleGenAI({ apiKey });
}

export function sanitizePreferredProvider(raw: unknown): PreferredAiProvider {
  if (raw === 'gemini' || raw === 'openai_compatible' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

function resolveProviderExecutionOrder(
  preferredProvider: PreferredAiProvider,
  enableFallback: boolean
): ResolvedProviderConfig[] {
  const openAiCfg = resolveOpenAiCompatConfig();
  const geminiCfg = resolveGeminiConfig();

  const primaryType: AiProviderType =
    preferredProvider === 'auto' ? getDefaultServerProvider() : preferredProvider;

  const primary = primaryType === 'gemini' ? geminiCfg : openAiCfg;
  const secondary = primaryType === 'gemini' ? openAiCfg : geminiCfg;

  if (!enableFallback) {
    return [primary];
  }

  // If primary is not configured on the server but secondary is, run secondary directly
  if (!primary.configured && secondary.configured) {
    return [secondary];
  }

  if (secondary.configured) {
    return [primary, secondary];
  }

  return [primary];
}

/**
 * Returns non-secret server AI configuration metadata for both providers, safe for UI inspection.
 */
export function getServerAiConfigStatus(
  preferredProvider: PreferredAiProvider = 'auto'
): ServerAiStatus {
  const defaultProvider = getDefaultServerProvider();
  const openAiCfg = resolveOpenAiCompatConfig();
  const geminiCfg = resolveGeminiConfig();

  const activeType: AiProviderType =
    preferredProvider === 'auto' ? defaultProvider : preferredProvider;
  const activeCfg = activeType === 'gemini' ? geminiCfg : openAiCfg;

  return {
    defaultProvider,
    provider: activeCfg.provider,
    providerLabel: activeCfg.label,
    model: activeCfg.model,
    endpointHost: activeCfg.host,
    configured: activeCfg.configured,
    isLocalEndpoint: activeCfg.isLocal,
    providers: {
      openai_compatible: toPublicStatus(openAiCfg),
      gemini: toPublicStatus(geminiCfg),
    },
  };
}

function isTransientError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return (
    msg.includes('429') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('fetch failed')
  );
}

async function callWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  const delays = [1000, 2500];
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries && isTransientError(error)) {
        const delayMs = delays[attempt] ?? 2500;
        await new Promise((res) => setTimeout(res, delayMs));
        continue;
      }
      break;
    }
  }
  throw lastError;
}

export function parseSafeJson<T>(rawText: string | undefined): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) {
    throw new SyntaxError('EMPTY_MODEL_RESPONSE');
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
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new SyntaxError('JSON_PARSE_FAILED');
  }
}

async function callOpenAiCompatibleJson(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
}): Promise<string> {
  const parsedUrl = new URL(params.baseUrl);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('بروتوكول AI_BASE_URL غير مدعوم؛ يجب أن يبدأ بـ http:// أو https://');
  }
  if (BLOCKED_METADATA_HOSTS.has(parsedUrl.hostname.toLowerCase())) {
    throw new Error('عنوان الخادم المضبوط في AI_BASE_URL غير مسموح به لأسباب أمنية.');
  }

  const endpoint = `${params.baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.apiKey) {
    headers.Authorization = `Bearer ${params.apiKey}`;
  }

  const performFetch = async (includeResponseFormat: boolean) => {
    const payload: Record<string, unknown> = {
      model: params.model,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.userPrompt },
      ],
    };
    if (includeResponseFormat) {
      payload.response_format = { type: 'json_object' };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 260)}`);
    }

    const parsed = JSON.parse(text) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return parsed.choices?.[0]?.message?.content ?? '';
  };

  try {
    return await callWithRetry(() => performFetch(true));
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('400') && msg.toLowerCase().includes('response_format')) {
      return await callWithRetry(() => performFetch(false));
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
  if (cfg.provider === 'openai_compatible') {
    if (!cfg.baseUrl) {
      throw new Error(
        'تم اختيار الخادم المتوافق مع OpenAI لكن المتغير AI_BASE_URL غير مُعرّف في الخادم.'
      );
    }

    const rawText = await callOpenAiCompatibleJson({
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey,
      model: cfg.model,
      systemInstruction: `${params.systemInstruction}\n\nمهم جدّاً: أعد كائن JSON صالحاً فقط دون أي نص تمهيدي أو تعليق خارجه.`,
      userPrompt: params.userPrompt,
    });

    return parseSafeJson<T>(rawText);
  }

  const ai = getGeminiClient(cfg.apiKey);
  const thinkingConfig = buildGeminiThinkingConfig(cfg.model, params.reasoningDepth);

  const response = await callWithRetry(() =>
    ai.models.generateContent({
      model: cfg.model,
      contents: params.userPrompt,
      config: {
        systemInstruction: params.systemInstruction,
        ...(thinkingConfig ? { thinkingConfig } : {}),
        responseMimeType: 'application/json',
        responseSchema: params.responseSchema,
      },
    })
  );

  return parseSafeJson<T>(response.text);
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
  const fallback = params.enableProviderFallback ?? true;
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

export async function testServerAiConnection(
  preferredProvider: PreferredAiProvider = 'auto'
): Promise<{
  ok: boolean;
  testedProvider: AiProviderType;
  latencyMs: number;
  status: ServerAiStatus;
  message: string;
}> {
  const status = getServerAiConfigStatus(preferredProvider);
  const targetType: AiProviderType =
    preferredProvider === 'auto' ? status.defaultProvider : preferredProvider;
  const cfg =
    targetType === 'gemini' ? resolveGeminiConfig() : resolveOpenAiCompatConfig();
  const startedAt = Date.now();

  if (!cfg.configured) {
    return {
      ok: false,
      testedProvider: targetType,
      latencyMs: 0,
      status,
      message:
        targetType === 'openai_compatible'
          ? 'إعدادات خادم OpenAI-Compatible غير مكتملة في الخادم (تحقق من AI_BASE_URL و AI_API_KEY).'
          : 'مفتاح GEMINI_API_KEY غير مضبوط في بيئة الخادم.',
    };
  }

  try {
    if (cfg.provider === 'openai_compatible') {
      await callOpenAiCompatibleJson({
        baseUrl: cfg.baseUrl,
        apiKey: cfg.apiKey,
        model: cfg.model,
        systemInstruction: 'أجب بكائن JSON قصير جداً: {"status":"ok"}',
        userPrompt: 'اختبار اتصال',
      });
    } else {
      const ai = getGeminiClient(cfg.apiKey);
      const thinkingConfig = buildGeminiThinkingConfig(cfg.model, 'fast');
      await ai.models.generateContent({
        model: cfg.model,
        contents: 'أجب بكلمة: جاهز',
        config: thinkingConfig ? { thinkingConfig } : undefined,
      });
    }

    const latencyMs = Date.now() - startedAt;
    return {
      ok: true,
      testedProvider: targetType,
      latencyMs,
      status,
      message: `الاتصال ناجح مع «${cfg.model}» عبر ${cfg.host} (${latencyMs} مللي ثانية).`,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const rawMsg = err instanceof Error ? err.message : 'خطأ غير معروف';
    return {
      ok: false,
      testedProvider: targetType,
      latencyMs,
      status,
      message: `تعذّر الاتصال بـ «${cfg.model}»: ${rawMsg}`,
    };
  }
}
