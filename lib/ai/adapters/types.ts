import { Schema } from '@google/genai';
import {
  AiProviderType,
  ClassifiedAiError,
  OcrEngineId,
  ReasoningDepth,
  ServerAiStatus,
  TashkeelEngineId,
  TashkeelLevel,
} from '../../types';
import { ResolvedProviderConfig } from '../config';

export interface StructuredGenerationRequest {
  systemInstruction: string;
  userPrompt: string;
  responseSchema: Schema;
  reasoningDepth: ReasoningDepth;
}

export interface ConnectionTestOutcome {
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
}

/**
 * Shared adapter contract for structured JSON proofreading providers.
 */
export interface StructuredAiAdapter {
  readonly id: AiProviderType;
  readonly isLocal: boolean;
  resolveConfig: () => ResolvedProviderConfig;
  generateStructuredJson: <T>(
    cfg: ResolvedProviderConfig,
    params: StructuredGenerationRequest
  ) => Promise<T>;
  testConnection: (status: ServerAiStatus) => Promise<ConnectionTestOutcome>;
}

export interface OcrExtractionRequest {
  systemInstruction: string;
  userPrompt: string;
  mimeType: string;
  base64Data: string;
  dpi?: number;
  grayscale?: boolean;
  enhanceContrast?: boolean;
}

export interface OcrExtractionResult {
  text: string;
  engineUsed: OcrEngineId;
  modelUsed: string;
}

/**
 * Shared adapter contract for Arabic OCR engines (cloud or local).
 */
export interface OcrEngineAdapter {
  readonly id: OcrEngineId;
  readonly isLocal: boolean;
  readonly category: 'cloud' | 'local_ollama' | 'local_python';
  extractText: (params: OcrExtractionRequest) => Promise<OcrExtractionResult>;
}

export interface TashkeelRequest {
  maskedText: string;
  systemPrompt: string;
  level: TashkeelLevel;
}

export interface TashkeelAdapterResult {
  rawText: string;
  modelUsed: string;
  engineUsed: TashkeelEngineId;
}

/**
 * Shared adapter contract for Arabic diacritization («التشكيل») engines.
 */
export interface TashkeelAdapter {
  readonly id: TashkeelEngineId;
  readonly isLocal: boolean;
  diacritize: (params: TashkeelRequest) => Promise<TashkeelAdapterResult>;
}
