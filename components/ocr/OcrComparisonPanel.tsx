'use client';

import React, { useMemo, useState } from 'react';
import { diffWordsWithSpace } from 'diff';
import {
  AlertTriangle,
  CheckCircle2,
  GitCompareArrows,
  Loader2,
  Play,
} from 'lucide-react';
import {
  OcrEngineId,
  OcrEngineStatusItem,
  OcrPromptProfile,
} from '@/lib/types';

interface ComparisonSideResult {
  engineId: OcrEngineId;
  loading: boolean;
  error?: string;
  text?: string;
  modelUsed?: string;
  wordCount?: number;
  diacriticsCount?: number;
  unclearCount?: number;
  latencyMs?: number;
}

interface OcrComparisonPanelProps {
  engines: OcrEngineStatusItem[];
  defaultEngineA: OcrEngineId;
  promptProfile: OcrPromptProfile;
  enableFallback: boolean;
  strictPrivacyMode?: boolean;
  sampleOptions: Array<{ value: number; label: string }>;
  onPrepareSampleFile: (sampleValue: number) => Promise<File>;
  onAdoptEngine: (engineId: OcrEngineId) => void;
  onShowToast: (type: 'success' | 'error', text: string) => void;
}

export default function OcrComparisonPanel({
  engines,
  defaultEngineA,
  promptProfile,
  enableFallback,
  strictPrivacyMode = false,
  sampleOptions,
  onPrepareSampleFile,
  onAdoptEngine,
  onShowToast,
}: OcrComparisonPanelProps) {
  const [sampleIndex, setSampleIndex] = useState<number>(
    sampleOptions[0]?.value ?? 1
  );
  const [engineA, setEngineA] = useState<OcrEngineId>(defaultEngineA);
  const [engineB, setEngineB] = useState<OcrEngineId>(() => {
    const secondReady = engines.find(
      (e) => e.available && e.id !== defaultEngineA
    );
    if (secondReady) return secondReady.id;
    return defaultEngineA === 'ollama_qari' ? 'python_surya' : 'ollama_qari';
  });
  const [resultA, setResultA] = useState<ComparisonSideResult | null>(null);
  const [resultB, setResultB] = useState<ComparisonSideResult | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [isComparing, setIsComparing] = useState(false);

  const effectiveSampleValue = useMemo(() => {
    if (sampleOptions.some((o) => o.value === sampleIndex)) return sampleIndex;
    return sampleOptions[0]?.value ?? 1;
  }, [sampleOptions, sampleIndex]);

  const runSingleSide = async (
    targetEngine: OcrEngineId,
    preparedFile: File
  ): Promise<ComparisonSideResult> => {
    const formData = new FormData();
    formData.append('file', preparedFile);
    formData.append('engineId', targetEngine);
    formData.append('promptProfile', promptProfile);
    formData.append(
      'enableProviderFallback',
      String(strictPrivacyMode ? false : enableFallback)
    );
    formData.append('strictPrivacyMode', String(strictPrivacyMode));

    const res = await fetch('/api/ocr', {
      method: 'POST',
      body: formData,
    });

    const rawText = await res.text();
    let data: {
      error?: string;
      text?: string;
      modelUsed?: string;
      wordCount?: number;
      diacriticsCount?: number;
      unclearCount?: number;
      latencyMs?: number;
    } = {};

    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      return {
        engineId: targetEngine,
        loading: false,
        error: 'أعاد الخادم استجابة غير مكتملة.',
      };
    }

    if (!res.ok) {
      return {
        engineId: targetEngine,
        loading: false,
        error: data.error || 'تعذّر تشغيل هذا المحرّك على صفحة العيّنة.',
      };
    }

    return {
      engineId: targetEngine,
      loading: false,
      text: data.text ?? '',
      modelUsed: data.modelUsed ?? '',
      wordCount: data.wordCount ?? 0,
      diacriticsCount: data.diacriticsCount ?? 0,
      unclearCount: data.unclearCount ?? 0,
      latencyMs: data.latencyMs ?? 0,
    };
  };

  const handleRunComparison = async () => {
    if (sampleOptions.length === 0 || isComparing) return;
    setIsComparing(true);
    setResultA({ engineId: engineA, loading: true });
    setResultB({ engineId: engineB, loading: true });

    try {
      const sampleFile = await onPrepareSampleFile(effectiveSampleValue);
      const [sideA, sideB] = await Promise.all([
        runSingleSide(engineA, sampleFile),
        runSingleSide(engineB, sampleFile),
      ]);
      setResultA(sideA);
      setResultB(sideB);
      if (!sideA.error && !sideB.error) {
        onShowToast(
          'success',
          'اكتملت مقارنة المحرّكين على صفحة العيّنة؛ يمكنك فحص دقة التشكيل واعتماد الأفضل.'
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'تعذّر تجهيز صورة صفحة العيّنة للمقارنة.';
      setResultA({ engineId: engineA, loading: false, error: msg });
      setResultB({ engineId: engineB, loading: false, error: msg });
      onShowToast('error', msg);
    } finally {
      setIsComparing(false);
    }
  };

  const diffParts = useMemo(() => {
    if (!showDiff || !resultA?.text || !resultB?.text) return [];
    return diffWordsWithSpace(resultA.text, resultB.text);
  }, [showDiff, resultA, resultB]);

  const getEngineLabel = (id: OcrEngineId) =>
    engines.find((e) => e.id === id)?.label ?? id;

  return (
    <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#ECEFE9]">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#18231F]">
            <GitCompareArrows className="h-4 w-4 text-[#0F5C4D] shrink-0" />
            <h2>مقارنة محرّكين على صفحة عيّنة (قياس دقة التشكيل والبنية)</h2>
          </div>
          <p className="text-xs text-[#5C6B65]">
            اختبر نفس الصفحة المعالجة بدقة 300 DPI على محرّكين مختلفين (مثل Qari-OCR مقابل Surya
            OCR أو Nuqta مقابل Gemini) قبل تشغيل المستند بالكامل.
          </p>
        </div>

        {resultA?.text && resultB?.text && (
          <button
            type="button"
            onClick={() => setShowDiff((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
              showDiff
                ? 'bg-[#F2F8F6] border-[#0F5C4D] text-[#0F5C4D]'
                : 'bg-[#FFFFFF] border-[#D4DCD1] text-[#3B4A44] hover:border-[#0F5C4D]'
            }`}
          >
            {showDiff ? 'إخفاء الفروقات النصية' : 'إبراز الفروقات بين المحرّكين'}
          </button>
        )}
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <div className="space-y-1">
          <label className="block text-xs font-medium text-[#4C5C56]">
            صفحة العيّنة
          </label>
          <select
            value={effectiveSampleValue}
            onChange={(e) => setSampleIndex(Number(e.target.value))}
            disabled={isComparing}
            className="w-full px-3 py-2 rounded-lg border border-[#D4DCD1] bg-[#FFFFFF] text-xs text-[#18231F] focus:outline-none focus:border-[#0F5C4D]"
          >
            {sampleOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-medium text-[#4C5C56]">
            المحرّك الأول (أ)
          </label>
          <select
            value={engineA}
            onChange={(e) => setEngineA(e.target.value as OcrEngineId)}
            disabled={isComparing}
            className="w-full px-3 py-2 rounded-lg border border-[#D4DCD1] bg-[#FFFFFF] text-xs text-[#18231F] focus:outline-none focus:border-[#0F5C4D]"
          >
            {engines.map((eng) => (
              <option key={eng.id} value={eng.id}>
                {eng.shortLabel} ({eng.stateLabel})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-medium text-[#4C5C56]">
            المحرّك الثاني (ب)
          </label>
          <select
            value={engineB}
            onChange={(e) => setEngineB(e.target.value as OcrEngineId)}
            disabled={isComparing}
            className="w-full px-3 py-2 rounded-lg border border-[#D4DCD1] bg-[#FFFFFF] text-xs text-[#18231F] focus:outline-none focus:border-[#0F5C4D]"
          >
            {engines.map((eng) => (
              <option key={eng.id} value={eng.id}>
                {eng.shortLabel} ({eng.stateLabel})
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={handleRunComparison}
          disabled={isComparing || sampleOptions.length === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-55 transition-colors whitespace-nowrap"
        >
          {isComparing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>جارٍ المقارنة...</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" />
              <span>تشغيل المقارنة الآن</span>
            </>
          )}
        </button>
      </div>

      {/* Side-by-side comparison cards */}
      {(resultA || resultB) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
          {[
            { label: 'المحرّك (أ)', data: resultA },
            { label: 'المحرّك (ب)', data: resultB },
          ].map(({ label, data }) => {
            if (!data) return null;
            return (
              <div
                key={`${label}-${data.engineId}`}
                className="border border-[#E1E5DF] rounded-lg overflow-hidden bg-[#FAFBF9] flex flex-col"
              >
                <div className="px-3.5 py-2.5 bg-[#F1F3F0] border-b border-[#E1E5DF] flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#18231F] truncate">
                      {label}: {getEngineLabel(data.engineId)}
                    </div>
                    {!data.loading && !data.error && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#5C6B65] tabular-nums mt-0.5">
                        <span>{data.wordCount ?? 0} كلمة</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#0F5C4D] font-medium">
                          {data.diacriticsCount ?? 0} حركة تشكيل
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{data.unclearCount ?? 0} غير واضح</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">
                          {((data.latencyMs ?? 0) / 1000).toFixed(1)}s
                        </span>
                      </div>
                    )}
                  </div>

                  {!data.loading && !data.error && (
                    <button
                      type="button"
                      onClick={() => {
                        onAdoptEngine(data.engineId);
                        onShowToast(
                          'success',
                          `تم اعتماد «${getEngineLabel(data.engineId)}» كمحرّك OCR أساسي للمستند.`
                        );
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-[#0F5C4D] bg-[#FFFFFF] border border-[#C5E2DA] hover:bg-[#ECF6F3] transition-colors whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>اعتماد هذا المحرّك</span>
                    </button>
                  )}
                </div>

                <div className="p-3.5 flex-1">
                  {data.loading ? (
                    <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#5C6B65]">
                      <Loader2 className="h-4 w-4 animate-spin text-[#0F5C4D]" />
                      <span>جارٍ الاستخراج من الصفحة...</span>
                    </div>
                  ) : data.error ? (
                    <div className="flex items-start gap-2 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{data.error}</span>
                    </div>
                  ) : (
                    <pre
                      dir="rtl"
                      className="whitespace-pre-wrap font-arabic-book text-[15px] leading-[1.95] text-[#18231F] max-h-80 overflow-y-auto bg-[#FFFFFF] border border-[#ECEFE9] rounded-md p-3"
                    >
                      {data.text || 'لم يُستخرج نص من هذه الصفحة.'}
                    </pre>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional Word-Level Diff View */}
      {showDiff && diffParts.length > 0 && (
        <div className="border border-[#E1E5DF] rounded-lg p-4 bg-[#FAFBF9] space-y-2">
          <div className="text-xs font-semibold text-[#18231F]">
            المقارنة التفصيلية (الأحمر: في المحرّك أ فقط · الأخضر: في المحرّك ب فقط)
          </div>
          <div
            dir="rtl"
            className="font-arabic-book text-[15px] leading-[2] text-[#18231F] whitespace-pre-wrap bg-[#FFFFFF] border border-[#ECEFE9] rounded-md p-3 max-h-72 overflow-y-auto"
          >
            {diffParts.map((part, idx) => (
              <span
                key={idx}
                className={
                  part.added
                    ? 'bg-[#DCFCE7] text-[#166534] px-0.5 rounded-xs'
                    : part.removed
                      ? 'bg-[#FEE2E2] text-[#991B1B] line-through px-0.5 rounded-xs'
                      : ''
                }
              >
                {part.value}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
