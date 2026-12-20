'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  BookMarked,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {
  AiErrorCode,
  AiProviderType,
  EnginePreferences,
  LateSourceCenturyThreshold,
  PreferredAiProvider,
  ReasoningDepth,
  ServerAiStatus,
} from '@/lib/types';
import {
  MAX_GLOSSARY_IMPORT_BYTES,
  PRESET_SCHOLARLY_GLOSSARY,
  clearAiResultCache,
  formatGlossaryExportText,
  getAiCacheStats,
  parseGlossaryImportText,
} from '@/lib/ai-efficiency';
import { triggerFileDownload } from '@/lib/report-export';

interface EngineSettingsViewProps {
  preferences: EnginePreferences;
  onUpdatePreferences: (partial: Partial<EnginePreferences>) => void;
  bookGlossary: string[];
  onUpdateBookGlossary: (terms: string[]) => void;
  onGoToEditor: () => void;
}

interface StatusFetchError {
  title: string;
  message: string;
  httpStatus?: number;
  errorCode?: AiErrorCode | string;
  hint?: string;
  details?: string;
}

interface ConnectionTestResult {
  ok: boolean;
  testedProvider: AiProviderType;
  latencyMs: number;
  message: string;
  httpStatus?: number;
  errorCode?: AiErrorCode | string;
  errorTitle?: string;
  errorHint?: string;
  errorDetails?: string;
}

async function parseJsonSafe<T>(res: Response): Promise<{ data: T | null; rawText: string }> {
  const rawText = await res.text();
  if (!rawText.trim()) {
    return { data: null, rawText: '' };
  }
  try {
    return { data: JSON.parse(rawText) as T, rawText };
  } catch {
    return { data: null, rawText };
  }
}

function formatProviderName(provider?: AiProviderType): string {
  if (provider === 'ollama_gec') return 'Qwen-Ar-GEC (Ollama محلي)';
  return 'Google Gemini (مجاني)';
}

export default function EngineSettingsView({
  preferences,
  onUpdatePreferences,
  bookGlossary,
  onUpdateBookGlossary,
  onGoToEditor,
}: EngineSettingsViewProps) {
  const [serverStatus, setServerStatus] = useState<ServerAiStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState<StatusFetchError | null>(null);
  const [testingTarget, setTestingTarget] = useState<PreferredAiProvider | null>(null);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  const [newGlossaryInput, setNewGlossaryInput] = useState('');
  const [cacheStats, setCacheStats] = useState<{ count: number; maxEntries: number }>({
    count: 0,
    maxEntries: 400,
  });
  const [cacheClearedNotice, setCacheClearedNotice] = useState(false);

  const requestServerStatus = useCallback(
    async (
      provider: PreferredAiProvider
    ): Promise<{ status?: ServerAiStatus; error?: StatusFetchError }> => {
      const maxAttempts = 3;
      let lastError: StatusFetchError | undefined;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const res = await fetch(
            `/api/ai-config?provider=${encodeURIComponent(provider)}`,
            { cache: 'no-store' }
          );
          const { data, rawText } = await parseJsonSafe<{
            status?: ServerAiStatus;
            error?: string;
            errorCode?: AiErrorCode | string;
            errorTitle?: string;
            errorHint?: string;
            httpStatus?: number;
            details?: string;
          }>(res);

          if (!res.ok) {
            lastError = {
              title: data?.errorTitle ?? `تعذّر جلب حالة إعدادات الخادم (HTTP ${res.status})`,
              message:
                data?.error ??
                `أعاد الخادم رمز الحالة ${res.status} أثناء فحص حالة المحرّكات المتاحة.`,
              httpStatus: data?.httpStatus ?? res.status,
              errorCode: data?.errorCode,
              hint:
                data?.errorHint ??
                'تحقّق من تشغيل الخادم المحلي وإعدادات البيئة ثم اضغط «تحديث الحالة».',
              details:
                data?.details ??
                (rawText && !data ? rawText.slice(0, 260) : undefined),
            };
            const isTransient = res.status === 502 || res.status === 503 || res.status === 504;
            if (isTransient && attempt < maxAttempts - 1) {
              await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)));
              continue;
            }
            return { error: lastError };
          }

          if (!data?.status) {
            return {
              error: {
                title: 'استجابة حالة غير مكتملة من الخادم',
                message:
                  'أعاد مسار /api/ai-config استجابة لا تحتوي على بيانات حالة المحرّكات.',
                httpStatus: res.status,
                errorCode: 'FORMAT_ERROR',
                details: rawText ? rawText.slice(0, 260) : undefined,
              },
            };
          }

          return { status: data.status };
        } catch (err) {
          const detail = err instanceof Error ? err.message : undefined;
          lastError = {
            title: 'تعذّر الاتصال بخادم التطبيق لجلب الحالة',
            message:
              'فشل الاتصال بمسار /api/ai-config لمعرفة حالة المحرّكات المهيّأة (هذا خطأ في جلب الحالة وليس نتيجة اختبار المحرّك الذكي).',
            errorCode: 'NETWORK_ERROR',
            hint: 'تأكّد من تشغيل خادم التطبيق ثم أعد المحاولة.',
            details: detail,
          };
          if (attempt < maxAttempts - 1) {
            await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)));
            continue;
          }
        }
      }

      return { error: lastError };
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const outcome = await requestServerStatus(preferences.preferredProvider);
      if (cancelled) return;
      if (outcome.status) {
        setServerStatus(outcome.status);
        setStatusError(null);
      } else if (outcome.error) {
        setStatusError(outcome.error);
      }
      setCacheStats(getAiCacheStats());
      setLoadingStatus(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [requestServerStatus, preferences.preferredProvider]);

  const handleRefreshStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError(null);
    setCacheStats(getAiCacheStats());
    const outcome = await requestServerStatus(preferences.preferredProvider);
    if (outcome.status) {
      setServerStatus(outcome.status);
      setStatusError(null);
    } else if (outcome.error) {
      setStatusError(outcome.error);
    }
    setLoadingStatus(false);
  }, [requestServerStatus, preferences.preferredProvider]);

  const handleTestConnection = async (target: PreferredAiProvider) => {
    setTestingTarget(target);
    setTestResult(null);
    const fallbackProvider: AiProviderType =
      target === 'ollama_gec' ? 'ollama_gec' : 'gemini';
    try {
      const res = await fetch('/api/ai-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ provider: target }),
      });
      const { data, rawText } = await parseJsonSafe<{
        ok?: boolean;
        error?: string;
        testedProvider?: AiProviderType;
        latencyMs?: number;
        message?: string;
        status?: ServerAiStatus;
        httpStatus?: number;
        errorCode?: AiErrorCode | string;
        errorTitle?: string;
        errorHint?: string;
        errorDetails?: string;
        details?: string;
      }>(res);

      if (data?.status) {
        setServerStatus(data.status);
        setStatusError(null);
      }

      if (!data) {
        setTestResult({
          ok: false,
          testedProvider: fallbackProvider,
          latencyMs: 0,
          httpStatus: res.status,
          errorCode: 'FORMAT_ERROR',
          errorTitle: `استجابة غير صالحة أثناء اختبار الاتصال (HTTP ${res.status})`,
          message: 'أعاد الخادم استجابة غير قابلة للقراءة كـ JSON أثناء اختبار الاتصال.',
          errorHint: 'تحقّق من سجلات الخادم أو أعد تشغيل خادم التطوير ثم أعد الاختبار.',
          errorDetails: rawText ? rawText.slice(0, 320) : `HTTP ${res.status} (empty body)`,
        });
        return;
      }

      setTestResult({
        ok: Boolean(data.ok),
        testedProvider: data.testedProvider ?? fallbackProvider,
        latencyMs: data.latencyMs ?? 0,
        httpStatus: data.httpStatus ?? res.status,
        errorCode: data.errorCode,
        errorTitle: data.errorTitle,
        errorHint: data.errorHint,
        errorDetails: data.errorDetails ?? data.details,
        message:
          data.message ?? data.error ?? 'تعذّر قراءة نتيجة اختبار الاتصال.',
      });
    } catch (err) {
      setTestResult({
        ok: false,
        testedProvider: fallbackProvider,
        latencyMs: 0,
        errorCode: 'NETWORK_ERROR',
        errorTitle: 'تعذّر الوصول إلى مسار اختبار الاتصال',
        message: 'فشل إرسال طلب اختبار الاتصال إلى الخادم المحلي (/api/ai-config).',
        errorHint: 'تأكّد من عمل خادم التطبيق واتصال الشبكة المحلية ثم أعد المحاولة.',
        errorDetails: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setTestingTarget(null);
    }
  };

  const handleClearAiCache = () => {
    clearAiResultCache();
    setCacheStats(getAiCacheStats());
    setCacheClearedNotice(true);
    setTimeout(() => setCacheClearedNotice(false), 2500);
  };

  const handleAddGlossaryTerms = (e: React.FormEvent) => {
    e.preventDefault();
    const parts = newGlossaryInput
      .split(/[\n،,;]+/)
      .map((item) => item.trim())
      .filter((item) => item.length >= 2);
    if (parts.length === 0) return;

    const merged = [...bookGlossary];
    const seen = new Set(merged);
    for (const term of parts) {
      if (!seen.has(term)) {
        seen.add(term);
        merged.push(term);
      }
    }
    onUpdateBookGlossary(merged);
    setNewGlossaryInput('');
  };

  const handleRemoveGlossaryTerm = (termToRemove: string) => {
    onUpdateBookGlossary(bookGlossary.filter((term) => term !== termToRemove));
  };

  const glossaryFileInputRef = useRef<HTMLInputElement>(null);
  const [glossaryNotice, setGlossaryNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const handleAddScholarlyPreset = () => {
    const merged = [...bookGlossary];
    const seen = new Set(merged);
    for (const term of PRESET_SCHOLARLY_GLOSSARY) {
      if (!seen.has(term)) {
        seen.add(term);
        merged.push(term);
      }
    }
    onUpdateBookGlossary(merged);
    setGlossaryNotice({
      type: 'success',
      text: 'تمت إضافة المصطلحات الحوزوية الشائعة إلى معجم الكتاب.',
    });
  };

  const handleExportGlossary = () => {
    if (bookGlossary.length === 0) return;
    const text = formatGlossaryExportText(bookGlossary);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    triggerFileDownload(blob, 'معجم_الكتاب_مدقق.txt');
    setGlossaryNotice({
      type: 'success',
      text: `تم تصدير ${bookGlossary.length} مصطلحاً إلى ملف نصي قابل للمشاركة بين أعضاء فريق التحقيق.`,
    });
  };

  const handleImportGlossaryFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_GLOSSARY_IMPORT_BYTES) {
      setGlossaryNotice({
        type: 'error',
        text: 'حجم ملف المعجم يتجاوز الحد المسموح به (512 كيلوبايت).',
      });
      return;
    }

    try {
      const content = await file.text();
      const imported = parseGlossaryImportText(content);
      if (imported.length === 0) {
        setGlossaryNotice({
          type: 'error',
          text: 'لم يُعثر على مصطلحات صالحة داخل الملف (يدعم ملفات .txt و .json).',
        });
        return;
      }
      const beforeCount = bookGlossary.length;
      const merged = [...bookGlossary, ...imported];
      onUpdateBookGlossary(merged);
      setGlossaryNotice({
        type: 'success',
        text: `تم استيراد ${imported.length} مصطلحاً من «${file.name}» ودمجها مع المعجم الحالي (${beforeCount} سابقاً).`,
      });
    } catch {
      setGlossaryNotice({
        type: 'error',
        text: 'تعذّر قراءة ملف المعجم. تأكّد من ترميز UTF-8.',
      });
    }
  };

  const ollamaGecInfo = serverStatus?.providers.ollama_gec;
  const geminiInfo = serverStatus?.providers.gemini;

  const effectiveDefault = serverStatus?.defaultProvider ?? 'gemini';

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-10">
      {/* Page Header */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h1 className="font-arabic-book text-2xl font-bold text-[#18231F] leading-snug">
            إعدادات محرّك التدقيق، Qwen-Ar-GEC، ومعجم الكتاب
          </h1>
          <p className="text-xs text-[#4C5C56] leading-relaxed">
            تشغيل مجاني 100% بالكامل: محرّك قواعد قطعي وإملائي أوفلاين، ونموذج{' '}
            <span className="font-mono font-semibold text-[#18231F]">Qwen-Ar-GEC</span> المحلي
            عبر Ollama، أو Google Gemini المجاني، مع التصفية الذكية والذاكرة المؤقتة المحلية
            ومعجم مصطلحات الكتاب لتقليص الأخطاء الكاذبة.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToEditor}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors whitespace-nowrap"
        >
          <span>العودة إلى محرّر المستندات</span>
        </button>
      </div>

      {/* Section 1: Operating Mode, Smart Triage, Cache & Linguistic Preferences */}
      <section className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E1E5DF] bg-[#FAFBF9] flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-[#0F5C4D]" />
          <h2 className="text-sm font-bold text-[#18231F]">
            01. وضع التشغيل، التصفية الذكية، والذاكرة المؤقتة
          </h2>
        </div>

        <div className="p-6 space-y-6">
          {/* Offline vs Hybrid Mode Selector */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[#18231F]">
              وضع تشغيل محرّر المستندات
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => onUpdatePreferences({ useAiProofreading: false })}
                className={`p-4 rounded-lg border text-right transition-colors space-y-1.5 ${
                  !preferences.useAiProofreading
                    ? 'border-[#0F5C4D] bg-[#F2F8F6]'
                    : 'border-[#E1E5DF] bg-[#FFFFFF] hover:bg-[#FAFBF9]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-[#18231F]">
                    <WifiOff className="h-4 w-4 text-[#0F5C4D]" />
                    <span>الوضع غير المتصل (القواعد المحلية + الإملاء الأوفلاين)</span>
                  </span>
                  {!preferences.useAiProofreading && (
                    <span className="text-[11px] font-semibold text-[#0F5C4D]">مُفعّل</span>
                  )}
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  يعمل 100% بدون إنترنت: القواعد القطعية، تصحيح الأخطاء الإملائية والمطبعية
                  الشائعة، قواعد الهوامش، وجدول المصادر — مع بقاء أزرار الذكاء الاصطناعي الموضعية
                  على الفقرة المختارة متاحة عند الحاجة فقط.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onUpdatePreferences({ useAiProofreading: true })}
                className={`p-4 rounded-lg border text-right transition-colors space-y-1.5 ${
                  preferences.useAiProofreading
                    ? 'border-[#0F5C4D] bg-[#F2F8F6]'
                    : 'border-[#E1E5DF] bg-[#FFFFFF] hover:bg-[#FAFBF9]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-[#18231F]">
                    <Sparkles className="h-4 w-4 text-[#0F5C4D]" />
                    <span>الوضع الهجين (القواعد المحلية + الذكاء الاصطناعي المجاني)</span>
                  </span>
                  {preferences.useAiProofreading && (
                    <span className="text-[11px] font-semibold text-[#0F5C4D]">مُفعّل</span>
                  )}
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  ينفّذ القواعد القطعية أولاً محلياً، ثم يُرسل الفقرات النثرية المؤهلة فقط (بعد
                  التصفية الذكية وفحص الذاكرة المؤقتة) إلى المزوّد المجاني المختار أدناه.
                </p>
              </button>
            </div>
          </div>

          {/* Granular Linguistic & Efficiency Toggles */}
          <div className="divide-y divide-[#ECEFE9] border-t border-[#ECEFE9] pt-2">
            <label className="py-3.5 flex items-start justify-between gap-4 cursor-pointer">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#18231F]">
                  التصفية الذكية للفقرات قبل الإرسال للذكاء الاصطناعي (Smart Triage)
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  يستبعد العناوين القصيرة، والفقرات المحصورة بالكامل في الآيات ﴿ ﴾ أو الروايات « »،
                  والهوامش القياسية السليمة تلقائياً — مما يوفر 50% إلى 70% من الطلبات ويمنع
                  الانتظار وحدّ الطلبات المجاني (429).
                </p>
              </div>
              <input
                type="checkbox"
                checked={preferences.enableSmartTriage}
                onChange={(e) =>
                  onUpdatePreferences({ enableSmartTriage: e.target.checked })
                }
                className="accent-[#0F5C4D] h-4 w-4 mt-1 shrink-0"
              />
            </label>

            <div className="py-3.5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#18231F]">
                  <Database className="h-3.5 w-3.5 text-[#0F5C4D]" />
                  <span>الذاكرة المؤقتة المحلية لنتائج التدقيق (توفير الطلبات المكرّرة)</span>
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed tabular-nums">
                  تُحفظ نتائج الفقرات المدقّقة محلياً في متصفحك (لمدة 14 يوماً) فتعود الفقرات غير
                  المعدّلة فوراً بصفر طلبات. المخزّن حالياً:{' '}
                  <strong className="text-[#18231F]">{cacheStats.count}</strong> من{' '}
                  {cacheStats.maxEntries} فقرة.
                  {cacheClearedNotice && (
                    <span className="mr-2 font-semibold text-[#15803D]">
                      تم تفريغ الذاكرة المؤقتة.
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={cacheStats.count === 0}
                onClick={handleClearAiCache}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#B91C1C] hover:text-[#B91C1C] disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>مسح الذاكرة المؤقتة</span>
              </button>
            </div>

            <label className="py-3.5 flex items-start justify-between gap-4 cursor-pointer">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#18231F]">
                  تفعيل الذكاء الاصطناعي في «فحص الصرف والنحو» المستقل (الطبقة الثانية)
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  يعمل الفحص الصرفي والنحوي دائماً عبر الطبقة الأولى المحلية (أوفلاين) فوراً، وعند
                  تفعيل هذا الخيار تُضاف الطبقة الثانية عبر{' '}
                  <span className="font-mono">Qwen-Ar-GEC</span> أو Gemini لرصد الإعراب والأوزان
                  كتنبيهات غير إتلافية قابلة للتضمين كـ Word Comments.
                </p>
              </div>
              <input
                type="checkbox"
                checked={preferences.grammarAuditUseAi}
                onChange={(e) =>
                  onUpdatePreferences({ grammarAuditUseAi: e.target.checked })
                }
                className="accent-[#1D4ED8] h-4 w-4 mt-1 shrink-0"
              />
            </label>

            <label className="py-3.5 flex items-start justify-between gap-4 cursor-pointer">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#18231F]">
                  حماية الآيات القرآنية ﴿ ﴾ والروايات « » في فحص الصرف والنحو (الطبقة الثالثة)
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  يستثني النصوص المحصورة داخل ﴿ ﴾ و« » تماماً من تنبيهات الصرف والنحو لمنع
                  التنبيهات الكاذبة على الآيات والروايات، مع احترام تعدد الوجوه الإعرابية الجائزة.
                </p>
              </div>
              <input
                type="checkbox"
                checked={preferences.grammarAuditSkipQuotes}
                onChange={(e) =>
                  onUpdatePreferences({ grammarAuditSkipQuotes: e.target.checked })
                }
                className="accent-[#1D4ED8] h-4 w-4 mt-1 shrink-0"
              />
            </label>

            <label className="py-3.5 flex items-start justify-between gap-4 cursor-pointer">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#18231F]">
                  تفعيل اقتراح تحسين الصياغة والأسلوب تلقائياً في تدقيق كامل المستند
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  يقترح صياغات أكثر سلاسة لنثر المؤلف (بحالة «قيد المراجعة» دون فرض تلقائي). تبقى
                  الأزرار الموضعية («تحسين الصياغة»، «فحص الصرف والنحو للفقرة»، و«توحيد الهامش»)
                  متاحة يدوياً على كل فقرة حتى عند إيقاف هذا الخيار.
                </p>
              </div>
              <input
                type="checkbox"
                checked={preferences.enableParagraphImprovement}
                onChange={(e) =>
                  onUpdatePreferences({
                    enableParagraphImprovement: e.target.checked,
                  })
                }
                className="accent-[#0F5C4D] h-4 w-4 mt-1 shrink-0"
              />
            </label>

            <div className="py-3.5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#18231F]">
                  عمق التحليل اللغوي للنموذج
                </div>
                <p className="text-xs text-[#5C6B65]">
                  اختر «عميق» للنصوص الفقهية والأدبية المعقّدة التي تتطلب تحليلاً إعرابياً أدق.
                </p>
              </div>
              <div className="inline-flex items-center p-0.5 bg-[#F1F3F0] rounded-lg border border-[#E1E5DF]">
                {(
                  [
                    { id: 'fast', label: 'سريع ومتوازن' },
                    { id: 'deep', label: 'عميق للنحو والصرف' },
                  ] as Array<{ id: ReasoningDepth; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ reasoningDepth: opt.id })}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      preferences.reasoningDepth === opt.id
                        ? 'bg-[#FFFFFF] text-[#0F5C4D] shadow-xs'
                        : 'text-[#5C6B65] hover:text-[#18231F]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="py-3.5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-0.5 max-w-xl">
                <div className="text-xs font-semibold text-[#18231F]">
                  عتبة التحذير من المصادر المتأخرة في الهوامش (حسب القرن الهجري)
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  يُصدر تنبيهاً تحقيقياً عند الإحالة إلى كتب القرون المتأخرة مثل تفسير الميزان،
                  ميزان الحكمة (الريشهري)، تفسير الأمثل، الوافي، بحار الأنوار، مستدرك الوسائل،
                  وسفينة البحار دون حذف نص الهامش.
                </p>
              </div>
              <div className="inline-flex flex-wrap items-center p-0.5 bg-[#F1F3F0] rounded-lg border border-[#E1E5DF]">
                {(
                  [
                    { id: 11, label: 'القرن ١١ هـ فأعلى (افتراضي)' },
                    { id: 14, label: 'القرن ١٤ و١٥ هـ' },
                    { id: 15, label: 'القرن ١٥ هـ فقط' },
                    { id: 0, label: 'إيقاف التنبيه' },
                  ] as Array<{ id: LateSourceCenturyThreshold; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      onUpdatePreferences({ lateSourceWarningCentury: opt.id })
                    }
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      preferences.lateSourceWarningCentury === opt.id
                        ? 'bg-[#FFFFFF] text-[#0F5C4D] shadow-xs'
                        : 'text-[#5C6B65] hover:text-[#18231F]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: 3-Provider Free-First Switcher & Live Diagnostics */}
      <section className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E1E5DF] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-[#0F5C4D]" />
            <h2 className="text-sm font-bold text-[#18231F]">
              02. اختيار المحرّك الذكي (Qwen-Ar-GEC المحلي والمزوّدات المجانية)
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefreshStatus}
              disabled={loadingStatus}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`}
              />
              <span>تحديث الحالة</span>
            </button>

            <button
              type="button"
              onClick={() => handleTestConnection(preferences.preferredProvider)}
              disabled={testingTarget !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {testingTarget !== null
                  ? 'جارٍ اختبار الاتصال...'
                  : 'اختبار المزوّد المختار'}
              </span>
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {/* Separated diagnostic alert strictly for GET /api/ai-config status fetch failures */}
          {statusError && (
            <div className="rounded-lg border border-[#F59E0B]/50 bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#B45309]" />
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 font-semibold">
                      <span>خطأ جلب حالة الإعدادات: {statusError.title}</span>
                      {(statusError.httpStatus || statusError.errorCode) && (
                        <span
                          dir="ltr"
                          className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#FEF3C7] border border-[#FDE68A] text-[#78350F]"
                        >
                          {[
                            statusError.httpStatus ? `HTTP ${statusError.httpStatus}` : null,
                            statusError.errorCode ?? null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                    </div>
                    <p className="leading-relaxed">{statusError.message}</p>
                    {statusError.hint && (
                      <p className="text-[11px] text-[#78350F]">{statusError.hint}</p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRefreshStatus}
                  disabled={loadingStatus}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#FFFFFF] border border-[#FCD34D] text-[#92400E] hover:bg-[#FEF3C7] disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingStatus ? 'animate-spin' : ''}`} />
                  <span>إعادة جلب الحالة</span>
                </button>
              </div>

              {statusError.details && (
                <div className="space-y-1 pt-1 border-t border-[#FDE68A]/80">
                  <div className="text-[11px] font-semibold text-[#78350F]">
                    تفاصيل خطأ الخادم (جلب الحالة):
                  </div>
                  <pre
                    dir="ltr"
                    className="rounded bg-[#FFFFFF]/80 border border-[#FDE68A] px-2.5 py-2 font-mono text-[11px] text-[#78350F] whitespace-pre-wrap break-words overflow-x-auto"
                  >
                    {statusError.details}
                  </pre>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#18231F]">
                المزوّد المفضّل (جميع المفاتيح محفوظة حصراً على الخادم في .env)
              </div>
              <button
                type="button"
                onClick={() => onUpdatePreferences({ preferredProvider: 'auto' })}
                className={`text-[11px] font-medium transition-colors ${
                  preferences.preferredProvider === 'auto'
                    ? 'text-[#0F5C4D] font-bold underline underline-offset-4'
                    : 'text-[#5C6B65] hover:text-[#18231F]'
                }`}
              >
                استخدام الافتراضي في الخادم ({formatProviderName(effectiveDefault)})
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* Card 1: Local Qwen-Ar-GEC via Ollama (100% Free & Offline) */}
              <div
                className={`p-4 rounded-lg border transition-colors flex flex-col justify-between gap-3 ${
                  preferences.preferredProvider === 'ollama_gec' ||
                  (preferences.preferredProvider === 'auto' &&
                    effectiveDefault === 'ollama_gec')
                    ? 'border-[#1D4ED8] bg-[#EFF6FF]/60'
                    : 'border-[#E1E5DF] bg-[#FFFFFF]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePreferences({ preferredProvider: 'ollama_gec' })
                      }
                      className="text-right space-y-0.5 flex-1 min-w-0"
                    >
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#18231F]">
                        <Cpu className="h-3.5 w-3.5 text-[#1D4ED8] shrink-0" />
                        <span>Qwen-Ar-GEC (Ollama محلي)</span>
                      </div>
                      <div className="text-[11px] text-[#5C6B65] font-mono truncate">
                        {loadingStatus
                          ? '...'
                          : `${ollamaGecInfo?.model ?? 'qwen-ar-gec'} · ${ollamaGecInfo?.endpointHost ?? '127.0.0.1:11434'}`}
                      </div>
                    </button>

                    {preferences.preferredProvider === 'ollama_gec' ? (
                      <span className="text-[11px] font-semibold text-[#1D4ED8] shrink-0">
                        مختار
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePreferences({ preferredProvider: 'ollama_gec' })
                        }
                        className="text-[11px] font-medium text-[#1D4ED8] hover:underline shrink-0"
                      >
                        تفعيل
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-[#4C5C56] leading-relaxed">
                    مجاني 100% بدون إنترنت ولا حدّ طلبات؛ مثالي لفحص النحو والصرف والإملاء العربي
                    بدقة عالية عبر Ollama المحلي.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E1E5DF]/70 text-[11px]">
                  {loadingStatus && !ollamaGecInfo ? (
                    <span className="text-[#5C6B65]">جارٍ فحص Ollama...</span>
                  ) : !ollamaGecInfo ? (
                    <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>تعذّر فحص الحالة</span>
                    </span>
                  ) : ollamaGecInfo.ollamaReachable && ollamaGecInfo.modelInstalled ? (
                    <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>متصل والنموذج جاهز</span>
                    </span>
                  ) : ollamaGecInfo.ollamaReachable ? (
                    <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>Ollama متصل — ثبّت النموذج</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>Ollama غير مشغّل محلياً</span>
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={testingTarget !== null}
                    onClick={() => handleTestConnection('ollama_gec')}
                    className="font-medium text-[#3B4A44] hover:text-[#1D4ED8] disabled:opacity-50 whitespace-nowrap"
                  >
                    {testingTarget === 'ollama_gec' ? 'جارٍ الفحص...' : 'اختبار'}
                  </button>
                </div>
              </div>

              {/* Card 2: Google Gemini Free Tier Direct */}
              <div
                className={`p-4 rounded-lg border transition-colors flex flex-col justify-between gap-3 ${
                  preferences.preferredProvider === 'gemini' ||
                  (preferences.preferredProvider === 'auto' &&
                    effectiveDefault === 'gemini')
                    ? 'border-[#0F5C4D] bg-[#F2F8F6]'
                    : 'border-[#E1E5DF] bg-[#FFFFFF]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdatePreferences({ preferredProvider: 'gemini' })}
                      className="text-right space-y-0.5 flex-1 min-w-0"
                    >
                      <div className="text-xs font-bold text-[#18231F]">
                        Google Gemini (مجاني مباشر)
                      </div>
                      <div className="text-[11px] text-[#5C6B65] font-mono truncate">
                        {loadingStatus
                          ? '...'
                          : `${geminiInfo?.model ?? 'gemini-4-hydrogen'} · ${geminiInfo?.endpointHost ?? 'googleapis.com'}`}
                      </div>
                    </button>

                    {preferences.preferredProvider === 'gemini' ? (
                      <span className="text-[11px] font-semibold text-[#0F5C4D] shrink-0">
                        مختار
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onUpdatePreferences({ preferredProvider: 'gemini' })}
                        className="text-[11px] font-medium text-[#0F5C4D] hover:underline shrink-0"
                      >
                        تفعيل
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-[#4C5C56] leading-relaxed">
                    مناسب للتدقيق السياقي، وتوحيد الهوامش، وتحسين الصياغة دون الحاجة إلى كرت شاشة
                    محلي.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E1E5DF]/70 text-[11px]">
                  {loadingStatus && !geminiInfo ? (
                    <span className="text-[#5C6B65]">جارٍ فحص حالة الخادم...</span>
                  ) : !geminiInfo ? (
                    <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>تعذّر فحص الحالة — اضغط تحديث</span>
                    </span>
                  ) : geminiInfo.configured ? (
                    <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>مهيّأ على الخادم</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>بانتظار GEMINI_API_KEY</span>
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={testingTarget !== null}
                    onClick={() => handleTestConnection('gemini')}
                    className="font-medium text-[#3B4A44] hover:text-[#0F5C4D] disabled:opacity-50 whitespace-nowrap"
                  >
                    {testingTarget === 'gemini' ? 'جارٍ الفحص...' : 'اختبار'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Strict Local-Only Privacy Guard */}
          <div className="pt-3 border-t border-[#ECEFE9] space-y-2.5">
            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div className="space-y-0.5">
                <div className="inline-flex flex-wrap items-center gap-2 text-xs font-semibold text-[#18231F]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0F5C4D]" />
                  <span>وضع الخصوصية الصارم (محلي فقط — Strict Local Privacy)</span>
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  عند التفعيل: يحظر الخادم أي إرسال لنصوص المستند إلى Google Gemini السحابي،
                  ويُعطّل التبديل الاحتياطي تلقائياً ويُجبر التدقيق الذكي على العمل عبر Ollama المحلي فقط.
                </p>
              </div>
              <input
                type="checkbox"
                checked={preferences.strictPrivacyMode}
                onChange={(e) =>
                  onUpdatePreferences({
                    strictPrivacyMode: e.target.checked,
                    ...(e.target.checked ? { enableProviderFallback: false } : {}),
                  })
                }
                className="accent-[#0F5C4D] h-4 w-4 mt-1 shrink-0"
              />
            </label>

            {preferences.strictPrivacyMode && (
              <div className="flex items-start gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-xs text-[#166534] leading-relaxed">
                <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#15803D]" />
                <span>
                  وضع الخصوصية الصارم مفعّل: لن يغادر أي نص حاسوبك إلى خدمات الذكاء الاصطناعي السحابية.
                </span>
              </div>
            )}
          </div>

          {/* Automatic Fallback Toggle (Opt-in, disabled by default for privacy) */}
          <div className="pt-3 border-t border-[#ECEFE9] space-y-2.5">
            <label
              className={`flex items-start justify-between gap-4 ${
                preferences.strictPrivacyMode ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <div className="space-y-0.5">
                <div className="inline-flex flex-wrap items-center gap-2 text-xs font-semibold text-[#18231F]">
                  <ArrowLeftRight className="h-3.5 w-3.5 text-[#0F5C4D]" />
                  <span>التبديل الاحتياطي التلقائي بين المحرّكين (Automatic Fallback)</span>
                  <span className="text-[11px] font-medium text-[#5C6B65]">
                    · موقوف افتراضياً لحماية الخصوصية
                  </span>
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  عند التفعيل: في حال تعذّر الاتصال بالمحرّك المختار أو تجاوز حد الطلبات (429)،
                  ينتقل الخادم تلقائياً إلى المحرّك المجاني الثاني المهيّأ لاستكمال التدقيق.
                </p>
              </div>
              <input
                type="checkbox"
                disabled={preferences.strictPrivacyMode}
                checked={!preferences.strictPrivacyMode && preferences.enableProviderFallback}
                onChange={(e) =>
                  onUpdatePreferences({ enableProviderFallback: e.target.checked })
                }
                className="accent-[#0F5C4D] h-4 w-4 mt-1 shrink-0"
              />
            </label>

            <div
              className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                !preferences.strictPrivacyMode && preferences.enableProviderFallback
                  ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                  : 'bg-[#F8F9F7] border-[#E1E5DF] text-[#5C6B65]'
              }`}
            >
              <AlertCircle
                className={`h-4 w-4 shrink-0 mt-0.5 ${
                  !preferences.strictPrivacyMode && preferences.enableProviderFallback
                    ? 'text-[#B45309]'
                    : 'text-[#7C8B84]'
                }`}
              />
              <span>
                <strong>تنبيه الخصوصية:</strong> تفعيل التبديل الاحتياطي قد يؤدي إلى إرسال فقرات
                مستندك تلقائياً إلى Google Gemini السحابي عند تعذّر خادم Ollama المحلي. أبقِه
                موقوفاً إذا كنت تشترط بقاء النص داخل حاسوبك فقط.
              </span>
            </div>
          </div>

          {/* Separated diagnostic card strictly for POST /api/ai-config connection test results */}
          {testResult && (
            <div
              className={`rounded-lg border p-3.5 text-xs space-y-2 ${
                testResult.ok
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {testResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#15803D]" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#B91C1C]" />
                )}
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-semibold">
                    <span>
                      {testResult.ok
                        ? `نجح اختبار الاتصال — ${formatProviderName(testResult.testedProvider)}`
                        : `نتيجة اختبار الاتصال: ${testResult.errorTitle ?? 'فشل الاتصال بالمحرّك'}`}
                    </span>
                    {!testResult.ok && (testResult.httpStatus || testResult.errorCode) && (
                      <span
                        dir="ltr"
                        className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#FEE2E2] border border-[#FCA5A5] text-[#7F1D1D]"
                      >
                        {[
                          testResult.httpStatus ? `HTTP ${testResult.httpStatus}` : null,
                          testResult.errorCode ?? null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                    {testResult.ok && testResult.latencyMs > 0 && (
                      <span
                        dir="ltr"
                        className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#DCFCE7] border border-[#86EFAC] text-[#14532D] tabular-nums"
                      >
                        {testResult.latencyMs} ms
                      </span>
                    )}
                  </div>

                  <div className="leading-relaxed tabular-nums">{testResult.message}</div>

                  {!testResult.ok && testResult.errorHint && (
                    <div className="text-[11px] text-[#7F1D1D] leading-relaxed">
                      <strong>الإجراء المقترح:</strong> {testResult.errorHint}
                    </div>
                  )}
                </div>
              </div>

              {!testResult.ok && testResult.errorDetails && (
                <div className="space-y-1 pt-2 border-t border-[#FECACA]">
                  <div className="text-[11px] font-semibold text-[#7F1D1D]">
                    تفاصيل الخطأ الواردة من الخادم:
                  </div>
                  <pre
                    dir="ltr"
                    className="rounded bg-[#FFFFFF]/85 border border-[#FECACA] px-2.5 py-2 font-mono text-[11px] text-[#7F1D1D] whitespace-pre-wrap break-words overflow-x-auto"
                  >
                    {testResult.errorDetails}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Book Glossary (Approved Scholarly Terms & Proper Nouns) */}
      <section className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E1E5DF] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <BookMarked className="h-4 w-4 text-[#0F5C4D]" />
              <h2 className="text-sm font-bold text-[#18231F]">
                03. معجم المصطلحات والأعلام المعتمدة للكتاب ({bookGlossary.length})
              </h2>
            </div>
            <p className="text-xs text-[#5C6B65]">
              المصطلحات والأعلام المُضافة هنا لا يُخطّئها محرّك القواعد الأوفلاين ولا{' '}
              <span className="font-mono">Qwen-Ar-GEC</span> ولا Gemini أثناء التدقيق والفحص
              الصرفي والنحوي.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={glossaryFileInputRef}
              type="file"
              accept=".txt,.json,text/plain,application/json"
              className="hidden"
              onChange={(e) => void handleImportGlossaryFile(e)}
            />

            <button
              type="button"
              onClick={handleAddScholarlyPreset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>إضافة المصطلحات الحوزوية الشائعة</span>
            </button>

            <button
              type="button"
              onClick={() => glossaryFileInputRef.current?.click()}
              title="استيراد معجم مصطلحات من ملف .txt أو .json"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>استيراد معجم</span>
            </button>

            {bookGlossary.length > 0 && (
              <button
                type="button"
                onClick={handleExportGlossary}
                title="تصدير المعجم الحالي إلى ملف .txt لمشاركته أو حفظه"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>تصدير (.txt)</span>
              </button>
            )}

            {bookGlossary.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onUpdateBookGlossary([]);
                  setGlossaryNotice(null);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#5C6B65] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#B91C1C] hover:text-[#B91C1C] transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>مسح الكل</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-6 space-y-4">
          {glossaryNotice && (
            <div
              className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border text-xs ${
                glossaryNotice.type === 'success'
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              }`}
            >
              <span>{glossaryNotice.text}</span>
              <button
                type="button"
                onClick={() => setGlossaryNotice(null)}
                aria-label="إغلاق التنبيه"
                className="p-0.5 opacity-70 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <form onSubmit={handleAddGlossaryTerms} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newGlossaryInput}
              onChange={(e) => setNewGlossaryInput(e.target.value)}
              placeholder="أضف مصطلحاً أو علماً (أو عدة مصطلحات مفصولة بفاصلة ، مثل: الميرزا النائيني، التنجّز، الكليني)..."
              className="flex-1 min-w-[240px] rounded-lg border border-[#D4DCD1] bg-[#FFFFFF] px-3.5 py-2 text-xs text-[#18231F] placeholder:text-[#8A9791] focus:border-[#0F5C4D] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newGlossaryInput.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>إضافة للمعجم</span>
            </button>
          </form>

          {bookGlossary.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#D4DCD1] bg-[#FAFBF9] px-4 py-5 text-center text-xs text-[#5C6B65]">
              لم تُضف مصطلحات بعد. يمكنك كتابة أعلام ومصطلحات كتابك أعلاه أو النقر على «إضافة
              المصطلحات الحوزوية الشائعة» لتقليل التنبيهات الكاذبة فوراً.
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {bookGlossary.map((term) => (
                <span
                  key={term}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#D4DCD1] bg-[#F8F9F7] text-xs font-medium text-[#18231F]"
                >
                  <span className="font-arabic-book text-sm leading-none">{term}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveGlossaryTerm(term)}
                    aria-label={`حذف ${term}`}
                    className="text-[#7C8B84] hover:text-[#B91C1C] transition-colors"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
