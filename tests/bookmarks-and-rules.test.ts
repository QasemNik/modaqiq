import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  buildDocumentBookmarkKey,
  createFilterPreset,
  MAX_BOOKMARKS_PER_DOC,
  MAX_SAVED_FILTER_PRESETS,
  sanitizeBookmarkIds,
  sanitizeFilterPreset,
  sanitizeFilterPresetsList,
  toggleBookmarkId,
} from '../lib/editor-bookmarks';
import {
  INITIAL_WORKBENCH_STATE,
  workbenchReducer,
} from '../components/workbench/WorkbenchContext';
import { DEFAULT_EDITORIAL_RULES } from '../lib/default-rules';
import { STRICT_SINGLE_VOLUME_BOOKS } from '../lib/stylebook-data';
import {
  extractProtectedSpans,
  extractSourcesTable,
  runDeterministicRulesOnParagraphs,
} from '../lib/rule-engine';
import { buildDocxBufferFromOcrPages } from '../lib/docx/ocr-builder';
import { detectUnsupportedParagraphStructures } from '../lib/docx/preservation';
import { computeSourcesTableWidths } from '../lib/docx/sources-table';
import type { DocParagraph } from '../lib/types';

function makeParagraph(
  id: string,
  text: string,
  sourcePart: DocParagraph['sourcePart'] = 'document',
  xmlIndex = 0
): DocParagraph {
  return {
    id,
    xmlIndex,
    sourcePart,
    styleName: sourcePart === 'footnotes' ? 'FootnoteText' : 'Normal',
    styleLabel: sourcePart === 'footnotes' ? 'حاشية' : 'متن عادي',
    isHeading: false,
    rawText: text,
    editedText: text,
  };
}

function makeFakeElement(localNames: string[]): Element {
  const children = localNames.map((localName) => ({
    localName,
    getAttributeNS: () => '',
    getAttribute: () => '',
  }));
  return {
    getElementsByTagName(name: string) {
      return name === '*' ? children : children.filter((c) => c.localName === name);
    },
    childNodes: [],
  } as unknown as Element;
}

describe('lib/editor-bookmarks — pure helpers & validation', () => {
  it('builds deterministic bookmark keys preferring activeDocumentId', () => {
    assert.equal(buildDocumentBookmarkKey('abc-123', 'kitab.docx', 42), 'doc:abc-123');
    assert.equal(buildDocumentBookmarkKey(null, 'kitab.docx', 42), 'file:kitab.docx:42');
    assert.equal(buildDocumentBookmarkKey('', '  ', 0), '');
  });

  it('toggles bookmark IDs immutably and respects maximum cap', () => {
    const start = ['p-1', 'p-2'];
    const added = toggleBookmarkId(start, 'p-3');
    assert.deepEqual(start, ['p-1', 'p-2']);
    assert.deepEqual(added, ['p-1', 'p-2', 'p-3']);
    assert.deepEqual(toggleBookmarkId(added, 'p-2'), ['p-1', 'p-3']);

    const full = Array.from({ length: MAX_BOOKMARKS_PER_DOC }, (_, i) => `p-${i}`);
    const capped = toggleBookmarkId(full, 'p-new');
    assert.equal(capped.length, MAX_BOOKMARKS_PER_DOC);
    assert.equal(capped[capped.length - 1], 'p-new');
  });

  it('sanitizes untrusted bookmark IDs and filter preset records', () => {
    assert.deepEqual(sanitizeBookmarkIds(['p-1', '', 'p-1', 42, '  p-2  ', null]), [
      'p-1',
      'p-2',
    ]);
    assert.equal(sanitizeFilterPreset(null), null);
    assert.equal(
      sanitizeFilterPreset({
        id: 'x',
        name: 'فاسد',
        category: 'invalid_cat',
        status: 'pending',
      }),
      null
    );

    const created = createFilterPreset(
      'هوامش قيد المراجعة',
      'footnote',
      'pending',
      'إضافة نقطة نهاية الهامش',
      '2026-12-23T00:00:00.000Z'
    );
    assert.ok(created);
    const cleaned = sanitizeFilterPresetsList([created, created, { bad: true }]);
    assert.equal(cleaned.length, 1);
    assert.equal(cleaned[0].name, 'هوامش قيد المراجعة');
    assert.equal(cleaned[0].category, 'footnote');
    assert.equal(cleaned[0].status, 'pending');
  });
});

describe('WorkbenchContext — bookmark & filter preset reducer transitions', () => {
  it('handles bookmark toggling, clearing, preset CRUD, and one-click preset apply', () => {
    let state = INITIAL_WORKBENCH_STATE;

    state = workbenchReducer(state, { type: 'TOGGLE_BOOKMARK', paragraphId: 'p-10' });
    state = workbenchReducer(state, { type: 'TOGGLE_BOOKMARK', paragraphId: 'p-20' });
    assert.deepEqual(state.bookmarkedIds, ['p-10', 'p-20']);

    state = workbenchReducer(state, { type: 'TOGGLE_BOOKMARK', paragraphId: 'p-10' });
    assert.deepEqual(state.bookmarkedIds, ['p-20']);

    const p1 = createFilterPreset('الآيات', 'quran', 'pending', 'all', '2026-12-23T00:00:00.000Z')!;
    const p2 = createFilterPreset('الهوامش', 'footnote', 'all', 'توحيد النقطة', '2026-12-23T00:01:00.000Z')!;
    state = workbenchReducer(state, { type: 'ADD_FILTER_PRESET', preset: p1 });
    state = workbenchReducer(state, { type: 'ADD_FILTER_PRESET', preset: p2 });
    assert.equal(state.filterPresets.length, 2);
    assert.equal(state.filterPresets[0].id, p2.id);

    state = workbenchReducer(state, { type: 'APPLY_FILTER_PRESET', preset: p1 });
    assert.equal(state.filterCategory, 'quran');
    assert.equal(state.filterStatus, 'pending');
    assert.equal(state.filterRuleName, 'all');

    state = workbenchReducer(state, { type: 'DELETE_FILTER_PRESET', presetId: p1.id });
    assert.equal(state.filterPresets.length, 1);

    state = workbenchReducer(state, { type: 'CLEAR_BOOKMARKS' });
    assert.deepEqual(state.bookmarkedIds, []);

    // Cap enforcement on repeated additions
    for (let i = 0; i < MAX_SAVED_FILTER_PRESETS + 5; i++) {
      state = workbenchReducer(state, {
        type: 'ADD_FILTER_PRESET',
        preset: createFilterPreset(`فلتر ${i}`, 'all', 'pending', 'all')!,
      });
    }
    assert.equal(state.filterPresets.length, MAX_SAVED_FILTER_PRESETS);
  });
});

describe('Scholarly & fiqhi editorial rules — salawat, footnotes, Quran & protected spans', () => {
  it('fixes الأئمة (ع) to الأئمة (عليهم السلام) and normalizes prophet salawat', () => {
    const paragraphs = [
      makeParagraph('p1', 'قال الأئمة (ع) في ذلك، كما روي عن النبي صلى الله عليه وآله.', 'document', 0),
    ];
    const { updatedParagraphs } = runDeterministicRulesOnParagraphs(
      paragraphs,
      DEFAULT_EDITORIAL_RULES
    );
    const out = updatedParagraphs[0].editedText;
    assert.ok(out.includes('الأئمة (عليهم السلام)'), `Expected الأئمة (عليهم السلام) in: ${out}`);
    assert.ok(out.includes('(ص)'), `Expected (ص) in: ${out}`);
  });

  it('adds trailing period to footnotes and strips single-volume Noor ج١ marker', () => {
    const singleVolBook = STRICT_SINGLE_VOLUME_BOOKS[0];
    const paragraphs = [
      makeParagraph('fn1', 'الوسائل، ج١، ص١٢', 'footnotes', 0),
      makeParagraph('fn2', `${singleVolBook}، ج١، ص٥٥`, 'footnotes', 1),
    ];
    const { updatedParagraphs } = runDeterministicRulesOnParagraphs(
      paragraphs,
      DEFAULT_EDITORIAL_RULES
    );
    assert.ok(updatedParagraphs[0].editedText.endsWith('.'));
    assert.ok(updatedParagraphs[1].editedText.endsWith('.'));
    assert.ok(
      !updatedParagraphs[1].editedText.includes('ج١'),
      `Expected ج١ stripped for single-volume book ${singleVolBook}, got: ${updatedParagraphs[1].editedText}`
    );
  });

  it('preserves Quranic verses in ﴿ ﴾ with (*) and Ma\'soom quotes in « » during rule execution', () => {
    const verse = '﴿قُلْ هُوَ اللَّهُ أَحَدٌ (*) اللَّهُ الصَّمَدُ﴾';
    const masoom = '«إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ»';
    const text = `قال الله تعالى: ${verse}، وورد عنهم (عليهم السلام): ${masoom} في بيان النية.`;
    const spans = extractProtectedSpans(text);
    assert.ok(spans.quran.some((s) => s.includes('(*)')));
    assert.ok(spans.hadith.some((s) => s.startsWith('«') && s.endsWith('»')));

    const { updatedParagraphs } = runDeterministicRulesOnParagraphs(
      [makeParagraph('p1', text)],
      DEFAULT_EDITORIAL_RULES
    );
    const out = updatedParagraphs[0].editedText;
    assert.ok(out.includes(verse), `Quranic verse mutated: ${out}`);
    assert.ok(out.includes(masoom), `Ma'soom quote mutated: ${out}`);
  });

  it('keeps standard non-corrupted إلّا untouched', () => {
    const clean = 'لا معبود بحق إلّا الله وحده.';
    const { updatedParagraphs } = runDeterministicRulesOnParagraphs(
      [makeParagraph('p1', clean)],
      DEFAULT_EDITORIAL_RULES
    );
    assert.ok(updatedParagraphs[0].editedText.includes('إلّا'));
  });
});

describe('DOCX export & XML preservation — scholarly Quranic/footnote round-trip', () => {
  it('round-trips Quranic verses ﴿ ﴾, (*), salawat, and footnotes into valid DOCX XML', async () => {
    const pageText = [
      '# فصل في الإخلاص',
      'قال تعالى: ﴿قُلْ هُوَ اللَّهُ أَحَدٌ (*) اللَّهُ الصَّمَدُ﴾ وروي عن الأئمة (عليهم السلام) بيان ذلك (١).',
      '---',
      '(١) الكافي، ج٢، ص١٥.',
    ].join('\n');

    const buf = await buildDocxBufferFromOcrPages([pageText]);
    const zip = await JSZip.loadAsync(buf);
    const docXml = await zip.file('word/document.xml')?.async('string');
    const fnXml = await zip.file('word/footnotes.xml')?.async('string');

    assert.ok(docXml);
    assert.ok(fnXml);
    assert.ok(docXml.includes('﴿قُلْ هُوَ اللَّهُ أَحَدٌ (*) اللَّهُ الصَّمَدُ﴾'));
    assert.ok(docXml.includes('(عليهم السلام)'));
    assert.ok(fnXml.includes('الكافي'));
  });

  it('extracts unique Page-12 مصادر table entries from footnotes and computes dynamic A4 table widths', () => {
    const entries = extractSourcesTable([
      makeParagraph('fn1', 'الكافي، الكليني، ج١، ص١٠.', 'footnotes', 0),
      makeParagraph('fn2', 'الكافي، ج٢، ص٥.', 'footnotes', 1),
      makeParagraph('fn3', 'بحار الأنوار، المجلسي، ج٣٥، ص٢٢.', 'footnotes', 2),
    ]);
    assert.ok(entries.length >= 2);
    assert.ok(entries.some((e) => e.bookTitle.includes('الكافي')));
    assert.ok(entries.some((e) => e.bookTitle.includes('بحار الأنوار')));

    const layout = computeSourcesTableWidths(11906, 1440, 1440);
    assert.equal(layout.totalWidth, 9026);
    assert.equal(layout.bookColWidth + layout.originColWidth, 9026);
  });

  it('blocks complex paragraph XML structures conservatively via detectUnsupportedParagraphStructures', () => {
    const complexTags = detectUnsupportedParagraphStructures(
      makeFakeElement(['drawing', 'hyperlink', 'fldChar'])
    );
    assert.ok(complexTags.length >= 3);
    assert.equal(detectUnsupportedParagraphStructures(makeFakeElement(['r', 't'])).length, 0);
  });
});
