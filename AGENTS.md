# AGENTS.md — Repository Engineering & AI Guidelines (`QasemNik/mudaqiq`)

This repository implements **«مدقّق» (Modaqiq)** — an Arabic RTL scholarly Microsoft Word (`.docx`) editorial and proofreading studio built with **Next.js 15 (App Router)**, **React 19**, **TypeScript**, and **Tailwind CSS v4**.

> Full detailed architectural inventory also lives in `.agent`. Keep `.agent` and `AGENTS.md` strictly synchronized.

## 1. Mandatory Dependency & Security Policy
- **NEVER install or keep deprecated, unused, or vulnerable packages.**
- **Audit before committing**: Run `bun audit` (or `npm audit`) whenever dependencies change; prefer native TypeScript/React/CSS over adding third-party packages.
- **No Secrets in Code or Git**: All API credentials (`GEMINI_API_KEY`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `GEMINI_MODEL`, `AI_PROVIDER`) MUST stay server-side in `.env.local` (never committed, never prefixed with `NEXT_PUBLIC_`, never accepted via browser inputs).
- **Zero Unsafe Patterns**: Never use `eval()`, `new Function()`, `dangerouslySetInnerHTML`, `innerHTML`, or unvalidated `RegExp` construction. Keep all API routes returning `Cache-Control: no-store, max-age=0` and `X-Content-Type-Options: nosniff`.
- **Preserve Built-in Guards**:
  - DOCX upload limit (`MAX_DOCX_FILE_BYTES = 25 MB`) and OpenXML expansion cap (`MAX_XML_STRING_LENGTH = 15_000_000`).
  - ReDoS regex validation (`validateRulePattern`) and JSON rule import sanitization (`sanitizeImportedRules`, `<= 2 MB`).
  - Cloud metadata host blocking on `AI_BASE_URL` while keeping `localhost`/`127.0.0.1` permitted for offline Ollama.

## 2. AI Engine & Dual-Provider Contract
- **Stage 1 (Offline)**: Deterministic Arabic stylebook rules run 100% locally in the browser using pre-compiled regular expressions (`compileEditorialRules` in `lib/rule-engine.ts`).
- **Stage 2 (Server-Side AI)**: `lib/ai-provider.ts` routes structured JSON requests to either:
  - **OpenAI-Compatible** (`AI_BASE_URL` + `AI_MODEL` + `AI_API_KEY`, e.g. GapGPT or offline Ollama)
  - **Google Gemini Direct** (`@google/genai`, `GEMINI_API_KEY` + optional `GEMINI_MODEL`, auto-handling Gemini 2.5 `thinkingBudget` vs Gemini 3/4 `thinkingLevel`)
- Users select `'auto' | 'openai_compatible' | 'gemini'` from **Engine Settings** (strictly allowlisted on the server) with optional automatic fallback between configured providers.

## 3. Non-Negotiable Arabic Stylebook Rules («إرشادات وقواعد العمل»)
- UI is strictly Arabic RTL (`lang="ar"`, `dir="rtl"`).
- Salawat/Salam: `(ص)`, `(ع)` for singular masculine, `(عليها السلام)`, `(عليهما السلام)`, `(عليهم السلام)` (`الأئمة (ع)` is an error).
- Quranic verses: enclosed in `﴿ ﴾` with `(*)` between multiple verses — strictly immutable during AI prose suggestions.
- Ma'soom speech: vocalized + `« »` (strictly immutable during AI prose suggestions). Narrator speech: unvocalized without `« »`.
- Footnotes: must end with `.`; single-volume books strip Noor's `ج١`; repeated book titles require author attribution.
- Export: preserve original OpenXML styles, support Word Track Changes (`<w:ins>`/`<w:del>`), optional `Lotus Linotype` 14pt enforcement, and mandatory Page-12 `جدول المصادر` appendix.

## 4. Clean Code, Modularity & Performance Rules
- Keep components single-responsibility and modular (`components/workbench/*`, `components/rules/*`, pure logic in `lib/*`).
- Never leave dead files, unused imports, unused state, `console.log`, or `@ts-ignore` suppressions.
- Maintain `O(1)` `Map` lookups for paragraph edits and `React.memo` on heavy paragraph/diff cards so 500-page `.docx` manuscripts remain responsive.
- Icons must come strictly from `lucide-react`.

## 5. Required Verification Before Every Push
```bash
npm run lint
npm run build
bun audit
```
All lint checks and TypeScript production builds must pass with zero errors and zero warnings before pushing to `https://github.com/QasemNik/mudaqiq`.
