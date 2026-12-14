export interface HadithRecord {
  id: string;
  bookId: string;
  bookTitle: string;
  author?: string;
  volume?: string;
  page?: string;
  hadithNumber?: string;
  chapter?: string;
  narrator?: string;
  sanad?: string;
  text: string;
  grade?: string;
}

export interface HadithBookMeta {
  id: string;
  title: string;
  author?: string;
  count: number;
  importedAt: string;
}

export type HadithSearchMode = 'all_words' | 'exact_phrase' | 'any_word';

export interface HadithSearchOptions {
  query: string;
  mode: HadithSearchMode;
  bookId: string;
  narratorFilter?: string;
  ignoreDiacritics: boolean;
  limit?: number;
}

export interface HadithSearchHit {
  record: HadithRecord;
  score: number;
  matchedTerms: string[];
}

export interface IndexedHadithRecord {
  record: HadithRecord;
  normText: string;
  normBook: string;
  normChapter: string;
  normNarrator: string;
  normCombined: string;
}

export interface HadithInvertedIndex {
  items: IndexedHadithRecord[];
  /** Normalized Arabic token -> sorted unique record indices */
  tokenPostings: Map<string, number[]>;
  /** bookId -> sorted unique record indices */
  bookPostings: Map<string, number[]>;
  /** Vocabulary list cached for fast Arabic morphological substring lookup */
  vocabulary: string[];
  /** Small per-index query token lookup cache */
  termCandidateCache: Map<string, Int32Array>;
}

export interface HadithDataProvider {
  listBooks: () => HadithBookMeta[];
  search: (options: HadithSearchOptions) => {
    hits: HadithSearchHit[];
    totalMatches: number;
  };
}

const ARABIC_DIACRITIC_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/;
const ARABIC_DIACRITIC_GLOBAL_RE =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

/**
 * Normalizes Arabic text for diacritic- and orthographic-insensitive Hadith search.
 */
export function normalizeArabicForHadithSearch(
  input: string,
  ignoreDiacritics = true
): string {
  let out = input
    .normalize('NFC')
    .replace(/ک/g, 'ك')
    .replace(/ی/g, 'ي');

  if (ignoreDiacritics) {
    out = out
      .replace(ARABIC_DIACRITIC_GLOBAL_RE, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه');
  }

  return out
    .replace(/[«»﴿﴾"“”'،؛:.!؟()[\]{}\-–—/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildHadithSearchIndex(
  records: HadithRecord[]
): IndexedHadithRecord[] {
  return records.map((record) => {
    const normText = normalizeArabicForHadithSearch(record.text, true);
    const normBook = normalizeArabicForHadithSearch(record.bookTitle, true);
    const normChapter = normalizeArabicForHadithSearch(record.chapter ?? '', true);
    const normNarrator = normalizeArabicForHadithSearch(record.narrator ?? '', true);
    return {
      record,
      normText,
      normBook,
      normChapter,
      normNarrator,
      normCombined: `${normText} ${normChapter} ${normNarrator} ${normBook}`,
    };
  });
}

/**
 * Builds an in-memory inverted token index for fast O(k) candidate retrieval
 * on large multi-book Hadith libraries (50,000–100,000+ records).
 */
export function buildHadithInvertedIndex(
  records: HadithRecord[]
): HadithInvertedIndex {
  const items = buildHadithSearchIndex(records);
  const tokenPostings = new Map<string, number[]>();
  const bookPostings = new Map<string, number[]>();

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];

    const bookList = bookPostings.get(item.record.bookId);
    if (bookList) {
      bookList.push(idx);
    } else {
      bookPostings.set(item.record.bookId, [idx]);
    }

    const tokens = item.normCombined.split(' ');
    const seen = new Set<string>();
    for (let t = 0; t < tokens.length; t++) {
      const tok = tokens[t];
      if (!tok || seen.has(tok)) continue;
      seen.add(tok);
      const list = tokenPostings.get(tok);
      if (list) {
        list.push(idx);
      } else {
        tokenPostings.set(tok, [idx]);
      }
    }
  }

  return {
    items,
    tokenPostings,
    bookPostings,
    vocabulary: Array.from(tokenPostings.keys()),
    termCandidateCache: new Map<string, Int32Array>(),
  };
}

function getCandidateDocIdsForTerm(
  inverted: HadithInvertedIndex,
  normTerm: string
): Int32Array {
  const cached = inverted.termCandidateCache.get(normTerm);
  if (cached) return cached;

  const matchedLists: number[][] = [];
  const exact = inverted.tokenPostings.get(normTerm);
  if (exact) {
    matchedLists.push(exact);
  }

  // Also include Arabic morphological variants containing `normTerm` (e.g. "علم" -> "العلم", "بالعلم")
  // by scanning unique vocabulary keys (much faster than scanning full Hadith texts).
  const vocab = inverted.vocabulary;
  for (let i = 0; i < vocab.length; i++) {
    const key = vocab[i];
    if (key !== normTerm && key.includes(normTerm)) {
      const list = inverted.tokenPostings.get(key);
      if (list) matchedLists.push(list);
    }
  }

  let result: Int32Array;
  if (matchedLists.length === 0) {
    result = new Int32Array(0);
  } else if (matchedLists.length === 1) {
    result = Int32Array.from(matchedLists[0]);
  } else {
    const seen = new Uint8Array(inverted.items.length);
    const merged: number[] = [];
    for (let i = 0; i < matchedLists.length; i++) {
      const list = matchedLists[i];
      for (let j = 0; j < list.length; j++) {
        const docId = list[j];
        if (seen[docId] === 0) {
          seen[docId] = 1;
          merged.push(docId);
        }
      }
    }
    merged.sort((a, b) => a - b);
    result = Int32Array.from(merged);
  }

  if (inverted.termCandidateCache.size > 120) {
    inverted.termCandidateCache.clear();
  }
  inverted.termCandidateCache.set(normTerm, result);
  return result;
}

function intersectSortedArrays(
  a: ArrayLike<number>,
  b: ArrayLike<number>
): Int32Array {
  const out: number[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const av = a[i];
    const bv = b[j];
    if (av === bv) {
      out.push(av);
      i++;
      j++;
    } else if (av < bv) {
      i++;
    } else {
      j++;
    }
  }
  return Int32Array.from(out);
}

function unionSortedArrays(
  lists: ArrayLike<number>[],
  totalDocs: number
): Int32Array {
  if (lists.length === 0) return new Int32Array(0);
  if (lists.length === 1) return Int32Array.from(lists[0]);
  const seen = new Uint8Array(totalDocs);
  const merged: number[] = [];
  for (let i = 0; i < lists.length; i++) {
    const list = lists[i];
    for (let j = 0; j < list.length; j++) {
      const id = list[j];
      if (seen[id] === 0) {
        seen[id] = 1;
        merged.push(id);
      }
    }
  }
  merged.sort((a, b) => a - b);
  return Int32Array.from(merged);
}

function scoreHadithCandidates(
  items: IndexedHadithRecord[],
  candidateIndices: ArrayLike<number> | null,
  options: HadithSearchOptions
): {
  hits: HadithSearchHit[];
  totalMatches: number;
} {
  const {
    query,
    mode,
    bookId,
    narratorFilter = '',
    ignoreDiacritics,
    limit = 60,
  } = options;

  const trimmedQuery = query.trim();
  const normNarratorFilter = narratorFilter.trim()
    ? normalizeArabicForHadithSearch(narratorFilter, true)
    : '';

  const normalizedQuery = normalizeArabicForHadithSearch(
    trimmedQuery,
    ignoreDiacritics
  );
  const queryTerms = normalizedQuery.split(' ').filter(Boolean);

  const hits: HadithSearchHit[] = [];
  const totalIter = candidateIndices ? candidateIndices.length : items.length;

  for (let k = 0; k < totalIter; k++) {
    const item = items[candidateIndices ? candidateIndices[k] : k];
    const { record } = item;
    if (bookId && bookId !== 'all' && record.bookId !== bookId) continue;

    if (
      normNarratorFilter &&
      !item.normNarrator.includes(normNarratorFilter) &&
      !item.normText.includes(normNarratorFilter)
    ) {
      continue;
    }

    if (!normalizedQuery) {
      hits.push({ record, score: 1, matchedTerms: [] });
      continue;
    }

    const haystack = ignoreDiacritics
      ? item.normCombined
      : normalizeArabicForHadithSearch(
          `${record.text} ${record.chapter ?? ''} ${record.narrator ?? ''} ${record.bookTitle}`,
          false
        );

    const matnHaystack = ignoreDiacritics
      ? item.normText
      : normalizeArabicForHadithSearch(record.text, false);

    if (mode === 'exact_phrase') {
      if (!haystack.includes(normalizedQuery)) continue;
      const inMatn = matnHaystack.includes(normalizedQuery);
      hits.push({
        record,
        score: inMatn ? 100 : 50,
        matchedTerms: [normalizedQuery],
      });
      continue;
    }

    const matchedTerms: string[] = [];
    let score = 0;

    for (const term of queryTerms) {
      if (matnHaystack.includes(term)) {
        matchedTerms.push(term);
        score += 10;
      } else if (haystack.includes(term)) {
        matchedTerms.push(term);
        score += 4;
      }
    }

    if (mode === 'all_words') {
      if (matchedTerms.length !== queryTerms.length) continue;
      if (queryTerms.length > 1 && matnHaystack.includes(normalizedQuery)) {
        score += 35;
      }
      hits.push({ record, score, matchedTerms });
    } else {
      // any_word
      if (matchedTerms.length === 0) continue;
      hits.push({ record, score, matchedTerms });
    }
  }

  hits.sort((a, b) => b.score - a.score);
  return {
    hits: hits.slice(0, limit),
    totalMatches: hits.length,
  };
}

/**
 * Fast inverted-index Hadith search. Intersects smallest postings lists first,
 * keeping search responsive (<10ms) even on 50,000–100,000+ records.
 */
export function searchHadithInvertedIndex(
  inverted: HadithInvertedIndex,
  options: HadithSearchOptions
): {
  hits: HadithSearchHit[];
  totalMatches: number;
} {
  const { query, mode, bookId, narratorFilter = '' } = options;

  let candidates: ArrayLike<number> | null = null;

  if (bookId && bookId !== 'all') {
    const bookList = inverted.bookPostings.get(bookId);
    if (!bookList || bookList.length === 0) {
      return { hits: [], totalMatches: 0 };
    }
    candidates = bookList;
  }

  // Always use diacritic-stripped tokens for candidate pre-filtering (strict superset of exact-diacritic matches)
  const looseQuery = normalizeArabicForHadithSearch(query.trim(), true);
  const looseTerms = looseQuery.split(' ').filter(Boolean);

  if (looseTerms.length > 0) {
    const termLists = looseTerms.map((term) =>
      getCandidateDocIdsForTerm(inverted, term)
    );

    if (mode === 'all_words' || mode === 'exact_phrase') {
      // Intersect from smallest posting list first
      termLists.sort((a, b) => a.length - b.length);
      let acc: ArrayLike<number> = candidates
        ? candidates.length < termLists[0].length
          ? candidates
          : termLists[0]
        : termLists[0];
      if (candidates && candidates.length >= termLists[0].length) {
        acc = intersectSortedArrays(acc, candidates);
      }
      for (let i = 0; i < termLists.length; i++) {
        if (termLists[i] === acc) continue;
        acc = intersectSortedArrays(acc, termLists[i]);
        if (acc.length === 0) return { hits: [], totalMatches: 0 };
      }
      candidates = acc;
    } else {
      // any_word: union term posting lists
      const unioned = unionSortedArrays(termLists, inverted.items.length);
      if (unioned.length === 0) return { hits: [], totalMatches: 0 };
      candidates = candidates
        ? intersectSortedArrays(candidates, unioned)
        : unioned;
    }
  }

  const looseNarratorTerms = normalizeArabicForHadithSearch(
    narratorFilter.trim(),
    true
  )
    .split(' ')
    .filter(Boolean);

  for (const nTerm of looseNarratorTerms) {
    const nList = getCandidateDocIdsForTerm(inverted, nTerm);
    if (nList.length === 0) return { hits: [], totalMatches: 0 };
    candidates = candidates ? intersectSortedArrays(candidates, nList) : nList;
    if (candidates.length === 0) return { hits: [], totalMatches: 0 };
  }

  return scoreHadithCandidates(inverted.items, candidates, options);
}

export function searchHadithIndex(
  index: IndexedHadithRecord[],
  options: HadithSearchOptions
): {
  hits: HadithSearchHit[];
  totalMatches: number;
} {
  return scoreHadithCandidates(index, null, options);
}

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

/**
 * Splits vocalized Arabic text into highlighted/plain segments safely (no HTML injection)
 * while respecting diacritic-insensitive matching.
 */
export function buildHadithHighlightSegments(
  text: string,
  query: string,
  mode: HadithSearchMode,
  ignoreDiacritics: boolean
): HighlightSegment[] {
  const cleanQuery = query.trim();
  if (!cleanQuery || !text) {
    return [{ text, highlighted: false }];
  }

  // Build index map from normalized characters back to original text indices
  let norm = '';
  const origIndices: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ignoreDiacritics && ARABIC_DIACRITIC_RE.test(ch)) continue;
    let mapped = ch === 'ک' ? 'ك' : ch === 'ی' ? 'ي' : ch;
    if (ignoreDiacritics) {
      if (mapped === 'أ' || mapped === 'إ' || mapped === 'آ' || mapped === 'ٱ') {
        mapped = 'ا';
      } else if (mapped === 'ى') {
        mapped = 'ي';
      } else if (mapped === 'ة') {
        mapped = 'ه';
      }
    }
    norm += mapped;
    origIndices.push(i);
  }

  const normalizedQuery = normalizeArabicForHadithSearch(
    cleanQuery,
    ignoreDiacritics
  );
  const needles =
    mode === 'exact_phrase'
      ? [normalizedQuery].filter(Boolean)
      : normalizedQuery
          .split(' ')
          .filter((t) => t.length >= 2);

  if (needles.length === 0) {
    return [{ text, highlighted: false }];
  }

  const ranges: Array<{ start: number; end: number }> = [];
  for (const needle of needles) {
    let pos = 0;
    while (pos < norm.length) {
      const idx = norm.indexOf(needle, pos);
      if (idx === -1) break;
      const origStart = origIndices[idx];
      const lastNormIdx = idx + needle.length - 1;
      let origEnd = origIndices[lastNormIdx] + 1;
      // Include trailing diacritics attached to the final matched character
      while (origEnd < text.length && ARABIC_DIACRITIC_RE.test(text[origEnd])) {
        origEnd++;
      }
      ranges.push({ start: origStart, end: origEnd });
      pos = idx + needle.length;
    }
  }

  if (ranges.length === 0) {
    return [{ text, highlighted: false }];
  }

  ranges.sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const r of ranges) {
    const prev = merged[merged.length - 1];
    if (prev && r.start <= prev.end) {
      prev.end = Math.max(prev.end, r.end);
    } else {
      merged.push({ ...r });
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const r of merged) {
    if (r.start > cursor) {
      segments.push({ text: text.slice(cursor, r.start), highlighted: false });
    }
    segments.push({ text: text.slice(r.start, r.end), highlighted: true });
    cursor = r.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlighted: false });
  }
  return segments;
}

const ARABIC_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

function toArabicIndicDigits(value: string): string {
  return value.replace(/[0-9]/g, (d) => ARABIC_INDIC_DIGITS[Number(d)] ?? d);
}

/**
 * Formats a scholarly footnote citation according to «إرشادات وقواعد العمل» (صفحة ٥).
 */
export function formatHadithStylebookCitation(record: HadithRecord): string {
  const parts: string[] = [record.bookTitle.trim()];
  if (record.volume) {
    const v = String(record.volume).replace(/^ج\s*/, '').trim();
    if (v) parts.push(`ج${toArabicIndicDigits(v)}`);
  }
  if (record.page) {
    const p = String(record.page).replace(/^ص\s*/, '').trim();
    if (p) parts.push(`ص${toArabicIndicDigits(p)}`);
  }
  if (record.hadithNumber) {
    const h = String(record.hadithNumber).replace(/^ح\s*/, '').trim();
    if (h) parts.push(`ح${toArabicIndicDigits(h)}`);
  }
  return `${parts.join('، ')}.`;
}

function slugifyBookId(title: string): string {
  const normalized = normalizeArabicForHadithSearch(title, true)
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return normalized || `book-${Date.now()}`;
}

function sanitizeRecordField(value: unknown, maxLen: number): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function coerceRawObjectToHadith(
  raw: unknown,
  fallbackBookTitle: string,
  index: number
): HadithRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const text = sanitizeRecordField(
    rec.text ?? rec.matn ?? rec.hadith ?? rec.content ?? rec.body,
    8000
  );
  if (!text) return null;

  const bookTitle =
    sanitizeRecordField(
      rec.bookTitle ?? rec.book ?? rec.source ?? rec.kitab,
      160
    ) || fallbackBookTitle;
  const bookId =
    sanitizeRecordField(rec.bookId, 80) || slugifyBookId(bookTitle);
  const id =
    sanitizeRecordField(rec.id, 100) ||
    `${bookId}-${Date.now()}-${index}`;

  return {
    id,
    bookId,
    bookTitle,
    author: sanitizeRecordField(rec.author ?? rec.muallif, 140) || undefined,
    volume: sanitizeRecordField(rec.volume ?? rec.vol ?? rec.juz, 24) || undefined,
    page: sanitizeRecordField(rec.page ?? rec.safha, 24) || undefined,
    hadithNumber:
      sanitizeRecordField(rec.hadithNumber ?? rec.number ?? rec.hadithNo, 24) ||
      undefined,
    chapter: sanitizeRecordField(rec.chapter ?? rec.bab, 220) || undefined,
    narrator:
      sanitizeRecordField(rec.narrator ?? rec.imam ?? rec.speaker, 140) ||
      undefined,
    sanad: sanitizeRecordField(rec.sanad ?? rec.chain, 1200) || undefined,
    text,
    grade: sanitizeRecordField(rec.grade ?? rec.hukm, 80) || undefined,
  };
}

/**
 * RFC-4180 compliant CSV parser supporting quoted fields, escaped quotes (""),
 * UTF-8 BOM, commas/semicolons, and embedded newlines inside quoted cells.
 */
function parseCsvRows(raw: string): string[][] {
  const input = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const firstLine = input.split(/\r?\n/, 1)[0] ?? '';
  const delimiter =
    firstLine.includes(',') || !firstLine.includes(';') ? ',' : ';';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(field.trim());
      field = '';
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }
  return rows;
}

const CSV_HEADER_MAP: Record<string, keyof HadithRecord> = {
  id: 'id',
  bookid: 'bookId',
  book: 'bookTitle',
  booktitle: 'bookTitle',
  source: 'bookTitle',
  kitab: 'bookTitle',
  الكتاب: 'bookTitle',
  كتاب: 'bookTitle',
  اسم_الكتاب: 'bookTitle',
  المصدر: 'bookTitle',
  مصدر: 'bookTitle',
  author: 'author',
  muallif: 'author',
  المؤلف: 'author',
  مؤلف: 'author',
  volume: 'volume',
  vol: 'volume',
  juz: 'volume',
  الجزء: 'volume',
  جزء: 'volume',
  المجلد: 'volume',
  مجلد: 'volume',
  page: 'page',
  safha: 'page',
  الصفحه: 'page',
  صفحه: 'page',
  hadithnumber: 'hadithNumber',
  hadithno: 'hadithNumber',
  number: 'hadithNumber',
  رقم_الحديث: 'hadithNumber',
  رقم_حديث: 'hadithNumber',
  الرقم: 'hadithNumber',
  رقم: 'hadithNumber',
  حديث: 'hadithNumber',
  chapter: 'chapter',
  bab: 'chapter',
  الباب: 'chapter',
  باب: 'chapter',
  الفصل: 'chapter',
  فصل: 'chapter',
  narrator: 'narrator',
  imam: 'narrator',
  speaker: 'narrator',
  الراوي: 'narrator',
  راوي: 'narrator',
  المعصوم: 'narrator',
  معصوم: 'narrator',
  sanad: 'sanad',
  chain: 'sanad',
  السند: 'sanad',
  سند: 'sanad',
  text: 'text',
  matn: 'text',
  hadith: 'text',
  content: 'text',
  body: 'text',
  النص: 'text',
  نص: 'text',
  المتن: 'text',
  متن: 'text',
  الحديث: 'text',
  grade: 'grade',
  hukm: 'grade',
  الحكم: 'grade',
  حكم: 'grade',
  السند_والصحه: 'grade',
};

function normalizeCsvHeader(rawHeader: string): string {
  return rawHeader
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, '_');
}

function parseCsvHadithDatabase(
  rawContent: string,
  defaultBookTitle: string
): { records: HadithRecord[]; skippedLines: number } {
  const rows = parseCsvRows(rawContent);
  if (rows.length === 0) return { records: [], skippedLines: 0 };

  const headerRow = rows[0];
  const mappedHeaders = headerRow.map((h) => {
    const norm = normalizeCsvHeader(h);
    const compact = norm.replace(/_/g, '');
    return CSV_HEADER_MAP[norm] ?? CSV_HEADER_MAP[compact] ?? null;
  });

  const hasRecognizedHeader = mappedHeaders.some((k) => k === 'text');
  const startRow = hasRecognizedHeader ? 1 : 0;
  const records: HadithRecord[] = [];
  let skippedLines = 0;

  for (let r = startRow; r < rows.length; r++) {
    const cells = rows[r];
    if (hasRecognizedHeader) {
      const obj: Record<string, string> = {};
      for (let c = 0; c < mappedHeaders.length; c++) {
        const field = mappedHeaders[c];
        if (field && cells[c]) {
          obj[field] = cells[c];
        }
      }
      const coerced = coerceRawObjectToHadith(obj, defaultBookTitle, r);
      if (coerced) records.push(coerced);
      else skippedLines++;
    } else if (cells.length >= 7) {
      const bookTitle = cells[0] || defaultBookTitle;
      const text = cells.slice(6).join('، ').trim();
      if (!text) {
        skippedLines++;
        continue;
      }
      const bookId = slugifyBookId(bookTitle);
      records.push({
        id: `${bookId}-csv-${r + 1}`,
        bookId,
        bookTitle,
        volume: cells[1] || undefined,
        page: cells[2] || undefined,
        hadithNumber: cells[3] || undefined,
        narrator: cells[4] || undefined,
        chapter: cells[5] || undefined,
        text: text.slice(0, 8000),
      });
    } else if (cells.length >= 2) {
      const bookTitle = cells[0] || defaultBookTitle;
      const text = cells[cells.length - 1]?.trim();
      if (!text) {
        skippedLines++;
        continue;
      }
      const bookId = slugifyBookId(bookTitle);
      records.push({
        id: `${bookId}-csv-${r + 1}`,
        bookId,
        bookTitle,
        page: cells.length >= 3 ? cells[1] || undefined : undefined,
        text: text.slice(0, 8000),
      });
    } else {
      skippedLines++;
    }
  }

  return { records, skippedLines };
}

export const MAX_HADITH_IMPORT_BYTES = 60 * 1024 * 1024; // 60 MB per file

/**
 * Parses imported Hadith database files in JSON array, JSON object ({ hadiths: [...] }),
 * JSONL/NDJSON, CSV (.csv), or pipe-delimited TXT (bookTitle|volume|page|hadithNumber|narrator|chapter|text).
 */
export function parseImportedHadithDatabase(
  rawContent: string,
  fileName: string
): {
  records: HadithRecord[];
  books: HadithBookMeta[];
  skippedLines: number;
} {
  const defaultBookTitle =
    fileName.replace(/\.(json|jsonl|ndjson|csv|txt)$/i, '').trim() ||
    'كتاب حديثي مستورد';
  const trimmed = rawContent.trim();
  if (!trimmed) {
    return { records: [], books: [], skippedLines: 0 };
  }

  const records: HadithRecord[] = [];
  let skippedLines = 0;

  // 0. CSV (.csv)
  if (/\.csv$/i.test(fileName)) {
    const csvRes = parseCsvHadithDatabase(trimmed, defaultBookTitle);
    return {
      records: csvRes.records,
      books: summarizeBooksFromRecords(csvRes.records),
      skippedLines: csvRes.skippedLines,
    };
  }

  // 1. Standard JSON (.json)
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      let rawList: unknown[] = [];
      let topBookTitle = defaultBookTitle;
      let topAuthor = '';

      if (Array.isArray(parsed)) {
        rawList = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        topBookTitle =
          sanitizeRecordField(obj.bookTitle ?? obj.book ?? obj.title, 160) ||
          defaultBookTitle;
        topAuthor = sanitizeRecordField(obj.author, 140);
        if (Array.isArray(obj.hadiths)) rawList = obj.hadiths;
        else if (Array.isArray(obj.records)) rawList = obj.records;
        else if (Array.isArray(obj.items)) rawList = obj.items;
        else if (Array.isArray(obj.data)) rawList = obj.data;
        else rawList = [obj];
      }

      for (let i = 0; i < rawList.length; i++) {
        const coerced = coerceRawObjectToHadith(rawList[i], topBookTitle, i);
        if (coerced) {
          if (!coerced.author && topAuthor) coerced.author = topAuthor;
          records.push(coerced);
        } else {
          skippedLines++;
        }
      }
    } catch {
      // Fall through to JSONL parsing if it was newline-delimited JSON objects
      const lines = trimmed.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.startsWith('#')) continue;
        try {
          const parsed: unknown = JSON.parse(line);
          const coerced = coerceRawObjectToHadith(parsed, defaultBookTitle, i);
          if (coerced) records.push(coerced);
          else skippedLines++;
        } catch {
          skippedLines++;
        }
      }
    }
  } else {
    // 2. Pipe-delimited TXT (bookTitle|volume|page|hadithNumber|narrator|chapter|text)
    //    or simple 3-column (bookTitle|reference|text) or 1-hadith-per-line
    const lines = trimmed.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#')) continue;

      if (line.includes('|')) {
        const parts = line.split('|').map((p) => p.trim());
        if (parts.length >= 7) {
          const bookTitle = parts[0] || defaultBookTitle;
          const text = parts.slice(6).join(' | ').trim();
          if (!text) {
            skippedLines++;
            continue;
          }
          const bookId = slugifyBookId(bookTitle);
          records.push({
            id: `${bookId}-${i + 1}`,
            bookId,
            bookTitle,
            volume: parts[1] || undefined,
            page: parts[2] || undefined,
            hadithNumber: parts[3] || undefined,
            narrator: parts[4] || undefined,
            chapter: parts[5] || undefined,
            text,
          });
        } else if (parts.length >= 3) {
          const bookTitle = parts[0] || defaultBookTitle;
          const text = parts.slice(2).join(' | ').trim();
          if (!text) {
            skippedLines++;
            continue;
          }
          const bookId = slugifyBookId(bookTitle);
          records.push({
            id: `${bookId}-${i + 1}`,
            bookId,
            bookTitle,
            page: parts[1] || undefined,
            text,
          });
        } else {
          skippedLines++;
        }
      } else {
        const bookId = slugifyBookId(defaultBookTitle);
        records.push({
          id: `${bookId}-${i + 1}`,
          bookId,
          bookTitle: defaultBookTitle,
          text: line.slice(0, 8000),
        });
      }
    }
  }

  return {
    records,
    books: summarizeBooksFromRecords(records),
    skippedLines,
  };
}

export function summarizeBooksFromRecords(
  records: HadithRecord[]
): HadithBookMeta[] {
  const byBook = new Map<string, HadithBookMeta>();
  const nowIso = new Date().toISOString();

  for (const r of records) {
    const existing = byBook.get(r.bookId);
    if (existing) {
      existing.count += 1;
      if (!existing.author && r.author) existing.author = r.author;
    } else {
      byBook.set(r.bookId, {
        id: r.bookId,
        title: r.bookTitle,
        author: r.author,
        count: 1,
        importedAt: nowIso,
      });
    }
  }

  return Array.from(byBook.values()).sort((a, b) =>
    a.title.localeCompare(b.title, 'ar')
  );
}

export function buildHadithDatabaseTemplateJson(): string {
  return JSON.stringify(
    {
      bookTitle: 'اسم الكتاب الحديثي',
      author: 'اسم المؤلّف',
      hadiths: [
        {
          id: 'example-1',
          volume: '1',
          page: '10',
          hadithNumber: '1',
          chapter: 'اسم الباب أو الفصل',
          narrator: 'اسم المعصوم (ع) أو الراوي',
          sanad: 'سلسلة السند (اختياري)',
          text: 'نصّ الحديث الشريف هنا مع التشكيل أو بدونه.',
        },
      ],
    },
    null,
    2
  );
}

/**
 * Serializes the entire Hadith library into a portable JSON backup file
 * that can be re-imported directly via parseImportedHadithDatabase.
 */
export function buildHadithLibraryBackupJson(records: HadithRecord[]): string {
  return JSON.stringify(
    {
      format: 'modaqiq-hadith-backup-v1',
      exportedAt: new Date().toISOString(),
      totalHadiths: records.length,
      books: summarizeBooksFromRecords(records),
      hadiths: records,
    },
    null,
    2
  );
}

// === Browser IndexedDB Persistence (handles large multi-book Hadith databases locally) ===

const HADITH_IDB_NAME = 'modaqiq_hadith_library_v1';
const HADITH_IDB_STORE = 'hadiths';
const HADITH_IDB_VERSION = 1;
const IDB_WRITE_BATCH_SIZE = 2_000;

function openHadithDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('المتصفح لا يدعم IndexedDB لتخزين قاعدة الأحاديث.'));
      return;
    }
    const req = window.indexedDB.open(HADITH_IDB_NAME, HADITH_IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HADITH_IDB_STORE)) {
        const store = db.createObjectStore(HADITH_IDB_STORE, { keyPath: 'id' });
        store.createIndex('bookId', 'bookId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('تعذّر فتح قاعدة البيانات المحلية.'));
  });
}

export async function loadStoredHadithRecords(): Promise<HadithRecord[]> {
  try {
    const db = await openHadithDb();
    return await new Promise<HadithRecord[]>((resolve, reject) => {
      const tx = db.transaction(HADITH_IDB_STORE, 'readonly');
      const store = tx.objectStore(HADITH_IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        resolve(Array.isArray(req.result) ? (req.result as HadithRecord[]) : []);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveHadithRecordsToDb(
  records: HadithRecord[]
): Promise<void> {
  if (records.length === 0) return;
  const db = await openHadithDb();
  for (let offset = 0; offset < records.length; offset += IDB_WRITE_BATCH_SIZE) {
    const batch = records.slice(offset, offset + IDB_WRITE_BATCH_SIZE);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HADITH_IDB_STORE, 'readwrite');
      const store = tx.objectStore(HADITH_IDB_STORE);
      for (const rec of batch) {
        store.put(rec);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('فشل حفظ الأحاديث محلياً.'));
    });
  }
}

export async function deleteHadithBookFromDb(bookId: string): Promise<void> {
  const db = await openHadithDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(HADITH_IDB_STORE, 'readwrite');
    const store = tx.objectStore(HADITH_IDB_STORE);
    const index = store.index('bookId');
    const req = index.openCursor(IDBKeyRange.only(bookId));
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('فشل حذف الكتاب من القاعدة.'));
  });
}

export async function clearAllHadithRecordsFromDb(): Promise<void> {
  const db = await openHadithDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(HADITH_IDB_STORE, 'readwrite');
    tx.objectStore(HADITH_IDB_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('فشل مسح قاعدة الأحاديث.'));
  });
}
