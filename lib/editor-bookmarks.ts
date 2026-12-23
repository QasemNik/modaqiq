import { EditCategory, EditStatus } from './types';

export interface SavedFilterPreset {
  id: string;
  name: string;
  category: EditCategory | 'all';
  status: EditStatus | 'all';
  ruleName: string | 'all';
  createdAt: string;
}

export const BOOKMARKS_STORAGE_KEY = 'modaqiq_paragraph_bookmarks_v1';
export const FILTER_PRESETS_STORAGE_KEY = 'modaqiq_filter_presets_v1';
export const MAX_SAVED_FILTER_PRESETS = 20;
export const MAX_BOOKMARKS_PER_DOC = 500;

const VALID_CATEGORIES = new Set<string>([
  'all',
  'quran',
  'hadith',
  'footnote',
  'grammar',
  'spelling',
  'punctuation',
  'phrase',
  'style',
  'custom',
]);

const VALID_STATUSES = new Set<string>([
  'all',
  'pending',
  'accepted',
  'rejected',
]);

/**
 * Computes a deterministic storage key for a document's local paragraph bookmarks.
 */
export function buildDocumentBookmarkKey(
  activeDocumentId: string | null | undefined,
  fileName: string | null | undefined,
  paragraphCount: number
): string {
  const idPart = activeDocumentId?.trim();
  if (idPart) return `doc:${idPart}`;
  const namePart = fileName?.trim();
  if (!namePart) return '';
  return `file:${namePart}:${Math.max(0, paragraphCount)}`;
}

/**
 * Pure helper: validates and deduplicates an array of paragraph bookmark IDs.
 */
export function sanitizeBookmarkIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 160 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_BOOKMARKS_PER_DOC) break;
  }
  return out;
}

/**
 * Pure helper: toggles a paragraph ID in a bookmark list without mutating the input array.
 */
export function toggleBookmarkId(ids: readonly string[], paragraphId: string): string[] {
  const trimmed = paragraphId.trim();
  if (!trimmed) return [...ids];
  if (ids.includes(trimmed)) {
    return ids.filter((id) => id !== trimmed);
  }
  if (ids.length >= MAX_BOOKMARKS_PER_DOC) {
    return [...ids.slice(1), trimmed];
  }
  return [...ids, trimmed];
}

/**
 * Pure helper: validates a single saved filter preset entry from untrusted JSON/localStorage.
 */
export function sanitizeFilterPreset(raw: unknown): SavedFilterPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const name = typeof candidate.name === 'string' ? candidate.name.trim().slice(0, 60) : '';
  const category =
    typeof candidate.category === 'string' && VALID_CATEGORIES.has(candidate.category)
      ? (candidate.category as EditCategory | 'all')
      : null;
  const status =
    typeof candidate.status === 'string' && VALID_STATUSES.has(candidate.status)
      ? (candidate.status as EditStatus | 'all')
      : null;
  const ruleName =
    typeof candidate.ruleName === 'string' && candidate.ruleName.trim().length > 0
      ? candidate.ruleName.trim().slice(0, 120)
      : 'all';
  const createdAt =
    typeof candidate.createdAt === 'string' && candidate.createdAt.trim().length > 0
      ? candidate.createdAt.trim()
      : new Date(0).toISOString();

  if (!id || !name || !category || !status) return null;
  return { id, name, category, status, ruleName, createdAt };
}

/**
 * Pure helper: validates, deduplicates by id, and caps saved filter presets.
 */
export function sanitizeFilterPresetsList(
  raw: unknown,
  maxItems = MAX_SAVED_FILTER_PRESETS
): SavedFilterPreset[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SavedFilterPreset[] = [];
  for (const item of raw) {
    const clean = sanitizeFilterPreset(item);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * Pure helper: constructs a normalized filter preset record.
 */
export function createFilterPreset(
  name: string,
  category: EditCategory | 'all',
  status: EditStatus | 'all',
  ruleName: string | 'all',
  nowIso = new Date().toISOString()
): SavedFilterPreset | null {
  const cleanName = name.trim().slice(0, 60);
  if (!cleanName) return null;
  const cleanRule = ruleName.trim() || 'all';
  const suffix = Math.random().toString(36).slice(2, 7);
  return {
    id: `preset-${Date.now()}-${suffix}`,
    name: cleanName,
    category: VALID_CATEGORIES.has(category) ? category : 'all',
    status: VALID_STATUSES.has(status) ? status : 'all',
    ruleName: cleanRule,
    createdAt: nowIso,
  };
}

function readBookmarksMap(): Record<string, string[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const map: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!k || k.length > 240) continue;
      const cleanIds = sanitizeBookmarkIds(v);
      if (cleanIds.length > 0) map[k] = cleanIds;
    }
    return map;
  } catch {
    return {};
  }
}

export function loadDocumentBookmarks(docKey: string): string[] {
  if (!docKey) return [];
  const map = readBookmarksMap();
  return map[docKey] ?? [];
}

export function saveDocumentBookmarks(docKey: string, ids: readonly string[]): void {
  if (!docKey || typeof window === 'undefined') return;
  try {
    const map = readBookmarksMap();
    const clean = sanitizeBookmarkIds(ids);
    if (clean.length > 0) {
      map[docKey] = clean;
    } else {
      delete map[docKey];
    }
    window.localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private-browsing errors cleanly.
  }
}

export function loadSavedFilterPresets(): SavedFilterPreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FILTER_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return sanitizeFilterPresetsList(parsed);
  } catch {
    return [];
  }
}

export function saveSavedFilterPresets(presets: readonly SavedFilterPreset[]): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = sanitizeFilterPresetsList(presets);
    window.localStorage.setItem(FILTER_PRESETS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota or private-browsing errors cleanly.
  }
}
