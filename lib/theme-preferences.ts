export type AppThemeId =
  | 'light-paper'
  | 'light-parchment'
  | 'light-crisp'
  | 'light-sand'
  | 'light-sage'
  | 'light-lavender'
  | 'dark-emerald'
  | 'dark-ink';

export interface AppThemeDefinition {
  id: AppThemeId;
  mode: 'light' | 'dark';
  label: string;
  description: string;
  swatches: [string, string, string]; // [canvas, surface, accent]
}

export const APP_THEMES: AppThemeDefinition[] = [
  {
    id: 'light-paper',
    mode: 'light',
    label: 'الورق التراثي',
    description: 'أبيض دافئ هادئ مع أخضر زمردي أصيل (الافتراضي)',
    swatches: ['#F8F9F7', '#FFFFFF', '#0F5C4D'],
  },
  {
    id: 'light-parchment',
    mode: 'light',
    label: 'المخطوط الدافئ',
    description: 'عاجي مريح للعين لجلسات التحقيق والمراجعة الطويلة',
    swatches: ['#F3ECDF', '#FBF8F0', '#1E5B4B'],
  },
  {
    id: 'light-crisp',
    mode: 'light',
    label: 'النهار الصافي',
    description: 'خلفية أكاديمية ناصعة وتباين عالٍ مع أزرق كحلي',
    swatches: ['#F2F5F9', '#FFFFFF', '#1D4E89'],
  },
  {
    id: 'light-sand',
    mode: 'light',
    label: 'حبر الرمل',
    description: 'رملي ناعم مع لمسة عنّابية تراثية مريحة للقراءة العميقة',
    swatches: ['#F6F1EC', '#FFFDF9', '#8B3A2B'],
  },
  {
    id: 'light-sage',
    mode: 'light',
    label: 'نسيم الزيتون',
    description: 'خلفية زيتونية هادئة تقلّل إجهاد العين في جلسات التدقيق الطويلة',
    swatches: ['#EEF3EE', '#FBFDFB', '#2E6644'],
  },
  {
    id: 'light-lavender',
    mode: 'light',
    label: 'ضوء الفجر',
    description: 'لؤلؤي ناعم مع بنفسجي أكاديمي متوازن ووضوح عالٍ للتشكيل',
    swatches: ['#F4F2F8', '#FFFFFF', '#5B3A8C'],
  },
  {
    id: 'dark-emerald',
    mode: 'dark',
    label: 'ليل الزمرد',
    description: 'داكن زمردي عميق ومريح للتحرير والقراءة الليلية',
    swatches: ['#0D1513', '#15211E', '#1F9D7E'],
  },
  {
    id: 'dark-ink',
    mode: 'dark',
    label: 'الحبر الكحلي',
    description: 'ليلي فحمي كحلي بتباين واضح وأزرق سماوي هادئ',
    swatches: ['#0E121A', '#171D28', '#3B82F6'],
  },
];

export const DEFAULT_APP_THEME: AppThemeId = 'light-paper';
const THEME_STORAGE_KEY = 'modaqiq_theme_v1';

const VALID_THEME_IDS = new Set<AppThemeId>(APP_THEMES.map((t) => t.id));

let cachedTheme: AppThemeId | null = null;
const themeListeners = new Set<() => void>();

export function isDarkTheme(themeId: AppThemeId): boolean {
  return themeId === 'dark-emerald' || themeId === 'dark-ink';
}

export function getThemeDefinition(themeId: AppThemeId): AppThemeDefinition {
  return APP_THEMES.find((t) => t.id === themeId) ?? APP_THEMES[0];
}

export function applyThemeToDocument(themeId: AppThemeId): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = themeId;
  document.documentElement.style.colorScheme = isDarkTheme(themeId)
    ? 'dark'
    : 'light';
}

export function loadAppTheme(): AppThemeId {
  if (typeof window === 'undefined') return DEFAULT_APP_THEME;
  if (cachedTheme) return cachedTheme;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY) as AppThemeId | null;
    if (raw && VALID_THEME_IDS.has(raw)) {
      cachedTheme = raw;
      return cachedTheme;
    }
  } catch {
    // ignore storage errors gracefully
  }
  cachedTheme = DEFAULT_APP_THEME;
  return cachedTheme;
}

export function getServerAppTheme(): AppThemeId {
  return DEFAULT_APP_THEME;
}

export function subscribeAppTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  return () => {
    themeListeners.delete(listener);
  };
}

export function saveAppTheme(themeId: AppThemeId): void {
  const safeTheme = VALID_THEME_IDS.has(themeId) ? themeId : DEFAULT_APP_THEME;
  cachedTheme = safeTheme;
  applyThemeToDocument(safeTheme);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, safeTheme);
    } catch {
      // ignore storage quota issues
    }
  }
  themeListeners.forEach((listener) => listener());
}
