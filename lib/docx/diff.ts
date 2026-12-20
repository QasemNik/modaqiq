import { diffArrays } from 'diff';
import { ArabicDiffPart } from './constants';

export type { ArabicDiffPart };

/**
 * Tokenizes Arabic text keeping base letters + harakat/diacritics together as atomic words,
 * while separating Arabic punctuation (، ؛ ؟ ﴿ ﴾ « ») and whitespace cleanly so Track Changes
 * never fragments vocalized Arabic words into character-level diffs.
 */
export function tokenizeArabicForDiff(text: string): string[] {
  if (!text) return [];
  const tokenRe =
    /[\u0621-\u065F\u0660-\u0669\u0670-\u06D3\u06D5-\u06ED\u06F0-\u06F9]+|[A-Za-z0-9]+|\s+|./gu;
  return text.match(tokenRe) ?? [];
}

export function diffArabicTokens(oldStr: string, newStr: string): ArabicDiffPart[] {
  const rawParts = diffArrays(
    tokenizeArabicForDiff(oldStr),
    tokenizeArabicForDiff(newStr)
  );
  const merged: ArabicDiffPart[] = [];
  for (const part of rawParts) {
    const value = part.value.join('');
    if (!value) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Boolean(prev.added) === Boolean(part.added) &&
      Boolean(prev.removed) === Boolean(part.removed)
    ) {
      prev.value += value;
    } else {
      merged.push({
        value,
        ...(part.added ? { added: true } : {}),
        ...(part.removed ? { removed: true } : {}),
      });
    }
  }
  // Clean up whitespace-split replacements like [removed 'عَلَيْهِ', added '(ع)', unchanged ' ', removed 'السَّلَامُ ']
  // into a single cohesive Track Changes redline: [removed 'عَلَيْهِ السَّلَامُ', added '(ع)', unchanged ' ']
  const normalized: ArabicDiffPart[] = [];
  for (let i = 0; i < merged.length; i++) {
    const a = merged[i];
    const b = merged[i + 1];
    const c = merged[i + 2];
    const d = merged[i + 3];
    if (
      a?.removed &&
      b?.added &&
      c &&
      !c.added &&
      !c.removed &&
      /^\s+$/.test(c.value) &&
      d?.removed &&
      d.value.endsWith(c.value)
    ) {
      normalized.push({
        removed: true,
        value: a.value + c.value + d.value.slice(0, -c.value.length),
      });
      normalized.push(b);
      normalized.push(c);
      i += 3;
      continue;
    }
    if (
      a?.removed &&
      b &&
      !b.added &&
      !b.removed &&
      /^\s+$/.test(b.value) &&
      c?.removed &&
      d?.added &&
      c.value.endsWith(b.value)
    ) {
      normalized.push({
        removed: true,
        value: a.value + b.value + c.value.slice(0, -b.value.length),
      });
      normalized.push(d);
      normalized.push(b);
      i += 3;
      continue;
    }
    normalized.push(a);
  }
  return normalized;
}
