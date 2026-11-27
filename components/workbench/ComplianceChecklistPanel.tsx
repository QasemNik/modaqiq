'use client';

import React, { useState } from 'react';
import {
  ClipboardCheck,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { ComplianceCheckItem } from '@/lib/compliance-audit';
import { EditCategory } from '@/lib/types';

interface ComplianceChecklistPanelProps {
  checks: ComplianceCheckItem[];
  onFilterByCategory: (cat: EditCategory) => void;
  onOpenSourcesTable: () => void;
}

export default function ComplianceChecklistPanel({
  checks,
  onFilterByCategory,
  onOpenSourcesTable,
}: ComplianceChecklistPanelProps) {
  const [expanded, setExpanded] = useState(true);

  if (checks.length === 0) return null;

  const passedCount = checks.filter((c) => c.status === 'pass').length;

  return (
    <section className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-5 py-3 bg-[#FAFBF9] hover:bg-[#F3F6F2] transition-colors flex items-center justify-between gap-4 text-right"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <ClipboardCheck className="h-4 w-4 text-[#0F5C4D] shrink-0" />
          <span className="font-bold text-[#18231F]">
            قائمة التحقق من مطابقة دليل «إرشادات وقواعد العمل»
          </span>
          <span className="text-[#9AA5A0]" aria-hidden="true">
            ·
          </span>
          <span className="text-[#5C6B65] tabular-nums">
            {passedCount} من {checks.length} ضوابط مطابقة حالياً
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-[#5C6B65] shrink-0">
          <span>{expanded ? 'إخفاء التفاصيل' : 'عرض التفاصيل'}</span>
          {expanded ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 divide-y md:divide-y-0 border-t border-[#E1E5DF] bg-[#FFFFFF]">
          {checks.map((check) => {
            const isPass = check.status === 'pass';
            return (
              <button
                key={check.id}
                type="button"
                onClick={() => {
                  if (check.actionType === 'open_sources') {
                    onOpenSourcesTable();
                  } else if (check.targetCategory) {
                    onFilterByCategory(check.targetCategory);
                  }
                }}
                className="p-3.5 text-right border-b border-l border-[#ECEFE9] hover:bg-[#FAFBF9] transition-colors flex items-start gap-2.5"
              >
                {isPass ? (
                  <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-[#B45309] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-semibold text-[#18231F] leading-snug">
                    {check.title}
                    <span className="mr-1.5 font-normal text-[#7C8B84]">
                      ({check.pageRef})
                    </span>
                  </div>
                  <div
                    className={`text-[11px] tabular-nums ${
                      isPass ? 'text-[#15803D]' : 'text-[#B45309] font-medium'
                    }`}
                  >
                    {check.summary}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
