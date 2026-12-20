import {
  EditCategory,
  GrammarDiscipline,
  GrammarSeverity,
  ParagraphGrammarNote,
  PreferredAiProvider,
} from '@/lib/types';

export const MAX_PARAGRAPHS_PER_REQUEST = 15;
export const MAX_TOTAL_CHARS_PER_REQUEST = 14000;

export interface InputParagraph {
  id: string;
  text: string;
  styleName: string;
  sourcePart: 'document' | 'footnotes' | 'endnotes' | 'headers_footers';
}

export interface CustomRuleContext {
  name: string;
  pattern: string;
  replacement: string;
  description: string;
}

export interface AiEditItem {
  original: string;
  suggested: string;
  category: EditCategory;
  ruleName: string;
  reason: string;
  reference?: string;
  startOffset?: number;
  endOffset?: number;
  contextBefore?: string;
  contextAfter?: string;
}

export interface AiParagraphResult {
  paragraphId: string;
  correctedText: string;
  edits: AiEditItem[];
}

export interface AiParagraphImprovementPayload {
  improvedText: string;
  summary: string;
  grammarNotes: ParagraphGrammarNote[];
}

export interface AiGrammarWarningItem {
  original: string;
  suggested: string;
  discipline: GrammarDiscipline;
  severity: GrammarSeverity;
  ruleName: string;
  reason: string;
  startOffset?: number;
  endOffset?: number;
  contextBefore?: string;
  contextAfter?: string;
}

export interface AiGrammarParagraphResult {
  paragraphId: string;
  warnings: AiGrammarWarningItem[];
}

// General proofreading excludes 'grammar' — Nahw/Sarf runs exclusively in the dedicated grammar_audit mode
export const GENERAL_PROOFREAD_CATEGORIES = new Set<EditCategory>([
  'quran',
  'hadith',
  'footnote',
  'spelling',
  'punctuation',
  'phrase',
  'style',
  'custom',
]);

export const VALID_PROVIDERS = new Set<PreferredAiProvider>([
  'auto',
  'gemini',
  'ollama_gec',
]);

export function isGeneralProofreadCategory(value: unknown): value is EditCategory {
  return (
    typeof value === 'string' &&
    GENERAL_PROOFREAD_CATEGORIES.has(value as EditCategory)
  );
}

export function normalizeGeneralEditCategory(value: unknown): EditCategory {
  return isGeneralProofreadCategory(value) ? value : 'phrase';
}

export function isValidPreferredProvider(
  value: unknown
): value is PreferredAiProvider {
  return (
    typeof value === 'string' &&
    VALID_PROVIDERS.has(value as PreferredAiProvider)
  );
}

export type SkippedParagraphReason =
  | 'invalid_payload'
  | 'empty_text'
  | 'paragraph_too_long';

export interface SkippedInputParagraph {
  index: number;
  id?: string;
  reason: SkippedParagraphReason;
}

export function sanitizeInputParagraph(raw: unknown): InputParagraph | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
  const text = typeof obj.text === 'string' ? obj.text : '';
  const styleName =
    typeof obj.styleName === 'string' ? obj.styleName.trim().slice(0, 60) : 'Normal';
  const sourcePart =
    obj.sourcePart === 'footnotes' ||
    obj.sourcePart === 'endnotes' ||
    obj.sourcePart === 'headers_footers'
      ? obj.sourcePart
      : 'document';
  if (!id || !text.trim() || text.length > 5000) return null;
  return { id, text, styleName, sourcePart };
}

export function partitionInputParagraphs(rawItems: unknown[]): {
  paragraphs: InputParagraph[];
  skippedParagraphs: SkippedInputParagraph[];
} {
  const paragraphs: InputParagraph[] = [];
  const skippedParagraphs: SkippedInputParagraph[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      skippedParagraphs.push({ index: i, reason: 'invalid_payload' });
      continue;
    }

    const obj = raw as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
    const text = typeof obj.text === 'string' ? obj.text : '';

    if (!id) {
      skippedParagraphs.push({ index: i, reason: 'invalid_payload' });
      continue;
    }
    if (!text.trim()) {
      skippedParagraphs.push({ index: i, id, reason: 'empty_text' });
      continue;
    }
    if (text.length > 5000) {
      skippedParagraphs.push({ index: i, id, reason: 'paragraph_too_long' });
      continue;
    }

    const sanitized = sanitizeInputParagraph(raw);
    if (!sanitized) {
      skippedParagraphs.push({ index: i, id, reason: 'invalid_payload' });
      continue;
    }
    paragraphs.push(sanitized);
  }

  return { paragraphs, skippedParagraphs };
}

export function formatSkippedParagraphsWarning(
  skipped: SkippedInputParagraph[]
): string | null {
  if (skipped.length === 0) return null;
  let tooLong = 0;
  let empty = 0;
  let invalid = 0;
  for (const item of skipped) {
    if (item.reason === 'paragraph_too_long') tooLong += 1;
    else if (item.reason === 'empty_text') empty += 1;
    else invalid += 1;
  }
  const details: string[] = [];
  if (tooLong > 0) details.push(`${tooLong} تجاوزت حد 5000 حرف`);
  if (empty > 0) details.push(`${empty} فارغة`);
  if (invalid > 0) details.push(`${invalid} غير صالحة`);
  return `تم تخطّي ${skipped.length} فقرة دون معالجة (${details.join('، ')}).`;
}

export function sanitizeCustomRuleContext(raw: unknown): CustomRuleContext | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 120) : '';
  const pattern = typeof obj.pattern === 'string' ? obj.pattern.slice(0, 240) : '';
  const replacement =
    typeof obj.replacement === 'string' ? obj.replacement.slice(0, 240) : '';
  const description =
    typeof obj.description === 'string' ? obj.description.trim().slice(0, 300) : '';
  if (!name || !pattern) return null;
  return { name, pattern, replacement, description };
}

export function buildGlossaryPromptBlock(glossaryTerms: string[]): string {
  if (!glossaryTerms || glossaryTerms.length === 0) return '';
  return `\nمعجم المصطلحات والأعلام المعتمدة في هذا الكتاب (يُمنع تخطئتها أو تعديل رسمها): ${glossaryTerms.join('، ')}.`;
}

export function protectedSpanListsEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, idx) => v === b[idx]);
}
