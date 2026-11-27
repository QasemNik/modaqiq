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

export type WorkspaceTab = 'editor' | 'diff' | 'rules' | 'settings';

export type AiProviderType = 'gemini' | 'openai_compatible';

export type PreferredAiProvider = 'auto' | AiProviderType;

export type ReasoningDepth = 'fast' | 'deep';

export interface EnginePreferences {
  useAiProofreading: boolean;
  enableDeepGrammar: boolean;
  enableParagraphImprovement: boolean;
  reasoningDepth: ReasoningDepth;
  preferredProvider: PreferredAiProvider;
  enableProviderFallback: boolean;
}

export interface ProviderEndpointStatus {
  provider: AiProviderType;
  label: string;
  model: string;
  endpointHost: string;
  configured: boolean;
  isLocalEndpoint: boolean;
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
    openai_compatible: ProviderEndpointStatus;
    gemini: ProviderEndpointStatus;
  };
}

export interface ParagraphGrammarNote {
  original: string;
  suggested: string;
  ruleName: string;
  reason: string;
}

export interface ParagraphImprovementState {
  loading: boolean;
  error?: string;
  improvedText?: string;
  summary?: string;
  grammarNotes?: ParagraphGrammarNote[];
}

export interface DocParagraph {
  id: string;
  xmlIndex: number;
  sourcePart: 'document' | 'footnotes';
  footnoteId?: string;
  styleName: string;
  styleLabel: string;
  isHeading: boolean;
  rawText: string;
  editedText: string;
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
