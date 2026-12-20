import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as aiProvider from '../lib/ai-provider';
import * as aiJson from '../lib/ai/json-utils';
import * as aiConfig from '../lib/ai/config';
import * as aiTashkeel from '../lib/ai/tashkeel';
import {
  getOcrAdapter,
  getStructuredAdapter,
  getTashkeelAdapter,
  listRegisteredOcrAdapters,
  listRegisteredStructuredAdapters,
} from '../lib/ai/registry';
import {
  buildParagraphChunks,
  getPipelineConcurrencyConfig,
  runChunksWithBoundedConcurrency,
} from '../lib/pipeline/chunker';
import {
  applyProofreadResultItem,
  buildNonOverlappingGrammarEdits,
  formatEfficiencyNote,
  formatServerSkippedNote,
  hasOverlappingOriginal,
} from '../lib/pipeline/merge';
import {
  INITIAL_WORKBENCH_STATE,
  workbenchReducer,
} from '../components/workbench/WorkbenchContext';
import type { DocParagraph, EditorialEdit } from '../lib/types';

describe('Repository cleanup — unused Firebase files removed', () => {
  it('confirms none of the unused Firebase or Firestore spec files remain at repo root', () => {
    const removedFiles = [
      'firebase-applet-config.json',
      'firebase-blueprint.json',
      'firestore.rules',
      'security_spec.md',
    ];
    for (const file of removedFiles) {
      assert.equal(
        fs.existsSync(path.join(process.cwd(), file)),
        false,
        `Expected ${file} to be deleted`
      );
    }
  });
});

describe('lib/ai unified adapter registry & facade compatibility', () => {
  it('registers all structured, OCR, and Tashkeel adapters with accurate locality flags', () => {
    const structured = listRegisteredStructuredAdapters();
    assert.equal(structured.length, 2);
    assert.equal(getStructuredAdapter('gemini').isLocal, false);
    assert.equal(getStructuredAdapter('ollama_gec').isLocal, true);

    const ocr = listRegisteredOcrAdapters();
    assert.equal(ocr.length, 6);
    assert.equal(getOcrAdapter('gemini')?.isLocal, false);
    assert.equal(getOcrAdapter('ollama_nuqta')?.isLocal, true);
    assert.equal(getOcrAdapter('ollama_qari')?.isLocal, true);
    assert.equal(getOcrAdapter('ollama_gemma4')?.isLocal, true);
    assert.equal(getOcrAdapter('python_surya')?.isLocal, true);
    assert.equal(getOcrAdapter('python_paddle')?.isLocal, true);

    assert.equal(getTashkeelAdapter('gemini').isLocal, false);
    assert.equal(getTashkeelAdapter('qwen_ar_gec').isLocal, true);
  });

  it('preserves identity re-exports on lib/ai-provider facade', () => {
    assert.equal(aiProvider.extractChatCompletionText, aiJson.extractChatCompletionText);
    assert.equal(aiProvider.parseSafeJson, aiJson.parseSafeJson);
    assert.equal(aiProvider.sanitizePreferredProvider, aiConfig.sanitizePreferredProvider);
    assert.equal(aiProvider.sanitizeOcrEngineId, aiConfig.sanitizeOcrEngineId);
    assert.equal(aiProvider.buildTashkeelSystemPrompt, aiTashkeel.buildTashkeelSystemPrompt);
    assert.equal(aiProvider.maskQuranQuotesForTashkeel, aiTashkeel.maskQuranQuotesForTashkeel);
  });

  it('strips <think> reasoning tags and Markdown fences in json-utils', () => {
    const payload = {
      message: {
        content: '<think>reasoning step</think>\n```json\n{"ok":true,"n":2}\n```',
      },
    };
    const extracted = aiJson.extractChatCompletionText(payload);
    assert.deepEqual(aiJson.parseSafeJson<{ ok: boolean; n: number }>(extracted), {
      ok: true,
      n: 2,
    });
    assert.equal(aiJson.stripOuterMarkdownFences('```markdown\nمرحباً\n```'), 'مرحباً');
  });
});

describe('lib/pipeline/chunker & merge pure logic', () => {
  it('enforces serial concurrency in strict privacy or local Ollama mode', () => {
    assert.equal(getPipelineConcurrencyConfig(true, 'gemini').concurrency, 1);
    assert.equal(getPipelineConcurrencyConfig(false, 'ollama_gec').concurrency, 1);
    assert.equal(getPipelineConcurrencyConfig(false, 'gemini').concurrency, 3);
  });

  it('chunks items respecting both maxItems and maxChars budgets', () => {
    const items = ['أ'.repeat(1000), 'ب'.repeat(1000), 'ج'.repeat(100), 'د'.repeat(100)];
    const chunks = buildParagraphChunks(items, (s) => s, 4, 1800);
    assert.equal(chunks.length, 2);
    assert.equal(chunks[0].length, 1);
    assert.equal(chunks[1].length, 3);
  });

  it('executes bounded concurrency tasks and delivers all results', async () => {
    const results = new Map<number, number>();
    const ac = new AbortController();
    await runChunksWithBoundedConcurrency(
      5,
      2,
      ac.signal,
      0,
      async (idx) => idx * 10,
      (idx, val) => {
        results.set(idx, val);
      }
    );
    assert.deepEqual([...results.entries()].sort((a, b) => a[0] - b[0]), [
      [0, 0],
      [1, 10],
      [2, 20],
      [3, 30],
      [4, 40],
    ]);
  });

  it('deduplicates overlapping grammar warnings cleanly', () => {
    const seen = new Set<string>(['قال المؤمنون']);
    assert.equal(hasOverlappingOriginal(seen, 'المؤمنون'), true);
    assert.equal(hasOverlappingOriginal(seen, 'الكتاب الجديد'), false);

    let seq = 1;
    const edits = buildNonOverlappingGrammarEdits(
      'p1',
      [
        {
          original: 'المؤمنون',
          suggested: 'المؤمنين',
          discipline: 'nahw',
          severity: 'confirmed',
          ruleName: 'إعراب',
          reason: 'متكرر',
        },
        {
          original: 'الكتابُ جديدٍ',
          suggested: 'الكتابُ جديدٌ',
          discipline: 'nahw',
          severity: 'confirmed',
          ruleName: 'الخبر مرفوع',
          reason: 'الخبر يجب أن يكون مرفوعاً.',
        },
      ],
      seen,
      () => `g-${seq++}`
    );
    assert.equal(edits.length, 1);
    assert.equal(edits[0].id, 'g-1');
    assert.equal(edits[0].status, 'pending');
  });

  it('applies proofread items and formats efficiency/skipped summary notes', () => {
    const paragraphs: DocParagraph[] = [
      {
        id: 'p1',
        xmlIndex: 0,
        sourcePart: 'document',
        styleName: 'Normal',
        styleLabel: 'نص',
        isHeading: false,
        rawText: 'نص اصلي',
        editedText: 'نص اصلي',
      },
    ];
    const edits: EditorialEdit[] = [];
    let seq = 1;
    const changed = applyProofreadResultItem(
      {
        paragraphId: 'p1',
        correctedText: 'نص أصلي',
        edits: [
          {
            original: 'اصلي',
            suggested: 'أصلي',
            category: 'spelling',
            ruleName: 'همزة القطع',
            reason: 'ضبط الهمزة',
          },
        ],
      },
      paragraphs,
      edits,
      [],
      () => `ai-${seq++}`
    );
    assert.equal(changed, true);
    assert.equal(paragraphs[0].editedText, 'نص أصلي');
    assert.equal(edits[0].status, 'accepted');
    assert.match(formatEfficiencyNote(2, 3), /2/);
    assert.match(formatServerSkippedNote(1), /1/);
  });
});

describe('components/workbench/WorkbenchContext reducer transitions', () => {
  it('handles selection, filter updates, Escape precedence, and resets cleanly', () => {
    let state = INITIAL_WORKBENCH_STATE;
    state = workbenchReducer(state, {
      type: 'SELECT_ACTIVE_EDIT',
      editId: 'e1',
      paragraphId: 'p2',
    });
    assert.equal(state.activeEditId, 'e1');
    assert.equal(state.selectedParagraphId, 'p2');

    state = workbenchReducer(state, {
      type: 'SET_FILTER_RULE',
      ruleName: 'توحيد الصلاة',
    });
    assert.equal(state.filterRuleName, 'توحيد الصلاة');

    // First Escape clears rule filter before paragraph selection
    state = workbenchReducer(state, { type: 'CLEAR_ON_ESCAPE' });
    assert.equal(state.filterRuleName, 'all');
    assert.equal(state.selectedParagraphId, 'p2');

    // Second Escape clears paragraph selection
    state = workbenchReducer(state, { type: 'CLEAR_ON_ESCAPE' });
    assert.equal(state.selectedParagraphId, null);

    state = workbenchReducer(state, {
      type: 'FILTER_BY_COMPLIANCE_CATEGORY',
      category: 'footnote',
    });
    assert.equal(state.filterCategory, 'footnote');
    assert.equal(state.isInspectorOpen, true);
    assert.equal(state.mobilePane, 'edits');

    state = workbenchReducer(state, { type: 'TOGGLE_NAVIGATOR' });
    assert.equal(state.isNavigatorOpen, false);

    state = workbenchReducer(state, { type: 'RESET_FILTERS' });
    assert.equal(state.filterCategory, 'all');
    assert.equal(state.filterStatus, 'all');
    assert.equal(state.activeEditId, null);
  });
});
