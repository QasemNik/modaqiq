import { recomputeParagraphTextFromEdits } from '../rule-engine';
import {
  DocParagraph,
  EditCategory,
  EditorialEdit,
  EditorialRule,
} from '../types';

export interface CachedGrammarWarning {
  original: string;
  suggested: string;
  discipline: 'nahw' | 'sarf';
  severity: 'confirmed' | 'possible';
  ruleName: string;
  reason: string;
  startOffset?: number;
  endOffset?: number;
  contextBefore?: string;
  contextAfter?: string;
}

export interface CachedProofreadEdit {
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

export interface CachedProofreadItem {
  paragraphId: string;
  correctedText: string;
  edits: CachedProofreadEdit[];
}

export function hasOverlappingOriginal(
  seenOriginals: Set<string>,
  candidateOriginal: string
): boolean {
  const key = candidateOriginal.trim();
  for (const existing of seenOriginals) {
    if (existing === key || existing.includes(key) || key.includes(existing)) {
      return true;
    }
  }
  return false;
}

/**
 * Deduplicates AI grammar warnings against existing warnings on the same paragraph
 * and converts non-overlapping entries into EditorialEdit records.
 */
export function buildNonOverlappingGrammarEdits(
  paragraphId: string,
  items: CachedGrammarWarning[],
  seenOriginals: Set<string>,
  nextId: () => string
): EditorialEdit[] {
  const created: EditorialEdit[] = [];
  for (const w of items) {
    const origKey = w.original.trim();
    if (hasOverlappingOriginal(seenOriginals, origKey)) continue;
    seenOriginals.add(origKey);
    created.push({
      id: nextId(),
      paragraphId,
      original: w.original,
      suggested: w.suggested,
      category: 'grammar',
      source: 'ai_agent',
      ruleName: w.ruleName,
      reason: w.reason,
      status: 'pending',
      isGrammarWarning: true,
      grammarSeverity: w.severity,
      grammarDiscipline: w.discipline,
      isAdvisory: w.original === w.suggested,
      startOffset: w.startOffset,
      endOffset: w.endOffset,
      contextBefore: w.contextBefore,
      contextAfter: w.contextAfter,
    });
  }
  return created;
}

/**
 * Applies a single AI proofreading result onto working paragraphs and combined edits list,
 * keeping stylistic suggestions pending and preserving safe edit-replay ordering.
 */
export function applyProofreadResultItem(
  item: CachedProofreadItem,
  workingParagraphs: DocParagraph[],
  combinedEdits: EditorialEdit[],
  rules: EditorialRule[],
  nextId: () => string
): boolean {
  const pIndex = workingParagraphs.findIndex((p) => p.id === item.paragraphId);
  if (pIndex === -1 || !item.edits || item.edits.length === 0) {
    return false;
  }

  let hasStyleEdit = false;
  for (const aiEdit of item.edits) {
    const isStyleSuggestion = aiEdit.category === 'style';
    if (isStyleSuggestion) hasStyleEdit = true;

    combinedEdits.push({
      id: nextId(),
      paragraphId: item.paragraphId,
      original: aiEdit.original,
      suggested: aiEdit.suggested,
      category: aiEdit.category,
      source: 'ai_agent',
      ruleName: aiEdit.ruleName,
      reason: aiEdit.reason,
      reference: aiEdit.reference,
      status: isStyleSuggestion ? 'pending' : 'accepted',
      startOffset: aiEdit.startOffset,
      endOffset: aiEdit.endOffset,
      contextBefore: aiEdit.contextBefore,
      contextAfter: aiEdit.contextAfter,
    });
  }

  if (hasStyleEdit) {
    const pEdits = combinedEdits.filter((e) => e.paragraphId === item.paragraphId);
    workingParagraphs[pIndex] = {
      ...workingParagraphs[pIndex],
      editedText: recomputeParagraphTextFromEdits(
        workingParagraphs[pIndex].rawText,
        pEdits,
        rules,
        workingParagraphs[pIndex].sourcePart
      ),
    };
  } else if (item.correctedText && item.correctedText.trim()) {
    workingParagraphs[pIndex] = {
      ...workingParagraphs[pIndex],
      editedText: item.correctedText,
    };
  }

  return true;
}

export function formatEfficiencyNote(
  skippedCount: number,
  cacheHits: number
): string {
  if (skippedCount <= 0 && cacheHits <= 0) return '';
  return ` (التصفية الذكية وفّرت ${skippedCount} فقرة · الذاكرة المؤقتة: ${cacheHits})`;
}

export function formatServerSkippedNote(serverSkippedCount: number): string {
  if (serverSkippedCount <= 0) return '';
  return ` · تنبيه: تخطّى الخادم ${serverSkippedCount} فقرة غير صالحة أو أطول من 5000 حرف`;
}
