import {
  AiProviderType,
  OcrEngineId,
  PreferredAiProvider,
  ProviderEndpointStatus,
} from '../types';
import { isBlockedMetadataHost } from './errors';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_OLLAMA_GEC_MODEL = 'qwen2.5';
export const DEFAULT_OLLAMA_TASHKEEL_MODEL = 'qwen-ar-gec';

export interface ResolvedProviderConfig {
  provider: AiProviderType;
  model: string;
  baseUrl: string;
  apiKey: string;
  configured: boolean;
  isLocal: boolean;
  host: string;
  label: string;
}

const VALID_OCR_ENGINES = new Set<OcrEngineId>([
  'gemini',
  'ollama_nuqta',
  'ollama_qari',
  'ollama_gemma4',
  'python_surya',
  'python_paddle',
]);

export function getDefaultServerProvider(): AiProviderType {
  const rawProvider = (process.env.AI_PROVIDER ?? '').trim().toLowerCase();
  if (
    rawProvider === 'ollama_gec' ||
    rawProvider === 'ollama' ||
    rawProvider === 'qwen2.5' ||
    rawProvider === 'qwen-ar-gec'
  ) {
    return 'ollama_gec';
  }
  return 'gemini';
}

export function sanitizeEndpointHost(urlStr: string): {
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

export function normalizeGeminiModelName(raw: string): string {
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
  if (
    cleaned === 'gemini-pro' ||
    cleaned.startsWith('gemini-1.') ||
    cleaned.startsWith('gemini-2.')
  ) {
    return DEFAULT_GEMINI_MODEL;
  }
  if (!/^gemini-[a-z0-9.-]+$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function resolveOllamaRootUrl(): {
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

export function resolvePythonOcrConfig(): {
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

export function resolveGeminiConfig(): ResolvedProviderConfig {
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

export function resolveOllamaGecConfig(): ResolvedProviderConfig {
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

export function toPublicStatus(cfg: ResolvedProviderConfig): ProviderEndpointStatus {
  return {
    provider: cfg.provider,
    label: cfg.label,
    model: cfg.model,
    endpointHost: cfg.host,
    configured: cfg.configured,
    isLocalEndpoint: cfg.isLocal,
  };
}

export function sanitizePreferredProvider(raw: unknown): PreferredAiProvider {
  if (raw === 'gemini' || raw === 'ollama_gec' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

export function sanitizeOcrEngineId(raw: unknown): OcrEngineId {
  if (typeof raw === 'string' && VALID_OCR_ENGINES.has(raw as OcrEngineId)) {
    return raw as OcrEngineId;
  }
  return 'gemini';
}

export function resolveEffectiveProviderType(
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

export function resolveProviderExecutionOrder(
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
