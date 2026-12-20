'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  Feather,
  Plus,
  Quote,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildHadithDatabaseTemplateJson,
  buildHadithHighlightSegments,
  buildHadithInvertedIndex,
  buildHadithLibraryBackupJson,
  clearAllHadithRecordsFromDb,
  deleteHadithBookFromDb,
  formatHadithStylebookCitation,
  HadithRecord,
  HadithSearchMode,
  loadStoredHadithRecords,
  MAX_HADITH_IMPORT_BYTES,
  parseImportedHadithDatabase,
  saveHadithRecordsToDb,
  searchHadithInvertedIndex,
  summarizeBooksFromRecords,
} from '@/lib/hadith-search';
import { triggerFileDownload } from '@/lib/report-export';

interface HadithSearchViewProps {
  onSendToTashkeel?: (text: string) => void;
  onShowToast?: (type: 'success' | 'error', text: string) => void;
}

const SEARCH_MODES: Array<{ id: HadithSearchMode; label: string }> = [
  { id: 'all_words', label: 'كل الكلمات' },
  { id: 'exact_phrase', label: 'عبارة مطابقة' },
  { id: 'any_word', label: 'أي كلمة' },
];

const INITIAL_RESULTS_LIMIT = 40;

export default function HadithSearchView({
  onSendToTashkeel,
  onShowToast,
}: HadithSearchViewProps) {
  const [records, setRecords] = useState<HadithRecord[]>([]);
  const [loadingDb, setLoadingDb] = useState(true);
  const [importing, setImporting] = useState(false);

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [mode, setMode] = useState<HadithSearchMode>('all_words');
  const [selectedBookId, setSelectedBookId] = useState<string>('all');
  const [narratorFilter, setNarratorFilter] = useState('');
  const [debouncedNarratorFilter, setDebouncedNarratorFilter] = useState('');
  const [ignoreDiacritics, setIgnoreDiacritics] = useState(true);
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_RESULTS_LIMIT);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Manual quick-add form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [draftBookTitle, setDraftBookTitle] = useState('');
  const [draftAuthor, setDraftAuthor] = useState('');
  const [draftVolume, setDraftVolume] = useState('');
  const [draftPage, setDraftPage] = useState('');
  const [draftHadithNo, setDraftHadithNo] = useState('');
  const [draftChapter, setDraftChapter] = useState('');
  const [draftNarrator, setDraftNarrator] = useState('');
  const [draftText, setDraftText] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedNarratorFilter(narratorFilter);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [narratorFilter]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = await loadStoredHadithRecords();
      if (!cancelled) {
        setRecords(stored);
        setLoadingDb(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const books = useMemo(() => summarizeBooksFromRecords(records), [records]);

  const invertedIndex = useMemo(
    () => buildHadithInvertedIndex(records),
    [records]
  );

  const searchResults = useMemo(
    () =>
      searchHadithInvertedIndex(invertedIndex, {
        query: debouncedQuery,
        mode,
        bookId: selectedBookId,
        narratorFilter: debouncedNarratorFilter,
        ignoreDiacritics,
        limit: visibleLimit,
      }),
    [
      invertedIndex,
      debouncedQuery,
      mode,
      selectedBookId,
      debouncedNarratorFilter,
      ignoreDiacritics,
      visibleLimit,
    ]
  );

  const handleImportFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? []);
      e.target.value = '';
      if (files.length === 0) return;

      setErrorMsg(null);
      const oversized = files.filter((f) => f.size > MAX_HADITH_IMPORT_BYTES);
      if (oversized.length > 0) {
        setErrorMsg(
          `تجاوز ${oversized.length} ملف الحدّ الأقصى المسموح به (60 ميغابايت للملف الواحد): ${oversized.map((f) => f.name).join('، ')}`
        );
        return;
      }

      setImporting(true);
      try {
        const allParsedRecords: HadithRecord[] = [];
        const importedBookIds = new Set<string>();

        for (const file of files) {
          const rawText = await file.text();
          const parsed = parseImportedHadithDatabase(rawText, file.name);
          for (const rec of parsed.records) {
            allParsedRecords.push(rec);
            importedBookIds.add(rec.bookId);
          }
        }

        if (allParsedRecords.length === 0) {
          setErrorMsg(
            'لم يُعثر على نصوص أحاديث صالحة داخل الملفات المختارة. تأكّد من مطابقة صيغة JSON أو JSONL أو CSV أو TXT.'
          );
          return;
        }

        await saveHadithRecordsToDb(allParsedRecords);
        const refreshed = await loadStoredHadithRecords();
        setRecords(refreshed);
        setVisibleLimit(INITIAL_RESULTS_LIMIT);
        onShowToast?.(
          'success',
          `تمّ استيراد ${allParsedRecords.length.toLocaleString('ar-EG')} حديثاً من ${importedBookIds.size.toLocaleString('ar-EG')} كتاب (${files.length.toLocaleString('ar-EG')} ملف) بنجاح.`
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'تعذّر قراءة أو حفظ ملفات قاعدة بيانات الأحاديث.';
        setErrorMsg(msg);
      } finally {
        setImporting(false);
      }
    },
    [onShowToast]
  );

  const handleDownloadTemplate = () => {
    const json = buildHadithDatabaseTemplateJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    triggerFileDownload(blob, 'قالب_قاعدة_الأحاديث_مدقق.json');
    onShowToast?.('success', 'تم تنزيل قالب قاعدة بيانات الأحاديث بصيغة JSON.');
  };

  const handleExportBackup = () => {
    if (records.length === 0) return;
    const json = buildHadithLibraryBackupJson(records);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(blob, `نسخة_احتياطية_أحاديث_مدقق_${dateStamp}.json`);
    onShowToast?.(
      'success',
      `تم تصدير النسخة الاحتياطية لـ ${records.length.toLocaleString('ar-EG')} حديث بنجاح.`
    );
  };

  const handleAddManualHadith = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanBook = draftBookTitle.trim();
    const cleanText = draftText.trim();
    if (!cleanBook || !cleanText) {
      setErrorMsg('يرجى إدخال اسم الكتاب ونص الحديث على الأقل.');
      return;
    }

    const parsed = parseImportedHadithDatabase(
      JSON.stringify([
        {
          id: `manual-hadith-${Date.now()}`,
          bookTitle: cleanBook,
          author: draftAuthor.trim() || undefined,
          volume: draftVolume.trim() || undefined,
          page: draftPage.trim() || undefined,
          hadithNumber: draftHadithNo.trim() || undefined,
          chapter: draftChapter.trim() || undefined,
          narrator: draftNarrator.trim() || undefined,
          text: cleanText,
        },
      ]),
      cleanBook
    );

    try {
      await saveHadithRecordsToDb(parsed.records);
      const refreshed = await loadStoredHadithRecords();
      setRecords(refreshed);
      setDraftText('');
      setDraftHadithNo('');
      setDraftPage('');
      setShowAddForm(false);
      onShowToast?.('success', 'تمت إضافة الحديث إلى القاعدة المحلية بنجاح.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذّر حفظ الحديث في القاعدة المحلية.'
      );
    }
  };

  const handleDeleteBook = async (bookId: string, title: string) => {
    try {
      await deleteHadithBookFromDb(bookId);
      const refreshed = await loadStoredHadithRecords();
      setRecords(refreshed);
      if (selectedBookId === bookId) setSelectedBookId('all');
      onShowToast?.('success', `تم حذف كتاب «${title}» من القاعدة المحلية.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذّر حذف الكتاب من القاعدة.'
      );
    }
  };

  const handleClearAll = async () => {
    try {
      await clearAllHadithRecordsFromDb();
      setRecords([]);
      setSelectedBookId('all');
      setQuery('');
      onShowToast?.('success', 'تم تفريغ قاعدة الأحاديث المحلية.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذّر تفريغ قاعدة الأحاديث.'
      );
    }
  };

  const handleCopy = async (
    key: string,
    payload: string,
    successMessage: string
  ) => {
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedKey(key);
      onShowToast?.('success', successMessage);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      onShowToast?.('error', 'تعذّر النسخ التلقائي؛ يمكنك التحديد والنسخ يدوياً.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-10">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".json,.jsonl,.ndjson,.csv,.txt"
        onChange={handleImportFile}
        className="hidden"
      />

      {/* Top Header */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2">
            <BookMarked className="h-5 w-5 text-[#0F5C4D]" />
            <h1 className="font-arabic-book text-2xl font-bold text-[#18231F] leading-snug">
              البحث في نصوص الأحاديث والمصادر الروائية
            </h1>
          </div>
          <p className="text-xs text-[#4C5C56] leading-relaxed">
            محرّك بحث حديثي مفهرس (Inverted Index) لاستقبال كتب متعدّدة دفعةً واحدة بصيغ{' '}
            <span className="font-mono font-semibold text-[#18231F]">
              JSON / JSONL / CSV / TXT
            </span>{' '}
            مع البحث الفوري بتجاهل التشكيل والهمزات، النسخ الاحتياطي، وتوليد الهامش
            العلمي تلقائياً.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" />
            <span>
              {importing ? 'جارٍ الاستيراد والفهرسة...' : 'استيراد ملفات أحاديث'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>إضافة حديث</span>
          </button>

          {records.length > 0 && (
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>نسخ احتياطي</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>قالب القاعدة</span>
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {errorMsg && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="إغلاق التنبيه"
            className="p-1 text-[#991B1B] hover:opacity-75"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Optional Manual Hadith Entry Drawer */}
      {showAddForm && (
        <form
          onSubmit={handleAddManualHadith}
          className="bg-[#FFFFFF] border border-[#D8DFD5] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#18231F]">
              إضافة حديث إلى القاعدة المحلية
            </h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="p-1 text-[#5C6B65] hover:text-[#18231F]"
              aria-label="إغلاق النموذج"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={draftBookTitle}
              onChange={(e) => setDraftBookTitle(e.target.value)}
              placeholder="اسم الكتاب (مثال: الكافي)"
              className="px-3 py-2 rounded-lg border border-[#D4DCD1] text-xs text-[#18231F] bg-[#FFFFFF] focus:outline-none focus:border-[#0F5C4D]"
            />
            <input
              type="text"
              value={draftAuthor}
              onChange={(e) => setDraftAuthor(e.target.value)}
              placeholder="المؤلّف (اختياري)"
              className="px-3 py-2 rounded-lg border border-[#D4DCD1] text-xs text-[#18231F] bg-[#FFFFFF] focus:outline-none focus:border-[#0F5C4D]"
            />
            <input
              type="text"
              value={draftNarrator}
              onChange={(e) => setDraftNarrator(e.target.value)}
              placeholder="المعصوم أو الراوي (اختياري)"
              className="px-3 py-2 rounded-lg border border-[#D4DCD1] text-xs text-[#18231F] bg-[#FFFFFF] focus:outline-none focus:border-[#0F5C4D]"
            />
            <input
              type="text"
              value={draftChapter}
              onChange={(e) => setDraftChapter(e.target.value)}
              placeholder="الباب أو الفصل (اختياري)"
              className="px-3 py-2 rounded-lg border border-[#D4DCD1] text-xs text-[#18231F] bg-[#FFFFFF] focus:outline-none focus:border-[#0F5C4D]"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <input
              type="text"
              value={draftVolume}
              onChange={(e) => setDraftVolume(e.target.value)}
              placeholder="الجزء (مثال: 1)"
              className="px-3 py-2 rounded-lg border border-[#D4DCD1] text-xs text-[#18231F] bg-[#FFFFFF] focus:outline-none focus:border-[#0F5C4D]"
            />
            <input
              type="text"
              value={draftPage}
              onChange={(e) => setDraftPage(e.target.value)}
              placeholder="الصفحة (مثال: 35)"
              className="px-3 py-2 rounded-lg border border-[#D4DCD1] text-xs text-[#18231F] bg-[#FFFFFF] focus:outline-none focus:border-[#0F5C4D]"
            />
            <input
              type="text"
              value={draftHadithNo}
              onChange={(e) => setDraftHadithNo(e.target.value)}
              placeholder="رقم الحديث (اختياري)"
              className="px-3 py-2 rounded-lg border border-[#D4DCD1] text-xs text-[#18231F] bg-[#FFFFFF] focus:outline-none focus:border-[#0F5C4D]"
            />
          </div>

          <textarea
            required
            rows={4}
            dir="rtl"
            lang="ar"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="أدخل نص الحديث الشريف هنا..."
            className="w-full p-3 rounded-lg border border-[#D4DCD1] font-arabic-book text-base leading-relaxed text-[#18231F] bg-[#FFFFFF] focus:outline-none focus:border-[#0F5C4D]"
          />

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 rounded-lg text-xs font-medium text-[#5C6B65] hover:text-[#18231F]"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors"
            >
              حفظ الحديث
            </button>
          </div>
        </form>
      )}

      {/* Search & Filters Console */}
      <section className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 space-y-4">
        <div className="relative">
          <Search className="h-4 w-4 text-[#5C6B65] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            dir="rtl"
            lang="ar"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleLimit(INITIAL_RESULTS_LIMIT);
            }}
            placeholder="ابحث في متن الأحاديث، الأبواب، أو الرواة (مثال: طلب العلم فريضة)..."
            className="w-full pr-10 pl-10 py-3 rounded-lg border border-[#D4DCD1] bg-[#FAFBF9] font-arabic-book text-base text-[#18231F] focus:bg-[#FFFFFF] focus:outline-none focus:border-[#0F5C4D] transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="مسح عبارة البحث"
              className="absolute left-3 top-1/2 -translate-y-1/2 p-1 text-[#7C8B84] hover:text-[#18231F]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search mode segmented control */}
            <div className="inline-flex items-center p-0.5 bg-[#F1F3F0] rounded-lg border border-[#E1E5DF]">
              {SEARCH_MODES.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === opt.id
                      ? 'bg-[#FFFFFF] text-[#0F5C4D] font-semibold shadow-xs'
                      : 'text-[#5C6B65] hover:text-[#18231F]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Book selector */}
            <select
              aria-label="تصفية حسب الكتاب"
              value={selectedBookId}
              onChange={(e) => {
                setSelectedBookId(e.target.value);
                setVisibleLimit(INITIAL_RESULTS_LIMIT);
              }}
              className="px-3 py-1.5 rounded-lg border border-[#D4DCD1] bg-[#FFFFFF] text-xs font-medium text-[#18231F] focus:outline-none focus:border-[#0F5C4D]"
            >
              <option value="all">
                جميع الكتب ({books.length.toLocaleString('ar-EG')})
              </option>
              {books.map((book) => (
                <option key={book.id} value={book.id}>
                  {book.title} ({book.count.toLocaleString('ar-EG')})
                </option>
              ))}
            </select>

            {/* Narrator filter */}
            <input
              type="text"
              value={narratorFilter}
              onChange={(e) => {
                setNarratorFilter(e.target.value);
                setVisibleLimit(INITIAL_RESULTS_LIMIT);
              }}
              placeholder="تصفية بالمعصوم أو الراوي..."
              className="px-3 py-1.5 rounded-lg border border-[#D4DCD1] bg-[#FFFFFF] text-xs text-[#18231F] w-48 focus:outline-none focus:border-[#0F5C4D]"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#3B4A44] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={ignoreDiacritics}
              onChange={(e) => setIgnoreDiacritics(e.target.checked)}
              className="accent-[#0F5C4D] h-3.5 w-3.5"
            />
            <span>تجاهل التشكيل والهمزات عند البحث</span>
          </label>
        </div>
      </section>

      {/* Content Area: Loading / Empty Database / Search Results */}
      {loadingDb ? (
        <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-10 text-center text-xs text-[#5C6B65]">
          جارٍ تحميل فهرس قاعدة بيانات الأحاديث المحلية...
        </div>
      ) : records.length === 0 ? (
        <section className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-10 flex flex-col items-center text-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-[#F2F8F6] text-[#0F5C4D] flex items-center justify-center">
            <Database className="h-6 w-6" />
          </div>
          <div className="space-y-1.5 max-w-xl">
            <h2 className="font-arabic-book text-xl font-bold text-[#18231F]">
              قاعدة بيانات الأحاديث جاهزة للربط والاستيراد
            </h2>
            <p className="text-xs text-[#5C6B65] leading-relaxed">
              لم تُحمَّل كتب حديثية بعد. يمكنك الآن استيراد ملف قاعدة بيانات من
              جهازك بصيغة{' '}
              <span className="font-mono text-[#18231F]">JSON</span> أو{' '}
              <span className="font-mono text-[#18231F]">JSONL</span> أو ملف نصي
              مفصول بعلامة{' '}
              <span className="font-mono text-[#18231F]">|</span>{' '}
              (الكتاب|الجزء|الصفحة|الرقم|الراوي|الباب|النص)، وستُحفظ محلياً في
              المتصفح للبحث الفوري في آلاف الأحاديث.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors"
            >
              <Upload className="h-4 w-4 shrink-0" />
              <span>استيراد ملف قاعدة بيانات الآن</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>تحميل قالب JSON الجاهز</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium text-[#3B4A44] bg-[#FAFBF9] border border-[#E1E5DF] hover:border-[#0F5C4D] transition-colors"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>إضافة حديث يدوياً</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          {/* Loaded Books & Stats Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C6B65] tabular-nums">
              <span className="font-semibold text-[#18231F]">
                {searchResults.totalMatches.toLocaleString('ar-EG')} نتيجة
              </span>
              <span aria-hidden="true">·</span>
              <span>
                إجمالي القاعدة: {records.length.toLocaleString('ar-EG')} حديث في{' '}
                {books.length.toLocaleString('ar-EG')} كتاب
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {books.map((book) => (
                <div
                  key={book.id}
                  className="inline-flex items-center gap-1.5 text-xs text-[#3B4A44]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedBookId((prev) =>
                        prev === book.id ? 'all' : book.id
                      )
                    }
                    className={`px-2.5 py-1 rounded-md border transition-colors ${
                      selectedBookId === book.id
                        ? 'border-[#0F5C4D] bg-[#F2F8F6] text-[#0F5C4D] font-semibold'
                        : 'border-[#E1E5DF] bg-[#FFFFFF] hover:border-[#B8D7CE]'
                    }`}
                  >
                    {book.title}{' '}
                    <span className="text-[11px] text-[#5C6B65] tabular-nums">
                      ({book.count.toLocaleString('ar-EG')})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteBook(book.id, book.title)}
                    title={`حذف كتاب ${book.title}`}
                    aria-label={`حذف كتاب ${book.title}`}
                    className="p-1 text-[#7C8B84] hover:text-[#991B1B] transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}

              {books.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleClearAll()}
                  className="text-[11px] font-medium text-[#991B1B] hover:underline mr-2"
                >
                  تفريغ الكل
                </button>
              )}
            </div>
          </div>

          {/* Results List */}
          {searchResults.hits.length === 0 ? (
            <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#18231F]">
                لم يُعثر على أحاديث مطابقة لعبارة البحث.
              </p>
              <p className="text-xs text-[#5C6B65]">
                جرّب تبديل نمط البحث إلى «أي كلمة» أو تفعيل خيار تجاهل التشكيل
                والهمزات.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E1E5DF] bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
              {searchResults.hits.map(({ record }) => {
                const citation = formatHadithStylebookCitation(record);
                const segments = buildHadithHighlightSegments(
                  record.text,
                  debouncedQuery,
                  mode,
                  ignoreDiacritics
                );
                const matnCopyKey = `matn-${record.id}`;
                const citedCopyKey = `cited-${record.id}`;

                return (
                  <article
                    key={record.id}
                    className="p-5 space-y-3 hover:bg-[#FCFDFB] transition-colors"
                  >
                    {/* Quiet unboxed metadata line */}
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C6B65]">
                      <span className="font-semibold text-[#0F5C4D]">
                        {record.bookTitle}
                      </span>
                      {record.author && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{record.author}</span>
                        </>
                      )}
                      {record.volume && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">ج{record.volume}</span>
                        </>
                      )}
                      {record.page && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">ص{record.page}</span>
                        </>
                      )}
                      {record.hadithNumber && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            ح{record.hadithNumber}
                          </span>
                        </>
                      )}
                      {record.chapter && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{record.chapter}</span>
                        </>
                      )}
                      {record.narrator && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#18231F] font-medium">
                            {record.narrator}
                          </span>
                        </>
                      )}
                    </div>

                    {record.sanad && (
                      <p className="text-xs text-[#5C6B65] leading-relaxed">
                        السند: {record.sanad}
                      </p>
                    )}

                    {/* Hadith Matn with safe highlighted segments */}
                    <p
                      dir="rtl"
                      lang="ar"
                      className="font-arabic-book text-lg leading-[2.15] text-[#18231F] whitespace-pre-wrap break-words"
                    >
                      {segments.map((seg, idx) =>
                        seg.highlighted ? (
                          <mark
                            key={idx}
                            className="bg-[#FEF08A]/70 text-[#18231F] rounded-xs px-0.5"
                          >
                            {seg.text}
                          </mark>
                        ) : (
                          <React.Fragment key={idx}>{seg.text}</React.Fragment>
                        )
                      )}
                    </p>

                    {/* Footer Citation & Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F1F3F0]">
                      <span className="text-[11px] text-[#5C6B65]">
                        الهامش المعتمد: {citation}
                      </span>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              citedCopyKey,
                              `«${record.text}»\n${citation}`,
                              'تم نسخ نص الحديث مع الهامش المعتمد.'
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] transition-colors"
                        >
                          {copiedKey === citedCopyKey ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Quote className="h-3 w-3" />
                          )}
                          <span>
                            {copiedKey === citedCopyKey
                              ? 'تم النسخ'
                              : 'نسخ مع الهامش'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              matnCopyKey,
                              record.text,
                              'تم نسخ متن الحديث فقط.'
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors"
                        >
                          {copiedKey === matnCopyKey ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>
                            {copiedKey === matnCopyKey ? 'تم النسخ' : 'نسخ المتن'}
                          </span>
                        </button>

                        {onSendToTashkeel && (
                          <button
                            type="button"
                            onClick={() => onSendToTashkeel(record.text)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors"
                          >
                            <Feather className="h-3 w-3 text-[#0F5C4D]" />
                            <span>تشكيل الحديث</span>
                          </button>
                        )}

                        {(() => {
                          const rawSnippet = (debouncedQuery || record.text)
                            .replace(/[«»﴿﴾]/g, '')
                            .replace(/\s+/g, ' ')
                            .trim()
                            .slice(0, 80);
                          if (!rawSnippet) return null;
                          const eshiaUrl = `https://ar.lib.eshia.ir/search?q=${encodeURIComponent(rawSnippet)}`;
                          return (
                            <a
                              href={eshiaUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors"
                              title="فتح البحث في مكتبة مدرسة الفقاهة (ar.lib.eshia.ir)"
                            >
                              <ExternalLink className="h-3 w-3 text-[#0F5C4D]" />
                              <span>بحث في الفقاهة</span>
                            </a>
                          );
                        })()}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {searchResults.totalMatches > searchResults.hits.length && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + 40)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-[#0F5C4D] bg-[#FFFFFF] border border-[#C5E2DA] hover:bg-[#F2F8F6] transition-colors"
              >
                عرض المزيد من النتائج (
                {(
                  searchResults.totalMatches - searchResults.hits.length
                ).toLocaleString('ar-EG')}{' '}
                متبقية)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
