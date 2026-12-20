import * as pdfjsLib from 'pdfjs-dist';
import { OcrDpiOption, PdfPageInspection, PdfPageKind } from './types';

let workerConfiguredPromise: Promise<typeof pdfjsLib> | null = null;
let workerBlobUrl: string | null = null;

/**
 * Translates raw PDF.js / webpack chunk errors into clear, actionable Arabic messages
 * so the RTL UI never exposes confusing technical English stack/URL errors.
 */
export function formatPdfClientError(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('chunkloaderror') ||
    lower.includes('loading chunk') ||
    lower.includes('failed to fetch dynamically imported module')
  ) {
    return 'تعذّر تحميل وحدة معالجة ملفات PDF بسبب تحديث التطبيق أو انقطاع الاتصال المؤقت. يُرجى تحديث الصفحة (F5) ثم إعادة رفع الملف.';
  }

  if (
    lower.includes('setting up fake worker') ||
    lower.includes('pdf.worker') ||
    lower.includes('globalworkeroptions')
  ) {
    return 'تعذّر تشغيل محرّك PDF داخل المتصفح (قد يكون ملف pdf.worker.min.mjs محجوباً أو أُعيد توجيهه في بيئة المعاينة). يُرجى تحديث الصفحة أو استخدام النسخة المحلية (Portable Bundle).';
  }

  if (lower.includes('passwordexception') || lower.includes('password')) {
    return 'ملف PDF محمي بكلمة مرور؛ يُرجى إزالة الحماية قبل رفعه للمعالجة.';
  }

  if (
    lower.includes('invalidpdfexception') ||
    lower.includes('invalid pdf') ||
    lower.includes('formaterror')
  ) {
    return 'الملف المرفوع ليس ملف PDF صالحاً أو أن بنيته الداخلية تالفة.';
  }

  if (lower.includes('missingpdfexception')) {
    return 'تعذّر العثور على بيانات ملف PDF المرفوع.';
  }

  if (
    lower.includes('out of memory') ||
    lower.includes('allocation') ||
    lower.includes('rangeerror')
  ) {
    return 'ذاكرة المتصفح لا تكفي لتصيير هذه الصفحة بهذه الدقة؛ يُرجى خفض الدقة إلى 150 أو 200 DPI والمحاولة مجدداً.';
  }

  if (err instanceof Error && /[\u0600-\u06FF]/.test(err.message)) {
    return err.message;
  }

  return 'تعذّر قراءة ملف PDF داخل المتصفح. يُرجى التأكد من سلامة الملف وتحديث الصفحة ثم المحاولة مجدداً.';
}

function getGlobalPdfjsWorker(): { WorkerMessageHandler?: unknown } | undefined {
  return (globalThis as { pdfjsWorker?: { WorkerMessageHandler?: unknown } })
    .pdfjsWorker;
}

async function loadPdfWorkerFallback(): Promise<boolean> {
  if (getGlobalPdfjsWorker()?.WorkerMessageHandler) {
    return true;
  }

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs');
      if (workerMod?.WorkerMessageHandler) {
        (globalThis as { pdfjsWorker?: { WorkerMessageHandler: unknown } }).pdfjsWorker = {
          WorkerMessageHandler: workerMod.WorkerMessageHandler,
        };
        return true;
      }
      if (getGlobalPdfjsWorker()?.WorkerMessageHandler) {
        return true;
      }
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }

  if (lastError) {
    throw lastError;
  }
  return false;
}

async function configurePdfWorker(mod: typeof pdfjsLib): Promise<void> {
  if (getGlobalPdfjsWorker()?.WorkerMessageHandler) {
    return;
  }

  // Prefer a true background Web Worker loaded from same-origin /pdf.worker.min.mjs
  // into a Blob URL. Using redirect: 'manual' prevents auth/cookie-check redirects
  // in preview iframes from returning HTML and breaking dynamic module import.
  if (typeof Worker !== 'undefined') {
    try {
      const response = await fetch('/pdf.worker.min.mjs', {
        credentials: 'same-origin',
        redirect: 'manual',
      });
      if (response.type !== 'opaqueredirect' && response.ok) {
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        const isJavaScript =
          contentType.includes('javascript') || contentType.includes('ecmascript');
        if (isJavaScript) {
          const source = await response.text();
          if (source.length > 0 && !source.trimStart().startsWith('<')) {
            if (workerBlobUrl) {
              URL.revokeObjectURL(workerBlobUrl);
            }
            workerBlobUrl = URL.createObjectURL(
              new Blob([source], { type: 'text/javascript' })
            );
            mod.GlobalWorkerOptions.workerSrc = workerBlobUrl;
            return;
          }
        }
      }
    } catch {
      // Fall through to bundled in-process worker fallback below.
    }
  }

  // Fallback for sandboxed/proxied iframes (e.g. cookie-check redirects) where
  // direct /pdf.worker.min.mjs module fetches are blocked: load the worker via
  // Next.js's own async chunk loader and register globalThis.pdfjsWorker.
  const loaded = await loadPdfWorkerFallback();
  if (!loaded) {
    mod.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  }
}

async function getPdfJs() {
  if (typeof window === 'undefined') {
    throw new Error('معالجة ملفات PDF متاحة داخل المتصفح فقط.');
  }
  if (!workerConfiguredPromise) {
    workerConfiguredPromise = configurePdfWorker(pdfjsLib)
      .then(() => pdfjsLib)
      .catch((err) => {
        workerConfiguredPromise = null;
        throw new Error(formatPdfClientError(err));
      });
  }
  return workerConfiguredPromise;
}

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  hasEOL: boolean;
}

/**
 * Reconstructs readable RTL Arabic lines from PDF text items using Y-coordinate clustering.
 */
function reconstructPdfPageLines(items: unknown[]): string {
  const positioned: PositionedTextItem[] = [];

  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as {
      str?: unknown;
      transform?: unknown;
      width?: unknown;
      hasEOL?: unknown;
    };
    if (typeof item.str !== 'string') continue;
    const transform = Array.isArray(item.transform) ? item.transform : [];
    const x = typeof transform[4] === 'number' ? transform[4] : 0;
    const y = typeof transform[5] === 'number' ? transform[5] : 0;
    const width = typeof item.width === 'number' ? item.width : 0;
    positioned.push({
      str: item.str,
      x,
      y,
      width,
      hasEOL: Boolean(item.hasEOL),
    });
  }

  if (positioned.length === 0) return '';

  // Cluster items into visual lines (tolerance 4 PDF units on Y axis)
  const lines: Array<{ y: number; parts: PositionedTextItem[] }> = [];
  for (const item of positioned) {
    if (!item.str) continue;
    let matchedLine = lines.find((l) => Math.abs(l.y - item.y) <= 4);
    if (!matchedLine) {
      matchedLine = { y: item.y, parts: [] };
      lines.push(matchedLine);
    }
    matchedLine.parts.push(item);
  }

  // Sort lines top-to-bottom (higher PDF Y = higher on page)
  lines.sort((a, b) => b.y - a.y);

  const outputLines: string[] = [];
  for (const line of lines) {
    const rawCombined = line.parts.map((p) => p.str).join('');
    const arabicCount = (rawCombined.match(/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) ?? []).length;
    const latinCount = (rawCombined.match(/[A-Za-z]/g) ?? []).length;

    // For predominantly Arabic lines, sort visual fragments right-to-left when split across x coordinates
    if (arabicCount >= latinCount) {
      line.parts.sort((a, b) => b.x - a.x);
    } else {
      line.parts.sort((a, b) => a.x - b.x);
    }

    const joined = line.parts
      .map((p) => p.str)
      .join(' ')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();

    if (joined) {
      outputLines.push(joined);
    }
  }

  return outputLines.join('\n').trim();
}

/**
 * Classifies a PDF page as:
 * - 'scanned': No meaningful embedded text layer (< 25 non-whitespace chars)
 * - 'text_garbled': Embedded text exists, but shows broken Arabic PDF encoding
 *   (Private Use Area, replacement chars, presentation-form soup, or missing spaces)
 * - 'text_clean': Clean selectable digital Arabic/Latin text ready for instant offline extraction
 */
function classifyExtractedPdfText(text: string): {
  kind: PdfPageKind;
  charCount: number;
  arabicCharCount: number;
  garbledRatio: number;
} {
  const nonSpace = text.replace(/\s+/g, '');
  const charCount = nonSpace.length;

  if (charCount < 25) {
    return {
      kind: 'scanned',
      charCount,
      arabicCharCount: 0,
      garbledRatio: 0,
    };
  }

  const standardArabicCount = (nonSpace.match(/[\u0621-\u064A\u064B-\u065F\u0670]/g) ?? [])
    .length;
  const presentationFormCount = (nonSpace.match(/[\uFB50-\uFDFF\uFE70-\uFEFF]/g) ?? []).length;
  const brokenGlyphCount = (nonSpace.match(/[\uE000-\uF8FF\uFFFD\u0000-\u001F]/g) ?? []).length;
  const isolatedSingleLetterTokens = (
    text.match(/(?:^|\s)[\u0621-\u064A\uFB50-\uFDFF\uFE70-\uFEFF](?=\s|$)/g) ?? []
  ).length;
  const totalWords = text.trim().split(/\s+/).filter(Boolean).length;

  const garbledCount = brokenGlyphCount + presentationFormCount;
  const garbledRatio = charCount > 0 ? garbledCount / charCount : 0;
  const isolatedLetterRatio = totalWords > 8 ? isolatedSingleLetterTokens / totalWords : 0;
  const avgWordLength = totalWords > 0 ? charCount / totalWords : 0;

  // Classic broken Arabic PDF encodings produce either PUA/replacement chars,
  // heavily decomposed single-character tokens, or giant unspaced glyph blocks.
  const isGarbled =
    brokenGlyphCount >= 3 ||
    garbledRatio > 0.18 ||
    isolatedLetterRatio > 0.38 ||
    (standardArabicCount > 20 && avgWordLength > 18);

  return {
    kind: isGarbled ? 'text_garbled' : 'text_clean',
    charCount,
    arabicCharCount: standardArabicCount + presentationFormCount,
    garbledRatio: Number(garbledRatio.toFixed(3)),
  };
}

export const MAX_INSPECTABLE_PDF_PAGES = 150;

export interface PdfDocumentInspectionResult {
  totalPages: number;
  inspectedPages: number;
  pages: PdfPageInspection[];
  counts: {
    textClean: number;
    textGarbled: number;
    scanned: number;
  };
}

/**
 * Inspects a PDF file locally in the browser to distinguish digital text pages,
 * garbled/broken-font Arabic text pages, and scanned image pages.
 */
export async function inspectPdfDocument(
  file: File
): Promise<PdfDocumentInspectionResult> {
  try {
    const pdfjs = await getPdfJs();
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
    const pdf = await loadingTask.promise;

    try {
      const totalPages = pdf.numPages;
      const inspectedPages = Math.min(totalPages, MAX_INSPECTABLE_PDF_PAGES);
      const pages: PdfPageInspection[] = [];
      let textClean = 0;
      let textGarbled = 0;
      let scanned = 0;

      for (let pageNum = 1; pageNum <= inspectedPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const textContent = await page.getTextContent();
        const directText = reconstructPdfPageLines(textContent.items);
        const classified = classifyExtractedPdfText(directText);

        if (classified.kind === 'text_clean') textClean++;
        else if (classified.kind === 'text_garbled') textGarbled++;
        else scanned++;

        pages.push({
          pageNumber: pageNum,
          kind: classified.kind,
          extractedDirectText: directText,
          charCount: classified.charCount,
          arabicCharCount: classified.arabicCharCount,
          garbledRatio: classified.garbledRatio,
          // Automatically enable visual OCR for scanned and broken-font garbled pages
          forceOcr: classified.kind !== 'text_clean',
        });
        page.cleanup();
      }

      return {
        totalPages,
        inspectedPages,
        pages,
        counts: { textClean, textGarbled, scanned },
      };
    } finally {
      await loadingTask.destroy();
    }
  } catch (err) {
    throw new Error(formatPdfClientError(err));
  }
}

/**
 * Applies fast grayscale + gentle contrast stretching optimized for Arabic diacritics (tashkeel):
 * lifts aged/yellowed book paper background toward crisp white while darkening ink strokes
 * without eroding delicate fatha/kasra/shadda dots.
 */
function applyArabicOcrCanvasFilter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  grayscale: boolean,
  enhanceContrast: boolean
) {
  if (!grayscale && !enhanceContrast) return;

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const contrastFactor = enhanceContrast ? 1.32 : 1.0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    if (grayscale) {
      let lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (enhanceContrast) {
        // Gentle background lift for aged paper (>215 -> 255) & contrast stretch around midpoint
        lum = (lum - 135) * contrastFactor + 145;
        if (lum > 232) lum = 255;
        if (lum < 0) lum = 0;
        if (lum > 255) lum = 255;
      }
      data[i] = lum;
      data[i + 1] = lum;
      data[i + 2] = lum;
    } else if (enhanceContrast) {
      const adj = (v: number) => {
        const next = (v - 128) * 1.2 + 128;
        return next < 0 ? 0 : next > 255 ? 255 : next;
      };
      data[i] = adj(r);
      data[i + 1] = adj(g);
      data[i + 2] = adj(b);
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

const MAX_CANVAS_DIMENSION = 3600;

async function exportCanvasToOcrBlob(
  canvas: HTMLCanvasElement,
  grayscale: boolean
): Promise<{ blob: Blob; mimeType: string }> {
  const toBlobAsync = (type: string, quality?: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

  if (grayscale) {
    const pngBlob = await toBlobAsync('image/png');
    if (pngBlob && pngBlob.size <= 5 * 1024 * 1024) {
      return { blob: pngBlob, mimeType: 'image/png' };
    }
  }

  const jpegBlob = await toBlobAsync('image/jpeg', 0.92);
  if (jpegBlob) {
    return { blob: jpegBlob, mimeType: 'image/jpeg' };
  }

  const fallbackPng = await toBlobAsync('image/png');
  if (!fallbackPng) {
    throw new Error('تعذّر تصدير صورة الصفحة من المتصفح.');
  }
  return { blob: fallbackPng, mimeType: 'image/png' };
}

export interface PdfRenderOptions {
  dpi: OcrDpiOption;
  grayscale: boolean;
  enhanceContrast: boolean;
}

export interface RenderedPdfPageResult {
  file: File;
  previewUrl: string;
  width: number;
  height: number;
}

export interface PdfRenderSession {
  numPages: number;
  renderPage: (
    pageNumber: number,
    options: PdfRenderOptions
  ) => Promise<RenderedPdfPageResult>;
  destroy: () => Promise<void>;
}

/**
 * Opens a reusable PDF.js document session ONCE so multi-page OCR extraction
 * never re-reads the PDF ArrayBuffer or re-parses cross-reference tables per page.
 * Always call `await session.destroy()` in a `finally` block.
 */
export async function openPdfRenderSession(
  pdfFile: File
): Promise<PdfRenderSession> {
  let pdfjs: typeof pdfjsLib;
  let loadingTask: ReturnType<typeof pdfjsLib.getDocument>;
  let pdf: Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>;
  try {
    pdfjs = await getPdfJs();
    const buffer = await pdfFile.arrayBuffer();
    loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
    pdf = await loadingTask.promise;
  } catch (err) {
    throw new Error(formatPdfClientError(err));
  }
  const baseName = pdfFile.name.replace(/\.pdf$/i, '');
  let destroyed = false;

  return {
    numPages: pdf.numPages,
    async renderPage(
      pageNumber: number,
      options: PdfRenderOptions
    ): Promise<RenderedPdfPageResult> {
      if (destroyed) {
        throw new Error('تم إغلاق جلسة تصيير ملف PDF.');
      }
      const page = await pdf.getPage(pageNumber);
      const canvas = document.createElement('canvas');
      try {
        const baseViewport = page.getViewport({ scale: 1.0 });
        let targetScale = options.dpi / 72;

        const maxSide = Math.max(baseViewport.width, baseViewport.height);
        if (maxSide * targetScale > MAX_CANVAS_DIMENSION) {
          targetScale = MAX_CANVAS_DIMENSION / maxSide;
        }

        const viewport = page.getViewport({ scale: targetScale });
        const outWidth = Math.max(1, Math.round(viewport.width));
        const outHeight = Math.max(1, Math.round(viewport.height));
        canvas.width = outWidth;
        canvas.height = outHeight;

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          throw new Error('تعذّر تهيئة سياق الرسم في المتصفح.');
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, outWidth, outHeight);

        await page.render({
          canvasContext: ctx,
          viewport,
          canvas,
        }).promise;

        applyArabicOcrCanvasFilter(
          ctx,
          outWidth,
          outHeight,
          options.grayscale,
          options.enhanceContrast
        );

        const { blob, mimeType } = await exportCanvasToOcrBlob(
          canvas,
          options.grayscale
        );
        const ext = mimeType === 'image/png' ? 'png' : 'jpg';
        const renderedFile = new File([blob], `${baseName}_p${pageNumber}.${ext}`, {
          type: mimeType,
        });
        const previewUrl = URL.createObjectURL(blob);

        return {
          file: renderedFile,
          previewUrl,
          width: outWidth,
          height: outHeight,
        };
      } finally {
        page.cleanup();
        // Release GPU/canvas backing store immediately during large multi-page OCR runs
        canvas.width = 0;
        canvas.height = 0;
      }
    },
    async destroy() {
      if (destroyed) return;
      destroyed = true;
      await loadingTask.destroy();
    },
  };
}

/**
 * Renders a single specific PDF page to a high-clarity preprocessed image Blob (default 300 DPI grayscale)
 * inside the browser with zero external server binaries required.
 */
export async function renderPdfPageToOcrFile(
  pdfFile: File,
  pageNumber: number,
  options: PdfRenderOptions
): Promise<RenderedPdfPageResult> {
  const session = await openPdfRenderSession(pdfFile);
  try {
    return await session.renderPage(pageNumber, options);
  } finally {
    await session.destroy();
  }
}

/**
 * Optionally applies grayscale + contrast enhancement to a standalone uploaded book page image
 * before sending it to /api/ocr.
 */
export async function preprocessImageFileForOcr(
  imageFile: File,
  options: { grayscale: boolean; enhanceContrast: boolean }
): Promise<File> {
  if (!options.grayscale && !options.enhanceContrast) {
    return imageFile;
  }

  const bitmapUrl = URL.createObjectURL(imageFile);
  const canvas = document.createElement('canvas');
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذّر قراءة الصورة للمعالجة المسبقة.'));
      el.src = bitmapUrl;
    });

    let width = img.naturalWidth;
    let height = img.naturalHeight;
    const maxSide = Math.max(width, height);
    if (maxSide > MAX_CANVAS_DIMENSION) {
      const scale = MAX_CANVAS_DIMENSION / maxSide;
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }

    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return imageFile;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    applyArabicOcrCanvasFilter(
      ctx,
      canvas.width,
      canvas.height,
      options.grayscale,
      options.enhanceContrast
    );

    const { blob, mimeType } = await exportCanvasToOcrBlob(canvas, options.grayscale);
    const ext = mimeType === 'image/png' ? 'png' : 'jpg';
    const baseName = imageFile.name.replace(/\.(png|jpe?g|webp)$/i, '');
    return new File([blob], `${baseName}_clean.${ext}`, { type: mimeType });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    URL.revokeObjectURL(bitmapUrl);
  }
}
