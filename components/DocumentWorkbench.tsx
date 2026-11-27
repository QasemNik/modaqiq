'use client';

import React, { useCallback, useMemo, useState } from 'react';
import {
  FileText,
  Sparkles,
  FileSpreadsheet,
  AlertCircle,
  SlidersHorizontal,
  Settings2,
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
import { ComplianceCheckItem } from '@/lib/compliance-audit';
import WorkbenchZeroState from './workbench/WorkbenchZeroState';
import ComplianceChecklistPanel from './workbench/ComplianceChecklistPanel';
import ParagraphCard from './workbench/ParagraphCard';
import EditsInspectorPanel from './workbench/EditsInspectorPanel';

interface DocumentWorkbenchProps {
  document: EditorialDocument | null;
  edits: EditorialEdit[];
  progress: ProofreadProgress;
  exportMode: ExportMode;
  onChangeExportMode: (mode: ExportMode) => void;
  enforceLotusFont: boolean;
  onToggleEnforceLotusFont: (val: boolean) => void;
  appendSourcesTable: boolean;
  onToggleAppendSourcesTable: (val: boolean) => void;
  sourcesCount: number;
  complianceChecks: ComplianceCheckItem[];
  useAiProofreading: boolean;
  onToggleAiProofreading: (val: boolean) => void;
  enableParagraphImprovement: boolean;
  onToggleParagraphImprovement: (val: boolean) => void;
  paragraphImprovements: Record<string, ParagraphImprovementState>;
  onImproveParagraph: (paragraphId: string) => void;
  onApplyParagraphImprovement: (paragraphId: string) => void;
  onDismissParagraphImprovement: (paragraphId: string) => void;
  enabledCategories: EditCategory[];
  onToggleCategory: (cat: EditCategory) => void;
  onFileSelected: (file: File) => void;
  onLoadSampleDocument: () => void;
  onDownloadSampleRaw: () => void;
  onRunProofreading: () => void;
  onUpdateEditStatus: (editId: string, status: EditStatus) => void;
  onBulkUpdateStatus: (status: EditStatus, category?: EditCategory) => void;
  onManualEditParagraph: (paragraphId: string, newText: string) => void;
  onExportDocx: () => void;
  onExportAuditReport: () => void;
  onGoToRules: () => void;
  onGoToSourcesTable: () => void;
  onGoToSettings: () => void;
  isExporting: boolean;
}

const ALL_CATEGORIES: EditCategory[] = [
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

export default function DocumentWorkbench({
  document,
  edits,
  progress,
  exportMode,
  onChangeExportMode,
  enforceLotusFont,
  onToggleEnforceLotusFont,
  appendSourcesTable,
  onToggleAppendSourcesTable,
  sourcesCount,
  complianceChecks,
  useAiProofreading,
  onToggleAiProofreading,
  enableParagraphImprovement,
  onToggleParagraphImprovement,
  paragraphImprovements,
  onImproveParagraph,
  onApplyParagraphImprovement,
  onDismissParagraphImprovement,
  enabledCategories,
  onToggleCategory,
  onFileSelected,
  onLoadSampleDocument,
  onDownloadSampleRaw,
  onRunProofreading,
  onUpdateEditStatus,
  onBulkUpdateStatus,
  onManualEditParagraph,
  onExportDocx,
  onExportAuditReport,
  onGoToRules,
  onGoToSourcesTable,
  onGoToSettings,
  isExporting,
}: DocumentWorkbenchProps) {
  const [selectedParagraphId, setSelectedParagraphId] = useState<string | null>(null);
  const [filterCategory, setFilterCategory] = useState<EditCategory | 'all'>('all');
  const [filterStatus, setFilterStatus] = useState<EditStatus | 'all'>('all');

  const editCountsByParagraph = useMemo(() => {
    const map = new Map<string, { total: number; accepted: number }>();
    for (const edit of edits) {
      const current = map.get(edit.paragraphId) ?? { total: 0, accepted: 0 };
      current.total += 1;
      if (edit.status === 'accepted') current.accepted += 1;
      map.set(edit.paragraphId, current);
    }
    return map;
  }, [edits]);

  const filteredEdits = useMemo(() => {
    return edits.filter((e) => {
      if (selectedParagraphId && e.paragraphId !== selectedParagraphId) return false;
      if (filterCategory !== 'all' && e.category !== filterCategory) return false;
      if (filterStatus !== 'all' && e.status !== filterStatus) return false;
      return true;
    });
  }, [edits, selectedParagraphId, filterCategory, filterStatus]);

  const stats = useMemo(() => {
    let accepted = 0;
    let rejected = 0;
    let pending = 0;
    for (const e of edits) {
      if (e.status === 'accepted') accepted++;
      else if (e.status === 'rejected') rejected++;
      else pending++;
    }
    const modifiedParagraphs = document
      ? document.paragraphs.filter((p) => p.rawText !== p.editedText).length
      : 0;
    return { accepted, rejected, pending, modifiedParagraphs };
  }, [edits, document]);

  const handleToggleSelectParagraph = useCallback((paragraphId: string) => {
    setSelectedParagraphId((prev) => (prev === paragraphId ? null : paragraphId));
  }, []);

  const handleComplianceCategoryFilter = useCallback((cat: EditCategory) => {
    setFilterCategory(cat);
    setSelectedParagraphId(null);
  }, []);

  if (!document) {
    return (
      <WorkbenchZeroState
        onFileSelected={onFileSelected}
        onLoadSampleDocument={onLoadSampleDocument}
        onDownloadSampleRaw={onDownloadSampleRaw}
      />
    );
  }

  const progressPct =
    progress.totalParagraphs > 0
      ? Math.min(100, Math.round((progress.processedParagraphs / progress.totalParagraphs) * 100))
      : 0;

  return (
    <div className="space-y-5">
      {/* Document Metadata & Controls Toolbar */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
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
              <span aria-hidden="true">·</span>
              <span>
                {edits.length > 0
                  ? `${edits.length} ملاحظة (${stats.accepted} مقبول / ${stats.pending} قيد المراجعة / ${stats.rejected} مرفوض)`
                  : useAiProofreading
                    ? 'الوضع الهجين (القواعد + الذكاء الاصطناعي)'
                    : 'الوضع الأوفلاين (القواعد المحلية فقط)'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#E1E5DF] bg-[#F8F9F7] text-xs font-medium text-[#18231F] cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={useAiProofreading}
                onChange={(e) => onToggleAiProofreading(e.target.checked)}
                className="accent-[#0F5C4D] h-3.5 w-3.5"
              />
              <span>التدقيق الذكي (النحو والصرف)</span>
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
              <span>اقتراح تحسين صياغة الفقرات</span>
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

            <button
              type="button"
              onClick={onRunProofreading}
              disabled={progress.running}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>
                {progress.running
                  ? 'جارٍ التدقيق التحريري...'
                  : edits.length > 0
                    ? 'إعادة تشغيل التدقيق'
                    : 'بدء التدقيق التحريري'}
              </span>
            </button>
          </div>
        </div>

        {/* Category Scope & Export Options */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#ECEFE9]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-[#5C6B65] ml-1.5">نطاق التدقيق:</span>
            {ALL_CATEGORIES.map((cat) => {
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
              <span>إدراج جدول المصادر في نهاية Word ({sourcesCount})</span>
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
                  : `المرحلة 2 من 2: التدقيق الذكي للنحو والصرف والآيات والأحاديث (الدفعة ${progress.currentChunk} من ${progress.totalChunks})...`}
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
      </div>

      {/* Live PDF Stylebook Compliance Checklist */}
      <ComplianceChecklistPanel
        checks={complianceChecks}
        onFilterByCategory={handleComplianceCategoryFilter}
        onOpenSourcesTable={onGoToSourcesTable}
      />

      {/* Main Split Editorial Workbench */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-7 bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E1E5DF] bg-[#FAFBF9] flex items-center justify-between gap-3">
            <div className="text-sm font-semibold text-[#18231F]">
              معاينة المستند والفقرات ({document.paragraphs.length})
            </div>
            <div className="text-xs text-[#5C6B65] tabular-nums">
              {stats.modifiedParagraphs} فقرة معدّلة
              {selectedParagraphId && (
                <button
                  type="button"
                  onClick={() => setSelectedParagraphId(null)}
                  className="mr-3 text-[#0F5C4D] font-medium hover:underline"
                >
                  عرض جميع الملاحظات
                </button>
              )}
            </div>
          </div>

          <div className="divide-y divide-[#ECEFE9] max-h-[68vh] overflow-y-auto">
            {document.paragraphs.map((p, index) => {
              const counts = editCountsByParagraph.get(p.id);
              return (
                <ParagraphCard
                  key={p.id}
                  paragraph={p}
                  index={index}
                  totalEditsCount={counts?.total ?? 0}
                  acceptedEditsCount={counts?.accepted ?? 0}
                  isSelected={selectedParagraphId === p.id}
                  improvementState={paragraphImprovements[p.id]}
                  onSelect={handleToggleSelectParagraph}
                  onManualEdit={onManualEditParagraph}
                  onImproveParagraph={onImproveParagraph}
                  onApplyImprovement={onApplyParagraphImprovement}
                  onDismissImprovement={onDismissParagraphImprovement}
                />
              );
            })}
          </div>
        </section>

        <EditsInspectorPanel
          allCategories={ALL_CATEGORIES}
          totalEditsCount={edits.length}
          filteredEdits={filteredEdits}
          stats={stats}
          filterCategory={filterCategory}
          filterStatus={filterStatus}
          isRunning={progress.running}
          isExporting={isExporting}
          onChangeFilterCategory={setFilterCategory}
          onChangeFilterStatus={setFilterStatus}
          onRunProofreading={onRunProofreading}
          onUpdateEditStatus={onUpdateEditStatus}
          onBulkUpdateStatus={onBulkUpdateStatus}
          onSelectParagraph={setSelectedParagraphId}
          onExportDocx={onExportDocx}
        />
      </div>
    </div>
  );
}
