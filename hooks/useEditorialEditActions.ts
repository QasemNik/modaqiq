'use client';

import {
  Dispatch,
  SetStateAction,
  useCallback,
  useEffect,
  useState,
} from 'react';
import {
  EditCategory,
  EditHistoryEntry,
  EditStatus,
  EditorialDocument,
  EditorialEdit,
  EditorialRule,
  SourceTableEntry,
  WorkspaceTab,
} from '@/lib/types';
import {
  extractSourcesTable,
  recomputeParagraphTextFromEdits,
} from '@/lib/rule-engine';
import {
  applySmartMatchesToParagraphs,
  SmartFindMatch,
} from '@/lib/book-tools';
import {
  extractGlossaryTermFromEdit,
  isTermProtectedByGlossary,
  saveBookGlossary,
} from '@/lib/ai-efficiency';
import { diffArabicTokens } from '@/lib/docx-engine';

interface UseEditorialEditActionsParams {
  activeTab: WorkspaceTab;
  document: EditorialDocument | null;
  edits: EditorialEdit[];
  rules: EditorialRule[];
  bookGlossary: string[];
  lateSourceWarningCentury: number;
  setDocument: Dispatch<SetStateAction<EditorialDocument | null>>;
  setEdits: Dispatch<SetStateAction<EditorialEdit[]>>;
  setSourcesTable: Dispatch<SetStateAction<SourceTableEntry[]>>;
  reverifySingleParagraphQuran: (
    para: EditorialDocument['paragraphs'][number],
    updatedText: string
  ) => Promise<void>;
  showToast: (type: 'success' | 'error', text: string) => void;
}

export function useEditorialEditActions({
  activeTab,
  document,
  edits,
  rules,
  bookGlossary,
  lateSourceWarningCentury,
  setDocument,
  setEdits,
  setSourcesTable,
  reverifySingleParagraphQuran,
  showToast,
}: UseEditorialEditActionsParams) {
  const [editHistory, setEditHistory] = useState<EditHistoryEntry[]>([]);
  const [redoHistory, setRedoHistory] = useState<EditHistoryEntry[]>([]);

  const recomputeDocumentFromEdits = useCallback(
    (nextEdits: EditorialEdit[], targetParagraphId?: string) => {
      const editsByParagraph = new Map<string, EditorialEdit[]>();
      for (const edit of nextEdits) {
        if (targetParagraphId && edit.paragraphId !== targetParagraphId) continue;
        const list = editsByParagraph.get(edit.paragraphId);
        if (list) list.push(edit);
        else editsByParagraph.set(edit.paragraphId, [edit]);
      }

      setDocument((prevDoc) => {
        if (!prevDoc) return prevDoc;
        return {
          ...prevDoc,
          paragraphs: prevDoc.paragraphs.map((p) => {
            if (targetParagraphId && p.id !== targetParagraphId) return p;
            const pEdits = editsByParagraph.get(p.id) ?? [];
            return {
              ...p,
              editedText: recomputeParagraphTextFromEdits(
                p.rawText,
                pEdits,
                rules,
                p.sourcePart
              ),
            };
          }),
        };
      });
    },
    [rules, setDocument]
  );

  const handleUpdateEditStatus = useCallback(
    (editId: string, status: EditStatus) => {
      const target = edits.find((e) => e.id === editId);
      if (!target || target.isVerified || target.status === status) return;

      const actionLabel =
        status === 'accepted'
          ? `قبول «${target.ruleName}»`
          : status === 'rejected'
            ? `رفض «${target.ruleName}»`
            : `إعادة «${target.ruleName}» للمراجعة`;

      setEditHistory((prevHist) => [
        ...prevHist.slice(-29),
        { edits, label: actionLabel },
      ]);
      setRedoHistory([]);

      const nextEdits = edits.map((e) =>
        e.id === editId ? { ...e, status } : e
      );
      setEdits(nextEdits);
      recomputeDocumentFromEdits(nextEdits, target.paragraphId);
    },
    [edits, setEdits, recomputeDocumentFromEdits]
  );

  const handleBulkUpdateStatus = useCallback(
    (status: EditStatus, category?: EditCategory) => {
      if (edits.length === 0) return;

      const bulkLabel =
        status === 'accepted'
          ? 'قبول الكل'
          : status === 'rejected'
            ? 'رفض الكل'
            : 'إعادة الكل للمراجعة';

      setEditHistory((prevHist) => [
        ...prevHist.slice(-29),
        { edits, label: bulkLabel },
      ]);
      setRedoHistory([]);

      const nextEdits = edits.map((e) => {
        if (e.isVerified) return e;
        if (category && e.category !== category) return e;
        // Preserve non-destructive guarantee: global "Accept All" does not auto-apply Nahw/Sarf warnings
        // unless the user explicitly filtered to the 'grammar' category.
        if (!category && status === 'accepted' && e.isGrammarWarning) {
          return e;
        }
        return { ...e, status };
      });

      setEdits(nextEdits);
      recomputeDocumentFromEdits(nextEdits);

      showToast(
        'success',
        status === 'accepted'
          ? 'تم قبول التعديلات المحدّدة وتحديث صفحة Word.'
          : status === 'rejected'
            ? 'تم رفض التعديلات المحدّدة واستعادة الأصل.'
            : 'تمت إعادة التعديلات المحدّدة إلى حالة المراجعة.'
      );
    },
    [edits, setEdits, recomputeDocumentFromEdits, showToast]
  );

  const handleBulkUpdateByRule = useCallback(
    (ruleName: string, status: EditStatus) => {
      const matchedCount = edits.filter(
        (e) => e.ruleName === ruleName && !e.isVerified
      ).length;
      if (matchedCount === 0) return;

      const label =
        status === 'accepted'
          ? `قبول الكل لقاعدة «${ruleName}»`
          : status === 'rejected'
            ? `رفض الكل لقاعدة «${ruleName}»`
            : `إعادة المراجعة لقاعدة «${ruleName}»`;

      setEditHistory((prevHist) => [
        ...prevHist.slice(-29),
        { edits, label },
      ]);
      setRedoHistory([]);

      const nextEdits = edits.map((e) =>
        e.ruleName === ruleName && !e.isVerified ? { ...e, status } : e
      );
      setEdits(nextEdits);
      recomputeDocumentFromEdits(nextEdits);

      showToast(
        'success',
        status === 'accepted'
          ? `تم قبول ${matchedCount} تعديلاً لقاعدة «${ruleName}» دفعة واحدة.`
          : status === 'rejected'
            ? `تم رفض ${matchedCount} تعديلاً لقاعدة «${ruleName}» واستعادة الأصل.`
            : `تمت إعادة ${matchedCount} تعديلاً لقاعدة «${ruleName}» إلى المراجعة.`
      );
    },
    [edits, setEdits, recomputeDocumentFromEdits, showToast]
  );

  const handleAddTermToGlossaryFromEdit = useCallback(
    (editId: string) => {
      const target = edits.find((e) => e.id === editId);
      if (!target) return;

      const candidate = extractGlossaryTermFromEdit(target.original);
      if (!candidate) {
        showToast(
          'error',
          'تعذّر استخراج لفظ مناسب لإضافته إلى معجم الكتاب من هذا التعديل.'
        );
        return;
      }

      if (!bookGlossary.includes(candidate)) {
        saveBookGlossary([...bookGlossary, candidate]);
      }

      const matchingIds = new Set<string>([target.id]);
      for (const e of edits) {
        if (
          e.id === target.id ||
          (!e.isEmptyEnterCleanup &&
            isTermProtectedByGlossary(e.original, [candidate]))
        ) {
          matchingIds.add(e.id);
        }
      }

      setEditHistory((prevHist) => [
        ...prevHist.slice(-29),
        {
          edits,
          label: `إضافة «${candidate}» لمعجم الكتاب (${matchingIds.size} ملاحظة)`,
        },
      ]);
      setRedoHistory([]);

      const nextEdits = edits.filter((e) => !matchingIds.has(e.id));
      setEdits(nextEdits);
      recomputeDocumentFromEdits(nextEdits);

      showToast(
        'success',
        `تمت إضافة «${candidate}» إلى معجم الكتاب وإزالة ${matchingIds.size} ملاحظة مطابقة في كامل المستند.`
      );
    },
    [bookGlossary, edits, setEdits, recomputeDocumentFromEdits, showToast]
  );

  const handleUndoLastEditAction = useCallback(() => {
    if (editHistory.length === 0) return;
    const lastEntry = editHistory[editHistory.length - 1];
    setEditHistory((prev) => prev.slice(0, -1));
    setRedoHistory((prev) => [
      ...prev.slice(-29),
      { edits, label: lastEntry.label },
    ]);
    setEdits(lastEntry.edits);
    recomputeDocumentFromEdits(lastEntry.edits);
    showToast('success', `تم التراجع عن: ${lastEntry.label}`);
  }, [editHistory, edits, setEdits, recomputeDocumentFromEdits, showToast]);

  const handleRedoLastEditAction = useCallback(() => {
    if (redoHistory.length === 0) return;
    const nextEntry = redoHistory[redoHistory.length - 1];
    setRedoHistory((prev) => prev.slice(0, -1));
    setEditHistory((prev) => [
      ...prev.slice(-29),
      { edits, label: nextEntry.label },
    ]);
    setEdits(nextEntry.edits);
    recomputeDocumentFromEdits(nextEntry.edits);
    showToast('success', `تمت إعادة: ${nextEntry.label}`);
  }, [edits, redoHistory, setEdits, recomputeDocumentFromEdits, showToast]);

  // Global Ctrl/Cmd + Z (Undo) & Ctrl/Cmd + Y / Ctrl/Cmd + Shift + Z (Redo)
  useEffect(() => {
    if (activeTab !== 'editor') return;
    if (editHistory.length === 0 && redoHistory.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      const isUndo = key === 'z' && !e.shiftKey;
      const isRedo = key === 'y' || (key === 'z' && e.shiftKey);
      if (!isUndo && !isRedo) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (isUndo && editHistory.length > 0) {
        e.preventDefault();
        handleUndoLastEditAction();
      } else if (isRedo && redoHistory.length > 0) {
        e.preventDefault();
        handleRedoLastEditAction();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    editHistory.length,
    redoHistory.length,
    handleUndoLastEditAction,
    handleRedoLastEditAction,
  ]);

  const handleManualEditParagraph = useCallback(
    (paragraphId: string, newText: string) => {
      if (!document) return;
      const para = document.paragraphs.find((p) => p.id === paragraphId);
      if (!para || para.editedText === newText) return;

      const beforeText = para.editedText;

      const diffParts = diffArabicTokens(beforeText, newText);
      const changedIndices: number[] = [];
      diffParts.forEach((part, idx) => {
        if (part.added || part.removed) changedIndices.push(idx);
      });

      let origExcerpt = beforeText;
      let suggExcerpt = newText;
      if (changedIndices.length > 0) {
        const firstIdx = Math.max(0, changedIndices[0] - 1);
        const lastIdx = Math.min(
          diffParts.length - 1,
          changedIndices[changedIndices.length - 1] + 1
        );
        const slice = diffParts.slice(firstIdx, lastIdx + 1);
        const candidateOrig = slice
          .filter((p) => !p.added)
          .map((p) => p.value)
          .join('');
        const candidateSugg = slice
          .filter((p) => !p.removed)
          .map((p) => p.value)
          .join('');
        if (
          candidateOrig.trim().length > 0 &&
          beforeText.indexOf(candidateOrig) ===
            beforeText.lastIndexOf(candidateOrig)
        ) {
          origExcerpt = candidateOrig;
          suggExcerpt = candidateSugg;
        }
      }

      setEditHistory((prevHist) => [
        ...prevHist.slice(-29),
        { edits, label: 'تعديل يدوي على الفقرة' },
      ]);
      setRedoHistory([]);

      const manualEdit: EditorialEdit = {
        id: `manual-${paragraphId}-${Date.now()}`,
        paragraphId,
        original: origExcerpt,
        suggested: suggExcerpt,
        category: 'custom',
        source: 'rule_engine',
        ruleName: 'تعديل يدوي للمحرّر',
        reason:
          'تعديل نصي محفوظ يدوياً بواسطة المحرّر (محميّ عند قبول أو رفض بقية الملاحظات).',
        status: 'accepted',
      };

      const nextEdits = [
        ...edits.filter(
          (e) =>
            !(
              e.paragraphId === paragraphId &&
              e.status === 'pending' &&
              !e.id.startsWith('manual-') &&
              !e.id.startsWith('tanzil-') &&
              e.original &&
              !newText.includes(e.original)
            )
        ),
        manualEdit,
      ];
      setEdits(nextEdits);
      const nextParagraphs = document.paragraphs.map((p) =>
        p.id === paragraphId ? { ...p, editedText: newText } : p
      );
      setDocument((prev) =>
        prev ? { ...prev, paragraphs: nextParagraphs } : prev
      );
      if (para.sourcePart !== 'document') {
        setSourcesTable(
          extractSourcesTable(nextParagraphs, lateSourceWarningCentury)
        );
      }

      // Auto re-verify Stage-1 rules & Local Quran DB on the edited paragraph
      void reverifySingleParagraphQuran(para, newText);

      showToast(
        'success',
        'تم حفظ التعديل اليدوي وإعادة فحص القواعد والآيات القرآنية على الفقرة تلقائياً.'
      );
    },
    [
      document,
      edits,
      lateSourceWarningCentury,
      setDocument,
      setEdits,
      setSourcesTable,
      reverifySingleParagraphQuran,
      showToast,
    ]
  );

  const handleApplySmartReplace = useCallback(
    (selectedMatches: SmartFindMatch[], ruleLabel: string) => {
      if (!document || selectedMatches.length === 0) return;

      const { updatedParagraphs, newEdits, appliedCount } =
        applySmartMatchesToParagraphs(
          document.paragraphs,
          selectedMatches,
          ruleLabel
        );

      if (appliedCount === 0) {
        showToast('error', 'لم تُطبّق أي مطابقة لأن النص قد تغيّر.');
        return;
      }

      setEditHistory((prevHist) => [
        ...prevHist.slice(-29),
        {
          edits,
          label: `${ruleLabel} (${appliedCount})`,
        },
      ]);
      setRedoHistory([]);

      setDocument((prev) =>
        prev ? { ...prev, paragraphs: updatedParagraphs } : prev
      );
      setEdits((prev) => [...prev, ...newEdits]);
      setSourcesTable(
        extractSourcesTable(updatedParagraphs, lateSourceWarningCentury)
      );
      showToast(
        'success',
        `تم تطبيق الاستبدال الذكي على ${appliedCount} موضع وتسجيلها في سجل التعديلات (متوافقة مع Track Changes وقابلة للتراجع).`
      );
    },
    [
      document,
      edits,
      lateSourceWarningCentury,
      setDocument,
      setEdits,
      setSourcesTable,
      showToast,
    ]
  );

  return {
    editHistory,
    setEditHistory,
    redoHistory,
    setRedoHistory,
    recomputeDocumentFromEdits,
    handleUpdateEditStatus,
    handleBulkUpdateStatus,
    handleBulkUpdateByRule,
    handleAddTermToGlossaryFromEdit,
    handleUndoLastEditAction,
    handleRedoLastEditAction,
    handleManualEditParagraph,
    handleApplySmartReplace,
  };
}
