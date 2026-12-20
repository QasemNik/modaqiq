export type EditCategory =
  | 'quran'
  | 'hadith'
  | 'footnote'
  | 'grammar'
  | 'spelling'
  | 'punctuation'
  | 'phrase'
  | 'style'
  | 'custom';

export type EditStatus = 'pending' | 'accepted' | 'rejected';

export type EditSource = 'rule_engine' | 'ai_agent';

export type ExportMode = 'track_changes' | 'clean';

export type WorkspaceTab =
  | 'editor'
  | 'tashkeel'
  | 'hadith_search'
  | 'ocr'
  | 'diff'
  | 'rules'
  | 'settings';

export type TashkeelLevel = 'full' | 'case_endings' | 'light';

export type TashkeelEngineId = 'qwen_ar_gec' | 'gemini';

export interface TashkeelEngineStatus {
  qwenArGec: {
    model: string;
    endpointHost: string;
    ollamaReachable: boolean;
    modelInstalled: boolean;
    available: boolean;
    installedModels: string[];
  };
  gemini: {
    model: string;
    endpointHost: string;
    configured: boolean;
  };
}

export type OcrEngineId =
  | 'gemini'
  | 'ollama_nuqta'
  | 'ollama_qari'
  | 'ollama_gemma4'
  | 'python_surya'
  | 'python_paddle';

export type OcrEngineState =
  | 'active'
  | 'inactive_service'
  | 'inactive_model'
  | 'unconfigured';

export type OcrPromptProfile = 'auto' | 'strict_vlm' | 'compact_specialized';

export type PdfPageKind = 'text_clean' | 'text_garbled' | 'scanned';

export type OcrDpiOption = 150 | 200 | 300;

export interface OcrPreprocessOptions {
  dpi: OcrDpiOption;
  grayscale: boolean;
  enhanceContrast: boolean;
  forceVisualOcr: boolean;
  fromPage: number;
  toPage: number;
}

export interface PdfPageInspection {
  pageNumber: number;
  kind: PdfPageKind;
  extractedDirectText: string;
  charCount: number;
  arabicCharCount: number;
  garbledRatio: number;
  forceOcr: boolean;
}

export interface OcrEngineStatusItem {
  id: OcrEngineId;
  label: string;
  shortLabel: string;
  category: 'cloud' | 'local_ollama' | 'local_python';
  description: string;
  configured: boolean;
  available: boolean;
  engineState: OcrEngineState;
  stateLabel: string;
  isLocal: boolean;
  model: string;
  promptStrategy: 'strict_vlm' | 'compact_specialized' | 'native_ocr';
  setupHint?: string;
}

export interface OcrEnginesStatusPayload {
  engines: OcrEngineStatusItem[];
  ollamaReachable: boolean;
  ollamaHost: string;
  ollamaInstalledModels: string[];
  pythonOcrReachable: boolean;
  pythonOcrHost: string;
  pythonInstalledBackends: string[];
  pythonCudaAvailable: boolean;
  checkedAt: string;
}

export interface OcrPageResult {
  id: string;
  fileName: string;
  pageNumber?: number;
  mimeType: string;
  extractedText: string;
  sourceMode: 'direct_text' | 'visual_ocr';
  engineUsed: OcrEngineId | 'pdf_direct_text';
  modelUsed: string;
  wordCount: number;
  diacriticsCount: number;
  unclearCount: number;
  hasFootnotes: boolean;
  latencyMs: number;
}

export type AiProviderType = 'gemini' | 'ollama_gec';

export type PreferredAiProvider = 'auto' | AiProviderType;

export type ReasoningDepth = 'fast' | 'deep';

export type GrammarSeverity = 'confirmed' | 'possible';

export type GrammarDiscipline = 'nahw' | 'sarf';

export type LateSourceCenturyThreshold = 0 | 11 | 14 | 15;

export type WordPreviewMode = 'track_changes' | 'final' | 'original';

export interface EnginePreferences {
  useAiProofreading: boolean;
  /** Runs AI Layer 2 during the dedicated Nahw/Sarf audit in addition to Layer 1 offline rules */
  grammarAuditUseAi: boolean;
  /** Layer 3 protection: exempt ﴿...﴾ Quranic verses and «...» Ma'soom narrations from Nahw/Sarf warnings */
  grammarAuditSkipQuotes: boolean;
  /** Smart Triage: filter out clean/short/pure-quote paragraphs before sending bulk batches to AI */
  enableSmartTriage: boolean;
  enableParagraphImprovement: boolean;
  reasoningDepth: ReasoningDepth;
  preferredProvider: PreferredAiProvider;
  enableProviderFallback: boolean;
  /** Strict offline/local-only privacy guard: blocks any cloud AI transmission (Gemini) and forces fallback off */
  strictPrivacyMode: boolean;
  lateSourceWarningCentury: LateSourceCenturyThreshold;
}

export interface ProviderEndpointStatus {
  provider: AiProviderType;
  label: string;
  model: string;
  endpointHost: string;
  configured: boolean;
  isLocalEndpoint: boolean;
  /** Optional live probe metadata for local Ollama Qwen-Ar-GEC discovery */
  ollamaReachable?: boolean;
  modelInstalled?: boolean;
  installedModels?: string[];
}

export interface ServerAiStatus {
  defaultProvider: AiProviderType;
  provider: AiProviderType;
  providerLabel: string;
  model: string;
  endpointHost: string;
  configured: boolean;
  isLocalEndpoint: boolean;
  providers: {
    gemini: ProviderEndpointStatus;
    ollama_gec: ProviderEndpointStatus;
  };
}

export type AiErrorCode =
  | 'HTTP_400'
  | 'HTTP_401'
  | 'HTTP_403'
  | 'HTTP_404'
  | 'HTTP_429'
  | 'HTTP_502'
  | 'HTTP_503'
  | 'HTTP_504'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'NOT_CONFIGURED'
  | 'FORMAT_ERROR'
  | 'UNKNOWN_ERROR';

export interface ClassifiedAiError {
  code: AiErrorCode;
  httpStatus: number;
  retryable: boolean;
  title: string;
  message: string;
  hint: string;
  details?: string;
}

export interface ParagraphGrammarNote {
  original: string;
  suggested: string;
  ruleName: string;
  reason: string;
}

export interface ParagraphImprovementState {
  loading: boolean;
  actionKind?: 'improve' | 'standardize_footnote';
  fromCache?: boolean;
  error?: string;
  improvedText?: string;
  summary?: string;
  grammarNotes?: ParagraphGrammarNote[];
}

export type DocSourcePart =
  | 'document'
  | 'footnotes'
  | 'endnotes'
  | 'headers_footers';

export interface DocParagraph {
  id: string;
  xmlIndex: number;
  sourcePart: DocSourcePart;
  footnoteId?: string;
  /** Exact ZIP path for header/footer parts (e.g. word/header1.xml) */
  xmlPartPath?: string;
  styleName: string;
  styleLabel: string;
  isHeading: boolean;
  rawText: string;
  editedText: string;
  /** XML indices of consecutive empty <w:p> nodes (extra Enters) directly preceding this paragraph */
  extraEmptyBeforeXmlIndices?: number[];
}

export interface EditorialDocument {
  fileName: string;
  isSample: boolean;
  originalBuffer: ArrayBuffer;
  paragraphs: DocParagraph[];
  wordCount: number;
  footnoteCount: number;
  estimatedPages: number;
}

export interface EditorialEdit {
  id: string;
  paragraphId: string;
  original: string;
  suggested: string;
  category: EditCategory;
  source: EditSource;
  ruleName: string;
  reason: string;
  reference?: string;
  status: EditStatus;
  /** Non-destructive warning (e.g. late-century footnote source) that does not overwrite text */
  isAdvisory?: boolean;
  /** Non-destructive green verification badge (e.g. Quranic verse confirmed exact against local DB) */
  isVerified?: boolean;
  /** Marks a dedicated Nahw/Sarf warning (starts pending & non-destructive; optionally exportable as a Word Comment) */
  isGrammarWarning?: boolean;
  /** Severity level for Nahw/Sarf warnings */
  grammarSeverity?: GrammarSeverity;
  /** Sub-discipline for Nahw/Sarf warnings: syntax (نحو) vs morphology (صرف) */
  grammarDiscipline?: GrammarDiscipline;
  /** Marks removal of extra consecutive empty paragraphs (<w:p> Enters) preceding this paragraph */
  isEmptyEnterCleanup?: boolean;
  /** Optional exact UTF-16 character span inside the paragraph text for targeted single-occurrence edits */
  startOffset?: number;
  endOffset?: number;
  /** Optional surrounding context snippets used to disambiguate repeated phrases safely */
  contextBefore?: string;
  contextAfter?: string;
}

export interface EditHistoryEntry {
  edits: EditorialEdit[];
  label: string;
}

export interface EditorialRule {
  id: string;
  name: string;
  category: EditCategory;
  pattern: string;
  replacement: string;
  isRegex: boolean;
  flags?: string;
  scope?: 'all' | 'document' | 'footnotes';
  description: string;
  enabled: boolean;
  isCustom: boolean;
}

export interface SourceTableEntry {
  id: string;
  bookTitle: string;
  obtainedFrom: string;
  occurrences: number;
  advisoryNote?: string;
}

export interface ProofreadProgress {
  running: boolean;
  stage: 'idle' | 'rules' | 'ai' | 'done' | 'error';
  currentChunk: number;
  totalChunks: number;
  processedParagraphs: number;
  totalParagraphs: number;
  errorMessage?: string;
}

export interface CategoryMeta {
  id: EditCategory;
  label: string;
  shortLabel: string;
  accentText: string;
  accentBg: string;
  accentBorder: string;
}

export const CATEGORY_META: Record<EditCategory, CategoryMeta> = {
  quran: {
    id: 'quran',
    label: 'الآيات القرآنية',
    shortLabel: 'قرآن',
    accentText: 'text-[#8C6520]',
    accentBg: 'bg-[#FAF4E8]',
    accentBorder: 'border-[#E6D5B0]',
  },
  hadith: {
    id: 'hadith',
    label: 'الروايات وصيغ السلام',
    shortLabel: 'روايات وسلام',
    accentText: 'text-[#0F5C4D]',
    accentBg: 'bg-[#ECF6F3]',
    accentBorder: 'border-[#C5E2DA]',
  },
  footnote: {
    id: 'footnote',
    label: 'الهوامش والمصادر',
    shortLabel: 'هوامش ومصادر',
    accentText: 'text-[#0369A1]',
    accentBg: 'bg-[#F0F9FF]',
    accentBorder: 'border-[#BAE6FD]',
  },
  grammar: {
    id: 'grammar',
    label: 'النحو والصرف والإعراب',
    shortLabel: 'نحو وصرف',
    accentText: 'text-[#1D4ED8]',
    accentBg: 'bg-[#EFF6FF]',
    accentBorder: 'border-[#BFDBFE]',
  },
  spelling: {
    id: 'spelling',
    label: 'الإملاء والهمزات',
    shortLabel: 'إملاء',
    accentText: 'text-[#9F1239]',
    accentBg: 'bg-[#FFF1F2]',
    accentBorder: 'border-[#FECDD3]',
  },
  punctuation: {
    id: 'punctuation',
    label: 'علامات الترقيم والمسافات',
    shortLabel: 'ترقيم',
    accentText: 'text-[#334155]',
    accentBg: 'bg-[#F1F5F9]',
    accentBorder: 'border-[#CBD5E1]',
  },
  phrase: {
    id: 'phrase',
    label: 'تصحيح العبارات والتراكيب',
    shortLabel: 'عبارات',
    accentText: 'text-[#9A3412]',
    accentBg: 'bg-[#FFF7ED]',
    accentBorder: 'border-[#FED7AA]',
  },
  style: {
    id: 'style',
    label: 'تحسين الصياغة والأسلوب',
    shortLabel: 'تحسين الفقرات',
    accentText: 'text-[#6D28D9]',
    accentBg: 'bg-[#F5F3FF]',
    accentBorder: 'border-[#DDD6FE]',
  },
  custom: {
    id: 'custom',
    label: 'قواعد المحرّر المخصّصة',
    shortLabel: 'مخصّص',
    accentText: 'text-[#4338CA]',
    accentBg: 'bg-[#EEF2FF]',
    accentBorder: 'border-[#C7D2FE]',
  },
};
