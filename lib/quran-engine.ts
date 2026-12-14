export interface TanzilVerse {
  index: number;
  surah: number;
  ayah: number;
  simpleText: string;
  uthmaniText: string;
  skeleton: string;
  words: string[];
  simpleTokens: string[];
  tokenOrigIdx: number[];
}

export interface TanzilVerificationResult {
  spanText: string;
  status: 'exact' | 'partial_exact' | 'mismatch' | 'not_found' | 'unmarked';
  /** True when the verse was detected in plain prose outside ﴿ ﴾ brackets */
  detectedUnmarked?: boolean;
  /** True when the quote's exact characters/diacritics match the attached local Quran DB */
  textMatchesDatabase?: boolean;
  surahNumber?: number;
  surahName?: string;
  ayahStart?: number;
  ayahEnd?: number;
  canonicalReference?: string;
  matchedSimpleText?: string;
  matchedUthmaniText?: string;
  suggestedSpan?: string;
  similarity: number;
  matchCount?: number;
  missingWords?: string[];
  extraWords?: string[];
}

export const LOCAL_QURAN_DB_RELATIVE_PATH =
  '/assets/aistudio/quran-simple-min_72292478.txt';

export const SURAH_NAMES_AR: Record<number, string> = {
  1: 'الفاتحة', 2: 'البقرة', 3: 'آل عمران', 4: 'النساء', 5: 'المائدة',
  6: 'الأنعام', 7: 'الأعراف', 8: 'الأنفال', 9: 'التوبة', 10: 'يونس',
  11: 'هود', 12: 'يوسف', 13: 'الرعد', 14: 'إبراهيم', 15: 'الحجر',
  16: 'النحل', 17: 'الإسراء', 18: 'الكهف', 19: 'مريم', 20: 'طه',
  21: 'الأنبياء', 22: 'الحج', 23: 'المؤمنون', 24: 'النور', 25: 'الفرقان',
  26: 'الشعراء', 27: 'النمل', 28: 'القصص', 29: 'العنكبوت', 30: 'الروم',
  31: 'لقمان', 32: 'السجدة', 33: 'الأحزاب', 34: 'سبأ', 35: 'فاطر',
  36: 'يس', 37: 'الصافات', 38: 'ص', 39: 'الزمر', 40: 'غافر',
  41: 'فصلت', 42: 'الشورى', 43: 'الزخرف', 44: 'الدخان', 45: 'الجاثية',
  46: 'الأحقاف', 47: 'محمد', 48: 'الفتح', 49: 'الحجرات', 50: 'ق',
  51: 'الذاريات', 52: 'الطور', 53: 'النجم', 54: 'القمر', 55: 'الرحمن',
  56: 'الواقعة', 57: 'الحديد', 58: 'المجادلة', 59: 'الحشر', 60: 'الممتحنة',
  61: 'الصف', 62: 'الجمعة', 63: 'المنافقون', 64: 'التغابن', 65: 'الطلاق',
  66: 'التحريم', 67: 'الملك', 68: 'القلم', 69: 'الحاقة', 70: 'المعارج',
  71: 'نوح', 72: 'الجن', 73: 'المزمل', 74: 'المدثر', 75: 'القيامة',
  76: 'الإنسان', 77: 'المرسلات', 78: 'النبأ', 79: 'النازعات', 80: 'عبس',
  81: 'التكوير', 82: 'الانفطار', 83: 'المطففين', 84: 'الانشقاق', 85: 'البروج',
  86: 'الطارق', 87: 'الأعلى', 88: 'الغاشية', 89: 'الفجر', 90: 'البلد',
  91: 'الشمس', 92: 'الليل', 93: 'الضحى', 94: 'الشرح', 95: 'التين',
  96: 'العلق', 97: 'القدر', 98: 'البينة', 99: 'الزلزلة', 100: 'العاديات',
  101: 'القارعة', 102: 'التكاثر', 103: 'العصر', 104: 'الهمزة', 105: 'الفيل',
  106: 'قريش', 107: 'الماعون', 108: 'الكوثر', 109: 'الكافرون', 110: 'النصر',
  111: 'المسد', 112: 'الإخلاص', 113: 'الفلق', 114: 'الناس',
};

const ARABIC_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

function toArabicIndic(num: number): string {
  return String(num).replace(/\d/g, (d) => ARABIC_INDIC_DIGITS[Number(d)] ?? d);
}

const OPEN_TAA_TO_MARBUTA_MAP: Record<string, string> = {
  رحمت: 'رحمه',
  نعمت: 'نعمه',
  سنت: 'سنه',
  شجرت: 'شجره',
  امرات: 'امراه',
  بقيت: 'بقيه',
  قرت: 'قره',
  فطرت: 'فطره',
  لعنت: 'لعنه',
  معصيت: 'معصيه',
  كلمت: 'كلمه',
  ابنت: 'ابنه',
  غيابت: 'غيابه',
  جمالت: 'جماله',
  بينت: 'بينه',
};

const DIRECT_ORTHOGRAPHY_EQUIV_MAP: Record<string, string> = {
  الرحمان: 'الرحمن',
  بالرحمان: 'بالرحمن',
  للرحمان: 'للرحمن',
  والرحمان: 'والرحمن',
  السموات: 'السماوات',
  والسموات: 'والسماوات',
  بالسموات: 'بالسماوات',
  للسموات: 'للسماوات',
  سموات: 'سماوات',
  الصلوه: 'الصلاه',
  بالصلوه: 'بالصلاه',
  والصلوه: 'والصلاه',
  للصلوه: 'للصلاه',
  صلوه: 'صلاه',
  الزكوه: 'الزكاه',
  بالزكوه: 'بالزكاه',
  والزكوه: 'والزكاه',
  زكوه: 'زكاه',
  الحيوه: 'الحياه',
  بالحيوه: 'بالحياه',
  والحيوه: 'والحياه',
  لحيوه: 'لحياه',
  حيوه: 'حياه',
  الربوا: 'الربا',
  الرباا: 'الربا',
  والربوا: 'والربا',
  بالربوا: 'بالربا',
  ربوا: 'ربا',
  رباا: 'ربا',
  مشكوه: 'مشكاه',
  كمشكوه: 'كمشكاه',
  الغدوه: 'الغداه',
  بالغدوه: 'بالغداه',
  النجوه: 'النجاه',
  منوه: 'مناه',
  داود: 'داوود',
  وداود: 'وداوود',
  لداود: 'لداوود',
  ابرهيم: 'ابراهيم',
  وابرهيم: 'وابراهيم',
  لابرهيم: 'لابراهيم',
  اسمعيل: 'اسماعيل',
  واسمعيل: 'واسماعيل',
  اسحق: 'اسحاق',
  واسحق: 'واسحاق',
  سليمن: 'سليمان',
  وسليمن: 'وسليمان',
  لسليمن: 'لسليمان',
  هرون: 'هارون',
  وهرون: 'وهارون',
  المليكه: 'الملايكه',
  والمليكه: 'والملايكه',
  بالمليكه: 'بالملايكه',
  للمليكه: 'للملايكه',
  مليكه: 'ملايكه',
};

function canonicalizeSkeletonWord(word: string): string {
  const direct = DIRECT_ORTHOGRAPHY_EQUIV_MAP[word];
  if (direct) return direct;

  // Defective-alef forms (from Uthmani dagger alef \u0670 -> ا vs plain Arabic omission)
  if (word.includes('ذالك')) {
    const fixed = word.replace(/^([وفبكلأ]?)ذالك(م|ما|ن)?$/, '$1ذلك$2');
    if (fixed !== word) return fixed;
  }
  if (word.includes('اولايك')) {
    const fixed = word.replace(/^([وفأ]?)اولايك(م)?$/, '$1اوليك$2');
    if (fixed !== word) return fixed;
  }
  if (word.includes('لاكن')) {
    const fixed = word.replace(/^([وف]?)لاكن(ي|ه|هم|كم|نا|ا)?$/, '$1لكن$2');
    if (fixed !== word) return fixed;
  }
  if (word.includes('هاذ')) {
    const fixed = word.replace(/^([وفبكلأ]{0,3})هاذ([اهن])$/, '$1هذ$2');
    if (fixed !== word) return fixed;
  }
  if (word.includes('هاولا')) {
    const fixed = word.replace(/^([وفأ]?)هاولا$/, '$1هولا');
    if (fixed !== word) return fixed;
  }
  if (word.includes('هاكذا')) {
    const fixed = word.replace(/^([وفأ]?)هاكذا$/, '$1هكذا');
    if (fixed !== word) return fixed;
  }
  if (word.includes('الاه')) {
    const fixed = word.replace(/^([وفأ]?)الاه(ك|كم|ه|نا|ين|ا)?$/, '$1اله$2');
    if (fixed !== word) return fixed;
  }

  // Quranic open-taa <-> tied-taa equivalence (e.g. نعمت <-> نعمة, رحمت <-> رحمة)
  const openTaaDirect = OPEN_TAA_TO_MARBUTA_MAP[word];
  if (openTaaDirect) return openTaaDirect;
  if (word.length >= 5 && /^[وفبلك]/.test(word)) {
    const rest = word.slice(1);
    const openTaaRest = OPEN_TAA_TO_MARBUTA_MAP[rest];
    if (openTaaRest) return `${word[0]}${openTaaRest}`;
  }

  return word;
}

/**
 * Normalizes Arabic / Quranic text into a canonical consonant skeleton
 * for deterministic matching against the local bundled Quran database.
 * Handles both Imla'i / Simple-Min and Uthmani (Noor / Shamela / KFGQPC) orthographies.
 */
export function normalizeQuranSkeleton(input: string): string {
  const preNormalized = input
    .normalize('NFC')
    // Strip invisible BiDi and zero-width formatting marks
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    // Separate Uthmani joined vocative يَٰٓ / يَٰ before next word (e.g., يَٰٓأَيُّهَا -> يا أيها, يَٰقَوْمِ -> يا قوم)
    .replace(
      /(^|\s)ي[\u064E]?\u0670[\u0653]?(?=[\u0621-\u064A\u0671])/g,
      '$1يا '
    )
    // Separate Uthmani joined هَٰٓأَنتُم -> ها أنتم
    .replace(
      /(^|\s)ه[\u064E]?\u0670[\u0653]?(?=[أا][\u064E]?نت)/g,
      '$1ها '
    )
    // Convert Uthmani waw + dagger alef before ة/ا (الصَّلَوٰةَ, الزَّكَوٰةَ, الحَيَوٰةَ, الرِّبَوٰا) to alef
    // while keeping plural وَٰت (السَّمَٰوَٰتِ, صَلَوَٰتٍ) as وات via the subsequent dagger-alef -> alef rule
    .replace(/و[\u064B-\u0652]*\u0670(?=[ةا])/g, 'ا')
    // Convert Uthmani small yeh (e.g., إِبْرَٰهِـۧمَ) to regular yeh
    .replace(/\u0640?[\u06E6\u06E7]/g, 'ي')
    // Strip dagger alef when it merely marks alif maqsura (علىٰ) or follows regular alef
    .replace(/([ىا])\u0670/g, '$1')
    // Convert remaining medial Uthmani dagger alef (الكِتَٰبُ, السَّمَٰوَٰتِ, الصَّٰلِحَٰتِ) to regular alef
    .replace(/\u0670/g, 'ا')
    // Attach separated interrogative hamza (e.g., «أَ فَلَا» -> «أفلا») even right after brackets/quotes/punctuation
    .replace(
      /(^|[\s﴿﴾()[\]{}«»""“”:،,])أ[\u064B-\u0652]?\s+(?=[\u0621-\u064A\u0671\u06A9\u06CC])/g,
      '$1أ'
    )
    // Attach separated conjunction waw (e.g., «وَ إِنَّا» -> «وإنا») even right after brackets/quotes/punctuation
    .replace(
      /(^|[\s﴿﴾()[\]{}«»""“”:،,])و[\u064B-\u0652]?\s+(?=[\u0621-\u064A\u0671\u06A9\u06CC])/g,
      '$1و'
    )
    // Normalize Alef Wasla & Hamza forms
    .replace(/[أإآٱ]/g, 'ا')
    // Remove diacritics, Quranic pause marks, tatweel, small high letters
    .replace(/[\u0610-\u061A\u064B-\u065F\u06D6-\u06ED\u0640\u06E5]/g, '')
    // Normalize Alif Maqsurah / Persian Yeh / Hamza carriers
    .replace(/[ىيیئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ة/g, 'ه')
    .replace(/ک/g, 'ك')
    // Remove standalone hamza & non-Arabic punctuation/numbers/brackets
    .replace(/ء/g, '')
    .replace(/[^\u0621-\u064A\s]/g, ' ')
    // Split joined ياأيها / هاأنتم if written without space
    .replace(/(^|\s)يا(?:ا)?يها(?=$|\s)/g, '$1يا ايها')
    .replace(/(^|\s)ها(?:ا)?نتم(?=$|\s)/g, '$1ها انتم')
    .replace(/\s+/g, ' ')
    .trim();

  if (!preNormalized) return '';
  return preNormalized
    .split(' ')
    .map(canonicalizeSkeletonWord)
    .join(' ');
}

function normalizeForExactDbComparison(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/\s*\(\s*\*\s*\)\s*/g, ' (*) ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface QuranCorpusIndex {
  verses: TanzilVerse[];
  wordIndex: Map<string, number[]>;
  bigramIndex: Map<string, number[]>;
  exactSkeletonIndex: Map<string, number[]>;
}

function stripLeadingBasmala(
  surah: number,
  ayah: number,
  text: string
): string {
  if (surah === 1 || surah === 9 || ayah !== 1) return text;
  const tokens = text.split(/\s+/);
  if (tokens.length > 4) {
    const firstFourSkeleton = normalizeQuranSkeleton(tokens.slice(0, 4).join(' '));
    if (firstFourSkeleton === 'بسم الله الرحمن الرحيم') {
      return tokens.slice(4).join(' ').trim();
    }
  }
  return text;
}

function parseQuranDatabaseLines(raw: string): Map<string, string> {
  const map = new Map<string, string>();
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('|');
    if (parts.length < 3) continue;
    const surah = Number(parts[0]);
    const ayah = Number(parts[1]);
    if (!Number.isInteger(surah) || !Number.isInteger(ayah)) continue;
    const rawText = parts.slice(2).join('|').trim();
    const text = stripLeadingBasmala(surah, ayah, rawText);
    if (text) {
      map.set(`${surah}:${ayah}`, text);
    }
  }
  return map;
}

export function buildQuranCorpusFromText(rawDatabaseText: string): QuranCorpusIndex {
  const verseMap = parseQuranDatabaseLines(rawDatabaseText);

  const verses: TanzilVerse[] = [];
  const wordIndex = new Map<string, number[]>();
  const bigramIndex = new Map<string, number[]>();
  const exactSkeletonIndex = new Map<string, number[]>();

  let idx = 0;
  for (const [key, simpleText] of verseMap.entries()) {
    const [sStr, aStr] = key.split(':');
    const surah = Number(sStr);
    const ayah = Number(aStr);

    const words: string[] = [];
    const simpleTokens: string[] = [];
    const tokenOrigIdx: number[] = [];
    const rawTokens = simpleText.split(/\s+/);
    for (let tIdx = 0; tIdx < rawTokens.length; tIdx++) {
      const rawTok = rawTokens[tIdx];
      if (!rawTok) continue;
      const tokSkeleton = normalizeQuranSkeleton(rawTok);
      if (!tokSkeleton) continue;
      for (const part of tokSkeleton.split(' ')) {
        if (!part) continue;
        words.push(part);
        simpleTokens.push(rawTok);
        tokenOrigIdx.push(tIdx);
      }
    }
    const skeleton = words.join(' ');

    verses.push({
      index: idx,
      surah,
      ayah,
      simpleText,
      uthmaniText: simpleText,
      skeleton,
      words,
      simpleTokens,
      tokenOrigIdx,
    });

    if (skeleton) {
      const exactList = exactSkeletonIndex.get(skeleton);
      if (exactList) exactList.push(idx);
      else exactSkeletonIndex.set(skeleton, [idx]);
    }

    const seenWords = new Set<string>();
    const seenBigrams = new Set<string>();
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (w.length >= 2 && !seenWords.has(w)) {
        seenWords.add(w);
        const list = wordIndex.get(w);
        if (list) list.push(idx);
        else wordIndex.set(w, [idx]);
      }
      if (i + 1 < words.length) {
        const bg = `${w} ${words[i + 1]}`;
        if (!seenBigrams.has(bg)) {
          seenBigrams.add(bg);
          const list = bigramIndex.get(bg);
          if (list) list.push(idx);
          else bigramIndex.set(bg, [idx]);
        }
      }
    }
    idx++;
  }

  return { verses, wordIndex, bigramIndex, exactSkeletonIndex };
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function similarityRatio(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshteinDistance(a, b) / maxLen;
}

function formatCanonicalReference(
  surah: number,
  ayahStart: number,
  ayahEnd: number,
  matchCount = 1
): string {
  const surahName = SURAH_NAMES_AR[surah] ?? `رقم ${toArabicIndic(surah)}`;
  const repeatNote =
    matchCount > 1 ? ` (وتكرّرت في ${toArabicIndic(matchCount)} مواضع)` : '';
  if (ayahStart === ayahEnd) {
    return `سورة ${surahName}، الآية ${toArabicIndic(ayahStart)}${repeatNote}.`;
  }
  return `سورة ${surahName}، الآيات ${toArabicIndic(ayahStart)}-${toArabicIndic(ayahEnd)}${repeatNote}.`;
}

function computeWordDiffSummary(
  inputWords: string[],
  targetWords: string[]
): { missingWords: string[]; extraWords: string[] } {
  const inputCounts = new Map<string, number>();
  for (const w of inputWords) inputCounts.set(w, (inputCounts.get(w) ?? 0) + 1);

  const targetCounts = new Map<string, number>();
  for (const w of targetWords) targetCounts.set(w, (targetCounts.get(w) ?? 0) + 1);

  const missingWords: string[] = [];
  for (const [w, count] of targetCounts.entries()) {
    const diff = count - (inputCounts.get(w) ?? 0);
    if (diff > 0) missingWords.push(w);
  }

  const extraWords: string[] = [];
  for (const [w, count] of inputCounts.entries()) {
    const diff = count - (targetCounts.get(w) ?? 0);
    if (diff > 0) extraWords.push(w);
  }

  return { missingWords: missingWords.slice(0, 6), extraWords: extraWords.slice(0, 6) };
}

interface CandidateMatch {
  startIdx: number;
  endIdx: number;
  combinedSkeleton: string;
  combinedSimple: string;
  combinedUthmani: string;
  suggestedSimpleSlice?: string;
  similarity: number;
  isExact: boolean;
  isPartialExact: boolean;
  matchCount: number;
}

function sliceSimpleTokens(
  verse: TanzilVerse,
  start: number,
  endExclusive: number
): string {
  const out: string[] = [];
  let prevOrigIdx = -1;
  for (let i = start; i < endExclusive && i < verse.simpleTokens.length; i++) {
    const origIdx = verse.tokenOrigIdx[i];
    if (origIdx === prevOrigIdx) continue;
    prevOrigIdx = origIdx;
    out.push(verse.simpleTokens[i]);
  }
  return out.join(' ').trim();
}

function sliceSimpleTokensAcrossSpan(
  corpus: QuranCorpusIndex,
  startIdx: number,
  endIdx: number,
  flatWordStart: number,
  wordLen: number
): string {
  const parts: string[] = [];
  let remainingSkip = flatWordStart;
  let remainingTake = wordLen;

  for (let vIdx = startIdx; vIdx <= endIdx && remainingTake > 0; vIdx++) {
    const v = corpus.verses[vIdx];
    if (remainingSkip >= v.words.length) {
      remainingSkip -= v.words.length;
      continue;
    }
    const localStart = remainingSkip;
    const takeHere = Math.min(remainingTake, v.words.length - localStart);
    const slice = sliceSimpleTokens(v, localStart, localStart + takeHere);
    if (slice) parts.push(slice);
    remainingSkip = 0;
    remainingTake -= takeHere;
  }

  return parts.join(' (*) ').trim();
}

function findExactSubsequenceStart(
  haystack: string[],
  needle: string[],
  fromIndex = 0
): number {
  if (needle.length === 0 || needle.length > haystack.length) return -1;
  const limit = haystack.length - needle.length;
  for (let i = fromIndex; i <= limit; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

function findBestCandidateForSkeleton(
  querySkeleton: string,
  corpus: QuranCorpusIndex,
  rawInnerNormalized = ''
): CandidateMatch | null {
  // 1. Exact full-verse match (prefer an occurrence whose exact diacritics match the user's quote)
  const exactHits = corpus.exactSkeletonIndex.get(querySkeleton);
  if (exactHits && exactHits.length > 0) {
    let chosenIdx = exactHits[0];
    if (rawInnerNormalized && exactHits.length > 1) {
      for (const hitIdx of exactHits) {
        if (
          normalizeForExactDbComparison(corpus.verses[hitIdx].simpleText) ===
          rawInnerNormalized
        ) {
          chosenIdx = hitIdx;
          break;
        }
      }
    }
    const v = corpus.verses[chosenIdx];
    return {
      startIdx: v.index,
      endIdx: v.index,
      combinedSkeleton: v.skeleton,
      combinedSimple: v.simpleText,
      combinedUthmani: v.uthmaniText,
      similarity: 1,
      isExact: true,
      isPartialExact: false,
      matchCount: exactHits.length,
    };
  }

  const queryWords = querySkeleton.split(' ').filter(Boolean);
  if (queryWords.length === 0) return null;

  // 2. Single-word partial quote inside ﴿ ﴾ (e.g., ﴿كَالْمُهْلِ﴾ or ﴿الْحِكْمَةِ﴾)
  if (queryWords.length === 1) {
    const word = queryWords[0];
    if (word.length < 2) return null;
    const hits = corpus.wordIndex.get(word);
    if (!hits || hits.length === 0) return null;

    let bestIdx = hits[0];
    let bestSlice = '';
    let bestRawSim = -1;
    const scanLimit = Math.min(hits.length, 250);

    for (let h = 0; h < scanLimit; h++) {
      const v = corpus.verses[hits[h]];
      let pos = findExactSubsequenceStart(v.words, queryWords, 0);
      while (pos >= 0) {
        const slice = sliceSimpleTokens(v, pos, pos + 1);
        const normSlice = normalizeForExactDbComparison(slice);
        if (rawInnerNormalized && normSlice === rawInnerNormalized) {
          return {
            startIdx: v.index,
            endIdx: v.index,
            combinedSkeleton: v.skeleton,
            combinedSimple: v.simpleText,
            combinedUthmani: v.uthmaniText,
            suggestedSimpleSlice: slice,
            similarity: 0.99,
            isExact: false,
            isPartialExact: true,
            matchCount: hits.length,
          };
        }
        const sim = rawInnerNormalized
          ? similarityRatio(rawInnerNormalized, normSlice)
          : 0;
        if (!bestSlice || sim > bestRawSim) {
          bestIdx = v.index;
          bestSlice = slice;
          bestRawSim = sim;
        }
        pos = findExactSubsequenceStart(v.words, queryWords, pos + 1);
      }
    }

    const chosen = corpus.verses[bestIdx];
    return {
      startIdx: chosen.index,
      endIdx: chosen.index,
      combinedSkeleton: chosen.skeleton,
      combinedSimple: chosen.simpleText,
      combinedUthmani: chosen.uthmaniText,
      suggestedSimpleSlice: bestSlice || chosen.simpleText,
      similarity: 0.99,
      isExact: false,
      isPartialExact: true,
      matchCount: hits.length,
    };
  }

  // 3. Direct 2-word partial quote fast-path (e.g., ﴿يَشْوِي الْوُجُوهَ﴾, ﴿رَبِّ الْعَالَمِينَ﴾)
  if (queryWords.length === 2) {
    const bgHits = corpus.bigramIndex.get(querySkeleton);
    if (bgHits && bgHits.length > 0) {
      let bestIdx = bgHits[0];
      let bestSlice = '';
      let bestRawSim = -1;
      const scanLimit = Math.min(bgHits.length, 250);

      for (let h = 0; h < scanLimit; h++) {
        const v = corpus.verses[bgHits[h]];
        let pos = findExactSubsequenceStart(v.words, queryWords, 0);
        while (pos >= 0) {
          const slice = sliceSimpleTokens(v, pos, pos + 2);
          const normSlice = normalizeForExactDbComparison(slice);
          if (rawInnerNormalized && normSlice === rawInnerNormalized) {
            return {
              startIdx: v.index,
              endIdx: v.index,
              combinedSkeleton: v.skeleton,
              combinedSimple: v.simpleText,
              combinedUthmani: v.uthmaniText,
              suggestedSimpleSlice: slice,
              similarity: 0.99,
              isExact: false,
              isPartialExact: true,
              matchCount: bgHits.length,
            };
          }
          const sim = rawInnerNormalized
            ? similarityRatio(rawInnerNormalized, normSlice)
            : 0;
          if (!bestSlice || sim > bestRawSim) {
            bestIdx = v.index;
            bestSlice = slice;
            bestRawSim = sim;
          }
          pos = findExactSubsequenceStart(v.words, queryWords, pos + 1);
        }
      }

      const chosen = corpus.verses[bestIdx];
      return {
        startIdx: chosen.index,
        endIdx: chosen.index,
        combinedSkeleton: chosen.skeleton,
        combinedSimple: chosen.simpleText,
        combinedUthmani: chosen.uthmaniText,
        suggestedSimpleSlice: bestSlice || chosen.simpleText,
        similarity: 0.99,
        isExact: false,
        isPartialExact: true,
        matchCount: bgHits.length,
      };
    }
  }

  // 4. Multi-word & cross-ayah candidate retrieval
  const scores = new Map<number, number>();
  for (let i = 0; i < queryWords.length - 1; i++) {
    const bg = `${queryWords[i]} ${queryWords[i + 1]}`;
    const hits = corpus.bigramIndex.get(bg);
    if (hits && hits.length <= 600) {
      for (const vIdx of hits) {
        scores.set(vIdx, (scores.get(vIdx) ?? 0) + 3);
      }
    }
  }

  if (scores.size < 16) {
    for (const w of queryWords) {
      if (w.length < 2) continue;
      const hits = corpus.wordIndex.get(w);
      if (hits && hits.length <= 700) {
        for (const vIdx of hits) {
          scores.set(vIdx, (scores.get(vIdx) ?? 0) + 1);
        }
      }
    }
  }

  if (scores.size === 0) return null;

  const topStarts = Array.from(scores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 60)
    .map(([vIdx]) => vIdx);

  let best: CandidateMatch | null = null;
  let bestPartialRawSim = -1;
  let partialExactHits = 0;

  for (const startIdx of topStarts) {
    const startVerse = corpus.verses[startIdx];
    let combinedSkeleton = '';
    const combinedWords: string[] = [];
    const simpleParts: string[] = [];
    const uthmaniParts: string[] = [];

    for (let span = 0; span < 12 && startIdx + span < corpus.verses.length; span++) {
      const v = corpus.verses[startIdx + span];
      if (v.surah !== startVerse.surah) break;

      combinedSkeleton = combinedSkeleton
        ? `${combinedSkeleton} ${v.skeleton}`
        : v.skeleton;
      for (const w of v.words) combinedWords.push(w);
      simpleParts.push(v.simpleText);
      uthmaniParts.push(v.uthmaniText);

      if (combinedSkeleton === querySkeleton) {
        return {
          startIdx,
          endIdx: startIdx + span,
          combinedSkeleton,
          combinedSimple: simpleParts.join(' (*) '),
          combinedUthmani: uthmaniParts.join(' (*) '),
          similarity: 1,
          isExact: true,
          isPartialExact: false,
          matchCount: 1,
        };
      }

      if (
        queryWords.length >= 2 &&
        (` ${combinedSkeleton} `).includes(` ${querySkeleton} `)
      ) {
        const wStart = findExactSubsequenceStart(combinedWords, queryWords);
        // Only accept a cross-ayah partial match when it actually starts inside startVerse
        if (wStart >= 0 && wStart < startVerse.words.length) {
          partialExactHits += 1;
          const exactSimpleSlice =
            span === 0
              ? sliceSimpleTokens(v, wStart, wStart + queryWords.length)
              : sliceSimpleTokensAcrossSpan(
                  corpus,
                  startIdx,
                  startIdx + span,
                  wStart,
                  queryWords.length
                );
          const normSlice = normalizeForExactDbComparison(exactSimpleSlice);
          const rawSim = rawInnerNormalized
            ? normSlice === rawInnerNormalized
              ? 1
              : similarityRatio(rawInnerNormalized, normSlice)
            : 0;
          const cand: CandidateMatch = {
            startIdx,
            endIdx: startIdx + span,
            combinedSkeleton,
            combinedSimple: simpleParts.join(' (*) '),
            combinedUthmani: uthmaniParts.join(' (*) '),
            suggestedSimpleSlice: exactSimpleSlice || simpleParts.join(' (*) '),
            similarity: 0.99,
            isExact: false,
            isPartialExact: true,
            matchCount: partialExactHits,
          };
          if (
            !best ||
            cand.similarity > best.similarity ||
            (best.isPartialExact && rawSim > bestPartialRawSim)
          ) {
            best = cand;
            bestPartialRawSim = rawSim;
          } else if (best.isPartialExact) {
            best.matchCount = partialExactHits;
          }
        }
      }

      const lenRatio =
        Math.min(combinedSkeleton.length, querySkeleton.length) /
        Math.max(combinedSkeleton.length, querySkeleton.length);

      if (lenRatio >= 0.65) {
        const sim = similarityRatio(querySkeleton, combinedSkeleton);
        if (sim >= 0.78 && (!best || sim > best.similarity)) {
          best = {
            startIdx,
            endIdx: startIdx + span,
            combinedSkeleton,
            combinedSimple: simpleParts.join(' (*) '),
            combinedUthmani: uthmaniParts.join(' (*) '),
            similarity: sim,
            isExact: false,
            isPartialExact: false,
            matchCount: 1,
          };
        }
      }

      if (
        span === 0 &&
        queryWords.length >= 2 &&
        v.words.length > queryWords.length &&
        v.words.length <= 160
      ) {
        const minFuzzySim = queryWords.length >= 4 ? 0.82 : 0.85;
        const winSize = queryWords.length;
        for (let wStart = 0; wStart <= v.words.length - winSize; wStart++) {
          const slice = v.words.slice(wStart, wStart + winSize).join(' ');
          const sim = similarityRatio(querySkeleton, slice);
          if (sim >= minFuzzySim && (!best || sim > best.similarity)) {
            const simpleSlice = sliceSimpleTokens(v, wStart, wStart + winSize);
            best = {
              startIdx,
              endIdx: startIdx,
              combinedSkeleton: slice,
              combinedSimple: v.simpleText,
              combinedUthmani: v.uthmaniText,
              suggestedSimpleSlice: simpleSlice || v.simpleText,
              similarity: sim,
              isExact: false,
              isPartialExact: sim === 1,
              matchCount: 1,
            };
          }
        }
      }

      if (combinedSkeleton.length > querySkeleton.length * 1.45) break;
    }
  }

  return best;
}

const ELLIPSIS_SPLIT_RE = /(?:\.{2,}|…+)/;

function verifyEllipsisQuoteWithCorpus(
  rawSpan: string,
  inner: string,
  corpus: QuranCorpusIndex
): TanzilVerificationResult | null {
  const rawParts = inner
    .split(ELLIPSIS_SPLIT_RE)
    .map((p) => p.trim())
    .filter(Boolean);
  if (rawParts.length < 2 || rawParts.length > 4) return null;

  const partSkeletons = rawParts.map((p) => normalizeQuranSkeleton(p));
  if (partSkeletons.some((sk) => !sk)) return null;

  // Match the longest segment first to anchor the verse/surah
  let anchorIdx = 0;
  for (let i = 1; i < partSkeletons.length; i++) {
    if (partSkeletons[i].length > partSkeletons[anchorIdx].length) {
      anchorIdx = i;
    }
  }

  const anchorCand = findBestCandidateForSkeleton(
    partSkeletons[anchorIdx],
    corpus,
    normalizeForExactDbComparison(rawParts[anchorIdx])
  );
  if (!anchorCand || (!anchorCand.isExact && !anchorCand.isPartialExact)) {
    return null;
  }

  const anchorVerse = corpus.verses[anchorCand.startIdx];
  const minV = Math.max(0, anchorCand.startIdx - 3);
  const maxV = Math.min(corpus.verses.length - 1, anchorCand.endIdx + 3);
  const windowVerses: TanzilVerse[] = [];
  for (let i = minV; i <= maxV; i++) {
    if (corpus.verses[i].surah === anchorVerse.surah) {
      windowVerses.push(corpus.verses[i]);
    }
  }

  const flatWords: string[] = [];
  const flatVerseIndices: number[] = [];
  for (const v of windowVerses) {
    for (const w of v.words) {
      flatWords.push(w);
      flatVerseIndices.push(v.index);
    }
  }

  let searchCursor = 0;
  let firstMatchedVerseIdx = -1;
  let lastMatchedVerseIdx = -1;
  const canonicalParts: string[] = [];
  let allPartsMatchDb = true;

  for (let i = 0; i < partSkeletons.length; i++) {
    const segWords = partSkeletons[i].split(' ').filter(Boolean);
    const pos = findExactSubsequenceStart(flatWords, segWords, searchCursor);
    if (pos < 0) return null;
    searchCursor = pos + segWords.length;

    const segStartVIdx = flatVerseIndices[pos];
    const segEndVIdx = flatVerseIndices[pos + segWords.length - 1];
    if (firstMatchedVerseIdx === -1) firstMatchedVerseIdx = segStartVIdx;
    lastMatchedVerseIdx = segEndVIdx;

    // Find flat offset relative to segStartVIdx
    let offsetInStart = 0;
    for (let k = pos - 1; k >= 0 && flatVerseIndices[k] === segStartVIdx; k--) {
      offsetInStart++;
    }
    const segCanonical = sliceSimpleTokensAcrossSpan(
      corpus,
      segStartVIdx,
      segEndVIdx,
      offsetInStart,
      segWords.length
    );
    canonicalParts.push(segCanonical);
    if (
      normalizeForExactDbComparison(rawParts[i]) !==
      normalizeForExactDbComparison(segCanonical)
    ) {
      allPartsMatchDb = false;
    }
  }

  const startVerse = corpus.verses[firstMatchedVerseIdx];
  const endVerse = corpus.verses[lastMatchedVerseIdx];
  const surahName = SURAH_NAMES_AR[startVerse.surah] ?? String(startVerse.surah);
  const canonicalReference = formatCanonicalReference(
    startVerse.surah,
    startVerse.ayah,
    endVerse.ayah,
    1
  );

  const leadingEllipsis = /^\s*(?:\.{2,}|…+)/.test(inner) ? '... ' : '';
  const trailingEllipsis = /(?:\.{2,}|…+)\s*$/.test(inner) ? ' ...' : '';
  const rebuiltInner = `${leadingEllipsis}${canonicalParts.join(' ... ')}${trailingEllipsis}`;

  return {
    spanText: rawSpan,
    status: 'partial_exact',
    textMatchesDatabase: allPartsMatchDb,
    surahNumber: startVerse.surah,
    surahName,
    ayahStart: startVerse.ayah,
    ayahEnd: endVerse.ayah,
    canonicalReference,
    matchedSimpleText: startVerse.simpleText,
    matchedUthmaniText: startVerse.uthmaniText,
    suggestedSpan: allPartsMatchDb ? undefined : `﴿${rebuiltInner}﴾`,
    similarity: 0.99,
    matchCount: 1,
  };
}

export function verifyQuranQuoteWithCorpus(
  rawSpan: string,
  corpus: QuranCorpusIndex
): TanzilVerificationResult {
  const inner = rawSpan
    .replace(/^[﴿{]\s*/, '')
    .replace(/\s*[﴾}]$/, '')
    .trim();

  const cleanedInner = inner
    .replace(/\(\s*\*\s*\)/g, ' ')
    .replace(/\(\s*[0-9٠-٩۰-۹]+\s*\)/g, ' ')
    .replace(/[۞۝]/g, ' ');

  // Preserve leading/trailing ellipsis markers if the author intentionally quoted an excerpt with ...
  const hasLeadingEllipsis = /^\s*(?:\.{2,}|…+)/.test(inner);
  const hasTrailingEllipsis = /(?:\.{2,}|…+)\s*$/.test(inner);
  const innerWithoutEdgeEllipsis = inner
    .replace(/^\s*(?:\.{2,}|…+)\s*/, '')
    .replace(/\s*(?:\.{2,}|…+)\s*$/, '')
    .trim();

  // Handle internal ellipses (e.g. ﴿إِنَّا أَعْتَدْنَا ... كَالْمُهْلِ يَشْوِي الْوُجُوهَ﴾)
  if (ELLIPSIS_SPLIT_RE.test(innerWithoutEdgeEllipsis)) {
    const ellipsisResult = verifyEllipsisQuoteWithCorpus(rawSpan, inner, corpus);
    if (ellipsisResult) return ellipsisResult;
  }

  const rawInnerNormalized = normalizeForExactDbComparison(
    innerWithoutEdgeEllipsis
  );
  const querySkeleton = normalizeQuranSkeleton(cleanedInner);
  const queryWords = querySkeleton ? querySkeleton.split(' ').filter(Boolean) : [];
  if (!querySkeleton || queryWords.length === 0) {
    return {
      spanText: rawSpan,
      status: 'not_found',
      similarity: 0,
    };
  }

  let best = findBestCandidateForSkeleton(
    querySkeleton,
    corpus,
    rawInnerNormalized
  );
  let matchedWithLeadingBasmala = false;

  // Handle leading Basmala included inside ﴿ ﴾ before ayah 1 of surahs 2..114
  if (
    (!best || (!best.isExact && !best.isPartialExact)) &&
    queryWords.length > 4 &&
    queryWords.slice(0, 4).join(' ') === 'بسم الله الرحمن الرحيم'
  ) {
    const withoutBasmalaSkeleton = queryWords.slice(4).join(' ');
    const basmalaCand = findBestCandidateForSkeleton(
      withoutBasmalaSkeleton,
      corpus,
      rawInnerNormalized
    );
    if (basmalaCand && (!best || basmalaCand.similarity > best.similarity)) {
      best = basmalaCand;
      matchedWithLeadingBasmala = true;
    }
  }

  if (!best) {
    return {
      spanText: rawSpan,
      status: 'not_found',
      similarity: 0,
    };
  }

  const startVerse = corpus.verses[best.startIdx];
  const endVerse = corpus.verses[best.endIdx];
  const surahName = SURAH_NAMES_AR[startVerse.surah] ?? String(startVerse.surah);
  const canonicalReference = formatCanonicalReference(
    startVerse.surah,
    startVerse.ayah,
    endVerse.ayah,
    best.matchCount
  );

  const canonicalBasmala = corpus.verses[0]?.simpleText ?? 'بِسمِ اللَّهِ الرَّحمٰنِ الرَّحيمِ';
  const wrapWithEdgeEllipsis = (text: string) =>
    `${hasLeadingEllipsis ? '... ' : ''}${text}${hasTrailingEllipsis ? ' ...' : ''}`;

  if (best.isExact) {
    const canonicalText = matchedWithLeadingBasmala
      ? `${canonicalBasmala} ${best.combinedSimple}`
      : best.combinedSimple;
    const textMatchesDatabase =
      rawInnerNormalized === normalizeForExactDbComparison(canonicalText);
    return {
      spanText: rawSpan,
      status: 'exact',
      textMatchesDatabase,
      surahNumber: startVerse.surah,
      surahName,
      ayahStart: startVerse.ayah,
      ayahEnd: endVerse.ayah,
      canonicalReference,
      matchedSimpleText: canonicalText,
      matchedUthmaniText: best.combinedUthmani,
      suggestedSpan: textMatchesDatabase
        ? undefined
        : `﴿${wrapWithEdgeEllipsis(canonicalText)}﴾`,
      similarity: 1,
      matchCount: best.matchCount,
    };
  }

  if (best.isPartialExact) {
    const baseSlice = best.suggestedSimpleSlice ?? best.combinedSimple;
    const canonicalSlice = matchedWithLeadingBasmala
      ? `${canonicalBasmala} ${baseSlice}`
      : baseSlice;
    const textMatchesDatabase =
      rawInnerNormalized === normalizeForExactDbComparison(canonicalSlice);
    return {
      spanText: rawSpan,
      status: 'partial_exact',
      textMatchesDatabase,
      surahNumber: startVerse.surah,
      surahName,
      ayahStart: startVerse.ayah,
      ayahEnd: endVerse.ayah,
      canonicalReference,
      matchedSimpleText: best.combinedSimple,
      matchedUthmaniText: best.combinedUthmani,
      suggestedSpan: textMatchesDatabase
        ? undefined
        : `﴿${wrapWithEdgeEllipsis(canonicalSlice)}﴾`,
      similarity: 0.99,
      matchCount: best.matchCount,
    };
  }

  const effectiveQueryWords = matchedWithLeadingBasmala
    ? queryWords.slice(4)
    : queryWords;
  const { missingWords, extraWords } = computeWordDiffSummary(
    effectiveQueryWords,
    best.combinedSkeleton.split(' ')
  );
  const baseReplacement = best.suggestedSimpleSlice ?? best.combinedSimple;
  const replacementText = matchedWithLeadingBasmala
    ? `${canonicalBasmala} ${baseReplacement}`
    : baseReplacement;

  return {
    spanText: rawSpan,
    status: 'mismatch',
    textMatchesDatabase: false,
    surahNumber: startVerse.surah,
    surahName,
    ayahStart: startVerse.ayah,
    ayahEnd: endVerse.ayah,
    canonicalReference,
    matchedSimpleText: best.combinedSimple,
    matchedUthmaniText: best.combinedUthmani,
    suggestedSpan: `﴿${wrapWithEdgeEllipsis(replacementText)}﴾`,
    similarity: Number(best.similarity.toFixed(3)),
    matchCount: best.matchCount,
    missingWords,
    extraWords,
  };
}

interface ProseWordToken {
  skeleton: string;
  origStart: number;
  origEnd: number;
  breakBefore: boolean;
}

const QURAN_INTRODUCER_CUE_RE =
  /(?:قال\s+(?:الله\s+)?(?:سبحانه\s+و)?تعالى|قال\s+عز\s+(?:وجل|من\s+قائل)|قال\s+(?:سبحانه|جل\s+وعلا)|يقول\s+(?:الله\s+)?(?:سبحانه\s+و)?(?:تعالى|عز\s+وجل)|قوله\s+(?:سبحانه\s+و)?(?:تعالى|عز\s+وجل|سبحانه|جل\s+وعلا)|في\s+قوله|قوله|الآية(?:\s+الكريمة)?|آية|سورة\s+[\u0621-\u065F]+|القرآن(?:\s+الكريم)?|الكتاب\s+العزيز|كتابه\s+(?:العزيز|الكريم)|التنزيل)\s*[:،,«"“(\[{]?\s*$/;

const SHAHADA_CONTEXT_BEFORE_RE =
  /(?:أشهد|نشهد|يشهد|تشهد|شهد(?:وا|ت)?|شهادة)\s*[:،,«"“(\[{]?\s*$/;

const UNCUED_SKIP_FORMULAS = new Set([
  'بسم الله الرحمن الرحيم',
  'لا اله الا الله',
  'ان لا اله الا الله',
  'وان لا اله الا الله',
  'اشهد ان لا اله الا الله',
  'اشهد ان لا اله الا الله وحده لا شريك له',
  'لا اله الا الله وحده لا شريك له',
  'ان لا اله الا',
  'لا اله الا هو',
  'ان لا اله الا هو',
  'لا اله الا انت',
  'وحده لا شريك له',
  'لا شريك له',
  'محمد رسول الله',
  'ان شاء الله',
  'باذن الله',
  'بامر الله',
  'رب العالمين',
  'علي كل شي قدير',
  'في السماوات والارض',
  'في الدنيا والاخره',
  'هذه الحياه',
  'في هذه الحياه',
  'هذه الحياه الدنيا',
  'في هذه الحياه الدنيا',
  'في الحياه الدنيا',
  'الحياه الدنيا',
  'الحياه الدنيا والاخره',
  'من دون الله',
  'بما كانوا يعملون',
  'عما كانوا يعملون',
  'ماكثين فيه ابدا',
  'ان الله علي كل شي قدير',
  'ان الله غفور رحيم',
  'والله علي كل شي قدير',
  'ان الله سميع عليم',
  'ان الله بكل شي عليم',
  'الله رب العالمين',
  'في سبيل الله',
  'يوم القيامه',
  'الي يوم القيامه',
  'في يوم القيامه',
  'من قبل ذلك',
  'من بعد ذلك',
  'في ذلك اليوم',
  'علي كل حال',
  'في كل مكان',
  'في كل زمان',
  'في هذا العالم',
  'من اهل الكتاب',
  'اهل الكتاب',
  'لا حول ولا قوه الا بالله',
  'والله اعلم',
  'الله اعلم',
]);

// Words that cannot legally terminate an uncued partial Quran excerpt in running prose
const DANGLING_END_WORDS = new Set([
  'في',
  'من',
  'الي',
  'علي',
  'عن',
  'ان',
  'لا',
  'ما',
  'لم',
  'لن',
  'قد',
  'هل',
  'بل',
  'او',
  'ثم',
  'حتي',
  'مع',
  'عند',
  'بين',
  'الا',
  'هذا',
  'هذه',
  'ذلك',
  'تلك',
  'الذي',
  'التي',
  'الذين',
  'وهو',
  'وهي',
  'وهم',
  'فان',
  'وان',
  'بان',
  'لان',
  'كان',
  'كانت',
  'ليس',
  'غير',
  'مثل',
  'كل',
  'بعض',
  'اي',
  'اذا',
  'اذ',
  'لو',
  'لولا',
  'اما',
  'فاما',
  'وما',
  'ولا',
  'فلا',
  'انه',
  'انها',
  'انهم',
  'بانه',
  'لانه',
]);

const PREPOSITION_START_WORDS = new Set([
  'في',
  'من',
  'الي',
  'علي',
  'عن',
  'مع',
  'عند',
  'بين',
  'قبل',
  'بعد',
]);

const DEMONSTRATIVE_WORDS = new Set([
  'هذا',
  'هذه',
  'ذلك',
  'تلك',
  'هؤلاء',
  'اولئك',
]);

const NON_QURAN_PARENTHETICAL_RE =
  /^(?:ص|ع|عليه\s+السلام|عليها\s+السلام|عليهما\s+السلام|عليهم\s+السلام|رض|رضي\s+الله\s+عنه|رحمه\s+الله|قدس\s+سره|ج\s*[0-9٠-٩]+|ص\s*[0-9٠-٩]+|[0-9٠-٩\s\-–/،,:.]+)$/;

const DELIMITED_CANDIDATE_RE =
  /(\([^()]{3,450}\)|\{[^{}]{3,450}\}|\[[^[\]]{3,450}\]|«[^«»]{3,450}»|"[^"]{3,450}"|“[^“”]{3,450}”)/g;

const HARD_BOUNDARY_RE = /[.!؟؛:\n\r()[\]«»﴿﴾{}""“”–—]/;

function isIndexInsideRanges(
  start: number,
  end: number,
  ranges: Array<{ start: number; end: number }>
): boolean {
  for (const r of ranges) {
    if (start < r.end && end > r.start) return true;
  }
  return false;
}

const CUED_2WORD_SKIP = new Set([
  'في كتابه',
  'في قوله',
  'من قبل',
  'من بعد',
  'علي كل',
  'في الارض',
  'في السماء',
  'في الدنيا',
  'في الاخره',
  'من الله',
  'الي الله',
  'علي الله',
  'في الله',
  'رسول الله',
  'كتاب الله',
  'عبد الله',
  'سبيل الله',
  'يوم القيامه',
  'يوم الدين',
  'اهل البيت',
  'اهل الكتاب',
  'هذه الحياه',
  'الحياه الدنيا',
]);

function countArabicDiacritics(text: string): number {
  const matches = text.match(/[\u064B-\u0652\u0670]/g);
  return matches ? matches.length : 0;
}

function isDistinctiveTwoWordQuranExcerpt(
  bg: string,
  rawSpan: string,
  hitsCount: number,
  hasCue: boolean,
  insideHadithGuillemets: boolean,
  alignsWithVerseBoundary = false
): boolean {
  if (UNCUED_SKIP_FORMULAS.has(bg) || CUED_2WORD_SKIP.has(bg)) return false;
  const parts = bg.split(' ');
  if (parts.length !== 2) return false;
  const [w1, w2] = parts;
  const nonSpaceLen = w1.length + w2.length;

  if (hasCue) {
    return nonSpaceLen >= 7 && w1.length >= 2 && w2.length >= 3 && hitsCount <= 80;
  }

  if (insideHadithGuillemets) return false;
  if (DANGLING_END_WORDS.has(w1) || DANGLING_END_WORDS.has(w2)) return false;

  // Unmistakable Quranic rhetorical refrains like «أفلا تعقلون», «أفلا يتدبرون», «أفلا تبصرون»
  if (w1 === 'افلا' && w2.length >= 4 && hitsCount <= 40) {
    return true;
  }

  // Heavily Mushaf-vocalized 2-word Quranic excerpts aligned to a verse boundary (e.g. «أَ فَلَا تَعْقِلُونَ», «يَشْوِي الْوُجُوهَ»)
  if (
    alignsWithVerseBoundary &&
    countArabicDiacritics(rawSpan) >= 6 &&
    w1.length >= 4 &&
    w2.length >= 4 &&
    nonSpaceLen >= 10 &&
    hitsCount <= 15
  ) {
    return true;
  }

  return false;
}

function tokenizeProseSegment(
  fullText: string,
  segStart: number,
  segEnd: number
): ProseWordToken[] {
  const segment = fullText.slice(segStart, segEnd);
  const wordRe = /[\u0621-\u065F\u0670\u0671\u067E\u0686\u0698\u06A9\u06AF\u06CC]+/g;
  const tokens: ProseWordToken[] = [];
  let prevEnd = 0;
  let m: RegExpExecArray | null;

  while ((m = wordRe.exec(segment)) !== null) {
    const raw = m[0];
    const start = m.index;
    const end = start + raw.length;
    const between = segment.slice(prevEnd, start);
    const breakBefore = tokens.length === 0 || HARD_BOUNDARY_RE.test(between);
    prevEnd = end;

    const skel = normalizeQuranSkeleton(raw);
    if (!skel) continue;
    if (/^[أو][\u064B-\u0652]?$/.test(raw)) {
      const nextMatch = wordRe.exec(segment);
      if (nextMatch) {
        const gap = segment.slice(end, nextMatch.index);
        if (/^[ \t\u00A0]+$/.test(gap)) {
          const combinedRaw = segment.slice(start, nextMatch.index + nextMatch[0].length);
          const combinedSkel = normalizeQuranSkeleton(combinedRaw);
          prevEnd = nextMatch.index + nextMatch[0].length;
          if (combinedSkel) {
            tokens.push({
              skeleton: combinedSkel,
              origStart: segStart + start,
              origEnd: segStart + prevEnd,
              breakBefore,
            });
            continue;
          }
        }
        wordRe.lastIndex = nextMatch.index;
      }
    }

    tokens.push({
      skeleton: skel,
      origStart: segStart + start,
      origEnd: segStart + end,
      breakBefore,
    });
  }

  return tokens;
}

export function detectUnmarkedQuranQuotesWithCorpus(
  paragraphText: string,
  corpus: QuranCorpusIndex
): TanzilVerificationResult[] {
  if (!paragraphText || paragraphText.length < 6) return [];

  const excludedRanges: Array<{ start: number; end: number }> = [];
  const bracketRe = /﴿[^﴾]+﴾/g;
  let bm: RegExpExecArray | null;
  while ((bm = bracketRe.exec(paragraphText)) !== null) {
    excludedRanges.push({ start: bm.index, end: bm.index + bm[0].length });
  }

  // Track Hadith guillemet ranges «...» so uncued 2-3 word fragments inside narrations are not misflagged
  const hadithGuillemetRanges: Array<{ start: number; end: number }> = [];
  const guillemetRe = /«[^«»]+»/g;
  let gm: RegExpExecArray | null;
  while ((gm = guillemetRe.exec(paragraphText)) !== null) {
    hadithGuillemetRanges.push({ start: gm.index, end: gm.index + gm[0].length });
  }

  const detections: TanzilVerificationResult[] = [];
  const detectedRanges: Array<{ start: number; end: number }> = [];

  // Pass 1: Detect Quranic verses enclosed in non-Quran delimiters: (...), {...}, [...], "...", “…”, «...»
  DELIMITED_CANDIDATE_RE.lastIndex = 0;
  let dm: RegExpExecArray | null;
  while ((dm = DELIMITED_CANDIDATE_RE.exec(paragraphText)) !== null) {
    const fullMatch = dm[0];
    const start = dm.index;
    const end = start + fullMatch.length;
    if (isIndexInsideRanges(start, end, excludedRanges)) continue;

    const openChar = fullMatch[0];
    const isGuillemet = openChar === '«';
    const inner = fullMatch.slice(1, -1).trim();
    if (!inner || inner.length < 4) continue;

    const innerNoDiacritics = inner
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .trim();
    if (NON_QURAN_PARENTHETICAL_RE.test(innerNoDiacritics)) continue;
    // Skip citation parentheses containing digits or volume/page markers (e.g. «البقرة: 255» or «ج١، ص٣٠»)
    if (/[0-9٠-٩۰-۹]/.test(innerNoDiacritics)) continue;

    const querySkeleton = normalizeQuranSkeleton(inner);
    const queryWords = querySkeleton ? querySkeleton.split(' ').filter(Boolean) : [];
    if (queryWords.length === 0) continue;

    const beforeRaw = paragraphText.slice(Math.max(0, start - 64), start);
    const beforeNoDiacritics = beforeRaw.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
    const hasCue = QURAN_INTRODUCER_CUE_RE.test(beforeNoDiacritics);
    const isShahadaBefore = SHAHADA_CONTEXT_BEFORE_RE.test(beforeNoDiacritics);

    if (!hasCue) {
      if (UNCUED_SKIP_FORMULAS.has(querySkeleton)) continue;
      if (isShahadaBefore && querySkeleton.includes('لا اله الا')) continue;
      if (querySkeleton === 'الحمد لله رب العالمين') {
        const afterRaw = paragraphText
          .slice(end, Math.min(paragraphText.length, end + 30))
          .replace(/[\u064B-\u065F\u0670\u0640]/g, '');
        if (/^\s*و(?:الصلاة|صلى)/.test(afterRaw)) continue;
      }
    }

    const verified = verifyQuranQuoteWithCorpus(`﴿${inner}﴾`, corpus);
    if (verified.status === 'not_found') continue;

    const firstQWord = queryWords[0] ?? '';
    const secondQWord = queryWords[1] ?? '';
    const lastQWord = queryWords[queryWords.length - 1] ?? '';
    const isGenericPrepDemo =
      queryWords.length <= 4 &&
      PREPOSITION_START_WORDS.has(firstQWord) &&
      DEMONSTRATIVE_WORDS.has(secondQWord);

    let accepted = false;
    if (verified.status === 'exact') {
      if (isGuillemet) {
        accepted = hasCue ? queryWords.length >= 2 : queryWords.length >= 3;
      } else {
        accepted = hasCue ? queryWords.length >= 1 : queryWords.length >= 2;
      }
    } else if (verified.status === 'partial_exact') {
      if (!hasCue && (DANGLING_END_WORDS.has(lastQWord) || isGenericPrepDemo)) {
        accepted = false;
      } else if (isGuillemet) {
        accepted = hasCue ? queryWords.length >= 2 : queryWords.length >= 5;
      } else if (queryWords.length >= 3) {
        accepted = true;
      } else if (queryWords.length === 2) {
        accepted =
          hasCue ||
          isDistinctiveTwoWordQuranExcerpt(
            querySkeleton,
            inner,
            verified.matchCount ?? 1,
            false,
            false,
            true
          );
      }
    } else if (
      verified.status === 'mismatch' &&
      verified.similarity >= 0.86 &&
      queryWords.length >= 4 &&
      (!isGuillemet || hasCue) &&
      (hasCue || (!DANGLING_END_WORDS.has(lastQWord) && !isGenericPrepDemo))
    ) {
      accepted = true;
    }

    if (!accepted) continue;

    const canonicalInner =
      verified.suggestedSpan
        ? verified.suggestedSpan.replace(/^﴿/, '').replace(/﴾$/, '')
        : inner;

    detections.push({
      spanText: fullMatch,
      status: 'unmarked',
      detectedUnmarked: true,
      textMatchesDatabase: false,
      surahNumber: verified.surahNumber,
      surahName: verified.surahName,
      ayahStart: verified.ayahStart,
      ayahEnd: verified.ayahEnd,
      canonicalReference: verified.canonicalReference,
      matchedSimpleText: verified.matchedSimpleText,
      matchedUthmaniText: verified.matchedUthmaniText,
      suggestedSpan: `﴿${canonicalInner}﴾`,
      similarity: verified.similarity,
      matchCount: verified.matchCount,
    });
    detectedRanges.push({ start, end });
  }

  // Merge bracketed ﴿...﴾ ranges and Pass-1 delimited detections before scanning bare prose
  const allExcluded = [...excludedRanges, ...detectedRanges].sort(
    (a, b) => a.start - b.start
  );

  const segments: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  for (const ex of allExcluded) {
    if (ex.start > cursor) segments.push({ start: cursor, end: ex.start });
    if (ex.end > cursor) cursor = ex.end;
  }
  if (cursor < paragraphText.length) {
    segments.push({ start: cursor, end: paragraphText.length });
  }

  const tryDetectTwoWordAt = (
    tokens: ProseWordToken[],
    i: number,
    bg1: string,
    hits1: number[],
    hasCue: boolean,
    insideHadith: boolean
  ): boolean => {
    const rawMatchedSpan = paragraphText.slice(
      tokens[i].origStart,
      tokens[i + 1].origEnd
    );

    // 1. Exact 2-word full ayah with cue
    if (hasCue) {
      const exactTwoHits = corpus.exactSkeletonIndex.get(bg1);
      if (exactTwoHits && exactTwoHits.length > 0) {
        const v = corpus.verses[exactTwoHits[0]];
        const surahName = SURAH_NAMES_AR[v.surah] ?? String(v.surah);
        detections.push({
          spanText: rawMatchedSpan,
          status: 'unmarked',
          detectedUnmarked: true,
          textMatchesDatabase: false,
          surahNumber: v.surah,
          surahName,
          ayahStart: v.ayah,
          ayahEnd: v.ayah,
          canonicalReference: formatCanonicalReference(
            v.surah,
            v.ayah,
            v.ayah,
            exactTwoHits.length
          ),
          matchedSimpleText: v.simpleText,
          matchedUthmaniText: v.uthmaniText,
          suggestedSpan: `﴿${v.simpleText}﴾`,
          similarity: 1,
          matchCount: exactTwoHits.length,
        });
        return true;
      }
    }

    // 2. Distinctive or cued/vocalized 2-word partial Quranic excerpt (e.g., أَ فَلَا تَعْقِلُونَ, يَشْوِي الْوُجُوهَ)
    const bgWords = bg1.split(' ');
    const v = corpus.verses[hits1[0]];
    const wStart = findExactSubsequenceStart(v.words, bgWords, 0);
    if (wStart < 0) return false;
    const alignsWithVerseBoundary =
      wStart === 0 || wStart + 2 === v.words.length;

    if (
      !isDistinctiveTwoWordQuranExcerpt(
        bg1,
        rawMatchedSpan,
        hits1.length,
        hasCue,
        insideHadith,
        alignsWithVerseBoundary
      )
    ) {
      return false;
    }

    const canonicalSlice = sliceSimpleTokens(v, wStart, wStart + 2);
    if (!canonicalSlice) return false;
    const surahName = SURAH_NAMES_AR[v.surah] ?? String(v.surah);
    detections.push({
      spanText: rawMatchedSpan,
      status: 'unmarked',
      detectedUnmarked: true,
      textMatchesDatabase: false,
      surahNumber: v.surah,
      surahName,
      ayahStart: v.ayah,
      ayahEnd: v.ayah,
      canonicalReference: formatCanonicalReference(
        v.surah,
        v.ayah,
        v.ayah,
        hits1.length
      ),
      matchedSimpleText: v.simpleText,
      matchedUthmaniText: v.uthmaniText,
      suggestedSpan: `﴿${canonicalSlice}﴾`,
      similarity: 0.99,
      matchCount: hits1.length,
    });
    return true;
  };

  // Pass 2: Detect bare (unbracketed, unparenthesized, vocalized or unvocalized) Quranic verses in prose
  for (const seg of segments) {
    const tokens = tokenizeProseSegment(paragraphText, seg.start, seg.end);
    if (tokens.length < 2) continue;

    let i = 0;
    while (i <= tokens.length - 2) {
      if (tokens[i + 1].breakBefore) {
        i++;
        continue;
      }

      const bg1 = `${tokens[i].skeleton} ${tokens[i + 1].skeleton}`;
      const hits1 = corpus.bigramIndex.get(bg1);
      if (!hits1 || hits1.length === 0) {
        i++;
        continue;
      }

      const beforeRaw = paragraphText.slice(
        Math.max(0, tokens[i].origStart - 64),
        tokens[i].origStart
      );
      const beforeNoDiacritics = beforeRaw.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
      const hasCue = QURAN_INTRODUCER_CUE_RE.test(beforeNoDiacritics);
      const insideHadith = isIndexInsideRanges(
        tokens[i].origStart,
        tokens[i + 1].origEnd,
        hadithGuillemetRanges
      );

      const hasThirdToken = i + 2 < tokens.length && !tokens[i + 2].breakBefore;

      if (!hasThirdToken) {
        if (tryDetectTwoWordAt(tokens, i, bg1, hits1, hasCue, insideHadith)) {
          i += 2;
          continue;
        }
        i++;
        continue;
      }

      const bg2 = `${tokens[i + 1].skeleton} ${tokens[i + 2].skeleton}`;
      const hits2 = corpus.bigramIndex.get(bg2);
      const hits2Set = hits2 ? new Set(hits2) : null;

      const candidateVerses: number[] = [];
      for (const vIdx of hits1) {
        if (hits2Set?.has(vIdx)) {
          candidateVerses.push(vIdx);
        } else {
          const v = corpus.verses[vIdx];
          const nextV = corpus.verses[vIdx + 1];
          if (
            nextV &&
            nextV.surah === v.surah &&
            v.words.length >= 2 &&
            v.words[v.words.length - 2] === tokens[i].skeleton &&
            v.words[v.words.length - 1] === tokens[i + 1].skeleton &&
            nextV.words[0] === tokens[i + 2].skeleton
          ) {
            candidateVerses.push(vIdx);
          }
        }
      }

      if (candidateVerses.length === 0) {
        if (tryDetectTwoWordAt(tokens, i, bg1, hits1, hasCue, insideHadith)) {
          i += 2;
          continue;
        }
        i++;
        continue;
      }

      let bestMatch: {
        wordCount: number;
        startVerseIdx: number;
        endVerseIdx: number;
        isFullVerseSpan: boolean;
        canonicalSlice: string;
        matchedFullText: string;
      } | null = null;

      for (const startVIdx of candidateVerses) {
        const startV = corpus.verses[startVIdx];
        for (let wPos = 0; wPos < startV.words.length - 1; wPos++) {
          if (
            startV.words[wPos] !== tokens[i].skeleton ||
            startV.words[wPos + 1] !== tokens[i + 1].skeleton
          ) {
            continue;
          }

          let curVIdx = startVIdx;
          let curWPos = wPos;
          let matchedWords = 0;
          const canonicalParts: string[] = [];
          const fullVerseParts: string[] = [];
          let sliceStartInCurVerse = wPos;

          while (i + matchedWords < tokens.length) {
            if (matchedWords > 0 && tokens[i + matchedWords].breakBefore) break;
            const curV = corpus.verses[curVIdx];
            if (!curV || curV.surah !== startV.surah) break;

            if (curV.words[curWPos] !== tokens[i + matchedWords].skeleton) break;
            matchedWords++;
            curWPos++;

            if (curWPos >= curV.words.length) {
              canonicalParts.push(
                sliceSimpleTokens(curV, sliceStartInCurVerse, curV.words.length)
              );
              fullVerseParts.push(curV.simpleText);
              curVIdx++;
              curWPos = 0;
              sliceStartInCurVerse = 0;
            }
          }

          let endVIdx = curVIdx;
          let endedAtVerseBoundary = false;
          if (curWPos === 0 && canonicalParts.length > 0) {
            endVIdx = curVIdx - 1;
            endedAtVerseBoundary = true;
          } else {
            const lastV = corpus.verses[curVIdx];
            if (lastV && curWPos > sliceStartInCurVerse) {
              canonicalParts.push(
                sliceSimpleTokens(lastV, sliceStartInCurVerse, curWPos)
              );
              fullVerseParts.push(lastV.simpleText);
            }
          }

          const isFullVerseSpan = wPos === 0 && endedAtVerseBoundary;
          const alignsWithVerseBoundary = wPos === 0 || endedAtVerseBoundary;
          const spanRawPreview =
            matchedWords >= 3
              ? paragraphText.slice(
                  tokens[i].origStart,
                  tokens[i + matchedWords - 1].origEnd
                )
              : '';
          const spanSkel =
            matchedWords >= 3 ? normalizeQuranSkeleton(spanRawPreview) : '';
          const spanSkelWords = spanSkel ? spanSkel.split(' ').filter(Boolean) : [];
          const spanSkelNonSpaceLen = spanSkel.replace(/\s+/g, '').length;
          const firstSpanWord = spanSkelWords[0] ?? '';
          const secondSpanWord = spanSkelWords[1] ?? '';
          const lastSpanWord = spanSkelWords[spanSkelWords.length - 1] ?? '';

          // Never flag an uncued partial prose fragment that ends on a dangling particle
          // (e.g. "أن لا إله إلا") or starts with an everyday preposition+demonstrative ("في هذه الحياة")
          if (!hasCue && !isFullVerseSpan) {
            if (DANGLING_END_WORDS.has(lastSpanWord)) continue;
            if (
              matchedWords <= 4 &&
              PREPOSITION_START_WORDS.has(firstSpanWord) &&
              DEMONSTRATIVE_WORDS.has(secondSpanWord)
            ) {
              continue;
            }
          }

          const contentWordCount = spanSkelWords.filter(
            (w) => w.length >= 4 && !DANGLING_END_WORDS.has(w)
          ).length;

          // Uncued 3-word partial quotes: require verse boundary alignment + either heavy Mushaf vocalization
          // (e.g. «وَ إِنَّا لَهُ لَحَافِظُونَ») or an unmistakable Quranic clause opener («وإنا له لحافظون»)
          const isVocalizedShortQuote =
            !insideHadith &&
            matchedWords === 3 &&
            alignsWithVerseBoundary &&
            countArabicDiacritics(spanRawPreview) >= 5 &&
            spanSkelNonSpaceLen >= 10 &&
            candidateVerses.length <= 15;
          const isDistinctiveThreeWordClause =
            !insideHadith &&
            matchedWords === 3 &&
            alignsWithVerseBoundary &&
            candidateVerses.length <= 3 &&
            spanSkelNonSpaceLen >= 12 &&
            /^(?:وانا|انا|افلا|اولا|فويل|سبحان|تبارك|كلا)/.test(firstSpanWord);

          // Uncued 4-word partial quotes: require >= 2 content words and either verse boundary alignment,
          // heavy vocalization, or a unique rare Quranic clause
          const isDistinctiveFourWordExcerpt =
            !insideHadith &&
            matchedWords === 4 &&
            contentWordCount >= 2 &&
            ((alignsWithVerseBoundary && candidateVerses.length <= 10) ||
              (countArabicDiacritics(spanRawPreview) >= 6 &&
                candidateVerses.length <= 12) ||
              (candidateVerses.length <= 2 && spanSkelNonSpaceLen >= 18));

          const minRequired = hasCue
            ? 3
            : isFullVerseSpan
              ? 3
              : isVocalizedShortQuote || isDistinctiveThreeWordClause
                ? 3
                : isDistinctiveFourWordExcerpt
                  ? 4
                  : 5;
          if (matchedWords < minRequired) continue;

          if (
            !bestMatch ||
            matchedWords > bestMatch.wordCount ||
            (matchedWords === bestMatch.wordCount &&
              isFullVerseSpan &&
              !bestMatch.isFullVerseSpan)
          ) {
            bestMatch = {
              wordCount: matchedWords,
              startVerseIdx: startVIdx,
              endVerseIdx: endVIdx,
              isFullVerseSpan,
              canonicalSlice: canonicalParts.join(' (*) '),
              matchedFullText: fullVerseParts.join(' (*) '),
            };
          }
        }
      }

      if (!bestMatch) {
        if (tryDetectTwoWordAt(tokens, i, bg1, hits1, hasCue, insideHadith)) {
          i += 2;
          continue;
        }
        i++;
        continue;
      }

      const origStart = tokens[i].origStart;
      const origEnd = tokens[i + bestMatch.wordCount - 1].origEnd;
      const rawMatchedSpan = paragraphText.slice(origStart, origEnd);
      const matchedSkeleton = normalizeQuranSkeleton(rawMatchedSpan);

      if (!hasCue) {
        if (UNCUED_SKIP_FORMULAS.has(matchedSkeleton)) {
          i += bestMatch.wordCount;
          continue;
        }
        if (
          SHAHADA_CONTEXT_BEFORE_RE.test(beforeNoDiacritics) &&
          matchedSkeleton.includes('لا اله الا')
        ) {
          i += bestMatch.wordCount;
          continue;
        }
        if (matchedSkeleton === 'الحمد لله رب العالمين') {
          const afterRaw = paragraphText
            .slice(origEnd, Math.min(paragraphText.length, origEnd + 30))
            .replace(/[\u064B-\u065F\u0670\u0640]/g, '');
          if (/^\s*و(?:الصلاة|صلى)/.test(afterRaw)) {
            i += bestMatch.wordCount;
            continue;
          }
        }
      }

      const startVerse = corpus.verses[bestMatch.startVerseIdx];
      const endVerse = corpus.verses[bestMatch.endVerseIdx];
      const exactHits = bestMatch.isFullVerseSpan
        ? corpus.exactSkeletonIndex.get(matchedSkeleton)
        : undefined;
      const matchCount = exactHits && exactHits.length > 0 ? exactHits.length : 1;
      const surahName = SURAH_NAMES_AR[startVerse.surah] ?? String(startVerse.surah);
      const canonicalReference = formatCanonicalReference(
        startVerse.surah,
        startVerse.ayah,
        endVerse.ayah,
        matchCount
      );

      detections.push({
        spanText: rawMatchedSpan,
        status: 'unmarked',
        detectedUnmarked: true,
        textMatchesDatabase: false,
        surahNumber: startVerse.surah,
        surahName,
        ayahStart: startVerse.ayah,
        ayahEnd: endVerse.ayah,
        canonicalReference,
        matchedSimpleText: bestMatch.matchedFullText,
        matchedUthmaniText: bestMatch.matchedFullText,
        suggestedSpan: `﴿${bestMatch.canonicalSlice}﴾`,
        similarity: 1,
        matchCount,
      });

      i += bestMatch.wordCount;
    }
  }

  return detections;
}

export interface ParagraphTanzilReport {
  paragraphId: string;
  verifications: TanzilVerificationResult[];
}

export function verifyParagraphsQuranSpansWithCorpus(
  paragraphs: Array<{ id: string; text: string }>,
  corpus: QuranCorpusIndex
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
  const reports: ParagraphTanzilReport[] = [];
  let totalSpans = 0;
  let exactCount = 0;
  let partialCount = 0;
  let mismatchCount = 0;
  let notFoundCount = 0;
  let unmarkedCount = 0;
  let dbDiffCount = 0;

  for (const p of paragraphs) {
    const verifications: TanzilVerificationResult[] = [];

    const unmarkedDetections = detectUnmarkedQuranQuotesWithCorpus(p.text, corpus);
    for (const det of unmarkedDetections) {
      totalSpans++;
      unmarkedCount++;
      verifications.push(det);
    }

    const spans = p.text.match(/﴿[^﴾]+﴾/g);
    if (spans && spans.length > 0) {
      for (const span of spans) {
        totalSpans++;
        const res = verifyQuranQuoteWithCorpus(span, corpus);
        verifications.push(res);
        if (res.status === 'exact') {
          exactCount++;
          if (res.textMatchesDatabase === false) dbDiffCount++;
        } else if (res.status === 'partial_exact') {
          partialCount++;
          if (res.textMatchesDatabase === false) dbDiffCount++;
        } else if (res.status === 'mismatch') {
          mismatchCount++;
        } else {
          notFoundCount++;
        }
      }
    }

    if (verifications.length > 0) {
      reports.push({
        paragraphId: p.id,
        verifications,
      });
    }
  }

  return {
    reports,
    summary: {
      totalSpans,
      exactCount,
      partialCount,
      mismatchCount,
      notFoundCount,
      unmarkedCount,
      dbDiffCount,
    },
  };
}
