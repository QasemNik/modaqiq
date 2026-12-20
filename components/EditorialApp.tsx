'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { CheckCircle2, AlertCircle, X, RotateCcw } from 'lucide-react';
import SidebarNav from './SidebarNav';
import TopBar from './TopBar';
import DocumentWorkbench from './DocumentWorkbench';
import TashkeelView from './TashkeelView';
import HadithSearchView from './HadithSearchView';
import OcrConverterView from './OcrConverterView';
import DiffComparisonView from './DiffComparisonView';
import RulesManagerView, { RulesSubTab } from './RulesManagerView';
import EngineSettingsView from './EngineSettingsView';
import SkippedExportReportModal from './workbench/SkippedExportReportModal';
import {
  EditCategory,
  EditorialDocument,
  EditorialEdit,
  EditorialRule,
  EnginePreferences,
  SourceTableEntry,
  WorkspaceTab,
} from '@/lib/types';
import {
  DEFAULT_EDITORIAL_RULES,
  getServerRulesSnapshot,
  loadSavedRules,
  saveRulesToStorage,
  subscribeRules,
} from '@/lib/default-rules';
import {
  getServerEnginePreferencesSnapshot,
  loadEnginePreferences,
  saveEnginePreferences,
  subscribeEnginePreferences,
} from '@/lib/engine-preferences';
import { extractSourcesTable } from '@/lib/rule-engine';
import { runDeterministicRulesInWorker } from '@/lib/worker-client';
import {
  getServerBookGlossarySnapshot,
  loadBookGlossary,
  saveBookGlossary,
  subscribeBookGlossary,
} from '@/lib/ai-efficiency';
import {
  generateSampleDocxBuffer,
  MAX_DOCX_FILE_BYTES,
  parseDocxBuffer,
} from '@/lib/docx-engine';
import { triggerFileDownload } from '@/lib/report-export';
import { runStylebookComplianceAudit } from '@/lib/compliance-audit';
import {
  AppThemeId,
  applyThemeToDocument,
  getServerAppTheme,
  loadAppTheme,
  saveAppTheme,
  subscribeAppTheme,
} from '@/lib/theme-preferences';
import { useQuranVerification } from '@/hooks/useQuranVerification';
import { useWorkspacePersistence } from '@/hooks/useWorkspacePersistence';
import { useDocumentExport } from '@/hooks/useDocumentExport';
import { useEditorialEditActions } from '@/hooks/useEditorialEditActions';
import { useProofreadingPipeline } from '@/hooks/useProofreadingPipeline';

interface ToastMessage {
  id: number;
  type: 'success' | 'error';
  text: string;
}

const DEFAULT_ENABLED_CATEGORIES: EditCategory[] = [
  'quran',
  'hadith',
  'footnote',
  'spelling',
  'punctuation',
  'phrase',
  'custom',
];

export default function EditorialApp() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('editor');
  const [rulesSubTab, setRulesSubTab] = useState<RulesSubTab>('rules');
  const [tashkeelDraftText, setTashkeelDraftText] = useState<string>('');
  const [tashkeelDraftKey, setTashkeelDraftKey] = useState<number>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [document, setDocument] = useState<EditorialDocument | null>(null);
  const [edits, setEdits] = useState<EditorialEdit[]>([]);
  const [sourcesTable, setSourcesTable] = useState<SourceTableEntry[]>([]);
  const [enabledCategories, setEnabledCategories] = useState<EditCategory[]>(
    DEFAULT_ENABLED_CATEGORIES
  );

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const docLoadVersionRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rules = useSyncExternalStore(
    subscribeRules,
    loadSavedRules,
    getServerRulesSnapshot
  );
  const enginePrefs = useSyncExternalStore(
    subscribeEnginePreferences,
    loadEnginePreferences,
    getServerEnginePreferencesSnapshot
  );
  const bookGlossary = useSyncExternalStore(
    subscribeBookGlossary,
    loadBookGlossary,
    getServerBookGlossarySnapshot
  );
  const activeTheme = useSyncExternalStore(
    subscribeAppTheme,
    loadAppTheme,
    getServerAppTheme
  );

  useEffect(() => {
    applyThemeToDocument(activeTheme);
  }, [activeTheme]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const id = Date.now();
    setToast({ id, type, text });
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  const complianceChecks = useMemo(() => {
    if (!document) return [];
    return runStylebookComplianceAudit(
      document,
      sourcesTable,
      enginePrefs.lateSourceWarningCentury,
      edits
    );
  }, [document, sourcesTable, enginePrefs.lateSourceWarningCentury, edits]);

  // 1. Local Mushaf Quran verification (Web Worker primary + API fallback + single-paragraph re-check)
  const {
    isVerifyingQuran,
    runTanzilVerification,
    handleVerifyQuranTanzil,
    reverifySingleParagraphQuran,
  } = useQuranVerification({
    document,
    rules,
    enabledCategories,
    lateSourceWarningCentury: enginePrefs.lateSourceWarningCentury,
    docLoadVersionRef,
    setEdits,
    showToast,
  });

  // 2. Undo/Redo, edit status toggles, glossary protection, manual edits & smart replace
  const {
    editHistory,
    setEditHistory,
    redoHistory,
    setRedoHistory,
    handleUpdateEditStatus,
    handleBulkUpdateStatus,
    handleBulkUpdateByRule,
    handleAddTermToGlossaryFromEdit,
    handleUndoLastEditAction,
    handleRedoLastEditAction,
    handleManualEditParagraph,
    handleApplySmartReplace,
  } = useEditorialEditActions({
    activeTab,
    document,
    edits,
    rules,
    bookGlossary,
    lateSourceWarningCentury: enginePrefs.lateSourceWarningCentury,
    setDocument,
    setEdits,
    setSourcesTable,
    reverifySingleParagraphQuran,
    showToast,
  });

  // 3. Proofreading, grammar audit, and single-paragraph AI assistant pipeline
  const {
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
  } = useProofreadingPipeline({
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
  });

  // 4. IndexedDB workspace persistence & multi-chapter history
  const {
    restorableSession,
    setRestorableSession,
    recentDocuments,
    activeDocumentId,
    loadingRecentDocId,
    handleRestoreSession,
    handleDismissRestorableSession,
    handleOpenRecentDocument,
    handleDeleteRecentDocument,
  } = useWorkspacePersistence({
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
  });

  // 5. DOCX Track Changes / Clean export & printable HTML audit report
  const {
    exportMode,
    setExportMode,
    enforceLotusFont,
    setEnforceLotusFont,
    appendSourcesTable,
    setAppendSourcesTable,
    embedGrammarComments,
    setEmbedGrammarComments,
    isExporting,
    skippedExportReport,
    setSkippedExportReport,
    handleExportDocx,
    handleExportAuditReport,
  } = useDocumentExport({
    document,
    edits,
    sourcesTable,
    complianceChecks,
    showToast,
  });

  const handleUpdateBookGlossary = useCallback((nextTerms: string[]) => {
    saveBookGlossary(nextTerms);
  }, []);

  const handleSelectTheme = useCallback((nextTheme: AppThemeId) => {
    saveAppTheme(nextTheme);
  }, []);

  const handleUpdatePreferences = useCallback(
    (partial: Partial<EnginePreferences>) => {
      const current = loadEnginePreferences();
      const next: EnginePreferences = { ...current, ...partial };
      saveEnginePreferences(next);

      if (typeof partial.enableParagraphImprovement === 'boolean') {
        setEnabledCategories((prev) =>
          partial.enableParagraphImprovement
            ? prev.includes('style')
              ? prev
              : [...prev, 'style']
            : prev.filter((c) => c !== 'style')
        );
      }

      if (typeof partial.lateSourceWarningCentury === 'number' && document) {
        setSourcesTable(
          extractSourcesTable(document.paragraphs, partial.lateSourceWarningCentury)
        );
      }
    },
    [document]
  );

  const handleFileSelected = useCallback(
    async (file: File) => {
      if (!file.name.toLowerCase().endsWith('.docx')) {
        showToast('error', 'يرجى رفع ملف Microsoft Word بصيغة .docx فقط.');
        return;
      }

      if (file.size > MAX_DOCX_FILE_BYTES) {
        showToast(
          'error',
          'حجم ملف Word يتجاوز الحد الأقصى المسموح (25 ميجابايت).'
        );
        return;
      }

      const loadVersion = ++docLoadVersionRef.current;
      try {
        const buffer = await file.arrayBuffer();
        const parsed = await parseDocxBuffer(buffer, file.name, false);
        if (docLoadVersionRef.current !== loadVersion) return;
        setDocument(parsed);
        setRestorableSession(null);
        setEdits([]);
        setEditHistory([]);
        setRedoHistory([]);
        setParagraphImprovements({});
        setSourcesTable(
          extractSourcesTable(
            parsed.paragraphs,
            enginePrefs.lateSourceWarningCentury
          )
        );
        setProgress({
          running: false,
          stage: 'idle',
          currentChunk: 0,
          totalChunks: 0,
          processedParagraphs: 0,
          totalParagraphs: parsed.paragraphs.length,
        });
        setActiveTab('editor');

        // Automatically run off-main-thread local Quran DB verification on uploaded .docx
        let quranNote = '';
        try {
          const { tanzilEdits, summary } = await runTanzilVerification(
            parsed.paragraphs
          );
          if (docLoadVersionRef.current !== loadVersion) return;
          if (tanzilEdits.length > 0) {
            setEdits((prev) => (prev.length === 0 ? tanzilEdits : prev));
          }
          if (summary.totalSpans > 0) {
            const exactAligned = Math.max(
              0,
              summary.exactCount + summary.partialCount - summary.dbDiffCount
            );
            const needsReview =
              summary.unmarkedCount +
              summary.mismatchCount +
              summary.dbDiffCount +
              summary.notFoundCount;
            quranNote =
              needsReview > 0
                ? ` · المصحف المحلي: ${exactAligned} آية مطابقة، ${needsReview} تحتاج مراجعة`
                : ` · المصحف المحلي: جميع الآيات (${summary.totalSpans}) مطابقة حرفياً`;
          }
        } catch {
          // Non-blocking: document remains open even if automatic check fails
        }

        showToast(
          'success',
          `تم تحميل «${file.name}» بنجاح (${parsed.paragraphs.length} فقرة و ${parsed.wordCount} كلمة)${quranNote}.`
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'تعذّر قراءة ملف Word.';
        showToast('error', msg);
      }
    },
    [
      showToast,
      enginePrefs.lateSourceWarningCentury,
      runTanzilVerification,
      setRestorableSession,
      setEditHistory,
      setRedoHistory,
      setParagraphImprovements,
      setProgress,
    ]
  );

  const handleOpenOcrDocxBuffer = useCallback(
    async (buffer: ArrayBuffer, fileName: string) => {
      const openVersion = ++docLoadVersionRef.current;
      try {
        const parsed = await parseDocxBuffer(buffer, fileName, false);
        if (docLoadVersionRef.current !== openVersion) return;
        const activeRules = rules.filter(
          (r) => r.enabled && enabledCategories.includes(r.category)
        );
        const {
          updatedParagraphs,
          edits: initialEdits,
          sourcesTable: initialSources,
        } = await runDeterministicRulesInWorker(
          parsed.paragraphs,
          activeRules,
          enginePrefs.lateSourceWarningCentury
        );
        if (docLoadVersionRef.current !== openVersion) return;

        let combinedEdits = [...initialEdits];
        if (enabledCategories.includes('quran')) {
          try {
            const { tanzilEdits } = await runTanzilVerification(
              updatedParagraphs
            );
            if (docLoadVersionRef.current !== openVersion) return;
            if (tanzilEdits.length > 0) {
              combinedEdits = [...combinedEdits, ...tanzilEdits];
            }
          } catch {
            // Non-blocking
          }
        }
        if (docLoadVersionRef.current !== openVersion) return;

        setDocument({ ...parsed, paragraphs: updatedParagraphs });
        setRestorableSession(null);
        setEdits(combinedEdits);
        setEditHistory([]);
        setRedoHistory([]);
        setParagraphImprovements({});
        setSourcesTable(initialSources);
        setProgress({
          running: false,
          stage: 'done',
          currentChunk: 1,
          totalChunks: 1,
          processedParagraphs: updatedParagraphs.length,
          totalParagraphs: updatedParagraphs.length,
        });
        setActiveTab('editor');
        showToast(
          'success',
          `تم نقل «${fileName}» إلى المحرّر وتدقيقه تلقائياً (${combinedEdits.length} ملاحظة في ${updatedParagraphs.length} فقرة).`
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'تعذّر فتح مستند Word المحوّل من OCR.';
        showToast('error', msg);
      }
    },
    [
      showToast,
      enginePrefs.lateSourceWarningCentury,
      rules,
      enabledCategories,
      runTanzilVerification,
      setRestorableSession,
      setEditHistory,
      setRedoHistory,
      setParagraphImprovements,
      setProgress,
    ]
  );

  const handleDownloadSampleRaw = useCallback(async () => {
    try {
      const buffer = await generateSampleDocxBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      triggerFileDownload(blob, 'نموذج_خام_تجريبي_مدقق.docx');
      showToast(
        'success',
        'تم تنزيل ملف Word النموذجي الخام؛ يمكنك فتحه في Word أو رفعه للاختبار.'
      );
    } catch {
      showToast('error', 'تعذّر إنشاء الملف النموذجي.');
    }
  }, [showToast]);

  const handleToggleCategory = useCallback(
    (cat: EditCategory) => {
      if (cat === 'grammar') return;
      const isRemoving = enabledCategories.includes(cat);
      const next = isRemoving
        ? enabledCategories.length > 1
          ? enabledCategories.filter((c) => c !== cat)
          : enabledCategories
        : [...enabledCategories, cat];

      setEnabledCategories(next);

      if (cat === 'style') {
        const current = loadEnginePreferences();
        saveEnginePreferences({
          ...current,
          enableParagraphImprovement: next.includes('style'),
        });
      }
    },
    [enabledCategories]
  );

  // Sources table handlers
  const handleUpdateSourceOrigin = useCallback(
    (id: string, obtainedFrom: string) => {
      setSourcesTable((prev) =>
        prev.map((item) => (item.id === id ? { ...item, obtainedFrom } : item))
      );
    },
    []
  );

  const handleAddSourceEntry = useCallback(
    (bookTitle: string, obtainedFrom: string) => {
      setSourcesTable((prev) => [
        ...prev,
        {
          id: `src-manual-${Date.now()}`,
          bookTitle,
          obtainedFrom,
          occurrences: 1,
        },
      ]);
      showToast('success', `تمت إضافة «${bookTitle}» إلى جدول المصادر.`);
    },
    [showToast]
  );

  const handleDeleteSourceEntry = useCallback((id: string) => {
    setSourcesTable((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Rules management handlers
  const handleToggleRule = useCallback((id: string) => {
    const current = loadSavedRules();
    const next = current.map((r) =>
      r.id === id ? { ...r, enabled: !r.enabled } : r
    );
    saveRulesToStorage(next);
  }, []);

  const handleAddRule = useCallback(
    (newRule: Omit<EditorialRule, 'id' | 'isCustom' | 'enabled'>) => {
      const created: EditorialRule = {
        ...newRule,
        id: `custom-${Date.now()}`,
        enabled: true,
        isCustom: true,
      };
      saveRulesToStorage([created, ...loadSavedRules()]);
    },
    []
  );

  const handleDeleteRule = useCallback((id: string) => {
    saveRulesToStorage(loadSavedRules().filter((r) => r.id !== id));
  }, []);

  const handleResetDefaultRules = useCallback(() => {
    saveRulesToStorage(DEFAULT_EDITORIAL_RULES);
    showToast('success', 'تمت استعادة القواعد التحريرية الافتراضية.');
  }, [showToast]);

  const handleImportRules = useCallback((imported: EditorialRule[]) => {
    saveRulesToStorage(imported);
  }, []);

  const activeRulesCount = useMemo(
    () => rules.reduce((acc, r) => acc + (r.enabled ? 1 : 0), 0),
    [rules]
  );

  return (
    <div className="min-h-screen flex bg-[#F8F9F7] text-[#18231F]">
      {/* Hidden Global File Input for TopBar Upload Button */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {/* RTL Right Navigation Sidebar */}
      <SidebarNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        document={document}
        edits={edits}
        activeRulesCount={activeRulesCount}
        onDownloadSampleDocx={handleDownloadSampleRaw}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeTab={activeTab}
          document={document}
          exportMode={exportMode}
          themeId={activeTheme}
          strictPrivacyMode={enginePrefs.strictPrivacyMode}
          onToggleStrictPrivacy={() => {
            const next = !enginePrefs.strictPrivacyMode;
            handleUpdatePreferences({
              strictPrivacyMode: next,
              ...(next ? { enableProviderFallback: false } : {}),
            });
            showToast(
              'success',
              next
                ? 'تم تفعيل وضع الخصوصية الصارم (محلي فقط) — تُحجب الطلبات السحابية تلقائياً.'
                : 'تم تعطيل وضع الخصوصية الصارم — يمكنك الآن استخدام المحرّكات المحلية أو السحابية.'
            );
          }}
          onSelectTheme={handleSelectTheme}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onTriggerUpload={() => fileInputRef.current?.click()}
          onExportDocx={handleExportDocx}
          isExporting={isExporting}
        />

        <main
          className={`flex-1 p-4 lg:p-6 w-full mx-auto ${
            activeTab === 'editor' && document
              ? 'max-w-[1740px]'
              : 'max-w-[1440px]'
          }`}
        >
          {!document && restorableSession && activeTab === 'editor' && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D4E2DC] bg-[#F2F7F4] px-4 py-3 text-xs text-[#18231F]">
              <div className="flex items-center gap-2.5">
                <RotateCcw className="h-4 w-4 shrink-0 text-[#0F5C4D]" />
                <span>
                  توجد جلسة تدقيق محفوظة تلقائياً في المتصفح لملف{' '}
                  <strong className="font-semibold">
                    «{restorableSession.fileName}»
                  </strong>{' '}
                  ({restorableSession.paragraphs.length} فقرة و{' '}
                  {restorableSession.edits.length} تعديل).
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRestoreSession}
                  className="rounded-lg bg-[#0F5C4D] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0B463A]"
                >
                  استعادة الجلسة
                </button>
                <button
                  type="button"
                  onClick={handleDismissRestorableSession}
                  className="rounded-lg border border-[#D4E2DC] bg-white px-3 py-1.5 text-xs font-medium text-[#4D5E57] hover:bg-[#F8F9F7]"
                >
                  تجاهل
                </button>
              </div>
            </div>
          )}

          {activeTab === 'editor' && (
            <DocumentWorkbench
              document={document}
              edits={edits}
              progress={progress}
              grammarAuditProgress={grammarAuditProgress}
              exportMode={exportMode}
              onChangeExportMode={setExportMode}
              enforceLotusFont={enforceLotusFont}
              onToggleEnforceLotusFont={setEnforceLotusFont}
              appendSourcesTable={appendSourcesTable}
              onToggleAppendSourcesTable={setAppendSourcesTable}
              embedGrammarComments={embedGrammarComments}
              onToggleEmbedGrammarComments={setEmbedGrammarComments}
              sourcesCount={sourcesTable.length}
              complianceChecks={complianceChecks}
              useAiProofreading={enginePrefs.useAiProofreading}
              onToggleAiProofreading={(val) =>
                handleUpdatePreferences({ useAiProofreading: val })
              }
              enableParagraphImprovement={enginePrefs.enableParagraphImprovement}
              onToggleParagraphImprovement={(val) =>
                handleUpdatePreferences({ enableParagraphImprovement: val })
              }
              paragraphImprovements={paragraphImprovements}
              auditingGrammarParagraphId={auditingGrammarParagraphId}
              glossaryCount={bookGlossary.length}
              onAuditParagraphGrammar={handleAuditParagraphGrammar}
              onStandardizeFootnote={handleStandardizeFootnote}
              onImproveParagraph={handleImproveParagraph}
              onApplyParagraphImprovement={handleApplyParagraphImprovement}
              onDismissParagraphImprovement={handleDismissParagraphImprovement}
              enabledCategories={enabledCategories}
              onToggleCategory={handleToggleCategory}
              onFileSelected={handleFileSelected}
              onRunProofreading={handleRunProofreading}
              onCancelProofreading={handleCancelProofreading}
              onRunGrammarAudit={handleRunGrammarAudit}
              onCancelGrammarAudit={handleCancelGrammarAudit}
              onVerifyQuranTanzil={handleVerifyQuranTanzil}
              isVerifyingQuran={isVerifyingQuran}
              onUpdateEditStatus={handleUpdateEditStatus}
              onBulkUpdateStatus={handleBulkUpdateStatus}
              onBulkUpdateByRule={handleBulkUpdateByRule}
              onAddTermToGlossaryFromEdit={handleAddTermToGlossaryFromEdit}
              canUndo={editHistory.length > 0}
              undoLabel={editHistory[editHistory.length - 1]?.label}
              onUndoLastAction={handleUndoLastEditAction}
              canRedo={redoHistory.length > 0}
              redoLabel={redoHistory[redoHistory.length - 1]?.label}
              onRedoLastAction={handleRedoLastEditAction}
              onManualEditParagraph={handleManualEditParagraph}
              onExportDocx={handleExportDocx}
              onExportAuditReport={handleExportAuditReport}
              onGoToRules={() => {
                setRulesSubTab('rules');
                setActiveTab('rules');
              }}
              onGoToSourcesTable={() => {
                setRulesSubTab('sources');
                setActiveTab('rules');
              }}
              onGoToSettings={() => setActiveTab('settings')}
              onGoToOcr={() => setActiveTab('ocr')}
              isExporting={isExporting}
              recentDocuments={recentDocuments}
              activeDocumentId={activeDocumentId}
              loadingRecentDocId={loadingRecentDocId}
              onOpenRecentDocument={handleOpenRecentDocument}
              onDeleteRecentDocument={handleDeleteRecentDocument}
              onApplySmartReplace={handleApplySmartReplace}
            />
          )}

          {activeTab === 'tashkeel' && (
            <TashkeelView
              initialText={tashkeelDraftText}
              initialTextVersion={tashkeelDraftKey}
              strictPrivacyMode={enginePrefs.strictPrivacyMode}
              onShowToast={showToast}
            />
          )}

          {activeTab === 'hadith_search' && (
            <HadithSearchView
              onShowToast={showToast}
              onSendToTashkeel={(text) => {
                setTashkeelDraftText(text);
                setTashkeelDraftKey((k) => k + 1);
                setActiveTab('tashkeel');
              }}
            />
          )}

          {activeTab === 'ocr' && (
            <OcrConverterView
              preferences={enginePrefs}
              onOpenConvertedDocx={handleOpenOcrDocxBuffer}
              onGoToSettings={() => setActiveTab('settings')}
              onShowToast={showToast}
            />
          )}

          {activeTab === 'diff' && (
            <DiffComparisonView
              document={document}
              edits={edits}
              isExporting={isExporting}
              onExportDocx={handleExportDocx}
              onGoToEditor={() => setActiveTab('editor')}
            />
          )}

          {activeTab === 'rules' && (
            <RulesManagerView
              rules={rules}
              sourcesTable={sourcesTable}
              activeSubTab={rulesSubTab}
              onChangeSubTab={setRulesSubTab}
              onToggleRule={handleToggleRule}
              onAddRule={handleAddRule}
              onDeleteRule={handleDeleteRule}
              onResetDefaultRules={handleResetDefaultRules}
              onImportRules={handleImportRules}
              onUpdateSourceOrigin={handleUpdateSourceOrigin}
              onAddSourceEntry={handleAddSourceEntry}
              onDeleteSourceEntry={handleDeleteSourceEntry}
              onExportAuditReport={handleExportAuditReport}
            />
          )}

          {activeTab === 'settings' && (
            <EngineSettingsView
              preferences={enginePrefs}
              bookGlossary={bookGlossary}
              onUpdateBookGlossary={handleUpdateBookGlossary}
              onUpdatePreferences={handleUpdatePreferences}
              onGoToEditor={() => setActiveTab('editor')}
            />
          )}
        </main>
      </div>

      {/* Transparent Skipped-Complex-Paragraphs Export Report Modal */}
      {skippedExportReport && (
        <SkippedExportReportModal
          fileName={skippedExportReport.fileName}
          items={skippedExportReport.items}
          onClose={() => setSkippedExportReport(null)}
          onShowToast={showToast}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 left-5 z-50 max-w-md flex items-center gap-2.5 px-4 py-3 rounded-lg border text-xs font-medium shadow-md no-print ${
            toast.type === 'success'
              ? 'bg-[#FFFFFF] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FFFFFF] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" />
          )}
          <span className="leading-snug">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="إغلاق الإشعار"
            className="p-0.5 text-[#7C8B84] hover:text-[#18231F] shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
