'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  Eraser,
  Feather,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import {
  TashkeelEngineId,
  TashkeelEngineStatus,
  TashkeelLevel,
} from '@/lib/types';
import { triggerFileDownload } from '@/lib/report-export';
import {
  splitTextIntoTashkeelChunks,
  TASHKEEL_CHUNK_TARGET_CHARS,
  TASHKEEL_CLIENT_MAX_CHARS,
} from '@/lib/tashkeel-utils';

interface TashkeelViewProps {
  initialText?: string;
  initialTextVersion?: number;
  strictPrivacyMode?: boolean;
  onShowToast?: (type: 'success' | 'error', text: string) => void;
}

interface TashkeelErrorState {
  title: string;
  message: string;
  hint?: string;
  details?: string;
  httpStatus?: number;
}

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670]/g;

const SAMPLE_ARABIC_TEXT =
  'إن العلم نور يقذفه الله في قلب من يشاء، وقد حث الإسلام على طلب العلم والتفقه في الدين، كما قال تعالى: ﴿وَقُلْ رَبِّ زِدْنِي عِلْمًا﴾. وينبغي للباحث أن يتحرى الدقة والأمانة في نقل النصوص وتوثيق المصادر.';

const LEVEL_OPTIONS: Array<{
  id: TashkeelLevel;
  label: string;
  description: string;
}> = [
  {
    id: 'full',
    label: 'تشكيل كامل',
    description: 'ضبط جميع الحروف مع الإعراب والبنية الصرفية والشدّة',
  },
  {
    id: 'case_endings',
    label: 'أواخر الكلمات والإعراب',
    description: 'ضبط حركات الإعراب والبناء في أواخر الكلمات والشدّة',
  },
  {
    id: 'light',
    label: 'تشكيل تخفيفي (رفع اللبس)',
    description: 'تشكيل الكلمات الملتبسة والأفعال المبنية للمجهول فقط',
  },
];

function countArabicWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function countDiacritics(text: string): number {
  const matches = text.match(ARABIC_DIACRITICS_RE);
  return matches ? matches.length : 0;
}

export default function TashkeelView({
  initialText,
  initialTextVersion = 0,
  strictPrivacyMode = false,
  onShowToast,
}: TashkeelViewProps) {
  const [inputText, setInputText] = useState(initialText ?? '');
  const [outputText, setOutputText] = useState('');
  const [level, setLevel] = useState<TashkeelLevel>('full');
  const [protectQuranQuotes, setProtectQuranQuotes] = useState(true);
  const [protectMasoomQuotes, setProtectMasoomQuotes] = useState(false);
  const [selectedEngine, setSelectedEngine] = useState<TashkeelEngineId>(
    strictPrivacyMode ? 'qwen_ar_gec' : 'gemini'
  );

  const [engineStatus, setEngineStatus] = useState<TashkeelEngineStatus | null>(
    null
  );
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [chunkProgress, setChunkProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [errorState, setErrorState] = useState<TashkeelErrorState | null>(null);
  const [lastMeta, setLastMeta] = useState<{
    modelUsed: string;
    engineUsed: TashkeelEngineId;
    latencyMs: number;
    protectedQuranCount: number;
    protectedMasoomCount: number;
    unrestoredCount: number;
    chunkCount: number;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [syncedTextVersion, setSyncedTextVersion] = useState(initialTextVersion);
  const abortRef = useRef<AbortController | null>(null);

  if (initialTextVersion > 0 && initialTextVersion !== syncedTextVersion) {
    setSyncedTextVersion(initialTextVersion);
    if (typeof initialText === 'string') {
      setInputText(initialText);
      setOutputText('');
      setErrorState(null);
      setLastMeta(null);
    }
  }

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const parseStatusResponse = async (
    res: Response
  ): Promise<TashkeelEngineStatus | null> => {
    const raw = await res.text();
    if (!raw || raw.trimStart().startsWith('<')) return null;
    const data = JSON.parse(raw) as { status?: TashkeelEngineStatus };
    return res.ok && data.status ? data.status : null;
  };

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/tashkeel', { cache: 'no-store' });
      const status = await parseStatusResponse(res);
      if (status) {
        setEngineStatus(status);
      }
    } catch {
      // Non-blocking: user can still click Refresh or run diacritization
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/tashkeel', { cache: 'no-store' });
        const status = await parseStatusResponse(res);
        if (!cancelled && status) {
          setEngineStatus(status);
          if (status.qwenArGec.available) {
            setSelectedEngine('qwen_ar_gec');
          } else if (status.gemini.configured) {
            setSelectedEngine('gemini');
          }
        }
      } catch {
        // Non-blocking
      } finally {
        if (!cancelled) {
          setLoadingStatus(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const inputStats = useMemo(
    () => ({
      chars: inputText.length,
      words: countArabicWords(inputText),
      diacritics: countDiacritics(inputText),
    }),
    [inputText]
  );

  const outputStats = useMemo(
    () => ({
      chars: outputText.length,
      words: countArabicWords(outputText),
      diacritics: countDiacritics(outputText),
    }),
    [outputText]
  );

  const handleStripInputDiacritics = () => {
    if (!inputText) return;
    setInputText((prev) => prev.replace(ARABIC_DIACRITICS_RE, ''));
  };

  const handleLoadSample = () => {
    setInputText(SAMPLE_ARABIC_TEXT);
    setErrorState(null);
  };

  const handleClear = () => {
    setInputText('');
    setOutputText('');
    setErrorState(null);
    setLastMeta(null);
  };

  const handleCancelTashkeel = () => {
    abortRef.current?.abort();
  };

  const handleRunTashkeel = async () => {
    const trimmed = inputText.trim();
    if (!trimmed) {
      setErrorState({
        title: 'النص فارغ',
        message: 'يرجى كتابة أو لصق النص العربي المراد تشكيله أولاً.',
      });
      return;
    }

    if (strictPrivacyMode && selectedEngine === 'gemini') {
      setErrorState({
        title: 'الإرسال السحابي محظور',
        message:
          'تم حظر التشكيل السحابي عبر Google Gemini لأن «وضع الخصوصية الصارم (محلي فقط)» مفعّل. اختر محرّك Qwen-Ar-GEC المحلي أو عطّل الوضع من «إعدادات المحرّك».',
        httpStatus: 403,
      });
      return;
    }

    const chunks = splitTextIntoTashkeelChunks(
      trimmed,
      TASHKEEL_CHUNK_TARGET_CHARS
    );
    if (chunks.length === 0) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsProcessing(true);
    setErrorState(null);
    setChunkProgress({ current: 1, total: chunks.length });

    const outChunks: string[] = [];
    let totalLatencyMs = 0;
    let totalProtectedQuran = 0;
    let totalProtectedMasoom = 0;
    let totalUnrestored = 0;
    let resolvedModel = selectedEngine === 'qwen_ar_gec' ? 'qwen-ar-gec' : 'gemini';
    let resolvedEngine: TashkeelEngineId = selectedEngine;

    try {
      for (let i = 0; i < chunks.length; i++) {
        if (controller.signal.aborted) break;
        setChunkProgress({ current: i + 1, total: chunks.length });

        const res = await fetch('/api/tashkeel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text: chunks[i],
            level,
            protectQuranQuotes,
            protectMasoomQuotes,
            engine: selectedEngine,
            strictPrivacyMode,
          }),
        });

        const raw = await res.text();
        let data: {
          ok?: boolean;
          diacritizedText?: string;
          modelUsed?: string;
          engineUsed?: TashkeelEngineId;
          protectedQuranCount?: number;
          protectedMasoomCount?: number;
          unrestoredCount?: number;
          latencyMs?: number;
          error?: string;
          errorTitle?: string;
          errorHint?: string;
          errorDetails?: string;
          httpStatus?: number;
        } = {};

        try {
          data = raw ? JSON.parse(raw) : {};
        } catch {
          throw new Error('استجابة غير صالحة من خادم التشكيل.');
        }

        if (!res.ok || !data.diacritizedText) {
          if (outChunks.length > 0) {
            setOutputText(outChunks.join('\n\n'));
          }
          setErrorState({
            title:
              data.errorTitle ??
              `تعذّر إتمام التشكيل في الدفعة ${i + 1} من ${chunks.length} (HTTP ${res.status})`,
            message: data.error ?? 'حدث خطأ أثناء تشكيل النص.',
            hint: data.errorHint,
            details: data.errorDetails,
            httpStatus: data.httpStatus ?? res.status,
          });
          return;
        }

        outChunks.push(data.diacritizedText);
        totalLatencyMs += data.latencyMs ?? 0;
        totalProtectedQuran += data.protectedQuranCount ?? 0;
        totalProtectedMasoom += data.protectedMasoomCount ?? 0;
        totalUnrestored += data.unrestoredCount ?? 0;
        if (data.modelUsed) resolvedModel = data.modelUsed;
        if (data.engineUsed) resolvedEngine = data.engineUsed;

        // Progressive display for multi-chunk texts
        if (chunks.length > 1) {
          setOutputText(outChunks.join('\n\n'));
        }
      }

      if (controller.signal.aborted) {
        if (outChunks.length > 0) {
          setOutputText(outChunks.join('\n\n'));
          onShowToast?.(
            'success',
            `تم إيقاف التشكيل بعد إتمام ${outChunks.length} من ${chunks.length} دفعة.`
          );
        }
        return;
      }

      const finalOutput = outChunks.join('\n\n');
      setOutputText(finalOutput);
      setLastMeta({
        modelUsed: resolvedModel,
        engineUsed: resolvedEngine,
        latencyMs: totalLatencyMs,
        protectedQuranCount: totalProtectedQuran,
        protectedMasoomCount: totalProtectedMasoom,
        unrestoredCount: totalUnrestored,
        chunkCount: chunks.length,
      });
      onShowToast?.(
        'success',
        chunks.length > 1
          ? `تم تشكيل النص بالكامل (${chunks.length} دفعات) عبر «${resolvedModel}».`
          : `تم تشكيل النص بنجاح عبر «${resolvedModel}».`
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (outChunks.length > 0) {
          setOutputText(outChunks.join('\n\n'));
        }
        onShowToast?.('success', 'تم إيقاف عملية التشكيل.');
        return;
      }
      setErrorState({
        title: 'تعذّر الاتصال بخدمة التشكيل',
        message:
          err instanceof Error
            ? err.message
            : 'حدث خطأ غير متوقع أثناء إرسال طلب التشكيل.',
      });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsProcessing(false);
      setChunkProgress(null);
    }
  };

  const handleCopyOutput = async () => {
    if (!outputText) return;
    try {
      await navigator.clipboard.writeText(outputText);
      setCopied(true);
      onShowToast?.('success', 'تم نسخ النص المشكول إلى الحافظة.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onShowToast?.('error', 'تعذّر النسخ التلقائي؛ يمكنك التحديد والنسخ يدوياً.');
    }
  };

  const handleDownloadTxt = () => {
    if (!outputText) return;
    const blob = new Blob([outputText], { type: 'text/plain;charset=utf-8' });
    triggerFileDownload(blob, 'النص_المشكول_مدقق.txt');
    onShowToast?.('success', 'تم تنزيل النص المشكول بصيغة .txt.');
  };

  const qwenStatus = engineStatus?.qwenArGec;
  const geminiStatus = engineStatus?.gemini;

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-10">
      {/* Header Banner */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2">
            <Feather className="h-5 w-5 text-[#0F5C4D]" />
            <h1 className="font-arabic-book text-2xl font-bold text-[#18231F] leading-snug">
              التشكيل وإعراب النصوص العربية (Qwen-Ar-GEC)
            </h1>
          </div>
          <p className="text-xs text-[#4C5C56] leading-relaxed">
            ضبط النصوص العربية بالتشكيل الكامل أو أواخر الإعراب باستخدام أداة{' '}
            <span className="font-mono font-semibold text-[#18231F]">
              Qwen-Ar-GEC
            </span>{' '}
            المحلية عبر Ollama، مع حماية حرفية للآيات القرآنية داخل ﴿ ﴾ دون تغيير أي
            كلمة من أصل النص.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchStatus()}
          disabled={loadingStatus}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`}
          />
          <span>تحديث حالة المحرّك</span>
        </button>
      </div>

      {strictPrivacyMode && (
        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534]">
          <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#15803D]" />
          <div className="leading-relaxed">
            وضع الخصوصية الصارم مفعّل: التشكيل محصور بالمحرّك المحلي (Qwen-Ar-GEC) ويُحظر أي إرسال سحابي إلى Google Gemini.
          </div>
        </div>
      )}

      {/* Engine Selector Row: Qwen-Ar-GEC (Primary) + Optional Gemini Backup */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <button
          type="button"
          onClick={() => setSelectedEngine('qwen_ar_gec')}
          className={`p-4 rounded-xl border text-right transition-colors flex flex-col justify-between gap-2.5 ${
            selectedEngine === 'qwen_ar_gec'
              ? 'border-[#0F5C4D] bg-[#F2F8F6]'
              : 'border-[#E1E5DF] bg-[#FFFFFF] hover:border-[#B8D7CE]'
          }`}
        >
          <div className="flex items-start justify-between gap-2 w-full">
            <div className="space-y-0.5 min-w-0">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#18231F]">
                <Cpu className="h-3.5 w-3.5 text-[#0F5C4D] shrink-0" />
                <span>Qwen-Ar-GEC (محرّك التشكيل الرئيسي عبر Ollama)</span>
              </div>
              <div className="text-[11px] font-mono text-[#5C6B65] truncate">
                {loadingStatus
                  ? '...'
                  : `${qwenStatus?.model ?? 'qwen-ar-gec'} · ${qwenStatus?.endpointHost ?? 'localhost:11434'}`}
              </div>
            </div>
            {selectedEngine === 'qwen_ar_gec' && (
              <span className="text-[11px] font-semibold text-[#0F5C4D] shrink-0">
                مُفعّل
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E1E5DF]/70 text-[11px] w-full">
            {loadingStatus ? (
              <span className="text-[#5C6B65]">جارٍ فحص Qwen-Ar-GEC على Ollama...</span>
            ) : qwenStatus?.available ? (
              <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>متصل والنموذج جاهز محلياً (مجاني 100%)</span>
              </span>
            ) : qwenStatus?.ollamaReachable ? (
              <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>Ollama يعمل — ثبّت نموذج qwen-ar-gec</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>Ollama غير مشغّل محلياً (localhost:11434)</span>
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSelectedEngine('gemini')}
          className={`p-4 rounded-xl border text-right transition-colors flex flex-col justify-between gap-2.5 ${
            selectedEngine === 'gemini'
              ? 'border-[#0F5C4D] bg-[#F2F8F6]'
              : 'border-[#E1E5DF] bg-[#FFFFFF] hover:border-[#B8D7CE]'
          }`}
        >
          <div className="flex items-start justify-between gap-2 w-full">
            <div className="space-y-0.5 min-w-0">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#18231F]">
                <Sparkles className="h-3.5 w-3.5 text-[#0F5C4D] shrink-0" />
                <span>Google Gemini (خيار سحابي بديل عند غياب Ollama)</span>
              </div>
              <div className="text-[11px] font-mono text-[#5C6B65] truncate">
                {loadingStatus
                  ? '...'
                  : `${geminiStatus?.model ?? 'gemini-4-hydrogen'} · ${geminiStatus?.endpointHost ?? 'generativelanguage.googleapis.com'}`}
              </div>
            </div>
            {selectedEngine === 'gemini' && (
              <span className="text-[11px] font-semibold text-[#0F5C4D] shrink-0">
                مُفعّل
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E1E5DF]/70 text-[11px] w-full">
            {loadingStatus ? (
              <span className="text-[#5C6B65]">جارٍ فحص حالة الخادم...</span>
            ) : geminiStatus?.configured ? (
              <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>مهيّأ على الخادم وجاهز للتشكيل</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>غير مهيّأ على الخادم</span>
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Controls Bar: Level + Quran Protection + Run */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[#18231F] ml-1">
            مستوى التشكيل:
          </span>
          <div className="inline-flex flex-wrap items-center p-0.5 bg-[#F1F3F0] rounded-lg border border-[#E1E5DF]">
            {LEVEL_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                title={opt.description}
                onClick={() => setLevel(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  level === opt.id
                    ? 'bg-[#FFFFFF] text-[#0F5C4D] font-semibold shadow-xs'
                    : 'text-[#5C6B65] hover:text-[#18231F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E1E5DF] bg-[#FAFBF9] text-xs font-medium text-[#18231F] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={protectQuranQuotes}
              onChange={(e) => setProtectQuranQuotes(e.target.checked)}
              className="accent-[#0F5C4D] h-3.5 w-3.5"
            />
            <ShieldCheck className="h-3.5 w-3.5 text-[#0F5C4D]" />
            <span>حماية الآيات ﴿ ﴾ حرفياً</span>
          </label>

          <label
            title="فعّل هذا الخيار إذا كانت نصوص المعصومين « » مشكولة مسبقاً ولا تريد تعديل حركاتها"
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E1E5DF] bg-[#FAFBF9] text-xs font-medium text-[#18231F] cursor-pointer select-none"
          >
            <input
              type="checkbox"
              checked={protectMasoomQuotes}
              onChange={(e) => setProtectMasoomQuotes(e.target.checked)}
              className="accent-[#0F5C4D] h-3.5 w-3.5"
            />
            <ShieldCheck className="h-3.5 w-3.5 text-[#0F5C4D]" />
            <span>حماية نصوص المعصومين « »</span>
          </label>
        </div>

        <div className="flex items-center gap-2">
          {isProcessing && (
            <button
              type="button"
              onClick={handleCancelTashkeel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] hover:bg-[#FEE2E2] transition-colors whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5 shrink-0" />
              <span>إيقاف</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleRunTashkeel}
            disabled={isProcessing || !inputText.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-55 transition-colors whitespace-nowrap"
          >
            {isProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
            ) : (
              <Feather className="h-4 w-4 shrink-0" />
            )}
            <span>
              {isProcessing
                ? chunkProgress && chunkProgress.total > 1
                  ? `جارٍ التشكيل (الدفعة ${chunkProgress.current} من ${chunkProgress.total})...`
                  : 'جارٍ تشكيل النص...'
                : selectedEngine === 'qwen_ar_gec'
                  ? 'تشكيل النص عبر Qwen-Ar-GEC'
                  : 'تشكيل النص عبر Gemini'}
            </span>
          </button>
        </div>
      </div>

      {/* Error Box */}
      {errorState && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#991B1B] space-y-1.5">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorState.title}</span>
          </div>
          <p className="leading-relaxed">{errorState.message}</p>
          {errorState.hint && (
            <p className="text-[11px] text-[#7F1D1D]">{errorState.hint}</p>
          )}
          {errorState.details && (
            <pre
              dir="ltr"
              className="mt-1.5 rounded bg-[#FFFFFF]/80 border border-[#FECACA] px-2.5 py-1.5 font-mono text-[11px] text-[#7F1D1D] whitespace-pre-wrap break-words"
            >
              {errorState.details}
            </pre>
          )}
        </div>
      )}

      {/* Two-Column RTL Input / Output Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Input Card */}
        <section className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E1E5DF] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#18231F]">
                النص العربي المطلوب تشكيله
              </span>
              <span className="text-[11px] text-[#5C6B65] tabular-nums">
                ({inputStats.words.toLocaleString('ar-EG')} كلمة ·{' '}
                {inputStats.chars.toLocaleString('ar-EG')} حرف
                {inputStats.chars > TASHKEEL_CHUNK_TARGET_CHARS
                  ? ` · يُقسَّم تلقائياً إلى ${splitTextIntoTashkeelChunks(inputText, TASHKEEL_CHUNK_TARGET_CHARS).length} دفعات`
                  : ''}
                )
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleLoadSample}
                className="px-2.5 py-1 rounded-md text-[11px] font-medium text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] transition-colors"
              >
                نص تجريبي
              </button>
              <button
                type="button"
                onClick={handleStripInputDiacritics}
                disabled={inputStats.diacritics === 0}
                title="إزالة الحركات الموجودة من النص المُدخل"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] disabled:opacity-45 transition-colors"
              >
                <Eraser className="h-3 w-3" />
                <span>إزالة التشكيل</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={!inputText && !outputText}
                title="مسح الحقول"
                className="p-1.5 rounded-md text-[#7C8B84] hover:text-[#991B1B] hover:bg-[#FEF2F2] disabled:opacity-40 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            maxLength={TASHKEEL_CLIENT_MAX_CHARS}
            dir="rtl"
            lang="ar"
            rows={11}
            placeholder="الصق أو اكتب الفقرة أو الفصل العربي هنا لتشكيله (يُقسَّم النص الطويل تلقائياً إلى دفعات)..."
            className="w-full flex-1 p-5 font-arabic-book text-lg leading-[2.2] text-[#18231F] bg-[#FFFFFF] resize-y focus:outline-none placeholder:text-[#9AA5A0]"
          />
        </section>

        {/* Output Card */}
        <section className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E1E5DF] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#18231F]">
                النص المشكول (النتيجة)
              </span>
              {outputText && (
                <span className="text-[11px] text-[#0F5C4D] font-semibold tabular-nums">
                  ({outputStats.diacritics.toLocaleString('ar-EG')} حركة)
                </span>
              )}
              {lastMeta && (
                <span className="text-[11px] font-mono text-[#5C6B65]">
                  {lastMeta.modelUsed} · {lastMeta.latencyMs}ms
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyOutput()}
                disabled={!outputText}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] disabled:opacity-45 transition-colors"
              >
                {copied ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadTxt}
                disabled={!outputText}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] disabled:opacity-45 transition-colors"
              >
                <Download className="h-3 w-3" />
                <span>تنزيل .txt</span>
              </button>
            </div>
          </div>

          <div
            dir="rtl"
            lang="ar"
            className="flex-1 p-5 min-h-[290px] font-arabic-book text-xl leading-[2.4] text-[#18231F] whitespace-pre-wrap break-words bg-[#FCFDFB]"
          >
            {isProcessing ? (
              <div className="h-full min-h-[240px] flex flex-col items-center justify-center gap-2.5 text-xs text-[#5C6B65]">
                <Loader2 className="h-6 w-6 animate-spin text-[#0F5C4D]" />
                <span>
                  جارٍ ضبط حركات التشكيل والإعراب عبر{' '}
                  {selectedEngine === 'qwen_ar_gec' ? 'Qwen-Ar-GEC' : 'Gemini'}...
                </span>
              </div>
            ) : outputText ? (
              outputText
            ) : (
              <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center gap-2 text-xs text-[#7C8B84]">
                <Feather className="h-7 w-7 opacity-40 text-[#0F5C4D]" />
                <p>سيظهر النص المشكول هنا فور الضغط على زر «تشكيل النص».</p>
              </div>
            )}
          </div>

          {lastMeta &&
            (lastMeta.protectedQuranCount > 0 ||
              lastMeta.protectedMasoomCount > 0 ||
              lastMeta.unrestoredCount > 0) && (
              <div className="px-4 py-2 border-t border-[#E1E5DF] bg-[#F2F8F6] text-[11px] text-[#0F5C4D] flex flex-wrap items-center gap-x-3 gap-y-1">
                {(lastMeta.protectedQuranCount > 0 ||
                  lastMeta.protectedMasoomCount > 0) && (
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      تمّت الحماية الحرفية لـ{' '}
                      {lastMeta.protectedQuranCount > 0
                        ? `${lastMeta.protectedQuranCount} موضع قرآني ﴿ ﴾`
                        : ''}
                      {lastMeta.protectedQuranCount > 0 &&
                      lastMeta.protectedMasoomCount > 0
                        ? ' و'
                        : ''}
                      {lastMeta.protectedMasoomCount > 0
                        ? `${lastMeta.protectedMasoomCount} نص معصوم « »`
                        : ''}
                      .
                    </span>
                  </span>
                )}
                {lastMeta.unrestoredCount > 0 && (
                  <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      تنبيه: تعذّرت استعادة {lastMeta.unrestoredCount} رمز محمي — راجع
                      النص الناتج.
                    </span>
                  </span>
                )}
              </div>
            )}
        </section>
      </div>
    </div>
  );
}
