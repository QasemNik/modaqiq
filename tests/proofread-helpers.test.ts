import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGlossaryPromptBlock,
  isGeneralProofreadCategory,
  isValidPreferredProvider,
  normalizeGeneralEditCategory,
  protectedSpanListsEqual,
  sanitizeCustomRuleContext,
  sanitizeInputParagraph,
} from '../lib/proofread/validation';
import {
  buildGrammarAuditSystemInstruction,
  buildProofreadSystemInstruction,
} from '../lib/proofread/prompts';

describe('lib/proofread/validation — sanitizers & type guards', () => {
  it('excludes grammar from general proofreading categories', () => {
    assert.equal(isGeneralProofreadCategory('quran'), true);
    assert.equal(isGeneralProofreadCategory('footnote'), true);
    assert.equal(isGeneralProofreadCategory('grammar'), false);
    assert.equal(normalizeGeneralEditCategory('spelling'), 'spelling');
    assert.equal(normalizeGeneralEditCategory('grammar'), 'phrase');
    assert.equal(normalizeGeneralEditCategory('unknown'), 'phrase');
  });

  it('validates preferred AI provider allowlist strictly', () => {
    assert.equal(isValidPreferredProvider('auto'), true);
    assert.equal(isValidPreferredProvider('gemini'), true);
    assert.equal(isValidPreferredProvider('ollama_gec'), true);
    assert.equal(isValidPreferredProvider('openai_arbitrary'), false);
    assert.equal(isValidPreferredProvider(123), false);
  });

  it('sanitizes input paragraphs and rejects empty or oversized items', () => {
    assert.equal(sanitizeInputParagraph(null), null);
    assert.equal(sanitizeInputParagraph({ id: '', text: 'مرحباً' }), null);
    assert.equal(sanitizeInputParagraph({ id: 'p1', text: '   ' }), null);
    assert.equal(
      sanitizeInputParagraph({ id: 'p1', text: 'أ'.repeat(5001) }),
      null
    );

    const clean = sanitizeInputParagraph({
      id: 'p-10',
      text: 'نص تجريبي.',
      styleName: 'Heading1',
      sourcePart: 'footnotes',
    });
    assert.deepEqual(clean, {
      id: 'p-10',
      text: 'نص تجريبي.',
      styleName: 'Heading1',
      sourcePart: 'footnotes',
    });

    const fallbackPart = sanitizeInputParagraph({
      id: 'p-11',
      text: 'نص تجريبي.',
      sourcePart: 'evil_part',
    });
    assert.equal(fallbackPart?.sourcePart, 'document');
    assert.equal(fallbackPart?.styleName, 'Normal');
  });

  it('sanitizes custom rule contexts and builds glossary blocks', () => {
    assert.equal(sanitizeCustomRuleContext({ name: '', pattern: 'x' }), null);
    assert.equal(sanitizeCustomRuleContext({ name: 'r1', pattern: '' }), null);
    const rule = sanitizeCustomRuleContext({
      name: 'قاعدة تجريبية',
      pattern: 'قدس سره',
      replacement: '(قده)',
      description: 'اختصار',
    });
    assert.equal(rule?.replacement, '(قده)');
    assert.equal(buildGlossaryPromptBlock([]), '');
    assert.match(buildGlossaryPromptBlock(['الكافي', 'الصدوق']), /الكافي، الصدوق/);
  });

  it('compares protected span lists accurately', () => {
    assert.equal(protectedSpanListsEqual(['﴿آية﴾'], ['﴿آية﴾']), true);
    assert.equal(protectedSpanListsEqual(['﴿آية﴾'], ['﴿أخرى﴾']), false);
    assert.equal(protectedSpanListsEqual(['﴿آية﴾'], []), false);
  });
});

describe('lib/proofread/prompts — instruction builders', () => {
  it('builds proofread system prompt including active categories, custom rules, and glossary', () => {
    const prompt = buildProofreadSystemInstruction(
      new Set(['hadith', 'footnote']),
      [{ name: 'اختصار', pattern: 'ألف', replacement: 'ب', description: 'وصف' }],
      ['الکليني']
    );
    assert.match(prompt, /\(ص\)/);
    assert.match(prompt, /الهوامش والمصادر/);
    assert.match(prompt, /اختصار/);
    assert.match(prompt, /الکليني/);
  });

  it('switches quote protection rule properly in grammar audit prompt', () => {
    const strictPrompt = buildGrammarAuditSystemInstruction(true, []);
    const lenientPrompt = buildGrammarAuditSystemInstruction(false, []);
    assert.match(strictPrompt, /تجاهل ما بداخل هذه الأقواس تماماً/);
    assert.match(lenientPrompt, /تنبيه محتمل/);
  });
});
