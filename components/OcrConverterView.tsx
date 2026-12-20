'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  FileImage,
  FileText,
  GitCompareArrows,
  Loader2,
  Power,
  PowerOff,
  RefreshCw,
  ScanText,
  Server,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  EnginePreferences,
  OcrDpiOption,
  OcrEngineId,
  OcrEngineStatusItem,
  OcrEnginesStatusPayload,
  OcrPageResult,
  OcrPreprocessOptions,
  PdfPageInspection,
} from '@/lib/types';
import { buildDocxBufferFromOcrPages } from '@/lib/docx-engine';
import { triggerFileDownload } from '@/lib/report-export';
import {
  countArabicDiacritics,
  countUnclearTokens,
} from '@/lib/ocr-prompts';
import {
  inspectPdfDocument,
  MAX_INSPECTABLE_PDF_PAGES,
  openPdfRenderSession,
  PdfRenderSession,
  preprocessImageFileForOcr,
  renderPdfPageToOcrFile,
} from '@/lib/pdf-client';
import OcrComparisonPanel from './ocr/OcrComparisonPanel';

interface OcrConverterViewProps {
  preferences: EnginePreferences;
  onOpenConvertedDocx: (buffer: ArrayBuffer, fileName: string) => Promise<void>;
  onGoToSettings: () => void;
  onShowToast: (type: 'success' | 'error', text: string) => void;
}

const MAX_UPLOAD_PDF_BYTES = 60 * 1024 * 1024; // 60 MB PDF allowed locally since browser renders individual pages
const MAX_UPLOAD_IMAGE_BYTES = 15 * 1024 * 1024;
const ACCEPTED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.webp'];

function isAcceptedOcrFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function isPdfFile(file: File): boolean {
  return (
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  );
}

export default function OcrConverterView({
  preferences,
  onOpenConvertedDocx,
  onGoToSettings,
  onShowToast,
}: OcrConverterViewProps) {
  // Server OCR engines live discovery & filter state
  const [enginesStatus, setEnginesStatus] =
    useState<OcrEnginesStatusPayload | null>(null);
  const [loadingEngines, setLoadingEngines] = useState(true);
  const [selectedEngine, setSelectedEngine] = useState<OcrEngineId>('gemini');
  const [engineFilter, setEngineFilter] = useState<
    'all' | 'active' | 'local_ollama' | 'local_python' | 'cloud'
  >('all');

  // Input mode: either a single analyzed PDF OR a queue of standalone images
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfTotalPages, setPdfTotalPages] = useState(0);
  const [pdfPages, setPdfPages] = useState<PdfPageInspection[]>([]);
  const [isInspectingPdf, setIsInspectingPdf] = useState(false);
  const [queuedImages, setQueuedImages] = useState<File[]>([]);

  // Image preprocessing defaults (300 DPI + Grayscale + Contrast Enhancement)
  const [preprocess, setPreprocess] = useState<OcrPreprocessOptions>({
    dpi: 300,
    grayscale: true,
    enhanceContrast: true,
    forceVisualOcr: false,
    fromPage: 1,
    toPage: 1,
  });
  const [showImageSettings, setShowImageSettings] = useState(false);
  const [showComparePanel, setShowComparePanel] = useState(false);
  const [autoDownloadDocx, setAutoDownloadDocx] = useState(true);

  // Extraction & auto-generated DOCX state
  const [results, setResults] = useState<OcrPageResult[]>([]);
  const [readyDocx, setReadyDocx] = useState<{
    buffer: ArrayBuffer;
    fileName: string;
    sizeBytes: number;
    stale: boolean;
  } | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isBuildingDocx, setIsBuildingDocx] = useState(false);
  const cancelRef = useRef(false);
  const ocrAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (ocrAbortRef.current) {
        ocrAbortRef.current.abort();
        ocrAbortRef.current = null;
      }
    };
  }, []);

  const handleCancelExtraction = useCallback(() => {
    cancelRef.current = true;
    if (ocrAbortRef.current) {
      ocrAbortRef.current.abort();
      ocrAbortRef.current = null;
    }
  }, []);

  const loadEnginesStatus = useCallback(async () => {
    setLoadingEngines(true);
    try {
      const res = await fetch('/api/ocr', { method: 'GET', cache: 'no-store' });
      if (!res.ok) return;
      const payload = (await res.json()) as OcrEnginesStatusPayload;
      setEnginesStatus(payload);

      // Select first available engine if current selection isn't ready
      const currentOk = payload.engines.find(
        (e) => e.id === selectedEngine && e.available
      );
      if (!currentOk) {
        const firstReady = payload.engines.find((e) => e.available);
        if (firstReady) {
          setSelectedEngine(firstReady.id);
        }
      }
    } catch {
      // keep existing UI state gracefully
    } finally {
      setLoadingEngines(false);
    }
  }, [selectedEngine]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/ocr', { method: 'GET', cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<OcrEnginesStatusPayload>) : null))
      .then((payload) => {
        if (cancelled || !payload) return;
        setEnginesStatus(payload);
        const firstReady = payload.engines.find((e) => e.available);
        if (firstReady) {
          setSelectedEngine((prev) => {
            const prevOk = payload.engines.some((e) => e.id === prev && e.available);
            return prevOk ? prev : firstReady.id;
          });
        }
      })
      .catch(() => {
        // gracefully keep default offline state
      })
      .finally(() => {
        if (!cancelled) setLoadingEngines(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleFilesSelected = useCallback(
    async (incomingList: FileList | File[]) => {
      const files = Array.from(incomingList).filter(isAcceptedOcrFile);
      if (files.length === 0) {
        onShowToast(
          'error',
          'يرجى اختيار ملف PDF أو صور صفحات صالحة (PNG، JPG، WebP).'
        );
        return;
      }

      const firstPdf = files.find(isPdfFile);
      if (firstPdf) {
        if (firstPdf.size > MAX_UPLOAD_PDF_BYTES) {
          onShowToast(
            'error',
            'حجم ملف PDF يتجاوز الحد المسموح به للمعالجة داخل المتصفح (60 ميجابايت).'
          );
          return;
        }
        setQueuedImages([]);
        setResults([]);
        setReadyDocx(null);
        setErrorMessage(null);
        setPdfFile(firstPdf);
        setIsInspectingPdf(true);

        try {
          const inspection = await inspectPdfDocument(firstPdf);
          setPdfTotalPages(inspection.totalPages);
          setPdfPages(inspection.pages);
          setPreprocess((prev) => ({
            ...prev,
            fromPage: 1,
            toPage: Math.min(inspection.inspectedPages, 10),
            forceVisualOcr: false,
          }));
          onShowToast(
            'success',
            `تم تحليل «${firstPdf.name}» (${inspection.totalPages} صفحة): ${inspection.counts.textClean} نصية سليمة، ${inspection.counts.textGarbled} متداخلة، ${inspection.counts.scanned} ممسوحة ضوئياً.`
          );
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'تعذّر قراءة بنية ملف PDF داخل المتصفح.';
          setErrorMessage(msg);
          setPdfFile(null);
          setPdfPages([]);
          onShowToast('error', msg);
        } finally {
          setIsInspectingPdf(false);
        }
        return;
      }

      // Image queue mode
      const validImages = files.filter((f) => f.size <= MAX_UPLOAD_IMAGE_BYTES);
      if (validImages.length < files.length) {
        onShowToast(
          'error',
          'تم تجاهل بعض الصور لتجاوزها الحد الأقصى (15 ميجابايت للصورة).'
        );
      }
      if (validImages.length > 0) {
        setPdfFile(null);
        setPdfPages([]);
        setPdfTotalPages(0);
        setResults([]);
        setReadyDocx(null);
        setErrorMessage(null);
        setQueuedImages((prev) => [...prev, ...validImages]);
      }
    },
    [onShowToast]
  );

  const handleClearAll = useCallback(() => {
    setPdfFile(null);
    setPdfPages([]);
    setPdfTotalPages(0);
    setQueuedImages([]);
    setResults([]);
    setReadyDocx(null);
    setErrorMessage(null);
    setShowComparePanel(false);
  }, []);

  const handleToggleSinglePageOcr = useCallback((pageNumber: number) => {
    setPdfPages((prev) =>
      prev.map((p) =>
        p.pageNumber === pageNumber ? { ...p, forceOcr: !p.forceOcr } : p
      )
    );
  }, []);

  const pdfCounts = useMemo(() => {
    let textClean = 0;
    let textGarbled = 0;
    let scanned = 0;
    for (const p of pdfPages) {
      if (p.kind === 'text_clean') textClean++;
      else if (p.kind === 'text_garbled') textGarbled++;
      else scanned++;
    }
    return { textClean, textGarbled, scanned };
  }, [pdfPages]);

  const selectedPdfPages = useMemo(() => {
    if (pdfPages.length === 0) return [];
    const start = Math.max(1, Math.min(preprocess.fromPage, pdfPages.length));
    const end = Math.max(start, Math.min(preprocess.toPage, pdfPages.length));
    return pdfPages.filter((p) => p.pageNumber >= start && p.pageNumber <= end);
  }, [pdfPages, preprocess.fromPage, preprocess.toPage]);

  const sampleOptions = useMemo(() => {
    if (pdfFile && pdfPages.length > 0) {
      return pdfPages.slice(0, 30).map((p) => ({
        value: p.pageNumber,
        label: `صفحة ${p.pageNumber} (${
          p.kind === 'scanned'
            ? 'ممسوحة'
            : p.kind === 'text_garbled'
              ? 'نص متداخل'
              : 'نصية'
        })`,
      }));
    }
    return queuedImages.map((img, idx) => ({
      value: idx,
      label: `صورة ${idx + 1}: ${img.name}`,
    }));
  }, [pdfFile, pdfPages, queuedImages]);

  const handlePrepareSampleFile = useCallback(
    async (sampleValue: number): Promise<File> => {
      if (pdfFile) {
        const rendered = await renderPdfPageToOcrFile(pdfFile, sampleValue, {
          dpi: preprocess.dpi,
          grayscale: preprocess.grayscale,
          enhanceContrast: preprocess.enhanceContrast,
        });
        URL.revokeObjectURL(rendered.previewUrl);
        return rendered.file;
      }
      const targetImg = queuedImages[sampleValue] ?? queuedImages[0];
      if (!targetImg) {
        throw new Error('لا توجد صورة عيّنة متاحة للمقارنة.');
      }
      return preprocessImageFileForOcr(targetImg, {
        grayscale: preprocess.grayscale,
        enhanceContrast: preprocess.enhanceContrast,
      });
    },
    [
      pdfFile,
      queuedImages,
      preprocess.dpi,
      preprocess.grayscale,
      preprocess.enhanceContrast,
    ]
  );

  const sendImageFileToOcrApi = useCallback(
    async (
      uploadFile: File,
      engineId: OcrEngineId,
      signal?: AbortSignal
    ): Promise<{
      text: string;
      engineUsed: OcrEngineId;
      modelUsed: string;
      mimeType: string;
      wordCount: number;
      diacriticsCount: number;
      unclearCount: number;
      hasFootnotes: boolean;
      latencyMs: number;
    }> => {
      const formData = new FormData();
      formData.append('file', uploadFile);
      formData.append('engineId', engineId);
      formData.append('promptProfile', 'auto');
      formData.append('dpi', String(preprocess.dpi));
      formData.append('grayscale', String(preprocess.grayscale));
      formData.append('enhanceContrast', String(preprocess.enhanceContrast));
      formData.append(
        'enableProviderFallback',
        String(
          preferences.strictPrivacyMode
            ? false
            : preferences.enableProviderFallback
        )
      );
      formData.append(
        'strictPrivacyMode',
        String(preferences.strictPrivacyMode)
      );

      const res = await fetch('/api/ocr', {
        method: 'POST',
        signal,
        body: formData,
      });

      const rawText = await res.text();
      let data: {
        error?: string;
        text?: string;
        engineUsed?: OcrEngineId;
        modelUsed?: string;
        mimeType?: string;
        wordCount?: number;
        diacriticsCount?: number;
        unclearCount?: number;
        hasFootnotes?: boolean;
        latencyMs?: number;
      } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error('أعاد الخادم استجابة غير مكتملة أثناء الاستخراج.');
      }

      if (!res.ok) {
        throw new Error(data.error || 'تعذّر إتمام الاستخراج من هذا الملف.');
      }

      return {
        text: data.text ?? '',
        engineUsed: data.engineUsed ?? engineId,
        modelUsed: data.modelUsed ?? '',
        mimeType: data.mimeType ?? uploadFile.type,
        wordCount: data.wordCount ?? 0,
        diacriticsCount: data.diacriticsCount ?? 0,
        unclearCount: data.unclearCount ?? 0,
        hasFootnotes: Boolean(data.hasFootnotes),
        latencyMs: data.latencyMs ?? 0,
      };
    },
    [
      preferences.enableProviderFallback,
      preferences.strictPrivacyMode,
      preprocess.dpi,
      preprocess.grayscale,
      preprocess.enhanceContrast,
    ]
  );

  const suggestedDocxName = useMemo(() => {
    const rawName =
      pdfFile?.name ?? queuedImages[0]?.name ?? 'مستند_مستخرج';
    const base = rawName.replace(/\.(pdf|png|jpe?g|webp)$/i, '');
    return `${base}_OCR.docx`;
  }, [pdfFile, queuedImages]);

  const handleStartExtraction = useCallback(async () => {
    if (isRunning) return;
    if (!pdfFile && queuedImages.length === 0) return;

    const needsVisualOcrAny =
      queuedImages.length > 0 ||
      selectedPdfPages.some(
        (p) =>
          preprocess.forceVisualOcr ||
          p.forceOcr ||
          p.kind !== 'text_clean' ||
          !p.extractedDirectText.trim()
      );

    const chosenEngine = enginesStatus?.engines.find(
      (e) => e.id === selectedEngine
    );

    if (
      needsVisualOcrAny &&
      preferences.strictPrivacyMode &&
      selectedEngine === 'gemini'
    ) {
      const blockedMsg =
        'تم حظر الاستخراج السحابي عبر Google Gemini لأن «وضع الخصوصية الصارم (محلي فقط)» مفعّل. اختر محرّكاً محلياً (Ollama / Python) أو عطّل الوضع من «إعدادات المحرّك».';
      setErrorMessage(blockedMsg);
      onShowToast('error', blockedMsg);
      return;
    }

    if (
      needsVisualOcrAny &&
      chosenEngine &&
      !chosenEngine.available &&
      (preferences.strictPrivacyMode || !preferences.enableProviderFallback)
    ) {
      const inactiveMsg = `المحرّك المختار («${chosenEngine.label}») غير فعّال حالياً (${chosenEngine.stateLabel}). ${
        chosenEngine.setupHint ?? 'يرجى تشغيل الخدمة المحلية أو اختيار محرّك فعّال.'
      }`;
      setErrorMessage(inactiveMsg);
      onShowToast('error', inactiveMsg);
      return;
    }

    cancelRef.current = false;
    const abortController = new AbortController();
    ocrAbortRef.current = abortController;
    setIsRunning(true);
    setErrorMessage(null);
    setResults([]);
    setReadyDocx(null);
    setProgressPct(0);

    const collected: OcrPageResult[] = [];
    let partialErrorMsg: string | null = null;

    try {
      if (pdfFile && selectedPdfPages.length > 0) {
        const total = selectedPdfPages.length;
        let pdfRenderSession: PdfRenderSession | null = null;

        try {
          for (let i = 0; i < total; i++) {
            if (cancelRef.current || abortController.signal.aborted) break;
            const pageInfo = selectedPdfPages[i];
            const needsVisualOcr =
              preprocess.forceVisualOcr ||
              pageInfo.forceOcr ||
              pageInfo.kind !== 'text_clean';

            setProgressPct(Math.round((i / total) * 100));

            if (!needsVisualOcr && pageInfo.extractedDirectText.trim()) {
              // Instant 100% offline digital PDF extraction
              const started = Date.now();
              setProgressText(
                `صفحة ${pageInfo.pageNumber} (${i + 1}/${total}): استخراج نصي مباشر أوفلاين...`
              );
              const directText = pageInfo.extractedDirectText.trim();
              const wordCount = directText ? directText.split(/\s+/).length : 0;
              collected.push({
                id: `pdf-p-${pageInfo.pageNumber}-${Date.now()}`,
                fileName: `${pdfFile.name} — صفحة ${pageInfo.pageNumber}`,
                pageNumber: pageInfo.pageNumber,
                mimeType: 'application/pdf',
                extractedText: directText,
                sourceMode: 'direct_text',
                engineUsed: 'pdf_direct_text',
                modelUsed: 'PDF Text Layer (أوفلاين)',
                wordCount,
                diacriticsCount: countArabicDiacritics(directText),
                unclearCount: countUnclearTokens(directText),
                hasFootnotes: /(?:^|\n)\s*---(?:\s*الهوامش\s*---)?\s*(?:\n|$)/.test(
                  directText
                ),
                latencyMs: Date.now() - started,
              });
              setResults([...collected]);
              continue;
            }

            // Visual OCR path: lazily open ONE PDF render session for the whole batch
            if (!pdfRenderSession) {
              pdfRenderSession = await openPdfRenderSession(pdfFile);
            }

            setProgressText(
              `صفحة ${pageInfo.pageNumber} (${i + 1}/${total}): تصيير بدقة ${preprocess.dpi} DPI وتشغيل OCR...`
            );

            const rendered = await pdfRenderSession.renderPage(
              pageInfo.pageNumber,
              {
                dpi: preprocess.dpi,
                grayscale: preprocess.grayscale,
                enhanceContrast: preprocess.enhanceContrast,
              }
            );
            URL.revokeObjectURL(rendered.previewUrl);

            const apiRes = await sendImageFileToOcrApi(
              rendered.file,
              selectedEngine,
              abortController.signal
            );

            collected.push({
              id: `pdf-ocr-${pageInfo.pageNumber}-${Date.now()}`,
              fileName: `${pdfFile.name} — صفحة ${pageInfo.pageNumber}`,
              pageNumber: pageInfo.pageNumber,
              mimeType: apiRes.mimeType,
              extractedText: apiRes.text,
              sourceMode: 'visual_ocr',
              engineUsed: apiRes.engineUsed,
              modelUsed: apiRes.modelUsed,
              wordCount: apiRes.wordCount,
              diacriticsCount: apiRes.diacriticsCount,
              unclearCount: apiRes.unclearCount,
              hasFootnotes: apiRes.hasFootnotes,
              latencyMs: apiRes.latencyMs,
            });
            setResults([...collected]);
          }
        } finally {
          if (pdfRenderSession) {
            await pdfRenderSession.destroy();
          }
        }
      } else if (queuedImages.length > 0) {
        const total = queuedImages.length;
        for (let i = 0; i < total; i++) {
          if (cancelRef.current || abortController.signal.aborted) break;
          const imgFile = queuedImages[i];
          setProgressPct(Math.round((i / total) * 100));
          setProgressText(
            `معالجة الصورة ${i + 1} من ${total} (${imgFile.name})...`
          );

          const prepared = await preprocessImageFileForOcr(imgFile, {
            grayscale: preprocess.grayscale,
            enhanceContrast: preprocess.enhanceContrast,
          });
          const apiRes = await sendImageFileToOcrApi(
            prepared,
            selectedEngine,
            abortController.signal
          );

          collected.push({
            id: `img-ocr-${i}-${Date.now()}`,
            fileName: imgFile.name,
            pageNumber: i + 1,
            mimeType: apiRes.mimeType,
            extractedText: apiRes.text,
            sourceMode: 'visual_ocr',
            engineUsed: apiRes.engineUsed,
            modelUsed: apiRes.modelUsed,
            wordCount: apiRes.wordCount,
            diacriticsCount: apiRes.diacriticsCount,
            unclearCount: apiRes.unclearCount,
            hasFootnotes: apiRes.hasFootnotes,
            latencyMs: apiRes.latencyMs,
          });
          setResults([...collected]);
        }
      }
    } catch (err) {
      const isUserAbort =
        cancelRef.current ||
        abortController.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError');
      if (!isUserAbort) {
        partialErrorMsg =
          err instanceof Error
            ? err.message
            : 'حدث خطأ أثناء تشغيل استخراج النص (OCR).';
        setErrorMessage(partialErrorMsg);
      }
    } finally {
      if (ocrAbortRef.current === abortController) {
        ocrAbortRef.current = null;
      }
    }

    try {
      setProgressPct(100);
      if (collected.length > 0) {
        // Always generate ready-to-download DOCX from all extracted pages, even after cancellation or partial error
        setProgressText('جارٍ إنشاء ملف Word (.docx) من الصفحات المستخرجة...');
        const buffer = await buildDocxBufferFromOcrPages(
          collected.map((r) => r.extractedText)
        );
        const generated = {
          buffer,
          fileName: suggestedDocxName,
          sizeBytes: buffer.byteLength,
          stale: false,
        };
        setReadyDocx(generated);

        if (partialErrorMsg) {
          onShowToast(
            'error',
            `توقف الاستخراج مؤقتاً (${partialErrorMsg})، لكن تم حفظ ${collected.length} صفحة مستخرجة وتجهيز ملف Word لها.`
          );
        } else if (cancelRef.current) {
          onShowToast(
            'success',
            `تم إيقاف الاستخراج والاحتفاظ بـ ${collected.length} صفحة مستخرجة وتجهيز ملف Word لها.`
          );
        } else if (autoDownloadDocx) {
          const blob = new Blob([buffer], {
            type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          });
          triggerFileDownload(blob, suggestedDocxName);
          onShowToast(
            'success',
            `اكتمل استخراج ${collected.length} صفحة وتم إنشاء وتنزيل «${suggestedDocxName}» تلقائياً؛ يمكنك أيضاً نقله مباشرة إلى المحرّر للتدقيق.`
          );
        } else {
          onShowToast(
            'success',
            `اكتمل استخراج ${collected.length} صفحة وتم تجهيز ملف Word («${suggestedDocxName}») للتحميل أو التدقيق المباشر.`
          );
        }
      } else if (partialErrorMsg) {
        onShowToast('error', partialErrorMsg);
      } else if (cancelRef.current) {
        onShowToast('success', 'تم إيقاف عملية استخراج النص.');
      }
    } catch (docxErr) {
      const msg =
        docxErr instanceof Error
          ? docxErr.message
          : 'تعذّر إنشاء ملف Word من الصفحات المستخرجة.';
      setErrorMessage(msg);
      onShowToast('error', msg);
    } finally {
      setIsRunning(false);
      setProgressText('');
    }
  }, [
    isRunning,
    pdfFile,
    selectedPdfPages,
    queuedImages,
    preprocess,
    enginesStatus,
    selectedEngine,
    preferences.enableProviderFallback,
    preferences.strictPrivacyMode,
    sendImageFileToOcrApi,
    suggestedDocxName,
    autoDownloadDocx,
    onShowToast,
  ]);

  const handleUpdatePageText = useCallback((id: string, nextText: string) => {
    setResults((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const trimmed = nextText.trim();
        return {
          ...item,
          extractedText: nextText,
          wordCount: trimmed ? trimmed.split(/\s+/).length : 0,
          diacriticsCount: countArabicDiacritics(nextText),
          unclearCount: countUnclearTokens(nextText),
          hasFootnotes: /(?:^|\n)\s*---(?:\s*الهوامش\s*---)?\s*(?:\n|$)/.test(
            nextText
          ),
        };
      })
    );
    setReadyDocx((prev) => (prev ? { ...prev, stale: true } : prev));
  }, []);

  const summary = useMemo(() => {
    return results.reduce(
      (acc, r) => ({
        words: acc.words + r.wordCount,
        diacritics: acc.diacritics + r.diacriticsCount,
        unclear: acc.unclear + r.unclearCount,
        directCount: acc.directCount + (r.sourceMode === 'direct_text' ? 1 : 0),
        ocrCount: acc.ocrCount + (r.sourceMode === 'visual_ocr' ? 1 : 0),
        withFootnotes: acc.withFootnotes + (r.hasFootnotes ? 1 : 0),
      }),
      {
        words: 0,
        diacritics: 0,
        unclear: 0,
        directCount: 0,
        ocrCount: 0,
        withFootnotes: 0,
      }
    );
  }, [results]);

  const getFreshDocxBuffer = useCallback(async (): Promise<ArrayBuffer> => {
    if (readyDocx && !readyDocx.stale) {
      return readyDocx.buffer;
    }
    const buffer = await buildDocxBufferFromOcrPages(
      results.map((r) => r.extractedText)
    );
    setReadyDocx({
      buffer,
      fileName: suggestedDocxName,
      sizeBytes: buffer.byteLength,
      stale: false,
    });
    return buffer;
  }, [readyDocx, results, suggestedDocxName]);

  const handleDownloadWord = useCallback(async () => {
    if (results.length === 0) return;
    setIsBuildingDocx(true);
    try {
      const buffer = await getFreshDocxBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      triggerFileDownload(blob, suggestedDocxName);
      onShowToast(
        'success',
        `تم تنزيل «${suggestedDocxName}» بصيغة Word العربية مع حفظ التشكيل والهوامش.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'تعذّر إنشاء ملف Word.';
      onShowToast('error', msg);
    } finally {
      setIsBuildingDocx(false);
    }
  }, [results.length, getFreshDocxBuffer, suggestedDocxName, onShowToast]);

  const handleSendToWorkbench = useCallback(async () => {
    if (results.length === 0) return;
    setIsBuildingDocx(true);
    try {
      const buffer = await getFreshDocxBuffer();
      await onOpenConvertedDocx(buffer, suggestedDocxName);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'تعذّر فتح المستند في المحرّر.';
      onShowToast('error', msg);
    } finally {
      setIsBuildingDocx(false);
    }
  }, [
    results.length,
    getFreshDocxBuffer,
    suggestedDocxName,
    onOpenConvertedDocx,
    onShowToast,
  ]);

  const activeEngineMeta = useMemo(
    () => enginesStatus?.engines.find((e) => e.id === selectedEngine) ?? null,
    [enginesStatus, selectedEngine]
  );

  const firstActiveEngine = useMemo(
    () => enginesStatus?.engines.find((e) => e.available) ?? null,
    [enginesStatus]
  );

  const ollamaEngines = useMemo(
    () =>
      (enginesStatus?.engines ?? []).filter(
        (e) => e.category === 'local_ollama'
      ),
    [enginesStatus]
  );

  const pythonEngines = useMemo(
    () =>
      (enginesStatus?.engines ?? []).filter(
        (e) => e.category === 'local_python'
      ),
    [enginesStatus]
  );

  const engineCounts = useMemo(() => {
    const all = enginesStatus?.engines ?? [];
    return {
      all: all.length,
      active: all.filter((e) => e.available).length,
      local_ollama: all.filter((e) => e.category === 'local_ollama').length,
      local_python: all.filter((e) => e.category === 'local_python').length,
      cloud: all.filter((e) => e.category === 'cloud').length,
    };
  }, [enginesStatus]);

  const filteredEngines = useMemo<OcrEngineStatusItem[]>(() => {
    const all = enginesStatus?.engines ?? [];
    if (engineFilter === 'all') return all;
    if (engineFilter === 'active') return all.filter((e) => e.available);
    return all.filter((e) => e.category === engineFilter);
  }, [enginesStatus, engineFilter]);

  const formattedCheckedAt = useMemo(() => {
    if (!enginesStatus?.checkedAt) return '';
    try {
      return new Date(enginesStatus.checkedAt).toLocaleTimeString('ar-EG', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return '';
    }
  }, [enginesStatus]);

  const hasLoadedInput = Boolean(pdfFile) || queuedImages.length > 0;

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Studio Header & Engine Matrix */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-lg font-bold text-[#18231F]">
              <ScanText className="h-5 w-5 text-[#0F5C4D] shrink-0" />
              <h1>تحويل PDF والصور إلى Word (.docx)</h1>
            </div>
            <p className="text-xs text-[#5C6B65] leading-relaxed max-w-3xl">
              تمييز تلقائي بين الصفحات النصية السليمة والصفحات الممسوحة ضوئياً، مع استخراج حرفي
              للتشكيل والهوامش وتجهيز ملف Word جاهز للتحميل أو التدقيق المباشر داخل «مدقّق».
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadEnginesStatus}
              disabled={loadingEngines}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingEngines ? 'animate-spin' : ''}`}
              />
              <span>فحص المحرّكات</span>
            </button>
            <button
              type="button"
              onClick={onGoToSettings}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>إعدادات الخادم</span>
            </button>
          </div>
        </div>

        {/* Live Local Services Status Strip: Ollama (Nuqta / Qari / Gemma 4) & Python FastAPI (Surya / PaddleOCR) */}
        {enginesStatus && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-3 border-t border-[#ECEFE9]">
            {/* Local Ollama Status Box */}
            <div className="p-3 rounded-lg bg-[#FAFBF9] border border-[#E1E5DF] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[#18231F] min-w-0">
                  <Server className="h-3.5 w-3.5 text-[#0F5C4D] shrink-0" />
                  <span>خادم Ollama المحلي</span>
                  <span className="text-[10px] font-mono text-[#7C8B84] truncate">
                    ({enginesStatus.ollamaHost})
                  </span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${
                    enginesStatus.ollamaReachable
                      ? 'text-[#15803D]'
                      : 'text-[#B45309]'
                  }`}
                >
                  {enginesStatus.ollamaReachable ? (
                    <Power className="h-3 w-3" />
                  ) : (
                    <PowerOff className="h-3 w-3" />
                  )}
                  <span>
                    {enginesStatus.ollamaReachable
                      ? `فعّال (${enginesStatus.ollamaInstalledModels.length} نموذج)`
                      : 'غير فعّال (متوقف)'}
                  </span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {ollamaEngines.map((eng) => {
                  const isSel = selectedEngine === eng.id;
                  return (
                    <button
                      key={eng.id}
                      type="button"
                      disabled={isRunning}
                      onClick={() => setSelectedEngine(eng.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] transition-colors ${
                        isSel
                          ? 'border-[#0F5C4D] bg-[#F2F8F6] text-[#0F5C4D] font-semibold'
                          : 'border-[#E1E5DF] bg-[#FFFFFF] text-[#3B4A44] hover:border-[#CBD4C8]'
                      }`}
                    >
                      <span>{eng.shortLabel}</span>
                      <span aria-hidden="true" className="text-[#CBD4C8]">
                        ·
                      </span>
                      <span
                        className={
                          eng.available ? 'text-[#15803D]' : 'text-[#B45309]'
                        }
                      >
                        {eng.available ? 'فعّال' : 'غير فعّال'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Local Python FastAPI OCR Status Box */}
            <div className="p-3 rounded-lg bg-[#FAFBF9] border border-[#E1E5DF] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[#18231F] min-w-0">
                  <Terminal className="h-3.5 w-3.5 text-[#0F5C4D] shrink-0" />
                  <span>خدمة بايثون FastAPI (أوفلاين)</span>
                  <span className="text-[10px] font-mono text-[#7C8B84] truncate">
                    ({enginesStatus.pythonOcrHost})
                  </span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${
                    enginesStatus.pythonOcrReachable
                      ? 'text-[#15803D]'
                      : 'text-[#B45309]'
                  }`}
                >
                  {enginesStatus.pythonOcrReachable ? (
                    <Power className="h-3 w-3" />
                  ) : (
                    <PowerOff className="h-3 w-3" />
                  )}
                  <span>
                    {enginesStatus.pythonOcrReachable
                      ? `فعّال (${enginesStatus.pythonCudaAvailable ? 'GPU CUDA' : 'CPU'})`
                      : 'غير فعّال (متوقف)'}
                  </span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {pythonEngines.map((eng) => {
                  const isSel = selectedEngine === eng.id;
                  return (
                    <button
                      key={eng.id}
                      type="button"
                      disabled={isRunning}
                      onClick={() => setSelectedEngine(eng.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] transition-colors ${
                        isSel
                          ? 'border-[#0F5C4D] bg-[#F2F8F6] text-[#0F5C4D] font-semibold'
                          : 'border-[#E1E5DF] bg-[#FFFFFF] text-[#3B4A44] hover:border-[#CBD4C8]'
                      }`}
                    >
                      <span>{eng.shortLabel}</span>
                      <span aria-hidden="true" className="text-[#CBD4C8]">
                        ·
                      </span>
                      <span
                        className={
                          eng.available ? 'text-[#15803D]' : 'text-[#B45309]'
                        }
                      >
                        {eng.available ? 'فعّال' : 'غير فعّال'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Multi-Engine Selector Grid */}
        <div className="space-y-3 pt-3 border-t border-[#ECEFE9]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[#18231F] flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-[#0F5C4D]" />
                اختيار محرّك OCR الرئيسي
              </span>
              {enginesStatus && (
                <span className="text-[11px] text-[#5C6B65] tabular-nums">
                  {engineCounts.active} من {engineCounts.all} فعّال
                  {formattedCheckedAt ? ` · آخر فحص ${formattedCheckedAt}` : ''}
                </span>
              )}
            </div>

            {/* Category / Active Status Filter Tabs */}
            <div className="inline-flex flex-wrap items-center p-0.5 bg-[#FAFBF9] border border-[#E1E5DF] rounded-lg gap-0.5">
              {(
                [
                  { id: 'all', label: `الكل (${engineCounts.all})` },
                  { id: 'active', label: `الفعّالة (${engineCounts.active})` },
                  {
                    id: 'local_ollama',
                    label: `Ollama (${engineCounts.local_ollama})`,
                  },
                  {
                    id: 'local_python',
                    label: `بايثون (${engineCounts.local_python})`,
                  },
                  { id: 'cloud', label: `سحابي (${engineCounts.cloud})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setEngineFilter(tab.id)}
                  className={`px-2.5 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap tabular-nums ${
                    engineFilter === tab.id
                      ? 'bg-[#0F5C4D] text-white font-semibold'
                      : 'text-[#4C5C56] hover:text-[#18231F]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loadingEngines && !enginesStatus ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#5C6B65]">
              <Loader2 className="h-4 w-4 animate-spin text-[#0F5C4D]" />
              <span>جارٍ فحص حالة محرّكات Ollama المحلي وبايثون FastAPI والمزوّدات السحابية...</span>
            </div>
          ) : filteredEngines.length === 0 ? (
            <div className="p-4 rounded-lg bg-[#FAFBF9] border border-[#E1E5DF] text-xs text-[#5C6B65] text-center">
              لا توجد محرّكات مطابقة لهذا التصفية حالياً. انقر على «الكل» لاستعراض جميع المحرّكات وتعليمات تفعيلها.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {filteredEngines.map((eng) => {
                const isSelected = selectedEngine === eng.id;
                const categoryLabel =
                  eng.category === 'local_ollama'
                    ? 'Ollama محلي'
                    : eng.category === 'local_python'
                      ? 'FastAPI بايثون'
                      : 'سحابي';
                return (
                  <button
                    key={eng.id}
                    type="button"
                    onClick={() => setSelectedEngine(eng.id)}
                    disabled={isRunning}
                    className={`text-right p-3 rounded-lg border transition-colors flex flex-col justify-between gap-1.5 ${
                      isSelected
                        ? 'border-[#0F5C4D] bg-[#F2F8F6]'
                        : eng.available
                          ? 'border-[#E1E5DF] bg-[#FAFBF9] hover:border-[#CBD4C8]'
                          : 'border-[#ECEFE9] bg-[#FAFBF9] opacity-80 hover:opacity-100 hover:border-[#CBD4C8]'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-[#18231F] leading-snug">
                          {eng.shortLabel}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-semibold shrink-0 whitespace-nowrap ${
                            eng.available ? 'text-[#15803D]' : 'text-[#B45309]'
                          }`}
                        >
                          {eng.available ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <PowerOff className="h-3 w-3" />
                          )}
                          <span>{eng.stateLabel}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-1 text-[10px] text-[#5C6B65]">
                        {eng.category === 'cloud' ? (
                          <Cloud className="h-3 w-3 shrink-0" />
                        ) : eng.category === 'local_python' ? (
                          <Terminal className="h-3 w-3 shrink-0" />
                        ) : (
                          <Server className="h-3 w-3 shrink-0" />
                        )}
                        <span>{categoryLabel}</span>
                      </div>

                      <p className="text-[11px] text-[#5C6B65] leading-relaxed line-clamp-2">
                        {eng.description}
                      </p>
                    </div>

                    <div className="text-[10px] text-[#7C8B84] pt-1 border-t border-[#ECEFE9] font-mono truncate">
                      {eng.model}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {activeEngineMeta && !activeEngineMeta.available && (
            <div className="flex flex-wrap items-start justify-between gap-3 p-3 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E]">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <span className="font-semibold">
                    المحرّك «{activeEngineMeta.label}» غير فعّال حالياً ({activeEngineMeta.stateLabel}):{' '}
                  </span>
                  {activeEngineMeta.setupHint ||
                    'يرجى تشغيل الخدمة المحلية أو ضبط مفتاح المزوّد في إعدادات الخادم.'}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={loadEnginesStatus}
                  disabled={loadingEngines}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#FFFFFF] border border-[#FDE68A] text-[#92400E] hover:bg-[#FEF3C7] transition-colors whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${loadingEngines ? 'animate-spin' : ''}`}
                  />
                  <span>إعادة فحص</span>
                </button>
                {firstActiveEngine && firstActiveEngine.id !== activeEngineMeta.id && (
                  <button
                    type="button"
                    onClick={() => setSelectedEngine(firstActiveEngine.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#0F5C4D] text-white hover:bg-[#0B493D] transition-colors whitespace-nowrap"
                  >
                    <span>التبديل إلى {firstActiveEngine.shortLabel}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Image Quality Strip (300 DPI + Grayscale default, expandable) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#ECEFE9]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#4C5C56] tabular-nums">
            <ShieldCheck className="h-4 w-4 text-[#0F5C4D] shrink-0" />
            <span className="font-semibold text-[#18231F]">إعداد الصورة:</span>
            <span>{preprocess.dpi} DPI</span>
            <span aria-hidden="true">·</span>
            <span>
              {preprocess.grayscale ? 'أبيض وأسود' : 'ملوّن'}
              {preprocess.enhanceContrast ? ' + تعزيز التباين للتشكيل' : ''}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowImageSettings((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E5F2EE] transition-colors whitespace-nowrap"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>
              {showImageSettings ? 'إخفاء إعدادات الصورة' : 'تعديل إعدادات الصورة'}
            </span>
          </button>
        </div>

        {showImageSettings && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-lg bg-[#FAFBF9] border border-[#E1E5DF]">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#18231F]">
                دقّة تصيير صفحات PDF (DPI)
              </div>
              <div className="inline-flex items-center p-0.5 bg-[#FFFFFF] border border-[#D4DCD1] rounded-lg">
                {([150, 200, 300] as OcrDpiOption[]).map((dpi) => (
                  <button
                    key={dpi}
                    type="button"
                    onClick={() => setPreprocess((p) => ({ ...p, dpi }))}
                    className={`px-3 py-1 text-xs font-mono rounded-md transition-colors ${
                      preprocess.dpi === dpi
                        ? 'bg-[#0F5C4D] text-white font-semibold'
                        : 'text-[#4C5C56] hover:text-[#18231F]'
                    }`}
                  >
                    {dpi} DPI
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#5C6B65]">
                دقة 300 DPI مثالية لالتقاط الحركات والتشكيل الصغير والهوامش.
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#18231F]">
                معالجة الصورة قبل التحويل
              </div>
              <label className="flex items-center gap-2 text-xs text-[#3B4A44] cursor-pointer">
                <input
                  type="checkbox"
                  checked={preprocess.grayscale}
                  onChange={(e) =>
                    setPreprocess((p) => ({ ...p, grayscale: e.target.checked }))
                  }
                  className="accent-[#0F5C4D] h-3.5 w-3.5"
                />
                <span>تحويل إلى أبيض وأسود (تنظيف الورق المصفرّ)</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-[#3B4A44] cursor-pointer">
                <input
                  type="checkbox"
                  checked={preprocess.enhanceContrast}
                  onChange={(e) =>
                    setPreprocess((p) => ({
                      ...p,
                      enhanceContrast: e.target.checked,
                    }))
                  }
                  className="accent-[#0F5C4D] h-3.5 w-3.5"
                />
                <span>تعزيز تباين الحبر لحماية الحركات (التشكيل)</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Upload Dropzone & Smart PDF Inspector */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 space-y-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            if (e.dataTransfer.files?.length) {
              void handleFilesSelected(e.dataTransfer.files);
            }
          }}
          className={`rounded-xl border border-dashed p-7 text-center transition-colors ${
            isDragOver
              ? 'border-[#0F5C4D] bg-[#F2F8F6]'
              : 'border-[#CBD4C8] hover:border-[#0F5C4D]/60 bg-[#FAFBF9]'
          }`}
        >
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-[#F1F3F0] text-[#0F5C4D] mb-2.5">
            {isInspectingPdf ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Upload className="h-5 w-5" />
            )}
          </div>
          <h2 className="text-sm font-bold text-[#18231F] mb-1">
            {isInspectingPdf
              ? 'جارٍ تحليل صفحات ملف PDF واكتشاف النصوص المضمّنة...'
              : 'أسقط ملف PDF عربي (نصي أو ممسوح ضوئياً) أو صور صفحات الكتاب هنا'}
          </h2>
          <p className="text-xs text-[#5C6B65] mb-4">
            يُحلَّل ملف PDF بالكامل داخل المتصفح دون الحاجة لتثبيت أي برامج إضافية على جهازك.
          </p>
          <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors">
            <FileImage className="h-4 w-4 shrink-0" />
            <span>اختيار ملف PDF أو صور صفحات</span>
            <input
              type="file"
              multiple
              accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleFilesSelected(e.target.files);
                }
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {/* Inspected PDF Panel */}
        {pdfFile && pdfPages.length > 0 && (
          <div className="space-y-3.5 pt-2 border-t border-[#ECEFE9]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2 text-sm font-bold text-[#18231F]">
                  <FileText className="h-4 w-4 text-[#0F5C4D] shrink-0" />
                  <span className="truncate">{pdfFile.name}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C6B65] tabular-nums">
                  <span>{pdfTotalPages} صفحة إجمالاً</span>
                  {pdfTotalPages > MAX_INSPECTABLE_PDF_PAGES && (
                    <span className="text-[#B45309]">
                      (تم فحص أول {MAX_INSPECTABLE_PDF_PAGES} صفحة)
                    </span>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="text-[#15803D] font-medium">
                    {pdfCounts.textClean} نصية سليمة (أوفلاين)
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#B45309] font-medium">
                    {pdfCounts.textGarbled} متداخلة الحروف (OCR تلقائي)
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#0369A1] font-medium">
                    {pdfCounts.scanned} ممسوحة ضوئياً (OCR)
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowComparePanel((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    showComparePanel
                      ? 'bg-[#F2F8F6] border-[#0F5C4D] text-[#0F5C4D]'
                      : 'bg-[#FFFFFF] border-[#D4DCD1] text-[#3B4A44] hover:border-[#0F5C4D]'
                  }`}
                >
                  <GitCompareArrows className="h-3.5 w-3.5" />
                  <span>مقارنة محرّكين على عيّنة</span>
                </button>

                {!isRunning && (
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs text-[#5C6B65] hover:text-[#991B1B] hover:bg-[#FEF2F2] transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>إزالة</span>
                  </button>
                )}
              </div>
            </div>

            {/* Range + Force Visual OCR Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-[#FAFBF9] border border-[#E1E5DF]">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-[#4C5C56]">من صفحة:</span>
                  <input
                    type="number"
                    min={1}
                    max={pdfPages.length}
                    value={preprocess.fromPage}
                    disabled={isRunning}
                    onChange={(e) => {
                      const v = Math.max(
                        1,
                        Math.min(pdfPages.length, Number(e.target.value) || 1)
                      );
                      setPreprocess((p) => ({
                        ...p,
                        fromPage: v,
                        toPage: Math.max(v, p.toPage),
                      }));
                    }}
                    className="w-16 px-2 py-1 rounded-md border border-[#D4DCD1] bg-[#FFFFFF] font-mono text-center tabular-nums"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[#4C5C56]">إلى صفحة:</span>
                  <input
                    type="number"
                    min={preprocess.fromPage}
                    max={pdfPages.length}
                    value={preprocess.toPage}
                    disabled={isRunning}
                    onChange={(e) => {
                      const v = Math.max(
                        preprocess.fromPage,
                        Math.min(pdfPages.length, Number(e.target.value) || 1)
                      );
                      setPreprocess((p) => ({ ...p, toPage: v }));
                    }}
                    className="w-16 px-2 py-1 rounded-md border border-[#D4DCD1] bg-[#FFFFFF] font-mono text-center tabular-nums"
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-[#18231F] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={preprocess.forceVisualOcr}
                    disabled={isRunning}
                    onChange={(e) =>
                      setPreprocess((p) => ({
                        ...p,
                        forceVisualOcr: e.target.checked,
                      }))
                    }
                    className="accent-[#0F5C4D] h-3.5 w-3.5"
                  />
                  <span>فرض OCR بصري للجميع (للملفات النصية المبعثرة)</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-[#18231F] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoDownloadDocx}
                    disabled={isRunning}
                    onChange={(e) => setAutoDownloadDocx(e.target.checked)}
                    className="accent-[#0F5C4D] h-3.5 w-3.5"
                  />
                  <span>تنزيل ملف Word (.docx) تلقائياً فور الانتهاء</span>
                </label>
              </div>

              {isRunning ? (
                <button
                  type="button"
                  onClick={handleCancelExtraction}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] hover:bg-[#FEE2E2]"
                >
                  <span>إيقاف فوري وحفظ المستخرج</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartExtraction}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors whitespace-nowrap"
                >
                  <ScanText className="h-3.5 w-3.5" />
                  <span>
                    تحويل {selectedPdfPages.length} صفحة إلى Word (.docx)
                  </span>
                </button>
              )}
            </div>

            {/* Interactive Per-Page Classification Strip (click to toggle direct text vs OCR) */}
            <div className="space-y-1.5">
              <div className="text-[11px] text-[#5C6B65]">
                انقر على أي صفحة ضمن النطاق لتبديل وضعها فردياً بين «نصي مباشر أوفلاين» و «OCR
                بصري»:
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {selectedPdfPages.map((p) => {
                  const willUseOcr =
                    preprocess.forceVisualOcr ||
                    p.forceOcr ||
                    p.kind !== 'text_clean';
                  return (
                    <button
                      key={p.pageNumber}
                      type="button"
                      disabled={isRunning || preprocess.forceVisualOcr}
                      onClick={() => handleToggleSinglePageOcr(p.pageNumber)}
                      title={
                        p.kind === 'scanned'
                          ? 'صفحة ممسوحة ضوئياً (تحتاج OCR)'
                          : p.kind === 'text_garbled'
                            ? 'نص عربي متداخل الترميز (يُوصى بـ OCR)'
                            : 'صفحة نصية سليمة (انقر لفرض OCR إن لزم)'
                      }
                      className={`px-2 py-1 rounded-md border text-[11px] font-mono tabular-nums transition-colors ${
                        willUseOcr
                          ? p.kind === 'text_garbled'
                            ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                            : 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]'
                          : 'bg-[#F2F8F6] border-[#C5E2DA] text-[#0F5C4D]'
                      }`}
                    >
                      ص{p.pageNumber}: {willUseOcr ? 'OCR' : 'نصي'}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Standalone Image Queue Panel */}
        {!pdfFile && queuedImages.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-[#ECEFE9]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <div className="text-xs font-semibold text-[#18231F] tabular-nums">
                  صور الصفحات الجاهزة للتحويل ({queuedImages.length})
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-[#3B4A44] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoDownloadDocx}
                    disabled={isRunning}
                    onChange={(e) => setAutoDownloadDocx(e.target.checked)}
                    className="accent-[#0F5C4D] h-3.5 w-3.5"
                  />
                  <span>تنزيل Word (.docx) تلقائياً</span>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowComparePanel((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    showComparePanel
                      ? 'bg-[#F2F8F6] border-[#0F5C4D] text-[#0F5C4D]'
                      : 'bg-[#FFFFFF] border-[#D4DCD1] text-[#3B4A44] hover:border-[#0F5C4D]'
                  }`}
                >
                  <GitCompareArrows className="h-3.5 w-3.5" />
                  <span>مقارنة محرّكين</span>
                </button>
                {!isRunning && (
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#5C6B65] hover:text-[#991B1B]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>مسح</span>
                  </button>
                )}
                {isRunning ? (
                  <button
                    type="button"
                    onClick={handleCancelExtraction}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] hover:bg-[#FEE2E2]"
                  >
                    <span>إيقاف فوري وحفظ المستخرج</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartExtraction}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors"
                  >
                    <ScanText className="h-3.5 w-3.5" />
                    <span>تحويل الصور إلى Word (.docx)</span>
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-[#ECEFE9] border border-[#E1E5DF] rounded-lg bg-[#FFFFFF]">
              {queuedImages.map((img, idx) => (
                <div
                  key={`${img.name}-${img.size}-${idx}`}
                  className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[11px] text-[#7C8B84] w-5 text-center">
                      {idx + 1}
                    </span>
                    <FileImage className="h-4 w-4 text-[#0F5C4D] shrink-0" />
                    <span className="font-medium text-[#18231F] truncate">
                      {img.name}
                    </span>
                    <span className="text-[11px] text-[#7C8B84] tabular-nums shrink-0">
                      {(img.size / 1024).toFixed(0)} KB
                    </span>
                  </div>
                  {!isRunning && (
                    <button
                      type="button"
                      onClick={() =>
                        setQueuedImages((prev) =>
                          prev.filter((_, i) => i !== idx)
                        )
                      }
                      aria-label="حذف الصورة"
                      className="p-1 text-[#7C8B84] hover:text-[#991B1B]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Live Progress */}
        {isRunning && (
          <div className="space-y-1.5 pt-2">
            <div className="flex items-center justify-between text-xs text-[#3B4A44]">
              <span className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F5C4D]" />
                {progressText || 'جارٍ الاستخراج...'}
              </span>
              <span className="font-mono tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-1.5 w-full bg-[#ECEFE9] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0F5C4D] transition-all duration-300"
                style={{ width: `${Math.max(8, progressPct)}%` }}
              />
            </div>
          </div>
        )}

        {preferences.strictPrivacyMode && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534]">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#15803D]" />
            <div className="leading-relaxed">
              وضع الخصوصية الصارم مفعّل: الاستخراج محصور بالمحرّكات المحلية (Ollama / Python) ويُحظر أي إرسال سحابي إلى Google Gemini.
            </div>
          </div>
        )}

        {errorMessage && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="leading-relaxed">{errorMessage}</div>
          </div>
        )}
      </div>

      {/* 2-Engine Sample Page Comparison Section */}
      {showComparePanel && hasLoadedInput && enginesStatus && (
        <OcrComparisonPanel
          engines={enginesStatus.engines}
          defaultEngineA={selectedEngine}
          promptProfile="auto"
          enableFallback={
            preferences.strictPrivacyMode
              ? false
              : preferences.enableProviderFallback
          }
          strictPrivacyMode={preferences.strictPrivacyMode}
          sampleOptions={sampleOptions}
          onPrepareSampleFile={handlePrepareSampleFile}
          onAdoptEngine={(winnerId) => setSelectedEngine(winnerId)}
          onShowToast={onShowToast}
        />
      )}

      {/* Auto-Generated Word (.docx) Delivery Banner & Direct Review */}
      {results.length > 0 && (
        <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-lg bg-[#F2F8F6] border border-[#C5E2DA]">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-bold text-[#18231F]">
                <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0" />
                <h2>
                  {readyDocx
                    ? `تم تجهيز ملف Word تلقائياً: ${readyDocx.fileName}`
                    : 'النص العربي المستخرج جاهز للتحويل إلى Word'}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#4C5C56] tabular-nums">
                {readyDocx && (
                  <>
                    <span className="font-mono">
                      {(readyDocx.sizeBytes / 1024).toFixed(0)} KB
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span>{results.length} صفحة</span>
                <span aria-hidden="true">·</span>
                <span>{summary.words.toLocaleString('ar-EG')} كلمة</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#0F5C4D] font-medium">
                  {summary.diacritics.toLocaleString('ar-EG')} حركة تشكيل
                </span>
                {summary.directCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{summary.directCount} نصي أوفلاين</span>
                  </>
                )}
                {summary.ocrCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{summary.ocrCount} OCR بصري</span>
                  </>
                )}
                {summary.unclear > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#B45309] font-semibold">
                      {summary.unclear} موضع [غير واضح]
                    </span>
                  </>
                )}
                {readyDocx?.stale && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#B45309]">
                      تم تعديل النص (سيُحدّث الملف تلقائياً عند التحميل أو النقل)
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadWord}
                disabled={isBuildingDocx || isRunning}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#18231F] bg-[#FFFFFF] border border-[#CBD4C8] hover:border-[#0F5C4D] hover:text-[#0F5C4D] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>تحميل ملف Word (.docx)</span>
              </button>

              <button
                type="button"
                onClick={handleSendToWorkbench}
                disabled={isBuildingDocx || isRunning}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <span>نقل مباشر للمحرّر للتدقيق والتصحيح</span>
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {results.map((page, idx) => (
              <div
                key={page.id}
                className="border border-[#E1E5DF] rounded-lg overflow-hidden bg-[#FAFBF9]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-[#F1F3F0] border-b border-[#E1E5DF] text-xs">
                  <div className="flex items-center gap-2 font-semibold text-[#18231F] min-w-0">
                    <span>صفحة {page.pageNumber ?? idx + 1}</span>
                    <span aria-hidden="true" className="text-[#9AA5A0]">
                      ·
                    </span>
                    <span className="font-normal text-[#4C5C56] truncate max-w-[260px]">
                      {page.sourceMode === 'direct_text'
                        ? 'استخراج نصي مباشر (أوفلاين)'
                        : page.modelUsed}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5C6B65] tabular-nums">
                    <span>{page.wordCount} كلمة</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#0F5C4D]">
                      {page.diacriticsCount} تشكيل
                    </span>
                    {page.unclearCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#B45309] font-semibold">
                          {page.unclearCount} غير واضح
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      {(page.latencyMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                </div>
                <textarea
                  value={page.extractedText}
                  onChange={(e) => handleUpdatePageText(page.id, e.target.value)}
                  rows={Math.min(
                    18,
                    Math.max(6, page.extractedText.split('\n').length + 1)
                  )}
                  dir="rtl"
                  className="w-full p-4 bg-[#FFFFFF] font-arabic-book text-[16px] leading-[2] text-[#18231F] focus:outline-none resize-y"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
