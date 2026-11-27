'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import SidebarNav from './SidebarNav';
import TopBar from './TopBar';
import DocumentWorkbench from './DocumentWorkbench';
import DiffComparisonView from './DiffComparisonView';
import RulesManagerView, { RulesSubTab } from './RulesManagerView';
import EngineSettingsView from './EngineSettingsView';
import {
  EditCategory,
  EditStatus,
  EditorialDocument,
  EditorialEdit,
  EditorialRule,
  EnginePreferences,
  ExportMode,
  ParagraphGrammarNote,
  ParagraphImprovementState,
  ProofreadProgress,
  SourceTableEntry,
  WorkspaceTab,
} from '@/lib/types';
import {
  DEFAULT_EDITORIAL_RULES,
  getServerRulesSnapshot,
  loadSavedRules,
  saveRulesToStorage,
  subscribeRules,
} from '@/lib/default-rules';
import {
  getServerEnginePreferencesSnapshot,
  loadEnginePreferences,
  saveEnginePreferences,
  subscribeEnginePreferences,
} from '@/lib/engine-preferences';
import {
  extractSourcesTable,
  recomputeParagraphTextFromEdits,
  runDeterministicRulesOnParagraphs,
} from '@/lib/rule-engine';
import {
  exportEditedDocxBlob,
  generateSampleDocxBuffer,
  MAX_DOCX_FILE_BYTES,
  parseDocxBuffer,
} from '@/lib/docx-engine';
import { generateAuditReportHtml, triggerFileDownload } from '@/lib/report-export';
import { runStylebookComplianceAudit } from '@/lib/compliance-audit';

interface ToastMessage {
  id: number;
  type: 'success' | 'error';
  text: string;
}

const DEFAULT_ENABLED_CATEGORIES: EditCategory[] = [
  'quran',
  'hadith',
  'footnote',
  'grammar',
  'spelling',
  'punctuation',
  'phrase',
  'custom',
];

const AI_CHUNK_SIZE = 6;

export default function EditorialApp() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('editor');
  const [rulesSubTab, setRulesSubTab] = useState<RulesSubTab>('rules');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [document, setDocument] = useState<EditorialDocument | null>(null);
  const [edits, setEdits] = useState<EditorialEdit[]>([]);
  const [paragraphImprovements, setParagraphImprovements] = useState<
    Record<string, ParagraphImprovementState>
  >({});

  const rules = useSyncExternalStore(
    subscribeRules,
    loadSavedRules,
    getServerRulesSnapshot
  );

  const enginePrefs = useSyncExternalStore(
    subscribeEnginePreferences,
    loadEnginePreferences,
    getServerEnginePreferencesSnapshot
  );

  const [enabledCategories, setEnabledCategories] = useState<EditCategory[]>(
    DEFAULT_ENABLED_CATEGORIES
  );
  const [exportMode, setExportMode] = useState<ExportMode>('track_changes');
  const [enforceLotusFont, setEnforceLotusFont] = useState(false);
  const [appendSourcesTable, setAppendSourcesTable] = useState(true);
  const [sourcesTable, setSourcesTable] = useState<SourceTableEntry[]>([]);
  const [isExporting, setIsExporting] = useState(false);

  const complianceChecks = useMemo(() => {
    if (!document) return [];
    return runStylebookComplianceAudit(document, sourcesTable);
  }, [document, sourcesTable]);

  const [progress, setProgress] = useState<ProofreadProgress>({
    running: false,
    stage: 'idle',
    currentChunk: 0,
    totalChunks: 0,
    processedParagraphs: 0,
    totalParagraphs: 0,
  });

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const id = Date.now();
    setToast({ id, type, text });
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  const handleUpdatePreferences = useCallback(
    (partial: Partial<EnginePreferences>) => {
      const current = loadEnginePreferences();
      const next: EnginePreferences = { ...current, ...partial };
      saveEnginePreferences(next);

      if (typeof partial.enableDeepGrammar === 'boolean') {
        setEnabledCategories((prev) =>
          partial.enableDeepGrammar
            ? prev.includes('grammar')
              ? prev
              : [...prev, 'grammar']
            : prev.filter((c) => c !== 'grammar')
        );
      }

      if (typeof partial.enableParagraphImprovement === 'boolean') {
        setEnabledCategories((prev) =>
          partial.enableParagraphImprovement
            ? prev.includes('style')
              ? prev
              : [...prev, 'style']
            : prev.filter((c) => c !== 'style')
        );
      }
    },
    []
  );

  const handleFileSelected = useCallback(
    async (file: File) => {
      if (!file.name.toLowerCase().endsWith('.docx')) {
        showToast(
          'error',
          'يرجى رفع ملف Microsoft Word بصيغة .docx فقط.'
        );
        return;
      }

      if (file.size > MAX_DOCX_FILE_BYTES) {
        showToast(
          'error',
          'حجم ملف Word يتجاوز الحد الأقصى المسموح (25 ميجابايت).'
        );
        return;
      }

      try {
        const buffer = await file.arrayBuffer();
        const parsed = await parseDocxBuffer(buffer, file.name, false);
        setDocument(parsed);
        setEdits([]);
        setParagraphImprovements({});
        setSourcesTable(extractSourcesTable(parsed.paragraphs));
        setProgress({
          running: false,
          stage: 'idle',
          currentChunk: 0,
          totalChunks: 0,
          processedParagraphs: 0,
          totalParagraphs: parsed.paragraphs.length,
        });
        setActiveTab('editor');
        showToast(
          'success',
          `تم تحميل «${file.name}» بنجاح (${parsed.paragraphs.length} فقرة و ${parsed.wordCount} كلمة).`
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'تعذّر قراءة ملف Word.';
        showToast('error', msg);
      }
    },
    [showToast]
  );

  const handleLoadSampleDocument = useCallback(async () => {
    try {
      const sampleBuffer = await generateSampleDocxBuffer();
      const parsed = await parseDocxBuffer(
        sampleBuffer,
        'نموذج_إرشادات_وقواعد_العمل.docx',
        true
      );
      setDocument(parsed);
      setEdits([]);
      setParagraphImprovements({});
      setSourcesTable(extractSourcesTable(parsed.paragraphs));
      setProgress({
        running: false,
        stage: 'idle',
        currentChunk: 0,
        totalChunks: 0,
        processedParagraphs: 0,
        totalParagraphs: parsed.paragraphs.length,
      });
      setActiveTab('editor');
      showToast(
        'success',
        'تم تحميل المستند التراثي النموذجي؛ اضغط «بدء التدقيق التحريري» لمعاينة النتائج.'
      );
    } catch {
      showToast('error', 'تعذّر تجهيز المستند النموذجي.');
    }
  }, [showToast]);

  const handleDownloadSampleRaw = useCallback(async () => {
    try {
      const buffer = await generateSampleDocxBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      triggerFileDownload(blob, 'نموذج_خام_تجريبي_مدقق.docx');
      showToast(
        'success',
        'تم تنزيل ملف Word النموذجي الخام؛ يمكنك فتحه في Word أو رفعه للاختبار.'
      );
    } catch {
      showToast('error', 'تعذّر إنشاء الملف النموذجي.');
    }
  }, [showToast]);

  const handleToggleCategory = useCallback(
    (cat: EditCategory) => {
      setEnabledCategories((prev) => {
        const isRemoving = prev.includes(cat);
        const next = isRemoving
          ? prev.length > 1
            ? prev.filter((c) => c !== cat)
            : prev
          : [...prev, cat];

        if (cat === 'style') {
          const current = loadEnginePreferences();
          saveEnginePreferences({
            ...current,
            enableParagraphImprovement: next.includes('style'),
          });
        } else if (cat === 'grammar') {
          const current = loadEnginePreferences();
          saveEnginePreferences({
            ...current,
            enableDeepGrammar: next.includes('grammar'),
          });
        }
        return next;
      });
    },
    []
  );

  const handleRunProofreading = useCallback(async () => {
    if (!document) return;

    const totalParagraphs = document.paragraphs.length;
    setProgress({
      running: true,
      stage: 'rules',
      currentChunk: 0,
      totalChunks: Math.ceil(totalParagraphs / AI_CHUNK_SIZE),
      processedParagraphs: 0,
      totalParagraphs,
    });

    // Stage 1: Deterministic Rule Engine (100% offline & instant)
    const activeRules = rules.filter(
      (r) => r.enabled && enabledCategories.includes(r.category)
    );
    const { updatedParagraphs: afterRulesParagraphs, edits: ruleEdits } =
      runDeterministicRulesOnParagraphs(document.paragraphs, activeRules);

    setDocument((prev) =>
      prev ? { ...prev, paragraphs: afterRulesParagraphs } : prev
    );
    setEdits(ruleEdits);
    setSourcesTable(extractSourcesTable(afterRulesParagraphs));

    if (!enginePrefs.useAiProofreading) {
      setProgress({
        running: false,
        stage: 'done',
        currentChunk: 1,
        totalChunks: 1,
        processedParagraphs: totalParagraphs,
        totalParagraphs,
      });
      showToast(
        'success',
        `اكتمل التدقيق المحلي (أوفلاين): تم رصد ${ruleEdits.length} تعديلاً عبر محرّك القواعد.`
      );
      return;
    }

    // Stage 2: Character-budget-aware Chunked Server-Side AI Proofreading (Gemini or OpenAI-Compatible)
    const MAX_CHARS_PER_CHUNK = 2400;
    const chunks: typeof afterRulesParagraphs[] = [];
    let currentChunk: typeof afterRulesParagraphs = [];
    let currentChars = 0;

    for (const para of afterRulesParagraphs) {
      const len = para.editedText.length;
      if (
        currentChunk.length > 0 &&
        (currentChunk.length >= AI_CHUNK_SIZE ||
          currentChars + len > MAX_CHARS_PER_CHUNK)
      ) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentChars = 0;
      }
      currentChunk.push(para);
      currentChars += len;
    }
    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
    }

    const customRulesForAi = activeRules
      .filter((r) => r.isCustom)
      .map((r) => ({
        name: r.name,
        pattern: r.pattern,
        replacement: r.replacement,
        description: r.description,
      }));

    const workingParagraphs = [...afterRulesParagraphs];
    const combinedEdits: EditorialEdit[] = [...ruleEdits];
    let aiEditCounter = 1;
    let processedCount = 0;

    const includeStyle =
      enginePrefs.enableParagraphImprovement || enabledCategories.includes('style');

    try {
      for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
        if (cIdx > 0) {
          await new Promise((r) => setTimeout(r, 250));
        }

        const chunk = chunks[cIdx];
        setProgress({
          running: true,
          stage: 'ai',
          currentChunk: cIdx + 1,
          totalChunks: chunks.length,
          processedParagraphs: processedCount,
          totalParagraphs,
        });

        const res = await fetch('/api/proofread', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'proofread',
            paragraphs: chunk.map((p) => ({
              id: p.id,
              text: p.editedText,
              styleName: p.styleName,
              sourcePart: p.sourcePart,
            })),
            enabledCategories,
            customRules: customRulesForAi,
            includeStyleImprovement: includeStyle,
            reasoningDepth: enginePrefs.reasoningDepth,
            preferredProvider: enginePrefs.preferredProvider,
            enableProviderFallback: enginePrefs.enableProviderFallback,
          }),
        });

        const rawBody = await res.text();
        let data: { error?: string; results?: unknown[] } = {};
        try {
          data = rawBody ? JSON.parse(rawBody) : {};
        } catch {
          throw new Error(
            'استغرق الخادم وقتاً أطول من المعتاد أو أرجع استجابة غير مكتملة. حاول مجدداً.'
          );
        }

        if (!res.ok) {
          throw new Error(data.error || 'تعذّر الاتصال بخدمة التدقيق الذكي.');
        }

        const results = (data.results ?? []) as Array<{
          paragraphId: string;
          correctedText: string;
          edits: Array<{
            original: string;
            suggested: string;
            category: EditCategory;
            ruleName: string;
            reason: string;
            reference?: string;
          }>;
        }>;

        for (const item of results) {
          const pIndex = workingParagraphs.findIndex(
            (p) => p.id === item.paragraphId
          );
          if (pIndex === -1) continue;

          if (item.edits && item.edits.length > 0) {
            let hasStyleEdit = false;
            for (const aiEdit of item.edits) {
              const isStyleSuggestion = aiEdit.category === 'style';
              if (isStyleSuggestion) hasStyleEdit = true;

              combinedEdits.push({
                id: `ai-${item.paragraphId}-${aiEditCounter++}`,
                paragraphId: item.paragraphId,
                original: aiEdit.original,
                suggested: aiEdit.suggested,
                category: aiEdit.category,
                source: 'ai_agent',
                ruleName: aiEdit.ruleName,
                reason: aiEdit.reason,
                reference: aiEdit.reference,
                // Stylistic rewrites stay pending until explicitly accepted by the editor
                status: isStyleSuggestion ? 'pending' : 'accepted',
              });
            }

            if (hasStyleEdit) {
              const pEdits = combinedEdits.filter(
                (e) => e.paragraphId === item.paragraphId
              );
              workingParagraphs[pIndex] = {
                ...workingParagraphs[pIndex],
                editedText: recomputeParagraphTextFromEdits(
                  workingParagraphs[pIndex].rawText,
                  pEdits,
                  rules
                ),
              };
            } else if (item.correctedText && item.correctedText.trim()) {
              workingParagraphs[pIndex] = {
                ...workingParagraphs[pIndex],
                editedText: item.correctedText,
              };
            }
          }
        }

        processedCount += chunk.length;
        setDocument((prev) =>
          prev ? { ...prev, paragraphs: [...workingParagraphs] } : prev
        );
        setEdits([...combinedEdits]);
        setSourcesTable(extractSourcesTable(workingParagraphs));
      }

      setProgress({
        running: false,
        stage: 'done',
        currentChunk: chunks.length,
        totalChunks: chunks.length,
        processedParagraphs: totalParagraphs,
        totalParagraphs,
      });
      showToast(
        'success',
        `اكتمل التدقيق الشامل بنجاح: تم رصد ${combinedEdits.length} ملاحظة تحريرية ونحوية.`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء التدقيق الذكي.';
      setProgress({
        running: false,
        stage: 'error',
        currentChunk: chunks.length,
        totalChunks: chunks.length,
        processedParagraphs: processedCount,
        totalParagraphs,
        errorMessage: msg,
      });
      showToast('error', msg);
    }
  }, [document, rules, enabledCategories, enginePrefs, showToast]);

  const handleImproveParagraph = useCallback(
    async (paragraphId: string) => {
      if (!document) return;

      if (!enginePrefs.useAiProofreading) {
        showToast(
          'error',
          'تحسين الصياغة يتطلب تفعيل وضع الذكاء الاصطناعي (سحابي أو Ollama محلي) من شريط الأدوات أو إعدادات المحرّك.'
        );
        return;
      }

      const targetPara = document.paragraphs.find((p) => p.id === paragraphId);
      if (!targetPara) return;

      setParagraphImprovements((prev) => ({
        ...prev,
        [paragraphId]: { loading: true },
      }));

      try {
        const res = await fetch('/api/proofread', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'improve_paragraph',
            paragraph: {
              id: targetPara.id,
              text: targetPara.editedText,
              styleName: targetPara.styleName,
              sourcePart: targetPara.sourcePart,
            },
            reasoningDepth: enginePrefs.reasoningDepth,
            preferredProvider: enginePrefs.preferredProvider,
            enableProviderFallback: enginePrefs.enableProviderFallback,
          }),
        });

        const rawBody = await res.text();
        let data: {
          error?: string;
          improvement?: {
            improvedText: string;
            summary: string;
            grammarNotes: ParagraphGrammarNote[];
          };
        } = {};
        try {
          data = rawBody ? JSON.parse(rawBody) : {};
        } catch {
          throw new Error('استجابة غير مكتملة من الخادم أثناء تحليل الفقرة.');
        }

        if (!res.ok || !data.improvement) {
          throw new Error(data.error || 'تعذّر إنشاء مقترح تحسين الصياغة لهذه الفقرة.');
        }

        setParagraphImprovements((prev) => ({
          ...prev,
          [paragraphId]: {
            loading: false,
            improvedText: data.improvement?.improvedText,
            summary: data.improvement?.summary,
            grammarNotes: data.improvement?.grammarNotes ?? [],
          },
        }));
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'تعذّر تحليل الفقرة حالياً.';
        setParagraphImprovements((prev) => ({
          ...prev,
          [paragraphId]: {
            loading: false,
            error: msg,
          },
        }));
      }
    },
    [
      document,
      enginePrefs.useAiProofreading,
      enginePrefs.reasoningDepth,
      enginePrefs.preferredProvider,
      enginePrefs.enableProviderFallback,
      showToast,
    ]
  );

  const handleApplyParagraphImprovement = useCallback(
    (paragraphId: string) => {
      if (!document) return;
      const suggestion = paragraphImprovements[paragraphId];
      if (!suggestion?.improvedText) return;

      const para = document.paragraphs.find((p) => p.id === paragraphId);
      if (!para) return;

      const beforeText = para.editedText;
      const afterText = suggestion.improvedText;

      if (beforeText !== afterText) {
        setDocument((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            paragraphs: prev.paragraphs.map((p) =>
              p.id === paragraphId ? { ...p, editedText: afterText } : p
            ),
          };
        });

        setEdits((prev) => [
          {
            id: `style-manual-${paragraphId}-${Date.now()}`,
            paragraphId,
            original: beforeText,
            suggested: afterText,
            category: 'style',
            source: 'ai_agent',
            ruleName: 'تحسين صياغة الفقرة',
            reason:
              suggestion.summary ||
              'تحسين لغوي ونحوي لصياغة الفقرة مع صيانة الآيات والروايات.',
            status: 'accepted',
          },
          ...prev,
        ]);
      }

      setParagraphImprovements((prev) => {
        const next = { ...prev };
        delete next[paragraphId];
        return next;
      });

      showToast('success', 'تم اعتماد الصياغة المحسّنة وتحديث الفقرة وسجل التعديلات.');
    },
    [document, paragraphImprovements, showToast]
  );

  const handleDismissParagraphImprovement = useCallback((paragraphId: string) => {
    setParagraphImprovements((prev) => {
      const next = { ...prev };
      delete next[paragraphId];
      return next;
    });
  }, []);

  const handleUpdateEditStatus = useCallback(
    (editId: string, status: EditStatus) => {
      setEdits((prevEdits) => {
        const nextEdits = prevEdits.map((e) =>
          e.id === editId ? { ...e, status } : e
        );
        const target = prevEdits.find((e) => e.id === editId);
        if (target) {
          const pEdits = nextEdits.filter(
            (e) => e.paragraphId === target.paragraphId
          );
          setDocument((prevDoc) => {
            if (!prevDoc) return prevDoc;
            return {
              ...prevDoc,
              paragraphs: prevDoc.paragraphs.map((p) => {
                if (p.id !== target.paragraphId) return p;
                return {
                  ...p,
                  editedText: recomputeParagraphTextFromEdits(
                    p.rawText,
                    pEdits,
                    rules
                  ),
                };
              }),
            };
          });
        }
        return nextEdits;
      });
    },
    [rules]
  );

  const handleBulkUpdateStatus = useCallback(
    (status: EditStatus, category?: EditCategory) => {
      setEdits((prevEdits) => {
        const nextEdits = prevEdits.map((e) => {
          if (category && e.category !== category) return e;
          return { ...e, status };
        });

        const editsByParagraph = new Map<string, EditorialEdit[]>();
        for (const edit of nextEdits) {
          const list = editsByParagraph.get(edit.paragraphId);
          if (list) list.push(edit);
          else editsByParagraph.set(edit.paragraphId, [edit]);
        }

        setDocument((prevDoc) => {
          if (!prevDoc) return prevDoc;
          return {
            ...prevDoc,
            paragraphs: prevDoc.paragraphs.map((p) => {
              const pEdits = editsByParagraph.get(p.id);
              if (!pEdits || pEdits.length === 0) return p;
              return {
                ...p,
                editedText: recomputeParagraphTextFromEdits(
                  p.rawText,
                  pEdits,
                  rules
                ),
              };
            }),
          };
        });

        return nextEdits;
      });

      showToast(
        'success',
        status === 'accepted'
          ? 'تم قبول التعديلات المحدّدة وتحديث النص.'
          : 'تم رفض التعديلات المحدّدة واستعادة الأصل.'
      );
    },
    [rules, showToast]
  );

  const handleManualEditParagraph = useCallback(
    (paragraphId: string, newText: string) => {
      setDocument((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          paragraphs: prev.paragraphs.map((p) =>
            p.id === paragraphId ? { ...p, editedText: newText } : p
          ),
        };
      });
      showToast('success', 'تم حفظ التعديل اليدوي على الفقرة.');
    },
    [showToast]
  );

  const handleExportDocx = useCallback(async () => {
    if (!document) return;
    setIsExporting(true);
    try {
      const shouldAppendSources = appendSourcesTable && sourcesTable.length > 0;
      const blob = await exportEditedDocxBlob(
        document,
        exportMode,
        enforceLotusFont,
        shouldAppendSources ? sourcesTable : undefined
      );
      const baseName = document.fileName.replace(/\.docx$/i, '');
      const suffix =
        exportMode === 'track_changes' ? 'مُصحّح_تعقب_التغييرات' : 'مُصحّح_نهائي';
      triggerFileDownload(blob, `${baseName}_${suffix}.docx`);
      showToast(
        'success',
        shouldAppendSources
          ? 'تم تصدير ملف Word مع حفظ الاستايلات وإدراج «جدول المصادر» في الصفحة الأخيرة.'
          : exportMode === 'track_changes'
            ? 'تم تصدير ملف Word مع حفظ الاستايلات وتفعيل Track Changes.'
            : 'تم تصدير ملف Word النهائي مع حفظ التنسيق الأصلي.'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'حدث خطأ أثناء تصدير ملف Word.';
      showToast('error', msg);
    } finally {
      setIsExporting(false);
    }
  }, [
    document,
    exportMode,
    enforceLotusFont,
    appendSourcesTable,
    sourcesTable,
    showToast,
  ]);

  const handleExportAuditReport = useCallback(() => {
    if (!document) return;
    const html = generateAuditReportHtml(document, edits, sourcesTable);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const baseName = document.fileName.replace(/\.docx$/i, '');
    triggerFileDownload(blob, `تقرير_التدقيق_والمصادر_${baseName}.html`);
    showToast('success', 'تم تنزيل تقرير التدقيق وجدول المصادر بصيغة قابلة للطباعة.');
  }, [document, edits, sourcesTable, showToast]);

  const handleUpdateSourceOrigin = useCallback((id: string, obtainedFrom: string) => {
    setSourcesTable((prev) =>
      prev.map((item) => (item.id === id ? { ...item, obtainedFrom } : item))
    );
  }, []);

  const handleAddSourceEntry = useCallback(
    (bookTitle: string, obtainedFrom: string) => {
      setSourcesTable((prev) => [
        ...prev,
        {
          id: `src-manual-${Date.now()}`,
          bookTitle,
          obtainedFrom,
          occurrences: 1,
        },
      ]);
      showToast('success', `تمت إضافة «${bookTitle}» إلى جدول المصادر.`);
    },
    [showToast]
  );

  const handleDeleteSourceEntry = useCallback((id: string) => {
    setSourcesTable((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Rules management handlers
  const handleToggleRule = useCallback((id: string) => {
    const next = loadSavedRules().map((r) =>
      r.id === id ? { ...r, enabled: !r.enabled } : r
    );
    saveRulesToStorage(next);
  }, []);

  const handleAddRule = useCallback(
    (newRule: Omit<EditorialRule, 'id' | 'isCustom' | 'enabled'>) => {
      const created: EditorialRule = {
        ...newRule,
        id: `custom-${Date.now()}`,
        enabled: true,
        isCustom: true,
      };
      saveRulesToStorage([created, ...loadSavedRules()]);
    },
    []
  );

  const handleDeleteRule = useCallback((id: string) => {
    saveRulesToStorage(loadSavedRules().filter((r) => r.id !== id));
  }, []);

  const handleResetDefaultRules = useCallback(() => {
    saveRulesToStorage(DEFAULT_EDITORIAL_RULES);
    showToast('success', 'تمت استعادة القواعد التحريرية الافتراضية.');
  }, [showToast]);

  const handleImportRules = useCallback((imported: EditorialRule[]) => {
    saveRulesToStorage(imported);
  }, []);

  const activeRulesCount = useMemo(
    () => rules.reduce((acc, r) => acc + (r.enabled ? 1 : 0), 0),
    [rules]
  );

  return (
    <div className="min-h-screen flex bg-[#F8F9F7] text-[#18231F]">
      {/* Hidden Global File Input for TopBar Upload Button */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {/* RTL Right Navigation Sidebar */}
      <SidebarNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        document={document}
        edits={edits}
        activeRulesCount={activeRulesCount}
        onDownloadSampleDocx={handleDownloadSampleRaw}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeTab={activeTab}
          document={document}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onTriggerUpload={() => fileInputRef.current?.click()}
          onExportDocx={handleExportDocx}
          isExporting={isExporting}
        />

        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'editor' && (
            <DocumentWorkbench
              document={document}
              edits={edits}
              progress={progress}
              exportMode={exportMode}
              onChangeExportMode={setExportMode}
              enforceLotusFont={enforceLotusFont}
              onToggleEnforceLotusFont={setEnforceLotusFont}
              appendSourcesTable={appendSourcesTable}
              onToggleAppendSourcesTable={setAppendSourcesTable}
              sourcesCount={sourcesTable.length}
              complianceChecks={complianceChecks}
              useAiProofreading={enginePrefs.useAiProofreading}
              onToggleAiProofreading={(val) =>
                handleUpdatePreferences({ useAiProofreading: val })
              }
              enableParagraphImprovement={enginePrefs.enableParagraphImprovement}
              onToggleParagraphImprovement={(val) =>
                handleUpdatePreferences({ enableParagraphImprovement: val })
              }
              paragraphImprovements={paragraphImprovements}
              onImproveParagraph={handleImproveParagraph}
              onApplyParagraphImprovement={handleApplyParagraphImprovement}
              onDismissParagraphImprovement={handleDismissParagraphImprovement}
              enabledCategories={enabledCategories}
              onToggleCategory={handleToggleCategory}
              onFileSelected={handleFileSelected}
              onLoadSampleDocument={handleLoadSampleDocument}
              onDownloadSampleRaw={handleDownloadSampleRaw}
              onRunProofreading={handleRunProofreading}
              onUpdateEditStatus={handleUpdateEditStatus}
              onBulkUpdateStatus={handleBulkUpdateStatus}
              onManualEditParagraph={handleManualEditParagraph}
              onExportDocx={handleExportDocx}
              onExportAuditReport={handleExportAuditReport}
              onGoToRules={() => {
                setRulesSubTab('rules');
                setActiveTab('rules');
              }}
              onGoToSourcesTable={() => {
                setRulesSubTab('sources');
                setActiveTab('rules');
              }}
              onGoToSettings={() => setActiveTab('settings')}
              isExporting={isExporting}
            />
          )}

          {activeTab === 'diff' && (
            <DiffComparisonView
              document={document}
              edits={edits}
              onGoToEditor={() => setActiveTab('editor')}
            />
          )}

          {activeTab === 'rules' && (
            <RulesManagerView
              rules={rules}
              sourcesTable={sourcesTable}
              activeSubTab={rulesSubTab}
              onChangeSubTab={setRulesSubTab}
              onToggleRule={handleToggleRule}
              onAddRule={handleAddRule}
              onDeleteRule={handleDeleteRule}
              onResetDefaultRules={handleResetDefaultRules}
              onImportRules={handleImportRules}
              onUpdateSourceOrigin={handleUpdateSourceOrigin}
              onAddSourceEntry={handleAddSourceEntry}
              onDeleteSourceEntry={handleDeleteSourceEntry}
              onExportAuditReport={handleExportAuditReport}
            />
          )}

          {activeTab === 'settings' && (
            <EngineSettingsView
              preferences={enginePrefs}
              onUpdatePreferences={handleUpdatePreferences}
              onGoToEditor={() => setActiveTab('editor')}
            />
          )}
        </main>
      </div>

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 left-5 z-50 max-w-md flex items-center gap-2.5 px-4 py-3 rounded-lg border text-xs font-medium shadow-md no-print ${
            toast.type === 'success'
              ? 'bg-[#FFFFFF] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FFFFFF] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" />
          )}
          <span className="leading-snug">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="إغلاق الإشعار"
            className="p-0.5 text-[#7C8B84] hover:text-[#18231F] shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
