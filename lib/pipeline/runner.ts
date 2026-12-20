export interface SkippedParagraphEntry {
  index: number;
  id?: string;
  reason: string;
}

export interface ProofreadApiEnvelope<T> {
  error?: string;
  skippedParagraphs?: SkippedParagraphEntry[];
  results?: T[];
}

/**
 * Executes a POST /api/proofread request with automatic Retry-After pacing on HTTP 429,
 * honoring caller AbortSignal cleanly during retry delays.
 */
export async function fetchProofreadWithPacing(
  payload: Record<string, unknown>,
  signal?: AbortSignal
): Promise<Response> {
  const execute = () =>
    fetch('/api/proofread', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

  const res = await execute();
  if (res.status === 429) {
    const retryHeader = Number.parseInt(
      res.headers.get('Retry-After') || '3',
      10
    );
    const waitMs = Math.min(
      10_000,
      Math.max(1500, (Number.isFinite(retryHeader) ? retryHeader : 3) * 1000)
    );
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, waitMs);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    return execute();
  }
  return res;
}

/**
 * Safely parses a /api/proofread response envelope and extracts structured errors
 * and skippedParagraphs metadata consistently across batch and single-paragraph calls.
 */
export async function parseProofreadResponseEnvelope<T>(
  res: Response,
  invalidJsonMessage: string,
  fallbackErrorMessage: string
): Promise<ProofreadApiEnvelope<T>> {
  const rawBody = await res.text();
  let data: ProofreadApiEnvelope<T> = {};
  try {
    data = rawBody ? (JSON.parse(rawBody) as ProofreadApiEnvelope<T>) : {};
  } catch {
    throw new Error(invalidJsonMessage);
  }
  if (!res.ok) {
    throw new Error(data.error || fallbackErrorMessage);
  }
  return data;
}
