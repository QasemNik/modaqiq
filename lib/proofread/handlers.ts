import {
  generateStructuredJson,
  isEffectiveProviderOllamaGec,
  ModelResponseFormatError,
  runNativeQwenArGecText,
} from '@/lib/ai-provider';
import {
  extractProtectedSpans,
  hasCorruptedEmbeddedIlla,
  locateUniqueEditTarget,
  replaceRespectingArabicWordBoundaries,
} from '@/lib/rule-engine';
import { excerptExistsOutsideProtectedQuotes } from '@/lib/arabic-grammar-audit';
import {
  extractGecWarningsFromDiff,
  isTermProtectedByGlossary,
} from '@/lib/ai-efficiency';
import {
  ParagraphGrammarNote,
  PreferredAiProvider,
  ReasoningDepth,
} from '@/lib/types';
import {
  AiGrammarParagraphResult,
  AiGrammarWarningItem,
  AiParagraphImprovementPayload,
  AiParagraphResult,
  InputParagraph,
  normalizeGeneralEditCategory,
  protectedSpanListsEqual,
} from './validation';
import {
  GRAMMAR_AUDIT_RESPONSE_SCHEMA,
  IMPROVE_PARAGRAPH_SCHEMA,
  PROOFREAD_RESPONSE_SCHEMA,
} from './schemas';
import {
  buildGrammarAuditSystemInstruction,
  buildImproveParagraphSystemInstruction,
  buildStandardizeFootnoteSystemInstruction,
} from './prompts';

export async function proofreadBatch(
  paragraphs: InputParagraph[],
  systemInstruction: string,
  reasoningDepth: ReasoningDepth,
  preferredProvider: PreferredAiProvider,
  enableProviderFallback: boolean,
  glossaryTerms: string[] = []
): Promise<AiParagraphResult[]> {
  const userPrompt = `دقّق الفقرات والهوامش التالية بدقة تحريرية وفق دليل «إرشادات وقواعد العمل» (دون الفحص النحوي والصرفي المستقل) وأعد النتيجة بصيغة JSON مطابقة للمخطط:\n${JSON.stringify(
    paragraphs.map((p) => ({
      paragraphId: p.id,
      part:
        p.sourcePart === 'footnotes' || p.sourcePart === 'endnotes'
          ? 'هامش'
          : p.sourcePart === 'headers_footers'
            ? 'رأس/تذييل'
            : 'متن',
      style: p.styleName,
      text: p.text,
    })),
    null,
    2
  )}`;

  try {
    const parsed = await generateStructuredJson<{ results?: AiParagraphResult[] }>({
      systemInstruction,
      userPrompt,
      responseSchema: PROOFREAD_RESPONSE_SCHEMA,
      reasoningDepth,
      preferredProvider,
      enableProviderFallback,
    });

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.results)) {
      throw new ModelResponseFormatError('INVALID_PROOFREAD_RESULTS_SCHEMA');
    }

    const inputById = new Map(paragraphs.map((p) => [p.id, p.text]));

    return parsed.results.map((item) => {
      const paragraphId = String(item?.paragraphId ?? '');
      const sourceText = inputById.get(paragraphId) ?? '';
      const sourceHasEmbeddedIlla = hasCorruptedEmbeddedIlla(sourceText);
      const sourceProtected = extractProtectedSpans(sourceText);

      const safeEdits = Array.isArray(item?.edits)
        ? item.edits
            .filter((e) => {
              if (
                !e ||
                typeof e.original !== 'string' ||
                typeof e.suggested !== 'string' ||
                e.original.length === 0 ||
                e.suggested.length === 0 ||
                e.original === e.suggested
              ) {
                return false;
              }
              if (sourceText && !sourceText.includes(e.original)) {
                return false;
              }
              if (isTermProtectedByGlossary(e.original, glossaryTerms)) {
                return false;
              }
              if (
                !hasCorruptedEmbeddedIlla(e.original) &&
                hasCorruptedEmbeddedIlla(e.suggested)
              ) {
                return false;
              }
              const trimmedOrig = e.original.trim();
              const trimmedSugg = e.suggested.trim();
              if (
                (trimmedOrig === 'لا' || trimmedOrig === 'الا') &&
                (trimmedSugg === 'إلّا' || trimmedSugg === 'إلا')
              ) {
                return false;
              }

              const cat = normalizeGeneralEditCategory(e.category);
              if (sourceText && cat !== 'quran') {
                const preview = replaceRespectingArabicWordBoundaries(
                  sourceText,
                  e.original,
                  e.suggested
                );
                const previewProtected = extractProtectedSpans(preview);
                if (!protectedSpanListsEqual(sourceProtected.quran, previewProtected.quran)) {
                  return false;
                }
                if (
                  cat === 'style' &&
                  !protectedSpanListsEqual(sourceProtected.hadith, previewProtected.hadith)
                ) {
                  return false;
                }
              }

              return true;
            })
            .map((e) => {
              const target = sourceText
                ? locateUniqueEditTarget(sourceText, e.original)
                : undefined;
              return {
                original: e.original,
                suggested: e.suggested,
                category: normalizeGeneralEditCategory(e.category),
                ruleName:
                  typeof e.ruleName === 'string' && e.ruleName
                    ? e.ruleName
                    : 'تدقيق لغوي',
                reason:
                  typeof e.reason === 'string' && e.reason
                    ? e.reason
                    : 'تصحيح لغوي وفق القواعد العربية المعتمدة.',
                reference:
                  typeof e.reference === 'string' ? e.reference : undefined,
                ...(target ?? {}),
              };
            })
        : [];

      let rebuilt = sourceText;
      for (const edit of safeEdits) {
        if (edit.category === 'style') continue;
        const stepTarget = locateUniqueEditTarget(rebuilt, edit.original);
        const candidate = replaceRespectingArabicWordBoundaries(
          rebuilt,
          edit.original,
          edit.suggested,
          stepTarget
        );
        if (!sourceHasEmbeddedIlla && hasCorruptedEmbeddedIlla(candidate)) {
          continue;
        }
        if (edit.category !== 'quran') {
          const candidateProtected = extractProtectedSpans(candidate);
          if (!protectedSpanListsEqual(sourceProtected.quran, candidateProtected.quran)) {
            continue;
          }
        }
        rebuilt = candidate;
      }

      return {
        paragraphId,
        correctedText: rebuilt,
        edits: safeEdits,
      };
    });
  } catch (err) {
    // Only split and retry on malformed/truncated model JSON structure — NEVER on network/quota/HTTP errors
    if (err instanceof ModelResponseFormatError && paragraphs.length > 1) {
      const mid = Math.ceil(paragraphs.length / 2);
      const firstHalf = await proofreadBatch(
        paragraphs.slice(0, mid),
        systemInstruction,
        reasoningDepth,
        preferredProvider,
        enableProviderFallback,
        glossaryTerms
      );
      const secondHalf = await proofreadBatch(
        paragraphs.slice(mid),
        systemInstruction,
        reasoningDepth,
        preferredProvider,
        enableProviderFallback,
        glossaryTerms
      );
      return [...firstHalf, ...secondHalf];
    }
    throw err;
  }
}

export async function handleImproveSingleParagraph(
  paragraph: InputParagraph,
  reasoningDepth: ReasoningDepth,
  preferredProvider: PreferredAiProvider,
  enableProviderFallback: boolean,
  glossaryTerms: string[]
): Promise<AiParagraphImprovementPayload> {
  const systemInstruction = buildImproveParagraphSystemInstruction(glossaryTerms);

  const userPrompt = `حلّل وحسّن صياغة الفقرة التالية:\n${JSON.stringify(
    {
      style: paragraph.styleName,
      part:
        paragraph.sourcePart === 'footnotes' || paragraph.sourcePart === 'endnotes'
          ? 'هامش'
          : paragraph.sourcePart === 'headers_footers'
            ? 'رأس/تذييل'
            : 'متن',
      text: paragraph.text,
    },
    null,
    2
  )}`;

  const parsed = await generateStructuredJson<Partial<AiParagraphImprovementPayload>>({
    systemInstruction,
    userPrompt,
    responseSchema: IMPROVE_PARAGRAPH_SCHEMA,
    reasoningDepth,
    preferredProvider,
    enableProviderFallback,
  });

  const rawImproved =
    typeof parsed.improvedText === 'string' && parsed.improvedText.trim()
      ? parsed.improvedText.trim()
      : paragraph.text;

  const origSpans = extractProtectedSpans(paragraph.text);
  const nextSpans = extractProtectedSpans(rawImproved);
  const protectedIntact =
    protectedSpanListsEqual(origSpans.quran, nextSpans.quran) &&
    protectedSpanListsEqual(origSpans.hadith, nextSpans.hadith);

  const illaCorrupted =
    !hasCorruptedEmbeddedIlla(paragraph.text) &&
    hasCorruptedEmbeddedIlla(rawImproved);

  const safeImproved =
    protectedIntact && !illaCorrupted ? rawImproved : paragraph.text;

  const baseSummary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : 'تمت مراجعة الفقرة نحوياً وأسلوبياً.';
  const finalSummary = !protectedIntact
    ? `${baseSummary} (تم الإبقاء على النص الأصلي احترازياً لحماية نص الآيات القرآنية أو كلام المعصوم من أي تغيير).`
    : baseSummary;

  return {
    improvedText: safeImproved,
    summary: finalSummary,
    grammarNotes: Array.isArray(parsed.grammarNotes)
      ? parsed.grammarNotes.filter(
          (n): n is ParagraphGrammarNote =>
            Boolean(
              n &&
                n.original &&
                n.suggested &&
                n.original !== n.suggested &&
                paragraph.text.includes(n.original) &&
                !isTermProtectedByGlossary(n.original, glossaryTerms) &&
                !(!hasCorruptedEmbeddedIlla(n.original) &&
                  hasCorruptedEmbeddedIlla(n.suggested))
            )
        )
      : [],
  };
}

export async function handleStandardizeFootnote(
  paragraph: InputParagraph,
  reasoningDepth: ReasoningDepth,
  preferredProvider: PreferredAiProvider,
  enableProviderFallback: boolean,
  glossaryTerms: string[]
): Promise<AiParagraphImprovementPayload> {
  const systemInstruction = buildStandardizeFootnoteSystemInstruction(glossaryTerms);

  const userPrompt = `وحّد تنسيق الهامش التالي وفق دليل العمل:\n${JSON.stringify(
    { text: paragraph.text },
    null,
    2
  )}`;

  const parsed = await generateStructuredJson<Partial<AiParagraphImprovementPayload>>({
    systemInstruction,
    userPrompt,
    responseSchema: IMPROVE_PARAGRAPH_SCHEMA,
    reasoningDepth,
    preferredProvider,
    enableProviderFallback,
  });

  const rawImproved =
    typeof parsed.improvedText === 'string' && parsed.improvedText.trim()
      ? parsed.improvedText.trim()
      : paragraph.text;

  const origSpans = extractProtectedSpans(paragraph.text);
  const nextSpans = extractProtectedSpans(rawImproved);
  const protectedIntact =
    protectedSpanListsEqual(origSpans.quran, nextSpans.quran) &&
    protectedSpanListsEqual(origSpans.hadith, nextSpans.hadith);

  return {
    improvedText: protectedIntact ? rawImproved : paragraph.text,
    summary:
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : 'تم توحيد صياغة الهامش وفق دليل العمل.',
    grammarNotes: Array.isArray(parsed.grammarNotes)
      ? parsed.grammarNotes.filter(
          (n): n is ParagraphGrammarNote =>
            Boolean(n && n.original && n.suggested && n.reason)
        )
      : [],
  };
}

export async function runGrammarAuditBatch(
  paragraphs: InputParagraph[],
  skipProtectedQuotes: boolean,
  reasoningDepth: ReasoningDepth,
  preferredProvider: PreferredAiProvider,
  enableProviderFallback: boolean,
  glossaryTerms: string[]
): Promise<AiGrammarParagraphResult[]> {
  if (isEffectiveProviderOllamaGec(preferredProvider)) {
    try {
      const gecResults: AiGrammarParagraphResult[] = [];
      for (const para of paragraphs) {
        const { correctedText } = await runNativeQwenArGecText({
          text: para.text,
          glossaryTerms,
        });
        const warnings = extractGecWarningsFromDiff(para.text, correctedText, {
          skipProtectedQuotes,
          glossaryTerms,
        }).map((w) => ({
          ...w,
          ...(locateUniqueEditTarget(para.text, w.original) ?? {}),
        }));
        gecResults.push({
          paragraphId: para.id,
          warnings,
        });
      }
      return gecResults;
    } catch (gecErr) {
      if (!enableProviderFallback) {
        throw gecErr;
      }
      return runGrammarAuditBatch(
        paragraphs,
        skipProtectedQuotes,
        reasoningDepth,
        'gemini',
        false,
        glossaryTerms
      );
    }
  }

  const systemInstruction = buildGrammarAuditSystemInstruction(
    skipProtectedQuotes,
    glossaryTerms
  );

  const userPrompt = `افحص الفقرات التالية فحصاً صرفياً ونحوياً مستقلاً وأعد التنبيهات بصيغة JSON:\n${JSON.stringify(
    paragraphs.map((p) => ({
      paragraphId: p.id,
      part:
        p.sourcePart === 'footnotes' || p.sourcePart === 'endnotes'
          ? 'هامش'
          : p.sourcePart === 'headers_footers'
            ? 'رأس/تذييل'
            : 'متن',
      text: p.text,
    })),
    null,
    2
  )}`;

  try {
    const parsed = await generateStructuredJson<{
      results?: AiGrammarParagraphResult[];
    }>({
      systemInstruction,
      userPrompt,
      responseSchema: GRAMMAR_AUDIT_RESPONSE_SCHEMA,
      reasoningDepth,
      preferredProvider,
      enableProviderFallback,
    });

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.results)) {
      throw new ModelResponseFormatError('INVALID_GRAMMAR_AUDIT_SCHEMA');
    }

    const inputById = new Map(paragraphs.map((p) => [p.id, p.text]));

    return parsed.results.map((item) => {
      const paragraphId = String(item?.paragraphId ?? '');
      const sourceText = inputById.get(paragraphId) ?? '';
      const sourceProtected = extractProtectedSpans(sourceText);

      const safeWarnings: AiGrammarWarningItem[] = Array.isArray(item?.warnings)
        ? item.warnings
            .filter((w) => {
              if (
                !w ||
                typeof w.original !== 'string' ||
                typeof w.suggested !== 'string' ||
                w.original.trim().length === 0 ||
                w.suggested.trim().length === 0
              ) {
                return false;
              }
              if (!sourceText || !sourceText.includes(w.original)) {
                return false;
              }
              if (isTermProtectedByGlossary(w.original, glossaryTerms)) {
                return false;
              }
              if (
                skipProtectedQuotes &&
                !excerptExistsOutsideProtectedQuotes(sourceText, w.original)
              ) {
                return false;
              }
              if (w.original.includes('﴿') || w.original.includes('﴾')) {
                return false;
              }
              if (
                !hasCorruptedEmbeddedIlla(w.original) &&
                hasCorruptedEmbeddedIlla(w.suggested)
              ) {
                return false;
              }
              if (w.original !== w.suggested) {
                const preview = replaceRespectingArabicWordBoundaries(
                  sourceText,
                  w.original,
                  w.suggested
                );
                const previewProtected = extractProtectedSpans(preview);
                if (!protectedSpanListsEqual(sourceProtected.quran, previewProtected.quran)) {
                  return false;
                }
                if (
                  skipProtectedQuotes &&
                  !protectedSpanListsEqual(sourceProtected.hadith, previewProtected.hadith)
                ) {
                  return false;
                }
              }
              return true;
            })
            .map((w) => {
              const target = sourceText
                ? locateUniqueEditTarget(sourceText, w.original)
                : undefined;
              return {
                original: w.original,
                suggested: w.suggested,
                discipline: w.discipline === 'sarf' ? 'sarf' : 'nahw',
                severity: w.severity === 'possible' ? 'possible' : 'confirmed',
                ruleName:
                  typeof w.ruleName === 'string' && w.ruleName.trim()
                    ? w.ruleName.trim()
                    : w.discipline === 'sarf'
                      ? 'تنبيه صرفي'
                      : 'تنبيه نحوي',
                reason:
                  typeof w.reason === 'string' && w.reason.trim()
                    ? w.reason.trim()
                    : 'موضع يحتاج مراجعة وفق قواعد النحو والصرف العربي.',
                ...(target ?? {}),
              };
            })
        : [];

      return {
        paragraphId,
        warnings: safeWarnings,
      };
    });
  } catch (err) {
    if (err instanceof ModelResponseFormatError && paragraphs.length > 1) {
      const mid = Math.ceil(paragraphs.length / 2);
      const firstHalf = await runGrammarAuditBatch(
        paragraphs.slice(0, mid),
        skipProtectedQuotes,
        reasoningDepth,
        preferredProvider,
        enableProviderFallback,
        glossaryTerms
      );
      const secondHalf = await runGrammarAuditBatch(
        paragraphs.slice(mid),
        skipProtectedQuotes,
        reasoningDepth,
        preferredProvider,
        enableProviderFallback,
        glossaryTerms
      );
      return [...firstHalf, ...secondHalf];
    }
    throw err;
  }
}
