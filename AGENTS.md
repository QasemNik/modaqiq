# AGENTS.md — Repository Engineering & AI Guidelines (`QasemNik/modaqiq`)

This repository implements **«مدقّق» (Modaqiq)** — an Arabic RTL scholarly Microsoft Word (`.docx`) editorial and proofreading studio built with **Next.js 15 (App Router)**, **React 19**, **TypeScript**, and **Tailwind CSS v4**.

> Full detailed architectural inventory also lives in `.agent`. Keep `.agent` and `AGENTS.md` strictly synchronized.

## 1. Mandatory Dependency & Security Policy
- **NEVER install or keep deprecated, unused, or vulnerable packages.**
- **Audit before committing**: Run `bun audit` (or `npm audit`) whenever dependencies change; prefer native TypeScript/React/CSS over adding third-party packages.
- **No Secrets in Code or Git**: All API credentials (`GEMINI_API_KEY`, `GEMINI_MODEL`, `MISTRAL_API_KEY`, `MISTRAL_OCR_MODEL`, `OLLAMA_BASE_URL`, `OLLAMA_GEC_MODEL`, `OLLAMA_TASHKEEL_MODEL`, `OLLAMA_NUQTA_MODEL`, `OLLAMA_QARI_MODEL`, `OLLAMA_GEMMA4_MODEL`, `PYTHON_OCR_URL`, `PYTHON_OCR_API_KEY`, `MODAQIQ_API_TOKEN`) MUST stay server-side in `.env.local` (never committed, never prefixed with `NEXT_PUBLIC_`, never accepted via browser inputs).
- **Zero Unsafe Patterns**: Never use `eval()`, `new Function()`, `dangerouslySetInnerHTML`, `innerHTML`, or unvalidated `RegExp` construction. Keep all API routes returning `Cache-Control: no-store, max-age=0` and `X-Content-Type-Options: nosniff`.
- **Preserve Built-in Guards**:
  - DOCX upload limit (`MAX_DOCX_FILE_BYTES = 25 MB`), OpenXML expansion cap (`MAX_XML_STRING_LENGTH = 15_000_000`) with explicit errors (never silently skip `footnotes.xml`), and conservative complex-structure blocking before rewriting modified paragraphs during `.docx` export.
  - Strict `400 Bad Request` payload validation on `/api/proofread` (including explicit `skippedParagraphs` / `warnings` reporting instead of silent drops), `/api/ocr` (`<= 15 MB` + binary magic-byte verification for PDF/PNG/JPG/WebP), and `/api/ai-config`.
  - **Strict Local Privacy Mode (`strictPrivacyMode`)**: When enabled, both `/api/proofread` and `/api/ocr` return `403` on cloud Gemini requests, force `enableProviderFallback = false`, and constrain `'auto'` proofreading strictly to local `ollama_gec`.
  - ReDoS regex validation (`validateRulePattern`) and JSON rule import sanitization (`sanitizeImportedRules`, `<= 2 MB`).
  - Cloud metadata host blocking on `OLLAMA_BASE_URL` and `PYTHON_OCR_URL` while keeping `localhost`/`127.0.0.1` permitted for offline Ollama and local Python FastAPI OCR deployments.

## 2. AI Engine, Anti-Hallucination OCR & Dual-Provider Contract
- **Stage 1 (Offline)**: Deterministic Arabic stylebook rules run 100% locally in the browser using pre-compiled regular expressions (`compileEditorialRules` in `lib/rule-engine.ts`). Browser-local PDF inspection (digital text vs. scanned/garbled Arabic detection) and 150/200/300 DPI grayscale+contrast Canvas rendering run offline via `pdfjs-dist` + `/public/pdf.worker.min.mjs` (`lib/pdf-client.ts`).
- **Stage 2 (Server-Side AI Proofreading & Multi-Engine OCR)**: `lib/ai-provider.ts` routes structured JSON proofreading (`/api/proofread`) and verbatim anti-hallucination Arabic OCR (`GET`/`POST /api/ocr` using `lib/ocr-prompts.ts`, strictly isolated from editorial proofreading, with `components/ocr/OcrComparisonPanel.tsx` for 2-engine side-by-side benchmarking) to:
  - **Google Gemini Direct** (`@google/genai`, `GEMINI_API_KEY` + optional `GEMINI_MODEL`, auto-handling Gemini 2.5 `thinkingBudget` vs Gemini 3/4 `thinkingLevel`)
  - **Local Ollama Arabic GEC & Tashkeel** (`OLLAMA_BASE_URL` + `OLLAMA_GEC_MODEL` default `qwen2.5` + `OLLAMA_TASHKEEL_MODEL` default `qwen-ar-gec`)
  - **Mistral OCR** (`POST https://api.mistral.ai/v1/ocr`, `MISTRAL_API_KEY` + `MISTRAL_OCR_MODEL`)
  - **Ollama Local OCR Models** (`OLLAMA_BASE_URL` with live `/api/tags` discovery and explicit active/inactive state tracking for `Nuqta 0.8B`, `Qari-OCR 0.2.2.1`, and `Gemma 4`, automatically selecting compact anti-hallucination prompts for small specialized models)
  - **Offline Python FastAPI OCR Microservice** (`/services/python-ocr/` via `PYTHON_OCR_URL` + optional `PYTHON_OCR_API_KEY`, live `/health` probe, Arabic-diacritic-preserving preprocessing in `preprocess.py`, and lazy **Surya OCR** / **PaddleOCR** backends in `engines.py`)
- Users select `'auto' | 'gemini' | 'ollama_gec'` from **Engine Settings** and specific OCR engines in the OCR studio (strictly allowlisted on the server). Automatic fallback is **disabled by default (`false`)** for privacy with an explicit cloud-transmission warning in the UI, and `strictPrivacyMode` hard-blocks cloud calls with `403` across both `/api/proofread` and `/api/ocr`. Batch splitting/retries in `/api/proofread` run **only** on `ModelResponseFormatError`, never on network or quota (`429`) errors.

## 3. Non-Negotiable Arabic Stylebook Rules («إرشادات وقواعد العمل»)
- UI is strictly Arabic RTL (`lang="ar"`, `dir="rtl"`).
- Salawat/Salam: `(ص)`, `(ع)` for singular masculine, `(عليها السلام)`, `(عليهما السلام)`, `(عليهم السلام)` (`الأئمة (ع)` is an error).
- Quranic verses: enclosed in `﴿ ﴾` with `(*)` between multiple verses — strictly immutable during AI prose suggestions.
- Ma'soom speech: vocalized + `« »` (strictly immutable during AI prose suggestions). Narrator speech: unvocalized without `« »`.
- Footnotes: must end with `.`; single-volume books strip Noor's `ج١`; repeated book titles require author attribution.
- Export: conservatively block `.docx` rewrites on modified paragraphs with unsupported complex Word XML structures rather than risking formatting corruption; otherwise preserve original OpenXML styles, support Word Track Changes (`<w:ins>`/`<w:del>`), optional `Lotus Linotype` 14pt enforcement, and mandatory Page-12 `جدول المصادر` appendix.

## 4. Clean Code, Modularity & Performance Rules
- Keep components single-responsibility and modular (`components/workbench/*`, `components/rules/*`, pure logic in `lib/*`).
- Never leave dead files, unused imports, unused state, `console.log`, or `@ts-ignore` suppressions.
- Maintain `O(1)` `Map` lookups for paragraph edits and `React.memo` on heavy paragraph/diff cards so 500-page `.docx` manuscripts remain responsive.
- Icons must come strictly from `lucide-react`.

## 5. Required Verification Before Every Push
```bash
npm test
npm run lint
npm run build
bun audit
```
All automated tests, lint checks, and TypeScript production builds must pass with zero errors and zero warnings before pushing to `https://github.com/QasemNik/modaqiq`.
