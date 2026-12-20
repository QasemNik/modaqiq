import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as patching from '../lib/rules/patching';
import * as ruleEngine from '../lib/rule-engine';
import * as aiErrors from '../lib/ai/errors';
import * as aiProvider from '../lib/ai-provider';
import {
  detectUnsupportedParagraphStructures,
  isInsideAlternateContentFallback,
} from '../lib/docx/preservation';

// Provide Node.ELEMENT_NODE global for preservation helpers running in Node
if (typeof globalThis.Node === 'undefined') {
  (globalThis as unknown as { Node: { ELEMENT_NODE: number } }).Node = {
    ELEMENT_NODE: 1,
  };
}

interface FakeElSpec {
  localName: string;
  attrs?: Record<string, string>;
  children?: FakeElSpec[];
  parent?: FakeEl;
}

interface FakeEl {
  nodeType: number;
  localName: string;
  parentNode: FakeEl | null;
  childNodes: FakeEl[];
  getElementsByTagName: (name: string) => FakeEl[];
  getElementsByTagNameNS: (_ns: string, name: string) => FakeEl[];
  getAttributeNS: (_ns: string, name: string) => string;
  getAttribute: (name: string) => string;
}

function makeFakeEl(spec: FakeElSpec, parent: FakeEl | null = null): FakeEl {
  const attrs = spec.attrs ?? {};
  const el: FakeEl = {
    nodeType: 1,
    localName: spec.localName,
    parentNode: parent,
    childNodes: [],
    getElementsByTagName: (name: string) => {
      const out: FakeEl[] = [];
      const walk = (node: FakeEl) => {
        for (const ch of node.childNodes) {
          if (name === '*' || ch.localName === name) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    getElementsByTagNameNS: (_ns: string, name: string) => {
      const out: FakeEl[] = [];
      const walk = (node: FakeEl) => {
        for (const ch of node.childNodes) {
          if (ch.localName === name) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    getAttributeNS: (_ns: string, name: string) => attrs[name] ?? '',
    getAttribute: (name: string) => attrs[name] ?? '',
  };
  el.childNodes = (spec.children ?? []).map((child) => makeFakeEl(child, el));
  return el;
}

describe('lib/rules/patching submodule contract', () => {
  it('matches lib/rule-engine re-exports by identity', () => {
    assert.equal(ruleEngine.applyEditorialPatchSafely, patching.applyEditorialPatchSafely);
    assert.equal(ruleEngine.locateUniqueEditTarget, patching.locateUniqueEditTarget);
    assert.equal(
      ruleEngine.replaceRespectingArabicWordBoundaries,
      patching.replaceRespectingArabicWordBoundaries
    );
    assert.equal(ruleEngine.hasCorruptedEmbeddedIlla, patching.hasCorruptedEmbeddedIlla);
  });

  it('guards against corrupted embedded إلّا replacements', () => {
    assert.equal(patching.hasCorruptedEmbeddedIlla('باإلّاستضافة'), true);
    assert.equal(patching.hasCorruptedEmbeddedIlla('لا إله إلّا الله'), false);
    assert.equal(patching.hasCorruptedEmbeddedIlla('وإلّا فلا'), false);
  });
});

describe('lib/ai/errors submodule contract', () => {
  it('matches lib/ai-provider re-exports by identity', () => {
    assert.equal(aiProvider.ModelResponseFormatError, aiErrors.ModelResponseFormatError);
    assert.equal(aiProvider.classifyAiProviderError, aiErrors.classifyAiProviderError);
    assert.equal(aiProvider.isBlockedMetadataHost, aiErrors.isBlockedMetadataHost);
    assert.equal(aiProvider.sanitizeErrorDetail, aiErrors.sanitizeErrorDetail);
  });

  it('blocks cloud metadata endpoints while permitting localhost for offline engines', () => {
    assert.equal(aiErrors.isBlockedMetadataHost('169.254.169.254'), true);
    assert.equal(aiErrors.isBlockedMetadataHost('metadata.google.internal'), true);
    assert.equal(aiErrors.isBlockedMetadataHost('::ffff:169.254.169.254'), true);
    assert.equal(aiErrors.isBlockedMetadataHost('fe80::1'), true);
    assert.equal(aiErrors.isBlockedMetadataHost('localhost'), false);
    assert.equal(aiErrors.isBlockedMetadataHost('127.0.0.1'), false);
    assert.equal(aiErrors.isBlockedMetadataHost('::1'), false);
  });

  it('redacts secrets in sanitized error messages', () => {
    const raw =
      'Request failed: Authorization Bearer secret_tok_12345 key=AIzaSyDummyKeyValue1234567890';
    const clean = aiErrors.sanitizeErrorDetail(raw);
    assert.equal(clean.includes('secret_tok_12345'), false);
    assert.equal(clean.includes('AIzaSyDummyKeyValue1234567890'), false);
    assert.match(clean, /\[REDACTED/);
  });

  it('classifies HTTP 429 and ModelResponseFormatError accurately', () => {
    const rate = aiErrors.classifyAiProviderError(new Error('HTTP 429: quota exceeded'));
    assert.equal(rate.code, 'HTTP_429');
    const fmt = aiErrors.classifyAiProviderError(
      new aiErrors.ModelResponseFormatError('truncated JSON')
    );
    assert.equal(fmt.code, 'FORMAT_ERROR');
  });
});

describe('lib/docx/preservation mixed inline formatting vs complex XML', () => {
  it('allows simple mixed inline formatting runs (<w:b/>, <w:i/>, <w:color/>)', () => {
    const p = makeFakeEl({
      localName: 'p',
      children: [
        {
          localName: 'r',
          children: [
            { localName: 'rPr', children: [{ localName: 'b' }] },
            { localName: 't' },
          ],
        },
        {
          localName: 'r',
          children: [
            { localName: 'rPr', children: [{ localName: 'i' }, { localName: 'color' }] },
            { localName: 't' },
          ],
        },
      ],
    });
    assert.deepEqual(detectUnsupportedParagraphStructures(p as unknown as Element), []);
    assert.equal(isInsideAlternateContentFallback(p as unknown as Element), false);
  });

  it('blocks unsupported complex tags such as hyperlinks, math, and pre-existing Track Changes', () => {
    const p = makeFakeEl({
      localName: 'p',
      children: [
        { localName: 'hyperlink', children: [{ localName: 'r', children: [{ localName: 't' }] }] },
        { localName: 'oMath', children: [{ localName: 'r', children: [{ localName: 't' }] }] },
        { localName: 'ins', children: [{ localName: 'r', children: [{ localName: 't' }] }] },
      ],
    });
    const reasons = detectUnsupportedParagraphStructures(p as unknown as Element);
    assert.ok(reasons.length >= 3, `Expected >=3 complex tag reasons, got: ${reasons.join(', ')}`);
  });

  it('detects paragraphs nested inside AlternateContent Fallback', () => {
    const fallback = makeFakeEl({
      localName: 'Fallback',
      children: [{ localName: 'p' }],
    });
    assert.equal(
      isInsideAlternateContentFallback(fallback.childNodes[0] as unknown as Element),
      true
    );
  });
});
