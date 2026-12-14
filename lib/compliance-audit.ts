import {
  findLateCenturySourceMatches,
  STRICT_SINGLE_VOLUME_BOOKS,
} from './stylebook-data';
import {
  EditCategory,
  EditorialDocument,
  EditorialEdit,
  SourceTableEntry,
} from './types';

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
const ALL_DIACRITICS_STRIP_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const QURAN_SPAN_RE = /﴿[^﴾]*﴾/g;
const MASOOM_QUOTE_SPAN_RE = /«[^»]*»/g;
const HADITH_CONTEXT_CUE_RE =
  /(?:قال(?:ت|وا)?|يقول|روي|روى|يروي|عن\s+[\u0621-\u064A]{2,}|النبي|الرسول|رسول\s+الله|الإمام|الامام|أمير\s+المؤمنين|امير\s+المؤمنين|الصادق|الباقر|الرضا|الكاظم|السجاد|العسكري|الهادي|الجواد|المهدي|الحسن|الحسين|فاطمة|الزهراء|المعصوم|عليه\s+السلام|عليها\s+السلام|عليهما\s+السلام|عليهم\s+السلام|\(\s*ع\s*\)|\(\s*ص\s*\)|الحديث|الرواية|في\s+الخبر)/;

// Checked against diacritic-stripped text OUTSIDE ﴿...﴾ Quran spans
const SALAWAT_VIOLATION_RES = [
  /\(?\s*صل[ىي]\s+الله\s+عليه\s+وآله(?:\s+وسلم)?\s*\)?/g,
  /\(\s*صلعم\s*\)/g,
  /\(?\s*عليه\s+السلام\s*\)?/g,
  /(?:الأئمة|الأئمه|أهل البيت|المعصومين|المعصومون)\s*\(\s*ع\s*\)/g,
  /(?<!\()عليها\s+السلام(?!\))/g,
  /(?<!\()عليهما\s+السلام(?!\))/g,
  /(?<!\()عليهم\s+السلام(?!\))/g,
];

function stripQuranAndDiacritics(text: string): string {
  return text
    .replace(QURAN_SPAN_RE, ' ')
    .replace(ALL_DIACRITICS_STRIP_RE, '');
}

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
  sourcesTable: SourceTableEntry[],
  lateSourceWarningCentury = 14,
  edits: EditorialEdit[] = []
): ComplianceCheckItem[] {
  const allText = doc.paragraphs.map((p) => p.editedText).join('\n');
  const footnotes = doc.paragraphs.filter(
    (p) => p.sourcePart === 'footnotes' || p.sourcePart === 'endnotes'
  );
  const bodyParagraphs = doc.paragraphs.filter(
    (p) => p.sourcePart === 'document' || p.sourcePart === 'headers_footers'
  );

  // 1. Salawat & Honorifics (Page 7) — diacritic-tolerant, strictly excluding Quranic ﴿...﴾ spans
  const salawatIssues = countMatches(
    stripQuranAndDiacritics(allText),
    SALAWAT_VIOLATION_RES
  );

  // 2. Quranic Brackets, Multi-Verse Separator (*), and Local Mushaf DB Pending Issues (Page 4)
  const pendingTanzilEdits = edits.filter(
    (e) => e.id.startsWith('tanzil-') && !e.isVerified && e.status === 'pending'
  );
  const tanzilBraceCoveredKeys = new Set<string>();
  for (const e of pendingTanzilEdits) {
    const origTrim = e.original.trim();
    if (origTrim.startsWith('{') && origTrim.endsWith('}')) {
      tanzilBraceCoveredKeys.add(`${e.paragraphId}:${origTrim}`);
    }
  }

  let quranIssues = pendingTanzilEdits.length;
  for (const p of doc.paragraphs) {
    // Only flag curly braces that look like multi-word Arabic verses (>= 3 Arabic words)
    // and weren't already counted via a pending local Mushaf edit
    const braceMatches = p.editedText.match(/\{[^{}]{10,}\}/g) ?? [];
    for (const bm of braceMatches) {
      if (tanzilBraceCoveredKeys.has(`${p.id}:${bm.trim()}`)) continue;
      const arabicWords = bm.match(/[\u0621-\u064A]{2,}/g) ?? [];
      if (arabicWords.length >= 3) {
        quranIssues++;
      }
    }

    // Only flag verse numbers / ۞ that sit BETWEEN two verses (followed by Arabic words inside the same ﴿...﴾)
    const badSepInsideQuran = p.editedText.match(
      /﴿[^﴾]*[\u0621-\u064A][^﴾]*(?:\([٠-٩۰-۹0-9]+\)|۞)\s*[\u0621-\u064A][^﴾]*﴾/g
    );
    if (badSepInsideQuran) quranIssues += badSepInsideQuran.length;
  }

  // 3. Ma'soom (vocalized + « ») vs Narrator (unvocalized, no « ») (Pages 8–9)
  let narrationIssues = 0;
  for (const p of bodyParagraphs) {
    const text = p.editedText;
    // Strip ﴿...﴾ AND «...» so vocalized narrator terms spoken inside a Ma'soom quote are never misflagged
    const outsideQuotes = text
      .replace(QURAN_SPAN_RE, ' ')
      .replace(MASOOM_QUOTE_SPAN_RE, ' ');
    if (/(?:قُلْتُ|عَنْ\s+[\u0600-\u06FF\u064B-\u0652]+|قَالَ\s*لِي)\s*:?/.test(outsideQuotes)) {
      narrationIssues++;
    }
    // Detect quoted Ma'soom speech inside « » (>18 chars) missing diacritics ONLY when preceded by a Hadith/Ma'soom cue
    const quoteRe = /«([^»]{18,})»/g;
    let qm: RegExpExecArray | null;
    while ((qm = quoteRe.exec(text)) !== null) {
      const inner = qm[1];
      if (ARABIC_DIACRITICS_RE.test(inner)) continue;
      const beforeWindow = text
        .slice(Math.max(0, qm.index - 120), qm.index)
        .replace(ALL_DIACRITICS_STRIP_RE, '');
      if (HADITH_CONTEXT_CUE_RE.test(beforeWindow)) {
        narrationIssues++;
      }
    }
  }

  // 4. All Footnotes End with Period (Page 5) — commas (،), colons (:), and semicolons (؛) are NOT valid endings
  let missingPeriodFootnotes = 0;
  let lateCenturyFootnoteCount = 0;
  for (const fn of footnotes) {
    const trimmed = fn.editedText.trimEnd();
    if (trimmed.length > 0 && !/[.؟?!…]["»”)\]]*$/.test(trimmed)) {
      missingPeriodFootnotes++;
    }
    if (
      lateSourceWarningCentury > 0 &&
      findLateCenturySourceMatches(fn.editedText, lateSourceWarningCentury).length > 0
    ) {
      lateCenturyFootnoteCount++;
    }
  }

  // 5. Footnote Formatting: Noor j1 on strictly single-volume books (never matching ج١٢), Nahj al-Balagha, Quran colon
  let footnoteStructureIssues = 0;
  for (const fn of footnotes) {
    const t = fn.editedText;
    for (const book of STRICT_SINGLE_VOLUME_BOOKS) {
      if (t.includes(book) && /\(?ج\s*[1١۱](?![0-9٠-٩۰-۹])\)?/.test(t)) {
        footnoteStructureIssues++;
        break;
      }
    }
    if (
      /نهج\s+البلاغة\s*[:،,]\s*(?:الخطبة|الرسالة|الحكمة)\s+(?!رقم\s)[0-9٠-٩۰-۹]+/.test(t)
    ) {
      footnoteStructureIssues++;
    }
    if (/سورة\s+[\u0600-\u06FF]+\s*:\s*[0-9٠-٩۰-۹]+/.test(t)) {
      footnoteStructureIssues++;
    }
  }

  // 6. Mandatory Sources Table & Edition / Primary Source Advisories (Pages 10 & 12)
  const unconfirmedSources = sourcesTable.filter(
    (s) =>
      s.obtainedFrom.includes('يُحدّد من قِبل المحقّق') || Boolean(s.advisoryNote)
  ).length;
  const sourcesIssues =
    footnotes.length > 0 && sourcesTable.length === 0
      ? 1
      : Math.max(unconfirmedSources, lateCenturyFootnoteCount);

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
      title:
        lateSourceWarningCentury > 0
          ? `جدول المصادر وتنبيه كتب القرون المتأخرة (القرن ${lateSourceWarningCentury} هـ فأعلى)`
          : 'جدول المصادر وتحديد الطبعات والمصادر الأولية',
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
            : lateCenturyFootnoteCount > 0
              ? `${lateCenturyFootnoteCount} هامش يحيل لمصدر متأخر (${unconfirmedSources} في الجدول)`
              : `${sourcesIssues} مصدر يحتاج مراجعة المصدر/الطبعة`,
      actionType: 'open_sources',
    },
  ];
}
