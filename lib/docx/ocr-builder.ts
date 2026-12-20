import JSZip from 'jszip';
import {
  ARABIC_TO_ASCII_DIGIT_MAP,
  W_NS,
  ZIP_DEFLATE_OPTIONS,
} from './constants';
import { escapeXml } from './xml-utils';

export interface ParsedOcrBlock {
  style: 'Heading1' | 'Heading2' | 'Normal';
  text: string;
}

/**
 * Splits a single OCR page into main body paragraphs and bottom footnotes
 * using the horizontal rule (---) specified in the anti-hallucination OCR prompt.
 */
export function parseOcrPageText(pageText: string): {
  bodyBlocks: ParsedOcrBlock[];
  footnotes: string[];
} {
  const normalized = pageText.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return { bodyBlocks: [], footnotes: [] };
  }

  const separatorRegex = /\n\s*---(?:\s*الهوامش\s*---)?\s*\n/;
  const match = separatorRegex.exec(normalized);

  const mainPart = match ? normalized.slice(0, match.index).trim() : normalized;
  const footnotePart = match
    ? normalized.slice(match.index + match[0].length).trim()
    : '';

  const bodyBlocks: ParsedOcrBlock[] = [];
  const rawParagraphs = mainPart.split(/\n{2,}/);

  for (const chunk of rawParagraphs) {
    const lines = chunk
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      if (line.startsWith('### ') || line.startsWith('## ')) {
        bodyBlocks.push({
          style: 'Heading2',
          text: line.replace(/^#{2,3}\s+/, '').trim(),
        });
      } else if (line.startsWith('# ')) {
        bodyBlocks.push({
          style: 'Heading1',
          text: line.replace(/^#\s+/, '').trim(),
        });
      } else {
        bodyBlocks.push({
          style: 'Normal',
          text: line,
        });
      }
    }
  }

  const footnotes: string[] = [];
  if (footnotePart) {
    const fnLines = footnotePart
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    for (const fn of fnLines) {
      footnotes.push(fn);
    }
  }

  return { bodyBlocks, footnotes };
}

interface OcrFootnoteAnchorItem {
  id: number;
  markerNum: string | null;
  text: string;
}

interface OcrBodyBlockWithFootnotes extends ParsedOcrBlock {
  trailingFootnoteIds: number[];
  inlineFootnoteMap: Array<{ index: number; length: number; footnoteId: number }>;
}

export function normalizeMarkerNumber(raw: string): string {
  return raw.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_TO_ASCII_DIGIT_MAP[ch] ?? ch);
}

export function extractLeadingFootnoteNumber(fnText: string): {
  markerNum: string | null;
  cleanedText: string;
} {
  const m = fnText.match(
    /^\s*(?:\(([0-9٠-٩۰-۹]{1,3})\)|\[([0-9٠-٩۰-۹]{1,3})\]|([0-9٠-٩۰-۹]{1,3})\s*[-–—.):])\s*(.+)$/
  );
  if (!m) {
    return { markerNum: null, cleanedText: fnText };
  }
  const num = m[1] || m[2] || m[3] || '';
  const rest = (m[4] || '').trim();
  return {
    markerNum: num ? normalizeMarkerNumber(num) : null,
    cleanedText: rest || fnText,
  };
}

function buildInlineRunsXmlForOcrBlock(
  block: OcrBodyBlockWithFootnotes,
  rPrParts: string
): string {
  const text = block.text;
  const segments: Array<{ kind: 'text'; value: string } | { kind: 'fn'; id: number }> = [];

  if (block.inlineFootnoteMap.length > 0) {
    const sorted = [...block.inlineFootnoteMap].sort((a, b) => a.index - b.index);
    let pos = 0;
    for (const m of sorted) {
      if (m.index < pos) continue;
      if (m.index > pos) {
        segments.push({ kind: 'text', value: text.slice(pos, m.index) });
      }
      segments.push({ kind: 'fn', id: m.footnoteId });
      pos = m.index + m.length;
    }
    if (pos < text.length) {
      segments.push({ kind: 'text', value: text.slice(pos) });
    }
  } else if (text.length > 0) {
    segments.push({ kind: 'text', value: text });
  }

  for (const fnId of block.trailingFootnoteIds) {
    segments.push({ kind: 'fn', id: fnId });
  }

  return segments
    .map((seg) => {
      if (seg.kind === 'fn') {
        return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${seg.id}"/></w:r>`;
      }
      return `<w:r><w:rPr>${rPrParts}</w:rPr><w:t xml:space="preserve">${escapeXml(seg.value)}</w:t></w:r>`;
    })
    .join('');
}

/**
 * Builds a standards-compliant RTL Arabic Word (.docx) document (Lotus Linotype 14pt)
 * from one or more OCR-extracted page strings, converting --- footnote blocks into
 * native OpenXML footnotes (word/footnotes.xml) AND linking every footnote with a
 * valid <w:footnoteReference w:id="..."/> anchor inside word/document.xml.
 */
export async function buildDocxBufferFromOcrPages(
  pageTexts: string[]
): Promise<ArrayBuffer> {
  const allBodyBlocks: OcrBodyBlockWithFootnotes[] = [];
  const allFootnotes: OcrFootnoteAnchorItem[] = [];
  let nextFootnoteId = 1;

  for (const pageText of pageTexts) {
    const parsed = parseOcrPageText(pageText);
    const pageBodyStartIdx = allBodyBlocks.length;

    for (const blk of parsed.bodyBlocks) {
      allBodyBlocks.push({
        ...blk,
        trailingFootnoteIds: [],
        inlineFootnoteMap: [],
      });
    }

    if (parsed.footnotes.length > 0) {
      if (allBodyBlocks.length === pageBodyStartIdx) {
        allBodyBlocks.push({
          style: 'Normal',
          text: '',
          trailingFootnoteIds: [],
          inlineFootnoteMap: [],
        });
      }

      const pageBlocks = allBodyBlocks.slice(pageBodyStartIdx);
      const usedInlinePositions = new Set<string>();

      for (const rawFn of parsed.footnotes) {
        const fnId = nextFootnoteId++;
        const { markerNum, cleanedText } = extractLeadingFootnoteNumber(rawFn);
        allFootnotes.push({
          id: fnId,
          markerNum,
          text: cleanedText,
        });

        let anchoredInline = false;
        if (markerNum) {
          const inlineMarkerRe = /\(([0-9٠-٩۰-۹]{1,3})\)|\[([0-9٠-٩۰-۹]{1,3})\]/g;
          for (let bIdx = 0; bIdx < pageBlocks.length && !anchoredInline; bIdx++) {
            const blk = pageBlocks[bIdx];
            inlineMarkerRe.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = inlineMarkerRe.exec(blk.text)) !== null) {
              const foundNum = normalizeMarkerNumber(m[1] || m[2] || '');
              const posKey = `${bIdx}:${m.index}`;
              if (foundNum === markerNum && !usedInlinePositions.has(posKey)) {
                usedInlinePositions.add(posKey);
                blk.inlineFootnoteMap.push({
                  index: m.index,
                  length: m[0].length,
                  footnoteId: fnId,
                });
                anchoredInline = true;
                break;
              }
            }
          }
        }

        if (!anchoredInline) {
          pageBlocks[pageBlocks.length - 1].trailingFootnoteIds.push(fnId);
        }
      }
    }
  }

  if (allBodyBlocks.length === 0 && allFootnotes.length === 0) {
    throw new Error('لا يوجد نص مستخرج صالح لبناء مستند Word.');
  }

  const zip = new JSZip();
  const hasFootnotes = allFootnotes.length > 0;

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>${
    hasFootnotes
      ? '\n  <Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>'
      : ''
  }
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>${
    hasFootnotes
      ? '\n  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>'
      : ''
  }
</Relationships>`
  );

  zip.file(
    'word/settings.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="${W_NS}">
  <w:defaultTabStop w:val="720"/>
  <w:bidi/>
</w:settings>`
  );

  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Lotus Linotype" w:hAnsi="Lotus Linotype" w:cs="Lotus Linotype"/>
        <w:sz w:val="28"/>
        <w:szCs w:val="28"/>
        <w:rtl/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:bidi/>
        <w:spacing w:after="160" w:line="320" w:lineRule="auto"/>
        <w:jc w:val="both"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr><w:bidi/><w:jc w:val="both"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="Lotus Linotype" w:hAnsi="Lotus Linotype" w:cs="Lotus Linotype"/><w:sz w:val="28"/><w:szCs w:val="28"/><w:rtl/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:bidi/><w:spacing w:before="240" w:after="160"/><w:jc w:val="start"/></w:pPr>
    <w:rPr><w:b/><w:bCs/><w:color w:val="0F5C4D"/><w:sz w:val="36"/><w:szCs w:val="36"/><w:rtl/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:bidi/><w:spacing w:before="200" w:after="120"/><w:jc w:val="start"/></w:pPr>
    <w:rPr><w:b/><w:bCs/><w:color w:val="18231F"/><w:sz w:val="32"/><w:szCs w:val="32"/><w:rtl/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="FootnoteText">
    <w:name w:val="footnote text"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:bidi/><w:jc w:val="start"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="Lotus Linotype" w:hAnsi="Lotus Linotype" w:cs="Lotus Linotype"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:rtl/></w:rPr>
  </w:style>
</w:styles>`
  );

  const bodyXml = allBodyBlocks
    .map((block) => {
      const isH1 = block.style === 'Heading1';
      const isH2 = block.style === 'Heading2';
      const rPrParts = [
        `<w:rFonts w:ascii="Lotus Linotype" w:hAnsi="Lotus Linotype" w:cs="Lotus Linotype"/>`,
        isH1 || isH2 ? `<w:b/><w:bCs/>` : '',
        isH1 ? `<w:color w:val="0F5C4D"/>` : '',
        isH1
          ? `<w:sz w:val="36"/><w:szCs w:val="36"/>`
          : isH2
            ? `<w:sz w:val="32"/><w:szCs w:val="32"/>`
            : `<w:sz w:val="28"/><w:szCs w:val="28"/>`,
        `<w:rtl/>`,
      ].join('');

      const runsXml = buildInlineRunsXmlForOcrBlock(block, rPrParts);

      return `<w:p>
      <w:pPr>
        <w:pStyle w:val="${block.style}"/>
        <w:bidi/>
      </w:pPr>
      ${runsXml}
    </w:p>`;
    })
    .join('\n');

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
      <w:bidi/>
    </w:sectPr>
  </w:body>
</w:document>`
  );

  if (hasFootnotes) {
    const fnXml = allFootnotes
      .map(
        (fnItem) => `  <w:footnote w:id="${fnItem.id}">
    <w:p>
      <w:pPr><w:pStyle w:val="FootnoteText"/><w:bidi/></w:pPr>
      <w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>
      <w:r><w:rPr><w:rFonts w:ascii="Lotus Linotype" w:hAnsi="Lotus Linotype" w:cs="Lotus Linotype"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:rtl/></w:rPr><w:t xml:space="preserve"> ${escapeXml(fnItem.text)}</w:t></w:r>
    </w:p>
  </w:footnote>`
      )
      .join('\n');

    zip.file(
      'word/footnotes.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes xmlns:w="${W_NS}">
  <w:footnote w:type="separator" w:id="-1">
    <w:p><w:r><w:separator/></w:r></w:p>
  </w:footnote>
  <w:footnote w:type="continuationSeparator" w:id="0">
    <w:p><w:r><w:continuationSeparator/></w:r></w:p>
  </w:footnote>
${fnXml}
</w:footnotes>`
    );
  }

  return zip.generateAsync({ type: 'arraybuffer', ...ZIP_DEFLATE_OPTIONS });
}
