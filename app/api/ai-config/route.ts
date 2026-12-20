import { NextRequest, NextResponse } from 'next/server';
import {
  classifyAiProviderError,
  getServerAiConfigStatusAsync,
  sanitizePreferredProvider,
  testServerAiConnection,
} from '@/lib/ai-provider';
import { checkRateLimit } from '@/lib/rate-limit';
import { checkOptionalApiAuth } from '@/lib/api-auth';
import { PreferredAiProvider } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
};

const VALID_PROVIDERS = new Set<PreferredAiProvider>([
  'auto',
  'gemini',
  'ollama_gec',
]);

export async function GET(req: NextRequest) {
  const authError = checkOptionalApiAuth(req);
  if (authError) return authError;

  const providerParam = req.nextUrl.searchParams.get('provider');
  if (
    providerParam !== null &&
    providerParam !== '' &&
    !VALID_PROVIDERS.has(providerParam as PreferredAiProvider)
  ) {
    return NextResponse.json(
      {
        error: 'قيمة المزوّد (provider) غير صالحة.',
        errorCode: 'HTTP_400',
        errorTitle: 'طلب غير صالح (400)',
        httpStatus: 400,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const preferred = sanitizePreferredProvider(providerParam);
    const status = await getServerAiConfigStatusAsync(preferred);
    return NextResponse.json({ status }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    const classified = classifyAiProviderError(error);
    return NextResponse.json(
      {
        error: classified.message,
        errorCode: classified.code,
        errorTitle: classified.title,
        errorHint: classified.hint,
        httpStatus: classified.httpStatus,
        details: classified.details,
      },
      { status: classified.httpStatus, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const authError = checkOptionalApiAuth(req);
  if (authError) return authError;

  const rate = checkRateLimit(req, {
    scope: 'api_ai_config_ip',
    maxRequests: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        httpStatus: 429,
        errorCode: 'HTTP_429',
        errorTitle: 'تجاوز حدّ الطلبات (429)',
        error: `تم تجاوز الحد المؤقت لاختبار الاتصال. يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
        message: `تم تجاوز الحد المؤقت لاختبار الاتصال. يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
        errorHint: 'انتظر بضع ثوانٍ ثم أعد اختبار الاتصال.',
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

  let providerRaw: unknown = 'auto';
  const rawText = await req.text();
  if (rawText.trim().length > 0) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        {
          ok: false,
          httpStatus: 400,
          errorCode: 'HTTP_400',
          errorTitle: 'طلب غير صالح (400)',
          error: 'صيغة البيانات المُرسلة غير صالحة.',
          message: 'صيغة البيانات المُرسلة غير صالحة.',
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        {
          ok: false,
          httpStatus: 400,
          errorCode: 'HTTP_400',
          errorTitle: 'طلب غير صالح (400)',
          error: 'يجب إرسال كائن JSON صالح في طلب فحص الاتصال.',
          message: 'يجب إرسال كائن JSON صالح في طلب فحص الاتصال.',
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const body = parsed as Record<string, unknown>;
    if (body.provider !== undefined) {
      if (
        typeof body.provider !== 'string' ||
        !VALID_PROVIDERS.has(body.provider as PreferredAiProvider)
      ) {
        return NextResponse.json(
          {
            ok: false,
            httpStatus: 400,
            errorCode: 'HTTP_400',
            errorTitle: 'طلب غير صالح (400)',
            error: 'قيمة المزوّد (provider) غير صالحة.',
            message: 'قيمة المزوّد (provider) غير صالحة.',
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      providerRaw = body.provider;
    }
  }

  try {
    const preferred = sanitizePreferredProvider(providerRaw);
    const result = await testServerAiConnection(preferred);
    return NextResponse.json(result, {
      status: result.ok ? 200 : result.httpStatus,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    const classified = classifyAiProviderError(error);
    return NextResponse.json(
      {
        ok: false,
        httpStatus: classified.httpStatus,
        errorCode: classified.code,
        errorTitle: classified.title,
        error: classified.message,
        message: classified.message,
        errorHint: classified.hint,
        errorDetails: classified.details,
      },
      { status: classified.httpStatus, headers: NO_STORE_HEADERS }
    );
  }
}
