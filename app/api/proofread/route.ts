import { NextRequest, NextResponse } from 'next/server';
import {
  classifyAiProviderError,
  sanitizePreferredProvider,
} from '@/lib/ai-provider';
import { sanitizeGlossaryTerms } from '@/lib/ai-efficiency';
import { checkRateLimit } from '@/lib/rate-limit';
import { checkOptionalApiAuth } from '@/lib/api-auth';
import { EditCategory, ReasoningDepth } from '@/lib/types';
import {
  CustomRuleContext,
  formatSkippedParagraphsWarning,
  isGeneralProofreadCategory,
  isValidPreferredProvider,
  MAX_PARAGRAPHS_PER_REQUEST,
  MAX_TOTAL_CHARS_PER_REQUEST,
  partitionInputParagraphs,
  sanitizeCustomRuleContext,
  sanitizeInputParagraph,
} from '@/lib/proofread/validation';
import { buildProofreadSystemInstruction } from '@/lib/proofread/prompts';
import {
  handleImproveSingleParagraph,
  handleStandardizeFootnote,
  proofreadBatch,
  runGrammarAuditBatch,
} from '@/lib/proofread/handlers';

export const maxDuration = 60;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
};

export async function POST(req: NextRequest) {
  const authError = checkOptionalApiAuth(req);
  if (authError) return authError;

  const rate = checkRateLimit(req, {
    scope: 'api_proofread_ip',
    maxRequests: 40,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `تم تجاوز الحد المؤقت لطلبات التدقيق الذكي. يرجى الانتظار ${rate.retryAfterSeconds} ثانية ثم المحاولة مجدداً.`,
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
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'صيغة البيانات المُرسلة غير صالحة.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: 'يجب إرسال كائن JSON صالح في جسم الطلب.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const body = rawBody as Record<string, unknown>;

    if (
      body.mode !== undefined &&
      body.mode !== 'proofread' &&
      body.mode !== 'improve_paragraph' &&
      body.mode !== 'standardize_footnote' &&
      body.mode !== 'grammar_audit'
    ) {
      return NextResponse.json(
        { error: 'قيمة الحقل mode غير صالحة.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (body.glossaryTerms !== undefined && !Array.isArray(body.glossaryTerms)) {
      return NextResponse.json(
        { error: 'قيمة الحقل glossaryTerms يجب أن تكون مصفوفة صالحة.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (
      body.reasoningDepth !== undefined &&
      body.reasoningDepth !== 'fast' &&
      body.reasoningDepth !== 'deep'
    ) {
      return NextResponse.json(
        { error: 'قيمة الحقل reasoningDepth غير صالحة.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (
      body.preferredProvider !== undefined &&
      !isValidPreferredProvider(body.preferredProvider)
    ) {
      return NextResponse.json(
        { error: 'قيمة الحقل preferredProvider غير صالحة.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (
      body.enableProviderFallback !== undefined &&
      typeof body.enableProviderFallback !== 'boolean'
    ) {
      return NextResponse.json(
        { error: 'قيمة الحقل enableProviderFallback يجب أن تكون منطقية (boolean).' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (
      body.includeStyleImprovement !== undefined &&
      typeof body.includeStyleImprovement !== 'boolean'
    ) {
      return NextResponse.json(
        { error: 'قيمة الحقل includeStyleImprovement يجب أن تكون منطقية (boolean).' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (
      body.skipProtectedQuotes !== undefined &&
      typeof body.skipProtectedQuotes !== 'boolean'
    ) {
      return NextResponse.json(
        { error: 'قيمة الحقل skipProtectedQuotes يجب أن تكون منطقية (boolean).' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (
      body.strictPrivacyMode !== undefined &&
      typeof body.strictPrivacyMode !== 'boolean'
    ) {
      return NextResponse.json(
        { error: 'قيمة الحقل strictPrivacyMode يجب أن تكون منطقية (boolean).' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const mode =
      body.mode === 'improve_paragraph'
        ? 'improve_paragraph'
        : body.mode === 'standardize_footnote'
          ? 'standardize_footnote'
          : body.mode === 'grammar_audit'
            ? 'grammar_audit'
            : 'proofread';
    const reasoningDepth: ReasoningDepth =
      body.reasoningDepth === 'deep' ? 'deep' : 'fast';
    const strictPrivacyMode = body.strictPrivacyMode === true;
    const requestedProvider = sanitizePreferredProvider(body.preferredProvider);

    if (strictPrivacyMode && requestedProvider === 'gemini') {
      return NextResponse.json(
        {
          error:
            'تم حظر الإرسال إلى Google Gemini السحابي لأن «وضع الخصوصية الصارم (محلي فقط)» مفعّل. عطّل هذا الوضع من الإعدادات أو اختر خادم Ollama المحلي.',
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const preferredProvider =
      strictPrivacyMode && requestedProvider === 'auto'
        ? 'ollama_gec'
        : requestedProvider;
    const enableProviderFallback = strictPrivacyMode
      ? false
      : typeof body.enableProviderFallback === 'boolean'
        ? body.enableProviderFallback
        : false;
    const glossaryTerms = sanitizeGlossaryTerms(body.glossaryTerms);

    // Mode 1: Dedicated single-paragraph stylistic improvement
    if (mode === 'improve_paragraph') {
      const paragraph = sanitizeInputParagraph(body.paragraph);
      if (!paragraph || paragraph.text.trim().length < 5) {
        return NextResponse.json(
          { error: 'الفقرة قصيرة جداً أو غير صالحة لتحسين الصياغة.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const result = await handleImproveSingleParagraph(
        paragraph,
        reasoningDepth,
        preferredProvider,
        enableProviderFallback,
        glossaryTerms
      );
      return NextResponse.json({ improvement: result }, { headers: NO_STORE_HEADERS });
    }

    // Mode 1b: Surgical single-footnote standardization
    if (mode === 'standardize_footnote') {
      const paragraph = sanitizeInputParagraph(body.paragraph);
      if (!paragraph || paragraph.text.trim().length < 4) {
        return NextResponse.json(
          { error: 'الهامش قصير جداً أو غير صالح للتوحيد.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const result = await handleStandardizeFootnote(
        paragraph,
        reasoningDepth,
        preferredProvider,
        enableProviderFallback,
        glossaryTerms
      );
      return NextResponse.json({ improvement: result }, { headers: NO_STORE_HEADERS });
    }

    // Mode 2: Dedicated Layer 2+3 Arabic Morphology & Syntax (Nahw/Sarf) Audit
    if (mode === 'grammar_audit') {
      const rawAuditParagraphs = body.paragraphs;
      if (!Array.isArray(rawAuditParagraphs) || rawAuditParagraphs.length === 0) {
        return NextResponse.json(
          { error: 'لم تُرسل فقرات صالحة لفحص الصرف والنحو.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      if (rawAuditParagraphs.length > MAX_PARAGRAPHS_PER_REQUEST) {
        return NextResponse.json(
          { error: 'عدد الفقرات في دفعة فحص الصرف والنحو تجاوز الحد المسموح به.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const {
        paragraphs: auditParagraphs,
        skippedParagraphs: auditSkippedParagraphs,
      } = partitionInputParagraphs(rawAuditParagraphs);

      if (auditParagraphs.length === 0) {
        return NextResponse.json(
          {
            error:
              formatSkippedParagraphsWarning(auditSkippedParagraphs) ||
              'لم تُرسل فقرات نصية صالحة لفحص الصرف والنحو.',
            skippedParagraphs: auditSkippedParagraphs,
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const auditTotalChars = auditParagraphs.reduce((sum, p) => sum + p.text.length, 0);
      if (auditTotalChars > MAX_TOTAL_CHARS_PER_REQUEST) {
        return NextResponse.json(
          { error: 'حجم النص في دفعة فحص الصرف والنحو تجاوز الحد المسموح به.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const skipProtectedQuotes =
        typeof body.skipProtectedQuotes === 'boolean'
          ? body.skipProtectedQuotes
          : true;

      const auditResults = await runGrammarAuditBatch(
        auditParagraphs,
        skipProtectedQuotes,
        reasoningDepth,
        preferredProvider,
        enableProviderFallback,
        glossaryTerms
      );
      const auditWarning = formatSkippedParagraphsWarning(auditSkippedParagraphs);
      return NextResponse.json(
        {
          results: auditResults,
          skippedParagraphs: auditSkippedParagraphs,
          warnings: auditWarning ? [auditWarning] : [],
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    // Mode 3: General full-document chunked editorial proofreading (grammar excluded)
    const rawParagraphs = body.paragraphs;
    const rawEnabledCategories = body.enabledCategories;
    const rawCustomRules = body.customRules;
    const includeStyleImprovement = body.includeStyleImprovement === true;

    if (rawEnabledCategories !== undefined && !Array.isArray(rawEnabledCategories)) {
      return NextResponse.json(
        { error: 'قيمة الحقل enabledCategories يجب أن تكون مصفوفة صالحة.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (rawCustomRules !== undefined && !Array.isArray(rawCustomRules)) {
      return NextResponse.json(
        { error: 'قيمة الحقل customRules يجب أن تكون مصفوفة صالحة.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!Array.isArray(rawParagraphs) || rawParagraphs.length === 0) {
      return NextResponse.json(
        { error: 'لم تُرسل فقرات صالحة للتدقيق.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (rawParagraphs.length > MAX_PARAGRAPHS_PER_REQUEST) {
      return NextResponse.json(
        { error: 'عدد الفقرات في الدفعة الواحدة تجاوز الحد المسموح به.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { paragraphs, skippedParagraphs } = partitionInputParagraphs(rawParagraphs);

    if (paragraphs.length === 0) {
      return NextResponse.json(
        {
          error:
            formatSkippedParagraphsWarning(skippedParagraphs) ||
            'لم تُرسل فقرات نصية صالحة للتدقيق (أو تجاوزت فقرة 5000 حرف).',
          skippedParagraphs,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const totalChars = paragraphs.reduce((sum, p) => sum + p.text.length, 0);
    if (totalChars > MAX_TOTAL_CHARS_PER_REQUEST) {
      return NextResponse.json(
        { error: 'حجم النص في الدفعة الواحدة تجاوز الحد المسموح به.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const enabledCategories = (rawEnabledCategories ?? []).filter(
      isGeneralProofreadCategory
    );
    const customRules = (rawCustomRules ?? [])
      .slice(0, 40)
      .map(sanitizeCustomRuleContext)
      .filter((r): r is CustomRuleContext => r !== null);

    const effectiveCategories = new Set<EditCategory>(enabledCategories);
    effectiveCategories.delete('grammar');
    if (includeStyleImprovement) {
      effectiveCategories.add('style');
    } else {
      effectiveCategories.delete('style');
    }

    const systemInstruction = buildProofreadSystemInstruction(
      effectiveCategories,
      customRules,
      glossaryTerms
    );

    const sanitizedResults = await proofreadBatch(
      paragraphs,
      systemInstruction,
      reasoningDepth,
      preferredProvider,
      enableProviderFallback,
      glossaryTerms
    );
    const skippedWarning = formatSkippedParagraphsWarning(skippedParagraphs);
    return NextResponse.json(
      {
        results: sanitizedResults,
        skippedParagraphs,
        warnings: skippedWarning ? [skippedWarning] : [],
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
