export interface CertifiedResource {
  name: string;
  url?: string;
  type: 'quran' | 'hadith_shia' | 'hadith_sunni' | 'software';
  note?: string;
}

export interface CenturyHadithBooks {
  century: string;
  rank: number;
  books: string[];
}

export const OFFICIAL_STYLEBOOK_PDF_PATH = '/docs/editorial-stylebook.pdf';

/**
 * Books that are universally published in a single volume — safe for automatic
 * stripping of Noor software's erroneous «ج١ / ج1» prefix (Stylebook p. 6).
 */
export const STRICT_SINGLE_VOLUME_BOOKS: string[] = [
  'الأمالي للصدوق',
  'الأمالي للطوسي',
  'الأمالي للمفيد',
  'الأمالي للمرتضى',
  'الصحيفة السجادية',
  'نهج البلاغة',
  'كتاب سليم',
  'توحيد المفضل',
  'توحيد المفضّل',
  'بصائر الدرجات',
  'قرب الإسناد',
  'الاختصاص',
  'الغيبة للنعماني',
  'الغيبة للطوسي',
  'كامل الزيارات',
  'تحف العقول',
  'ثواب الأعمال',
  'صفات الشيعة',
  'التوحيد للصدوق',
  'معاني الأخبار',
  'نهج الفصاحة',
  'فقه الرضا',
  'مصباح الشريعة',
  'عدة الداعي',
];

/**
 * Books whose volume count varies across editions (sometimes 1 vol, sometimes 2+ vols);
 * audited as advisory warnings only — never auto-stripped blindly.
 */
export const VARIABLE_EDITION_SINGLE_VOL_BOOKS: string[] = [
  'غرر الحكم',
  'مصباح المتهجد',
  'إرشاد القلوب',
  'المزار الكبير',
];

export const SINGLE_VOLUME_BOOKS: string[] = [...STRICT_SINGLE_VOLUME_BOOKS];

/**
 * Common classical/contemporary author names that sometimes precede the book title
 * in Arabic footnotes (e.g. «المجلسي، بحار الأنوار، ج٥٤»).
 */
export const KNOWN_FOOTNOTE_AUTHORS: string[] = [
  'الكليني',
  'الشيخ الكليني',
  'الصدوق',
  'الشيخ الصدوق',
  'المفيد',
  'الشيخ المفيد',
  'الطوسي',
  'الشيخ الطوسي',
  'المرتضى',
  'الشريف المرتضى',
  'السيد المرتضى',
  'الشريف الرضي',
  'المجلسي',
  'العلامة المجلسي',
  'الحر العاملي',
  'الفيض الكاشاني',
  'الطبرسي',
  'الشيخ الطبرسي',
  'النعماني',
  'الصفار',
  'البرقي',
  'العياشي',
  'القمي',
  'علي بن إبراهيم القمي',
  'الشيخ عباس القمي',
  'الطباطبائي',
  'العلامة الطباطبائي',
  'الريشهري',
  'النوري',
  'الميرزا النوري',
  'البحراني',
  'الحويزي',
  'الكفعمي',
  'ابن طاووس',
  'السيد ابن طاووس',
  'ابن شعبة الحراني',
  'ابن قولويه',
  'ابن بابويه',
  'ابن شهرآشوب',
  'ابن أبي الحديد',
  'البخاري',
  'مسلم',
  'أحمد بن حنبل',
  'الترمذي',
  'النسائي',
  'أبو داود',
  'ابن ماجه',
  'السيوطي',
  'الطبري',
  'ابن كثير',
  'القرطبي',
  'الفخر الرازي',
  'الزمخشري',
  'مكارم الشيرازي',
];

export const AMBIGUOUS_BOOKS_REQUIRING_AUTHOR: Array<{
  title: string;
  examples: string;
}> = [
  {
    title: 'الأمالي',
    examples: 'الأمالي للصدوق / الأمالي للطوسي / الأمالي للمفيد / الأمالي للمرتضى',
  },
  {
    title: 'الغيبة',
    examples: 'الغيبة للنعماني / الغيبة للطوسي',
  },
  {
    title: 'النوادر',
    examples: 'النوادر لأحمد بن عيسى / النوادر للراوندي',
  },
  {
    title: 'التفسير',
    examples: 'تفسير القمي / تفسير العياشي / تفسير فرات الكوفي',
  },
];

export interface LateCenturySourceInfo {
  title: string;
  aliases: string[];
  century: number;
  author?: string;
  suggestion: string;
}

export const LATE_CENTURY_SOURCES: LateCenturySourceInfo[] = [
  {
    title: 'تفسير الميزان',
    aliases: ['تفسير الميزان', 'الميزان في تفسير القرآن', 'تفسیر المیزان', 'تفسیر میزان', 'الميزان'],
    century: 15,
    author: 'العلامة الطباطبائي',
    suggestion:
      'مصدر متأخر من القرن ١٥ هـ (العلامة الطباطبائي)؛ إذا كانت الإحالة لرواية حديثية يُفضَّل إرجاعها إلى مصدرها الروائي الأقدم (مثل الكافي أو تفسير القمي أو العياشي) ما لم يقصد المؤلف رأي العلامة التفسيري.',
  },
  {
    title: 'ميزان الحكمة',
    aliases: ['ميزان الحكمة', 'میزان الحکمة', 'میزان الحکمه', 'الريشهري', 'ري شهري'],
    century: 15,
    author: 'الشيخ محمد الريشهري',
    suggestion:
      'موسوعة متأخرة من القرن ١٥ هـ (الريشهري)؛ يُفضَّل إرجاع الرواية قدر المستطاع إلى مصدرها الأساس مثل الكافي أو نهج البلاغة أو وسائل الشيعة أو بحار الأنوار.',
  },
  {
    title: 'تفسير الأمثل',
    aliases: ['تفسير الأمثل', 'الأمثل في تفسير', 'تفسير نمونه', 'تفسیر نمونه'],
    century: 15,
    author: 'الشيخ ناصر مكارم الشيرازي',
    suggestion:
      'تفسير معاصر من القرن ١٥ هـ؛ في الشواهد الروائية يُفضَّل الإحالة إلى المصادر الأولية الأقدم ما لم يُقصد نص المؤلف المعاصر.',
  },
  {
    title: 'الحياة',
    aliases: ['موسوعة الحياة', 'الحياة للحكيمي', 'الحياة، ج'],
    century: 15,
    author: 'محمد رضا الحكيمي',
    suggestion:
      'موسوعة معاصرة من القرن ١٥ هـ؛ تُرجع الرواية إلى مصدرها الحديثي الأساس.',
  },
  {
    title: 'نهج الفصاحة',
    aliases: ['نهج الفصاحة'],
    century: 15,
    author: 'أبو القاسم باينده',
    suggestion:
      'مجموعة متأخرة من القرن ١٥ هـ؛ يُفضَّل تخريج الحديث من مصادره الأولية المعتبرة.',
  },
  {
    title: 'مستدرك سفينة البحار',
    aliases: ['مستدرك سفينة البحار'],
    century: 15,
    author: 'الشيخ علي النمازي',
    suggestion:
      'فهرس متأخر من القرن ١٥ هـ؛ يُرجع الحديث إلى مصدره الأساس.',
  },
  {
    title: 'مستدرك الوسائل',
    aliases: ['مستدرك الوسائل'],
    century: 14,
    author: 'الميرزا النوري',
    suggestion:
      'كتاب من القرن ١٤ هـ؛ يُتحقّق من وجود مصدر أقدم للرواية إلا إذا تعمّد المؤلف الإحالة إليه.',
  },
  {
    title: 'جامع أحاديث الشيعة',
    aliases: ['جامع أحاديث الشيعة', 'جامع احاديث الشيعة'],
    century: 14,
    author: 'السيد البروجردي',
    suggestion:
      'موسوعة من القرن ١٤ هـ؛ يُفضَّل الإرجاع إلى المصدر الأولي الأقدم ما لم يتعمّده المؤلف.',
  },
  {
    title: 'سفينة البحار',
    aliases: ['سفينة البحار'],
    century: 14,
    author: 'الشيخ عباس القمي',
    suggestion:
      'فهرس من القرن ١٤ هـ؛ تُرجع الرواية إلى بحار الأنوار أو المصدر الأقدم مباشرةً.',
  },
  {
    title: 'الأخبار الدخيلة',
    aliases: ['الأخبار الدخيلة'],
    century: 14,
    suggestion:
      'كتاب من القرن ١٤ هـ؛ يُتحقّق من الحاجة للإحالة إليه أو إرجاع النص لمصدره الأقدم.',
  },
  {
    title: 'تفسير كنز الدقائق',
    aliases: ['كنز الدقائق'],
    century: 12,
    author: 'الميرزا محمد المشهدي',
    suggestion:
      'كتاب من القرن ١٢ هـ؛ في الروايات يُفضَّل مراجعة المصادر الأقدم (القرون ٣–٥ هـ) إن وُجدت.',
  },
  {
    title: 'الوافي',
    aliases: ['الوافي'],
    century: 11,
    author: 'الفيض الكاشاني',
    suggestion:
      'كتاب من القرن ١١ هـ؛ عند وجود الرواية في الكافي أو الكتب الأربعة يُعتمد المصدر الأقدم.',
  },
  {
    title: 'بحار الأنوار',
    aliases: ['بحار الأنوار', 'بحار الانوار'],
    century: 11,
    author: 'العلامة المجلسي',
    suggestion:
      'موسوعة من القرن ١١ هـ؛ إن وُجدت الرواية في مصدر أقدم (مثل الكافي أو الأمالي أو الخصال) يُفضَّل تقديمه أو إضافته.',
  },
  {
    title: 'وسائل الشيعة',
    aliases: ['وسائل الشيعة', 'وسائل الشيعه'],
    century: 11,
    author: 'الحر العاملي',
    suggestion:
      'موسوعة فقهية من القرن ١١ هـ؛ إن تعلّقت الرواية بالكتب الأربعة فيُفضَّل التحقق من إرجاعها للمصدر الأقدم عند اللزوم.',
  },
  {
    title: 'تفسير الصافي',
    aliases: ['تفسير الصافي', 'الصافي في تفسير'],
    century: 11,
    author: 'الفيض الكاشاني',
    suggestion:
      'تفسير روائي من القرن ١١ هـ؛ يُفضَّل إرجاع الروايات المنقولة فيه إلى مصادرها الأقدم كالكافي وتفسير القمي.',
  },
  {
    title: 'تفسير البرهان',
    aliases: ['تفسير البرهان', 'البرهان في تفسير'],
    century: 11,
    author: 'السيد هاشم البحراني',
    suggestion:
      'تفسير روائي من القرن ١١ هـ؛ يُفضَّل التحقق من المصدر الأقدم للرواية.',
  },
  {
    title: 'تفسير نور الثقلين',
    aliases: ['نور الثقلين'],
    century: 11,
    author: 'الحويزي',
    suggestion:
      'تفسير روائي من القرن ١١ هـ؛ يُفضَّل التحقق من إرجاع الرواية إلى مصدرها الأصلي الأقدم.',
  },
  {
    title: 'مرآة العقول',
    aliases: ['مرآة العقول'],
    century: 11,
    author: 'العلامة المجلسي',
    suggestion:
      'شرح من القرن ١١ هـ على الكافي؛ إذا كان المقصود متن الرواية فقط فتُحال مباشرةً إلى الكافي.',
  },
  {
    title: 'مدينة المعاجز',
    aliases: ['مدينة المعاجز'],
    century: 11,
    author: 'السيد هاشم البحراني',
    suggestion:
      'كتاب من القرن ١١ هـ؛ يُفضَّل التحقق من وجود مصدر أقدم للرواية.',
  },
];

export const SECONDARY_COMPILATIONS_HINTS: Record<string, string> = Object.fromEntries(
  LATE_CENTURY_SOURCES.map((item) => [item.title, item.suggestion])
);

export function findLateCenturySourceMatches(
  text: string,
  minCentury: number
): LateCenturySourceInfo[] {
  if (!minCentury || minCentury <= 0) return [];
  const normalized = text.replace(/ک/g, 'ك').replace(/ی/g, 'ي');
  const matches: LateCenturySourceInfo[] = [];

  for (const item of LATE_CENTURY_SOURCES) {
    if (item.century < minCentury) continue;
    const matched = item.aliases.some((alias) => {
      const normAlias = alias.replace(/ک/g, 'ك').replace(/ی/g, 'ي');
      // Avoid matching generic "الميزان" unless it looks like a book/tafsir citation
      if (normAlias === 'الميزان') {
        return /(?:^|[،؛:\s])الميزان(?=\s*[،,:جص])/.test(normalized);
      }
      return normalized.includes(normAlias);
    });
    if (matched) {
      matches.push(item);
    }
  }
  return matches;
}

export const CERTIFIED_RESOURCES: CertifiedResource[] = [
  { name: 'موقع المنقّب القرآني', url: 'https://holyquran.net', type: 'quran' },
  { name: 'موقع الفانوس القرآني', url: 'https://alfanous.org', type: 'quran' },
  { name: 'برامج نور (قرآن / جامع الأحاديث / جامع التفاسير / نور السيرة)', url: 'https://abrenoor.ir', type: 'software', note: 'يمكن تشغيلها دون تنصيب عبر abrenoor.ir' },
  { name: 'موقع جامع الأحاديث (نور)', url: 'https://hadith.inoor.ir', type: 'hadith_shia' },
  { name: 'موقع مكتبة أهل البيت (ع)', url: 'https://ablibrary.net', type: 'hadith_shia' },
  { name: 'موقع مكتبة مدرسة الفقاهة', url: 'https://ar.lib.eshia.ir', type: 'hadith_shia' },
  { name: 'المكتبة الشيعية', url: 'https://shiaonlinelibrary.com', type: 'hadith_shia' },
  { name: 'المكتبة الإسلامية (رافد)', url: 'https://books.rafed.net', type: 'hadith_shia' },
  { name: 'موقع الحديث نت', url: 'https://hadith.net', type: 'hadith_shia' },
  { name: 'المكتبة الشاملة الحديثة (للمصادر السنية)', url: 'https://al-maktaba.org', type: 'hadith_sunni' },
];

export const SHIA_HADITH_CENTURIES: CenturyHadithBooks[] = [
  {
    century: 'القرن الأول',
    rank: 1,
    books: ['الصحيفة السجادية', 'كتاب سليم بن قيس'],
  },
  {
    century: 'القرن الثاني',
    rank: 2,
    books: ['مصباح الشريعة', 'توحيد المفضّل', 'فقه الرضا'],
  },
  {
    century: 'القرن الثالث',
    rank: 3,
    books: [
      'تفسير الحبري',
      'تفسير الإمام الحسن العسكري (ع)',
      'تفسير القمي',
      'النوادر',
      'قرب الإسناد',
      'المحاسن',
      'بصائر الدرجات',
    ],
  },
  {
    century: 'القرن الرابع',
    rank: 4,
    books: [
      'نهج البلاغة',
      'الخصال',
      'تفسير العياشي',
      'صفات الشيعة',
      'عيون أخبار الرضا',
      'الأمالي للصدوق',
      'كمال الدين',
      'الكافي',
      'معاني الأخبار',
      'علل الشرائع',
      'الاختصاص',
      'مائة منقبة',
      'تفسير فرات الكوفي',
      'التمحيص',
      'الأشعثيات (الجعفريات)',
      'تحف العقول',
      'دعائم الإسلام',
      'كامل الزيارات',
      'الغيبة للنعماني',
      'التوحيد للصدوق',
      'ثواب الأعمال',
      'الأمالي للمفيد',
      'مصادقة الإخوان',
      'كفاية الأثر',
      'من لا يحضره الفقيه',
      'فضائل الشيعة',
      'مقتضب الأثر',
      'فضائل الأشهر الثلاثة',
    ],
  },
  {
    century: 'القرن الخامس',
    rank: 5,
    books: [
      'كنز الفوائد',
      'تهذيب الأحكام',
      'الاستبصار',
      'الأمالي للطوسي',
      'غرر الحكم',
      'مصباح المتهجد',
      'العمدة',
      'الغيبة للطوسي',
      'الأمالي للمرتضى',
    ],
  },
  {
    century: 'القرن السادس',
    rank: 6,
    books: [
      'النوادر للراوندي',
      'الخرائج والجرائح',
      'الاحتجاج',
      'الدعوات',
      'بشارة المصطفى',
      'تنبيه الخواطر',
    ],
  },
  {
    century: 'القرن السابع',
    rank: 7,
    books: ['الفضائل', 'المزار الكبير'],
  },
  {
    century: 'القرن الثامن',
    rank: 8,
    books: ['الأربعون حديثاً', 'الدرة الباهرة', 'إرشاد القلوب'],
  },
  {
    century: 'القرن التاسع',
    rank: 9,
    books: ['عوالي اللآلي', 'عدة الداعي'],
  },
  {
    century: 'القرن العاشر',
    rank: 10,
    books: ['مسكن الفؤاد', 'المصباح للكفعمي'],
  },
  {
    century: 'القرن الحادي عشر',
    rank: 11,
    books: [
      'بحار الأنوار',
      'مرآة العقول',
      'وسائل الشيعة',
      'الصافي',
      'الأصفى',
      'البرهان',
      'الوافي',
      'نور الثقلين',
      'مدينة المعاجز',
      'مفتاح الفلاح',
      'الإنصاف',
      'الفصول المهمة',
      'الجواهر السنية',
      'كشف التعمية في حكم التسمية',
    ],
  },
  {
    century: 'القرن الثاني عشر',
    rank: 12,
    books: ['كنز الدقائق'],
  },
  {
    century: 'القرن الرابع عشر',
    rank: 14,
    books: [
      'مستدرك الوسائل',
      'جامع أحاديث الشيعة',
      'سفينة البحار',
      'الأخبار الدخيلة',
    ],
  },
  {
    century: 'القرن الخامس عشر',
    rank: 15,
    books: ['الحياة', 'نهج الفصاحة', 'ميزان الحكمة', 'مستدرك سفينة البحار'],
  },
];
