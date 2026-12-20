import {
  AMBIGUOUS_BOOKS_REQUIRING_AUTHOR,
  findLateCenturySourceMatches,
  KNOWN_FOOTNOTE_AUTHORS,
} from './stylebook-data';
import {
  applyFixedHamzaLexicon,
  applyFixedShaddahLexicon,
  applyFixedTanweenLexicon,
  applyImamTitlesLexicon,
} from './fixed-arabic-lexicon';
import {
  CATEGORY_META,
  DocParagraph,
  DocSourcePart,
  EditCategory,
  EditorialEdit,
  EditorialRule,
  SourceTableEntry,
} from './types';

const MAX_PATTERN_LENGTH = 240;
const MAX_BUILTIN_PATTERN_LENGTH = 1400;
const ALLOWED_REGEX_FLAGS = /^[gimsu]*$/;
// Detects common catastrophic-backtracking nested quantifiers like (a+)+ or (\w*)*
const UNSAFE_NESTED_QUANTIFIER_RE = /\([^)]*[+*][^)]*\)[+*{]/;

const VALID_CATEGORIES = new Set<string>(Object.keys(CATEGORY_META));
const VALID_SCOPES = new Set(['all', 'document', 'footnotes']);

const BUILTIN_SENTINEL_PATTERNS = new Set([
  '__ENSURE_FOOTNOTE_PERIOD__',
  '__WARN_LATE_CENTURY_SOURCES__',
  '__SALAWAT_PBUH__',
  '__SALAWAT_AS__',
  '__SALAWAT_ALAYHA__',
  '__SALAWAT_ALAYHIMA__',
  '__SALAWAT_ALAYHIM__',
  '__QUOTE_TO_GUILLEMETS__',
  '__NORM_AR_DIGITS__',
  '__FIX_ILLA_NEGATION__',
  '__STRIP_WASL_HARAKA__',
  '__ATTACH_ISTIFHAM_HAMZA__',
  '__LEXICON_HAMZA_QAT__',
  '__LEXICON_TANWEEN__',
  '__LEXICON_SHADDAH__',
  '__LEXICON_IMAM_TITLES__',
]);

const ARABIC_DIACRITIC_CHAR_RE = /[\u064B-\u065F\u0670\u0640]/;
const ARABIC_DIACRITIC_GLOBAL_RE = /[\u064B-\u065F\u0670\u0640]/g;

const ARABIC_WORD_CHAR_CLASS =
  '\\u0621-\\u065F\\u0670-\\u06D3\\u06FA-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF';
const ARABIC_WORD_CHAR_RE = new RegExp(`[${ARABIC_WORD_CHAR_CLASS}]`);

// Detects corrupted Arabic words where «إلّا» is glued inside another word
// (e.g., باإلّاستضافة، اإلّاسئلة، اإلّانبياء), while allowing standalone «إلّا»
// and valid single-letter conjunction prefixes «وإلّا» / «فإلّا».
const EMBEDDED_ILLA_CORRUPTION_RE = new RegExp(
  `(?:(?<=[${ARABIC_WORD_CHAR_CLASS}])(?<!(?<![${ARABIC_WORD_CHAR_CLASS}])[وف])إلّا|إلّا(?=[${ARABIC_WORD_CHAR_CLASS}]))`
);

const ALGHAYR_STOPWORDS = new Set([
  'في',
  'من',
  'إلى',
  'الى',
  'على',
  'عن',
  'مع',
  'عند',
  'بين',
  'حتى',
  'أو',
  'او',
  'ثم',
  'بل',
  'لكن',
  'لا',
  'ما',
  'لم',
  'لن',
  'قد',
  'إن',
  'ان',
  'أن',
  'هو',
  'هي',
  'هم',
  'هن',
  'هذا',
  'هذه',
  'ذلك',
  'تلك',
  'الذي',
  'التي',
  'الذين',
  'كان',
  'كانت',
  'يكون',
  'تكون',
  'له',
  'لها',
  'لهم',
  'به',
  'بها',
  'بهم',
  'منه',
  'منها',
  'عنه',
  'عنها',
  'إليه',
  'اليه',
  'عليه',
  'عليها',
  'فيه',
  'فيها',
  'دون',
  'غير',
  'سوى',
  'قبل',
  'بعد',
  'أمام',
  'خلف',
  'فوق',
  'تحت',
  'ضد',
  'نحو',
  'مثل',
  'كما',
  'إذ',
  'إذا',
  'اذا',
  'لو',
  'لولا',
  'أما',
  'اما',
  'أيضاً',
  'ايضا',
  'فقط',
]);

const METALINGUISTIC_QUOTE_PREFIX_RE =
  /(?:مصطلح|لفظ|لفظة|كلمة|مفهوم|عنوان|باب|فصل|كتاب|تعبير|عبارة|معنى|دلالة)\s+$/;

const PERSIAN_TO_ARABIC_DIGIT_MAP: Record<string, string> = {
  '۰': '٠',
  '۱': '١',
  '۲': '٢',
  '۳': '٣',
  '۴': '٤',
  '۵': '٥',
  '۶': '٦',
  '۷': '٧',
  '۸': '٨',
  '۹': '٩',
};

const ASCII_TO_ARABIC_DIGIT_MAP: Record<string, string> = {
  '0': '٠',
  '1': '١',
  '2': '٢',
  '3': '٣',
  '4': '٤',
  '5': '٥',
  '6': '٦',
  '7': '٧',
  '8': '٨',
  '9': '٩',
};

function toArabicIndicDigits(str: string): string {
  return str
    .replace(/[۰-۹]/g, (d) => PERSIAN_TO_ARABIC_DIGIT_MAP[d] ?? d)
    .replace(/[0-9]/g, (d) => ASCII_TO_ARABIC_DIGIT_MAP[d] ?? d);
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips Arabic diacritics/tatweel while keeping a 1-to-1 index map back to the
 * original string so matches on vocalized text replace exact original spans cleanly.
 */
export function stripDiacriticsWithMap(text: string): {
  stripped: string;
  origIndices: number[];
} {
  let stripped = '';
  const origIndices: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ARABIC_DIACRITIC_CHAR_RE.test(ch)) continue;
    stripped += ch;
    origIndices.push(i);
  }
  return { stripped, origIndices };
}

function spanEndInOriginal(
  original: string,
  origIndices: number[],
  strippedEndExclusive: number
): number {
  if (strippedEndExclusive <= 0) return 0;
  if (strippedEndExclusive >= origIndices.length) return original.length;
  // Advance past any trailing diacritics attached to the final matched character
  let endPos = origIndices[strippedEndExclusive - 1] + 1;
  while (endPos < original.length && ARABIC_DIACRITIC_CHAR_RE.test(original[endPos])) {
    endPos++;
  }
  return endPos;
}

interface DiacriticMatchSpan {
  origStart: number;
  origEnd: number;
  matchedOriginal: string;
  strippedMatch: string;
}

function findDiacriticInsensitiveMatches(
  text: string,
  strippedRegex: RegExp
): DiacriticMatchSpan[] {
  const { stripped, origIndices } = stripDiacriticsWithMap(text);
  const spans: DiacriticMatchSpan[] = [];
  strippedRegex.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = strippedRegex.exec(stripped)) !== null) {
    const matchedStr = m[0];
    if (!matchedStr) {
      strippedRegex.lastIndex++;
      continue;
    }
    const origStart = origIndices[m.index];
    const origEnd = spanEndInOriginal(text, origIndices, m.index + matchedStr.length);
    spans.push({
      origStart,
      origEnd,
      matchedOriginal: text.slice(origStart, origEnd),
      strippedMatch: matchedStr,
    });
  }
  return spans;
}

/**
 * Applies exact original-index replacements from right to left while preserving
 * surrounding word spacing (never gluing replacement tokens onto adjacent Arabic letters).
 */
function applySpanReplacements(
  text: string,
  replacements: Array<{ origStart: number; origEnd: number; replacement: string }>
): string {
  if (replacements.length === 0) return text;
  let out = text;
  for (let i = replacements.length - 1; i >= 0; i--) {
    const { origStart, origEnd, replacement } = replacements[i];
    const beforeChar = origStart > 0 ? out[origStart - 1] : '';
    const afterChar = origEnd < out.length ? out[origEnd] : '';
    const needLeadingSpace =
      Boolean(beforeChar) &&
      ARABIC_WORD_CHAR_RE.test(beforeChar) &&
      replacement.startsWith('(');
    const needTrailingSpace =
      Boolean(afterChar) &&
      ARABIC_WORD_CHAR_RE.test(afterChar) &&
      replacement.endsWith(')');
    const finalRepl = `${needLeadingSpace ? ' ' : ''}${replacement}${needTrailingSpace ? ' ' : ''}`;
    out = out.slice(0, origStart) + finalRepl + out.slice(origEnd);
  }
  return out;
}

/**
 * Masks protected Quranic verses ﴿...﴾ (and optionally Hadith guillemets «...»)
 * using Private-Use-Area tokens so deterministic rules never corrupt sacred text.
 */
function maskProtectedSpans(
  text: string,
  options: { maskQuran: boolean; maskHadith: boolean }
): { masked: string; tokens: Map<string, string> } {
  const tokens = new Map<string, string>();
  let masked = text;
  let idx = 0;

  if (options.maskQuran && masked.includes('﴿')) {
    masked = masked.replace(/﴿[^﴾]*﴾/g, (match) => {
      const key = `\uE000Q${idx++}\uE001`;
      tokens.set(key, match);
      return key;
    });
  }

  if (options.maskHadith && masked.includes('«')) {
    masked = masked.replace(/«[^»]*»/g, (match) => {
      const key = `\uE000H${idx++}\uE001`;
      tokens.set(key, match);
      return key;
    });
  }

  return { masked, tokens };
}

const LEAKED_PLACEHOLDER_RE = /\uE000[QH]\d+\uE001/;

function restoreProtectedSpans(text: string, tokens: Map<string, string>): string {
  if (tokens.size === 0 || !text.includes('\uE000')) return text;
  // Restore in reverse insertion order so outer Hadith «...» tokens unwrap
  // BEFORE any nested Quranic ﴿...﴾ tokens inside them are restored.
  const entries = Array.from(tokens.entries()).reverse();
  let restored = text;
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (const [key, value] of entries) {
      if (restored.includes(key)) {
        restored = restored.split(key).join(value);
        changed = true;
      }
    }
    if (!changed || !restored.includes('\uE000')) break;
  }
  return restored;
}

/**
 * Self-heals paragraphs from older saved browser sessions where an earlier bug
 * leaked PUA placeholder tokens (\uE000Q1\uE001) into editedText, recomputing
 * cleanly from rawText and accepted edits.
 */
export function repairLeakedPlaceholderParagraphs(
  paragraphs: DocParagraph[],
  allEdits: EditorialEdit[],
  activeRules: EditorialRule[]
): DocParagraph[] {
  const hasAnyLeak = paragraphs.some(
    (p) =>
      LEAKED_PLACEHOLDER_RE.test(p.editedText) &&
      !LEAKED_PLACEHOLDER_RE.test(p.rawText)
  );
  if (!hasAnyLeak) return paragraphs;

  const editsByPara = new Map<string, EditorialEdit[]>();
  for (const e of allEdits) {
    const list = editsByPara.get(e.paragraphId);
    if (list) list.push(e);
    else editsByPara.set(e.paragraphId, [e]);
  }

  return paragraphs.map((p) => {
    if (
      !LEAKED_PLACEHOLDER_RE.test(p.editedText) ||
      LEAKED_PLACEHOLDER_RE.test(p.rawText)
    ) {
      return p;
    }
    const paraEdits = editsByPara.get(p.id) ?? [];
    return {
      ...p,
      editedText: recomputeParagraphTextFromEdits(
        p.rawText,
        paraEdits,
        activeRules,
        p.sourcePart
      ),
    };
  });
}

/**
 * Extracts verbatim Quranic ﴿...﴾ and Ma'soom «...» spans for byte-for-byte
 * post-AI immutability verification.
 */
export function extractProtectedSpans(text: string): {
  quran: string[];
  hadith: string[];
} {
  return {
    quran: text.match(/﴿[^﴾]*﴾/g) ?? [],
    hadith: text.match(/«[^»]*»/g) ?? [],
  };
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
      !BUILTIN_SENTINEL_PATTERNS.has(pattern) &&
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

type CompiledRuleKind =
  | 'norm_ky'
  | 'norm_digits'
  | 'footnote_period'
  | 'late_century_warning'
  | 'salawat_pbuh'
  | 'salawat_as'
  | 'salawat_alayha'
  | 'salawat_alayhima'
  | 'salawat_alayhim'
  | 'quote_to_guillemets'
  | 'quran_braces'
  | 'quran_multi_ayah'
  | 'fix_alghayr'
  | 'fix_illa_phrase'
  | 'fix_illa_negation'
  | 'strip_wasl_haraka'
  | 'attach_istifham_hamza'
  | 'lexicon_hamza_qat'
  | 'lexicon_tanween'
  | 'lexicon_shaddah'
  | 'lexicon_imam_titles'
  | 'regex';

interface CompiledRule {
  rule: EditorialRule;
  scope: 'all' | 'document' | 'footnotes';
  kind: CompiledRuleKind;
  globalRegex?: RegExp;
  singleRegex?: RegExp;
}

const COMPILED_RULE_CACHE = new WeakMap<
  EditorialRule,
  { signature: string; compiled: CompiledRule | null }
>();

function getRuleCacheSignature(rule: EditorialRule): string {
  return `${rule.enabled ? '1' : '0'}|${rule.isRegex ? '1' : '0'}|${rule.isCustom ? '1' : '0'}|${rule.scope ?? 'all'}|${rule.flags ?? ''}|${rule.pattern}|${rule.replacement}`;
}

function compileSingleRuleUncached(rule: EditorialRule): CompiledRule | null {
  if (!rule.enabled || !rule.pattern) return null;
  const scope = rule.scope ?? 'all';

  if (rule.replacement === '__NORM_AR_KY__') return { rule, scope, kind: 'norm_ky' };
  if (rule.pattern === '__NORM_AR_DIGITS__') return { rule, scope, kind: 'norm_digits' };
  if (rule.pattern === '__ENSURE_FOOTNOTE_PERIOD__') {
    return { rule, scope, kind: 'footnote_period' };
  }
  if (rule.pattern === '__WARN_LATE_CENTURY_SOURCES__') {
    return { rule, scope, kind: 'late_century_warning' };
  }
  if (rule.pattern === '__SALAWAT_PBUH__') return { rule, scope, kind: 'salawat_pbuh' };
  if (rule.pattern === '__SALAWAT_AS__') return { rule, scope, kind: 'salawat_as' };
  if (rule.pattern === '__SALAWAT_ALAYHA__') return { rule, scope, kind: 'salawat_alayha' };
  if (rule.pattern === '__SALAWAT_ALAYHIMA__') {
    return { rule, scope, kind: 'salawat_alayhima' };
  }
  if (rule.pattern === '__SALAWAT_ALAYHIM__') return { rule, scope, kind: 'salawat_alayhim' };
  if (rule.pattern === '__QUOTE_TO_GUILLEMETS__') {
    return { rule, scope, kind: 'quote_to_guillemets' };
  }
  if (rule.pattern === '__FIX_ILLA_NEGATION__') {
    return { rule, scope, kind: 'fix_illa_negation' };
  }
  if (rule.pattern === '__STRIP_WASL_HARAKA__') {
    return { rule, scope, kind: 'strip_wasl_haraka' };
  }
  if (rule.pattern === '__ATTACH_ISTIFHAM_HAMZA__') {
    return { rule, scope, kind: 'attach_istifham_hamza' };
  }
  if (rule.pattern === '__LEXICON_HAMZA_QAT__') {
    return { rule, scope, kind: 'lexicon_hamza_qat' };
  }
  if (rule.pattern === '__LEXICON_TANWEEN__') {
    return { rule, scope, kind: 'lexicon_tanween' };
  }
  if (rule.pattern === '__LEXICON_SHADDAH__') {
    return { rule, scope, kind: 'lexicon_shaddah' };
  }
  if (rule.pattern === '__LEXICON_IMAM_TITLES__') {
    return { rule, scope, kind: 'lexicon_imam_titles' };
  }

  if (
    rule.replacement === '__QURAN_BRACES__' ||
    rule.replacement === '__QURAN_MULTI_AYAH__' ||
    rule.replacement === '__FIX_ALGHAYR__' ||
    rule.replacement === '__FIX_ILLA_PHRASE__'
  ) {
    try {
      const baseFlags = rule.flags || 'g';
      const gFlags = baseFlags.includes('g') ? baseFlags : `${baseFlags}g`;
      const kindMap: Record<string, CompiledRuleKind> = {
        __QURAN_BRACES__: 'quran_braces',
        __QURAN_MULTI_AYAH__: 'quran_multi_ayah',
        __FIX_ALGHAYR__: 'fix_alghayr',
        __FIX_ILLA_PHRASE__: 'fix_illa_phrase',
      };
      return {
        rule,
        scope,
        kind: kindMap[rule.replacement],
        globalRegex: new RegExp(rule.pattern, gFlags),
      };
    } catch {
      return null;
    }
  }

  if (rule.isRegex) {
    const maxLen = rule.isCustom ? MAX_PATTERN_LENGTH : MAX_BUILTIN_PATTERN_LENGTH;
    if (
      rule.pattern.length > maxLen ||
      !ALLOWED_REGEX_FLAGS.test(rule.flags ?? 'g') ||
      UNSAFE_NESTED_QUANTIFIER_RE.test(rule.pattern)
    ) {
      return null;
    }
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

function compileSingleRule(rule: EditorialRule): CompiledRule | null {
  const signature = getRuleCacheSignature(rule);
  const cached = COMPILED_RULE_CACHE.get(rule);
  if (cached && cached.signature === signature) {
    return cached.compiled;
  }
  const compiled = compileSingleRuleUncached(rule);
  COMPILED_RULE_CACHE.set(rule, { signature, compiled });
  return compiled;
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

// Compiled diacritic-stripped Salawat regexes (tight around text/parens — never eat outer spaces!)
const STRIPPED_SALAWAT_SHIA_RE =
  /(?:\(\s*)?صل[ىي]\s+الله\s+عليه\s+و[آا]له(?:\s+وسلم)?(?:\s*\))?|\(\s*صلعم\s*\)/g;
const STRIPPED_SALAWAT_SUNNI_RE =
  /(?:\(\s*)?صل[ىي]\s+الله\s+عليه\s+وسلم(?:\s*\))?/g;
const STRIPPED_SALAWAT_AS_RE = /(?:\(\s*)?عليه\s+السلام(?:\s*\))?/g;
const STRIPPED_SALAWAT_ALAYHA_RE = /(?<!\(\s*)عليها\s+السلام(?!\s*\))/g;
const STRIPPED_SALAWAT_ALAYHIMA_RE = /(?<!\(\s*)عليهما\s+السلام(?!\s*\))/g;
const STRIPPED_SALAWAT_ALAYHIM_RE = /(?<!\(\s*)عليهم\s+السلام(?!\s*\))/g;

const ARABIC_WORD_WITH_TWO_LETTERS_RE = /[\u0621-\u064A]{2,}\s+[\u0621-\u064A]{2,}/;
const CODE_OR_MATH_SYMBOLS_RE = /[=+*/\\;<>[\]$]/;

const INTERNAL_AYAH_SEP_RE =
  /([\u0621-\u065F\u0670])\s*(?:\([0-9٠-٩۰-۹]+\)|۞|\*)\s*(?=[\u0621-\u065F\u0670])/g;

function applySingleCompiledRuleToChunk(
  input: string,
  entry: CompiledRule,
  sourcePart: DocSourcePart,
  lateSourceWarningCentury: number
): {
  nextText: string;
  edits: Omit<EditorialEdit, 'id' | 'paragraphId' | 'status'>[];
} {
  const { rule } = entry;
  const edits: Omit<EditorialEdit, 'id' | 'paragraphId' | 'status'>[] = [];

  if (entry.kind === 'norm_ky') {
    const matches = input.match(/[کی]/g);
    if (matches && matches.length > 0) {
      const nextText = input.replace(/ک/g, 'ك').replace(/ی/g, 'ي');
      if (nextText !== input) {
        edits.push({
          original: 'أحرف فارسية (ک / ی)',
          suggested: 'أحرف عربية قياسية (ك / ي)',
          category: rule.category,
          source: 'rule_engine',
          ruleName: rule.name,
          reason: `${rule.description} (تم توحيد ${matches.length} موضعاً).`,
        });
        return { nextText, edits };
      }
    }
    return { nextText: input, edits };
  }

  if (entry.kind === 'norm_digits') {
    let nextText = input;
    let changedCount = 0;

    // 1. Convert Persian digits (۰-۹) everywhere to standard Arabic-Indic (٠-٩)
    nextText = nextText.replace(/[۰-۹]+/g, (m) => {
      changedCount += m.length;
      return toArabicIndicDigits(m);
    });

    // 2. In footnotes, also convert ASCII digits attached to Arabic reference markers
    //    (ج54، ص236، الآية 45، الآيات 45-48، رقم 32) without touching Latin citations (Cambridge, 1990; p. 12)
    if (sourcePart === 'footnotes' || sourcePart === 'endnotes') {
      nextText = nextText.replace(
        /((?:(?<![\u0621-\u065F\u0670-\u06D3])[جص]|الآية\s+|الآيات\s+|رقم\s+))([0-9]+(?:\s*[-–]\s*[0-9]+)?)/g,
        (_full, prefix: string, digits: string) => {
          changedCount += digits.replace(/[^0-9]/g, '').length;
          return `${prefix}${toArabicIndicDigits(digits)}`;
        }
      );
    }

    if (nextText !== input && changedCount > 0) {
      edits.push({
        original: 'أرقام فارسية/لاتينية في الإحالات',
        suggested: 'أرقام عربية-هندية قياسية (٠-٩)',
        category: rule.category,
        source: 'rule_engine',
        ruleName: rule.name,
        reason: `${rule.description} (تم توحيد ${changedCount} رقماً).`,
      });
      return { nextText, edits };
    }
    return { nextText: input, edits };
  }

  if (entry.kind === 'fix_illa_negation') {
    // Linear-time contextual scan: standalone negation particle followed by 1..3 Arabic words
    // and standalone «الا» NOT followed by istiftahiyah particles (إنّ/إن/يا/هل/لعل)
    const NEGATION_WORDS = new Set([
      'لا',
      'ما',
      'لم',
      'لن',
      'ليس',
      'ليست',
      'غير',
      'سوى',
    ]);
    const ISTIFTAH_FOLLOWERS = new Set(['إنّ', 'إن', 'انّ', 'ان', 'يا', 'هل', 'لعل']);

    // Tokenize into words vs separators while tracking offsets
    const tokenRe = /([\u0621-\u065F\u0670-\u06D3]+)|([^\u0621-\u065F\u0670-\u06D3]+)/g;
    const tokens: Array<{ text: string; start: number; end: number; isWord: boolean }> = [];
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(input)) !== null) {
      tokens.push({
        text: m[0],
        start: m.index,
        end: m.index + m[0].length,
        isWord: Boolean(m[1]),
      });
    }

    const replacements: Array<{ origStart: number; origEnd: number; replacement: string }> = [];
    const seen = new Set<string>();

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok.isWord || tok.text !== 'الا') continue;

      // Check immediate following word (must not be istiftahiyah particle like «ألا إنّ»)
      let nextWord = '';
      if (i + 1 < tokens.length && /^\s+$/.test(tokens[i + 1].text) && tokens[i + 2]?.isWord) {
        nextWord = tokens[i + 2].text;
      }
      if (nextWord && ISTIFTAH_FOLLOWERS.has(nextWord)) continue;

      // Walk backwards across pure whitespace + up to 3 intervening Arabic words to find a standalone negation particle
      let wordsBetween = 0;
      let negIdx = -1;
      let j = i - 1;
      while (j >= 0 && wordsBetween <= 3) {
        const cur = tokens[j];
        if (!cur.isWord) {
          // Stop if any punctuation/clause break separates negation from الا
          if (!/^\s+$/.test(cur.text)) break;
          j--;
          continue;
        }
        const bare = cur.text.replace(ARABIC_DIACRITIC_GLOBAL_RE, '');
        if (NEGATION_WORDS.has(bare)) {
          if (wordsBetween >= 1) {
            negIdx = j;
          }
          break;
        }
        wordsBetween++;
        j--;
      }

      if (negIdx !== -1) {
        const ctxStart = tokens[negIdx].start;
        const ctxEnd = tok.end;
        const origSnippet = input.slice(ctxStart, ctxEnd);
        const suggSnippet = input.slice(ctxStart, tok.start) + 'إلّا';
        replacements.push({
          origStart: tok.start,
          origEnd: tok.end,
          replacement: 'إلّا',
        });
        const key = `${origSnippet}→${suggSnippet}`;
        if (!seen.has(key)) {
          seen.add(key);
          edits.push({
            original: origSnippet,
            suggested: suggSnippet,
            category: rule.category,
            source: 'rule_engine',
            ruleName: rule.name,
            reason: rule.description,
          });
        }
      }
    }

    if (replacements.length > 0) {
      let out = input;
      for (let k = replacements.length - 1; k >= 0; k--) {
        const r = replacements[k];
        out = out.slice(0, r.origStart) + r.replacement + out.slice(r.origEnd);
      }
      return { nextText: out, edits };
    }
    return { nextText: input, edits };
  }

  if (entry.kind === 'footnote_period') {
    const trimmedEnd = input.trimEnd();
    // Do not append a period after terminal punctuation or open trailing cues (: ، ؛)
    const endsWithExcludedPunct = /[.؟?!:،؛]$/.test(trimmedEnd);
    if (trimmedEnd.length > 0 && !endsWithExcludedPunct) {
      let sampleStart = Math.max(0, trimmedEnd.length - 24);
      // Never slice through the middle of a PUA placeholder token (\uE000...\uE001)
      const openBefore = trimmedEnd.lastIndexOf('\uE000', sampleStart);
      const closeBefore =
        sampleStart > 0 ? trimmedEnd.lastIndexOf('\uE001', sampleStart - 1) : -1;
      if (openBefore !== -1 && openBefore > closeBefore) {
        sampleStart = openBefore;
      }
      const tailSample = trimmedEnd.slice(sampleStart);
      edits.push({
        original: tailSample,
        suggested: `${tailSample}.`,
        category: rule.category,
        source: 'rule_engine',
        ruleName: rule.name,
        reason: rule.description,
      });
      return { nextText: `${trimmedEnd}.`, edits };
    }
    return { nextText: input, edits };
  }

  if (entry.kind === 'late_century_warning') {
    const lateMatches = findLateCenturySourceMatches(
      input,
      lateSourceWarningCentury
    );
    for (const late of lateMatches) {
      edits.push({
        original: late.title,
        suggested: late.title,
        category: 'footnote',
        source: 'rule_engine',
        ruleName: `تنبيه مصدر متأخر (القرن ${late.century} هـ)`,
        reason: late.suggestion,
        reference: late.author
          ? `${late.title} — ${late.author} (القرن ${late.century} هـ)`
          : `${late.title} (القرن ${late.century} هـ)`,
        isAdvisory: true,
      });
    }
    return { nextText: input, edits };
  }

  if (entry.kind === 'salawat_pbuh') {
    const shiaSpans = findDiacriticInsensitiveMatches(input, STRIPPED_SALAWAT_SHIA_RE);
    const sunniSpans = findDiacriticInsensitiveMatches(input, STRIPPED_SALAWAT_SUNNI_RE);

    const replacements: Array<{ origStart: number; origEnd: number; replacement: string }> = [];
    const seen = new Set<string>();

    for (const span of shiaSpans) {
      replacements.push({
        origStart: span.origStart,
        origEnd: span.origEnd,
        replacement: '(ص)',
      });
      const key = `${span.matchedOriginal}→(ص)`;
      if (!seen.has(key)) {
        seen.add(key);
        edits.push({
          original: span.matchedOriginal,
          suggested: '(ص)',
          category: rule.category,
          source: 'rule_engine',
          ruleName: rule.name,
          reason: rule.description,
        });
      }
    }

    // Warn (non-destructively) on «صلى الله عليه وسلم» (without وآله) so Sunni source quotes stay safe
    for (const span of sunniSpans) {
      const overlapsShia = shiaSpans.some(
        (s) => span.origStart < s.origEnd && span.origEnd > s.origStart
      );
      if (overlapsShia) continue;
      edits.push({
        original: span.matchedOriginal,
        suggested: '(ص)',
        category: rule.category,
        source: 'rule_engine',
        ruleName: 'تنبيه صيغة صلاة بدون «وآله» (مراجعة المحقّق)',
        reason:
          'وُجدت صيغة «صلى الله عليه وسلم» دون «وآله»؛ يُترك القرار للمحقّق بتحويلها إلى (ص) أو إبقائها حرفياً إذا كانت منقولة من مصدر سنّي.',
        isAdvisory: true,
      });
    }

    const nextText = applySpanReplacements(input, replacements);
    return { nextText, edits };
  }

  if (
    entry.kind === 'salawat_as' ||
    entry.kind === 'salawat_alayha' ||
    entry.kind === 'salawat_alayhima' ||
    entry.kind === 'salawat_alayhim'
  ) {
    const regexByKind: Record<string, RegExp> = {
      salawat_as: STRIPPED_SALAWAT_AS_RE,
      salawat_alayha: STRIPPED_SALAWAT_ALAYHA_RE,
      salawat_alayhima: STRIPPED_SALAWAT_ALAYHIMA_RE,
      salawat_alayhim: STRIPPED_SALAWAT_ALAYHIM_RE,
    };
    const spans = findDiacriticInsensitiveMatches(input, regexByKind[entry.kind]);
    const replacements: Array<{ origStart: number; origEnd: number; replacement: string }> = [];
    const seen = new Set<string>();

    for (const span of spans) {
      if (span.matchedOriginal === rule.replacement) continue;
      replacements.push({
        origStart: span.origStart,
        origEnd: span.origEnd,
        replacement: rule.replacement,
      });
      const key = `${span.matchedOriginal}→${rule.replacement}`;
      if (!seen.has(key)) {
        seen.add(key);
        edits.push({
          original: span.matchedOriginal,
          suggested: rule.replacement,
          category: rule.category,
          source: 'rule_engine',
          ruleName: rule.name,
          reason: rule.description,
        });
      }
    }

    const nextText = applySpanReplacements(input, replacements);
    return { nextText, edits };
  }

  if (entry.kind === 'quran_braces') {
    const regex = entry.globalRegex;
    if (!regex) return { nextText: input, edits };
    regex.lastIndex = 0;
    const foundPairs: Array<{ from: string; to: string }> = [];

    const nextText = input.replace(regex, (matched: string, inner: string) => {
      const strippedInner = inner.replace(ARABIC_DIACRITIC_GLOBAL_RE, '').trim();
      // Only treat {...} as a Quranic verse when it has >= 2 Arabic words and no math/code operators
      if (
        !ARABIC_WORD_WITH_TWO_LETTERS_RE.test(strippedInner) ||
        CODE_OR_MATH_SYMBOLS_RE.test(inner)
      ) {
        return matched;
      }
      const replaced = `﴿${inner.trim()}﴾`;
      if (matched !== replaced) {
        foundPairs.push({ from: matched, to: replaced });
      }
      return replaced;
    });

    if (nextText !== input && foundPairs.length > 0) {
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
      return { nextText, edits };
    }
    return { nextText: input, edits };
  }

  if (entry.kind === 'quran_multi_ayah') {
    const regex = entry.globalRegex;
    if (!regex) return { nextText: input, edits };
    regex.lastIndex = 0;
    const foundPairs: Array<{ from: string; to: string }> = [];

    const nextText = input.replace(regex, (matched: string, inner: string) => {
      INTERNAL_AYAH_SEP_RE.lastIndex = 0;
      const updatedInner = inner.replace(INTERNAL_AYAH_SEP_RE, '$1 (*) ');
      const replaced = `﴿${updatedInner}﴾`;
      if (replaced !== matched) {
        foundPairs.push({ from: matched, to: replaced });
      }
      return replaced;
    });

    if (nextText !== input && foundPairs.length > 0) {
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
      return { nextText, edits };
    }
    return { nextText: input, edits };
  }

  if (entry.kind === 'quote_to_guillemets') {
    const quoteRe = /"([^"\n]{2,})"|“([^”\n]{2,})”/g;
    const foundPairs: Array<{ from: string; to: string }> = [];

    const nextText = input.replace(
      quoteRe,
      (matched: string, g1: string | undefined, g2: string | undefined, offset: number) => {
        const inner = (g1 ?? g2 ?? '').trim();
        if (!inner) return matched;
        // Preserve short single/two-word terms preceded by metalinguistic labels (e.g. مصطلح "الغيبة")
        const precedingContext = input.slice(Math.max(0, offset - 25), offset);
        const wordCount = inner.split(/\s+/).filter(Boolean).length;
        if (wordCount <= 2 && METALINGUISTIC_QUOTE_PREFIX_RE.test(precedingContext)) {
          return matched;
        }
        const replaced = `«${inner}»`;
        if (matched !== replaced) {
          foundPairs.push({ from: matched, to: replaced });
        }
        return replaced;
      }
    );

    if (nextText !== input && foundPairs.length > 0) {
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
      return { nextText, edits };
    }
    return { nextText: input, edits };
  }

  if (entry.kind === 'fix_alghayr') {
    const regex = entry.globalRegex;
    if (!regex) return { nextText: input, edits };
    regex.lastIndex = 0;
    const foundPairs: Array<{ from: string; to: string }> = [];

    const nextText = input.replace(regex, (matched: string, nextWord: string) => {
      const cleanWord = nextWord.replace(ARABIC_DIACRITIC_GLOBAL_RE, '');
      // Guard: «الغير» meaning "others" (e.g. ولا يضر الغير في ذلك / حق الغير والنفس / مال الغير المشروع)
      if (
        cleanWord.length < 3 ||
        ALGHAYR_STOPWORDS.has(cleanWord) ||
        cleanWord.startsWith('ال') ||
        cleanWord.startsWith('وال') ||
        cleanWord.startsWith('فال') ||
        cleanWord.startsWith('بال') ||
        cleanWord.startsWith('كال') ||
        cleanWord.startsWith('لل') ||
        /^[وفبلك]/.test(cleanWord)
      ) {
        return matched;
      }
      const replaced = `غير ال${nextWord}`;
      foundPairs.push({ from: matched, to: replaced });
      return replaced;
    });

    if (nextText !== input && foundPairs.length > 0) {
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
      return { nextText, edits };
    }
    return { nextText: input, edits };
  }

  if (entry.kind === 'fix_illa_phrase') {
    const regex = entry.globalRegex;
    if (!regex) return { nextText: input, edits };
    regex.lastIndex = 0;
    const foundPairs: Array<{ from: string; to: string }> = [];
    const nextText = input.replace(regex, (matched: string) => {
      const replaced =
        matched === 'والا' ? 'وإلّا' : matched.replace(/^الا/, 'إلّا');
      if (matched !== replaced) {
        foundPairs.push({ from: matched, to: replaced });
      }
      return replaced;
    });
    if (nextText !== input && foundPairs.length > 0) {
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
      return { nextText, edits };
    }
    return { nextText: input, edits };
  }

  if (entry.kind === 'strip_wasl_haraka') {
    const WASL_CANDIDATE_RE =
      /(?<![\u0621-\u065F\u0670-\u06D3])((?:[وف][\u064E\u064F\u0650]?)?(?:[بك][\u064E\u064F\u0650]?)?)ا([\u064E\u064F\u0650])([\u0621-\u065F\u0670\u0671\u067E\u0686\u0698\u06A9\u06AF\u06CC]+)/g;
    const AL_EXCLUDED_NON_WASL = new Set([
      'الا',
      'الم',
      'اليس',
      'اليست',
      'الست',
      'الى',
      'الي',
      'اليه',
      'اليها',
      'اليهم',
      'اليهن',
      'اليك',
      'اليكم',
      'اليكما',
      'الينا',
      'اليم',
      'اليف',
      'الف',
    ]);
    const foundPairs: Array<{ from: string; to: string }> = [];

    const nextText = input.replace(
      WASL_CANDIDATE_RE,
      (matched: string, proclitic = '', haraka: string, rest: string) => {
        const strippedCore = `ا${rest}`
          .replace(ARABIC_DIACRITIC_GLOBAL_RE, '')
          .replace(/ک/g, 'ك')
          .replace(/ی/g, 'ي');
        const baseLen = strippedCore.length;
        if (baseLen < 3) return matched;

        let isWasl = false;

        // 1. Definite article «ال» (sukun on lam, Allah/Alladhi shaddah, solar letter shaddah, or unvoweled lam in simple-min)
        if (rest.startsWith('ل')) {
          if (/^ل\u0652[\u0621-\u064A\u0671\u067E\u0686\u0698\u06A9\u06AF\u06CC]/.test(rest)) {
            isWasl = true;
          } else if (/^ل(?:[\u064E\u064F\u0650\u0670]?\u0651|\u0651[\u064E\u064F\u0650\u0670]?)(?:ه|ذ|ت|ل)/.test(rest)) {
            isWasl = true;
          } else if (/^ل[تثدذرزسشصضطظنل][\u064E\u064F\u0650\u0670]?\u0651/.test(rest)) {
            isWasl = true;
          } else if (
            haraka === '\u064E' &&
            baseLen >= 4 &&
            !AL_EXCLUDED_NON_WASL.has(strippedCore) &&
            /^ل(?![\u064B-\u0651\u0670])[\u0621-\u064A\u0671\u067E\u0686\u0698\u06A9\u06AF\u06CC]/.test(rest)
          ) {
            isWasl = true;
          }
        }

        // 2. Classical Hamzat al-Wasl nouns (اسم، ابن، امرؤ، امرأة، اثنان...)
        if (!isWasl && /^(?:س\u0652?م|ب\u0652?ن|م\u0652?ر[ؤأئا]|ث\u0652?ن[ايت])/.test(rest)) {
          isWasl = true;
        }

        // 3. Form X verbs & masdars (استفعل / استفعال), excluding mistyped «أستاذ»
        if (
          !isWasl &&
          baseLen >= 5 &&
          /^س\u0652?ت/.test(rest) &&
          !strippedCore.startsWith('استاذ')
        ) {
          isWasl = true;
        }

        // 4. Form VIII assimilated «اتّ...» (اتّقوا، اتّبعوا، اتّخذوا، اتّحاد) — supports both shaddah+vowel orders
        if (!isWasl && baseLen >= 4 && /^ت[\u064E\u064F\u0650]?\u0651/.test(rest)) {
          isWasl = true;
        }

        // 5. Form I imperatives with dammah (اُفْعُلْ: اُدْخُلُوا، اُكْتُبْ، اُخْرُجْ)
        if (
          !isWasl &&
          haraka === '\u064F' &&
          /^[\u0621-\u064A]\u0652[\u0621-\u064A]\u064F/.test(rest)
        ) {
          isWasl = true;
        }

        // 6. Form I imperatives & Form VII/VIII verbs with kasrah (اِهْدِنَا، اِعْلَمُوا، اِغْفِرْ، اِنْطَلَقَ، اِجْتَنِبُوا)
        //    excluding Form IV masdars on pattern إِفْعَال (e.g. اِسْلَام / اِنْزَال)
        if (
          !isWasl &&
          haraka === '\u0650' &&
          /^[\u0621-\u064A]\u0652[\u0621-\u064A][\u064E\u0650]/.test(rest) &&
          !/^[\u0621-\u064A]\u0652[\u0621-\u064A]\u064E?ا[\u0621-\u064A][\u064B-\u0652]*$/.test(rest)
        ) {
          isWasl = true;
        }

        if (!isWasl) return matched;
        const replaced = `${proclitic}ا${rest}`;
        if (replaced !== matched) {
          foundPairs.push({ from: matched, to: replaced });
        }
        return replaced;
      }
    );

    if (nextText !== input && foundPairs.length > 0) {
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
      return { nextText, edits };
    }
    return { nextText: input, edits };
  }

  if (entry.kind === 'attach_istifham_hamza') {
    const ISTIFHAM_RE =
      /(^|[\s﴿«(\[،؛:.!؟\-–—])(أ\u064E?)[ \t\u00A0]+([\u0621-\u064A\u0671\u067E\u0686\u0698\u06A9\u06AF\u06CC][\u0621-\u065F\u0670\u0671\u067E\u0686\u0698\u06A9\u06AF\u06CC]*)/g;
    const METALINGUISTIC_LABEL_BEFORE_RE =
      /(?:حرف|بند|فقرة|قسم|فرع|نقطة|مجموعة|فئة|خيار|رمز|نموذج|نسخة|النسخة|المخطوطة|صنف|درجة|فصل)\s+$/;
    const BARE_HAMZA_INTERROGATIVE_WORDS = new Set([
      'فلا',
      'فمن',
      'فان',
      'فإن',
      'فلم',
      'فلما',
      'فغير',
      'فانت',
      'فأنت',
      'فانتم',
      'فأنتم',
      'فكل',
      'فإنهم',
      'فانهم',
      'فهل',
      'ليس',
      'ليست',
      'لست',
      'لستم',
      'لم',
      'لما',
      'لا',
      'ولم',
      'ولو',
      'وكلما',
      'ومن',
      'وان',
      'وإن',
      'وليس',
      'انت',
      'أنت',
      'انتم',
      'أنتم',
      'انك',
      'إنك',
      'انا',
      'أنا',
      'اذا',
      'إذا',
      'ان',
      'إن',
      'انكم',
      'إنكم',
      'انهم',
      'إنهم',
      'اننا',
      'إننا',
      'ام',
      'أم',
      'ثم',
      'غير',
      'رأيت',
      'رايت',
      'رأيتم',
      'رايتم',
      'تأمرون',
      'تامرون',
      'تجعل',
      'تحسب',
      'تقول',
      'تقولون',
      'تعلم',
      'تعلمون',
      'فعل',
      'كان',
      'تريد',
      'هذا',
      'هذه',
      'هو',
      'هي',
      'هم',
      'من',
      'كلما',
    ]);
    const foundPairs: Array<{ from: string; to: string }> = [];

    const nextText = input.replace(
      ISTIFHAM_RE,
      (
        matched: string,
        boundary: string,
        hamza: string,
        nextWord: string,
        offset: number
      ) => {
        const beforeCtx = input.slice(
          Math.max(0, offset - 28),
          offset + boundary.length
        );
        if (METALINGUISTIC_LABEL_BEFORE_RE.test(beforeCtx)) {
          return matched;
        }
        // For bare unvoweled «أ » (without fathah), require either Quranic/citation context or a known interrogative follower
        // so list markers like «أ مقدمة البحث» are never falsely glued.
        if (hamza === 'أ') {
          const cleanNext = nextWord
            .replace(ARABIC_DIACRITIC_GLOBAL_RE, '')
            .replace(/ک/g, 'ك')
            .replace(/ی/g, 'ي');
          const inQuranBoundary = boundary === '﴿';
          if (
            !inQuranBoundary &&
            !BARE_HAMZA_INTERROGATIVE_WORDS.has(cleanNext)
          ) {
            return matched;
          }
        }
        const replaced = `${boundary}${hamza}${nextWord}`;
        if (replaced !== matched) {
          const trimmedFrom = matched.slice(boundary.length);
          const trimmedTo = `${hamza}${nextWord}`;
          foundPairs.push({ from: trimmedFrom, to: trimmedTo });
        }
        return replaced;
      }
    );

    if (nextText !== input && foundPairs.length > 0) {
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
      return { nextText, edits };
    }
    return { nextText: input, edits };
  }

  if (
    entry.kind === 'lexicon_hamza_qat' ||
    entry.kind === 'lexicon_tanween' ||
    entry.kind === 'lexicon_shaddah' ||
    entry.kind === 'lexicon_imam_titles'
  ) {
    const handler =
      entry.kind === 'lexicon_hamza_qat'
        ? applyFixedHamzaLexicon
        : entry.kind === 'lexicon_tanween'
          ? applyFixedTanweenLexicon
          : entry.kind === 'lexicon_shaddah'
            ? applyFixedShaddahLexicon
            : applyImamTitlesLexicon;
    const res = handler(input);
    if (res.nextText !== input && res.pairs.length > 0) {
      const seen = new Set<string>();
      for (const pair of res.pairs) {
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
      return { nextText: res.nextText, edits };
    }
    return { nextText: input, edits };
  }

  const regex = entry.globalRegex;
  if (!regex) return { nextText: input, edits };
  regex.lastIndex = 0;

  const foundPairs: Array<{ from: string; to: string }> = [];
  const nextText = input.replace(regex, (matched: string) => {
    const replaced = entry.singleRegex
      ? matched.replace(entry.singleRegex, rule.replacement)
      : rule.replacement;
    if (
      !hasCorruptedEmbeddedIlla(matched) &&
      hasCorruptedEmbeddedIlla(replaced)
    ) {
      return matched;
    }
    if (matched !== replaced) {
      foundPairs.push({ from: matched, to: replaced });
    }
    return replaced;
  });

  if (
    nextText !== input &&
    foundPairs.length > 0 &&
    !(!hasCorruptedEmbeddedIlla(input) && hasCorruptedEmbeddedIlla(nextText))
  ) {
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
    return { nextText, edits };
  }

  return { nextText: input, edits };
}

const RULES_PROTECTING_HADITH_SPANS = new Set([
  'rule-phrase-alghayr',
  'rule-spell-illa-negation',
  'rule-spell-illa-phrases',
  'rule-salawat-pbuh-standard',
  'rule-salawat-as-standard',
  'rule-lexicon-hamza-qat',
  'rule-lexicon-tanween',
  'rule-lexicon-shaddah',
  'rule-lexicon-imam-titles',
]);

const RULES_ALLOWED_INSIDE_QURAN_SPANS = new Set([
  'rule-punct-waw-space',
  'rule-punct-istifham-hamza-space',
  'rule-orth-wasl-no-haraka',
]);

function applyCompiledRulesToText(
  text: string,
  compiledRules: CompiledRule[],
  sourcePart: DocSourcePart,
  lateSourceWarningCentury = 14
): RuleMatchResult {
  let current = text;
  const edits: Omit<EditorialEdit, 'id' | 'paragraphId' | 'status'>[] = [];

  for (const entry of compiledRules) {
    const isNotePart = sourcePart === 'footnotes' || sourcePart === 'endnotes';
    if (entry.scope === 'footnotes' && !isNotePart) continue;
    if (entry.scope === 'document' && isNotePart) continue;

    // Strictly mask Quranic ﴿...﴾ spans for all non-Quran rules except explicitly permitted spacing fixes
    const shouldMaskQuran =
      entry.rule.category !== 'quran' &&
      !RULES_ALLOWED_INSIDE_QURAN_SPANS.has(entry.rule.id);
    const shouldMaskHadith = RULES_PROTECTING_HADITH_SPANS.has(entry.rule.id);

    if (shouldMaskQuran || shouldMaskHadith) {
      const { masked, tokens } = maskProtectedSpans(current, {
        maskQuran: shouldMaskQuran,
        maskHadith: shouldMaskHadith,
      });
      const step = applySingleCompiledRuleToChunk(
        masked,
        entry,
        sourcePart,
        lateSourceWarningCentury
      );
      const restoredNext =
        step.nextText === masked
          ? current
          : restoreProtectedSpans(step.nextText, tokens);
      // Safety invariant: never accept a mutation that damaged or leaked a protected placeholder
      const introducedLeak =
        !LEAKED_PLACEHOLDER_RE.test(current) &&
        LEAKED_PLACEHOLDER_RE.test(restoredNext);
      if (!introducedLeak) {
        current = restoredNext;
        for (const e of step.edits) {
          const restoredOrig = restoreProtectedSpans(e.original, tokens);
          const restoredSugg = restoreProtectedSpans(e.suggested, tokens);
          if (
            LEAKED_PLACEHOLDER_RE.test(restoredOrig) ||
            LEAKED_PLACEHOLDER_RE.test(restoredSugg)
          ) {
            continue;
          }
          edits.push({
            ...e,
            original: restoredOrig,
            suggested: restoredSugg,
          });
        }
      }
    } else {
      const step = applySingleCompiledRuleToChunk(
        current,
        entry,
        sourcePart,
        lateSourceWarningCentury
      );
      current = step.nextText;
      edits.push(...step.edits);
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
  sourcePart: DocSourcePart = 'document',
  lateSourceWarningCentury = 14
): RuleMatchResult {
  const compiled = compileEditorialRules(rules);
  return applyCompiledRulesToText(
    text,
    compiled,
    sourcePart,
    lateSourceWarningCentury
  );
}

/**
 * Runs deterministic rules across all paragraphs, compiling regexes once for
 * high throughput on large 500+ page books.
 */
export function runDeterministicRulesOnParagraphs(
  paragraphs: DocParagraph[],
  rules: EditorialRule[],
  lateSourceWarningCentury = 14
): {
  updatedParagraphs: DocParagraph[];
  edits: EditorialEdit[];
} {
  const compiled = compileEditorialRules(rules);
  const multiEnterEnabled = rules.some(
    (r) => r.id === 'rule-punct-multi-enter' && r.enabled
  );
  const allEdits: EditorialEdit[] = [];
  let editCounter = 1;

  const updatedParagraphs = paragraphs.map((p) => {
    if (
      multiEnterEnabled &&
      p.sourcePart === 'document' &&
      p.extraEmptyBeforeXmlIndices &&
      p.extraEmptyBeforeXmlIndices.length > 0
    ) {
      const count = p.extraEmptyBeforeXmlIndices.length;
      allEdits.push({
        id: `rule-${p.id}-enter-${editCounter++}`,
        paragraphId: p.id,
        original: `${count} سطر فارغ زائد (Enter مكرّر)`,
        suggested: 'فاصل فقري واحد فقط (Enter واحد)',
        category: 'punctuation',
        source: 'rule_engine',
        ruleName: 'حذف الأسطر الفارغة المكررة بين الفقرات (إبقاء Enter واحد فقط)',
        reason: `تم رصد ${count} ضغطة Enter فارغة زائدة قبل هذه الفقرة؛ ستُحذف تلقائياً عند التصدير ليبقى فاصل فقري واحد فقط.`,
        status: 'accepted',
        isEmptyEnterCleanup: true,
      });
    }

    const result = applyCompiledRulesToText(
      p.rawText,
      compiled,
      p.sourcePart,
      lateSourceWarningCentury
    );
    for (const edit of result.edits) {
      allEdits.push({
        ...edit,
        id: `rule-${p.id}-${editCounter++}`,
        paragraphId: p.id,
        status: edit.isAdvisory ? 'pending' : 'accepted',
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

export function hasCorruptedEmbeddedIlla(text: string): boolean {
  return EMBEDDED_ILLA_CORRUPTION_RE.test(text);
}

export interface ReplacementTarget {
  startOffset?: number;
  endOffset?: number;
  contextBefore?: string;
  contextAfter?: string;
}

export interface EditorialPatch extends ReplacementTarget {
  paragraphId: string;
  original: string;
  suggested: string;
  documentVersion?: number;
}

function hasTargetMetadata(target?: ReplacementTarget): boolean {
  if (!target) return false;
  return (
    target.startOffset !== undefined ||
    target.endOffset !== undefined ||
    (typeof target.contextBefore === 'string' && target.contextBefore.length > 0) ||
    (typeof target.contextAfter === 'string' && target.contextAfter.length > 0)
  );
}

function matchesArabicBoundaryAt(
  text: string,
  index: number,
  original: string,
  startsWithArabic: boolean,
  endsWithArabic: boolean
): boolean {
  if (startsWithArabic && index > 0 && ARABIC_WORD_CHAR_RE.test(text[index - 1])) {
    return false;
  }
  const endIndex = index + original.length;
  if (
    endsWithArabic &&
    endIndex < text.length &&
    ARABIC_WORD_CHAR_RE.test(text[endIndex])
  ) {
    return false;
  }
  return true;
}

/**
 * Locates `original` inside `text` respecting Arabic word boundaries.
 * Returns exact UTF-16 offsets and surrounding context ONLY when there is a single
 * unambiguous occurrence; otherwise returns `undefined`.
 */
export function locateUniqueEditTarget(
  text: string,
  original: string,
  contextRadius = 24
): ReplacementTarget | undefined {
  if (!text || !original) return undefined;

  const startsWithArabic = ARABIC_WORD_CHAR_RE.test(original[0]);
  const endsWithArabic = ARABIC_WORD_CHAR_RE.test(
    original[original.length - 1]
  );

  let foundIdx = -1;
  let searchFrom = 0;
  while (searchFrom <= text.length - original.length) {
    const idx = text.indexOf(original, searchFrom);
    if (idx === -1) break;
    if (
      matchesArabicBoundaryAt(
        text,
        idx,
        original,
        startsWithArabic,
        endsWithArabic
      )
    ) {
      if (foundIdx !== -1) {
        // More than one boundary-valid match: ambiguous, do not guess offsets
        return undefined;
      }
      foundIdx = idx;
    }
    searchFrom = idx + 1;
  }

  if (foundIdx === -1) return undefined;

  const endOffset = foundIdx + original.length;
  return {
    startOffset: foundIdx,
    endOffset,
    contextBefore: text.slice(Math.max(0, foundIdx - contextRadius), foundIdx),
    contextAfter: text.slice(
      endOffset,
      Math.min(text.length, endOffset + contextRadius)
    ),
  };
}

/**
 * Safely applies a targeted single-occurrence patch with offset/context verification.
 * Returns `applied: false` without mutating text if offsets or context are stale or ambiguous.
 */
export function applyEditorialPatchSafely(
  text: string,
  patch: EditorialPatch
): { applied: boolean; text: string; reason?: string } {
  if (!patch.original || patch.original === patch.suggested) {
    return { applied: false, text, reason: 'noop_patch' };
  }

  const startsWithArabic = ARABIC_WORD_CHAR_RE.test(patch.original[0]);
  const endsWithArabic = ARABIC_WORD_CHAR_RE.test(
    patch.original[patch.original.length - 1]
  );

  // 1) Strict offset validation when both bounds are provided
  if (patch.startOffset !== undefined || patch.endOffset !== undefined) {
    const start = patch.startOffset;
    const end = patch.endOffset;
    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end < start ||
      end > text.length
    ) {
      return { applied: false, text, reason: 'invalid_offsets' };
    }
    if (text.slice(start, end) !== patch.original) {
      return { applied: false, text, reason: 'offset_text_mismatch' };
    }
    if (
      patch.contextBefore &&
      !text.slice(0, start).endsWith(patch.contextBefore)
    ) {
      return { applied: false, text, reason: 'context_before_mismatch' };
    }
    if (
      patch.contextAfter &&
      !text.slice(end).startsWith(patch.contextAfter)
    ) {
      return { applied: false, text, reason: 'context_after_mismatch' };
    }

    const candidate = text.slice(0, start) + patch.suggested + text.slice(end);
    if (!hasCorruptedEmbeddedIlla(text) && hasCorruptedEmbeddedIlla(candidate)) {
      return { applied: false, text, reason: 'embedded_illa_guard' };
    }
    return { applied: true, text: candidate };
  }

  // 2) Context-disambiguated single-occurrence lookup when contextBefore/After are supplied
  if (patch.contextBefore || patch.contextAfter) {
    const matches: number[] = [];
    let searchFrom = 0;
    while (searchFrom <= text.length - patch.original.length) {
      const idx = text.indexOf(patch.original, searchFrom);
      if (idx === -1) break;
      const beforeOk =
        !patch.contextBefore ||
        text.slice(0, idx).endsWith(patch.contextBefore);
      const afterOk =
        !patch.contextAfter ||
        text.slice(idx + patch.original.length).startsWith(patch.contextAfter);
      const boundaryOk = matchesArabicBoundaryAt(
        text,
        idx,
        patch.original,
        startsWithArabic,
        endsWithArabic
      );
      if (beforeOk && afterOk && boundaryOk) {
        matches.push(idx);
      }
      searchFrom = idx + 1;
    }

    if (matches.length === 0) {
      return { applied: false, text, reason: 'context_not_found' };
    }
    if (matches.length > 1) {
      return { applied: false, text, reason: 'ambiguous_context' };
    }

    const matchIdx = matches[0];
    const candidate =
      text.slice(0, matchIdx) +
      patch.suggested +
      text.slice(matchIdx + patch.original.length);
    if (!hasCorruptedEmbeddedIlla(text) && hasCorruptedEmbeddedIlla(candidate)) {
      return { applied: false, text, reason: 'embedded_illa_guard' };
    }
    return { applied: true, text: candidate };
  }

  const next = replaceRespectingArabicWordBoundaries(
    text,
    patch.original,
    patch.suggested
  );
  if (next === text) {
    return { applied: false, text, reason: 'no_boundary_match' };
  }
  return { applied: true, text: next };
}

/**
 * Replaces `original` with `suggested` while respecting Arabic Unicode word boundaries
 * whenever `original` starts or ends with an Arabic letter, preventing short particles
 * like «لا» or «الا» from mutating the inside of words like «الأسئلة» or «بالاستضافة».
 *
 * When `target` provides `startOffset`/`endOffset` or `contextBefore`/`contextAfter`,
 * ONLY that verified single occurrence is replaced (never mutating other duplicates).
 */
export function replaceRespectingArabicWordBoundaries(
  text: string,
  original: string,
  suggested: string,
  target?: ReplacementTarget
): string {
  if (!original || original === suggested || !text.includes(original)) {
    return text;
  }

  if (hasTargetMetadata(target)) {
    const patchResult = applyEditorialPatchSafely(text, {
      paragraphId: '',
      original,
      suggested,
      ...target,
    });
    return patchResult.applied ? patchResult.text : text;
  }

  const startsWithArabic = ARABIC_WORD_CHAR_RE.test(original[0]);
  const endsWithArabic = ARABIC_WORD_CHAR_RE.test(
    original[original.length - 1]
  );

  let candidate: string;
  if (startsWithArabic || endsWithArabic) {
    const escaped = escapeRegExp(original);
    const prefix = startsWithArabic ? `(?<![${ARABIC_WORD_CHAR_CLASS}])` : '';
    const suffix = endsWithArabic ? `(?![${ARABIC_WORD_CHAR_CLASS}])` : '';
    const boundaryRe = new RegExp(`${prefix}${escaped}${suffix}`, 'g');
    candidate = text.replace(boundaryRe, () => suggested);
  } else {
    candidate = text.split(original).join(suggested);
  }

  // Final linguistic safety guard: never allow a replacement to inject «إلّا» inside a word
  if (
    !hasCorruptedEmbeddedIlla(text) &&
    hasCorruptedEmbeddedIlla(candidate)
  ) {
    return text;
  }

  return candidate;
}

function getEditReplayPhase(edit: EditorialEdit): number {
  if (edit.id.startsWith('recheck-')) return 4;
  if (edit.id.startsWith('manual-')) return 3;
  if (edit.source === 'ai_agent' || edit.isGrammarWarning) return 2;
  if (edit.id.startsWith('tanzil-')) return 1;
  return 0;
}

export function recomputeParagraphTextFromEdits(
  rawText: string,
  editsForParagraph: EditorialEdit[],
  activeRules: EditorialRule[],
  sourcePart: DocSourcePart = 'document'
): string {
  let result = rawText;

  const hasKyAccepted = editsForParagraph.some(
    (e) => e.status === 'accepted' && e.original === 'أحرف فارسية (ک / ی)'
  );
  if (hasKyAccepted) {
    result = result.replace(/ک/g, 'ك').replace(/ی/g, 'ي');
  }

  // Deterministic phase order: Stage-1 rules (0) -> Tanzil Quran fixes (1) -> AI edits (2) -> Manual edits (3)
  const orderedEdits = [...editsForParagraph].sort(
    (a, b) => getEditReplayPhase(a) - getEditReplayPhase(b)
  );

  const appliedRuleIds = new Set<string>();
  const enabledRulesByName = new Map<string, EditorialRule>();
  for (const r of activeRules) {
    if (r.enabled && !enabledRulesByName.has(r.name)) {
      enabledRulesByName.set(r.name, r);
    }
  }

  for (const edit of orderedEdits) {
    if (edit.status !== 'accepted') continue;
    if (edit.isAdvisory || edit.isEmptyEnterCleanup) continue;
    if (edit.original === 'أحرف فارسية (ک / ی)') continue;
    if (!edit.original) continue;

    // For deterministic rule-engine edits (non-Tanzil, non-manual, non-grammar-warning), execute the rule's own context-aware handler
    if (
      edit.source === 'rule_engine' &&
      !edit.isGrammarWarning &&
      !edit.id.startsWith('tanzil-') &&
      !edit.id.startsWith('manual-') &&
      !edit.id.startsWith('recheck-')
    ) {
      const matchingRule = enabledRulesByName.get(edit.ruleName);
      if (matchingRule) {
        if (matchingRule.id.startsWith('rule-lexicon-')) {
          // Replay each accepted lexicon word/phrase individually while strictly protecting ﴿...﴾ and «...»
          const { masked, tokens } = maskProtectedSpans(result, {
            maskQuran: true,
            maskHadith: true,
          });
          const replacedMasked = replaceRespectingArabicWordBoundaries(
            masked,
            edit.original,
            edit.suggested
          );
          const restored = restoreProtectedSpans(replacedMasked, tokens);
          if (!LEAKED_PLACEHOLDER_RE.test(restored)) {
            result = restored;
          }
          continue;
        }
        if (appliedRuleIds.has(matchingRule.id)) continue;
        const compiled = compileSingleRule(matchingRule);
        if (compiled) {
          appliedRuleIds.add(matchingRule.id);
          const step = applyCompiledRulesToText(result, [compiled], sourcePart);
          if (
            !(!hasCorruptedEmbeddedIlla(result) && hasCorruptedEmbeddedIlla(step.transformedText))
          ) {
            result = step.transformedText;
          }
          continue;
        }
      }
    }

    // For Tanzil, AI, or manual replacements, apply cleanly with Arabic boundary protection
    if (edit.id.startsWith('tanzil-detect-')) {
      // Unmarked verse detection: wrap only outside already-bracketed ﴿...﴾ spans
      const { masked, tokens } = maskProtectedSpans(result, {
        maskQuran: true,
        maskHadith: false,
      });
      if (masked.includes(edit.original)) {
        const replacedMasked = replaceRespectingArabicWordBoundaries(
          masked,
          edit.original,
          edit.suggested
        );
        const restored = restoreProtectedSpans(replacedMasked, tokens);
        if (!LEAKED_PLACEHOLDER_RE.test(restored)) {
          result = restored;
        }
      } else {
        // Fallback when a Stage-1 spacing rule (e.g., «وَ إِنَّا» or «أَ فَلَا») was rejected:
        // match the same verse even if spaces remain after attached Arabic proclitics.
        const flexPattern = edit.original
          .trim()
          .split(/\s+/)
          .map((word) => {
            const escaped = escapeRegExp(word)
              .replace(/ك/g, '[كک]')
              .replace(/ي/g, '[يی]');
            // Allow optional space after 1st and 2nd leading proclitics (e.g. «أَ فَلَا», «وَ إِنَّا», «وَ بِالْحَقِّ»)
            return escaped
              .replace(
                /^([وفبلكأس][\u064B-\u065F\u0670]*)(?=[\u0621-\u064A\u0671])/,
                '$1\\s*'
              )
              .replace(
                /^([وفبلكأس][\u064B-\u065F\u0670]*\\s*[وفبلكأس][\u064B-\u065F\u0670]*)(?=[\u0621-\u064A\u0671])/,
                '$1\\s*'
              );
          })
          .join('\\s+');
        if (flexPattern) {
          const flexRe = new RegExp(flexPattern);
          if (flexRe.test(masked)) {
            const replacedMasked = masked.replace(flexRe, () => edit.suggested);
            const restored = restoreProtectedSpans(replacedMasked, tokens);
            if (!LEAKED_PLACEHOLDER_RE.test(restored)) {
              result = restored;
            }
          }
        }
      }
      continue;
    }

    const editTarget: ReplacementTarget | undefined =
      edit.startOffset !== undefined ||
      edit.endOffset !== undefined ||
      edit.contextBefore ||
      edit.contextAfter
        ? {
            startOffset: edit.startOffset,
            endOffset: edit.endOffset,
            contextBefore: edit.contextBefore,
            contextAfter: edit.contextAfter,
          }
        : undefined;

    if (edit.id.startsWith('tanzil-') || edit.id.startsWith('manual-')) {
      if (editTarget) {
        const patchResult = applyEditorialPatchSafely(result, {
          paragraphId: edit.paragraphId,
          original: edit.original,
          suggested: edit.suggested,
          ...editTarget,
        });
        if (patchResult.applied) {
          result = patchResult.text;
        }
      } else if (result.includes(edit.original)) {
        result = result.replace(edit.original, () => edit.suggested);
      } else if (edit.id.startsWith('manual-') && edit.original.length >= rawText.length * 0.6) {
        // Full-paragraph manual rewrite fallback
        result = edit.suggested;
      }
      continue;
    }

    result = replaceRespectingArabicWordBoundaries(
      result,
      edit.original,
      edit.suggested,
      editTarget
    );
  }

  return result;
}

const NON_BOOK_REFERENCE_TITLES = new Set([
  'المصدر السابق',
  'نفس المصدر',
  'المصدر نفسه',
  'المصدر',
  'السابق',
  'نفسه',
  'انظر',
  'ينظر',
  'راجع',
  'تقدم',
  'سيأتي',
  'مثله',
  'كذلك',
]);

const KNOWN_AUTHORS_NORMALIZED = new Set(
  KNOWN_FOOTNOTE_AUTHORS.map((a) =>
    a.replace(ARABIC_DIACRITIC_GLOBAL_RE, '').replace(/ک/g, 'ك').replace(/ی/g, 'ي').trim()
  )
);

const LEADING_CITATION_CUES_RE =
  /^(?:للمزيد\s+)?(?:انظر|ينظر|راجع|يُراجع|تراجع|لاحظ|قارن|وانظر|وراجع)(?:\s+أيضاً|\s+ايضا)?\s*[:،,]?\s*/;

const NARRATION_ATTRIBUTION_PREFIX_RE =
  /^(?:و?رواه|و?أخرجه|و?اخرجه|و?نقله|و?ذكره|و?أورده|و?اورده)\s+[\u0600-\u06FF\s]{2,40}?\s+في\s+/;

function cleanExtractedBookSegment(rawSeg: string): string | null {
  let cleaned = rawSeg
    .replace(/ک/g, 'ك')
    .replace(/ی/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || /^سورة\s+/.test(cleaned)) return null;

  // Strip standalone leading conjunction "و " ONLY when followed by whitespace (never strip «و» from «وسائل الشيعة»!)
  cleaned = cleaned.replace(/^و\s+/, '').trim();

  // Strip leading editorial cues like «انظر: » or «راجع: » (repeatedly if nested, e.g. «وانظر أيضاً: »)
  for (let i = 0; i < 2; i++) {
    const next = cleaned.replace(LEADING_CITATION_CUES_RE, '').trim();
    if (next === cleaned) break;
    cleaned = next;
  }

  // Strip narration prefixes like «ورواه الصدوق في الأمالي للصدوق» -> «الأمالي للصدوق»
  cleaned = cleaned.replace(NARRATION_ATTRIBUTION_PREFIX_RE, '').trim();

  if (!cleaned) return null;

  // Split by comma/colon to inspect «المؤلف، اسم الكتاب، ج...» vs «اسم الكتاب، ج...»
  const parts = cleaned
    .split(/[،,]+/)
    .map((p) => p.replace(/[:.]+$/, '').trim())
    .filter(Boolean);

  if (parts.length === 0) return null;

  let candidate = parts[0];
  const normalizedFirst = candidate.replace(ARABIC_DIACRITIC_GLOBAL_RE, '').trim();

  // If first part is a known author name (e.g., «المجلسي، بحار الأنوار»), take the second part as the book title
  if (
    parts.length >= 2 &&
    (KNOWN_AUTHORS_NORMALIZED.has(normalizedFirst) ||
      /^(?:الشيخ|العلامة|السيد|الإمام|ابن)\s+[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+)?$/.test(
        normalizedFirst
      ))
  ) {
    const second = parts[1];
    if (second && !/^(?:ج|ص|ح|رقم|الخطبة|الرسالة|الحكمة)[\s0-9٠-٩۰-۹]/.test(second)) {
      candidate = second;
    }
  }

  // Strip trailing inline volume/page markers attached without comma (e.g., «بحار الأنوار ج٥٤»)
  candidate = candidate
    .replace(/\s+(?:ج|ص|ح)\s*[0-9٠-٩۰-۹]+.*$/, '')
    .replace(/[:.،,؛;]+$/, '')
    .trim();

  const strippedKey = candidate.replace(ARABIC_DIACRITIC_GLOBAL_RE, '').trim();
  if (
    strippedKey.length < 3 ||
    strippedKey.length > 65 ||
    NON_BOOK_REFERENCE_TITLES.has(strippedKey) ||
    /^[0-9٠-٩۰-۹\s-]+$/.test(strippedKey)
  ) {
    return null;
  }

  return candidate;
}

/**
 * Automatically extracts cited books from document footnotes to build
 * the mandatory «جدول المصادر» (Page 12 of «إرشادات وقواعد العمل»).
 */
export function extractSourcesTable(
  paragraphs: DocParagraph[],
  lateSourceWarningCentury = 14
): SourceTableEntry[] {
  const footnotes = paragraphs.filter(
    (p) => p.sourcePart === 'footnotes' || p.sourcePart === 'endnotes'
  );
  const map = new Map<string, SourceTableEntry>();

  for (const fn of footnotes) {
    const segments = fn.editedText
      .split(/[؛;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const seg of segments) {
      const rawTitle = cleanExtractedBookSegment(seg);
      if (!rawTitle) continue;

      const existing = map.get(rawTitle);
      if (existing) {
        existing.occurrences += 1;
        continue;
      }

      let advisoryNote: string | undefined;
      const lateMatches = findLateCenturySourceMatches(
        rawTitle,
        lateSourceWarningCentury
      );
      if (lateMatches.length > 0) {
        advisoryNote = lateMatches[0].suggestion;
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
      } else if (
        rawTitle.includes('نهج البلاغة') ||
        rawTitle.includes('الأمالي') ||
        rawTitle.includes('الخصال') ||
        rawTitle.includes('عيون أخبار الرضا') ||
        rawTitle.includes('التوحيد') ||
        rawTitle.includes('من لا يحضره الفقيه') ||
        rawTitle.includes('التهذيب') ||
        rawTitle.includes('الاستبصار')
      ) {
        defaultOrigin = 'مكتبة مدرسة الفقاهة (ar.lib.eshia.ir) / برنامج نور';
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
