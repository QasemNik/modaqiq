'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BookMarked,
  Check,
  CheckCheck,
  CheckCircle2,
  GitCompareArrows,
  Loader2,
  RefreshCw,
  Replace,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  BookConsistencyReport,
  buildUnifyAllConsistencyMatches,
  SmartFindMatch,
  SmartFindScope,
} from '@/lib/book-tools';
import {
  findSmartMatchesInWorker,
  runBookConsistencyAuditInWorker,
} from '@/lib/worker-client';
import { DocParagraph } from '@/lib/types';

export type BookToolsTab = 'find_replace' | 'consistency';

interface BookToolsModalProps {
  isOpen: boolean;
  initialTab: BookToolsTab;
  paragraphs: DocParagraph[];
  onClose: () => void;
  onApplySmartReplace: (matches: SmartFindMatch[], ruleLabel: string) => void;
  onJumpToParagraph: (paragraphId: string) => void;
}

const SCOPE_OPTIONS: Array<{ value: SmartFindScope; label: string }> = [
  { value: 'all', label: 'المتن والهوامش معاً' },
  { value: 'document', label: 'المتن فقط' },
  { value: 'footnotes', label: 'الهوامش فقط' },
];

export default function BookToolsModal({
  isOpen,
  initialTab,
  paragraphs,
  onClose,
  onApplySmartReplace,
  onJumpToParagraph,
}: BookToolsModalProps) {
  const [activeTab, setActiveTab] = useState<BookToolsTab>(initialTab);

  // Smart Find & Replace state
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [ignoreDiacritics, setIgnoreDiacritics] = useState(true);
  const [protectQuotes, setProtectQuotes] = useState(true);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [scope, setScope] = useState<SmartFindScope>('all');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [matches, setMatches] = useState<SmartFindMatch[]>([]);
  const [protectedSkippedCount, setProtectedSkippedCount] = useState(0);
  const [deselectedIds, setDeselectedIds] = useState<Set<string>>(() => new Set());
  const [customRuleLabel, setCustomRuleLabel] = useState<string | null>(null);

  // Book Consistency Audit state
  const [manualAuditing, setManualAuditing] = useState(false);
  const [consistencyReport, setConsistencyReport] =
    useState<BookConsistencyReport | null>(null);

  const isAuditing =
    manualAuditing || (activeTab === 'consistency' && consistencyReport === null);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const runSearch = useCallback(
    async (override?: {
      query?: string;
      replacement?: string;
      ignoreDiacritics?: boolean;
      protectQuotes?: boolean;
      wholeWord?: boolean;
      useRegex?: boolean;
      scope?: SmartFindScope;
    }) => {
      const q = override?.query ?? query;
      if (!q.trim()) {
        setMatches([]);
        setProtectedSkippedCount(0);
        setSearchError(null);
        setDeselectedIds(new Set());
        return;
      }

      setIsSearching(true);
      setSearchError(null);
      try {
        const res = await findSmartMatchesInWorker(paragraphs, {
          query: q,
          replacement: override?.replacement ?? replacement,
          ignoreDiacritics: override?.ignoreDiacritics ?? ignoreDiacritics,
          protectQuotes: override?.protectQuotes ?? protectQuotes,
          wholeWord: override?.wholeWord ?? wholeWord,
          useRegex: override?.useRegex ?? useRegex,
          scope: override?.scope ?? scope,
        });
        setMatches(res.matches);
        setProtectedSkippedCount(res.protectedSkippedCount);
        setSearchError(res.error ?? null);
        setDeselectedIds(new Set());
      } catch (err) {
        setSearchError(
          err instanceof Error ? err.message : 'تعذّر تنفيذ البحث في المستند.'
        );
        setMatches([]);
      } finally {
        setIsSearching(false);
      }
    },
    [
      paragraphs,
      query,
      replacement,
      ignoreDiacritics,
      protectQuotes,
      wholeWord,
      useRegex,
      scope,
    ]
  );

  // Debounced live preview when Find & Replace inputs change
  useEffect(() => {
    if (!isOpen || activeTab !== 'find_replace') return;
    const timer = window.setTimeout(() => {
      void runSearch();
    }, 220);
    return () => window.clearTimeout(timer);
  }, [
    isOpen,
    activeTab,
    query,
    replacement,
    ignoreDiacritics,
    protectQuotes,
    wholeWord,
    useRegex,
    scope,
    runSearch,
  ]);

  const runConsistencyAudit = useCallback(async () => {
    setManualAuditing(true);
    try {
      const report = await runBookConsistencyAuditInWorker(paragraphs);
      setConsistencyReport(report);
    } finally {
      setManualAuditing(false);
    }
  }, [paragraphs]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'consistency') return;
    let cancelled = false;
    runBookConsistencyAuditInWorker(paragraphs).then((report) => {
      if (!cancelled) {
        setConsistencyReport(report);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, paragraphs]);

  const selectedMatches = useMemo(
    () => matches.filter((m) => !deselectedIds.has(m.id)),
    [matches, deselectedIds]
  );

  const toggleMatchSelection = (id: string) => {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => setDeselectedIds(new Set());
  const handleDeselectAll = () =>
    setDeselectedIds(new Set(matches.map((m) => m.id)));

  const handleApplyReplace = () => {
    if (selectedMatches.length === 0) return;
    const label =
      customRuleLabel ??
      `استبدال ذكي («${query.slice(0, 24)}» ← «${replacement.slice(0, 24)}»)`;
    onApplySmartReplace(selectedMatches, label);
    setCustomRuleLabel(null);
    onClose();
  };

  const handlePrepareUnifyVariant = (
    minorityForm: string,
    dominantForm: string,
    issueLabel: string
  ) => {
    setQuery(minorityForm);
    setReplacement(dominantForm);
    setIgnoreDiacritics(true);
    setProtectQuotes(true);
    setWholeWord(true);
    setUseRegex(false);
    setScope('document');
    setCustomRuleLabel(`توحيد الاتساق: ${issueLabel}`);
    setActiveTab('find_replace');
  };

  const handleUnifyAllOrthographic = () => {
    if (!consistencyReport || consistencyReport.orthographicIssues.length === 0) {
      return;
    }
    const { matches: batchMatches } = buildUnifyAllConsistencyMatches(
      paragraphs,
      consistencyReport.orthographicIssues
    );
    if (batchMatches.length === 0) return;
    onApplySmartReplace(
      batchMatches,
      'توحيد الاتساق الإملائي الشامل على الصيغ الغالبة'
    );
    onClose();
  };

  const handleJump = (paragraphId: string) => {
    onJumpToParagraph(paragraphId);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="أدوات الكتاب المتقدمة: البحث والاستبدال الذكي ومراجعة الاتساق"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#FFFFFF] border border-[#DCE3DA] rounded-2xl shadow-xl flex flex-col overflow-hidden">
        {/* Header & Tab Switcher */}
        <div className="px-5 py-4 border-b border-[#E1E5DF] bg-[#F8FAF8] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('find_replace')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'find_replace'
                  ? 'bg-[#0F5C4D] text-white'
                  : 'bg-[#FFFFFF] text-[#3B4A44] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D]'
              }`}
            >
              <Replace className="h-3.5 w-3.5 shrink-0" />
              <span>بحث واستبدال ذكي</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('consistency')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'consistency'
                  ? 'bg-[#0F5C4D] text-white'
                  : 'bg-[#FFFFFF] text-[#3B4A44] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D]'
              }`}
            >
              <GitCompareArrows className="h-3.5 w-3.5 shrink-0" />
              <span>مراجعة التوحيد والاتساق</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="p-1.5 rounded-lg text-[#5C6B65] hover:bg-[#EAEFE9] hover:text-[#18231F] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        {activeTab === 'find_replace' ? (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Search & Replace Inputs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#18231F]">
                  البحث عن
                </label>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-[#7C8B84] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setCustomRuleLabel(null);
                      setQuery(e.target.value);
                    }}
                    placeholder={
                      useRegex
                        ? 'مثال: \\bمسئول(ية|ون)?\\b'
                        : 'اكتب الكلمة أو العبارة المطلوب البحث عنها...'
                    }
                    className="w-full pr-9 pl-3 py-2 rounded-lg border border-[#D4DCD1] bg-[#FFFFFF] text-sm text-[#18231F] focus:outline-none focus:border-[#0F5C4D]"
                    autoFocus
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#18231F]">
                  الاستبدال بـ
                </label>
                <input
                  type="text"
                  value={replacement}
                  onChange={(e) => setReplacement(e.target.value)}
                  placeholder="النص البديل (اتركه فارغاً للحذف)..."
                  className="w-full px-3 py-2 rounded-lg border border-[#D4DCD1] bg-[#FFFFFF] text-sm text-[#18231F] focus:outline-none focus:border-[#0F5C4D]"
                />
              </div>
            </div>

            {/* Vital Arabic Scholarly Options */}
            <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl bg-[#F8FAF8] border border-[#E1E5DF]">
              <label className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#D4DCD1] text-xs font-medium text-[#18231F] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={protectQuotes}
                  onChange={(e) => setProtectQuotes(e.target.checked)}
                  className="accent-[#0F5C4D] h-3.5 w-3.5"
                />
                <ShieldCheck className="h-3.5 w-3.5 text-[#0F5C4D]" />
                <span>حماية الآيات ﴿ ﴾ والروايات « » تلقائياً</span>
              </label>

              <label className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#D4DCD1] text-xs font-medium text-[#18231F] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={ignoreDiacritics}
                  onChange={(e) => setIgnoreDiacritics(e.target.checked)}
                  className="accent-[#0F5C4D] h-3.5 w-3.5"
                />
                <span>تجاهل التشكيل (الحركات والتطويل)</span>
              </label>

              <label className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#D4DCD1] text-xs font-medium text-[#18231F] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={wholeWord}
                  onChange={(e) => setWholeWord(e.target.checked)}
                  className="accent-[#0F5C4D] h-3.5 w-3.5"
                />
                <span>كلمة كاملة فقط</span>
              </label>

              <label className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#D4DCD1] text-xs font-medium text-[#18231F] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useRegex}
                  onChange={(e) => setUseRegex(e.target.checked)}
                  className="accent-[#6D28D9] h-3.5 w-3.5"
                />
                <span className="font-mono text-[11px]">Regex</span>
              </label>

              <div className="flex items-center gap-1.5 mr-auto">
                <span className="text-[11px] font-medium text-[#5C6B65]">النطاق:</span>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as SmartFindScope)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#D4DCD1] bg-[#FFFFFF] text-xs font-medium text-[#18231F] focus:outline-none focus:border-[#0F5C4D]"
                >
                  {SCOPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Validation Error */}
            {searchError && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{searchError}</span>
              </div>
            )}

            {/* Status & Protected Notice */}
            {query.trim() && !searchError && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-[#3B4A44]">
                  {isSearching ? (
                    <span className="inline-flex items-center gap-1.5 text-[#0F5C4D] font-medium">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      جارٍ فحص فقرات الكتاب...
                    </span>
                  ) : (
                    <span className="font-semibold text-[#18231F] tabular-nums">
                      عُثر على {matches.length} مطابقة مؤهّلة ({selectedMatches.length}{' '}
                      محدّدة للتطبيق)
                    </span>
                  )}

                  {protectedSkippedCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EEF6F3] text-[#0F5C4D] font-medium">
                      <ShieldCheck className="h-3 w-3" />
                      تمّت حماية واستبعاد {protectedSkippedCount} موضع داخل ﴿ ﴾ أو « »
                    </span>
                  )}
                </div>

                {matches.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSelectAll}
                      className="text-[#0F5C4D] hover:underline font-medium"
                    >
                      تحديد الكل
                    </button>
                    <span className="text-[#CBD4C8]">·</span>
                    <button
                      type="button"
                      onClick={handleDeselectAll}
                      className="text-[#5C6B65] hover:underline font-medium"
                    >
                      إلغاء الكل
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Preview List */}
            {!query.trim() ? (
              <div className="py-10 text-center space-y-2 border border-dashed border-[#D4DCD1] rounded-xl bg-[#FAFBF9]">
                <Replace className="h-7 w-7 text-[#0F5C4D] mx-auto opacity-80" />
                <p className="text-sm font-semibold text-[#18231F]">
                  معاينة آمنة قبل الاستبدال في كامل الكتاب
                </p>
                <p className="text-xs text-[#5C6B65] max-w-md mx-auto leading-relaxed">
                  كل استبدال يُسجّل كتعديل قابل للتراجع (<span className="font-mono">Ctrl+Z</span>)
                  ويظهر تلقائياً في ملف Word عند التصدير بصيغة Track Changes.
                </p>
              </div>
            ) : matches.length === 0 && !isSearching && !searchError ? (
              <div className="py-8 text-center text-xs text-[#5C6B65] border border-[#E1E5DF] rounded-xl bg-[#FAFBF9]">
                لا توجد مطابقات في النطاق المحدّد.
                {protectedSkippedCount > 0 &&
                  ' (المواضع الموجودة محصورة داخل آيات أو روايات محميّة.)'}
              </div>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pl-1">
                {matches.slice(0, 200).map((m) => {
                  const checked = !deselectedIds.has(m.id);
                  return (
                    <div
                      key={m.id}
                      className={`p-3 rounded-xl border transition-colors ${
                        checked
                          ? 'bg-[#FFFFFF] border-[#C5E2DA]'
                          : 'bg-[#F8F9F7] border-[#E1E5DF] opacity-65'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMatchSelection(m.id)}
                            className="accent-[#0F5C4D] h-3.5 w-3.5"
                          />
                          <span className="text-[11px] font-semibold text-[#3B4A44]">
                            {m.sourcePart === 'footnotes'
                              ? 'هامش'
                              : m.sourcePart === 'endnotes'
                                ? 'حاشية ختامية'
                                : m.sourcePart === 'headers_footers'
                                  ? 'رأس/تذييل'
                                  : 'متن'}{' '}
                            ·{' '}
                            <span className="font-mono text-[#5C6B65]">
                              {m.paragraphId}
                            </span>
                          </span>
                        </label>

                        <button
                          type="button"
                          onClick={() => handleJump(m.paragraphId)}
                          className="text-[11px] font-medium text-[#0F5C4D] hover:underline shrink-0"
                        >
                          عرض في Word
                        </button>
                      </div>

                      <p className="font-arabic-book text-sm leading-relaxed text-[#18231F] break-words">
                        <span className="text-[#5C6B65]">{m.contextBefore}</span>
                        <span className="mx-0.5 px-1.5 py-0.5 rounded bg-[#FEE2E2] text-[#991B1B] line-through">
                          {m.matchedText}
                        </span>
                        <span className="mx-0.5 px-1.5 py-0.5 rounded bg-[#DCFCE7] text-[#166534] font-semibold">
                          {m.replacementText || '(حذف)'}
                        </span>
                        <span className="text-[#5C6B65]">{m.contextAfter}</span>
                      </p>
                    </div>
                  );
                })}
                {matches.length > 200 && (
                  <p className="text-center text-[11px] text-[#5C6B65] py-2">
                    يُعرض أول 200 مطابقة للمعاينة، وسيُطبّق الاستبدال على جميع المطابقات
                    المحدّدة ({selectedMatches.length}).
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Tab 2: Book-Wide Consistency Audit */
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F8FAF8] border border-[#E1E5DF]">
              <div className="space-y-0.5">
                <h3 className="text-sm font-bold text-[#18231F]">
                  فحص اتساق الرسم الإملائي وإحالات الهوامش في كامل الكتاب
                </h3>
                <p className="text-xs text-[#5C6B65]">
                  يكشف الازدواجية الإملائية خارج ﴿ ﴾ و« » واختلاف أسماء المصادر في الهوامش
                  لتوحيدها بنقرة واحدة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void runConsistencyAudit()}
                disabled={isAuditing}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#0F5C4D] bg-[#FFFFFF] border border-[#C5E2DA] hover:bg-[#EEF6F3] disabled:opacity-60 transition-colors"
              >
                {isAuditing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>إعادة الفحص</span>
              </button>
            </div>

            {isAuditing && !consistencyReport ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-[#5C6B65]">
                <Loader2 className="h-6 w-6 animate-spin text-[#0F5C4D]" />
                <span>جارٍ تحليل اتساق فقرات وهوامش الكتاب في الخلفية...</span>
              </div>
            ) : consistencyReport ? (
              <div className="space-y-6">
                {/* Summary Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl border border-[#E1E5DF] bg-[#FFFFFF]">
                    <div className="text-[11px] text-[#5C6B65]">الفقرات والهوامش المفحوصة</div>
                    <div className="text-lg font-bold text-[#18231F] tabular-nums mt-0.5">
                      {consistencyReport.scannedParagraphs} فقرة /{' '}
                      {consistencyReport.scannedFootnotes} هامش
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#E1E5DF] bg-[#FFFFFF]">
                    <div className="text-[11px] text-[#5C6B65]">ازدواجيات إملائية مرصودة</div>
                    <div className="text-lg font-bold text-[#92400E] tabular-nums mt-0.5">
                      {consistencyReport.orthographicIssues.length}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#E1E5DF] bg-[#FFFFFF]">
                    <div className="text-[11px] text-[#5C6B65]">تفاوتات إحالة المصادر</div>
                    <div className="text-lg font-bold text-[#1D4ED8] tabular-nums mt-0.5">
                      {consistencyReport.citationIssues.length}
                    </div>
                  </div>
                </div>

                {/* Section A: Orthographic Variants */}
                <section className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-[#18231F] flex items-center gap-1.5">
                      <ArrowLeftRight className="h-3.5 w-3.5 text-[#0F5C4D]" />
                      <span>أولاً: الازدواجيات الإملائية في متن الكتاب (خارج الآيات والروايات)</span>
                    </h4>
                    {consistencyReport.orthographicIssues.length > 0 && (
                      <button
                        type="button"
                        onClick={handleUnifyAllOrthographic}
                        title="توحيد جميع الصيغ الأقل وروداً على الصيغة الغالبة في كامل المتن مع حماية ﴿ ﴾ و« » (قابل للتراجع بـ Ctrl+Z)"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors whitespace-nowrap"
                      >
                        <CheckCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          توحيد جميع الازدواجيات ({consistencyReport.orthographicIssues.length})
                        </span>
                      </button>
                    )}
                  </div>

                  {consistencyReport.orthographicIssues.length === 0 ? (
                    <div className="p-4 rounded-xl border border-[#C5E2DA] bg-[#F2F8F6] flex items-center gap-2 text-xs text-[#0F5C4D] font-medium">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>ممتاز! لم تُرصد ازدواجيات إملائية متعارضة في متن المستند.</span>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {consistencyReport.orthographicIssues.map((issue) => {
                        const minorityVariants = issue.variants.filter(
                          (v) => v.form !== issue.dominantForm
                        );
                        return (
                          <div
                            key={issue.id}
                            className="p-4 rounded-xl border border-[#E1E5DF] bg-[#FFFFFF] space-y-2.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="text-sm font-bold text-[#18231F]">
                                  {issue.label}
                                </div>
                                <p className="text-xs text-[#5C6B65] mt-0.5">
                                  {issue.explanation}
                                </p>
                              </div>
                              <span className="px-2.5 py-1 rounded-lg bg-[#EEF6F3] text-[#0F5C4D] text-[11px] font-semibold">
                                الصيغة الغالبة: «{issue.dominantForm}» ({issue.dominantCount})
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {issue.variants.map((v) => (
                                <button
                                  key={v.form}
                                  type="button"
                                  onClick={() =>
                                    v.paragraphIds[0] && handleJump(v.paragraphIds[0])
                                  }
                                  title="الانتقال إلى أول موضع في المستند"
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                                    v.form === issue.dominantForm
                                      ? 'bg-[#F2F8F6] border-[#B8D7CE] text-[#0F5C4D] font-semibold'
                                      : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E] hover:bg-[#FEF3C7]'
                                  }`}
                                >
                                  <span>«{v.form}»</span>
                                  <span className="tabular-nums opacity-80">({v.count})</span>
                                </button>
                              ))}
                            </div>

                            {minorityVariants.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F0F2EE]">
                                {minorityVariants.map((mv) => (
                                  <button
                                    key={mv.form}
                                    type="button"
                                    onClick={() =>
                                      handlePrepareUnifyVariant(
                                        mv.form,
                                        issue.dominantForm,
                                        issue.label
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors"
                                  >
                                    <Replace className="h-3.5 w-3.5" />
                                    <span>
                                      توحيد «{mv.form}» ← «{issue.dominantForm}» ({mv.count})
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Section B: Footnote Citation Consistency */}
                <section className="space-y-2.5">
                  <h4 className="text-xs font-bold text-[#18231F] flex items-center gap-1.5">
                    <BookMarked className="h-3.5 w-3.5 text-[#1D4ED8]" />
                    <span>ثانياً: اتساق أسماء المصادر والإحالات في الهوامش</span>
                  </h4>

                  {consistencyReport.citationIssues.length === 0 ? (
                    <div className="p-4 rounded-xl border border-[#C5E2DA] bg-[#F2F8F6] flex items-center gap-2 text-xs text-[#0F5C4D] font-medium">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>أسماء المصادر المرصودة في الهوامش متّسقة.</span>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {consistencyReport.citationIssues.map((issue) => (
                        <div
                          key={issue.id}
                          className="p-4 rounded-xl border border-[#DBEAFE] bg-[#FFFFFF] space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-bold text-[#18231F]">
                                {issue.familyName}
                              </div>
                              <p className="text-xs text-[#5C6B65] mt-0.5">
                                {issue.explanation}
                              </p>
                            </div>
                            <span className="px-2.5 py-1 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] text-[11px] font-semibold">
                              المقترح الموحّد: {issue.recommendedForm}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {issue.variants.map((v) => (
                              <button
                                key={v.form}
                                type="button"
                                onClick={() =>
                                  v.paragraphIds[0] && handleJump(v.paragraphIds[0])
                                }
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-[#F8FAFC] border border-[#CBD5E1] text-[#1E293B] hover:border-[#1D4ED8] hover:text-[#1D4ED8] transition-colors"
                              >
                                <span>{v.form}</span>
                                <span className="tabular-nums text-[#64748B]">
                                  ({v.count})
                                </span>
                                <span className="text-[10px] text-[#1D4ED8] underline">
                                  عرض
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            ) : null}
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#E1E5DF] bg-[#F8FAF8] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] transition-colors"
          >
            إغلاق
          </button>

          {activeTab === 'find_replace' && (
            <button
              type="button"
              onClick={handleApplyReplace}
              disabled={selectedMatches.length === 0 || isSearching || Boolean(searchError)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-50 transition-colors"
            >
              <Check className="h-3.5 w-3.5" />
              <span>تطبيق الاستبدال على المحدّد ({selectedMatches.length})</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
