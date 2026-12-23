'use client';

import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef } from 'react';
import { EditCategory, EditStatus, WordPreviewMode } from '@/lib/types';
import {
  loadDocumentBookmarks,
  loadSavedFilterPresets,
  MAX_SAVED_FILTER_PRESETS,
  SavedFilterPreset,
  saveDocumentBookmarks,
  saveSavedFilterPresets,
  toggleBookmarkId,
} from '@/lib/editor-bookmarks';
import { BookToolsTab } from './BookToolsModal';

export type MobilePane = 'word' | 'paragraphs' | 'edits';

export interface WorkbenchState {
  selectedParagraphId: string | null;
  filterCategory: EditCategory | 'all';
  filterStatus: EditStatus | 'all';
  filterRuleName: string | 'all';
  activeEditId: string | null;
  wordPreviewMode: WordPreviewMode;
  bookmarkedIds: string[];
  filterPresets: SavedFilterPreset[];
  bookToolsModal: {
    open: boolean;
    tab: BookToolsTab;
  };
  isRecentDrawerOpen: boolean;
  isNavigatorOpen: boolean;
  isInspectorOpen: boolean;
  mobilePane: MobilePane;
}

export type WorkbenchAction =
  | { type: 'SELECT_PARAGRAPH'; paragraphId: string | null; switchToWord?: boolean }
  | { type: 'TOGGLE_PARAGRAPH_SELECTION'; paragraphId: string }
  | { type: 'SELECT_ACTIVE_EDIT'; editId: string | null; paragraphId: string | null }
  | { type: 'SET_FILTER_CATEGORY'; category: EditCategory | 'all'; resetRule?: boolean }
  | { type: 'SET_FILTER_STATUS'; status: EditStatus | 'all' }
  | { type: 'SET_FILTER_RULE'; ruleName: string | 'all' }
  | { type: 'FILTER_BY_COMPLIANCE_CATEGORY'; category: EditCategory }
  | { type: 'SET_PREVIEW_MODE'; mode: WordPreviewMode }
  | { type: 'SET_BOOKMARKS'; paragraphIds: string[] }
  | { type: 'TOGGLE_BOOKMARK'; paragraphId: string }
  | { type: 'CLEAR_BOOKMARKS' }
  | { type: 'SET_FILTER_PRESETS'; presets: SavedFilterPreset[] }
  | { type: 'ADD_FILTER_PRESET'; preset: SavedFilterPreset }
  | { type: 'DELETE_FILTER_PRESET'; presetId: string }
  | { type: 'APPLY_FILTER_PRESET'; preset: SavedFilterPreset }
  | { type: 'OPEN_BOOK_TOOLS'; tab: BookToolsTab }
  | { type: 'CLOSE_BOOK_TOOLS' }
  | { type: 'SET_RECENT_DRAWER'; open: boolean }
  | { type: 'SET_NAVIGATOR_OPEN'; open: boolean }
  | { type: 'TOGGLE_NAVIGATOR' }
  | { type: 'SET_INSPECTOR_OPEN'; open: boolean }
  | { type: 'TOGGLE_INSPECTOR' }
  | { type: 'SET_MOBILE_PANE'; pane: MobilePane }
  | { type: 'CLEAR_ON_ESCAPE' }
  | { type: 'RESET_FILTERS' };

export const INITIAL_WORKBENCH_STATE: WorkbenchState = {
  selectedParagraphId: null,
  filterCategory: 'all',
  filterStatus: 'all',
  filterRuleName: 'all',
  activeEditId: null,
  wordPreviewMode: 'track_changes',
  bookmarkedIds: [],
  filterPresets: [],
  bookToolsModal: { open: false, tab: 'find_replace' },
  isRecentDrawerOpen: false,
  isNavigatorOpen: true,
  isInspectorOpen: true,
  mobilePane: 'word',
};

/**
 * Pure reducer governing interactive DocumentWorkbench selection, filters,
 * bookmarks, filter presets, layout panels, preview mode, and modals.
 */
export function workbenchReducer(
  state: WorkbenchState,
  action: WorkbenchAction
): WorkbenchState {
  switch (action.type) {
    case 'SELECT_PARAGRAPH':
      return {
        ...state,
        selectedParagraphId: action.paragraphId,
        ...(action.switchToWord ? { mobilePane: 'word' } : {}),
      };
    case 'TOGGLE_PARAGRAPH_SELECTION':
      return {
        ...state,
        selectedParagraphId:
          state.selectedParagraphId === action.paragraphId
            ? null
            : action.paragraphId,
      };
    case 'SELECT_ACTIVE_EDIT':
      return {
        ...state,
        activeEditId: action.editId,
        selectedParagraphId: action.paragraphId,
      };
    case 'SET_FILTER_CATEGORY':
      return {
        ...state,
        filterCategory: action.category,
        ...(action.resetRule ? { filterRuleName: 'all' } : {}),
      };
    case 'SET_FILTER_STATUS':
      return {
        ...state,
        filterStatus: action.status,
      };
    case 'SET_FILTER_RULE':
      return {
        ...state,
        filterRuleName: action.ruleName,
      };
    case 'FILTER_BY_COMPLIANCE_CATEGORY':
      return {
        ...state,
        filterCategory: action.category,
        selectedParagraphId: null,
        isInspectorOpen: true,
        mobilePane: 'edits',
      };
    case 'SET_PREVIEW_MODE':
      return {
        ...state,
        wordPreviewMode: action.mode,
      };
    case 'SET_BOOKMARKS':
      return {
        ...state,
        bookmarkedIds: action.paragraphIds,
      };
    case 'TOGGLE_BOOKMARK':
      return {
        ...state,
        bookmarkedIds: toggleBookmarkId(state.bookmarkedIds, action.paragraphId),
      };
    case 'CLEAR_BOOKMARKS':
      return {
        ...state,
        bookmarkedIds: [],
      };
    case 'SET_FILTER_PRESETS':
      return {
        ...state,
        filterPresets: action.presets,
      };
    case 'ADD_FILTER_PRESET': {
      const next = [
        action.preset,
        ...state.filterPresets.filter((p) => p.id !== action.preset.id),
      ].slice(0, MAX_SAVED_FILTER_PRESETS);
      return {
        ...state,
        filterPresets: next,
      };
    }
    case 'DELETE_FILTER_PRESET':
      return {
        ...state,
        filterPresets: state.filterPresets.filter((p) => p.id !== action.presetId),
      };
    case 'APPLY_FILTER_PRESET':
      return {
        ...state,
        filterCategory: action.preset.category,
        filterStatus: action.preset.status,
        filterRuleName: action.preset.ruleName,
        activeEditId: null,
      };
    case 'OPEN_BOOK_TOOLS':
      return {
        ...state,
        bookToolsModal: { open: true, tab: action.tab },
      };
    case 'CLOSE_BOOK_TOOLS':
      return {
        ...state,
        bookToolsModal: { ...state.bookToolsModal, open: false },
      };
    case 'SET_RECENT_DRAWER':
      return {
        ...state,
        isRecentDrawerOpen: action.open,
      };
    case 'SET_NAVIGATOR_OPEN':
      return {
        ...state,
        isNavigatorOpen: action.open,
      };
    case 'TOGGLE_NAVIGATOR':
      return {
        ...state,
        isNavigatorOpen: !state.isNavigatorOpen,
      };
    case 'SET_INSPECTOR_OPEN':
      return {
        ...state,
        isInspectorOpen: action.open,
      };
    case 'TOGGLE_INSPECTOR':
      return {
        ...state,
        isInspectorOpen: !state.isInspectorOpen,
      };
    case 'SET_MOBILE_PANE':
      return {
        ...state,
        mobilePane: action.pane,
      };
    case 'CLEAR_ON_ESCAPE':
      if (state.filterRuleName !== 'all') {
        return { ...state, filterRuleName: 'all' };
      }
      if (state.selectedParagraphId !== null) {
        return { ...state, selectedParagraphId: null };
      }
      return state;
    case 'RESET_FILTERS':
      return {
        ...state,
        selectedParagraphId: null,
        filterCategory: 'all',
        filterStatus: 'all',
        filterRuleName: 'all',
        activeEditId: null,
      };
    default:
      return state;
  }
}

interface WorkbenchContextValue {
  state: WorkbenchState;
  dispatch: React.Dispatch<WorkbenchAction>;
}

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

export function WorkbenchProvider({
  children,
  docKey = '',
}: {
  children: React.ReactNode;
  docKey?: string;
}) {
  const [state, dispatch] = useReducer(workbenchReducer, INITIAL_WORKBENCH_STATE);
  const hydratedDocKeyRef = useRef<string | null>(null);
  const presetsHydratedRef = useRef(false);

  // Hydrate document-scoped bookmarks whenever active document changes
  useEffect(() => {
    hydratedDocKeyRef.current = null;
    const loaded = loadDocumentBookmarks(docKey);
    dispatch({ type: 'SET_BOOKMARKS', paragraphIds: loaded });
    hydratedDocKeyRef.current = docKey;
  }, [docKey]);

  // Persist bookmarks only after hydration for the current document key
  useEffect(() => {
    if (!docKey || hydratedDocKeyRef.current !== docKey) return;
    saveDocumentBookmarks(docKey, state.bookmarkedIds);
  }, [docKey, state.bookmarkedIds]);

  // Hydrate editor filter presets once
  useEffect(() => {
    const loaded = loadSavedFilterPresets();
    dispatch({ type: 'SET_FILTER_PRESETS', presets: loaded });
    presetsHydratedRef.current = true;
  }, []);

  // Persist editor filter presets after hydration
  useEffect(() => {
    if (!presetsHydratedRef.current) return;
    saveSavedFilterPresets(state.filterPresets);
  }, [state.filterPresets]);

  const value = useMemo(() => ({ state, dispatch }), [state]);
  return (
    <WorkbenchContext.Provider value={value}>
      {children}
    </WorkbenchContext.Provider>
  );
}

export function useWorkbench(): WorkbenchContextValue {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) {
    throw new Error('useWorkbench must be used inside a <WorkbenchProvider>.');
  }
  return ctx;
}
