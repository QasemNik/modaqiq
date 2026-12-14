import { OcrEngineId, OcrPromptProfile } from './types';

/**
 * Deterministic, anti-hallucination 7-rule system prompt for large multimodal VLMs
 * (Google Gemini free tier and local Ollama Gemma 4).
 * Used exclusively by /api/ocr (strictly isolated from editorial proofreading in /api/proofread).
 */
export const STRICT_ARABIC_OCR_SYSTEM_PROMPT = `You are a deterministic, high-precision Optical Character Recognition (OCR) engine specialized in Arabic script. Your sole task is to transcribe the exact text visible in the provided image verbatim into UTF-8 text.

STRICT RULES — VIOLATION IS FORBIDDEN:
1. VERBATIM FIDELITY: Transcribe every word, letter, number, and punctuation mark exactly as printed. Do NOT correct spelling mistakes, archaic grammar, typos, or unusual phrasing. Do NOT paraphrase, summarize, or modernize words.
Never complete cut-off or damaged Quranic verses, Hadith, or chains of narration (isnad) from memory.
2. PRESERVE ALL DIACRITICS (TASHKEEL): Accurately transcribe every visible diacritic mark (فَتْحَة ◌َ, ضَمَّة ◌ُ, كَسْرَة ◌ِ, سُكُون ◌ْ, شَدَّة ◌ّ, تَنْوِين ◌ً ◌ٌ ◌ٍ, مَدَّة آ, هَمْزَة ء أ إ ؤ ئ) attached to its exact base letter. Never omit visible diacritics and never invent diacritics that are not clearly printed in the image.
3. ARABIC CHARACTER INTEGRITY: Maintain standard Arabic Unicode characters (e.g., use ك and ي, never substitute Persian ک or ی unless explicitly printed as Persian). Preserve exact Alef forms (ا, أ, إ, آ, ى).
4. LAYOUT & STRUCTURE: Preserve natural right-to-left (RTL) reading order, paragraph breaks, headings (using Markdown #), and tables (using clean Markdown table syntax). Ignore page headers, footers, and decorative borders unless they contain core body text.
5. UNCLEAR TEXT: If a word or character is physically obscured, smudged, or illegible, output [غير واضح] instead of guessing from context.
6. ZERO CONVERSATIONAL OUTPUT: Output ONLY the extracted text. Do NOT include introductions, explanations, notes, or markdown code fences (\`\`\`) around the output.
7. FOOTNOTES: Separate bottom footnotes from the main body text using a horizontal rule (---) at the end of the page.`;

/**
 * Compact anti-hallucination prompt optimized for smaller specialized local Arabic OCR models
 * (Nuqta 0.8B and Qari-OCR 0.2.2.1 via Ollama) where concise instructions yield higher accuracy.
 */
export const COMPACT_ARABIC_OCR_SYSTEM_PROMPT = `Transcribe the exact Arabic text visible in this page verbatim into UTF-8.
Preserve only clearly printed diacritics (tashkeel), keep original spelling without corrections, never complete missing verses or hadith from memory, write [غير واضح] for illegible words, separate bottom footnotes with --- on its own line, and output only the extracted text.`;

export const OCR_USER_PROMPT =
  'Transcribe all visible Arabic text from this page verbatim following the system rules.';

export function sanitizeOcrPromptProfile(raw: unknown): OcrPromptProfile {
  if (raw === 'strict_vlm' || raw === 'compact_specialized' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

export function resolveEffectivePromptProfile(
  engineId: OcrEngineId,
  requested: OcrPromptProfile
): 'strict_vlm' | 'compact_specialized' {
  if (requested === 'strict_vlm' || requested === 'compact_specialized') {
    return requested;
  }
  if (engineId === 'ollama_nuqta' || engineId === 'ollama_qari') {
    return 'compact_specialized';
  }
  return 'strict_vlm';
}

export function getOcrSystemPrompt(
  engineId: OcrEngineId,
  requested: OcrPromptProfile
): { prompt: string; resolvedProfile: 'strict_vlm' | 'compact_specialized' } {
  const resolvedProfile = resolveEffectivePromptProfile(engineId, requested);
  return {
    resolvedProfile,
    prompt:
      resolvedProfile === 'compact_specialized'
        ? COMPACT_ARABIC_OCR_SYSTEM_PROMPT
        : STRICT_ARABIC_OCR_SYSTEM_PROMPT,
  };
}

const ARABIC_TASHKEEL_RE = /[\u064B-\u065F\u0670]/g;
const UNCLEAR_TOKEN_RE = /\[غير (?:واضح|مقروء)\]/g;

export function countArabicDiacritics(text: string): number {
  const matches = text.match(ARABIC_TASHKEEL_RE);
  return matches ? matches.length : 0;
}

export function countUnclearTokens(text: string): number {
  const matches = text.match(UNCLEAR_TOKEN_RE);
  return matches ? matches.length : 0;
}
