'use client';

import React, { memo, useState } from 'react';
import { PencilLine, Wand2, Loader2, Check } from 'lucide-react';
import { DocParagraph, ParagraphImprovementState } from '@/lib/types';

interface ParagraphCardProps {
  paragraph: DocParagraph;
  index: number;
  totalEditsCount: number;
  acceptedEditsCount: number;
  isSelected: boolean;
  improvementState?: ParagraphImprovementState;
  onSelect: (paragraphId: string) => void;
  onManualEdit: (paragraphId: string, newText: string) => void;
  onImproveParagraph: (paragraphId: string) => void;
  onApplyImprovement: (paragraphId: string) => void;
  onDismissImprovement: (paragraphId: string) => void;
}

const ParagraphCard = memo(function ParagraphCard({
  paragraph,
  index,
  totalEditsCount,
  acceptedEditsCount,
  isSelected,
  improvementState,
  onSelect,
  onManualEdit,
  onImproveParagraph,
  onApplyImprovement,
  onDismissImprovement,
}: ParagraphCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [manualDraft, setManualDraft] = useState('');

  const isModified = paragraph.rawText !== paragraph.editedText;
  const canImproveStyle =
    paragraph.sourcePart === 'document' &&
    !paragraph.isHeading &&
    paragraph.editedText.trim().length >= 18;

  return (
    <div
      onClick={() => onSelect(paragraph.id)}
      className={`p-5 transition-colors cursor-pointer ${
        isSelected ? 'bg-[#F3F8F6]' : 'hover:bg-[#FAFBF9]'
      }`}
    >
      {/* Paragraph Metadata Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2 text-xs text-[#5C6B65]">
        <div className="flex items-center gap-2 tabular-nums">
          <span className="font-mono text-[#7C8B84]">#{index + 1}</span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-[#3B4A44]">{paragraph.styleLabel}</span>
          {paragraph.sourcePart === 'footnotes' && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#8C6520]">قسم الحواشي</span>
            </>
          )}
          {totalEditsCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#0F5C4D] font-medium">
                {acceptedEditsCount} من {totalEditsCount} تعديل مطبّق
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3">
          {canImproveStyle && (
            <button
              type="button"
              disabled={improvementState?.loading}
              onClick={(e) => {
                e.stopPropagation();
                onImproveParagraph(paragraph.id);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#6D28D9] hover:text-[#5B21B6] disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {improvementState?.loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" />
              )}
              <span>
                {improvementState?.loading ? 'جارٍ التحليل...' : 'تحسين الصياغة'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (isEditing) {
                setIsEditing(false);
              } else {
                setManualDraft(paragraph.editedText);
                setIsEditing(true);
              }
            }}
            className="inline-flex items-center gap-1 text-xs text-[#5C6B65] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
          >
            <PencilLine className="h-3.5 w-3.5" />
            <span>{isEditing ? 'إلغاء' : 'تحرير يدوي'}</span>
          </button>
        </div>
      </div>

      {/* Paragraph Text or Inline Editor */}
      {isEditing ? (
        <div className="space-y-2.5" onClick={(e) => e.stopPropagation()}>
          <textarea
            value={manualDraft}
            onChange={(e) => setManualDraft(e.target.value)}
            rows={4}
            className="w-full rounded-lg border border-[#0F5C4D] bg-[#FFFFFF] p-3 font-arabic-book text-lg leading-loose text-[#18231F] focus:outline-none"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="px-3 py-1.5 rounded-md text-xs font-medium text-[#5C6B65] hover:bg-[#ECEFE9]"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={() => {
                onManualEdit(paragraph.id, manualDraft);
                setIsEditing(false);
              }}
              className="px-3.5 py-1.5 rounded-md text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D]"
            >
              حفظ التعديل اليدوي
            </button>
          </div>
        </div>
      ) : (
        <p
          className={`font-arabic-book leading-[2.05] text-[#18231F] ${
            paragraph.isHeading
              ? 'text-xl font-bold text-[#0F5C4D]'
              : paragraph.sourcePart === 'footnotes'
                ? 'text-base text-[#3B4A44]'
                : 'text-[19px]'
          }`}
        >
          {paragraph.editedText}
        </p>
      )}

      {/* Per-Paragraph On-Demand Nahw/Sarf & Stylistic Improvement Panel */}
      {improvementState && !isEditing && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="mt-3 rounded-lg border border-[#DDD6FE] bg-[#FAF8FF] p-3.5 space-y-2.5 text-xs"
        >
          {improvementState.loading ? (
            <div className="flex items-center gap-2 text-[#5B21B6]">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span>
                جارٍ فحص الإعراب وصيغ الأفعال وإعداد صياغة محسّنة للفقرة (مع صيانة الآيات
                والروايات)...
              </span>
            </div>
          ) : improvementState.error ? (
            <div className="flex items-center justify-between gap-2 text-[#991B1B]">
              <span>{improvementState.error}</span>
              <button
                type="button"
                onClick={() => onDismissImprovement(paragraph.id)}
                className="text-[#5C6B65] hover:text-[#18231F] whitespace-nowrap"
              >
                إغلاق
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#5B21B6]">
                  مقترح التحليل النحوي وتحسين الصياغة
                </span>
                <button
                  type="button"
                  onClick={() => onDismissImprovement(paragraph.id)}
                  className="text-[#5C6B65] hover:text-[#18231F]"
                >
                  إغلاق
                </button>
              </div>

              {improvementState.summary && (
                <p className="text-[#3B4A44] leading-relaxed">
                  {improvementState.summary}
                </p>
              )}

              {improvementState.grammarNotes &&
                improvementState.grammarNotes.length > 0 && (
                  <div className="space-y-1 pt-1 border-t border-[#E9E3FE]">
                    <div className="font-semibold text-[#1D4ED8]">
                      ملاحظات النحو والصرف والإعراب:
                    </div>
                    <ul className="space-y-1 text-[#2B3732]">
                      {improvementState.grammarNotes.map((note, nIdx) => (
                        <li key={nIdx} className="leading-relaxed">
                          <span className="text-[#B91C1C] line-through ml-1">
                            {note.original}
                          </span>
                          <span className="text-[#7C8B84] mx-1">←</span>
                          <span className="text-[#15803D] font-semibold ml-1.5">
                            {note.suggested}
                          </span>
                          <span className="text-[#4C5C56]">
                            ({note.ruleName}: {note.reason})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              {improvementState.improvedText && (
                <div className="space-y-2 pt-1.5 border-t border-[#E9E3FE]">
                  <div className="font-semibold text-[#5B21B6]">
                    الصياغة المقترحة المحسّنة:
                  </div>
                  <p className="font-arabic-book text-base leading-loose text-[#18231F] bg-[#FFFFFF] border border-[#E9E3FE] rounded-md p-3">
                    {improvementState.improvedText}
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => onDismissImprovement(paragraph.id)}
                      className="px-3 py-1.5 rounded-md text-xs font-medium text-[#5C6B65] hover:bg-[#ECE9F8] whitespace-nowrap"
                    >
                      تجاهل
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyImprovement(paragraph.id)}
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-md text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] whitespace-nowrap"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>اعتماد الصياغة</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {isModified && !isEditing && (
        <div className="mt-2 pt-2 border-t border-[#ECEFE9] text-xs text-[#5C6B65] leading-relaxed">
          <span className="font-medium text-[#7C8B84] ml-1.5">الأصل الخام:</span>
          <span className="font-arabic-book text-sm line-through decoration-[#B91C1C]/40 text-[#6B7771]">
            {paragraph.rawText}
          </span>
        </div>
      )}
    </div>
  );
});

export default ParagraphCard;
