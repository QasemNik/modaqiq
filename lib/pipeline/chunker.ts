import { PreferredAiProvider } from '../types';

export const AI_CHUNK_SIZE = 4;
export const AI_CLOUD_CONCURRENCY = 3;
export const MAX_CHARS_PER_CHUNK = 1800;

export function getPipelineConcurrencyConfig(
  strictPrivacyMode: boolean,
  preferredProvider: PreferredAiProvider
): { concurrency: number; staggerMs: number; isLocalOllama: boolean } {
  const isLocalOllama =
    strictPrivacyMode || preferredProvider === 'ollama_gec';
  return {
    isLocalOllama,
    concurrency: isLocalOllama ? 1 : AI_CLOUD_CONCURRENCY,
    staggerMs: isLocalOllama ? 0 : 180,
  };
}

/**
 * Splits paragraphs into balanced chunks respecting both item count and character budgets.
 */
export function buildParagraphChunks<T>(
  items: T[],
  getText: (item: T) => string,
  maxItems: number = AI_CHUNK_SIZE,
  maxChars: number = MAX_CHARS_PER_CHUNK
): T[][] {
  const chunks: T[][] = [];
  let currentChunk: T[] = [];
  let currentChars = 0;

  for (const item of items) {
    const len = getText(item).length;
    if (
      currentChunk.length > 0 &&
      (currentChunk.length >= maxItems || currentChars + len > maxChars)
    ) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentChars = 0;
    }
    currentChunk.push(item);
    currentChars += len;
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }
  return chunks;
}

/**
 * Executes indexed async tasks with bounded concurrency, optional startup staggering,
 * and fail-fast cancellation propagation via AbortController.
 */
export async function runChunksWithBoundedConcurrency<T>(
  count: number,
  concurrency: number,
  signal: AbortSignal,
  staggerMs: number,
  task: (index: number, attemptSignal: AbortSignal) => Promise<T>,
  onChunkDone: (index: number, result: T) => void
): Promise<void> {
  if (count === 0) return;
  const effectiveConcurrency = Math.max(1, Math.min(concurrency, count));
  const internalAbort = new AbortController();
  const onOuterAbort = () => internalAbort.abort(signal.reason);

  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  signal.addEventListener('abort', onOuterAbort, { once: true });

  let nextIndex = 0;
  let firstError: unknown = null;
  let hasError = false;

  const worker = async (workerId: number) => {
    if (workerId > 0 && staggerMs > 0) {
      await new Promise<void>((resolve, reject) => {
        if (internalAbort.signal.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        const timer = setTimeout(resolve, workerId * staggerMs);
        const onAbort = () => {
          clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        };
        internalAbort.signal.addEventListener('abort', onAbort, { once: true });
      });
    }

    while (!hasError && !internalAbort.signal.aborted) {
      const idx = nextIndex++;
      if (idx >= count) break;
      try {
        const result = await task(idx, internalAbort.signal);
        if (hasError || internalAbort.signal.aborted) break;
        onChunkDone(idx, result);
      } catch (err) {
        if (!hasError) {
          hasError = true;
          firstError = err;
          internalAbort.abort();
        }
        break;
      }
    }
  };

  try {
    await Promise.all(
      Array.from({ length: effectiveConcurrency }, (_, w) => worker(w))
    );
  } finally {
    signal.removeEventListener('abort', onOuterAbort);
  }

  if (hasError) {
    throw firstError;
  }
}
