'use client';

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Highlighter,
  MessageSquareWarning,
  PanelRightClose,
  Search,
} from 'lucide-react';
import { DocParagraph, EditorialEdit } from '@/lib/types';
import { useWorkbench } from './WorkbenchContext';

interface ParagraphNavigatorSidebarProps {
  paragraphs: DocParagraph[];
  edits: EditorialEdit[];
  hideCollapseButton?: boolean;
}

type NavFilter = 'all' | 'bookmarked' | 'quran' | 'modified' | 'footnotes';

const INITIAL_NAV_WINDOW = 100;
const NAV_WINDOW_STEP = 100;

interface ParagraphMeta {
  total: number;
  accepted: number;
  pending: number;
  hasAdvisory: boolean;
  hasVerifiedQuran: boolean;
  hasQuranVerse: boolean;
  hasUnmarkedQuran: boolean;
  hasGrammarWarning: boolean;
}

interface NavigatorRowProps {
  paragraph: DocParagraph;
  globalIndex: number;
  meta?: ParagraphMeta;
  isSelected: boolean;
  isBookmarked: boolean;
  onSelect: (paragraphId: string | null) => void;
  onToggleBookmark: (paragraphId: string) => void;
}

const NavigatorParagraphRow = React.memo(function NavigatorParagraphRow({
  paragraph: p,
  globalIndex,
  meta,
  isSelected,
  isBookmarked,
  onSelect,
  onToggleBookmark,
}: NavigatorRowProps) {
  const isModified = p.rawText !== p.editedText;

  return (
    <div
      className={`group p-3 space-y-1 transition-colors [content-visibility:auto] [contain-intrinsic-size:auto_78px] ${
        isSelected
          ? 'bg-[#F2F8F6]'
          : isBookmarked
            ? 'bg-[#FFFBEB]/45 hover:bg-[#FFFBEB]/75'
            : 'bg-[#FFFFFF] hover:bg-[#FAFBF9]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C6B65]">
        <button
          type="button"
          onClick={() => onSelect(isSelected ? null : p.id)}
          className="flex items-center gap-1.5 min-w-0 tabular-nums text-right flex-1"
        >
          <span className="font-mono text-[#7C8B84]">#{globalIndex}</span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-[#18231F] truncate">
            {p.styleLabel}
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0 tabular-nums">
          {meta?.hasUnmarkedQuran && (
            <Highlighter
              className="h-3 w-3 text-[#CA8A04]"
              aria-label="آية قرآنية مكتشفة بدون أقواس ﴿ ﴾"
            />
          )}
          {meta?.hasVerifiedQuran && (
            <CheckCircle2
              className="h-3 w-3 text-[#15803D]"
              aria-label="آية مطابقة للمصحف المحلي"
            />
          )}
          {meta?.hasGrammarWarning && (
            <MessageSquareWarning
              className="h-3 w-3 text-[#1D4ED8]"
              aria-label="تنبيه صرفي أو نحوي"
            />
          )}
          {meta?.hasAdvisory && (
            <AlertTriangle
              className="h-3 w-3 text-[#D97706]"
              aria-label="تنبيه مراجعة"
            />
          )}
          {meta && meta.total > 0 ? (
            <span
              className={`font-medium ${
                meta.pending > 0 ? 'text-[#B45309]' : 'text-[#0F5C4D]'
              }`}
            >
              {meta.accepted}/{meta.total}
            </span>
          ) : isModified ? (
            <span className="text-[#0F5C4D] font-medium">معدّل</span>
          ) : null}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleBookmark(p.id);
            }}
            aria-label={isBookmarked ? 'إزالة العلامة المرجعية' : 'إضافة علامة مرجعية'}
            aria-pressed={isBookmarked}
            title={isBookmarked ? 'إزالة من الفقرات المُعلَّمة' : 'تعلِيم الفقرة للعودة إليها'}
            className={`p-0.5 rounded transition-colors ${
              isBookmarked
                ? 'text-[#B45309] hover:text-[#92400E]'
                : 'text-[#9AA5A0] opacity-70 hover:opacity-100 hover:text-[#B45309]'
            }`}
          >
            {isBookmarked ? (
              <BookmarkCheck className="h-3.5 w-3.5" />
            ) : (
              <Bookmark className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onSelect(isSelected ? null : p.id)}
        className="block w-full text-right"
      >
        <p className="font-arabic-book text-sm leading-relaxed text-[#2F3E38] line-clamp-2">
          {p.editedText}
        </p>
      </button>
    </div>
  );
});

export default React.memo(function ParagraphNavigatorSidebar({
  paragraphs,
  edits,
  hideCollapseButton = false,
}: ParagraphNavigatorSidebarProps) {
  const { state: wb, dispatch } = useWorkbench();
  const { selectedParagraphId, bookmarkedIds } = wb;

  const [searchQuery, setSearchQuery] = useState('');
  const [jumpInput, setJumpInput] = useState('');
  const [navFilter, setNavFilter] = useState<NavFilter>('all');
  const deferredSearch = useDeferredValue(searchQuery);

  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const filterKey = `${navFilter}:${deferredSearch.trim()}:${paragraphs.length}:${
    navFilter === 'bookmarked' ? bookmarkedIds.length : ''
  }`;
  const [windowState, setWindowState] = useState<{ key: string; limit: number }>({
    key: filterKey,
    limit: INITIAL_NAV_WINDOW,
  });

  const bookmarkedSet = useMemo(() => new Set(bookmarkedIds), [bookmarkedIds]);

  const handleSelectParagraph = React.useCallback(
    (paragraphId: string | null) => {
      dispatch({
        type: 'SELECT_PARAGRAPH',
        paragraphId,
        switchToWord: Boolean(paragraphId),
      });
    },
    [dispatch]
  );

  const handleToggleBookmark = React.useCallback(
    (paragraphId: string) => {
      dispatch({ type: 'TOGGLE_BOOKMARK', paragraphId });
    },
    [dispatch]
  );

  const handleJumpToNumber = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(jumpInput.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1 || paragraphs.length === 0) return;
    const clampedIdx = Math.min(paragraphs.length, Math.max(1, parsed)) - 1;
    const target = paragraphs[clampedIdx];
    if (target) {
      handleSelectParagraph(target.id);
      setJumpInput('');
    }
  };

  const metaByParagraph = useMemo(() => {
    const map = new Map<string, ParagraphMeta>();
    for (const edit of edits) {
      const current = map.get(edit.paragraphId) ?? {
        total: 0,
        accepted: 0,
        pending: 0,
        hasAdvisory: false,
        hasVerifiedQuran: false,
        hasQuranVerse: false,
        hasUnmarkedQuran: false,
        hasGrammarWarning: false,
      };
      if (edit.id.startsWith('tanzil-')) {
        current.hasQuranVerse = true;
      }
      if (edit.id.startsWith('tanzil-detect-') && edit.status !== 'accepted') {
        current.hasUnmarkedQuran = true;
      }
      if (edit.isVerified) {
        current.hasVerifiedQuran = true;
        map.set(edit.paragraphId, current);
        continue;
      }
      current.total += 1;
      if (edit.status === 'accepted') current.accepted += 1;
      if (edit.status === 'pending') current.pending += 1;
      if (edit.isAdvisory && !edit.isGrammarWarning) current.hasAdvisory = true;
      if (edit.isGrammarWarning && edit.status === 'pending') {
        current.hasGrammarWarning = true;
      }
      map.set(edit.paragraphId, current);
    }
    return map;
  }, [edits]);

  const filteredParagraphs = useMemo(() => {
    const q = deferredSearch.trim();
    const list: Array<{ paragraph: DocParagraph; globalIndex: number }> = [];
    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i];
      if (navFilter === 'bookmarked' && !bookmarkedSet.has(p.id)) {
        continue;
      }
      if (
        navFilter === 'footnotes' &&
        p.sourcePart !== 'footnotes' &&
        p.sourcePart !== 'endnotes'
      ) {
        continue;
      }
      if (navFilter === 'quran') {
        const meta = metaByParagraph.get(p.id);
        const hasBracket = p.editedText.includes('﴿') || p.rawText.includes('﴿');
        if (!meta?.hasQuranVerse && !hasBracket) continue;
      }
      if (navFilter === 'modified') {
        const meta = metaByParagraph.get(p.id);
        if (p.rawText === p.editedText && (!meta || meta.total === 0)) {
          continue;
        }
      }
      if (q && !p.editedText.includes(q) && !p.rawText.includes(q)) {
        continue;
      }
      list.push({ paragraph: p, globalIndex: i + 1 });
    }
    return list;
  }, [paragraphs, navFilter, deferredSearch, metaByParagraph, bookmarkedSet]);

  const effectiveLimit =
    windowState.key === filterKey ? windowState.limit : INITIAL_NAV_WINDOW;
  const visibleParagraphs = useMemo(
    () => filteredParagraphs.slice(0, effectiveLimit),
    [filteredParagraphs, effectiveLimit]
  );
  const hasMore = visibleParagraphs.length < filteredParagraphs.length;

  useEffect(() => {
    const root = listRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || !hasMore || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setWindowState((prev) => ({
            key: filterKey,
            limit:
              (prev.key === filterKey ? prev.limit : INITIAL_NAV_WINDOW) +
              NAV_WINDOW_STEP,
          }));
        }
      },
      { root, rootMargin: '180px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [filterKey, hasMore]);

  const modifiedTotal = useMemo(() => {
    let count = 0;
    for (let i = 0; i < paragraphs.length; i++) {
      if (paragraphs[i].rawText !== paragraphs[i].editedText) count++;
    }
    return count;
  }, [paragraphs]);

  const activeBookmarksCount = useMemo(() => {
    if (bookmarkedIds.length === 0) return 0;
    let count = 0;
    for (let i = 0; i < paragraphs.length; i++) {
      if (bookmarkedSet.has(paragraphs[i].id)) count++;
    }
    return count;
  }, [paragraphs, bookmarkedIds.length, bookmarkedSet]);

  return (
    <aside className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden flex flex-col min-w-0">
      <div className="px-4 py-3 border-b border-[#E1E5DF] bg-[#FAFBF9] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#18231F] truncate">
              معاينة المستند والفقرات ({paragraphs.length})
            </div>
            <div className="text-[11px] text-[#5C6B65] tabular-nums flex flex-wrap items-center gap-x-2">
              <span>{modifiedTotal} فقرة معدّلة</span>
              {activeBookmarksCount > 0 && (
                <span className="text-[#B45309] font-medium">
                  · {activeBookmarksCount} مُعلَّمة
                </span>
              )}
              {selectedParagraphId && (
                <button
                  type="button"
                  onClick={() => handleSelectParagraph(null)}
                  className="text-[#0F5C4D] font-medium hover:underline"
                >
                  إلغاء التحديد
                </button>
              )}
            </div>
          </div>

          {!hideCollapseButton && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'SET_NAVIGATOR_OPEN', open: false })}
              title="طيّ قائمة الفقرات لتوسيع صفحة Word"
              aria-label="طيّ قائمة الفقرات"
              className="hidden lg:inline-flex p-1.5 rounded-md text-[#5C6B65] hover:bg-[#ECEFE9] hover:text-[#18231F] transition-colors shrink-0"
            >
              <PanelRightClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Search + Quick Jump to Paragraph # */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="h-3.5 w-3.5 text-[#7C8B84] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث سريع في الفقرات..."
              className="w-full pr-8 pl-2 py-1.5 text-xs bg-[#FFFFFF] border border-[#D4DCD1] rounded-md text-[#18231F] placeholder:text-[#8A9791] focus:outline-none focus:border-[#0F5C4D]"
            />
          </div>
          {paragraphs.length > 0 && (
            <form onSubmit={handleJumpToNumber} className="flex items-center shrink-0">
              <input
                type="number"
                min={1}
                max={paragraphs.length}
                value={jumpInput}
                onChange={(e) => setJumpInput(e.target.value)}
                placeholder="#"
                aria-label="انتقال مباشر إلى رقم الفقرة"
                title={`انتقال سريع إلى فقرة (1 - ${paragraphs.length}) ثم Enter`}
                className="w-14 px-1.5 py-1.5 text-xs text-center font-mono bg-[#FFFFFF] border border-[#D4DCD1] rounded-md text-[#18231F] placeholder:text-[#8A9791] focus:outline-none focus:border-[#0F5C4D] tabular-nums"
              />
            </form>
          )}
        </div>

        {/* Compact Filter Bar */}
        <div className="grid grid-cols-5 gap-0.5 p-0.5 bg-[#F1F3F0] rounded-lg border border-[#E1E5DF]">
          {(
            [
              { id: 'all', label: 'الكل' },
              { id: 'bookmarked', label: activeBookmarksCount > 0 ? `علّم(${activeBookmarksCount})` : 'المُعلَّمة' },
              { id: 'quran', label: 'الآيات' },
              { id: 'modified', label: 'المعدّلة' },
              { id: 'footnotes', label: 'الهوامش' },
            ] as Array<{ id: NavFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setNavFilter(tab.id)}
              className={`px-1 py-1 text-[10px] font-medium rounded-md transition-colors truncate whitespace-nowrap ${
                navFilter === tab.id
                  ? 'bg-[#FFFFFF] text-[#0F5C4D] shadow-xs'
                  : 'text-[#5C6B65] hover:text-[#18231F]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Paragraph Outline List (Windowed + content-visibility) */}
      <div
        ref={listRef}
        className="divide-y divide-[#ECEFE9] max-h-[68vh] overflow-y-auto"
      >
        {filteredParagraphs.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#5C6B65] space-y-2">
            <div>
              {navFilter === 'bookmarked'
                ? 'لا توجد فقرات مُعلَّمة في هذا المستند بعد. اضغط أيقونة العلامة أو اختصار B.'
                : 'لا توجد فقرات مطابقة للبحث أو التصفية الحالية.'}
            </div>
          </div>
        ) : (
          <>
            {visibleParagraphs.map(({ paragraph: p, globalIndex }) => (
              <NavigatorParagraphRow
                key={p.id}
                paragraph={p}
                globalIndex={globalIndex}
                meta={metaByParagraph.get(p.id)}
                isSelected={selectedParagraphId === p.id}
                isBookmarked={bookmarkedSet.has(p.id)}
                onSelect={handleSelectParagraph}
                onToggleBookmark={handleToggleBookmark}
              />
            ))}

            {hasMore && (
              <div ref={sentinelRef} className="p-3 text-center">
                <button
                  type="button"
                  onClick={() =>
                    setWindowState({
                      key: filterKey,
                      limit: effectiveLimit + NAV_WINDOW_STEP,
                    })
                  }
                  className="text-xs font-medium text-[#0F5C4D] hover:underline tabular-nums"
                >
                  عرض المزيد ({visibleParagraphs.length} من {filteredParagraphs.length})
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
});
