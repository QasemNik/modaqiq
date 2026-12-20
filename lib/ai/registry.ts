import { AiProviderType, OcrEngineId, TashkeelEngineId } from '../types';
import {
  OcrEngineAdapter,
  StructuredAiAdapter,
  TashkeelAdapter,
} from './adapters/types';
import {
  geminiOcrAdapter,
  geminiStructuredAdapter,
  geminiTashkeelAdapter,
} from './providers/gemini';
import {
  ollamaGemma4OcrAdapter,
  ollamaNuqtaOcrAdapter,
  ollamaQariOcrAdapter,
  ollamaStructuredAdapter,
  ollamaTashkeelAdapter,
} from './providers/ollama';
import {
  pythonPaddleOcrAdapter,
  pythonSuryaOcrAdapter,
} from './providers/python-ocr';

const STRUCTURED_ADAPTERS: Record<AiProviderType, StructuredAiAdapter> = {
  gemini: geminiStructuredAdapter,
  ollama_gec: ollamaStructuredAdapter,
};

const OCR_ADAPTERS: Record<OcrEngineId, OcrEngineAdapter> = {
  gemini: geminiOcrAdapter,
  ollama_nuqta: ollamaNuqtaOcrAdapter,
  ollama_qari: ollamaQariOcrAdapter,
  ollama_gemma4: ollamaGemma4OcrAdapter,
  python_surya: pythonSuryaOcrAdapter,
  python_paddle: pythonPaddleOcrAdapter,
};

const TASHKEEL_ADAPTERS: Record<TashkeelEngineId, TashkeelAdapter> = {
  gemini: geminiTashkeelAdapter,
  qwen_ar_gec: ollamaTashkeelAdapter,
};

export function getStructuredAdapter(
  provider: AiProviderType
): StructuredAiAdapter {
  return STRUCTURED_ADAPTERS[provider];
}

export function getOcrAdapter(engineId: OcrEngineId): OcrEngineAdapter | undefined {
  return OCR_ADAPTERS[engineId];
}

export function getTashkeelAdapter(
  engineId: TashkeelEngineId
): TashkeelAdapter {
  return TASHKEEL_ADAPTERS[engineId] ?? ollamaTashkeelAdapter;
}

export function listRegisteredStructuredAdapters(): StructuredAiAdapter[] {
  return Object.values(STRUCTURED_ADAPTERS);
}

export function listRegisteredOcrAdapters(): OcrEngineAdapter[] {
  return Object.values(OCR_ADAPTERS);
}
