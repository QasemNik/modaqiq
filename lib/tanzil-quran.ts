import fs from 'node:fs';
import path from 'node:path';
import {
  buildQuranCorpusFromText,
  detectUnmarkedQuranQuotesWithCorpus,
  LOCAL_QURAN_DB_RELATIVE_PATH,
  normalizeQuranSkeleton,
  ParagraphTanzilReport,
  QuranCorpusIndex,
  SURAH_NAMES_AR,
  TanzilVerificationResult,
  TanzilVerse,
  verifyParagraphsQuranSpansWithCorpus,
  verifyQuranQuoteWithCorpus,
} from './quran-engine';

export {
  buildQuranCorpusFromText,
  LOCAL_QURAN_DB_RELATIVE_PATH,
  normalizeQuranSkeleton,
  SURAH_NAMES_AR,
};
export type {
  ParagraphTanzilReport,
  QuranCorpusIndex,
  TanzilVerificationResult,
  TanzilVerse,
};

let cachedServerCorpus: QuranCorpusIndex | null = null;

function getLocalQuranCorpus(): QuranCorpusIndex {
  if (cachedServerCorpus) return cachedServerCorpus;

  // Strictly use the user-provided local Quran database file — zero external network requests.
  const dbPath = path.join(
    process.cwd(),
    'public',
    'assets',
    'aistudio',
    'quran-simple-min_72292478.txt'
  );

  if (!fs.existsSync(dbPath)) {
    throw new Error(
      'ملف قاعدة بيانات القرآن المحلية المعتمدة غير موجود على الخادم (public/assets/aistudio/quran-simple-min_72292478.txt).'
    );
  }

  cachedServerCorpus = buildQuranCorpusFromText(fs.readFileSync(dbPath, 'utf8'));
  return cachedServerCorpus;
}

export function verifyQuranQuote(rawSpan: string): TanzilVerificationResult {
  return verifyQuranQuoteWithCorpus(rawSpan, getLocalQuranCorpus());
}

export function detectUnmarkedQuranQuotes(
  paragraphText: string
): TanzilVerificationResult[] {
  return detectUnmarkedQuranQuotesWithCorpus(paragraphText, getLocalQuranCorpus());
}

export function verifyParagraphsQuranSpans(
  paragraphs: Array<{ id: string; text: string }>
): {
  reports: ParagraphTanzilReport[];
  summary: {
    totalSpans: number;
    exactCount: number;
    partialCount: number;
    mismatchCount: number;
    notFoundCount: number;
    unmarkedCount: number;
    dbDiffCount: number;
  };
} {
  return verifyParagraphsQuranSpansWithCorpus(paragraphs, getLocalQuranCorpus());
}
