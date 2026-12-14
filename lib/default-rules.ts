import { STRICT_SINGLE_VOLUME_BOOKS } from './stylebook-data';
import { EditorialRule } from './types';

export const RULES_STORAGE_KEY = 'almuharrir_editorial_rules_v2_stylebook';

function escapeRegexLiteral(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const SINGLE_VOL_BOOKS_ALTERNATION = STRICT_SINGLE_VOLUME_BOOKS.map(
  (book) => escapeRegexLiteral(book).replace(/\\ /g, '\\s+')
).join('|');

export const DEFAULT_EDITORIAL_RULES: EditorialRule[] = [
  // === قواعد الكتابة الرئيسية والآيات القرآنية (صفحة ٤) ===
  {
    id: 'rule-quran-brackets-braces',
    name: 'توحيد أقواس الآيات القرآنية إلى ﴿ ﴾ (دليل العمل ص٤)',
    category: 'quran',
    pattern: '\\{\\s*([^}{\\n]+?)\\s*\\}',
    replacement: '__QURAN_BRACES__',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description:
      'ضبط أقواس الآيات القرآنية بالأقواس المزهرة ﴿ ﴾ بدلاً من الأقواس المعقوفة { } (للعبارات القرآنية العربية فقط دون المساس بالرموز الرياضية أو المتغيّرات مثل {x}).',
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
    pattern: '﴿([^﴾]+)﴾',
    replacement: '__QURAN_MULTI_AYAH__',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description:
      'إذا كانت الآيات القرآنية أكثر من آية يُوضع بين كل آية وآية الرمز (*) وفق إرشادات العمل، مع عدم تحويل رقم الآية الختامي في نهاية المقطع.',
    enabled: true,
    isCustom: false,
  },

  // === قواعد صيغ الصلاة والسلام (دليل العمل ص٧ — إلزامي، مع دعم كامل للتشكيل) ===
  {
    id: 'rule-salawat-pbuh-standard',
    name: 'كتابة «صلّى الله عليه وآله وسلّم» بصيغة (ص) (دليل العمل ص٧)',
    category: 'hadith',
    pattern: '__SALAWAT_PBUH__',
    replacement: '(ص)',
    isRegex: false,
    scope: 'all',
    description:
      'وفق دليل إرشادات وقواعد العمل (ص٧): تُكتب «صلى الله عليه وآله وسلم» و«صلى الله عليه وآله» (مع التشكيل أو بدونه) هكذا: (ص) مع حفظ المسافات، ويُكتفى بالتنبيه للصيغة المختصرة «صلى الله عليه وسلم» في المنقولات.',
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
    pattern: '__SALAWAT_AS__',
    replacement: '(ع)',
    isRegex: false,
    scope: 'all',
    description:
      'وفق دليل إرشادات وقواعد العمل (ص٧): تُكتب «عليه السلام» للمفرد المذكّر (مع التشكيل أو بدونه) هكذا: (ع) مع حفظ المسافات المحيطة.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-salawat-alayha-parens',
    name: 'توحيد صيغة (عليها السلام) داخل أقواس (دليل العمل ص٧)',
    category: 'hadith',
    pattern: '__SALAWAT_ALAYHA__',
    replacement: '(عليها السلام)',
    isRegex: false,
    scope: 'all',
    description: 'وفق دليل العمل (ص٧): تُكتب صيغة المؤنّث كاملة داخل قوسين: (عليها السلام) مع دعم التشكيل.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-salawat-alayhima-parens',
    name: 'توحيد صيغة (عليهما السلام) داخل أقواس (دليل العمل ص٧)',
    category: 'hadith',
    pattern: '__SALAWAT_ALAYHIMA__',
    replacement: '(عليهما السلام)',
    isRegex: false,
    scope: 'all',
    description: 'وفق دليل العمل (ص٧): تُكتب صيغة المثنّى كاملة داخل قوسين: (عليهما السلام) مع دعم التشكيل.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-salawat-alayhim-parens',
    name: 'توحيد صيغة (عليهم السلام) داخل أقواس (دليل العمل ص٧)',
    category: 'hadith',
    pattern: '__SALAWAT_ALAYHIM__',
    replacement: '(عليهم السلام)',
    isRegex: false,
    scope: 'all',
    description: 'وفق دليل العمل (ص٧): تُكتب صيغة الجمع كاملة داخل قوسين: (عليهم السلام) مع دعم التشكيل.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-entities-quoted-parens',
    name: 'وضع أسماء الأشخاص والأماكن المحصورة بين "..." أو “...” داخل قوسين ()',
    category: 'punctuation',
    pattern:
      '["“]\\s*(الكوفة|مكة|مكّة|المدينة|المدينة المنورة|النجف|كربلاء|بغداد|قم|مشهد|دمشق|الشام|البصرة|خراسان|مصر|القدس|بيت المقدس|الحجاز|اليمن|العراق|إيران|فارس|طوس|نيسابور|سامراء|الكاظمية|أبو ذر|سلمان الفارسي|المقداد|عمار بن ياسر|المفضل|الشيخ المفيد|الشيخ الصدوق|الشيخ الطوسي|الكليني|المجلسي|الطباطبائي|ابن سينا|الفارابي|الغزالي|سيبويه)\\s*["”]',
    replacement: '($1)',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'تُوضع أسماء الأعلام والأماكن بين قوسين () بدلاً من علامات التنصيص اللاتينية "..." أو “...”، ويكمل المحرّك الذكي الأسماء السياقية الأخرى.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-hadith-quotes',
    name: 'توحيد نقل الأقوال من "..." أو “...” إلى « »',
    category: 'hadith',
    pattern: '__QUOTE_TO_GUILLEMETS__',
    replacement: '«$1»',
    isRegex: false,
    scope: 'all',
    description:
      'يُوضع كلام المعصوم (ع) ونقل الأقوال بين الأقواس المخصّصة « » بدلاً من علامات التنصيص اللاتينية المستقيمة والمنحنية، مع استثناء المصطلحات والعناوين القصيرة (مثل: مصطلح "الغيبة").',
    enabled: true,
    isCustom: false,
  },

  // === قواعد الهوامش والمصادر (دليل العمل ص٥ و٦) ===
  {
    id: 'rule-fn-remove-j1-single-vol',
    name: 'حذف (ج١ / ج1) للكتب ذات الجزء الواحد من برامج نور (دليل العمل ص٦)',
    category: 'footnote',
    pattern: `(${SINGLE_VOL_BOOKS_ALTERNATION})[،,]?\\s*\\(?ج\\s*[1١۱](?![0-9٠-٩۰-۹])\\)?[،,]\\s*`,
    replacement: '$1، ',
    isRegex: true,
    flags: 'g',
    scope: 'footnotes',
    description:
      'برامج نور تكتب (ج١) للكتب ذات الجزء الواحد؛ ويجب حذف رقم الجزء وفق دليل العمل (ص٦) دون المساس بالأجزاء المركّبة مثل ج١٢ أو الكتب متعدّدة الطبعات.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-fn-vol-page-compact',
    name: 'ضبط تنسيق الجزء والصفحة في الهوامش (ج٥٤، ص٢٣٦) (دليل العمل ص٥)',
    category: 'footnote',
    pattern: '(?<![\\u0621-\\u065F\\u0670-\\u06D3])([جص])\\s+([0-9٠-٩۰-۹]+)',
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
    pattern: 'نهج\\s+البلاغة\\s*[:،,]\\s*(الخطبة|الرسالة|الحكمة)\\s+(?!رقم\\s)([0-9٠-٩۰-۹]+)',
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
    pattern: '(سورة\\s+[\\u0600-\\u06FF]+)\\s*:\\s*([0-9٠-٩۰-۹]+)(?!\\s*[-–])',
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
    pattern: '(سورة\\s+[\\u0600-\\u06FF]+)\\s*:\\s*([0-9٠-٩۰-۹]+\\s*[-–]\\s*[0-9٠-٩۰-۹]+)',
    replacement: '$1، الآيات $2',
    isRegex: true,
    flags: 'g',
    scope: 'footnotes',
    description: 'وفق دليل العمل (ص٥): يُكتب هامش أكثر من آية بصيغة «سورة الإسراء، الآيات ٤٥-٤٨.»',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-norm-persian-digits',
    name: 'توحيد الأرقام الفارسية وأرقام الإحالات إلى الأرقام العربية-الهندية (٠-٩)',
    category: 'footnote',
    pattern: '__NORM_AR_DIGITS__',
    replacement: '٠-٩',
    isRegex: false,
    scope: 'all',
    description:
      'تحويل الأرقام الفارسية (۰-۹) إلى الأرقام العربية-الهندية القياسية (٠-٩) في المتن والهوامش، وتوحيد أرقام الإحالات (ج/ص/الآية/رقم) دون المساس بالإحالات اللاتينية.',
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
    description:
      'قاعدة إلزامية في دليل العمل (ص٥): جميع الهوامش يجب أن تنتهي بنقطة (.) ما لم تنتهِ بعلامة استفهام أو تعجّب أو ترقيم مفتوح (:،؛).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-fn-late-century-warning',
    name: 'تنبيه استخدام المصادر المتأخرة في الهوامش (حسب قرن التحذير المضبوط)',
    category: 'footnote',
    pattern: '__WARN_LATE_CENTURY_SOURCES__',
    replacement: '',
    isRegex: false,
    scope: 'footnotes',
    description: 'تنبيه تحقيقي عند الإحالة في الهوامش إلى كتب القرون المتأخرة (مثل تفسير الميزان وميزان الحكمة والوافي ومستدرك الوسائل وسفينة البحار) وفق عتبة القرن المختارة في إعدادات المحرّك.',
    enabled: true,
    isCustom: false,
  },

  // === قواعد علامات الترقيم والمسافات ===
  {
    id: 'rule-punct-comma-en',
    name: 'تحويل الفاصلة اللاتينية إلى فاصلة عربية',
    category: 'punctuation',
    pattern: '(?<![A-Za-z])([\\u0600-\\u06FF٠-٩۰-۹\\)]|(?:[جص]\\s*[0-9]+))\\s*,(?!\\s*[A-Za-z])',
    replacement: '$1،',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description:
      'استبدال الفاصلة الإنجليزية (,) بالفاصلة العربية (،) في السياق العربي فقط دون المساس بالإحالات والمراجع اللاتينية.',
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
    pattern: '(?<![A-Za-z])([\\u0600-\\u06FF٠-٩۰-۹\\)]|(?:[جص]\\s*[0-9]+))\\s*;(?!\\s*[A-Za-z])',
    replacement: '$1؛',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description:
      'استبدال الفاصلة المنقوطة اللاتينية (;) بالعربية (؛) في السياق العربي فقط دون المساس بالإحالات اللاتينية مثل (Cambridge, 1990; p. 12).',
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
    id: 'rule-punct-no-period-after-qmark',
    name: 'حذف النقطة بعد علامة الاستفهام (؟. ← ؟)',
    category: 'punctuation',
    pattern: '[؟?]\\s*\\.+',
    replacement: '؟',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'يُمنع وضع نقطة بعد علامة الاستفهام (؟) وتُحذف النقطة الزائدة تلقائياً.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-punct-no-period-after-excl',
    name: 'حذف النقطة بعد علامة التعجّب (!. ← !)',
    category: 'punctuation',
    pattern: '!\\s*\\.+',
    replacement: '!',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'يُمنع وضع نقطة بعد علامة التعجّب (!) وتُحذف النقطة الزائدة تلقائياً.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-punct-multi-space',
    name: 'حذف المسافات المكررة والإبقاء على مسافة واحدة',
    category: 'punctuation',
    pattern: '[ \\t\\u00A0]{2,}',
    replacement: ' ',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'إزالة الفراغات المكررة بين الكلمات والإبقاء على مسافة واحدة فقط.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-punct-multi-enter',
    name: 'حذف الأسطر الفارغة المكررة بين الفقرات (إبقاء Enter واحد فقط)',
    category: 'punctuation',
    pattern: '\\n{2,}',
    replacement: '\n',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'إزالة ضغطات Enter المتتالية الزائدة بين الفقرات أو داخلها والإبقاء على فاصل فقري واحد فقط.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-punct-waw-space',
    name: 'إلصاق واو العطف بالكلمة التالية',
    category: 'punctuation',
    pattern:
      '(^|[\\s﴿«(\\[،؛:.!؟\\-–—])(و[\\u064B-\\u0652]?)\\s+([\\u0621-\\u064A\\u0671\\u067E\\u0686\\u0698\\u06A9\\u06AF\\u06CC])',
    replacement: '$1$2$3',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description:
      'منع الفصل بمسافة بين واو العطف (المشكّلة وغير المشكّلة مثل «وَ » و«و ») والكلمة المعطوفة، بما في ذلك داخل الآيات ﴿ ﴾ والروايات « ».',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-punct-istifham-hamza-space',
    name: 'وصل همزة الاستفهام بالكلمة التالية (أَفَلَا ← أَ فَلَا / أَلَيْسَ ← أَ لَيْسَ)',
    category: 'punctuation',
    pattern: '__ATTACH_ISTIFHAM_HAMZA__',
    replacement: 'أ',
    isRegex: false,
    scope: 'all',
    description:
      'منع الفصل بمسافة بين همزة الاستفهام والكلمة التالية (مثل: أَ فَلَا ← أَفَلَا، أَ لَيْسَ ← أَلَيْسَ، أ لیس ← ألیس) في المتن وداخل الآيات القرآنية ﴿ ﴾ والروايات « ».',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-orth-wasl-no-haraka',
    name: 'حذف الحركة عن ألف الوصل (الْحِكْمَةِ ← اَلْحِكْمَةِ)',
    category: 'spelling',
    pattern: '__STRIP_WASL_HARAKA__',
    replacement: 'ا',
    isRegex: false,
    scope: 'all',
    description:
      'منع وضع الحركات (الفتحة أو الضمة أو الكسرة) على ألف الوصل في «ال» التعريف وأسماء وأفعال الوصل (مثل: اَلْحِكْمَةِ ← الْحِكْمَةِ، بِاَلْحِكْمَةِ ← بِالْحِكْمَةِ، اِهْدِنَا ← اهْدِنَا) بما في ذلك داخل الآيات القرآنية ﴿ ﴾.',
    enabled: true,
    isCustom: false,
  },

  // === قواعد الإملاء وتوحيد الحروف والعبارات ===
  {
    id: 'rule-spell-inshallah',
    name: 'تصحيح كتابة «إن شاء الله»',
    category: 'spelling',
    pattern:
      '(?<![\\u0621-\\u065F\\u0670-\\u06D3])(انشاء\\s*الله|ان\\s+شاء\\s+الله)(?![\\u0621-\\u065F\\u0670-\\u06D3])',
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
    pattern:
      '(?<![\\u0621-\\u065F\\u0670-\\u06D3])هاذا(?![\\u0621-\\u065F\\u0670-\\u06D3])',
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
    name: 'تصحيح إدخال (أل) على «غير» قبل النكرة (الغير موثق ← غير الموثق)',
    category: 'phrase',
    pattern:
      '(?<![\\u0621-\\u065F\\u0670-\\u06D3])الغير\\s+([\\u0621-\\u065F\\u0670-\\u06D3]+)',
    replacement: '__FIX_ALGHAYR__',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description:
      'الأفصح في العربية عدم تعريف «غير» بـ(أل) عند إضافتها لنكرة، بل إدخال (أل) على المضاف إليه؛ مع الحفاظ التام على «الغير» بمعنى الآخرين (مثل: حق الغير والنفس، ولا يضر الغير في ذلك).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-spell-masouliya',
    name: 'توحيد رسم «مسؤولية» بالهمزة على واو',
    category: 'spelling',
    pattern:
      '(?<![\\u0621-\\u065F\\u0670-\\u06D3])مسؤلية(?![\\u0621-\\u065F\\u0670-\\u06D3])',
    replacement: 'مسؤولية',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description: 'تصحيح الرسم الإملائي لكلمة «مسؤولية» بإثبات الواو بعد الهمزة المضمومة.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-spell-illa-negation',
    name: 'تصحيح أداة الاستثناء «الا» إلى «إلّا» بعد النفي المباشر',
    category: 'spelling',
    pattern: '__FIX_ILLA_NEGATION__',
    replacement: 'إلّا',
    isRegex: false,
    scope: 'all',
    description:
      'تصحيح الكلمة المستقلة «الا» إلى «إلّا» حصراً بعد أداة نفي مستقلة وبفاصل لا يتجاوز ٣ كلمات، مع منع الخلط بـ «ألا» الاستفتاحية أو الأسماء المبدوءة بـ«ما» (مثل: مالك).',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-spell-illa-phrases',
    name: 'تصحيح التراكيب الاستثنائية القطعية «والا / الا أن / الا إذا / الا بالله / الا الله» إلى «إلّا»',
    category: 'spelling',
    pattern:
      '(?<![\\u0621-\\u065F\\u0670-\\u06D3])(?:والا(?![\\u0621-\\u065F\\u0670-\\u06D3])|الا\\s+(?:أن|أنّ|إذا|اذا|بالله|الله|قليلاً|قليلا)(?![\\u0621-\\u065F\\u0670-\\u06D3]))',
    replacement: '__FIX_ILLA_PHRASE__',
    isRegex: true,
    flags: 'g',
    scope: 'all',
    description:
      'تحويل «والا» إلى «وإلّا» وتصحيح التراكيب الاستثنائية القطعية فقط (الا أن، الا إذا، الا بالله، الا الله، الا قليلاً) دون المساس بـ«ألا إنّ» الاستفتاحية أو داخل الكلمات.',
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
  {
    id: 'rule-lexicon-hamza-qat',
    name: 'إثبات همزة القطع والمدّ في الكلمات الثابتة (مع «ال» والسوابق)',
    category: 'spelling',
    pattern: '__LEXICON_HAMZA_QAT__',
    replacement: 'أ/إ/آ',
    isRegex: false,
    scope: 'all',
    description:
      'ضبط همزات القطع والمدّ في معجم الكلمات الثابتة غير الملتبسة (مثل: الآن، الإنسان/إنسان، الأمة/أمة، الأصول/أصل، إلى/إليه/إليها/إليهم، الأعمال، الأماكن، أنفسهم، لأصبح/فأصبح، الإيمان/إيمانه، إبليس، أصحاب، إذا، أراد/أردنا، الأخلاق، بالإضافة، الأصوات، الأول، أحدكم، بإلحاح، أهل، أعضاء، أمطار، أشجار، أخرى، الآخرة، الأنواع، الأنوار، بأعدائنا، ومصادر الأفعال الرباعية الثابتة) مع دعم «ال» والسوابق واستبعاد الكلمات السياقية كـ«إحياء/أحياء» و«إعراب/أعراب».',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-lexicon-tanween',
    name: 'إثبات تنوين الفتح في الكلمات والظروف الثابتة (أيضاً / شيئاً / أحياناً...)',
    category: 'spelling',
    pattern: '__LEXICON_TANWEEN__',
    replacement: 'اً',
    isRegex: false,
    scope: 'all',
    description:
      'إثبات تنوين الفتح والهمزة في الظروف والكلمات الثابتة (مثل: أيضاً بصيغها الثلاث «أيضا / ايضا / ايضاً»، شيئاً، فشيئاً، مختصراً، نموذجاً، شروطاً، أحداً، حملاً، ثقيلاً، أحياناً، جداً، مثلاً، دائماً، أبداً، أصلاً، أولاً، أخيراً...) مع حماية الآيات القرآنية والروايات.',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-lexicon-shaddah',
    name: 'إثبات الشدّة الداخلية في الكلمات الثابتة دون شدّة اللام الشمسية (النبيّ / الرزّاق / حجّة...)',
    category: 'spelling',
    pattern: '__LEXICON_SHADDAH__',
    replacement: 'ّ',
    isRegex: false,
    scope: 'all',
    description:
      'إثبات الشدّة الداخلية فقط دون تشديد الحرف الشمسي بعد «ال» (مثل: النبيّ، الرزّاق، اللذّة، الروحيّة، الإلهيّة، العبوديّة، أهمّية، قدّيس، مرّة، حجّة، سيّد، مجرّد، لأنّهم، بأنّه/بأنّهم، و«فردّ عليه/قائلاً» السياقية) مع دعم صيغ «ال» والتنكير والسوابق واستبعاد «العامة» و«إنّما/أنّما».',
    enabled: true,
    isCustom: false,
  },
  {
    id: 'rule-lexicon-imam-titles',
    name: 'ضبط «الإمام» قبل أسماء وألقاب الأئمة الاثني عشر و«الإمام عليّ» و«أمير المؤمنين»',
    category: 'spelling',
    pattern: '__LEXICON_IMAM_TITLES__',
    replacement: 'الإمام',
    isRegex: false,
    scope: 'all',
    description:
      'تصحيح «الامام» إلى «الإمام» حصراً عندما يسبق أسماء وألقاب الأئمة الاثني عشر (عليهم السلام) أو (ع) دون المساس بـ«إلى الأمام»، وضبط «الإمام عليّ» وتوحيد «أمير المؤمنين».',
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
    // Seamlessly sync updated built-in rule patterns & merge newly added built-in rules
    // while strictly preserving user enabled/disabled toggles and custom rules
    const builtInById = new Map(DEFAULT_EDITORIAL_RULES.map((r) => [r.id, r]));
    const synced = parsed
      .filter((savedRule) => savedRule.isCustom || builtInById.has(savedRule.id))
      .map((savedRule) => {
        if (savedRule.isCustom) return savedRule;
        const latestBuiltIn = builtInById.get(savedRule.id)!;
        return {
          ...latestBuiltIn,
          enabled: savedRule.enabled,
        };
      });
    const existingIds = new Set(synced.map((r) => r.id));
    const missingBuiltIns = DEFAULT_EDITORIAL_RULES.filter(
      (r) => !existingIds.has(r.id)
    );
    cachedRulesSnapshot =
      missingBuiltIns.length > 0 ? [...synced, ...missingBuiltIns] : synced;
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
