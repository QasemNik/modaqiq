import { DocSourcePart } from '@/lib/types';

export const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const XML_NS = 'http://www.w3.org/XML/1998/namespace';
export const CT_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';
export const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
export const COMMENTS_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments';
export const COMMENTS_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml';

export const MAX_DOCX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
export const MAX_XML_STRING_LENGTH = 15_000_000; // Guard against zip-bomb XML expansion

export const ZIP_DEFLATE_OPTIONS = {
  compression: 'DEFLATE' as const,
  compressionOptions: { level: 6 },
};

// Strict OOXML CT_RPr element ordering (ECMA-376 Part 1 §17.3.2.28)
export const RPR_ELEMENT_ORDER = [
  'rStyle',
  'rFonts',
  'b',
  'bCs',
  'i',
  'iCs',
  'caps',
  'smallCaps',
  'strike',
  'dstrike',
  'outline',
  'shadow',
  'emboss',
  'imprint',
  'noProof',
  'snapToGrid',
  'vanish',
  'webHidden',
  'color',
  'spacing',
  'w',
  'kern',
  'position',
  'sz',
  'szCs',
  'highlight',
  'u',
  'effect',
  'bdr',
  'shd',
  'fitText',
  'vertAlign',
  'rtl',
  'cs',
  'em',
  'lang',
  'eastAsianLayout',
  'specVanish',
  'oMath',
];

export const UNSUPPORTED_COMPLEX_TAGS: Array<{ tag: string; label: string }> = [
  { tag: 'hyperlink', label: 'روابط تشعبية (Hyperlinks)' },
  { tag: 'fldSimple', label: 'حقول Word آلية (Fields)' },
  { tag: 'fldChar', label: 'حقول وإشارات مرجعية آلية (Fields)' },
  { tag: 'instrText', label: 'تعليمات حقول Word' },
  { tag: 'sdt', label: 'عناصر تحكّم بالمحتوى (Content Controls)' },
  { tag: 'drawing', label: 'صور أو أشكال مضمّنة (Drawings)' },
  { tag: 'pict', label: 'رسومات مضمّنة (Pictures)' },
  { tag: 'object', label: 'كائنات مضمّنة (OLE Objects)' },
  { tag: 'txbxContent', label: 'مربعات نصية مضمّنة (Text Boxes)' },
  { tag: 'oMath', label: 'معادلات رياضية مضمّنة' },
  { tag: 'oMathPara', label: 'معادلات رياضية مضمّنة' },
  { tag: 'ins', label: 'تعقّب تغييرات سابق داخل الفقرة' },
  { tag: 'del', label: 'تعقّب تغييرات سابق داخل الفقرة' },
  { tag: 'moveFrom', label: 'تعقّب تغييرات سابق داخل الفقرة' },
  { tag: 'moveTo', label: 'تعقّب تغييرات سابق داخل الفقرة' },
  { tag: 'commentRangeStart', label: 'تعليقات مراجعة (Comments)' },
  { tag: 'commentRangeEnd', label: 'تعليقات مراجعة (Comments)' },
  { tag: 'commentReference', label: 'تعليقات مراجعة (Comments)' },
  { tag: 'smartTag', label: 'وسوم XML مخصّصة' },
  { tag: 'customXml', label: 'وسوم XML مخصّصة' },
];

export const WORD_ID_TAG_NAMES = new Set([
  'ins',
  'del',
  'bookmarkStart',
  'bookmarkEnd',
  'comment',
  'commentRangeStart',
  'commentRangeEnd',
  'commentReference',
  'moveFrom',
  'moveTo',
  'moveFromRangeStart',
  'moveFromRangeEnd',
  'moveToRangeStart',
  'moveToRangeEnd',
]);

export const ARABIC_TO_ASCII_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export interface ArabicDiffPart {
  value: string;
  added?: boolean;
  removed?: boolean;
}

export interface DocxCommentInput {
  paragraphId: string;
  sourcePart: DocSourcePart;
  xmlIndex: number;
  footnoteId?: string;
  targetText: string;
  suggestedText?: string;
  ruleName: string;
  reason: string;
  severity?: 'confirmed' | 'possible';
  discipline?: 'nahw' | 'sarf';
}

export interface SkippedComplexParagraph {
  paragraphId: string;
  paragraphOrder: number;
  sourcePart: DocSourcePart;
  styleLabel: string;
  reasons: string[];
  rawSnippet: string;
  editedSnippet: string;
}

export interface DocxExportResult {
  blob: Blob;
  skippedComplexCount: number;
  skippedReasons: string[];
  skippedParagraphs: SkippedComplexParagraph[];
  embeddedCommentsCount: number;
  modifiedParagraphsCount: number;
}
