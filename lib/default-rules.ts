import { EditorialRule } from './types';

export const RULES_STORAGE_KEY = 'almuharrir_editorial_rules_v2_stylebook';

export const DEFAULT_EDITORIAL_RULES: EditorialRule[] = [
  // === قواعد الكتابة الرئيسية والآيات القرآنية (صفحة ٤) ===
  {
    id: 'rule-quran-brackets-braces',
    name: 'توحيد أقواس الآيات القرآنية إلى ﴿ ﴾ (دليل العمل ص٤)',
    category: 'quran',
    pattern: '\\{\\s*([^}]+?)\\s*\\}',
    replacement: '﴿$1﴾',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'ضبط أقواس الآيات القرآنية بالأقواس المزهرة ﴿ ﴾ بدلاً من الأقواس المعقوفة { }.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-quran-brackets-spacing',
    name: 'تنظيف المسافات داخل الأقواس القرآنية ﴿ ﴾',
    category: 'quran',
    pattern: '﴿\\s+([^﴾]+?)\\s*﴾|﴿\\s*([^﴾]+?)\\s+﴾',
    replacement: '﴿$1$2﴾',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'إزالة المسافات الزائدة ملاصقةً لداخل الأقواس القرآنية المزهرة.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-quran-multi-ayah-sep',
    name: 'توحيد الفاصل بين الآيات المتعدّدة إلى (*) (دليل العمل ص٤)',
    category: 'quran',
    pattern: '(﴿[^﴾]*?)\\s*(?:\\([٠-٩0-9]+\\)|۞|\\*)\\s*([^﴾]*?﴾)',
    replacement: '$1 (*) $2',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'إذا كانت الآيات القرآنية أكثر من آية يوضع بين كل آية وآية الرمز (*) وفق إرشادات العمل.',
    enabled: true,
    isCustom: false,
  },

  // === قواعد صيغ الصلاة والسلام (دليل العمل ص٧ — إلزامي) ===
  {
    id: 'rule-salawat-pbuh-standard',
    name: 'كتابة «صلّى الله عليه وآله وسلّم» بصيغة (ص) (دليل العمل ص٧)',
    category: 'hadith',
    pattern: '\\(?\\s*صل[ىيّ]?\\s+الله\\s+عليه\\s+وآله\\s+وسل[مّ]+\\s*\\)?|\\(?\\s*صل[ىيّ]?\\s+الله\\s+عليه\\s+وسل[مّ]+\\s*\\)?|\\(\\s*صلعم\\s*\\)',
    replacement: '(ص)',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'وفق دليل إرشادات وقواعد العمل (ص٧): تُكتب «صلى الله عليه وآله وسلم» هكذا: (ص).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-salawat-imams-plural-fix',
    name: 'تصحيح «الأئمة (ع)» إلى «الأئمة (عليهم السلام)» (دليل العمل ص٧)',
    category: 'hadith',
    pattern: '(الأئمة|الأئمّة|أهل البيت|المعصومين|المعصومون)\\s*\\(\\s*ع\\s*\\)',
    replacement: '$1 (عليهم السلام)',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'يُمنع اختصار جمع المعصومين بـ (ع)؛ الصحيح وفق دليل العمل (ص٧): (عليهم السلام).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-salawat-as-standard',
    name: 'كتابة «عليه السلام» بصيغة (ع) (دليل العمل ص٧)',
    category: 'hadith',
    pattern: '\\(?\\s*عليه\\s+السلام\\s*\\)?',
    replacement: '(ع)',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'وفق دليل إرشادات وقواعد العمل (ص٧): تُكتب «عليه السلام» للمفرد المذكّر هكذا: (ع).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-salawat-alayha-parens',
    name: 'توحيد صيغة (عليها السلام) داخل أقواس (دليل العمل ص٧)',
    category: 'hadith',
    pattern: '(?<!\\()عليها\\s+السلام(?!\\))',
    replacement: '(عليها السلام)',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'وفق دليل العمل (ص٧): تُكتب صيغة المؤنّث كاملة داخل قوسين: (عليها السلام).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-salawat-alayhima-parens',
    name: 'توحيد صيغة (عليهما السلام) داخل أقواس (دليل العمل ص٧)',
    category: 'hadith',
    pattern: '(?<!\\()عليهما\\s+السلام(?!\\))',
    replacement: '(عليهما السلام)',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'وفق دليل العمل (ص٧): تُكتب صيغة المثنّى كاملة داخل قوسين: (عليهما السلام).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-salawat-alayhim-parens',
    name: 'توحيد صيغة (عليهم السلام) داخل أقواس (دليل العمل ص٧)',
    category: 'hadith',
    pattern: '(?<!\\()عليهم\\s+السلام(?!\\))',
    replacement: '(عليهم السلام)',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'وفق دليل العمل (ص٧): تُكتب صيغة الجمع كاملة داخل قوسين: (عليهم السلام).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-hadith-quotes',
    name: 'توحيد أقواس الأحاديث (كلام المعصوم) إلى « » (دليل العمل ص٤ و٨)',
    category: 'hadith',
    pattern: '"([^"\\n]{8,})"',
    replacement: '«$1»',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'يُوضع كلام المعصوم (ع) بين الأقواس المخصّصة « » بدلاً من علامات التنصيص اللاتينية.',
    enabled: true,
    isCustom: false,
  },

  // === قواعد الهوامش والمصادر (دليل العمل ص٥ و٦) ===
  {
    id: 'rule-fn-remove-j1-single-vol',
    name: 'حذف (ج١ / ج1) للكتب ذات الجزء الواحد من برامج نور (دليل العمل ص٦)',
    category: 'footnote',
    pattern: '(الأمالي\\s+لل(?:صدوق|طوسي|مفيد|مرتضى)|نهج\\s+البلاغة|الصحيفة\\s+السجادية|كتاب\\s+سليم|توحيد\\s+المفضّل|بصائر\\s+الدرجات|قرب\\s+الإسناد|الاختصاص|الغيبة\\s+لل(?:نعماني|طوسي)|كامل\\s+الزيارات|تحف\\s+العقول|غرر\\s+الحكم|ثواب\\s+الأعمال|صفات\\s+الشيعة|نهج\\s+الفصاحة)[،,]?\\s*\\(?ج\\s*[1١]\\)?[،,]\\s*',
    replacement: '$1، ',
    isRegex: true,
    flags: 'g',
    scope: 'footnotes',
    description: 'برامج نور تكتب (ج١) للكتب ذات الجزء الواحد؛ ويجب حذف رقم الجزء وفق دليل العمل (ص٦).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-fn-vol-page-compact',
    name: 'ضبط تنسيق الجزء والصفحة في الهوامش (ج٥٤، ص٢٣٦) (دليل العمل ص٥)',
    category: 'footnote',
    pattern: '\\b([جص])\\s+([0-9٠-٩]+)',
    replacement: '$1$2',
    isRegex: true,
    flags: 'g',
    scope: 'footnotes',
    description: 'إلصاق حرفي الجزء (ج) والصفحة (ص) بالرقم مباشرةً وفق نماذج الهوامش (ص٥): ج٥٤، ص٢٣٦.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-fn-nahj-format',
    name: 'ضبط صيغة هوامش نهج البلاغة (الخطبة/الرسالة/الحكمة رقم ...) (دليل العمل ص٥)',
    category: 'footnote',
    pattern: 'نهج\\s+البلاغة\\s*[:،,]\\s*(الخطبة|الرسالة|الحكمة)\\s+(?!رقم\\s)([0-9٠-٩]+)',
    replacement: 'نهج البلاغة، $1 رقم $2',
    isRegex: true,
    flags: 'g',
    scope: 'footnotes',
    description: 'وفق دليل العمل (ص٥): تُكتب هوامش نهج البلاغة بصيغة «نهج البلاغة، الخطبة/الرسالة/الحكمة رقم ٣٢.»',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-fn-quran-format',
    name: 'ضبط صيغة هامش الآيات القرآنية (سورة ...، الآية ...) (دليل العمل ص٥)',
    category: 'footnote',
    pattern: '(سورة\\s+[\\u0600-\\u06FF]+)\\s*:\\s*([0-9٠-٩]+)(?!\\s*[-–])',
    replacement: '$1، الآية $2',
    isRegex: true,
    flags: 'g',
    scope: 'footnotes',
    description: 'وفق دليل العمل (ص٥): يُكتب هامش الآية الواحدة بصيغة «سورة الإسراء، الآية ٤٥.»',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-fn-quran-range-format',
    name: 'ضبط صيغة هامش الآيات المتعدّدة (سورة ...، الآيات ٤٥-٤٨) (دليل العمل ص٥)',
    category: 'footnote',
    pattern: '(سورة\\s+[\\u0600-\\u06FF]+)\\s*:\\s*([0-9٠-٩]+\\s*[-–]\\s*[0-9٠-٩]+)',
    replacement: '$1، الآيات $2',
    isRegex: true,
    flags: 'g',
    scope: 'footnotes',
    description: 'وفق دليل العمل (ص٥): يُكتب هامش أكثر من آية بصيغة «سورة الإسراء، الآيات ٤٥-٤٨.»',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-fn-end-period',
    name: 'إنهاء جميع الهوامش بنقطة (.) (دليل العمل ص٥)',
    category: 'footnote',
    pattern: '__ENSURE_FOOTNOTE_PERIOD__',
    replacement: '.',
    isRegex: false,
    scope: 'footnotes',
    description: 'قاعدة إلزامية في دليل العمل (ص٥): جميع الهوامش يجب أن تنتهي بنقطة (.).',
    enabled: true,
    isCustom: false,
  },

  // === قواعد علامات الترقيم والمسافات ===
  {
    id: 'rule-punct-comma-en',
    name: 'تحويل الفاصلة اللاتينية إلى فاصلة عربية',
    category: 'punctuation',
    pattern: '([\\u0600-\\u06FF0-9٠-٩\\)])\\s*,',
    replacement: '$1،',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'استبدال الفاصلة الإنجليزية (,) بالفاصلة العربية (،) مع إزالة المسافة السابقة لها.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-punct-qmark-en',
    name: 'تحويل علامة الاستفهام اللاتينية إلى عربية',
    category: 'punctuation',
    pattern: '([\\u0600-\\u06FF])\\s*\\?',
    replacement: '$1؟',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'استبدال علامة الاستفهام اللاتينية (?) بالعلامة العربية الصحيحة (؟).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-punct-semicolon-en',
    name: 'تحويل الفاصلة المنقوطة اللاتينية إلى عربية',
    category: 'punctuation',
    pattern: '([\\u0600-\\u06FF0-9٠-٩])\\s*;',
    replacement: '$1؛',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'استبدال الفاصلة المنقوطة اللاتينية (;) بالعربية (؛).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-punct-space-before',
    name: 'إزالة المسافة قبل علامات الترقيم',
    category: 'punctuation',
    pattern: '\\s+([،؛:.!؟])',
    replacement: '$1',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'ضبط قواعد الترقيم العربية بإلصاق العلامة بالكلمة السابقة دون مسافة فاصلة.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-punct-space-after',
    name: 'إضافة مسافة بعد علامات الترقيم عند غيابها',
    category: 'punctuation',
    pattern: '([،؛:!؟])([\\u0600-\\u06FF﴿«])',
    replacement: '$1 $2',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'ضمان وجود مسافة واحدة بعد علامات الترقيم قبل الكلمة التالية.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-punct-multi-space',
    name: 'توحيد المسافات المكررة',
    category: 'punctuation',
    pattern: '[ \\t]{2,}',
    replacement: ' ',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'إزالة الفراغات المكررة الناتجة عن الطباعة أو النسخ من مصادر متعددة.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-punct-waw-space',
    name: 'إلصاق واو العطف بالكلمة التالية',
    category: 'punctuation',
    pattern: '(^|\\s)و\\s+([\\u0600-\\u06FF])',
    replacement: '$1و$2',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'منع الفصل بمسافة بين واو العطف والكلمة المعطوفة.',
    enabled: true,
    isCustom: false,
  },

  // === قواعد الإملاء وتوحيد الحروف والعبارات ===
  {
    id: 'rule-spell-inshallah',
    name: 'تصحيح كتابة «إن شاء الله»',
    category: 'spelling',
    pattern: '\\b(انشاء\\s*الله|ان\\s+شاء\\s+الله)\\b',
    replacement: 'إن شاء الله',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'تصحيح الهمزة وفصل «إن» الشرطية عن الفعل «شاء» منعاً للخطأ الدلالي.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-spell-tanween-alif',
    name: 'تصحيح تنوين الفتح على الهمزة المسبوقة بألف (بناءً / مساءً)',
    category: 'spelling',
    pattern: '(بناء|مساء|ابتداء|انتهاء|استثناء|قضاء|إجراء)اً',
    replacement: '$1ً',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'لا تُرسم ألف بعد الهمزة المتطرفة المسبوقة بألف عند تنوين النصب.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-spell-haza',
    name: 'تصحيح كتابة اسم الإشارة «هذا»',
    category: 'spelling',
    pattern: '\\bهاذا\\b',
    replacement: 'هذا',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'حذف الألف الزائدة من اسم الإشارة «هذا».',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-phrase-alghayr',
    name: 'تصحيح إدخال (أل) على «غير» (الغير ← غير الـ)',
    category: 'phrase',
    pattern: '\\bالغير\\s+([\\u0600-\\u06FF]+)',
    replacement: 'غير ال$1',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'الأفصح في العربية عدم تعريف «غير» بـ(أل)، بل إدخال (أل) على المضاف إليه بعدها.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-spell-masouliya',
    name: 'توحيد رسم «مسؤولية» بالهمزة على واو',
    category: 'spelling',
    pattern: '\\bمسؤلية\\b',
    replacement: 'مسؤولية',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'تصحيح الرسم الإملائي لكلمة «مسؤولية» بإثبات الواو بعد الهمزة المضمومة.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-spell-persian-chars',
    name: 'توحيد الكاف والياء الفارسية إلى العربية (ك / ي)',
    category: 'spelling',
    pattern: '[کی]',
    replacement: '__NORM_AR_KY__',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'استبدال الحروف الفارسية (ک / ی) بنظائرها العربية القياسية (ك / ي) لضمان سلامة البحث والفهرسة.',
    enabled: true,
    isCustom: false,
  },
];

let cachedRulesSnapshot: EditorialRule[] | null = null;
const ruleListeners = new Set<() => void>();

export function loadSavedRules(): EditorialRule[] {
  if (typeof window === 'undefined') return DEFAULT_EDITORIAL_RULES;
  if (cachedRulesSnapshot) return cachedRulesSnapshot;
  try {
    const raw = window.localStorage.getItem(RULES_STORAGE_KEY);
    if (!raw) {
      cachedRulesSnapshot = DEFAULT_EDITORIAL_RULES;
      return cachedRulesSnapshot;
    }
    const parsed = JSON.parse(raw) as EditorialRule[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      cachedRulesSnapshot = DEFAULT_EDITORIAL_RULES;
      return cachedRulesSnapshot;
    }
    cachedRulesSnapshot = parsed;
    return cachedRulesSnapshot;
  } catch {
    cachedRulesSnapshot = DEFAULT_EDITORIAL_RULES;
    return cachedRulesSnapshot;
  }
}

export function getServerRulesSnapshot(): EditorialRule[] {
  return DEFAULT_EDITORIAL_RULES;
}

export function subscribeRules(listener: () => void): () => void {
  ruleListeners.add(listener);
  return () => {
    ruleListeners.delete(listener);
  };
}

export function saveRulesToStorage(rules: EditorialRule[]): void {
  cachedRulesSnapshot = rules;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(rules));
    } catch {
      // Ignore storage quota issues safely
    }
  }
  ruleListeners.forEach((listener) => listener());
}
