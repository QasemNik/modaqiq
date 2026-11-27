'use client';

import React, { useState } from 'react';
import { Upload, FileText, BookOpenCheck, Download } from 'lucide-react';

interface WorkbenchZeroStateProps {
  onFileSelected: (file: File) => void;
  onLoadSampleDocument: () => void;
  onDownloadSampleRaw: () => void;
}

export default function WorkbenchZeroState({
  onFileSelected,
  onLoadSampleDocument,
  onDownloadSampleRaw,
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
            onClick={onLoadSampleDocument}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold text-[#0F5C4D] bg-[#ECF6F3] hover:bg-[#DDEEE8] transition-colors whitespace-nowrap"
          >
            <BookOpenCheck className="h-4 w-4 shrink-0" />
            <span>تجربة بمستند تراثي نموذجي</span>
          </button>

          <button
            type="button"
            onClick={onDownloadSampleRaw}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>تحميل النموذج الخام للتجربة</span>
          </button>
        </div>
      </div>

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
