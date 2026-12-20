import { OcrEngineId, ServerAiStatus } from '../../types';
import {
  ConnectionTestOutcome,
  OcrEngineAdapter,
  StructuredAiAdapter,
  StructuredGenerationRequest,
  TashkeelAdapter,
} from '../adapters/types';
import {
  DEFAULT_OLLAMA_GEC_MODEL,
  DEFAULT_OLLAMA_TASHKEEL_MODEL,
  resolveOllamaGecConfig,
  resolveOllamaRootUrl,
  ResolvedProviderConfig,
} from '../config';
import {
  callWithRetry,
  classifyAiProviderError,
  CONNECTION_TEST_TIMEOUT_MS,
  isBlockedMetadataHost,
  ModelResponseFormatError,
  OCR_TIMEOUT_MS,
  PROCESSING_TIMEOUT_MS,
  withTimeout,
} from '../errors';
import {
  extractChatCompletionText,
  isJsonModeUnsupportedError,
  parseSafeJson,
  stripOuterMarkdownFences,
} from '../json-utils';

export const QWEN_AR_GEC_SYSTEM_PROMPT =
  'صحّح الأخطاء النحوية والصرفية والإملائية فقط إن وُجدت. لا تُغيّر أي كلمة أو اسم أو رقم أو بنية جملة إلا لتصحيح خطأ لغوي واضح. إذا لم يكن هناك خطأ، أعد إنتاج النص كما هو تماماً دون شروحات أو مقدمات أو تكرار.';

export async function probeLocalOllamaModels(rootUrl: string): Promise<{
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

export function matchInstalledOllamaModel(
  installed: string[],
  configuredName: string,
  keywords: string[]
): { matchedModel: string; installed: boolean } {
  const lowerCfg = configuredName.toLowerCase();
  const exact = installed.find(
    (m) =>
      m.toLowerCase() === lowerCfg || m.toLowerCase().startsWith(`${lowerCfg}:`)
  );
  if (exact) return { matchedModel: exact, installed: true };

  const fuzzy = installed.find((m) => {
    const low = m.toLowerCase();
    return keywords.some((k) => low.includes(k));
  });
  if (fuzzy) return { matchedModel: fuzzy, installed: true };

  return { matchedModel: configuredName, installed: false };
}

export async function callLocalOllamaJson(params: {
  baseUrl: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  timeoutMs?: number;
}): Promise<string> {
  const parsedUrl = new URL(params.baseUrl);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error(
      'بروتوكول OLLAMA_BASE_URL غير مدعوم؛ يجب أن يبدأ بـ http:// أو https://'
    );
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

export async function callLocalOllamaVisionOcr(params: {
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
    throw new Error(
      'بروتوكول عنوان الخادم غير مدعوم؛ يجب أن يبدأ بـ http:// أو https://'
    );
  }
  if (isBlockedMetadataHost(parsedUrl.hostname)) {
    throw new Error('عنوان الخادم المضبوط غير مسموح به لأسباب أمنية.');
  }

  const endpoint = `${params.baseUrl}/chat/completions`;
  const dataUrl = `data:${params.mimeType};base64,${params.base64Data}`;

  const performFetch = async () => {
    const res = await withTimeout(
      (signal) =>
        fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
                  { type: 'image_url', image_url: { url: dataUrl } },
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
            options: { temperature: 0 },
            messages: [
              {
                role: 'system',
                content: `${QWEN_AR_GEC_SYSTEM_PROMPT}${glossaryNote}`,
              },
              { role: 'user', content: params.text },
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

export async function runOllamaStructuredJson<T>(
  cfg: ResolvedProviderConfig,
  params: StructuredGenerationRequest
): Promise<T> {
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

export async function testOllamaConnection(
  status: ServerAiStatus
): Promise<ConnectionTestOutcome> {
  const startedAt = Date.now();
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
      errorHint:
        'شغّل تطبيق Ollama على جهازك وتأكّد من عمله على المنفذ 11434 ثم أعد الاختبار.',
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
      errorHint:
        'ثبّت نموذج Qwen 2.5 في Ollama محلياً (مثل ollama pull qwen2.5) ثم أعد الاختبار.',
      errorDetails: `Model not found in local Ollama tags: ${gecStatus.model}`,
    };
  }
  try {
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

export const ollamaStructuredAdapter: StructuredAiAdapter = {
  id: 'ollama_gec',
  isLocal: true,
  resolveConfig: resolveOllamaGecConfig,
  generateStructuredJson: runOllamaStructuredJson,
  testConnection: testOllamaConnection,
};

function createOllamaOcrAdapter(
  engineId: Extract<OcrEngineId, 'ollama_nuqta' | 'ollama_qari' | 'ollama_gemma4'>,
  envKey: string,
  defaultModel: string,
  keywords: string[]
): OcrEngineAdapter {
  return {
    id: engineId,
    isLocal: true,
    category: 'local_ollama',
    async extractText(params) {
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

      const targetEnvModel = (process.env[envKey] ?? '').trim() || defaultModel;
      const matched = matchInstalledOllamaModel(
        probe.models,
        targetEnvModel,
        keywords
      );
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
    },
  };
}

export const ollamaNuqtaOcrAdapter = createOllamaOcrAdapter(
  'ollama_nuqta',
  'OLLAMA_NUQTA_MODEL',
  'nuqta-arabic-ocr',
  ['nuqta']
);
export const ollamaQariOcrAdapter = createOllamaOcrAdapter(
  'ollama_qari',
  'OLLAMA_QARI_MODEL',
  'qari-ocr',
  ['qari']
);
export const ollamaGemma4OcrAdapter = createOllamaOcrAdapter(
  'ollama_gemma4',
  'OLLAMA_GEMMA4_MODEL',
  'gemma4',
  ['gemma4', 'gemma-4']
);

export const ollamaTashkeelAdapter: TashkeelAdapter = {
  id: 'qwen_ar_gec',
  isLocal: true,
  async diacritize(params) {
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
                { role: 'system', content: params.systemPrompt },
                { role: 'user', content: params.maskedText },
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

    return {
      rawText: stripOuterMarkdownFences(rawText).trim(),
      modelUsed: match.matchedModel,
      engineUsed: 'qwen_ar_gec',
    };
  },
};
