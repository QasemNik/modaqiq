import { SINGLE_VOLUME_BOOKS } from './stylebook-data';
import { EditCategory, EditorialDocument, SourceTableEntry } from './types';

export interface ComplianceCheckItem {
  id: string;
  title: string;
  pageRef: string;
  status: 'pass' | 'warning';
  issueCount: number;
  summary: string;
  actionType: 'filter_category' | 'open_sources';
  targetCategory?: EditCategory;
}

const ARABIC_DIACRITICS_RE = /[\u064B-\u0652]/;

const SALAWAT_VIOLATION_RES = [
  /\(?\s*صل[ىيّ]?\s+الله\s+عليه\s+وآله\s+وسل[مّ]+\s*\)?/g,
  /\(?\s*صل[ىيّ]?\s+الله\s+عليه\s+وسل[مّ]+\s*\)?/g,
  /\(\s*صلعم\s*\)/g,
  /\(?\s*عليه\s+السلام\s*\)?/g,
  /(?:الأئمة|الأئمّة|أهل البيت|المعصومين|المعصومون)\s*\(\s*ع\s*\)/g,
  /(?<!\()عليها\s+السلام(?!\))/g,
  /(?<!\()عليهما\s+السلام(?!\))/g,
  /(?<!\()عليهم\s+السلام(?!\))/g,
];

function countMatches(text: string, regexes: RegExp[]): number {
  let total = 0;
  for (const re of regexes) {
    re.lastIndex = 0;
    const matches = text.match(re);
    if (matches) total += matches.length;
  }
  return total;
}

export function runStylebookComplianceAudit(
  doc: EditorialDocument,
  sourcesTable: SourceTableEntry[]
): ComplianceCheckItem[] {
  const allText = doc.paragraphs.map((p) => p.editedText).join('\n');
  const footnotes = doc.paragraphs.filter((p) => p.sourcePart === 'footnotes');
  const bodyParagraphs = doc.paragraphs.filter((p) => p.sourcePart === 'document');

  // 1. Salawat & Honorifics (Page 7)
  const salawatIssues = countMatches(allText, SALAWAT_VIOLATION_RES);

  // 2. Quranic Brackets & Multi-Verse Separator (*) (Page 4)
  let quranIssues = 0;
  for (const p of doc.paragraphs) {
    const braceMatches = p.editedText.match(/\{[\s\S]*?[\u0600-\u06FF][\s\S]*?\}/g);
    if (braceMatches) quranIssues += braceMatches.length;

    const badSepInsideQuran = p.editedText.match(
      /﴿[^﴾]*(?:\([٠-٩0-9]+\)|۞)[^﴾]*﴾/g
    );
    if (badSepInsideQuran) quranIssues += badSepInsideQuran.length;
  }

  // 3. Ma'soom (vocalized + « ») vs Narrator (unvocalized, no « ») (Pages 8–9)
  let narrationIssues = 0;
  for (const p of bodyParagraphs) {
    const text = p.editedText;
    // Detect narrator phrases that still have diacritics or guillemets
    if (/(?:قُلْتُ|عَنْ\s+[\u0600-\u06FF\u064B-\u0652]+|قَالَ\s*لِي)\s*:?\s*«?/.test(text)) {
      narrationIssues++;
    }
    // Detect quoted Ma'soom speech inside « » (>18 chars) completely missing diacritics
    const quotes = text.match(/«([^»]{18,})»/g) ?? [];
    for (const q of quotes) {
      if (!ARABIC_DIACRITICS_RE.test(q)) {
        narrationIssues++;
      }
    }
  }

  // 4. All Footnotes End with Period (Page 5)
  let missingPeriodFootnotes = 0;
  for (const fn of footnotes) {
    const trimmed = fn.editedText.trimEnd();
    if (trimmed.length > 0 && !trimmed.endsWith('.')) {
      missingPeriodFootnotes++;
    }
  }

  // 5. Footnote Formatting: Noor j1 on single-volume books, Nahj al-Balagha, Quran colon (Pages 5–6)
  let footnoteStructureIssues = 0;
  for (const fn of footnotes) {
    const t = fn.editedText;
    for (const book of SINGLE_VOLUME_BOOKS) {
      if (t.includes(book) && /\(?ج\s*[1١]\)?/.test(t)) {
        footnoteStructureIssues++;
        break;
      }
    }
    if (/نهج\s+البلاغة\s*[:،,]\s*(?:الخطبة|الرسالة|الحكمة)\s+(?!رقم\s)[0-9٠-٩]+/.test(t)) {
      footnoteStructureIssues++;
    }
    if (/سورة\s+[\u0600-\u06FF]+\s*:\s*[0-9٠-٩]+/.test(t)) {
      footnoteStructureIssues++;
    }
  }

  // 6. Mandatory Sources Table & Edition / Primary Source Advisories (Pages 10 & 12)
  const unconfirmedSources = sourcesTable.filter(
    (s) =>
      s.obtainedFrom.includes('يُحدّد من قِبل المحقّق') || Boolean(s.advisoryNote)
  ).length;
  const sourcesIssues =
    footnotes.length > 0 && sourcesTable.length === 0 ? 1 : unconfirmedSources;

  return [
    {
      id: 'check-salawat',
      title: 'صيغ الصلاة والسلام: (ص)، (ع)، (عليها/عليهما/عليهم السلام)',
      pageRef: 'ص٧',
      status: salawatIssues === 0 ? 'pass' : 'warning',
      issueCount: salawatIssues,
      summary:
        salawatIssues === 0
          ? 'مطابق للدليل بالكامل'
          : `${salawatIssues} موضع يحتاج توحيداً`,
      actionType: 'filter_category',
      targetCategory: 'hadith',
    },
    {
      id: 'check-quran',
      title: 'أقواس الآيات المزهرة ﴿ ﴾ والفاصل (*) بين الآيات',
      pageRef: 'ص٤',
      status: quranIssues === 0 ? 'pass' : 'warning',
      issueCount: quranIssues,
      summary:
        quranIssues === 0
          ? 'مطابق للدليل بالكامل'
          : `${quranIssues} موضع يحتاج ضبطاً`,
      actionType: 'filter_category',
      targetCategory: 'quran',
    },
    {
      id: 'check-narration',
      title: 'كلام المعصوم (بالتشكيل و« ») مقابل كلام الراوي (بلا تشكيل)',
      pageRef: 'ص٨–٩',
      status: narrationIssues === 0 ? 'pass' : 'warning',
      issueCount: narrationIssues,
      summary:
        narrationIssues === 0
          ? 'مطابق للدليل بالكامل'
          : `${narrationIssues} موضع يحتاج تدقيق تشكيل/أقواس`,
      actionType: 'filter_category',
      targetCategory: 'hadith',
    },
    {
      id: 'check-fn-period',
      title: 'نهاية جميع الهوامش بنقطة (.)',
      pageRef: 'ص٥',
      status: missingPeriodFootnotes === 0 ? 'pass' : 'warning',
      issueCount: missingPeriodFootnotes,
      summary:
        footnotes.length === 0
          ? 'لا توجد هوامش في المستند'
          : missingPeriodFootnotes === 0
            ? `جميع الهوامش (${footnotes.length}) تنتهي بنقطة`
            : `${missingPeriodFootnotes} هامش دون نقطة ختامية`,
      actionType: 'filter_category',
      targetCategory: 'footnote',
    },
    {
      id: 'check-fn-structure',
      title: 'حذف (ج١) للكتب ذات الجزء الواحد وتنسيق نهج البلاغة والآيات',
      pageRef: 'ص٥–٦',
      status: footnoteStructureIssues === 0 ? 'pass' : 'warning',
      issueCount: footnoteStructureIssues,
      summary:
        footnoteStructureIssues === 0
          ? 'مطابق لقواعد الهوامش'
          : `${footnoteStructureIssues} هامش يحتاج تنسيقاً`,
      actionType: 'filter_category',
      targetCategory: 'footnote',
    },
    {
      id: 'check-sources-table',
      title: 'جدول المصادر وتحديد الطبعات والمصادر الأولية',
      pageRef: 'ص١٠ و١٢',
      status: sourcesIssues === 0 ? 'pass' : 'warning',
      issueCount: sourcesIssues,
      summary:
        sourcesTable.length === 0
          ? footnotes.length === 0
            ? 'لا توجد مصادر مستخرجة'
            : 'يرجى إضافة المصادر في جدول المصادر'
          : sourcesIssues === 0
            ? `${sourcesTable.length} مصدر جاهز للإدراج في Word`
            : `${sourcesIssues} مصدر يحتاج مراجعة المصدر/الطبعة`,
      actionType: 'open_sources',
    },
  ];
}
