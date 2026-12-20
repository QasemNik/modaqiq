import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EDITORIAL_RULES } from '../lib/default-rules';
import {
  applyEditorialPatchSafely,
  locateUniqueEditTarget,
  recomputeParagraphTextFromEdits,
  replaceRespectingArabicWordBoundaries,
  runDeterministicRulesOnParagraphs,
} from '../lib/rule-engine';
import {
  formatSkippedParagraphsWarning,
  partitionInputParagraphs,
} from '../lib/proofread/validation';
import type { DocParagraph, EditorialEdit } from '../lib/types';

describe('Targeted single-occurrence replacement & EditorialPatch', () => {
  const sentence = 'قال علي إن الكتاب موضوع علي الطاولة.';
  const firstIdx = sentence.indexOf('علي');
  const secondIdx = sentence.indexOf('علي', firstIdx + 1);

  it('replaces ONLY the targeted occurrence when startOffset/endOffset are provided', () => {
    const result = applyEditorialPatchSafely(sentence, {
      paragraphId: 'p1',
      startOffset: secondIdx,
      endOffset: secondIdx + 'علي'.length,
      original: 'علي',
      suggested: 'على',
    });

    assert.equal(result.applied, true);
    assert.equal(result.text, 'قال علي إن الكتاب موضوع على الطاولة.');

    const viaWrapper = replaceRespectingArabicWordBoundaries(sentence, 'علي', 'على', {
      startOffset: secondIdx,
      endOffset: secondIdx + 'علي'.length,
    });
    assert.equal(viaWrapper, 'قال علي إن الكتاب موضوع على الطاولة.');
  });

  it('replaces ONLY the matching occurrence when contextBefore/contextAfter disambiguate it', () => {
    const result = applyEditorialPatchSafely(sentence, {
      paragraphId: 'p1',
      original: 'علي',
      suggested: 'على',
      contextBefore: 'موضوع ',
      contextAfter: ' الطاولة.',
    });

    assert.equal(result.applied, true);
    assert.equal(result.text, 'قال علي إن الكتاب موضوع على الطاولة.');
  });

  it('rejects stale offsets and ambiguous context without mutating text', () => {
    const stale = applyEditorialPatchSafely(sentence, {
      paragraphId: 'p1',
      startOffset: 0,
      endOffset: 3,
      original: 'علي',
      suggested: 'على',
    });
    assert.equal(stale.applied, false);
    assert.equal(stale.reason, 'offset_text_mismatch');
    assert.equal(stale.text, sentence);

    const ambiguous = applyEditorialPatchSafely(sentence, {
      paragraphId: 'p1',
      original: 'علي',
      suggested: 'على',
      contextAfter: ' ',
    });
    assert.equal(ambiguous.applied, false);
    assert.equal(ambiguous.reason, 'ambiguous_context');
    assert.equal(ambiguous.text, sentence);
  });

  it('preserves exact targeting during recomputeParagraphTextFromEdits replay', () => {
    const edits: EditorialEdit[] = [
      {
        id: 'ai-p1-1',
        paragraphId: 'p1',
        original: 'علي',
        suggested: 'على',
        category: 'phrase',
        source: 'ai_agent',
        ruleName: 'تمييز حرف الجر',
        reason: 'المقصود هنا حرف الجر «على» لا اسم العلم «علي».',
        status: 'accepted',
        startOffset: secondIdx,
        endOffset: secondIdx + 'علي'.length,
      },
    ];

    const recomputed = recomputeParagraphTextFromEdits(
      sentence,
      edits,
      DEFAULT_EDITORIAL_RULES,
      'document'
    );
    assert.equal(recomputed, 'قال علي إن الكتاب موضوع على الطاولة.');
  });

  it('auto-locates exact offsets and context only when a match is unique', () => {
    const uniqueText = 'قال المحقق إن الكتاب نفيس جداً.';
    const target = locateUniqueEditTarget(uniqueText, 'نفيس');
    assert.ok(target);
    assert.equal(
      uniqueText.slice(target.startOffset, target.endOffset),
      'نفيس'
    );
    assert.equal(target.contextBefore, 'قال المحقق إن الكتاب ');
    assert.equal(target.contextAfter, ' جداً.');

    // Repeated word: must return undefined rather than guessing an offset
    assert.equal(locateUniqueEditTarget(sentence, 'علي'), undefined);
    // Missing or partial-word match: must return undefined
    assert.equal(locateUniqueEditTarget(uniqueText, 'حقق'), undefined);
  });
});

describe('Deterministic rule engine — idempotency', () => {
  it('produces identical text and zero new non-advisory edits on a second pass', () => {
    const sampleParagraphs: DocParagraph[] = [
      {
        id: 'idemp-1',
        xmlIndex: 0,
        sourcePart: 'document',
        styleName: 'Normal',
        styleLabel: 'نص',
        isHeading: false,
        rawText:
          'قال النبي صلى الله عليه وآله وسلم في خطبته ، وقال الصادق عليه السلام : «اتّقوا الله» .',
        editedText: '',
      },
      {
        id: 'idemp-2',
        xmlIndex: 1,
        sourcePart: 'document',
        styleName: 'Normal',
        styleLabel: 'نص',
        isHeading: false,
        rawText:
          'قال الله تعالى: ﴿إِنَّا أَعْطَيْنَاكَ الْكَوْثَرَ﴾ ولا يضر الغير في ذلك .',
        editedText: '',
      },
      {
        id: 'idemp-3',
        xmlIndex: 2,
        sourcePart: 'footnotes',
        footnoteId: '1',
        styleName: 'FootnoteText',
        styleLabel: 'هامش',
        isHeading: false,
        rawText: 'بحار الأنوار، ج 54، ص 236',
        editedText: '',
      },
    ];

    const pass1 = runDeterministicRulesOnParagraphs(sampleParagraphs, DEFAULT_EDITORIAL_RULES);
    const pass2Input = pass1.updatedParagraphs.map((p) => ({
      ...p,
      rawText: p.editedText,
    }));
    const pass2 = runDeterministicRulesOnParagraphs(pass2Input, DEFAULT_EDITORIAL_RULES);

    for (let i = 0; i < pass1.updatedParagraphs.length; i++) {
      assert.equal(
        pass2.updatedParagraphs[i].editedText,
        pass1.updatedParagraphs[i].editedText,
        `Paragraph ${pass1.updatedParagraphs[i].id} was not idempotent on pass 2`
      );
    }

    const nonAdvisoryPass2 = pass2.edits.filter((e) => !e.isAdvisory);
    assert.equal(nonAdvisoryPass2.length, 0);
  });
});

describe('lib/proofread/validation — explicit skippedParagraphs reporting', () => {
  it('partitions valid, invalid, empty, and oversized paragraphs with clear warnings', () => {
    const { paragraphs, skippedParagraphs } = partitionInputParagraphs([
      { id: 'ok-1', text: 'فقرة عربية صالحة للتدقيق.', styleName: 'Normal' },
      null,
      { id: '   ', text: 'بلا معرف' },
      { id: 'empty-1', text: '   \n\t  ' },
      { id: 'long-1', text: 'أ'.repeat(5001) },
      { id: 'ok-2', text: 'فقرة ثانية صالحة.', sourcePart: 'footnotes' },
    ]);

    assert.equal(paragraphs.length, 2);
    assert.deepEqual(
      paragraphs.map((p) => p.id),
      ['ok-1', 'ok-2']
    );

    assert.deepEqual(skippedParagraphs, [
      { index: 1, reason: 'invalid_payload' },
      { index: 2, reason: 'invalid_payload' },
      { index: 3, id: 'empty-1', reason: 'empty_text' },
      { index: 4, id: 'long-1', reason: 'paragraph_too_long' },
    ]);

    const warning = formatSkippedParagraphsWarning(skippedParagraphs);
    assert.ok(warning);
    assert.match(warning, /4/);
    assert.match(warning, /5000/);
  });
});
