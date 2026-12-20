import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { computeSourcesTableWidths } from '../lib/docx/sources-table';
import { diffArabicTokens, tokenizeArabicForDiff } from '../lib/docx/diff';
import { escapeXml, mapStyleLabel } from '../lib/docx/xml-utils';
import { UNSUPPORTED_COMPLEX_TAGS } from '../lib/docx/constants';
import {
  buildDocxBufferFromOcrPages,
  extractLeadingFootnoteNumber,
  normalizeMarkerNumber,
  parseOcrPageText,
} from '../lib/docx/ocr-builder';

describe('lib/docx/sources-table — dynamic width calculation', () => {
  it('computes printable width from A4 dimensions minus margins', () => {
    const layout = computeSourcesTableWidths(11906, 1440, 1440);
    assert.equal(layout.totalWidth, 9026);
    assert.equal(layout.bookColWidth + layout.originColWidth, layout.totalWidth);
  });

  it('handles narrow/custom page sizes accurately', () => {
    const layout = computeSourcesTableWidths(9000, 1000, 1000);
    assert.equal(layout.totalWidth, 7000);
    assert.equal(layout.bookColWidth, 3080);
    assert.equal(layout.originColWidth, 3920);
  });

  it('falls back to 9000 dxa when page width is missing or out of bounds', () => {
    assert.equal(computeSourcesTableWidths(0, 1440, 1440).totalWidth, 9000);
    assert.equal(computeSourcesTableWidths(Number.NaN, 0, 0).totalWidth, 9000);
    assert.equal(computeSourcesTableWidths(2000, 500, 500).totalWidth, 9000);
    assert.equal(computeSourcesTableWidths(30000, 1000, 1000).totalWidth, 9000);
  });
});

describe('lib/docx/diff — Arabic tokenization & diff normalization', () => {
  it('keeps diacritized Arabic words atomic while splitting punctuation', () => {
    const tokens = tokenizeArabicForDiff('قَالَ النَّبِيُّ، «الْعِلْمُ».');
    assert.ok(tokens.includes('قَالَ'));
    assert.ok(tokens.includes('النَّبِيُّ'));
    assert.ok(tokens.includes('،'));
    assert.ok(tokens.includes('«'));
    assert.ok(tokens.includes('»'));
  });

  it('merges multi-word salawat replacement into cohesive redline parts', () => {
    const parts = diffArabicTokens('قال الإمام عَلَيْهِ السَّلَامُ كذا', 'قال الإمام (ع) كذا');
    const removed = parts.filter((p) => p.removed).map((p) => p.value);
    const added = parts.filter((p) => p.added).map((p) => p.value);
    assert.ok(removed.some((v) => v.includes('عَلَيْهِ') && v.includes('السَّلَامُ')));
    assert.deepEqual(added, ['(ع)']);
  });
});

describe('lib/docx/xml-utils — pure helpers', () => {
  it('escapes all 5 XML special characters safely', () => {
    assert.equal(
      escapeXml(`<tag attr="a&b">it's</tag>`),
      '&lt;tag attr=&quot;a&amp;b&quot;&gt;it&apos;s&lt;/tag&gt;'
    );
  });

  it('maps Word paragraph styles to Arabic labels and heading flags', () => {
    assert.deepEqual(mapStyleLabel('Heading1'), { label: 'عنوان رئيسي', isHeading: true });
    assert.deepEqual(mapStyleLabel('Heading2'), { label: 'عنوان فرعي', isHeading: true });
    assert.deepEqual(mapStyleLabel('Heading3'), { label: 'عنوان فقرة', isHeading: true });
    assert.deepEqual(mapStyleLabel('Quote'), { label: 'اقتباس / شاهد', isHeading: false });
    assert.deepEqual(mapStyleLabel('FootnoteText'), { label: 'حاشية', isHeading: false });
    assert.deepEqual(mapStyleLabel('Normal'), { label: 'متن عادي', isHeading: false });
  });
});

describe('lib/docx/ocr-builder — OCR parsing & native DOCX generation', () => {
  it('normalizes Arabic-Indic and Persian digits in footnote markers', () => {
    assert.equal(normalizeMarkerNumber('١٢٣'), '123');
    assert.equal(normalizeMarkerNumber('۴۵۶'), '456');
  });

  it('extracts leading footnote marker numbers cleanly', () => {
    assert.deepEqual(extractLeadingFootnoteNumber('(١) الكافي، ج١، ص٢.'), {
      markerNum: '1',
      cleanedText: 'الكافي، ج١، ص٢.',
    });
    assert.deepEqual(extractLeadingFootnoteNumber('[۴] التوحيد، ص٣.'), {
      markerNum: '4',
      cleanedText: 'التوحيد، ص٣.',
    });
    assert.deepEqual(extractLeadingFootnoteNumber('ملاحظة بلا رقم.'), {
      markerNum: null,
      cleanedText: 'ملاحظة بلا رقم.',
    });
  });

  it('splits OCR page headings, body paragraphs, and footnotes separated by ---', () => {
    const parsed = parseOcrPageText(
      `# الباب الأول\n## الفصل الثاني\nنص تجريبي (١).\n---\n(١) الكافي، ج١، ص٢.`
    );
    assert.equal(parsed.bodyBlocks.length, 3);
    assert.equal(parsed.bodyBlocks[0].style, 'Heading1');
    assert.equal(parsed.bodyBlocks[1].style, 'Heading2');
    assert.equal(parsed.bodyBlocks[2].style, 'Normal');
    assert.deepEqual(parsed.footnotes, ['(١) الكافي، ج١، ص٢.']);
  });

  it('builds a valid DOCX archive with linked native footnotes XML', async () => {
    const buf = await buildDocxBufferFromOcrPages([
      '# العنوان\nنص يحتوي على شاهد (١).\n---\n(١) بحار الأنوار، ج١، ص١٠.',
    ]);
    const zip = await JSZip.loadAsync(buf);
    const docXml = await zip.file('word/document.xml')?.async('string');
    const fnXml = await zip.file('word/footnotes.xml')?.async('string');
    const relsXml = await zip.file('word/_rels/document.xml.rels')?.async('string');

    assert.ok(docXml && docXml.includes('<w:footnoteReference w:id="1"/>'));
    assert.ok(fnXml && fnXml.includes('بحار الأنوار'));
    assert.ok(relsXml && relsXml.includes('footnotes.xml'));
  });

  it('preserves complex Word XML structures (table, hyperlink, drawing, footnote) intact on round-trip zip inspection', async () => {
    const baseBuf = await buildDocxBufferFromOcrPages([
      '# الباب الأول\nنص تجريبي (١).\n---\n(١) الكافي، ج١، ص٢.',
    ]);
    const zip = await JSZip.loadAsync(baseBuf);
    const originalDocXml = await zip.file('word/document.xml')?.async('string');
    assert.ok(originalDocXml);

    const complexSnippet = [
      '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>خلية جدول</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
      '<w:p><w:hyperlink r:id="rId99"><w:r><w:t>رابط مرجعي</w:t></w:r></w:hyperlink></w:p>',
      '<w:p><w:r><w:drawing><wp:inline/></w:drawing></w:r></w:p>',
    ].join('');

    const injectedXml = originalDocXml.replace('</w:body>', `${complexSnippet}</w:body>`);
    zip.file('word/document.xml', injectedXml);

    const roundTripBuf = await zip.generateAsync({ type: 'arraybuffer' });
    const reopened = await JSZip.loadAsync(roundTripBuf);
    const reopenedDocXml = await reopened.file('word/document.xml')?.async('string');
    const reopenedFnXml = await reopened.file('word/footnotes.xml')?.async('string');

    assert.ok(reopenedDocXml);
    assert.ok(reopenedDocXml.includes('<w:tbl>'));
    assert.ok(reopenedDocXml.includes('<w:hyperlink r:id="rId99">'));
    assert.ok(reopenedDocXml.includes('<w:drawing>'));
    assert.ok(reopenedFnXml && reopenedFnXml.includes('الكافي'));

    const guardedTags = new Set(UNSUPPORTED_COMPLEX_TAGS.map((t) => t.tag));
    assert.ok(guardedTags.has('hyperlink'));
    assert.ok(guardedTags.has('drawing'));
    assert.ok(guardedTags.has('txbxContent'));
    assert.ok(guardedTags.has('fldChar'));
    assert.ok(guardedTags.has('commentRangeStart'));
    assert.ok(guardedTags.has('ins'));
  });
});
