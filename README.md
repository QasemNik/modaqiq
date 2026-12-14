# مدقّق — Modaqiq

<p align="center">
  <strong>استوديو تحرير وتدقيق عربي متخصّص لمستندات Microsoft Word (<code>.docx</code>) العلمية والتراثية</strong><br/>
  <strong>Arabic Scholarly &amp; Heritage Word (<code>.docx</code>) Proofreading &amp; Editorial Studio</strong>
</p>

<p align="center">
  <a href="#العربية">العربية</a> · <a href="#english">English</a>
</p>

---

<div dir="rtl">

## العربية

**«مدقّق» (Modaqiq)** هو تطبيق ويب مبني بـ **Next.js 15** و **TypeScript** لتدقيق وتحرير الكتب والمقالات العربية بصيغة `.docx` وفق دليل **«إرشادات وقواعد العمل»** (١٣ صفحة)، مع الحفاظ الكامل على تنسيق ملف Word الأصلي واستايلاته وحواشيه السفلية.

### أبرز المزايا

- **محرّك قواعد قطعية محلي ١٠٠٪ (أوفلاين)**: يعمل داخل المتصفح فوراً دون الحاجة للإنترنت لتنظيف المسافات الزائدة، وضبط الفواصل وعلامات الترقيم العربية، وتوحيد صيغ الصلاة والسلام المعتمدة `(ص)` و `(ع)` و `(عليها/عليهما/عليهم السلام)`، وأقواس الآيات `﴿ ﴾` وأقواس كلام المعصوم `« »`، وضوابط الهوامش (النقطة الختامية، حذف `ج١` المضاف من برامج نور للكتب ذات المجلد الواحد)، مع إمكانية إضافة واستيراد وتصدير قواعد مخصّصة (`JSON`).
- **تدقيق نحوي وصرفي عميق وتحسين الصياغة بالذكاء الاصطناعي (اختياري)**:
  - فحص المبتدأ والخبر، الإعراب (الرفع والنصب والجر)، تطابق صيغ الأفعال العربية مع الفاعل والسياق، والتمييز بين كلام المعصوم المشكول وكلام الراوي غير المشكول.
  - وضعان لتحسين صياغة الفقرات النثرية (تفعيل اختياري على كامل المستند + زر مستقل لكل فقرة) مع حماية صارمة للآيات القرآنية `﴿ ﴾` والأحاديث `« »`.
- **دعم مزدوج لمزوّدي الذكاء الاصطناعي مع خصوصية افتراضية (Fallback اختياري)**:
  - يعمل مع **Google Gemini** (`@google/genai`) ومع أي خادم متوافق مع **OpenAI-Compatible** مثل **GapGPT** أو **Ollama** المحلي (أوفلاين بالكامل).
  - إمكانية حفظ مفتاحَي الخدمتين معاً على الخادم، والتبديل بينهما بنقرة واحدة من تبويب **«إعدادات المحرّك»**، واختبار اتصال كل مزوّد على حدة. التبديل الاحتياطي التلقائي (**Fallback**) **موقوف افتراضياً** لحماية الخصوصية ومنع إرسال النص دون قصد إلى خدمة سحابية ثانية، مع تنبيه واضح عند تفعيله.
- **حفظ الاستايلات الأصلية وتصدير Word احترافي محافظ**:
  - قراءة وتعديل بنية OpenXML الداخلية مباشرةً (`document.xml` و `footnotes.xml`) مع رفض صريح لأي حواشٍ تالفة أو متجاوزة للحد بدلاً من تجاهلها صامتاً.
  - **حماية محافظة للبنى المعقّدة في Word**: لا يدعم محرّك DOCX جميع تراكيب Word المعقّدة (مثل الروابط التشعبية، الحقول، الصور/الكائنات، التعليقات، المعادلات، التغييرات المتعقّبة المسبقة، أو التنسيقات المتعددة داخل الفقرة المعدّلة نفسها)؛ وعند اكتشاف احتمال إتلاف بنية فقرة معدّلة يُوقَف تصدير `.docx` بتحذير صريح بدلاً من إنتاج ملف تالف.
  - تصدير بنظام **تعقّب التغييرات (`Track Changes`)** أو نسخة نهائية نظيفة، مع خيار توحيد خط **`Lotus Linotype` بحجم ١٤**، والإدراج التلقائي لـ **«جدول المصادر»** في نهاية ملف Word، إضافة إلى تقرير تدقيق قابل للطباعة.
- **مقارنة دقيقة على مستوى الكلمة (`Diff`)**: عرض متجاور ومدمج للفروق بين النص الخام والنص المُصحّح مع قبول أو رفض كل تعديل فردياً أو جماعياً.

### التشغيل المحلي السريع

#### المتطلبات
- **Node.js 20+** (أو **Bun 1.2+**)

#### خطوات التثبيت والتشغيل

```bash
git clone https://github.com/QasemNik/mudaqiq.git
cd mudaqiq
npm install
cp .env.example .env.local
npm run dev
```

افتح المتصفح على العنوان: `http://localhost:3000`

### إعداد ملف البيئة (`.env.local`)

تُحفظ جميع مفاتيح API على الخادم فقط ولا تُرسل إلى المتصفح أبداً. يمكنك تفعيل مزوّد واحد أو كلا المزوّدين معاً:

```env
# 1) خادم متوافق مع OpenAI (مثل GapGPT أو Ollama محلي)
AI_PROVIDER="openai_compatible"
AI_BASE_URL="https://api.gapgpt.ir/v1"
AI_MODEL="gpt-4o"
AI_API_KEY="YOUR_API_KEY"

# 2) Google Gemini المباشر (يمكن ضبطه معاً للتبديل أو الاحتياط التلقائي)
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
GEMINI_MODEL="gemini-2.5-flash"
```

لتشغيل ذكاء اصطناعي محلي **أوفلاين ١٠٠٪ عبر Ollama**:

```env
AI_PROVIDER="openai_compatible"
AI_BASE_URL="http://localhost:11434/v1"
AI_MODEL="qwen2.5:14b"
AI_API_KEY=""
```

### الأوامر المتاحة

- `npm run dev` — تشغيل خادم التطوير على المنفذ `3000`
- `npm run lint` — فحص جودة الكود بـ ESLint
- `npm run build` — بناء نسخة الإنتاج والتحقق من أنواع TypeScript
- `npm run start` — تشغيل نسخة الإنتاج

### الأمان وجودة الكود

- لا توجد أي حقول لمفاتيح API في واجهة المتصفح؛ جميع الاتصالات الخارجية تمر عبر مسارات الخادم (`/api/*`).
- حماية مدمجة ضد ملفات `.docx` المتضخمة (`25 MB` كحد أقصى و `15M` حرف للـ XML المفكوك)، وحماية ضد تعابير RegExp الخطرة (ReDoS) في القواعد المخصّصة والملفات المستوردة، وحظر عناوين Metadata السحابية في `AI_BASE_URL`.
- هدرز أمنية (`Cache-Control: no-store` و `X-Content-Type-Options: nosniff`) على جميع استجابات API.

</div>

---

## English

**Modaqiq (مدقّق)** is a modular **Next.js 15 + TypeScript** editorial and proofreading studio tailored for Arabic scholarly and heritage Microsoft Word (`.docx`) books. It enforces the 13-page Arabic editorial stylebook (**إرشادات وقواعد العمل**) while preserving native OpenXML formatting, styles, and footnotes.

### Key Capabilities

- **100% Offline Deterministic Rule Engine**: Pre-compiles active editorial rules once per pass and runs instantaneously in the browser — normalizing spacing, Arabic punctuation, Salawat/Salam abbreviations (`(ص)`, `(ع)`, `(عليها/عليهما/عليهم السلام)`), Quranic parentheses (`﴿ ﴾`), Ma'soom guillemets (`« »`), and footnote conventions (trailing periods, stripping Noor single-volume `ج١` tags), plus full custom-rule creation and JSON team import/export.
- **Optional Server-Side AI Linguistic Engine**:
  - Deep Arabic Nahw, Sarf, and I'rab analysis (subject/predicate, case endings, verb conjugation agreement, Ma'soom vs. narrator speech separation).
  - Dual-mode prose improvement (optional document-wide pass + on-demand per-paragraph button) with strict immutability protection for Quranic verses (`﴿ ﴾`) and Hadith (`« »`).
- **Dual AI Providers & Opt-In Privacy-First Fallback**:
  - Supports both **Google Gemini** (`@google/genai`, compatible with Gemini 2.5/3/4) and any **OpenAI-Compatible** server (**GapGPT**, OpenRouter, or 100% offline **Ollama**).
  - Keep both providers configured on the server simultaneously, switch with one click in **Engine Settings**, and test each endpoint independently. Automatic provider fallback is **disabled by default** to prevent unintended cloud transmission (e.g., when using local Ollama), with an explicit UI privacy warning before opting in.
- **Conservative OpenXML `.docx` Export**:
  - Reads and updates `word/document.xml` and `word/footnotes.xml` directly, failing explicitly if `footnotes.xml` is oversized or malformed rather than silently skipping footnotes.
  - **Known Limitation & Conservative Guard**: The DOCX engine does not support every complex Word construct (such as hyperlinks, Word fields, drawings/textboxes, math equations, comments, pre-existing Track Changes, mid-paragraph footnote anchors, or mixed inline run styles inside modified paragraphs). Rather than silently stripping or corrupting formatting, export conservatively blocks risky rewrites with a clear error message.
  - Exports either native Word **Track Changes** (`<w:ins>` / `<w:del>`) or a clean finalized `.docx`, with optional **Lotus Linotype 14pt** enforcement, automatic **Sources Table (`جدول المصادر`)** appendix generation, and printable HTML audit reports.
- **Word-Level Diff Inspector**: Side-by-side and inline comparison with memoized paragraph rendering for smooth performance on large manuscripts.

### Quick Start

#### Prerequisites
- **Node.js 20+** (or **Bun 1.2+**)

#### Installation & Local Development

```bash
git clone https://github.com/QasemNik/mudaqiq.git
cd mudaqiq
npm install
cp .env.example .env.local
npm run dev
```

Open `http://localhost:3000` in your browser.

### Environment Configuration (`.env.local`)

All API keys remain strictly server-side and are never exposed to the browser. Configure either or both providers:

```env
# 1) OpenAI-Compatible Server (GapGPT, Ollama, vLLM, OpenRouter, etc.)
AI_PROVIDER="openai_compatible"
AI_BASE_URL="https://api.gapgpt.ir/v1"
AI_MODEL="gpt-4o"
AI_API_KEY="YOUR_API_KEY"

# 2) Direct Google Gemini API (optional alongside OpenAI-Compatible for switching & fallback)
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
GEMINI_MODEL="gemini-2.5-flash"
```

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Next.js development server on port `3000` |
| `npm run lint` | Run ESLint v9 flat config validation |
| `npm run build` | Type-check and compile optimized production build |
| `npm run start` | Start production server |

### Architecture Overview

- `app/` — Next.js App Router pages and server-side API routes (`/api/proofread`, `/api/ai-config`).
- `components/` — Modular RTL React components (`workbench/*`, `rules/*`, `DiffComparisonView`, `EngineSettingsView`).
- `lib/` — Pure TypeScript engines for OpenXML `.docx` parsing/export, pre-compiled deterministic rules, stylebook compliance auditing, and multi-provider server-side AI routing.
- `.agent` & `AGENTS.md` — Engineering handbook, stylebook invariants, security rules, and strict dependency hygiene policy for AI coding assistants and contributors.

### Security Highlights

- **Server-Only Secrets**: Zero browser inputs for API keys or arbitrary endpoints; all provider calls run through server API routes with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- **Upload & Parser Protections**: 25 MB `.docx` size limit enforced prior to buffering, 15M-character XML expansion cap, ReDoS pattern validation (`<= 240` chars, flag allowlist, nested quantifier blocking), and strict JSON rule import sanitization (`<= 2 MB`).
- **Endpoint Safety**: Cloud metadata hosts (`169.254.169.254`, `metadata.google.internal`, `metadata.goog`, `100.100.100.200`) and non-HTTP(S) schemes are blocked on `AI_BASE_URL` while preserving `localhost`/`127.0.0.1` for local Ollama setups.
