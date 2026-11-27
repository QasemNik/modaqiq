import JSZip from 'jszip';
import { diffWordsWithSpace } from 'diff';
import {
  DocParagraph,
  EditorialDocument,
  ExportMode,
  SourceTableEntry,
} from './types';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

function mapStyleLabel(styleName: string): { label: string; isHeading: boolean } {
  const lower = styleName.toLowerCase();
  if (lower.includes('title') || lower === 'heading1' || lower === '1') {
    return { label: 'عنوان رئيسي', isHeading: true };
  }
  if (lower.includes('heading2') || lower.includes('subtitle') || lower === '2') {
    return { label: 'عنوان فرعي', isHeading: true };
  }
  if (lower.includes('heading')) {
    return { label: 'عنوان فقرة', isHeading: true };
  }
  if (lower.includes('quote') || lower.includes('intense')) {
    return { label: 'اقتباس / شاهد', isHeading: false };
  }
  if (lower.includes('footnote')) {
    return { label: 'حاشية', isHeading: false };
  }
  return { label: 'متن عادي', isHeading: false };
}

function getParagraphText(pEl: Element): string {
  const texts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const local = el.localName;

    if (local === 'del') return;

    if (local === 't') {
      texts.push(el.textContent || '');
      return;
    }
    if (local === 'tab') {
      texts.push('\t');
      return;
    }
    if (local === 'br') {
      texts.push('\n');
      return;
    }
    for (let i = 0; i < el.childNodes.length; i++) {
      walk(el.childNodes[i]);
    }
  };
  walk(pEl);
  return texts.join('');
}

function getParagraphStyle(pEl: Element): string {
  const pPr = pEl.getElementsByTagNameNS(W_NS, 'pPr')[0];
  if (!pPr) return 'Normal';
  const pStyle = pPr.getElementsByTagNameNS(W_NS, 'pStyle')[0];
  if (!pStyle) return 'Normal';
  return pStyle.getAttributeNS(W_NS, 'val') || pStyle.getAttribute('w:val') || 'Normal';
}

function countWords(paragraphs: DocParagraph[]): number {
  return paragraphs.reduce((acc, p) => {
    const trimmed = p.rawText.trim();
    if (!trimmed) return acc;
    return acc + trimmed.split(/\s+/).length;
  }, 0);
}

export const MAX_DOCX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
const MAX_XML_STRING_LENGTH = 15_000_000; // Guard against zip-bomb XML expansion

export async function parseDocxBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  isSample = false
): Promise<EditorialDocument> {
  if (buffer.byteLength > MAX_DOCX_FILE_BYTES) {
    throw new Error('حجم ملف Word يتجاوز الحد الأقصى المسموح به (25 ميغابايت).');
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('تعذّر فتح الملف. يرجى التأكد من أنه مستند Microsoft Word بصيغة .docx صالحة.');
  }

  const documentXmlFile = zip.file('word/document.xml');
  if (!documentXmlFile) {
    throw new Error('لم يتم العثور على بنية المستند الداخلية (word/document.xml) داخل ملف Word.');
  }

  const parser = new DOMParser();
  const docXmlText = await documentXmlFile.async('string');
  if (docXmlText.length > MAX_XML_STRING_LENGTH) {
    throw new Error('محتوى XML داخل الملف أكبر من الحد الآمن للمعالجة داخل المتصفح.');
  }

  const docXml = parser.parseFromString(docXmlText, 'application/xml');
  if (docXml.getElementsByTagName('parsererror').length > 0) {
    throw new Error('فشل تحليل بنية XML داخل ملف Word. قد يكون الملف تالفاً.');
  }

  const paragraphs: DocParagraph[] = [];
  const bodyParagraphs = Array.from(docXml.getElementsByTagNameNS(W_NS, 'p'));

  bodyParagraphs.forEach((pEl, idx) => {
    const rawText = getParagraphText(pEl);
    if (!rawText.trim()) return;
    const styleName = getParagraphStyle(pEl);
    const { label, isHeading } = mapStyleLabel(styleName);
    paragraphs.push({
      id: `doc-p-${idx}`,
      xmlIndex: idx,
      sourcePart: 'document',
      styleName,
      styleLabel: label,
      isHeading,
      rawText,
      editedText: rawText,
    });
  });

  let footnoteCount = 0;
  const footnotesXmlFile = zip.file('word/footnotes.xml');
  if (footnotesXmlFile) {
    const fnXmlText = await footnotesXmlFile.async('string');
    if (fnXmlText.length <= MAX_XML_STRING_LENGTH) {
      const fnXml = parser.parseFromString(fnXmlText, 'application/xml');
      if (fnXml.getElementsByTagName('parsererror').length === 0) {
        const fnNodes = Array.from(fnXml.getElementsByTagNameNS(W_NS, 'footnote'));
        let globalFnPIdx = 0;
        for (const fnNode of fnNodes) {
          const fnId = fnNode.getAttributeNS(W_NS, 'id') || fnNode.getAttribute('w:id') || '';
          const fnType = fnNode.getAttributeNS(W_NS, 'type') || fnNode.getAttribute('w:type') || '';
          if (fnType === 'separator' || fnType === 'continuationSeparator' || Number(fnId) <= 0) {
            const skipPs = fnNode.getElementsByTagNameNS(W_NS, 'p');
            globalFnPIdx += skipPs.length;
            continue;
          }
          const fnPs = Array.from(fnNode.getElementsByTagNameNS(W_NS, 'p'));
          for (const pEl of fnPs) {
            const rawText = getParagraphText(pEl);
            if (rawText.trim()) {
              footnoteCount++;
              paragraphs.push({
                id: `fn-p-${globalFnPIdx}`,
                xmlIndex: globalFnPIdx,
                sourcePart: 'footnotes',
                footnoteId: fnId,
                styleName: 'FootnoteText',
                styleLabel: `هامش (${fnId})`,
                isHeading: false,
                rawText,
                editedText: rawText,
              });
            }
            globalFnPIdx++;
          }
        }
      }
    }
  }

  if (paragraphs.length === 0) {
    throw new Error('المستند لا يحتوي على فقرات نصية قابلة للتدقيق.');
  }

  const wordCount = countWords(paragraphs);
  const estimatedPages = Math.max(1, Math.ceil(wordCount / 280));

  return {
    fileName,
    isSample,
    originalBuffer: buffer.slice(0),
    paragraphs,
    wordCount,
    footnoteCount,
    estimatedPages,
  };
}

function findTemplateRunProperties(pEl: Element): Element | null {
  const runs = Array.from(pEl.getElementsByTagNameNS(W_NS, 'r'));
  for (const run of runs) {
    const hasText = run.getElementsByTagNameNS(W_NS, 't').length > 0;
    if (!hasText) continue;
    const rPr = run.getElementsByTagNameNS(W_NS, 'rPr')[0];
    if (rPr) {
      return rPr.cloneNode(true) as Element;
    }
  }
  return null;
}

function applyLotusLinotype14ToRPr(xmlDoc: Document, rPr: Element | null, isHeading: boolean): Element {
  const target = rPr ? (rPr.cloneNode(true) as Element) : xmlDoc.createElementNS(W_NS, 'w:rPr');
  let rFonts = target.getElementsByTagNameNS(W_NS, 'rFonts')[0];
  if (!rFonts) {
    rFonts = xmlDoc.createElementNS(W_NS, 'w:rFonts');
    target.insertBefore(rFonts, target.firstChild);
  }
  rFonts.setAttributeNS(W_NS, 'w:ascii', 'Lotus Linotype');
  rFonts.setAttributeNS(W_NS, 'w:hAnsi', 'Lotus Linotype');
  rFonts.setAttributeNS(W_NS, 'w:cs', 'Lotus Linotype');

  if (!isHeading) {
    let sz = target.getElementsByTagNameNS(W_NS, 'sz')[0];
    if (!sz) {
      sz = xmlDoc.createElementNS(W_NS, 'w:sz');
      target.appendChild(sz);
    }
    sz.setAttributeNS(W_NS, 'w:val', '28'); // 14pt = 28 half-points per stylebook Page 4

    let szCs = target.getElementsByTagNameNS(W_NS, 'szCs')[0];
    if (!szCs) {
      szCs = xmlDoc.createElementNS(W_NS, 'w:szCs');
      target.appendChild(szCs);
    }
    szCs.setAttributeNS(W_NS, 'w:val', '28');
  }

  return target;
}

function collectPreservedNonTextRuns(pEl: Element): Element[] {
  const preserved: Element[] = [];
  const children = Array.from(pEl.childNodes);
  for (const child of children) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    if (el.localName === 'r') {
      const hasFnRef =
        el.getElementsByTagNameNS(W_NS, 'footnoteReference').length > 0 ||
        el.getElementsByTagNameNS(W_NS, 'endnoteReference').length > 0 ||
        el.getElementsByTagNameNS(W_NS, 'footnoteRef').length > 0 ||
        el.getElementsByTagNameNS(W_NS, 'drawing').length > 0;
      const hasText = el.getElementsByTagNameNS(W_NS, 't').length > 0;
      if (hasFnRef && !hasText) {
        preserved.push(el.cloneNode(true) as Element);
      }
    }
  }
  return preserved;
}

function createTextRun(
  xmlDoc: Document,
  text: string,
  templateRPr: Element | null,
  isDel = false
): Element {
  const r = xmlDoc.createElementNS(W_NS, 'w:r');
  if (templateRPr) {
    r.appendChild(templateRPr.cloneNode(true));
  }
  const tagName = isDel ? 'w:delText' : 'w:t';
  const lines = text.split('\n');
  lines.forEach((line, idx) => {
    if (idx > 0) {
      r.appendChild(xmlDoc.createElementNS(W_NS, 'w:br'));
    }
    const t = xmlDoc.createElementNS(W_NS, tagName);
    t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
    t.textContent = line;
    r.appendChild(t);
  });
  return r;
}

function rewriteParagraphXml(
  xmlDoc: Document,
  pEl: Element,
  rawText: string,
  editedText: string,
  mode: ExportMode,
  revisionCounter: { nextId: number },
  isoTimestamp: string,
  enforceLotusFont: boolean,
  isHeading: boolean
) {
  let templateRPr = findTemplateRunProperties(pEl);
  if (enforceLotusFont) {
    templateRPr = applyLotusLinotype14ToRPr(xmlDoc, templateRPr, isHeading);
  }

  const preservedRuns = collectPreservedNonTextRuns(pEl);
  const leadingFootnoteRef = preservedRuns.filter(
    (r) => r.getElementsByTagNameNS(W_NS, 'footnoteRef').length > 0
  );
  const trailingRefs = preservedRuns.filter(
    (r) => r.getElementsByTagNameNS(W_NS, 'footnoteRef').length === 0
  );

  const pPr = Array.from(pEl.childNodes).find(
    (n) => n.nodeType === Node.ELEMENT_NODE && (n as Element).localName === 'pPr'
  );

  while (pEl.firstChild) {
    pEl.removeChild(pEl.firstChild);
  }
  if (pPr) {
    pEl.appendChild(pPr);
  }

  for (const refRun of leadingFootnoteRef) {
    pEl.appendChild(refRun);
  }

  if (mode === 'clean') {
    pEl.appendChild(createTextRun(xmlDoc, editedText, templateRPr, false));
  } else {
    const changes = diffWordsWithSpace(rawText, editedText);
    for (const part of changes) {
      if (!part.value) continue;
      if (part.removed) {
        const del = xmlDoc.createElementNS(W_NS, 'w:del');
        del.setAttributeNS(W_NS, 'w:id', String(revisionCounter.nextId++));
        del.setAttributeNS(W_NS, 'w:author', 'مدقّق (Modaqiq)');
        del.setAttributeNS(W_NS, 'w:date', isoTimestamp);
        del.appendChild(createTextRun(xmlDoc, part.value, templateRPr, true));
        pEl.appendChild(del);
      } else if (part.added) {
        const ins = xmlDoc.createElementNS(W_NS, 'w:ins');
        ins.setAttributeNS(W_NS, 'w:id', String(revisionCounter.nextId++));
        ins.setAttributeNS(W_NS, 'w:author', 'مدقّق (Modaqiq)');
        ins.setAttributeNS(W_NS, 'w:date', isoTimestamp);
        ins.appendChild(createTextRun(xmlDoc, part.value, templateRPr, false));
        pEl.appendChild(ins);
      } else {
        pEl.appendChild(createTextRun(xmlDoc, part.value, templateRPr, false));
      }
    }
  }

  for (const refRun of trailingRefs) {
    pEl.appendChild(refRun);
  }
}

function appendSourcesTableToDocumentXml(
  xmlDoc: Document,
  sourcesTable: SourceTableEntry[]
) {
  const body = xmlDoc.getElementsByTagNameNS(W_NS, 'body')[0];
  if (!body || sourcesTable.length === 0) return;

  const sectPr = Array.from(body.childNodes).find(
    (n) => n.nodeType === Node.ELEMENT_NODE && (n as Element).localName === 'sectPr'
  ) as Element | undefined;

  const insertNode = (node: Element) => {
    if (sectPr) {
      body.insertBefore(node, sectPr);
    } else {
      body.appendChild(node);
    }
  };

  // 1. Page Break before Sources Table
  const breakP = xmlDoc.createElementNS(W_NS, 'w:p');
  const breakR = xmlDoc.createElementNS(W_NS, 'w:r');
  const br = xmlDoc.createElementNS(W_NS, 'w:br');
  br.setAttributeNS(W_NS, 'w:type', 'page');
  breakR.appendChild(br);
  breakP.appendChild(breakR);
  insertNode(breakP);

  // 2. Heading Paragraph: «جدول المصادر»
  const headingP = xmlDoc.createElementNS(W_NS, 'w:p');
  const headingPPr = xmlDoc.createElementNS(W_NS, 'w:pPr');
  headingPPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:bidi'));
  const headingJc = xmlDoc.createElementNS(W_NS, 'w:jc');
  headingJc.setAttributeNS(W_NS, 'w:val', 'right');
  headingPPr.appendChild(headingJc);
  const headingSpacing = xmlDoc.createElementNS(W_NS, 'w:spacing');
  headingSpacing.setAttributeNS(W_NS, 'w:after', '200');
  headingPPr.appendChild(headingSpacing);
  headingP.appendChild(headingPPr);

  const headingR = xmlDoc.createElementNS(W_NS, 'w:r');
  const headingRPr = xmlDoc.createElementNS(W_NS, 'w:rPr');
  const headingFonts = xmlDoc.createElementNS(W_NS, 'w:rFonts');
  headingFonts.setAttributeNS(W_NS, 'w:ascii', 'Lotus Linotype');
  headingFonts.setAttributeNS(W_NS, 'w:hAnsi', 'Lotus Linotype');
  headingFonts.setAttributeNS(W_NS, 'w:cs', 'Lotus Linotype');
  headingRPr.appendChild(headingFonts);
  headingRPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:b'));
  headingRPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:bCs'));
  const headingColor = xmlDoc.createElementNS(W_NS, 'w:color');
  headingColor.setAttributeNS(W_NS, 'w:val', '0F5C4D');
  headingRPr.appendChild(headingColor);
  const headingSz = xmlDoc.createElementNS(W_NS, 'w:sz');
  headingSz.setAttributeNS(W_NS, 'w:val', '34');
  headingRPr.appendChild(headingSz);
  const headingSzCs = xmlDoc.createElementNS(W_NS, 'w:szCs');
  headingSzCs.setAttributeNS(W_NS, 'w:val', '34');
  headingRPr.appendChild(headingSzCs);
  headingRPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:rtl'));
  headingR.appendChild(headingRPr);
  const headingT = xmlDoc.createElementNS(W_NS, 'w:t');
  headingT.setAttributeNS(XML_NS, 'xml:space', 'preserve');
  headingT.textContent = 'جدول المصادر';
  headingR.appendChild(headingT);
  headingP.appendChild(headingR);
  insertNode(headingP);

  // 3. Native RTL OOXML Table (<w:tbl>) matching Page 12 of «إرشادات وقواعد العمل»
  const tbl = xmlDoc.createElementNS(W_NS, 'w:tbl');
  const tblPr = xmlDoc.createElementNS(W_NS, 'w:tblPr');
  tblPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:bidiVisual'));

  const tblW = xmlDoc.createElementNS(W_NS, 'w:tblW');
  tblW.setAttributeNS(W_NS, 'w:w', '9000');
  tblW.setAttributeNS(W_NS, 'w:type', 'dxa');
  tblPr.appendChild(tblW);

  const tblJc = xmlDoc.createElementNS(W_NS, 'w:jc');
  tblJc.setAttributeNS(W_NS, 'w:val', 'center');
  tblPr.appendChild(tblJc);

  const tblBorders = xmlDoc.createElementNS(W_NS, 'w:tblBorders');
  for (const edge of ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']) {
    const b = xmlDoc.createElementNS(W_NS, `w:${edge}`);
    b.setAttributeNS(W_NS, 'w:val', 'single');
    b.setAttributeNS(W_NS, 'w:sz', '6');
    b.setAttributeNS(W_NS, 'w:space', '0');
    b.setAttributeNS(W_NS, 'w:color', 'B8C4B6');
    tblBorders.appendChild(b);
  }
  tblPr.appendChild(tblBorders);

  const tblCellMar = xmlDoc.createElementNS(W_NS, 'w:tblCellMar');
  for (const [side, val] of [
    ['top', '100'],
    ['bottom', '100'],
    ['left', '160'],
    ['right', '160'],
  ]) {
    const m = xmlDoc.createElementNS(W_NS, `w:${side}`);
    m.setAttributeNS(W_NS, 'w:w', val);
    m.setAttributeNS(W_NS, 'w:type', 'dxa');
    tblCellMar.appendChild(m);
  }
  tblPr.appendChild(tblCellMar);
  tbl.appendChild(tblPr);

  const tblGrid = xmlDoc.createElementNS(W_NS, 'w:tblGrid');
  for (const colWidth of ['4000', '5000']) {
    const gc = xmlDoc.createElementNS(W_NS, 'w:gridCol');
    gc.setAttributeNS(W_NS, 'w:w', colWidth);
    tblGrid.appendChild(gc);
  }
  tbl.appendChild(tblGrid);

  const makeCell = (text: string, width: string, isHeader: boolean) => {
    const tc = xmlDoc.createElementNS(W_NS, 'w:tc');
    const tcPr = xmlDoc.createElementNS(W_NS, 'w:tcPr');
    const tcW = xmlDoc.createElementNS(W_NS, 'w:tcW');
    tcW.setAttributeNS(W_NS, 'w:w', width);
    tcW.setAttributeNS(W_NS, 'w:type', 'dxa');
    tcPr.appendChild(tcW);

    if (isHeader) {
      const shd = xmlDoc.createElementNS(W_NS, 'w:shd');
      shd.setAttributeNS(W_NS, 'w:val', 'clear');
      shd.setAttributeNS(W_NS, 'w:color', 'auto');
      shd.setAttributeNS(W_NS, 'w:fill', 'EAF1EE');
      tcPr.appendChild(shd);
    }
    tc.appendChild(tcPr);

    const p = xmlDoc.createElementNS(W_NS, 'w:p');
    const pPr = xmlDoc.createElementNS(W_NS, 'w:pPr');
    pPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:bidi'));
    const jc = xmlDoc.createElementNS(W_NS, 'w:jc');
    jc.setAttributeNS(W_NS, 'w:val', isHeader ? 'center' : 'right');
    pPr.appendChild(jc);
    p.appendChild(pPr);

    const r = xmlDoc.createElementNS(W_NS, 'w:r');
    const rPr = xmlDoc.createElementNS(W_NS, 'w:rPr');
    const rFonts = xmlDoc.createElementNS(W_NS, 'w:rFonts');
    rFonts.setAttributeNS(W_NS, 'w:ascii', 'Lotus Linotype');
    rFonts.setAttributeNS(W_NS, 'w:hAnsi', 'Lotus Linotype');
    rFonts.setAttributeNS(W_NS, 'w:cs', 'Lotus Linotype');
    rPr.appendChild(rFonts);
    if (isHeader) {
      rPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:b'));
      rPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:bCs'));
    }
    const sz = xmlDoc.createElementNS(W_NS, 'w:sz');
    sz.setAttributeNS(W_NS, 'w:val', '28');
    rPr.appendChild(sz);
    const szCs = xmlDoc.createElementNS(W_NS, 'w:szCs');
    szCs.setAttributeNS(W_NS, 'w:val', '28');
    rPr.appendChild(szCs);
    rPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:rtl'));
    r.appendChild(rPr);

    const t = xmlDoc.createElementNS(W_NS, 'w:t');
    t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
    t.textContent = text;
    r.appendChild(t);
    p.appendChild(r);
    tc.appendChild(p);
    return tc;
  };

  // Header Row
  const headerTr = xmlDoc.createElementNS(W_NS, 'w:tr');
  const headerTrPr = xmlDoc.createElementNS(W_NS, 'w:trPr');
  headerTrPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:tblHeader'));
  headerTr.appendChild(headerTrPr);
  headerTr.appendChild(makeCell('اسم الكتاب', '4000', true));
  headerTr.appendChild(makeCell('من أين حصلت عليه', '5000', true));
  tbl.appendChild(headerTr);

  // Data Rows
  for (const entry of sourcesTable) {
    const tr = xmlDoc.createElementNS(W_NS, 'w:tr');
    tr.appendChild(makeCell(entry.bookTitle, '4000', false));
    tr.appendChild(makeCell(entry.obtainedFrom, '5000', false));
    tbl.appendChild(tr);
  }

  insertNode(tbl);
}

export async function exportEditedDocxBlob(
  doc: EditorialDocument,
  mode: ExportMode,
  enforceLotusFont = false,
  sourcesTableToAppend?: SourceTableEntry[]
): Promise<Blob> {
  const zip = await JSZip.loadAsync(doc.originalBuffer.slice(0));
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  const revisionCounter = { nextId: 100 };
  const isoTimestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  // 1. Update word/document.xml
  const docFile = zip.file('word/document.xml');
  if (docFile) {
    const xmlStr = await docFile.async('string');
    const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
    const pElements = Array.from(xmlDoc.getElementsByTagNameNS(W_NS, 'p'));

    for (const p of doc.paragraphs) {
      if (p.sourcePart !== 'document') continue;
      const targetEl = pElements[p.xmlIndex];
      if (!targetEl) continue;

      if (p.rawText !== p.editedText) {
        rewriteParagraphXml(
          xmlDoc,
          targetEl,
          p.rawText,
          p.editedText,
          mode,
          revisionCounter,
          isoTimestamp,
          enforceLotusFont,
          p.isHeading
        );
      } else if (enforceLotusFont) {
        // Apply Lotus Linotype 14pt even on unmodified body paragraphs when requested
        const runs = Array.from(targetEl.getElementsByTagNameNS(W_NS, 'r'));
        for (const r of runs) {
          if (r.getElementsByTagNameNS(W_NS, 't').length === 0) continue;
          const existingRPr = r.getElementsByTagNameNS(W_NS, 'rPr')[0] || null;
          const updatedRPr = applyLotusLinotype14ToRPr(xmlDoc, existingRPr, p.isHeading);
          if (existingRPr) {
            r.replaceChild(updatedRPr, existingRPr);
          } else {
            r.insertBefore(updatedRPr, r.firstChild);
          }
        }
      }
    }

    if (sourcesTableToAppend && sourcesTableToAppend.length > 0) {
      appendSourcesTableToDocumentXml(xmlDoc, sourcesTableToAppend);
    }

    zip.file('word/document.xml', serializer.serializeToString(xmlDoc));
  }

  // 2. Update word/footnotes.xml
  const fnFile = zip.file('word/footnotes.xml');
  if (fnFile) {
    const modifiedFootnotes = doc.paragraphs.filter(
      (p) => p.sourcePart === 'footnotes' && p.rawText !== p.editedText
    );
    if (modifiedFootnotes.length > 0) {
      const fnXmlStr = await fnFile.async('string');
      const fnXmlDoc = parser.parseFromString(fnXmlStr, 'application/xml');
      const fnPElements = Array.from(fnXmlDoc.getElementsByTagNameNS(W_NS, 'p'));
      for (const p of modifiedFootnotes) {
        const targetEl = fnPElements[p.xmlIndex];
        if (targetEl) {
          rewriteParagraphXml(
            fnXmlDoc,
            targetEl,
            p.rawText,
            p.editedText,
            mode,
            revisionCounter,
            isoTimestamp,
            false,
            false
          );
        }
      }
      zip.file('word/footnotes.xml', serializer.serializeToString(fnXmlDoc));
    }
  }

  // 3. Enable <w:trackRevisions/> in word/settings.xml when Track Changes mode is chosen
  if (mode === 'track_changes') {
    const settingsFile = zip.file('word/settings.xml');
    if (settingsFile) {
      const settingsStr = await settingsFile.async('string');
      const settingsDoc = parser.parseFromString(settingsStr, 'application/xml');
      const settingsRoot = settingsDoc.getElementsByTagNameNS(W_NS, 'settings')[0];
      if (
        settingsRoot &&
        settingsRoot.getElementsByTagNameNS(W_NS, 'trackRevisions').length === 0
      ) {
        const trackEl = settingsDoc.createElementNS(W_NS, 'w:trackRevisions');
        settingsRoot.insertBefore(trackEl, settingsRoot.firstChild);
        zip.file('word/settings.xml', serializer.serializeToString(settingsDoc));
      }
    }
  }

  return zip.generateAsync({
    type: 'blob',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates a real RTL Arabic Word (.docx) manuscript formatted in Lotus Linotype 14pt
 * containing realistic test cases for every rule in «إرشادات وقواعد العمل» (Pages 4–13).
 */
export async function generateSampleDocxBuffer(): Promise<ArrayBuffer> {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
  <Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>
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
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>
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
        <w:jc w:val="both"/>
        <w:spacing w:after="160" w:line="320" w:lineRule="auto"/>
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
    <w:pPr><w:bidi/><w:jc w:val="right"/><w:spacing w:before="240" w:after="160"/></w:pPr>
    <w:rPr><w:b/><w:bCs/><w:color w:val="0F5C4D"/><w:sz w:val="36"/><w:szCs w:val="36"/><w:rtl/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:bidi/><w:jc w:val="right"/><w:spacing w:before="200" w:after="120"/></w:pPr>
    <w:rPr><w:b/><w:bCs/><w:color w:val="18231F"/><w:sz w:val="32"/><w:szCs w:val="32"/><w:rtl/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Quote">
    <w:name w:val="Quote"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:bidi/><w:ind w:right="480" w:left="480"/><w:jc w:val="right"/></w:pPr>
    <w:rPr><w:color w:val="6B4F1D"/><w:sz w:val="28"/><w:szCs w:val="28"/><w:rtl/></w:rPr>
  </w:style>
</w:styles>`
  );

  const paragraphsData: Array<{
    style: string;
    text: string;
    footnoteId?: string;
    color?: string;
    bold?: boolean;
    size?: string;
  }> = [
    {
      style: 'Heading1',
      text: 'منهجية تحقيق النصوص التراثية وتطبيق إرشادات وقواعد العمل',
      color: '0F5C4D',
      bold: true,
      size: '36',
    },
    {
      style: 'Normal',
      text: 'إن الإمام الصادق عليه السلام صاحب رسالة عظيمة , وقد وظف كلّ الوسائل الممكنة من أجل الوصول إلى أهدافه الكبرى، ولم يُعرف عن الإمام الصادق (عليه السلام) كونه شاعراً، كما لم يُعرف عن الأئمة (ع) ذلك أيضاً، وكذلك روي عن النبي الأكرم صلى الله عليه وآله وسلم وعن السيدة فاطمة عليها السلام ما يؤكد مسؤلية التحقيق العلمي .',
    },
    {
      style: 'Heading2',
      text: 'أولاً : ضوابط الآيات القرآنية المتعدّدة',
      bold: true,
      size: '32',
    },
    {
      style: 'Quote',
      text: 'قال الله تعالى في سورة الإسراء : { وَإِذَا قَرَأْتَ الْقُرْآنَ جَعَلْنَا بَيْنَكَ وَبَيْنَ الَّذِينَ لَا يُؤْمِنُونَ بِالْآخِرَةِ حِجَابًا مَسْتُورًا (45) وَجَعَلْنَا عَلَى قُلُوبِهِمْ أَكِنَّةً أَنْ يَفْقَهُوهُ } .',
      color: '6B4F1D',
      footnoteId: '1',
    },
    {
      style: 'Heading2',
      text: 'ثانياً : التمييز بين كلام المعصوم وكلام الراوي في الروايات',
      bold: true,
      size: '32',
    },
    {
      style: 'Normal',
      text: 'عن المفضّل قال: قال لي الصادق (عليه السلام): "يا مفضل اسمع ما اقول لك واعلم انه الحق وافعله واخبر به علية اخوانك". قُلْتُ: «جُعِلْتُ فِدَاكَ وَمَا عَلِيَّةُ إِخْوَانِي؟» قال (ع): «الرَّاغِبُونَ فِي قَضَاءِ حَوَائِجِ إِخْوَانِهِمْ».',
      footnoteId: '2',
    },
    {
      style: 'Normal',
      text: 'ولا يخفى أن الاعتماد على النقل الغير موثق يوقع القارئ في اللبس ، لذا ينبغی للمحرر مراجعة المصادر الأولية المعتمدة بناءاً على قواعد العمل المعتمدة في کتابة الهوامش، انشاء الله تعالى .',
      footnoteId: '3',
    },
    {
      style: 'Normal',
      text: 'كما ورد عن أمير المؤمنين عليه السلام في وصيته الخالدة: "الله الله في نظم أمركم" , وهو شعار أساسي في ضبط الهوامش وتوحيد طبعات المصادر في الكتب الكبرى .',
      footnoteId: '4',
    },
  ];

  const bodyXml = paragraphsData
    .map((p) => {
      const rPrParts = [
        `<w:rFonts w:ascii="Lotus Linotype" w:hAnsi="Lotus Linotype" w:cs="Lotus Linotype"/>`,
        p.bold ? `<w:b/><w:bCs/>` : '',
        p.color ? `<w:color w:val="${p.color}"/>` : '',
        p.size
          ? `<w:sz w:val="${p.size}"/><w:szCs w:val="${p.size}"/>`
          : `<w:sz w:val="28"/><w:szCs w:val="28"/>`,
        `<w:rtl/>`,
      ].join('');
      const fnRefXml = p.footnoteId
        ? `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${p.footnoteId}"/></w:r>`
        : '';
      return `<w:p>
      <w:pPr>
        <w:pStyle w:val="${p.style}"/>
        <w:bidi/>
      </w:pPr>
      <w:r>
        <w:rPr>${rPrParts}</w:rPr>
        <w:t xml:space="preserve">${escapeXml(p.text)}</w:t>
      </w:r>${fnRefXml}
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
  <w:footnote w:id="1">
    <w:p>
      <w:pPr><w:pStyle w:val="FootnoteText"/><w:bidi/></w:pPr>
      <w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>
      <w:r><w:rPr><w:rFonts w:ascii="Lotus Linotype" w:hAnsi="Lotus Linotype" w:cs="Lotus Linotype"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:rtl/></w:rPr><w:t xml:space="preserve"> سورة الإسراء: 45-46</w:t></w:r>
    </w:p>
  </w:footnote>
  <w:footnote w:id="2">
    <w:p>
      <w:pPr><w:pStyle w:val="FootnoteText"/><w:bidi/></w:pPr>
      <w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>
      <w:r><w:rPr><w:rFonts w:ascii="Lotus Linotype" w:hAnsi="Lotus Linotype" w:cs="Lotus Linotype"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:rtl/></w:rPr><w:t xml:space="preserve"> الأمالي للصدوق، ج١، ص٣٤٥ ; بحار الأنوار , ج 54 , ص 236</w:t></w:r>
    </w:p>
  </w:footnote>
  <w:footnote w:id="3">
    <w:p>
      <w:pPr><w:pStyle w:val="FootnoteText"/><w:bidi/></w:pPr>
      <w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>
      <w:r><w:rPr><w:rFonts w:ascii="Lotus Linotype" w:hAnsi="Lotus Linotype" w:cs="Lotus Linotype"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:rtl/></w:rPr><w:t xml:space="preserve"> ميزان الحكمة، ج 3، ص 120؛ الأمالي، ص 45</w:t></w:r>
    </w:p>
  </w:footnote>
  <w:footnote w:id="4">
    <w:p>
      <w:pPr><w:pStyle w:val="FootnoteText"/><w:bidi/></w:pPr>
      <w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>
      <w:r><w:rPr><w:rFonts w:ascii="Lotus Linotype" w:hAnsi="Lotus Linotype" w:cs="Lotus Linotype"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:rtl/></w:rPr><w:t xml:space="preserve"> نهج البلاغة: الرسالة 47</w:t></w:r>
    </w:p>
  </w:footnote>
</w:footnotes>`
  );

  return zip.generateAsync({ type: 'arraybuffer' });
}
