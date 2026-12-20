import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { ReasoningDepth, ServerAiStatus } from '../../types';
import {
  ConnectionTestOutcome,
  OcrEngineAdapter,
  StructuredAiAdapter,
  StructuredGenerationRequest,
  TashkeelAdapter,
} from '../adapters/types';
import {
  DEFAULT_GEMINI_MODEL,
  resolveGeminiConfig,
  ResolvedProviderConfig,
} from '../config';
import {
  callWithRetry,
  classifyAiProviderError,
  CONNECTION_TEST_TIMEOUT_MS,
  OCR_TIMEOUT_MS,
  PROCESSING_TIMEOUT_MS,
  withTimeout,
} from '../errors';
import {
  isJsonModeUnsupportedError,
  parseSafeJson,
  stripOuterMarkdownFences,
} from '../json-utils';

export function getGeminiClient(apiKey: string): GoogleGenAI {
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

export function buildGeminiThinkingConfig(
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

export async function runGeminiStructuredJson<T>(
  cfg: ResolvedProviderConfig,
  params: StructuredGenerationRequest
): Promise<T> {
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
    const classified = classifyAiProviderError(err, {
      model: cfg.model,
      host: cfg.host,
    });
    if (cfg.model !== DEFAULT_GEMINI_MODEL && classified.code === 'HTTP_404') {
      return await runGeminiWithModel(DEFAULT_GEMINI_MODEL, true);
    }
    throw err;
  }
}

export async function testGeminiConnection(
  status: ServerAiStatus
): Promise<ConnectionTestOutcome> {
  const cfg = resolveGeminiConfig();
  const startedAt = Date.now();

  if (!cfg.configured) {
    return {
      ok: false,
      testedProvider: 'gemini',
      latencyMs: 0,
      status,
      httpStatus: 503,
      errorCode: 'NOT_CONFIGURED',
      errorTitle: 'مفتاح GEMINI_API_KEY غير مضبوط',
      message: 'مفتاح GEMINI_API_KEY غير مُعرّف في متغيرات بيئة الخادم (.env.local).',
      errorHint:
        'أضف مفتاح Google AI Studio المجاني في .env.local على الخادم ثم أعد التشغيل.',
      errorDetails: 'Missing GEMINI_API_KEY in server environment',
    };
  }

  try {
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
      testedProvider: 'gemini',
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
      testedProvider: 'gemini',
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

export const geminiStructuredAdapter: StructuredAiAdapter = {
  id: 'gemini',
  isLocal: false,
  resolveConfig: resolveGeminiConfig,
  generateStructuredJson: runGeminiStructuredJson,
  testConnection: testGeminiConnection,
};

export const geminiOcrAdapter: OcrEngineAdapter = {
  id: 'gemini',
  isLocal: false,
  category: 'cloud',
  async extractText(params) {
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
  },
};

export const geminiTashkeelAdapter: TashkeelAdapter = {
  id: 'gemini',
  isLocal: false,
  async diacritize(params) {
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
              contents: params.maskedText,
              config: {
                systemInstruction: params.systemPrompt,
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            }),
          PROCESSING_TIMEOUT_MS,
          `التشكيل عبر ${geminiCfg.model}`
        ),
      1
    );
    return {
      rawText: stripOuterMarkdownFences(response.text ?? '').trim(),
      modelUsed: geminiCfg.model,
      engineUsed: 'gemini',
    };
  },
};
