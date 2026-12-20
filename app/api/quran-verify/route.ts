import { NextRequest, NextResponse } from 'next/server';
import { verifyParagraphsQuranSpans } from '@/lib/tanzil-quran';
import { checkRateLimit } from '@/lib/rate-limit';
import { checkOptionalApiAuth } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
};

const MAX_PARAGRAPHS = 1000;
const MAX_TOTAL_CHARS = 600_000;
const MAX_SINGLE_PARAGRAPH_CHARS = 20_000;

export async function POST(req: NextRequest) {
  const authError = checkOptionalApiAuth(req);
  if (authError) return authError;

  const rate = checkRateLimit(req, {
    scope: 'api_quran_verify',
    maxRequests: 600,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `تم تجاوز الحد المؤقت لطلبات تحقيق الآيات. يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          'Retry-After': String(rate.retryAfterSeconds),
        },
      }
    );
  }

  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'صيغة البيانات المرسلة غير صالحة.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'يجب إرسال كائن JSON صالح يحتوي على مصفوفة paragraphs.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const rawParagraphs = (body as Record<string, unknown>).paragraphs;
    if (!Array.isArray(rawParagraphs) || rawParagraphs.length === 0) {
      return NextResponse.json(
        { error: 'لم تُرسل فقرات صالحة لتحقيق الآيات.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (rawParagraphs.length > MAX_PARAGRAPHS) {
      return NextResponse.json(
        { error: `عدد الفقرات في الدفعة الواحدة تجاوز الحد المسموح (${MAX_PARAGRAPHS}).` },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const sanitized: Array<{ id: string; text: string }> = [];
    let totalChars = 0;

    for (const item of rawParagraphs) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const id = typeof rec.id === 'string' ? rec.id.trim().slice(0, 80) : '';
      const text = typeof rec.text === 'string' ? rec.text : '';
      if (!id || !text || text.length > MAX_SINGLE_PARAGRAPH_CHARS) continue;
      totalChars += text.length;
      if (totalChars > MAX_TOTAL_CHARS) {
        return NextResponse.json(
          { error: 'حجم النص المرسل في الدفعة الواحدة لتحقيق الآيات تجاوز الحد المسموح.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      sanitized.push({ id, text });
    }

    const result = verifyParagraphsQuranSpans(sanitized);
    return NextResponse.json(
      {
        source: 'قاعدة بيانات المصحف المحلية المعتمدة (quran-simple-min)',
        ...result,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'تعذّر إتمام كشف وتحقيق الآيات عبر قاعدة المصحف المحلية المعتمدة.';
    return NextResponse.json(
      { error: msg },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
