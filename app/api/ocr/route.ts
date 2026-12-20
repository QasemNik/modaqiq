import { NextRequest, NextResponse } from 'next/server';
import {
  classifyAiProviderError,
  getOcrEnginesStatus,
  runArabicOcrWithEngine,
  sanitizeOcrEngineId,
} from '@/lib/ai-provider';
import {
  countArabicDiacritics,
  countUnclearTokens,
  getOcrSystemPrompt,
  OCR_USER_PROMPT,
  sanitizeOcrPromptProfile,
} from '@/lib/ocr-prompts';
import { checkRateLimit } from '@/lib/rate-limit';
import { checkOptionalApiAuth } from '@/lib/api-auth';

export const maxDuration = 60;

const MAX_OCR_FILE_BYTES = 15 * 1024 * 1024; // 15 MB per uploaded PDF or image

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
};

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

/**
 * Verifies actual file header magic bytes to reject spoofed MIME types or invalid payloads.
 */
function detectVerifiedMimeType(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;

  // PDF: %PDF-
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Safe read-only status endpoint reporting which free OCR engines (Google Gemini free tier,
 * local Ollama models: Nuqta 0.8B / Qari-OCR / Gemma 4, and local Python FastAPI: Surya / PaddleOCR) are ready.
 */
export async function GET(req: NextRequest) {
  const authError = checkOptionalApiAuth(req);
  if (authError) return authError;

  try {
    const status = await getOcrEnginesStatus();
    return NextResponse.json(status, { headers: NO_STORE_HEADERS });
  } catch (error) {
    const classified = classifyAiProviderError(error);
    return NextResponse.json(
      {
        error: 'تعذّر فحص حالة محرّكات الاستخراج (OCR) حالياً.',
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
    scope: 'api_ocr_ip',
    maxRequests: 30,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `تم تجاوز الحد المؤقت لطلبات استخراج النصوص (OCR). يرجى الانتظار ${rate.retryAfterSeconds} ثانية ثم المحاولة مجدداً.`,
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

  const startedAt = Date.now();
  try {
    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return NextResponse.json(
        { error: 'صيغة الطلب غير صالحة؛ يرجى إرسال الملف عبر multipart/form-data.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return NextResponse.json(
        { error: 'يرجى إرفاق ملف PDF أو صورة صالحة (PNG / JPG / WebP).' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (fileEntry.size === 0) {
      return NextResponse.json(
        { error: 'الملف المرفق فارغ.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (fileEntry.size > MAX_OCR_FILE_BYTES) {
      return NextResponse.json(
        { error: 'حجم الملف يتجاوز الحد الأقصى المسموح به للاستخراج (15 ميجابايت).' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const rawEngine = formData.get('engineId');
    const rawFallback = formData.get('enableProviderFallback');
    const rawStrictPrivacy = formData.get('strictPrivacyMode');
    const rawPromptProfile = formData.get('promptProfile');
    const rawDpi = formData.get('dpi');
    const rawGrayscale = formData.get('grayscale');
    const rawEnhanceContrast = formData.get('enhanceContrast');

    const engineId = sanitizeOcrEngineId(
      typeof rawEngine === 'string' ? rawEngine : 'gemini'
    );
    const strictPrivacyMode = rawStrictPrivacy === 'true';

    const LOCAL_OCR_ENGINES = new Set([
      'ollama_nuqta',
      'ollama_qari',
      'ollama_gemma4',
      'python_surya',
      'python_paddle',
    ]);
    if (strictPrivacyMode && !LOCAL_OCR_ENGINES.has(engineId)) {
      return NextResponse.json(
        {
          error:
            'تم حظر الاستخراج السحابي عبر Google Gemini لأن «وضع الخصوصية الصارم (محلي فقط)» مفعّل. عطّل هذا الوضع من الإعدادات أو اختر محرّكاً محلياً (Ollama / Python).',
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const enableProviderFallback = strictPrivacyMode
      ? false
      : rawFallback === 'true';
    const requestedProfile = sanitizeOcrPromptProfile(
      typeof rawPromptProfile === 'string' ? rawPromptProfile : 'auto'
    );
    const parsedDpi = Number(rawDpi);
    const dpi =
      parsedDpi === 150 || parsedDpi === 200 || parsedDpi === 300
        ? parsedDpi
        : 300;
    const grayscale = rawGrayscale !== 'false';
    const enhanceContrast = rawEnhanceContrast !== 'false';

    const arrayBuffer = await fileEntry.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    const verifiedMime = detectVerifiedMimeType(bytes);

    if (!verifiedMime || !ALLOWED_MIME_TYPES.has(verifiedMime)) {
      return NextResponse.json(
        {
          error:
            'نوع الملف غير مدعوم أو تالف. الصيغ المقبولة حصراً: PDF، PNG، JPG، WebP.',
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const base64Data = Buffer.from(bytes).toString('base64');
    const { prompt: systemInstruction, resolvedProfile } = getOcrSystemPrompt(
      engineId,
      requestedProfile
    );

    const ocrResult = await runArabicOcrWithEngine({
      engineId,
      systemInstruction,
      userPrompt: OCR_USER_PROMPT,
      mimeType: verifiedMime,
      base64Data,
      dpi,
      grayscale,
      enhanceContrast,
      enableProviderFallback,
    });

    const extractedText = ocrResult.text;
    const trimmed = extractedText.trim();
    const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
    const diacriticsCount = countArabicDiacritics(extractedText);
    const unclearCount = countUnclearTokens(extractedText);
    const hasFootnotes = /(?:^|\n)\s*---(?:\s*الهوامش\s*---)?\s*(?:\n|$)/.test(
      extractedText
    );
    const latencyMs = Date.now() - startedAt;

    return NextResponse.json(
      {
        text: extractedText,
        engineUsed: ocrResult.engineUsed,
        modelUsed: ocrResult.modelUsed,
        promptProfileUsed: resolvedProfile,
        mimeType: verifiedMime,
        wordCount,
        diacriticsCount,
        unclearCount,
        hasFootnotes,
        latencyMs,
      },
      { headers: NO_STORE_HEADERS }
    );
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
