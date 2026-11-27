import { EnginePreferences } from './types';

const PREFS_STORAGE_KEY = 'almuharrir_engine_prefs_v1';

export const DEFAULT_ENGINE_PREFERENCES: EnginePreferences = {
  useAiProofreading: true,
  enableDeepGrammar: true,
  enableParagraphImprovement: false,
  reasoningDepth: 'fast',
  preferredProvider: 'auto',
  enableProviderFallback: true,
};

const listeners = new Set<() => void>();
let cachedPrefs: EnginePreferences | null = null;

function notifyPrefsListeners() {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeEnginePreferences(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getServerEnginePreferencesSnapshot(): EnginePreferences {
  return DEFAULT_ENGINE_PREFERENCES;
}

export function loadEnginePreferences(): EnginePreferences {
  if (typeof window === 'undefined') return DEFAULT_ENGINE_PREFERENCES;
  if (cachedPrefs) return cachedPrefs;

  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      cachedPrefs = DEFAULT_ENGINE_PREFERENCES;
      return cachedPrefs;
    }
    const parsed = JSON.parse(raw) as Partial<EnginePreferences>;
    cachedPrefs = {
      useAiProofreading:
        typeof parsed.useAiProofreading === 'boolean'
          ? parsed.useAiProofreading
          : DEFAULT_ENGINE_PREFERENCES.useAiProofreading,
      enableDeepGrammar:
        typeof parsed.enableDeepGrammar === 'boolean'
          ? parsed.enableDeepGrammar
          : DEFAULT_ENGINE_PREFERENCES.enableDeepGrammar,
      enableParagraphImprovement:
        typeof parsed.enableParagraphImprovement === 'boolean'
          ? parsed.enableParagraphImprovement
          : DEFAULT_ENGINE_PREFERENCES.enableParagraphImprovement,
      reasoningDepth:
        parsed.reasoningDepth === 'deep' || parsed.reasoningDepth === 'fast'
          ? parsed.reasoningDepth
          : DEFAULT_ENGINE_PREFERENCES.reasoningDepth,
      preferredProvider:
        parsed.preferredProvider === 'auto' ||
        parsed.preferredProvider === 'gemini' ||
        parsed.preferredProvider === 'openai_compatible'
          ? parsed.preferredProvider
          : DEFAULT_ENGINE_PREFERENCES.preferredProvider,
      enableProviderFallback:
        typeof parsed.enableProviderFallback === 'boolean'
          ? parsed.enableProviderFallback
          : DEFAULT_ENGINE_PREFERENCES.enableProviderFallback,
    };
    return cachedPrefs;
  } catch {
    cachedPrefs = DEFAULT_ENGINE_PREFERENCES;
    return cachedPrefs;
  }
}

export function saveEnginePreferences(next: EnginePreferences): void {
  cachedPrefs = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
  }
  notifyPrefsListeners();
}
