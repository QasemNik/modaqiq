/**
 * Deterministic Fixed Arabic Orthography Lexicon (Hamzat Qat', Tanween, Internal Shaddah, Imam Titles).
 *
 * Design principles:
 * 1. Zero ambiguity: only words with a single unambiguous spelling in standard Arabic scholarly prose
 *    are mapped unconditionally. Ambiguous homographs (إحياء/أحياء، إعراب/أعراب، إنّما/أنّما، العامة،
 *    أعمال/إعمال bare، إمام/أمام bare، فرد noun vs فَرَدّ verb، بان verb vs بأنّ) are either excluded
 *    or strictly guarded by syntactic context.
 * 2. Full morphological prefix expansion: nouns/adjectives/masdars marked `allowAl` automatically
 *    cover BOTH definite («الـ») and indefinite forms plus valid Arabic proclitics
 *    (و، ف، ب، ك، ل، وب، فب، وك، فك، ول، فل، ولل، فلل، لل) — including two-lam contraction for
 *    «لـ» + «الـ» on L-initial stems (e.g., للذة -> للذّة).
 * 3. Internal-only Shaddah policy: definite words never receive solar-letter shaddah after «ال»
 *    (e.g., النبيّ، الرزّاق، اللذّة، الروحيّة — only the internal/second shaddah is applied).
 * 4. O(1) hash-map lookup per Arabic token so 500+ page manuscripts process in milliseconds.
 * 5. Vocalization safety: tokens that already contain full vowel marks (َ ُ ِ ْ ٌ ٍ ٰ) are skipped
 *    so intentionally vocalized text is never overwritten.
 */

export interface LexiconHit {
  from: string;
  to: string;
}

export interface LexiconApplyResult {
  nextText: string;
  pairs: LexiconHit[];
}

type ProcliticMode = 'all' | 'conj' | 'conj_li' | 'fa_only' | 'none';

interface LexiconEntrySpec {
  /** Unvocalized/mistyped stem WITHOUT «ال» (unless `onlyAl` is true, in which case WITHOUT «ال» too). */
  bare: string;
  /** Canonical corrected stem WITHOUT «ال». */
  fixed: string;
  /** Additional mistyped stem variants (WITHOUT «ال») mapping to the same `fixed`. */
  extraVariants?: string[];
  /** Generate both bare and «ال»-prefixed definite forms (plus «للـ»). */
  allowAl?: boolean;
  /** Generate ONLY the «ال»-prefixed definite form (skip bare form due to ambiguity). */
  onlyAl?: boolean;
  /** Which proclitic prefixes are safe to attach. Defaults to 'all' for allowAl/onlyAl nouns. */
  proclitics?: ProcliticMode;
}

const PROCLITICS_BY_MODE: Record<ProcliticMode, readonly string[]> = {
  all: ['', 'و', 'ف', 'ب', 'ك', 'ل', 'وب', 'فب', 'وك', 'فك', 'ول', 'فل'],
  conj: ['', 'و', 'ف'],
  conj_li: ['', 'و', 'ف', 'ل', 'ول', 'فل'],
  fa_only: ['', 'ف'],
  none: [''],
};

const AL_PROCLITICS_BY_MODE: Record<ProcliticMode, readonly string[]> = {
  all: ['', 'و', 'ف', 'ب', 'ك', 'وب', 'فب', 'وك', 'فك'],
  conj: ['', 'و', 'ف'],
  conj_li: ['', 'و', 'ف'],
  fa_only: ['', 'ف'],
  none: [''],
};

// Full vowel diacritics (fathah, dammah, kasrah, sukun, tanween damm/kasr, superscript alef).
// Notice that tanween fathah (\u064B) and shaddah (\u0651) are intentionally NOT in this regex
// so half-marked mistakes like «ايضاً», «أحدا», «الهيّة», «أهمية» are still caught and fixed.
const FULL_VOWEL_MARK_RE = /[\u064C-\u0650\u0652\u0670]/;
const ARABIC_TOKEN_RE = /[\u0621-\u065F\u0670-\u06D3\u06FA-\u06FF]+/g;

function normalizePersianChars(word: string): string {
  return word.replace(/ک/g, 'ك').replace(/ی/g, 'ي');
}

function addMapping(map: Map<string, string>, from: string, to: string): void {
  if (!from || !to || from === to) return;
  if (!map.has(from)) {
    map.set(from, to);
  }
}

function expandSpecIntoMap(map: Map<string, string>, spec: LexiconEntrySpec): void {
  const mode: ProcliticMode =
    spec.proclitics ?? (spec.allowAl || spec.onlyAl ? 'all' : 'conj');
  const bareVariants = [spec.bare, ...(spec.extraVariants ?? [])];

  // 1. Bare (indefinite / stem) forms
  if (!spec.onlyAl) {
    const prefixes = PROCLITICS_BY_MODE[mode];
    for (const variant of bareVariants) {
      for (const p of prefixes) {
        addMapping(map, `${p}${variant}`, `${p}${spec.fixed}`);
      }
    }
  }

  // 2. Definite «الـ» forms + «للـ» contraction
  if (spec.allowAl || spec.onlyAl) {
    const alPrefixes = AL_PROCLITICS_BY_MODE[mode];
    const startsWithLam = spec.fixed.startsWith('ل');

    for (const variant of bareVariants) {
      for (const p of alPrefixes) {
        addMapping(map, `${p}ال${variant}`, `${p}ال${spec.fixed}`);
      }

      // Definite «لِـ» + «الـ»: drops the Alef -> «لل» + stem (or single extra «ل» if stem starts with «ل», e.g. للذّة)
      if (mode === 'all' || mode === 'conj_li') {
        const liPrefixes = mode === 'all' ? ['', 'و', 'ف'] : [''];
        const liFromStem = startsWithLam ? `ل${variant}` : `لل${variant}`;
        const liToStem = startsWithLam ? `ل${spec.fixed}` : `لل${spec.fixed}`;
        for (const p of liPrefixes) {
          addMapping(map, `${p}${liFromStem}`, `${p}${liToStem}`);
        }
      }
    }
  }
}

function compileLexiconMap(specs: readonly LexiconEntrySpec[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const spec of specs) {
    expandSpecIntoMap(map, spec);
  }
  return map;
}

// ============================================================================
// 1. FIXED HAMZAT QAT' & MADDA LEXICON
// ============================================================================

const HAMZA_SPECS: readonly LexiconEntrySpec[] = [
  // --- User-added & core high-frequency Hamzat Qat' / Madda words ---
  { bare: 'ان', fixed: 'آن', onlyAl: true, proclitics: 'conj_li' }, // الآن، والآن، فالآن، للآن
  { bare: 'انسان', fixed: 'إنسان', allowAl: true },
  { bare: 'انساني', fixed: 'إنساني', allowAl: true },
  { bare: 'انسانية', fixed: 'إنسانية', allowAl: true },
  { bare: 'اصل', fixed: 'أصل', allowAl: true },
  { bare: 'اصول', fixed: 'أصول', allowAl: true },
  { bare: 'اصلي', fixed: 'أصلي', allowAl: true },
  { bare: 'اصلية', fixed: 'أصلية', allowAl: true },
  { bare: 'امة', fixed: 'أمة', allowAl: true }, // الأمة ← الامة (without shaddah, per user spec)
  { bare: 'الى', fixed: 'إلى', proclitics: 'fa_only' }, // Avoid «والى» (verb وَالَى)
  { bare: 'اليه', fixed: 'إليه', proclitics: 'conj' },
  { bare: 'اليها', fixed: 'إليها', proclitics: 'conj' },
  { bare: 'اليهم', fixed: 'إليهم', proclitics: 'conj' },
  { bare: 'اليهن', fixed: 'إليهن', proclitics: 'conj' },
  { bare: 'اليهما', fixed: 'إليهما', proclitics: 'conj' },
  { bare: 'اليك', fixed: 'إليك', proclitics: 'conj' },
  { bare: 'اليكم', fixed: 'إليكم', proclitics: 'conj' },
  { bare: 'اليكما', fixed: 'إليكما', proclitics: 'conj' },
  { bare: 'الينا', fixed: 'إلينا', proclitics: 'conj' },
  // الأعمال (definite only; bare «اعمال» excluded to avoid «إعمال القاعدة/العقل») + suffixed forms
  { bare: 'اعمال', fixed: 'أعمال', onlyAl: true },
  { bare: 'اعماله', fixed: 'أعماله', proclitics: 'all' },
  { bare: 'اعمالها', fixed: 'أعمالها', proclitics: 'all' },
  { bare: 'اعمالهم', fixed: 'أعمالهم', proclitics: 'all' },
  { bare: 'اعمالكم', fixed: 'أعمالكم', proclitics: 'all' },
  { bare: 'اعمالنا', fixed: 'أعمالنا', proclitics: 'all' },
  { bare: 'اماكن', fixed: 'أماكن', allowAl: true },
  { bare: 'انفس', fixed: 'أنفس', allowAl: true },
  { bare: 'انفسهم', fixed: 'أنفسهم', proclitics: 'all' },
  { bare: 'انفسنا', fixed: 'أنفسنا', proclitics: 'all' },
  { bare: 'انفسكم', fixed: 'أنفسكم', proclitics: 'all' },
  { bare: 'انفسهن', fixed: 'أنفسهن', proclitics: 'all' },
  { bare: 'انفسهما', fixed: 'أنفسهما', proclitics: 'all' },
  { bare: 'اصبح', fixed: 'أصبح', proclitics: 'conj_li' }, // أصبح، وأصبح، فأصبح، لأصبح
  { bare: 'اصبحت', fixed: 'أصبحت', proclitics: 'conj_li' },
  { bare: 'اصبحوا', fixed: 'أصبحوا', proclitics: 'conj_li' },
  { bare: 'اصبحنا', fixed: 'أصبحنا', proclitics: 'conj_li' },
  { bare: 'اصبحتم', fixed: 'أصبحتم', proclitics: 'conj_li' },
  // إيمان / الإيمان / فالإيمان / إيمانه (context-guarded against «كتاب/باب الأيمان» & «ملكت أيمان»)
  { bare: 'ايمان', fixed: 'إيمان', allowAl: true },
  { bare: 'ايمانه', fixed: 'إيمانه', proclitics: 'all' },
  { bare: 'ايمانها', fixed: 'إيمانها', proclitics: 'all' },
  { bare: 'ايمانهم', fixed: 'إيمانهم', proclitics: 'all' },
  { bare: 'ايمانكم', fixed: 'إيمانكم', proclitics: 'all' },
  { bare: 'ايماننا', fixed: 'إيماننا', proclitics: 'all' },
  { bare: 'ايمانك', fixed: 'إيمانك', proclitics: 'all' },
  { bare: 'ايماني', fixed: 'إيماني', proclitics: 'all' },
  { bare: 'ابليس', fixed: 'إبليس', proclitics: 'all' },
  { bare: 'اصحاب', fixed: 'أصحاب', allowAl: true },
  { bare: 'اصحابه', fixed: 'أصحابه', proclitics: 'all' },
  { bare: 'اصحابها', fixed: 'أصحابها', proclitics: 'all' },
  { bare: 'اصحابهم', fixed: 'أصحابهم', proclitics: 'all' },
  { bare: 'اصحابنا', fixed: 'أصحابنا', proclitics: 'all' },
  { bare: 'اصحابكم', fixed: 'أصحابكم', proclitics: 'all' },
  { bare: 'اهم', fixed: 'أهم', allowAl: true },
  { bare: 'اذا', fixed: 'إذا', proclitics: 'conj' },
  { bare: 'اراد', fixed: 'أراد', proclitics: 'conj' },
  { bare: 'ارادت', fixed: 'أرادت', proclitics: 'conj' },
  { bare: 'ارادوا', fixed: 'أرادوا', proclitics: 'conj' },
  { bare: 'اراده', fixed: 'أراده', proclitics: 'conj' },
  { bare: 'ارادها', fixed: 'أرادها', proclitics: 'conj' },
  { bare: 'ارادهم', fixed: 'أرادهم', proclitics: 'conj' },
  { bare: 'اردنا', fixed: 'أردنا', proclitics: 'conj' },
  { bare: 'اردت', fixed: 'أردت', proclitics: 'conj' },
  { bare: 'اردتم', fixed: 'أردتم', proclitics: 'conj' },
  { bare: 'اخلاق', fixed: 'أخلاق', allowAl: true },
  { bare: 'اخلاقي', fixed: 'أخلاقي', allowAl: true },
  { bare: 'اخلاقية', fixed: 'أخلاقية', allowAl: true },
  { bare: 'اخلاقه', fixed: 'أخلاقه', proclitics: 'all' },
  { bare: 'اخلاقهم', fixed: 'أخلاقهم', proclitics: 'all' },
  { bare: 'اخلاقنا', fixed: 'أخلاقنا', proclitics: 'all' },
  { bare: 'اضافة', fixed: 'إضافة', allowAl: true }, // إضافة، الإضافة، بالإضافة...
  { bare: 'اصوات', fixed: 'أصوات', allowAl: true },
  { bare: 'اول', fixed: 'أول', allowAl: true },
  { bare: 'اولى', fixed: 'أولى', allowAl: true },
  { bare: 'اولين', fixed: 'أولين', allowAl: true },
  { bare: 'اوائل', fixed: 'أوائل', allowAl: true },
  { bare: 'احد', fixed: 'أحد', allowAl: true },
  { bare: 'احدى', fixed: 'إحدى', proclitics: 'all' },
  { bare: 'احدكم', fixed: 'أحدكم', proclitics: 'all' },
  { bare: 'احدهم', fixed: 'أحدهم', proclitics: 'all' },
  { bare: 'احدنا', fixed: 'أحدنا', proclitics: 'all' },
  { bare: 'احدهما', fixed: 'أحدهما', proclitics: 'all' },
  { bare: 'احدها', fixed: 'أحدها', proclitics: 'all' },
  { bare: 'الحاح', fixed: 'إلحاح', allowAl: true }, // إلحاح، الإلحاح، بإلحاح...
  { bare: 'اهل', fixed: 'أهل', allowAl: true },
  { bare: 'اهله', fixed: 'أهله', proclitics: 'all' },
  { bare: 'اهلها', fixed: 'أهلها', proclitics: 'all' },
  { bare: 'اهلهم', fixed: 'أهلهم', proclitics: 'all' },
  { bare: 'اهلكم', fixed: 'أهلكم', proclitics: 'all' },
  { bare: 'اهلنا', fixed: 'أهلنا', proclitics: 'all' },
  { bare: 'اعضاء', fixed: 'أعضاء', allowAl: true },
  { bare: 'امطار', fixed: 'أمطار', allowAl: true },
  { bare: 'اشجار', fixed: 'أشجار', allowAl: true },
  { bare: 'اخرى', fixed: 'أخرى', allowAl: true },
  { bare: 'اخرة', fixed: 'آخرة', allowAl: true },
  { bare: 'اخر', fixed: 'آخر', onlyAl: true }, // Avoid bare «اخر» (أخّر verb vs آخر)
  { bare: 'اخرين', fixed: 'آخرين', onlyAl: true },
  { bare: 'اخرون', fixed: 'آخرون', onlyAl: true },
  { bare: 'انواع', fixed: 'أنواع', allowAl: true },
  { bare: 'انوار', fixed: 'أنوار', allowAl: true },
  { bare: 'اعداء', fixed: 'أعداء', allowAl: true },
  { bare: 'اعدائنا', fixed: 'أعدائنا', proclitics: 'all' }, // بأعدائنا...
  { bare: 'اعدائه', fixed: 'أعدائه', proclitics: 'all' },
  { bare: 'اعدائها', fixed: 'أعدائها', proclitics: 'all' },
  { bare: 'اعدائهم', fixed: 'أعدائهم', proclitics: 'all' },
  { bare: 'اعدائكم', fixed: 'أعدائكم', proclitics: 'all' },
  { bare: 'اعداؤنا', fixed: 'أعداؤنا', proclitics: 'all' },
  { bare: 'اعداؤه', fixed: 'أعداؤه', proclitics: 'all' },
  { bare: 'اعداؤهم', fixed: 'أعداؤهم', proclitics: 'all' },

  // --- Unambiguous Particles & Pronouns ---
  { bare: 'او', fixed: 'أو', proclitics: 'none' },
  { bare: 'ام', fixed: 'أم', proclitics: 'none' },
  { bare: 'اين', fixed: 'أين', proclitics: 'conj' },
  { bare: 'اينما', fixed: 'أينما', proclitics: 'conj' },
  { bare: 'اذ', fixed: 'إذ', proclitics: 'conj' },
  { bare: 'انت', fixed: 'أنت', proclitics: 'conj' },
  { bare: 'انتما', fixed: 'أنتما', proclitics: 'conj' },
  { bare: 'انتم', fixed: 'أنتم', proclitics: 'conj' },
  { bare: 'انتن', fixed: 'أنتن', proclitics: 'conj' },
  { bare: 'اياك', fixed: 'إياك', proclitics: 'conj' },
  { bare: 'اياه', fixed: 'إياه', proclitics: 'conj' },
  { bare: 'اياها', fixed: 'إياها', proclitics: 'conj' },
  { bare: 'اياهم', fixed: 'إياهم', proclitics: 'conj' },
  { bare: 'اياكم', fixed: 'إياكم', proclitics: 'conj' },
  { bare: 'ايانا', fixed: 'إيانا', proclitics: 'conj' },
  { bare: 'اثناء', fixed: 'أثناء', proclitics: 'all' },
  { bare: 'ازاء', fixed: 'إزاء', proclitics: 'all' },

  // --- Scholarly Nouns, Broken Plurals & Elatives (with «ال» + bare) ---
  { bare: 'امر', fixed: 'أمر', allowAl: true },
  { bare: 'امور', fixed: 'أمور', allowAl: true },
  { bare: 'ارض', fixed: 'أرض', allowAl: true },
  { bare: 'اراضي', fixed: 'أراضي', allowAl: true },
  { bare: 'اسبوع', fixed: 'أسبوع', allowAl: true },
  { bare: 'اسابيع', fixed: 'أسابيع', allowAl: true },
  { bare: 'اسلوب', fixed: 'أسلوب', allowAl: true },
  { bare: 'اساليب', fixed: 'أساليب', allowAl: true },
  { bare: 'استاذ', fixed: 'أستاذ', allowAl: true },
  { bare: 'اساتذة', fixed: 'أساتذة', allowAl: true },
  { bare: 'اسرة', fixed: 'أسرة', allowAl: true },
  { bare: 'اساس', fixed: 'أساس', allowAl: true },
  { bare: 'اسس', fixed: 'أسس', allowAl: true },
  { bare: 'اساسي', fixed: 'أساسي', allowAl: true },
  { bare: 'اساسية', fixed: 'أساسية', allowAl: true },
  { bare: 'اسماء', fixed: 'أسماء', allowAl: true },
  { bare: 'اسئلة', fixed: 'أسئلة', allowAl: true },
  { bare: 'اسانيد', fixed: 'أسانيد', allowAl: true },
  { bare: 'احاديث', fixed: 'أحاديث', allowAl: true },
  { bare: 'احوال', fixed: 'أحوال', allowAl: true },
  { bare: 'ادلة', fixed: 'أدلة', allowAl: true },
  { bare: 'اركان', fixed: 'أركان', allowAl: true },
  { bare: 'ارواح', fixed: 'أرواح', allowAl: true },
  { bare: 'اسباب', fixed: 'أسباب', allowAl: true },
  { bare: 'اشخاص', fixed: 'أشخاص', allowAl: true },
  { bare: 'اشياء', fixed: 'أشياء', allowAl: true },
  { bare: 'اطراف', fixed: 'أطراف', allowAl: true },
  { bare: 'افعال', fixed: 'أفعال', allowAl: true },
  { bare: 'افكار', fixed: 'أفكار', allowAl: true },
  { bare: 'اقسام', fixed: 'أقسام', onlyAl: true },
  { bare: 'اقوال', fixed: 'أقوال', allowAl: true },
  { bare: 'اقوام', fixed: 'أقوام', allowAl: true },
  { bare: 'الفاظ', fixed: 'ألفاظ', allowAl: true },
  { bare: 'القاب', fixed: 'ألقاب', allowAl: true },
  { bare: 'امثلة', fixed: 'أمثلة', allowAl: true },
  { bare: 'امثال', fixed: 'أمثال', allowAl: true },
  { bare: 'اموال', fixed: 'أموال', allowAl: true },
  { bare: 'انبياء', fixed: 'أنبياء', allowAl: true },
  { bare: 'ابواب', fixed: 'أبواب', allowAl: true },
  { bare: 'ابناء', fixed: 'أبناء', allowAl: true },
  { bare: 'اجداد', fixed: 'أجداد', allowAl: true },
  { bare: 'اجيال', fixed: 'أجيال', allowAl: true },
  { bare: 'ازمنة', fixed: 'أزمنة', allowAl: true },
  { bare: 'اعوام', fixed: 'أعوام', allowAl: true },
  { bare: 'ايام', fixed: 'أيام', allowAl: true },
  { bare: 'اوقات', fixed: 'أوقات', allowAl: true },
  { bare: 'اولياء', fixed: 'أولياء', allowAl: true },
  { bare: 'ائمة', fixed: 'أئمة', allowAl: true },
  { bare: 'احيان', fixed: 'أحيان', allowAl: true },
  // Elatives & Numerals
  { bare: 'اكثر', fixed: 'أكثر', allowAl: true },
  { bare: 'اكثرية', fixed: 'أكثرية', allowAl: true },
  { bare: 'اكبر', fixed: 'أكبر', allowAl: true },
  { bare: 'اعظم', fixed: 'أعظم', allowAl: true },
  { bare: 'افضل', fixed: 'أفضل', allowAl: true },
  { bare: 'احسن', fixed: 'أحسن', allowAl: true },
  { bare: 'اقرب', fixed: 'أقرب', allowAl: true },
  { bare: 'ابعد', fixed: 'أبعد', allowAl: true },
  { bare: 'اوسع', fixed: 'أوسع', allowAl: true },
  { bare: 'اوضح', fixed: 'أوضح', allowAl: true },
  { bare: 'اصدق', fixed: 'أصدق', allowAl: true },
  { bare: 'اشرف', fixed: 'أشرف', allowAl: true },
  { bare: 'اعلم', fixed: 'أعلم', allowAl: true },
  { bare: 'اقل', fixed: 'أقل', allowAl: true },
  { bare: 'اقدم', fixed: 'أقدم', allowAl: true },
  { bare: 'احدث', fixed: 'أحدث', allowAl: true },
  { bare: 'اشهر', fixed: 'أشهر', allowAl: true },
  { bare: 'اصغر', fixed: 'أصغر', allowAl: true },
  { bare: 'اعلى', fixed: 'أعلى', allowAl: true },
  { bare: 'ادنى', fixed: 'أدنى', allowAl: true },
  { bare: 'اقوى', fixed: 'أقوى', allowAl: true },
  { bare: 'اربعة', fixed: 'أربعة', allowAl: true },
  { bare: 'اربع', fixed: 'أربع', allowAl: true },
  { bare: 'اربعون', fixed: 'أربعون', allowAl: true },
  { bare: 'اربعين', fixed: 'أربعين', allowAl: true },
  { bare: 'الف', fixed: 'ألف', allowAl: true },
  { bare: 'الوف', fixed: 'ألوف', allowAl: true },
  { bare: 'الاف', fixed: 'آلاف', allowAl: true },
  // Madda nouns
  { bare: 'اية', fixed: 'آية', allowAl: true },
  { bare: 'ايات', fixed: 'آيات', allowAl: true },
  { bare: 'اثار', fixed: 'آثار', onlyAl: true }, // Avoid bare «اثار» (verb أثار)
  { bare: 'اراء', fixed: 'آراء', allowAl: true },
  { bare: 'اداب', fixed: 'آداب', allowAl: true },
  { bare: 'امال', fixed: 'آمال', onlyAl: true }, // Avoid bare «امال» (verb أمال)
  // Proper names
  { bare: 'ابراهيم', fixed: 'إبراهيم', proclitics: 'all' },
  { bare: 'اسماعيل', fixed: 'إسماعيل', proclitics: 'all' },
  { bare: 'اسحاق', fixed: 'إسحاق', proclitics: 'all' },
  { bare: 'ادريس', fixed: 'إدريس', proclitics: 'all' },
  { bare: 'الياس', fixed: 'إلياس', proclitics: 'all' },
  { bare: 'اسرائيل', fixed: 'إسرائيل', proclitics: 'all' },
  { bare: 'احمد', fixed: 'أحمد', proclitics: 'all' },
  { bare: 'ادم', fixed: 'آدم', proclitics: 'all' },

  // --- Form IV Masdars & Islamic Terms (Unambiguous, excluding إحياء/أحياء & إعراب/أعراب) ---
  { bare: 'اسلام', fixed: 'إسلام', allowAl: true },
  { bare: 'اسلامي', fixed: 'إسلامي', allowAl: true },
  { bare: 'اسلامية', fixed: 'إسلامية', allowAl: true },
  { bare: 'اله', fixed: 'إله', onlyAl: true },
  { bare: 'اخوان', fixed: 'إخوان', allowAl: true },
  { bare: 'اشارة', fixed: 'إشارة', allowAl: true },
  { bare: 'اشارات', fixed: 'إشارات', allowAl: true },
  { bare: 'اجابة', fixed: 'إجابة', allowAl: true },
  { bare: 'اجماع', fixed: 'إجماع', allowAl: true },
  { bare: 'ادراك', fixed: 'إدراك', allowAl: true },
  { bare: 'ارادة', fixed: 'إرادة', allowAl: true },
  { bare: 'ارشاد', fixed: 'إرشاد', allowAl: true },
  { bare: 'ارشادات', fixed: 'إرشادات', allowAl: true },
  { bare: 'اثبات', fixed: 'إثبات', allowAl: true },
  { bare: 'احسان', fixed: 'إحسان', allowAl: true },
  { bare: 'اخلاص', fixed: 'إخلاص', allowAl: true },
  { bare: 'ادخال', fixed: 'إدخال', allowAl: true },
  { bare: 'اخراج', fixed: 'إخراج', allowAl: true },
  { bare: 'ارسال', fixed: 'إرسال', allowAl: true },
  { bare: 'اسقاط', fixed: 'إسقاط', allowAl: true },
  { bare: 'اسناد', fixed: 'إسناد', allowAl: true },
  { bare: 'اصلاح', fixed: 'إصلاح', allowAl: true },
  { bare: 'اصدار', fixed: 'إصدار', allowAl: true },
  { bare: 'اطلاق', fixed: 'إطلاق', allowAl: true },
  { bare: 'اظهار', fixed: 'إظهار', allowAl: true },
  { bare: 'اعلان', fixed: 'إعلان', allowAl: true },
  { bare: 'اعجاز', fixed: 'إعجاز', allowAl: true },
  { bare: 'اعطاء', fixed: 'إعطاء', allowAl: true },
  { bare: 'افادة', fixed: 'إفادة', allowAl: true },
  { bare: 'افتاء', fixed: 'إفتاء', allowAl: true },
  { bare: 'افساد', fixed: 'إفساد', allowAl: true },
  { bare: 'اقامة', fixed: 'إقامة', allowAl: true },
  { bare: 'اقرار', fixed: 'إقرار', allowAl: true },
  { bare: 'اقناع', fixed: 'إقناع', allowAl: true },
  { bare: 'اكرام', fixed: 'إكرام', allowAl: true },
  { bare: 'اكمال', fixed: 'إكمال', allowAl: true },
  { bare: 'الزام', fixed: 'إلزام', allowAl: true },
  { bare: 'الغاء', fixed: 'إلغاء', allowAl: true },
  { bare: 'القاء', fixed: 'إلقاء', allowAl: true },
  { bare: 'الهام', fixed: 'إلهام', allowAl: true },
  { bare: 'امكان', fixed: 'إمكان', allowAl: true },
  { bare: 'امكانية', fixed: 'إمكانية', allowAl: true },
  { bare: 'املاء', fixed: 'إملاء', allowAl: true },
  { bare: 'انشاء', fixed: 'إنشاء', allowAl: true },
  { bare: 'انصاف', fixed: 'إنصاف', onlyAl: true }, // Avoid bare «أنصاف» (halves)
  { bare: 'انكار', fixed: 'إنكار', allowAl: true },
  { bare: 'انزال', fixed: 'إنزال', allowAl: true },
  { bare: 'انذار', fixed: 'إنذار', allowAl: true },
  { bare: 'انفاق', fixed: 'إنفاق', allowAl: true },
  { bare: 'انقاذ', fixed: 'إنقاذ', allowAl: true },
  { bare: 'اهداء', fixed: 'إهداء', allowAl: true },
  { bare: 'اهمال', fixed: 'إهمال', allowAl: true },
  { bare: 'ايضاح', fixed: 'إيضاح', allowAl: true },
  { bare: 'ايجاد', fixed: 'إيجاد', allowAl: true },
  { bare: 'ايجاب', fixed: 'إيجاب', allowAl: true },
  { bare: 'ايجابي', fixed: 'إيجابي', allowAl: true },
  { bare: 'ايجابية', fixed: 'إيجابية', allowAl: true },
  { bare: 'ايصاء', fixed: 'إيصاء', allowAl: true },
  { bare: 'ايصال', fixed: 'إيصال', allowAl: true },
  { bare: 'ايذاء', fixed: 'إيذاء', allowAl: true },
  { bare: 'احالة', fixed: 'إحالة', allowAl: true },
  { bare: 'احاطة', fixed: 'إحاطة', allowAl: true },
  { bare: 'ادارة', fixed: 'إدارة', allowAl: true },
  { bare: 'ادانة', fixed: 'إدانة', allowAl: true },
  { bare: 'ازالة', fixed: 'إزالة', allowAl: true },
  { bare: 'ازاحة', fixed: 'إزاحة', allowAl: true },
  { bare: 'اساءة', fixed: 'إساءة', allowAl: true },
  { bare: 'اصابة', fixed: 'إصابة', allowAl: true },
  { bare: 'اطاعة', fixed: 'إطاعة', allowAl: true },
  { bare: 'اطالة', fixed: 'إطالة', allowAl: true },
  { bare: 'اعادة', fixed: 'إعادة', allowAl: true },
  { bare: 'اعانة', fixed: 'إعانة', allowAl: true },
  { bare: 'اغاثة', fixed: 'إغاثة', allowAl: true },
  { bare: 'اقالة', fixed: 'إقالة', allowAl: true },
  { bare: 'اماتة', fixed: 'إماتة', allowAl: true },
  { bare: 'اهانة', fixed: 'إهانة', allowAl: true },
];

// ============================================================================
// 2. FIXED TANWEEN FATHAH LEXICON
// ============================================================================

const TANWEEN_SPECS: readonly LexiconEntrySpec[] = [
  // User-explicitly verified & added tanween words (covering all hamza/tanween combinations)
  { bare: 'ايضا', extraVariants: ['أيضا', 'ايضاً'], fixed: 'أيضاً', proclitics: 'conj' },
  { bare: 'شيئا', fixed: 'شيئاً', proclitics: 'conj' }, // شيئاً، وشيئاً، فشيئاً
  { bare: 'مختصرا', fixed: 'مختصراً', proclitics: 'conj' },
  { bare: 'نموذجا', fixed: 'نموذجاً', proclitics: 'conj' },
  { bare: 'شروطا', fixed: 'شروطاً', proclitics: 'conj' },
  { bare: 'احدا', extraVariants: ['أحدا', 'احداً'], fixed: 'أحداً', proclitics: 'conj' },
  { bare: 'حملا', fixed: 'حملاً', proclitics: 'conj' },
  { bare: 'ثقيلا', fixed: 'ثقيلاً', proclitics: 'conj' },
  { bare: 'احيانا', extraVariants: ['أحيانا', 'احياناً'], fixed: 'أحياناً', proclitics: 'conj' },

  // Core fixed tanween adverbs & scholarly modifiers
  { bare: 'جدا', fixed: 'جداً', proclitics: 'conj' },
  { bare: 'مثلا', fixed: 'مثلاً', proclitics: 'conj' },
  { bare: 'دائما', fixed: 'دائماً', proclitics: 'conj' },
  { bare: 'ابدا', extraVariants: ['أبدا', 'ابداً'], fixed: 'أبداً', proclitics: 'conj' },
  { bare: 'اصلا', extraVariants: ['أصلا', 'اصلاً'], fixed: 'أصلاً', proclitics: 'conj' },
  { bare: 'اولا', extraVariants: ['أولا', 'اولاً'], fixed: 'أولاً', proclitics: 'conj' },
  { bare: 'ثانيا', fixed: 'ثانياً', proclitics: 'conj' },
  { bare: 'ثالثا', fixed: 'ثالثاً', proclitics: 'conj' },
  { bare: 'رابعا', fixed: 'رابعاً', proclitics: 'conj' },
  { bare: 'خامسا', fixed: 'خامساً', proclitics: 'conj' },
  { bare: 'سادسا', fixed: 'سادساً', proclitics: 'conj' },
  { bare: 'سابعا', fixed: 'سابعاً', proclitics: 'conj' },
  { bare: 'ثامنا', fixed: 'ثامناً', proclitics: 'conj' },
  { bare: 'تاسعا', fixed: 'تاسعاً', proclitics: 'conj' },
  { bare: 'عاشرا', fixed: 'عاشراً', proclitics: 'conj' },
  { bare: 'اخيرا', extraVariants: ['أخيرا', 'اخيراً'], fixed: 'أخيراً', proclitics: 'conj' },
  { bare: 'تقريبا', fixed: 'تقريباً', proclitics: 'conj' },
  { bare: 'خصوصا', fixed: 'خصوصاً', proclitics: 'conj' },
  { bare: 'عموما', fixed: 'عموماً', proclitics: 'conj' },
  { bare: 'قطعا', fixed: 'قطعاً', proclitics: 'conj' },
  { bare: 'يقينا', fixed: 'يقيناً', proclitics: 'conj' },
  { bare: 'حتما', fixed: 'حتماً', proclitics: 'conj' },
  { bare: 'فعلا', fixed: 'فعلاً', proclitics: 'conj' },
  { bare: 'حقا', fixed: 'حقاً', proclitics: 'conj' },
  { bare: 'صدقا', fixed: 'صدقاً', proclitics: 'conj' },
  { bare: 'غالبا', fixed: 'غالباً', proclitics: 'conj' },
  { bare: 'نادرا', fixed: 'نادراً', proclitics: 'conj' },
  { bare: 'كثيرا', fixed: 'كثيراً', proclitics: 'conj' },
  { bare: 'قليلا', fixed: 'قليلاً', proclitics: 'conj' },
  { bare: 'طويلا', fixed: 'طويلاً', proclitics: 'conj' },
  { bare: 'سريعا', fixed: 'سريعاً', proclitics: 'conj' },
  { bare: 'جميعا', fixed: 'جميعاً', proclitics: 'conj' },
  { bare: 'معا', fixed: 'معاً', proclitics: 'conj' },
  { bare: 'سابقا', fixed: 'سابقاً', proclitics: 'conj' },
  { bare: 'لاحقا', fixed: 'لاحقاً', proclitics: 'conj' },
  { bare: 'مسبقا', fixed: 'مسبقاً', proclitics: 'conj' },
  { bare: 'مؤخرا', fixed: 'مؤخراً', proclitics: 'conj' },
  { bare: 'حاليا', fixed: 'حالياً', proclitics: 'conj' },
  { bare: 'يوميا', fixed: 'يومياً', proclitics: 'conj' },
  { bare: 'سنويا', fixed: 'سنوياً', proclitics: 'conj' },
  { bare: 'تلقائيا', fixed: 'تلقائياً', proclitics: 'conj' },
  { bare: 'تدريجيا', fixed: 'تدريجياً', proclitics: 'conj' },
  { bare: 'فورا', fixed: 'فوراً', proclitics: 'conj' },
  { bare: 'طوعا', fixed: 'طوعاً', proclitics: 'conj' },
  { bare: 'كرها', fixed: 'كرهاً', proclitics: 'conj' },
  { bare: 'عمدا', fixed: 'عمداً', proclitics: 'conj' },
  { bare: 'سهوا', fixed: 'سهواً', proclitics: 'conj' },
  { bare: 'تفصيلا', fixed: 'تفصيلاً', proclitics: 'conj' },
  { bare: 'اجمالا', extraVariants: ['إجمالا', 'اجمالاً'], fixed: 'إجمالاً', proclitics: 'conj' },
  { bare: 'مطلقا', fixed: 'مطلقاً', proclitics: 'conj' },
  { bare: 'نسبيا', fixed: 'نسبياً', proclitics: 'conj' },
  { bare: 'جزئيا', fixed: 'جزئياً', proclitics: 'conj' },
  { bare: 'كليا', fixed: 'كلياً', proclitics: 'conj' },
  { bare: 'نهائيا', fixed: 'نهائياً', proclitics: 'conj' },
  { bare: 'اساسا', extraVariants: ['أساسا', 'اساساً'], fixed: 'أساساً', proclitics: 'conj' },
  { bare: 'تماما', fixed: 'تماماً', proclitics: 'conj' },
  { bare: 'شرعا', fixed: 'شرعاً', proclitics: 'conj' },
  { bare: 'عرفا', fixed: 'عرفاً', proclitics: 'conj' },
  { bare: 'عقلا', fixed: 'عقلاً', proclitics: 'conj' },
  { bare: 'نقلا', fixed: 'نقلاً', proclitics: 'conj' },
  { bare: 'اصطلاحا', fixed: 'اصطلاحاً', proclitics: 'conj' },
  { bare: 'ظاهرا', fixed: 'ظاهراً', proclitics: 'conj' },
  { bare: 'باطنا', fixed: 'باطناً', proclitics: 'conj' },
  { bare: 'تاكيدا', extraVariants: ['تأكيدا', 'تاكيداً'], fixed: 'تأكيداً', proclitics: 'conj' },
  { bare: 'توضيحا', fixed: 'توضيحاً', proclitics: 'conj' },
  { bare: 'تحديدا', fixed: 'تحديداً', proclitics: 'conj' },
  { bare: 'تبعا', fixed: 'تبعاً', proclitics: 'conj' },
  { bare: 'استنادا', fixed: 'استناداً', proclitics: 'conj' },
  { bare: 'نظرا', fixed: 'نظراً', proclitics: 'conj' },
  { bare: 'خلافا', fixed: 'خلافاً', proclitics: 'conj' },
  { bare: 'وفاقا', fixed: 'وفاقاً', proclitics: 'conj' },
  { bare: 'حرصا', fixed: 'حرصاً', proclitics: 'conj' },
  { bare: 'خوفا', fixed: 'خوفاً', proclitics: 'conj' },
  { bare: 'طلبا', fixed: 'طلباً', proclitics: 'conj' },
  { bare: 'طبعا', fixed: 'طبعاً', proclitics: 'conj' },
  { bare: 'بديهيا', fixed: 'بديهياً', proclitics: 'conj' },
  { bare: 'عمليا', fixed: 'عملياً', proclitics: 'conj' },
  { bare: 'نظريا', fixed: 'نظرياً', proclitics: 'conj' },
  { bare: 'تاريخيا', fixed: 'تاريخياً', proclitics: 'conj' },
  { bare: 'اجتماعيا', fixed: 'اجتماعياً', proclitics: 'conj' },
  { bare: 'اخلاقيا', extraVariants: ['أخلاقيا', 'اخلاقياً'], fixed: 'أخلاقياً', proclitics: 'conj' },
  { bare: 'روحيا', fixed: 'روحياً', proclitics: 'conj' },
  { bare: 'معنويا', fixed: 'معنوياً', proclitics: 'conj' },
  { bare: 'ماديا', fixed: 'مادياً', proclitics: 'conj' },
];

// ============================================================================
// 3. FIXED INTERNAL SHADDAH LEXICON (NO SOLAR SHADDAH AFTER «ال»)
// ============================================================================

const SHADDAH_SPECS: readonly LexiconEntrySpec[] = [
  // User-explicitly verified & added internal-shaddah words (with «ال» + bare)
  { bare: 'نبي', fixed: 'نبيّ', allowAl: true }, // النبيّ (NO solar shaddah on ن)
  { bare: 'رزاق', fixed: 'رزّاق', allowAl: true }, // الرزّاق (NO solar shaddah on ر)
  { bare: 'قديس', fixed: 'قدّيس', allowAl: true },
  { bare: 'قديسة', fixed: 'قدّيسة', allowAl: true },
  { bare: 'قديسين', fixed: 'قدّيسين', allowAl: true },
  { bare: 'مرة', fixed: 'مرّة', allowAl: true },
  { bare: 'حجة', fixed: 'حجّة', allowAl: true },
  { bare: 'لذة', fixed: 'لذّة', allowAl: true }, // اللذّة (NO solar shaddah on ل), للذّة
  { bare: 'لذات', fixed: 'لذّات', allowAl: true },
  { bare: 'روحية', fixed: 'روحيّة', allowAl: true }, // الروحيّة (NO solar shaddah on ر)
  { bare: 'عبودية', fixed: 'عبوديّة', allowAl: true },
  { bare: 'الهية', extraVariants: ['إلهية', 'الهيّة'], fixed: 'إلهيّة', allowAl: true },
  { bare: 'اهمية', extraVariants: ['أهمية', 'اهمّية'], fixed: 'أهمّية', allowAl: true },
  { bare: 'سيد', fixed: 'سيّد', allowAl: true },
  { bare: 'سيدة', fixed: 'سيّدة', allowAl: true },
  { bare: 'سيدنا', fixed: 'سيّدنا', proclitics: 'all' },
  { bare: 'مجرد', fixed: 'مجرّد', allowAl: true },
  { bare: 'مجردة', fixed: 'مجرّدة', allowAl: true },

  // Unambiguous suffixed «لأنّ / بأنّ / كأنّ / فإنّ / إنّ / أنّ» (NO bare «بان» / «بأن» / «انه» / «انما»)
  { bare: 'لانهم', extraVariants: ['لأنهم'], fixed: 'لأنّهم', proclitics: 'conj' },
  { bare: 'لانه', extraVariants: ['لأنه'], fixed: 'لأنّه', proclitics: 'conj' },
  { bare: 'لانها', extraVariants: ['لأنها'], fixed: 'لأنّها', proclitics: 'conj' },
  { bare: 'لانهما', extraVariants: ['لأنهما'], fixed: 'لأنّهما', proclitics: 'conj' },
  { bare: 'لانكم', extraVariants: ['لأنكم'], fixed: 'لأنّكم', proclitics: 'conj' },
  { bare: 'لاننا', extraVariants: ['لأننا'], fixed: 'لأنّنا', proclitics: 'conj' },
  { bare: 'لانك', extraVariants: ['لأنك'], fixed: 'لأنّك', proclitics: 'conj' },
  { bare: 'لانهن', extraVariants: ['لأنهن'], fixed: 'لأنّهن', proclitics: 'conj' },
  { bare: 'لاني', extraVariants: ['لأني'], fixed: 'لأنّي', proclitics: 'conj' },

  { bare: 'بانه', extraVariants: ['بأنه'], fixed: 'بأنّه', proclitics: 'conj' },
  { bare: 'بانها', extraVariants: ['بأنها'], fixed: 'بأنّها', proclitics: 'conj' },
  { bare: 'بانهم', extraVariants: ['بأنهم'], fixed: 'بأنّهم', proclitics: 'conj' },
  { bare: 'بانهما', extraVariants: ['بأنهما'], fixed: 'بأنّهما', proclitics: 'conj' },
  { bare: 'بانكم', extraVariants: ['بأنكم'], fixed: 'بأنّكم', proclitics: 'conj' },
  { bare: 'باننا', extraVariants: ['بأننا'], fixed: 'بأنّنا', proclitics: 'conj' },
  { bare: 'بانك', extraVariants: ['بأنك'], fixed: 'بأنّك', proclitics: 'conj' },
  { bare: 'بانهن', extraVariants: ['بأنهن'], fixed: 'بأنّهن', proclitics: 'conj' },
  { bare: 'بأني', fixed: 'بأنّي', proclitics: 'conj' }, // Never map bare «باني» ("builder")

  { bare: 'كانه', extraVariants: ['كأنه'], fixed: 'كأنّه', proclitics: 'conj' },
  { bare: 'كانها', extraVariants: ['كأنها'], fixed: 'كأنّها', proclitics: 'conj' },
  { bare: 'كانهم', extraVariants: ['كأنهم'], fixed: 'كأنّهم', proclitics: 'conj' },
  { bare: 'كانكم', extraVariants: ['كأنكم'], fixed: 'كأنّكم', proclitics: 'conj' },
  { bare: 'كاننا', extraVariants: ['كأننا'], fixed: 'كأنّنا', proclitics: 'conj' },
  { bare: 'كانك', extraVariants: ['كأنك'], fixed: 'كأنّك', proclitics: 'conj' },

  { bare: 'فانه', extraVariants: ['فإنه'], fixed: 'فإنّه', proclitics: 'none' },
  { bare: 'فانها', extraVariants: ['فإنها'], fixed: 'فإنّها', proclitics: 'none' },
  { bare: 'فانهم', extraVariants: ['فإنهم'], fixed: 'فإنّهم', proclitics: 'none' },
  { bare: 'فانكم', extraVariants: ['فإنكم'], fixed: 'فإنّكم', proclitics: 'none' },
  { bare: 'فاننا', extraVariants: ['فإننا'], fixed: 'فإنّنا', proclitics: 'none' },
  { bare: 'فانك', extraVariants: ['فإنك'], fixed: 'فإنّك', proclitics: 'none' },

  // Already-hamzated suffixed إنّ/أنّ forms (never touch bare «انه» without hamza)
  { bare: 'إنه', fixed: 'إنّه', proclitics: 'conj' },
  { bare: 'إنها', fixed: 'إنّها', proclitics: 'conj' },
  { bare: 'إنهم', fixed: 'إنّهم', proclitics: 'conj' },
  { bare: 'إنكم', fixed: 'إنّكم', proclitics: 'conj' },
  { bare: 'إننا', fixed: 'إنّنا', proclitics: 'conj' },
  { bare: 'إنك', fixed: 'إنّك', proclitics: 'conj' },
  { bare: 'أنه', fixed: 'أنّه', proclitics: 'conj' },
  { bare: 'أنها', fixed: 'أنّها', proclitics: 'conj' },
  { bare: 'أنهم', fixed: 'أنّهم', proclitics: 'conj' },
  { bare: 'أنكم', fixed: 'أنّكم', proclitics: 'conj' },
  { bare: 'أننا', fixed: 'أنّنا', proclitics: 'conj' },
  { bare: 'أنك', fixed: 'أنّك', proclitics: 'conj' },

  // Core unambiguous scholarly & divine-name internal shaddah words (NO العامة, NO صديق, NO علامة)
  { bare: 'نبوة', fixed: 'نبوّة', allowAl: true },
  { bare: 'ربوبية', fixed: 'ربوبيّة', allowAl: true },
  { bare: 'الوهية', extraVariants: ['ألوهية', 'الوهيّة'], fixed: 'ألوهيّة', allowAl: true },
  { bare: 'اولوية', extraVariants: ['أولوية', 'اولويّة'], fixed: 'أولويّة', allowAl: true },
  { bare: 'ذرية', fixed: 'ذرّية', allowAl: true },
  { bare: 'نية', fixed: 'نيّة', allowAl: true },
  { bare: 'ذمة', fixed: 'ذمّة', allowAl: true },
  { bare: 'شدة', fixed: 'شدّة', allowAl: true },
  { bare: 'مدة', fixed: 'مدّة', allowAl: true },
  { bare: 'عدة', fixed: 'عدّة', allowAl: true },
  { bare: 'صحة', fixed: 'صحّة', allowAl: true },
  { bare: 'دقة', fixed: 'دقّة', allowAl: true },
  { bare: 'عفة', fixed: 'عفّة', allowAl: true },
  { bare: 'عزة', fixed: 'عزّة', allowAl: true },
  { bare: 'محبة', fixed: 'محبّة', allowAl: true },
  { bare: 'مودة', fixed: 'مودّة', allowAl: true },
  { bare: 'مشقة', fixed: 'مشقّة', allowAl: true },
  { bare: 'قوة', fixed: 'قوّة', allowAl: true },
  { bare: 'مكة', fixed: 'مكّة', proclitics: 'all' },
  { bare: 'محمد', fixed: 'محمّد', proclitics: 'all' },
  { bare: 'مؤلف', fixed: 'مؤلّف', allowAl: true },
  { bare: 'مصنف', fixed: 'مصنّف', allowAl: true },
  { bare: 'مقدس', fixed: 'مقدّس', allowAl: true },
  { bare: 'مقدسة', fixed: 'مقدّسة', allowAl: true },
  { bare: 'مقدمة', fixed: 'مقدّمة', allowAl: true },
  { bare: 'جبار', fixed: 'جبّار', allowAl: true },
  { bare: 'وهاب', fixed: 'وهّاب', allowAl: true },
  { bare: 'فتاح', fixed: 'فتّاح', allowAl: true },
  { bare: 'قهار', fixed: 'قهّار', allowAl: true },
  { bare: 'غفار', fixed: 'غفّار', allowAl: true },
  { bare: 'تواب', fixed: 'توّاب', allowAl: true },
  { bare: 'قدوس', fixed: 'قدّوس', allowAl: true },
  { bare: 'قيوم', fixed: 'قيّوم', allowAl: true },
  { bare: 'سبوح', fixed: 'سبّوح', allowAl: true },
];

// Compile lookup tables once at module load for O(1) lookups
const HAMZA_MAP = compileLexiconMap(HAMZA_SPECS);
const TANWEEN_MAP = compileLexiconMap(TANWEEN_SPECS);
const SHADDAH_MAP = compileLexiconMap(SHADDAH_SPECS);

// Context guard for «أيمان» (oaths / right hands) vs «إيمان» (faith)
const IMAN_GUARD_KEYS = new Set([
  'ايمان',
  'الايمان',
  'والايمان',
  'فالايمان',
  'بالايمان',
  'للايمان',
  'ايمانكم',
  'ايمانهم',
  'ايمانهن',
]);
const OATH_BEFORE_RE = /(?:كتاب|باب|ملكت|حلف|كفارة|الحنث\s+في)\s+$/;
const OATH_AFTER_RE = /^\s+(?:والنذور|والعهود|اللازمة|الكاذبة|الفاجرة)/;

function applyTokenMap(
  input: string,
  map: Map<string, string>,
  options?: { guardImanOaths?: boolean }
): LexiconApplyResult {
  const pairs: LexiconHit[] = [];
  ARABIC_TOKEN_RE.lastIndex = 0;

  const nextText = input.replace(ARABIC_TOKEN_RE, (token: string, offset: number) => {
    // Never alter words that already carry intentional vowel marks
    if (FULL_VOWEL_MARK_RE.test(token)) return token;

    const normalized = normalizePersianChars(token);
    const target = map.get(normalized);
    if (!target || target === token) return token;

    if (options?.guardImanOaths && IMAN_GUARD_KEYS.has(normalized)) {
      const before = normalizePersianChars(input.slice(Math.max(0, offset - 28), offset));
      const after = normalizePersianChars(
        input.slice(offset + token.length, offset + token.length + 28)
      );
      if (OATH_BEFORE_RE.test(before) || OATH_AFTER_RE.test(after)) {
        return token;
      }
    }

    pairs.push({ from: token, to: target });
    return target;
  });

  return { nextText, pairs };
}

// Safe contextual collocation for «لا إله» (avoids corrupting «واله الطاهرين» / «لاله وصحبه» / «فاله» / «وباله»)
const CONTEXTUAL_LA_ILAH_RE =
  /(?<![\u0621-\u065F\u0670-\u06D3])((?:[وفب]?لا|ألا|الا)\s+)اله(?![\u0621-\u065F\u0670-\u06D3])/g;

export function applyFixedHamzaLexicon(input: string): LexiconApplyResult {
  const base = applyTokenMap(input, HAMZA_MAP, { guardImanOaths: true });
  const pairs = [...base.pairs];

  CONTEXTUAL_LA_ILAH_RE.lastIndex = 0;
  const nextText = base.nextText.replace(
    CONTEXTUAL_LA_ILAH_RE,
    (matched: string, lead: string) => {
      const replaced = `${lead}إله`;
      pairs.push({ from: matched, to: replaced });
      return replaced;
    }
  );

  return { nextText, pairs };
}

export function applyFixedTanweenLexicon(input: string): LexiconApplyResult {
  return applyTokenMap(input, TANWEEN_MAP);
}

// Safe contextual collocation for verb «فردّ» (so noun «فرد» = "individual" is never touched)
const CONTEXTUAL_FARADDA_RE =
  /(?<![\u0621-\u065F\u0670-\u06D3])فرد(\s+(?:علي(?:ه|ها|هم|هما|هن|ك|كم|نا)|قائلاً|قائلا|بقوله|بقولها|بقولهم|جواباً|جوابا|ذلك))(?![\u0621-\u065F\u0670-\u06D3])/g;

export function applyFixedShaddahLexicon(input: string): LexiconApplyResult {
  const base = applyTokenMap(input, SHADDAH_MAP);
  const pairs = [...base.pairs];

  CONTEXTUAL_FARADDA_RE.lastIndex = 0;
  const nextText = base.nextText.replace(
    CONTEXTUAL_FARADDA_RE,
    (matched: string, follower: string) => {
      const replaced = `فردّ${follower}`;
      pairs.push({ from: matched, to: replaced });
      return replaced;
    }
  );

  return { nextText, pairs };
}

// ============================================================================
// 4. CONTEXTUAL TWELVE IMAMS TITLES («الإمام» + «الإمام عليّ» + «أمير المؤمنين»)
// ============================================================================

const TWELVE_IMAM_FOLLOWERS = [
  'عليّ',
  'علي',
  'المرتضى',
  'أمير\\s*المؤمنين',
  'امير\\s*المؤمنين',
  'الحسن',
  'المجتبى',
  'الحسين',
  'الشهيد',
  'السجّاد',
  'السجاد',
  'زين\\s+العابدين',
  'الباقر',
  'محمّد\\s+الباقر',
  'محمد\\s+الباقر',
  'الصادق',
  'جعفر\\s+الصادق',
  'الكاظم',
  'موسى\\s+الكاظم',
  'موسى\\s+بن\\s+جعفر',
  'الرضا',
  'الرّضا',
  'الجواد',
  'التقيّ',
  'التقي',
  'محمّد\\s+الجواد',
  'محمد\\s+الجواد',
  'الهادي',
  'النقيّ',
  'النقي',
  'العسكريّ',
  'العسكري',
  'المهديّ',
  'المهدي',
  'الحجّة',
  'الحجة',
  'المنتظر',
  'القائم',
  'صاحب\\s+الزمان',
  'صاحب\\s+العصر',
  'بقيّة\\s+الله',
  'بقية\\s+الله',
  'المعصوم',
  'أبي\\s+الحسن',
  'أبو\\s+الحسن',
  'أبي\\s+عبد\\s*الله',
  'أبو\\s+عبد\\s*الله',
  'أبي\\s+جعفر',
  'أبو\\s+جعفر',
  'أبي\\s+محمّد',
  'أبي\\s+محمد',
  'أبو\\s+محمّد',
  'أبو\\s+محمد',
  '\\(\\s*ع\\s*\\)',
  'عليه\\s+السلام',
].join('|');

const IMAM_BEFORE_TWELVE_RE = new RegExp(
  `(?<![\\u0621-\\u065F\\u0670-\\u06D3])((?:[وف][بك]?|[بك])?ال|[وف]?لل)امام(?=\\s+(?:${TWELVE_IMAM_FOLLOWERS})(?![\\u0621-\\u065F\\u0670-\\u06D3]))`,
  'g'
);

const AMIR_ALMUMININ_RE =
  /(?<![\u0621-\u065F\u0670-\u06D3])([وفبكل]?)(?:ام[يى]ر\s*المؤمن[يى]ن|أم[يى]رالمؤمن[يى]ن|أمیر\s+المؤمن[يى]ن|أمير\s+المؤمنین)(?![\u0621-\u065F\u0670-\u06D3])/g;

const IMAM_OR_AMIR_ALI_RE =
  /(?<![\u0621-\u065F\u0670-\u06D3])((?:(?:[وف][بك]?|[بك])?الإمام|(?:[وف]?للإمام)|(?:[وفبكل]?أمير\s+المؤمنين))\s+)عل[يى](?![\u0621-\u065F\u0670-\u06D3])/g;

export function applyImamTitlesLexicon(input: string): LexiconApplyResult {
  const pairs: LexiconHit[] = [];
  let current = input;

  // Step 1: Normalize «اميرالمؤمنين» / «أميرالمؤمنين» / «امير المؤمنين» -> «أمير المؤمنين»
  AMIR_ALMUMININ_RE.lastIndex = 0;
  current = current.replace(
    AMIR_ALMUMININ_RE,
    (matched: string, proclitic: string) => {
      const replaced = `${proclitic}أمير المؤمنين`;
      if (replaced !== matched) {
        pairs.push({ from: matched, to: replaced });
      }
      return replaced;
    }
  );

  // Step 2: Convert «الامام» / «للامام» -> «الإمام» / «للإمام» strictly before the Twelve Imams' names & titles
  IMAM_BEFORE_TWELVE_RE.lastIndex = 0;
  current = current.replace(
    IMAM_BEFORE_TWELVE_RE,
    (matched: string, prefix: string) => {
      const replaced = `${prefix}إمام`;
      if (replaced !== matched) {
        pairs.push({ from: matched, to: replaced });
      }
      return replaced;
    }
  );

  // Step 3: Add shaddah to «عليّ» specifically after «الإمام» or «أمير المؤمنين»
  IMAM_OR_AMIR_ALI_RE.lastIndex = 0;
  current = current.replace(
    IMAM_OR_AMIR_ALI_RE,
    (matched: string, lead: string) => {
      const replaced = `${lead}عليّ`;
      if (replaced !== matched) {
        pairs.push({ from: matched, to: replaced });
      }
      return replaced;
    }
  );

  return { nextText: current, pairs };
}
