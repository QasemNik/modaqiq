'use client';

import { Dispatch, MutableRefObject, SetStateAction, useCallback, useRef, useState } from 'react';
import {
  EditCategory,
  EditorialDocument,
  EditorialEdit,
  EditorialRule,
} from '@/lib/types';
import { runDeterministicRulesOnParagraphs } from '@/lib/rule-engine';
import { verifyQuranParagraphsInWorker } from '@/lib/worker-client';
import {
  buildQuranCorpusFromText,
  LOCAL_QURAN_DB_RELATIVE_PATH,
  QuranCorpusIndex,
  verifyParagraphsQuranSpansWithCorpus,
} from '@/lib/quran-engine';

let cachedBrowserQuranCorpusPromise: Promise<QuranCorpusIndex> | null = null;

async function getBrowserFallbackQuranCorpus(): Promise<QuranCorpusIndex> {
  if (!cachedBrowserQuranCorpusPromise) {
    cachedBrowserQuranCorpusPromise = (async () => {
      const res = await fetch(LOCAL_QURAN_DB_RELATIVE_PATH, {
        cache: 'force-cache',
      });
      if (!res.ok) {
        throw new Error(
          'تعذّر تحميل ملف قاعدة بيانات المصحف المحلية من المتصفح.'
        );
      }
      const txt = await res.text();
      if (!txt || txt.trimStart().startsWith('<')) {
        throw new Error(
          'تعذّر قراءة ملف قاعدة بيانات المصحف المحلية بصيغة نصية صالحة.'
        );
      }
      return buildQuranCorpusFromText(txt);
    })().catch((err) => {
      cachedBrowserQuranCorpusPromise = null;
      throw err;
    });
  }
  return cachedBrowserQuranCorpusPromise;
}

interface TanzilVerificationItem {
  spanText: string;
  status: 'exact' | 'partial_exact' | 'mismatch' | 'not_found' | 'unmarked';
  detectedUnmarked?: boolean;
  textMatchesDatabase?: boolean;
  surahName?: string;
  ayahStart?: number;
  ayahEnd?: number;
  canonicalReference?: string;
  suggestedSpan?: string;
  similarity: number;
  missingWords?: string[];
  extraWords?: string[];
}

interface TanzilApiResponse {
  error?: string;
  reports?: Array<{
    paragraphId: string;
    verifications: TanzilVerificationItem[];
  }>;
  summary?: {
    totalSpans: number;
    exactCount: number;
    partialCount: number;
    mismatchCount: number;
    notFoundCount: number;
    unmarkedCount?: number;
    dbDiffCount?: number;
  };
}

export interface QuranVerificationSummary {
  totalSpans: number;
  exactCount: number;
  partialCount: number;
  mismatchCount: number;
  notFoundCount: number;
  unmarkedCount: number;
  dbDiffCount: number;
}

interface UseQuranVerificationParams {
  document: EditorialDocument | null;
  rules: EditorialRule[];
  enabledCategories: EditCategory[];
  lateSourceWarningCentury: number;
  docLoadVersionRef: MutableRefObject<number>;
  setEdits: Dispatch<SetStateAction<EditorialEdit[]>>;
  showToast: (type: 'success' | 'error', text: string) => void;
}

export function useQuranVerification({
  document,
  rules,
  enabledCategories,
  lateSourceWarningCentury,
  docLoadVersionRef,
  setEdits,
  showToast,
}: UseQuranVerificationParams) {
  const [isVerifyingQuran, setIsVerifyingQuran] = useState(false);
  const paragraphReverifySeqRef = useRef<Map<string, number>>(new Map());

  const runTanzilVerification = useCallback(
    async (
      targetParagraphs: EditorialDocument['paragraphs']
    ): Promise<{
      tanzilEdits: EditorialEdit[];
      summary: QuranVerificationSummary;
    }> => {
      const MAX_SINGLE_PARAGRAPH_CHARS = 18_000;
      const candidates: Array<{ id: string; text: string }> = [];
      for (const p of targetParagraphs) {
        const trimmed = p.editedText.trim();
        if (!trimmed) continue;
        const hasBrackets = trimmed.includes('﴿') && trimmed.includes('﴾');
        if (!hasBrackets && trimmed.length < 6) continue;
        if (trimmed.length <= MAX_SINGLE_PARAGRAPH_CHARS) {
          candidates.push({ id: p.id, text: p.editedText });
        } else {
          for (
            let offset = 0;
            offset < p.editedText.length;
            offset += MAX_SINGLE_PARAGRAPH_CHARS
          ) {
            candidates.push({
              id: p.id,
              text: p.editedText.slice(offset, offset + MAX_SINGLE_PARAGRAPH_CHARS),
            });
          }
        }
      }

      const emptySummary: QuranVerificationSummary = {
        totalSpans: 0,
        exactCount: 0,
        partialCount: 0,
        mismatchCount: 0,
        notFoundCount: 0,
        unmarkedCount: 0,
        dbDiffCount: 0,
      };

      if (candidates.length === 0) {
        return { tanzilEdits: [], summary: emptySummary };
      }

      const TANZIL_BATCH_PARAGRAPHS = 40;
      const TANZIL_BATCH_CHARS = 24_000;
      const batches: Array<Array<{ id: string; text: string }>> = [];
      let currentBatch: Array<{ id: string; text: string }> = [];
      let currentBatchChars = 0;

      for (const item of candidates) {
        if (
          currentBatch.length >= TANZIL_BATCH_PARAGRAPHS ||
          (currentBatch.length > 0 &&
            currentBatchChars + item.text.length > TANZIL_BATCH_CHARS)
        ) {
          batches.push(currentBatch);
          currentBatch = [];
          currentBatchChars = 0;
        }
        currentBatch.push(item);
        currentBatchChars += item.text.length;
      }
      if (currentBatch.length > 0) {
        batches.push(currentBatch);
      }

      const tanzilEdits: EditorialEdit[] = [];
      const aggregatedSummary: QuranVerificationSummary = { ...emptySummary };
      let counter = 1;

      const appendVerificationReports = (data: TanzilApiResponse) => {
        if (data.summary) {
          aggregatedSummary.totalSpans += data.summary.totalSpans;
          aggregatedSummary.exactCount += data.summary.exactCount;
          aggregatedSummary.partialCount += data.summary.partialCount;
          aggregatedSummary.mismatchCount += data.summary.mismatchCount;
          aggregatedSummary.notFoundCount += data.summary.notFoundCount;
          aggregatedSummary.unmarkedCount += data.summary.unmarkedCount ?? 0;
          aggregatedSummary.dbDiffCount += data.summary.dbDiffCount ?? 0;
        }

        for (const report of data.reports ?? []) {
          for (const v of report.verifications) {
            if (
              v.status === 'unmarked' &&
              v.suggestedSpan &&
              v.suggestedSpan !== v.spanText
            ) {
              tanzilEdits.push({
                id: `tanzil-detect-${report.paragraphId}-${counter++}`,
                paragraphId: report.paragraphId,
                original: v.spanText,
                suggested: v.suggestedSpan,
                category: 'quran',
                source: 'rule_engine',
                ruleName: 'كشف آية غير محصورة بأقواس ﴿ ﴾ (المصحف المحلي)',
                reason: `تمّ اكتشاف آية قرآنية في المتن دون أقواس مزهرة ومطابقتها مع قاعدة المصحف المحلية المعتمدة (${v.canonicalReference ?? ''}).`,
                reference: v.canonicalReference,
                status: 'pending',
              });
            } else if (
              v.status === 'mismatch' &&
              v.suggestedSpan &&
              v.suggestedSpan !== v.spanText
            ) {
              const detailParts: string[] = [];
              if (v.missingWords && v.missingWords.length > 0) {
                detailParts.push(
                  `كلمات ناقصة أو مختلفة: «${v.missingWords.slice(0, 6).join('، ')}»`
                );
              }
              if (v.extraWords && v.extraWords.length > 0) {
                detailParts.push(
                  `كلمات زائدة أو مغايرة: «${v.extraWords.slice(0, 6).join('، ')}»`
                );
              }
              const details =
                detailParts.length > 0 ? ` (${detailParts.join(' — ')})` : '';

              tanzilEdits.push({
                id: `tanzil-${report.paragraphId}-${counter++}`,
                paragraphId: report.paragraphId,
                original: v.spanText,
                suggested: v.suggestedSpan,
                category: 'quran',
                source: 'rule_engine',
                ruleName: 'تصحيح نص الآية بمطابقة المصحف المحلي',
                reason: `رُصد اختلاف لفظي في نص الآية مقارنة بقاعدة المصحف المحلية المعتمدة${details}. يرجى المراجعة والاعتماد.`,
                reference: v.canonicalReference,
                status: 'pending',
              });
            } else if (
              (v.status === 'exact' || v.status === 'partial_exact') &&
              v.textMatchesDatabase === false &&
              v.suggestedSpan &&
              v.suggestedSpan !== v.spanText
            ) {
              tanzilEdits.push({
                id: `tanzil-sync-${report.paragraphId}-${counter++}`,
                paragraphId: report.paragraphId,
                original: v.spanText,
                suggested: v.suggestedSpan,
                category: 'quran',
                source: 'rule_engine',
                ruleName: 'توحيد رسم وتشكيل الآية مع المصحف المحلي',
                reason: `ألفاظ الآية صحيحة، غير أنّ رسمها أو تشكيلها يختلف عن قاعدة المصحف المحلية المعتمدة (${v.canonicalReference ?? ''}).`,
                reference: v.canonicalReference,
                status: 'pending',
              });
            } else if (
              (v.status === 'exact' || v.status === 'partial_exact') &&
              v.textMatchesDatabase === true
            ) {
              tanzilEdits.push({
                id: `tanzil-ok-${report.paragraphId}-${counter++}`,
                paragraphId: report.paragraphId,
                original: v.spanText,
                suggested: v.spanText,
                category: 'quran',
                source: 'rule_engine',
                ruleName: 'تطابق تام مع المصحف المحلي',
                reason: `نص الآية مطابق حرفياً وتشكِيلاً لقاعدة المصحف المحلية المعتمدة (${v.canonicalReference ?? ''}).`,
                reference: v.canonicalReference,
                status: 'accepted',
                isAdvisory: true,
                isVerified: true,
              });
            } else if (v.status === 'not_found') {
              tanzilEdits.push({
                id: `tanzil-adv-${report.paragraphId}-${counter++}`,
                paragraphId: report.paragraphId,
                original: v.spanText,
                suggested: v.spanText,
                category: 'quran',
                source: 'rule_engine',
                ruleName: 'مراجعة اقتباس قرآني (المصحف المحلي)',
                reason:
                  'لم يُعثر على مطابقة دقيقة لهذا النص داخل الأقواس القرآنية ﴿ ﴾ في قاعدة المصحف المحلية المعتمدة؛ تأكّد من صحة الرسم أو كونه آية قرآنية.',
                status: 'pending',
                isAdvisory: true,
              });
            }
          }
        }
      };

      // Priority 1: Run 100% off-main-thread inside the browser Web Worker (zero UI freeze, zero API round-trips).
      const workerResult = await verifyQuranParagraphsInWorker(candidates);
      if (workerResult) {
        appendVerificationReports(workerResult);
        return {
          tanzilEdits,
          summary: aggregatedSummary,
        };
      }

      // Priority 2: Fallback to local Next.js API route (still off browser main thread).
      try {
        for (const batch of batches) {
          const res = await fetch('/api/quran-verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paragraphs: batch }),
          });
          const rawText = await res.text();
          let data: TanzilApiResponse;
          try {
            data = JSON.parse(rawText) as TanzilApiResponse;
          } catch {
            throw new Error(
              'تعذّر إتمام كشف وتحقيق الآيات عبر قاعدة المصحف المحلية.'
            );
          }
          if (!res.ok) {
            throw new Error(
              data.error ||
                'تعذّر إتمام كشف وتحقيق الآيات عبر قاعدة المصحف المحلية.'
            );
          }
          appendVerificationReports(data);
        }

        return {
          tanzilEdits,
          summary: aggregatedSummary,
        };
      } catch {
        // Priority 3: Last-resort offline browser corpus fallback if both worker and server are unreachable.
        const corpus = await getBrowserFallbackQuranCorpus();
        const localData = verifyParagraphsQuranSpansWithCorpus(candidates, corpus);
        appendVerificationReports(localData);
        return {
          tanzilEdits,
          summary: aggregatedSummary,
        };
      }
    },
    []
  );

  const handleVerifyQuranTanzil = useCallback(async () => {
    if (!document || isVerifyingQuran) return;
    const verifyVersion = docLoadVersionRef.current;
    setIsVerifyingQuran(true);
    try {
      const { tanzilEdits, summary } = await runTanzilVerification(
        document.paragraphs
      );
      if (docLoadVersionRef.current !== verifyVersion) return;
      if (summary.totalSpans === 0) {
        showToast(
          'success',
          'لم تُرصد آيات قرآنية (محصورة أو غير محصورة) في المستند حالياً.'
        );
        return;
      }

      setEdits((prev) => {
        const withoutOldTanzil = prev.filter((e) => !e.id.startsWith('tanzil-'));
        return [...withoutOldTanzil, ...tanzilEdits];
      });

      const exactAligned = Math.max(
        0,
        summary.exactCount + summary.partialCount - summary.dbDiffCount
      );
      const needsReview =
        summary.unmarkedCount +
        summary.mismatchCount +
        summary.dbDiffCount +
        summary.notFoundCount;
      const parts: string[] = [];
      if (summary.unmarkedCount > 0) {
        parts.push(`${summary.unmarkedCount} آية مُكتشفة دون أقواس`);
      }
      if (summary.mismatchCount > 0) {
        parts.push(`${summary.mismatchCount} اختلاف لفظي`);
      }
      if (summary.dbDiffCount > 0) {
        parts.push(`${summary.dbDiffCount} اختلاف رسم/تشكيل`);
      }
      if (summary.notFoundCount > 0) {
        parts.push(`${summary.notFoundCount} غير مطابقة`);
      }

      showToast(
        needsReview > 0 ? 'error' : 'success',
        needsReview > 0
          ? `المصحف المحلي: رُصدت ${summary.totalSpans} آية — ${exactAligned} مطابقة حرفياً، و ${needsReview} تحتاج مراجعة (${parts.join('، ')}).`
          : `المصحف المحلي: جميع الآيات المرصودة (${summary.totalSpans}) مطابقة حرفياً لقاعدة البيانات المعتمدة.`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'تعذّر إجراء كشف وتحقيق الآيات عبر قاعدة المصحف المحلية.';
      showToast('error', msg);
    } finally {
      setIsVerifyingQuran(false);
    }
  }, [
    document,
    isVerifyingQuran,
    docLoadVersionRef,
    runTanzilVerification,
    setEdits,
    showToast,
  ]);

  const reverifySingleParagraphQuran = useCallback(
    async (
      para: EditorialDocument['paragraphs'][number],
      updatedText: string
    ) => {
      const docVersion = docLoadVersionRef.current;
      const nextSeq = (paragraphReverifySeqRef.current.get(para.id) ?? 0) + 1;
      paragraphReverifySeqRef.current.set(para.id, nextSeq);

      // 1. Synchronous Stage-1 deterministic stylebook re-check on the single edited paragraph
      //    Emit newly discovered issues as `pending` suggestions (never silently overwriting user text).
      const activeRules = rules.filter(
        (r) => r.enabled && enabledCategories.includes(r.category)
      );
      if (activeRules.length > 0 && updatedText.trim().length > 0) {
        const { edits: freshRuleEdits } = runDeterministicRulesOnParagraphs(
          [{ ...para, rawText: updatedText, editedText: updatedText }],
          activeRules,
          lateSourceWarningCentury
        );
        if (freshRuleEdits.length > 0) {
          const stamp = Date.now();
          setEdits((prev) => {
            const existingKeys = new Set(
              prev
                .filter((e) => e.paragraphId === para.id)
                .map((e) => `${e.ruleName}::${e.original}::${e.suggested}`)
            );
            const additions: EditorialEdit[] = [];
            freshRuleEdits.forEach((fe, idx) => {
              const key = `${fe.ruleName}::${fe.original}::${fe.suggested}`;
              if (existingKeys.has(key)) return;
              existingKeys.add(key);
              additions.push({
                ...fe,
                id: `recheck-${para.id}-${stamp}-${idx}`,
                status: 'pending',
              });
            });
            return additions.length > 0 ? [...prev, ...additions] : prev;
          });
        }
      }

      // 2. Async Local Mushaf Quran verification on the edited paragraph (Web Worker first)
      if (!enabledCategories.includes('quran')) return;
      try {
        const { tanzilEdits } = await runTanzilVerification([
          { ...para, editedText: updatedText },
        ]);
        if (
          docLoadVersionRef.current !== docVersion ||
          paragraphReverifySeqRef.current.get(para.id) !== nextSeq
        ) {
          return;
        }
        setEdits((prev) => {
          const withoutOldTanzil = prev.filter(
            (e) => !(e.paragraphId === para.id && e.id.startsWith('tanzil-'))
          );
          return [...withoutOldTanzil, ...tanzilEdits];
        });
      } catch {
        // Non-blocking: keep existing edits if local re-verification fails
      }
    },
    [
      docLoadVersionRef,
      rules,
      enabledCategories,
      lateSourceWarningCentury,
      runTanzilVerification,
      setEdits,
    ]
  );

  return {
    isVerifyingQuran,
    runTanzilVerification,
    handleVerifyQuranTanzil,
    reverifySingleParagraphQuran,
  };
}
