'use client';

import { useCallback, useState } from 'react';
import {
  EditorialDocument,
  EditorialEdit,
  ExportMode,
  SourceTableEntry,
} from '@/lib/types';
import { ComplianceCheckItem } from '@/lib/compliance-audit';
import {
  DocxCommentInput,
  exportEditedDocxWithReport,
  SkippedComplexParagraph,
} from '@/lib/docx-engine';
import { generateAuditReportHtml, triggerFileDownload } from '@/lib/report-export';

interface UseDocumentExportParams {
  document: EditorialDocument | null;
  edits: EditorialEdit[];
  sourcesTable: SourceTableEntry[];
  complianceChecks: ComplianceCheckItem[];
  showToast: (type: 'success' | 'error', text: string) => void;
}

export function useDocumentExport({
  document,
  edits,
  sourcesTable,
  complianceChecks,
  showToast,
}: UseDocumentExportParams) {
  const [exportMode, setExportMode] = useState<ExportMode>('track_changes');
  const [enforceLotusFont, setEnforceLotusFont] = useState(false);
  const [appendSourcesTable, setAppendSourcesTable] = useState(true);
  const [embedGrammarComments, setEmbedGrammarComments] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [skippedExportReport, setSkippedExportReport] = useState<{
    fileName: string;
    items: SkippedComplexParagraph[];
  } | null>(null);

  const handleExportDocx = useCallback(
    async (modeOverride?: ExportMode) => {
      if (!document) return;
      const effectiveMode: ExportMode = modeOverride ?? exportMode;
      setIsExporting(true);
      try {
        const shouldAppendSources =
          appendSourcesTable && sourcesTable.length > 0;
        const acceptedEnterParagraphIds = new Set(
          edits
            .filter((e) => e.isEmptyEnterCleanup && e.status === 'accepted')
            .map((e) => e.paragraphId)
        );
        const emptyParagraphIndicesToRemove = new Set<number>();
        for (const p of document.paragraphs) {
          if (
            acceptedEnterParagraphIds.has(p.id) &&
            p.extraEmptyBeforeXmlIndices
          ) {
            for (const xmlIdx of p.extraEmptyBeforeXmlIndices) {
              emptyParagraphIndicesToRemove.add(xmlIdx);
            }
          }
        }

        const paragraphsById = new Map(
          document.paragraphs.map((p) => [p.id, p])
        );
        const commentsToEmbed: DocxCommentInput[] = embedGrammarComments
          ? edits
              .filter((e) => e.isGrammarWarning && e.status === 'pending')
              .map((e) => {
                const para = paragraphsById.get(e.paragraphId);
                if (!para) return null;
                return {
                  paragraphId: e.paragraphId,
                  sourcePart: para.sourcePart,
                  xmlIndex: para.xmlIndex,
                  footnoteId: para.footnoteId,
                  targetText: e.original,
                  suggestedText: e.suggested,
                  ruleName: e.ruleName,
                  reason: e.reason,
                  severity: e.grammarSeverity,
                  discipline: e.grammarDiscipline,
                } as DocxCommentInput;
              })
              .filter((item): item is DocxCommentInput => item !== null)
          : [];

        const {
          blob,
          skippedComplexCount,
          skippedReasons,
          skippedParagraphs,
          embeddedCommentsCount,
          modifiedParagraphsCount,
        } = await exportEditedDocxWithReport(
          document,
          effectiveMode,
          enforceLotusFont,
          shouldAppendSources ? sourcesTable : undefined,
          emptyParagraphIndicesToRemove.size > 0
            ? emptyParagraphIndicesToRemove
            : undefined,
          true,
          commentsToEmbed.length > 0 ? commentsToEmbed : undefined
        );
        const baseName = document.fileName.replace(/\.docx$/i, '');
        const suffix =
          effectiveMode === 'track_changes'
            ? 'مُصحّح_تعقب_التغييرات'
            : 'مُصحّح_نهائي';
        triggerFileDownload(blob, `${baseName}_${suffix}.docx`);

        const commentsNote =
          embeddedCommentsCount > 0
            ? ` وتضمين ${embeddedCommentsCount} تعليق صرفي ونحوي (Word Comments)`
            : '';
        const trackedNote =
          effectiveMode === 'track_changes'
            ? ` (${modifiedParagraphsCount} فقرة مسجّلة بتعقّب التغييرات Track Changes)`
            : '';

        if (skippedComplexCount > 0) {
          if (skippedParagraphs.length > 0) {
            setSkippedExportReport({
              fileName: document.fileName,
              items: skippedParagraphs,
            });
          }
          const reasonSummary = skippedReasons.slice(0, 2).join('، ');
          showToast(
            'success',
            `تم تصدير ملف Word بنجاح${trackedNote}${commentsNote}، مع إبقاء ${skippedComplexCount} فقرة دون تعديل احترازياً (${reasonSummary}) — عُرضت القائمة الكاملة للمراجعة.`
          );
        } else {
          showToast(
            'success',
            shouldAppendSources
              ? `تم تصدير ملف Word${trackedNote} مع حفظ الاستايلات وإدراج «جدول المصادر»${commentsNote}.`
              : effectiveMode === 'track_changes'
                ? `تم تصدير ملف Word بصيغة تعقّب التغييرات (Track Changes) لـ ${modifiedParagraphsCount} فقرة معدّلة${commentsNote}.`
                : `تم تصدير ملف Word النهائي النظيف مع حفظ التنسيق الأصلي${commentsNote}.`
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'حدث خطأ أثناء تصدير ملف Word.';
        showToast('error', msg);
      } finally {
        setIsExporting(false);
      }
    },
    [
      document,
      edits,
      exportMode,
      enforceLotusFont,
      appendSourcesTable,
      embedGrammarComments,
      sourcesTable,
      showToast,
    ]
  );

  const handleExportAuditReport = useCallback(() => {
    if (!document) return;
    const html = generateAuditReportHtml(
      document,
      edits,
      sourcesTable,
      complianceChecks
    );
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const baseName = document.fileName.replace(/\.docx$/i, '');
    triggerFileDownload(blob, `تقرير_التدقيق_والمصادر_${baseName}.html`);
    showToast(
      'success',
      'تم تنزيل تقرير التدقيق وجدول المصادر بصيغة قابلة للطباعة.'
    );
  }, [document, edits, sourcesTable, complianceChecks, showToast]);

  return {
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
  };
}
