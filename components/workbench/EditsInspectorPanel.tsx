'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  BookMarked,
  Check,
  CheckCheck,
  CheckCircle2,
  Download,
  Keyboard,
  Layers,
  MessageSquareWarning,
  PanelLeftClose,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import {
  CATEGORY_META,
  EditCategory,
  EditStatus,
  EditorialEdit,
  ExportMode,
} from '@/lib/types';
import { extractGlossaryTermFromEdit } from '@/lib/ai-efficiency';
import { createFilterPreset } from '@/lib/editor-bookmarks';
import { useWorkbench } from './WorkbenchContext';

interface EditsInspectorPanelProps {
  allCategories: EditCategory[];
  allEdits: EditorialEdit[];
  totalEditsCount: number;
  filteredEdits: EditorialEdit[];
  stats: { accepted: number; rejected: number; pending: number };
  exportMode: ExportMode;
  isExporting: boolean;
  canUndo: boolean;
  undoLabel?: string;
  onUndoLastAction: () => void;
  canRedo: boolean;
  redoLabel?: string;
  onRedoLastAction: () => void;
  onUpdateEditStatus: (editId: string, status: EditStatus) => void;
  onBulkUpdateStatus: (status: EditStatus, category?: EditCategory) => void;
  onBulkUpdateByRule: (ruleName: string, status: EditStatus) => void;
  onAddTermToGlossaryFromEdit: (editId: string) => void;
  onExportDocx: (modeOverride?: ExportMode) => void;
  hideCollapseButton?: boolean;
}

interface RuleGroupSummary {
  ruleName: string;
  category: EditCategory;
  total: number;
  accepted: number;
  pending: number;
  rejected: number;
}

const INITIAL_EDITS_WINDOW = 80;
const EDITS_WINDOW_STEP = 80;

export default React.memo(function EditsInspectorPanel({
  allCategories,
  allEdits,
  totalEditsCount,
  filteredEdits,
  stats,
  exportMode,
  isExporting,
  canUndo,
  undoLabel,
  onUndoLastAction,
  canRedo,
  redoLabel,
  onRedoLastAction,
  onUpdateEditStatus,
  onBulkUpdateStatus,
  onBulkUpdateByRule,
  onAddTermToGlossaryFromEdit,
  onExportDocx,
  hideCollapseButton = false,
}: EditsInspectorPanelProps) {
  const { state: wb, dispatch } = useWorkbench();
  const { filterCategory, filterStatus, filterRuleName, activeEditId, filterPresets } = wb;

  const effectiveActiveEditId = useMemo(() => {
    if (activeEditId && filteredEdits.some((e) => e.id === activeEditId)) {
      return activeEditId;
    }
    return filteredEdits[0]?.id ?? null;
  }, [activeEditId, filteredEdits]);

  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [showRuleGroups, setShowRuleGroups] = useState(false);
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false);
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState('');

  const hasActiveFilter =
    filterCategory !== 'all' || filterStatus !== 'all' || filterRuleName !== 'all';

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault();
    const created = createFilterPreset(
      presetNameInput,
      filterCategory,
      filterStatus,
      filterRuleName
    );
    if (!created) return;
    dispatch({ type: 'ADD_FILTER_PRESET', preset: created });
    setPresetNameInput('');
    setIsSavingPreset(false);
  };

  const filterKey = `${filterCategory}:${filterStatus}:${filterRuleName}:${filteredEdits.length}`;
  const [windowState, setWindowState] = useState<{ key: string; limit: number }>({
    key: filterKey,
    limit: INITIAL_EDITS_WINDOW,
  });

  const effectiveLimit =
    windowState.key === filterKey ? windowState.limit : INITIAL_EDITS_WINDOW;
  const visibleEdits = useMemo(
    () => filteredEdits.slice(0, effectiveLimit),
    [filteredEdits, effectiveLimit]
  );
  const hasMore = visibleEdits.length < filteredEdits.length;

  const ruleGroups = useMemo<RuleGroupSummary[]>(() => {
    const map = new Map<string, RuleGroupSummary>();
    for (const e of allEdits) {
      if (e.isVerified) continue;
      if (filterCategory !== 'all' && e.category !== filterCategory) continue;
      let entry = map.get(e.ruleName);
      if (!entry) {
        entry = {
          ruleName: e.ruleName,
          category: e.category,
          total: 0,
          accepted: 0,
          pending: 0,
          rejected: 0,
        };
        map.set(e.ruleName, entry);
      }
      entry.total++;
      if (e.status === 'accepted') entry.accepted++;
      else if (e.status === 'rejected') entry.rejected++;
      else entry.pending++;
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [allEdits, filterCategory]);

  // Keep active edit card scrolled into view during keyboard navigation (J/K)
  useEffect(() => {
    if (!effectiveActiveEditId || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-edit-card-id="${CSS.escape(effectiveActiveEditId)}"]`
    );
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [effectiveActiveEditId]);

  useEffect(() => {
    const root = listRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || !hasMore || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setWindowState((prev) => ({
            key: filterKey,
            limit:
              (prev.key === filterKey ? prev.limit : INITIAL_EDITS_WINDOW) +
              EDITS_WINDOW_STEP,
          }));
        }
      },
      { root, rootMargin: '180px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [filterKey, hasMore]);

  return (
    <aside className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden flex flex-col min-w-0">
      <div className="px-4 py-3 border-b border-[#E1E5DF] bg-[#FAFBF9] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold text-[#18231F] truncate">
            سجل التعديلات والملاحظات ({filteredEdits.length})
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {totalEditsCount > 0 && (
              <button
                type="button"
                onClick={() => setShowShortcutsHelp((v) => !v)}
                title="اختصارات لوحة المفاتيح للمراجعة السريعة (J/K, A, R, G)"
                aria-label="اختصارات لوحة المفاتيح"
                className={`p-1.5 rounded-md transition-colors ${
                  showShortcutsHelp
                    ? 'bg-[#0F5C4D] text-white'
                    : 'text-[#5C6B65] hover:bg-[#ECEFE9] hover:text-[#18231F]'
                }`}
              >
                <Keyboard className="h-3.5 w-3.5" />
              </button>
            )}

            {canUndo && (
              <button
                type="button"
                onClick={onUndoLastAction}
                title={undoLabel ? `تراجع عن: ${undoLabel} (Ctrl+Z)` : 'تراجع عن آخر إجراء (Ctrl+Z)'}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] hover:bg-[#FEF3C7] transition-colors whitespace-nowrap"
              >
                <Undo2 className="h-3 w-3 shrink-0" />
                <span>تراجع</span>
              </button>
            )}

            {canRedo && (
              <button
                type="button"
                onClick={onRedoLastAction}
                title={redoLabel ? `إعادة: ${redoLabel} (Ctrl+Y)` : 'إعادة آخر إجراء (Ctrl+Y)'}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#0F5C4D] bg-[#F2F8F6] border border-[#C5E2DA] hover:bg-[#E4F2EE] transition-colors whitespace-nowrap"
              >
                <Redo2 className="h-3 w-3 shrink-0" />
                <span>إعادة</span>
              </button>
            )}

            {!hideCollapseButton && (
              <button
                type="button"
                onClick={() => dispatch({ type: 'SET_INSPECTOR_OPEN', open: false })}
                title="طيّ سجل التعديلات لتوسيع صفحة Word"
                aria-label="طيّ سجل التعديلات"
                className="hidden lg:inline-flex p-1.5 rounded-md text-[#5C6B65] hover:bg-[#ECEFE9] hover:text-[#18231F] transition-colors"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Keyboard Shortcuts Legend */}
        {showShortcutsHelp && totalEditsCount > 0 && (
          <div className="rounded-lg border border-[#D4E2DC] bg-[#F2F8F6] px-2.5 py-2 text-[11px] text-[#18231F] space-y-1">
            <div className="font-semibold text-[#0F5C4D]">
              اختصارات المراجعة السريعة بدون فأرة:
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[#3B4A44]">
              <span>
                <kbd className="px-1 py-0.5 rounded bg-white border border-[#C5E2DA] font-mono text-[10px]">
                  J / K
                </kbd>{' '}
                التالي/السابق
              </span>
              <span>
                <kbd className="px-1 py-0.5 rounded bg-white border border-[#C5E2DA] font-mono text-[10px]">
                  A
                </kbd>{' '}
                قبول
              </span>
              <span>
                <kbd className="px-1 py-0.5 rounded bg-white border border-[#C5E2DA] font-mono text-[10px]">
                  R
                </kbd>{' '}
                رفض
              </span>
              <span>
                <kbd className="px-1 py-0.5 rounded bg-white border border-[#C5E2DA] font-mono text-[10px]">
                  G
                </kbd>{' '}
                إضافة للمعجم
              </span>
              <span>
                <kbd className="px-1 py-0.5 rounded bg-white border border-[#C5E2DA] font-mono text-[10px]">
                  U
                </kbd>{' '}
                قيد المراجعة
              </span>
              <span>
                <kbd className="px-1 py-0.5 rounded bg-white border border-[#C5E2DA] font-mono text-[10px]">
                  Ctrl+Z
                </kbd>{' '}
                تراجع
              </span>
            </div>
          </div>
        )}

        {totalEditsCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  filterRuleName !== 'all'
                    ? onBulkUpdateByRule(filterRuleName, 'accepted')
                    : onBulkUpdateStatus(
                        'accepted',
                        filterCategory === 'all' ? undefined : filterCategory
                      )
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5C4D] hover:underline whitespace-nowrap"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>قبول الكل</span>
              </button>
              <span className="text-[#CBD4C8]">|</span>
              <button
                type="button"
                onClick={() =>
                  filterRuleName !== 'all'
                    ? onBulkUpdateByRule(filterRuleName, 'rejected')
                    : onBulkUpdateStatus(
                        'rejected',
                        filterCategory === 'all' ? undefined : filterCategory
                      )
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#5C6B65] hover:text-[#B91C1C] transition-colors whitespace-nowrap"
              >
                <X className="h-3 w-3" />
                <span>رفض الكل</span>
              </button>
              <span className="text-[#CBD4C8]">|</span>
              <button
                type="button"
                onClick={() =>
                  filterRuleName !== 'all'
                    ? onBulkUpdateByRule(filterRuleName, 'pending')
                    : onBulkUpdateStatus(
                        'pending',
                        filterCategory === 'all' ? undefined : filterCategory
                      )
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#92400E] hover:underline whitespace-nowrap"
              >
                <RotateCcw className="h-3 w-3" />
                <span>إعادة الكل</span>
              </button>
            </div>

            {ruleGroups.length > 0 && (
              <button
                type="button"
                onClick={() => setShowRuleGroups((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  showRuleGroups || filterRuleName !== 'all'
                    ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                    : 'bg-[#FFFFFF] text-[#3B4A44] border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D]'
                }`}
              >
                <Layers className="h-3 w-3 shrink-0" />
                <span>حسب القاعدة ({ruleGroups.length})</span>
              </button>
            )}
          </div>
        )}

        {/* Active Rule Filter Indicator */}
        {filterRuleName !== 'all' && (
          <div className="flex items-center justify-between gap-2 rounded-md bg-[#EFF6FF] border border-[#BFDBFE] px-2.5 py-1.5 text-[11px] text-[#1E40AF]">
            <span className="truncate font-medium">
              القاعدة المحدّدة: <strong>{filterRuleName}</strong>
            </span>
            <button
              type="button"
              onClick={() => dispatch({ type: 'SET_FILTER_RULE', ruleName: 'all' })}
              className="inline-flex items-center gap-0.5 text-[#1E40AF] hover:text-[#1D4ED8] font-semibold shrink-0"
            >
              <X className="h-3 w-3" />
              <span>إلغاء</span>
            </button>
          </div>
        )}

        {/* Group-by-Rule Bulk Action Drawer */}
        {showRuleGroups && ruleGroups.length > 0 && (
          <div className="rounded-lg border border-[#DCE4DD] bg-[#FFFFFF] divide-y divide-[#ECEFE9] max-h-52 overflow-y-auto">
            {ruleGroups.map((group) => {
              const cat = CATEGORY_META[group.category];
              const isSelectedRule = filterRuleName === group.ruleName;
              return (
                <div
                  key={group.ruleName}
                  className={`px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] transition-colors ${
                    isSelectedRule ? 'bg-[#F2F8F6]' : 'hover:bg-[#FAFBF9]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: 'SET_FILTER_RULE',
                        ruleName: isSelectedRule ? 'all' : group.ruleName,
                      })
                    }
                    className="text-right min-w-0 flex-1 space-y-0.5"
                    title="انقر لتصفية سجل التعديلات على هذه القاعدة فقط"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`font-semibold truncate ${cat.accentText}`}>
                        {group.ruleName}
                      </span>
                      <span className="text-[10px] font-mono text-[#5C6B65] shrink-0 tabular-nums">
                        ({group.total})
                      </span>
                    </div>
                    <div className="text-[10px] text-[#5C6B65] tabular-nums">
                      {group.accepted} مقبول · {group.pending} مراجعة · {group.rejected} مرفوض
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onBulkUpdateByRule(group.ruleName, 'accepted')}
                      title={`قبول جميع (${group.total}) تعديلات قاعدة «${group.ruleName}»`}
                      className="px-1.5 py-0.5 rounded bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] hover:bg-[#0F5C4D] hover:text-white font-medium transition-colors whitespace-nowrap"
                    >
                      قبول الكل
                    </button>
                    <button
                      type="button"
                      onClick={() => onBulkUpdateByRule(group.ruleName, 'rejected')}
                      title={`رفض جميع (${group.total}) تعديلات قاعدة «${group.ruleName}»`}
                      className="px-1.5 py-0.5 rounded bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] hover:bg-[#B91C1C] hover:text-white font-medium transition-colors whitespace-nowrap"
                    >
                      رفض الكل
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Filter Bar */}
        {totalEditsCount > 0 && (
          <div className="space-y-1.5">
            <select
              aria-label="تصفية حسب التصنيف"
              value={filterCategory}
              onChange={(e) =>
                dispatch({
                  type: 'SET_FILTER_CATEGORY',
                  category: e.target.value as EditCategory | 'all',
                  resetRule: true,
                })
              }
              className="w-full text-xs bg-[#FFFFFF] border border-[#D4DCD1] rounded-md px-2 py-1.5 text-[#18231F] focus:outline-none focus:border-[#0F5C4D]"
            >
              <option value="all">جميع التصنيفات</option>
              {allCategories.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_META[c].label}
                </option>
              ))}
            </select>

            <div
              role="group"
              aria-label="تصفية سريعة حسب الحالة"
              className="grid grid-cols-4 gap-1 bg-[#F1F3F0] p-0.5 rounded-lg border border-[#E1E5DF]"
            >
              {(
                [
                  { id: 'all', label: 'الكل', count: totalEditsCount },
                  { id: 'pending', label: 'مراجعة', count: stats.pending },
                  { id: 'accepted', label: 'مقبول', count: stats.accepted },
                  { id: 'rejected', label: 'مرفوض', count: stats.rejected },
                ] as const
              ).map((item) => {
                const isActive = filterStatus === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() =>
                      dispatch({
                        type: 'SET_FILTER_STATUS',
                        status: item.id as EditStatus | 'all',
                      })
                    }
                    className={`flex flex-col items-center justify-center rounded-md px-1 py-1 text-[10px] leading-tight transition-colors ${
                      isActive
                        ? 'bg-[#FFFFFF] text-[#0F5C4D] font-semibold border border-[#D4DCD1]'
                        : 'text-[#5C6B65] hover:text-[#18231F] border border-transparent'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    <span className="font-mono text-[9px] tabular-nums opacity-85">
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Saved Editor Filter Presets */}
            {(filterPresets.length > 0 || hasActiveFilter) && (
              <div className="space-y-1.5 pt-0.5">
                <div className="flex flex-wrap items-center gap-1">
                  {filterPresets.map((preset) => {
                    const isPresetActive =
                      filterCategory === preset.category &&
                      filterStatus === preset.status &&
                      filterRuleName === preset.ruleName;
                    return (
                      <div
                        key={preset.id}
                        className={`inline-flex items-center rounded-md border text-[10px] transition-colors ${
                          isPresetActive
                            ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                            : 'bg-[#FFFFFF] border-[#D4DCD1] text-[#3B4A44] hover:border-[#0F5C4D]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => dispatch({ type: 'APPLY_FILTER_PRESET', preset })}
                          className="px-2 py-0.5 font-medium truncate max-w-[140px]"
                          title={`تطبيق التصفية المحفوظة: ${preset.name}`}
                        >
                          {preset.name}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            dispatch({ type: 'DELETE_FILTER_PRESET', presetId: preset.id })
                          }
                          aria-label={`حذف التصفية ${preset.name}`}
                          className={`pl-1 pr-0.5 py-0.5 transition-opacity opacity-70 hover:opacity-100 ${
                            isPresetActive ? 'text-white' : 'text-[#5C6B65] hover:text-[#B91C1C]'
                          }`}
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    );
                  })}

                  {hasActiveFilter && !isSavingPreset && (
                    <button
                      type="button"
                      onClick={() => setIsSavingPreset(true)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-dashed border-[#0F5C4D]/60 text-[10px] font-medium text-[#0F5C4D] hover:bg-[#F2F8F6] transition-colors whitespace-nowrap"
                    >
                      <BookmarkPlus className="h-3 w-3 shrink-0" />
                      <span>حفظ التصفية</span>
                    </button>
                  )}
                </div>

                {isSavingPreset && (
                  <form onSubmit={handleSavePreset} className="flex items-center gap-1">
                    <input
                      type="text"
                      value={presetNameInput}
                      onChange={(e) => setPresetNameInput(e.target.value)}
                      placeholder="اسم التصفية (مثل: هوامش قيد المراجعة)"
                      maxLength={60}
                      autoFocus
                      className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-[#FFFFFF] border border-[#0F5C4D] rounded-md text-[#18231F] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-2 py-1 rounded-md bg-[#0F5C4D] text-white text-[11px] font-medium hover:bg-[#0B493D] whitespace-nowrap"
                    >
                      حفظ
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsSavingPreset(false);
                        setPresetNameInput('');
                      }}
                      aria-label="إلغاء حفظ التصفية"
                      className="p-1 rounded-md text-[#5C6B65] hover:bg-[#ECEFE9]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </form>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[10px] text-[#5C6B65] pt-0.5">
              <span>
                <kbd className="font-mono px-1 py-px rounded bg-[#F1F3F0] border border-[#D4DCD1] text-[#18231F]">
                  J/K
                </kbd>{' '}
                تنقّل
              </span>
              <span>·</span>
              <span>
                <kbd className="font-mono px-1 py-px rounded bg-[#F1F3F0] border border-[#D4DCD1] text-[#15803D]">
                  A
                </kbd>{' '}
                قبول
              </span>
              <span>·</span>
              <span>
                <kbd className="font-mono px-1 py-px rounded bg-[#F1F3F0] border border-[#D4DCD1] text-[#B91C1C]">
                  R
                </kbd>{' '}
                رفض
              </span>
              <span>·</span>
              <span>
                <kbd className="font-mono px-1 py-px rounded bg-[#F1F3F0] border border-[#D4DCD1] text-[#18231F]">
                  U
                </kbd>{' '}
                تعليق
              </span>
              <span>·</span>
              <span>
                <kbd className="font-mono px-1 py-px rounded bg-[#F1F3F0] border border-[#D4DCD1] text-[#18231F]">
                  G
                </kbd>{' '}
                معجم
              </span>
              <span>·</span>
              <span>
                <kbd className="font-mono px-1 py-px rounded bg-[#F1F3F0] border border-[#D4DCD1] text-[#B45309]">
                  B
                </kbd>{' '}
                علامة
              </span>
            </div>
          </div>
        )}
      </div>

      <div
        ref={listRef}
        className="divide-y divide-[#ECEFE9] max-h-[64vh] overflow-y-auto flex-1"
      >
        {totalEditsCount === 0 ? (
          <div className="p-8 text-center space-y-2.5">
            <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg bg-[#F1F3F0] text-[#5C6B65]">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="text-xs font-semibold text-[#18231F]">
              بانتظار تشغيل التدقيق التحريري
            </div>
            <p className="text-xs text-[#5C6B65] leading-relaxed">
              استخدم زر «بدء التدقيق التحريري» في الشريط العلوي لتظهر جميع التعديلات والتنبيهات هنا
              ومباشرةً داخل صفحة Word.
            </p>
          </div>
        ) : filteredEdits.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5C6B65]">
            لا توجد ملاحظات مطابقة للتصفية الحالية.
          </div>
        ) : (
          <>
            {visibleEdits.map((edit) => {
              const cat = CATEGORY_META[edit.category];
              const isAccepted = edit.status === 'accepted';
              const isRejected = edit.status === 'rejected';
              const isPending = edit.status === 'pending';
              const isActiveCard = effectiveActiveEditId === edit.id;
              const isVerifiedQuran = Boolean(edit.isVerified);
              const isGrammarWarn = Boolean(edit.isGrammarWarning);
              const isConfirmedGrammar = edit.grammarSeverity !== 'possible';
              const grammarDiscLabel =
                edit.grammarDiscipline === 'sarf' ? 'صرف' : 'نحو';
              const canApplyGrammarFix =
                isGrammarWarn &&
                !edit.isAdvisory &&
                Boolean(edit.suggested) &&
                edit.suggested !== edit.original;
              const glossaryCandidate =
                !edit.isEmptyEnterCleanup && !isVerifiedQuran
                  ? extractGlossaryTermFromEdit(edit.original)
                  : '';

              return (
                <div
                  key={edit.id}
                  data-edit-card-id={edit.id}
                  onClick={() =>
                    dispatch({
                      type: 'SELECT_ACTIVE_EDIT',
                      editId: edit.id,
                      paragraphId: edit.paragraphId,
                    })
                  }
                  className={`p-3.5 space-y-2.5 transition-colors cursor-pointer [content-visibility:auto] [contain-intrinsic-size:auto_150px] ${
                    isActiveCard
                      ? 'bg-[#F2F8F6]/70 ring-1 ring-inset ring-[#0F5C4D]/40'
                      : isRejected
                        ? 'bg-[#FAFBF9] opacity-75'
                        : 'bg-[#FFFFFF] hover:bg-[#FAFBF9]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isVerifiedQuran ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D] shrink-0" />
                      ) : isGrammarWarn ? (
                        <MessageSquareWarning
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isConfirmedGrammar ? 'text-[#DC2626]' : 'text-[#2563EB]'
                          }`}
                        />
                      ) : (
                        edit.isAdvisory && (
                          <AlertTriangle className="h-3.5 w-3.5 text-[#D97706] shrink-0" />
                        )
                      )}
                      <span
                        className={`font-semibold truncate ${
                          isVerifiedQuran ? 'text-[#15803D]' : cat.accentText
                        }`}
                      >
                        {isVerifiedQuran
                          ? 'مطابقة المصحف المحلي'
                          : isGrammarWarn
                            ? `${isConfirmedGrammar ? 'خطأ مؤكد' : 'تنبيه محتمل'} · ${grammarDiscLabel}`
                            : cat.label}
                      </span>
                      <span className="text-[#9AA5A0]" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[#5C6B65] truncate text-[11px]">
                        {edit.source === 'ai_agent' ? 'تحليل ذكي' : 'محرّك أوفلاين'}
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-medium shrink-0 ${
                        isVerifiedQuran || isAccepted
                          ? 'text-[#15803D]'
                          : isRejected
                            ? 'text-[#B91C1C]'
                            : isGrammarWarn
                              ? isConfirmedGrammar
                                ? 'text-[#DC2626]'
                                : 'text-[#1D4ED8]'
                              : 'text-[#B45309]'
                      }`}
                    >
                      {isVerifiedQuran
                        ? 'مطابق للمصحف'
                        : isGrammarWarn
                          ? isAccepted
                            ? 'مُطبّق'
                            : isRejected
                              ? 'مُتجاهَل'
                              : 'تنبيه (Comment)'
                          : edit.isAdvisory
                            ? isAccepted
                              ? 'تمت المراجعة'
                              : isRejected
                                ? 'مُتجاهَل'
                                : 'تنبيه'
                            : isAccepted
                              ? 'مقبول'
                              : isRejected
                                ? 'مرفوض'
                                : 'قيد المراجعة'}
                    </span>
                  </div>

                  {isVerifiedQuran ? (
                    <div className="rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] p-2.5 space-y-1 text-xs text-[#065F46]">
                      <div className="font-semibold">
                        مطابق حرفياً وتشكِيلاً لقاعدة المصحف المحلية
                      </div>
                      <div className="font-arabic-book text-base font-bold text-[#047857] break-words">
                        {edit.original}
                      </div>
                      {edit.reference && (
                        <div className="text-[11px] font-medium text-[#065F46]/90">
                          {edit.reference}
                        </div>
                      )}
                    </div>
                  ) : isGrammarWarn ? (
                    <div
                      className={`rounded-lg border p-2.5 space-y-1 font-arabic-book text-base leading-relaxed ${
                        isConfirmedGrammar
                          ? 'bg-[#FEF2F2]/75 border-[#FECACA]'
                          : 'bg-[#EFF6FF]/75 border-[#BFDBFE]'
                      }`}
                    >
                      <div
                        className={`font-sans text-[11px] font-medium ${
                          isConfirmedGrammar ? 'text-[#991B1B]' : 'text-[#1E40AF]'
                        }`}
                      >
                        تنبيه صرفي/نحوي غير إتلافي (يُدرج كتعليق Word ما لم تطبّق التصحيح)
                      </div>
                      <div className="text-[#991B1B] font-semibold break-words">
                        {edit.original}
                      </div>
                      {canApplyGrammarFix && (
                        <div className="text-[#15803D] font-bold break-words">
                          ← {edit.suggested}
                        </div>
                      )}
                    </div>
                  ) : edit.isAdvisory ? (
                    <div className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] p-2.5 space-y-1 text-xs text-[#92400E]">
                      <div className="font-semibold">
                        {edit.category === 'quran'
                          ? 'تنبيه مراجعة قرآنية (لا يغيّر النص تلقائياً)'
                          : 'تنبيه مصدر متأخر (لا يغيّر نص الهامش تلقائياً)'}
                      </div>
                      <div className="font-arabic-book text-sm font-bold text-[#78350F]">
                        {edit.reference || edit.original}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg bg-[#F8F9F7] border border-[#ECEFE9] p-2.5 space-y-1 font-arabic-book text-base leading-relaxed">
                      <div className="text-[#B91C1C] line-through decoration-[#B91C1C]/60 break-words">
                        {edit.original}
                      </div>
                      <div className="text-[#15803D] font-bold break-words">
                        {edit.suggested}
                      </div>
                    </div>
                  )}

                  <div className="text-xs text-[#4C5C56] leading-relaxed">
                    <span className="font-semibold text-[#18231F]">{edit.ruleName}: </span>
                    {edit.reason}
                    {edit.reference && !edit.isAdvisory && (
                      <span className="block mt-1 text-[#8C6520] font-medium">
                        المرجع: {edit.reference}
                      </span>
                    )}
                  </div>

                  <div
                    className="flex flex-wrap items-center justify-between gap-2 pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          dispatch({
                            type: 'SELECT_PARAGRAPH',
                            paragraphId: edit.paragraphId,
                            switchToWord: true,
                          })
                        }
                        className="text-[11px] text-[#5C6B65] hover:text-[#0F5C4D] hover:underline whitespace-nowrap"
                      >
                        إظهار في Word
                      </button>

                      {glossaryCandidate && (
                        <button
                          type="button"
                          onClick={() => onAddTermToGlossaryFromEdit(edit.id)}
                          title={`إضافة «${glossaryCandidate}» إلى معجم الكتاب وإزالة جميع ملاحظاته المطابقة في كامل المستند (اختصار G)`}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] hover:underline whitespace-nowrap"
                        >
                          <BookMarked className="h-3 w-3 shrink-0" />
                          <span>إضافة للمعجم</span>
                        </button>
                      )}
                    </div>

                    {!isVerifiedQuran && (
                      <div className="flex items-center gap-1">
                        {(!isGrammarWarn || canApplyGrammarFix) && (
                          <button
                            type="button"
                            onClick={() => onUpdateEditStatus(edit.id, 'accepted')}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                              isAccepted
                                ? 'bg-[#0F5C4D] text-white'
                                : 'bg-[#F1F3F0] text-[#18231F] hover:bg-[#0F5C4D] hover:text-white'
                            }`}
                          >
                            <Check className="h-3 w-3" />
                            <span>
                              {isGrammarWarn
                                ? 'تطبيق التصحيح'
                                : edit.isAdvisory
                                  ? 'تمت المراجعة'
                                  : 'قبول'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onUpdateEditStatus(edit.id, 'rejected')}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                            isRejected
                              ? 'bg-[#B91C1C] text-white'
                              : 'bg-[#F1F3F0] text-[#3B4A44] hover:bg-[#FEE2E2] hover:text-[#B91C1C]'
                          }`}
                        >
                          <X className="h-3 w-3" />
                          <span>{edit.isAdvisory || isGrammarWarn ? 'تجاهل' : 'رفض'}</span>
                        </button>
                        {!isPending && (
                          <button
                            type="button"
                            onClick={() => onUpdateEditStatus(edit.id, 'pending')}
                            title="إرجاع التعديل إلى الحالة السابقة (قيد المراجعة)"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A] hover:bg-[#FEF3C7] transition-colors whitespace-nowrap"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>تراجع</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {hasMore && (
              <div ref={sentinelRef} className="p-3 text-center bg-[#FAFBF9]">
                <button
                  type="button"
                  onClick={() =>
                    setWindowState({
                      key: filterKey,
                      limit: effectiveLimit + EDITS_WINDOW_STEP,
                    })
                  }
                  className="text-xs font-medium text-[#0F5C4D] hover:underline tabular-nums"
                >
                  عرض المزيد من الملاحظات ({visibleEdits.length} من {filteredEdits.length})
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {totalEditsCount > 0 && (
        <div className="p-3.5 border-t border-[#E1E5DF] bg-[#FAFBF9] space-y-2">
          <div className="flex items-center justify-between text-[11px] text-[#5C6B65] tabular-nums">
            <span>جاهز بـ {stats.accepted} تعديل مقبول</span>
            <span className="font-medium text-[#0F5C4D]">
              {exportMode === 'track_changes' ? 'نمط Track Changes' : 'نص نهائي نظيف'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onExportDocx('track_changes')}
              disabled={isExporting}
              title="تحميل ملف Word مُصحّح مع تعقّب التغييرات (<w:ins>/<w:del>)"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isExporting ? 'جارٍ التجهيز...' : 'تحميل Word (Track Changes)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onExportDocx('clean')}
              disabled={isExporting}
              title="تحميل نسخة Word نظيفة بدون علامات تعقّب التغييرات"
              className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[#3B4A44] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              نسخة نظيفة
            </button>
          </div>
        </div>
      )}
    </aside>
  );
});
