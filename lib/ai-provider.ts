import { Schema } from '@google/genai';
import {
  AiProviderType,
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
import {
  classifyAiProviderError,
  CONNECTION_TEST_TIMEOUT_MS,
  isBlockedMetadataHost,
  ModelResponseFormatError,
  OCR_TIMEOUT_MS,
  PROCESSING_TIMEOUT_MS,
  sanitizeErrorDetail,
} from './ai/errors';
import {
  DEFAULT_OLLAMA_GEC_MODEL,
  DEFAULT_OLLAMA_TASHKEEL_MODEL,
  getDefaultServerProvider,
  resolveEffectiveProviderType,
  resolveGeminiConfig,
  resolveOllamaGecConfig,
  resolveOllamaRootUrl,
  resolveProviderExecutionOrder,
  resolvePythonOcrConfig,
  sanitizeOcrEngineId,
  sanitizePreferredProvider,
  toPublicStatus,
} from './ai/config';
import {
  extractChatCompletionText,
  parseSafeJson,
} from './ai/json-utils';
import {
  buildTashkeelSystemPrompt,
  maskQuranQuotesForTashkeel,
} from './ai/tashkeel';
import {
  matchInstalledOllamaModel,
  probeLocalOllamaModels,
  QWEN_AR_GEC_SYSTEM_PROMPT,
  runNativeQwenArGecText,
} from './ai/providers/ollama';
import { probePythonOcrHealth } from './ai/providers/python-ocr';
import {
  getOcrAdapter,
  getStructuredAdapter,
  getTashkeelAdapter,
} from './ai/registry';
import type { ConnectionTestOutcome } from './ai/adapters/types';

export {
  buildTashkeelSystemPrompt,
  classifyAiProviderError,
  CONNECTION_TEST_TIMEOUT_MS,
  extractChatCompletionText,
  isBlockedMetadataHost,
  maskQuranQuotesForTashkeel,
  ModelResponseFormatError,
  OCR_TIMEOUT_MS,
  parseSafeJson,
  PROCESSING_TIMEOUT_MS,
  QWEN_AR_GEC_SYSTEM_PROMPT,
  runNativeQwenArGecText,
  sanitizeErrorDetail,
  sanitizeOcrEngineId,
  sanitizePreferredProvider,
};

/**
 * Returns non-secret server AI configuration metadata, safe for UI inspection.
 */
export function getServerAiConfigStatus(
  preferredProvider: PreferredAiProvider = 'auto'
): ServerAiStatus {
  const defaultProvider = getDefaultServerProvider();
  const geminiCfg = resolveGeminiConfig();
  const ollamaGecCfg = resolveOllamaGecConfig();

  const byType = {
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
 * Async variant that also probes local Ollama (/api/tags) to verify live availability.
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

  const activeMeta = providers[base.provider];

  return {
    ...base,
    model: activeMeta.model,
    configured: activeMeta.configured,
    providers,
  };
}

/**
 * Executes structured JSON generation via the unified provider adapter registry,
 * honoring privacy-first opt-in fallback order.
 */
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
    const cfg = order[i];
    const adapter = getStructuredAdapter(cfg.provider);
    try {
      return await adapter.generateStructuredJson<T>(cfg, params);
    } catch (error) {
      lastError = error;
      if (i < order.length - 1) {
        continue;
      }
    }
  }
  throw lastError;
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

  const nuqtaTarget =
    (process.env.OLLAMA_NUQTA_MODEL ?? '').trim() || 'nuqta-arabic-ocr';
  const qariTarget = (process.env.OLLAMA_QARI_MODEL ?? '').trim() || 'qari-ocr';
  const gemma4Target =
    (process.env.OLLAMA_GEMMA4_MODEL ?? '').trim() || 'gemma4';

  const nuqtaMatch = matchInstalledOllamaModel(ollamaProbe.models, nuqtaTarget, [
    'nuqta',
  ]);
  const qariMatch = matchInstalledOllamaModel(ollamaProbe.models, qariTarget, [
    'qari',
  ]);
  const gemma4Match = matchInstalledOllamaModel(
    ollamaProbe.models,
    gemma4Target,
    ['gemma4', 'gemma-4']
  );

  const hasSurya =
    pythonProbe.reachable && pythonProbe.installedBackends.includes('surya');
  const hasPaddle =
    pythonProbe.reachable && pythonProbe.installedBackends.includes('paddleocr');

  const engines: OcrEngineStatusItem[] = [
    {
      id: 'gemini',
      label: 'Google Gemini (مباشر)',
      shortLabel: 'Gemini',
      category: 'cloud',
      description:
        'استخراج سحابي عالي الدقة للصور وملفات PDF العربية مع حفظ التشكيل والهوامش.',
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
      description:
        'نموذج عربي خفيف وأوفلاين للأجهزة المحدودة مع حفظ التشكيل المرئي.',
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
      description:
        'أوفلاين متخصّص في دقة الحركات والتشكيل التراثي والكتب الكلاسيكية.',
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
      description:
        'نموذج بصري محلي متكامل (أوفلاين) للنصوص العربية والهوامش المعقّدة.',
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
      description:
        'خدمة بايثون مؤسسية أوفلاين مع معالجة مسبقة للصور وتفكيك أعمدة الكتب العربية.',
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
      description:
        'محرّك PaddleOCR عربي سريع أوفلاين للخوادم المؤسسية عبر واجهة FastAPI.',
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
      model: pythonProbe.cudaAvailable
        ? 'paddleocr-ar (GPU)'
        : 'paddleocr-ar (CPU)',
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
  const primaryAdapter = getOcrAdapter(params.engineId);
  if (!primaryAdapter) {
    throw new Error('محرّك استخراج النصوص (OCR) المختار غير مدعوم.');
  }

  try {
    return await primaryAdapter.extractText(params);
  } catch (primaryError) {
    if (!params.enableProviderFallback) {
      throw primaryError;
    }

    if (params.engineId !== 'gemini' && resolveGeminiConfig().configured) {
      const geminiAdapter = getOcrAdapter('gemini');
      if (geminiAdapter) {
        try {
          return await geminiAdapter.extractText(params);
        } catch {
          // Fall through to original error
        }
      }
    }
    throw primaryError;
  }
}

export function isEffectiveProviderOllamaGec(
  preferredProvider: PreferredAiProvider = 'auto'
): boolean {
  const status = getServerAiConfigStatus(preferredProvider);
  return status.provider === 'ollama_gec';
}

export async function testServerAiConnection(
  preferredProvider: PreferredAiProvider = 'auto'
): Promise<ConnectionTestOutcome> {
  const status = await getServerAiConfigStatusAsync(preferredProvider);
  const targetType: AiProviderType = status.provider;
  return getStructuredAdapter(targetType).testConnection(status);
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

  const adapter = getTashkeelAdapter(params.engine);
  const result = await adapter.diacritize({
    maskedText: masked.maskedText,
    systemPrompt,
    level: params.level,
  });

  const restored = masked.restoreDetailed(result.rawText || masked.maskedText);

  return {
    diacritizedText: restored.text,
    modelUsed: result.modelUsed,
    engineUsed: result.engineUsed,
    protectedQuranCount: masked.protectedQuranCount,
    protectedMasoomCount: masked.protectedMasoomCount,
    unrestoredCount: restored.unrestoredCount,
    latencyMs: Date.now() - startedAt,
  };
}
