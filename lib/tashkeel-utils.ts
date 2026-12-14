/**
 * Pure utilities for Arabic Diacritization («التشكيل»):
 * 1. Resilient protection/restoration for Quranic quotes ﴿...﴾ and Ma'soom quotes «...»
 *    (tolerates minor model whitespace, underscore, diacritic, or Arabic-Indic digit drift).
 * 2. Smart paragraph/sentence-aware chunking for long texts (> 4,500 chars) so users
 *    can diacritize full chapters without hitting single-request size limits.
 */

export const TASHKEEL_CHUNK_TARGET_CHARS = 4_500;
export const TASHKEEL_API_MAX_CHARS = 12_000;
export const TASHKEEL_CLIENT_MAX_CHARS = 120_000;

export interface MaskedTashkeelResult {
  maskedText: string;
  protectedQuranCount: number;
  protectedMasoomCount: number;
  protectedCount: number;
  restore: (output: string) => {
    text: string;
    restoredCount: number;
    unrestoredCount: number;
  };
}

interface ProtectedSpan {
  kind: 'QURAN' | 'MASOOM';
  index: number;
  original: string;
  token: string;
}

const ARABIC_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const PERSIAN_INDIC_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

function buildDigitPattern(num: number): string {
  return String(num)
    .split('')
    .map((ch) => {
      const d = Number(ch);
      if (Number.isNaN(d)) return ch;
      return `[${ch}${ARABIC_INDIC_DIGITS[d]}${PERSIAN_INDIC_DIGITS[d]}]`;
    })
    .join('[\\u064B-\\u065F\\u0670\\s]*');
}

function buildFlexibleTokenRegex(kind: 'QURAN' | 'MASOOM', index: number): RegExp {
  const letters = kind
    .split('')
    .map((ch) => `${ch}[\\u064B-\\u065F\\u0670]*`)
    .join('\\s*');
  const digits = buildDigitPattern(index);
  return new RegExp(
    `[_\\-]{1,3}\\s*${letters}\\s*[_\\-\\s]*${digits}\\s*[_\\-]{1,3}`,
    'gi'
  );
}

export function maskProtectedQuotesForTashkeel(
  text: string,
  options: {
    protectQuranQuotes?: boolean;
    protectMasoomQuotes?: boolean;
  } = {}
): MaskedTashkeelResult {
  const protectQuran = options.protectQuranQuotes !== false;
  const protectMasoom = Boolean(options.protectMasoomQuotes);

  const spans: ProtectedSpan[] = [];
  let protectedQuranCount = 0;
  let protectedMasoomCount = 0;

  let maskedText = text;

  if (protectQuran) {
    maskedText = maskedText.replace(/﴿[^﴾]*﴾/g, (match) => {
      const index = protectedQuranCount++;
      const token = `__QURAN_${index}__`;
      spans.push({ kind: 'QURAN', index, original: match, token });
      return token;
    });
  }

  if (protectMasoom) {
    maskedText = maskedText.replace(/«[^»]*»/g, (match) => {
      const index = protectedMasoomCount++;
      const token = `__MASOOM_${index}__`;
      spans.push({ kind: 'MASOOM', index, original: match, token });
      return token;
    });
  }

  const restore = (output: string) => {
    let result = output;
    let restoredCount = 0;
    let unrestoredCount = 0;

    // Restore in reverse order so nested spans (e.g., Quran inside Ma'soom) unwrap cleanly.
    for (let i = spans.length - 1; i >= 0; i--) {
      const span = spans[i];
      if (result.includes(span.token)) {
        result = result.split(span.token).join(span.original);
        restoredCount++;
        continue;
      }

      const tolerantRe = buildFlexibleTokenRegex(span.kind, span.index);
      if (tolerantRe.test(result)) {
        tolerantRe.lastIndex = 0;
        result = result.replace(tolerantRe, () => span.original);
        restoredCount++;
      } else {
        unrestoredCount++;
      }
    }

    return {
      text: result,
      restoredCount,
      unrestoredCount,
    };
  };

  return {
    maskedText,
    protectedQuranCount,
    protectedMasoomCount,
    protectedCount: spans.length,
    restore,
  };
}

/**
 * Splits a long Arabic text into chunks of at most `maxChars`,
 * preferring paragraph breaks (\n\n), then line breaks (\n), then sentence punctuation,
 * and finally whitespace so no word or protected quote is split mid-token when avoidable.
 */
export function splitTextIntoTashkeelChunks(
  text: string,
  maxChars = TASHKEEL_CHUNK_TARGET_CHARS
): string[] {
  const safeMax = Math.max(500, Math.min(maxChars, TASHKEEL_API_MAX_CHARS));
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= safeMax) return [trimmed];

  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < trimmed.length) {
    const remaining = trimmed.length - cursor;
    if (remaining <= safeMax) {
      const tail = trimmed.slice(cursor).trim();
      if (tail) chunks.push(tail);
      break;
    }

    const windowEnd = cursor + safeMax;
    const windowSlice = trimmed.slice(cursor, windowEnd);

    // Avoid splitting inside an unclosed ﴿...﴾ or «...» span if possible.
    let splitOffset = -1;

    const minSplit = Math.floor(safeMax * 0.45);
    const paraBreak = windowSlice.lastIndexOf('\n\n');
    if (paraBreak >= minSplit) {
      splitOffset = paraBreak + 2;
    }

    if (splitOffset < 0) {
      const lineBreak = windowSlice.lastIndexOf('\n');
      if (lineBreak >= minSplit) {
        splitOffset = lineBreak + 1;
      }
    }

    if (splitOffset < 0) {
      for (let i = windowSlice.length - 1; i >= minSplit; i--) {
        const ch = windowSlice[i];
        if (ch === '.' || ch === '؟' || ch === '!' || ch === '؛' || ch === '﴾' || ch === '»') {
          splitOffset = i + 1;
          break;
        }
      }
    }

    if (splitOffset < 0) {
      const spaceIdx = windowSlice.lastIndexOf(' ');
      if (spaceIdx >= Math.floor(safeMax * 0.3)) {
        splitOffset = spaceIdx + 1;
      }
    }

    if (splitOffset <= 0) {
      splitOffset = safeMax;
    }

    // Safety guard: if we landed inside an open ﴿ or «, pull back before the opening delimiter.
    const candidate = trimmed.slice(cursor, cursor + splitOffset);
    const lastOpenQuran = candidate.lastIndexOf('﴿');
    const lastCloseQuran = candidate.lastIndexOf('﴾');
    if (lastOpenQuran > lastCloseQuran && lastOpenQuran > 120) {
      splitOffset = lastOpenQuran;
    } else {
      const lastOpenMasoom = candidate.lastIndexOf('«');
      const lastCloseMasoom = candidate.lastIndexOf('»');
      if (lastOpenMasoom > lastCloseMasoom && lastOpenMasoom > 120) {
        splitOffset = lastOpenMasoom;
      }
    }

    const piece = trimmed.slice(cursor, cursor + splitOffset).trim();
    if (piece) {
      chunks.push(piece);
    }
    cursor += splitOffset;
    while (cursor < trimmed.length && (trimmed[cursor] === ' ' || trimmed[cursor] === '\n' || trimmed[cursor] === '\r')) {
      cursor++;
    }
  }

  return chunks;
}
