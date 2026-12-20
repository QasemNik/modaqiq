/**
 * Pure Arabic word-boundary matching, embedded-«إلّا» safety guards,
 * and targeted single-occurrence patch application helpers.
 */

export const ARABIC_WORD_CHAR_CLASS =
  '\\u0621-\\u065F\\u0670-\\u06D3\\u06FA-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF';
export const ARABIC_WORD_CHAR_RE = new RegExp(`[${ARABIC_WORD_CHAR_CLASS}]`);

// Detects corrupted Arabic words where «إلّا» is glued inside another word
// (e.g., باإلّاستضافة، اإلّاسئلة، اإلّانبياء), while allowing standalone «إلّا»
// and valid single-letter conjunction prefixes «وإلّا» / «فإلّا».
export const EMBEDDED_ILLA_CORRUPTION_RE = new RegExp(
  `(?:(?<=[${ARABIC_WORD_CHAR_CLASS}])(?<!(?<![${ARABIC_WORD_CHAR_CLASS}])[وف])إلّا|إلّا(?=[${ARABIC_WORD_CHAR_CLASS}]))`
);

export function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function hasCorruptedEmbeddedIlla(text: string): boolean {
  return EMBEDDED_ILLA_CORRUPTION_RE.test(text);
}

export interface ReplacementTarget {
  startOffset?: number;
  endOffset?: number;
  contextBefore?: string;
  contextAfter?: string;
}

export interface EditorialPatch extends ReplacementTarget {
  paragraphId: string;
  original: string;
  suggested: string;
  documentVersion?: number;
}

function hasTargetMetadata(target?: ReplacementTarget): boolean {
  if (!target) return false;
  return (
    target.startOffset !== undefined ||
    target.endOffset !== undefined ||
    (typeof target.contextBefore === 'string' && target.contextBefore.length > 0) ||
    (typeof target.contextAfter === 'string' && target.contextAfter.length > 0)
  );
}

function matchesArabicBoundaryAt(
  text: string,
  index: number,
  original: string,
  startsWithArabic: boolean,
  endsWithArabic: boolean
): boolean {
  if (startsWithArabic && index > 0 && ARABIC_WORD_CHAR_RE.test(text[index - 1])) {
    return false;
  }
  const endIndex = index + original.length;
  if (
    endsWithArabic &&
    endIndex < text.length &&
    ARABIC_WORD_CHAR_RE.test(text[endIndex])
  ) {
    return false;
  }
  return true;
}

/**
 * Locates `original` inside `text` respecting Arabic word boundaries.
 * Returns exact UTF-16 offsets and surrounding context ONLY when there is a single
 * unambiguous occurrence; otherwise returns `undefined`.
 */
export function locateUniqueEditTarget(
  text: string,
  original: string,
  contextRadius = 24
): ReplacementTarget | undefined {
  if (!text || !original) return undefined;

  const startsWithArabic = ARABIC_WORD_CHAR_RE.test(original[0]);
  const endsWithArabic = ARABIC_WORD_CHAR_RE.test(
    original[original.length - 1]
  );

  let foundIdx = -1;
  let searchFrom = 0;
  while (searchFrom <= text.length - original.length) {
    const idx = text.indexOf(original, searchFrom);
    if (idx === -1) break;
    if (
      matchesArabicBoundaryAt(
        text,
        idx,
        original,
        startsWithArabic,
        endsWithArabic
      )
    ) {
      if (foundIdx !== -1) {
        // More than one boundary-valid match: ambiguous, do not guess offsets
        return undefined;
      }
      foundIdx = idx;
    }
    searchFrom = idx + 1;
  }

  if (foundIdx === -1) return undefined;

  const endOffset = foundIdx + original.length;
  return {
    startOffset: foundIdx,
    endOffset,
    contextBefore: text.slice(Math.max(0, foundIdx - contextRadius), foundIdx),
    contextAfter: text.slice(
      endOffset,
      Math.min(text.length, endOffset + contextRadius)
    ),
  };
}

/**
 * Safely applies a targeted single-occurrence patch with offset/context verification.
 * Returns `applied: false` without mutating text if offsets or context are stale or ambiguous.
 */
export function applyEditorialPatchSafely(
  text: string,
  patch: EditorialPatch
): { applied: boolean; text: string; reason?: string } {
  if (!patch.original || patch.original === patch.suggested) {
    return { applied: false, text, reason: 'noop_patch' };
  }

  const startsWithArabic = ARABIC_WORD_CHAR_RE.test(patch.original[0]);
  const endsWithArabic = ARABIC_WORD_CHAR_RE.test(
    patch.original[patch.original.length - 1]
  );

  // 1) Strict offset validation when both bounds are provided
  if (patch.startOffset !== undefined || patch.endOffset !== undefined) {
    const start = patch.startOffset;
    const end = patch.endOffset;
    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end < start ||
      end > text.length
    ) {
      return { applied: false, text, reason: 'invalid_offsets' };
    }
    if (text.slice(start, end) !== patch.original) {
      return { applied: false, text, reason: 'offset_text_mismatch' };
    }
    if (
      patch.contextBefore &&
      !text.slice(0, start).endsWith(patch.contextBefore)
    ) {
      return { applied: false, text, reason: 'context_before_mismatch' };
    }
    if (
      patch.contextAfter &&
      !text.slice(end).startsWith(patch.contextAfter)
    ) {
      return { applied: false, text, reason: 'context_after_mismatch' };
    }

    const candidate = text.slice(0, start) + patch.suggested + text.slice(end);
    if (!hasCorruptedEmbeddedIlla(text) && hasCorruptedEmbeddedIlla(candidate)) {
      return { applied: false, text, reason: 'embedded_illa_guard' };
    }
    return { applied: true, text: candidate };
  }

  // 2) Context-disambiguated single-occurrence lookup when contextBefore/After are supplied
  if (patch.contextBefore || patch.contextAfter) {
    const matches: number[] = [];
    let searchFrom = 0;
    while (searchFrom <= text.length - patch.original.length) {
      const idx = text.indexOf(patch.original, searchFrom);
      if (idx === -1) break;
      const beforeOk =
        !patch.contextBefore ||
        text.slice(0, idx).endsWith(patch.contextBefore);
      const afterOk =
        !patch.contextAfter ||
        text.slice(idx + patch.original.length).startsWith(patch.contextAfter);
      const boundaryOk = matchesArabicBoundaryAt(
        text,
        idx,
        patch.original,
        startsWithArabic,
        endsWithArabic
      );
      if (beforeOk && afterOk && boundaryOk) {
        matches.push(idx);
      }
      searchFrom = idx + 1;
    }

    if (matches.length === 0) {
      return { applied: false, text, reason: 'context_not_found' };
    }
    if (matches.length > 1) {
      return { applied: false, text, reason: 'ambiguous_context' };
    }

    const matchIdx = matches[0];
    const candidate =
      text.slice(0, matchIdx) +
      patch.suggested +
      text.slice(matchIdx + patch.original.length);
    if (!hasCorruptedEmbeddedIlla(text) && hasCorruptedEmbeddedIlla(candidate)) {
      return { applied: false, text, reason: 'embedded_illa_guard' };
    }
    return { applied: true, text: candidate };
  }

  const next = replaceRespectingArabicWordBoundaries(
    text,
    patch.original,
    patch.suggested
  );
  if (next === text) {
    return { applied: false, text, reason: 'no_boundary_match' };
  }
  return { applied: true, text: next };
}

/**
 * Replaces `original` with `suggested` while respecting Arabic Unicode word boundaries
 * whenever `original` starts or ends with an Arabic letter, preventing short particles
 * like «لا» or «الا» from mutating the inside of words like «الأسئلة» or «بالاستضافة».
 *
 * When `target` provides `startOffset`/`endOffset` or `contextBefore`/`contextAfter`,
 * ONLY that verified single occurrence is replaced (never mutating other duplicates).
 */
export function replaceRespectingArabicWordBoundaries(
  text: string,
  original: string,
  suggested: string,
  target?: ReplacementTarget
): string {
  if (!original || original === suggested || !text.includes(original)) {
    return text;
  }

  if (hasTargetMetadata(target)) {
    const patchResult = applyEditorialPatchSafely(text, {
      paragraphId: '',
      original,
      suggested,
      ...target,
    });
    return patchResult.applied ? patchResult.text : text;
  }

  const startsWithArabic = ARABIC_WORD_CHAR_RE.test(original[0]);
  const endsWithArabic = ARABIC_WORD_CHAR_RE.test(
    original[original.length - 1]
  );

  let candidate: string;
  if (startsWithArabic || endsWithArabic) {
    const escaped = escapeRegExp(original);
    const prefix = startsWithArabic ? `(?<![${ARABIC_WORD_CHAR_CLASS}])` : '';
    const suffix = endsWithArabic ? `(?![${ARABIC_WORD_CHAR_CLASS}])` : '';
    const boundaryRe = new RegExp(`${prefix}${escaped}${suffix}`, 'g');
    candidate = text.replace(boundaryRe, () => suggested);
  } else {
    candidate = text.split(original).join(suggested);
  }

  // Final linguistic safety guard: never allow a replacement to inject «إلّا» inside a word
  if (
    !hasCorruptedEmbeddedIlla(text) &&
    hasCorruptedEmbeddedIlla(candidate)
  ) {
    return text;
  }

  return candidate;
}
