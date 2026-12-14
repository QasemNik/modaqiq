import {
  DocParagraph,
  EditorialEdit,
  GrammarDiscipline,
  GrammarSeverity,
} from './types';

const ARABIC_WORD_CLASS =
  '\\u0621-\\u065F\\u0670-\\u06D3\\u06FA-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF';
const DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;

export interface OfflineGrammarAuditOptions {
  /** Layer 3 protection: mask ﴿...﴾ Quranic verses and «...» Ma'soom narrations before scanning */
  skipProtectedQuotes?: boolean;
  /** Book Glossary terms explicitly approved by the scholar (never flagged) */
  glossaryTerms?: string[];
}

interface GrammarPatternRule {
  id: string;
  discipline: GrammarDiscipline;
  severity: GrammarSeverity;
  ruleName: string;
  regex: RegExp;
  buildMatch: (match: RegExpExecArray) => {
    original: string;
    suggested: string;
    reason: string;
  } | null;
}

/**
 * Strips Quranic spans ﴿...﴾ and Ma'soom narration spans «...» by replacing them
 * with same-length placeholder tokens so Layer 1 and Layer 3 checks never fire
 * inside sacred or quoted classical texts.
 */
export function maskQuotesForGrammarAudit(text: string): {
  masked: string;
  tokens: Map<string, string>;
} {
  const tokens = new Map<string, string>();
  let idx = 0;
  const masked = text
    .replace(/﴿[^﴾]*﴾/g, (m) => {
      const key = `\uE100Q${idx++}\uE101`;
      tokens.set(key, m);
      return key;
    })
    .replace(/«[^»]*»/g, (m) => {
      const key = `\uE100H${idx++}\uE101`;
      tokens.set(key, m);
      return key;
    });
  return { masked, tokens };
}

/**
 * Checks whether a claimed excerpt exists outside protected ﴿...﴾ and «...» spans.
 * Used as a server-side & client-side Layer 3 guard.
 */
export function excerptExistsOutsideProtectedQuotes(
  text: string,
  excerpt: string
): boolean {
  if (!excerpt) return false;
  const { masked } = maskQuotesForGrammarAudit(text);
  return masked.includes(excerpt);
}

// 1. Defective (معتلّ الآخر) imperfect verbs whose final weak letter MUST be dropped in jussive (جزم)
const JUSSIVE_DEFECTIVE_VERBS: Record<string, { jussive: string; vowelNote: string }> = {
  يرى: { jussive: 'يرَ', vowelNote: 'حذف الألف المقصورة' },
  ترى: { jussive: 'ترَ', vowelNote: 'حذف الألف المقصورة' },
  نرى: { jussive: 'نرَ', vowelNote: 'حذف الألف المقصورة' },
  أرى: { jussive: 'أرَ', vowelNote: 'حذف الألف المقصورة' },
  يدعو: { jussive: 'يدعُ', vowelNote: 'حذف الواو' },
  تدعو: { jussive: 'تدعُ', vowelNote: 'حذف الواو' },
  ندعو: { jussive: 'ندعُ', vowelNote: 'حذف الواو' },
  أدعو: { jussive: 'أدعُ', vowelNote: 'حذف الواو' },
  يمشي: { jussive: 'يمشِ', vowelNote: 'حذف الياء' },
  تمشي: { jussive: 'تمشِ', vowelNote: 'حذف الياء' },
  يسعى: { jussive: 'يسعَ', vowelNote: 'حذف الألف المقصورة' },
  تسعى: { jussive: 'تسعَ', vowelNote: 'حذف الألف المقصورة' },
  ينسى: { jussive: 'ينسَ', vowelNote: 'حذف الألف المقصورة' },
  تنسى: { jussive: 'تنسَ', vowelNote: 'حذف الألف المقصورة' },
  يبقى: { jussive: 'يبقَ', vowelNote: 'حذف الألف المقصورة' },
  تبقى: { jussive: 'تبقَ', vowelNote: 'حذف الألف المقصورة' },
  يأتي: { jussive: 'يأتِ', vowelNote: 'حذف الياء' },
  تأتي: { jussive: 'تأتِ', vowelNote: 'حذف الياء' },
  نأتي: { jussive: 'نأتِ', vowelNote: 'حذف الياء' },
  يقضي: { jussive: 'يقضِ', vowelNote: 'حذف الياء' },
  تقضي: { jussive: 'تقضِ', vowelNote: 'حذف الياء' },
  يهدي: { jussive: 'يهدِ', vowelNote: 'حذف الياء' },
  تهدي: { jussive: 'تهدِ', vowelNote: 'حذف الياء' },
  يرضى: { jussive: 'يرضَ', vowelNote: 'حذف الألف المقصورة' },
  ترضى: { jussive: 'ترضَ', vowelNote: 'حذف الألف المقصورة' },
  ينتهي: { jussive: 'ينتهِ', vowelNote: 'حذف الياء' },
  تنتهي: { jussive: 'تنتهِ', vowelNote: 'حذف الياء' },
  يقتضي: { jussive: 'يقتضِ', vowelNote: 'حذف الياء' },
  تقتضي: { jussive: 'تقتضِ', vowelNote: 'حذف الياء' },
  يتولى: { jussive: 'يتولَّ', vowelNote: 'حذف الألف المقصورة' },
  يستوي: { jussive: 'يستوِ', vowelNote: 'حذف الياء' },
  يخلو: { jussive: 'يخلُ', vowelNote: 'حذف الواو' },
  تخلو: { jussive: 'تخلُ', vowelNote: 'حذف الواو' },
  يرجو: { jussive: 'يرجُ', vowelNote: 'حذف الواو' },
  يدنو: { jussive: 'يدنُ', vowelNote: 'حذف الواو' },
  يعفو: { jussive: 'يعفُ', vowelNote: 'حذف الواو' },
  ينمو: { jussive: 'ينمُ', vowelNote: 'حذف الواو' },
  يجري: { jussive: 'يجرِ', vowelNote: 'حذف الياء' },
  تجري: { jussive: 'تجرِ', vowelNote: 'حذف الياء' },
  يبني: { jussive: 'يبنِ', vowelNote: 'حذف الياء' },
  يرمي: { jussive: 'يرمِ', vowelNote: 'حذف الياء' },
  يخشى: { jussive: 'يخشَ', vowelNote: 'حذف الألف المقصورة' },
  تخشى: { jussive: 'تخشَ', vowelNote: 'حذف الألف المقصورة' },
  يأبى: { jussive: 'يأبَ', vowelNote: 'حذف الألف المقصورة' },
  يعطي: { jussive: 'يعطِ', vowelNote: 'حذف الياء' },
  تعطي: { jussive: 'تعطِ', vowelNote: 'حذف الياء' },
  يلقي: { jussive: 'يلقِ', vowelNote: 'حذف الياء' },
  يؤدي: { jussive: 'يؤدِّ', vowelNote: 'حذف الياء' },
  تؤدي: { jussive: 'تؤدِّ', vowelNote: 'حذف الياء' },
  يتلقى: { jussive: 'يتلقَّ', vowelNote: 'حذف الألف المقصورة' },
  يستثني: { jussive: 'يستثنِ', vowelNote: 'حذف الياء' },
  يكتفي: { jussive: 'يكتفِ', vowelNote: 'حذف الياء' },
  يعتني: { jussive: 'يعتنِ', vowelNote: 'حذف الياء' },
};

const JUSSIVE_DEFECTIVE_KEYS = Object.keys(JUSSIVE_DEFECTIVE_VERBS).join('|');

// 2. Unambiguous Five-Verb (الأفعال الخمسة) plural forms that must lose trailing نون after جازم/ناصب
const FIVE_VERBS_PLURAL = [
  'يقولون',
  'تقولون',
  'يعلمون',
  'تعلمون',
  'يفعلون',
  'تفعلون',
  'يعملون',
  'تعملون',
  'يريدون',
  'تريدون',
  'يذهبون',
  'تذهبون',
  'يذكرون',
  'تذكرون',
  'يعتقدون',
  'تعتقدون',
  'يؤمنون',
  'تؤمنون',
  'يقرؤون',
  'يقرأون',
  'يكتبون',
  'تكتبون',
  'ينظرون',
  'تنظرون',
  'يسمعون',
  'تسمعون',
  'يجدون',
  'تجدون',
  'يأخذون',
  'تأخذون',
  'يأتون',
  'تأتون',
  'يستطيعون',
  'تستطيعون',
  'يتبعون',
  'تتبعون',
  'يختلفون',
  'يتفقون',
  'يقبلون',
  'تقبلون',
  'يرفضون',
  'يعرفون',
  'تعرفون',
  'يحكمون',
  'يصلون',
  'يصومون',
  'يشهدون',
  'يحفظون',
  'يقدرون',
  'يفهمون',
  'يرجعون',
  'يدخلون',
  'يخرجون',
  'ينزلون',
  'يروون',
  'ينقلون',
  'يشيرون',
  'يستدلون',
  'يستنبطون',
  'يفسرون',
  'يحتجون',
  'يلتزمون',
];

const FIVE_VERBS_PATTERN = FIVE_VERBS_PLURAL.join('|');

// 3. Definite sound masculine plurals (جمع مذكر سالم معرّف بـ ال) unambiguous in scholarly Arabic
const SOUND_MASC_PLURALS_NOM = [
  'المؤمنون',
  'المسلمون',
  'المتكلمون',
  'المفسرون',
  'المحدثون',
  'الأصوليون',
  'الاصوليون',
  'الباحثون',
  'المحققون',
  'المتأخرون',
  'المتقدمون',
  'المعاصرون',
  'المشركون',
  'الكافرون',
  'المنافقون',
  'الصادقون',
  'الصالحون',
  'العارفون',
  'الراوون',
  'الناقلون',
  'المعصومون',
  'المخالفون',
  'القائلون',
  'الذاهبون',
  'المانعون',
  'المجيزون',
  'المجاهدون',
  'المهاجرون',
  'الأنصاريون',
  'المكلفون',
  'المجتهدون',
  'المقلدون',
  'المصنفون',
  'المؤلفون',
  'المترجمون',
  'الشارحون',
  'المدققون',
  'المعترضون',
  'المستدلون',
  'المثبتون',
  'الناظرون',
];

const SOUND_MASC_PLURALS_PATTERN = SOUND_MASC_PLURALS_NOM.join('|');

// 4. Unambiguous morphological hamza errors in Form VIII/X masdars (وصل لا قطع)
const WASL_MASDAR_ERRORS: Record<string, string> = {
  إستعمال: 'استعمال',
  إستدلال: 'استدلال',
  إستنباط: 'استنباط',
  إستحباب: 'استحباب',
  إستصحاب: 'استصحاب',
  إستثناء: 'استثناء',
  إستفهام: 'استفهام',
  إستقرار: 'استقرار',
  إستغفار: 'استغفار',
  إستنتاج: 'استنتاج',
  إستقراء: 'استقراء',
  إستعانة: 'استعانة',
  إستجابة: 'استجابة',
  إستقامة: 'استقامة',
  إجتهاد: 'اجتهاد',
  إختلاف: 'اختلاف',
  إتفاق: 'اتفاق',
  إنتشار: 'انتشار',
  إعتقاد: 'اعتقاد',
  إعتماد: 'اعتماد',
  إعتبار: 'اعتبار',
  إحتياط: 'احتياط',
  إلتزام: 'التزام',
  إمتناع: 'امتناع',
  إشتراط: 'اشتراط',
  إقتضاء: 'اقتضاء',
  إنتقال: 'انتقال',
  إحتمال: 'احتمال',
  إنتهاء: 'انتهاء',
  إبتداء: 'ابتداء',
  إحتجاج: 'احتجاج',
  إستشهاد: 'استشهاد',
  إستظهار: 'استظهار',
  إستنكار: 'استنكار',
  إعتراض: 'اعتراض',
  إستبعاد: 'استبعاد',
};

const WASL_MASDAR_KEYS = Object.keys(WASL_MASDAR_ERRORS).join('|');

// 5. Unambiguous Form IV (إفعال) masdars written without hamza
const QAT_MASDAR_ERRORS: Record<string, string> = {
  اثبات: 'إثبات',
  ابطال: 'إبطال',
  اجماع: 'إجماع',
  احصاء: 'إحصاء',
  اخراج: 'إخراج',
  ادخال: 'إدخال',
  ادراك: 'إدراك',
  ارادة: 'إرادة',
  ارشاد: 'إرشاد',
  اسناد: 'إسناد',
  اشارة: 'إشارة',
  اصدار: 'إصدار',
  اضافة: 'إضافة',
  اطلاق: 'إطلاق',
  اعراب: 'إعراب',
  اعطاء: 'إعطاء',
  افادة: 'إفادة',
  اقرار: 'إقرار',
  اكرام: 'إكرام',
  الزام: 'إلزام',
  امكان: 'إمكان',
  انكار: 'إنكار',
  ايضاح: 'إيضاح',
  ايمان: 'إيمان',
  ايجاب: 'إيجاب',
  ايجاز: 'إيجاز',
  ايراد: 'إيراد',
};

const QAT_MASDAR_KEYS = Object.keys(QAT_MASDAR_ERRORS).join('|');

// 6. Common morphological passive-participle / broken-plural mistakes
const MORPHOLOGICAL_LEXICAL_ERRORS: Record<
  string,
  { suggested: string; severity: GrammarSeverity; reason: string }
> = {
  مدراء: {
    suggested: 'مديرون',
    severity: 'possible',
    reason:
      '«مدير» اسم فاعل من الفعل الرباعي (أدار)، والقياس الصرفي جمعه جمعاً سالماً: «مديرون / مديرين» لا «مدراء».',
  },
  أخصائي: {
    suggested: 'اختصاصي',
    severity: 'possible',
    reason:
      'القياس الصرفي في النسبة إلى المصدر «اختصاص» هو «اختصاصي»، أما «أخصائي» فغير قياسية في الصرف الفصيح.',
  },
  أخصائيين: {
    suggested: 'اختصاصيين',
    severity: 'possible',
    reason:
      'القياس الصرفي في النسبة إلى المصدر «اختصاص» هو «اختصاصيين» لا «أخصائيين».',
  },
  مباع: {
    suggested: 'مبيع',
    severity: 'confirmed',
    reason:
      'اسم المفعول من الفعل الثلاثي الأجوف اليائي «باع» هو «مَبيع» (على وزن مَفْعول بعد الإعلال) لا «مُباع».',
  },
  المباع: {
    suggested: 'المبيع',
    severity: 'confirmed',
    reason:
      'اسم المفعول من الفعل الثلاثي الأجوف اليائي «باع» هو «المَبيع» لا «المُباع».',
  },
  مباعة: {
    suggested: 'مبيعة',
    severity: 'confirmed',
    reason:
      'اسم المفعول المؤنث من الثلاثي «باع» هو «مَبيعة» لا «مُباعة».',
  },
  مصان: {
    suggested: 'مصون',
    severity: 'confirmed',
    reason:
      'اسم المفعول من الفعل الثلاثي الأجوف الواوي «صان» هو «مَصون» لا «مُصان».',
  },
  المصان: {
    suggested: 'المصون',
    severity: 'confirmed',
    reason:
      'اسم المفعول من الفعل الثلاثي الأجوف الواوي «صان» هو «المَصون» لا «المُصان».',
  },
  ملام: {
    suggested: 'ملوم',
    severity: 'possible',
    reason:
      'اسم المفعول من الثلاثي «لام» هو «مَلوم»؛ أمّا «مُلام» فمن الرباعي (ألام)، فراجِع المقصود الصرفي في السياق.',
  },
};

const MORPHOLOGICAL_LEXICAL_KEYS = Object.keys(MORPHOLOGICAL_LEXICAL_ERRORS).join('|');

// 7. Number-gender polarity (العدد والمعدود) for 3..9 with unambiguous feminine/masculine plural nouns
const FEMININE_COUNTED_PLURALS = [
  'سنوات',
  'آيات',
  'روايات',
  'أحاديث',
  'مرات',
  'صفحات',
  'فقرات',
  'نقاط',
  'حالات',
  'مسائل',
  'قواعد',
  'ملاحظات',
  'خطوات',
  'كلمات',
  'جمل',
  'مقدمات',
  'نتائج',
  'جهات',
  'طرق',
  'صور',
  'مراحل',
];
// Note: 'أحاديث' singular is 'حديث' (masculine!), so EXCLUDE it from feminine list!
const STRICT_FEMININE_PLURALS = FEMININE_COUNTED_PLURALS.filter(
  (w) => w !== 'أحاديث'
);
const STRICT_MASCULINE_PLURALS = [
  'كتب',
  'أيام',
  'أشهر',
  'أقوال',
  'أحاديث',
  'شروط',
  'أسباب',
  'أدلة',
  'مواضع',
  'موارد',
  'فصول',
  'أبواب',
  'أقسام',
  'أنواع',
  'أركان',
  'أصول',
  'فروع',
  'أمثلة',
  'مباحث',
  'وجوه',
  'رجال',
  'علماء',
];

const NUM_FEM_TO_MASC: Record<string, string> = {
  ثلاثة: 'ثلاث',
  أربعة: 'أربع',
  اربعة: 'أربع',
  خمسة: 'خمس',
  ستة: 'ست',
  سبعة: 'سبع',
  ثمانية: 'ثماني',
  تسعة: 'تسع',
};

const NUM_MASC_TO_FEM: Record<string, string> = {
  ثلاث: 'ثلاثة',
  أربع: 'أربعة',
  اربع: 'أربعة',
  خمس: 'خمسة',
  ست: 'ستة',
  سبع: 'سبعة',
  ثماني: 'ثمانية',
  تسع: 'تسعة',
};

function stripDiacritics(s: string): string {
  return s.replace(DIACRITICS_RE, '');
}

const OFFLINE_GRAMMAR_RULES: GrammarPatternRule[] = [
  // Rule 1: Jussive defective verbs (لم / ولم / فلم / لمّا + معتل الآخر بحرف العلّة)
  {
    id: 'nahw-jussive-defective',
    discipline: 'nahw',
    severity: 'confirmed',
    ruleName: 'جزم المضارع المعتلّ الآخر بحذف حرف العلّة',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])([وف])?(لم|لمّا|لما)\\s+(${JUSSIVE_DEFECTIVE_KEYS})(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => {
      const clitic = m[1] || '';
      const particle = m[2];
      const verb = m[3];
      // Avoid false positive on «لما» (when/as) unless it's clearly «لم» or vocalized «لمّا»
      if (particle === 'لما') return null;
      const entry = JUSSIVE_DEFECTIVE_VERBS[verb];
      if (!entry) return null;
      return {
        original: m[0],
        suggested: `${clitic}${particle} ${entry.jussive}`,
        reason: `الفعل «${verb}» مضارع مجزوم بـ«${particle}» وعلامة جزمه ${entry.vowelNote} لأنه معتلّ الآخر؛ الصواب: «${clitic}${particle} ${entry.jussive}».`,
      };
    },
  },

  // Rule 2: Jussive/Subjunctive Five Verbs (لم / ولم / فلم / لن / كي / لكي + الأفعال الخمسة بثبوت النون)
  {
    id: 'nahw-five-verbs-nun',
    discipline: 'nahw',
    severity: 'confirmed',
    ruleName: 'حذف النون في الأفعال الخمسة بعد الجازم أو الناصب',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])([وف])?(لم|لن|كي|لكي|لمّا)\\s+(${FIVE_VERBS_PATTERN})(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => {
      const clitic = m[1] || '';
      const particle = m[2];
      const verb = m[3];
      if (!verb.endsWith('ون')) return null;
      const fixedVerb = `${verb.slice(0, -1)}ا`; // e.g. يقولون -> يقولوا
      const caseLabel = particle === 'لم' || particle === 'لمّا' ? 'جزم' : 'نصب';
      return {
        original: m[0],
        suggested: `${clitic}${particle} ${fixedVerb}`,
        reason: `الفعل «${verb}» من الأفعال الخمسة وقد سُبق بأداة ${caseLabel} («${particle}»)، وعلامة ${caseLabel}ه حذف النون وإثبات ألف التفريق؛ الصواب: «${clitic}${particle} ${fixedVerb}».`,
      };
    },
  },

  // Rule 3: Sound masculine plural nominative after explicit prepositions
  {
    id: 'nahw-prep-sound-plural',
    discipline: 'nahw',
    severity: 'confirmed',
    ruleName: 'جرّ جمع المذكر السالم بالياء بعد حرف الجرّ',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])([وف])?(في|على|إلى|الى|عن|من|بين)\\s+(${SOUND_MASC_PLURALS_PATTERN})(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => {
      const clitic = m[1] || '';
      const prep = m[2];
      const noun = m[3];
      const fixedNoun = `${noun.slice(0, -2)}ين`;
      const role = prep === 'بين' ? 'مضاف إليه مجرور بعد «بين»' : `اسم مجرور بحرف الجرّ «${prep}»`;
      return {
        original: m[0],
        suggested: `${clitic}${prep} ${fixedNoun}`,
        reason: `«${noun}» ${role}، وعلامة جرّه الياء لأنه جمع مذكر سالم؛ الصواب: «${clitic}${prep} ${fixedNoun}».`,
      };
    },
  },

  // Rule 4: Sound masculine plural nominative directly after إنّ / أنّ / لكنّ / لعلّ / ليت
  {
    id: 'nahw-inna-sound-plural',
    discipline: 'nahw',
    severity: 'confirmed',
    ruleName: 'نصب اسم «إنّ» وأخواتها بالياء في جمع المذكر السالم',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])([وف])?(إنّ|أنّ|لكنّ|لعلّ|لعل|ليت|كأنّ|كأن)\\s+(${SOUND_MASC_PLURALS_PATTERN})(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => {
      const clitic = m[1] || '';
      const particle = m[2];
      const noun = m[3];
      const fixedNoun = `${noun.slice(0, -2)}ين`;
      return {
        original: m[0],
        suggested: `${clitic}${particle} ${fixedNoun}`,
        reason: `«${noun}» اسم «${particle}» منصوب وعلامة نصبه الياء لأنه جمع مذكر سالم؛ الصواب: «${clitic}${particle} ${fixedNoun}».`,
      };
    },
  },

  // Rule 5: Five Nouns (الأسماء الخمسة) in nominative after explicit preposition
  {
    id: 'nahw-five-nouns-prep',
    discipline: 'nahw',
    severity: 'confirmed',
    ruleName: 'جرّ الأسماء الخمسة بالياء بعد حرف الجرّ',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])([وف])?(عن|من|إلى|الى|على|في)\\s+(أبو|ابو|أخو|اخو|ذو)\\s+([\\u0621-\\u064A]{2,})`,
      'g'
    ),
    buildMatch: (m) => {
      const clitic = m[1] || '';
      const prep = m[2];
      const fiveNoun = m[3];
      const nextWord = m[4];
      const clean = stripDiacritics(fiveNoun);
      const genitiveMap: Record<string, string> = {
        أبو: 'أبي',
        ابو: 'أبي',
        أخو: 'أخي',
        اخو: 'أخي',
        ذو: 'ذي',
      };
      const fixed = genitiveMap[clean];
      if (!fixed) return null;
      return {
        original: m[0],
        suggested: `${clitic}${prep} ${fixed} ${nextWord}`,
        reason: `«${fiveNoun}» من الأسماء الخمسة وقد وقع مجروراً بحرف الجرّ «${prep}»، وعلامة جرّه الياء؛ الصواب: «${clitic}${prep} ${fixed} ${nextWord}».`,
      };
    },
  },

  // Rule 6: Number-gender polarity 3..9 with feminine plurals (e.g. ثلاثة سنوات -> ثلاث سنوات)
  {
    id: 'nahw-number-fem-plural',
    discipline: 'nahw',
    severity: 'confirmed',
    ruleName: 'مخالفة العدد (٣–٩) لمعدوده المؤنث تذكيراً وتأنيثاً',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])(${Object.keys(NUM_FEM_TO_MASC).join('|')})\\s+(${STRICT_FEMININE_PLURALS.join('|')})(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => {
      const num = m[1];
      const counted = m[2];
      const fixedNum = NUM_FEM_TO_MASC[num];
      if (!fixedNum) return null;
      return {
        original: m[0],
        suggested: `${fixedNum} ${counted}`,
        reason: `الأعداد من (٣ إلى ٩) تخالف المعدود في التذكير والتأنيث؛ ومفرد «${counted}» مؤنث، فوجب تذكير العدد: «${fixedNum} ${counted}».`,
      };
    },
  },

  // Rule 7: Number-gender polarity 3..9 with masculine plurals (e.g. ثلاث كتب -> ثلاثة كتب)
  {
    id: 'nahw-number-masc-plural',
    discipline: 'nahw',
    severity: 'confirmed',
    ruleName: 'مخالفة العدد (٣–٩) لمعدوده المذكّر تذكيراً وتأنيثاً',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])(${Object.keys(NUM_MASC_TO_FEM).join('|')})\\s+(${STRICT_MASCULINE_PLURALS.join('|')})(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => {
      const num = m[1];
      const counted = m[2];
      const fixedNum = NUM_MASC_TO_FEM[num];
      if (!fixedNum) return null;
      return {
        original: m[0],
        suggested: `${fixedNum} ${counted}`,
        reason: `الأعداد من (٣ إلى ٩) تخالف المعدود في التذكير والتأنيث؛ ومفرد «${counted}» مذكّر، فوجب تأنيث العدد: «${fixedNum} ${counted}».`,
      };
    },
  },

  // Rule 8: Form VIII/X masdars written with hamzat qat' instead of wasl (صرف)
  {
    id: 'sarf-wasl-masdar',
    discipline: 'sarf',
    severity: 'confirmed',
    ruleName: 'همزة الوصل في مصادر الخماسي والسداسي',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])([وفبكل]?)(${WASL_MASDAR_KEYS})(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => {
      const prefix = m[1] || '';
      const word = m[2];
      const fixed = WASL_MASDAR_ERRORS[word];
      if (!fixed) return null;
      return {
        original: m[0],
        suggested: `${prefix}${fixed}`,
        reason: `«${fixed}» مصدر لفعل خماسي أو سداسي، وهمزته همزة وصل تُكتب ألفاً مجرّدة من الهمزة في القياس الصرفي.`,
      };
    },
  },

  // Rule 9: Form IV (إفعال) masdars missing hamzat qat' (صرف)
  {
    id: 'sarf-qat-masdar',
    discipline: 'sarf',
    severity: 'confirmed',
    ruleName: 'همزة القطع في مصادر الفعل الرباعي (إفعال)',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])([وفب]?)((?:ال)?)(${QAT_MASDAR_KEYS})(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => {
      const prefix = m[1] || '';
      const al = m[2] || '';
      const word = m[3];
      const fixed = QAT_MASDAR_ERRORS[word];
      if (!fixed) return null;
      return {
        original: m[0],
        suggested: `${prefix}${al}${fixed}`,
        reason: `«${fixed}» مصدر لفعل رباعي على وزن (إفعال)، وهمزته همزة قطع واجبة الإثبات تحت الألف.`,
      };
    },
  },

  // Rule 10: Common morphological mistakes (مباع/مصان/مدراء/أخصائي)
  {
    id: 'sarf-lexical-forms',
    discipline: 'sarf',
    severity: 'possible',
    ruleName: 'تنبيه صرفي في الاشتقاق والجمع القياسي',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])(${MORPHOLOGICAL_LEXICAL_KEYS})(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => {
      const word = m[1];
      const entry = MORPHOLOGICAL_LEXICAL_ERRORS[word];
      if (!entry) return null;
      return {
        original: word,
        suggested: entry.suggested,
        reason: entry.reason,
      };
    },
  },

  // Rule 11: Common Arabic scholarly spelling errors (100% offline zero-cost spellchecker)
  {
    id: 'sarf-common-typos',
    discipline: 'sarf',
    severity: 'confirmed',
    ruleName: 'تصحيح خطأ إملائي شائع (فحص محلي فوري)',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])([وفلبك])?(هؤولاء|هولاء|لاكن|هاذا|هاذه|ذالك|أولائك|اولائك|مسؤل|مسؤلية|شؤؤن|اللّه|إبن|إبنة|إثنين|إثنتين)(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => {
      const clitic = m[1] || '';
      const raw = m[2];
      const fixMap: Record<string, { fixed: string; note: string }> = {
        هؤولاء: { fixed: 'هؤلاء', note: 'تُكتب «هؤلاء» بهمزة على الواو دون ألف بعد الهاء.' },
        هولاء: { fixed: 'هؤلاء', note: 'تُكتب «هؤلاء» بهمزة على الواو.' },
        لاكن: { fixed: 'لكن', note: 'تُكتب «لكن» بألف منطوقة غير مكتوبة.' },
        هاذا: { fixed: 'هذا', note: 'تُكتب «هذا» بحذف الألف رسماً.' },
        هاذه: { fixed: 'هذه', note: 'تُكتب «هذه» بحذف الألف رسماً.' },
        ذالك: { fixed: 'ذلك', note: 'تُكتب «ذلك» بحذف الألف رسماً.' },
        أولائك: { fixed: 'أولئك', note: 'تُكتب «أولئك» بهمزة على نبرة دون ألف.' },
        اولائك: { fixed: 'أولئك', note: 'تُكتب «أولئك» بهمزة على نبرة دون ألف.' },
        مسؤل: { fixed: 'مسؤول', note: 'تُكتب «مسؤول» بواوين وفق الرسم العربي المعتمد.' },
        مسؤلية: { fixed: 'مسؤولية', note: 'تُكتب «مسؤولية» بواوين وفق الرسم العربي المعتمد.' },
        شؤؤن: { fixed: 'شؤون', note: 'تُكتب «شؤون» بواو واحدة مهموزة تليها واو المدّ.' },
        إبن: { fixed: 'ابن', note: 'همزة «ابن» همزة وصل لا قطع؛ الصواب: «ابن».' },
        إبنة: { fixed: 'ابنة', note: 'همزة «ابنة» همزة وصل لا قطع؛ الصواب: «ابنة».' },
        إثنين: { fixed: 'اثنين', note: 'همزة «اثنين» همزة وصل لا قطع؛ الصواب: «اثنين».' },
        إثنتين: { fixed: 'اثنتين', note: 'همزة «اثنتين» همزة وصل لا قطع؛ الصواب: «اثنتين».' },
      };
      const entry = fixMap[raw];
      if (!entry) return null;
      // Avoid invalid clitic+word combinations like كابن -> keep clitic only when valid
      const suggested = `${clitic}${entry.fixed}`;
      return {
        original: m[0],
        suggested,
        reason: `${entry.note} الصواب: «${suggested}».`,
      };
    },
  },

  // Rule 12: «إنشاء الله» -> «إن شاء الله»
  {
    id: 'sarf-insha-allah',
    discipline: 'nahw',
    severity: 'confirmed',
    ruleName: 'التمييز بين «إن شاء الله» و«إنشاء»',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])(إنشاء|انشاء)\\s+(الله|اللّٰه)(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => ({
      original: m[0],
      suggested: `إن شاء ${m[2]}`,
      reason: `تُكتب «إن شاء ${m[2]}» بفصل حرف الشرط «إن» عن الفعل «شاء»، لأن «إنشاء» مصدر بمعنى الإيجاد.`,
    }),
  },

  // Rule 13: Preposition «على» mistyped as «علي» in unambiguous scholarly collocations
  {
    id: 'sarf-ala-vs-ali',
    discipline: 'sarf',
    severity: 'confirmed',
    ruleName: 'التمييز بين حرف الجرّ «على» والياء المنقوطة «علي»',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])(بناءً|بناء|تأسيساً|تأسيسا|يدلّ|يدل|تدلّ|تدل|يعتمد|تعتمد|مبنيّ|مبني|قائم|الحفاظ|الاعتماد|التأكيد|الردّ|الرد|علاوة)\\s+علي(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => ({
      original: m[0],
      suggested: `${m[1]} على`,
      reason: `المقصود في هذا التركيب حرف الجرّ «على» بالألف المقصورة (غير منقوطة) لا «علي» بالياء المنقوطة؛ الصواب: «${m[1]} على».`,
    }),
  },

  // Rule 14: Accidental triple-repeated Arabic letter typo (e.g. يسسسقط / كتاااب)
  {
    id: 'sarf-triple-letter-typo',
    discipline: 'sarf',
    severity: 'confirmed',
    ruleName: 'تكرار غير صحيح لحرف عربي ثلاث مرات متتالية (خطأ مطبعي)',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])([\\u0621-\\u064A]*([\\u0621-\\u064A])\\2\\2+[\\u0621-\\u064A]*)(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => {
      const word = m[1];
      const repeatedChar = m[2];
      // Collapse 3+ identical Arabic letters down to 1 (conservative suggestion)
      const collapsed = word.replace(new RegExp(`${repeatedChar}{3,}`, 'g'), repeatedChar);
      if (collapsed === word) return null;
      return {
        original: word,
        suggested: collapsed,
        reason: `تضمّنت الكلمة «${word}» تكراراً مطبعياً للحرف «${repeatedChar}» ثلاث مرات متتالية؛ يُرجى مراجعتها (المقترح: «${collapsed}»).`,
      };
    },
  },

  // Rule 15: Accidental duplicate consecutive Arabic particles/prepositions (في في / من من / على على)
  {
    id: 'nahw-duplicate-particle',
    discipline: 'nahw',
    severity: 'confirmed',
    ruleName: 'تكرار لفظي متلاصق غير مقصود لحرف أو اسم موصول',
    regex: new RegExp(
      `(?<![${ARABIC_WORD_CLASS}])(في|من|على|إلى|عن|أن|إنّ|أنّ|الذي|التي|الذين|هذه|هذا|ذلك|تلك)\\s+\\1(?![${ARABIC_WORD_CLASS}])`,
      'g'
    ),
    buildMatch: (m) => ({
      original: m[0],
      suggested: m[1],
      reason: `تكرّرت الكلمة «${m[1]}» مرتين متتاليتين دون فاصل («${m[0]}»)، والغالب أنه سهو مطبعي؛ الصواب حذف التكرار: «${m[1]}».`,
    }),
  },
];

function isExcerptInGlossary(excerpt: string, glossaryTerms?: string[]): boolean {
  if (!glossaryTerms || glossaryTerms.length === 0) return false;
  const norm = (s: string) =>
    stripDiacritics(s).replace(/ک/g, 'ك').replace(/ی/g, 'ي').replace(/\s+/g, ' ').trim();
  const cleanExcerpt = norm(excerpt);
  if (!cleanExcerpt) return false;
  for (const rawTerm of glossaryTerms) {
    const term = norm(rawTerm);
    if (!term || term.length < 2) continue;
    if (cleanExcerpt === term) return true;
    if (!cleanExcerpt.includes(' ') && term.split(' ').some((t) => t === cleanExcerpt)) {
      return true;
    }
  }
  return false;
}

/**
 * Layer 1: Fast, 100% offline Arabic Morphology, Syntax & Spellcheck deterministic auditor.
 * Produces non-destructive `EditorialEdit` warnings (`status: 'pending'`, `isGrammarWarning: true`).
 */
export function runOfflineGrammarAuditOnText(
  text: string,
  options: OfflineGrammarAuditOptions = {}
): Array<Omit<EditorialEdit, 'id' | 'paragraphId' | 'status'>> {
  if (!text || text.trim().length < 4) return [];

  const skipProtectedQuotes = options.skipProtectedQuotes !== false;
  const glossaryTerms = options.glossaryTerms;
  const scanTarget = skipProtectedQuotes
    ? maskQuotesForGrammarAudit(text).masked
    : text;

  const warnings: Array<Omit<EditorialEdit, 'id' | 'paragraphId' | 'status'>> = [];
  const seenKeys = new Set<string>();

  for (const rule of OFFLINE_GRAMMAR_RULES) {
    rule.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.regex.exec(scanTarget)) !== null) {
      if (match[0].length === 0) {
        rule.regex.lastIndex++;
        continue;
      }
      const built = rule.buildMatch(match);
      if (!built) continue;
      // Ensure the matched excerpt exists literally in the original text (never a placeholder token)
      if (!text.includes(built.original)) continue;
      // Skip approved Book Glossary terms
      if (isExcerptInGlossary(built.original, glossaryTerms)) continue;

      const dedupeKey = `${built.original}::${built.suggested}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const lexicalOverride =
        rule.id === 'sarf-lexical-forms'
          ? MORPHOLOGICAL_LEXICAL_ERRORS[built.original]?.severity
          : undefined;

      warnings.push({
        original: built.original,
        suggested: built.suggested,
        category: 'grammar',
        source: 'rule_engine',
        ruleName: rule.ruleName,
        reason: built.reason,
        isGrammarWarning: true,
        grammarSeverity: lexicalOverride ?? rule.severity,
        grammarDiscipline: rule.discipline,
      });
    }
  }

  return warnings;
}

/**
 * Runs Layer 1 offline Morphology & Syntax warnings across all document paragraphs.
 * Never mutates paragraph text; returns non-destructive `pending` warnings only.
 */
export function runOfflineGrammarAuditOnParagraphs(
  paragraphs: DocParagraph[],
  options: OfflineGrammarAuditOptions = {}
): EditorialEdit[] {
  const results: EditorialEdit[] = [];
  let counter = 1;

  for (const p of paragraphs) {
    const textToInspect = p.editedText || p.rawText;
    const found = runOfflineGrammarAuditOnText(textToInspect, options);
    for (const item of found) {
      results.push({
        ...item,
        id: `gram-rule-${p.id}-${counter++}`,
        paragraphId: p.id,
        status: 'pending',
      });
    }
  }

  return results;
}
