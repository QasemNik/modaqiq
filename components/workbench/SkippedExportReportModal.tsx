'use client';

import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, Download, X } from 'lucide-react';
import { SkippedComplexParagraph } from '@/lib/docx-engine';
import { triggerFileDownload } from '@/lib/report-export';

interface SkippedExportReportModalProps {
  fileName: string;
  items: SkippedComplexParagraph[];
  onClose: () => void;
  onShowToast?: (type: 'success' | 'error', text: string) => void;
}

function getSourcePartArabicLabel(
  part: SkippedComplexParagraph['sourcePart']
): string {
  switch (part) {
    case 'footnotes':
      return 'هامش';
    case 'endnotes':
      return 'حاشية ختامية';
    case 'headers_footers':
      return 'رأس / تذييل';
    default:
      return 'متن';
  }
}

export default function SkippedExportReportModal({
  fileName,
  items,
  onClose,
  onShowToast,
}: SkippedExportReportModalProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopySuggested = async (item: SkippedComplexParagraph) => {
    try {
      await navigator.clipboard.writeText(item.editedSnippet);
      setCopiedId(item.paragraphId);
      onShowToast?.('success', 'تم نسخ النص المصحّح لهذه الفقرة للمعالجة اليدوية في Word.');
      setTimeout(() => {
        setCopiedId((prev) => (prev === item.paragraphId ? null : prev));
      }, 2000);
    } catch {
      onShowToast?.('error', 'تعذّر النسخ التلقائي؛ يمكنك التحديد والنسخ يدوياً.');
    }
  };

  const handleExportTxt = () => {
    const lines: string[] = [
      `تقرير الفقرات المستثناة احترازياً عند تصدير: ${fileName}`,
      `إجمالي الفقرات المستثناة: ${items.length}`,
      '================================================================',
      '',
    ];
    for (const item of items) {
      lines.push(
        `[${item.paragraphOrder}] ${getSourcePartArabicLabel(item.sourcePart)} — ${item.styleLabel}`
      );
      lines.push(`سبب الاستثناء: ${item.reasons.join('، ')}`);
      lines.push(`النص الأصلي:\n${item.rawSnippet}`);
      lines.push(`النص المصحّح المقترح:\n${item.editedSnippet}`);
      lines.push('----------------------------------------------------------------');
    }
    const blob = new Blob([lines.join('\n')], {
      type: 'text/plain;charset=utf-8',
    });
    const baseName = fileName.replace(/\.docx$/i, '');
    triggerFileDownload(blob, `${baseName}_الفقرات_المستثناة.txt`);
    onShowToast?.('success', 'تم تنزيل قائمة الفقرات المستثناة بصيغة .txt.');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#18231F]/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="تقرير الفقرات المستثناة عند التصدير"
    >
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl shadow-xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E1E5DF] bg-[#FFFBEB] flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-5 w-5 text-[#B45309] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-[#18231F]">
                تم التصدير بأمان — قائمة الفقرات المستثناة احترازياً ({items.length})
              </h2>
              <p className="text-xs text-[#78350F] leading-relaxed">
                أُبقيت هذه الفقرات دون تعديل في ملف Word المُصدَّر لحماية التراكيب المعقّدة
                (مثل الارتباطات التشعبية أو الحقول أو مربعات النص). يمكنك نسخ النص المصحّح
                لأي فقرة أدناه ولصقه يدوياً في Word.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق التقرير"
            className="p-1.5 rounded-lg text-[#78350F] hover:bg-[#FEF3C7] transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#E1E5DF] p-4 space-y-3">
          {items.map((item) => (
            <div
              key={item.paragraphId}
              className="pt-3 first:pt-0 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-[#18231F] tabular-nums">
                    فقرة #{item.paragraphOrder}
                  </span>
                  <span className="text-[#5C6B65]">·</span>
                  <span className="font-medium text-[#0F5C4D]">
                    {getSourcePartArabicLabel(item.sourcePart)} ({item.styleLabel})
                  </span>
                  <span className="text-[#5C6B65]">·</span>
                  <span className="text-[#B45309] font-medium">
                    السبب: {item.reasons.join('، ')}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopySuggested(item)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] transition-colors whitespace-nowrap"
                >
                  {copiedId === item.paragraphId ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>
                    {copiedId === item.paragraphId
                      ? 'تم النسخ'
                      : 'نسخ النص المصحّح'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg border border-[#FECACA]/80 bg-[#FEF2F2]/60 p-3 space-y-1">
                  <div className="text-[11px] font-semibold text-[#991B1B]">
                    الأصل المحفوظ في Word:
                  </div>
                  <p
                    dir="rtl"
                    lang="ar"
                    className="font-arabic-book text-sm leading-relaxed text-[#18231F] whitespace-pre-wrap break-words"
                  >
                    {item.rawSnippet}
                  </p>
                </div>

                <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4]/70 p-3 space-y-1">
                  <div className="text-[11px] font-semibold text-[#15803D]">
                    النص المصحّح (للمعالجة اليدوية):
                  </div>
                  <p
                    dir="rtl"
                    lang="ar"
                    className="font-arabic-book text-sm leading-relaxed text-[#18231F] whitespace-pre-wrap break-words"
                  >
                    {item.editedSnippet}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#E1E5DF] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleExportTxt}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>تنزيل القائمة كاملة (.txt)</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors"
          >
            فهمت، إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
