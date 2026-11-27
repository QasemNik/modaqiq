'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Server,
  WifiOff,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  RefreshCw,
  SlidersHorizontal,
  Terminal,
  ArrowLeftRight,
} from 'lucide-react';
import {
  AiProviderType,
  EnginePreferences,
  PreferredAiProvider,
  ReasoningDepth,
  ServerAiStatus,
} from '@/lib/types';

interface EngineSettingsViewProps {
  preferences: EnginePreferences;
  onUpdatePreferences: (partial: Partial<EnginePreferences>) => void;
  onGoToEditor: () => void;
}

interface ConnectionTestResult {
  ok: boolean;
  testedProvider: AiProviderType;
  latencyMs: number;
  message: string;
}

const ENV_TEMPLATES: Array<{
  id: string;
  title: string;
  subtitle: string;
  envSnippet: string;
}> = [
  {
    id: 'dual',
    title: 'تشغيل GapGPT و Google Gemini معاً (مع تبديل احتياطي تلقائي)',
    subtitle: 'احتفظ بكلا المفتاحين على الخادم وبدّل بينهما بنقرة واحدة من هذه الصفحة.',
    envSnippet: `AI_PROVIDER="openai_compatible"
AI_BASE_URL="https://api.gapgpt.ir/v1"
AI_MODEL="gpt-4o"
AI_API_KEY="YOUR_GAPGPT_KEY"

GEMINI_API_KEY="YOUR_GEMINI_KEY"
GEMINI_MODEL="gemini-4-hydrogen"`,
  },
  {
    id: 'ollama',
    title: 'Ollama محلي (تشغيل أوفلاين 100% بدون إنترنت أو VPN)',
    subtitle: 'تشغيل نموذج عربي محلي على حاسوبك أو خادم الشبكة الداخلية.',
    envSnippet: `AI_PROVIDER="openai_compatible"
AI_BASE_URL="http://localhost:11434/v1"
AI_MODEL="qwen2.5:14b"
AI_API_KEY=""`,
  },
  {
    id: 'gemini',
    title: 'Google Gemini فقط (مباشر عبر @google/genai)',
    subtitle: 'استخدام مفتاح Google Gemini مباشرةً دون خادم وسيط.',
    envSnippet: `AI_PROVIDER="gemini"
GEMINI_API_KEY="YOUR_GEMINI_KEY"
GEMINI_MODEL="gemini-4-hydrogen"`,
  },
];

export default function EngineSettingsView({
  preferences,
  onUpdatePreferences,
  onGoToEditor,
}: EngineSettingsViewProps) {
  const [serverStatus, setServerStatus] = useState<ServerAiStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [testingTarget, setTestingTarget] = useState<PreferredAiProvider | null>(null);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/ai-config?provider=${encodeURIComponent(preferences.preferredProvider)}`,
          { cache: 'no-store' }
        );
        if (!cancelled && res.ok) {
          const data = (await res.json()) as { status?: ServerAiStatus };
          if (data.status) {
            setServerStatus(data.status);
          }
        }
      } catch {
        // Keep previous status if offline
      } finally {
        if (!cancelled) {
          setLoadingStatus(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [preferences.preferredProvider]);

  const handleRefreshStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch(
        `/api/ai-config?provider=${encodeURIComponent(preferences.preferredProvider)}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const data = (await res.json()) as { status?: ServerAiStatus };
        if (data.status) {
          setServerStatus(data.status);
        }
      }
    } catch {
      // Keep previous status if offline
    } finally {
      setLoadingStatus(false);
    }
  }, [preferences.preferredProvider]);

  const handleTestConnection = async (target: PreferredAiProvider) => {
    setTestingTarget(target);
    setTestResult(null);
    try {
      const res = await fetch('/api/ai-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: target }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        testedProvider?: AiProviderType;
        latencyMs?: number;
        message?: string;
        status?: ServerAiStatus;
      };
      if (data.status) {
        setServerStatus(data.status);
      }
      setTestResult({
        ok: Boolean(data.ok),
        testedProvider: data.testedProvider ?? 'openai_compatible',
        latencyMs: data.latencyMs ?? 0,
        message: data.message ?? 'تعذّر قراءة نتيجة اختبار الاتصال.',
      });
    } catch {
      setTestResult({
        ok: false,
        testedProvider: target === 'gemini' ? 'gemini' : 'openai_compatible',
        latencyMs: 0,
        message: 'تعذّر الوصول إلى مسار الخادم المحلي لفحص الاتصال.',
      });
    } finally {
      setTestingTarget(null);
    }
  };

  const handleCopySnippet = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const openAiInfo = serverStatus?.providers.openai_compatible;
  const geminiInfo = serverStatus?.providers.gemini;

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-10">
      {/* Page Header */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h1 className="font-arabic-book text-2xl font-bold text-[#18231F] leading-snug">
            إعدادات محرّك التدقيق واتصال الذكاء الاصطناعي
          </h1>
          <p className="text-xs text-[#4C5C56] leading-relaxed">
            التحكّم في وضع التشغيل (أوفلاين بالكامل عبر القواعد المحلية، أو هجين مع الذكاء
            الاصطناعي)، والتبديل الآمن بين مزوّدي الخدمة المضبوطين على الخادم (OpenAI-Compatible
            مثل GapGPT/Ollama و Google Gemini) مع التبديل الاحتياطي التلقائي.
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

      {/* Section 1: Operating Mode & Linguistic AI Preferences */}
      <section className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E1E5DF] bg-[#FAFBF9] flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-[#0F5C4D]" />
          <h2 className="text-sm font-bold text-[#18231F]">
            01. وضع التشغيل وتفضيلات التحليل النحوي والصرفي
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
                    <span>الوضع غير المتصل (القواعد المحلية فقط)</span>
                  </span>
                  {!preferences.useAiProofreading && (
                    <span className="text-[11px] font-semibold text-[#0F5C4D]">مُفعّل</span>
                  )}
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  يعمل 100% بدون إنترنت: حذف المسافات الزائدة، ضبط الفواصل والأقواس ﴿ ﴾ و« »،
                  توحيد (ع) و(ص)، قواعد الهوامش، القواعد المخصّصة، وجدول المصادر دون إرسال أي نص
                  للخارج.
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
                    <span>الوضع الهجين (القواعد المحلية + الذكاء الاصطناعي)</span>
                  </span>
                  {preferences.useAiProofreading && (
                    <span className="text-[11px] font-semibold text-[#0F5C4D]">مُفعّل</span>
                  )}
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  ينفّذ القواعد القطعية أولاً محلياً، ثم يحلّل النحو والصرف والإعراب وصيغ الأفعال
                  واقتراح تحسين الفقرات عبر المزوّد المختار أدناه.
                </p>
              </button>
            </div>
          </div>

          {/* Granular Linguistic Toggles */}
          <div className="divide-y divide-[#ECEFE9] border-t border-[#ECEFE9] pt-2">
            <label className="py-3.5 flex items-start justify-between gap-4 cursor-pointer">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#18231F]">
                  التدقيق النحوي والصرفي العميق (المبتدأ والخبر · الإعراب · صيغ الأفعال)
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  فحص الرفع والنصب والجر، اسم وخبر «كان» و«إنّ»، جمع المذكر السالم والمثنى، ومطابقة
                  صيغة الفعل العربي للفاعل والسياق مع بيان التعليل النحوي في سجل الملاحظات.
                </p>
              </div>
              <input
                type="checkbox"
                checked={preferences.enableDeepGrammar}
                onChange={(e) =>
                  onUpdatePreferences({ enableDeepGrammar: e.target.checked })
                }
                className="accent-[#0F5C4D] h-4 w-4 mt-1 shrink-0"
              />
            </label>

            <label className="py-3.5 flex items-start justify-between gap-4 cursor-pointer">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#18231F]">
                  تفعيل اقتراح تحسين الصياغة والأسلوب تلقائياً في تدقيق كامل المستند
                </div>
                <p className="text-xs text-[#5C6B65] leading-relaxed">
                  يقترح صياغات أكثر سلاسة لنثر المؤلف (بحالة «قيد المراجعة» دون فرض تلقائي، ومع
                  حماية صارمة للآيات ﴿ ﴾ والأحاديث « »). يبقى زر «تحسين الصياغة» متاحاً يدوياً على
                  كل فقرة في جميع الأحوال.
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
          </div>
        </div>
      </section>

      {/* Section 2: Dual AI Provider Switcher & Connection Diagnostics */}
      <section className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E1E5DF] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-[#0F5C4D]" />
            <h2 className="text-sm font-bold text-[#18231F]">
              02. اختيار مزوّد الذكاء الاصطناعي وحالة الخادم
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
          {/* Active Provider Switcher */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#18231F]">
                المزوّد المفضّل للتدقيق (كلا المفتاحين محفوظان بأمان على الخادم)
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
                استخدام الافتراضي في الخادم (
                {serverStatus?.defaultProvider === 'gemini'
                  ? 'Google Gemini'
                  : 'OpenAI-Compatible'}
                )
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* Card 1: OpenAI-Compatible (GapGPT / Ollama) */}
              <div
                className={`p-4 rounded-lg border transition-colors space-y-3 ${
                  preferences.preferredProvider === 'openai_compatible' ||
                  (preferences.preferredProvider === 'auto' &&
                    serverStatus?.defaultProvider !== 'gemini')
                    ? 'border-[#0F5C4D] bg-[#F2F8F6]'
                    : 'border-[#E1E5DF] bg-[#FFFFFF]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePreferences({ preferredProvider: 'openai_compatible' })
                    }
                    className="text-right space-y-0.5 flex-1"
                  >
                    <div className="text-xs font-bold text-[#18231F]">
                      OpenAI-Compatible (GapGPT / Ollama)
                    </div>
                    <div className="text-[11px] text-[#5C6B65] font-mono">
                      {loadingStatus
                        ? '...'
                        : `${openAiInfo?.model ?? 'gpt-4o'} · ${openAiInfo?.endpointHost ?? 'غير مضبوط'}`}
                    </div>
                  </button>

                  {preferences.preferredProvider === 'openai_compatible' ? (
                    <span className="text-[11px] font-semibold text-[#0F5C4D] shrink-0">
                      مختار
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePreferences({ preferredProvider: 'openai_compatible' })
                      }
                      className="text-[11px] font-medium text-[#0F5C4D] hover:underline shrink-0"
                    >
                      تفعيل
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E1E5DF]/70 text-[11px]">
                  {openAiInfo?.configured ? (
                    <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>مهيّأ على الخادم</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                      <AlertCircle className="h-3.5 w-3.5" />
                      <span>بانتظار AI_BASE_URL / AI_API_KEY</span>
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={testingTarget !== null}
                    onClick={() => handleTestConnection('openai_compatible')}
                    className="font-medium text-[#3B4A44] hover:text-[#0F5C4D] disabled:opacity-50"
                  >
                    {testingTarget === 'openai_compatible' ? 'جارٍ الفحص...' : 'اختبار الاتصال'}
                  </button>
                </div>
              </div>

              {/* Card 2: Google Gemini */}
              <div
                className={`p-4 rounded-lg border transition-colors space-y-3 ${
                  preferences.preferredProvider === 'gemini' ||
                  (preferences.preferredProvider === 'auto' &&
                    serverStatus?.defaultProvider === 'gemini')
                    ? 'border-[#0F5C4D] bg-[#F2F8F6]'
                    : 'border-[#E1E5DF] bg-[#FFFFFF]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdatePreferences({ preferredProvider: 'gemini' })}
                    className="text-right space-y-0.5 flex-1"
                  >
                    <div className="text-xs font-bold text-[#18231F]">
                      Google Gemini API (مباشر)
                    </div>
                    <div className="text-[11px] text-[#5C6B65] font-mono">
                      {loadingStatus
                        ? '...'
                        : `${geminiInfo?.model ?? 'gemini-4-hydrogen'} · ${geminiInfo?.endpointHost ?? 'generativelanguage.googleapis.com'}`}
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

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E1E5DF]/70 text-[11px]">
                  {geminiInfo?.configured ? (
                    <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>مهيّأ على الخادم</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                      <AlertCircle className="h-3.5 w-3.5" />
                      <span>بانتظار GEMINI_API_KEY</span>
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={testingTarget !== null}
                    onClick={() => handleTestConnection('gemini')}
                    className="font-medium text-[#3B4A44] hover:text-[#0F5C4D] disabled:opacity-50"
                  >
                    {testingTarget === 'gemini' ? 'جارٍ الفحص...' : 'اختبار الاتصال'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Automatic Fallback Toggle */}
          <label className="pt-3 border-t border-[#ECEFE9] flex items-start justify-between gap-4 cursor-pointer">
            <div className="space-y-0.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#18231F]">
                <ArrowLeftRight className="h-3.5 w-3.5 text-[#0F5C4D]" />
                <span>التبديل الاحتياطي التلقائي بين المزوّدين (Automatic Fallback)</span>
              </div>
              <p className="text-xs text-[#5C6B65] leading-relaxed">
                في حال تعذّر الاتصال بالمزوّد المختار أو تجاوز حد الطلبات (429)، ينتقل الخادم
                تلقائياً إلى المزوّد الثاني المهيّأ دون انقطاع التدقيق.
              </p>
            </div>
            <input
              type="checkbox"
              checked={preferences.enableProviderFallback}
              onChange={(e) =>
                onUpdatePreferences({ enableProviderFallback: e.target.checked })
              }
              className="accent-[#0F5C4D] h-4 w-4 mt-1 shrink-0"
            />
          </label>

          {testResult && (
            <div
              className={`flex items-start gap-2.5 p-3.5 rounded-lg border text-xs ${
                testResult.ok
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#15803D]" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#B91C1C]" />
              )}
              <div className="space-y-0.5">
                <div className="font-semibold">
                  {testResult.ok ? 'نجح اختبار الاتصال بالمحرّك' : 'فشل اختبار الاتصال'}
                </div>
                <div className="tabular-nums">{testResult.message}</div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Ready-to-Copy .env Templates for Dual Provider / Offline Ollama */}
      <section className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E1E5DF] bg-[#FAFBF9] space-y-1">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[#0F5C4D]" />
            <h2 className="text-sm font-bold text-[#18231F]">
              03. قوالب ربط الخوادم والنماذج عبر ملف <span className="font-mono">.env</span>
            </h2>
          </div>
          <p className="text-xs text-[#5C6B65]">
            لحماية مفاتيحك وعدم كشفها في المتصفح، تُحفظ جميع المفاتيح في{' '}
            <span className="font-mono">.env</span> على الخادم ويمكنك تشغيل أكثر من مزوّد معاً
            والتبديل بينها من الأعلى.
          </p>
        </div>

        <div className="divide-y divide-[#ECEFE9]">
          {ENV_TEMPLATES.map((tpl) => (
            <div key={tpl.id} className="p-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[#18231F]">{tpl.title}</div>
                  <div className="text-[11px] text-[#5C6B65] mt-0.5">{tpl.subtitle}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopySnippet(tpl.id, tpl.envSnippet)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#3B4A44] bg-[#F1F3F0] hover:bg-[#E4E8E2] hover:text-[#18231F] transition-colors whitespace-nowrap"
                >
                  {copiedId === tpl.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#15803D]" />
                      <span className="text-[#15803D]">تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>نسخ الإعدادات</span>
                    </>
                  )}
                </button>
              </div>
              <pre
                dir="ltr"
                className="rounded-lg bg-[#F8F9F7] border border-[#E1E5DF] p-3.5 font-mono text-xs text-[#18231F] overflow-x-auto leading-relaxed"
              >
                {tpl.envSnippet}
              </pre>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
