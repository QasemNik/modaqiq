import {
  extractSourcesTable,
  runDeterministicRulesOnParagraphs,
} from './rule-engine';
import {
  OfflineGrammarAuditOptions,
  runOfflineGrammarAuditOnParagraphs,
} from './arabic-grammar-audit';
import {
  BookConsistencyReport,
  findSmartMatches,
  runBookConsistencyAudit,
  SmartFindOptions,
  SmartFindResult,
} from './book-tools';
import type {
  EditorialWorkerRequest,
  EditorialWorkerResponse,
  WorkerQuranVerifyResult,
} from './editorial.worker';
import {
  DocParagraph,
  EditorialEdit,
  EditorialRule,
  SourceTableEntry,
} from './types';

interface PendingTask {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

const MAX_CONSECUTIVE_WORKER_FAILURES = 3;
const WORKER_COOLDOWN_MS = 30_000;

let sharedWorker: Worker | null = null;
let consecutiveWorkerFailures = 0;
let workerCooldownUntil = 0;
let nextRequestId = 1;
const pendingTasks = new Map<number, PendingTask>();

function resetFailedWorker(workerToClose: Worker | null): void {
  if (workerToClose) {
    try {
      workerToClose.terminate();
    } catch {
      // Ignore termination error on already-closed worker
    }
  }
  if (sharedWorker === workerToClose) {
    sharedWorker = null;
  }
  consecutiveWorkerFailures += 1;
  if (consecutiveWorkerFailures >= MAX_CONSECUTIVE_WORKER_FAILURES) {
    workerCooldownUntil = Date.now() + WORKER_COOLDOWN_MS;
  }
  for (const [id, task] of pendingTasks.entries()) {
    pendingTasks.delete(id);
    task.reject(new Error('WORKER_FALLBACK'));
  }
}

function getEditorialWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (workerCooldownUntil > 0 && Date.now() < workerCooldownUntil) {
    return null;
  }
  if (workerCooldownUntil > 0 && Date.now() >= workerCooldownUntil) {
    // Cooldown expired — allow a fresh recovery attempt
    workerCooldownUntil = 0;
    consecutiveWorkerFailures = 0;
  }
  if (sharedWorker) return sharedWorker;

  try {
    const worker = new Worker(
      new URL('./editorial.worker.ts', import.meta.url),
      { type: 'module' }
    );
    worker.onmessage = (event: MessageEvent<EditorialWorkerResponse>) => {
      consecutiveWorkerFailures = 0;
      workerCooldownUntil = 0;
      const resp = event.data;
      const task = pendingTasks.get(resp.id);
      if (!task) return;
      pendingTasks.delete(resp.id);
      if (resp.ok) {
        task.resolve(resp.result);
      } else {
        task.reject(new Error(resp.error));
      }
    };
    worker.onerror = () => {
      // Gracefully terminate the failed worker, fall back to main thread, and allow later recovery
      resetFailedWorker(worker);
    };
    sharedWorker = worker;
    return worker;
  } catch {
    resetFailedWorker(null);
    return null;
  }
}

async function runInWorkerOrFallback<T>(
  requestWithoutId:
    | Omit<Extract<EditorialWorkerRequest, { type: 'run_rules' }>, 'id'>
    | Omit<Extract<EditorialWorkerRequest, { type: 'run_grammar_audit' }>, 'id'>
    | Omit<Extract<EditorialWorkerRequest, { type: 'consistency_audit' }>, 'id'>
    | Omit<Extract<EditorialWorkerRequest, { type: 'smart_find' }>, 'id'>,
  fallbackFn: () => T
): Promise<T> {
  const worker = getEditorialWorker();
  if (!worker) {
    return fallbackFn();
  }

  const id = nextRequestId++;
  try {
    return await new Promise<T>((resolve, reject) => {
      pendingTasks.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
      });
      worker.postMessage({ ...requestWithoutId, id } as EditorialWorkerRequest);
    });
  } catch {
    return fallbackFn();
  }
}

export async function runDeterministicRulesInWorker(
  paragraphs: DocParagraph[],
  rules: EditorialRule[],
  lateSourceWarningCentury = 11
): Promise<{
  updatedParagraphs: DocParagraph[];
  edits: EditorialEdit[];
  sourcesTable: SourceTableEntry[];
}> {
  return runInWorkerOrFallback(
    {
      type: 'run_rules',
      payload: {
        paragraphs,
        rules,
        lateSourceWarningCentury,
      },
    },
    () => {
      const { updatedParagraphs, edits } = runDeterministicRulesOnParagraphs(
        paragraphs,
        rules,
        lateSourceWarningCentury
      );
      return {
        updatedParagraphs,
        edits,
        sourcesTable: extractSourcesTable(
          updatedParagraphs,
          lateSourceWarningCentury
        ),
      };
    }
  );
}

export async function runOfflineGrammarAuditInWorker(
  paragraphs: DocParagraph[],
  options: OfflineGrammarAuditOptions
): Promise<EditorialEdit[]> {
  return runInWorkerOrFallback(
    {
      type: 'run_grammar_audit',
      payload: { paragraphs, options },
    },
    () => runOfflineGrammarAuditOnParagraphs(paragraphs, options)
  );
}

export async function runBookConsistencyAuditInWorker(
  paragraphs: DocParagraph[]
): Promise<BookConsistencyReport> {
  return runInWorkerOrFallback(
    {
      type: 'consistency_audit',
      payload: { paragraphs },
    },
    () => runBookConsistencyAudit(paragraphs)
  );
}

export async function findSmartMatchesInWorker(
  paragraphs: DocParagraph[],
  options: SmartFindOptions
): Promise<SmartFindResult> {
  return runInWorkerOrFallback(
    {
      type: 'smart_find',
      payload: { paragraphs, options },
    },
    () => findSmartMatches(paragraphs, options)
  );
}

/**
 * Runs local Mushaf Quran verification inside the background Web Worker.
 * Returns null if the Web Worker is unavailable or fails so callers can fall back to `/api/quran-verify`.
 */
export async function verifyQuranParagraphsInWorker(
  paragraphs: Array<{ id: string; text: string }>
): Promise<WorkerQuranVerifyResult | null> {
  const worker = getEditorialWorker();
  if (!worker) return null;

  const id = nextRequestId++;
  try {
    return await new Promise<WorkerQuranVerifyResult>((resolve, reject) => {
      pendingTasks.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
      });
      worker.postMessage({
        id,
        type: 'verify_quran',
        payload: { paragraphs },
      } as EditorialWorkerRequest);
    });
  } catch {
    return null;
  }
}
