'use client';

import {
  Dispatch,
  MutableRefObject,
  SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  EditCategory,
  EditHistoryEntry,
  EditorialDocument,
  EditorialEdit,
  EditorialRule,
  EnginePreferences,
  ParagraphGrammarNote,
  ParagraphImprovementState,
  ProofreadProgress,
  SourceTableEntry,
} from '@/lib/types';
import {
  extractSourcesTable,
  recomputeParagraphTextFromEdits,
} from '@/lib/rule-engine';
import {
  runDeterministicRulesInWorker,
  runOfflineGrammarAuditInWorker,
} from '@/lib/worker-client';
import {
  getCachedAiResult,
  hashAiCacheKey,
  setCachedAiResult,
  triageParagraphsForAi,
} from '@/lib/ai-efficiency';
import { QuranVerificationSummary } from './useQuranVerification';
import { formatAppError } from '@/lib/error-messages';

const AI_CHUNK_SIZE = 4;
const AI_CLOUD_CONCURRENCY = 3;

async function runChunksWithBoundedConcurrency<T>(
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

interface UseProofreadingPipelineParams {
  document: EditorialDocument | null;
  edits: EditorialEdit[];
  rules: EditorialRule[];
  enabledCategories: EditCategory[];
  enginePrefs: EnginePreferences;
  bookGlossary: string[];
  docLoadVersionRef: MutableRefObject<number>;
  setDocument: Dispatch<SetStateAction<EditorialDocument | null>>;
  setEdits: Dispatch<SetStateAction<EditorialEdit[]>>;
  setSourcesTable: Dispatch<SetStateAction<SourceTableEntry[]>>;
  setEditHistory: Dispatch<SetStateAction<EditHistoryEntry[]>>;
  setRedoHistory: Dispatch<SetStateAction<EditHistoryEntry[]>>;
  runTanzilVerification: (
    targetParagraphs: EditorialDocument['paragraphs']
  ) => Promise<{
    tanzilEdits: EditorialEdit[];
    summary: QuranVerificationSummary;
  }>;
  reverifySingleParagraphQuran: (
    para: EditorialDocument['paragraphs'][number],
    updatedText: string
  ) => Promise<void>;
  showToast: (type: 'success' | 'error', text: string) => void;
}

export function useProofreadingPipeline({
  document,
  edits,
  rules,
  enabledCategories,
  enginePrefs,
  bookGlossary,
  docLoadVersionRef,
  setDocument,
  setEdits,
  setSourcesTable,
  setEditHistory,
  setRedoHistory,
  runTanzilVerification,
  reverifySingleParagraphQuran,
  showToast,
}: UseProofreadingPipelineParams) {
  const [paragraphImprovements, setParagraphImprovements] = useState<
    Record<string, ParagraphImprovementState>
  >({});
  const [auditingGrammarParagraphId, setAuditingGrammarParagraphId] = useState<
    string | null
  >(null);
  const [progress, setProgress] = useState<ProofreadProgress>({
    running: false,
    stage: 'idle',
    currentChunk: 0,
    totalChunks: 0,
    processedParagraphs: 0,
    totalParagraphs: 0,
  });
  const [grammarAuditProgress, setGrammarAuditProgress] =
    useState<ProofreadProgress>({
      running: false,
      stage: 'idle',
      currentChunk: 0,
      totalChunks: 0,
      processedParagraphs: 0,
      totalParagraphs: 0,
    });

  const proofreadAbortRef = useRef<AbortController | null>(null);
  const grammarAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (proofreadAbortRef.current) {
        proofreadAbortRef.current.abort();
        proofreadAbortRef.current = null;
      }
      if (grammarAbortRef.current) {
        grammarAbortRef.current.abort();
        grammarAbortRef.current = null;
      }
    };
  }, []);

  const handleCancelProofreading = useCallback(() => {
    if (proofreadAbortRef.current) {
      proofreadAbortRef.current.abort();
      proofreadAbortRef.current = null;
    }
  }, []);

  const handleCancelGrammarAudit = useCallback(() => {
    if (grammarAbortRef.current) {
      grammarAbortRef.current.abort();
      grammarAbortRef.current = null;
    }
  }, []);

  const fetchProofreadWithPacing = useCallback(
    async (
      payload: Record<string, unknown>,
      signal?: AbortSignal
    ): Promise<Response> => {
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
    },
    []
  );

  const handleRunGrammarAudit = useCallback(async () => {
    if (!document || grammarAuditProgress.running || progress.running) return;

    const totalParagraphs = document.paragraphs.length;
    setGrammarAuditProgress({
      running: true,
      stage: 'rules',
      currentChunk: 0,
      totalChunks: Math.ceil(totalParagraphs / AI_CHUNK_SIZE),
      processedParagraphs: 0,
      totalParagraphs,
    });

    const offlineWarnings = await runOfflineGrammarAuditInWorker(
      document.paragraphs,
      {
        skipProtectedQuotes: enginePrefs.grammarAuditSkipQuotes,
        glossaryTerms: bookGlossary,
      }
    );

    setEdits((prev) => [
      ...prev.filter((e) => !e.isGrammarWarning && e.category !== 'grammar'),
      ...offlineWarnings,
    ]);

    if (!enginePrefs.grammarAuditUseAi) {
      const confirmedCount = offlineWarnings.filter(
        (w) => w.grammarSeverity === 'confirmed'
      ).length;
      const possibleCount = offlineWarnings.length - confirmedCount;
      setGrammarAuditProgress({
        running: false,
        stage: 'done',
        currentChunk: 1,
        totalChunks: 1,
        processedParagraphs: totalParagraphs,
        totalParagraphs,
      });
      showToast(
        'success',
        offlineWarnings.length > 0
          ? `فحص الصرف والنحو (أوفلاين): رُصد ${offlineWarnings.length} تنبيه (${confirmedCount} خطأ مؤكد و ${possibleCount} تنبيه محتمل) دون تعديل النص تلقائياً.`
          : 'فحص الصرف والنحو (أوفلاين): لم تُرصد أخطاء صرفية أو نحوية ظاهرة في النص.'
      );
      return;
    }

    const triage = triageParagraphsForAi(
      document.paragraphs,
      'grammar_audit',
      enginePrefs.enableSmartTriage
    );

    const glossarySig = bookGlossary.join('|');
    const cacheKeyForPara = (para: EditorialDocument['paragraphs'][number]) =>
      hashAiCacheKey([
        'grammar_audit_v2',
        para.editedText || para.rawText,
        enginePrefs.preferredProvider,
        enginePrefs.reasoningDepth,
        String(enginePrefs.grammarAuditSkipQuotes),
        glossarySig,
      ]);

    const accumulatedGrammarWarnings: EditorialEdit[] = [...offlineWarnings];
    const seenByParagraph = new Map<string, Set<string>>();
    for (const w of offlineWarnings) {
      const set = seenByParagraph.get(w.paragraphId) ?? new Set<string>();
      set.add(w.original.trim());
      seenByParagraph.set(w.paragraphId, set);
    }

    type CachedGrammarWarning = {
      original: string;
      suggested: string;
      discipline: 'nahw' | 'sarf';
      severity: 'confirmed' | 'possible';
      ruleName: string;
      reason: string;
      startOffset?: number;
      endOffset?: number;
      contextBefore?: string;
      contextAfter?: string;
    };

    let aiCounter = 1;
    let cacheHits = 0;
    const uncachedParagraphs: EditorialDocument['paragraphs'] = [];

    const appendWarningsForParagraph = (
      paragraphId: string,
      items: CachedGrammarWarning[]
    ) => {
      const seen = seenByParagraph.get(paragraphId) ?? new Set<string>();
      for (const w of items) {
        const origKey = w.original.trim();
        let overlaps = false;
        for (const existingOrig of seen) {
          if (
            existingOrig === origKey ||
            existingOrig.includes(origKey) ||
            origKey.includes(existingOrig)
          ) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;
        seen.add(origKey);

        accumulatedGrammarWarnings.push({
          id: `gram-ai-${paragraphId}-${aiCounter++}`,
          paragraphId,
          original: w.original,
          suggested: w.suggested,
          category: 'grammar',
          source: 'ai_agent',
          ruleName: w.ruleName,
          reason: w.reason,
          status: 'pending',
          isGrammarWarning: true,
          grammarSeverity: w.severity,
          grammarDiscipline: w.discipline,
          isAdvisory: w.original === w.suggested,
          startOffset: w.startOffset,
          endOffset: w.endOffset,
          contextBefore: w.contextBefore,
          contextAfter: w.contextAfter,
        });
      }
      seenByParagraph.set(paragraphId, seen);
    };

    for (const para of triage.selected) {
      const cached = getCachedAiResult<CachedGrammarWarning[]>(
        cacheKeyForPara(para)
      );
      if (cached) {
        cacheHits++;
        appendWarningsForParagraph(para.id, cached);
      } else {
        uncachedParagraphs.push(para);
      }
    }

    if (uncachedParagraphs.length === 0) {
      const snapshot = [...accumulatedGrammarWarnings];
      setEdits((prev) => [
        ...prev.filter((e) => !e.isGrammarWarning && e.category !== 'grammar'),
        ...snapshot,
      ]);
      setGrammarAuditProgress({
        running: false,
        stage: 'done',
        currentChunk: 1,
        totalChunks: 1,
        processedParagraphs: totalParagraphs,
        totalParagraphs,
      });
      const savingsNote =
        cacheHits > 0 || triage.skippedCount > 0
          ? ` (تصفية ذكية: تجاوز ${triage.skippedCount} فقرة · ذاكرة مؤقتة: ${cacheHits})`
          : '';
      showToast(
        'success',
        `اكتمل فحص الصرف والنحو فوراً: رُصد ${snapshot.length} تنبيه${savingsNote}.`
      );
      return;
    }

    const MAX_CHARS_PER_CHUNK = 1800;
    const chunks: Array<EditorialDocument['paragraphs']> = [];
    let currentChunk: EditorialDocument['paragraphs'] = [];
    let currentChars = 0;

    for (const para of uncachedParagraphs) {
      const text = para.editedText || para.rawText;
      if (
        currentChunk.length > 0 &&
        (currentChunk.length >= AI_CHUNK_SIZE ||
          currentChars + text.length > MAX_CHARS_PER_CHUNK)
      ) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentChars = 0;
      }
      currentChunk.push(para);
      currentChars += text.length;
    }
    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
    }

    const abortController = new AbortController();
    grammarAbortRef.current = abortController;
    const isLocalOllama =
      enginePrefs.strictPrivacyMode || enginePrefs.preferredProvider === 'ollama_gec';
    const concurrency = isLocalOllama ? 1 : AI_CLOUD_CONCURRENCY;
    const staggerMs = isLocalOllama ? 0 : 180;

    let processedCount = triage.skippedCount + cacheHits;
    let completedChunks = 0;
    let serverSkippedCount = 0;
    let nextApplyChunkIdx = 0;
    const completedChunkMaps = new Array<
      Map<string, CachedGrammarWarning[]> | undefined
    >(chunks.length);

    setGrammarAuditProgress({
      running: true,
      stage: 'ai',
      currentChunk: 1,
      totalChunks: chunks.length,
      processedParagraphs: processedCount,
      totalParagraphs,
    });

    try {
      await runChunksWithBoundedConcurrency(
        chunks.length,
        concurrency,
        abortController.signal,
        staggerMs,
        async (cIdx, attemptSignal) => {
          const chunk = chunks[cIdx];
          const res = await fetchProofreadWithPacing(
            {
              mode: 'grammar_audit',
              paragraphs: chunk.map((p) => ({
                id: p.id,
                text: p.editedText || p.rawText,
                styleName: p.styleName,
                sourcePart: p.sourcePart,
              })),
              skipProtectedQuotes: enginePrefs.grammarAuditSkipQuotes,
              glossaryTerms: bookGlossary,
              reasoningDepth: enginePrefs.reasoningDepth,
              preferredProvider: enginePrefs.preferredProvider,
              enableProviderFallback: enginePrefs.strictPrivacyMode
                ? false
                : enginePrefs.enableProviderFallback,
              strictPrivacyMode: enginePrefs.strictPrivacyMode,
            },
            attemptSignal
          );

          const rawBody = await res.text();
          let data: {
            error?: string;
            skippedParagraphs?: Array<{ index: number; id?: string; reason: string }>;
            results?: Array<{
              paragraphId: string;
              warnings: CachedGrammarWarning[];
            }>;
          } = {};
          try {
            data = rawBody ? JSON.parse(rawBody) : {};
          } catch {
            throw new Error(
              `استغرق الخادم وقتاً أطول من المعتاد أثناء فحص الصرف والنحو (رمز الحالة ${res.status}). حاول مجدداً أو بدّل المزوّد من «إعدادات المحرّك».`
            );
          }

          if (!res.ok) {
            throw new Error(data.error || 'تعذّر إتمام فحص الصرف والنحو الذكي.');
          }

          if (Array.isArray(data.skippedParagraphs) && data.skippedParagraphs.length > 0) {
            serverSkippedCount += data.skippedParagraphs.length;
          }

          const warningsByParaId = new Map<string, CachedGrammarWarning[]>();
          for (const item of data.results ?? []) {
            warningsByParaId.set(item.paragraphId, item.warnings ?? []);
          }
          return warningsByParaId;
        },
        (cIdx, warningsByParaId) => {
          completedChunkMaps[cIdx] = warningsByParaId;
          completedChunks += 1;
          processedCount += chunks[cIdx].length;

          let flushed = false;
          while (
            nextApplyChunkIdx < chunks.length &&
            completedChunkMaps[nextApplyChunkIdx] !== undefined
          ) {
            const orderedMap = completedChunkMaps[nextApplyChunkIdx]!;
            const orderedChunk = chunks[nextApplyChunkIdx];
            for (const para of orderedChunk) {
              const paraWarnings = orderedMap.get(para.id) ?? [];
              setCachedAiResult(cacheKeyForPara(para), paraWarnings);
              appendWarningsForParagraph(para.id, paraWarnings);
            }
            nextApplyChunkIdx += 1;
            flushed = true;
          }

          if (flushed) {
            const snapshot = [...accumulatedGrammarWarnings];
            setEdits((prev) => [
              ...prev.filter(
                (e) => !e.isGrammarWarning && e.category !== 'grammar'
              ),
              ...snapshot,
            ]);
          }

          setGrammarAuditProgress({
            running: true,
            stage: 'ai',
            currentChunk: Math.min(chunks.length, completedChunks + 1),
            totalChunks: chunks.length,
            processedParagraphs: processedCount,
            totalParagraphs,
          });
        }
      );

      const confirmedCount = accumulatedGrammarWarnings.filter(
        (w) => w.grammarSeverity === 'confirmed'
      ).length;
      const possibleCount = accumulatedGrammarWarnings.length - confirmedCount;

      setGrammarAuditProgress({
        running: false,
        stage: 'done',
        currentChunk: chunks.length,
        totalChunks: chunks.length,
        processedParagraphs: totalParagraphs,
        totalParagraphs,
      });

      const efficiencyNote =
        triage.skippedCount > 0 || cacheHits > 0
          ? ` (التصفية الذكية وفّرت ${triage.skippedCount} فقرة · الذاكرة المؤقتة: ${cacheHits})`
          : '';
      const skippedNote =
        serverSkippedCount > 0
          ? ` · تنبيه: تخطّى الخادم ${serverSkippedCount} فقرة غير صالحة أو أطول من 5000 حرف`
          : '';
      showToast(
        'success',
        accumulatedGrammarWarnings.length > 0
          ? `اكتمل فحص الصرف والنحو: رُصد ${accumulatedGrammarWarnings.length} تنبيه (${confirmedCount} خطأ مؤكد · ${possibleCount} تنبيه محتمل)${efficiencyNote}${skippedNote}.`
          : `اكتمل فحص الصرف والنحو: لم تُرصد أخطاء صرفية أو نحوية${efficiencyNote}${skippedNote}.`
      );
    } catch (err) {
      const isUserAbort =
        abortController.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError');
      if (isUserAbort) {
        setGrammarAuditProgress({
          running: false,
          stage: 'done',
          currentChunk: Math.min(
            chunks.length,
            Math.ceil(processedCount / AI_CHUNK_SIZE)
          ),
          totalChunks: chunks.length,
          processedParagraphs: processedCount,
          totalParagraphs,
        });
        showToast(
          'success',
          `تم إيقاف فحص الصرف والنحو؛ أُبقي على ${accumulatedGrammarWarnings.length} تنبيه مرصود حتى الآن.`
        );
      } else {
        const msg = formatAppError(
          err,
          'حدث خطأ أثناء فحص الصرف والنحو الذكي.'
        );
        setGrammarAuditProgress({
          running: false,
          stage: 'error',
          currentChunk: chunks.length,
          totalChunks: chunks.length,
          processedParagraphs: processedCount,
          totalParagraphs,
          errorMessage: msg,
        });
        showToast('error', msg);
      }
    } finally {
      if (grammarAbortRef.current === abortController) {
        grammarAbortRef.current = null;
      }
    }
  }, [
    document,
    grammarAuditProgress.running,
    progress.running,
    enginePrefs,
    bookGlossary,
    setEdits,
    fetchProofreadWithPacing,
    showToast,
  ]);

  const handleRunProofreading = useCallback(async () => {
    if (!document) return;

    const runVersion = ++docLoadVersionRef.current;

    const totalParagraphs = document.paragraphs.length;
    setProgress({
      running: true,
      stage: 'rules',
      currentChunk: 0,
      totalChunks: Math.ceil(totalParagraphs / AI_CHUNK_SIZE),
      processedParagraphs: 0,
      totalParagraphs,
    });

    const activeRules = rules.filter(
      (r) => r.enabled && enabledCategories.includes(r.category)
    );
    const {
      updatedParagraphs: afterRulesParagraphs,
      edits: ruleEdits,
      sourcesTable: extractedSources,
    } = await runDeterministicRulesInWorker(
      document.paragraphs,
      activeRules,
      enginePrefs.lateSourceWarningCentury
    );
    if (docLoadVersionRef.current !== runVersion) return;

    let baseEdits = [...ruleEdits];
    let tanzilSummaryNote = '';

    if (enabledCategories.includes('quran')) {
      try {
        const { tanzilEdits, summary } = await runTanzilVerification(
          afterRulesParagraphs
        );
        if (docLoadVersionRef.current !== runVersion) return;
        if (tanzilEdits.length > 0) {
          baseEdits = [...baseEdits, ...tanzilEdits];
        }
        if (summary.totalSpans > 0) {
          const verifiedOk = Math.max(
            0,
            summary.exactCount + summary.partialCount - summary.dbDiffCount
          );
          const unmarkedNote =
            summary.unmarkedCount > 0
              ? ` (${summary.unmarkedCount} مُكتشفة دون أقواس)`
              : '';
          tanzilSummaryNote = ` · المصحف المحلي: ${verifiedOk}/${summary.totalSpans} آية مطابقة حرفياً${unmarkedNote}`;
        }
      } catch {
        // Non-blocking: continue proofreading even if Tanzil verification fails
      }
    }
    if (docLoadVersionRef.current !== runVersion) return;

    setEditHistory([]);
    setRedoHistory([]);
    setDocument((prev) =>
      prev ? { ...prev, paragraphs: afterRulesParagraphs } : prev
    );
    setEdits(baseEdits);
    setSourcesTable(extractedSources);

    if (!enginePrefs.useAiProofreading) {
      setProgress({
        running: false,
        stage: 'done',
        currentChunk: 1,
        totalChunks: 1,
        processedParagraphs: totalParagraphs,
        totalParagraphs,
      });
      showToast(
        'success',
        `اكتمل التدقيق المحلي (أوفلاين): تم رصد ${baseEdits.length} ملاحظة عبر محرّك القواعد${tanzilSummaryNote}.`
      );
      return;
    }

    const triage = triageParagraphsForAi(
      afterRulesParagraphs,
      'proofread',
      enginePrefs.enableSmartTriage
    );

    const includeStyle =
      enginePrefs.enableParagraphImprovement ||
      enabledCategories.includes('style');
    const catsSig = [...enabledCategories].sort().join(',');
    const glossarySig = bookGlossary.join('|');
    const cacheKeyForPara = (para: EditorialDocument['paragraphs'][number]) =>
      hashAiCacheKey([
        'proofread_v2',
        para.editedText,
        catsSig,
        String(includeStyle),
        enginePrefs.preferredProvider,
        enginePrefs.reasoningDepth,
        glossarySig,
      ]);

    type CachedProofreadItem = {
      paragraphId: string;
      correctedText: string;
      edits: Array<{
        original: string;
        suggested: string;
        category: EditCategory;
        ruleName: string;
        reason: string;
        reference?: string;
        startOffset?: number;
        endOffset?: number;
        contextBefore?: string;
        contextAfter?: string;
      }>;
    };

    const workingParagraphs = [...afterRulesParagraphs];
    const combinedEdits: EditorialEdit[] = [...baseEdits];
    let aiEditCounter = 1;
    let cacheHits = 0;

    const applyProofreadItem = (item: CachedProofreadItem) => {
      const pIndex = workingParagraphs.findIndex(
        (p) => p.id === item.paragraphId
      );
      if (pIndex === -1) return;

      if (item.edits && item.edits.length > 0) {
        let hasStyleEdit = false;
        for (const aiEdit of item.edits) {
          const isStyleSuggestion = aiEdit.category === 'style';
          if (isStyleSuggestion) hasStyleEdit = true;

          combinedEdits.push({
            id: `ai-${item.paragraphId}-${aiEditCounter++}`,
            paragraphId: item.paragraphId,
            original: aiEdit.original,
            suggested: aiEdit.suggested,
            category: aiEdit.category,
            source: 'ai_agent',
            ruleName: aiEdit.ruleName,
            reason: aiEdit.reason,
            reference: aiEdit.reference,
            status: isStyleSuggestion ? 'pending' : 'accepted',
            startOffset: aiEdit.startOffset,
            endOffset: aiEdit.endOffset,
            contextBefore: aiEdit.contextBefore,
            contextAfter: aiEdit.contextAfter,
          });
        }

        if (hasStyleEdit) {
          const pEdits = combinedEdits.filter(
            (e) => e.paragraphId === item.paragraphId
          );
          workingParagraphs[pIndex] = {
            ...workingParagraphs[pIndex],
            editedText: recomputeParagraphTextFromEdits(
              workingParagraphs[pIndex].rawText,
              pEdits,
              rules,
              workingParagraphs[pIndex].sourcePart
            ),
          };
        } else if (item.correctedText && item.correctedText.trim()) {
          workingParagraphs[pIndex] = {
            ...workingParagraphs[pIndex],
            editedText: item.correctedText,
          };
        }
      }
    };

    const uncachedParagraphs: typeof afterRulesParagraphs = [];
    for (const para of triage.selected) {
      const cached = getCachedAiResult<CachedProofreadItem>(
        cacheKeyForPara(para)
      );
      if (cached) {
        cacheHits++;
        applyProofreadItem({ ...cached, paragraphId: para.id });
      } else {
        uncachedParagraphs.push(para);
      }
    }

    if (uncachedParagraphs.length === 0) {
      setDocument((prev) =>
        prev ? { ...prev, paragraphs: [...workingParagraphs] } : prev
      );
      setEdits([...combinedEdits]);
      setSourcesTable(
        extractSourcesTable(
          workingParagraphs,
          enginePrefs.lateSourceWarningCentury
        )
      );
      setProgress({
        running: false,
        stage: 'done',
        currentChunk: 1,
        totalChunks: 1,
        processedParagraphs: totalParagraphs,
        totalParagraphs,
      });
      const savingsNote =
        triage.skippedCount > 0 || cacheHits > 0
          ? ` (التصفية الذكية وفّرت ${triage.skippedCount} فقرة · الذاكرة المؤقتة: ${cacheHits})`
          : '';
      showToast(
        'success',
        `اكتمل التدقيق التحريري فوراً: ${combinedEdits.length} ملاحظة${savingsNote}.`
      );
      return;
    }

    const MAX_CHARS_PER_CHUNK = 1800;
    const chunks: (typeof afterRulesParagraphs)[] = [];
    let currentChunk: typeof afterRulesParagraphs = [];
    let currentChars = 0;

    for (const para of uncachedParagraphs) {
      const len = para.editedText.length;
      if (
        currentChunk.length > 0 &&
        (currentChunk.length >= AI_CHUNK_SIZE ||
          currentChars + len > MAX_CHARS_PER_CHUNK)
      ) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentChars = 0;
      }
      currentChunk.push(para);
      currentChars += len;
    }
    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
    }

    const customRulesForAi = activeRules
      .filter((r) => r.isCustom)
      .map((r) => ({
        name: r.name,
        pattern: r.pattern,
        replacement: r.replacement,
        description: r.description,
      }));

    let processedCount = triage.skippedCount + cacheHits;
    let completedChunks = 0;
    let serverSkippedCount = 0;
    let nextApplyChunkIdx = 0;
    const completedChunkMaps = new Array<
      Map<string, CachedProofreadItem> | undefined
    >(chunks.length);
    const isLocalOllama =
      enginePrefs.strictPrivacyMode || enginePrefs.preferredProvider === 'ollama_gec';
    const concurrency = isLocalOllama ? 1 : AI_CLOUD_CONCURRENCY;
    const staggerMs = isLocalOllama ? 0 : 180;

    const abortController = new AbortController();
    proofreadAbortRef.current = abortController;

    setProgress({
      running: true,
      stage: 'ai',
      currentChunk: 1,
      totalChunks: chunks.length,
      processedParagraphs: processedCount,
      totalParagraphs,
    });

    try {
      await runChunksWithBoundedConcurrency(
        chunks.length,
        concurrency,
        abortController.signal,
        staggerMs,
        async (cIdx, attemptSignal) => {
          const chunk = chunks[cIdx];
          const res = await fetchProofreadWithPacing(
            {
              mode: 'proofread',
              paragraphs: chunk.map((p) => ({
                id: p.id,
                text: p.editedText,
                styleName: p.styleName,
                sourcePart: p.sourcePart,
              })),
              enabledCategories,
              customRules: customRulesForAi,
              glossaryTerms: bookGlossary,
              includeStyleImprovement: includeStyle,
              reasoningDepth: enginePrefs.reasoningDepth,
              preferredProvider: enginePrefs.preferredProvider,
              enableProviderFallback: enginePrefs.strictPrivacyMode
                ? false
                : enginePrefs.enableProviderFallback,
              strictPrivacyMode: enginePrefs.strictPrivacyMode,
            },
            attemptSignal
          );

          const rawBody = await res.text();
          let data: {
            error?: string;
            skippedParagraphs?: Array<{ index: number; id?: string; reason: string }>;
            results?: CachedProofreadItem[];
          } = {};
          try {
            data = rawBody ? JSON.parse(rawBody) : {};
          } catch {
            throw new Error(
              `استغرق الخادم وقتاً أطول من المعتاد أو أرجع استجابة غير مكتملة (رمز الحالة ${res.status}). حاول مجدداً أو بدّل المزوّد من «إعدادات المحرّك».`
            );
          }

          if (!res.ok) {
            throw new Error(data.error || 'تعذّر الاتصال بخدمة التدقيق الذكي.');
          }

          if (Array.isArray(data.skippedParagraphs) && data.skippedParagraphs.length > 0) {
            serverSkippedCount += data.skippedParagraphs.length;
          }

          const results = data.results ?? [];
          return new Map(results.map((r) => [r.paragraphId, r]));
        },
        (cIdx, byId) => {
          completedChunkMaps[cIdx] = byId;
          completedChunks += 1;
          processedCount += chunks[cIdx].length;

          let flushed = false;
          while (
            nextApplyChunkIdx < chunks.length &&
            completedChunkMaps[nextApplyChunkIdx] !== undefined
          ) {
            const orderedMap = completedChunkMaps[nextApplyChunkIdx]!;
            const orderedChunk = chunks[nextApplyChunkIdx];
            for (const para of orderedChunk) {
              const item = orderedMap.get(para.id) ?? {
                paragraphId: para.id,
                correctedText: para.editedText,
                edits: [],
              };
              setCachedAiResult(cacheKeyForPara(para), item);
              applyProofreadItem(item);
            }
            nextApplyChunkIdx += 1;
            flushed = true;
          }

          if (flushed) {
            setDocument((prev) =>
              prev ? { ...prev, paragraphs: [...workingParagraphs] } : prev
            );
            setEdits([...combinedEdits]);
            setSourcesTable(
              extractSourcesTable(
                workingParagraphs,
                enginePrefs.lateSourceWarningCentury
              )
            );
          }

          setProgress({
            running: true,
            stage: 'ai',
            currentChunk: Math.min(chunks.length, completedChunks + 1),
            totalChunks: chunks.length,
            processedParagraphs: processedCount,
            totalParagraphs,
          });
        }
      );

      setProgress({
        running: false,
        stage: 'done',
        currentChunk: chunks.length,
        totalChunks: chunks.length,
        processedParagraphs: totalParagraphs,
        totalParagraphs,
      });
      const efficiencyNote =
        triage.skippedCount > 0 || cacheHits > 0
          ? ` (التصفية الذكية وفّرت ${triage.skippedCount} فقرة · الذاكرة المؤقتة: ${cacheHits})`
          : '';
      const skippedNote =
        serverSkippedCount > 0
          ? ` · تنبيه: تخطّى الخادم ${serverSkippedCount} فقرة غير صالحة أو أطول من 5000 حرف`
          : '';
      showToast(
        'success',
        `اكتمل التدقيق التحريري العام بنجاح: تم رصد ${combinedEdits.length} ملاحظة${efficiencyNote}${skippedNote}.`
      );
    } catch (err) {
      const isUserAbort =
        abortController.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError');
      if (isUserAbort) {
        setProgress({
          running: false,
          stage: 'done',
          currentChunk: Math.min(
            chunks.length,
            Math.ceil(processedCount / AI_CHUNK_SIZE)
          ),
          totalChunks: chunks.length,
          processedParagraphs: processedCount,
          totalParagraphs,
        });
        showToast(
          'success',
          `تم إيقاف التدقيق الذكي؛ تم الاحتفاظ بنتائج القواعد المحلية و${processedCount} فقرة مُعالَجة.`
        );
      } else {
        const msg = formatAppError(err, 'حدث خطأ أثناء التدقيق الذكي.');
        setProgress({
          running: false,
          stage: 'error',
          currentChunk: chunks.length,
          totalChunks: chunks.length,
          processedParagraphs: processedCount,
          totalParagraphs,
          errorMessage: msg,
        });
        showToast('error', msg);
      }
    } finally {
      if (proofreadAbortRef.current === abortController) {
        proofreadAbortRef.current = null;
      }
    }
  }, [
    document,
    rules,
    enabledCategories,
    enginePrefs,
    bookGlossary,
    docLoadVersionRef,
    setDocument,
    setEdits,
    setSourcesTable,
    setEditHistory,
    setRedoHistory,
    fetchProofreadWithPacing,
    runTanzilVerification,
    showToast,
  ]);

  const handleAuditParagraphGrammar = useCallback(
    async (paragraphId: string) => {
      if (!document || auditingGrammarParagraphId) return;
      const targetPara = document.paragraphs.find((p) => p.id === paragraphId);
      if (!targetPara) return;

      setAuditingGrammarParagraphId(paragraphId);

      const offlineWarnings = await runOfflineGrammarAuditInWorker([targetPara], {
        skipProtectedQuotes: enginePrefs.grammarAuditSkipQuotes,
        glossaryTerms: bookGlossary,
      });

      const mergedWarnings: EditorialEdit[] = [...offlineWarnings];
      const seenOriginals = new Set(
        offlineWarnings.map((w) => w.original.trim())
      );

      try {
        const cacheKey = hashAiCacheKey([
          'grammar_audit_v2',
          targetPara.editedText || targetPara.rawText,
          enginePrefs.preferredProvider,
          enginePrefs.reasoningDepth,
          String(enginePrefs.grammarAuditSkipQuotes),
          bookGlossary.join('|'),
        ]);

        type AiWarn = {
          original: string;
          suggested: string;
          discipline: 'nahw' | 'sarf';
          severity: 'confirmed' | 'possible';
          ruleName: string;
          reason: string;
          startOffset?: number;
          endOffset?: number;
          contextBefore?: string;
          contextAfter?: string;
        };

        let aiWarnings = getCachedAiResult<AiWarn[]>(cacheKey);
        let fromCache = Boolean(aiWarnings);

        if (!aiWarnings && enginePrefs.grammarAuditUseAi) {
          fromCache = false;
          const res = await fetchProofreadWithPacing({
            mode: 'grammar_audit',
            paragraphs: [
              {
                id: targetPara.id,
                text: targetPara.editedText || targetPara.rawText,
                styleName: targetPara.styleName,
                sourcePart: targetPara.sourcePart,
              },
            ],
            skipProtectedQuotes: enginePrefs.grammarAuditSkipQuotes,
            glossaryTerms: bookGlossary,
            reasoningDepth: enginePrefs.reasoningDepth,
            preferredProvider: enginePrefs.preferredProvider,
            enableProviderFallback: enginePrefs.strictPrivacyMode
              ? false
              : enginePrefs.enableProviderFallback,
            strictPrivacyMode: enginePrefs.strictPrivacyMode,
          });
          const rawBody = await res.text();
          let data: {
            error?: string;
            results?: Array<{ paragraphId: string; warnings: AiWarn[] }>;
          } = {};
          try {
            data = rawBody ? JSON.parse(rawBody) : {};
          } catch {
            throw new Error('استجابة غير مكتملة من الخادم أثناء فحص الفقرة.');
          }
          if (!res.ok) {
            throw new Error(data.error || 'تعذّر فحص الصرف والنحو لهذه الفقرة.');
          }
          aiWarnings = data.results?.[0]?.warnings ?? [];
          setCachedAiResult(cacheKey, aiWarnings);
        }

        let aiIdx = 1;
        for (const w of aiWarnings ?? []) {
          const origKey = w.original.trim();
          let overlaps = false;
          for (const existing of seenOriginals) {
            if (
              existing === origKey ||
              existing.includes(origKey) ||
              origKey.includes(existing)
            ) {
              overlaps = true;
              break;
            }
          }
          if (overlaps) continue;
          seenOriginals.add(origKey);
          mergedWarnings.push({
            id: `gram-ai-${paragraphId}-${Date.now()}-${aiIdx++}`,
            paragraphId,
            original: w.original,
            suggested: w.suggested,
            category: 'grammar',
            source: 'ai_agent',
            ruleName: w.ruleName,
            reason: w.reason,
            status: 'pending',
            isGrammarWarning: true,
            grammarSeverity: w.severity,
            grammarDiscipline: w.discipline,
            isAdvisory: w.original === w.suggested,
            startOffset: w.startOffset,
            endOffset: w.endOffset,
            contextBefore: w.contextBefore,
            contextAfter: w.contextAfter,
          });
        }

        setEdits((prev) => [
          ...prev.filter(
            (e) =>
              !(
                e.paragraphId === paragraphId &&
                (e.isGrammarWarning || e.category === 'grammar')
              )
          ),
          ...mergedWarnings,
        ]);

        showToast(
          'success',
          mergedWarnings.length > 0
            ? `فحص الفقرة: رُصد ${mergedWarnings.length} تنبيه صرفي/نحوي${fromCache ? ' (من الذاكرة المؤقتة)' : ''}.`
            : `فحص الفقرة: الفقرة سليمة صرفياً ونحوياً${fromCache ? ' (من الذاكرة المؤقتة)' : ''}.`
        );
      } catch (err) {
        setEdits((prev) => [
          ...prev.filter(
            (e) =>
              !(
                e.paragraphId === paragraphId &&
                (e.isGrammarWarning || e.category === 'grammar')
              )
          ),
          ...offlineWarnings,
        ]);
        const msg = formatAppError(err, 'تعذّر الفحص الذكي لهذه الفقرة.');
        showToast('error', msg);
      } finally {
        setAuditingGrammarParagraphId(null);
      }
    },
    [
      document,
      auditingGrammarParagraphId,
      enginePrefs,
      bookGlossary,
      setEdits,
      fetchProofreadWithPacing,
      showToast,
    ]
  );

  const runSingleParagraphAssistant = useCallback(
    async (
      paragraphId: string,
      actionKind: 'improve' | 'standardize_footnote'
    ) => {
      if (!document) return;

      const targetPara = document.paragraphs.find((p) => p.id === paragraphId);
      if (!targetPara) return;

      const apiMode =
        actionKind === 'standardize_footnote'
          ? 'standardize_footnote'
          : 'improve_paragraph';

      const cacheKey = hashAiCacheKey([
        `${apiMode}_v2`,
        targetPara.editedText,
        enginePrefs.preferredProvider,
        enginePrefs.reasoningDepth,
        bookGlossary.join('|'),
      ]);

      const cached = getCachedAiResult<{
        improvedText: string;
        summary: string;
        grammarNotes: ParagraphGrammarNote[];
      }>(cacheKey);

      if (cached) {
        setParagraphImprovements((prev) => ({
          ...prev,
          [paragraphId]: {
            loading: false,
            actionKind,
            fromCache: true,
            improvedText: cached.improvedText,
            summary: cached.summary,
            grammarNotes: cached.grammarNotes ?? [],
          },
        }));
        return;
      }

      setParagraphImprovements((prev) => ({
        ...prev,
        [paragraphId]: { loading: true, actionKind },
      }));

      try {
        const res = await fetchProofreadWithPacing({
          mode: apiMode,
          paragraph: {
            id: targetPara.id,
            text: targetPara.editedText,
            styleName: targetPara.styleName,
            sourcePart: targetPara.sourcePart,
          },
          glossaryTerms: bookGlossary,
          reasoningDepth: enginePrefs.reasoningDepth,
          preferredProvider: enginePrefs.preferredProvider,
          enableProviderFallback: enginePrefs.strictPrivacyMode
            ? false
            : enginePrefs.enableProviderFallback,
          strictPrivacyMode: enginePrefs.strictPrivacyMode,
        });

        const rawBody = await res.text();
        let data: {
          error?: string;
          improvement?: {
            improvedText: string;
            summary: string;
            grammarNotes: ParagraphGrammarNote[];
          };
        } = {};
        try {
          data = rawBody ? JSON.parse(rawBody) : {};
        } catch {
          throw new Error('استجابة غير مكتملة من الخادم أثناء تحليل الفقرة.');
        }

        if (!res.ok || !data.improvement) {
          throw new Error(
            data.error ||
              (actionKind === 'standardize_footnote'
                ? 'تعذّر توحيد تنسيق هذا الهامش.'
                : 'تعذّر إنشاء مقترح تحسين الصياغة لهذه الفقرة.')
          );
        }

        setCachedAiResult(cacheKey, data.improvement);

        setParagraphImprovements((prev) => ({
          ...prev,
          [paragraphId]: {
            loading: false,
            actionKind,
            fromCache: false,
            improvedText: data.improvement?.improvedText,
            summary: data.improvement?.summary,
            grammarNotes: data.improvement?.grammarNotes ?? [],
          },
        }));
      } catch (err) {
        const msg = formatAppError(err, 'تعذّر تحليل الفقرة حالياً.');
        setParagraphImprovements((prev) => ({
          ...prev,
          [paragraphId]: {
            loading: false,
            actionKind,
            error: msg,
          },
        }));
      }
    },
    [
      document,
      bookGlossary,
      enginePrefs.reasoningDepth,
      enginePrefs.preferredProvider,
      enginePrefs.enableProviderFallback,
      enginePrefs.strictPrivacyMode,
      fetchProofreadWithPacing,
    ]
  );

  const handleImproveParagraph = useCallback(
    (paragraphId: string) => runSingleParagraphAssistant(paragraphId, 'improve'),
    [runSingleParagraphAssistant]
  );

  const handleStandardizeFootnote = useCallback(
    (paragraphId: string) =>
      runSingleParagraphAssistant(paragraphId, 'standardize_footnote'),
    [runSingleParagraphAssistant]
  );

  const handleApplyParagraphImprovement = useCallback(
    (paragraphId: string) => {
      if (!document) return;
      const suggestion = paragraphImprovements[paragraphId];
      if (!suggestion?.improvedText) return;

      const para = document.paragraphs.find((p) => p.id === paragraphId);
      if (!para) return;

      const isFootnoteStd = suggestion.actionKind === 'standardize_footnote';
      const beforeText = para.editedText;
      const afterText = suggestion.improvedText;

      if (beforeText !== afterText) {
        const nextParagraphs = document.paragraphs.map((p) =>
          p.id === paragraphId ? { ...p, editedText: afterText } : p
        );
        setDocument((prev) =>
          prev ? { ...prev, paragraphs: nextParagraphs } : prev
        );

        if (isFootnoteStd || para.sourcePart !== 'document') {
          setSourcesTable(
            extractSourcesTable(
              nextParagraphs,
              enginePrefs.lateSourceWarningCentury
            )
          );
        }

        setEditHistory((prevHist) => [
          ...prevHist.slice(-29),
          {
            edits,
            label: isFootnoteStd
              ? 'اعتماد توحيد الهامش'
              : 'اعتماد تحسين صياغة الفقرة',
          },
        ]);
        setRedoHistory([]);

        setEdits((prev) => [
          ...prev.filter(
            (e) =>
              !(
                e.paragraphId === paragraphId &&
                e.status === 'pending' &&
                !e.id.startsWith('manual-') &&
                !e.id.startsWith('tanzil-') &&
                e.original &&
                !afterText.includes(e.original)
              )
          ),
          {
            id: `manual-${isFootnoteStd ? 'footnote' : 'style'}-${paragraphId}-${Date.now()}`,
            paragraphId,
            original: beforeText,
            suggested: afterText,
            category: isFootnoteStd ? 'footnote' : 'style',
            source: 'ai_agent',
            ruleName: isFootnoteStd
              ? 'توحيد الهامش والمصدر'
              : 'تحسين صياغة الفقرة',
            reason:
              suggestion.summary ||
              (isFootnoteStd
                ? 'توحيد تنسيق الهامش وفق دليل العمل.'
                : 'تحسين لغوي ونحوي لصياغة الفقرة مع صيانة الآيات والروايات.'),
            status: 'accepted',
          },
        ]);

        // Auto re-verify Stage-1 rules & Local Quran DB on the newly updated paragraph
        void reverifySingleParagraphQuran(para, afterText);
      }

      setParagraphImprovements((prev) => {
        const next = { ...prev };
        delete next[paragraphId];
        return next;
      });

      showToast(
        'success',
        isFootnoteStd
          ? 'تم اعتماد الهامش الموحّد وتحديث جدول المصادر وسجل التعديلات.'
          : 'تم اعتماد الصياغة المحسّنة وإعادة فحص القواعد والآيات على الفقرة.'
      );
    },
    [
      document,
      edits,
      enginePrefs.lateSourceWarningCentury,
      paragraphImprovements,
      setDocument,
      setEdits,
      setSourcesTable,
      setEditHistory,
      setRedoHistory,
      reverifySingleParagraphQuran,
      showToast,
    ]
  );

  const handleDismissParagraphImprovement = useCallback((paragraphId: string) => {
    setParagraphImprovements((prev) => {
      const next = { ...prev };
      delete next[paragraphId];
      return next;
    });
  }, []);

  return {
    progress,
    setProgress,
    grammarAuditProgress,
    paragraphImprovements,
    setParagraphImprovements,
    auditingGrammarParagraphId,
    handleRunProofreading,
    handleCancelProofreading,
    handleRunGrammarAudit,
    handleCancelGrammarAudit,
    handleAuditParagraphGrammar,
    handleImproveParagraph,
    handleStandardizeFootnote,
    handleApplyParagraphImprovement,
    handleDismissParagraphImprovement,
  };
}
