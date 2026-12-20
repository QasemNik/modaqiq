import { DocParagraph } from '@/lib/types';
import {
  RPR_ELEMENT_ORDER,
  UNSUPPORTED_COMPLEX_TAGS,
  W_NS,
  WORD_ID_TAG_NAMES,
  XML_NS,
} from './constants';

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function mapStyleLabel(styleName: string): {
  label: string;
  isHeading: boolean;
} {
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

export function getParagraphText(pEl: Element): string {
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

export function getParagraphStyle(pEl: Element): string {
  const pPr = pEl.getElementsByTagNameNS(W_NS, 'pPr')[0];
  if (!pPr) return 'Normal';
  const pStyle = pPr.getElementsByTagNameNS(W_NS, 'pStyle')[0];
  if (!pStyle) return 'Normal';
  return pStyle.getAttributeNS(W_NS, 'val') || pStyle.getAttribute('w:val') || 'Normal';
}

export function countWords(paragraphs: DocParagraph[]): number {
  return paragraphs.reduce((acc, p) => {
    const trimmed = p.rawText.trim();
    if (!trimmed) return acc;
    return acc + trimmed.split(/\s+/).length;
  }, 0);
}

export function isInsideAlternateContentFallback(pEl: Element): boolean {
  let cur: Node | null = pEl.parentNode;
  while (cur && cur.nodeType === Node.ELEMENT_NODE) {
    if ((cur as Element).localName === 'Fallback') {
      return true;
    }
    cur = cur.parentNode;
  }
  return false;
}

export function findTemplateRunProperties(pEl: Element): Element | null {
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

export function insertRPrChildInOrder(rPr: Element, child: Element) {
  const targetIdx = RPR_ELEMENT_ORDER.indexOf(child.localName);
  if (targetIdx === -1) {
    rPr.appendChild(child);
    return;
  }
  const children = Array.from(rPr.childNodes).filter(
    (n): n is Element => n.nodeType === Node.ELEMENT_NODE
  );
  for (const existing of children) {
    const existingIdx = RPR_ELEMENT_ORDER.indexOf(existing.localName);
    if (existingIdx !== -1 && existingIdx > targetIdx) {
      rPr.insertBefore(child, existing);
      return;
    }
  }
  rPr.appendChild(child);
}

export function applyLotusLinotype14ToRPr(
  xmlDoc: Document,
  rPr: Element | null,
  enforceSize14: boolean
): Element {
  const target = rPr
    ? (rPr.cloneNode(true) as Element)
    : xmlDoc.createElementNS(W_NS, 'w:rPr');
  let rFonts = target.getElementsByTagNameNS(W_NS, 'rFonts')[0];
  if (!rFonts) {
    rFonts = xmlDoc.createElementNS(W_NS, 'w:rFonts');
    insertRPrChildInOrder(target, rFonts);
  }
  for (const themeAttr of ['asciiTheme', 'hAnsiTheme', 'cstheme', 'eastAsiaTheme']) {
    rFonts.removeAttributeNS(W_NS, themeAttr);
    rFonts.removeAttribute(`w:${themeAttr}`);
    rFonts.removeAttribute(themeAttr);
  }
  rFonts.setAttributeNS(W_NS, 'w:ascii', 'Lotus Linotype');
  rFonts.setAttributeNS(W_NS, 'w:hAnsi', 'Lotus Linotype');
  rFonts.setAttributeNS(W_NS, 'w:cs', 'Lotus Linotype');

  if (enforceSize14) {
    let sz = target.getElementsByTagNameNS(W_NS, 'sz')[0];
    if (!sz) {
      sz = xmlDoc.createElementNS(W_NS, 'w:sz');
      insertRPrChildInOrder(target, sz);
    }
    sz.setAttributeNS(W_NS, 'w:val', '28'); // 14pt = 28 half-points per stylebook Page 4

    let szCs = target.getElementsByTagNameNS(W_NS, 'szCs')[0];
    if (!szCs) {
      szCs = xmlDoc.createElementNS(W_NS, 'w:szCs');
      insertRPrChildInOrder(target, szCs);
    }
    szCs.setAttributeNS(W_NS, 'w:val', '28');
  }

  return target;
}

export function detectUnsupportedParagraphStructures(pEl: Element): string[] {
  const reasons = new Set<string>();

  const allElements = Array.from(pEl.getElementsByTagName('*'));
  for (const el of allElements) {
    const local = el.localName;
    for (const rule of UNSUPPORTED_COMPLEX_TAGS) {
      if (local === rule.tag) {
        reasons.add(rule.label);
      }
    }
    if (local === 'bookmarkStart') {
      const name = el.getAttributeNS(W_NS, 'name') || el.getAttribute('w:name') || '';
      if (name && name !== '_GoBack' && !name.startsWith('_Hlk')) {
        reasons.add('إشارات مرجعية داخلية (Bookmarks)');
      }
    }
  }

  const directChildren = Array.from(pEl.childNodes);
  for (const child of directChildren) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    if (el.localName !== 'r') continue;

    const hasRef =
      el.getElementsByTagNameNS(W_NS, 'footnoteReference').length > 0 ||
      el.getElementsByTagNameNS(W_NS, 'endnoteReference').length > 0;
    const hasAnyTextTag = el.getElementsByTagNameNS(W_NS, 't').length > 0;

    if (hasRef && hasAnyTextTag) {
      reasons.add('إحالة هامش مدمجة داخل نفس مقطع النص');
    }
  }

  return Array.from(reasons);
}

export function createTextRun(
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
    const tabSegments = line.split('\t');
    tabSegments.forEach((seg, tabIdx) => {
      if (tabIdx > 0) {
        r.appendChild(xmlDoc.createElementNS(W_NS, 'w:tab'));
      }
      if (seg.length > 0 || tabSegments.length === 1) {
        const t = xmlDoc.createElementNS(W_NS, tagName);
        t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
        t.textContent = seg;
        r.appendChild(t);
      }
    });
  });
  return r;
}

export function findMaxExistingWordId(...docs: Array<Document | null>): number {
  let maxId = 99;
  for (const xmlDoc of docs) {
    if (!xmlDoc) continue;
    const allElements = Array.from(xmlDoc.getElementsByTagName('*'));
    for (const el of allElements) {
      if (!WORD_ID_TAG_NAMES.has(el.localName)) continue;
      const rawId = el.getAttributeNS(W_NS, 'id') || el.getAttribute('w:id') || el.getAttribute('id');
      if (!rawId) continue;
      const parsed = Number.parseInt(rawId, 10);
      if (Number.isFinite(parsed) && parsed > maxId) {
        maxId = parsed;
      }
    }
  }
  return maxId;
}

export function applyLotusLinotypeToStylesXml(stylesDoc: Document): boolean {
  let changed = false;

  const docDefaults = stylesDoc.getElementsByTagNameNS(W_NS, 'docDefaults')[0];
  if (docDefaults) {
    let rPrDefault = docDefaults.getElementsByTagNameNS(W_NS, 'rPrDefault')[0];
    if (!rPrDefault) {
      rPrDefault = stylesDoc.createElementNS(W_NS, 'w:rPrDefault');
      docDefaults.insertBefore(rPrDefault, docDefaults.firstChild);
    }
    const existingRPr = rPrDefault.getElementsByTagNameNS(W_NS, 'rPr')[0] || null;
    const updatedRPr = applyLotusLinotype14ToRPr(stylesDoc, existingRPr, true);
    if (existingRPr) {
      rPrDefault.replaceChild(updatedRPr, existingRPr);
    } else {
      rPrDefault.appendChild(updatedRPr);
    }
    changed = true;
  }

  const styles = Array.from(stylesDoc.getElementsByTagNameNS(W_NS, 'style'));
  for (const styleEl of styles) {
    const styleId =
      styleEl.getAttributeNS(W_NS, 'styleId') || styleEl.getAttribute('w:styleId') || '';
    const isDefault =
      styleEl.getAttributeNS(W_NS, 'default') === '1' ||
      styleEl.getAttribute('w:default') === '1';
    const isNormal = styleId.toLowerCase() === 'normal' || isDefault;
    const isFootnote = styleId.toLowerCase().includes('footnote');
    if (!isNormal && !isFootnote) continue;

    const existingRPr =
      Array.from(styleEl.childNodes).find(
        (n): n is Element =>
          n.nodeType === Node.ELEMENT_NODE && (n as Element).localName === 'rPr'
      ) || null;
    const updatedRPr = applyLotusLinotype14ToRPr(stylesDoc, existingRPr, isNormal);
    if (existingRPr) {
      styleEl.replaceChild(updatedRPr, existingRPr);
    } else {
      styleEl.appendChild(updatedRPr);
    }
    changed = true;
  }

  return changed;
}
