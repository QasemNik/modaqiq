'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { diffArabicTokens } from '@/lib/docx-engine';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  BookMarked,
  Check,
  CheckCircle2,
  ChevronDown,
  Edit3,
  Eye,
  FileText,
  Highlighter,
  Loader2,
  MessageSquareWarning,
  Pilcrow,
  RotateCcw,
  Save,
  Scale,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CATEGORY_META,
  DocParagraph,
  EditStatus,
  EditorialDocument,
  EditorialEdit,
  ParagraphImprovementState,
  WordPreviewMode,
} from '@/lib/types';
import { useWorkbench } from './WorkbenchContext';

const EMPTY_EDITS: EditorialEdit[] = [];

interface WordPageSimulatorProps {
  document: EditorialDocument;
  edits: EditorialEdit[];
  paragraphImprovements: Record<string, ParagraphImprovementState>;
  auditingGrammarParagraphId: string | null;
  onUpdateEditStatus: (editId: string, status: EditStatus) => void;
  onManualEditParagraph: (paragraphId: string, newText: string) => void;
  onImproveParagraph: (paragraphId: string) => void;
  onAuditParagraphGrammar: (paragraphId: string) => void;
  onStandardizeFootnote: (paragraphId: string) => void;
  onApplyParagraphImprovement: (paragraphId: string) => void;
  onDismissParagraphImprovement: (paragraphId: string) => void;
}

interface QuranHighlightSpan {
  text: string;
  kind: 'unmarked' | 'mismatch' | 'verified' | 'advisory';
  tooltip: string;
}

interface HighlightInterval {
  start: number;
  end: number;
  item: QuranHighlightSpan;
}

const ARABIC_LETTER_CHAR_RE = /[\u0621-\u064A\u0671]/;

function getQuranMarkClass(kind: QuranHighlightSpan['kind']): string {
  if (kind === 'verified') {
    return 'bg-[#FEF9C3] text-[#18231F] px-0.5 rounded-xs border-b-2 border-[#16A34A]';
  }
  if (kind === 'unmarked') {
    return 'bg-[#FEF08A] text-[#18231F] px-0.5 rounded-xs border-b-2 border-[#CA8A04]';
  }
  if (kind === 'advisory') {
    return 'bg-[#FEF9C3] text-[#18231F] px-0.5 rounded-xs border-b border-dashed border-[#D97706]';
  }
  return 'bg-[#FEF08A] text-[#18231F] px-0.5 rounded-xs border-b-2 border-[#D97706]';
}

function computeQuranHighlightIntervals(
  text: string,
  highlights: QuranHighlightSpan[]
): HighlightInterval[] {
  if (!text || highlights.length === 0) return [];

  const sortedTargets = [...highlights]
    .filter((h) => h.text.length >= 2)
    .sort((a, b) => b.text.length - a.text.length);

  if (sortedTargets.length === 0) return [];

  const matches: HighlightInterval[] = [];
  const unmatchedTargets: QuranHighlightSpan[] = [];

  for (const item of sortedTargets) {
    let foundAny = false;
    let searchFrom = 0;
    while (searchFrom < text.length) {
      const idx = text.indexOf(item.text, searchFrom);
      if (idx === -1) break;
      const end = idx + item.text.length;
      const overlaps = matches.some((m) => idx < m.end && end > m.start);
      if (!overlaps) {
        matches.push({ start: idx, end, item });
        foundAny = true;
      }
      searchFrom = end;
    }
    if (!foundAny) {
      unmatchedTargets.push(item);
    }
  }

  // Whitespace-resilient fallback (handles e.g. rawText "أَ فَلَا تَعْقِلُونَ" vs "أَفَلَا تَعْقِلُونَ")
  if (unmatchedTargets.length > 0) {
    let compactText = '';
    const compactToOrig: number[] = [];
    for (let i = 0; i < text.length; i++) {
      if (!/\s/.test(text[i])) {
        compactText += text[i];
        compactToOrig.push(i);
      }
    }

    for (const item of unmatchedTargets) {
      const compactNeedle = item.text.replace(/\s+/g, '');
      if (compactNeedle.length < 3) continue;
      let searchFrom = 0;
      while (searchFrom < compactText.length) {
        const cIdx = compactText.indexOf(compactNeedle, searchFrom);
        if (cIdx === -1) break;
        const cEnd = cIdx + compactNeedle.length;
        const origStart = compactToOrig[cIdx];
        const origEnd = compactToOrig[cEnd - 1] + 1;

        const prevChar = origStart > 0 ? text[origStart - 1] : '';
        const nextChar = origEnd < text.length ? text[origEnd] : '';
        const startsWithLetter = ARABIC_LETTER_CHAR_RE.test(text[origStart] ?? '');
        const endsWithLetter = ARABIC_LETTER_CHAR_RE.test(text[origEnd - 1] ?? '');
        const badBoundary =
          (startsWithLetter && ARABIC_LETTER_CHAR_RE.test(prevChar)) ||
          (endsWithLetter && ARABIC_LETTER_CHAR_RE.test(nextChar));

        if (!badBoundary) {
          const overlaps = matches.some((m) => origStart < m.end && origEnd > m.start);
          if (!overlaps) {
            matches.push({ start: origStart, end: origEnd, item });
          }
        }
        searchFrom = cEnd;
      }
    }
  }

  matches.sort((a, b) => a.start - b.start);
  return matches;
}

function renderTextWithQuranMarks(
  text: string,
  highlights: QuranHighlightSpan[],
  keyPrefix: string
): React.ReactNode {
  const matches = computeQuranHighlightIntervals(text, highlights);
  if (matches.length === 0) return text;

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    if (m.start > cursor) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}-t-${i}`}>
          {text.slice(cursor, m.start)}
        </React.Fragment>
      );
    }
    nodes.push(
      <mark
        key={`${keyPrefix}-q-${i}`}
        title={m.item.tooltip}
        className={getQuranMarkClass(m.item.kind)}
      >
        {text.slice(m.start, m.end)}
      </mark>
    );
    cursor = m.end;
  }
  if (cursor < text.length) {
    nodes.push(
      <React.Fragment key={`${keyPrefix}-tail`}>
        {text.slice(cursor)}
      </React.Fragment>
    );
  }
  return nodes;
}

function renderSliceWithIntervals(
  sliceText: string,
  sliceStart: number,
  intervals: HighlightInterval[],
  isAdded: boolean,
  keyPrefix: string
): React.ReactNode {
  const sliceEnd = sliceStart + sliceText.length;
  const overlapping = intervals.filter(
    (m) => m.start < sliceEnd && m.end > sliceStart
  );

  if (overlapping.length === 0) {
    if (isAdded) {
      return (
        <ins
          key={keyPrefix}
          className="bg-[#DCFCE7]/85 text-[#14532D] underline decoration-[#15803D] decoration-1 underline-offset-4 px-0.5 rounded-xs mx-0.5 no-underline"
          style={{ textDecorationLine: 'underline' }}
        >
          {sliceText}
        </ins>
      );
    }
    return <React.Fragment key={keyPrefix}>{sliceText}</React.Fragment>;
  }

  const nodes: React.ReactNode[] = [];
  let relCursor = 0;
  for (let i = 0; i < overlapping.length; i++) {
    const m = overlapping[i];
    const segStart = Math.max(0, m.start - sliceStart);
    const segEnd = Math.min(sliceText.length, m.end - sliceStart);

    if (segStart > relCursor) {
      const before = sliceText.slice(relCursor, segStart);
      nodes.push(
        isAdded ? (
          <ins
            key={`${keyPrefix}-pre-${i}`}
            className="bg-[#DCFCE7]/85 text-[#14532D] underline decoration-[#15803D] decoration-1 underline-offset-4 px-0.5 rounded-xs mx-0.5 no-underline"
            style={{ textDecorationLine: 'underline' }}
          >
            {before}
          </ins>
        ) : (
          <React.Fragment key={`${keyPrefix}-pre-${i}`}>{before}</React.Fragment>
        )
      );
    }

    const inside = sliceText.slice(segStart, segEnd);
    if (isAdded) {
      nodes.push(
        <ins
          key={`${keyPrefix}-qin-${i}`}
          title={m.item.tooltip}
          className="bg-[#FEF08A] text-[#14532D] underline decoration-[#15803D] decoration-1 underline-offset-4 px-0.5 rounded-xs mx-0.5 border-b-2 border-[#CA8A04]"
          style={{ textDecorationLine: 'underline' }}
        >
          {inside}
        </ins>
      );
    } else {
      nodes.push(
        <mark
          key={`${keyPrefix}-q-${i}`}
          title={m.item.tooltip}
          className={getQuranMarkClass(m.item.kind)}
        >
          {inside}
        </mark>
      );
    }
    relCursor = segEnd;
  }

  if (relCursor < sliceText.length) {
    const tail = sliceText.slice(relCursor);
    nodes.push(
      isAdded ? (
        <ins
          key={`${keyPrefix}-tail`}
          className="bg-[#DCFCE7]/85 text-[#14532D] underline decoration-[#15803D] decoration-1 underline-offset-4 px-0.5 rounded-xs mx-0.5 no-underline"
          style={{ textDecorationLine: 'underline' }}
        >
          {tail}
        </ins>
      ) : (
        <React.Fragment key={`${keyPrefix}-tail`}>{tail}</React.Fragment>
      )
    );
  }

  return <React.Fragment key={keyPrefix}>{nodes}</React.Fragment>;
}

interface WordParagraphBlockProps {
  paragraph: DocParagraph;
  displayIndex: number;
  paragraphEdits: EditorialEdit[];
  previewMode: WordPreviewMode;
  highlightQuranEnabled: boolean;
  isSelected: boolean;
  isBookmarked: boolean;
  improvementState?: ParagraphImprovementState;
  isAuditingGrammar: boolean;
  onSelect: (paragraphId: string) => void;
  onToggleBookmark: (paragraphId: string) => void;
  onUpdateEditStatus: (editId: string, status: EditStatus) => void;
  onManualEdit: (paragraphId: string, newText: string) => void;
  onImproveParagraph: (paragraphId: string) => void;
  onAuditParagraphGrammar: (paragraphId: string) => void;
  onStandardizeFootnote: (paragraphId: string) => void;
  onApplyImprovement: (paragraphId: string) => void;
  onDismissImprovement: (paragraphId: string) => void;
  registerNodeRef: (paragraphId: string, node: HTMLDivElement | null) => void;
}

const WordParagraphBlock = React.memo(function WordParagraphBlock({
  paragraph,
  displayIndex,
  paragraphEdits,
  previewMode,
  highlightQuranEnabled,
  isSelected,
  isBookmarked,
  improvementState,
  isAuditingGrammar,
  onSelect,
  onToggleBookmark,
  onUpdateEditStatus,
  onManualEdit,
  onImproveParagraph,
  onAuditParagraphGrammar,
  onStandardizeFootnote,
  onApplyImprovement,
  onDismissImprovement,
  registerNodeRef,
}: WordParagraphBlockProps) {
  const [isEditingManual, setIsEditingManual] = useState(false);
  const [draftText, setDraftText] = useState(paragraph.editedText);

  const isModified = paragraph.rawText !== paragraph.editedText;
  const verifiedQuranEdits = useMemo(
    () => paragraphEdits.filter((e) => e.isVerified),
    [paragraphEdits]
  );
  const actionableQuranEdits = useMemo(
    () =>
      paragraphEdits.filter(
        (e) => e.id.startsWith('tanzil-') && !e.isVerified && !e.isAdvisory
      ),
    [paragraphEdits]
  );
  const pendingQuranActionCount = useMemo(
    () => actionableQuranEdits.filter((e) => e.status === 'pending').length,
    [actionableQuranEdits]
  );
  const advisoryEdits = useMemo(
    () =>
      paragraphEdits.filter(
        (e) => e.isAdvisory && !e.isGrammarWarning && !e.isVerified
      ),
    [paragraphEdits]
  );
  const grammarWarnings = useMemo(
    () => paragraphEdits.filter((e) => e.isGrammarWarning),
    [paragraphEdits]
  );
  const activeGrammarWarnings = useMemo(
    () => grammarWarnings.filter((e) => e.status === 'pending'),
    [grammarWarnings]
  );
  const hasConfirmedGrammarWarning = useMemo(
    () => activeGrammarWarnings.some((e) => e.grammarSeverity === 'confirmed'),
    [activeGrammarWarnings]
  );
  const enterCleanupEdit = useMemo(
    () => paragraphEdits.find((e) => e.isEmptyEnterCleanup),
    [paragraphEdits]
  );
  const pendingCount = useMemo(
    () =>
      paragraphEdits.filter(
        (e) => e.status === 'pending' && !e.isAdvisory && !e.isGrammarWarning
      ).length,
    [paragraphEdits]
  );
  const acceptedCount = useMemo(
    () => paragraphEdits.filter((e) => e.status === 'accepted' && !e.isAdvisory).length,
    [paragraphEdits]
  );

  const wordDiffParts = useMemo(() => {
    if (previewMode !== 'track_changes' || !isModified) return null;
    return diffArabicTokens(paragraph.rawText, paragraph.editedText);
  }, [previewMode, isModified, paragraph.rawText, paragraph.editedText]);

  const improvedText = improvementState?.improvedText ?? null;
  const improvementDiffParts = useMemo(() => {
    if (!improvedText) return null;
    return diffArabicTokens(paragraph.editedText, improvedText);
  }, [paragraph.editedText, improvedText]);

  const extraEmptyCount = paragraph.extraEmptyBeforeXmlIndices?.length ?? 0;
  const isEnterCleanupAccepted = enterCleanupEdit?.status === 'accepted';
  const showPreservedBlankLines =
    extraEmptyCount > 0 &&
    (previewMode === 'original' || !isEnterCleanupAccepted);
  const showCollapsedEnterMarker =
    extraEmptyCount > 0 &&
    previewMode === 'track_changes' &&
    Boolean(enterCleanupEdit);

  const isFootnote =
    paragraph.sourcePart === 'footnotes' || paragraph.sourcePart === 'endnotes';

  const handleStartManualEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDraftText(paragraph.editedText);
    setIsEditingManual(true);
  };

  const handleSaveManualEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    onManualEdit(paragraph.id, draftText);
    setIsEditingManual(false);
  };

  const quranHighlights = useMemo<QuranHighlightSpan[]>(() => {
    if (!highlightQuranEnabled) return [];
    const list: QuranHighlightSpan[] = [];
    const seen = new Set<string>();

    for (const edit of paragraphEdits) {
      if (!edit.id.startsWith('tanzil-')) continue;
      const useSuggested =
        previewMode !== 'original' &&
        edit.status === 'accepted' &&
        !edit.isAdvisory &&
        Boolean(edit.suggested);
      const targetText = useSuggested ? edit.suggested : edit.original;
      if (!targetText || seen.has(targetText)) continue;
      seen.add(targetText);

      const refSuffix = edit.reference ? ` · ${edit.reference}` : '';
      if (edit.isVerified) {
        list.push({
          text: targetText,
          kind: 'verified',
          tooltip: `آية قرآنية مطابقة للمصحف المحلي${refSuffix}`,
        });
      } else if (edit.id.startsWith('tanzil-detect-')) {
        list.push({
          text: targetText,
          kind: 'unmarked',
          tooltip:
            edit.status === 'accepted'
              ? `آية قرآنية مكتشفة ومحصورة بـ ﴿ ﴾${refSuffix}`
              : `آية قرآنية مكتشفة بدون أقواس ﴿ ﴾${refSuffix}`,
        });
      } else if (edit.id.startsWith('tanzil-adv-')) {
        list.push({
          text: targetText,
          kind: 'advisory',
          tooltip: 'اقتباس قرآني يحتاج مراجعة',
        });
      } else {
        list.push({
          text: targetText,
          kind: 'mismatch',
          tooltip: `آية قرآنية تحتاج توحيد/تصحيح مع المصحف المحلي${refSuffix}`,
        });
      }
    }

    // Fallback: also highlight any ﴿...﴾ spans present in the visible text
    const activeText =
      previewMode === 'original' ? paragraph.rawText : paragraph.editedText;
    const bracketMatches = activeText.match(/﴿[^﴾]+﴾/g);
    if (bracketMatches) {
      for (const bm of bracketMatches) {
        if (seen.has(bm)) continue;
        seen.add(bm);
        list.push({
          text: bm,
          kind: 'verified',
          tooltip: 'آية قرآنية محصورة بأقواس ﴿ ﴾',
        });
      }
    }

    return list;
  }, [
    highlightQuranEnabled,
    paragraphEdits,
    previewMode,
    paragraph.rawText,
    paragraph.editedText,
  ]);

  const renderBodyContent = () => {
    if (previewMode === 'original') {
      return highlightQuranEnabled && quranHighlights.length > 0
        ? renderTextWithQuranMarks(paragraph.rawText, quranHighlights, `${paragraph.id}-orig`)
        : paragraph.rawText;
    }
    if (previewMode === 'final' || !wordDiffParts) {
      return highlightQuranEnabled && quranHighlights.length > 0
        ? renderTextWithQuranMarks(paragraph.editedText, quranHighlights, `${paragraph.id}-fin`)
        : paragraph.editedText;
    }

    // Compute Quran highlight intervals on the full editedText so verses split across Track Changes chunks stay highlighted
    const editedQuranIntervals =
      highlightQuranEnabled && quranHighlights.length > 0
        ? computeQuranHighlightIntervals(paragraph.editedText, quranHighlights)
        : [];

    let editedCursor = 0;
    return wordDiffParts.map((part, idx) => {
      if (part.removed) {
        return (
          <del
            key={idx}
            className="bg-[#FEE2E2]/80 text-[#B91C1C] line-through decoration-[#B91C1C]/75 px-0.5 rounded-xs mx-0.5"
          >
            {part.value}
          </del>
        );
      }

      const partStart = editedCursor;
      editedCursor += part.value.length;

      if (editedQuranIntervals.length > 0) {
        return renderSliceWithIntervals(
          part.value,
          partStart,
          editedQuranIntervals,
          Boolean(part.added),
          `${paragraph.id}-d-${idx}`
        );
      }

      if (part.added) {
        return (
          <ins
            key={idx}
            className="bg-[#DCFCE7]/85 text-[#14532D] underline decoration-[#15803D] decoration-1 underline-offset-4 px-0.5 rounded-xs mx-0.5 no-underline"
            style={{ textDecorationLine: 'underline' }}
          >
            {part.value}
          </ins>
        );
      }
      return <React.Fragment key={idx}>{part.value}</React.Fragment>;
    });
  };

  return (
    <div
      ref={(node) => registerNodeRef(paragraph.id, node)}
      className="group relative [content-visibility:auto] [contain-intrinsic-size:auto_72px]"
    >
      {/* Simulated Blank Lines when Extra Enters Exist & Are Not Yet Collapsed */}
      {showPreservedBlankLines && (
        <div
          aria-hidden="true"
          className="space-y-2 py-1"
        >
          {Array.from({ length: Math.min(extraEmptyCount, 3) }).map((_, i) => (
            <div
              key={i}
              className="h-5 border border-dashed border-[#E1E5DF] rounded-xs bg-[#FAFBF9]/60 flex items-center justify-center text-[10px] text-[#9AA5A0] select-none"
            >
              <Pilcrow className="h-3 w-3 ml-1" />
              <span>سطر فارغ (Enter)</span>
            </div>
          ))}
        </div>
      )}

      {/* Track Changes Marker for Collapsed Extra Enters */}
      {showCollapsedEnterMarker && enterCleanupEdit && (
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 rounded-md bg-[#FFF7ED] border border-[#FED7AA] text-[11px] text-[#9A3412]">
          <div className="flex items-center gap-1.5">
            <Pilcrow className="h-3.5 w-3.5 shrink-0" />
            <span className={isEnterCleanupAccepted ? 'line-through' : ''}>
              {extraEmptyCount} سطر فارغ مكرّر (Enter زائد)
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold">
              {isEnterCleanupAccepted
                ? 'تم الحذف (يبقى Enter واحد)'
                : enterCleanupEdit.status === 'rejected'
                  ? 'مرفوض (أُبقي على الأسطر الفارغة)'
                  : 'قيد المراجعة'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {enterCleanupEdit.status !== 'accepted' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateEditStatus(enterCleanupEdit.id, 'accepted');
                }}
                className="px-2 py-0.5 rounded bg-[#0F5C4D] text-white font-medium hover:bg-[#0B493D] transition-colors"
              >
                حذف الزائد
              </button>
            )}
            {enterCleanupEdit.status !== 'rejected' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateEditStatus(enterCleanupEdit.id, 'rejected');
                }}
                className="px-2 py-0.5 rounded bg-[#FFFFFF] border border-[#D4DCD1] text-[#3B4A44] hover:text-[#B91C1C] transition-colors"
              >
                إبقاء
              </button>
            )}
            {enterCleanupEdit.status !== 'pending' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateEditStatus(enterCleanupEdit.id, 'pending');
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[#5C6B65] hover:text-[#18231F]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>تراجع</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Word Document Paragraph Surface */}
      <div
        onClick={() => onSelect(paragraph.id)}
        className={`relative rounded-lg px-3.5 py-2.5 -mx-3.5 transition-colors cursor-pointer ${
          isSelected
            ? 'bg-[#F2F8F6] ring-1 ring-[#0F5C4D]/35'
            : isBookmarked
              ? 'bg-[#FFFBEB]/40 hover:bg-[#FFFBEB]/70'
              : isModified && previewMode === 'track_changes'
                ? 'hover:bg-[#FAFBF9]'
                : 'hover:bg-[#F8F9F7]'
        }`}
      >
        {isBookmarked && (
          <BookmarkCheck
            aria-label="فقرة مُعلَّمة"
            className="h-3.5 w-3.5 text-[#B45309] absolute left-1.5 top-2 pointer-events-none"
          />
        )}
        {/* Subtle Word Track-Changes / Grammar Warning / Quran Margin Indicator Line (Right margin for RTL) */}
        {(isModified ||
          pendingCount > 0 ||
          pendingQuranActionCount > 0 ||
          advisoryEdits.length > 0 ||
          verifiedQuranEdits.length > 0 ||
          activeGrammarWarnings.length > 0) &&
          previewMode === 'track_changes' && (
            <span
              aria-hidden="true"
              className={`absolute right-0.5 top-2.5 bottom-2.5 w-[2.5px] rounded-full ${
                hasConfirmedGrammarWarning
                  ? 'bg-[#DC2626]'
                  : activeGrammarWarnings.length > 0
                    ? 'bg-[#2563EB]'
                    : pendingQuranActionCount > 0
                      ? 'bg-[#CA8A04]'
                      : advisoryEdits.length > 0 && !isModified
                        ? 'bg-[#D97706]'
                        : pendingCount > 0
                          ? 'bg-[#B45309]'
                          : verifiedQuranEdits.length > 0 && !isModified
                            ? 'bg-[#16A34A]'
                            : 'bg-[#0F5C4D]'
              }`}
            />
          )}

        {isEditingManual ? (
          <div className="space-y-2.5" onClick={(e) => e.stopPropagation()}>
            <textarea
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsEditingManual(false);
                } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  onManualEdit(paragraph.id, draftText);
                  setIsEditingManual(false);
                }
              }}
              rows={Math.max(3, Math.ceil(draftText.length / 80))}
              className="w-full rounded-lg border border-[#0F5C4D] bg-[#FFFFFF] p-3 font-arabic-book text-lg leading-loose text-[#18231F] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveManualEdit}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>حفظ التعديل</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsEditingManual(false);
                  }}
                  className="px-3 py-1.5 rounded-md text-xs font-medium text-[#5C6B65] hover:text-[#18231F]"
                >
                  إلغاء
                </button>
              </div>
              <span className="text-[11px] text-[#7C8B84]">
                Ctrl+Enter للحفظ · Esc للإلغاء
              </span>
            </div>
          </div>
        ) : (
          <p
            className={`font-arabic-book text-[#18231F] whitespace-pre-wrap break-words ${
              isFootnote
                ? 'text-[15px] leading-[1.9] text-[#2F3E38]'
                : paragraph.isHeading
                  ? 'text-[22px] sm:text-[24px] font-bold leading-[1.7] text-[#111B17] mt-2 mb-1'
                  : 'text-[19px] sm:text-[20px] leading-[2.05] text-justify'
            }`}
          >
            {isFootnote && (
              <sup className="font-sans text-[11px] font-bold text-[#0F5C4D] ml-1.5 select-none tabular-nums">
                ({paragraph.footnoteId || displayIndex})
              </sup>
            )}
            {renderBodyContent()}
          </p>
        )}

        {/* Actionable Local Quran DB Detections, Mismatches & Sync Diffs (Always Visible) */}
        {actionableQuranEdits.length > 0 && (
          <div
            className="mt-2 space-y-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            {actionableQuranEdits.map((qEdit) => {
              const isAccepted = qEdit.status === 'accepted';
              const isRejected = qEdit.status === 'rejected';
              return (
                <div
                  key={qEdit.id}
                  className={`flex flex-wrap items-start justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
                    isAccepted
                      ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                      : isRejected
                        ? 'bg-[#FAFBF9] border-[#E1E5DF] text-[#5C6B65] opacity-75'
                        : 'bg-[#FEFCE8] border-[#FDE047] text-[#854D0E]'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    {isAccepted ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D] shrink-0 mt-0.5" />
                    ) : (
                      <Highlighter className="h-3.5 w-3.5 text-[#CA8A04] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 space-y-1 flex-1">
                      <div className="font-semibold">
                        {isAccepted
                          ? 'تم التصحيح والمطابقة مع المصحف المحلي'
                          : qEdit.ruleName}
                        {qEdit.reference ? ` · ${qEdit.reference}` : ''}
                      </div>
                      {isAccepted ? (
                        <div className="font-arabic-book text-sm text-[#047857]">
                          {qEdit.suggested}
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5 font-arabic-book text-sm">
                            <span className="text-[#B91C1C] line-through">
                              {qEdit.original}
                            </span>
                            <span className="opacity-70">←</span>
                            <span className="font-bold text-[#15803D]">
                              {qEdit.suggested}
                            </span>
                          </div>
                          {!isRejected && (
                            <p className="text-[11px] leading-relaxed opacity-90">
                              {qEdit.reason}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isAccepted && (
                      <button
                        type="button"
                        onClick={() => onUpdateEditStatus(qEdit.id, 'accepted')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-[#0F5C4D] text-white hover:bg-[#0B493D] transition-colors whitespace-nowrap"
                      >
                        <Check className="h-3 w-3" />
                        <span>قبول وتطبيق</span>
                      </button>
                    )}
                    {!isRejected && (
                      <button
                        type="button"
                        onClick={() => onUpdateEditStatus(qEdit.id, 'rejected')}
                        className="px-2 py-1 rounded text-[11px] font-medium bg-[#FFFFFF] border border-[#D4DCD1] text-[#3B4A44] hover:text-[#B91C1C] transition-colors whitespace-nowrap"
                      >
                        تجاهل
                      </button>
                    )}
                    {qEdit.status !== 'pending' && (
                      <button
                        type="button"
                        onClick={() => onUpdateEditStatus(qEdit.id, 'pending')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#5C6B65] hover:text-[#18231F] whitespace-nowrap"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>تراجع</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Verified Local Quran Database Confirmations (Green) */}
        {verifiedQuranEdits.length > 0 && (
          <div
            className="mt-2 space-y-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            {verifiedQuranEdits.map((ver) => (
              <div
                key={ver.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] text-xs text-[#065F46]"
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D] shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-[#065F46]">
                      مطابق للمصحف المحلي
                      {ver.reference ? ` · ${ver.reference}` : ''}
                    </div>
                    <div className="font-arabic-book text-sm text-[#047857] truncate">
                      {ver.original}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Late-Century Footnote Source & Quran Review Advisories right beneath the paragraph */}
        {advisoryEdits.length > 0 && (
          <div
            className="mt-2 space-y-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            {advisoryEdits.map((adv) => (
              <div
                key={adv.id}
                className={`flex flex-wrap items-start justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
                  adv.status === 'accepted'
                    ? 'bg-[#F2F8F6] border-[#C5E2DA] text-[#166534]'
                    : adv.status === 'rejected'
                      ? 'bg-[#FAFBF9] border-[#E1E5DF] text-[#5C6B65] opacity-75'
                      : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold">
                      {adv.ruleName}
                      {adv.reference ? ` · ${adv.reference}` : ''}
                    </div>
                    <p className="leading-relaxed opacity-90">{adv.reason}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {adv.status !== 'accepted' && (
                    <button
                      type="button"
                      onClick={() => onUpdateEditStatus(adv.id, 'accepted')}
                      className="px-2 py-1 rounded text-[11px] font-medium bg-[#0F5C4D] text-white hover:bg-[#0B493D]"
                    >
                      تمت المراجعة
                    </button>
                  )}
                  {adv.status !== 'rejected' && (
                    <button
                      type="button"
                      onClick={() => onUpdateEditStatus(adv.id, 'rejected')}
                      className="px-2 py-1 rounded text-[11px] font-medium bg-[#FFFFFF] border border-[#D4DCD1] text-[#3B4A44] hover:text-[#B91C1C]"
                    >
                      تجاهل
                    </button>
                  )}
                  {adv.status !== 'pending' && (
                    <button
                      type="button"
                      onClick={() => onUpdateEditStatus(adv.id, 'pending')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#5C6B65] hover:text-[#18231F]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>تراجع</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Dedicated Non-Destructive Nahw & Sarf Warnings right beneath the paragraph */}
        {grammarWarnings.length > 0 && (
          <div
            className="mt-2 space-y-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            {grammarWarnings.map((warn) => {
              const isConfirmed = warn.grammarSeverity !== 'possible';
              const discLabel = warn.grammarDiscipline === 'sarf' ? 'صرف' : 'نحو';
              const canApplyFix =
                !warn.isAdvisory &&
                Boolean(warn.suggested) &&
                warn.suggested !== warn.original;

              const containerTone =
                warn.status === 'accepted'
                  ? 'bg-[#F2F8F6] border-[#C5E2DA] text-[#166534]'
                  : warn.status === 'rejected'
                    ? 'bg-[#FAFBF9] border-[#E1E5DF] text-[#5C6B65] opacity-70'
                    : isConfirmed
                      ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                      : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E40AF]';

              return (
                <div
                  key={warn.id}
                  className={`flex flex-wrap items-start justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${containerTone}`}
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <MessageSquareWarning className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                        <span>
                          {isConfirmed ? 'خطأ مؤكد' : 'تنبيه محتمل'} · {discLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{warn.ruleName}</span>
                        {warn.status === 'pending' && (
                          <span className="text-[10px] font-medium opacity-80">
                            (يُدرج كتعليق Word دون تغيير النص)
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 font-arabic-book text-sm">
                        <span className="font-bold">«{warn.original}»</span>
                        {canApplyFix && (
                          <>
                            <span className="opacity-70">←</span>
                            <span className="font-bold text-[#15803D]">
                              «{warn.suggested}»
                            </span>
                          </>
                        )}
                      </div>
                      <p className="leading-relaxed opacity-90">{warn.reason}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {canApplyFix && warn.status !== 'accepted' && (
                      <button
                        type="button"
                        onClick={() => onUpdateEditStatus(warn.id, 'accepted')}
                        className="px-2 py-1 rounded text-[11px] font-medium bg-[#0F5C4D] text-white hover:bg-[#0B493D] transition-colors whitespace-nowrap"
                      >
                        تطبيق التصحيح
                      </button>
                    )}
                    {warn.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => onUpdateEditStatus(warn.id, 'rejected')}
                        className="px-2 py-1 rounded text-[11px] font-medium bg-[#FFFFFF] border border-[#D4DCD1] text-[#3B4A44] hover:text-[#B91C1C] transition-colors whitespace-nowrap"
                      >
                        تجاهل
                      </button>
                    )}
                    {warn.status !== 'pending' && (
                      <button
                        type="button"
                        onClick={() => onUpdateEditStatus(warn.id, 'pending')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#5C6B65] hover:text-[#18231F] whitespace-nowrap"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>إعادة كتنبيه</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Selected Paragraph Inline Review & Action Bar */}
        {isSelected && !isEditingManual && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="mt-3 pt-2.5 border-t border-[#D6E4DE] space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[#5C6B65] tabular-nums">
                <span className="font-semibold text-[#18231F]">
                  {isFootnote ? paragraph.styleLabel : `الفقرة ${displayIndex}`}
                </span>
                <span aria-hidden="true">·</span>
                <span>{paragraph.styleLabel}</span>
                {(acceptedCount > 0 || pendingCount > 0) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#0F5C4D] font-medium">
                      {acceptedCount} مقبول / {pendingCount} قيد المراجعة
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {!paragraph.isHeading && (
                  <button
                    type="button"
                    disabled={isAuditingGrammar}
                    onClick={() => onAuditParagraphGrammar(paragraph.id)}
                    title="فحص الصرف والنحو لهذه الفقرة فقط عبر Qwen-Ar-GEC أو المزوّد المختار (مع صيانة الآيات والروايات)"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    {isAuditingGrammar ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Scale className="h-3 w-3" />
                    )}
                    <span>
                      {isAuditingGrammar
                        ? 'جارٍ الفحص النحوي...'
                        : 'فحص الصرف والنحو للفقرة'}
                    </span>
                  </button>
                )}

                {isFootnote && (
                  <button
                    type="button"
                    disabled={improvementState?.loading}
                    onClick={() => onStandardizeFootnote(paragraph.id)}
                    title="إعادة تنسيق هذا الهامش وفق قالب دليل العمل: اسم الكتاب، المؤلف، الجزء، الصفحة، النقطة"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    {improvementState?.loading &&
                    improvementState.actionKind === 'standardize_footnote' ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <BookMarked className="h-3 w-3" />
                    )}
                    <span>
                      {improvementState?.loading &&
                      improvementState.actionKind === 'standardize_footnote'
                        ? 'جارٍ توحيد الهامش...'
                        : 'توحيد الهامش'}
                    </span>
                  </button>
                )}

                {!isFootnote && !paragraph.isHeading && (
                  <button
                    type="button"
                    disabled={improvementState?.loading}
                    onClick={() => onImproveParagraph(paragraph.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-[#6D28D9] bg-[#F5F3FF] hover:bg-[#EDE9FE] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    {improvementState?.loading &&
                    improvementState.actionKind !== 'standardize_footnote' ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    <span>
                      {improvementState?.loading &&
                      improvementState.actionKind !== 'standardize_footnote'
                        ? 'جارٍ التحسين...'
                        : 'تحسين الصياغة'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleBookmark(paragraph.id)}
                  aria-pressed={isBookmarked}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                    isBookmarked
                      ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                      : 'bg-[#FFFFFF] border-[#D4DCD1] text-[#3B4A44] hover:border-[#B45309] hover:text-[#92400E]'
                  }`}
                >
                  {isBookmarked ? (
                    <BookmarkCheck className="h-3 w-3" />
                  ) : (
                    <Bookmark className="h-3 w-3" />
                  )}
                  <span>{isBookmarked ? 'مُعلَّمة' : 'علامة مرجعية'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleStartManualEdit}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
                >
                  <Edit3 className="h-3 w-3" />
                  <span>تعديل يدوي</span>
                </button>
              </div>
            </div>

            {/* Quick Inline Edit Controls right inside the Word Page */}
            {paragraphEdits.filter(
              (e) =>
                !e.isAdvisory &&
                !e.isEmptyEnterCleanup &&
                !e.isGrammarWarning &&
                !e.id.startsWith('tanzil-')
            ).length > 0 && (
              <div className="space-y-1.5">
                {paragraphEdits
                  .filter(
                    (e) =>
                      !e.isAdvisory &&
                      !e.isEmptyEnterCleanup &&
                      !e.isGrammarWarning &&
                      !e.id.startsWith('tanzil-')
                  )
                  .map((edit) => {
                    const cat = CATEGORY_META[edit.category];
                    return (
                      <div
                        key={edit.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#FFFFFF] border border-[#E1E5DF] text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className={`font-semibold ${cat.accentText}`}>
                            {cat.shortLabel}
                          </span>
                          <span className="text-[#9AA5A0]" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-arabic-book text-sm text-[#B91C1C] line-through">
                            {edit.original}
                          </span>
                          <span className="text-[#9AA5A0]">←</span>
                          <span className="font-arabic-book text-sm font-bold text-[#15803D]">
                            {edit.suggested}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onUpdateEditStatus(edit.id, 'accepted')}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                              edit.status === 'accepted'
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
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                              edit.status === 'rejected'
                                ? 'bg-[#B91C1C] text-white'
                                : 'bg-[#F1F3F0] text-[#3B4A44] hover:bg-[#FEE2E2] hover:text-[#B91C1C]'
                            }`}
                          >
                            <X className="h-3 w-3" />
                            <span>رفض</span>
                          </button>
                          {edit.status !== 'pending' && (
                            <button
                              type="button"
                              onClick={() => onUpdateEditStatus(edit.id, 'pending')}
                              title="إعادة التعديل إلى قيد المراجعة"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7] transition-colors"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>تراجع</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {/* Per-Paragraph AI Improvement / Footnote Standardization Panel */}
        {improvementState && !improvementState.loading && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`mt-3 rounded-lg border p-3.5 space-y-2.5 ${
              improvementState.actionKind === 'standardize_footnote'
                ? 'border-[#C5E2DA] bg-[#F5FAF8]'
                : 'border-[#DDD6FE] bg-[#FAF8FF]'
            }`}
          >
            {improvementState.error ? (
              <div className="flex items-center justify-between gap-2 text-xs text-[#991B1B]">
                <span>{improvementState.error}</span>
                <button
                  type="button"
                  onClick={() => onDismissImprovement(paragraph.id)}
                  className="text-[#5C6B65] hover:text-[#18231F]"
                >
                  إغلاق
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`font-semibold ${
                        improvementState.actionKind === 'standardize_footnote'
                          ? 'text-[#0F5C4D]'
                          : 'text-[#5B21B6]'
                      }`}
                    >
                      {improvementState.actionKind === 'standardize_footnote'
                        ? 'مقترح توحيد الهامش وفق دليل العمل'
                        : 'اقتراح تحسين صياغة الفقرة (مع صيانة الآيات والأحاديث)'}
                    </span>
                    {improvementState.fromCache && (
                      <span className="text-[10px] font-medium text-[#5C6B65]">
                        · من الذاكرة المحلية
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onDismissImprovement(paragraph.id)}
                    className="text-[#5C6B65] hover:text-[#18231F]"
                  >
                    إغلاق
                  </button>
                </div>

                {improvementState.summary && (
                  <p className="text-xs text-[#4C5C56] leading-relaxed">
                    {improvementState.summary}
                  </p>
                )}

                {improvementState.grammarNotes &&
                  improvementState.grammarNotes.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-[#5B21B6]">
                        ملاحظات النحو والصرف والأفعال ({improvementState.grammarNotes.length}):
                      </div>
                      <div className="space-y-1">
                        {improvementState.grammarNotes.map((note, nIdx) => (
                          <div
                            key={nIdx}
                            className="rounded-md bg-[#FFFFFF] border border-[#E5E0FA] px-2.5 py-1.5 text-xs space-y-0.5"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-[#5B21B6]">
                                {note.ruleName}:
                              </span>
                              <span className="font-arabic-book text-sm text-[#B91C1C] line-through">
                                {note.original}
                              </span>
                              <span className="text-[#9AA5A0]">←</span>
                              <span className="font-arabic-book text-sm font-bold text-[#15803D]">
                                {note.suggested}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#4C5C56] leading-relaxed">
                              {note.reason}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {improvementState.improvedText && improvementDiffParts && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-[#5C6B65]">
                      معاينة الفروق قبل الاعتماد:
                    </div>
                    <div className="rounded-md bg-[#FFFFFF] border border-[#E5E0FA] p-3 font-arabic-book text-lg leading-loose text-[#18231F]">
                      {improvementDiffParts.map((part, pIdx) => {
                        if (part.removed) {
                          return (
                            <del
                              key={pIdx}
                              className="bg-[#FEE2E2]/80 text-[#B91C1C] line-through px-0.5 rounded-xs mx-0.5"
                            >
                              {part.value}
                            </del>
                          );
                        }
                        if (part.added) {
                          return (
                            <ins
                              key={pIdx}
                              className="bg-[#DCFCE7]/85 text-[#14532D] px-0.5 rounded-xs mx-0.5 no-underline font-semibold"
                            >
                              {part.value}
                            </ins>
                          );
                        }
                        return <React.Fragment key={pIdx}>{part.value}</React.Fragment>;
                      })}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onApplyImprovement(paragraph.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-white transition-colors ${
                      improvementState.actionKind === 'standardize_footnote'
                        ? 'bg-[#0F5C4D] hover:bg-[#0B493D]'
                        : 'bg-[#6D28D9] hover:bg-[#5B21B6]'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>
                      {improvementState.actionKind === 'standardize_footnote'
                        ? 'اعتماد الهامش الموحّد'
                        : 'اعتماد الصياغة المحسّنة'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismissImprovement(paragraph.id)}
                    className="px-3 py-1.5 rounded-md text-xs font-medium text-[#5C6B65] hover:text-[#18231F]"
                  >
                    إبقاء النص الحالي
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

const INITIAL_BODY_WINDOW = 80;
const BODY_WINDOW_STEP = 80;
const INITIAL_FOOTNOTE_WINDOW = 60;
const FOOTNOTE_WINDOW_STEP = 60;

export default React.memo(function WordPageSimulator({
  document,
  edits,
  paragraphImprovements,
  auditingGrammarParagraphId,
  onUpdateEditStatus,
  onManualEditParagraph,
  onImproveParagraph,
  onAuditParagraphGrammar,
  onStandardizeFootnote,
  onApplyParagraphImprovement,
  onDismissParagraphImprovement,
}: WordPageSimulatorProps) {
  const { state: wb, dispatch } = useWorkbench();
  const { selectedParagraphId, wordPreviewMode: previewMode, bookmarkedIds } = wb;

  const bookmarkedSet = useMemo(() => new Set(bookmarkedIds), [bookmarkedIds]);

  const handleSelectParagraph = React.useCallback(
    (paragraphId: string) => {
      dispatch({ type: 'TOGGLE_PARAGRAPH_SELECTION', paragraphId });
    },
    [dispatch]
  );

  const handleToggleBookmark = React.useCallback(
    (paragraphId: string) => {
      dispatch({ type: 'TOGGLE_BOOKMARK', paragraphId });
    },
    [dispatch]
  );

  const paragraphNodesRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bodySentinelRef = useRef<HTMLDivElement>(null);
  const footnoteSentinelRef = useRef<HTMLDivElement>(null);

  const docWindowKey = `${document.fileName}:${document.paragraphs.length}`;
  const [bodyWindowState, setBodyWindowState] = useState<{
    key: string;
    limit: number;
  }>({ key: docWindowKey, limit: INITIAL_BODY_WINDOW });
  const [fnWindowState, setFnWindowState] = useState<{
    key: string;
    limit: number;
  }>({ key: docWindowKey, limit: INITIAL_FOOTNOTE_WINDOW });

  const registerNodeRef = React.useCallback(
    (paragraphId: string, node: HTMLDivElement | null) => {
      if (node) {
        paragraphNodesRef.current.set(paragraphId, node);
      } else {
        paragraphNodesRef.current.delete(paragraphId);
      }
    },
    []
  );

  const editsByParagraph = useMemo(() => {
    const map = new Map<string, EditorialEdit[]>();
    for (const edit of edits) {
      const list = map.get(edit.paragraphId);
      if (list) list.push(edit);
      else map.set(edit.paragraphId, [edit]);
    }
    return map;
  }, [edits]);

  const bodyParagraphs = useMemo(
    () =>
      document.paragraphs.filter(
        (p) => p.sourcePart === 'document' || p.sourcePart === 'headers_footers'
      ),
    [document.paragraphs]
  );

  const footnoteParagraphs = useMemo(
    () =>
      document.paragraphs.filter(
        (p) => p.sourcePart === 'footnotes' || p.sourcePart === 'endnotes'
      ),
    [document.paragraphs]
  );

  const selectedBodyIndex = useMemo(() => {
    if (!selectedParagraphId) return -1;
    return bodyParagraphs.findIndex((p) => p.id === selectedParagraphId);
  }, [bodyParagraphs, selectedParagraphId]);

  const selectedFootnoteIndex = useMemo(() => {
    if (!selectedParagraphId) return -1;
    return footnoteParagraphs.findIndex((p) => p.id === selectedParagraphId);
  }, [footnoteParagraphs, selectedParagraphId]);

  const baseBodyLimit =
    bodyWindowState.key === docWindowKey
      ? bodyWindowState.limit
      : INITIAL_BODY_WINDOW;
  const effectiveBodyLimit = Math.max(
    baseBodyLimit,
    selectedBodyIndex >= 0 ? selectedBodyIndex + 12 : 0
  );

  const baseFnLimit =
    fnWindowState.key === docWindowKey
      ? fnWindowState.limit
      : INITIAL_FOOTNOTE_WINDOW;
  const effectiveFnLimit = Math.max(
    baseFnLimit,
    selectedFootnoteIndex >= 0 ? selectedFootnoteIndex + 12 : 0
  );

  const visibleBodyParagraphs = useMemo(
    () => bodyParagraphs.slice(0, effectiveBodyLimit),
    [bodyParagraphs, effectiveBodyLimit]
  );

  const visibleFootnoteParagraphs = useMemo(
    () => footnoteParagraphs.slice(0, effectiveFnLimit),
    [footnoteParagraphs, effectiveFnLimit]
  );

  const hasMoreBody = visibleBodyParagraphs.length < bodyParagraphs.length;
  const hasMoreFootnotes =
    visibleFootnoteParagraphs.length < footnoteParagraphs.length;

  // Progressively expand body/footnote render window when scrolling near bottom
  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    if (!hasMoreBody && !hasMoreFootnotes) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          if (entry.target === bodySentinelRef.current && hasMoreBody) {
            setBodyWindowState((prev) => ({
              key: docWindowKey,
              limit:
                (prev.key === docWindowKey ? prev.limit : INITIAL_BODY_WINDOW) +
                BODY_WINDOW_STEP,
            }));
          } else if (
            entry.target === footnoteSentinelRef.current &&
            hasMoreFootnotes
          ) {
            setFnWindowState((prev) => ({
              key: docWindowKey,
              limit:
                (prev.key === docWindowKey
                  ? prev.limit
                  : INITIAL_FOOTNOTE_WINDOW) + FOOTNOTE_WINDOW_STEP,
            }));
          }
        }
      },
      { root, rootMargin: '280px 0px' }
    );

    if (bodySentinelRef.current && hasMoreBody) {
      observer.observe(bodySentinelRef.current);
    }
    if (footnoteSentinelRef.current && hasMoreFootnotes) {
      observer.observe(footnoteSentinelRef.current);
    }

    return () => observer.disconnect();
  }, [docWindowKey, hasMoreBody, hasMoreFootnotes]);

  // Smoothly scroll the selected paragraph into view inside the Word canvas
  useEffect(() => {
    if (!selectedParagraphId) return;
    const node = paragraphNodesRef.current.get(selectedParagraphId);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedParagraphId, effectiveBodyLimit, effectiveFnLimit]);

  const [highlightQuranEnabled, setHighlightQuranEnabled] = useState(true);

  const modifiedCount = useMemo(
    () => document.paragraphs.filter((p) => p.rawText !== p.editedText).length,
    [document.paragraphs]
  );

  const quranFinderStats = useMemo(() => {
    const paragraphIdSet = new Set<string>();
    let totalVerses = 0;
    let unmarkedCount = 0;

    for (const edit of edits) {
      if (!edit.id.startsWith('tanzil-')) continue;
      paragraphIdSet.add(edit.paragraphId);
      totalVerses++;
      if (edit.id.startsWith('tanzil-detect-') && edit.status !== 'accepted') {
        unmarkedCount++;
      }
    }

    for (const p of document.paragraphs) {
      if (!paragraphIdSet.has(p.id) && p.editedText.includes('﴿')) {
        paragraphIdSet.add(p.id);
        const matches = p.editedText.match(/﴿[^﴾]+﴾/g);
        if (matches) totalVerses += matches.length;
      }
    }

    const orderedParagraphIds = document.paragraphs
      .filter((p) => paragraphIdSet.has(p.id))
      .map((p) => p.id);

    return {
      totalVerses,
      unmarkedCount,
      orderedParagraphIds,
    };
  }, [edits, document.paragraphs]);

  const handleJumpToNextQuranVerse = () => {
    const ids = quranFinderStats.orderedParagraphIds;
    if (ids.length === 0) return;
    const currentIdx = selectedParagraphId ? ids.indexOf(selectedParagraphId) : -1;
    const nextId = ids[(currentIdx + 1) % ids.length];
    dispatch({ type: 'SELECT_PARAGRAPH', paragraphId: nextId });
  };

  return (
    <section className="bg-[#ECEFE9] border border-[#D8DFD5] rounded-xl overflow-hidden flex flex-col min-w-0">
      {/* Word-Like Top Document Ribbon */}
      <div className="px-4 py-2.5 bg-[#FFFFFF] border-b border-[#E1E5DF] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs text-[#3B4A44] min-w-0">
          <FileText className="h-4 w-4 text-[#0F5C4D] shrink-0" />
          <span className="font-semibold text-[#18231F] truncate">
            محاكاة صفحة Microsoft Word المباشرة
          </span>
          <span className="text-[#9AA5A0] hidden sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="text-[#5C6B65] hidden sm:inline tabular-nums">
            {modifiedCount} فقرة معدّلة
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {quranFinderStats.totalVerses > 0 && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => setHighlightQuranEnabled((v) => !v)}
                title="تفعيل أو إيقاف التظليل الأصفر للآيات القرآنية المكتشفة داخل النص"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap tabular-nums ${
                  highlightQuranEnabled
                    ? 'bg-[#FEF9C3] border-[#EAB308] text-[#854D0E]'
                    : 'bg-[#FFFFFF] border-[#D4DCD1] text-[#5C6B65] hover:border-[#EAB308] hover:text-[#854D0E]'
                }`}
              >
                <Highlighter className="h-3.5 w-3.5 shrink-0" />
                <span>
                  كاشف الآيات ({quranFinderStats.totalVerses}
                  {quranFinderStats.unmarkedCount > 0
                    ? ` · ${quranFinderStats.unmarkedCount} بدون ﴿ ﴾`
                    : ''}
                  )
                </span>
              </button>

              {quranFinderStats.orderedParagraphIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleJumpToNextQuranVerse}
                  title="الانتقال إلى الفقرة التالية التي تحتوي على آية قرآنية"
                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-[11px] font-medium bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] hover:bg-[#FEF3C7] transition-colors whitespace-nowrap"
                >
                  <span>الآية التالية</span>
                  <ChevronDown className="h-3 w-3 shrink-0" />
                </button>
              )}
            </div>
          )}

          <Eye className="h-3.5 w-3.5 text-[#5C6B65] hidden sm:block" />
          <div className="inline-flex items-center p-0.5 bg-[#F1F3F0] rounded-lg border border-[#E1E5DF]">
            {(
              [
                { id: 'track_changes', label: 'تعقّب التغييرات' },
                { id: 'final', label: 'النص النهائي' },
                { id: 'original', label: 'النص الأصلي' },
              ] as Array<{ id: WordPreviewMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => dispatch({ type: 'SET_PREVIEW_MODE', mode: opt.id })}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  previewMode === opt.id
                    ? 'bg-[#FFFFFF] text-[#0F5C4D] shadow-xs'
                    : 'text-[#5C6B65] hover:text-[#18231F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Simulated A4 Paper Desk Canvas */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto max-h-[76vh] p-3 sm:p-6 lg:p-8"
      >
        <article
          aria-label="محاكاة صفحة Word"
          className="mx-auto max-w-[820px] min-h-[760px] bg-[#FFFFFF] border border-[#D4DCD1] shadow-[0_2px_12px_rgba(24,35,31,0.06)] rounded-sm px-6 sm:px-12 lg:px-16 py-8 sm:py-12 flex flex-col justify-between"
        >
          {/* Running Word Page Header */}
          <div className="space-y-4">
            <div className="pb-3 mb-4 border-b border-[#ECEFE9] flex items-center justify-between gap-3 text-[11px] text-[#7C8B84]">
              <span className="truncate">{document.fileName}</span>
              <span className="tabular-nums shrink-0">
                {previewMode === 'track_changes'
                  ? 'عرض المراجعة الحية (Track Changes)'
                  : previewMode === 'final'
                    ? 'معاينة النسخة النهائية'
                    : 'معاينة النص الخام الأصلي'}
              </span>
            </div>

            {/* Body Paragraphs (Windowed for 500+ page manuscripts) */}
            <div className="space-y-3">
              {visibleBodyParagraphs.map((p, idx) => (
                <WordParagraphBlock
                  key={p.id}
                  paragraph={p}
                  displayIndex={idx + 1}
                  paragraphEdits={editsByParagraph.get(p.id) ?? EMPTY_EDITS}
                  previewMode={previewMode}
                  highlightQuranEnabled={highlightQuranEnabled}
                  isSelected={selectedParagraphId === p.id}
                  isBookmarked={bookmarkedSet.has(p.id)}
                  improvementState={paragraphImprovements[p.id]}
                  isAuditingGrammar={auditingGrammarParagraphId === p.id}
                  onSelect={handleSelectParagraph}
                  onToggleBookmark={handleToggleBookmark}
                  onUpdateEditStatus={onUpdateEditStatus}
                  onManualEdit={onManualEditParagraph}
                  onImproveParagraph={onImproveParagraph}
                  onAuditParagraphGrammar={onAuditParagraphGrammar}
                  onStandardizeFootnote={onStandardizeFootnote}
                  onApplyImprovement={onApplyParagraphImprovement}
                  onDismissImprovement={onDismissParagraphImprovement}
                  registerNodeRef={registerNodeRef}
                />
              ))}

              {hasMoreBody && (
                <div
                  ref={bodySentinelRef}
                  className="pt-3 flex items-center justify-center"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setBodyWindowState({
                        key: docWindowKey,
                        limit: effectiveBodyLimit + BODY_WINDOW_STEP,
                      })
                    }
                    className="px-4 py-1.5 rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] hover:border-[#0F5C4D] hover:text-[#0F5C4D] text-xs font-medium text-[#3B4A44] transition-colors tabular-nums"
                  >
                    عرض المزيد من فقرات المتن ({visibleBodyParagraphs.length} من{' '}
                    {bodyParagraphs.length})
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Authentic Word Footnotes Footer Area */}
          {footnoteParagraphs.length > 0 && (
            <div className="mt-12 pt-5">
              <div className="w-44 h-px bg-[#18231F]/45 mb-3" />
              <div className="text-[11px] font-medium text-[#7C8B84] mb-2">
                الهوامش والمصادر ({footnoteParagraphs.length})
              </div>
              <div className="space-y-2">
                {visibleFootnoteParagraphs.map((fn, idx) => (
                  <WordParagraphBlock
                    key={fn.id}
                    paragraph={fn}
                    displayIndex={idx + 1}
                    paragraphEdits={editsByParagraph.get(fn.id) ?? EMPTY_EDITS}
                    previewMode={previewMode}
                    highlightQuranEnabled={highlightQuranEnabled}
                    isSelected={selectedParagraphId === fn.id}
                    isBookmarked={bookmarkedSet.has(fn.id)}
                    improvementState={paragraphImprovements[fn.id]}
                    isAuditingGrammar={auditingGrammarParagraphId === fn.id}
                    onSelect={handleSelectParagraph}
                    onToggleBookmark={handleToggleBookmark}
                    onUpdateEditStatus={onUpdateEditStatus}
                    onManualEdit={onManualEditParagraph}
                    onImproveParagraph={onImproveParagraph}
                    onAuditParagraphGrammar={onAuditParagraphGrammar}
                    onStandardizeFootnote={onStandardizeFootnote}
                    onApplyImprovement={onApplyParagraphImprovement}
                    onDismissImprovement={onDismissParagraphImprovement}
                    registerNodeRef={registerNodeRef}
                  />
                ))}

                {hasMoreFootnotes && (
                  <div
                    ref={footnoteSentinelRef}
                    className="pt-2 flex items-center justify-center"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setFnWindowState({
                          key: docWindowKey,
                          limit: effectiveFnLimit + FOOTNOTE_WINDOW_STEP,
                        })
                      }
                      className="px-3.5 py-1.5 rounded-lg border border-[#D4DCD1] bg-[#F8F9F7] hover:border-[#0F5C4D] hover:text-[#0F5C4D] text-xs font-medium text-[#3B4A44] transition-colors tabular-nums"
                    >
                      عرض المزيد من الهوامش ({visibleFootnoteParagraphs.length} من{' '}
                      {footnoteParagraphs.length})
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Simulated Page Footer */}
          <div className="mt-10 pt-3 border-t border-[#ECEFE9] flex items-center justify-between text-[11px] text-[#7C8B84] tabular-nums">
            <span>مدقّق · محاكاة حية لصفحة Word</span>
            <span>
              نحو {document.estimatedPages} صفحة · {document.wordCount.toLocaleString('ar-EG')} كلمة
            </span>
          </div>
        </article>
      </div>
    </section>
  );
});
