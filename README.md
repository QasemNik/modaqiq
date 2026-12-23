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

- **محرّك قواعد قطعية محلي ١٠٠٪ (أوفلاين)**: يعمل داخل المتصفح عبر Web Worker لتنظيف المسافات الزائدة، وضبط الفواصل وعلامات الترقيم العربية، وتوحيد صيغ الصلاة والسلام المعتمدة `(ص)` و `(ع)` و `(عليها/عليهما/عليهم السلام)`، وأقواس الآيات `﴿ ﴾` وأقواس كلام المعصوم `« »`، وضوابط الهوامش (النقطة الختامية، حذف `ج١` المضاف من برامج نور للكتب ذات المجلد الواحد)، مع حماية داخلية للآيات والأحاديث أثناء تطبيق القواعد، وإمكانية إضافة واستيراد وتصدير قواعد مخصّصة (`JSON`).
- **توثيق الآيات القرآنية محلياً (Tanzil)**: فحص وتوثيق الآيات القرآنية داخل المستند مقارنةً بنص تنزيل المحلي عبر `/api/quran-verify` دون الاعتماد على هلوسة نماذج الذكاء الاصطناعي، مع بناء عزو السورة والآية تلقائياً.
- **استوديو استخراج النصوص (OCR) متعدّد المحرّكات**:
  - فحص محلي لملفات PDF داخل المتصفح (`pdfjs-dist` مع عامل معالجة معزول `Blob Worker`) للتمييز بين النص الرقمي والصفحات المصوّرة، وتصيير الصفحات بدقة 150/200/300 DPI.
  - دعم الاستخراج الحرفي المضاد للهلوسة عبر **Google Gemini** و **Mistral OCR** ونماذج **Ollama** المحلية (`Nuqta 0.8B`، `Qari-OCR`، `Gemma 4`) وخدمة **Python FastAPI** المحلية (`Surya OCR` / `PaddleOCR`)، مع مقارنة جنباً إلى جنب بين محرّكين.
- **مكتبة البحث في الأحاديث والتشكيل**:
  - بحث محلي سريع في قواعد الأحاديث المستوردة (IndexedDB) مع نسخ المتن مع الهامش المعتمد، ورابط خارجي آمن يفتحه المستخدم يدوياً للبحث في **مكتبة مدرسة الفقاهة** (`ar.lib.eshia.ir`).
  - أداة تشكيل عربية (`/api/tashkeel`) لدعم ضبط كلام المعصوم بالعلامات.
- **تدقيق نحوي وصرفي عميق وتحسين الصياغة بالذكاء الاصطناعي (اختياري)**:
  - فحص المبتدأ والخبر، الإعراب (الرفع والنصب والجر)، تطابق صيغ الأفعال العربية مع الفاعل والسياق، والتمييز بين كلام المعصوم المشكول وكلام الراوي غير المشكول.
  - معالجة متوازية محدودَة (Concurrency Pool) لتسريع فحص الدُّفعات السحابية مع الحفاظ على الترتيب الحتمي للنتائج، وتشغيل تسلسلي للخادم المحلي **Ollama**.
  - التبديل الاحتياطي التلقائي (**Fallback**) **موقوف افتراضياً** لحماية الخصوصية ومنع إرسال النص دون قصد إلى خدمة سحابية ثانية، مع تنبيه واضح عند تفعيله.
- **حفظ الاستايلات الأصلية وتصدير Word احترافي محافظ**:
  - قراءة وتعديل بنية OpenXML الداخلية مباشرةً (`document.xml` و `footnotes.xml` و `endnotes.xml`) مع تجنّب تكرار فقرات `mc:Fallback` داخل مربعات النص، وحساب عرض **«جدول المصادر»** ديناميكياً من أبعاد الصفحة وهوامشها.
  - **حماية محافظة للبنى المعقّدة في Word**: لا يدعم محرّك DOCX جميع تراكيب Word المعقّدة (مثل الروابط التشعبية، الحقول، الصور/الكائنات، مربعات النص `w:txbxContent`، التعليقات، المعادلات، أو التغييرات المتعقّبة المسبقة)؛ وعند اكتشاف احتمال إتلاف بنية فقرة معدّلة يُوقَف تعديلها بتحذير صريح بدلاً من إنتاج ملف تالف.
  - تصدير بنظام **تعقّب التغييرات (`Track Changes`)** أو نسخة نهائية نظيفة، مع خيار توحيد خط **`Lotus Linotype` بحجم ١٤**، والإدراج التلقائي لـ **«جدول المصادر»** في نهاية ملف Word، إضافة إلى تقرير تدقيق قابل للطباعة.
- **نسخة محمولة بدون تثبيت (Portable Bundle)**: إمكانية تجميع حزمة مستقلّة لويندوز (`npm run portable:win`) أو لينكس (`npm run portable:build`) عبر `scripts/build-portable.mjs` دون الحاجة لتثبيت Node.js مسبقاً على جهاز المستخدم.

### التشغيل المحلي السريع

#### المتطلبات
- **Node.js 20+** (أو **Bun 1.2+**)

#### خطوات التثبيت والتشغيل

```bash
git clone https://github.com/QasemNik/modaqiq.git
cd modaqiq
npm install
cp .env.example .env.local
npm run dev
```

افتح المتصفح على العنوان: `http://localhost:3000`

### إعداد ملف البيئة (`.env.local`)

تُحفظ جميع مفاتيح API على الخادم فقط ولا تُرسل إلى المتصفح أبداً.

```env
# 1) Google Gemini المباشر (السحابي)
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
GEMINI_MODEL="gemini-2.5-flash"

# 2) خادم Ollama المحلي (Qwen-Ar-GEC لتدقيق العربية محلياً دون إرسال سحابي)
OLLAMA_BASE_URL="http://localhost:11434"
OLLAMA_GEC_MODEL="qwen2.5"

# 3) محرّكات OCR الاختيارية (Mistral / Ollama / Python FastAPI)
MISTRAL_API_KEY=""
MISTRAL_OCR_MODEL="mistral-ocr-latest"
PYTHON_OCR_URL=""
PYTHON_OCR_API_KEY=""

# 4) رمز حماية اختياري لنشر الخادم على الإنترنت (اتركه فارغاً للتشغيل المحلي)
MODAQIQ_API_TOKEN=""
```

عند ضبط `MODAQIQ_API_TOKEN` تُحمى جميع مسارات `/api/*` (باستثناء `/api/health`) وتتطلّب إرسال ترويسة `Authorization: Bearer <TOKEN>` أو `x-api-key`.

### الأوامر المتاحة

- `npm run dev` — تشغيل خادم التطوير على المنفذ `3000`
- `npm test` — تشغيل الاختبارات الآلية (`node:test` + `tsx`)
- `npm run lint` — فحص جودة الكود بـ ESLint
- `npm run build` — بناء نسخة الإنتاج والتحقق من أنواع TypeScript
- `npm run start` — تشغيل نسخة الإنتاج
- `npm run portable:win` — بناء حزمة Portable Bundle لنظام Windows (x64)
- `npm run portable:build` — بناء حزمة Portable Bundle للنظام الحالي

### الأمان وجودة الكود

- لا توجد أي حقول لمفاتيح API في واجهة المتصفح؛ جميع الاتصالات الخارجية تمر عبر مسارات الخادم (`/api/*`).
- حماية مدمجة ضد ملفات `.docx` المتضخمة (`25 MB` كحد أقصى و `15M` حرف للـ XML المفكوك)، والتحقق من البصمة الثنائية (Magic Bytes) لملفات OCR (`<= 15 MB`)، وحماية ضد تعابير RegExp الخطرة (ReDoS)، وحظر عناوين Metadata السحابية في روابط الخوادم المخصّصة مع السماح بـ `localhost`/`127.0.0.1`.
- ترويسات أمنية (`Cache-Control: no-store`، `X-Content-Type-Options: nosniff`، `Referrer-Policy`، `Permissions-Policy`، و `Content-Security-Policy` متوافقة مع العرض داخل الإطارات).
- **تخزين محلي بالكامل بدون قاعدة بيانات سحابية**: لا يتطلب التطبيق Firebase أو أي قاعدة بيانات خارجية؛ تُحفظ القواعد، الجلسات، المستندات الأخيرة، ومكتبة الأحاديث داخل المتصفح (`localStorage` و `IndexedDB`).

</div>

---

## English

**Modaqiq (مدقّق)** is a modular **Next.js 15 + TypeScript** editorial and proofreading studio tailored for Arabic scholarly and heritage Microsoft Word (`.docx`) books. It enforces the 13-page Arabic editorial stylebook (**إرشادات وقواعد العمل**) while preserving native OpenXML formatting, styles, and footnotes.

### Key Capabilities

- **100% Offline Deterministic Rule Engine**: Pre-compiles active editorial rules and runs in a browser Web Worker — normalizing spacing, Arabic punctuation, Salawat/Salam abbreviations (`(ص)`, `(ع)`, `(عليها/عليهما/عليهم السلام)`), Quranic parentheses (`﴿ ﴾`), Ma'soom guillemets (`« »`), and footnote conventions (trailing periods, stripping Noor single-volume `ج١` tags), while masking protected Quranic and Hadith spans.
- **Local Tanzil Quran Verification**: Verifies Quranic verses offline against the local Tanzil dataset via `/api/quran-verify` rather than relying on generative LLMs, constructing exact Surah and Ayah citations.
- **Multi-Engine Arabic OCR Studio**:
  - Browser-local PDF inspection (`pdfjs-dist` with an isolated same-origin `Blob` Web Worker) distinguishing digital text from scanned pages and rendering at 150/200/300 DPI.
  - Verbatim anti-hallucination extraction via **Google Gemini**, **Mistral OCR**, local **Ollama** models (`Nuqta 0.8B`, `Qari-OCR`, `Gemma 4`), and the local **Python FastAPI** microservice (`Surya OCR` / `PaddleOCR`), with side-by-side 2-engine benchmarking.
- **Hadith Search & Tashkeel Tools**:
  - Local IndexedDB inverted-index search over user-imported Hadith collections with one-click citation copy and a user-initiated external search link to **Eshia Library** (`ar.lib.eshia.ir`).
  - Dedicated diacritization endpoint (`/api/tashkeel`) for vocalizing Ma'soom quotations.
- **Optional Server-Side AI Linguistic Engine**:
  - Deep Arabic Nahw, Sarf, and I'rab analysis and dual-mode prose improvement with strict immutability protection for Quranic verses (`﴿ ﴾`) and Hadith (`« »`).
  - Bounded concurrency pool for cloud providers (serial `1` for local **Ollama**), preserving deterministic chunk merge order and opt-in privacy-first fallback (**disabled by default**).
- **Conservative OpenXML `.docx` Export**:
  - Edits `word/document.xml`, `word/footnotes.xml`, and `word/endnotes.xml` directly, skips duplicated `mc:Fallback` text inside AlternateContent text boxes during parsing, and computes **Sources Table (`جدول المصادر`)** width dynamically from actual `<w:pgSz>` / `<w:pgMar>` section geometry.
  - Conservatively protects complex Word constructs (hyperlinks, fields, drawings, `w:txbxContent` text boxes, math, comments, pre-existing revisions) from corruption.
  - Exports native Word **Track Changes** (`<w:ins>` / `<w:del>`) or clean `.docx`, with optional **Lotus Linotype 14pt** enforcement and printable HTML audit reports.
- **Zero-Dependency Portable Bundle**: Build standalone Windows (`npm run portable:win`) or local-platform (`npm run portable:build`) bundles via `scripts/build-portable.mjs`.

### Quick Start

#### Prerequisites
- **Node.js 20+** (or **Bun 1.2+**)

#### Installation & Local Development

```bash
git clone https://github.com/QasemNik/modaqiq.git
cd modaqiq
npm install
cp .env.example .env.local
npm run dev
```

Open `http://localhost:3000` in your browser.

### Environment Configuration (`.env.local`)

All API keys remain strictly server-side and are never exposed to the browser:

```env
# 1) Direct Google Gemini API (Cloud)
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
GEMINI_MODEL="gemini-2.5-flash"

# 2) Local Ollama Server (ollama_gec — offline Arabic proofreading)
OLLAMA_BASE_URL="http://localhost:11434"
OLLAMA_GEC_MODEL="qwen2.5"

# 3) Optional OCR Engines (Mistral / Ollama / Python FastAPI)
MISTRAL_API_KEY=""
MISTRAL_OCR_MODEL="mistral-ocr-latest"
PYTHON_OCR_URL=""
PYTHON_OCR_API_KEY=""

# 4) Optional shared-secret bearer token for public deployments (leave empty locally)
MODAQIQ_API_TOKEN=""
```

When `MODAQIQ_API_TOKEN` is set, all `/api/*` endpoints except `/api/health` require `Authorization: Bearer <TOKEN>` or `x-api-key`.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Next.js development server on port `3000` |
| `npm test` | Run automated test suites (`node:test` + `tsx`) |
| `npm run lint` | Run ESLint v9 flat config validation |
| `npm run build` | Type-check and compile optimized production build |
| `npm run start` | Start production server |
| `npm run portable:win` | Build standalone Windows x64 Portable Bundle |
| `npm run portable:build` | Build standalone Portable Bundle for current platform |

### Architecture Overview

- `app/` — Next.js App Router pages and API routes (`/api/health`, `/api/proofread`, `/api/ocr`, `/api/quran-verify`, `/api/tashkeel`, `/api/ai-config`).
- `components/` — Modular RTL React components (`workbench/*`, `rules/*`, `ocr/*`, `HadithSearchView`, `TashkeelView`, `DiffComparisonView`, `EngineSettingsView`).
- `hooks/` — State pipelines (`useProofreadingPipeline`, `useWorkspacePersistence`, `useQuranVerification`, etc.).
- `lib/` — Pure TypeScript engines for OpenXML `.docx` parsing/export, pre-compiled deterministic rules, Tanzil Quran verification, PDF.js client rendering, optional API bearer auth (`lib/api-auth.ts`), centralized Arabic error formatting (`lib/error-messages.ts`), and multi-provider server-side AI/OCR routing.
- `services/python-ocr/` — Optional offline FastAPI OCR microservice (`Surya OCR` / `PaddleOCR`).
- `scripts/` — Portable Bundle builder and launcher scripts (`build-portable.mjs`, `portable/*`).

### Security Highlights

- **Server-Only Secrets & Optional Auth**: Zero browser inputs for API keys; optional constant-time `MODAQIQ_API_TOKEN` guard on `/api/*` (except `/api/health`); `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` on API responses.
- **Upload & Parser Protections**: 25 MB `.docx` limit, 15M-character XML expansion cap, 15 MB OCR limit with binary magic-byte verification, ReDoS pattern validation, and JSON import sanitization (`<= 2 MB`).
- **Headers & Endpoint Safety**: Iframe-compatible `Content-Security-Policy` (supporting `blob:` workers and local Ollama), `Referrer-Policy`, `Permissions-Policy`, and cloud metadata host blocking while preserving `localhost`/`127.0.0.1`.
- **Local-Only Persistence (No Cloud DB)**: No Firebase or external database is required; custom rules, sessions, recent documents, and Hadith libraries live exclusively in browser storage (`localStorage` and `IndexedDB`).
