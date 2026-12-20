import { OcrEngineId } from '../../types';
import { OcrEngineAdapter } from '../adapters/types';
import { resolvePythonOcrConfig } from '../config';
import {
  callWithRetry,
  isBlockedMetadataHost,
  OCR_TIMEOUT_MS,
  withTimeout,
} from '../errors';
import { stripOuterMarkdownFences } from '../json-utils';

export async function probePythonOcrHealth(rootUrl: string): Promise<{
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

export async function callPythonFastApiOcr(params: {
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

function createPythonOcrAdapter(
  engineId: Extract<OcrEngineId, 'python_surya' | 'python_paddle'>,
  targetBackend: 'surya' | 'paddleocr'
): OcrEngineAdapter {
  return {
    id: engineId,
    isLocal: true,
    category: 'local_python',
    async extractText(params) {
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
    },
  };
}

export const pythonSuryaOcrAdapter = createPythonOcrAdapter('python_surya', 'surya');
export const pythonPaddleOcrAdapter = createPythonOcrAdapter(
  'python_paddle',
  'paddleocr'
);
