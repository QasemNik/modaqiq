import {
  AMBIGUOUS_BOOKS_REQUIRING_AUTHOR,
  SECONDARY_COMPILATIONS_HINTS,
} from './stylebook-data';
import {
  CATEGORY_META,
  DocParagraph,
  EditCategory,
  EditorialEdit,
  EditorialRule,
  SourceTableEntry,
} from './types';

const MAX_PATTERN_LENGTH = 240;
const ALLOWED_REGEX_FLAGS = /^[gimsu]*$/;
// Detects common catastrophic-backtracking nested quantifiers like (a+)+ or (\w*)*
const UNSAFE_NESTED_QUANTIFIER_RE = /\([^)]*[+*][^)]*\)[+*{]/;

const VALID_CATEGORIES = new Set<string>(Object.keys(CATEGORY_META));
const VALID_SCOPES = new Set(['all', 'document', 'footnotes']);

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function validateRulePattern(
  pattern: string,
  isRegex: boolean,
  flags = 'g'
): string | null {
  if (!pattern) return 'يرجى إدخال النص أو النمط المطلوب البحث عنه.';
  if (pattern.length > MAX_PATTERN_LENGTH) {
    return `تجاوز النمط الحد الأقصى المسموح به (${MAX_PATTERN_LENGTH} حرفاً).`;
  }
  if (!isRegex) return null;
  if (!ALLOWED_REGEX_FLAGS.test(flags)) {
    return 'أعلام التعبير النمطي غير مدعومة.';
  }
  if (UNSAFE_NESTED_QUANTIFIER_RE.test(pattern)) {
    return 'التعبير النمطي يحتوي على مكرّرات متداخلة قد تبطّئ الأداء. يرجى تبسيطه.';
  }
  try {
    const normalizedFlags = flags.includes('g') ? flags : `${flags}g`;
    new RegExp(pattern, normalizedFlags);
    return null;
  } catch (err) {
    return err instanceof Error
      ? `تعبير نمطي غير صالح: ${err.message}`
      : 'صيغة التعبير النمطي (Regex) غير صالحة.';
  }
}

/**
 * Strictly validates and sanitizes imported JSON rule arrays so untrusted files
 * cannot inject malformed schemas, invalid categories, or catastrophic regexes.
 */
export function sanitizeImportedRules(raw: unknown): EditorialRule[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 300) {
    return null;
  }

  const sanitized: EditorialRule[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;

    const name = typeof record.name === 'string' ? record.name.trim().slice(0, 120) : '';
    const pattern = typeof record.pattern === 'string' ? record.pattern : '';
    const replacement =
      typeof record.replacement === 'string' ? record.replacement.slice(0, 300) : '';
    const isRegex = Boolean(record.isRegex);
    const flags =
      typeof record.flags === 'string' && ALLOWED_REGEX_FLAGS.test(record.flags)
        ? record.flags
        : isRegex
          ? 'g'
          : undefined;
    const category =
      typeof record.category === 'string' && VALID_CATEGORIES.has(record.category)
        ? (record.category as EditCategory)
        : 'custom';
    const scope =
      typeof record.scope === 'string' && VALID_SCOPES.has(record.scope)
        ? (record.scope as 'all' | 'document' | 'footnotes')
        : 'all';
    const description =
      typeof record.description === 'string'
        ? record.description.trim().slice(0, 320)
        : '';

    if (!name || !pattern) continue;
    if (
      pattern !== '__ENSURE_FOOTNOTE_PERIOD__' &&
      validateRulePattern(pattern, isRegex, flags ?? 'g') !== null
    ) {
      continue;
    }

    sanitized.push({
      id:
        typeof record.id === 'string' && record.id.trim()
          ? record.id.trim().slice(0, 80)
          : `imported-${Date.now()}-${i}`,
      name,
      category,
      pattern,
      replacement,
      isRegex,
      flags,
      scope,
      description: description || `استبدال «${pattern}» بـ «${replacement}».`,
      enabled: typeof record.enabled === 'boolean' ? record.enabled : true,
      isCustom: typeof record.isCustom === 'boolean' ? record.isCustom : true,
    });
  }

  return sanitized.length > 0 ? sanitized : null;
}

interface CompiledRule {
  rule: EditorialRule;
  scope: 'all' | 'document' | 'footnotes';
  kind: 'norm_ky' | 'footnote_period' | 'regex';
  globalRegex?: RegExp;
  singleRegex?: RegExp;
}

function compileSingleRule(rule: EditorialRule): CompiledRule | null {
  if (!rule.enabled || !rule.pattern) return null;
  const scope = rule.scope ?? 'all';

  if (rule.replacement === '__NORM_AR_KY__') {
    return { rule, scope, kind: 'norm_ky' };
  }
  if (rule.pattern === '__ENSURE_FOOTNOTE_PERIOD__') {
    return { rule, scope, kind: 'footnote_period' };
  }

  if (rule.isRegex && validateRulePattern(rule.pattern, true, rule.flags ?? 'g') !== null) {
    return null;
  }

  try {
    if (rule.isRegex) {
      const baseFlags = rule.flags || 'g';
      const gFlags = baseFlags.includes('g') ? baseFlags : `${baseFlags}g`;
      const sFlags = baseFlags.replace(/g/g, '');
      return {
        rule,
        scope,
        kind: 'regex',
        globalRegex: new RegExp(rule.pattern, gFlags),
        singleRegex: new RegExp(rule.pattern, sFlags),
      };
    }

    const escaped = escapeRegExp(rule.pattern);
    return {
      rule,
      scope,
      kind: 'regex',
      globalRegex: new RegExp(escaped, 'g'),
    };
  } catch {
    return null;
  }
}

export function compileEditorialRules(rules: EditorialRule[]): CompiledRule[] {
  const compiled: CompiledRule[] = [];
  for (const rule of rules) {
    const entry = compileSingleRule(rule);
    if (entry) compiled.push(entry);
  }
  return compiled;
}

export interface RuleMatchResult {
  transformedText: string;
  edits: Omit<EditorialEdit, 'id' | 'paragraphId' | 'status'>[];
}

function applyCompiledRulesToText(
  text: string,
  compiledRules: CompiledRule[],
  sourcePart: 'document' | 'footnotes'
): RuleMatchResult {
  let current = text;
  const edits: Omit<EditorialEdit, 'id' | 'paragraphId' | 'status'>[] = [];

  for (const entry of compiledRules) {
    if (entry.scope === 'footnotes' && sourcePart !== 'footnotes') continue;
    if (entry.scope === 'document' && sourcePart !== 'document') continue;

    const { rule } = entry;

    if (entry.kind === 'norm_ky') {
      const matches = current.match(/[کی]/g);
      if (matches && matches.length > 0) {
        const nextText = current.replace(/ک/g, 'ك').replace(/ی/g, 'ي');
        if (nextText !== current) {
          edits.push({
            original: 'أحرف فارسية (ک / ی)',
            suggested: 'أحرف عربية قياسية (ك / ي)',
            category: rule.category,
            source: 'rule_engine',
            ruleName: rule.name,
            reason: `${rule.description} (تم توحيد ${matches.length} موضعاً).`,
          });
          current = nextText;
        }
      }
      continue;
    }

    if (entry.kind === 'footnote_period') {
      const trimmedEnd = current.trimEnd();
      if (trimmedEnd.length > 0 && !trimmedEnd.endsWith('.')) {
        const tailSample = trimmedEnd.slice(-24);
        edits.push({
          original: tailSample,
          suggested: `${tailSample}.`,
          category: rule.category,
          source: 'rule_engine',
          ruleName: rule.name,
          reason: rule.description,
        });
        current = `${trimmedEnd}.`;
      }
      continue;
    }

    const regex = entry.globalRegex;
    if (!regex) continue;
    regex.lastIndex = 0;

    const foundPairs: Array<{ from: string; to: string }> = [];
    const nextText = current.replace(regex, (matched: string) => {
      const replaced = entry.singleRegex
        ? matched.replace(entry.singleRegex, rule.replacement)
        : rule.replacement;
      if (matched !== replaced) {
        foundPairs.push({ from: matched, to: replaced });
      }
      return replaced;
    });

    if (nextText !== current && foundPairs.length > 0) {
      const seen = new Set<string>();
      for (const pair of foundPairs) {
        const key = `${pair.from}→${pair.to}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edits.push({
          original: pair.from,
          suggested: pair.to,
          category: rule.category,
          source: 'rule_engine',
          ruleName: rule.name,
          reason: rule.description,
        });
      }
      current = nextText;
    }
  }

  return {
    transformedText: current,
    edits,
  };
}

export function applyRulesToText(
  text: string,
  rules: EditorialRule[],
  sourcePart: 'document' | 'footnotes' = 'document'
): RuleMatchResult {
  const compiled = compileEditorialRules(rules);
  return applyCompiledRulesToText(text, compiled, sourcePart);
}

/**
 * Runs deterministic rules across all paragraphs, compiling regexes once for
 * high throughput on large 500+ page books.
 */
export function runDeterministicRulesOnParagraphs(
  paragraphs: DocParagraph[],
  rules: EditorialRule[]
): {
  updatedParagraphs: DocParagraph[];
  edits: EditorialEdit[];
} {
  const compiled = compileEditorialRules(rules);
  const allEdits: EditorialEdit[] = [];
  let editCounter = 1;

  const updatedParagraphs = paragraphs.map((p) => {
    const result = applyCompiledRulesToText(p.rawText, compiled, p.sourcePart);
    for (const edit of result.edits) {
      allEdits.push({
        ...edit,
        id: `rule-${p.id}-${editCounter++}`,
        paragraphId: p.id,
        status: 'accepted',
      });
    }
    return {
      ...p,
      editedText: result.transformedText,
    };
  });

  return {
    updatedParagraphs,
    edits: allEdits,
  };
}

export function recomputeParagraphTextFromEdits(
  rawText: string,
  editsForParagraph: EditorialEdit[],
  activeRules: EditorialRule[]
): string {
  let result = rawText;

  const hasKyAccepted = editsForParagraph.some(
    (e) => e.status === 'accepted' && e.original === 'أحرف فارسية (ک / ی)'
  );
  if (hasKyAccepted) {
    result = result.replace(/ک/g, 'ك').replace(/ی/g, 'ي');
  }

  for (const edit of editsForParagraph) {
    if (edit.status !== 'accepted') continue;
    if (edit.original === 'أحرف فارسية (ک / ی)') continue;
    if (!edit.original) continue;

    if (result.includes(edit.original)) {
      result = result.split(edit.original).join(edit.suggested);
    } else if (edit.source === 'rule_engine') {
      const matchingRule = activeRules.find(
        (r) => r.name === edit.ruleName && r.enabled
      );
      if (matchingRule) {
        if (matchingRule.pattern === '__ENSURE_FOOTNOTE_PERIOD__') {
          const trimmed = result.trimEnd();
          if (trimmed && !trimmed.endsWith('.')) {
            result = `${trimmed}.`;
          }
        } else if (matchingRule.replacement !== '__NORM_AR_KY__') {
          const compiled = compileSingleRule(matchingRule);
          if (compiled?.globalRegex) {
            result = result.replace(compiled.globalRegex, matchingRule.replacement);
          }
        }
      }
    }
  }

  return result;
}

/**
 * Automatically extracts cited books from document footnotes to build
 * the mandatory «جدول المصادر» (Page 12 of «إرشادات وقواعد العمل»).
 */
export function extractSourcesTable(
  paragraphs: DocParagraph[]
): SourceTableEntry[] {
  const footnotes = paragraphs.filter((p) => p.sourcePart === 'footnotes');
  const map = new Map<string, SourceTableEntry>();

  for (const fn of footnotes) {
    const segments = fn.editedText
      .split(/[؛;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const seg of segments) {
      if (/^سورة\s+/.test(seg)) continue;

      const match = seg.match(
        /^(?:راجع\s+|انظر\s+|و\s*)?([^،,:.]+?)(?=[،,:.]|\s+ج\d|\s+ج[٠-٩]|\s+ص\d|\s+ص[٠-٩]|$)/
      );
      if (!match) continue;
      const rawTitle = match[1].trim();
      if (rawTitle.length < 3 || rawTitle.length > 65) continue;

      const existing = map.get(rawTitle);
      if (existing) {
        existing.occurrences += 1;
        continue;
      }

      let advisoryNote: string | undefined;
      for (const [lateBook, hint] of Object.entries(SECONDARY_COMPILATIONS_HINTS)) {
        if (rawTitle.includes(lateBook)) {
          advisoryNote = hint;
          break;
        }
      }

      if (!advisoryNote) {
        for (const amb of AMBIGUOUS_BOOKS_REQUIRING_AUTHOR) {
          if (rawTitle === amb.title) {
            advisoryNote = `اسم كتاب متكرّر؛ يجب ذكر اسم المؤلف وفق دليل العمل (ص٥): ${amb.examples}`;
            break;
          }
        }
      }

      let defaultOrigin = 'يُحدّد من قِبل المحقّق (مثال: برنامج نور / مكتبة فقاهت)';
      if (rawTitle.includes('بحار الأنوار')) {
        defaultOrigin = 'برنامج نور — الطبعة الحديثة (دار إحياء التراث العربي)';
      } else if (rawTitle.includes('الكافي') || rawTitle.includes('وسائل الشيعة')) {
        defaultOrigin = 'برنامج جامع الأحاديث (نور) / مكتبة مدرسة الفقاهة';
      } else if (rawTitle.includes('نهج البلاغة')) {
        defaultOrigin = 'مكتبة مدرسة الفقاهة (ar.lib.eshia.ir)';
      }

      map.set(rawTitle, {
        id: `src-${map.size + 1}`,
        bookTitle: rawTitle,
        obtainedFrom: defaultOrigin,
        occurrences: 1,
        advisoryNote,
      });
    }
  }

  return Array.from(map.values());
}
