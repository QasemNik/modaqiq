import { NextRequest, NextResponse } from 'next/server';
import { Schema, Type } from '@google/genai';
import {
  classifyAiProviderError,
  generateStructuredJson,
  isEffectiveProviderOllamaGec,
  ModelResponseFormatError,
  runNativeQwenArGecText,
  sanitizePreferredProvider,
} from '@/lib/ai-provider';
import {
  extractProtectedSpans,
  hasCorruptedEmbeddedIlla,
  replaceRespectingArabicWordBoundaries,
} from '@/lib/rule-engine';
import { excerptExistsOutsideProtectedQuotes } from '@/lib/arabic-grammar-audit';
import {
  extractGecWarningsFromDiff,
  isTermProtectedByGlossary,
  sanitizeGlossaryTerms,
} from '@/lib/ai-efficiency';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  EditCategory,
  GrammarDiscipline,
  GrammarSeverity,
  ParagraphGrammarNote,
  PreferredAiProvider,
  ReasoningDepth,
} from '@/lib/types';

export const maxDuration = 60;

const MAX_PARAGRAPHS_PER_REQUEST = 15;
const MAX_TOTAL_CHARS_PER_REQUEST = 14000;

interface InputParagraph {
  id: string;
  text: string;
  styleName: string;
  sourcePart: 'document' | 'footnotes' | 'endnotes' | 'headers_footers';
}

interface CustomRuleContext {
  name: string;
  pattern: string;
  replacement: string;
  description: string;
}

interface AiEditItem {
  original: string;
  suggested: string;
  category: EditCategory;
  ruleName: string;
  reason: string;
  reference?: string;
}

interface AiParagraphResult {
  paragraphId: string;
  correctedText: string;
  edits: AiEditItem[];
}

interface AiParagraphImprovementPayload {
  improvedText: string;
  summary: string;
  grammarNotes: ParagraphGrammarNote[];
}

interface AiGrammarWarningItem {
  original: string;
  suggested: string;
  discipline: GrammarDiscipline;
  severity: GrammarSeverity;
  ruleName: string;
  reason: string;
}

interface AiGrammarParagraphResult {
  paragraphId: string;
  warnings: AiGrammarWarningItem[];
}

// General proofreading excludes 'grammar' — Nahw/Sarf runs exclusively in the dedicated grammar_audit mode
const GENERAL_PROOFREAD_CATEGORIES = new Set<EditCategory>([
  'quran',
  'hadith',
  'footnote',
  'spelling',
  'punctuation',
  'phrase',
  'style',
  'custom',
]);

const PROOFREAD_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          paragraphId: { type: Type.STRING },
          correctedText: { type: Type.STRING },
          edits: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                original: { type: Type.STRING },
                suggested: { type: Type.STRING },
                category: { type: Type.STRING },
                ruleName: { type: Type.STRING },
                reason: { type: Type.STRING },
                reference: { type: Type.STRING },
              },
              required: ['original', 'suggested', 'category', 'ruleName', 'reason'],
            },
          },
        },
        required: ['paragraphId', 'correctedText', 'edits'],
      },
    },
  },
  required: ['results'],
};

const IMPROVE_PARAGRAPH_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    improvedText: { type: Type.STRING },
    summary: { type: Type.STRING },
    grammarNotes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          original: { type: Type.STRING },
          suggested: { type: Type.STRING },
          ruleName: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: ['original', 'suggested', 'ruleName', 'reason'],
      },
    },
  },
  required: ['improvedText', 'summary', 'grammarNotes'],
};

const GRAMMAR_AUDIT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          paragraphId: { type: Type.STRING },
          warnings: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                original: { type: Type.STRING },
                suggested: { type: Type.STRING },
                discipline: { type: Type.STRING },
                severity: { type: Type.STRING },
                ruleName: { type: Type.STRING },
                reason: { type: Type.STRING },
              },
              required: [
                'original',
                'suggested',
                'discipline',
                'severity',
                'ruleName',
                'reason',
              ],
            },
          },
        },
        required: ['paragraphId', 'warnings'],
      },
    },
  },
  required: ['results'],
};

async function proofreadBatch(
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

    const spansEqual = (a: string[], b: string[]): boolean =>
      a.length === b.length && a.every((v, idx) => v === b[idx]);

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
              // Verify the claimed original excerpt actually exists in the source paragraph
              if (sourceText && !sourceText.includes(e.original)) {
                return false;
              }
              // Respect scholar's Book Glossary terms
              if (isTermProtectedByGlossary(e.original, glossaryTerms)) {
                return false;
              }
              // Block any AI suggestion that embeds «إلّا» inside a word (e.g. باإلّاستضافة، اإلّاسئلة)
              if (
                !hasCorruptedEmbeddedIlla(e.original) &&
                hasCorruptedEmbeddedIlla(e.suggested)
              ) {
                return false;
              }
              // Block bare particle replacement without surrounding context (e.g. "لا" -> "إلّا")
              const trimmedOrig = e.original.trim();
              const trimmedSugg = e.suggested.trim();
              if (
                (trimmedOrig === 'لا' || trimmedOrig === 'الا') &&
                (trimmedSugg === 'إلّا' || trimmedSugg === 'إلا')
              ) {
                return false;
              }

              // Post-AI protected-span guard: non-Quran edits must NEVER mutate ﴿...﴾,
              // and stylistic rewrites must NEVER mutate ﴿...﴾ or «...»
              const cat: EditCategory = GENERAL_PROOFREAD_CATEGORIES.has(
                e.category as EditCategory
              )
                ? (e.category as EditCategory)
                : 'phrase';
              if (sourceText && cat !== 'quran') {
                const preview = replaceRespectingArabicWordBoundaries(
                  sourceText,
                  e.original,
                  e.suggested
                );
                const previewProtected = extractProtectedSpans(preview);
                if (!spansEqual(sourceProtected.quran, previewProtected.quran)) {
                  return false;
                }
                if (cat === 'style' && !spansEqual(sourceProtected.hadith, previewProtected.hadith)) {
                  return false;
                }
              }

              return true;
            })
            .map((e) => ({
              original: e.original,
              suggested: e.suggested,
              category: GENERAL_PROOFREAD_CATEGORIES.has(e.category as EditCategory)
                ? (e.category as EditCategory)
                : 'phrase',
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
            }))
        : [];

      // Deterministically rebuild correctedText from validated non-style edits only.
      // Never blindly trust raw LLM correctedText, which could carry silent/unlogged mutations.
      let rebuilt = sourceText;
      for (const edit of safeEdits) {
        if (edit.category === 'style') continue;
        const candidate = replaceRespectingArabicWordBoundaries(
          rebuilt,
          edit.original,
          edit.suggested
        );
        if (!sourceHasEmbeddedIlla && hasCorruptedEmbeddedIlla(candidate)) {
          continue;
        }
        if (edit.category !== 'quran') {
          const candidateProtected = extractProtectedSpans(candidate);
          if (!spansEqual(sourceProtected.quran, candidateProtected.quran)) {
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

function buildGlossaryPromptBlock(glossaryTerms: string[]): string {
  if (!glossaryTerms || glossaryTerms.length === 0) return '';
  return `\nمعجم المصطلحات والأعلام المعتمدة في هذا الكتاب (يُمنع تخطئتها أو تعديل رسمها): ${glossaryTerms.join('، ')}.`;
}

async function handleImproveSingleParagraph(
  paragraph: InputParagraph,
  reasoningDepth: ReasoningDepth,
  preferredProvider: PreferredAiProvider,
  enableProviderFallback: boolean,
  glossaryTerms: string[]
): Promise<AiParagraphImprovementPayload> {
  const systemInstruction = `أنت محقّق ولغوي عربي متخصّص في النحو والصرف وتحرير الكتب العلمية والتراثية.
مهمتك فحص الفقرة العربية التالية من جهتين:
1. الفحص النحوي والصرفي الدقيق (grammarNotes):
   - تحليل مواقع الإعراب: المبتدأ والخبر، الفاعل والمفعول به، اسم وخبر «كان» وأخواتها و«إنّ» وأخواتها، المضاف والمضاف إليه، علامات الرفع والنصب والجر (جمع المذكر السالم، المثنى، الأسماء الخمسة، الممنوع من الصرف).
   - فحص صيغ الأفعال العربية بدقة: التطابق بين الفعل والفاعل (تذكيراً وتأنيثاً، إفراداً وتثنية وجمعاً)، سلامة زمن وصيغة الفعل (ماضٍ، مضارع مجزوم/منصوب/مرفوع، أمر)، التعدّي واللزوم وحروف الجر الملازمة للأفعال، والمبني للمعلوم والمجهول.
   - اذكر السبب النحوي أو الصرفي بدقة في حقل reason (مثال: «خبر إنّ مرفوع وعلامة رفعه الواو لأنه جمع مذكر سالم»، أو «الفعل مسند إلى فاعل مؤنث حقيقي فوجب تأنيث صيغته»).
2. اقتراح صياغة محسّنة للفقرة (improvedText):
   - قدّم صياغة عربية فصيحة وأكثر سلاسة وتماسكاً للنثر الإنشائي للمؤلف دون حذف أي فكرة أو تغيير المعنى العلمي.
   - **قاعدة صارمة لا استثناء فيها**: يُمنع منعاً باتاً تعديل حرف واحد داخل الآيات القرآنية المحصورة بين ﴿ ﴾ أو داخل كلام المعصوم المحصور بين « »؛ أبقِها كما هي حرفياً.
   - حافظ على صيغ الصلاة والسلام المعتمدة في الدليل: (ص) و (ع) للمفرد، و (عليها السلام) و (عليهما السلام) و (عليهم السلام).
   - اكتب ملخصاً موجزاً في summary يوضّح أهم التحسينات النحوية والأسلوبية التي أجريتها (أو اذكر أن الفقرة سليمة ومتماسكة إذا لم تحتج تغييراً كبيراً).${buildGlossaryPromptBlock(glossaryTerms)}

أعد كائن JSON فقط بالحقول: improvedText, summary, grammarNotes.`;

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

  // Enforce byte-for-byte immutability of ﴿...﴾ Quranic verses and «...» Ma'soom quotes
  const origSpans = extractProtectedSpans(paragraph.text);
  const nextSpans = extractProtectedSpans(rawImproved);
  const protectedIntact =
    origSpans.quran.length === nextSpans.quran.length &&
    origSpans.quran.every((v, idx) => v === nextSpans.quran[idx]) &&
    origSpans.hadith.length === nextSpans.hadith.length &&
    origSpans.hadith.every((v, idx) => v === nextSpans.hadith[idx]);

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

async function handleStandardizeFootnote(
  paragraph: InputParagraph,
  reasoningDepth: ReasoningDepth,
  preferredProvider: PreferredAiProvider,
  enableProviderFallback: boolean,
  glossaryTerms: string[]
): Promise<AiParagraphImprovementPayload> {
  const systemInstruction = `أنت محقّق ومُخرّج مصادر حوزوي وعلمي تلتزم حرفياً بدليل «إرشادات وقواعد العمل» في توحيد الهوامش والمصادر.
مهمتك إعادة تنسيق الهامش التالي ليطابق القالب التحقيقي القياسي بدقة دون اختلاق أي رقم أو مؤلّف غير موجود في النص الأصلي:

قواعد توحيد الهوامش:
1. القالب القياسي لمصادر الكتب: «اسم الكتاب، ج٥٤، ص٢٣٦.» أو للكتب ذات الجزء الواحد: «اسم الكتاب، ص٣٤٦.» (احذف «ج١» المضاف من برامج نور للكتب ذات الجزء الواحد، وحوّل «ج 5 / ص 23» أو «ج5: ص23» إلى «ج٥، ص٢٣.» بالأرقام العربية الهندية).
2. الكتب المتكرّر اسمها (مثل الأمالي، الغيبة، النوادر، التفسير، الفهرست): أضف نسبة المؤلف إن كانت مذكورة في الهامش (مثل: «الأمالي للصدوق، ص٤٥.»).
3. هامش الآيات القرآنية: «سورة الإسراء، الآية ٤٥.» ولأكثر من آية: «سورة الإسراء، الآيات ٤٥-٤٨.»
4. هامش نهج البلاغة: «نهج البلاغة، الخطبة رقم ٣٢.» أو «نهج البلاغة، الرسالة رقم ٣٢.» أو «نهج البلاغة، الحكمة رقم ٣٢.»
5. يجب أن ينتهي الهامش بنقطة (.) ما لم ينتهِ بعلامة استفهام (؟) أو تعجّب (!).
6. إذا تضمّن الهامش شرحاً علمياً مع إحالة مصدرية، فافصل بين الشرح والإحالة بوضوح (مثلاً بنقطة أو «انظر: ...») ولا تحذف أي معلومة علمية أو نقل.
7. يُمنع منعاً باتاً تعديل حرف واحد داخل الآيات القرآنية ﴿ ﴾ أو الروايات المحصورة بين « »، ويُمنع اختلاق رقم صفحة أو جلد غير موجود في الهامش المُدخل.${buildGlossaryPromptBlock(glossaryTerms)}

أعد كائن JSON فقط بالحقول: improvedText (الهامش الموحّد)، summary (توضيح موجز لما تم توحيده أو إن كان هناك نقص يحتاج مراجعة المحقّق مثل مصدر متأخر أو رقم صفحة ناقص)، grammarNotes (مصفوفة فارغة [] أو ملاحظات توثيقية مختصرة).`;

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
    origSpans.quran.length === nextSpans.quran.length &&
    origSpans.quran.every((v, idx) => v === nextSpans.quran[idx]) &&
    origSpans.hadith.length === nextSpans.hadith.length &&
    origSpans.hadith.every((v, idx) => v === nextSpans.hadith[idx]);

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

async function runGrammarAuditBatch(
  paragraphs: InputParagraph[],
  skipProtectedQuotes: boolean,
  reasoningDepth: ReasoningDepth,
  preferredProvider: PreferredAiProvider,
  enableProviderFallback: boolean,
  glossaryTerms: string[]
): Promise<AiGrammarParagraphResult[]> {
  // Fast native path when local zero-cost Qwen-Ar-GEC (Ollama) is selected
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
        });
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
      // If user explicitly opted into fallback, retry on Gemini direct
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

  const quoteProtectionRule = skipProtectedQuotes
    ? `- **قاعدة الطبقة الثالثة (صارمة جداً)**: يُمنع منعاً باتاً إصدار أي تنبيه أو اقتراح تعديل على أي كلمة تقع داخل الآيات القرآنية المحصورة بين ﴿ ﴾ أو داخل كلام المعصوم والروايات المحصورة بين « »؛ تجاهل ما بداخل هذه الأقواس تماماً وركّز فقط على نثر المؤلّف خارجها.`
    : `- **قاعدة الحذر في النصوص المنقولة**: لا تُعدّل الآيات القرآنية المحصورة بين ﴿ ﴾ مطلقاً. أمّا ما داخل « » فلا تُصدر بشأنه إلّا «تنبيه محتمل» (possible) إن وُجد خطأ طباعي إعرابي ظاهر لا يحتمل وجهاً لغوياً.`;

  const systemInstruction = `أنت عالم نحوٍ وصرفٍ عربي متخصّص في مراجعة الكتب العلمية والتراثية والحوزوية.
مهمتك **فحص الصرف والنحو فقط** وإصدار تنبيهات دقيقة غير إتلافية — لا تنشغل بالترقيم أو تنسيق الهوامش أو تحسين الأسلوب أو الإملاء العادي.

نطاق الفحص الدقيق:
1. **النحو والإعراب (discipline: "nahw")**:
   - الإعراب وعلاماته الظاهرة في الكتابة: جمع المذكر السالم (المؤمنون/المؤمنين)، المثنى (الكتابان/الكتابين)، الأسماء الخمسة (أبو/أبا/أبي)، تنوين النصب الظاهر، الممنوع من الصرف.
   - النواسخ: اسم وخبر «كان» وأخواتها، و«إنّ» وأخواتها، و«ظنّ» وأخواتها.
   - الأفعال المضارعة في النصب والجزم: حذف النون في الأفعال الخمسة، حذف حرف العلّة في المعتلّ الآخر، وجواب الشرط الجازم.
   - المطابقة النحوية: مطابقة الفعل للفاعل (تذكيراً وتأنيثاً وإفراداً وتثنية وجمعاً)، ومطابقة النعت للمنعوت والضمير العائد، وأحكام العدد والمعدود، وحروف الجرّ الملازمة للأفعال (التعدّي واللزوم).
2. **الصرف والاشتقاق (discipline: "sarf")**:
   - سلامة الأوزان والمشتقات (اسم الفاعل، اسم المفعول من الأجوف والناقص، المصادر القياسية، أبواب الثلاثي والمزيد).
   - الإعلال والإبدال والإدغام، والبناء للمعلوم مقابل المبني للمجهول.
   - همزات الأفعال والمصادر الصرفية (وصل الخماسي والسداسي وأمر الثلاثي مقابل قطع الرباعي).
   - الجموع القياسية الصحيحة والتذكير والتأنيث الصرفي.

ضوابط تقليل التنبيهات الكاذبة (الطبقة الثالثة — إلزامية):
${quoteProtectionRule}
- **احترام تعدد الوجوه النحوية الجائزة**: لا تُصدر تنبيهاً إذا كانت العبارة صحيحة على وجهٍ إعرابي معروف في العربية الفصحى أو الاصطلاح الفقهي والأصولي (مثل جواز تذكير الفعل أو تأنيثه مع جمع التكسير أو المؤنث المجازي، أو الحذف والتقدير الشائع في كتب التراث).
- **التصنيف الصارم للخطورة (severity)**:
  * "confirmed": خطأ نحوي أو صرفي قطعي لا يحتمل وجهاً فصيحاً صحيحاً (مثل: «لم يرى»، «إنّ المسلمون»، «ثلاث كتب»، «إستدلال»، «مُباع»).
  * "possible": موضع نحوي أو صرفي مرجوح أو مشتبه يحتاج مراجعة المحقّق، مع إمكانية توجيهه في السياق.
- إذا كانت الفقرة سليمة نحوياً وصرفياً فأعد مصفوفة warnings فارغة [].
- في كل تنبيه: يجب أن يكون original عبارة حرفية موجودة نصّاً في الفقرة المُدخلة (مع ٢ إلى ٤ كلمات محيطة للسياق)، وsuggested البديل المصحّح لها بدقة، وruleName عنوان القاعدة النحوية/الصرفية بإيجاز، وreason التعليل النحوي أو الصرفي العلمي الواضح.${buildGlossaryPromptBlock(glossaryTerms)}

أعد كائن JSON فقط مطابقاً للمخطط.`;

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
    const spansEqual = (a: string[], b: string[]): boolean =>
      a.length === b.length && a.every((v, idx) => v === b[idx]);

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
              // Layer 3 deterministic guard: never flag spans inside ﴿...﴾ or «...» when skipProtectedQuotes is enabled
              if (
                skipProtectedQuotes &&
                !excerptExistsOutsideProtectedQuotes(sourceText, w.original)
              ) {
                return false;
              }
              // Even when skipProtectedQuotes is disabled, NEVER touch Quranic ﴿...﴾ spans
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
                if (!spansEqual(sourceProtected.quran, previewProtected.quran)) {
                  return false;
                }
                if (
                  skipProtectedQuotes &&
                  !spansEqual(sourceProtected.hadith, previewProtected.hadith)
                ) {
                  return false;
                }
              }
              return true;
            })
            .map((w) => ({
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
            }))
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

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
};

const VALID_PROVIDERS = new Set<PreferredAiProvider>([
  'auto',
  'gemini',
  'ollama_gec',
]);

function sanitizeInputParagraph(raw: unknown): InputParagraph | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
  const text = typeof obj.text === 'string' ? obj.text : '';
  const styleName =
    typeof obj.styleName === 'string' ? obj.styleName.trim().slice(0, 60) : 'Normal';
  const sourcePart =
    obj.sourcePart === 'footnotes' ||
    obj.sourcePart === 'endnotes' ||
    obj.sourcePart === 'headers_footers'
      ? obj.sourcePart
      : 'document';
  if (!id || !text.trim() || text.length > 5000) return null;
  return { id, text, styleName, sourcePart };
}

function sanitizeCustomRuleContext(raw: unknown): CustomRuleContext | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 120) : '';
  const pattern = typeof obj.pattern === 'string' ? obj.pattern.slice(0, 240) : '';
  const replacement =
    typeof obj.replacement === 'string' ? obj.replacement.slice(0, 240) : '';
  const description =
    typeof obj.description === 'string' ? obj.description.trim().slice(0, 300) : '';
  if (!name || !pattern) return null;
  return { name, pattern, replacement, description };
}

export async function POST(req: NextRequest) {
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

    if (
      body.glossaryTerms !== undefined &&
      !Array.isArray(body.glossaryTerms)
    ) {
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
      (typeof body.preferredProvider !== 'string' ||
        !VALID_PROVIDERS.has(body.preferredProvider as PreferredAiProvider))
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
    const preferredProvider = sanitizePreferredProvider(body.preferredProvider);
    const enableProviderFallback =
      typeof body.enableProviderFallback === 'boolean'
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
      const auditParagraphs = rawAuditParagraphs
        .map(sanitizeInputParagraph)
        .filter((p): p is InputParagraph => p !== null);

      if (auditParagraphs.length === 0) {
        return NextResponse.json(
          { error: 'لم تُرسل فقرات نصية صالحة لفحص الصرف والنحو.' },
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
      return NextResponse.json(
        { results: auditResults },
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

    const paragraphs = rawParagraphs
      .map(sanitizeInputParagraph)
      .filter((p): p is InputParagraph => p !== null);

    if (paragraphs.length === 0) {
      return NextResponse.json(
        { error: 'لم تُرسل فقرات نصية صالحة للتدقيق (أو تجاوزت فقرة 5000 حرف).' },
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
      (c): c is EditCategory =>
        typeof c === 'string' &&
        GENERAL_PROOFREAD_CATEGORIES.has(c as EditCategory)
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

    const categoryDescriptions: Partial<Record<EditCategory, string>> = {
      quran: `- الآيات القرآنية (quran) — دليل العمل ص٤:
  * **ملاحظة حاسمة**: كشف الآيات والتحقق الحرفي منها يتولاه محرّك قاعدة بيانات المصحف المحلية المعتمدة تلقائياً؛ فلا تُعدّل أي آية محصورة مسبقاً بين ﴿ ﴾ اعتماداً على الذاكرة.
  * يقتصر دورك في هذا التصنيف على ضبط الرمز (*) بين كل آيتين، وتنسيق هامش الآية عند الحاجة.`,
      hadith: `- الروايات والأحاديث الشريفة ونقل الأقوال وصيغ الصلاة والسلام (hadith) — دليل العمل ص٤، ٧، ٨، ٩:
  * صيغ الصلاة والسلام الإلزامية (ص٧):
    - «صلى الله عليه وآله وسلم» تُكتب دائماً هكذا: (ص)
    - «عليه السلام» للمفرد المذكّر تُكتب دائماً هكذا: (ع) — يُعدّ كتابة «عليه السلام» أو «(عليه السلام)» خطأً يجب تصحيحه إلى (ع).
    - «عليها السلام» تُكتب: (عليها السلام)
    - «عليهما السلام» تُكتب: (عليهما السلام)
    - «عليهم السلام» تُكتب: (عليهم السلام) — يُعدّ كتابة «الأئمة (ع)» خطأً يجب تصحيحه إلى «الأئمة (عليهم السلام)».
  * التمييز بين كلام المعصوم ونقل أقوال الأشخاص العاديين:
    - كلام المعصوم (النبي أو الإمام): يجب أن يكون مع التشكيل (الحركات الإعرابية) ويوضع بين الأقواس « ».
    - نقل أقوال الأشخاص العاديين (سواء كانت بلا أقواس أو داخل "..."): تُوضع داخل الأقواس « » دون تشكيل زائد، مع تحويل علامات التنصيص "..." إلى « ».`,
      footnote: `- الهوامش والمصادر (footnote) — دليل العمل ص٥، ٦، ١٠، ١٣:
  * جميع الهوامش يجب أن تنتهي بنقطة (.) ما لم تنتهِ بعلامة استفهام (؟) أو تعجّب (!).
  * هامش الآيات القرآنية: «سورة الإسراء، الآية ٤٥.» ولأكثر من آية: «سورة الإسراء، الآيات ٤٥-٤٨.»
  * هامش المصادر الأخرى: «اسم الكتاب، ج٥٤، ص٢٣٦.» أو بدون جزء «اسم الكتاب، ص٣٤٦.»
  * هامش نهج البلاغة: «نهج البلاغة، الخطبة رقم ٣٢.» أو «الرسالة رقم ٣٢.» أو «الحكمة رقم ٣٢.»
  * الكتب المتكرّر اسمها (مثل الأمالي، الغيبة، النوادر) يجب ذكر اسم المؤلف (مثل: الأمالي للصدوق، ص٤٥.).
  * الكتب ذات الجزء الواحد (مثل الأمالي للصدوق) يجب حذف «ج١» المضاف من برامج نور.
  * إذا أحال الهامش إلى مصدر متأخر (مثل تفسير الميزان، ميزان الحكمة للريشهري، تفسير الأمثل، الوافي، بحار الأنوار، مستدرك الوسائل، سفينة البحار، جامع أحاديث الشيعة، الحياة) فنبّه في reason إلى إرجاع الرواية قدر المستطاع للمصدر الأقدم مع إبقاء نص الهامش دون حذف عشوائي.`,
      spelling: `- الإملاء والهمزات (spelling):
  * تصحيح همزات القطع والوصل والهمزات المتوسطة والمتطرفة، والتاء المربوطة والهاء، والألف المقصورة والياء (مثل علي ← على).
  * ضبط «إنّما» و«أنّما» حسب السياق النحوي دون تحويل عشوائي.
  * تصحيح الكلمة المستقلة «الا» الاستثنائية فقط إلى «إلّا» وفق السياق (مع منع المساس نهائياً بداخل الكلمات المبدوءة بـ الـ مثل: بالاستضافة، الأسئلة، الأنبياء).`,
      punctuation: `- علامات الترقيم والأقواس والأعلام (punctuation):
  * ضبط الفواصل العربية (،) والمنقوطة (؛) والنقطتين (:) وعلامة الاستفهام (؟) وإزالة المسافات المكرّرة.
  * حذف النقطة بعد علامة الاستفهام (؟. ← ؟) وبعد علامة التعجّب (!. ← !).
  * أسماء الأشخاص والأماكن (الأعلام والبلدان): تُوضع بين قوسين () إذا لم تكن داخل قوسين مسبقاً، وإذا وُضعت بين علامتي تنصيص "..." فتُحوّل إلى () مثل "الكوفة" ← (الكوفة)، مع تجنّب تكرار الأقواس أو التداخل مع صيغ (ص) و(ع).
  * نقل أقوال الأشخاص العاديين: يُوضع بين الأقواس المخصّصة « » (وإن كان بين "..." يُحوّل إلى « »).`,
      phrase: `- تصحيح العبارات والتراكيب (phrase): تصحيح التراكيب الشائعة الخاطئة دون تغيير المعنى العلمي للمؤلف (مثل: «الغير موثق» ← «غير الموثّق»).`,
      style: `- تحسين الصياغة والأسلوب للفقرات (style — اقتراح اختياري للمحرّر):
  * للفقرات النثرية في المتن الرئيسي فقط (وليس الهوامش أو العناوين القصيرة): إن وجدت ركاكة أو حشواً أو ضعفاً في الربط، اقترح صياغة عربية فصيحة وأكثر سلاسة عبر عنصر واحد بتصنيف "style" يكون فيه original هو الجملة أو الفقرة المراد تحسينها وsuggested هو الصياغة المقترحة.
  * ممنوع منعاً باتاً تعديل أو إعادة صياغة أي آية قرآنية بين ﴿ ﴾ أو أي حديث/كلام معصوم بين « ».`,
      custom: `- القواعد المخصّصة (custom): الالتزام الصارم بالقواعد المخصّصة المرفقة من المحرّر.`,
    };

    const activeInstructions = Array.from(effectiveCategories)
      .map((c) => categoryDescriptions[c])
      .filter((desc): desc is string => Boolean(desc))
      .join('\n');

    const customRulesText =
      customRules.length > 0
        ? `\nقواعد المحرّر المخصّصة الواجب الالتزام بها:\n${customRules
            .slice(0, 40)
            .map(
              (r, i) =>
                `${i + 1}. ${r.name}: استبدال «${r.pattern}» بـ «${r.replacement}» (${r.description})`
            )
            .join('\n')}`
        : '';

    const systemInstruction = `أنت محقّق ومُدقّق تحريري عربي خبير تلتزم حرفياً بدليل «إرشادات وقواعد العمل» المعتمد.
مهمتك التدقيق التحريري للفقرات والحواشي العربية التالية بدقة وأمانة علمية عالية.
ملاحظة هامة: الفحص النحوي والصرفي المستقل له مسار مخصّص ومنفصل؛ فلا تُدرج ملاحظات إعراب أو صرف ضمن هذا التدقيق العام وركّز فقط على التصنيفات المفعّلة أدناه.

نطاق التدقيق المفعّل:
${activeInstructions}
${customRulesText}${buildGlossaryPromptBlock(glossaryTerms)}

قواعد صارمة للإخراج:
1. أعد النتيجة بصيغة JSON مطابقة تماماً للمخطط المحدّد.
2. لا تُضف تعديلاً إذا كانت الفقرة سليمة تماماً؛ أعد correctedText مطابقاً للنص الأصلي ومصفوفة edits فارغة.
3. في كل عنصر ضمن edits، يجب أن يكون الحقل original عبارة دقيقة موجودة حرفياً داخل النص المُدخل للفقرة (ومصحوبة بكلمتين محيطتين إذا كانت كلمة قصيرة مثل الا/لا)، ويكون suggested هو البديل الصحيح لها بالضبط.
4. تأكد أن correctedText يعكس تطبيق التعديلات التحريرية المذكورة في edits (باستثناء اقتراحات تصنيف "style" الاختيارية التي تبقى مقترحة للمحرّر دون فرضها على النص تلقائياً).
5. لا تُحوّل (ص) أو (ع) إلى صيغتها الطويلة أبداً؛ فدليل العمل ص٧ يُلزم بكتابتها (ص) و (ع) للمفرد، و (عليها السلام) و (عليهما السلام) و (عليهم السلام) لغير المفرد المذكّر.
6. استخدم قيماً من التصنيفات المسموحة فقط: quran, hadith, footnote, spelling, punctuation, phrase, style, custom (يُمنع استخدام grammar هنا).
7. قاعدة صارمة ضد التوهّم: يُمنع منعاً باتاً اختلاق جمل أو مصادر أو حواشٍ غير موجودة في النص الأصلي، أو إضافة كلمات من ذاكرتك غير مستندة إلى خطأ تحريري واضح في الفقرة المُدخلة.`;

    const sanitizedResults = await proofreadBatch(
      paragraphs,
      systemInstruction,
      reasoningDepth,
      preferredProvider,
      enableProviderFallback,
      glossaryTerms
    );
    return NextResponse.json(
      { results: sanitizedResults },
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
