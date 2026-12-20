import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { checkOptionalApiAuth } from '../lib/api-auth';
import { formatAppError } from '../lib/error-messages';
import { GET as healthGet } from '../app/api/health/route';
import { GET as aiConfigGet, POST as aiConfigPost } from '../app/api/ai-config/route';
import { POST as quranVerifyPost } from '../app/api/quran-verify/route';
import { POST as proofreadPost } from '../app/api/proofread/route';
import { GET as ocrGet, POST as ocrPost } from '../app/api/ocr/route';
import { GET as tashkeelGet, POST as tashkeelPost } from '../app/api/tashkeel/route';

const ORIGINAL_TOKEN = process.env.MODAQIQ_API_TOKEN;

afterEach(() => {
  if (ORIGINAL_TOKEN === undefined) {
    delete process.env.MODAQIQ_API_TOKEN;
  } else {
    process.env.MODAQIQ_API_TOKEN = ORIGINAL_TOKEN;
  }
});

describe('lib/api-auth — optional shared-secret bearer guard', () => {
  it('allows requests when MODAQIQ_API_TOKEN is unset or whitespace', () => {
    delete process.env.MODAQIQ_API_TOKEN;
    const req = new NextRequest('http://localhost:3000/api/proofread');
    assert.equal(checkOptionalApiAuth(req), null);

    process.env.MODAQIQ_API_TOKEN = '   ';
    assert.equal(checkOptionalApiAuth(req), null);
  });

  it('rejects missing or invalid tokens with 401 and security headers', async () => {
    process.env.MODAQIQ_API_TOKEN = 'mod-test-secret-token';
    const reqMissing = new NextRequest('http://localhost:3000/api/proofread');
    const resMissing = checkOptionalApiAuth(reqMissing);
    assert.ok(resMissing);
    assert.equal(resMissing.status, 401);
    assert.equal(resMissing.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(resMissing.headers.get('cache-control'), 'no-store, max-age=0');

    const reqWrong = new NextRequest('http://localhost:3000/api/proofread', {
      headers: { authorization: 'Bearer wrong-token' },
    });
    const resWrong = checkOptionalApiAuth(reqWrong);
    assert.ok(resWrong);
    assert.equal(resWrong.status, 401);
  });

  it('accepts matching Authorization Bearer or x-api-key header', () => {
    process.env.MODAQIQ_API_TOKEN = 'mod-test-secret-token';
    const reqBearer = new NextRequest('http://localhost:3000/api/proofread', {
      headers: { authorization: 'Bearer mod-test-secret-token' },
    });
    assert.equal(checkOptionalApiAuth(reqBearer), null);

    const reqApiKey = new NextRequest('http://localhost:3000/api/proofread', {
      headers: { 'x-api-key': 'mod-test-secret-token' },
    });
    assert.equal(checkOptionalApiAuth(reqApiKey), null);
  });
});

describe('lib/error-messages — centralized Arabic RTL error mapping', () => {
  it('maps DOMException names cleanly to Arabic explanations', () => {
    assert.match(
      formatAppError(new DOMException('aborted', 'AbortError')),
      /إلغاء العملية/
    );
    assert.match(
      formatAppError(new DOMException('quota', 'QuotaExceededError')),
      /مساحة التخزين/
    );
    assert.match(
      formatAppError(new DOMException('denied', 'SecurityError')),
      /التخزين المحلي/
    );
  });

  it('maps network, chunk, timeout, JSON, and HTTP errors cleanly', () => {
    assert.match(formatAppError(new TypeError('Failed to fetch')), /الاتصال/);
    assert.match(formatAppError(new Error('Request timed out')), /المهلة/);
    assert.match(
      formatAppError(new Error('ChunkLoadError: Loading chunk 4 failed')),
      /تحديث الصفحة/
    );
    assert.match(
      formatAppError(new Error('Unexpected token < in JSON')),
      /غير مكتملة/
    );
    assert.match(formatAppError(new Error('401 Unauthorized')), /401/);
    assert.match(formatAppError(new Error('429 rate limit')), /429/);
    assert.match(formatAppError(new Error('WORKER_FALLBACK')), /عامل المعالجة/);
  });

  it('preserves clear Arabic messages and uses fallback for unknown values', () => {
    const arabic = 'تعذّر فتح المستند لسبب واضح.';
    assert.equal(formatAppError(new Error(arabic)), arabic);
    assert.equal(formatAppError(null, 'خطأ افتراضي'), 'خطأ افتراضي');
    assert.equal(formatAppError(new Error('opaque_code_xyz'), 'خطأ افتراضي'), 'خطأ افتراضي');
  });
});

describe('API route handlers — auth, validation, and headers', () => {
  it('GET /api/health remains public even when MODAQIQ_API_TOKEN is set', async () => {
    process.env.MODAQIQ_API_TOKEN = 'strict-token';
    const res = await healthGet();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const body = (await res.json()) as { ok?: boolean; status?: string };
    assert.ok(body.ok === true || body.status === 'ok');
  });

  it('enforces MODAQIQ_API_TOKEN on protected API endpoints when configured', async () => {
    process.env.MODAQIQ_API_TOKEN = 'strict-token';
    const reqGet = (path: string) => new NextRequest(`http://localhost:3000${path}`);
    const reqPost = (path: string, body: unknown) =>
      new NextRequest(`http://localhost:3000${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    assert.equal((await aiConfigGet(reqGet('/api/ai-config'))).status, 401);
    assert.equal((await aiConfigPost(reqPost('/api/ai-config', {}))).status, 401);
    assert.equal((await ocrGet(reqGet('/api/ocr'))).status, 401);
    assert.equal((await ocrPost(reqPost('/api/ocr', {}))).status, 401);
    assert.equal((await proofreadPost(reqPost('/api/proofread', {}))).status, 401);
    assert.equal((await quranVerifyPost(reqPost('/api/quran-verify', {}))).status, 401);
    assert.equal((await tashkeelGet(reqGet('/api/tashkeel'))).status, 401);
    assert.equal((await tashkeelPost(reqPost('/api/tashkeel', {}))).status, 401);
  });

  it('GET /api/ai-config rejects invalid provider param with 400', async () => {
    delete process.env.MODAQIQ_API_TOKEN;
    const req = new NextRequest('http://localhost:3000/api/ai-config?provider=invalid');
    const res = await aiConfigGet(req);
    assert.equal(res.status, 400);
    assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
  });

  it('POST /api/proofread validates malformed JSON, mode, types, and limits with 400', async () => {
    delete process.env.MODAQIQ_API_TOKEN;
    const badJson = new NextRequest('http://localhost:3000/api/proofread', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal((await proofreadPost(badJson)).status, 400);

    const makeReq = (payload: unknown) =>
      new NextRequest('http://localhost:3000/api/proofread', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });

    assert.equal((await proofreadPost(makeReq([]))).status, 400);
    assert.equal((await proofreadPost(makeReq({ mode: 'unknown_mode' }))).status, 400);
    assert.equal(
      (await proofreadPost(makeReq({ mode: 'proofread', preferredProvider: 'bad' }))).status,
      400
    );
    assert.equal(
      (await proofreadPost(makeReq({ mode: 'proofread', reasoningDepth: 'ultra' }))).status,
      400
    );
    assert.equal(
      (await proofreadPost(makeReq({ mode: 'proofread', paragraphs: [] }))).status,
      400
    );
    assert.equal(
      (
        await proofreadPost(
          makeReq({
            mode: 'grammar_audit',
            paragraphs: Array.from({ length: 16 }, (_, i) => ({
              id: `p-${i}`,
              text: 'فقرة تجريبية صالحة للفحص.',
            })),
          })
        )
      ).status,
      400
    );
    assert.equal(
      (
        await proofreadPost(
          makeReq({
            mode: 'proofread',
            strictPrivacyMode: 'yes',
            paragraphs: [{ id: 'p-1', text: 'نص عربي للتجربة.' }],
          })
        )
      ).status,
      400
    );
    const blockedRes = await proofreadPost(
      makeReq({
        mode: 'proofread',
        strictPrivacyMode: true,
        preferredProvider: 'gemini',
        paragraphs: [{ id: 'p-1', text: 'نص عربي للتجربة.' }],
      })
    );
    assert.equal(blockedRes.status, 403);
    assert.equal(blockedRes.headers.get('cache-control'), 'no-store, max-age=0');
    const blockedBody = (await blockedRes.json()) as { error?: string };
    assert.match(blockedBody.error ?? '', /الخصوصية الصارم/);
  });

  it('POST /api/quran-verify rejects invalid payloads and verifies valid Quran text locally', async () => {
    delete process.env.MODAQIQ_API_TOKEN;
    const badReq = new NextRequest('http://localhost:3000/api/quran-verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ paragraphs: 'not-an-array' }),
    });
    assert.equal((await quranVerifyPost(badReq)).status, 400);

    const validReq = new NextRequest('http://localhost:3000/api/quran-verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        paragraphs: [
          {
            id: 'q1',
            text: 'قال الله تعالى: ﴿إنما يريد الله ليذهب عنكم الرجس أهل البيت﴾.',
          },
        ],
      }),
    });
    const res = await quranVerifyPost(validReq);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
    const json = (await res.json()) as {
      verifications?: unknown[];
      results?: unknown[];
      matchedCount?: number;
    };
    assert.ok(json !== null && typeof json === 'object');
  });

  it('POST /api/tashkeel rejects empty text, invalid level, and invalid engine with 400', async () => {
    delete process.env.MODAQIQ_API_TOKEN;
    const makeReq = (payload: unknown) =>
      new NextRequest('http://localhost:3000/api/tashkeel', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });

    assert.equal((await tashkeelPost(makeReq({ text: '   ' }))).status, 400);
    assert.equal(
      (await tashkeelPost(makeReq({ text: 'السلام عليكم', level: 'invalid' }))).status,
      400
    );
    assert.equal(
      (await tashkeelPost(makeReq({ text: 'السلام عليكم', engine: 'unknown' }))).status,
      400
    );
    assert.equal(
      (
        await tashkeelPost(
          makeReq({
            text: 'السلام عليكم',
            engine: 'qwen_ar_gec',
            strictPrivacyMode: 'yes',
          })
        )
      ).status,
      400
    );
    const blockedTashkeel = await tashkeelPost(
      makeReq({
        text: 'السلام عليكم',
        engine: 'gemini',
        strictPrivacyMode: true,
      })
    );
    assert.equal(blockedTashkeel.status, 403);
    assert.equal(blockedTashkeel.headers.get('cache-control'), 'no-store, max-age=0');
  });

  it('POST /api/ocr rejects non-multipart requests and spoofed binary magic bytes', async () => {
    delete process.env.MODAQIQ_API_TOKEN;
    const badContentType = new NextRequest('http://localhost:3000/api/ocr', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal((await ocrPost(badContentType)).status, 400);

    const form = new FormData();
    form.append(
      'file',
      new File([new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b])], 'fake.pdf', {
        type: 'application/pdf',
      })
    );
    const spoofedReq = new NextRequest('http://localhost:3000/api/ocr', {
      method: 'POST',
      body: form,
    });
    const spoofedRes = await ocrPost(spoofedReq);
    assert.equal(spoofedRes.status, 400);
  });

  it('POST /api/ocr blocks cloud Gemini engine with 403 when strictPrivacyMode is true', async () => {
    delete process.env.MODAQIQ_API_TOKEN;
    const pdfBytes = new Uint8Array([
      0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3,
    ]);
    const form = new FormData();
    form.append('file', new File([pdfBytes], 'sample.pdf', { type: 'application/pdf' }));
    form.append('engineId', 'gemini');
    form.append('strictPrivacyMode', 'true');

    const req = new NextRequest('http://localhost:3000/api/ocr', {
      method: 'POST',
      body: form,
    });
    const res = await ocrPost(req);
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
    const json = (await res.json()) as { error?: string };
    assert.match(json.error ?? '', /الخصوصية الصارم/);
  });
});
