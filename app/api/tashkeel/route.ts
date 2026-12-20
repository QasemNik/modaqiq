import { NextRequest, NextResponse } from 'next/server';
import {
  classifyAiProviderError,
  diacritizeArabicTextWithEngine,
  getTashkeelEngineStatus,
} from '@/lib/ai-provider';
import { checkRateLimit } from '@/lib/rate-limit';
import { checkOptionalApiAuth } from '@/lib/api-auth';
import { TashkeelEngineId, TashkeelLevel } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
};

const MAX_TASHKEEL_TEXT_CHARS = 12_000;
const VALID_LEVELS = new Set<TashkeelLevel>(['full', 'case_endings', 'light']);
const VALID_ENGINES = new Set<TashkeelEngineId>(['qwen_ar_gec', 'gemini']);

export async function GET(req: NextRequest) {
  const authError = checkOptionalApiAuth(req);
  if (authError) return authError;

  try {
    const status = await getTashkeelEngineStatus();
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
    scope: 'api_tashkeel_ip',
    maxRequests: 25,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `تم تجاوز الحدّ المؤقت لطلبات التشكيل. يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
        errorCode: 'HTTP_429',
        errorTitle: 'تجاوز حدّ الطلبات (429)',
        errorHint: 'انتظر بضع ثوانٍ ثم أعد المحاولة.',
        httpStatus: 429,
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

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        {
          error: 'يجب إرسال كائن JSON صالح.',
          errorCode: 'HTTP_400',
          errorTitle: 'طلب غير صالح (400)',
          httpStatus: 400,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      {
        error: 'تعذّر قراءة بيانات JSON المُرسلة.',
        errorCode: 'HTTP_400',
        errorTitle: 'طلب غير صالح (400)',
        httpStatus: 400,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) {
    return NextResponse.json(
      {
        error: 'يرجى إدخال نص عربي لتشكيله.',
        errorCode: 'HTTP_400',
        errorTitle: 'نص فارغ (400)',
        httpStatus: 400,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (text.length > MAX_TASHKEEL_TEXT_CHARS) {
    return NextResponse.json(
      {
        error: `تجاوز النص الحدّ الأقصى المسموح به في الطلب الواحد (${MAX_TASHKEEL_TEXT_CHARS.toLocaleString('ar-EG')} حرف). يرجى تقسيم النص إلى دفعات أصغر.`,
        errorCode: 'HTTP_400',
        errorTitle: 'النص أطول من الحدّ المسموح (400)',
        httpStatus: 400,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawLevel = body.level ?? 'full';
  if (typeof rawLevel !== 'string' || !VALID_LEVELS.has(rawLevel as TashkeelLevel)) {
    return NextResponse.json(
      {
        error: 'قيمة مستوى التشكيل (level) غير صالحة.',
        errorCode: 'HTTP_400',
        errorTitle: 'طلب غير صالح (400)',
        httpStatus: 400,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawEngine = body.engine ?? 'qwen_ar_gec';
  if (
    typeof rawEngine !== 'string' ||
    !VALID_ENGINES.has(rawEngine as TashkeelEngineId)
  ) {
    return NextResponse.json(
      {
        error: 'قيمة محرّك التشكيل (engine) غير صالحة.',
        errorCode: 'HTTP_400',
        errorTitle: 'طلب غير صالح (400)',
        httpStatus: 400,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (
    body.strictPrivacyMode !== undefined &&
    typeof body.strictPrivacyMode !== 'boolean'
  ) {
    return NextResponse.json(
      {
        error: 'قيمة الحقل strictPrivacyMode يجب أن تكون منطقية (boolean).',
        errorCode: 'HTTP_400',
        errorTitle: 'طلب غير صالح (400)',
        httpStatus: 400,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const strictPrivacyMode = body.strictPrivacyMode === true;
  if (strictPrivacyMode && rawEngine === 'gemini') {
    return NextResponse.json(
      {
        ok: false,
        error:
          'تم حظر التشكيل السحابي عبر Google Gemini لأن «وضع الخصوصية الصارم (محلي فقط)» مفعّل. عطّل هذا الوضع من الإعدادات أو اختر محرّك Qwen-Ar-GEC المحلي.',
        errorCode: 'HTTP_403',
        errorTitle: 'الإرسال السحابي محظور (403)',
        httpStatus: 403,
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const protectQuranQuotes =
    typeof body.protectQuranQuotes === 'boolean' ? body.protectQuranQuotes : true;
  const protectMasoomQuotes =
    typeof body.protectMasoomQuotes === 'boolean' ? body.protectMasoomQuotes : false;

  try {
    const result = await diacritizeArabicTextWithEngine({
      text,
      level: rawLevel as TashkeelLevel,
      protectQuranQuotes,
      protectMasoomQuotes,
      engine: rawEngine as TashkeelEngineId,
    });

    return NextResponse.json(
      {
        ok: true,
        ...result,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    const classified = classifyAiProviderError(error, {
      model: rawEngine === 'qwen_ar_gec' ? 'qwen-ar-gec' : 'gemini-4-hydrogen',
    });
    return NextResponse.json(
      {
        ok: false,
        error: classified.message,
        errorCode: classified.code,
        errorTitle: classified.title,
        errorHint: classified.hint,
        httpStatus: classified.httpStatus,
        errorDetails: classified.details,
      },
      { status: classified.httpStatus, headers: NO_STORE_HEADERS }
    );
  }
}
