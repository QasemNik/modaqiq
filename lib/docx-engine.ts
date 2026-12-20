import JSZip from 'jszip';
import {
  DocParagraph,
  EditorialDocument,
  ExportMode,
  SourceTableEntry,
} from './types';
import {
  COMMENTS_CONTENT_TYPE,
  COMMENTS_REL_TYPE,
  CT_NS,
  DocxCommentInput,
  DocxExportResult,
  MAX_DOCX_FILE_BYTES,
  MAX_XML_STRING_LENGTH,
  RELS_NS,
  SkippedComplexParagraph,
  W_NS,
  XML_NS,
  ZIP_DEFLATE_OPTIONS,
} from './docx/constants';
import {
  ArabicDiffPart,
  diffArabicTokens,
  tokenizeArabicForDiff,
} from './docx/diff';
import {
  applyLotusLinotype14ToRPr,
  applyLotusLinotypeToStylesXml,
  countWords,
  createTextRun,
  detectUnsupportedParagraphStructures,
  escapeXml,
  findMaxExistingWordId,
  findTemplateRunProperties,
  getParagraphStyle,
  getParagraphText,
  insertRPrChildInOrder,
  isInsideAlternateContentFallback,
  mapStyleLabel,
} from './docx/xml-utils';
import { appendSourcesTableToDocumentXml } from './docx/sources-table';
import { buildDocxBufferFromOcrPages } from './docx/ocr-builder';

export {
  MAX_DOCX_FILE_BYTES,
  tokenizeArabicForDiff,
  diffArabicTokens,
  buildDocxBufferFromOcrPages,
};
export type {
  ArabicDiffPart,
  DocxCommentInput,
  SkippedComplexParagraph,
  DocxExportResult,
};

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
  let pendingEmptyXmlIndices: number[] = [];
  let hasSeenBodyParagraph = false;

  const isRemovableEmptyParagraph = (pEl: Element): boolean => {
    const parentLocal = pEl.parentNode
      ? (pEl.parentNode as Element).localName
      : '';
    // Only collapse empty paragraphs directly inside <w:body> (never inside table cells or text boxes)
    if (parentLocal !== 'body') return false;
    if (
      pEl.getElementsByTagNameNS(W_NS, 'drawing').length > 0 ||
      pEl.getElementsByTagNameNS(W_NS, 'pict').length > 0 ||
      pEl.getElementsByTagNameNS(W_NS, 'object').length > 0 ||
      pEl.getElementsByTagNameNS(W_NS, 'sectPr').length > 0 ||
      pEl.getElementsByTagNameNS(W_NS, 'br').length > 0
    ) {
      return false;
    }
    return true;
  };

  bodyParagraphs.forEach((pEl, idx) => {
    if (isInsideAlternateContentFallback(pEl)) {
      return;
    }
    const rawText = getParagraphText(pEl);
    if (!rawText.trim()) {
      if (hasSeenBodyParagraph && isRemovableEmptyParagraph(pEl)) {
        pendingEmptyXmlIndices.push(idx);
      }
      return;
    }
    hasSeenBodyParagraph = true;
    const styleName = getParagraphStyle(pEl);
    const { label, isHeading } = mapStyleLabel(styleName);
    const extraEmptyBeforeXmlIndices =
      pendingEmptyXmlIndices.length > 0 ? [...pendingEmptyXmlIndices] : undefined;
    pendingEmptyXmlIndices = [];

    paragraphs.push({
      id: `doc-p-${idx}`,
      xmlIndex: idx,
      sourcePart: 'document',
      styleName,
      styleLabel: label,
      isHeading,
      rawText,
      editedText: rawText,
      extraEmptyBeforeXmlIndices,
    });
  });

  let footnoteCount = 0;
  const footnotesXmlFile = zip.file('word/footnotes.xml');
  if (footnotesXmlFile) {
    const fnXmlText = await footnotesXmlFile.async('string');
    if (fnXmlText.length > MAX_XML_STRING_LENGTH) {
      throw new Error(
        'حجم بنية الحواشي (word/footnotes.xml) أكبر من الحد الآمن للمعالجة داخل المتصفح؛ تم إيقاف التحميل لمنع تجاهل الحواشي.'
      );
    }
    const fnXml = parser.parseFromString(fnXmlText, 'application/xml');
    if (fnXml.getElementsByTagName('parsererror').length > 0) {
      throw new Error(
        'فشل تحليل بنية الحواشي (word/footnotes.xml) داخل ملف Word؛ قد تكون الحواشي تالفة.'
      );
    }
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

  // Parse word/endnotes.xml (پی‌نوشت‌های انتهای کتاب / الحواشي الختامية)
  const endnotesXmlFile = zip.file('word/endnotes.xml');
  if (endnotesXmlFile) {
    const enXmlText = await endnotesXmlFile.async('string');
    if (enXmlText.length > MAX_XML_STRING_LENGTH) {
      throw new Error(
        'حجم بنية الحواشي الختامية (word/endnotes.xml) أكبر من الحد الآمن للمعالجة داخل المتصفح؛ تم إيقاف التحميل لمنع تجاهل الحواشي.'
      );
    }
    const enXml = parser.parseFromString(enXmlText, 'application/xml');
    if (enXml.getElementsByTagName('parsererror').length > 0) {
      throw new Error(
        'فشل تحليل بنية الحواشي الختامية (word/endnotes.xml) داخل ملف Word.'
      );
    }
    const enNodes = Array.from(enXml.getElementsByTagNameNS(W_NS, 'endnote'));
    let globalEnPIdx = 0;
    for (const enNode of enNodes) {
      const enId = enNode.getAttributeNS(W_NS, 'id') || enNode.getAttribute('w:id') || '';
      const enType = enNode.getAttributeNS(W_NS, 'type') || enNode.getAttribute('w:type') || '';
      if (enType === 'separator' || enType === 'continuationSeparator' || Number(enId) <= 0) {
        const skipPs = enNode.getElementsByTagNameNS(W_NS, 'p');
        globalEnPIdx += skipPs.length;
        continue;
      }
      const enPs = Array.from(enNode.getElementsByTagNameNS(W_NS, 'p'));
      for (const pEl of enPs) {
        const rawText = getParagraphText(pEl);
        if (rawText.trim()) {
          footnoteCount++;
          paragraphs.push({
            id: `en-p-${globalEnPIdx}`,
            xmlIndex: globalEnPIdx,
            sourcePart: 'endnotes',
            footnoteId: enId,
            styleName: 'EndnoteText',
            styleLabel: `حاشية ختامية (${enId})`,
            isHeading: false,
            rawText,
            editedText: rawText,
          });
        }
        globalEnPIdx++;
      }
    }
  }

  // Parse word/header*.xml and word/footer*.xml (سرصفحه و پاصفحه / الرؤوس والتذييلات)
  const headerFooterPaths = Object.keys(zip.files)
    .filter((name) => /^word\/(header|footer)\d+\.xml$/i.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  for (const partPath of headerFooterPaths) {
    const hfFile = zip.file(partPath);
    if (!hfFile) continue;
    const hfXmlText = await hfFile.async('string');
    if (hfXmlText.length > MAX_XML_STRING_LENGTH) continue;
    const hfXml = parser.parseFromString(hfXmlText, 'application/xml');
    if (hfXml.getElementsByTagName('parsererror').length > 0) continue;
    const isHeader = /\/header\d+\.xml$/i.test(partPath);
    const numMatch = partPath.match(/(\d+)\.xml$/);
    const partNum = numMatch?.[1] ?? '';
    const hfPs = Array.from(hfXml.getElementsByTagNameNS(W_NS, 'p'));
    hfPs.forEach((pEl, pIdx) => {
      const rawText = getParagraphText(pEl);
      if (!rawText.trim()) return;
      paragraphs.push({
        id: `hf-${isHeader ? 'h' : 'f'}${partNum}-p-${pIdx}`,
        xmlIndex: pIdx,
        sourcePart: 'headers_footers',
        xmlPartPath: partPath,
        styleName: isHeader ? 'Header' : 'Footer',
        styleLabel: isHeader
          ? `رأس الصفحة (${partNum})`
          : `تذييل الصفحة (${partNum})`,
        isHeading: false,
        rawText,
        editedText: rawText,
      });
    });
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

interface ParagraphTextRunSpan {
  start: number;
  end: number;
  text: string;
  rPr: Element | null;
}

interface ParagraphAnchorItem {
  offset: number;
  element: Element;
  isLeadingFootnoteRef: boolean;
}

function extractParagraphRunLayout(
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

function findRPrForOffset(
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

/**
 * Rewrites a Word paragraph XML node at run-level granularity, preserving:
 * - Per-run inline formatting (<w:rPr>: bold, color, fonts, sizes) on all unchanged & edited spans
 * - Mid-paragraph and trailing <w:footnoteReference> / <w:endnoteReference> / <w:footnoteRef> anchors
 * - Clean Arabic-diacritic-aware Track Changes (<w:ins> / <w:del>)
 */
function rewriteParagraphXml(
  xmlDoc: Document,
  pEl: Element,
  rawText: string,
  editedText: string,
  mode: ExportMode,
  revisionCounter: { nextId: number },
  isoTimestamp: string,
  enforceLotusFont: boolean,
  enforceSize14: boolean
) {
  let fallbackRPr = findTemplateRunProperties(pEl);
  if (enforceLotusFont) {
    fallbackRPr = applyLotusLinotype14ToRPr(xmlDoc, fallbackRPr, enforceSize14);
  }

  const layout = extractParagraphRunLayout(
    xmlDoc,
    pEl,
    enforceLotusFont,
    enforceSize14
  );
  const canUseRunLayout =
    layout.textSpans.length > 0 && layout.reconstructedText === rawText;

  const pPr = Array.from(pEl.childNodes).find(
    (n) => n.nodeType === Node.ELEMENT_NODE && (n as Element).localName === 'pPr'
  );

  while (pEl.firstChild) {
    pEl.removeChild(pEl.firstChild);
  }
  if (pPr) {
    pEl.appendChild(pPr);
  }

  const anchors = layout.anchors;
  let nextAnchorIdx = 0;

  const emitAnchorsUpTo = (maxOffset: number, includeEqual: boolean) => {
    while (nextAnchorIdx < anchors.length) {
      const a = anchors[nextAnchorIdx];
      if (includeEqual ? a.offset <= maxOffset : a.offset < maxOffset) {
        pEl.appendChild(a.element);
        nextAnchorIdx++;
      } else {
        break;
      }
    }
  };

  // Emit leading <w:footnoteRef/> (at offset 0) first
  while (
    nextAnchorIdx < anchors.length &&
    anchors[nextAnchorIdx].isLeadingFootnoteRef
  ) {
    pEl.appendChild(anchors[nextAnchorIdx].element);
    nextAnchorIdx++;
  }

  const emitRawSliceWithOriginalRuns = (
    sliceStart: number,
    sliceEnd: number,
    kind: 'normal' | 'del'
  ) => {
    if (sliceEnd <= sliceStart) return;

    if (!canUseRunLayout) {
      const textSlice = rawText.slice(sliceStart, sliceEnd);
      if (kind === 'del') {
        const del = xmlDoc.createElementNS(W_NS, 'w:del');
        del.setAttributeNS(W_NS, 'w:id', String(revisionCounter.nextId++));
        del.setAttributeNS(W_NS, 'w:author', 'مدقّق (Modaqiq)');
        del.setAttributeNS(W_NS, 'w:date', isoTimestamp);
        del.appendChild(createTextRun(xmlDoc, textSlice, fallbackRPr, true));
        pEl.appendChild(del);
      } else {
        pEl.appendChild(createTextRun(xmlDoc, textSlice, fallbackRPr, false));
      }
      return;
    }

    let pos = sliceStart;
    for (const span of layout.textSpans) {
      if (span.end <= pos) continue;
      if (span.start >= sliceEnd) break;

      const subStart = Math.max(pos, span.start);
      const subEnd = Math.min(sliceEnd, span.end);

      // Emit any mid-slice anchor that sits strictly inside the unchanged run boundary
      emitAnchorsUpTo(subStart, true);

      // If an anchor sits inside (subStart, subEnd), split around it
      let segPos = subStart;
      while (segPos < subEnd) {
        let nextSplit = subEnd;
        if (
          nextAnchorIdx < anchors.length &&
          anchors[nextAnchorIdx].offset > segPos &&
          anchors[nextAnchorIdx].offset < subEnd
        ) {
          nextSplit = anchors[nextAnchorIdx].offset;
        }
        const chunkText = rawText.slice(segPos, nextSplit);
        if (chunkText) {
          if (kind === 'del') {
            const del = xmlDoc.createElementNS(W_NS, 'w:del');
            del.setAttributeNS(W_NS, 'w:id', String(revisionCounter.nextId++));
            del.setAttributeNS(W_NS, 'w:author', 'مدقّق (Modaqiq)');
            del.setAttributeNS(W_NS, 'w:date', isoTimestamp);
            del.appendChild(createTextRun(xmlDoc, chunkText, span.rPr, true));
            pEl.appendChild(del);
          } else {
            pEl.appendChild(createTextRun(xmlDoc, chunkText, span.rPr, false));
          }
        }
        segPos = nextSplit;
        if (segPos < subEnd) {
          emitAnchorsUpTo(segPos, true);
        }
      }

      pos = subEnd;
    }
  };

  const diffParts = diffArabicTokens(rawText, editedText);
  let rawCursor = 0;

  for (let i = 0; i < diffParts.length; i++) {
    const part = diffParts[i];
    if (!part.value) continue;

    if (!part.added && !part.removed) {
      // Unchanged segment: emit any anchors positioned at or before rawCursor, then emit runs
      emitAnchorsUpTo(rawCursor, true);
      const sliceEnd = rawCursor + part.value.length;
      emitRawSliceWithOriginalRuns(rawCursor, sliceEnd, 'normal');
      rawCursor = sliceEnd;
      continue;
    }

    if (part.removed) {
      // Emit anchors attached to the preceding word (offset <= rawCursor) before deletion
      emitAnchorsUpTo(rawCursor, true);
      const sliceEnd = rawCursor + part.value.length;
      if (mode === 'track_changes') {
        emitRawSliceWithOriginalRuns(rawCursor, sliceEnd, 'del');
      }
      rawCursor = sliceEnd;
      // Note: anchors positioned right at sliceEnd stay deferred until after an immediately
      // following insertion so e.g. «عليه السلام[1]» -> «(ع)[1]» keeps [1] right after (ع)!
      const nextPart = diffParts[i + 1];
      if (!nextPart || !nextPart.added) {
        emitAnchorsUpTo(rawCursor, true);
      } else {
        emitAnchorsUpTo(rawCursor, false);
      }
      continue;
    }

    if (part.added) {
      // Inherit formatting from the replaced/preceding run
      const styleOffset = rawCursor > 0 ? rawCursor - 1 : 0;
      const runRPr = canUseRunLayout
        ? findRPrForOffset(layout.textSpans, styleOffset, fallbackRPr)
        : fallbackRPr;

      if (mode === 'track_changes') {
        const ins = xmlDoc.createElementNS(W_NS, 'w:ins');
        ins.setAttributeNS(W_NS, 'w:id', String(revisionCounter.nextId++));
        ins.setAttributeNS(W_NS, 'w:author', 'مدقّق (Modaqiq)');
        ins.setAttributeNS(W_NS, 'w:date', isoTimestamp);
        ins.appendChild(createTextRun(xmlDoc, part.value, runRPr, false));
        pEl.appendChild(ins);
      } else {
        pEl.appendChild(createTextRun(xmlDoc, part.value, runRPr, false));
      }
      // Now emit any anchor that was sitting right at rawCursor
      emitAnchorsUpTo(rawCursor, true);
    }
  }

  // Emit any remaining trailing anchors
  emitAnchorsUpTo(Number.POSITIVE_INFINITY, true);
}

function createRtlCommentParagraph(
  commentsDoc: Document,
  text: string,
  bold = false
): Element {
  const p = commentsDoc.createElementNS(W_NS, 'w:p');
  const pPr = commentsDoc.createElementNS(W_NS, 'w:pPr');
  pPr.appendChild(commentsDoc.createElementNS(W_NS, 'w:bidi'));
  p.appendChild(pPr);

  const r = commentsDoc.createElementNS(W_NS, 'w:r');
  const rPr = commentsDoc.createElementNS(W_NS, 'w:rPr');
  if (bold) {
    rPr.appendChild(commentsDoc.createElementNS(W_NS, 'w:b'));
    rPr.appendChild(commentsDoc.createElementNS(W_NS, 'w:bCs'));
  }
  rPr.appendChild(commentsDoc.createElementNS(W_NS, 'w:rtl'));
  r.appendChild(rPr);

  const t = commentsDoc.createElementNS(W_NS, 'w:t');
  t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
  t.textContent = text;
  r.appendChild(t);
  p.appendChild(r);
  return p;
}

function attachCommentAnchorsToParagraph(
  xmlDoc: Document,
  targetP: Element,
  commentId: string,
  targetText: string,
  footnoteIdToAnchor?: string
): boolean {
  if (!targetP.parentNode) return false;

  const rangeStart = xmlDoc.createElementNS(W_NS, 'w:commentRangeStart');
  rangeStart.setAttributeNS(W_NS, 'w:id', commentId);

  const rangeEnd = xmlDoc.createElementNS(W_NS, 'w:commentRangeEnd');
  rangeEnd.setAttributeNS(W_NS, 'w:id', commentId);

  const refRun = xmlDoc.createElementNS(W_NS, 'w:r');
  const refRPr = xmlDoc.createElementNS(W_NS, 'w:rPr');
  const refStyle = xmlDoc.createElementNS(W_NS, 'w:rStyle');
  refStyle.setAttributeNS(W_NS, 'w:val', 'CommentReference');
  refRPr.appendChild(refStyle);
  refRun.appendChild(refRPr);
  const commentRef = xmlDoc.createElementNS(W_NS, 'w:commentReference');
  commentRef.setAttributeNS(W_NS, 'w:id', commentId);
  refRun.appendChild(commentRef);

  const directChildren = Array.from(targetP.childNodes).filter(
    (n): n is Element => n.nodeType === Node.ELEMENT_NODE
  );

  // If anchoring a footnote warning onto its footnoteReference in document.xml
  if (footnoteIdToAnchor) {
    const fnRefRun = directChildren.find((el) => {
      if (el.localName !== 'r') return false;
      const refs = Array.from(el.getElementsByTagNameNS(W_NS, 'footnoteReference'));
      return refs.some(
        (r) =>
          (r.getAttributeNS(W_NS, 'id') || r.getAttribute('w:id') || '') ===
          footnoteIdToAnchor
      );
    });
    if (fnRefRun) {
      targetP.insertBefore(rangeStart, fnRefRun);
      const afterFnRef = fnRefRun.nextSibling;
      targetP.insertBefore(rangeEnd, afterFnRef);
      targetP.insertBefore(refRun, afterFnRef);
      return true;
    }
  }

  // Try to wrap the exact direct <w:r> containing targetText for precise Word highlight
  const cleanTarget = targetText.trim();
  if (cleanTarget) {
    const matchingRun = directChildren.find(
      (el) => el.localName === 'r' && getParagraphText(el).includes(cleanTarget)
    );
    if (matchingRun) {
      targetP.insertBefore(rangeStart, matchingRun);
      const afterRun = matchingRun.nextSibling;
      targetP.insertBefore(rangeEnd, afterRun);
      targetP.insertBefore(refRun, afterRun);
      return true;
    }
  }

  // Fallback: wrap the paragraph's content runs cleanly right after <w:pPr>
  const firstContentNode = directChildren.find((el) => el.localName !== 'pPr') ?? null;
  if (firstContentNode) {
    targetP.insertBefore(rangeStart, firstContentNode);
  } else {
    targetP.appendChild(rangeStart);
  }
  targetP.appendChild(rangeEnd);
  targetP.appendChild(refRun);
  return true;
}

async function ensureCommentsRegisteredInPackage(
  zip: JSZip,
  parser: DOMParser,
  serializer: XMLSerializer
): Promise<void> {
  // 1. Register /word/comments.xml in [Content_Types].xml
  const ctFile = zip.file('[Content_Types].xml');
  if (ctFile) {
    const ctStr = await ctFile.async('string');
    if (ctStr.length <= MAX_XML_STRING_LENGTH) {
      const ctDoc = parser.parseFromString(ctStr, 'application/xml');
      if (ctDoc.getElementsByTagName('parsererror').length === 0) {
        const typesRoot = ctDoc.documentElement;
        const overrides = Array.from(ctDoc.getElementsByTagName('*')).filter(
          (el) => el.localName === 'Override'
        );
        const alreadyRegistered = overrides.some(
          (el) => (el.getAttribute('PartName') || '').toLowerCase() === '/word/comments.xml'
        );
        if (!alreadyRegistered && typesRoot) {
          const overrideEl = ctDoc.createElementNS(
            typesRoot.namespaceURI || CT_NS,
            'Override'
          );
          overrideEl.setAttribute('PartName', '/word/comments.xml');
          overrideEl.setAttribute('ContentType', COMMENTS_CONTENT_TYPE);
          typesRoot.appendChild(overrideEl);
          zip.file('[Content_Types].xml', serializer.serializeToString(ctDoc));
        }
      }
    }
  }

  // 2. Register comments.xml relationship in word/_rels/document.xml.rels
  const relsPath = 'word/_rels/document.xml.rels';
  const relsFile = zip.file(relsPath);
  if (relsFile) {
    const relsStr = await relsFile.async('string');
    if (relsStr.length <= MAX_XML_STRING_LENGTH) {
      const relsDoc = parser.parseFromString(relsStr, 'application/xml');
      if (relsDoc.getElementsByTagName('parsererror').length === 0) {
        const relsRoot = relsDoc.documentElement;
        const rels = Array.from(relsDoc.getElementsByTagName('*')).filter(
          (el) => el.localName === 'Relationship'
        );
        const alreadyLinked = rels.some(
          (el) => el.getAttribute('Type') === COMMENTS_REL_TYPE
        );
        if (!alreadyLinked && relsRoot) {
          let maxRIdNum = 10;
          for (const rel of rels) {
            const id = rel.getAttribute('Id') || '';
            const m = /^rId(\d+)$/i.exec(id);
            if (m) {
              const n = Number.parseInt(m[1], 10);
              if (Number.isFinite(n) && n > maxRIdNum) maxRIdNum = n;
            }
          }
          const relEl = relsDoc.createElementNS(
            relsRoot.namespaceURI || RELS_NS,
            'Relationship'
          );
          relEl.setAttribute('Id', `rId${maxRIdNum + 1}`);
          relEl.setAttribute('Type', COMMENTS_REL_TYPE);
          relEl.setAttribute('Target', 'comments.xml');
          relsRoot.appendChild(relEl);
          zip.file(relsPath, serializer.serializeToString(relsDoc));
        }
      }
    }
  }
}

const SETTINGS_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml';
const SETTINGS_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings';

async function ensureSettingsRegisteredInPackage(
  zip: JSZip,
  parser: DOMParser,
  serializer: XMLSerializer
): Promise<void> {
  const ctFile = zip.file('[Content_Types].xml');
  if (ctFile) {
    const ctStr = await ctFile.async('string');
    if (ctStr.length <= MAX_XML_STRING_LENGTH) {
      const ctDoc = parser.parseFromString(ctStr, 'application/xml');
      if (ctDoc.getElementsByTagName('parsererror').length === 0) {
        const typesRoot = ctDoc.documentElement;
        const overrides = Array.from(ctDoc.getElementsByTagName('*')).filter(
          (el) => el.localName === 'Override'
        );
        const alreadyRegistered = overrides.some(
          (el) => (el.getAttribute('PartName') || '').toLowerCase() === '/word/settings.xml'
        );
        if (!alreadyRegistered && typesRoot) {
          const overrideEl = ctDoc.createElementNS(
            typesRoot.namespaceURI || CT_NS,
            'Override'
          );
          overrideEl.setAttribute('PartName', '/word/settings.xml');
          overrideEl.setAttribute('ContentType', SETTINGS_CONTENT_TYPE);
          typesRoot.appendChild(overrideEl);
          zip.file('[Content_Types].xml', serializer.serializeToString(ctDoc));
        }
      }
    }
  }

  const relsPath = 'word/_rels/document.xml.rels';
  const relsFile = zip.file(relsPath);
  if (relsFile) {
    const relsStr = await relsFile.async('string');
    if (relsStr.length <= MAX_XML_STRING_LENGTH) {
      const relsDoc = parser.parseFromString(relsStr, 'application/xml');
      if (relsDoc.getElementsByTagName('parsererror').length === 0) {
        const relsRoot = relsDoc.documentElement;
        const rels = Array.from(relsDoc.getElementsByTagName('*')).filter(
          (el) => el.localName === 'Relationship'
        );
        const alreadyLinked = rels.some(
          (el) => el.getAttribute('Type') === SETTINGS_REL_TYPE
        );
        if (!alreadyLinked && relsRoot) {
          let maxRIdNum = 10;
          for (const rel of rels) {
            const id = rel.getAttribute('Id') || '';
            const m = /^rId(\d+)$/i.exec(id);
            if (m) {
              const n = Number.parseInt(m[1], 10);
              if (Number.isFinite(n) && n > maxRIdNum) maxRIdNum = n;
            }
          }
          const relEl = relsDoc.createElementNS(
            relsRoot.namespaceURI || RELS_NS,
            'Relationship'
          );
          relEl.setAttribute('Id', `rId${maxRIdNum + 1}`);
          relEl.setAttribute('Type', SETTINGS_REL_TYPE);
          relEl.setAttribute('Target', 'settings.xml');
          relsRoot.appendChild(relEl);
          zip.file(relsPath, serializer.serializeToString(relsDoc));
        }
      }
    }
  }
}

export async function exportEditedDocxWithReport(
  doc: EditorialDocument,
  mode: ExportMode,
  enforceLotusFont = false,
  sourcesTableToAppend?: SourceTableEntry[],
  emptyParagraphIndicesToRemove?: Set<number>,
  skipComplexParagraphs = true,
  commentsToEmbed?: DocxCommentInput[]
): Promise<DocxExportResult> {
  const zip = await JSZip.loadAsync(doc.originalBuffer.slice(0));
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  const isoTimestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  // 1. Validate & update word/document.xml
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('لم يتم العثور على word/document.xml داخل ملف Word الأصلي.');
  }

  const xmlStr = await docFile.async('string');
  if (xmlStr.length > MAX_XML_STRING_LENGTH) {
    throw new Error('حجم XML المستند يتجاوز الحد الآمن للتصدير.');
  }
  const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
  if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('تعذّر تحليل بنية word/document.xml أثناء التصدير.');
  }
  const pElements = Array.from(xmlDoc.getElementsByTagNameNS(W_NS, 'p'));

  // 2. Load word/footnotes.xml upfront if footnotes were modified or font enforcement is enabled
  const fnFile = zip.file('word/footnotes.xml');
  const allFootnotes = doc.paragraphs.filter((p) => p.sourcePart === 'footnotes');
  const modifiedFootnotes = allFootnotes.filter((p) => p.rawText !== p.editedText);
  let fnXmlDoc: Document | null = null;
  let fnPElements: Element[] = [];
  if (fnFile && (modifiedFootnotes.length > 0 || enforceLotusFont)) {
    const fnXmlStr = await fnFile.async('string');
    if (fnXmlStr.length > MAX_XML_STRING_LENGTH) {
      throw new Error(
        'حجم بنية الحواشي (word/footnotes.xml) يتجاوز الحد الآمن؛ تم إيقاف التصدير منعاً لتجاهل الحواشي.'
      );
    }
    fnXmlDoc = parser.parseFromString(fnXmlStr, 'application/xml');
    if (fnXmlDoc.getElementsByTagName('parsererror').length > 0) {
      throw new Error('تعذّر تحليل بنية word/footnotes.xml أثناء التصدير.');
    }
    fnPElements = Array.from(fnXmlDoc.getElementsByTagNameNS(W_NS, 'p'));
  }

  // 2a-2. Load word/endnotes.xml upfront if endnotes were modified or font enforcement is enabled
  const enFile = zip.file('word/endnotes.xml');
  const allEndnotes = doc.paragraphs.filter((p) => p.sourcePart === 'endnotes');
  const modifiedEndnotes = allEndnotes.filter((p) => p.rawText !== p.editedText);
  let enXmlDoc: Document | null = null;
  let enPElements: Element[] = [];
  if (enFile && (modifiedEndnotes.length > 0 || enforceLotusFont)) {
    const enXmlStr = await enFile.async('string');
    if (enXmlStr.length > MAX_XML_STRING_LENGTH) {
      throw new Error(
        'حجم بنية الحواشي الختامية (word/endnotes.xml) يتجاوز الحد الآمن؛ تم إيقاف التصدير منعاً لتجاهل الحواشي.'
      );
    }
    enXmlDoc = parser.parseFromString(enXmlStr, 'application/xml');
    if (enXmlDoc.getElementsByTagName('parsererror').length > 0) {
      throw new Error('تعذّر تحليل بنية word/endnotes.xml أثناء التصدير.');
    }
    enPElements = Array.from(enXmlDoc.getElementsByTagNameNS(W_NS, 'p'));
  }

  // 2a-3. Load modified or font-enforced header/footer XML parts
  const allHeadersFooters = doc.paragraphs.filter(
    (p) => p.sourcePart === 'headers_footers' && p.xmlPartPath
  );
  const hfDocsMap = new Map<
    string,
    { xmlDoc: Document; pElements: Element[]; hasChanges: boolean }
  >();
  const hfPathsNeeded = new Set<string>();
  for (const p of allHeadersFooters) {
    if (p.xmlPartPath && (p.rawText !== p.editedText || enforceLotusFont)) {
      hfPathsNeeded.add(p.xmlPartPath);
    }
  }
  for (const partPath of hfPathsNeeded) {
    const partFile = zip.file(partPath);
    if (!partFile) continue;
    const partStr = await partFile.async('string');
    if (partStr.length > MAX_XML_STRING_LENGTH) continue;
    const partXmlDoc = parser.parseFromString(partStr, 'application/xml');
    if (partXmlDoc.getElementsByTagName('parsererror').length > 0) continue;
    hfDocsMap.set(partPath, {
      xmlDoc: partXmlDoc,
      pElements: Array.from(partXmlDoc.getElementsByTagNameNS(W_NS, 'p')),
      hasChanges: false,
    });
  }

  // 2b. Load existing word/comments.xml if present & comments will be embedded
  let existingCommentsDoc: Document | null = null;
  const existingCommentsFile = zip.file('word/comments.xml');
  if (commentsToEmbed && commentsToEmbed.length > 0 && existingCommentsFile) {
    const commentsStr = await existingCommentsFile.async('string');
    if (commentsStr.length <= MAX_XML_STRING_LENGTH) {
      const parsedComments = parser.parseFromString(commentsStr, 'application/xml');
      if (parsedComments.getElementsByTagName('parsererror').length === 0) {
        existingCommentsDoc = parsedComments;
      }
    }
  }

  // Initialize revision/comment ID counter strictly above any existing w:id to prevent collisions
  const revisionCounter = {
    nextId:
      findMaxExistingWordId(
        xmlDoc,
        fnXmlDoc,
        enXmlDoc,
        existingCommentsDoc,
        ...Array.from(hfDocsMap.values()).map((entry) => entry.xmlDoc)
      ) + 1,
  };

  // 3. Conservative pre-flight safety check: identify modified paragraphs with unsupported complex Word XML
  const blockedReasons = new Set<string>();
  const blockedParagraphIds = new Set<string>();
  const skippedParagraphs: SkippedComplexParagraph[] = [];

  doc.paragraphs.forEach((p, paraIdx) => {
    if (p.rawText === p.editedText) return;
    let targetEl: Element | undefined;
    if (p.sourcePart === 'footnotes') {
      targetEl = fnPElements[p.xmlIndex];
    } else if (p.sourcePart === 'endnotes') {
      targetEl = enPElements[p.xmlIndex];
    } else if (p.sourcePart === 'headers_footers' && p.xmlPartPath) {
      targetEl = hfDocsMap.get(p.xmlPartPath)?.pElements[p.xmlIndex];
    } else {
      targetEl = pElements[p.xmlIndex];
    }
    if (!targetEl) return;

    const reasons = detectUnsupportedParagraphStructures(targetEl);
    if (reasons.length > 0) {
      blockedParagraphIds.add(p.id);
      for (const r of reasons) blockedReasons.add(r);
      skippedParagraphs.push({
        paragraphId: p.id,
        paragraphOrder: paraIdx + 1,
        sourcePart: p.sourcePart,
        styleLabel: p.styleLabel,
        reasons,
        rawSnippet: p.rawText,
        editedSnippet: p.editedText,
      });
    }
  });

  if (blockedParagraphIds.size > 0 && !skipComplexParagraphs) {
    const reasonSummary = Array.from(blockedReasons).slice(0, 3).join('، ');
    throw new Error(
      `تم إيقاف تصدير ملف Word احترازياً لحماية بنية المستند: تحتوي ${blockedParagraphIds.size} فقرة معدّلة على تراكيب Word معقّدة قد تتضرّر عند إعادة الكتابة (${reasonSummary}). يمكنك مراجعة التعديلات أو تصدير «تقرير التدقيق وجدول المصادر (HTML)» بأمان.`
    );
  }

  // 4. Rewrite verified body paragraphs (preserving per-run formatting & mid-paragraph footnotes;
  //    safely leaving complex paragraphs untouched when skipComplexParagraphs is enabled)
  let modifiedParagraphsCount = 0;

  for (const p of doc.paragraphs) {
    if (p.sourcePart !== 'document') continue;
    const targetEl = pElements[p.xmlIndex];
    if (!targetEl) continue;

    const isComplexSkipped = blockedParagraphIds.has(p.id);
    if (p.rawText !== p.editedText && !isComplexSkipped) {
      rewriteParagraphXml(
        xmlDoc,
        targetEl,
        p.rawText,
        p.editedText,
        mode,
        revisionCounter,
        isoTimestamp,
        enforceLotusFont,
        !p.isHeading
      );
      modifiedParagraphsCount++;
    } else if (enforceLotusFont && !isComplexSkipped) {
      // Apply Lotus Linotype 14pt even on unmodified body paragraphs when requested
      const runs = Array.from(targetEl.getElementsByTagNameNS(W_NS, 'r'));
      for (const r of runs) {
        if (r.getElementsByTagNameNS(W_NS, 't').length === 0) continue;
        const existingRPr = r.getElementsByTagNameNS(W_NS, 'rPr')[0] || null;
        const updatedRPr = applyLotusLinotype14ToRPr(xmlDoc, existingRPr, !p.isHeading);
        if (existingRPr) {
          r.replaceChild(updatedRPr, existingRPr);
        } else {
          r.insertBefore(updatedRPr, r.firstChild);
        }
      }
    }
  }

  // 4b. Safely remove accepted extra empty paragraphs (consecutive Enters)
  if (emptyParagraphIndicesToRemove && emptyParagraphIndicesToRemove.size > 0) {
    for (const emptyIdx of emptyParagraphIndicesToRemove) {
      const emptyEl = pElements[emptyIdx];
      if (!emptyEl || !emptyEl.parentNode) continue;
      const parentLocal = (emptyEl.parentNode as Element).localName;
      if (parentLocal !== 'body') continue;
      if (getParagraphText(emptyEl).trim().length > 0) continue;
      if (
        emptyEl.getElementsByTagNameNS(W_NS, 'drawing').length > 0 ||
        emptyEl.getElementsByTagNameNS(W_NS, 'pict').length > 0 ||
        emptyEl.getElementsByTagNameNS(W_NS, 'object').length > 0 ||
        emptyEl.getElementsByTagNameNS(W_NS, 'sectPr').length > 0
      ) {
        continue;
      }
      emptyEl.parentNode.removeChild(emptyEl);
    }
  }

  // 4c. Embed non-destructive Nahw/Sarf warnings as native Word Comments (word/comments.xml)
  let embeddedCommentsCount = 0;
  if (commentsToEmbed && commentsToEmbed.length > 0) {
    const commentsDoc =
      existingCommentsDoc ??
      parser.parseFromString(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="${W_NS}"/>`,
        'application/xml'
      );
    const commentsRoot = commentsDoc.getElementsByTagNameNS(W_NS, 'comments')[0];

    if (commentsRoot) {
      // Build lookup from footnoteId -> body <w:p> containing <w:footnoteReference w:id="..."/>
      const footnoteRefParagraphMap = new Map<string, Element>();
      const allFnRefs = Array.from(xmlDoc.getElementsByTagNameNS(W_NS, 'footnoteReference'));
      for (const refEl of allFnRefs) {
        const refId = refEl.getAttributeNS(W_NS, 'id') || refEl.getAttribute('w:id') || '';
        if (!refId || footnoteRefParagraphMap.has(refId)) continue;
        let parent: Node | null = refEl.parentNode;
        while (parent && parent.nodeType === Node.ELEMENT_NODE) {
          if ((parent as Element).localName === 'p') {
            footnoteRefParagraphMap.set(refId, parent as Element);
            break;
          }
          parent = parent.parentNode;
        }
      }

      for (const c of commentsToEmbed) {
        let targetP: Element | undefined;
        let footnoteAnchorId: string | undefined;

        if (c.sourcePart === 'document') {
          targetP = pElements[c.xmlIndex];
        } else if (c.footnoteId) {
          targetP = footnoteRefParagraphMap.get(c.footnoteId);
          footnoteAnchorId = c.footnoteId;
        }

        if (!targetP || !targetP.parentNode) continue;

        const commentId = String(revisionCounter.nextId++);
        const attached = attachCommentAnchorsToParagraph(
          xmlDoc,
          targetP,
          commentId,
          c.targetText,
          footnoteAnchorId
        );
        if (!attached) continue;

        const commentEl = commentsDoc.createElementNS(W_NS, 'w:comment');
        commentEl.setAttributeNS(W_NS, 'w:id', commentId);
        commentEl.setAttributeNS(W_NS, 'w:author', 'مدقّق (الصرف والنحو)');
        commentEl.setAttributeNS(W_NS, 'w:date', isoTimestamp);
        commentEl.setAttributeNS(W_NS, 'w:initials', 'مد');

        const sevLabel = c.severity === 'possible' ? 'تنبيه محتمل' : 'خطأ مؤكد';
        const discLabel = c.discipline === 'sarf' ? 'صرف' : 'نحو';
        const fnPrefix =
          c.sourcePart === 'footnotes' && c.footnoteId
            ? ` [الهامش ${c.footnoteId}]`
            : '';

        commentEl.appendChild(
          createRtlCommentParagraph(
            commentsDoc,
            `[${sevLabel} · ${discLabel}]${fnPrefix} ${c.ruleName}`,
            true
          )
        );

        const excerptLine =
          c.suggestedText && c.suggestedText !== c.targetText
            ? `الموضع: «${c.targetText}» ← المقترح: «${c.suggestedText}»`
            : `الموضع: «${c.targetText}»`;
        commentEl.appendChild(createRtlCommentParagraph(commentsDoc, excerptLine, false));
        commentEl.appendChild(
          createRtlCommentParagraph(commentsDoc, `التعليل: ${c.reason}`, false)
        );

        commentsRoot.appendChild(commentEl);
        embeddedCommentsCount++;
      }

      if (embeddedCommentsCount > 0) {
        zip.file('word/comments.xml', serializer.serializeToString(commentsDoc));
        await ensureCommentsRegisteredInPackage(zip, parser, serializer);
      }
    }
  }

  if (sourcesTableToAppend && sourcesTableToAppend.length > 0) {
    appendSourcesTableToDocumentXml(xmlDoc, sourcesTableToAppend);
  }

  zip.file('word/document.xml', serializer.serializeToString(xmlDoc));

  // 5. Rewrite verified footnotes paragraphs (and apply Lotus Linotype family without changing footnote font size)
  if (fnXmlDoc && (modifiedFootnotes.length > 0 || enforceLotusFont)) {
    for (const p of allFootnotes) {
      const targetEl = fnPElements[p.xmlIndex];
      if (!targetEl) continue;
      const isComplexSkipped = blockedParagraphIds.has(p.id);
      if (p.rawText !== p.editedText && !isComplexSkipped) {
        rewriteParagraphXml(
          fnXmlDoc,
          targetEl,
          p.rawText,
          p.editedText,
          mode,
          revisionCounter,
          isoTimestamp,
          enforceLotusFont,
          false
        );
        modifiedParagraphsCount++;
      } else if (enforceLotusFont && !isComplexSkipped) {
        const runs = Array.from(targetEl.getElementsByTagNameNS(W_NS, 'r'));
        for (const r of runs) {
          if (r.getElementsByTagNameNS(W_NS, 't').length === 0) continue;
          const existingRPr = r.getElementsByTagNameNS(W_NS, 'rPr')[0] || null;
          const updatedRPr = applyLotusLinotype14ToRPr(fnXmlDoc, existingRPr, false);
          if (existingRPr) {
            r.replaceChild(updatedRPr, existingRPr);
          } else {
            r.insertBefore(updatedRPr, r.firstChild);
          }
        }
      }
    }
    zip.file('word/footnotes.xml', serializer.serializeToString(fnXmlDoc));
  }

  // 5b. Rewrite verified endnotes paragraphs (word/endnotes.xml)
  if (enXmlDoc && (modifiedEndnotes.length > 0 || enforceLotusFont)) {
    for (const p of allEndnotes) {
      const targetEl = enPElements[p.xmlIndex];
      if (!targetEl) continue;
      const isComplexSkipped = blockedParagraphIds.has(p.id);
      if (p.rawText !== p.editedText && !isComplexSkipped) {
        rewriteParagraphXml(
          enXmlDoc,
          targetEl,
          p.rawText,
          p.editedText,
          mode,
          revisionCounter,
          isoTimestamp,
          enforceLotusFont,
          false
        );
        modifiedParagraphsCount++;
      } else if (enforceLotusFont && !isComplexSkipped) {
        const runs = Array.from(targetEl.getElementsByTagNameNS(W_NS, 'r'));
        for (const r of runs) {
          if (r.getElementsByTagNameNS(W_NS, 't').length === 0) continue;
          const existingRPr = r.getElementsByTagNameNS(W_NS, 'rPr')[0] || null;
          const updatedRPr = applyLotusLinotype14ToRPr(enXmlDoc, existingRPr, false);
          if (existingRPr) {
            r.replaceChild(updatedRPr, existingRPr);
          } else {
            r.insertBefore(updatedRPr, r.firstChild);
          }
        }
      }
    }
    zip.file('word/endnotes.xml', serializer.serializeToString(enXmlDoc));
  }

  // 5c. Rewrite verified header/footer paragraphs (word/header*.xml, word/footer*.xml)
  for (const p of allHeadersFooters) {
    if (!p.xmlPartPath) continue;
    const hfEntry = hfDocsMap.get(p.xmlPartPath);
    if (!hfEntry) continue;
    const targetEl = hfEntry.pElements[p.xmlIndex];
    if (!targetEl) continue;
    const isComplexSkipped = blockedParagraphIds.has(p.id);
    if (p.rawText !== p.editedText && !isComplexSkipped) {
      rewriteParagraphXml(
        hfEntry.xmlDoc,
        targetEl,
        p.rawText,
        p.editedText,
        mode,
        revisionCounter,
        isoTimestamp,
        enforceLotusFont,
        false
      );
      hfEntry.hasChanges = true;
      modifiedParagraphsCount++;
    } else if (enforceLotusFont && !isComplexSkipped) {
      const runs = Array.from(targetEl.getElementsByTagNameNS(W_NS, 'r'));
      for (const r of runs) {
        if (r.getElementsByTagNameNS(W_NS, 't').length === 0) continue;
        const existingRPr = r.getElementsByTagNameNS(W_NS, 'rPr')[0] || null;
        const updatedRPr = applyLotusLinotype14ToRPr(
          hfEntry.xmlDoc,
          existingRPr,
          false
        );
        if (existingRPr) {
          r.replaceChild(updatedRPr, existingRPr);
        } else {
          r.insertBefore(updatedRPr, r.firstChild);
        }
      }
      hfEntry.hasChanges = true;
    }
  }
  for (const [partPath, hfEntry] of hfDocsMap.entries()) {
    if (hfEntry.hasChanges) {
      zip.file(partPath, serializer.serializeToString(hfEntry.xmlDoc));
    }
  }

  // 6. Enable <w:trackRevisions/> in word/settings.xml in valid OOXML CT_Settings order
  //    (and create/register word/settings.xml if absent, plus ensure revisionView shows ins/del)
  if (mode === 'track_changes') {
    const settingsFile = zip.file('word/settings.xml');
    if (settingsFile) {
      const settingsStr = await settingsFile.async('string');
      if (settingsStr.length <= MAX_XML_STRING_LENGTH) {
        const settingsDoc = parser.parseFromString(settingsStr, 'application/xml');
        if (settingsDoc.getElementsByTagName('parsererror').length === 0) {
          const settingsRoot = settingsDoc.getElementsByTagNameNS(W_NS, 'settings')[0];
          if (settingsRoot) {
            let settingsChanged = false;

            // Ensure Word does not hide tracked insertions/deletions if revisionView disabled them
            const revisionViews = Array.from(
              settingsRoot.getElementsByTagNameNS(W_NS, 'revisionView')
            );
            for (const rv of revisionViews) {
              if (rv.getAttribute('w:insDel') === '0' || rv.getAttribute('insDel') === '0') {
                rv.setAttributeNS(W_NS, 'w:insDel', '1');
                settingsChanged = true;
              }
              if (rv.getAttribute('w:markup') === '0' || rv.getAttribute('markup') === '0') {
                rv.setAttributeNS(W_NS, 'w:markup', '1');
                settingsChanged = true;
              }
            }

            if (settingsRoot.getElementsByTagNameNS(W_NS, 'trackRevisions').length === 0) {
              const trackEl = settingsDoc.createElementNS(W_NS, 'w:trackRevisions');
              // OOXML CT_Settings elements that MUST precede <w:trackRevisions/>
              const BEFORE_TRACK_REVISIONS = new Set([
                'writeProtection',
                'view',
                'removePersonalInformation',
                'removeDateAndTime',
                'doNotDisplayPageBoundaries',
                'displayBackgroundShape',
                'printPostScriptOverText',
                'printFractionalCharacterWidth',
                'printFormsData',
                'embedTrueTypeFonts',
                'embedSystemFonts',
                'saveSubsetFonts',
                'saveFormsData',
                'mirrorMargins',
                'alignBordersAndEdges',
                'bordersDoNotSurroundHeader',
                'bordersDoNotSurroundFooter',
                'gutterAtTop',
                'hideSpellingErrors',
                'hideGrammaticalErrors',
                'activeWritingStyle',
                'proofState',
                'formsDesign',
                'attachedTemplate',
                'linkStyles',
                'stylePaneFormatFilter',
                'stylePaneSortMethod',
                'documentType',
                'mailMerge',
                'revisionView',
                'zoom',
              ]);
              const children = Array.from(settingsRoot.childNodes).filter(
                (n): n is Element => n.nodeType === Node.ELEMENT_NODE
              );
              const insertBeforeNode = children.find(
                (child) => !BEFORE_TRACK_REVISIONS.has(child.localName)
              );
              if (insertBeforeNode) {
                settingsRoot.insertBefore(trackEl, insertBeforeNode);
              } else {
                settingsRoot.appendChild(trackEl);
              }
              settingsChanged = true;
            }

            if (settingsChanged) {
              zip.file('word/settings.xml', serializer.serializeToString(settingsDoc));
            }
          }
        }
      }
    } else {
      zip.file(
        'word/settings.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="${W_NS}">
  <w:trackRevisions/>
</w:settings>`
      );
      await ensureSettingsRegisteredInPackage(zip, parser, serializer);
    }
  }

  // 7. When Lotus Linotype 14pt is enforced, also update word/styles.xml defaults so new typing in Word stays consistent
  if (enforceLotusFont) {
    const stylesFile = zip.file('word/styles.xml');
    if (stylesFile) {
      const stylesStr = await stylesFile.async('string');
      if (stylesStr.length <= MAX_XML_STRING_LENGTH) {
        const stylesDoc = parser.parseFromString(stylesStr, 'application/xml');
        if (
          stylesDoc.getElementsByTagName('parsererror').length === 0 &&
          applyLotusLinotypeToStylesXml(stylesDoc)
        ) {
          zip.file('word/styles.xml', serializer.serializeToString(stylesDoc));
        }
      }
    }
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ...ZIP_DEFLATE_OPTIONS,
  });

  return {
    blob,
    skippedComplexCount: blockedParagraphIds.size,
    skippedReasons: Array.from(blockedReasons),
    skippedParagraphs,
    embeddedCommentsCount,
    modifiedParagraphsCount,
  };
}

export async function exportEditedDocxBlob(
  doc: EditorialDocument,
  mode: ExportMode,
  enforceLotusFont = false,
  sourcesTableToAppend?: SourceTableEntry[],
  emptyParagraphIndicesToRemove?: Set<number>
): Promise<Blob> {
  const result = await exportEditedDocxWithReport(
    doc,
    mode,
    enforceLotusFont,
    sourcesTableToAppend,
    emptyParagraphIndicesToRemove,
    false
  );
  return result.blob;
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
  <w:style w:type="paragraph" w:styleId="Quote">
    <w:name w:val="Quote"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:bidi/><w:ind w:right="480" w:left="480"/><w:jc w:val="start"/></w:pPr>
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

  return zip.generateAsync({ type: 'arraybuffer', ...ZIP_DEFLATE_OPTIONS });
}


