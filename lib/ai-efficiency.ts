import { DocParagraph, GrammarDiscipline, GrammarSeverity } from './types';
import { diffArabicTokens } from './docx-engine';
import {
  excerptExistsOutsideProtectedQuotes,
  maskQuotesForGrammarAudit,
} from './arabic-grammar-audit';

const DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;
const ARABIC_CHAR_RE = /[\u0621-\u064A]/;

const AI_CACHE_STORAGE_KEY = 'modaqiq_ai_cache_v1';
const AI_CACHE_MAX_ENTRIES = 400;
const AI_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const GLOSSARY_STORAGE_KEY = 'modaqiq_book_glossary_v1';
const MAX_GLOSSARY_TERMS = 250;
export const MAX_GLOSSARY_IMPORT_BYTES = 512 * 1024;

export const PRESET_SCHOLARLY_GLOSSARY: string[] = [
  'المصنّف',
  'المحقّق الحلّي',
  'الشريف المرتضى',
  'الشيخ الطوسي',
  'الشيخ الصدوق',
  'العلامة المجلسي',
  'الآخوند',
  'الميرزا النائيني',
  'الاستصحاب',
  'الاستحسان',
  'الإجماع',
  'الأصل العملي',
  'قدّس سرّه',
  'أعلى الله مقامه',
  'دام ظلّه',
  'ره',
];

function stripDiacritics(s: string): string {
  return s.replace(DIACRITICS_RE, '');
}

function normalizeArabicForCompare(s: string): string {
  return stripDiacritics(s)
    .replace(/ک/g, 'ك')
    .replace(/ی/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Checks whether an excerpt matches or sits strictly inside an approved glossary term.
 */
export function isTermProtectedByGlossary(
  excerpt: string,
  glossaryTerms?: string[]
): boolean {
  if (!glossaryTerms || glossaryTerms.length === 0) return false;
  const cleanExcerpt = normalizeArabicForCompare(excerpt);
  if (!cleanExcerpt) return false;

  for (const rawTerm of glossaryTerms) {
    const term = normalizeArabicForCompare(rawTerm);
    if (!term || term.length < 2) continue;
    if (cleanExcerpt === term) return true;
    // Also suppress single-word flag when that exact word is an approved glossary token
    if (
      !cleanExcerpt.includes(' ') &&
      term.split(' ').some((tok) => tok === cleanExcerpt)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts a clean, normalized scholarly term/proper-noun candidate from an edit's original excerpt
 * (trimming surrounding quotes, brackets, and punctuation) for quick one-click Book Glossary addition.
 */
export function extractGlossaryTermFromEdit(rawOriginal: string): string {
  const cleaned = rawOriginal
    .replace(/^[\s«»"“”'‘’()[\]{}﴿﴾.,،؛:?!؟\-–—]+/, '')
    .replace(/[\s«»"“”'‘’()[\]{}﴿﴾.,،؛:?!؟\-–—]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 2 || cleaned.length > 60) return '';
  return cleaned;
}

// ---------------------------------------------------------------------------
// 1. Smart Triage: filter out clean/short/pure-quote paragraphs before AI
// ---------------------------------------------------------------------------

export interface SmartTriageResult {
  selected: DocParagraph[];
  skippedCount: number;
  savingsPercent: number;
  reasonsById: Map<string, string>;
}

const CLEAN_FOOTNOTE_CITATION_RE =
  /^[\u0600-\u06FF\s()،.\-–—٠-٩0-9:]+(?:ص\s*[٠-٩0-9]+|الآية\s*[٠-٩0-9]+|الآيات\s*[٠-٩0-9\-]+|الخطبة\s+رقم\s*[٠-٩0-9]+|الحكمة\s+رقم\s*[٠-٩0-9]+|الرسالة\s+رقم\s*[٠-٩0-9]+)\s*\.?$/;

const RISK_SIGNAL_RE =
  /(?:لم|لن|إنّ|أنّ|لكنّ|لعلّ|في|على|من|عن|إلى)\s+[\u0621-\u064A]{3,}|[کیک]|([\u0621-\u064A])\1{2,}|["“”]|هؤولاء|لاكن|هاذا|هاذه|ذالك|أولائك|الغير\s/;

/**
 * Deterministically scores and filters paragraphs prior to bulk AI calls so zero-cost
 * models focus strictly on risky/substantive prose instead of short headers or pure quotes.
 */
export function triageParagraphsForAi(
  paragraphs: DocParagraph[],
  mode: 'proofread' | 'grammar_audit',
  enabled = true
): SmartTriageResult {
  const reasonsById = new Map<string, string>();
  if (!enabled) {
    const nonEmpty = paragraphs.filter((p) => (p.editedText || p.rawText).trim().length >= 6);
    return {
      selected: nonEmpty,
      skippedCount: paragraphs.length - nonEmpty.length,
      savingsPercent:
        paragraphs.length > 0
          ? Math.round(((paragraphs.length - nonEmpty.length) / paragraphs.length) * 100)
          : 0,
      reasonsById,
    };
  }

  const selected: DocParagraph[] = [];
  let skippedCount = 0;

  for (const para of paragraphs) {
    const text = (para.editedText || para.rawText).trim();
    if (text.length < 18) {
      skippedCount++;
      reasonsById.set(para.id, 'فقرة قصيرة جداً');
      continue;
    }

    const words = text.split(/\s+/).filter(Boolean);
    if (para.isHeading && words.length < 8) {
      skippedCount++;
      reasonsById.set(para.id, 'عنوان قصير');
      continue;
    }

    // Check how much prose exists outside ﴿...﴾ and «...»
    const { masked } = maskQuotesForGrammarAudit(text);
    const outerProse = masked.replace(/\uE100[QH]\d+\uE101/g, '').trim();
    const outerArabicChars = (outerProse.match(/[\u0621-\u064A]/g) ?? []).length;

    if (mode === 'grammar_audit') {
      // Skip paragraphs whose entire content is protected Quran/Ma'soom speech
      if (outerArabicChars < 10) {
        skippedCount++;
        reasonsById.set(para.id, 'نص قرآني أو رواية محمية بالكامل');
        continue;
      }
      // Skip clean short reference-only footnotes during Nahw/Sarf audit
      if (
        para.sourcePart === 'footnotes' &&
        text.length < 110 &&
        CLEAN_FOOTNOTE_CITATION_RE.test(text)
      ) {
        skippedCount++;
        reasonsById.set(para.id, 'هامش إحالة قياسي مختصر');
        continue;
      }
    } else {
      // In general proofreading, skip very clean short lines with no risk signals
      if (
        para.sourcePart === 'footnotes' &&
        text.length < 75 &&
        CLEAN_FOOTNOTE_CITATION_RE.test(text) &&
        !RISK_SIGNAL_RE.test(text)
      ) {
        skippedCount++;
        reasonsById.set(para.id, 'هامش قياسي سليم');
        continue;
      }
      if (words.length < 5 && !RISK_SIGNAL_RE.test(text)) {
        skippedCount++;
        reasonsById.set(para.id, 'سطر قصير بلا مؤشرات خطأ');
        continue;
      }
    }

    selected.push(para);
  }

  const total = paragraphs.length;
  const savingsPercent = total > 0 ? Math.round((skippedCount / total) * 100) : 0;

  return {
    selected,
    skippedCount,
    savingsPercent,
    reasonsById,
  };
}

// ---------------------------------------------------------------------------
// 2. Qwen-Ar-GEC Native Output Diff -> Structured Non-Destructive Warnings
// ---------------------------------------------------------------------------

export interface ExtractedGecWarning {
  original: string;
  suggested: string;
  discipline: GrammarDiscipline;
  severity: GrammarSeverity;
  ruleName: string;
  reason: string;
}

/**
 * Converts plain corrected Arabic output from Qwen-Ar-GEC into exact, non-destructive
 * word/phrase warnings. Ignores pure diacritic-only additions (mandatory GEC tashkeel),
 * protects ﴿...﴾ and «...» spans (Layer 3), and respects the Book Glossary.
 */
export function extractGecWarningsFromDiff(
  originalText: string,
  correctedText: string,
  options: {
    skipProtectedQuotes?: boolean;
    glossaryTerms?: string[];
  } = {}
): ExtractedGecWarning[] {
  const skipProtectedQuotes = options.skipProtectedQuotes ?? true;
  const glossaryTerms = options.glossaryTerms ?? [];

  const origClean = originalText.trim();
  const corrClean = correctedText.trim();
  if (!origClean || !corrClean) return [];

  // Guard against hallucinated rewrites that drastically change paragraph length
  const origBase = stripDiacritics(origClean);
  const corrBase = stripDiacritics(corrClean);
  if (origBase === corrBase) return [];
  if (
    corrBase.length > origBase.length * 1.45 + 30 ||
    corrBase.length < origBase.length * 0.55
  ) {
    return [];
  }

  // Diff diacritic-stripped Arabic tokens while keeping original token text aligned
  const parts = diffArabicTokens(origClean, corrClean);
  const warnings: ExtractedGecWarning[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part.removed) continue;

    // Pair adjacent removed + added chunks
    let removedText = part.value;
    let addedText = '';
    let j = i + 1;

    while (j < parts.length && (parts[j].removed || parts[j].added)) {
      if (parts[j].removed) removedText += parts[j].value;
      if (parts[j].added) addedText += parts[j].value;
      j++;
    }
    i = j - 1;

    const origSnippet = removedText.trim();
    const rawSuggSnippet = addedText.trim();
    if (!origSnippet || !rawSuggSnippet) continue;

    // Strip mandatory full tashkeel from GEC suggestion unless original already had diacritics
    const origHasDiacritics = DIACRITICS_RE.test(origSnippet);
    DIACRITICS_RE.lastIndex = 0;
    const suggSnippet = origHasDiacritics
      ? rawSuggSnippet
      : stripDiacritics(rawSuggSnippet);

    // Ignore pure diacritic-only or whitespace-only differences
    if (
      normalizeArabicForCompare(origSnippet) ===
      normalizeArabicForCompare(suggSnippet)
    ) {
      continue;
    }

    // Must contain actual Arabic letters and be reasonably concise (not a full rewrite)
    if (!ARABIC_CHAR_RE.test(origSnippet) || origSnippet.length > 90) {
      continue;
    }
    if (!origClean.includes(origSnippet)) continue;

    // Layer 3: Never touch ﴿...﴾ Quranic verses or «...» Ma'soom narrations
    if (
      skipProtectedQuotes &&
      !excerptExistsOutsideProtectedQuotes(origClean, origSnippet)
    ) {
      continue;
    }

    // Respect approved Book Glossary terms
    if (isTermProtectedByGlossary(origSnippet, glossaryTerms)) {
      continue;
    }

    const dedupeKey = `${origSnippet}::${suggSnippet}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    // Classify discipline heuristically (case endings / particles -> nahw, hamza/stem -> sarf)
    const isLikelyNahw =
      /(?:ون|ين|ان|وا|أبو|أبي|أخو|أخي)$/.test(stripDiacritics(origSnippet)) ||
      origSnippet.includes(' ');
    const discipline: GrammarDiscipline = isLikelyNahw ? 'nahw' : 'sarf';

    warnings.push({
      original: origSnippet,
      suggested: suggSnippet,
      discipline,
      severity: 'confirmed',
      ruleName: 'رصد Qwen-Ar-GEC المتخصّص',
      reason: `رصد نموذج Qwen-Ar-GEC العربي المتخصّص تعديلاً ${
        discipline === 'nahw' ? 'نحوياً' : 'صرفياً/إملائياً'
      } مقترحاً: استبدال «${origSnippet}» بـ «${suggSnippet}».`,
    });
  }

  return warnings.slice(0, 12);
}

// ---------------------------------------------------------------------------
// 3. Deterministic Fast Hash & Local Browser AI Result Cache (LRU)
// ---------------------------------------------------------------------------

export function hashAiCacheKey(parts: string[]): string {
  const input = parts.join('\u001F');
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

interface AiCacheEntry {
  key: string;
  savedAt: number;
  value: unknown;
}

interface AiCacheStore {
  entries: AiCacheEntry[];
}

function readAiCacheStore(): AiCacheStore {
  if (typeof window === 'undefined') return { entries: [] };
  try {
    const raw = window.localStorage.getItem(AI_CACHE_STORAGE_KEY);
    if (!raw) return { entries: [] };
    const parsed = JSON.parse(raw) as Partial<AiCacheStore>;
    if (!Array.isArray(parsed.entries)) return { entries: [] };
    const now = Date.now();
    return {
      entries: parsed.entries.filter(
        (e) =>
          e &&
          typeof e.key === 'string' &&
          typeof e.savedAt === 'number' &&
          now - e.savedAt < AI_CACHE_TTL_MS
      ),
    };
  } catch {
    return { entries: [] };
  }
}

function writeAiCacheStore(store: AiCacheStore): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = store.entries.slice(-AI_CACHE_MAX_ENTRIES);
    window.localStorage.setItem(
      AI_CACHE_STORAGE_KEY,
      JSON.stringify({ entries: trimmed })
    );
  } catch {
    // If quota exceeded, keep only the most recent 100 entries
    try {
      window.localStorage.setItem(
        AI_CACHE_STORAGE_KEY,
        JSON.stringify({ entries: store.entries.slice(-100) })
      );
    } catch {
      // Ignore unrecoverable storage quota errors
    }
  }
}

export function getCachedAiResult<T>(key: string): T | null {
  const store = readAiCacheStore();
  const found = store.entries.find((e) => e.key === key);
  return found ? (found.value as T) : null;
}

export function setCachedAiResult(key: string, value: unknown): void {
  const store = readAiCacheStore();
  const filtered = store.entries.filter((e) => e.key !== key);
  filtered.push({ key, savedAt: Date.now(), value });
  writeAiCacheStore({ entries: filtered });
}

export function getAiCacheStats(): { count: number; maxEntries: number } {
  const store = readAiCacheStore();
  return { count: store.entries.length, maxEntries: AI_CACHE_MAX_ENTRIES };
}

export function clearAiResultCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AI_CACHE_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
}

// ---------------------------------------------------------------------------
// 4. Book Glossary Store (واژه‌نامه اختصاصی کتاب — useSyncExternalStore)
// ---------------------------------------------------------------------------

const glossaryListeners = new Set<() => void>();
let cachedGlossary: string[] | null = null;
const EMPTY_GLOSSARY: string[] = [];

function notifyGlossaryListeners() {
  for (const listener of glossaryListeners) {
    listener();
  }
}

export function subscribeBookGlossary(listener: () => void): () => void {
  glossaryListeners.add(listener);
  return () => {
    glossaryListeners.delete(listener);
  };
}

export function getServerBookGlossarySnapshot(): string[] {
  return EMPTY_GLOSSARY;
}

export function sanitizeGlossaryTerms(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 60);
    if (trimmed.length < 2) continue;
    const key = normalizeArabicForCompare(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    clean.push(trimmed);
    if (clean.length >= MAX_GLOSSARY_TERMS) break;
  }
  return clean;
}

export function loadBookGlossary(): string[] {
  if (typeof window === 'undefined') return EMPTY_GLOSSARY;
  if (cachedGlossary) return cachedGlossary;
  try {
    const raw = window.localStorage.getItem(GLOSSARY_STORAGE_KEY);
    if (!raw) {
      cachedGlossary = EMPTY_GLOSSARY;
      return cachedGlossary;
    }
    const parsed = JSON.parse(raw);
    const cleaned = sanitizeGlossaryTerms(parsed);
    cachedGlossary = cleaned.length > 0 ? cleaned : EMPTY_GLOSSARY;
    return cachedGlossary;
  } catch {
    cachedGlossary = EMPTY_GLOSSARY;
    return cachedGlossary;
  }
}

export function saveBookGlossary(terms: string[]): string[] {
  const cleaned = sanitizeGlossaryTerms(terms);
  cachedGlossary = cleaned.length > 0 ? cleaned : EMPTY_GLOSSARY;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GLOSSARY_STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
      // Ignore storage quota issues
    }
  }
  notifyGlossaryListeners();
  return cachedGlossary;
}

/**
 * Parses an imported Book Glossary file (.json or .txt):
 * - JSON: either string[] or { terms: string[] }
 * - TXT: one term per line or comma/semicolon-separated (ignoring # comments)
 */
export function parseGlossaryImportText(rawText: string): string[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return sanitizeGlossaryTerms(parsed);
      }
      if (
        parsed &&
        typeof parsed === 'object' &&
        'terms' in parsed &&
        Array.isArray((parsed as { terms: unknown }).terms)
      ) {
        return sanitizeGlossaryTerms((parsed as { terms: unknown[] }).terms);
      }
    } catch {
      // Fall through to plain-text splitting
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .flatMap((line) => line.split(/[،,;؛]+/));

  return sanitizeGlossaryTerms(lines);
}

/**
 * Formats approved glossary terms for portable UTF-8 plain-text export.
 */
export function formatGlossaryExportText(terms: string[]): string {
  const clean = sanitizeGlossaryTerms(terms);
  return [
    '# معجم المصطلحات والأعلام المعتمدة — مدقّق',
    ...clean,
    '',
  ].join('\n');
}

