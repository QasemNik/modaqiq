'use client';

import React, { useState } from 'react';
import { Upload, FileText, ScanText, FolderClock, Trash2, Clock } from 'lucide-react';
import { WorkspaceDocumentSummary } from '@/lib/session-storage';

interface WorkbenchZeroStateProps {
  onFileSelected: (file: File) => void;
  onGoToOcr: () => void;
  recentDocuments?: WorkspaceDocumentSummary[];
  onOpenRecentDocument?: (docId: string) => void;
  onDeleteRecentDocument?: (docId: string) => void;
}

function formatSavedDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export default function WorkbenchZeroState({
  onFileSelected,
  onGoToOcr,
  recentDocuments = [],
  onOpenRecentDocument,
  onDeleteRecentDocument,
}: WorkbenchZeroStateProps) {
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onFileSelected(file);
    }
  };

  return (
    <div className="max-w-4xl mx-auto py-8 lg:py-14 space-y-10">
      <div className="space-y-3">
        <h1 className="font-arabic-book text-3xl lg:text-4xl font-bold text-[#18231F] leading-snug [text-wrap:balance]">
          تدقيق وتحرير مستندات Word العربية مع صيانة الآيات والأحاديث والنحو والصرف
        </h1>
        <p className="text-[15px] text-[#4C5C56] leading-relaxed max-w-2xl">
          ارفع مستند Word بصيغة <span className="font-mono text-xs">.docx</span> لتطبيق قواعد
          الترقيم والإملاء وضبط الشواهد القرآنية والحديثية محلياً (أوفلاين)، مع تدقيق ذكي للنحو
          والصرف وتحسين الصياغة واستخراج نسخة تحافظ على الاستايلات وتعقّب التغييرات.
        </p>
      </div>

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`rounded-xl border border-dashed p-10 lg:p-14 text-center transition-colors duration-150 bg-[#FFFFFF] ${
          isDragOver
            ? 'border-[#0F5C4D] bg-[#F2F8F6]'
            : 'border-[#CBD4C8] hover:border-[#0F5C4D]/60'
        }`}
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-[#F1F3F0] text-[#0F5C4D] mb-4">
          <Upload className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-semibold text-[#18231F] mb-2">
          أسقط ملف Microsoft Word (.docx) هنا للبدء
        </h2>
        <p className="text-sm text-[#5C6B65] mb-6 max-w-md mx-auto">
          تُقرأ الفقرات والحواشي مباشرةً من بنية OOXML الداخلية دون المساس بالخطوط أو العناوين أو
          اتجاه النص العربي.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <label className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors whitespace-nowrap">
            <FileText className="h-4 w-4 shrink-0" />
            <span>اختيار ملف .docx من جهازك</span>
            <input
              type="file"
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFileSelected(f);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={onGoToOcr}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
          >
            <ScanText className="h-4 w-4 shrink-0 text-[#0F5C4D]" />
            <span>استخراج من PDF أو صورة (OCR)</span>
          </button>
        </div>
      </div>

      {/* Multi-Document / Chapter History (IndexedDB) */}
      {recentDocuments.length > 0 && onOpenRecentDocument && (
        <section className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#18231F]">
            <FolderClock className="h-4 w-4 text-[#0F5C4D]" />
            <span>متابعة الفصول والمستندات الأخيرة ({recentDocuments.length})</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {recentDocuments.map((doc) => (
              <div
                key={doc.id}
                className="p-4 rounded-xl border border-[#E1E5DF] bg-[#FFFFFF] hover:border-[#0F5C4D]/60 transition-colors flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenRecentDocument(doc.id)}
                    className="text-right min-w-0 flex-1 group"
                  >
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-[#0F5C4D] shrink-0" />
                      <span
                        className="text-sm font-bold text-[#18231F] group-hover:text-[#0F5C4D] truncate"
                        title={doc.fileName}
                      >
                        {doc.fileName}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5C6B65] mt-1 tabular-nums">
                      <span>{doc.wordCount.toLocaleString('ar-EG')} كلمة</span>
                      <span>·</span>
                      <span>نحو {doc.estimatedPages} صفحة</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatSavedDate(doc.savedAt)}
                      </span>
                    </div>
                  </button>

                  {onDeleteRecentDocument && (
                    <button
                      type="button"
                      onClick={() => onDeleteRecentDocument(doc.id)}
                      title="حذف من السجل المحلي"
                      aria-label={`حذف ${doc.fileName}`}
                      className="p-1.5 rounded-lg text-[#7C8B84] hover:text-[#991B1B] hover:bg-[#FEF2F2] transition-colors shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex-1 flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full bg-[#E6EBE4] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0F5C4D]"
                        style={{ width: `${doc.reviewPercent}%` }}
                      />
                    </div>
                    <span className="text-[11px] font-semibold text-[#0F5C4D] tabular-nums">
                      {doc.reviewPercent}%
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenRecentDocument(doc.id)}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] transition-colors shrink-0"
                  >
                    استكمال التحرير
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Clean 3-column Capability Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-4 border-t border-[#E1E5DF]">
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[#18231F]">
            01. قواعد قطعية فورية (أوفلاين)
          </h3>
          <p className="text-xs text-[#5C6B65] leading-relaxed">
            تنظيف المسافات والفواصل والأقواس ﴿ ﴾ و« » وتوحيد (ع) و(ص) وقواعد الهوامش والقواعد
            المخصّصة بالكامل محلياً دون الحاجة للاتصال.
          </p>
        </div>
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[#18231F]">
            02. تدقيق النحو والصرف وتحسين الصياغة
          </h3>
          <p className="text-xs text-[#5C6B65] leading-relaxed">
            فحص المبتدأ والخبر وعلامات الإعراب ومطابقة صيغ الأفعال العربية مع اقتراح تحسين
            الصياغة للفقرات النثرية دون المساس بالآيات والروايات.
          </p>
        </div>
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-[#18231F]">
            03. حفظ الاستايل وتعقّب التغييرات
          </h3>
          <p className="text-xs text-[#5C6B65] leading-relaxed">
            تعديل الفقرات المتأثرة فقط داخل XML المستند مع إدراج Track Changes وجدول المصادر
            تلقائياً في نهاية ملف Word.
          </p>
        </div>
      </div>
    </div>
  );
}
