import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EDITORIAL_RULES } from '../lib/default-rules';
import {
  compileEditorialRules,
  extractProtectedSpans,
  extractSourcesTable,
  recomputeParagraphTextFromEdits,
  repairLeakedPlaceholderParagraphs,
  runDeterministicRulesOnParagraphs,
} from '../lib/rule-engine';
import { runStylebookComplianceAudit } from '../lib/compliance-audit';
import {
  excerptExistsOutsideProtectedQuotes,
  runOfflineGrammarAuditOnParagraphs,
  runOfflineGrammarAuditOnText,
} from '../lib/arabic-grammar-audit';
import {
  extractGecWarningsFromDiff,
  extractGlossaryTermFromEdit,
  formatGlossaryExportText,
  hashAiCacheKey,
  isTermProtectedByGlossary,
  parseGlossaryImportText,
  triageParagraphsForAi,
} from '../lib/ai-efficiency';
import JSZip from 'jszip';
import {
  buildDocxBufferFromOcrPages,
  diffArabicTokens,
  generateSampleDocxBuffer,
  tokenizeArabicForDiff,
} from '../lib/docx-engine';
import {
  detectUnmarkedQuranQuotes,
  verifyParagraphsQuranSpans,
  verifyQuranQuote,
} from '../lib/tanzil-quran';
import {
  buildHadithHighlightSegments,
  buildHadithInvertedIndex,
  buildHadithLibraryBackupJson,
  buildHadithSearchIndex,
  formatHadithStylebookCitation,
  parseImportedHadithDatabase,
  searchHadithIndex,
  searchHadithInvertedIndex,
} from '../lib/hadith-search';
import {
  classifyAiProviderError,
  CONNECTION_TEST_TIMEOUT_MS,
  extractChatCompletionText,
  getServerAiConfigStatus,
  isBlockedMetadataHost,
  ModelResponseFormatError,
  PROCESSING_TIMEOUT_MS,
  sanitizeErrorDetail,
} from '../lib/ai-provider';
import { generateAuditReportHtml } from '../lib/report-export';
import {
  maskProtectedQuotesForTashkeel,
  splitTextIntoTashkeelChunks,
} from '../lib/tashkeel-utils';
import { applyFixedHamzaLexicon } from '../lib/fixed-arabic-lexicon';
import { checkRateLimit } from '../lib/rate-limit';
import { GET as healthGet } from '../app/api/health/route';
import {
  applySmartMatchesToParagraphs,
  buildUnifyAllConsistencyMatches,
  findSmartMatches,
  runBookConsistencyAudit,
} from '../lib/book-tools';
import {
  computeReviewProgressPercent,
  computeWorkspaceDocId,
} from '../lib/session-storage';
import {
  DocParagraph,
  EditorialDocument,
  EditorialEdit,
  EditorialRule,
} from '../lib/types';

function makeParagraph(
  text: string,
  sourcePart: 'document' | 'footnotes' = 'document',
  id = 'p-1'
): DocParagraph {
  return {
    id,
    xmlIndex: 0,
    sourcePart,
    styleName: sourcePart === 'footnotes' ? 'FootnoteText' : 'Normal',
    styleLabel: sourcePart === 'footnotes' ? 'هامش' : 'متن عادي',
    isHeading: false,
    rawText: text,
    editedText: text,
  };
}

function runRules(
  text: string,
  sourcePart: 'document' | 'footnotes' = 'document'
) {
  const { updatedParagraphs, edits } = runDeterministicRulesOnParagraphs(
    [makeParagraph(text, sourcePart)],
    DEFAULT_EDITORIAL_RULES,
    14
  );
  return { text: updatedParagraphs[0].editedText, edits };
}

describe('Section 1: Deterministic Rule Engine Audit Fixes', () => {
  it('1.1 Salawat (ص) and (ع) never glue onto adjacent words', () => {
    const res1 = runRules('قال النبي صلى الله عليه وآله وسلم كذا');
    assert.equal(res1.text, 'قال النبيّ (ص) كذا');

    const res2 = runRules('قال الصادق عليه السلام كذا');
    assert.equal(res2.text, 'قال الصادق (ع) كذا');

    const res3 = runRules('السيدة فاطمة عليها السلام والسبطان عليهما السلام والأئمة عليهم السلام');
    assert.equal(
      res3.text,
      'السيّدة فاطمة (عليها السلام) والسبطان (عليهما السلام) والأئمة (عليهم السلام)'
    );
  });

  it('1.2 الغير rule preserves noun "others" and fixes adjectival forms only', () => {
    assert.equal(runRules('ولا يضر الغير في ذلك').text, 'ولا يضر الغير في ذلك');
    assert.equal(runRules('حق الغير والنفس').text, 'حق الغير والنفس');
    assert.equal(runRules('مال الغير المشروع').text, 'مال الغير المشروع');
    assert.equal(runRules('النقل الغير موثق يوقع القارئ').text, 'النقل غير الموثق يوقع القارئ');
    assert.equal(runRules('هذا أمر غير صحيح').text, 'هذا أمر غير صحيح');
  });

  it('1.3 Footnote volume/page compaction works with Arabic, Persian, and Western digits', () => {
    const res1 = runRules('بحار الأنوار، ج 54، ص 236.', 'footnotes');
    assert.equal(res1.text, 'بحار الأنوار، ج٥٤، ص٢٣٦.');

    const res2 = runRules('الكافي، ج ۳، ص ۱۲۰.', 'footnotes');
    assert.equal(res2.text, 'الكافي، ج٣، ص١٢٠.');
  });

  it('1.4 الا detection never matches ما inside مالك or turns ألا استفتاحية into إلّا', () => {
    const res1 = runRules('مالك بن أنس قال: الا إن أولياء الله');
    assert.equal(res1.text, 'مالك بن أنس قال: الا إن أولياء الله');

    const res2 = runRules('بالاستضافة والأسئلة والأنبياء');
    assert.equal(res2.text, 'بالاستضافة والأسئلة والأنبياء');

    const res3 = runRules('لا إله الا الله');
    assert.equal(res3.text, 'لا إله إلّا الله');

    const res4 = runRules('ما حضر أحد الا زيد');
    assert.equal(res4.text, 'ما حضر أحد إلّا زيد');
  });

  it('1.5 Footnote trailing period skips colons, commas, and semicolons', () => {
    assert.equal(runRules('راجع: ', 'footnotes').text, 'راجع: ');
    assert.equal(runRules('انظر،', 'footnotes').text, 'انظر،');
    assert.equal(runRules('بحار الأنوار، ج٥٤، ص٢٣٦', 'footnotes').text, 'بحار الأنوار، ج٥٤، ص٢٣٦.');
  });

  it('1.6 Quranic (*) separator only replaces inter-verse numbers and {x} math braces are untouched', () => {
    // Trailing verse number at end of Quranic span must NOT become (*)
    const resTrailing = runRules('﴿ قُلْ هُوَ اللَّهُ أَحَدٌ (1) ﴾');
    assert.ok(!resTrailing.text.includes('(*)'));

    // Multi-verse block with TWO inner verse numbers must replace BOTH with (*)
    const resMulti = runRules(
      '﴿ قُلْ هُوَ اللَّهُ أَحَدٌ (1) اللَّهُ الصَّمَدُ (2) لَمْ يَلِدْ وَلَمْ يُولَدْ ﴾'
    );
    const starCount = (resMulti.text.match(/\(\*\)/g) ?? []).length;
    assert.equal(starCount, 2);

    // Non-Quran short braces {x} or single word {س} must NOT become ﴿x﴾
    assert.equal(runRules('المجموعة {x} والعنصر {س}').text, 'المجموعة {x} والعنصر {س}');

    // Multi-word Arabic verse in braces DOES become ﴿ ... ﴾
    const resVerse = runRules('{ إِنَّا أَعْطَيْنَاكَ الْكَوْثَرَ }');
    assert.ok(resVerse.text.includes('﴿') && resVerse.text.includes('﴾'));
  });

  it('1.7 Latin citations keep English commas and semicolons untouched', () => {
    const res = runRules('Cambridge, 1990; p. 12.', 'footnotes');
    assert.equal(res.text, 'Cambridge, 1990; p. 12.');
  });
});

describe('Section 2: Linguistic & Scholarly Protection Fixes', () => {
  it('2.1 Diacritic-tolerant Salawat detection', () => {
    const res1 = runRules('قَالَ النَّبِيُّ صَلَّى اللهُ عَلَيْهِ وَآلِهِ وَسَلَّمَ كَذَا');
    assert.equal(res1.text, 'قَالَ النَّبِيُّ (ص) كَذَا');

    const res2 = runRules('قَالَ الصَّادِقُ عَلَيْهِ السَّلَامُ كَذَا');
    assert.equal(res2.text, 'قَالَ الصَّادِقُ (ع) كَذَا');
  });

  it('2.2 Partial Shia Salawat converts to (ص); Sunni Salawat is advisory-only and not silently rewritten', () => {
    const resShia = runRules('قال النبي صلى الله عليه وآله كذا');
    assert.equal(resShia.text, 'قال النبيّ (ص) كذا');

    const resSunni = runRules('روى البخاري عن النبي صلى الله عليه وسلم كذا');
    assert.equal(resSunni.text, 'روى البخاري عن النبيّ صلى الله عليه وسلم كذا');
    const advisory = resSunni.edits.find((e) => e.isAdvisory);
    assert.ok(advisory, 'Expected an advisory warning for Sunni Salawat');
  });

  it('2.3 Persian digits normalize to Arabic-Indic digits', () => {
    const res = runRules('سنة ۱۴۴۵ هـ صفحة ۲۵.');
    assert.equal(res.text, 'سنة ١٤٤٥ هـ صفحة ٢٥.');
  });

  it('2.4 Quranic ﴿...﴾ spans are strictly protected from non-Quranic rules', () => {
    const res = runRules('﴿سلام عليه السلام﴾');
    assert.equal(res.text, '﴿سلام عليه السلام﴾');

    const spans = extractProtectedSpans('قال تعالى ﴿قُلْ هُوَ اللَّهُ أَحَدٌ﴾ وقال (ع): «اطلبوا العلم».');
    assert.deepEqual(spans.quran, ['﴿قُلْ هُوَ اللَّهُ أَحَدٌ﴾']);
    assert.deepEqual(spans.hadith, ['«اطلبوا العلم»']);
  });

  it('2.5 Curly quotes convert to guillemets while metalinguistic terms stay untouched', () => {
    const resQuote = runRules('قال الإمام: “الله الله في نظم أمركم”.');
    assert.equal(resQuote.text, 'قال الإمام: «الله الله في نظم أمركم».');

    const resTerm = runRules('ورد مصطلح "الغيبة" في المصادر.');
    assert.equal(resTerm.text, 'ورد مصطلح "الغيبة" في المصادر.');
  });

  it('Recompute paragraph from accepted/rejected edits preserves deterministic behavior', () => {
    const raw = 'قال النبي صلى الله عليه وآله وسلم كذا';
    const { edits } = runRules(raw);
    assert.equal(
      recomputeParagraphTextFromEdits(raw, edits, DEFAULT_EDITORIAL_RULES, 'document'),
      'قال النبيّ (ص) كذا'
    );
    const rejected = edits.map((e) => ({ ...e, status: 'rejected' as const }));
    assert.equal(
      recomputeParagraphTextFromEdits(raw, rejected, DEFAULT_EDITORIAL_RULES, 'document'),
      raw
    );
  });
});

describe('Section 4.7: Arabic Diacritic-Aware Diff Tokenization', () => {
  it('Keeps vocalized Arabic words atomic during Track Changes diffing', () => {
    const tokens = tokenizeArabicForDiff('قَالَ النَّبِيُّ، صَلَّى اللهُ');
    assert.deepEqual(tokens, ['قَالَ', ' ', 'النَّبِيُّ', '،', ' ', 'صَلَّى', ' ', 'اللهُ']);

    const diff = diffArabicTokens(
      'قَالَ الصَّادِقُ عَلَيْهِ السَّلَامُ كَذَا',
      'قَالَ الصَّادِقُ (ع) كَذَا'
    );
    const removed = diff.filter((d) => d.removed).map((d) => d.value).join('');
    const added = diff.filter((d) => d.added).map((d) => d.value).join('');
    assert.equal(removed, 'عَلَيْهِ السَّلَامُ');
    assert.equal(added, '(ع)');
  });
});

describe('Section 5: Sources Table Extraction & Compliance Audit', () => {
  it('5.1 Extracts clean book titles across all audit footnote formats', () => {
    const footnotes = [
      makeParagraph('انظر: بحار الأنوار، ج٥٤، ص٢٣٦.', 'footnotes', 'fn-1'),
      makeParagraph('المصدر السابق، ص١٢.', 'footnotes', 'fn-2'),
      makeParagraph('وسائل الشيعة، ج١٠، ص٤٥.', 'footnotes', 'fn-3'),
      makeParagraph('المجلسي، بحار الأنوار، ج٢، ص٥.', 'footnotes', 'fn-4'),
      makeParagraph('ورواه الصدوق في الأمالي للصدوق، ص٤٥.', 'footnotes', 'fn-5'),
      makeParagraph('نفس المصدر، ص١٠٠.', 'footnotes', 'fn-6'),
    ];
    const table = extractSourcesTable(footnotes, 14);
    const titles = table.map((t) => t.bookTitle);

    assert.ok(titles.includes('بحار الأنوار'), `Expected بحار الأنوار in ${JSON.stringify(titles)}`);
    assert.ok(titles.includes('وسائل الشيعة'), `Expected وسائل الشيعة in ${JSON.stringify(titles)}`);
    assert.ok(titles.includes('الأمالي للصدوق'), `Expected الأمالي للصدوق in ${JSON.stringify(titles)}`);
    assert.ok(!titles.some((t) => t.includes('المصدر السابق') || t.includes('نفس المصدر')));
    assert.ok(!titles.some((t) => t.startsWith('سائل الشيعة')));
  });

  it('5.2 Compliance audit ignores ج١٢ false positives and ﴿...﴾ Quran spans', () => {
    const doc: EditorialDocument = {
      fileName: 'test.docx',
      isSample: false,
      originalBuffer: new ArrayBuffer(0),
      paragraphs: [
        makeParagraph('قال الله تعالى: ﴿سلام عليه السلام﴾.', 'document', 'd-1'),
        makeParagraph('الأمالي للصدوق، ج١٢، ص٤٥.', 'footnotes', 'fn-1'),
        makeParagraph('راجع:', 'footnotes', 'fn-2'),
      ],
      wordCount: 12,
      footnoteCount: 2,
      estimatedPages: 1,
    };

    const checks = runStylebookComplianceAudit(doc, [], 14);
    const salawatCheck = checks.find((c) => c.id === 'check-salawat');
    const fnStructureCheck = checks.find((c) => c.id === 'check-fn-structure');
    const fnPeriodCheck = checks.find((c) => c.id === 'check-fn-period');

    assert.equal(salawatCheck?.issueCount, 0);
    assert.equal(fnStructureCheck?.issueCount, 0);
    // Trailing colon («راجع:») is not a sentence-ending period per stylebook rules
    assert.equal(fnPeriodCheck?.issueCount, 1);
  });
});

describe('Section 6: Deterministic Tanzil Quran Verification', () => {
  it('6.1 Verifies exact single verse and formats canonical stylebook reference', () => {
    const res = verifyQuranQuote('﴿ قُلْ هُوَ اللَّهُ أَحَدٌ ﴾');
    assert.equal(res.status, 'exact');
    assert.equal(res.surahNumber, 112);
    assert.equal(res.surahName, 'الإخلاص');
    assert.equal(res.ayahStart, 1);
    assert.equal(res.canonicalReference, 'سورة الإخلاص، الآية ١.');
  });

  it('6.2 Verifies consecutive multi-verse quotes separated by (*)', () => {
    const res = verifyQuranQuote(
      '﴿ قُلْ هُوَ اللَّهُ أَحَدٌ (*) اللَّهُ الصَّمَدُ (*) لَمْ يَلِدْ وَلَمْ يُولَدْ ﴾'
    );
    assert.equal(res.status, 'exact');
    assert.equal(res.surahNumber, 112);
    assert.equal(res.ayahStart, 1);
    assert.equal(res.ayahEnd, 3);
    assert.equal(res.canonicalReference, 'سورة الإخلاص، الآيات ١-٣.');
  });

  it('6.3 Verifies partial verse quote without false mismatch', () => {
    const res = verifyQuranQuote('﴿ وَقُل رَّبِّ زِدْنِي عِلْمًا ﴾');
    assert.equal(res.status, 'partial_exact');
    assert.equal(res.surahNumber, 20);
    assert.equal(res.ayahStart, 114);
    assert.equal(res.canonicalReference, 'سورة طه، الآية ١١٤.');
  });

  it('6.4 Detects word typo/omission inside a Quranic quote and provides canonical correction', () => {
    const res = verifyQuranQuote('﴿ الْحَمْدُ لِلَّهِ رَبِّ الغَالَمِينَ ﴾');
    assert.equal(res.status, 'mismatch');
    assert.equal(res.surahNumber, 1);
    assert.equal(res.ayahStart, 2);
    assert.equal(res.canonicalReference, 'سورة الفاتحة، الآية ٢.');
    assert.ok(res.suggestedSpan?.includes('العالَمينَ'));
  });

  it('6.5 Flags non-Quranic prose inside ﴿ ﴾ as not_found in batch scan', () => {
    const batch = verifyParagraphsQuranSpans([
      {
        id: 'p-1',
        text: 'قال تعالى: ﴿ إِنَّا أَعْطَيْنَاكَ الْكَوْثَرَ ﴾ وكتب أحدهم خطأً: ﴿ هذا كلام عادي ليس من القرآن الكريم ﴾.',
      },
    ]);
    assert.equal(batch.summary.totalSpans, 2);
    assert.equal(batch.summary.exactCount, 1);
    assert.equal(batch.summary.notFoundCount, 1);
  });
});

describe('Section 7: Audit Hardening & Edge Cases', () => {
  it('7.1 Verifies single-word verses (Muqattaat) and tracks repeated verse count', () => {
    const yaseen = verifyQuranQuote('﴿ يس ﴾');
    assert.equal(yaseen.status, 'exact');
    assert.equal(yaseen.surahNumber, 36);
    assert.equal(yaseen.ayahStart, 1);
    assert.equal(yaseen.canonicalReference, 'سورة يس، الآية ١.');

    const rahman = verifyQuranQuote('﴿ فَبِأَيِّ آلَاءِ رَبِّكُمَا تُكَذِّبَانِ ﴾');
    assert.equal(rahman.status, 'exact');
    assert.equal(rahman.surahNumber, 55);
    assert.equal(rahman.matchCount, 31);
    assert.ok(rahman.canonicalReference?.includes('٣١'));
  });

  it('7.2 Partial-verse typo suggests only the narrowed matched slice, not the entire long verse', () => {
    const res = verifyQuranQuote('﴿ وَقُل رَّبِّ زِدْنِي غِلْمًا ﴾');
    assert.equal(res.status, 'mismatch');
    assert.equal(res.surahNumber, 20);
    assert.equal(res.ayahStart, 114);
    assert.ok(res.suggestedSpan, 'Expected narrowed suggestedSpan');
    assert.ok(res.suggestedSpan.includes('عِلمًا'));
    const suggestedWordCount = res.suggestedSpan
      .replace(/[﴿﴾]/g, '')
      .trim()
      .split(/\s+/).length;
    assert.ok(
      suggestedWordCount <= 6,
      `Expected narrowed slice (<=6 words), got ${suggestedWordCount}: ${res.suggestedSpan}`
    );
  });

  it('7.3 Deterministic replay applies Stage-1 rules before Tanzil fixes and preserves manual edits when toggling earlier edits', () => {
    const rawBraces = '{ الْحَمْدُ لِلَّهِ رَبِّ الغَالَمِينَ }';
    const { text: stage1Text, edits: stage1Edits } = runRules(rawBraces);
    const tanzilEdit: EditorialEdit = {
      id: 'tanzil-p-1-0',
      paragraphId: 'p-1',
      category: 'quran',
      source: 'rule_engine',
      ruleName: 'توثيق نص الآية القرآنية (مصحف تنزيل)',
      reason: 'تصحيح كلمة في الآية.',
      original: stage1Text,
      suggested: '﴿ الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ ﴾',
      status: 'accepted',
    };
    // Intentionally put Tanzil edit BEFORE stage-1 rule edit in array
    const recomputedBraces = recomputeParagraphTextFromEdits(
      rawBraces,
      [tanzilEdit, ...stage1Edits],
      DEFAULT_EDITORIAL_RULES,
      'document'
    );
    assert.equal(recomputedBraces, '﴿ الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ ﴾');

    // Manual edit survives rejecting an earlier Salawat edit in the same paragraph
    const rawProse = 'قال النبي صلى الله عليه وآله وسلم كلمة قديمة.';
    const { edits: salawatEdits } = runRules(rawProse);
    const rejectedSalawat = salawatEdits.map((e) => ({
      ...e,
      status: 'rejected' as const,
    }));
    const manualEdit: EditorialEdit = {
      id: 'manual-p-1-1',
      paragraphId: 'p-1',
      category: 'style',
      source: 'rule_engine',
      ruleName: 'تعديل يدوي من المحرّر',
      reason: 'تعديل يدوي',
      original: 'كلمة قديمة',
      suggested: 'كلمة جديدة',
      status: 'accepted',
    };
    const recomputedProse = recomputeParagraphTextFromEdits(
      rawProse,
      [...rejectedSalawat, manualEdit],
      DEFAULT_EDITORIAL_RULES,
      'document'
    );
    assert.equal(
      recomputedProse,
      'قال النبي صلى الله عليه وآله وسلم كلمة جديدة.'
    );
  });

  it('7.4 Normalizes/upgrades legacy GEMINI_MODEL env names to active gemini-4-hydrogen and ignores legacy paid AI_PROVIDER values', () => {
    const prevGeminiModel = process.env.GEMINI_MODEL;
    const prevGeminiKey = process.env.GEMINI_API_KEY;
    const prevAiProvider = process.env.AI_PROVIDER;
    try {
      process.env.GEMINI_MODEL = 'Gemini 2.5 flash';
      process.env.GEMINI_API_KEY = 'test-key-present';
      process.env.AI_PROVIDER = 'legacy_ignored_provider';

      const status = getServerAiConfigStatus();
      assert.equal(status.providers.gemini.model, 'gemini-4-hydrogen');
      assert.equal(status.providers.gemini.configured, true);
      assert.equal(status.configured, true);
      assert.equal(status.provider, 'gemini');
      assert.equal(status.model, 'gemini-4-hydrogen');
    } finally {
      if (prevGeminiModel === undefined) delete process.env.GEMINI_MODEL;
      else process.env.GEMINI_MODEL = prevGeminiModel;
      if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGeminiKey;
      if (prevAiProvider === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = prevAiProvider;
    }
  });
});

describe('Section 8: Medium-Priority Functional & Architectural Upgrades', () => {
  it('8.1 Per-user rate limiting isolates authenticated users sharing one NAT IP', () => {
    const fakeReq = {
      headers: new Headers({ 'x-forwarded-for': '203.0.113.42' }),
    } as unknown as Parameters<typeof checkRateLimit>[0];

    const scope = `test_scope_${Date.now()}`;
    const u1a = checkRateLimit(fakeReq, {
      scope,
      maxRequests: 2,
      windowMs: 60_000,
      userKey: 'uid-alice',
    });
    const u1b = checkRateLimit(fakeReq, {
      scope,
      maxRequests: 2,
      windowMs: 60_000,
      userKey: 'uid-alice',
    });
    const u1Blocked = checkRateLimit(fakeReq, {
      scope,
      maxRequests: 2,
      windowMs: 60_000,
      userKey: 'uid-alice',
    });
    // Bob on the exact same IP still has his own fresh bucket
    const u2Allowed = checkRateLimit(fakeReq, {
      scope,
      maxRequests: 2,
      windowMs: 60_000,
      userKey: 'uid-bob',
    });

    assert.equal(u1a.allowed, true);
    assert.equal(u1b.allowed, true);
    assert.equal(u1Blocked.allowed, false);
    assert.equal(u2Allowed.allowed, true);
  });

  it('8.2 Exported HTML audit report includes compliance checklist, print rules, and escapes HTML/quotes safely', () => {
    const doc: EditorialDocument = {
      fileName: `كتاب_<script>'اختبار'</script>.docx`,
      isSample: false,
      originalBuffer: new ArrayBuffer(0),
      paragraphs: [makeParagraph('قال النبي (ص) كذا.', 'document', 'd-1')],
      wordCount: 4,
      footnoteCount: 0,
      estimatedPages: 1,
    };
    const checks = runStylebookComplianceAudit(doc, [], 14);
    const html = generateAuditReportHtml(doc, [], [], checks);

    assert.ok(html.includes('خلاصة الامتثال لدليل العمل'));
    assert.ok(html.includes('@media print'));
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('&lt;script&gt;&#39;اختبار&#39;&lt;/script&gt;'));
  });

  it('8.3 Accepted paragraph style improvement (manual-style-*) survives rejecting earlier rule edits', () => {
    const raw = 'قال النبي صلى الله عليه وآله وسلم عبارة تحتاج صياغة.';
    const { edits: stage1Edits } = runRules(raw);
    const rejectedSalawat = stage1Edits.map((e) => ({
      ...e,
      status: 'rejected' as const,
    }));
    const styleImprovement: EditorialEdit = {
      id: 'manual-style-p-1-12345',
      paragraphId: 'p-1',
      original: 'قال النبي (ص) عبارة تحتاج صياغة.',
      suggested: 'قال النبي (ص) عبارة محرّرة بأسلوب فصيح.',
      category: 'style',
      source: 'ai_agent',
      ruleName: 'تحسين صياغة الفقرة',
      reason: 'تحسين أسلوبي',
      status: 'accepted',
    };
    const recomputed = recomputeParagraphTextFromEdits(
      raw,
      [...rejectedSalawat, styleImprovement],
      DEFAULT_EDITORIAL_RULES,
      'document'
    );
    assert.equal(recomputed, 'قال النبي (ص) عبارة محرّرة بأسلوب فصيح.');
  });
});

describe('Section 9: Word Export, Performance & Infrastructure Hardening', () => {
  it('9.1 buildDocxBufferFromOcrPages anchors every footnote in document.xml and uses DEFLATE compression', async () => {
    const pages = [
      `# باب العلم\nروى الشيخ الصدوق في كتابه (١) حديثاً شريفاً عن الإمام الصادق (ع).\n---\n(١) الأمالي للصدوق، ص ٣٤٥.\n(٢) الكافي، ج١، ص ٤٠.`,
    ];
    const buf = await buildDocxBufferFromOcrPages(pages);
    const zip = await JSZip.loadAsync(buf);

    const docXml = await zip.file('word/document.xml')?.async('string');
    const fnXml = await zip.file('word/footnotes.xml')?.async('string');
    assert.ok(docXml && fnXml, 'Expected both document.xml and footnotes.xml');

    // Footnote 1 should be anchored inline where (١) appeared; Footnote 2 anchored at paragraph tail
    assert.ok(docXml.includes('<w:footnoteReference w:id="1"/>'));
    assert.ok(docXml.includes('<w:footnoteReference w:id="2"/>'));
    assert.ok(!docXml.includes('(١)'), 'Matched inline footnote marker should be replaced by native Word reference');
    assert.ok(fnXml.includes('<w:footnote w:id="1">'));
    assert.ok(fnXml.includes('<w:footnote w:id="2">'));
    assert.ok(fnXml.includes('الأمالي للصدوق'));

    // Verify DEFLATE compression (ZIP local file header compression method at byte offset 8-9 == 8)
    const view = new DataView(buf);
    assert.equal(view.getUint16(8, true), 8, 'Expected DEFLATE compression (method 8) in DOCX ZIP');
  });

  it('9.2 generateSampleDocxBuffer emits a DEFLATE-compressed valid OOXML archive', async () => {
    const buf = await generateSampleDocxBuffer();
    const view = new DataView(buf);
    assert.equal(view.getUint16(8, true), 8, 'Expected DEFLATE compression (method 8)');

    const zip = await JSZip.loadAsync(buf);
    const docXml = await zip.file('word/document.xml')?.async('string');
    const fnXml = await zip.file('word/footnotes.xml')?.async('string');
    assert.ok(docXml?.includes('<w:footnoteReference w:id="1"/>'));
    assert.ok(fnXml?.includes('<w:footnote w:id="4">'));
  });

  it('9.3 WeakMap compiled-rule cache updates immediately when custom rule fields change', () => {
    const customRule: EditorialRule = {
      id: 'custom-cache-test',
      name: 'اختبار الكاش',
      category: 'custom',
      pattern: 'قديم',
      replacement: 'جديد',
      isRegex: false,
      enabled: true,
      isCustom: true,
      description: 'اختبار تحديث الكاش',
    };

    const firstPass = runDeterministicRulesOnParagraphs(
      [makeParagraph('هذا نص قديم.')],
      [customRule]
    );
    assert.equal(firstPass.updatedParagraphs[0].editedText, 'هذا نص جديد.');

    // Mutate pattern & replacement on the same object reference to verify cache signature invalidation
    customRule.pattern = 'جديد';
    customRule.replacement = 'أحدث';
    const compiledAgain = compileEditorialRules([customRule]);
    assert.equal(compiledAgain.length, 1);

    const secondPass = runDeterministicRulesOnParagraphs(
      [makeParagraph('هذا نص جديد.')],
      [customRule]
    );
    assert.equal(secondPass.updatedParagraphs[0].editedText, 'هذا نص أحدث.');
  });

  it('9.4 GET /api/health returns 200 ok with strict security headers and boolean-only capability flags', async () => {
    const res = await healthGet();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');

    const body = (await res.json()) as {
      status: string;
      service: string;
      capabilities: Record<string, unknown>;
    };
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'modaqiq');
    for (const [k, v] of Object.entries(body.capabilities)) {
      assert.equal(typeof v, 'boolean', `Capability ${k} must be boolean only`);
    }
  });
});

describe('10. نظام فحص الصرف والنحو ثلاثي الطبقات (غير المدمّر)', () => {
  it('10.1 الطبقة الأولى: رصد أخطاء النحو والصرف الفورية كتنبيهات pending غير مدمّرة', () => {
    const sample =
      'لم يرى الباحث الدليل، ولم يقولون الصدق. ' +
      'وروى عن أبو بكر، وقال إنّ المسلمون من المؤمنون الصادقين. ' +
      'وذكر ثلاث كتب في أربعة سنوات، وهذا إستدلال صحيح مع اثبات أن المال مباع.';

    const paragraph = makeParagraph(sample, 'document', 'p-gram-1');
    const warnings = runOfflineGrammarAuditOnParagraphs([paragraph], {
      skipProtectedQuotes: true,
    });

    const pairs = warnings.map((w) => `${w.original} => ${w.suggested}`);
    assert.ok(pairs.includes('لم يرى => لم يرَ'), `Expected jussive defective verb, got: ${pairs.join(' | ')}`);
    assert.ok(pairs.includes('ولم يقولون => ولم يقولوا'), `Expected five-verbs jussive with clitic, got: ${pairs.join(' | ')}`);
    assert.ok(pairs.includes('عن أبو بكر => عن أبي بكر'), `Expected five-nouns genitive, got: ${pairs.join(' | ')}`);
    assert.ok(pairs.includes('إنّ المسلمون => إنّ المسلمين'), `Expected inna accusative plural, got: ${pairs.join(' | ')}`);
    assert.ok(pairs.includes('من المؤمنون => من المؤمنين'), `Expected preposition genitive plural, got: ${pairs.join(' | ')}`);
    assert.ok(pairs.includes('ثلاث كتب => ثلاثة كتب'), `Expected masculine polarity, got: ${pairs.join(' | ')}`);
    assert.ok(pairs.includes('أربعة سنوات => أربع سنوات'), `Expected feminine polarity, got: ${pairs.join(' | ')}`);
    assert.ok(pairs.includes('إستدلال => استدلال'), `Expected wasl masdar, got: ${pairs.join(' | ')}`);
    assert.ok(pairs.includes('اثبات => إثبات'), `Expected qat masdar, got: ${pairs.join(' | ')}`);
    assert.ok(pairs.includes('مباع => مبيع'), `Expected passive participle sarf, got: ${pairs.join(' | ')}`);

    for (const w of warnings) {
      assert.equal(w.status, 'pending', 'Grammar warnings must always start non-destructive (pending)');
      assert.equal(w.isGrammarWarning, true);
      assert.equal(w.category, 'grammar');
      assert.ok(w.grammarDiscipline === 'nahw' || w.grammarDiscipline === 'sarf');
      assert.ok(w.grammarSeverity === 'confirmed' || w.grammarSeverity === 'possible');
    }
  });

  it('10.2 الطبقة الثالثة: حماية الآيات القرآنية ﴿...﴾ وكلام المعصومين «...» من الفحص النحوي والصرفي', () => {
    const protectedOnly =
      'قال تعالى: ﴿لم يرى المؤمنون إستدلال مباع﴾، وورد عن الإمام (ع): «إنّ المسلمون لم يقولون عن أبو بكر ثلاث كتب».';

    const skippedWarnings = runOfflineGrammarAuditOnText(protectedOnly, {
      skipProtectedQuotes: true,
    });
    assert.equal(skippedWarnings.length, 0, 'Protected Quranic and Ma’soom spans must produce 0 warnings');

    assert.equal(
      excerptExistsOutsideProtectedQuotes(protectedOnly, 'لم يرى'),
      false,
      'Excerpt inside ﴿...﴾ must be rejected by Layer 3 guard'
    );
    assert.equal(
      excerptExistsOutsideProtectedQuotes(protectedOnly, 'إنّ المسلمون'),
      false,
      'Excerpt inside «...» must be rejected by Layer 3 guard'
    );

    const mixed = `${protectedOnly} أما في كلام المؤلّف فلم يرى إثباتاً.`;
    assert.equal(
      excerptExistsOutsideProtectedQuotes(mixed, 'فلم يرى'),
      true,
      'Excerpt appearing in outer prose must pass Layer 3 guard'
    );
    const mixedWarnings = runOfflineGrammarAuditOnText(mixed, {
      skipProtectedQuotes: true,
    });
    assert.equal(mixedWarnings.length, 1);
    assert.equal(mixedWarnings[0].original, 'فلم يرى');
    assert.equal(mixedWarnings[0].suggested, 'فلم يرَ');
  });

  it('10.3 عدم إتلاف النص افتراضياً + تطبيق التصحيح اختيارياً عند قبول التنبيه فقط', () => {
    const raw = 'إنّ المسلمون لم يرى الحقّ في ثلاث كتب.';
    const paragraph = makeParagraph(raw, 'document', 'p-gram-3');
    const warnings = runOfflineGrammarAuditOnParagraphs([paragraph], {
      skipProtectedQuotes: true,
    });
    assert.ok(warnings.length >= 3);

    // Default pending state leaves paragraph text completely untouched
    const untouched = recomputeParagraphTextFromEdits(
      raw,
      warnings,
      DEFAULT_EDITORIAL_RULES
    );
    assert.equal(untouched, raw);

    // Accepting only one grammar warning applies that exact correction without altering others
    const acceptedOne: EditorialEdit[] = warnings.map((w) =>
      w.original === 'لم يرى' ? { ...w, status: 'accepted' } : w
    );
    const partiallyFixed = recomputeParagraphTextFromEdits(
      raw,
      acceptedOne,
      DEFAULT_EDITORIAL_RULES
    );
    assert.equal(partiallyFixed, 'إنّ المسلمون لم يرَ الحقّ في ثلاث كتب.');
  });
});

// ---------------------------------------------------------------------------
// 11. Zero-Cost AI Efficiency: Qwen-Ar-GEC Diff, Smart Triage, Glossary & Offline Typos
// ---------------------------------------------------------------------------

describe('11. كفاءة الذكاء الاصطناعي المجاني: Qwen-Ar-GEC، التصفية الذكية، ومعجم الكتاب', () => {
  it('11.1 الطبقة الأولى الموسّعة ترصد الأخطاء الإملائية والمطبعية وتحترم معجم الكتاب', () => {
    const sample =
      'إنشاء الله لاكن هؤولاء يسسسقط الدليل بناء علي ما ورد في في البحث.';
    const warnings = runOfflineGrammarAuditOnText(sample, {
      skipProtectedQuotes: true,
    });

    const originals = warnings.map((w) => w.original);
    assert.ok(originals.includes('إنشاء الله'), 'Must catch إنشاء الله');
    assert.ok(originals.includes('لاكن'), 'Must catch لاكن');
    assert.ok(originals.includes('هؤولاء'), 'Must catch هؤولاء');
    assert.ok(originals.includes('يسسسقط'), 'Must catch triple-letter typo يسسسقط');
    assert.ok(originals.includes('بناء علي'), 'Must catch بناء علي -> بناء على');
    assert.ok(originals.includes('في في'), 'Must catch consecutive duplicate particle في في');

    // Glossary suppression must mute a protected term without breaking other detections
    const suppressed = runOfflineGrammarAuditOnText(sample, {
      skipProtectedQuotes: true,
      glossaryTerms: ['يسسسقط', 'هؤولاء'],
    });
    const suppressedOriginals = suppressed.map((w) => w.original);
    assert.ok(!suppressedOriginals.includes('يسسسقط'));
    assert.ok(!suppressedOriginals.includes('هؤولاء'));
    assert.ok(suppressedOriginals.includes('لاكن'));
  });

  it('11.2 التصفية الذكية (Smart Triage) تستبعد العناوين والآيات المحض والهوامش السليمة وتُبقي النثر المؤهل', () => {
    const headingPara: DocParagraph = {
      ...makeParagraph('الفصل الأول في المقدمات', 'document', 'p-h1'),
      isHeading: true,
    };
    const pureQuranPara = makeParagraph(
      '﴿إِنَّا أَعْطَيْنَاكَ الْكَوْثَرَ﴾',
      'document',
      'p-q1'
    );
    const cleanFootnote = makeParagraph(
      'الكافي، الكليني، ج١، ص٣٤.',
      'footnotes',
      'p-fn1'
    );
    const substantiveProse = makeParagraph(
      'وقد ذهب المصنّف إلى أن المسلمون مطالبون بتحقيق الرواية والتثبت من أسانيدها قبل البناء على مضمونها الفقهي.',
      'document',
      'p-body1'
    );

    const triage = triageParagraphsForAi(
      [headingPara, pureQuranPara, cleanFootnote, substantiveProse],
      'grammar_audit',
      true
    );

    assert.equal(triage.selected.length, 1);
    assert.equal(triage.selected[0].id, 'p-body1');
    assert.equal(triage.skippedCount, 3);
    assert.equal(triage.savingsPercent, 75);
  });

  it('11.3 استخراج تنبيهات Qwen-Ar-GEC يتجاهل التشكيل المحض ويحمي الآيات ومعجم الكتاب', () => {
    const original =
      'قال تعالى: ﴿قُلْ هُوَ اللَّهُ أَحَدٌ﴾ وذهب الباحث إلى أن المسلمون يدرسون الكليني بجد.';
    const gecCorrected =
      'قَالَ تَعَالَى: ﴿قُلْ هُوَ اللَّهُ أَحَدٌ﴾ وَذَهَبَ الْبَاحِثُ إِلَى أَنَّ الْمُسْلِمِينَ يَدْرُسُونَ الْكُلَيْنِيُّ بِجِدٍّ.';

    const warnings = extractGecWarningsFromDiff(original, gecCorrected, {
      skipProtectedQuotes: true,
      glossaryTerms: ['الكليني'],
    });

    assert.equal(warnings.length, 1, 'Should extract only genuine non-diacritic non-glossary change');
    assert.equal(warnings[0].original, 'المسلمون');
    assert.equal(warnings[0].suggested, 'المسلمين');
    assert.equal(warnings[0].discipline, 'nahw');

    // Pure diacritization with identical consonantal skeleton must return 0 warnings
    const diacriticOnly = extractGecWarningsFromDiff(
      'ذهب الباحث إلى المسجد.',
      'ذَهَبَ الْبَاحِثُ إِلَى الْمَسْجِدِ.',
      { skipProtectedQuotes: true }
    );
    assert.equal(diacriticOnly.length, 0);

    // Glossary helper & deterministic cache key sanity
    assert.equal(isTermProtectedByGlossary('النائيني', ['الميرزا النائيني']), true);
    assert.equal(hashAiCacheKey(['a', 'b']), hashAiCacheKey(['a', 'b']));
    assert.notEqual(hashAiCacheKey(['a', 'b']), hashAiCacheKey(['a', 'c']));
  });

  it('11.4 حالة الخادم تعرض Qwen-Ar-GEC وتفضّل Gemini المجاني افتراضياً عند غياب AI_PROVIDER', () => {
    const prevProvider = process.env.AI_PROVIDER;
    const prevOllamaGec = process.env.OLLAMA_GEC_MODEL;
    const prevGeminiKey = process.env.GEMINI_API_KEY;
    try {
      delete process.env.AI_PROVIDER;
      process.env.OLLAMA_GEC_MODEL = 'qwen-ar-gec';
      process.env.GEMINI_API_KEY = 'test-free-key';

      const status = getServerAiConfigStatus('auto');
      assert.equal(status.defaultProvider, 'gemini');
      assert.ok(status.providers.ollama_gec, 'Must expose ollama_gec provider metadata');
      assert.equal(status.providers.ollama_gec.model, 'qwen-ar-gec');

      const gecExplicit = getServerAiConfigStatus('ollama_gec');
      assert.equal(gecExplicit.provider, 'ollama_gec');
    } finally {
      if (prevProvider === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = prevProvider;
      if (prevOllamaGec === undefined) delete process.env.OLLAMA_GEC_MODEL;
      else process.env.OLLAMA_GEC_MODEL = prevOllamaGec;
      if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGeminiKey;
    }
  });
});

describe('12. تصنيف الأخطاء التفصيلي، المهلات، وتوحيد قراءة الاستجابات', () => {
  it('12.1 تشخيص منفصل لأكواد 400 و401 و403 و404 و429 و502 و503 و504 مع دقة إعادة المحاولة', () => {
    const httpCases: Array<{
      input: Error;
      code: string;
      status: number;
      retryable: boolean;
    }> = [
      { input: new Error('HTTP 400 Bad Request: invalid parameter'), code: 'HTTP_400', status: 400, retryable: false },
      { input: new Error('HTTP 401 Unauthorized: API_KEY_INVALID'), code: 'HTTP_401', status: 401, retryable: false },
      { input: new Error('HTTP 403 Forbidden: PERMISSION_DENIED region blocked'), code: 'HTTP_403', status: 403, retryable: false },
      { input: new Error('HTTP 404 Not Found: model qwen-ar-gec not found'), code: 'HTTP_404', status: 404, retryable: false },
      { input: new Error('HTTP 429 Too Many Requests: RESOURCE_EXHAUSTED'), code: 'HTTP_429', status: 429, retryable: true },
      { input: new Error('HTTP 502 Bad Gateway from upstream proxy'), code: 'HTTP_502', status: 502, retryable: true },
      { input: new Error('HTTP 503 Service Unavailable: overloaded'), code: 'HTTP_503', status: 503, retryable: true },
      { input: new Error('HTTP 504 Gateway Timeout waiting for upstream'), code: 'HTTP_504', status: 504, retryable: true },
    ];

    for (const c of httpCases) {
      const classified = classifyAiProviderError(c.input, { model: 'qwen-ar-gec' });
      assert.equal(classified.code, c.code, `Expected ${c.code} for ${c.input.message}`);
      assert.equal(classified.httpStatus, c.status);
      assert.equal(classified.retryable, c.retryable);
      assert.ok(classified.title.length > 0);
      assert.ok(classified.message.length > 0);
      assert.ok(classified.hint.length > 0);
    }

    // Timeout & Network & Format errors
    const abortErr = new Error('The operation was aborted due to timeout');
    abortErr.name = 'AbortError';
    const timeoutRes = classifyAiProviderError(abortErr);
    assert.equal(timeoutRes.code, 'TIMEOUT');
    assert.equal(timeoutRes.httpStatus, 504);
    assert.equal(timeoutRes.retryable, true);

    const netRes = classifyAiProviderError(new Error('fetch failed: ECONNREFUSED 127.0.0.1:11434'));
    assert.equal(netRes.code, 'NETWORK_ERROR');
    assert.equal(netRes.httpStatus, 502);
    assert.equal(netRes.retryable, true);

    const fmtRes = classifyAiProviderError(new ModelResponseFormatError('Invalid JSON output'));
    assert.equal(fmtRes.code, 'FORMAT_ERROR');
    assert.equal(fmtRes.httpStatus, 502);
    assert.equal(fmtRes.retryable, false);

    assert.ok(CONNECTION_TEST_TIMEOUT_MS >= 5_000 && CONNECTION_TEST_TIMEOUT_MS < PROCESSING_TIMEOUT_MS);
  });

  it('12.2 إخفاء المفاتيح والرموز السرية من تفاصيل أخطاء الخادم قبل عرضها', () => {
    const leaky =
      'Request failed with Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret and key=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz12345 and sk-proj-1234567890abcdef1234567890';
    const sanitized = sanitizeErrorDetail(leaky);
    assert.ok(!sanitized.includes('AIzaSyAbCdEf'), 'Must redact Gemini API keys');
    assert.ok(!sanitized.includes('sk-proj-123456'), 'Must redact sk-* keys');
    assert.ok(!sanitized.includes('eyJhbGciOiJIUzI1NiJ9'), 'Must redact Bearer tokens');
    assert.ok(sanitized.includes('[REDACTED]'));
  });

  it('12.3 قراءة صيغ الاستجابة المتنوعة من OpenAI-compatible وOllama وتنظيف وسوم التفكير', () => {
    // 1. Standard string content with <think> block
    assert.equal(
      extractChatCompletionText({
        choices: [{ message: { content: '<think>reasoning...</think>{"ok":true}' } }],
      }),
      '{"ok":true}'
    );

    // 2. Multimodal array content parts
    assert.equal(
      extractChatCompletionText({
        choices: [
          {
            message: {
              content: [
                { type: 'text', text: 'الفقرة ' },
                { type: 'output_text', text: 'الأولى.' },
              ],
            },
          },
        ],
      }),
      'الفقرة الأولى.'
    );

    // 3. Legacy choices[0].text completion format
    assert.equal(
      extractChatCompletionText({ choices: [{ text: '  نص من choices.text  ' }] }),
      'نص من choices.text'
    );

    // 4. Streaming-like delta content
    assert.equal(
      extractChatCompletionText({ choices: [{ delta: { content: 'نص دلتا' } }] }),
      'نص دلتا'
    );

    // 5. Native Ollama /api/chat & /api/generate & Responses API output_text
    assert.equal(
      extractChatCompletionText({ message: { content: 'نص أولاما' } }),
      'نص أولاما'
    );
    assert.equal(
      extractChatCompletionText({ response: 'استجابة مباشرة' }),
      'استجابة مباشرة'
    );
    assert.equal(
      extractChatCompletionText({ output_text: 'استجابة output_text' }),
      'استجابة output_text'
    );
  });
});

describe('13. تسريع المراجعة التحريرية: الإضافة السريعة للمعجم وتصدير Track Changes', () => {
  it('13.1 استخراج اللفظ النظيف من بطاقة الخطأ لإضافته مباشرة إلى معجم الكتاب', () => {
    assert.equal(extractGlossaryTermFromEdit(' «الميرزا النائيني» '), 'الميرزا النائيني');
    assert.equal(extractGlossaryTermFromEdit('(الكليني)،'), 'الكليني');
    assert.equal(extractGlossaryTermFromEdit('«التنجّز»'), 'التنجّز');
    assert.equal(extractGlossaryTermFromEdit('أ'), '');
    assert.equal(extractGlossaryTermFromEdit('   ...   '), '');

    // Adding extracted term protects vocalized and unvocalized occurrences across the book
    const extracted = extractGlossaryTermFromEdit('«الميرزا النائيني»');
    assert.equal(isTermProtectedByGlossary('النائيني', [extracted]), true);
    assert.equal(isTermProtectedByGlossary('النَّائِينِيّ', [extracted]), true);
  });

  it('13.2 توكنة الفروق للـ Track Changes تفصل الحذف والإضافة بدقة للمفردات العربية المشكّلة', () => {
    const ops = diffArabicTokens(
      'قال النبي صلى الله عليه وآله في المدينة.',
      'قال النبي (ص) في (المدينة).'
    );
    const deleted = ops.filter((o) => o.removed).map((o) => o.value).join('');
    const inserted = ops.filter((o) => o.added).map((o) => o.value).join('');
    assert.ok(deleted.includes('صلى'), 'Deleted tokens should capture replaced Salawat phrase');
    assert.ok(inserted.includes('(ص)'), 'Inserted tokens should capture (ص)');
    assert.ok(inserted.includes('(') && inserted.includes(')'), 'Inserted tokens should capture added brackets');
  });
});

describe('Section 14: Smart Find & Replace, Consistency Audit & Multi-Chapter History', () => {
  it('14.1 البحث والاستبدال الذكي يتجاهل التشكيل ويحمي ﴿ ﴾ و« » ويمنع Regex غير الآمن', () => {
    const paragraphs = [
      makeParagraph(
        'إنّ المَسْئُولِيَّةَ الشرعية ثابتة، وقد جاء ﴿وَقِفُوهُمْ إِنَّهُمْ مَسْئُولُونَ﴾ وقال (ع): «المَسْئُولِيَّةُ عظيمة».',
        'document',
        'p-1'
      ),
      makeParagraph('كما أن المسئولية تقتضي الدقة.', 'document', 'p-2'),
    ];

    const res = findSmartMatches(paragraphs, {
      query: 'المسئولية',
      replacement: 'المسؤولية',
      ignoreDiacritics: true,
      protectQuotes: true,
      useRegex: false,
      wholeWord: true,
      scope: 'all',
    });

    assert.equal(res.error, undefined);
    assert.equal(res.matches.length, 2, 'Should find 2 matches outside protected quotes');
    assert.equal(res.protectedSkippedCount, 1, 'Should skip and count the match inside «...»');
    assert.equal(res.matches[0].matchedText, 'المَسْئُولِيَّةَ');

    const applied = applySmartMatchesToParagraphs(
      paragraphs,
      res.matches,
      'توحيد رسم المسؤولية'
    );
    assert.equal(applied.appliedCount, 2);
    assert.equal(applied.newEdits.length, 2);
    assert.ok(
      applied.updatedParagraphs[0].editedText.includes('إنّ المسؤولية الشرعية'),
      'Should replace vocalized match outside quotes'
    );
    assert.ok(
      applied.updatedParagraphs[0].editedText.includes('«المَسْئُولِيَّةُ عظيمة»'),
      'Must leave Ma\'soom speech inside « » untouched'
    );

    // Unsafe ReDoS regex must be rejected safely
    const unsafe = findSmartMatches(paragraphs, {
      query: '(a+)+$',
      replacement: 'x',
      ignoreDiacritics: false,
      protectQuotes: true,
      useRegex: true,
      wholeWord: false,
      scope: 'all',
    });
    assert.ok(Boolean(unsafe.error), 'Should return validation error for catastrophic backtracking regex');
    assert.equal(unsafe.matches.length, 0);
  });

  it('14.2 مراجعة الاتساق ترصد الازدواجيات الإملائية وتفاوت إحالات الهوامش مع استثناء الآيات', () => {
    const paragraphs = [
      makeParagraph(
        'إنّ المسؤولية الكبرى تقع على الباحث، وكذلك مسؤولية التحقيق. وجاء ﴿وَأَقِيمُوا الصَّلَاةَ﴾.',
        'document',
        'p-1'
      ),
      makeParagraph(
        'ويجب تحمل المسئولية العلمية، كما ذكرنا حول الصلاة أو الصلوة في الفقه.',
        'document',
        'p-2'
      ),
      makeParagraph('الكافي، ج١، ص٣٠.', 'footnotes', 'fn-1'),
      makeParagraph('أصول الكافي، ج١، ص٤٢.', 'footnotes', 'fn-2'),
      makeParagraph('الأمالي، ص١٢٠.', 'footnotes', 'fn-3'),
    ];

    const report = runBookConsistencyAudit(paragraphs);
    const masouliyaIssue = report.orthographicIssues.find((i) =>
      i.id.startsWith('ortho-masouliya-')
    );
    assert.ok(
      masouliyaIssue,
      'Should detect المسؤولية / المسئولية orthographic doublet'
    );
    const salatIssue = report.orthographicIssues.find((i) =>
      i.id.startsWith('ortho-salah-')
    );
    assert.ok(
      salatIssue,
      'Should detect الصلاة / الصلوة doublet outside Quran quotes'
    );
    // Ensure the Quran quote ﴿وَأَقِيمُوا الصَّلَاةَ﴾ in p-1 was NOT counted toward الصلاة occurrences
    const salatVariant = salatIssue?.variants.find((v) => v.form === 'الصلاة');
    assert.equal(
      salatVariant?.count,
      1,
      'Should ignore الصلاة inside ﴿...﴾ Quran quote and count only prose occurrence'
    );
    assert.ok(
      report.citationIssues.some((c) => c.id === 'cite-kafi'),
      'Should detect الكافي vs أصول الكافي footnote inconsistency'
    );
    assert.ok(
      report.citationIssues.some((c) => c.id === 'cite-amali'),
      'Should flag unattributed الأمالي citation in footnotes'
    );
  });

  it('14.3 دوال سجل الفصول المتعددة تحسب نسبة الإنجاز ومعرّف المستند بحتمية', () => {
    const edits: EditorialEdit[] = [
      {
        id: 'e1',
        paragraphId: 'p-1',
        original: 'أ',
        suggested: 'ب',
        category: 'spelling',
        source: 'rule_engine',
        ruleName: 'r1',
        reason: 'r',
        status: 'accepted',
      },
      {
        id: 'e2',
        paragraphId: 'p-1',
        original: 'ج',
        suggested: 'د',
        category: 'spelling',
        source: 'rule_engine',
        ruleName: 'r1',
        reason: 'r',
        status: 'rejected',
      },
      {
        id: 'e3',
        paragraphId: 'p-1',
        original: 'ه',
        suggested: 'و',
        category: 'spelling',
        source: 'rule_engine',
        ruleName: 'r1',
        reason: 'r',
        status: 'pending',
      },
      {
        id: 'e4',
        paragraphId: 'p-1',
        original: 'ز',
        suggested: 'ح',
        category: 'spelling',
        source: 'rule_engine',
        ruleName: 'r1',
        reason: 'r',
        status: 'pending',
      },
    ];
    assert.equal(computeReviewProgressPercent([]), 0);
    assert.equal(computeReviewProgressPercent(edits), 50);

    const buf1 = new Uint8Array([1, 2, 3, 4, 5]).buffer;
    const buf2 = new Uint8Array([1, 2, 9, 4, 5]).buffer;
    assert.equal(
      computeWorkspaceDocId('chapter1.docx', buf1),
      computeWorkspaceDocId('chapter1.docx', buf1)
    );
    assert.notEqual(
      computeWorkspaceDocId('chapter1.docx', buf1),
      computeWorkspaceDocId('chapter1.docx', buf2)
    );
  });
});

describe('Section 15: Track Changes Replay, Batch Consistency Unification & Glossary Portability', () => {
  it('15.1 تعديلات الاستبدال الذكي تحافظ على rawText لتوليد فروق Track Changes دقيقة وتقبل التراجع الكامل', () => {
    const initial = [
      makeParagraph('إنّ المسئولية العلمية تقتضي ذكر مائة دليل.', 'document', 'p-1'),
    ];
    const findRes = findSmartMatches(initial, {
      query: 'المسئولية',
      replacement: 'المسؤولية',
      ignoreDiacritics: true,
      protectQuotes: true,
      useRegex: false,
      wholeWord: true,
      scope: 'document',
    });
    const applied = applySmartMatchesToParagraphs(
      initial,
      findRes.matches,
      'توحيد المسؤولية'
    );
    const updatedPara = applied.updatedParagraphs[0];
    assert.equal(updatedPara.rawText, initial[0].rawText);
    assert.equal(
      updatedPara.editedText,
      'إنّ المسؤولية العلمية تقتضي ذكر مائة دليل.'
    );

    // Track Changes token diff captures exact word swap for <w:del> and <w:ins>
    const diffOps = diffArabicTokens(updatedPara.rawText, updatedPara.editedText);
    assert.ok(diffOps.some((op) => op.removed && op.value === 'المسئولية'));
    assert.ok(diffOps.some((op) => op.added && op.value === 'المسؤولية'));

    // Deterministic replay restores original text when the smart-replace edit is rejected/undone
    const replayedAccepted = recomputeParagraphTextFromEdits(
      updatedPara.rawText,
      applied.newEdits,
      DEFAULT_EDITORIAL_RULES
    );
    assert.equal(replayedAccepted, updatedPara.editedText);

    const replayedUndone = recomputeParagraphTextFromEdits(
      updatedPara.rawText,
      applied.newEdits.map((e) => ({ ...e, status: 'rejected' as const })),
      DEFAULT_EDITORIAL_RULES
    );
    assert.equal(replayedUndone, updatedPara.rawText);
  });

  it('15.2 التوحيد الشامل للازدواجيات الإملائية يوحّد جميع الصيغ الأقل وروداً مع حماية ﴿ ﴾ و« »', () => {
    const paragraphs = [
      makeParagraph(
        'إنّ المسؤولية الكبرى والمسؤولية العلمية ثابتة، وعدد الصفحات مئة ومئة. وقال: «المسئولية أمانة».',
        'document',
        'p-1'
      ),
      makeParagraph(
        'ونذكر هنا المسئولية في أكثر من مائة مسألة أخرى.',
        'document',
        'p-2'
      ),
    ];

    const audit = runBookConsistencyAudit(paragraphs);
    assert.ok(audit.orthographicIssues.length >= 2);

    const batch = buildUnifyAllConsistencyMatches(
      paragraphs,
      audit.orthographicIssues
    );
    assert.equal(batch.matches.length, 2, 'Should target only the 2 prose minority occurrences');
    assert.equal(batch.protectedSkippedCount, 1, 'Should protect the minority term inside « »');

    const applied = applySmartMatchesToParagraphs(
      paragraphs,
      batch.matches,
      'توحيد شامل'
    );
    assert.equal(applied.appliedCount, 2);
    assert.ok(applied.updatedParagraphs[0].editedText.includes('«المسئولية أمانة»'));
    assert.ok(applied.updatedParagraphs[1].editedText.includes('المسؤولية'));
    assert.ok(applied.updatedParagraphs[1].editedText.includes('مئة'));
  });

  it('15.3 استيراد وتصدير معجم الكتاب يدعم صيغ TXT و JSON ويزيل التكرارات مع تجاهل التشكيل', () => {
    const txt = [
      '# تعليق لا يُضاف',
      'الميرزا النائيني',
      'المِيرزا النَّائِينِي، الشيخ الطوسي',
      'الاستصحاب؛ الإجماع',
    ].join('\n');
    const fromTxt = parseGlossaryImportText(txt);
    assert.deepEqual(fromTxt, [
      'الميرزا النائيني',
      'الشيخ الطوسي',
      'الاستصحاب',
      'الإجماع',
    ]);

    const fromJson = parseGlossaryImportText(
      JSON.stringify({ terms: ['العلامة المجلسي', 'الكليني', 'الكليني'] })
    );
    assert.deepEqual(fromJson, ['العلامة المجلسي', 'الكليني']);

    const exported = formatGlossaryExportText(fromJson);
    assert.ok(exported.startsWith('# معجم'));
    assert.deepEqual(parseGlossaryImportText(exported), fromJson);
  });

  it('15.4 إلصاق واو العطف يعمل على الواو المشكّلة (وَ ) وداخل الآيات ﴿ ﴾ دون المساس بكلمات مثل «هُوَ اللَّهُ»', () => {
    const quranRes = runRules(
      'قال تعالى: ﴿وَ لَا تَقْرَبُوا وَ أَقِيمُوا الصَّلَاةَ وَ آتُوا الزَّكَاةَ﴾ و ﴿قُلْ هُوَ اللَّهُ أَحَدٌ﴾.'
    );
    assert.equal(
      quranRes.text,
      'قال تعالى: ﴿وَلَا تَقْرَبُوا وَأَقِيمُوا الصَّلَاةَ وَآتُوا الزَّكَاةَ﴾ و ﴿قُلْ هُوَ اللَّهُ أَحَدٌ﴾.'
    );

    // Uthmani alef wasla + Hadith guillemets + prose vocalized waw
    const mixedRes = runRules(
      '﴿وَ ٱلَّذِينَ آمَنُوا وَ عَمِلُوا﴾ وقال (ع): «وَ قَالَ الحق» و العلم.'
    );
    assert.equal(
      mixedRes.text,
      '﴿وَٱلَّذِينَ آمَنُوا وَعَمِلُوا﴾ وقال (ع): «وَقَالَ الحق» والعلم.'
    );
  });

  it('15.5 الآيات القرآنية المتداخلة داخل روايات «...» لا تتسرّب كرموز Q0/Q1 في المتن أو الهوامش وتُعالج تلقائياً عند الاستعادة', () => {
    const docText =
      'عن الإمام الصادق عليه السلام قال: «في قوله تعالى: ﴿كَالْمُهْلِ﴾ وقوله: ﴿يَشْوِي الْوُجُوهَ﴾ فإذا وصل إلى بطونهم صهر ما في بطونهم»';
    const docRes = runRules(docText, 'document');
    assert.ok(docRes.text.includes('﴿كَالْمُهْلِ﴾'));
    assert.ok(docRes.text.includes('﴿يَشْوِي الْوُجُوهَ﴾'));
    assert.ok(!/[\uE000\uE001]|Q0|Q1|H\d/.test(docRes.text));
    for (const e of docRes.edits) {
      assert.ok(!/[\uE000\uE001]|Q0|Q1/.test(e.original));
      assert.ok(!/[\uE000\uE001]|Q0|Q1/.test(e.suggested));
    }

    // Footnote where ﴿...﴾ sits right around the 24-char tail sample of rule-fn-end-period
    const fnText =
      'انظر «قوله: ﴿كَالْمُهْلِ﴾ وقوله: ﴿يَشْوِي الْوُجُوهَ﴾ فإذا وصل إلى بطونهم»';
    const fnRes = runRules(fnText, 'footnotes');
    assert.ok(fnRes.text.includes('﴿كَالْمُهْلِ﴾'));
    assert.ok(fnRes.text.includes('﴿يَشْوِي الْوُجُوهَ﴾'));
    assert.ok(fnRes.text.endsWith('».'));
    assert.ok(!/[\uE000\uE001]|Q0|Q1|H\d/.test(fnRes.text));
    for (const e of fnRes.edits) {
      assert.ok(!/[\uE000\uE001]|Q0|Q1/.test(e.original));
      assert.ok(!/[\uE000\uE001]|Q0|Q1/.test(e.suggested));
    }

    // Self-healing older saved sessions that had leaked \uE000Q1\uE001
    const corruptedPara = {
      ...makeParagraph(docText, 'document', 'p-heal'),
      editedText:
        'عن الإمام الصادق (ع) قال: «في قوله تعالى: \uE000Q0\uE001 وقوله: \uE000Q1\uE001 فإذا وصل إلى بطونهم صهر ما في بطونهم»',
    };
    const healed = repairLeakedPlaceholderParagraphs(
      [corruptedPara],
      docRes.edits,
      DEFAULT_EDITORIAL_RULES
    );
    assert.ok(healed[0].editedText.includes('﴿يَشْوِي الْوُجُوهَ﴾'));
    assert.ok(!/[\uE000\uE001]|Q0|Q1/.test(healed[0].editedText));
  });

  it('15.6 حذف الحركة عن ألف الوصل (اَلْحِكْمَةِ ← الْحِكْمَةِ) في المتن وداخل الآيات ﴿ ﴾ دون المساس بهمزة القطع', () => {
    const res = runRules(
      'قال تعالى: ﴿يُؤْتِي اَلْحِكْمَةِ وَبِاَلْحِكْمَةِ وَاَلشَّمْسِ وَاَللَّهِ اِهْدِنَا اُدْخُلُوا اِسْتَغْفِرُوا اِتَّقُوا﴾، وفي المتن: اِسْمِ اِبْنِ مالك.'
    );
    assert.equal(
      res.text,
      'قال تعالى: ﴿يُؤْتِي الْحِكْمَةِ وَبِالْحِكْمَةِ وَالشَّمْسِ وَاللَّهِ اهْدِنَا ادْخُلُوا اسْتَغْفِرُوا اتَّقُوا﴾، وفي المتن: اسْمِ ابْنِ مالك.'
    );

    // Must NOT touch Hamzat Qat' words or short particles like اِنَّ / اِلَى / اِسْلَام / اَكْبَرُ
    const safeRes = runRules('اِنَّ اِلَى اِسْلَام اَكْبَرُ أَنْزَلَ أَلَمْ');
    assert.equal(safeRes.text, 'اِنَّ اِلَى اِسْلَام اَكْبَرُ أَنْزَلَ أَلَمْ');
  });

  it('15.7 وصل همزة الاستفهام بالكلمة التالية (أَ فَلَا ← أَفَلَا، أ لیس ← أليس) في المتن والآيات ﴿ ﴾ دون المساس بالتصنيفات', () => {
    const res = runRules(
      'قال تعالى: ﴿أَ فَلَا يَتَدَبَّرُونَ الْقُرْآنَ﴾ و﴿أَ لَيْسَ اللَّهُ بِأَحْكَمِ الْحَاكِمِينَ﴾، وسأل: أ لیس الحق واضحاً؟'
    );
    assert.equal(
      res.text,
      'قال تعالى: ﴿أَفَلَا يَتَدَبَّرُونَ الْقُرْآنَ﴾ و﴿أَلَيْسَ اللَّهُ بِأَحْكَمِ الْحَاكِمِينَ﴾، وسأل: أليس الحق واضحاً؟'
    );

    // Metalinguistic labels & list markers must remain untouched
    const labelRes = runRules('حرف أ هو أول الحروف، وقسم أ يحتوي على المراجع.');
    assert.equal(labelRes.text, 'حرف أ هو أول الحروف، وقسم أ يحتوي على المراجع.');
  });

  it('15.8 التحقق ذو الخطوتين بقاعدة المصحف المحلية (quran-simple-min): كشف الآيات غير المحصورة ومطابقة النص والتشكيل حرفياً', () => {
    // Step 1: Detect unmarked Quranic verses in plain prose (cued & uncued) without false positives
    const cuedUnmarked = detectUnmarkedQuranQuotes(
      'قال تعالى: إنا أعطيناك الكوثر. ثم ذكر المؤلف شرحاً تاريخياً عادياً.'
    );
    assert.equal(cuedUnmarked.length, 1);
    assert.equal(cuedUnmarked[0].status, 'unmarked');
    assert.equal(cuedUnmarked[0].spanText, 'إنا أعطيناك الكوثر');
    assert.equal(cuedUnmarked[0].suggestedSpan, '﴿إِنّا أَعطَيناكَ الكَوثَرَ﴾');
    assert.equal(cuedUnmarked[0].canonicalReference, 'سورة الكوثر، الآية ١.');

    const uncuedMulti = detectUnmarkedQuranQuotes(
      'ورد في النص إياك نعبد وإياك نستعين اهدنا الصراط المستقيم في باب الدعاء.'
    );
    assert.equal(uncuedMulti.length, 1);
    assert.equal(uncuedMulti[0].surahNumber, 1);
    assert.equal(uncuedMulti[0].ayahStart, 5);
    assert.equal(uncuedMulti[0].ayahEnd, 6);
    assert.equal(
      uncuedMulti[0].suggestedSpan,
      '﴿إِيّاكَ نَعبُدُ وَإِيّاكَ نَستَعينُ (*) اهدِنَا الصِّراطَ المُستَقيمَ﴾'
    );

    // Opening Basmala / ordinary scholarly prose should not trigger false unmarked detections
    const ordinaryProse = detectUnmarkedQuranQuotes(
      'بسم الله الرحمن الرحيم. الحمد لله رب العالمين والصلاة والسلام على نبينا محمد.'
    );
    assert.equal(ordinaryProse.length, 0);

    // Step 2: Strict matching against the attached local database (textMatchesDatabase)
    const exactDb = verifyQuranQuote('﴿الحَمدُ لِلَّهِ رَبِّ العالَمينَ﴾');
    assert.equal(exactDb.status, 'exact');
    assert.equal(exactDb.textMatchesDatabase, true);
    assert.equal(exactDb.suggestedSpan, undefined);

    const diffDiacritics = verifyQuranQuote('﴿ الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ ﴾');
    assert.equal(diffDiacritics.status, 'exact');
    assert.equal(diffDiacritics.textMatchesDatabase, false);
    assert.equal(
      diffDiacritics.suggestedSpan,
      '﴿الحَمدُ لِلَّهِ رَبِّ العالَمينَ﴾'
    );

    // Batch scan combines both steps accurately
    const batch = verifyParagraphsQuranSpans([
      {
        id: 'p-detect',
        text: 'قال تعالى: قل هو الله أحد.',
      },
      {
        id: 'p-verify',
        text: 'وفي الآية ﴿الحَمدُ لِلَّهِ رَبِّ العالَمينَ﴾.',
      },
    ]);
    assert.equal(batch.summary.unmarkedCount, 1);
    assert.equal(batch.summary.exactCount, 1);
    assert.equal(batch.summary.dbDiffCount, 0);

    // Deterministic replay of tanzil-detect-* edit wraps the unmarked verse cleanly
    const detectEdit: EditorialEdit = {
      id: 'tanzil-detect-p-detect-1',
      paragraphId: 'p-detect',
      original: 'قل هو الله أحد',
      suggested: '﴿قُل هُوَ اللَّهُ أَحَدٌ﴾',
      category: 'quran',
      source: 'rule_engine',
      ruleName: 'كشف آية غير محصورة بأقواس ﴿ ﴾ (المصحف المحلي)',
      reason: 'تمّ اكتشاف آية قرآنية',
      status: 'accepted',
    };
    const replayed = recomputeParagraphTextFromEdits(
      'قال تعالى: قل هو الله أحد.',
      [detectEdit],
      DEFAULT_EDITORIAL_RULES,
      'document'
    );
    assert.equal(replayed, 'قال تعالى: ﴿قُل هُوَ اللَّهُ أَحَدٌ﴾.');
  });

  it('15.9 محرّك البحث في الأحاديث: استيراد JSON/TXT، البحث بتجاهل التشكيل، تمييز النتائج، وتوليد الهامش المعتمد', () => {
    const jsonRaw = JSON.stringify({
      bookTitle: 'الكافي',
      author: 'الشيخ الكليني',
      hadiths: [
        {
          id: 'kafi-1',
          volume: '1',
          page: '30',
          hadithNumber: '1',
          chapter: 'باب فرض العلم',
          narrator: 'رسول الله (ص)',
          text: 'طَلَبُ الْعِلْمِ فَرِيضَةٌ عَلَى كُلِّ مُسْلِمٍ، أَلَا إِنَّ اللَّهَ يُحِبُّ بُغَاةَ الْعِلْمِ.',
        },
      ],
    });
    const txtRaw =
      'نهج البلاغة|4|15|67|الإمام علي (ع)|الحكم القصار|العِلمُ خَيرٌ مِنَ المالِ، العِلمُ يَحرُسُكَ وَأَنتَ تَحرُسُ المالَ.';

    const parsedJson = parseImportedHadithDatabase(jsonRaw, 'kafi.json');
    const parsedTxt = parseImportedHadithDatabase(txtRaw, 'nahj.txt');
    assert.equal(parsedJson.records.length, 1);
    assert.equal(parsedTxt.records.length, 1);

    const index = buildHadithSearchIndex([
      ...parsedJson.records,
      ...parsedTxt.records,
    ]);

    // Diacritic-insensitive search across both imported books
    const allScience = searchHadithIndex(index, {
      query: 'العلم',
      mode: 'all_words',
      bookId: 'all',
      ignoreDiacritics: true,
    });
    assert.equal(allScience.totalMatches, 2);

    // Exact phrase search without diacritics matches vocalized matn
    const exactHit = searchHadithIndex(index, {
      query: 'طلب العلم فريضة',
      mode: 'exact_phrase',
      bookId: 'all',
      ignoreDiacritics: true,
    });
    assert.equal(exactHit.totalMatches, 1);
    assert.equal(exactHit.hits[0].record.bookTitle, 'الكافي');

    // Highlight segments map cleanly back to vocalized characters
    const segments = buildHadithHighlightSegments(
      parsedJson.records[0].text,
      'طلب العلم',
      'exact_phrase',
      true
    );
    assert.ok(segments.some((s) => s.highlighted && s.text.includes('طَلَبُ')));

    // Stylebook citation formatting
    assert.equal(
      formatHadithStylebookCitation(parsedJson.records[0]),
      'الكافي، ج١، ص٣٠، ح١.'
    );
  });

  it('15.10 معجم الكلمات الثابتة: همزة القطع، التنوين، الشدّة الداخلية فقط، ألقاب الأئمة الاثني عشر، صيغ «ال» والسوابق، وحماية الملتبسات', () => {
    // 1. Internal-only shaddah (no solar shaddah after ال) + الامة -> الأمة without shaddah
    const shaddahRes = runRules(
      'النبي والرزاق واللذة والروحية ولذة وروحية والامة وامة وقديس والقديس ومرة والمرة وحجة والحجة والعبودية وعبودية والالهية والهية واهمية والاهمية وسيد والسيد ومجرد والمجرد وللذة.'
    );
    assert.equal(
      shaddahRes.text,
      'النبيّ والرزّاق واللذّة والروحيّة ولذّة وروحيّة والأمة وأمة وقدّيس والقدّيس ومرّة والمرّة وحجّة والحجّة والعبوديّة وعبوديّة والإلهيّة وإلهيّة وأهمّية والأهمّية وسيّد والسيّد ومجرّد والمجرّد وللذّة.'
    );

    // 2. All three forms of أيضاً + Persian ی + other user-added Tanween words
    const tanweenRes = runRules(
      'ايضا وأيضا وايضاً وأیضا شيئا فشيئا مختصرا نموذجا شروطا احدا حملا ثقيلا احيانا.'
    );
    assert.equal(
      tanweenRes.text,
      'أيضاً وأيضاً وأيضاً وأيضاً شيئاً فشيئاً مختصراً نموذجاً شروطاً أحداً حملاً ثقيلاً أحياناً.'
    );

    // 3. User-added Hamzat Qat'/Madda + ال/bare/proclitics
    const hamzaRes = runRules(
      'الان والانسان وانسان وللانسان واصل والاصول والاعمال والاماكن واماكن وانفسهم ولاصبح فاصبح وايمانه فالايمان والايمان وابليس واصحاب واهم واذا اراد واردنا والاخلاق والاخلاقي والاخلاقية وبالاضافة والاصوات والاول واحدا واحدكم وبالحاح واهل واعضاء وامطار واشجار واخرى والاخرة والانواع والانوار وانوار وباعدائنا ولانهم وبانه وبانهم.'
    );
    assert.equal(
      hamzaRes.text,
      'الآن والإنسان وإنسان وللإنسان وأصل والأصول والأعمال والأماكن وأماكن وأنفسهم ولأصبح فأصبح وإيمانه فالإيمان والإيمان وإبليس وأصحاب وأهم وإذا أراد وأردنا والأخلاق والأخلاقي والأخلاقية وبالإضافة والأصوات والأول وأحداً وأحدكم وبإلحاح وأهل وأعضاء وأمطار وأشجار وأخرى والآخرة والأنواع والأنوار وأنوار وبأعدائنا ولأنّهم وبأنّه وبأنّهم.'
    );

    // 4. Contextual Imam titles before Twelve Imams + الإمام عليّ + أمير المؤمنين while protecting إلى الأمام
    const imamRes = runRules(
      'روى الامام علي عليه السلام والامام الصادق والامام الرضا والامام الحجة وللامام المهدي واميرالمؤمنين علي، بينما سار الجيش إلى الامام في المعركة.'
    );
    assert.equal(
      imamRes.text,
      'روى الإمام عليّ (ع) والإمام الصادق والإمام الرضا والإمام الحجّة وللإمام المهدي وأمير المؤمنين عليّ، بينما سار الجيش إلى الامام في المعركة.'
    );

    // 5. Removed ambiguous words & contextual safety guards stay completely untouched
    const safeRes = runRules(
      'احياء واعراب والعامة وانما وفانما ووانما وكل فرد في المجتمع ولكن فرد عليه قائلا، وبان الحق وبأن يفعل، ومن والى اهل البيت، وكتاب الايمان والنذور، واعمال القاعدة الفقهية، وفي الآية: ﴿النبي ايضا الانسان﴾ وفي الحديث: «النبي ايضا الانسان».'
    );
    assert.equal(
      safeRes.text,
      'احياء واعراب والعامة وانما وفانما ووانما وكل فرد في المجتمع ولكن فردّ عليه قائلا، وبان الحق وبأن يفعل، ومن والى أهل البيت، وكتاب الايمان والنذور، واعمال القاعدة الفقهية، وفي الآية: ﴿النبي ايضا الانسان﴾ وفي الحديث: «النبي ايضا الانسان».'
    );

    // 6. Individual lexicon edit accept/reject replay works surgically within the same paragraph
    const rawPair = 'قال الان عن الانسان.';
    const { edits: pairEdits } = runRules(rawPair);
    const acceptOnlyNow = pairEdits.map((e) =>
      e.original === 'الان' ? { ...e, status: 'accepted' as const } : { ...e, status: 'rejected' as const }
    );
    assert.equal(
      recomputeParagraphTextFromEdits(rawPair, acceptOnlyNow, DEFAULT_EDITORIAL_RULES, 'document'),
      'قال الآن عن الانسان.'
    );
  });

  it('15.11 المصحف المحلي (أوفلاين): مطابقة الاقتباسات الجزئية (كلمة/كلمتين)، الرسم العثماني، الحذف (...)، البسملة، وتداخل الآيات دون إنذارات خاطئة', async () => {
    // 1. User's exact 2-word excerpt with trailing RLM (\u200F) must match 18:29 (not not_found!)
    const twoWordDiff = verifyQuranQuote('﴿يَشْوِي الْوُجُوهَ\u200F﴾');
    assert.equal(twoWordDiff.status, 'partial_exact');
    assert.equal(twoWordDiff.surahNumber, 18);
    assert.equal(twoWordDiff.ayahStart, 29);
    assert.equal(twoWordDiff.textMatchesDatabase, false);
    assert.equal(twoWordDiff.suggestedSpan, '﴿يَشوِي الوُجوهَ﴾');

    // 2. Same 2-word excerpt aligned with local DB returns green verified (textMatchesDatabase === true)
    const twoWordExact = verifyQuranQuote('﴿يَشوِي الوُجوهَ﴾');
    assert.equal(twoWordExact.status, 'partial_exact');
    assert.equal(twoWordExact.surahNumber, 18);
    assert.equal(twoWordExact.ayahStart, 29);
    assert.equal(twoWordExact.textMatchesDatabase, true);
    assert.equal(twoWordExact.suggestedSpan, undefined);

    // 3. Single-word Quranic excerpt matches local DB cleanly (both exact and diacritic-sync)
    const oneWordExact = verifyQuranQuote('﴿كَالمُهلِ﴾');
    assert.equal(oneWordExact.status, 'partial_exact');
    assert.equal(oneWordExact.textMatchesDatabase, true);

    const oneWordDiff = verifyQuranQuote('﴿كَالْمُهْلِ﴾');
    assert.equal(oneWordDiff.status, 'partial_exact');
    assert.equal(oneWordDiff.textMatchesDatabase, false);
    assert.equal(oneWordDiff.suggestedSpan, '﴿كَالمُهلِ﴾');

    // 4. Uthmani script (joined يَٰٓأَيُّهَا, dagger alef ٱلسَّمَٰوَٰتِ, الصَّلَوٰةَ, open-taa بَقِيَّةُ vs بَقِيَّتُ, داود vs داوود)
    const uthmaniFull = verifyQuranQuote(
      '﴿يَٰٓأَيُّهَا ٱلنَّاسُ ٱعْبُدُوا۟ رَبَّكُمُ ٱلَّذِى خَلَقَكُمْ وَٱلَّذِينَ مِن قَبْلِكُمْ لَعَلَّكُمْ تَتَّقُونَ﴾'
    );
    assert.equal(uthmaniFull.status, 'exact');
    assert.equal(uthmaniFull.surahNumber, 2);
    assert.equal(uthmaniFull.ayahStart, 21);
    assert.equal(uthmaniFull.textMatchesDatabase, false);

    const uthmaniSalat = verifyQuranQuote(
      '﴿وَأَقِيمُوا الصَّلَوٰةَ وَآتُوا الزَّكَوٰةَ﴾'
    );
    assert.equal(uthmaniSalat.status, 'partial_exact');
    assert.equal(uthmaniSalat.suggestedSpan, '﴿وَأَقيمُوا الصَّلاةَ وَآتُوا الزَّكاةَ﴾');

    const uthmaniSamawat = verifyQuranQuote(
      '﴿ٱلسَّمَٰوَٰتِ وَٱلْأَرْضِ﴾'
    );
    assert.equal(uthmaniSamawat.status, 'partial_exact');

    const openTaaEquiv = verifyQuranQuote(
      '﴿بَقِيَّةُ اللَّهِ خَيْرٌ لَكُمْ﴾'
    );
    assert.equal(openTaaEquiv.status, 'partial_exact');
    assert.equal(openTaaEquiv.surahNumber, 11);
    assert.equal(openTaaEquiv.ayahStart, 86);

    const dawudEquiv = verifyQuranQuote('﴿وقتل داود جالوت﴾');
    assert.equal(dawudEquiv.status, 'partial_exact');
    assert.equal(dawudEquiv.surahNumber, 2);
    assert.equal(dawudEquiv.ayahStart, 251);

    // 5. Ellipsis inside ﴿ ﴾ matches exact parts of the same verse
    const ellipsisRes = verifyQuranQuote(
      '﴿إِنّا أَعتَدنا لِلظّالِمينَ نارًا ... كَالمُهلِ يَشوِي الوُجوهَ﴾'
    );
    assert.equal(ellipsisRes.status, 'partial_exact');
    assert.equal(ellipsisRes.surahNumber, 18);
    assert.equal(ellipsisRes.ayahStart, 29);
    assert.equal(ellipsisRes.textMatchesDatabase, true);

    // 6. Leading Basmala inside ﴿ ﴾ before ayah 1 of surah 112
    const basmalaRes = verifyQuranQuote(
      '﴿بِسمِ اللَّهِ الرَّحمٰنِ الرَّحيمِ قُل هُوَ اللَّهُ أَحَدٌ﴾'
    );
    assert.equal(basmalaRes.status, 'exact');
    assert.equal(basmalaRes.surahNumber, 112);
    assert.equal(basmalaRes.ayahStart, 1);
    assert.equal(basmalaRes.textMatchesDatabase, true);

    // 7. Cross-ayah partial quote spanning end of ayah 5 + start of ayah 6 in Al-Fatiha
    const crossAyah = verifyQuranQuote(
      '﴿نَستَعينُ (*) اهدِنَا الصِّراطَ﴾'
    );
    assert.equal(crossAyah.status, 'partial_exact');
    assert.equal(crossAyah.surahNumber, 1);
    assert.equal(crossAyah.ayahStart, 5);
    assert.equal(crossAyah.ayahEnd, 6);
    assert.equal(crossAyah.textMatchesDatabase, true);

    // 8. Genuine non-Quranic prose inside ﴿ ﴾ still flags not_found
    const nonQuran = verifyQuranQuote(
      '﴿وهذا كلام من تأليف الكاتب لا أصل له في المصحف﴾'
    );
    assert.equal(nonQuran.status, 'not_found');
  });

  it('15.12 نظام كاشف الآيات (آیه‌یاب): رصد الآيات داخل الأقواس العادية () والاقتباسات والنثر غير المشكّل مع حماية الهوامش والعبارات العادية', () => {
    // 1. Unvocalized verse inside ordinary parentheses ( ) without cue
    const parenFull = detectUnmarkedQuranQuotes(
      'وقد أشار المفسّر إلى (قل هو الله أحد) في شرحه.'
    );
    assert.equal(parenFull.length, 1);
    assert.equal(parenFull[0].spanText, '(قل هو الله أحد)');
    assert.equal(parenFull[0].suggestedSpan, '﴿قُل هُوَ اللَّهُ أَحَدٌ﴾');
    assert.equal(parenFull[0].surahNumber, 112);

    // Accepting the edit replaces the entire (...) cleanly without leaving stray parentheses
    const parenReplay = recomputeParagraphTextFromEdits(
      'وقد أشار المفسّر إلى (قل هو الله أحد) في شرحه.',
      [
        {
          id: 'tanzil-detect-p1-1',
          paragraphId: 'p1',
          original: '(قل هو الله أحد)',
          suggested: '﴿قُل هُوَ اللَّهُ أَحَدٌ﴾',
          category: 'quran',
          source: 'rule_engine',
          ruleName: 'كشف آية غير محصورة بأقواس ﴿ ﴾ (المصحف المحلي)',
          reason: 'آية مكتشفة داخل قوسين',
          status: 'accepted',
        },
      ],
      DEFAULT_EDITORIAL_RULES,
      'document'
    );
    assert.equal(
      parenReplay,
      'وقد أشار المفسّر إلى ﴿قُل هُوَ اللَّهُ أَحَدٌ﴾ في شرحه.'
    );

    // 2. Short 2-word cued excerpt inside parentheses & quotes
    const cuedParen = detectUnmarkedQuranQuotes(
      'كما جاء في قوله: (يشوي الوجوه) وقوله تعالى "اهدنا الصراط المستقيم".'
    );
    assert.equal(cuedParen.length, 2);
    assert.equal(cuedParen[0].spanText, '(يشوي الوجوه)');
    assert.equal(cuedParen[0].suggestedSpan, '﴿يَشوِي الوُجوهَ﴾');
    assert.equal(cuedParen[1].spanText, '"اهدنا الصراط المستقيم"');
    assert.equal(cuedParen[1].suggestedSpan, '﴿اهدِنَا الصِّراطَ المُستَقيمَ﴾');

    // 3. Bare unvocalized 3-word full ayah in plain prose without cue or parentheses
    const bareUncued = detectUnmarkedQuranQuotes(
      'تأمّل في معنى قد أفلح المؤمنون في حياة الإنسان.'
    );
    assert.equal(bareUncued.length, 1);
    assert.equal(bareUncued[0].spanText, 'قد أفلح المؤمنون');
    assert.equal(bareUncued[0].suggestedSpan, '﴿قَد أَفلَحَ المُؤمِنونَ﴾');
    assert.equal(bareUncued[0].surahNumber, 23);

    // 4. Bare cued 2-word full ayah
    const cuedTwoWord = detectUnmarkedQuranQuotes('قال تعالى: ثم نظر.');
    assert.equal(cuedTwoWord.length, 1);
    assert.equal(cuedTwoWord[0].spanText, 'ثم نظر');
    assert.equal(cuedTwoWord[0].surahNumber, 74);

    // 5. Ordinary parentheses (salawat, citations, formulas) are NEVER falsely detected
    const nonQuranParens = detectUnmarkedQuranQuotes(
      'روى الإمام الصادق (ع) عن رسول الله (ص) في كتاب الكافي (ج١، ص٣٠) أنه جاهد في سبيل الله وإن شاء الله يغفر له.'
    );
    assert.equal(nonQuranParens.length, 0);
  });

  it('15.13 كشف وتحقيق الآيات غير المصحّحة (أَ فَلَا تَعْقِلُونَ، وَ إِنَّا لَهُ لَحَافِظُونَ) بجميع الصور (مجردة، بأقواس، مشكّلة، غير مشكّلة، وبعد القواعد)', () => {
    // 1. Bare standalone unfixed verses with separated أَ / وَ
    const bareAfala = detectUnmarkedQuranQuotes('أَ فَلَا تَعْقِلُونَ');
    assert.equal(bareAfala.length, 1);
    assert.equal(bareAfala[0].spanText, 'أَ فَلَا تَعْقِلُونَ');
    assert.equal(bareAfala[0].suggestedSpan, '﴿أَفَلا تَعقِلونَ﴾');

    const bareWaInna = detectUnmarkedQuranQuotes('وَ إِنَّا لَهُ لَحَافِظُونَ');
    assert.equal(bareWaInna.length, 1);
    assert.equal(bareWaInna[0].spanText, 'وَ إِنَّا لَهُ لَحَافِظُونَ');
    assert.equal(bareWaInna[0].suggestedSpan, '﴿وَإِنّا لَهُ لَحافِظونَ﴾');
    assert.ok(bareWaInna[0].surahNumber === 12 || bareWaInna[0].surahNumber === 15);

    // 2. Unvocalized prose forms without cue
    const bareUnvocalized = detectUnmarkedQuranQuotes(
      'وقد ورد في النص أفلا تعقلون ثم قال وإنا له لحافظون في ختام البحث.'
    );
    assert.equal(bareUnvocalized.length, 2);
    assert.equal(bareUnvocalized[0].suggestedSpan, '﴿أَفَلا تَعقِلونَ﴾');
    assert.equal(bareUnvocalized[1].suggestedSpan, '﴿وَإِنّا لَهُ لَحافِظونَ﴾');

    // 3. Parenthesized unfixed verses (without cue)
    const parenthesized = detectUnmarkedQuranQuotes(
      'انظر (أَ فَلَا تَعْقِلُونَ) وكذلك (وَ إِنَّا لَهُ لَحَافِظُونَ).'
    );
    assert.equal(parenthesized.length, 2);
    assert.equal(parenthesized[0].spanText, '(أَ فَلَا تَعْقِلُونَ)');
    assert.equal(parenthesized[0].suggestedSpan, '﴿أَفَلا تَعقِلونَ﴾');
    assert.equal(parenthesized[1].spanText, '(وَ إِنَّا لَهُ لَحَافِظُونَ)');
    assert.equal(parenthesized[1].suggestedSpan, '﴿وَإِنّا لَهُ لَحافِظونَ﴾');

    // 4. Bracketed unfixed verses verified against local DB (status partial_exact, textMatchesDatabase === false)
    const bracketedAfala = verifyQuranQuote('﴿أَ فَلَا تَعْقِلُونَ﴾');
    assert.equal(bracketedAfala.status, 'partial_exact');
    assert.equal(bracketedAfala.textMatchesDatabase, false);
    assert.equal(bracketedAfala.suggestedSpan, '﴿أَفَلا تَعقِلونَ﴾');

    const bracketedWaInna = verifyQuranQuote('﴿وَ إِنَّا لَهُ لَحَافِظُونَ﴾');
    assert.equal(bracketedWaInna.status, 'partial_exact');
    assert.ok(bracketedWaInna.surahNumber === 12 || bracketedWaInna.surahNumber === 15);
    assert.equal(bracketedWaInna.textMatchesDatabase, false);
    assert.equal(bracketedWaInna.suggestedSpan, '﴿وَإِنّا لَهُ لَحافِظونَ﴾');

    // 5. Full Stage-1 rule pipeline + Stage-1.5 local Quran detection + deterministic replay
    const rawLine = 'قال تعالى: أَ فَلَا تَعْقِلُونَ، وقال: وَ إِنَّا لَهُ لَحَافِظُونَ.';
    const rulePass = runRules(rawLine);
    const detectedAfterRules = detectUnmarkedQuranQuotes(rulePass.text);
    assert.equal(detectedAfterRules.length, 2);
    const tanzilEdits: EditorialEdit[] = detectedAfterRules.map((d, i) => ({
      id: `tanzil-detect-p-${i + 1}`,
      paragraphId: 'p',
      original: d.spanText,
      suggested: d.suggestedSpan!,
      category: 'quran',
      source: 'rule_engine',
      ruleName: 'كشف آية غير محصورة بأقواس ﴿ ﴾ (المصحف المحلي)',
      reason: 'كشف آية',
      reference: d.canonicalReference,
      status: 'accepted',
    }));
    const finalText = recomputeParagraphTextFromEdits(
      rawLine,
      [...rulePass.edits, ...tanzilEdits],
      DEFAULT_EDITORIAL_RULES,
      'document'
    );
    assert.equal(
      finalText,
      'قال تعالى: ﴿أَفَلا تَعقِلونَ﴾، وقال: ﴿وَإِنّا لَهُ لَحافِظونَ﴾.'
    );

    // 6. Short 2-word Hadith fragment inside guillemets «...» must NOT be falsely flagged
    const hadithSafe = detectUnmarkedQuranQuotes(
      'روى الإمام الصادق (ع): «إِنَّ اللَّهَ يُحِبُّ الْمُحْسِنِينَ فِي كُلِّ حَالٍ».'
    );
    assert.equal(hadithSafe.length, 0);
  });

  it('15.14 منع الإنذارات الكاذبة لكاشف الآيات على العبارات النثرية الشائعة والشهادتين (في هذه الحياة، أشهد أن لا إله إلا الله)', () => {
    const nonQuranSentences = [
      'يُبتلى به المرء في هذه الحياة',
      'يُبتلى به المرء في هذه الحياة الدنيا',
      'يُبتلى به المرء في هَذِهِ الْحَيَاةِ',
      'يُبتلى به المرء في {هذه الحیاة}',
      'أشهد أن لا إله إلا الله',
      'أشهد أن لا إله إلا الله وحده لا شريك له وأن محمداً عبده ورسوله',
      'أشهد { أن لا إله إلا الله}',
      'لا حول ولا قوة إلا بالله العلي العظيم، والله أعلم بالصواب.',
      'وقد ذكر العلماء في ذلك اليوم أن الحق ظاهر من قبل ذلك ومن بعد ذلك.',
    ];

    for (const sentence of nonQuranSentences) {
      const hits = detectUnmarkedQuranQuotes(sentence);
      assert.equal(
        hits.length,
        0,
        `Expected zero Quran detections for ordinary prose: "${sentence}", got ${JSON.stringify(hits.map((h) => h.spanText))}`
      );
    }
  });
});

describe('Section 16: Regression Fixes (Lexicon, Compliance Audit, Tashkeel, Hadith Index, Reports & Host Security)', () => {
  it('16.1 منع تحريف «واله / لاله / فاله / وباله» في معجم همزة القطع مع تصحيح «الإله» و«لا إله»', () => {
    const safeSample = 'صلى الله على محمد واله الطاهرين ولاله وصحبه وفاله وباله.';
    const safeRes = applyFixedHamzaLexicon(safeSample);
    assert.ok(!safeRes.nextText.includes('وإله'), 'Must never turn واله into وإله');
    assert.ok(!safeRes.nextText.includes('لإله'), 'Must never turn لاله into لإله');
    assert.ok(!safeRes.nextText.includes('فإله'), 'Must never turn فاله into فإله');
    assert.ok(!safeRes.nextText.includes('وبإله'), 'Must never turn وباله into وبإله');
    assert.equal(safeRes.nextText, safeSample);

    const fixSample = 'أشهد أن لا اله إلا الله، وهو الاله الحق والاله الواحد وللاله الحمد.';
    const fixRes = applyFixedHamzaLexicon(fixSample);
    assert.ok(fixRes.nextText.includes('لا إله'), 'Should fix لا اله -> لا إله');
    assert.ok(fixRes.nextText.includes('الإله الحق'), 'Should fix الاله -> الإله');
    assert.ok(fixRes.nextText.includes('والإله الواحد'), 'Should fix والاله -> والإله');
    assert.ok(fixRes.nextText.includes('وللإله الحمد'), 'Should fix وللاله -> وللإله');
  });

  it('16.2 قبول كاشف الآيات يعمل حتى لو رفض المستخدم قاعدة وصل الواو أو همزة الاستفهام في المرحلة الأولى', () => {
    const rawLine = 'قال تعالى: أَ فَلَا تَعْقِلُونَ، وقال: وَ إِنَّا لَهُ لَحَافِظُونَ.';
    const rulePass = runRules(rawLine);
    const detectedAfterRules = detectUnmarkedQuranQuotes(rulePass.text);
    assert.equal(detectedAfterRules.length, 2);

    // Reject all Stage-1 spacing rules, accept Tanzil detections
    const rejectedRuleEdits = rulePass.edits.map((e) => ({
      ...e,
      status: 'rejected' as const,
    }));
    const acceptedTanzilEdits: EditorialEdit[] = detectedAfterRules.map((d, i) => ({
      id: `tanzil-detect-conflict-${i + 1}`,
      paragraphId: 'p',
      original: d.spanText,
      suggested: d.suggestedSpan!,
      category: 'quran',
      source: 'rule_engine',
      ruleName: 'كشف آية غير محصورة بأقواس ﴿ ﴾ (المصحف المحلي)',
      reason: 'كشف آية',
      reference: d.canonicalReference,
      status: 'accepted',
    }));

    const finalText = recomputeParagraphTextFromEdits(
      rawLine,
      [...rejectedRuleEdits, ...acceptedTanzilEdits],
      DEFAULT_EDITORIAL_RULES,
      'document'
    );
    assert.equal(
      finalText,
      'قال تعالى: ﴿أَفَلا تَعقِلونَ﴾، وقال: ﴿وَإِنّا لَهُ لَحافِظونَ﴾.'
    );
  });

  it('16.3 حماية ﴿ ﴾ و« » واستعادتها المرنة في التشكيل وتقسيم النصوص الطويلة دون كسر الأقواس', () => {
    const sample =
      'قال تعالى: ﴿إِنَّا أَنزَلْنَاهُ فِي لَيْلَةِ الْقَدْرِ﴾ وقال الإمام (ع): «الْعِلْمُ نُورٌ».';
    const masked = maskProtectedQuotesForTashkeel(sample, {
      protectMasoomQuotes: true,
    });
    assert.equal(masked.protectedCount, 2);
    assert.ok(!masked.maskedText.includes('لَيْلَةِ الْقَدْرِ'));
    assert.ok(!masked.maskedText.includes('الْعِلْمُ نُورٌ'));

    // Simulate slight LLM drift on sentinel tokens (spaces, Arabic-Indic numerals, extra diacritics)
    const driftedModelOutput = masked.maskedText
      .replace('MQP_1_END', 'MQP ١ END')
      .replace('MQP_2_END', 'MQP_٢_END');
    const restored = masked.restore(driftedModelOutput);
    assert.equal(restored.unrestoredCount, 0);
    assert.ok(restored.text.includes('﴿إِنَّا أَنزَلْنَاهُ فِي لَيْلَةِ الْقَدْرِ﴾'));
    assert.ok(restored.text.includes('«الْعِلْمُ نُورٌ»'));

    // Chunking preserves ﴿...﴾ intact without splitting inside a verse
    const longParagraph = `${'هذا نص عربي للتحليل العلمي. '.repeat(25)}﴿إِنَّا أَنزَلْنَاهُ فِي لَيْلَةِ الْقَدْرِ وَمَا أَدْرَاكَ مَا لَيْلَةُ الْقَدْرِ﴾ ${'وهذه تتمة البحث. '.repeat(20)}`;
    const chunks = splitTextIntoTashkeelChunks(longParagraph, 400);
    assert.ok(chunks.length >= 2);
    for (const chunk of chunks) {
      const opens = (chunk.match(/﴿/g) ?? []).length;
      const closes = (chunk.match(/﴾/g) ?? []).length;
      assert.equal(opens, closes, 'Chunk must never split inside ﴿...﴾');
    }
    assert.equal(chunks.join('\n').replace(/\s+/g, ' ').trim(), longParagraph.replace(/\s+/g, ' ').trim());
  });

  it('16.4 إصلاح أخطاء لوحة «مراجعة الامتثال لدليل العمل» الأربعة', () => {
    const doc = {
      fileName: 'audit-test.docx',
      isSample: false,
      wordCount: 80,
      footnoteCount: 3,
      estimatedPages: 1,
      originalBuffer: new ArrayBuffer(0),
      paragraphs: [
        // Inside Ma'soom quote contains vocalized قُلْتُ — must NOT trigger narrator warning
        makeParagraph(
          'قال الإمام الصادق (ع): «قُلْتُ لِأَصْحَابِي اتَّقُوا اللَّهَ».',
          'document',
          'b-1'
        ),
        // Non-hadith book title inside guillemets without diacritics — must NOT trigger Ma'soom warning
        makeParagraph(
          'وقد تناول المؤلف هذه المسألة في كتابه «تاريخ التفسير والعلوم القرآنية المعاصرة» بتفصيل.',
          'document',
          'b-2'
        ),
        // Real unvocalized Hadith quote after cue — MUST trigger narration warning (1)
        makeParagraph(
          'روي عن الإمام الصادق (ع): «طلب العلم فريضة على كل مسلم ومسلمة في كل زمان».',
          'document',
          'b-3'
        ),
        // Footnotes ending with comma / colon / semicolon — ALL 3 must be flagged as missing period!
        makeParagraph('الكافي، ج٢، ص١١٤،', 'footnotes', 'fn-1'),
        makeParagraph('بحار الأنوار، ج٥:', 'footnotes', 'fn-2'),
        makeParagraph('وسائل الشيعة، ج١؛', 'footnotes', 'fn-3'),
      ],
    };

    const pendingTanzilEdit: EditorialEdit = {
      id: 'tanzil-detect-b1-1',
      paragraphId: 'b-1',
      original: 'قل هو الله أحد',
      suggested: '﴿قُل هُوَ اللَّهُ أَحَدٌ﴾',
      category: 'quran',
      source: 'rule_engine',
      ruleName: 'كشف آية غير محصورة بأقواس ﴿ ﴾ (المصحف المحلي)',
      reason: 'آية بلا أقواس',
      status: 'pending',
    };
    const verifiedTanzilEdit: EditorialEdit = {
      id: 'tanzil-ok-b1-1',
      paragraphId: 'b-1',
      original: '﴿قُل هُوَ اللَّهُ أَحَدٌ﴾',
      suggested: '﴿قُل هُوَ اللَّهُ أَحَدٌ﴾',
      category: 'quran',
      source: 'rule_engine',
      ruleName: 'آية قرآنية مطابقة للمصحف المحلي',
      reason: 'مطابقة',
      status: 'accepted',
      isVerified: true,
    };

    const checks = runStylebookComplianceAudit(
      doc,
      [],
      14,
      [pendingTanzilEdit, verifiedTanzilEdit]
    );
    const fnPeriodCheck = checks.find((c) => c.id === 'check-fn-period');
    const narrationCheck = checks.find((c) => c.id === 'check-narration');
    const quranCheck = checks.find((c) => c.id === 'check-quran');

    assert.equal(fnPeriodCheck?.issueCount, 3, 'Commas, colons, and semicolons must fail footnote period check');
    assert.equal(narrationCheck?.issueCount, 1, 'Only the unvocalized Hadith quote should fail narration check');
    assert.equal(quranCheck?.issueCount, 1, 'Pending non-verified tanzil edit must be counted in Quran check');
  });

  it('16.5 استبعاد شارات مطابقة القرآن الخضراء من نسبة الإنجاز وتقرير HTML', () => {
    const edits: EditorialEdit[] = [
      {
        id: 'tanzil-ok-1',
        paragraphId: 'p-1',
        original: '﴿بِسمِ اللَّهِ الرَّحمٰنِ الرَّحيمِ﴾',
        suggested: '﴿بِسمِ اللَّهِ الرَّحمٰنِ الرَّحيمِ﴾',
        category: 'quran',
        source: 'rule_engine',
        ruleName: 'آية قرآنية مطابقة للمصحف المحلي',
        reason: 'مطابقة تامة',
        status: 'accepted',
        isVerified: true,
      },
      {
        id: 'edit-real-1',
        paragraphId: 'p-1',
        original: 'الى',
        suggested: 'إلى',
        category: 'spelling',
        source: 'rule_engine',
        ruleName: 'همزة القطع',
        reason: 'تصحيح همزة',
        status: 'pending',
      },
    ];

    assert.equal(
      computeReviewProgressPercent(edits),
      0,
      'Verified Quran badges must not inflate review progress above 0% when real edit is pending'
    );

    const html = generateAuditReportHtml(
      {
        fileName: 'report.docx',
        isSample: false,
        wordCount: 20,
        footnoteCount: 0,
        estimatedPages: 1,
        originalBuffer: new ArrayBuffer(0),
        paragraphs: [makeParagraph('بسم الله الى المسجد', 'document', 'p-1')],
      },
      edits
    );
    assert.ok(html.includes('إجمالي الملاحظات: <strong>1</strong>'));
    assert.ok(html.includes('المقبول: <strong>0</strong>'));
    assert.ok(html.includes('آيات مطابقة للمصحف: <strong>1</strong>'));
    assert.ok(!html.includes('<td class="orig">﴿بِسمِ اللَّهِ'));
  });

  it('16.6 فهرس البحث المعكوس للأحاديث واستيراد CSV (RFC-4180) والنسخ الاحتياطي JSON', () => {
    const csv =
      'كتاب,جزء,صفحة,حديث,سند,متن\n' +
      '"الكافي","1","30","1","عن أبي عبد الله (ع)","«طَلَبُ الْعِلْمِ فَرِيضَةٌ، وَهُوَ نُورٌ»"\n' +
      '"بحار الأنوار","2","15","4","عن النبي (ص)","«الْحِكْمَةُ ضَالَّةُ الْمُؤْمِنِ»"\n';
    const parsed = parseImportedHadithDatabase(csv, 'hadith.csv');
    assert.equal(parsed.records.length, 2);
    assert.equal(parsed.records[0].bookTitle, 'الكافي');
    assert.ok(parsed.records[0].text.includes('فَرِيضَةٌ، وَهُوَ نُورٌ'));

    const invIndex = buildHadithInvertedIndex(parsed.records);
    const hits = searchHadithInvertedIndex(invIndex, {
      query: 'طلب العلم فريضة',
      mode: 'all_words',
      bookId: 'all',
      ignoreDiacritics: true,
    });
    assert.equal(hits.totalMatches, 1);
    assert.equal(hits.hits[0].record.bookTitle, 'الكافي');

    // JSON backup round-trip
    const backup = buildHadithLibraryBackupJson(parsed.records);
    const reparsed = parseImportedHadithDatabase(backup, 'backup.json');
    assert.equal(reparsed.records.length, 2);
  });

  it('16.7 تشديد حظر عناوين Metadata (بما فيها IPv6 وIPv4-mapped) مع الإبقاء على localhost و127.0.0.1 و::1', () => {
    assert.equal(isBlockedMetadataHost('169.254.169.254'), true);
    assert.equal(isBlockedMetadataHost('169.254.10.20'), true);
    assert.equal(isBlockedMetadataHost('metadata.google.internal'), true);
    assert.equal(isBlockedMetadataHost('0.0.0.0'), true);
    assert.equal(isBlockedMetadataHost('[fe80::1]'), true);
    assert.equal(isBlockedMetadataHost('fc00::1'), true);
    assert.equal(isBlockedMetadataHost('fd12:3456:789a::1'), true);
    assert.equal(isBlockedMetadataHost('[::ffff:169.254.169.254]'), true);
    assert.equal(isBlockedMetadataHost('::ffff:a9fe:a9fe'), true);
    assert.equal(isBlockedMetadataHost('::ffff:100.100.100.200'), true);

    assert.equal(isBlockedMetadataHost('localhost'), false);
    assert.equal(isBlockedMetadataHost('127.0.0.1'), false);
    assert.equal(isBlockedMetadataHost('[::1]'), false);
    assert.equal(isBlockedMetadataHost('::1'), false);
    assert.equal(isBlockedMetadataHost('api.openai.com'), false);
  });

  it('16.8 إعادة فحص القواعد على الفقرة بعد التعديل اليدوي وتطبيق التعديلات الجديدة (recheck-*) فوق التعديل اليدوي', () => {
    const rawText = 'قال الباحث كلاماً موجزاً.';
    const manuallyEdited = 'قال الباحث كلاماً موجزاً الى القارئ.';
    const manualEdit: EditorialEdit = {
      id: 'manual-p1-100',
      paragraphId: 'p1',
      original: 'موجزاً.',
      suggested: 'موجزاً الى القارئ.',
      category: 'custom',
      source: 'rule_engine',
      ruleName: 'تعديل يدوي للمحرّر',
      reason: 'تعديل يدوي',
      status: 'accepted',
    };
    const recheckPass = runDeterministicRulesOnParagraphs(
      [makeParagraph(manuallyEdited, 'document', 'p1')],
      DEFAULT_EDITORIAL_RULES,
      14
    );
    const ilaEdit = recheckPass.edits.find((e) => e.original === 'الى' && e.suggested === 'إلى');
    assert.ok(ilaEdit, 'Stage-1 recheck must detect newly typed «الى»');

    const acceptedRecheckEdit: EditorialEdit = {
      ...ilaEdit!,
      id: 'recheck-p1-200-0',
      status: 'accepted',
    };

    const replayed = recomputeParagraphTextFromEdits(
      rawText,
      [manualEdit, acceptedRecheckEdit],
      DEFAULT_EDITORIAL_RULES,
      'document'
    );
    assert.equal(replayed, 'قال الباحث كلاماً موجزاً إلى القارئ.');
  });
});





