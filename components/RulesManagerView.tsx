'use client';

import React, { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  RotateCcw,
  Download,
  Upload,
  Search,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  Table2,
  SlidersHorizontal,
  ExternalLink,
  FileText,
} from 'lucide-react';
import {
  CATEGORY_META,
  EditCategory,
  EditorialRule,
  SourceTableEntry,
} from '@/lib/types';
import { sanitizeImportedRules, validateRulePattern } from '@/lib/rule-engine';
import { OFFICIAL_STYLEBOOK_PDF_PATH } from '@/lib/stylebook-data';
import RulePlaygroundPanel from './rules/RulePlaygroundPanel';
import SourcesTablePanel from './rules/SourcesTablePanel';
import StylebookReferencePanel from './rules/StylebookReferencePanel';

export type RulesSubTab = 'rules' | 'sources' | 'manual';

interface RulesManagerViewProps {
  rules: EditorialRule[];
  sourcesTable: SourceTableEntry[];
  activeSubTab: RulesSubTab;
  onChangeSubTab: (tab: RulesSubTab) => void;
  onToggleRule: (id: string) => void;
  onAddRule: (rule: Omit<EditorialRule, 'id' | 'isCustom' | 'enabled'>) => void;
  onDeleteRule: (id: string) => void;
  onResetDefaultRules: () => void;
  onImportRules: (imported: EditorialRule[]) => void;
  onUpdateSourceOrigin: (id: string, obtainedFrom: string) => void;
  onAddSourceEntry: (bookTitle: string, obtainedFrom: string) => void;
  onDeleteSourceEntry: (id: string) => void;
  onExportAuditReport: () => void;
}

const CATEGORIES: EditCategory[] = [
  'quran',
  'hadith',
  'footnote',
  'grammar',
  'spelling',
  'punctuation',
  'phrase',
  'custom',
];

const MAX_RULES_JSON_BYTES = 2 * 1024 * 1024; // 2 MB

export default function RulesManagerView({
  rules,
  sourcesTable,
  activeSubTab: subTab,
  onChangeSubTab: setSubTab,
  onToggleRule,
  onAddRule,
  onDeleteRule,
  onResetDefaultRules,
  onImportRules,
  onUpdateSourceOrigin,
  onAddSourceEntry,
  onDeleteSourceEntry,
  onExportAuditReport,
}: RulesManagerViewProps) {
  const [filterCat, setFilterCat] = useState<EditCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // New Custom Rule Form State
  const [name, setName] = useState('');
  const [category, setCategory] = useState<EditCategory>('custom');
  const [scope, setScope] = useState<'all' | 'document' | 'footnotes'>('all');
  const [pattern, setPattern] = useState('');
  const [replacement, setReplacement] = useState('');
  const [isRegex, setIsRegex] = useState(false);
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const { activeCount, customCount, countsByCategory } = useMemo(() => {
    let active = 0;
    let custom = 0;
    const byCat = new Map<EditCategory, number>();
    for (const r of rules) {
      if (r.enabled) active += 1;
      if (r.isCustom) custom += 1;
      byCat.set(r.category, (byCat.get(r.category) ?? 0) + 1);
    }
    return { activeCount: active, customCount: custom, countsByCategory: byCat };
  }, [rules]);

  const filteredRules = useMemo(() => {
    const q = searchQuery.trim();
    return rules.filter((r) => {
      if (filterCat !== 'all' && r.category !== filterCat) return false;
      if (
        q &&
        !r.name.includes(q) &&
        !r.description.includes(q) &&
        !r.pattern.includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [rules, filterCat, searchQuery]);

  const handleSubmitNewRule = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!name.trim()) {
      setFormError('يرجى كتابة اسم واضح للقاعدة التحريرية.');
      return;
    }
    const patternErr = validateRulePattern(pattern, isRegex);
    if (patternErr) {
      setFormError(patternErr);
      return;
    }

    onAddRule({
      name: name.trim(),
      category,
      scope,
      pattern,
      replacement,
      isRegex,
      flags: isRegex ? 'g' : undefined,
      description:
        description.trim() ||
        `استبدال «${pattern}» بالصيغة المعتمدة «${replacement}».`,
    });

    setName('');
    setPattern('');
    setReplacement('');
    setDescription('');
    setIsRegex(false);
    setScope('all');
    setFormSuccess('تمت إضافة القاعدة وحفظها في دليل التحرير وتفعيلها فوراً.');
  };

  const handleExportRulesJson = () => {
    const blob = new Blob([JSON.stringify(rules, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'editorial-rules-stylebook.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportRulesJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_RULES_JSON_BYTES) {
      setFormError('حجم ملف القواعد يتجاوز الحد المسموح (2 ميجابايت).');
      setFormSuccess(null);
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const sanitized = sanitizeImportedRules(parsed);
        if (sanitized && sanitized.length > 0) {
          const rejectedCount = Array.isArray(parsed)
            ? Math.max(0, parsed.length - sanitized.length)
            : 0;
          onImportRules(sanitized);
          setFormSuccess(
            rejectedCount > 0
              ? `تم استيراد ${sanitized.length} قاعدة صالحة واستبعاد ${rejectedCount} قاعدة غير آمنة أو غير مكتملة.`
              : `تم استيراد ${sanitized.length} قاعدة تحريرية بنجاح.`
          );
          setFormError(null);
        } else {
          setFormError('ملف القواعد غير صالح أو لا يحتوي على قواعد آمنة ومطابقة.');
          setFormSuccess(null);
        }
      } catch {
        setFormError('تعذّر قراءة ملف JSON للقواعد.');
        setFormSuccess(null);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Sub-Tab Switcher */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-[#18231F]">
              إرشادات وقواعد العمل التحريري وجدول المصادر
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C6B65] tabular-nums">
              <span>متوافق مع دليل «إرشادات وقواعد العمل» (نوفمبر 2020)</span>
              <span aria-hidden="true">·</span>
              <span>{activeCount} قاعدة مفعّلة</span>
              <span aria-hidden="true">·</span>
              <span>{customCount} مخصّصة</span>
              <span aria-hidden="true">·</span>
              <span>{sourcesTable.length} مصدر مستخرج</span>
            </div>
          </div>

          <a
            href={OFFICIAL_STYLEBOOK_PDF_PATH}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-[#0F5C4D] bg-[#ECF6F3] hover:bg-[#DDEEE8] transition-colors whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span>فتح ملف «إرشادات وقواعد العمل» (PDF)</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#ECEFE9]">
          <div className="inline-flex items-center p-0.5 bg-[#F1F3F0] rounded-lg border border-[#E1E5DF]">
            <button
              type="button"
              onClick={() => setSubTab('rules')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'rules'
                  ? 'bg-[#FFFFFF] text-[#0F5C4D] shadow-xs'
                  : 'text-[#5C6B65] hover:text-[#18231F]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>محرّك القواعد ({rules.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('sources')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'sources'
                  ? 'bg-[#FFFFFF] text-[#0F5C4D] shadow-xs'
                  : 'text-[#5C6B65] hover:text-[#18231F]'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>جدول المصادر — ص١٢ ({sourcesTable.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('manual')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'manual'
                  ? 'bg-[#FFFFFF] text-[#0F5C4D] shadow-xs'
                  : 'text-[#5C6B65] hover:text-[#18231F]'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>مرجع الدليل وتسلسل الكتب الحديثية</span>
            </button>
          </div>

          {subTab === 'rules' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportRulesJson}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>تصدير القواعد (JSON)</span>
              </button>

              <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap">
                <Upload className="h-3.5 w-3.5" />
                <span>استيراد قواعد الفريق</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={handleImportRulesJson}
                />
              </label>

              <button
                type="button"
                onClick={onResetDefaultRules}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#5C6B65] hover:text-[#B91C1C] transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>استعادة قواعد الدليل</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* SUB-TAB 1: Automated Rules & Custom Rule Builder */}
      {subTab === 'rules' && (
        <>
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
            {/* Add New Custom Rule Form */}
            <form
              onSubmit={handleSubmitNewRule}
              className="xl:col-span-7 bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#ECEFE9] pb-3">
                <h2 className="text-sm font-bold text-[#18231F] flex items-center gap-2">
                  <Plus className="h-4 w-4 text-[#0F5C4D]" />
                  <span>إضافة قاعدة تحريرية جديدة</span>
                </h2>
                <span className="text-[11px] text-[#5C6B65]">
                  تُحفظ تلقائياً وتُطبَّق في محرّر المستندات والذكاء الاصطناعي
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="space-y-1 sm:col-span-1">
                  <label className="block text-xs font-medium text-[#3B4A44]">
                    اسم القاعدة
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: توحيد اسم مصدر"
                    className="w-full rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] px-3 py-2 text-xs text-[#18231F] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0F5C4D]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#3B4A44]">
                    التصنيف التحريري
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as EditCategory)}
                    className="w-full rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] px-3 py-2 text-xs text-[#18231F] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0F5C4D]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_META[c].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#3B4A44]">
                    نطاق التطبيق
                  </label>
                  <select
                    value={scope}
                    onChange={(e) =>
                      setScope(e.target.value as 'all' | 'document' | 'footnotes')
                    }
                    className="w-full rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] px-3 py-2 text-xs text-[#18231F] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0F5C4D]"
                  >
                    <option value="all">المتن والهوامش معاً</option>
                    <option value="document">المتن الرئيسي فقط</option>
                    <option value="footnotes">الهوامش فقط</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#3B4A44]">
                    النص الخاطئ أو النمط (Find)
                  </label>
                  <input
                    type="text"
                    value={pattern}
                    onChange={(e) => setPattern(e.target.value)}
                    placeholder={
                      isRegex ? 'مثال: \\(عج\\)' : 'مثال: الامام الصادق عليه السلام'
                    }
                    className={`w-full rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] px-3 py-2 text-xs text-[#18231F] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0F5C4D] ${
                      isRegex ? 'font-mono' : ''
                    }`}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#3B4A44]">
                    البديل الصحيح (Replace)
                  </label>
                  <input
                    type="text"
                    value={replacement}
                    onChange={(e) => setReplacement(e.target.value)}
                    placeholder="مثال: الإمام الصادق (ع)"
                    className="w-full rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] px-3 py-2 text-xs text-[#18231F] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0F5C4D]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#3B4A44]">
                  شرح القاعدة والسبب العلمي
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="مثال: توحيد الصيغة المعتمدة وفق إرشادات وقواعد العمل."
                  className="w-full rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] px-3 py-2 text-xs text-[#18231F] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#0F5C4D]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#3B4A44] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isRegex}
                    onChange={(e) => setIsRegex(e.target.checked)}
                    className="accent-[#0F5C4D] h-3.5 w-3.5"
                  />
                  <span>استخدام تعبير نمطي متقدّم (RegExp)</span>
                </label>

                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>حفظ وإضافة القاعدة</span>
                </button>
              </div>

              {formError && (
                <div className="flex items-center gap-2 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {formSuccess && (
                <div className="flex items-center gap-2 text-xs text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg px-3 py-2">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{formSuccess}</span>
                </div>
              )}
            </form>

            {/* Live Rule Tester */}
            <RulePlaygroundPanel rules={rules} />
          </div>

          {/* Rules Table */}
          <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E1E5DF] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterCat('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    filterCat === 'all'
                      ? 'bg-[#0F5C4D] text-white'
                      : 'bg-[#F1F3F0] text-[#5C6B65] hover:text-[#18231F]'
                  }`}
                >
                  الكل ({rules.length})
                </button>
                {CATEGORIES.map((c) => {
                  const count = countsByCategory.get(c) ?? 0;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setFilterCat(c)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        filterCat === c
                          ? 'bg-[#0F5C4D] text-white'
                          : 'bg-[#F1F3F0] text-[#5C6B65] hover:text-[#18231F]'
                      }`}
                    >
                      {CATEGORY_META[c].shortLabel} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[#7C8B84] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث في القواعد..."
                  className="w-52 rounded-lg border border-[#D4DCD1] bg-[#FFFFFF] pr-8 pl-3 py-1.5 text-xs text-[#18231F] placeholder:text-[#7C8B84] focus:outline-none focus:border-[#0F5C4D]"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-[#E1E5DF] bg-[#F8F9F7] text-xs font-semibold text-[#4C5C56]">
                    <th className="py-3 px-4 w-14">تفعيل</th>
                    <th className="py-3 px-4">القاعدة والوصف</th>
                    <th className="py-3 px-4 w-32">التصنيف</th>
                    <th className="py-3 px-4 w-56">النمط ← البديل</th>
                    <th className="py-3 px-4 w-16 text-center">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFE9] text-xs">
                  {filteredRules.map((rule) => {
                    const cat = CATEGORY_META[rule.category];
                    return (
                      <tr
                        key={rule.id}
                        className={`hover:bg-[#FAFBF9] transition-colors ${
                          !rule.enabled ? 'opacity-55' : ''
                        }`}
                      >
                        <td className="py-3 px-4 align-top">
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            onChange={() => onToggleRule(rule.id)}
                            aria-label={`تفعيل قاعدة ${rule.name}`}
                            className="accent-[#0F5C4D] h-4 w-4 cursor-pointer mt-0.5"
                          />
                        </td>
                        <td className="py-3 px-4 align-top space-y-0.5">
                          <div className="font-semibold text-[#18231F] flex flex-wrap items-center gap-1.5">
                            <span>{rule.name}</span>
                            {rule.scope === 'footnotes' && (
                              <span className="text-[11px] font-medium text-[#0369A1]">
                                · هوامش فقط
                              </span>
                            )}
                            {rule.isCustom && (
                              <span className="text-[11px] font-medium text-[#4338CA]">
                                · مخصّصة
                              </span>
                            )}
                          </div>
                          <div className="text-[#5C6B65] leading-relaxed">
                            {rule.description}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <span className={`font-medium ${cat.accentText}`}>
                            {cat.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 align-top">
                          <div className="font-mono text-[11px] text-[#3B4A44] break-all">
                            <span className="text-[#B91C1C]">
                              {rule.pattern === '__ENSURE_FOOTNOTE_PERIOD__'
                                ? 'نهاية الهامش'
                                : rule.pattern}
                            </span>
                            <span className="mx-1.5 text-[#9AA5A0]">→</span>
                            <span className="text-[#15803D]">
                              {rule.replacement === '__NORM_AR_KY__'
                                ? 'ك / ي'
                                : rule.replacement || '(حذف)'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top text-center">
                          {rule.isCustom ? (
                            <button
                              type="button"
                              onClick={() => onDeleteRule(rule.id)}
                              aria-label={`حذف قاعدة ${rule.name}`}
                              className="p-1.5 rounded-md text-[#7C8B84] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <span className="text-[#9AA5A0]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* SUB-TAB 2: Mandatory Sources Table (Page 12 of PDF) */}
      {subTab === 'sources' && (
        <SourcesTablePanel
          sourcesTable={sourcesTable}
          onUpdateSourceOrigin={onUpdateSourceOrigin}
          onAddSourceEntry={onAddSourceEntry}
          onDeleteSourceEntry={onDeleteSourceEntry}
          onExportAuditReport={onExportAuditReport}
        />
      )}

      {/* SUB-TAB 3: Complete Reference Manual from PDF Pages 4–13 */}
      {subTab === 'manual' && <StylebookReferencePanel />}
    </div>
  );
}
