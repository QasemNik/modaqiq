import {
  stripDiacriticsWithMap,
  validateRulePattern,
} from './rule-engine';
import { DocParagraph, DocSourcePart, EditorialEdit } from './types';

const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670\u0640]/g;
const ARABIC_LETTER_CHAR = /[\u0621-\u064A\u0671\u067E\u0686\u0698\u06A9\u06AF\u06CC\u064B-\u065F\u0670]/;

export type SmartFindScope = 'all' | 'document' | 'footnotes';

export interface SmartFindOptions {
  query: string;
  replacement: string;
  ignoreDiacritics: boolean;
  protectQuotes: boolean;
  useRegex: boolean;
  wholeWord: boolean;
  scope: SmartFindScope;
}

export interface SmartFindMatch {
  id: string;
  paragraphId: string;
  sourcePart: DocSourcePart;
  start: number;
  end: number;
  matchedText: string;
  replacementText: string;
  contextBefore: string;
  contextAfter: string;
}

export interface SmartFindResult {
  matches: SmartFindMatch[];
  protectedSkippedCount: number;
  error?: string;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function overlapsRange(
  start: number,
  end: number,
  ranges: Array<{ start: number; end: number }>
): boolean {
  for (const r of ranges) {
    if (start < r.end && end > r.start) return true;
  }
  return false;
}

function findProtectedQuoteRanges(
  text: string
): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  const re = /﴿[^﴾]*﴾|«[^»]*»/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    ranges.push({ start: m.index, end: m.index + m[0].length });
  }
  return ranges;
}

function isWholeWordBoundary(text: string, start: number, end: number): boolean {
  const before = start > 0 ? text[start - 1] : '';
  const after = end < text.length ? text[end] : '';
  if (before && ARABIC_LETTER_CHAR.test(before)) return false;
  if (after && ARABIC_LETTER_CHAR.test(after)) return false;
  return true;
}

/**
 * Safe, scholarly Arabic Smart Find & Replace preview engine:
 * - Optional diacritic-insensitive matching (with accurate mapping back to vocalized offsets)
 * - Automatic protection of Quranic verses ﴿...﴾ and Ma'soom/quoted speech «...»
 * - Optional ReDoS-validated Regular Expression support
 */
export function findSmartMatches(
  paragraphs: DocParagraph[],
  options: SmartFindOptions
): SmartFindResult {
  const rawQuery = options.query;
  if (!rawQuery || rawQuery.length === 0) {
    return { matches: [], protectedSkippedCount: 0 };
  }

  const effectiveQuery = options.ignoreDiacritics
    ? rawQuery.replace(ARABIC_DIACRITICS_REGEX, '')
    : rawQuery;

  if (!effectiveQuery) {
    return { matches: [], protectedSkippedCount: 0 };
  }

  let patternSource: string;
  if (options.useRegex) {
    const validationError = validateRulePattern(effectiveQuery, true, 'gu');
    if (validationError) {
      return {
        matches: [],
        protectedSkippedCount: 0,
        error: validationError,
      };
    }
    patternSource = effectiveQuery;
  } else {
    patternSource = escapeRegExp(effectiveQuery);
  }

  let regex: RegExp;
  try {
    regex = new RegExp(patternSource, 'gu');
  } catch {
    return {
      matches: [],
      protectedSkippedCount: 0,
      error: 'صيغة البحث (Regex) غير صالحة.',
    };
  }

  const matches: SmartFindMatch[] = [];
  let protectedSkippedCount = 0;
  const MAX_MATCHES = 1500;

  for (const para of paragraphs) {
    if (options.scope === 'document' && (para.sourcePart === 'footnotes' || para.sourcePart === 'endnotes')) continue;
    if (options.scope === 'footnotes' && para.sourcePart !== 'footnotes' && para.sourcePart !== 'endnotes') continue;
    const text = para.editedText;
    if (!text) continue;

    const protectedRanges = options.protectQuotes
      ? findProtectedQuoteRanges(text)
      : [];

    if (options.ignoreDiacritics) {
      const { stripped, origIndices } = stripDiacriticsWithMap(text);
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(stripped)) !== null) {
        if (m[0].length === 0) {
          regex.lastIndex++;
          continue;
        }
        const strippedStart = m.index;
        const strippedEnd = m.index + m[0].length;
        const origStart = origIndices[strippedStart];
        const lastBaseOrig = origIndices[strippedEnd - 1];
        if (origStart === undefined || lastBaseOrig === undefined) continue;

        // Extend original end across trailing diacritics attached to the final matched base letter
        let origEnd = lastBaseOrig + 1;
        while (origEnd < text.length && /[\u064B-\u065F\u0670]/.test(text[origEnd])) {
          origEnd++;
        }

        if (options.wholeWord && !isWholeWordBoundary(text, origStart, origEnd)) {
          continue;
        }

        if (overlapsRange(origStart, origEnd, protectedRanges)) {
          protectedSkippedCount++;
          continue;
        }

        const matchedText = text.slice(origStart, origEnd);
        const replacementText = options.useRegex
          ? m[0].replace(new RegExp(patternSource, 'u'), options.replacement)
          : options.replacement;

        matches.push({
          id: `sfr-${para.id}-${origStart}-${origEnd}`,
          paragraphId: para.id,
          sourcePart: para.sourcePart,
          start: origStart,
          end: origEnd,
          matchedText,
          replacementText,
          contextBefore: text.slice(Math.max(0, origStart - 28), origStart),
          contextAfter: text.slice(origEnd, Math.min(text.length, origEnd + 28)),
        });

        if (matches.length >= MAX_MATCHES) {
          return { matches, protectedSkippedCount };
        }
      }
    } else {
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(text)) !== null) {
        if (m[0].length === 0) {
          regex.lastIndex++;
          continue;
        }
        const origStart = m.index;
        const origEnd = m.index + m[0].length;

        if (options.wholeWord && !isWholeWordBoundary(text, origStart, origEnd)) {
          continue;
        }

        if (overlapsRange(origStart, origEnd, protectedRanges)) {
          protectedSkippedCount++;
          continue;
        }

        const matchedText = m[0];
        const replacementText = options.useRegex
          ? matchedText.replace(new RegExp(patternSource, 'u'), options.replacement)
          : options.replacement;

        matches.push({
          id: `sfr-${para.id}-${origStart}-${origEnd}`,
          paragraphId: para.id,
          sourcePart: para.sourcePart,
          start: origStart,
          end: origEnd,
          matchedText,
          replacementText,
          contextBefore: text.slice(Math.max(0, origStart - 28), origStart),
          contextAfter: text.slice(origEnd, Math.min(text.length, origEnd + 28)),
        });

        if (matches.length >= MAX_MATCHES) {
          return { matches, protectedSkippedCount };
        }
      }
    }
  }

  return { matches, protectedSkippedCount };
}

/**
 * Builds tracked, undoable EditorialEdit entries from confirmed Smart Find & Replace matches,
 * applying non-overlapping matches safely from right to left per paragraph.
 */
export function applySmartMatchesToParagraphs(
  paragraphs: DocParagraph[],
  selectedMatches: SmartFindMatch[],
  ruleLabel: string
): {
  updatedParagraphs: DocParagraph[];
  newEdits: EditorialEdit[];
  appliedCount: number;
} {
  const byParagraph = new Map<string, SmartFindMatch[]>();
  for (const m of selectedMatches) {
    const arr = byParagraph.get(m.paragraphId) ?? [];
    arr.push(m);
    byParagraph.set(m.paragraphId, arr);
  }

  const timestamp = Date.now();
  const newEdits: EditorialEdit[] = [];
  let appliedCount = 0;

  const updatedParagraphs = paragraphs.map((p) => {
    const pMatches = byParagraph.get(p.id);
    if (!pMatches || pMatches.length === 0) return p;

    // Sort descending by start offset so right-to-left splicing never shifts earlier indices
    const sorted = [...pMatches].sort((a, b) => b.start - a.start);
    let nextText = p.editedText;
    let lastStart = Number.POSITIVE_INFINITY;

    for (const m of sorted) {
      if (m.end > lastStart) continue; // skip overlapping
      if (nextText.slice(m.start, m.end) !== m.matchedText) continue;

      nextText = nextText.slice(0, m.start) + m.replacementText + nextText.slice(m.end);
      lastStart = m.start;
      appliedCount++;

      // Attach small surrounding context if match is very short to keep deterministic replay exact
      const snippetStart = Math.max(0, m.start - 10);
      const snippetEnd = Math.min(p.editedText.length, m.end + 10);
      const originalSnippet =
        m.matchedText.length < 4
          ? p.editedText.slice(snippetStart, snippetEnd)
          : m.matchedText;
      const suggestedSnippet =
        m.matchedText.length < 4
          ? p.editedText.slice(snippetStart, m.start) +
            m.replacementText +
            p.editedText.slice(m.end, snippetEnd)
          : m.replacementText;

      newEdits.push({
        id: `manual-sfr-${timestamp}-${appliedCount}-${p.id}`,
        paragraphId: p.id,
        category: 'phrase',
        source: 'rule_engine',
        ruleName: ruleLabel,
        original: originalSnippet,
        suggested: suggestedSnippet,
        reason: `استبدال ذكي جماعي مع حماية الآيات والروايات («${m.matchedText}» ← «${m.replacementText}»).`,
        status: 'accepted',
      });
    }

    return nextText === p.editedText ? p : { ...p, editedText: nextText };
  });

  return { updatedParagraphs, newEdits, appliedCount };
}

// ---------------------------------------------------------------------------
// Book-Wide Consistency Audit (Orthographic Variants + Footnote Citations)
// ---------------------------------------------------------------------------

export interface ConsistencyVariantForm {
  form: string;
  count: number;
  paragraphIds: string[];
}

export interface OrthographicConsistencyIssue {
  id: string;
  kind: 'orthographic';
  label: string;
  dominantForm: string;
  dominantCount: number;
  variants: ConsistencyVariantForm[];
  totalOccurrences: number;
  explanation: string;
}

export interface CitationConsistencyIssue {
  id: string;
  kind: 'citation';
  familyName: string;
  recommendedForm: string;
  variants: ConsistencyVariantForm[];
  totalOccurrences: number;
  explanation: string;
}

export interface BookConsistencyReport {
  orthographicIssues: OrthographicConsistencyIssue[];
  citationIssues: CitationConsistencyIssue[];
  scannedParagraphs: number;
  scannedFootnotes: number;
}

// Curated scholarly orthographic doublets (prevents false clustering of unrelated Arabic roots)
const CURATED_ORTHOGRAPHIC_FAMILIES: Array<{
  id: string;
  label: string;
  explanation: string;
  forms: string[];
}> = [
  {
    id: 'masouliya',
    label: 'همزة «مسؤول / مسئول» ومشتقاتها',
    explanation: 'وردت الصيغتان (بالواو وبالنبرة) في الكتاب؛ يُفضّل توحيد الرسم الإملائي في كامل المتن.',
    forms: ['مسؤول', 'مسئول', 'المسؤول', 'المسئول', 'مسؤولية', 'مسئولية', 'المسؤولية', 'المسئولية', 'مسؤولون', 'مسئولون', 'مسؤولين', 'مسئولين'],
  },
  {
    id: 'shuun',
    label: 'همزة «شؤون / شئون»',
    explanation: 'اختلاف رسم الهمزة المتوسطة المضمومة بعد ضمّ؛ وحّدها على الصيغة الغالبة.',
    forms: ['شؤون', 'شئون', 'الشؤون', 'الشئون'],
  },
  {
    id: 'mia',
    label: 'رسم العدد «مئة / مائة»',
    explanation: 'تكرّر رسم العدد بالصيغتين «مئة» و«مائة»؛ يُستحسن الالتزام بصيغة واحدة في كامل الكتاب.',
    forms: ['مئة', 'مائة', 'ومئة', 'ومائة', 'المئة', 'المائة', 'مئتين', 'مائتين', 'ثلاثمئة', 'ثلاثمائة', 'أربعمئة', 'أربعمائة', 'خمسمئة', 'خمسمائة'],
  },
  {
    id: 'haya',
    label: 'همزة «هيئة / هيأة»',
    explanation: 'رسمت الكلمة بصيغتين مختلفتين في الكتاب؛ يُنصح بتوحيدهما.',
    forms: ['هيئة', 'هيأة', 'الهيئة', 'الهيأة'],
  },
  {
    id: 'salah',
    label: 'الألف الواوية «الصلاة / الصلوة»',
    explanation: 'اختلاط الرسم الإملائي القياسي «الصلاة» بالرسم التراثي «الصلوة» خارج الآيات القرآنية.',
    forms: ['الصلاة', 'الصلوة', 'والصلاة', 'والصلوة', 'صلاة', 'صلوة'],
  },
  {
    id: 'hayah',
    label: 'الألف الواوية «الحياة / الحيوة»',
    explanation: 'اختلاط الرسم القياسي «الحياة» بالرسم القديم «الحيوة» خارج الآيات القرآنية.',
    forms: ['الحياة', 'الحيوة', 'حياة', 'حيوة'],
  },
  {
    id: 'zakah',
    label: 'الألف الواوية «الزكاة / الزكوة»',
    explanation: 'اختلاط الرسم القياسي «الزكاة» بالرسم القديم «الزكوة» خارج الآيات القرآنية.',
    forms: ['الزكاة', 'الزكوة', 'زكاة', 'زكوة'],
  },
  {
    id: 'lakin',
    label: 'رسم «لكن / لاكن» و«هذا / هاذا»',
    explanation: 'ازدواجية في إثبات الألف الملفوظة غير المكتوبة.',
    forms: ['لكن', 'لاكن', 'ولكن', 'ولاكن'],
  },
  {
    id: 'shai',
    label: 'همزة «شيء / شيئ»',
    explanation: 'ترد الهمزة المتطرفة بعد ياء ساكنة على السطر «شيء» لا على نبرة «شيئ».',
    forms: ['شيء', 'شيئ', 'الشيء', 'الشيئ'],
  },
  {
    id: 'ruus',
    label: 'همزة «رؤوس / رءوس»',
    explanation: 'اختلاف رسم الهمزة المتوسطة المضمومة الممدودة بواو.',
    forms: ['رؤوس', 'رءوس', 'الرؤوس', 'الرءوس'],
  },
];

// Curated scholarly footnote citation families frequently named inconsistently across chapters
const CITATION_FAMILIES: Array<{
  id: string;
  familyName: string;
  recommendedForm: string;
  explanation: string;
  variants: Array<{ label: string; pattern: RegExp }>;
}> = [
  {
    id: 'kafi',
    familyName: 'كتاب «الكافي» للكليني',
    recommendedForm: 'الكافي',
    explanation: 'تفاوت في تسمية المصدر بين «الكافي» و«أصول الكافي / فروع الكافي / كتاب الكافي» داخل الهوامش.',
    variants: [
      { label: 'أصول الكافي', pattern: /(?:^|[\s،:])أصول\s+الكافي/u },
      { label: 'فروع الكافي', pattern: /(?:^|[\s،:])فروع\s+الكافي/u },
      { label: 'روضة الكافي', pattern: /(?:^|[\s،:])روضة\s+الكافي/u },
      { label: 'كتاب الكافي', pattern: /(?:^|[\s،:])كتاب\s+الكافي/u },
      { label: 'الكافي', pattern: /(?:^|[\s،:])(?<!أصول\s)(?<!فروع\s)(?<!روضة\s)(?<!كتاب\s)الكافي(?=[،.\s:]|$)/u },
    ],
  },
  {
    id: 'bihar',
    familyName: 'كتاب «بحار الأنوار» للمجلسي',
    recommendedForm: 'بحار الأنوار',
    explanation: 'اختلاف الإحالة بين «بحار الأنوار» والمختصر «البحار» في الهوامش.',
    variants: [
      { label: 'بحار الأنوار', pattern: /بحار\s+الأنوار/u },
      { label: 'بحار الانوار (بلا همزة)', pattern: /بحار\s+الانوار/u },
      { label: 'البحار (مختصر)', pattern: /(?:^|[\s،:])البحار(?=[،.\s:]|$)/u },
    ],
  },
  {
    id: 'wasail',
    familyName: 'كتاب «وسائل الشيعة» للحر العاملي',
    recommendedForm: 'وسائل الشيعة',
    explanation: 'تباين في تسمية المصدر بين «وسائل الشيعة» و«الوسائل».',
    variants: [
      { label: 'وسائل الشيعة', pattern: /وسائل\s+الشيعة/u },
      { label: 'الوسائل (مختصر)', pattern: /(?:^|[\s،:])(?<!مستدرك\s)الوسائل(?=[،.\s:]|$)/u },
    ],
  },
  {
    id: 'mizan',
    familyName: '«تفسير الميزان» للطباطبائي',
    recommendedForm: 'الميزان في تفسير القرآن',
    explanation: 'تعدّد صيغ الإحالة بين «تفسير الميزان» و«الميزان في تفسير القرآن» و«الميزان».',
    variants: [
      { label: 'الميزان في تفسير القرآن', pattern: /الميزان\s+في\s+تفسير\s+القرآن/u },
      { label: 'تفسير الميزان', pattern: /تفسير\s+الميزان/u },
      { label: 'الميزان (مختصر)', pattern: /(?:^|[\s،:])(?<!تفسير\s)الميزان(?!\s+في\s+تفسير)(?=[،.\s:]|$)/u },
    ],
  },
  {
    id: 'nahj',
    familyName: '«نهج البلاغة»',
    recommendedForm: 'نهج البلاغة',
    explanation: 'اختلاف رسم أو اختصار «نهج البلاغة» بين الهوامش.',
    variants: [
      { label: 'نهج البلاغة', pattern: /نهج\s+البلاغة/u },
      { label: 'نهج البلاغه (بالهاء)', pattern: /نهج\s+البلاغه/u },
      { label: 'النهج (مختصر)', pattern: /(?:^|[\s،:])النهج(?=[،.\s:]|$)/u },
    ],
  },
  {
    id: 'amali',
    familyName: 'كتب «الأمالي» (توحيد نسبة المؤلف)',
    recommendedForm: 'الأمالي للصدوق / للطوسي / للمفيد',
    explanation: 'كتاب «الأمالي» متكرّر الاسم بين الصدوق والطوسي والمفيد؛ يجب تثبيت اسم المؤلف في كل إحالة.',
    variants: [
      { label: 'الأمالي (بدون مؤلف)', pattern: /(?:^|[\s،:])الأمالي(?!\s+(?:للصدوق|للطوسي|للمفيد|للشيخ))(?=[،.\s:]|$)/u },
      { label: 'الأمالي للصدوق', pattern: /الأمالي\s+(?:للصدوق|للشيخ\s+الصدوق)/u },
      { label: 'الأمالي للطوسي', pattern: /الأمالي\s+(?:للطوسي|للشيخ\s+الطوسي)/u },
      { label: 'الأمالي للمفيد', pattern: /الأمالي\s+(?:للمفيد|للشيخ\s+المفيد)/u },
    ],
  },
  {
    id: 'tahdhib',
    familyName: '«تهذيب الأحكام» للطوسي',
    recommendedForm: 'تهذيب الأحكام',
    explanation: 'تباين الإحالة بين «تهذيب الأحكام» و«التهذيب».',
    variants: [
      { label: 'تهذيب الأحكام', pattern: /تهذيب\s+الأحكام/u },
      { label: 'تهذيب الاحكام (بلا همزة)', pattern: /تهذيب\s+الاحكام/u },
      { label: 'التهذيب (مختصر)', pattern: /(?:^|[\s،:])التهذيب(?=[،.\s:]|$)/u },
    ],
  },
  {
    id: 'faqih',
    familyName: '«من لا يحضره الفقيه» للصدوق',
    recommendedForm: 'من لا يحضره الفقيه',
    explanation: 'تباين الإحالة بين الاسم الكامل «من لا يحضره الفقيه» والمختصر «الفقيه».',
    variants: [
      { label: 'من لا يحضره الفقيه', pattern: /من\s+لا\s+يحضره\s+الفقيه/u },
      { label: 'الفقيه (مختصر)', pattern: /(?:^|[\s،:])(?<!يحضره\s)الفقيه(?=[،.\s:]|$)/u },
    ],
  },
];

function stripProtectedQuotesForAudit(text: string): string {
  const ranges = findProtectedQuoteRanges(text);
  if (ranges.length === 0) return text;
  let out = '';
  let cursor = 0;
  for (const r of ranges) {
    if (r.start > cursor) out += text.slice(cursor, r.start);
    out += ' ';
    cursor = Math.max(cursor, r.end);
  }
  if (cursor < text.length) out += text.slice(cursor);
  return out;
}

/**
 * Runs a book-wide Consistency Audit detecting:
 * 1) Orthographic doublets/variants (e.g., مسؤولية vs مسئولية, إسلام vs اسلام, مئة vs مائة) outside Quran/Hadith quotes
 * 2) Inconsistent footnote citation naming across the manuscript (e.g., الكافي vs أصول الكافي)
 */
export function runBookConsistencyAudit(
  paragraphs: DocParagraph[]
): BookConsistencyReport {
  const wordStats = new Map<string, { count: number; paragraphIds: Set<string> }>();
  const footnoteParagraphs: DocParagraph[] = [];

  for (const para of paragraphs) {
    if (para.sourcePart === 'footnotes') {
      footnoteParagraphs.push(para);
    }
    const cleanProse = stripProtectedQuotesForAudit(para.editedText).replace(
      ARABIC_DIACRITICS_REGEX,
      ''
    );
    const words = cleanProse.match(/[\u0621-\u064A]{3,}/g);
    if (!words) continue;

    for (const word of words) {
      let entry = wordStats.get(word);
      if (!entry) {
        entry = { count: 0, paragraphIds: new Set<string>() };
        wordStats.set(word, entry);
      }
      entry.count++;
      entry.paragraphIds.add(para.id);
    }
  }

  const orthographicIssues: OrthographicConsistencyIssue[] = [];
  const coveredWords = new Set<string>();

  // 1a. Curated orthographic doublet families
  for (const family of CURATED_ORTHOGRAPHIC_FAMILIES) {
    // Group exact stem pairs (e.g. مسؤول/مسئول separately from مسؤولية/مسئولية so replacement stays 1:1!)
    const subPairs = new Map<string, ConsistencyVariantForm[]>();
    for (const form of family.forms) {
      const stat = wordStats.get(form);
      if (!stat || stat.count === 0) continue;
      // Canonical stem inside this curated family (word-specific replacements MUST run before ؤ/ئ -> ء)
      const stemKey = form
        .replace(/مائة/g, 'مئة')
        .replace(/مائتين/g, 'مئتين')
        .replace(/هيأة/g, 'هيئة')
        .replace(/صلوة/g, 'صلاة')
        .replace(/حيوة/g, 'حياة')
        .replace(/زكوة/g, 'زكاة')
        .replace(/لاكن/g, 'لكن')
        .replace(/شيئ/g, 'شيء')
        .replace(/رءوس/g, 'رؤوس')
        .replace(/[ؤئ]/g, 'ء');
      const arr = subPairs.get(stemKey) ?? [];
      arr.push({
        form,
        count: stat.count,
        paragraphIds: Array.from(stat.paragraphIds),
      });
      subPairs.set(stemKey, arr);
    }

    for (const [stemKey, forms] of subPairs.entries()) {
      if (forms.length < 2) continue;
      forms.sort((a, b) => b.count - a.count);
      const totalOccurrences = forms.reduce((sum, f) => sum + f.count, 0);
      forms.forEach((f) => coveredWords.add(f.form));
      orthographicIssues.push({
        id: `ortho-${family.id}-${stemKey}`,
        kind: 'orthographic',
        label: `${forms[0].form} / ${forms[1].form}`,
        dominantForm: forms[0].form,
        dominantCount: forms[0].count,
        variants: forms,
        totalOccurrences,
        explanation: family.explanation,
      });
    }
  }

  // 1b. Dynamic initial-Hamza & medial Hamza-seat variant detection (length >= 4, high precision)
  const dynamicClusters = new Map<string, ConsistencyVariantForm[]>();
  for (const [word, stat] of wordStats.entries()) {
    if (coveredWords.has(word) || word.length < 4) continue;
    // Normalize initial أ/إ/ا (or بعد الـ مثل الأ/الإ/الا) and medial ؤ/ئ while preserving rest of letters
    const key = word
      .replace(/^(ال)?[أإا]/, '$1ا')
      .replace(/[ؤئ]/g, 'ء');
    if (key === word && !word.startsWith('ا') && !word.startsWith('الا') && !word.includes('ء')) {
      continue;
    }
    const list = dynamicClusters.get(key) ?? [];
    list.push({
      form: word,
      count: stat.count,
      paragraphIds: Array.from(stat.paragraphIds),
    });
    dynamicClusters.set(key, list);
  }

  for (const [key, forms] of dynamicClusters.entries()) {
    if (forms.length < 2) continue;
    // Avoid noisy singletons unless at least 3 total occurrences or one is an exact Hamza omission
    const totalOccurrences = forms.reduce((sum, f) => sum + f.count, 0);
    if (totalOccurrences < 2) continue;
    forms.sort((a, b) => b.count - a.count);

    // Prefer Hamza-bearing form as dominant if tied
    if (
      forms.length >= 2 &&
      forms[0].count === forms[1].count &&
      !/[أإؤئ]/.test(forms[0].form) &&
      /[أإؤئ]/.test(forms[1].form)
    ) {
      const swap = forms[0];
      forms[0] = forms[1];
      forms[1] = swap;
    }

    orthographicIssues.push({
      id: `ortho-dyn-${key}`,
      kind: 'orthographic',
      label: `${forms[0].form} / ${forms[1].form}`,
      dominantForm: forms[0].form,
      dominantCount: forms[0].count,
      variants: forms,
      totalOccurrences,
      explanation:
        'رُصد تفاوت في رسم الهمزة لنفس الكلمة داخل الكتاب؛ يُنصح بتوحيدها على الرسم الإملائي الصحيح.',
    });
  }

  orthographicIssues.sort((a, b) => b.totalOccurrences - a.totalOccurrences);

  // 2. Footnote citation naming consistency
  const citationIssues: CitationConsistencyIssue[] = [];
  for (const family of CITATION_FAMILIES) {
    const detected: ConsistencyVariantForm[] = [];
    for (const v of family.variants) {
      const matchedIds: string[] = [];
      for (const fn of footnoteParagraphs) {
        const plain = fn.editedText.replace(ARABIC_DIACRITICS_REGEX, '');
        if (v.pattern.test(plain)) {
          matchedIds.push(fn.id);
        }
      }
      if (matchedIds.length > 0) {
        detected.push({
          form: v.label,
          count: matchedIds.length,
          paragraphIds: matchedIds,
        });
      }
    }

    // Flag if >= 2 different citation styles are used OR if الأمالي without author appears at all
    const hasUnattributedAmali =
      family.id === 'amali' &&
      detected.some((d) => d.form.includes('بدون مؤلف'));

    if (detected.length >= 2 || hasUnattributedAmali) {
      detected.sort((a, b) => b.count - a.count);
      citationIssues.push({
        id: `cite-${family.id}`,
        kind: 'citation',
        familyName: family.familyName,
        recommendedForm: family.recommendedForm,
        variants: detected,
        totalOccurrences: detected.reduce((sum, d) => sum + d.count, 0),
        explanation: family.explanation,
      });
    }
  }

  citationIssues.sort((a, b) => b.totalOccurrences - a.totalOccurrences);

  return {
    orthographicIssues: orthographicIssues.slice(0, 60),
    citationIssues,
    scannedParagraphs: paragraphs.length,
    scannedFootnotes: footnoteParagraphs.length,
  };
}

/**
 * Builds a safe, non-overlapping batch of SmartFindMatch replacements that unify
 * every minority orthographic variant across the book body onto its dominant form,
 * strictly protecting Quranic verses ﴿...﴾ and Ma'soom/quoted speech «...».
 */
export function buildUnifyAllConsistencyMatches(
  paragraphs: DocParagraph[],
  issues: OrthographicConsistencyIssue[]
): {
  matches: SmartFindMatch[];
  protectedSkippedCount: number;
  unifiedPairsCount: number;
} {
  const occupiedByParagraph = new Map<string, Array<{ start: number; end: number }>>();
  const collected: SmartFindMatch[] = [];
  let protectedSkippedCount = 0;
  let unifiedPairsCount = 0;

  for (const issue of issues) {
    const minorityVariants = issue.variants.filter(
      (v) => v.form !== issue.dominantForm
    );
    for (const mv of minorityVariants) {
      const res = findSmartMatches(paragraphs, {
        query: mv.form,
        replacement: issue.dominantForm,
        ignoreDiacritics: true,
        protectQuotes: true,
        useRegex: false,
        wholeWord: true,
        scope: 'document',
      });
      protectedSkippedCount += res.protectedSkippedCount;

      let addedForPair = 0;
      for (const m of res.matches) {
        const occupied = occupiedByParagraph.get(m.paragraphId) ?? [];
        if (overlapsRange(m.start, m.end, occupied)) continue;
        occupied.push({ start: m.start, end: m.end });
        occupiedByParagraph.set(m.paragraphId, occupied);
        collected.push({
          ...m,
          id: `unify-${issue.id}-${m.paragraphId}-${m.start}-${m.end}`,
        });
        addedForPair++;
      }
      if (addedForPair > 0) {
        unifiedPairsCount++;
      }
    }
  }

  return { matches: collected, protectedSkippedCount, unifiedPairsCount };
}

