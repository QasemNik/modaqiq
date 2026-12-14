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
import {
  buildQuranCorpusFromText,
  LOCAL_QURAN_DB_RELATIVE_PATH,
  ParagraphTanzilReport,
  QuranCorpusIndex,
  verifyParagraphsQuranSpansWithCorpus,
} from './quran-engine';
import {
  DocParagraph,
  EditorialEdit,
  EditorialRule,
  SourceTableEntry,
} from './types';

export interface WorkerQuranVerifyResult {
  reports: ParagraphTanzilReport[];
  summary: {
    totalSpans: number;
    exactCount: number;
    partialCount: number;
    mismatchCount: number;
    notFoundCount: number;
    unmarkedCount: number;
    dbDiffCount: number;
  };
}

export type EditorialWorkerRequest =
  | {
      id: number;
      type: 'run_rules';
      payload: {
        paragraphs: DocParagraph[];
        rules: EditorialRule[];
        lateSourceWarningCentury: number;
      };
    }
  | {
      id: number;
      type: 'run_grammar_audit';
      payload: {
        paragraphs: DocParagraph[];
        options: OfflineGrammarAuditOptions;
      };
    }
  | {
      id: number;
      type: 'consistency_audit';
      payload: {
        paragraphs: DocParagraph[];
      };
    }
  | {
      id: number;
      type: 'smart_find';
      payload: {
        paragraphs: DocParagraph[];
        options: SmartFindOptions;
      };
    }
  | {
      id: number;
      type: 'verify_quran';
      payload: {
        paragraphs: Array<{ id: string; text: string }>;
      };
    };

export type EditorialWorkerResponse =
  | {
      id: number;
      ok: true;
      type: 'run_rules';
      result: {
        updatedParagraphs: DocParagraph[];
        edits: EditorialEdit[];
        sourcesTable: SourceTableEntry[];
      };
    }
  | {
      id: number;
      ok: true;
      type: 'run_grammar_audit';
      result: EditorialEdit[];
    }
  | {
      id: number;
      ok: true;
      type: 'consistency_audit';
      result: BookConsistencyReport;
    }
  | {
      id: number;
      ok: true;
      type: 'smart_find';
      result: SmartFindResult;
    }
  | {
      id: number;
      ok: true;
      type: 'verify_quran';
      result: WorkerQuranVerifyResult;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

let cachedWorkerQuranCorpus: QuranCorpusIndex | null = null;
let workerQuranCorpusPromise: Promise<QuranCorpusIndex> | null = null;

async function getWorkerQuranCorpus(): Promise<QuranCorpusIndex> {
  if (cachedWorkerQuranCorpus) return cachedWorkerQuranCorpus;
  if (!workerQuranCorpusPromise) {
    workerQuranCorpusPromise = fetch(LOCAL_QURAN_DB_RELATIVE_PATH)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(
            'تعذّر تحميل ملف قاعدة بيانات القرآن المحلية المعتمدة داخل العامل الخلفي.'
          );
        }
        const raw = await res.text();
        const corpus = buildQuranCorpusFromText(raw);
        cachedWorkerQuranCorpus = corpus;
        return corpus;
      })
      .catch((err) => {
        workerQuranCorpusPromise = null;
        throw err;
      });
  }
  return workerQuranCorpusPromise;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<EditorialWorkerRequest>) => void) | null;
  postMessage: (msg: EditorialWorkerResponse) => void;
};

workerScope.onmessage = (event: MessageEvent<EditorialWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'run_rules') {
      const { updatedParagraphs, edits } = runDeterministicRulesOnParagraphs(
        req.payload.paragraphs,
        req.payload.rules,
        req.payload.lateSourceWarningCentury
      );
      const sourcesTable = extractSourcesTable(
        updatedParagraphs,
        req.payload.lateSourceWarningCentury
      );
      workerScope.postMessage({
        id: req.id,
        ok: true,
        type: 'run_rules',
        result: { updatedParagraphs, edits, sourcesTable },
      });
      return;
    }

    if (req.type === 'run_grammar_audit') {
      const warnings = runOfflineGrammarAuditOnParagraphs(
        req.payload.paragraphs,
        req.payload.options
      );
      workerScope.postMessage({
        id: req.id,
        ok: true,
        type: 'run_grammar_audit',
        result: warnings,
      });
      return;
    }

    if (req.type === 'consistency_audit') {
      const report = runBookConsistencyAudit(req.payload.paragraphs);
      workerScope.postMessage({
        id: req.id,
        ok: true,
        type: 'consistency_audit',
        result: report,
      });
      return;
    }

    if (req.type === 'smart_find') {
      const findRes = findSmartMatches(
        req.payload.paragraphs,
        req.payload.options
      );
      workerScope.postMessage({
        id: req.id,
        ok: true,
        type: 'smart_find',
        result: findRes,
      });
      return;
    }

    if (req.type === 'verify_quran') {
      void getWorkerQuranCorpus()
        .then((corpus) => {
          const result = verifyParagraphsQuranSpansWithCorpus(
            req.payload.paragraphs,
            corpus
          );
          workerScope.postMessage({
            id: req.id,
            ok: true,
            type: 'verify_quran',
            result,
          });
        })
        .catch((err) => {
          workerScope.postMessage({
            id: req.id,
            ok: false,
            error:
              err instanceof Error ? err.message : 'Worker Quran verification error',
          });
        });
    }
  } catch (err) {
    workerScope.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker processing error',
    });
  }
};
