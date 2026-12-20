import { UNSUPPORTED_COMPLEX_TAGS, W_NS } from './constants';
import { applyLotusLinotype14ToRPr, getParagraphText } from './xml-utils';

export interface ParagraphTextRunSpan {
  start: number;
  end: number;
  text: string;
  rPr: Element | null;
}

export interface ParagraphAnchorItem {
  offset: number;
  element: Element;
  isLeadingFootnoteRef: boolean;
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

/**
 * Conservatively detects unsupported complex Word XML structures inside a paragraph.
 * Simple mixed inline formatting (<w:rPr>: bold, italic, underline, color, font, size)
 * is intentionally ALLOWED and preserved at run-level granularity by extractParagraphRunLayout().
 */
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

/**
 * Extracts run-level inline formatting spans (<w:rPr>: bold, italic, color, fonts, sizes)
 * and standalone footnote/endnote anchors so rewrites preserve simple mixed formatting.
 */
export function extractParagraphRunLayout(
  xmlDoc: Document,
  pEl: Element,
  enforceLotusFont: boolean,
  enforceSize14: boolean
): {
  textSpans: ParagraphTextRunSpan[];
  anchors: ParagraphAnchorItem[];
  reconstructedText: string;
} {
  const textSpans: ParagraphTextRunSpan[] = [];
  const anchors: ParagraphAnchorItem[] = [];
  let cursor = 0;

  const directChildren = Array.from(pEl.childNodes);
  for (const child of directChildren) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    if (el.localName !== 'r') continue;

    const hasFootnoteRefTag = el.getElementsByTagNameNS(W_NS, 'footnoteRef').length > 0;
    const hasAnchorTag =
      hasFootnoteRefTag ||
      el.getElementsByTagNameNS(W_NS, 'footnoteReference').length > 0 ||
      el.getElementsByTagNameNS(W_NS, 'endnoteReference').length > 0;
    const text = getParagraphText(el);

    if (hasAnchorTag && !text) {
      anchors.push({
        offset: cursor,
        element: el.cloneNode(true) as Element,
        isLeadingFootnoteRef: hasFootnoteRefTag && cursor === 0,
      });
      continue;
    }

    if (text.length > 0) {
      const existingRPr = el.getElementsByTagNameNS(W_NS, 'rPr')[0] || null;
      const resolvedRPr = enforceLotusFont
        ? applyLotusLinotype14ToRPr(xmlDoc, existingRPr, enforceSize14)
        : existingRPr
          ? (existingRPr.cloneNode(true) as Element)
          : null;
      textSpans.push({
        start: cursor,
        end: cursor + text.length,
        text,
        rPr: resolvedRPr,
      });
      cursor += text.length;
    }
  }

  return {
    textSpans,
    anchors,
    reconstructedText: textSpans.map((s) => s.text).join(''),
  };
}

export function findRPrForOffset(
  textSpans: ParagraphTextRunSpan[],
  offset: number,
  fallbackRPr: Element | null
): Element | null {
  if (textSpans.length === 0) return fallbackRPr;
  for (const span of textSpans) {
    if (offset >= span.start && offset < span.end) {
      return span.rPr;
    }
  }
  if (offset <= 0) return textSpans[0].rPr;
  return textSpans[textSpans.length - 1].rPr;
}
