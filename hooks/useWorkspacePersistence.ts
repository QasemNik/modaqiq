'use client';

import {
  Dispatch,
  MutableRefObject,
  SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  EditHistoryEntry,
  EditorialDocument,
  EditorialEdit,
  EditorialRule,
  ParagraphImprovementState,
  ProofreadProgress,
  SourceTableEntry,
  WorkspaceTab,
} from '@/lib/types';
import { repairLeakedPlaceholderParagraphs } from '@/lib/rule-engine';
import {
  clearWorkspaceSession,
  computeWorkspaceDocId,
  deleteWorkspaceDocumentById,
  listWorkspaceDocuments,
  loadWorkspaceDocumentById,
  loadWorkspaceSession,
  SavedWorkspaceSession,
  saveWorkspaceSession,
  WorkspaceDocumentSummary,
} from '@/lib/session-storage';
import { formatAppError } from '@/lib/error-messages';

interface UseWorkspacePersistenceParams {
  document: EditorialDocument | null;
  edits: EditorialEdit[];
  sourcesTable: SourceTableEntry[];
  rules: EditorialRule[];
  docLoadVersionRef: MutableRefObject<number>;
  setDocument: Dispatch<SetStateAction<EditorialDocument | null>>;
  setEdits: Dispatch<SetStateAction<EditorialEdit[]>>;
  setSourcesTable: Dispatch<SetStateAction<SourceTableEntry[]>>;
  setEditHistory: Dispatch<SetStateAction<EditHistoryEntry[]>>;
  setRedoHistory: Dispatch<SetStateAction<EditHistoryEntry[]>>;
  setParagraphImprovements: Dispatch<
    SetStateAction<Record<string, ParagraphImprovementState>>
  >;
  setProgress: Dispatch<SetStateAction<ProofreadProgress>>;
  setActiveTab: Dispatch<SetStateAction<WorkspaceTab>>;
  showToast: (type: 'success' | 'error', text: string) => void;
}

export function useWorkspacePersistence({
  document,
  edits,
  sourcesTable,
  rules,
  docLoadVersionRef,
  setDocument,
  setEdits,
  setSourcesTable,
  setEditHistory,
  setRedoHistory,
  setParagraphImprovements,
  setProgress,
  setActiveTab,
  showToast,
}: UseWorkspacePersistenceParams) {
  const [restorableSession, setRestorableSession] =
    useState<SavedWorkspaceSession | null>(null);
  const [recentDocuments, setRecentDocuments] = useState<
    WorkspaceDocumentSummary[]
  >([]);
  const [loadingRecentDocId, setLoadingRecentDocId] = useState<string | null>(
    null
  );

  const activeDocumentId = useMemo(
    () =>
      document
        ? computeWorkspaceDocId(document.fileName, document.originalBuffer)
        : null,
    [document]
  );

  const refreshRecentDocuments = useCallback(async () => {
    try {
      const list = await listWorkspaceDocuments();
      setRecentDocuments(list);
    } catch (err) {
      showToast(
        'error',
        formatAppError(err, 'تعذّر تحديث قائمة الفصول المحفوظة محلياً.')
      );
    }
  }, [showToast]);

  // Check browser IndexedDB on mount for auto-saved session + multi-chapter history
  useEffect(() => {
    let active = true;
    Promise.all([loadWorkspaceSession(), listWorkspaceDocuments()])
      .then(([saved, docs]) => {
        if (!active) return;
        if (saved) setRestorableSession(saved);
        setRecentDocuments(docs);
      })
      .catch((err) => {
        if (!active) return;
        showToast(
          'error',
          formatAppError(err, 'تعذّر قراءة الجلسة المحفوظة محلياً في المتصفح.')
        );
      });
    return () => {
      active = false;
    };
  }, [showToast]);

  // Debounced auto-save to browser IndexedDB whenever document, edits, or sourcesTable change
  useEffect(() => {
    if (!document) return;
    const timer = setTimeout(() => {
      void saveWorkspaceSession({
        fileName: document.fileName,
        isSample: document.isSample,
        originalBuffer: document.originalBuffer,
        paragraphs: document.paragraphs,
        wordCount: document.wordCount,
        footnoteCount: document.footnoteCount,
        estimatedPages: document.estimatedPages,
        edits,
        sourcesTable,
        savedAt: Date.now(),
      })
        .then(() => {
          void refreshRecentDocuments();
        })
        .catch((err) => {
          showToast(
            'error',
            formatAppError(
              err,
              'تعذّر الحفظ التلقائي للجلسة في مساحة التخزين المحلية للمتصفح.'
            )
          );
        });
    }, 650);
    return () => clearTimeout(timer);
  }, [document, edits, sourcesTable, refreshRecentDocuments, showToast]);

  // Warn user before closing or refreshing the tab when an active manuscript has edits
  useEffect(() => {
    if (!document || edits.length === 0) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [document, edits.length]);

  const handleRestoreSession = useCallback(() => {
    if (!restorableSession) return;
    const healedParagraphs = repairLeakedPlaceholderParagraphs(
      restorableSession.paragraphs,
      restorableSession.edits,
      rules
    );
    setDocument({
      fileName: restorableSession.fileName,
      isSample: restorableSession.isSample,
      originalBuffer: restorableSession.originalBuffer,
      paragraphs: healedParagraphs,
      wordCount: restorableSession.wordCount,
      footnoteCount: restorableSession.footnoteCount,
      estimatedPages: restorableSession.estimatedPages,
    });
    setEdits(restorableSession.edits);
    setSourcesTable(restorableSession.sourcesTable);
    docLoadVersionRef.current += 1;
    setEditHistory([]);
    setRedoHistory([]);
    setParagraphImprovements({});
    setRestorableSession(null);
    showToast(
      'success',
      `تمت استعادة جلسة «${restorableSession.fileName}» بنجاح.`
    );
  }, [
    restorableSession,
    rules,
    docLoadVersionRef,
    setDocument,
    setEdits,
    setSourcesTable,
    setEditHistory,
    setRedoHistory,
    setParagraphImprovements,
    showToast,
  ]);

  const handleDismissRestorableSession = useCallback(() => {
    setRestorableSession(null);
    void clearWorkspaceSession();
  }, []);

  const handleOpenRecentDocument = useCallback(
    async (docId: string) => {
      if (loadingRecentDocId) return;
      setLoadingRecentDocId(docId);
      try {
        const saved = await loadWorkspaceDocumentById(docId);
        if (!saved) {
          showToast(
            'error',
            'تعذّر العثور على بيانات هذا الفصل في الذاكرة المحلية.'
          );
          await refreshRecentDocuments();
          return;
        }
        const healedParagraphs = repairLeakedPlaceholderParagraphs(
          saved.paragraphs,
          saved.edits,
          rules
        );
        setDocument({
          fileName: saved.fileName,
          isSample: saved.isSample,
          originalBuffer: saved.originalBuffer,
          paragraphs: healedParagraphs,
          wordCount: saved.wordCount,
          footnoteCount: saved.footnoteCount,
          estimatedPages: saved.estimatedPages,
        });
        setEdits(saved.edits);
        setSourcesTable(saved.sourcesTable);
        docLoadVersionRef.current += 1;
        setEditHistory([]);
        setRedoHistory([]);
        setParagraphImprovements({});
        setRestorableSession(null);
        setProgress({
          running: false,
          stage: saved.edits.length > 0 ? 'done' : 'idle',
          currentChunk: 0,
          totalChunks: 0,
          processedParagraphs: healedParagraphs.length,
          totalParagraphs: healedParagraphs.length,
        });
        setActiveTab('editor');
        showToast(
          'success',
          `تم فتح الفصل «${saved.fileName}» (${healedParagraphs.length} فقرة و ${saved.edits.length} ملاحظة).`
        );
      } catch (err) {
        showToast(
          'error',
          formatAppError(err, 'حدث خطأ أثناء فتح المستند المحفوظ.')
        );
      } finally {
        setLoadingRecentDocId(null);
      }
    },
    [
      loadingRecentDocId,
      refreshRecentDocuments,
      rules,
      docLoadVersionRef,
      setDocument,
      setEdits,
      setSourcesTable,
      setEditHistory,
      setRedoHistory,
      setParagraphImprovements,
      setProgress,
      setActiveTab,
      showToast,
    ]
  );

  const handleDeleteRecentDocument = useCallback(
    async (docId: string) => {
      try {
        await deleteWorkspaceDocumentById(docId);
        await refreshRecentDocuments();
        showToast('success', 'تم حذف الفصل من سجل المستندات المحلية.');
      } catch (err) {
        showToast(
          'error',
          formatAppError(err, 'تعذّر حذف الفصل من سجل المستندات المحلية.')
        );
      }
    },
    [refreshRecentDocuments, showToast]
  );

  return {
    restorableSession,
    setRestorableSession,
    recentDocuments,
    activeDocumentId,
    loadingRecentDocId,
    handleRestoreSession,
    handleDismissRestorableSession,
    handleOpenRecentDocument,
    handleDeleteRecentDocument,
  };
}
