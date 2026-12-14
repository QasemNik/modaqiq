'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Highlighter,
  MessageSquareWarning,
  PanelRightClose,
  Search,
} from 'lucide-react';
import { DocParagraph, EditorialEdit } from '@/lib/types';

interface ParagraphNavigatorSidebarProps {
  paragraphs: DocParagraph[];
  edits: EditorialEdit[];
  selectedParagraphId: string | null;
  onSelectParagraph: (paragraphId: string | null) => void;
  onCollapse?: () => void;
}

type NavFilter = 'all' | 'modified' | 'quran' | 'footnotes';

const INITIAL_NAV_WINDOW = 100;
const NAV_WINDOW_STEP = 100;

export default function ParagraphNavigatorSidebar({
  paragraphs,
  edits,
  selectedParagraphId,
  onSelectParagraph,
  onCollapse,
}: ParagraphNavigatorSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [navFilter, setNavFilter] = useState<NavFilter>('all');
  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const filterKey = `${navFilter}:${searchQuery.trim()}:${paragraphs.length}`;
  const [windowState, setWindowState] = useState<{ key: string; limit: number }>({
    key: filterKey,
    limit: INITIAL_NAV_WINDOW,
  });

  const metaByParagraph = useMemo(() => {
    const map = new Map<
      string,
      {
        total: number;
        accepted: number;
        pending: number;
        hasAdvisory: boolean;
        hasVerifiedQuran: boolean;
        hasQuranVerse: boolean;
        hasUnmarkedQuran: boolean;
        hasGrammarWarning: boolean;
      }
    >();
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
    const q = searchQuery.trim();
    const list: Array<{ paragraph: DocParagraph; globalIndex: number }> = [];
    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i];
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
  }, [paragraphs, navFilter, searchQuery, metaByParagraph]);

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

  const modifiedTotal = useMemo(
    () => paragraphs.filter((p) => p.rawText !== p.editedText).length,
    [paragraphs]
  );

  return (
    <aside className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden flex flex-col min-w-0">
      <div className="px-4 py-3 border-b border-[#E1E5DF] bg-[#FAFBF9] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#18231F] truncate">
              معاينة المستند والفقرات ({paragraphs.length})
            </div>
            <div className="text-[11px] text-[#5C6B65] tabular-nums">
              {modifiedTotal} فقرة معدّلة
              {selectedParagraphId && (
                <button
                  type="button"
                  onClick={() => onSelectParagraph(null)}
                  className="mr-2 text-[#0F5C4D] font-medium hover:underline"
                >
                  إلغاء التحديد
                </button>
              )}
            </div>
          </div>

          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="طيّ قائمة الفقرات لتوسيع صفحة Word"
              aria-label="طيّ قائمة الفقرات"
              className="hidden lg:inline-flex p-1.5 rounded-md text-[#5C6B65] hover:bg-[#ECEFE9] hover:text-[#18231F] transition-colors shrink-0"
            >
              <PanelRightClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-[#7C8B84] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث سريع في الفقرات..."
            className="w-full pr-8 pl-2.5 py-1.5 text-xs bg-[#FFFFFF] border border-[#D4DCD1] rounded-md text-[#18231F] placeholder:text-[#8A9791] focus:outline-none focus:border-[#0F5C4D]"
          />
        </div>

        {/* Compact Filter Bar */}
        <div className="flex items-center gap-1 p-0.5 bg-[#F1F3F0] rounded-lg border border-[#E1E5DF]">
          {(
            [
              { id: 'all', label: 'الكل' },
              { id: 'quran', label: 'الآيات' },
              { id: 'modified', label: 'المعدّلة' },
              { id: 'footnotes', label: 'الهوامش' },
            ] as Array<{ id: NavFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setNavFilter(tab.id)}
              className={`flex-1 px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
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

      {/* Scrollable Paragraph Outline List (Windowed) */}
      <div
        ref={listRef}
        className="divide-y divide-[#ECEFE9] max-h-[68vh] overflow-y-auto"
      >
        {filteredParagraphs.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#5C6B65]">
            لا توجد فقرات مطابقة للبحث أو التصفية الحالية.
          </div>
        ) : (
          <>
            {visibleParagraphs.map(({ paragraph: p, globalIndex }) => {
              const meta = metaByParagraph.get(p.id);
              const isSelected = selectedParagraphId === p.id;
              const isModified = p.rawText !== p.editedText;

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectParagraph(isSelected ? null : p.id)}
                  className={`w-full text-right p-3 space-y-1 transition-colors ${
                    isSelected
                      ? 'bg-[#F2F8F6]'
                      : 'bg-[#FFFFFF] hover:bg-[#FAFBF9]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C6B65]">
                    <div className="flex items-center gap-1.5 min-w-0 tabular-nums">
                      <span className="font-mono text-[#7C8B84]">
                        #{globalIndex}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[#18231F] truncate">
                        {p.styleLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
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
                    </div>
                  </div>

                  <p className="font-arabic-book text-sm leading-relaxed text-[#2F3E38] line-clamp-2">
                    {p.editedText}
                  </p>
                </button>
              );
            })}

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
}
