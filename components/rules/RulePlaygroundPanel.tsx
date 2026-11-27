'use client';

import React, { useMemo, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { EditorialRule } from '@/lib/types';
import { applyRulesToText } from '@/lib/rule-engine';

interface RulePlaygroundPanelProps {
  rules: EditorialRule[];
}

const DEFAULT_DOCUMENT_SAMPLE =
  'قال الإمام الصادق عليه السلام والأئمة (ع) وعن النبي صلى الله عليه وآله وسلم : "طلب العلم فريضة" , بناءاً على ذلك انشاء الله .';

const DEFAULT_FOOTNOTE_SAMPLE =
  'الأمالي للصدوق، ج١، ص٣٤٥ ; نهج البلاغة: الخطبة 32';

export default function RulePlaygroundPanel({ rules }: RulePlaygroundPanelProps) {
  const [testScope, setTestScope] = useState<'document' | 'footnotes'>('document');
  const [testInput, setTestInput] = useState(DEFAULT_DOCUMENT_SAMPLE);

  const liveResult = useMemo(
    () => applyRulesToText(testInput, rules, testScope),
    [testInput, rules, testScope]
  );

  return (
    <div className="xl:col-span-5 bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 flex flex-col justify-between space-y-4">
      <div className="space-y-3">
        <div className="flex items-center justify-between border-b border-[#ECEFE9] pb-3">
          <h2 className="text-sm font-bold text-[#18231F] flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-[#0F5C4D]" />
            <span>مختبر القواعد الفوري</span>
          </h2>
          <div className="inline-flex items-center p-0.5 bg-[#F1F3F0] rounded-md text-[11px]">
            <button
              type="button"
              onClick={() => {
                setTestScope('document');
                setTestInput(DEFAULT_DOCUMENT_SAMPLE);
              }}
              className={`px-2 py-0.5 rounded ${
                testScope === 'document'
                  ? 'bg-white text-[#0F5C4D] font-semibold'
                  : 'text-[#5C6B65]'
              }`}
            >
              اختبار متن
            </button>
            <button
              type="button"
              onClick={() => {
                setTestScope('footnotes');
                setTestInput(DEFAULT_FOOTNOTE_SAMPLE);
              }}
              className={`px-2 py-0.5 rounded ${
                testScope === 'footnotes'
                  ? 'bg-white text-[#0F5C4D] font-semibold'
                  : 'text-[#5C6B65]'
              }`}
            >
              اختبار هامش
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[#5C6B65]">
            نص تجريبي (
            {testScope === 'footnotes' ? 'قواعد الهوامش مفعّلة' : 'قواعد المتن مفعّلة'}):
          </label>
          <textarea
            value={testInput}
            onChange={(e) => setTestInput(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] p-3 font-arabic-book text-base leading-loose text-[#18231F] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0F5C4D]"
          />
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[#0F5C4D]">
            النتيجة الفورية ({liveResult.edits.length} قاعدة منطبقة):
          </div>
          <div className="rounded-lg border border-[#D8E7E2] bg-[#F5FAF8] p-3 font-arabic-book text-base leading-loose text-[#18231F]">
            {liveResult.transformedText}
          </div>
        </div>
      </div>

      {liveResult.edits.length > 0 && (
        <div className="pt-2 border-t border-[#ECEFE9] text-xs text-[#5C6B65] space-y-1">
          <div className="font-medium text-[#3B4A44]">القواعد المفعّلة:</div>
          <div className="flex flex-wrap gap-x-2 gap-y-1">
            {liveResult.edits.map((ed, idx) => (
              <span key={`${ed.ruleName}-${idx}`}>
                {ed.ruleName}
                {idx < liveResult.edits.length - 1 ? ' ·' : ''}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
