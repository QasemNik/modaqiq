import { SourceTableEntry } from '@/lib/types';
import { W_NS, XML_NS } from './constants';

export interface TableWidthLayout {
  totalWidth: number;
  bookColWidth: number;
  originColWidth: number;
}

/**
 * Computes printable content width dynamically from <w:pgSz> and <w:pgMar> (in twips/dxa),
 * clamped safely to [5000, 15000] with a 9000 dxa fallback when section geometry is absent.
 */
export function computeSourcesTableWidths(
  rawPageWidth: number,
  rawMarginLeft: number,
  rawMarginRight: number
): TableWidthLayout {
  let totalWidth = 9000;
  if (Number.isFinite(rawPageWidth) && rawPageWidth > 0) {
    const safeLeft =
      Number.isFinite(rawMarginLeft) && rawMarginLeft >= 0 ? rawMarginLeft : 1440;
    const safeRight =
      Number.isFinite(rawMarginRight) && rawMarginRight >= 0 ? rawMarginRight : 1440;
    const computed = Math.round(rawPageWidth - safeLeft - safeRight);
    if (computed >= 5000 && computed <= 15000) {
      totalWidth = computed;
    }
  }
  const bookColWidth = Math.round(totalWidth * 0.44);
  const originColWidth = totalWidth - bookColWidth;
  return { totalWidth, bookColWidth, originColWidth };
}

export function appendSourcesTableToDocumentXml(
  xmlDoc: Document,
  sourcesTable: SourceTableEntry[]
) {
  const body = xmlDoc.getElementsByTagNameNS(W_NS, 'body')[0];
  if (!body || sourcesTable.length === 0) return;

  const sectPr = Array.from(body.childNodes).find(
    (n) => n.nodeType === Node.ELEMENT_NODE && (n as Element).localName === 'sectPr'
  ) as Element | undefined;

  const pgSz = sectPr?.getElementsByTagNameNS(W_NS, 'pgSz')[0];
  const pgMar = sectPr?.getElementsByTagNameNS(W_NS, 'pgMar')[0];
  const rawW = Number(pgSz?.getAttributeNS(W_NS, 'w') || pgSz?.getAttribute('w:w') || '0');
  const rawLeft = Number(
    pgMar?.getAttributeNS(W_NS, 'left') || pgMar?.getAttribute('w:left') || '0'
  );
  const rawRight = Number(
    pgMar?.getAttributeNS(W_NS, 'right') || pgMar?.getAttribute('w:right') || '0'
  );

  const { totalWidth, bookColWidth, originColWidth } = computeSourcesTableWidths(
    rawW,
    rawLeft,
    rawRight
  );
  const totalWidthStr = String(totalWidth);
  const bookColWidthStr = String(bookColWidth);
  const originColWidthStr = String(originColWidth);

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

  // 2. Heading Paragraph: «جدول المصادر» (strict OOXML CT_PPr order: bidi -> spacing -> jc)
  const headingP = xmlDoc.createElementNS(W_NS, 'w:p');
  const headingPPr = xmlDoc.createElementNS(W_NS, 'w:pPr');
  headingPPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:bidi'));
  const headingSpacing = xmlDoc.createElementNS(W_NS, 'w:spacing');
  headingSpacing.setAttributeNS(W_NS, 'w:after', '200');
  headingPPr.appendChild(headingSpacing);
  const headingJc = xmlDoc.createElementNS(W_NS, 'w:jc');
  headingJc.setAttributeNS(W_NS, 'w:val', 'start');
  headingPPr.appendChild(headingJc);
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
  tblW.setAttributeNS(W_NS, 'w:w', totalWidthStr);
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
  for (const colWidth of [bookColWidthStr, originColWidthStr]) {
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
    jc.setAttributeNS(W_NS, 'w:val', isHeader ? 'center' : 'start');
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

  const headerTr = xmlDoc.createElementNS(W_NS, 'w:tr');
  const headerTrPr = xmlDoc.createElementNS(W_NS, 'w:trPr');
  headerTrPr.appendChild(xmlDoc.createElementNS(W_NS, 'w:tblHeader'));
  headerTr.appendChild(headerTrPr);
  headerTr.appendChild(makeCell('اسم الكتاب', bookColWidthStr, true));
  headerTr.appendChild(makeCell('من أين حصلت عليه', originColWidthStr, true));
  tbl.appendChild(headerTr);

  for (const entry of sourcesTable) {
    const tr = xmlDoc.createElementNS(W_NS, 'w:tr');
    tr.appendChild(makeCell(entry.bookTitle, bookColWidthStr, false));
    tr.appendChild(makeCell(entry.obtainedFrom, originColWidthStr, false));
    tbl.appendChild(tr);
  }

  insertNode(tbl);
}
