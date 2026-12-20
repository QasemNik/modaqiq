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
import { extractSourcesTable } from '@/lib/rule-engine';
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
import {
  AI_CHUNK_SIZE,
  buildParagraphChunks,
  getPipelineConcurrencyConfig,
  runChunksWithBoundedConcurrency,
} from '@/lib/pipeline/chunker';
import {
  applyProofreadResultItem,
  buildNonOverlappingGrammarEdits,
  CachedGrammarWarning,
  CachedProofreadItem,
  formatEfficiencyNote,
  formatServerSkippedNote,
} from '@/lib/pipeline/merge';
import {
  fetchProofreadWithPacing,
  parseProofreadResponseEnvelope,
} from '@/lib/pipeline/runner';
import { QuranVerificationSummary } from './useQuranVerification';
import { formatAppError } from '@/lib/error-messages';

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
      proofreadAbortRef.current?.abort();
      proofreadAbortRef.current = null;
      grammarAbortRef.current?.abort();
      grammarAbortRef.current = null;
    };
  }, []);

  const handleCancelProofreading = useCallback(() => {
    proofreadAbortRef.current?.abort();
    proofreadAbortRef.current = null;
  }, []);

  const handleCancelGrammarAudit = useCallback(() => {
    grammarAbortRef.current?.abort();
    grammarAbortRef.current = null;
  }, []);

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

    let aiCounter = 1;
    let cacheHits = 0;
    const uncachedParagraphs: EditorialDocument['paragraphs'] = [];

    const appendWarningsForParagraph = (
      paragraphId: string,
      items: CachedGrammarWarning[]
    ) => {
      const seen = seenByParagraph.get(paragraphId) ?? new Set<string>();
      const added = buildNonOverlappingGrammarEdits(
        paragraphId,
        items,
        seen,
        () => `gram-ai-${paragraphId}-${aiCounter++}`
      );
      accumulatedGrammarWarnings.push(...added);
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
      showToast(
        'success',
        `اكتمل فحص الصرف والنحو فوراً: رُصد ${snapshot.length} تنبيه${formatEfficiencyNote(triage.skippedCount, cacheHits)}.`
      );
      return;
    }

    const chunks = buildParagraphChunks(
      uncachedParagraphs,
      (p) => p.editedText || p.rawText
    );
    const abortController = new AbortController();
    grammarAbortRef.current = abortController;
    const { concurrency, staggerMs } = getPipelineConcurrencyConfig(
      enginePrefs.strictPrivacyMode,
      enginePrefs.preferredProvider
    );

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

          const data = await parseProofreadResponseEnvelope<{
            paragraphId: string;
            warnings: CachedGrammarWarning[];
          }>(
            res,
            `استغرق الخادم وقتاً أطول من المعتاد أثناء فحص الصرف والنحو (رمز الحالة ${res.status}). حاول مجدداً أو بدّل المزوّد من «إعدادات المحرّك».`,
            'تعذّر إتمام فحص الصرف والنحو الذكي.'
          );

          if (Array.isArray(data.skippedParagraphs)) {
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
            for (const para of chunks[nextApplyChunkIdx]) {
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

      const effNote = formatEfficiencyNote(triage.skippedCount, cacheHits);
      const skipNote = formatServerSkippedNote(serverSkippedCount);
      showToast(
        'success',
        accumulatedGrammarWarnings.length > 0
          ? `اكتمل فحص الصرف والنحو: رُصد ${accumulatedGrammarWarnings.length} تنبيه (${confirmedCount} خطأ مؤكد · ${possibleCount} تنبيه محتمل)${effNote}${skipNote}.`
          : `اكتمل فحص الصرف والنحو: لم تُرصد أخطاء صرفية أو نحوية${effNote}${skipNote}.`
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
        // Non-blocking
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

    const workingParagraphs = [...afterRulesParagraphs];
    const combinedEdits: EditorialEdit[] = [...baseEdits];
    let aiEditCounter = 1;
    let cacheHits = 0;

    const applyItem = (item: CachedProofreadItem) =>
      applyProofreadResultItem(
        item,
        workingParagraphs,
        combinedEdits,
        rules,
        () => `ai-${item.paragraphId}-${aiEditCounter++}`
      );

    const uncachedParagraphs: typeof afterRulesParagraphs = [];
    for (const para of triage.selected) {
      const cached = getCachedAiResult<CachedProofreadItem>(
        cacheKeyForPara(para)
      );
      if (cached) {
        cacheHits++;
        applyItem({ ...cached, paragraphId: para.id });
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
      showToast(
        'success',
        `اكتمل التدقيق التحريري فوراً: ${combinedEdits.length} ملاحظة${formatEfficiencyNote(triage.skippedCount, cacheHits)}.`
      );
      return;
    }

    const chunks = buildParagraphChunks(uncachedParagraphs, (p) => p.editedText);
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
    const { concurrency, staggerMs } = getPipelineConcurrencyConfig(
      enginePrefs.strictPrivacyMode,
      enginePrefs.preferredProvider
    );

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

          const data = await parseProofreadResponseEnvelope<CachedProofreadItem>(
            res,
            `استغرق الخادم وقتاً أطول من المعتاد أو أرجع استجابة غير مكتملة (رمز الحالة ${res.status}). حاول مجدداً أو بدّل المزوّد من «إعدادات المحرّك».`,
            'تعذّر الاتصال بخدمة التدقيق الذكي.'
          );

          if (Array.isArray(data.skippedParagraphs)) {
            serverSkippedCount += data.skippedParagraphs.length;
          }

          return new Map((data.results ?? []).map((r) => [r.paragraphId, r]));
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
            for (const para of chunks[nextApplyChunkIdx]) {
              const item = orderedMap.get(para.id) ?? {
                paragraphId: para.id,
                correctedText: para.editedText,
                edits: [],
              };
              setCachedAiResult(cacheKeyForPara(para), item);
              applyItem(item);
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
      showToast(
        'success',
        `اكتمل التدقيق التحريري العام بنجاح: تم رصد ${combinedEdits.length} ملاحظة${formatEfficiencyNote(triage.skippedCount, cacheHits)}${formatServerSkippedNote(serverSkippedCount)}.`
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

        let aiWarnings = getCachedAiResult<CachedGrammarWarning[]>(cacheKey);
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
          const data = await parseProofreadResponseEnvelope<{
            paragraphId: string;
            warnings: CachedGrammarWarning[];
          }>(
            res,
            'استجابة غير مكتملة من الخادم أثناء فحص الفقرة.',
            'تعذّر فحص الصرف والنحو لهذه الفقرة.'
          );
          aiWarnings = data.results?.[0]?.warnings ?? [];
          setCachedAiResult(cacheKey, aiWarnings);
        }

        let aiIdx = 1;
        const added = buildNonOverlappingGrammarEdits(
          paragraphId,
          aiWarnings ?? [],
          seenOriginals,
          () => `gram-ai-${paragraphId}-${Date.now()}-${aiIdx++}`
        );
        mergedWarnings.push(...added);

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
        showToast('error', formatAppError(err, 'تعذّر الفحص الذكي لهذه الفقرة.'));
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
        setParagraphImprovements((prev) => ({
          ...prev,
          [paragraphId]: {
            loading: false,
            actionKind,
            error: formatAppError(err, 'تعذّر تحليل الفقرة حالياً.'),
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
