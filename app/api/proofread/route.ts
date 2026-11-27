import { NextRequest, NextResponse } from 'next/server';
import { Schema, Type } from '@google/genai';
import {
  generateStructuredJson,
  sanitizePreferredProvider,
} from '@/lib/ai-provider';
import {
  EditCategory,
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
  sourcePart: 'document' | 'footnotes';
}

interface CustomRuleContext {
  name: string;
  pattern: string;
  replacement: string;
  description: string;
}

interface ProofreadRequestBody {
  mode?: 'proofread' | 'improve_paragraph';
  paragraphs?: InputParagraph[];
  paragraph?: InputParagraph;
  enabledCategories?: EditCategory[];
  customRules?: CustomRuleContext[];
  includeStyleImprovement?: boolean;
  reasoningDepth?: ReasoningDepth;
  preferredProvider?: PreferredAiProvider;
  enableProviderFallback?: boolean;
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

const VALID_CATEGORIES = new Set<EditCategory>([
  'quran',
  'hadith',
  'footnote',
  'grammar',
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

async function proofreadBatch(
  paragraphs: InputParagraph[],
  systemInstruction: string,
  reasoningDepth: ReasoningDepth,
  preferredProvider: PreferredAiProvider,
  enableProviderFallback: boolean
): Promise<AiParagraphResult[]> {
  const userPrompt = `دقّق الفقرات والهوامش التالية بدقة نحوية وصرفية وتحريرية وفق دليل «إرشادات وقواعد العمل» وأعد النتيجة بصيغة JSON مطابقة للمخطط:\n${JSON.stringify(
    paragraphs.map((p) => ({
      paragraphId: p.id,
      part: p.sourcePart === 'footnotes' ? 'هامش' : 'متن',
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

    return (parsed.results ?? []).map((item) => ({
      paragraphId: String(item.paragraphId ?? ''),
      correctedText: String(item.correctedText ?? ''),
      edits: (item.edits ?? [])
        .filter(
          (e) =>
            typeof e.original === 'string' &&
            typeof e.suggested === 'string' &&
            e.original.length > 0 &&
            e.suggested.length > 0 &&
            e.original !== e.suggested
        )
        .map((e) => ({
          original: e.original,
          suggested: e.suggested,
          category: VALID_CATEGORIES.has(e.category as EditCategory)
            ? (e.category as EditCategory)
            : 'grammar',
          ruleName: e.ruleName || 'تدقيق لغوي',
          reason: e.reason || 'تصحيح لغوي وفق القواعد العربية المعتمدة.',
          reference: e.reference,
        })),
    }));
  } catch (parseErr) {
    // If output JSON was truncated on a dense multi-paragraph batch, split and retry each half
    if (paragraphs.length > 1) {
      const mid = Math.ceil(paragraphs.length / 2);
      const firstHalf = await proofreadBatch(
        paragraphs.slice(0, mid),
        systemInstruction,
        reasoningDepth,
        preferredProvider,
        enableProviderFallback
      );
      const secondHalf = await proofreadBatch(
        paragraphs.slice(mid),
        systemInstruction,
        reasoningDepth,
        preferredProvider,
        enableProviderFallback
      );
      return [...firstHalf, ...secondHalf];
    }
    throw parseErr;
  }
}

async function handleImproveSingleParagraph(
  paragraph: InputParagraph,
  reasoningDepth: ReasoningDepth,
  preferredProvider: PreferredAiProvider,
  enableProviderFallback: boolean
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
   - اكتب ملخصاً موجزاً في summary يوضّح أهم التحسينات النحوية والأسلوبية التي أجريتها (أو اذكر أن الفقرة سليمة ومتماسكة إذا لم تحتج تغييراً كبيراً).

أعد كائن JSON فقط بالحقول: improvedText, summary, grammarNotes.`;

  const userPrompt = `حلّل وحسّن صياغة الفقرة التالية:\n${JSON.stringify(
    {
      style: paragraph.styleName,
      part: paragraph.sourcePart === 'footnotes' ? 'هامش' : 'متن',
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

  return {
    improvedText:
      typeof parsed.improvedText === 'string' && parsed.improvedText.trim()
        ? parsed.improvedText.trim()
        : paragraph.text,
    summary:
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : 'تمت مراجعة الفقرة نحوياً وأسلوبياً.',
    grammarNotes: Array.isArray(parsed.grammarNotes)
      ? parsed.grammarNotes.filter(
          (n): n is ParagraphGrammarNote =>
            Boolean(n && n.original && n.suggested && n.original !== n.suggested)
        )
      : [],
  };
}

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
};

function sanitizeInputParagraph(raw: unknown): InputParagraph | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
  const text = typeof obj.text === 'string' ? obj.text : '';
  const styleName =
    typeof obj.styleName === 'string' ? obj.styleName.trim().slice(0, 60) : 'Normal';
  const sourcePart = obj.sourcePart === 'footnotes' ? 'footnotes' : 'document';
  if (!id || !text.trim()) return null;
  return { id, text, styleName, sourcePart };
}

export async function POST(req: NextRequest) {
  try {
    let body: ProofreadRequestBody;
    try {
      body = (await req.json()) as ProofreadRequestBody;
    } catch {
      return NextResponse.json(
        { error: 'صيغة البيانات المُرسلة غير صالحة.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const mode = body.mode === 'improve_paragraph' ? 'improve_paragraph' : 'proofread';
    const reasoningDepth: ReasoningDepth =
      body.reasoningDepth === 'deep' ? 'deep' : 'fast';
    const preferredProvider = sanitizePreferredProvider(body.preferredProvider);
    const enableProviderFallback =
      typeof body.enableProviderFallback === 'boolean'
        ? body.enableProviderFallback
        : true;

    // Mode 1: Dedicated single-paragraph Nahw/Sarf + stylistic improvement
    if (mode === 'improve_paragraph') {
      const paragraph = sanitizeInputParagraph(body.paragraph);
      if (!paragraph || paragraph.text.trim().length < 5) {
        return NextResponse.json(
          { error: 'الفقرة قصيرة جداً أو غير صالحة لتحسين الصياغة.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      if (paragraph.text.length > 5000) {
        return NextResponse.json(
          { error: 'تجاوز طول الفقرة الحد المسموح به للتحليل الفردي.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const result = await handleImproveSingleParagraph(
        paragraph,
        reasoningDepth,
        preferredProvider,
        enableProviderFallback
      );
      return NextResponse.json({ improvement: result }, { headers: NO_STORE_HEADERS });
    }

    // Mode 2: Full-document chunked proofreading
    const {
      paragraphs: rawParagraphs = [],
      enabledCategories = [],
      customRules = [],
      includeStyleImprovement = false,
    } = body;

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
        { error: 'لم تُرسل فقرات نصية صالحة للتدقيق.' },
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

    const effectiveCategories = new Set<EditCategory>(
      enabledCategories.filter((c) => VALID_CATEGORIES.has(c))
    );
    if (includeStyleImprovement) {
      effectiveCategories.add('style');
    } else {
      effectiveCategories.delete('style');
    }

    const categoryDescriptions: Record<EditCategory, string> = {
      quran: `- الآيات القرآنية (quran) — دليل العمل ص٤:
  * تدقيق نص الآيات بدقة عالية وتصحيح أي خطأ إملائي أو سقط فيها.
  * وضع الآيات داخل الأقواس القرآنية المزهرة ﴿ ﴾.
  * إذا كانت الآيات أكثر من آية يوضع بين كل آية وآية الرمز (*).
  * ذكر اسم السورة ورقم الآية في حقل reference.`,
      hadith: `- الروايات والأحاديث الشريفة وصيغ الصلاة والسلام (hadith) — دليل العمل ص٤، ٧، ٨، ٩:
  * صيغ الصلاة والسلام الإلزامية (ص٧):
    - «صلى الله عليه وآله وسلم» تُكتب دائماً هكذا: (ص)
    - «عليه السلام» للمفرد المذكّر تُكتب دائماً هكذا: (ع) — يُعدّ كتابة «عليه السلام» أو «(عليه السلام)» خطأً يجب تصحيحه إلى (ع).
    - «عليها السلام» تُكتب: (عليها السلام)
    - «عليهما السلام» تُكتب: (عليهما السلام)
    - «عليهم السلام» تُكتب: (عليهم السلام) — يُعدّ كتابة «الأئمة (ع)» خطأً يجب تصحيحه إلى «الأئمة (عليهم السلام)».
  * التمييز الصارم بين كلام المعصوم وكلام الراوي (ص٨ و٩):
    - كلام المعصوم (النبي أو الإمام): يجب أن يكون مع التشكيل (الحركات الإعرابية) ويوضع بين الأقواس المخصّصة « ».
    - كلام الراوي (مثل: عن المفضل قال، قلت: جعلت فداك وما علية إخواني؟): يجب أن يكون بدون تشكيل وبدون أقواس « ». إذا ورد كلام الراوي مشكولاً أو بين « » فهذا خطأ يجب تصحيحه بإزالة الحركات وإزالة « ».`,
      footnote: `- الهوامش والمصادر (footnote) — دليل العمل ص٥، ٦، ١٠، ١٣:
  * جميع الهوامش يجب أن تنتهي بنقطة (.).
  * هامش الآيات القرآنية: «سورة الإسراء، الآية ٤٥.» ولأكثر من آية: «سورة الإسراء، الآيات ٤٥-٤٨.»
  * هامش المصادر الأخرى: «اسم الكتاب، ج٥٤، ص٢٣٦.» أو بدون جزء «اسم الكتاب، ص٣٤٦.»
  * هامش نهج البلاغة: «نهج البلاغة، الخطبة رقم ٣٢.» أو «الرسالة رقم ٣٢.» أو «الحكمة رقم ٣٢.»
  * الكتب المتكرّر اسمها (مثل الأمالي، الغيبة، النوادر) يجب ذكر اسم المؤلف (مثل: الأمالي للصدوق، ص٤٥.).
  * الكتب ذات الجزء الواحد (مثل الأمالي للصدوق) يجب حذف «ج١» المضاف من برامج نور.
  * إذا أحال الهامش إلى مصدر متأخر مثل «ميزان الحكمة» أو «الوافي» فنبّه في reason إلى إرجاع الرواية قدر المستطاع للمصدر الأقدم (كالكافي أو وسائل الشيعة أو البحار) إلا إن تعمّد المؤلف المصدر.`,
      grammar: `- النحو والصرف والإعراب (grammar) — أولوية علمية عالية:
  * فحص بنية الجملة الاسمية والفعلية بدقة: تمييز المبتدأ والخبر، والفاعل ونائب الفاعل، والمفعول به، واسم وخبر النواسخ («كان» وأخواتها، و«إنّ» وأخواتها)، والحال والتمييز والمضاف إليه.
  * تصحيح علامات الإعراب الظاهرة في الكتابة (الرفع والنصب والجر): مثل جمع المذكر السالم (المؤمنون / المؤمنين)، والمثنى (الكتابان / الكتابين)، والأسماء الخمسة (أبو / أبا / أبي)، وتنوين النصب، والممنوع من الصرف، ونصب وجزم الأفعال المضارعة (حذف النون أو حرف العلّة).
  * فحص صيغ الأفعال العربية ومطابقتها للسياق: التحقق من اختيار الصيغة الفعلية الصحيحة (ماضٍ / مضارع / أمر)، ومطابقة الفعل للفاعل تذكيراً وتأنيثاً وإفراداً وتثنية وجمعاً، وصحة التعدّي واللزوم وحروف الجر الملازمة للأفعال، والمبني للمعلوم مقابل المبني للمجهول.
  * في حقل reason اذكر القاعدة النحوية أو الصرفية بوضوح (مثال: «خبر المبتدأ مرفوع بالواو لأنه جمع مذكر سالم»، أو «فعل مضارع مجزوم بـ لم وعلامة جزمه حذف حرف العلة»).`,
      spelling: `- الإملاء والهمزات (spelling): تصحيح همزات القطع والوصل والهمزات المتوسطة والمتطرفة، والتاء المربوطة والهاء، والألف المقصورة والياء (مثل علي ← على).`,
      punctuation: `- علامات الترقيم (punctuation): ضبط الفواصل العربية (،) والمنقوطة (؛) والنقطتين (:) وعلامة الاستفهام (؟) وإزالة المسافات الزائدة.`,
      phrase: `- تصحيح العبارات والتراكيب (phrase): تصحيح التراكيب الشائعة الخاطئة دون تغيير المعنى العلمي للمؤلف (مثل: «الغير موثق» ← «غير الموثّق»).`,
      style: `- تحسين الصياغة والأسلوب للفقرات (style — اقتراح اختياري للمحرّر):
  * للفقرات النثرية في المتن الرئيسي فقط (وليس الهوامش أو العناوين القصيرة): إن وجدت ركاكة أو حشواً أو ضعفاً في الربط، اقترح صياغة عربية فصيحة وأكثر سلاسة عبر عنصر واحد بتصنيف "style" يكون فيه original هو الجملة أو الفقرة المراد تحسينها وsuggested هو الصياغة المقترحة.
  * ممنوع منعاً باتاً تعديل أو إعادة صياغة أي آية قرآنية بين ﴿ ﴾ أو أي حديث/كلام معصوم بين « ».`,
      custom: `- القواعد المخصّصة (custom): الالتزام الصارم بالقواعد المخصّصة المرفقة من المحرّر.`,
    };

    const activeInstructions = Array.from(effectiveCategories)
      .map((c) => categoryDescriptions[c])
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

    const systemInstruction = `أنت محقّق ومُدقّق لغوي ونحوي عربي خبير تلتزم حرفياً بدليل «إرشادات وقواعد العمل» المعتمد وبقواعد النحو والصرف العربي الفصيح.
مهمتك تدقيق الفقرات والحواشي العربية التالية بدقة وأمانة علمية عالية.

نطاق التدقيق المفعّل:
${activeInstructions}
${customRulesText}

قواعد صارمة للإخراج:
1. أعد النتيجة بصيغة JSON مطابقة تماماً للمخطط المحدّد.
2. لا تُضف تعديلاً إذا كانت الفقرة سليمة تماماً؛ أعد correctedText مطابقاً للنص الأصلي ومصفوفة edits فارغة.
3. في كل عنصر ضمن edits، يجب أن يكون الحقل original عبارة دقيقة موجودة حرفياً داخل النص المُدخل للفقرة، ويكون suggested هو البديل الصحيح لها بالضبط.
4. تأكد أن correctedText يعكس تطبيق التعديلات اللغوية/النحوية المذكورة في edits (باستثناء اقتراحات تصنيف "style" الاختيارية التي تبقى مقترحة للمحرّر دون فرضها على النص تلقائياً).
5. لا تُحوّل (ص) أو (ع) إلى صيغتها الطويلة أبداً؛ فدليل العمل ص٧ يُلزم بكتابتها (ص) و (ع) للمفرد، و (عليها السلام) و (عليهما السلام) و (عليهم السلام) لغير المفرد المذكّر.
6. استخدم قيماً من التصنيفات المسموحة فقط: quran, hadith, footnote, grammar, spelling, punctuation, phrase, style, custom.`;

    const sanitizedResults = await proofreadBatch(
      paragraphs,
      systemInstruction,
      reasoningDepth,
      preferredProvider,
      enableProviderFallback
    );
    return NextResponse.json(
      { results: sanitizedResults },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'حدث خطأ غير متوقع أثناء التدقيق الذكي.';

    const isAuthError =
      message.includes('API_KEY_INVALID') ||
      message.includes('PERMISSION_DENIED') ||
      message.includes('GEMINI_API_KEY') ||
      message.includes('HTTP 401') ||
      message.includes('HTTP 403');
    const isQuotaError =
      message.includes('RESOURCE_EXHAUSTED') || message.includes('429');
    const isKnownArabicError = /^[\u0600-\u06FF\s،.()«»:؛\-–—0-9A-Za-z._/]+$/.test(
      message
    ) && /[\u0600-\u06FF]/.test(message);

    const status = isAuthError ? 403 : isQuotaError ? 429 : 500;
    const arabicError = isAuthError
      ? 'تعذّر التحقق من مفتاح الذكاء الاصطناعي في الخادم. راجع إعدادات الخادم أو ملف .env.'
      : isQuotaError
        ? 'تم تجاوز حد الطلبات المؤقت لخدمة الذكاء الاصطناعي. يرجى الانتظار بضع ثوانٍ ثم إعادة المحاولة.'
        : isKnownArabicError
          ? `تعذّر إتمام التدقيق الذكي: ${message}`
          : 'تعذّر إتمام التدقيق الذكي بسبب خطأ مؤقت في الخادم. راجع إعدادات الاتصال أو أعد المحاولة.';

    return NextResponse.json(
      { error: arabicError },
      { status, headers: NO_STORE_HEADERS }
    );
  }
}
