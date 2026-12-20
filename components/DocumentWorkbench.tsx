'use client';

import React, { useCallback, useEffect, useMemo } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  FileSpreadsheet,
  FileText,
  FolderClock,
  GitCompareArrows,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Replace,
  Scale,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Undo2,
} from 'lucide-react';
import {
  CATEGORY_META,
  EditCategory,
  EditStatus,
  EditorialDocument,
  EditorialEdit,
  ExportMode,
  ParagraphImprovementState,
  ProofreadProgress,
} from '@/lib/types';
import { SmartFindMatch } from '@/lib/book-tools';
import { WorkspaceDocumentSummary } from '@/lib/session-storage';
import { ComplianceCheckItem } from '@/lib/compliance-audit';
import WorkbenchZeroState from './workbench/WorkbenchZeroState';
import ComplianceChecklistPanel from './workbench/ComplianceChecklistPanel';
import ParagraphNavigatorSidebar from './workbench/ParagraphNavigatorSidebar';
import WordPageSimulator from './workbench/WordPageSimulator';
import EditsInspectorPanel from './workbench/EditsInspectorPanel';
import BookToolsModal from './workbench/BookToolsModal';
import RecentDocumentsDrawer from './workbench/RecentDocumentsDrawer';
import {
  MobilePane,
  useWorkbench,
  WorkbenchProvider,
} from './workbench/WorkbenchContext';

interface DocumentWorkbenchProps {
  document: EditorialDocument | null;
  edits: EditorialEdit[];
  progress: ProofreadProgress;
  grammarAuditProgress: ProofreadProgress;
  exportMode: ExportMode;
  onChangeExportMode: (mode: ExportMode) => void;
  enforceLotusFont: boolean;
  onToggleEnforceLotusFont: (val: boolean) => void;
  appendSourcesTable: boolean;
  onToggleAppendSourcesTable: (val: boolean) => void;
  embedGrammarComments: boolean;
  onToggleEmbedGrammarComments: (val: boolean) => void;
  sourcesCount: number;
  complianceChecks: ComplianceCheckItem[];
  useAiProofreading: boolean;
  onToggleAiProofreading: (val: boolean) => void;
  enableParagraphImprovement: boolean;
  onToggleParagraphImprovement: (val: boolean) => void;
  paragraphImprovements: Record<string, ParagraphImprovementState>;
  auditingGrammarParagraphId: string | null;
  glossaryCount: number;
  onImproveParagraph: (paragraphId: string) => void;
  onAuditParagraphGrammar: (paragraphId: string) => void;
  onStandardizeFootnote: (paragraphId: string) => void;
  onApplyParagraphImprovement: (paragraphId: string) => void;
  onDismissParagraphImprovement: (paragraphId: string) => void;
  enabledCategories: EditCategory[];
  onToggleCategory: (cat: EditCategory) => void;
  onFileSelected: (file: File) => void;
  onRunProofreading: () => void;
  onCancelProofreading: () => void;
  onRunGrammarAudit: () => void;
  onCancelGrammarAudit: () => void;
  onVerifyQuranTanzil: () => void;
  isVerifyingQuran: boolean;
  onUpdateEditStatus: (editId: string, status: EditStatus) => void;
  onBulkUpdateStatus: (status: EditStatus, category?: EditCategory) => void;
  onBulkUpdateByRule: (ruleName: string, status: EditStatus) => void;
  onAddTermToGlossaryFromEdit: (editId: string) => void;
  canUndo: boolean;
  undoLabel?: string;
  onUndoLastAction: () => void;
  canRedo: boolean;
  redoLabel?: string;
  onRedoLastAction: () => void;
  onManualEditParagraph: (paragraphId: string, newText: string) => void;
  onExportDocx: (modeOverride?: ExportMode) => void;
  onExportAuditReport: () => void;
  onGoToRules: () => void;
  onGoToSourcesTable: () => void;
  onGoToSettings: () => void;
  onGoToOcr: () => void;
  isExporting: boolean;
  recentDocuments: WorkspaceDocumentSummary[];
  activeDocumentId: string | null;
  loadingRecentDocId: string | null;
  onOpenRecentDocument: (docId: string) => void;
  onDeleteRecentDocument: (docId: string) => void;
  onApplySmartReplace: (matches: SmartFindMatch[], ruleLabel: string) => void;
}

// General proofreading scope (excludes 'grammar' — Nahw/Sarf now runs as a dedicated 3-layer audit)
const GENERAL_SCOPE_CATEGORIES: EditCategory[] = [
  'quran',
  'hadith',
  'footnote',
  'spelling',
  'punctuation',
  'phrase',
  'style',
  'custom',
];

// Inspector filter includes 'grammar' so users can filter & review all Nahw/Sarf warnings
const INSPECTOR_CATEGORIES: EditCategory[] = [
  'quran',
  'hadith',
  'footnote',
  'grammar',
  'spelling',
  'punctuation',
  'phrase',
  'style',
  'custom',
];

export default function DocumentWorkbench(props: DocumentWorkbenchProps) {
  return (
    <WorkbenchProvider>
      <DocumentWorkbenchInner {...props} />
    </WorkbenchProvider>
  );
}

function DocumentWorkbenchInner({
  document,
  edits,
  progress,
  grammarAuditProgress,
  exportMode,
  onChangeExportMode,
  enforceLotusFont,
  onToggleEnforceLotusFont,
  appendSourcesTable,
  onToggleAppendSourcesTable,
  embedGrammarComments,
  onToggleEmbedGrammarComments,
  sourcesCount,
  complianceChecks,
  useAiProofreading,
  onToggleAiProofreading,
  enableParagraphImprovement,
  onToggleParagraphImprovement,
  paragraphImprovements,
  auditingGrammarParagraphId,
  glossaryCount,
  onImproveParagraph,
  onAuditParagraphGrammar,
  onStandardizeFootnote,
  onApplyParagraphImprovement,
  onDismissParagraphImprovement,
  enabledCategories,
  onToggleCategory,
  onFileSelected,
  onRunProofreading,
  onCancelProofreading,
  onRunGrammarAudit,
  onCancelGrammarAudit,
  onVerifyQuranTanzil,
  isVerifyingQuran,
  onUpdateEditStatus,
  onBulkUpdateStatus,
  onBulkUpdateByRule,
  onAddTermToGlossaryFromEdit,
  canUndo,
  undoLabel,
  onUndoLastAction,
  canRedo,
  redoLabel,
  onRedoLastAction,
  onManualEditParagraph,
  onExportDocx,
  onExportAuditReport,
  onGoToRules,
  onGoToSourcesTable,
  onGoToSettings,
  onGoToOcr,
  isExporting,
  recentDocuments,
  activeDocumentId,
  loadingRecentDocId,
  onOpenRecentDocument,
  onDeleteRecentDocument,
  onApplySmartReplace,
}: DocumentWorkbenchProps) {
  const { state: wb, dispatch: dispatchWb } = useWorkbench();
  const {
    selectedParagraphId,
    filterCategory,
    filterStatus,
    filterRuleName,
    activeEditId,
    wordPreviewMode,
    bookToolsModal,
    isRecentDrawerOpen,
    isNavigatorOpen,
    isInspectorOpen,
    mobilePane,
  } = wb;

  const filteredEdits = useMemo(() => {
    return edits.filter((e) => {
      if (selectedParagraphId && e.paragraphId !== selectedParagraphId) return false;
      if (filterCategory !== 'all' && e.category !== filterCategory) return false;
      if (filterStatus !== 'all' && e.status !== filterStatus) return false;
      if (filterRuleName !== 'all' && e.ruleName !== filterRuleName) return false;
      return true;
    });
  }, [edits, selectedParagraphId, filterCategory, filterStatus, filterRuleName]);

  const effectiveActiveEditId = useMemo(() => {
    if (activeEditId && filteredEdits.some((e) => e.id === activeEditId)) {
      return activeEditId;
    }
    return filteredEdits[0]?.id ?? null;
  }, [activeEditId, filteredEdits]);

  const handleSelectActiveEdit = useCallback(
    (editId: string, paragraphId: string) => {
      dispatchWb({ type: 'SELECT_ACTIVE_EDIT', editId, paragraphId });
    },
    [dispatchWb]
  );

  // Microsoft Word-style Ctrl+H / Cmd+H shortcut to open Smart Find & Replace immediately
  useEffect(() => {
    if (!document) return;
    const onShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        dispatchWb({ type: 'OPEN_BOOK_TOOLS', tab: 'find_replace' });
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [document, dispatchWb]);

  // Rapid editorial keyboard workflow: J/K (navigate), A (accept), R (reject), G (add to glossary), U (pending), Esc (clear)
  useEffect(() => {
    if (
      !document ||
      filteredEdits.length === 0 ||
      bookToolsModal.open ||
      isRecentDrawerOpen
    ) {
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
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

      const key = e.key.toLowerCase();
      const currentIdx = filteredEdits.findIndex((item) => item.id === effectiveActiveEditId);
      const safeIdx = currentIdx >= 0 ? currentIdx : 0;
      const activeEdit = filteredEdits[safeIdx];

      if (key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = filteredEdits[(safeIdx + 1) % filteredEdits.length];
        if (next) {
          dispatchWb({
            type: 'SELECT_ACTIVE_EDIT',
            editId: next.id,
            paragraphId: next.paragraphId,
          });
        }
        return;
      }

      if (key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prev =
          filteredEdits[(safeIdx - 1 + filteredEdits.length) % filteredEdits.length];
        if (prev) {
          dispatchWb({
            type: 'SELECT_ACTIVE_EDIT',
            editId: prev.id,
            paragraphId: prev.paragraphId,
          });
        }
        return;
      }

      if (!activeEdit) return;

      if (key === 'a') {
        if (activeEdit.isVerified) return;
        const canAccept =
          !activeEdit.isGrammarWarning ||
          (!activeEdit.isAdvisory &&
            Boolean(activeEdit.suggested) &&
            activeEdit.suggested !== activeEdit.original);
        if (!canAccept) return;
        e.preventDefault();
        onUpdateEditStatus(activeEdit.id, 'accepted');
        const nextAfter = filteredEdits[safeIdx + 1];
        if (nextAfter) {
          dispatchWb({
            type: 'SELECT_ACTIVE_EDIT',
            editId: nextAfter.id,
            paragraphId: nextAfter.paragraphId,
          });
        }
        return;
      }

      if (key === 'r') {
        if (activeEdit.isVerified) return;
        e.preventDefault();
        onUpdateEditStatus(activeEdit.id, 'rejected');
        const nextAfter = filteredEdits[safeIdx + 1];
        if (nextAfter) {
          dispatchWb({
            type: 'SELECT_ACTIVE_EDIT',
            editId: nextAfter.id,
            paragraphId: nextAfter.paragraphId,
          });
        }
        return;
      }

      if (key === 'u') {
        if (activeEdit.isVerified) return;
        if (activeEdit.status !== 'pending') {
          e.preventDefault();
          onUpdateEditStatus(activeEdit.id, 'pending');
        }
        return;
      }

      if (key === 'g') {
        if (
          !activeEdit.isVerified &&
          !activeEdit.isEmptyEnterCleanup &&
          activeEdit.original.trim().length >= 2
        ) {
          e.preventDefault();
          onAddTermToGlossaryFromEdit(activeEdit.id);
        }
        return;
      }

      if (e.key === 'Escape') {
        dispatchWb({ type: 'CLEAR_ON_ESCAPE' });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    document,
    filteredEdits,
    effectiveActiveEditId,
    bookToolsModal.open,
    isRecentDrawerOpen,
    onUpdateEditStatus,
    onAddTermToGlossaryFromEdit,
    dispatchWb,
  ]);

  const stats = useMemo(() => {
    let accepted = 0;
    let rejected = 0;
    let pending = 0;
    let pendingGrammarWarnings = 0;
    let verifiedQuran = 0;
    for (const e of edits) {
      if (e.isVerified) {
        verifiedQuran++;
        continue;
      }
      if (e.status === 'accepted') accepted++;
      else if (e.status === 'rejected') rejected++;
      else {
        pending++;
        if (e.isGrammarWarning) pendingGrammarWarnings++;
      }
    }
    const actionableTotal = accepted + rejected + pending;
    const modifiedParagraphs = document
      ? document.paragraphs.filter((p) => p.rawText !== p.editedText).length
      : 0;
    return {
      actionableTotal,
      accepted,
      rejected,
      pending,
      verifiedQuran,
      pendingGrammarWarnings,
      modifiedParagraphs,
    };
  }, [edits, document]);

  const handleSelectParagraphFromNavigator = useCallback(
    (paragraphId: string | null) => {
      dispatchWb({
        type: 'SELECT_PARAGRAPH',
        paragraphId,
        switchToWord: Boolean(paragraphId),
      });
    },
    [dispatchWb]
  );

  const handleSelectParagraphFromWord = useCallback(
    (paragraphId: string) => {
      dispatchWb({ type: 'TOGGLE_PARAGRAPH_SELECTION', paragraphId });
    },
    [dispatchWb]
  );

  const handleSelectParagraphFromInspector = useCallback(
    (paragraphId: string) => {
      dispatchWb({
        type: 'SELECT_PARAGRAPH',
        paragraphId,
        switchToWord: true,
      });
    },
    [dispatchWb]
  );

  const handleComplianceCategoryFilter = useCallback(
    (cat: EditCategory) => {
      dispatchWb({ type: 'FILTER_BY_COMPLIANCE_CATEGORY', category: cat });
    },
    [dispatchWb]
  );

  if (!document) {
    return (
      <WorkbenchZeroState
        onFileSelected={onFileSelected}
        onGoToOcr={onGoToOcr}
        recentDocuments={recentDocuments}
        onOpenRecentDocument={onOpenRecentDocument}
        onDeleteRecentDocument={onDeleteRecentDocument}
      />
    );
  }

  const progressPct =
    progress.totalParagraphs > 0
      ? Math.min(
          100,
          Math.round((progress.processedParagraphs / progress.totalParagraphs) * 100)
        )
      : 0;

  const grammarProgressPct =
    grammarAuditProgress.totalParagraphs > 0
      ? Math.min(
          100,
          Math.round(
            (grammarAuditProgress.processedParagraphs /
              grammarAuditProgress.totalParagraphs) *
              100
          )
        )
      : 0;

  const desktopGridClass =
    isNavigatorOpen && isInspectorOpen
      ? 'lg:grid-cols-[260px_minmax(0,1fr)_320px] xl:grid-cols-[280px_minmax(0,1fr)_350px]'
      : isNavigatorOpen && !isInspectorOpen
        ? 'lg:grid-cols-[280px_minmax(0,1fr)]'
        : !isNavigatorOpen && isInspectorOpen
          ? 'lg:grid-cols-[minmax(0,1fr)_350px]'
          : 'lg:grid-cols-1';

  return (
    <div className="space-y-4">
      {/* Top Proofreading Control Ribbon («بدء التدقيق التحريري» always at the top) */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-4 lg:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3.5">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-base font-bold text-[#18231F]">
              <FileText className="h-4 w-4 text-[#0F5C4D] shrink-0" />
              <span className="truncate">{document.fileName}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C6B65] tabular-nums">
              <span>{document.paragraphs.length} فقرة</span>
              <span aria-hidden="true">·</span>
              <span>{document.wordCount.toLocaleString('ar-EG')} كلمة</span>
              <span aria-hidden="true">·</span>
              <span>نحو {document.estimatedPages} صفحة</span>
              {document.footnoteCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{document.footnoteCount} هامش</span>
                </>
              )}
              {sourcesCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onGoToSourcesTable}
                    className="text-[#0F5C4D] font-medium hover:underline"
                  >
                    جدول المصادر ({sourcesCount})
                  </button>
                </>
              )}
              {glossaryCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onGoToSettings}
                    className="text-[#1D4ED8] font-medium hover:underline"
                  >
                    معجم الكتاب ({glossaryCount})
                  </button>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                {stats.actionableTotal > 0
                  ? `${stats.actionableTotal} ملاحظة (${stats.accepted} مقبول / ${stats.pending} قيد المراجعة / ${stats.rejected} مرفوض)${
                      stats.verifiedQuran > 0
                        ? ` · ${stats.verifiedQuran} آية مطابقة`
                        : ''
                    }`
                  : stats.verifiedQuran > 0
                    ? `${stats.verifiedQuran} آية مطابقة للمصحف المحلي`
                    : useAiProofreading
                      ? 'الوضع الهجين (القواعد + الذكاء الاصطناعي)'
                      : 'الوضع الأوفلاين (القواعد المحلية فقط)'}
              </span>
            </div>
          </div>

          {/* Primary Top Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRunProofreading}
              disabled={progress.running || grammarAuditProgress.running}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>
                {progress.running
                  ? 'جارٍ التدقيق التحريري...'
                  : edits.some((e) => !e.isGrammarWarning)
                    ? 'إعادة التدقيق التحريري'
                    : 'بدء التدقيق التحريري'}
              </span>
            </button>

            {progress.running && (
              <button
                type="button"
                onClick={onCancelProofreading}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] hover:bg-[#FEE2E2] transition-colors whitespace-nowrap"
              >
                <Square className="h-3 w-3 fill-current shrink-0" />
                <span>إيقاف التدقيق</span>
              </button>
            )}

            <button
              type="button"
              onClick={onRunGrammarAudit}
              disabled={grammarAuditProgress.running || progress.running}
              title="فحص مستقل للنحو والصرف (طبقة أوفلاين + طبقة ذكاء اصطناعي + حماية الآيات والروايات) يُصدر تنبيهات دون تعديل النص تلقائياً"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] hover:bg-[#DBEAFE] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {grammarAuditProgress.running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <Scale className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>
                {grammarAuditProgress.running
                  ? 'جارٍ فحص الصرف والنحو...'
                  : 'فحص الصرف والنحو'}
              </span>
            </button>

            {grammarAuditProgress.running && (
              <button
                type="button"
                onClick={onCancelGrammarAudit}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] hover:bg-[#FEE2E2] transition-colors whitespace-nowrap"
              >
                <Square className="h-3 w-3 fill-current shrink-0" />
                <span>إيقاف الفحص</span>
              </button>
            )}

            <button
              type="button"
              onClick={onVerifyQuranTanzil}
              disabled={isVerifyingQuran || progress.running || grammarAuditProgress.running}
              title="كشف الآيات القرآنية في كامل النص ومطابقتها حرفياً مع قاعدة بيانات المصحف المحلية المعتمدة"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {isVerifyingQuran ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <BookOpenCheck className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>
                {isVerifyingQuran ? 'جارٍ كشف وتحقيق الآيات...' : 'كشف وتحقيق الآيات (المصحف المحلي)'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => dispatchWb({ type: 'OPEN_BOOK_TOOLS', tab: 'find_replace' })}
              title="بحث واستبدال ذكي في كامل الكتاب (Ctrl+H) مع تجاهل التشكيل وحماية الآيات ﴿ ﴾ والروايات « » ودعم Regex"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
            >
              <Replace className="h-3.5 w-3.5 shrink-0 text-[#0F5C4D]" />
              <span>بحث واستبدال ذكي</span>
            </button>

            <button
              type="button"
              onClick={() => dispatchWb({ type: 'OPEN_BOOK_TOOLS', tab: 'consistency' })}
              title="فحص اتساق الرسم الإملائي وإحالات الهوامش في كامل الكتاب"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
            >
              <GitCompareArrows className="h-3.5 w-3.5 shrink-0 text-[#0F5C4D]" />
              <span>مراجعة الاتساق</span>
            </button>

            {recentDocuments.length > 0 && (
              <button
                type="button"
                onClick={() => dispatchWb({ type: 'SET_RECENT_DRAWER', open: true })}
                title="التنقّل بين فصول ومستندات الكتاب المحفوظة محلياً"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
              >
                <FolderClock className="h-3.5 w-3.5 shrink-0 text-[#0F5C4D]" />
                <span>الفصول ({recentDocuments.length})</span>
              </button>
            )}

            {canUndo && (
              <button
                type="button"
                onClick={onUndoLastAction}
                title={undoLabel ? `تراجع عن: ${undoLabel} (Ctrl+Z)` : 'تراجع عن آخر إجراء (Ctrl+Z)'}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] hover:bg-[#FEF3C7] transition-colors whitespace-nowrap"
              >
                <Undo2 className="h-3.5 w-3.5 shrink-0" />
                <span>تراجع</span>
              </button>
            )}

            {canRedo && (
              <button
                type="button"
                onClick={onRedoLastAction}
                title={redoLabel ? `إعادة: ${redoLabel} (Ctrl+Y)` : 'إعادة آخر إجراء (Ctrl+Y)'}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] transition-colors whitespace-nowrap"
              >
                <Redo2 className="h-3.5 w-3.5 shrink-0" />
                <span>إعادة</span>
              </button>
            )}

            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#E1E5DF] bg-[#F8F9F7] text-xs font-medium text-[#18231F] cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={useAiProofreading}
                onChange={(e) => onToggleAiProofreading(e.target.checked)}
                className="accent-[#0F5C4D] h-3.5 w-3.5"
              />
              <span>التدقيق الذكي (السياق والأسلوب)</span>
            </label>

            <label
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#E1E5DF] bg-[#F8F9F7] text-xs font-medium cursor-pointer select-none whitespace-nowrap ${
                useAiProofreading ? 'text-[#18231F]' : 'text-[#7C8B84] opacity-60'
              }`}
            >
              <input
                type="checkbox"
                checked={enableParagraphImprovement}
                disabled={!useAiProofreading}
                onChange={(e) => onToggleParagraphImprovement(e.target.checked)}
                className="accent-[#6D28D9] h-3.5 w-3.5 disabled:opacity-40"
              />
              <span>تحسين صياغة الفقرات</span>
            </label>

            <button
              type="button"
              onClick={onGoToSettings}
              title="إعدادات المحرّك والاتصال"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">المحرّك</span>
            </button>

            {/* Desktop Sidebar Collapse/Expand Controls */}
            <div className="hidden lg:inline-flex items-center gap-1 pr-2 mr-1 border-r border-[#E1E5DF]">
              <button
                type="button"
                onClick={() => dispatchWb({ type: 'TOGGLE_NAVIGATOR' })}
                title={
                  isNavigatorOpen
                    ? 'إخفاء قائمة معاينة الفقرات'
                    : 'إظهار قائمة معاينة الفقرات'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  isNavigatorOpen
                    ? 'bg-[#F2F8F6] border-[#C5E2DA] text-[#0F5C4D]'
                    : 'bg-[#FFFFFF] border-[#D4DCD1] text-[#5C6B65] hover:text-[#18231F]'
                }`}
              >
                {isNavigatorOpen ? (
                  <PanelRightClose className="h-3.5 w-3.5" />
                ) : (
                  <PanelRightOpen className="h-3.5 w-3.5" />
                )}
                <span>الفقرات</span>
              </button>

              <button
                type="button"
                onClick={() => dispatchWb({ type: 'TOGGLE_INSPECTOR' })}
                title={
                  isInspectorOpen
                    ? 'إخفاء سجل التعديلات'
                    : 'إظهار سجل التعديلات'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  isInspectorOpen
                    ? 'bg-[#F2F8F6] border-[#C5E2DA] text-[#0F5C4D]'
                    : 'bg-[#FFFFFF] border-[#D4DCD1] text-[#5C6B65] hover:text-[#18231F]'
                }`}
              >
                {isInspectorOpen ? (
                  <PanelLeftClose className="h-3.5 w-3.5" />
                ) : (
                  <PanelLeftOpen className="h-3.5 w-3.5" />
                )}
                <span>التعديلات</span>
              </button>
            </div>
          </div>
        </div>

        {/* Category Scope & Export Options */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#ECEFE9]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-[#5C6B65] ml-1.5">
              نطاق التدقيق العام:
            </span>
            {GENERAL_SCOPE_CATEGORIES.map((cat) => {
              const active = enabledCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onToggleCategory(cat)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#0F5C4D] text-white'
                      : 'bg-[#F1F3F0] text-[#5C6B65] hover:text-[#18231F]'
                  }`}
                >
                  {CATEGORY_META[cat].shortLabel}
                </button>
              );
            })}
            <button
              type="button"
              onClick={onGoToRules}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0F5C4D] hover:underline whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>تخصيص القواعد</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#5C6B65]">نمط تصدير Word:</span>
            <div className="inline-flex items-center p-0.5 bg-[#F1F3F0] rounded-lg border border-[#E1E5DF]">
              <button
                type="button"
                onClick={() => onChangeExportMode('track_changes')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  exportMode === 'track_changes'
                    ? 'bg-[#FFFFFF] text-[#0F5C4D] shadow-xs'
                    : 'text-[#5C6B65] hover:text-[#18231F]'
                }`}
              >
                تعقّب التغييرات (Track Changes)
              </button>
              <button
                type="button"
                onClick={() => onChangeExportMode('clean')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  exportMode === 'clean'
                    ? 'bg-[#FFFFFF] text-[#0F5C4D] shadow-xs'
                    : 'text-[#5C6B65] hover:text-[#18231F]'
                }`}
              >
                نص نهائي نظيف
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-[#3B4A44] cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={enforceLotusFont}
                onChange={(e) => onToggleEnforceLotusFont(e.target.checked)}
                className="accent-[#0F5C4D] h-3.5 w-3.5"
              />
              <span>خط Lotus Linotype 14</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs text-[#3B4A44] cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={appendSourcesTable}
                onChange={(e) => onToggleAppendSourcesTable(e.target.checked)}
                disabled={sourcesCount === 0}
                className="accent-[#0F5C4D] h-3.5 w-3.5 disabled:opacity-40"
              />
              <span>جدول المصادر ({sourcesCount})</span>
            </label>

            <label
              title="تضمين تنبيهات الصرف والنحو غير المطبّقة كتعليقات جانبية (Word Comments) دون تغيير النص الأصلي"
              className="inline-flex items-center gap-1.5 text-xs text-[#1D4ED8] font-medium cursor-pointer select-none whitespace-nowrap"
            >
              <input
                type="checkbox"
                checked={embedGrammarComments}
                onChange={(e) => onToggleEmbedGrammarComments(e.target.checked)}
                disabled={stats.pendingGrammarWarnings === 0}
                className="accent-[#1D4ED8] h-3.5 w-3.5 disabled:opacity-40"
              />
              <span>تعليقات الصرف والنحو ({stats.pendingGrammarWarnings})</span>
            </label>

            <button
              type="button"
              onClick={onExportAuditReport}
              disabled={edits.length === 0 && sourcesCount === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>التقرير وجدول المصادر</span>
            </button>
          </div>
        </div>

        {/* Live Progress or Error Feedback */}
        {progress.running && (
          <div className="pt-2 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#3B4A44]">
              <span>
                {progress.stage === 'rules'
                  ? 'المرحلة 1 من 2: تطبيق محرّك القواعد القطعية والقواعد المخصّصة (محلياً)...'
                  : `المرحلة 2 من 2: التدقيق التحريري الذكي للسياق والأسلوب (الدفعة ${progress.currentChunk} من ${progress.totalChunks})...`}
              </span>
              <span className="font-mono tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-1.5 w-full bg-[#ECEFE9] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0F5C4D] transition-all duration-300"
                style={{ width: `${Math.max(12, progressPct)}%` }}
              />
            </div>
          </div>
        )}

        {grammarAuditProgress.running && (
          <div className="pt-2 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#1E40AF]">
              <span>
                {grammarAuditProgress.stage === 'rules'
                  ? 'الطبقة 1: الفحص الصرفي والنحوي القطعي المحلي (أوفلاين)...'
                  : `الطبقة 2: الفحص الصرفي والنحوي الذكي المستقل (الدفعة ${grammarAuditProgress.currentChunk} من ${grammarAuditProgress.totalChunks})...`}
              </span>
              <span className="font-mono tabular-nums">{grammarProgressPct}%</span>
            </div>
            <div className="h-1.5 w-full bg-[#DBEAFE] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#1D4ED8] transition-all duration-300"
                style={{ width: `${Math.max(12, grammarProgressPct)}%` }}
              />
            </div>
          </div>
        )}

        {progress.stage === 'error' && progress.errorMessage && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold">تنبيه أثناء التدقيق الذكي</div>
              <div>{progress.errorMessage}</div>
              <div className="text-[#7F1D1D]/80">
                ملاحظة: تم تطبيق نتائج محرّك القواعد القطعية بنجاح ويمكنك المراجعة أو ضبط الخادم
                من «إعدادات المحرّك».
              </div>
            </div>
          </div>
        )}

        {grammarAuditProgress.stage === 'error' &&
          grammarAuditProgress.errorMessage && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold">تنبيه أثناء فحص الصرف والنحو الذكي</div>
                <div>{grammarAuditProgress.errorMessage}</div>
                <div className="text-[#7F1D1D]/80">
                  ملاحظة: تم حفظ تنبيهات الطبقة الأولى (الأوفلاين) بنجاح ويمكنك مراجعتها أو تبديل
                  المزوّد من «إعدادات المحرّك».
                </div>
              </div>
            </div>
          )}
      </div>

      {/* Live PDF Stylebook Compliance Checklist */}
      <ComplianceChecklistPanel
        checks={complianceChecks}
        onFilterByCategory={handleComplianceCategoryFilter}
        onOpenSourcesTable={onGoToSourcesTable}
      />

      {/* Mobile-First Pane Switcher (< lg) */}
      <div className="lg:hidden flex items-center gap-1 p-1 bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl">
        {(
          [
            { id: 'word', label: 'صفحة Word الحية' },
            { id: 'paragraphs', label: `الفقرات (${document.paragraphs.length})` },
            { id: 'edits', label: `التعديلات (${filteredEdits.length})` },
          ] as Array<{ id: MobilePane; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => dispatchWb({ type: 'SET_MOBILE_PANE', pane: tab.id })}
            className={`flex-1 py-2 px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              mobilePane === tab.id
                ? 'bg-[#0F5C4D] text-white'
                : 'text-[#4C5C56] hover:bg-[#F1F3F0]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Mobile-First Single-Column Active Pane (< lg) */}
      <div className="lg:hidden">
        {mobilePane === 'word' && (
          <WordPageSimulator
            document={document}
            edits={edits}
            selectedParagraphId={selectedParagraphId}
            previewMode={wordPreviewMode}
            onChangePreviewMode={(mode) => dispatchWb({ type: 'SET_PREVIEW_MODE', mode })}
            paragraphImprovements={paragraphImprovements}
            auditingGrammarParagraphId={auditingGrammarParagraphId}
            onSelectParagraph={handleSelectParagraphFromWord}
            onUpdateEditStatus={onUpdateEditStatus}
            onManualEditParagraph={onManualEditParagraph}
            onImproveParagraph={onImproveParagraph}
            onAuditParagraphGrammar={onAuditParagraphGrammar}
            onStandardizeFootnote={onStandardizeFootnote}
            onApplyParagraphImprovement={onApplyParagraphImprovement}
            onDismissParagraphImprovement={onDismissParagraphImprovement}
          />
        )}

        {mobilePane === 'paragraphs' && (
          <ParagraphNavigatorSidebar
            paragraphs={document.paragraphs}
            edits={edits}
            selectedParagraphId={selectedParagraphId}
            onSelectParagraph={handleSelectParagraphFromNavigator}
          />
        )}

        {mobilePane === 'edits' && (
          <EditsInspectorPanel
            allCategories={INSPECTOR_CATEGORIES}
            allEdits={edits}
            totalEditsCount={edits.length}
            filteredEdits={filteredEdits}
            stats={stats}
            filterCategory={filterCategory}
            filterStatus={filterStatus}
            filterRuleName={filterRuleName}
            activeEditId={effectiveActiveEditId}
            exportMode={exportMode}
            isExporting={isExporting}
            canUndo={canUndo}
            undoLabel={undoLabel}
            onUndoLastAction={onUndoLastAction}
            canRedo={canRedo}
            redoLabel={redoLabel}
            onRedoLastAction={onRedoLastAction}
            onChangeFilterCategory={(category) => dispatchWb({ type: 'SET_FILTER_CATEGORY', category })}
            onChangeFilterStatus={(status) => dispatchWb({ type: 'SET_FILTER_STATUS', status })}
            onChangeFilterRuleName={(ruleName) => dispatchWb({ type: 'SET_FILTER_RULE', ruleName })}
            onSelectActiveEdit={handleSelectActiveEdit}
            onUpdateEditStatus={onUpdateEditStatus}
            onBulkUpdateStatus={onBulkUpdateStatus}
            onBulkUpdateByRule={onBulkUpdateByRule}
            onAddTermToGlossaryFromEdit={onAddTermToGlossaryFromEdit}
            onSelectParagraph={handleSelectParagraphFromInspector}
            onExportDocx={onExportDocx}
          />
        )}
      </div>

      {/* Desktop 3-Column Collapsible Editorial Workbench (lg+) */}
      <div className={`hidden lg:grid gap-4 items-start ${desktopGridClass}`}>
        {/* Right Collapsible Sidebar (RTL Start): «معاينة المستند والفقرات» */}
        {isNavigatorOpen && (
          <ParagraphNavigatorSidebar
            paragraphs={document.paragraphs}
            edits={edits}
            selectedParagraphId={selectedParagraphId}
            onSelectParagraph={handleSelectParagraphFromNavigator}
            onCollapse={() => dispatchWb({ type: 'SET_NAVIGATOR_OPEN', open: false })}
          />
        )}

        {/* Center Full Simulated Microsoft Word Live Page */}
        <WordPageSimulator
          document={document}
          edits={edits}
          selectedParagraphId={selectedParagraphId}
          previewMode={wordPreviewMode}
          onChangePreviewMode={(mode) => dispatchWb({ type: 'SET_PREVIEW_MODE', mode })}
          paragraphImprovements={paragraphImprovements}
          auditingGrammarParagraphId={auditingGrammarParagraphId}
          onSelectParagraph={handleSelectParagraphFromWord}
          onUpdateEditStatus={onUpdateEditStatus}
          onManualEditParagraph={onManualEditParagraph}
          onImproveParagraph={onImproveParagraph}
          onAuditParagraphGrammar={onAuditParagraphGrammar}
          onStandardizeFootnote={onStandardizeFootnote}
          onApplyParagraphImprovement={onApplyParagraphImprovement}
          onDismissParagraphImprovement={onDismissParagraphImprovement}
        />

        {/* Left Collapsible Sidebar (RTL End): «سجل التعديلات والملاحظات» */}
        {isInspectorOpen && (
          <EditsInspectorPanel
            allCategories={INSPECTOR_CATEGORIES}
            allEdits={edits}
            totalEditsCount={edits.length}
            filteredEdits={filteredEdits}
            stats={stats}
            filterCategory={filterCategory}
            filterStatus={filterStatus}
            filterRuleName={filterRuleName}
            activeEditId={effectiveActiveEditId}
            exportMode={exportMode}
            isExporting={isExporting}
            canUndo={canUndo}
            undoLabel={undoLabel}
            onUndoLastAction={onUndoLastAction}
            canRedo={canRedo}
            redoLabel={redoLabel}
            onRedoLastAction={onRedoLastAction}
            onChangeFilterCategory={(category) => dispatchWb({ type: 'SET_FILTER_CATEGORY', category })}
            onChangeFilterStatus={(status) => dispatchWb({ type: 'SET_FILTER_STATUS', status })}
            onChangeFilterRuleName={(ruleName) => dispatchWb({ type: 'SET_FILTER_RULE', ruleName })}
            onSelectActiveEdit={handleSelectActiveEdit}
            onUpdateEditStatus={onUpdateEditStatus}
            onBulkUpdateStatus={onBulkUpdateStatus}
            onBulkUpdateByRule={onBulkUpdateByRule}
            onAddTermToGlossaryFromEdit={onAddTermToGlossaryFromEdit}
            onSelectParagraph={handleSelectParagraphFromInspector}
            onExportDocx={onExportDocx}
            onCollapse={() => dispatchWb({ type: 'SET_INSPECTOR_OPEN', open: false })}
          />
        )}
      </div>

      {/* Book-Wide Smart Find & Replace + Consistency Audit Modal */}
      {bookToolsModal.open && (
        <BookToolsModal
          key={bookToolsModal.tab}
          isOpen
          initialTab={bookToolsModal.tab}
          paragraphs={document.paragraphs}
          onClose={() => dispatchWb({ type: 'CLOSE_BOOK_TOOLS' })}
          onApplySmartReplace={onApplySmartReplace}
          onJumpToParagraph={handleSelectParagraphFromInspector}
        />
      )}

      {/* Multi-Chapter Local History Drawer */}
      <RecentDocumentsDrawer
        isOpen={isRecentDrawerOpen}
        documents={recentDocuments}
        activeDocumentId={activeDocumentId}
        loadingDocId={loadingRecentDocId}
        onSelectDocument={(docId) => {
          onOpenRecentDocument(docId);
          dispatchWb({ type: 'SET_RECENT_DRAWER', open: false });
        }}
        onDeleteDocument={onDeleteRecentDocument}
        onClose={() => dispatchWb({ type: 'SET_RECENT_DRAWER', open: false })}
      />
    </div>
  );
}
