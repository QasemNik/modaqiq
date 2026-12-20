import { ModelResponseFormatError } from './errors';

/**
 * Strips <think>...</think> reasoning blocks emitted by local reasoning models
 * so downstream JSON/text parsers see only the final answer.
 */
export function stripReasoningTags(text: string): string {
  const withoutThink = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  return withoutThink || text.trim();
}

/**
 * Removes a single outer Markdown code fence (```json / ```markdown / ```).
 */
export function stripOuterMarkdownFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(
    /^```(?:markdown|md|text|arabic|json)?\s*\n?([\s\S]*?)\n?```$/i
  );
  return fenced ? fenced[1].trim() : trimmed;
}

/**
 * Extracts text across varied OpenAI-compatible and Ollama response formats:
 * - choices[0].message.content (string or array of content parts)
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

  if (data.message && typeof data.message === 'object') {
    const msg = data.message as Record<string, unknown>;
    const fromNative = readContentField(msg.content);
    if (fromNative.trim()) return stripReasoningTags(fromNative);
  }

  if (typeof data.response === 'string' && data.response.trim()) {
    return stripReasoningTags(data.response);
  }
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return stripReasoningTags(data.output_text);
  }

  return '';
}

/**
 * Safely parses JSON model output, tolerating reasoning blocks, Markdown fences,
 * and leading/trailing prose around a single JSON object.
 */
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

/**
 * Detects HTTP 400/422 errors indicating that a model/endpoint does not support strict JSON Mode.
 */
export function isJsonModeUnsupportedError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  const hasBadStatus =
    msg.includes('400') || msg.includes('422') || msg.includes('invalid_argument');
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
