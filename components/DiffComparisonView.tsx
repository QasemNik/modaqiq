'use client';

import React, { useMemo, useState } from 'react';
import { diffWordsWithSpace } from 'diff';
import { Search, GitCompareArrows, Columns2, AlignJustify, FileText } from 'lucide-react';
import { DocParagraph, EditorialDocument, EditorialEdit } from '@/lib/types';

interface DiffComparisonViewProps {
  document: EditorialDocument | null;
  edits: EditorialEdit[];
  onGoToEditor: () => void;
}

interface DiffParagraphCardProps {
  paragraph: DocParagraph;
  acceptedEditCount: number;
  viewMode: 'side_by_side' | 'unified';
}

const DiffParagraphCard = React.memo(function DiffParagraphCard({
  paragraph,
  acceptedEditCount,
  viewMode,
}: DiffParagraphCardProps) {
  const parts = useMemo(
    () => diffWordsWithSpace(paragraph.rawText, paragraph.editedText),
    [paragraph.rawText, paragraph.editedText]
  );

  const isUnchanged = paragraph.rawText === paragraph.editedText;

  return (
    <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
      <div className="px-5 py-2.5 bg-[#FAFBF9] border-b border-[#ECEFE9] flex items-center justify-between text-xs text-[#5C6B65]">
        <div className="flex items-center gap-2 tabular-nums">
          <span className="font-medium text-[#18231F]">{paragraph.styleLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{paragraph.sourcePart === 'footnotes' ? 'حاشية' : 'متن المستند'}</span>
        </div>
        <div className="tabular-nums">
          {isUnchanged
            ? 'دون تغيير'
            : `${Math.max(1, acceptedEditCount)} تعديل مُعتمد`}
        </div>
      </div>

      {viewMode === 'side_by_side' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#ECEFE9]">
          <div className="p-5 space-y-2">
            <div className="text-[11px] font-semibold text-[#7C8B84]">
              النص الخام الأصلي
            </div>
            <p className="font-arabic-book text-lg leading-[2.05] text-[#2B3732]">
              {parts.map((part, i) => {
                if (part.added) return null;
                if (part.removed) {
                  return (
                    <mark
                      key={i}
                      className="bg-[#FEE2E2] text-[#991B1B] line-through decoration-[#B91C1C]/70 rounded px-0.5"
                    >
                      {part.value}
                    </mark>
                  );
                }
                return <React.Fragment key={i}>{part.value}</React.Fragment>;
              })}
            </p>
          </div>

          <div className="p-5 space-y-2 bg-[#FCFDFC]">
            <div className="text-[11px] font-semibold text-[#0F5C4D]">
              النص المُصحّح بعد التحرير
            </div>
            <p className="font-arabic-book text-lg leading-[2.05] text-[#18231F]">
              {parts.map((part, i) => {
                if (part.removed) return null;
                if (part.added) {
                  return (
                    <mark
                      key={i}
                      className="bg-[#DCFCE7] text-[#166534] font-semibold rounded px-0.5"
                    >
                      {part.value}
                    </mark>
                  );
                }
                return <React.Fragment key={i}>{part.value}</React.Fragment>;
              })}
            </p>
          </div>
        </div>
      ) : (
        <div className="p-5">
          <p className="font-arabic-book text-lg leading-[2.1] text-[#18231F]">
            {parts.map((part, i) => {
              if (part.removed) {
                return (
                  <mark
                    key={i}
                    className="bg-[#FEE2E2] text-[#991B1B] line-through decoration-[#B91C1C]/70 rounded px-0.5 mx-0.5"
                  >
                    {part.value}
                  </mark>
                );
              }
              if (part.added) {
                return (
                  <mark
                    key={i}
                    className="bg-[#DCFCE7] text-[#166534] font-semibold rounded px-0.5 mx-0.5"
                  >
                    {part.value}
                  </mark>
                );
              }
              return <React.Fragment key={i}>{part.value}</React.Fragment>;
            })}
          </p>
        </div>
      )}
    </div>
  );
});

export default function DiffComparisonView({
  document,
  edits,
  onGoToEditor,
}: DiffComparisonViewProps) {
  const [viewMode, setViewMode] = useState<'side_by_side' | 'unified'>('side_by_side');
  const [onlyModified, setOnlyModified] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const acceptedCountByParagraph = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of edits) {
      if (e.status === 'accepted') {
        counts.set(e.paragraphId, (counts.get(e.paragraphId) ?? 0) + 1);
      }
    }
    return counts;
  }, [edits]);

  const modifiedCount = useMemo(() => {
    if (!document) return 0;
    let count = 0;
    for (const p of document.paragraphs) {
      if (p.rawText !== p.editedText) count += 1;
    }
    return count;
  }, [document]);

  const filteredParagraphs = useMemo(() => {
    if (!document) return [];
    const q = searchQuery.trim();
    return document.paragraphs.filter((p) => {
      if (onlyModified && p.rawText === p.editedText) return false;
      if (q && !p.rawText.includes(q) && !p.editedText.includes(q)) return false;
      return true;
    });
  }, [document, onlyModified, searchQuery]);

  if (!document) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-[#F1F3F0] text-[#5C6B65]">
          <GitCompareArrows className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold text-[#18231F]">
          لا يوجد مستند للمقارنة حالياً
        </h2>
        <p className="text-sm text-[#5C6B65] leading-relaxed">
          ارفع ملف Word أو حمّل النص النموذجي من «محرّر المستندات» لمقارنة النص الخام بالنص
          المُصحّح على مستوى الكلمة.
        </p>
        <button
          type="button"
          onClick={onGoToEditor}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors"
        >
          <FileText className="h-3.5 w-3.5" />
          <span>العودة إلى محرّر المستندات</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {/* View Mode Switch */}
          <div className="inline-flex items-center p-0.5 bg-[#F1F3F0] rounded-lg border border-[#E1E5DF]">
            <button
              type="button"
              onClick={() => setViewMode('side_by_side')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'side_by_side'
                  ? 'bg-[#FFFFFF] text-[#0F5C4D] shadow-xs'
                  : 'text-[#5C6B65] hover:text-[#18231F]'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              <span>مقارنة متجاورة</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('unified')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'unified'
                  ? 'bg-[#FFFFFF] text-[#0F5C4D] shadow-xs'
                  : 'text-[#5C6B65] hover:text-[#18231F]'
              }`}
            >
              <AlignJustify className="h-3.5 w-3.5" />
              <span>عرض مدمج (Inline)</span>
            </button>
          </div>

          {/* Filter toggle */}
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#3B4A44] cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={onlyModified}
              onChange={(e) => setOnlyModified(e.target.checked)}
              className="accent-[#0F5C4D] h-3.5 w-3.5"
            />
            <span>الفقرات المعدّلة فقط ({modifiedCount})</span>
          </label>
        </div>

        {/* Search + Legend */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-3 text-xs text-[#5C6B65]">
            <span className="inline-flex items-center gap-1">
              <span className="inline-block px-1.5 py-0.5 rounded bg-[#FEE2E2] text-[#B91C1C] line-through">
                محذوف
              </span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block px-1.5 py-0.5 rounded bg-[#DCFCE7] text-[#15803D] font-semibold">
                مُضاف / مُصحّح
              </span>
            </span>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#7C8B84] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث داخل الفقرات..."
              className="w-52 rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] pr-8 pl-3 py-1.5 text-xs text-[#18231F] placeholder:text-[#7C8B84] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0F5C4D]"
            />
          </div>
        </div>
      </div>

      {/* Comparison Rows */}
      {filteredParagraphs.length === 0 ? (
        <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-10 text-center space-y-2">
          <div className="text-sm font-semibold text-[#18231F]">
            {modifiedCount === 0
              ? 'لا توجد تغييرات مطبّقة بعد'
              : 'لا توجد فقرات مطابقة لبحثك'}
          </div>
          <p className="text-xs text-[#5C6B65]">
            {modifiedCount === 0
              ? 'قم بتشغيل التدقيق التحريري من محرّر المستندات أو أوقف خيار «الفقرات المعدّلة فقط» لعرض كامل النص.'
              : 'جرّب تغيير عبارة البحث أو عرض جميع الفقرات.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredParagraphs.map((p) => (
            <DiffParagraphCard
              key={p.id}
              paragraph={p}
              acceptedEditCount={acceptedCountByParagraph.get(p.id) ?? 0}
              viewMode={viewMode}
            />
          ))}
        </div>
      )}
    </div>
  );
}
