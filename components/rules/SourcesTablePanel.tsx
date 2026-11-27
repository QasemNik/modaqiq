'use client';

import React, { useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { SourceTableEntry } from '@/lib/types';

interface SourcesTablePanelProps {
  sourcesTable: SourceTableEntry[];
  onUpdateSourceOrigin: (id: string, obtainedFrom: string) => void;
  onAddSourceEntry: (bookTitle: string, obtainedFrom: string) => void;
  onDeleteSourceEntry: (id: string) => void;
  onExportAuditReport: () => void;
}

export default function SourcesTablePanel({
  sourcesTable,
  onUpdateSourceOrigin,
  onAddSourceEntry,
  onDeleteSourceEntry,
  onExportAuditReport,
}: SourcesTablePanelProps) {
  const [newBookTitle, setNewBookTitle] = useState('');
  const [newObtainedFrom, setNewObtainedFrom] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBookTitle.trim()) return;
    onAddSourceEntry(
      newBookTitle.trim(),
      newObtainedFrom.trim() || 'برنامج نور — الطبعة الحديثة'
    );
    setNewBookTitle('');
    setNewObtainedFrom('');
  };

  return (
    <div className="space-y-5">
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="text-sm font-bold text-[#18231F]">
            جدول المصادر الإلزامي للكتاب (دليل إرشادات العمل — ص١٢)
          </h2>
          <p className="text-xs text-[#5C6B65] leading-relaxed">
            «كلّ كتاب تعملون عليه يجب وضع جدول مختصر باسم جدول المصادر توضع فيه كل المصادر التي
            تم الاعتماد عليها في الكتاب، وإذا كان الكتاب في المصدر المأخوذ منه مكرّراً بأكثر من
            طبعة فيجب ذكر الطبعة.»
          </p>
        </div>
        <button
          type="button"
          onClick={onExportAuditReport}
          disabled={sourcesTable.length === 0}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-50 transition-colors whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" />
          <span>تصدير التقرير مع جدول المصادر</span>
        </button>
      </div>

      {/* Add Manual Source Row */}
      <form
        onSubmit={handleSubmit}
        className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
      >
        <div className="md:col-span-5 space-y-1">
          <label className="block text-xs font-medium text-[#3B4A44]">اسم الكتاب</label>
          <input
            type="text"
            value={newBookTitle}
            onChange={(e) => setNewBookTitle(e.target.value)}
            placeholder="مثال: بحار الأنوار / من هدى القرآن / تاريخ اليعقوبي"
            className="w-full rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] px-3 py-2 text-xs text-[#18231F] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0F5C4D]"
          />
        </div>
        <div className="md:col-span-5 space-y-1">
          <label className="block text-xs font-medium text-[#3B4A44]">
            من أين حصلت عليه (والطبعة عند التكرار)
          </label>
          <input
            type="text"
            value={newObtainedFrom}
            onChange={(e) => setNewObtainedFrom(e.target.value)}
            placeholder="مثال: برنامج نور — الطبعة الحديثة / مكتبة فقاهت / المكتبة الشاملة"
            className="w-full rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] px-3 py-2 text-xs text-[#18231F] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0F5C4D]"
          />
        </div>
        <div className="md:col-span-2">
          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>إضافة مصدر</span>
          </button>
        </div>
      </form>

      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
        {sourcesTable.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#5C6B65] space-y-1">
            <div className="font-semibold text-[#18231F]">
              لم تُستخرج مصادر من هوامش المستند بعد
            </div>
            <p>
              ارفع ملف Word يحتوي على هوامش أو جرّب «المستند التراثي النموذجي» من محرّر
              المستندات لاستخراج جدول المصادر آلياً.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E1E5DF] bg-[#F8F9F7] text-[#4C5C56] font-semibold">
                  <th className="py-3 px-4 w-64">اسم الكتاب</th>
                  <th className="py-3 px-4">من أين حصلت عليه (والطبعة)</th>
                  <th className="py-3 px-4 w-24 text-center">المواضع</th>
                  <th className="py-3 px-4 w-14 text-center">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFE9]">
                {sourcesTable.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#FAFBF9]">
                    <td className="py-3 px-4 align-top space-y-1">
                      <div className="font-bold text-[#18231F]">{entry.bookTitle}</div>
                      {entry.advisoryNote && (
                        <div className="text-[11px] text-[#9A3412] leading-relaxed">
                          تنبيه الدليل: {entry.advisoryNote}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top">
                      <input
                        type="text"
                        value={entry.obtainedFrom}
                        onChange={(e) => onUpdateSourceOrigin(entry.id, e.target.value)}
                        className="w-full rounded-md border border-[#E1E5DF] bg-[#F8F9F7] px-2.5 py-1.5 text-xs text-[#18231F] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0F5C4D]"
                      />
                    </td>
                    <td className="py-3 px-4 align-top text-center font-mono tabular-nums text-[#5C6B65]">
                      {entry.occurrences}
                    </td>
                    <td className="py-3 px-4 align-top text-center">
                      <button
                        type="button"
                        onClick={() => onDeleteSourceEntry(entry.id)}
                        aria-label={`حذف ${entry.bookTitle}`}
                        className="p-1.5 rounded-md text-[#7C8B84] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
