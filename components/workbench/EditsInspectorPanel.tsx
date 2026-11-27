'use client';

import React from 'react';
import {
  Sparkles,
  Check,
  X,
  RotateCcw,
  CheckCheck,
  Download,
} from 'lucide-react';
import {
  CATEGORY_META,
  EditCategory,
  EditStatus,
  EditorialEdit,
} from '@/lib/types';

interface EditsInspectorPanelProps {
  allCategories: EditCategory[];
  totalEditsCount: number;
  filteredEdits: EditorialEdit[];
  stats: { accepted: number; rejected: number; pending: number };
  filterCategory: EditCategory | 'all';
  filterStatus: EditStatus | 'all';
  isRunning: boolean;
  isExporting: boolean;
  onChangeFilterCategory: (cat: EditCategory | 'all') => void;
  onChangeFilterStatus: (status: EditStatus | 'all') => void;
  onRunProofreading: () => void;
  onUpdateEditStatus: (editId: string, status: EditStatus) => void;
  onBulkUpdateStatus: (status: EditStatus, category?: EditCategory) => void;
  onSelectParagraph: (paragraphId: string) => void;
  onExportDocx: () => void;
}

export default function EditsInspectorPanel({
  allCategories,
  totalEditsCount,
  filteredEdits,
  stats,
  filterCategory,
  filterStatus,
  isRunning,
  isExporting,
  onChangeFilterCategory,
  onChangeFilterStatus,
  onRunProofreading,
  onUpdateEditStatus,
  onBulkUpdateStatus,
  onSelectParagraph,
  onExportDocx,
}: EditsInspectorPanelProps) {
  return (
    <section className="xl:col-span-5 bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[#E1E5DF] bg-[#FAFBF9] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold text-[#18231F]">
            سجل التعديلات والملاحظات ({filteredEdits.length})
          </div>
          {totalEditsCount > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onBulkUpdateStatus(
                    'accepted',
                    filterCategory === 'all' ? undefined : filterCategory
                  )
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5C4D] hover:underline whitespace-nowrap"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>قبول الكل</span>
              </button>
              <span className="text-[#CBD4C8]">|</span>
              <button
                type="button"
                onClick={() =>
                  onBulkUpdateStatus(
                    'rejected',
                    filterCategory === 'all' ? undefined : filterCategory
                  )
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#5C6B65] hover:text-[#B91C1C] transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3 w-3" />
                <span>رفض الكل</span>
              </button>
            </div>
          )}
        </div>

        {/* Filter Bar */}
        {totalEditsCount > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="تصفية حسب التصنيف"
              value={filterCategory}
              onChange={(e) =>
                onChangeFilterCategory(e.target.value as EditCategory | 'all')
              }
              className="text-xs bg-[#FFFFFF] border border-[#D4DCD1] rounded-md px-2.5 py-1.5 text-[#18231F] focus:outline-none focus:border-[#0F5C4D]"
            >
              <option value="all">جميع التصنيفات</option>
              {allCategories.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_META[c].label}
                </option>
              ))}
            </select>

            <select
              aria-label="تصفية حسب الحالة"
              value={filterStatus}
              onChange={(e) =>
                onChangeFilterStatus(e.target.value as EditStatus | 'all')
              }
              className="text-xs bg-[#FFFFFF] border border-[#D4DCD1] rounded-md px-2.5 py-1.5 text-[#18231F] focus:outline-none focus:border-[#0F5C4D]"
            >
              <option value="all">جميع الحالات</option>
              <option value="accepted">المقبول فقط ({stats.accepted})</option>
              <option value="pending">قيد المراجعة ({stats.pending})</option>
              <option value="rejected">المرفوض فقط ({stats.rejected})</option>
            </select>
          </div>
        )}
      </div>

      <div className="divide-y divide-[#ECEFE9] max-h-[68vh] overflow-y-auto">
        {totalEditsCount === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-[#F1F3F0] text-[#5C6B65]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="text-sm font-semibold text-[#18231F]">
              لم يُجرَ التدقيق على هذا المستند بعد
            </div>
            <p className="text-xs text-[#5C6B65] leading-relaxed max-w-xs mx-auto">
              اضغط على «بدء التدقيق التحريري» في الأعلى لفحص القواعد القطعية والنحو والصرف
              والآيات والأحاديث والهوامش.
            </p>
            <button
              type="button"
              onClick={onRunProofreading}
              disabled={isRunning}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>بدء التدقيق الآن</span>
            </button>
          </div>
        ) : filteredEdits.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5C6B65]">
            لا توجد ملاحظات مطابقة للتصفية الحالية.
          </div>
        ) : (
          filteredEdits.map((edit) => {
            const cat = CATEGORY_META[edit.category];
            const isAccepted = edit.status === 'accepted';
            const isRejected = edit.status === 'rejected';

            return (
              <div
                key={edit.id}
                className={`p-4 space-y-2.5 transition-colors ${
                  isRejected ? 'bg-[#FAFBF9] opacity-70' : 'bg-[#FFFFFF]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`font-semibold ${cat.accentText}`}>
                      {cat.label}
                    </span>
                    <span className="text-[#9AA5A0]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[#5C6B65] truncate">
                      {edit.source === 'ai_agent' ? 'تحليل ذكي' : 'محرّك القواعد'}
                    </span>
                  </div>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      isAccepted
                        ? 'text-[#15803D]'
                        : isRejected
                          ? 'text-[#B91C1C]'
                          : 'text-[#B45309]'
                    }`}
                  >
                    {isAccepted ? 'مقبول' : isRejected ? 'مرفوض' : 'قيد المراجعة'}
                  </span>
                </div>

                <div className="rounded-lg bg-[#F8F9F7] border border-[#ECEFE9] p-3 space-y-1.5 font-arabic-book text-base leading-relaxed">
                  <div className="text-[#B91C1C] line-through decoration-[#B91C1C]/60 break-words">
                    {edit.original}
                  </div>
                  <div className="text-[#15803D] font-bold break-words">
                    {edit.suggested}
                  </div>
                </div>

                <div className="text-xs text-[#4C5C56] leading-relaxed">
                  <span className="font-semibold text-[#18231F]">{edit.ruleName}: </span>
                  {edit.reason}
                  {edit.reference && (
                    <span className="block mt-1 text-[#8C6520] font-medium">
                      المرجع: {edit.reference}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => onSelectParagraph(edit.paragraphId)}
                    className="text-[11px] text-[#5C6B65] hover:text-[#0F5C4D] hover:underline"
                  >
                    الانتقال للفقرة
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onUpdateEditStatus(edit.id, 'accepted')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        isAccepted
                          ? 'bg-[#0F5C4D] text-white'
                          : 'bg-[#F1F3F0] text-[#18231F] hover:bg-[#0F5C4D] hover:text-white'
                      }`}
                    >
                      <Check className="h-3 w-3" />
                      <span>قبول</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateEditStatus(edit.id, 'rejected')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        isRejected
                          ? 'bg-[#B91C1C] text-white'
                          : 'bg-[#F1F3F0] text-[#3B4A44] hover:bg-[#FEE2E2] hover:text-[#B91C1C]'
                      }`}
                    >
                      <X className="h-3 w-3" />
                      <span>رفض</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {totalEditsCount > 0 && (
        <div className="p-4 border-t border-[#E1E5DF] bg-[#FAFBF9] flex items-center justify-between gap-3">
          <div className="text-xs text-[#5C6B65] tabular-nums">
            جاهز للتصدير بـ {stats.accepted} تعديل مقبول
          </div>
          <button
            type="button"
            onClick={onExportDocx}
            disabled={isExporting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isExporting ? 'جارٍ التجهيز...' : 'تحميل ملف Word'}</span>
          </button>
        </div>
      )}
    </section>
  );
}
