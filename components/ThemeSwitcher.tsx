'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, Sun } from 'lucide-react';
import {
  APP_THEMES,
  AppThemeId,
  getThemeDefinition,
  isDarkTheme,
} from '@/lib/theme-preferences';

interface ThemeSwitcherProps {
  themeId: AppThemeId;
  onSelectTheme: (themeId: AppThemeId) => void;
}

export default function ThemeSwitcher({
  themeId,
  onSelectTheme,
}: ThemeSwitcherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeTheme = getThemeDefinition(themeId);
  const darkActive = isDarkTheme(themeId);
  const lightThemes = APP_THEMES.filter((t) => t.mode === 'light');
  const darkThemes = APP_THEMES.filter((t) => t.mode === 'dark');

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="تغيير المظهر (٦ أوضاع نهارية ووضعان ليليان)"
        className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
      >
        {darkActive ? (
          <Moon className="h-3.5 w-3.5 text-[#0F5C4D] shrink-0" />
        ) : (
          <Sun className="h-3.5 w-3.5 text-[#0F5C4D] shrink-0" />
        )}
        <span className="hidden sm:inline">{activeTheme.label}</span>
        <span
          aria-hidden="true"
          className="flex items-center -space-x-1 space-x-reverse"
        >
          <span
            data-theme-swatch="true"
            className="h-3 w-3 rounded-full border border-black/15"
            style={{ backgroundColor: activeTheme.swatches[0] }}
          />
          <span
            data-theme-swatch="true"
            className="h-3 w-3 rounded-full border border-black/15"
            style={{ backgroundColor: activeTheme.swatches[2] }}
          />
        </span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute left-0 mt-2 w-[316px] max-h-[78vh] overflow-y-auto rounded-xl bg-[#FFFFFF] border border-[#D4DCD1] shadow-lg p-3 z-50 space-y-3"
        >
          <div className="flex items-center justify-between pb-2 border-b border-[#ECEFE9]">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#18231F]">
              <Palette className="h-3.5 w-3.5 text-[#0F5C4D]" />
              <span>مظهر المنصّة</span>
            </div>
            <span className="text-[11px] text-[#5C6B65]">
              ٦ نهاري · ٢ ليلي
            </span>
          </div>

          {/* 6 Light Modes */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-[#5C6B65]">
              <Sun className="h-3 w-3" />
              <span>الأوضاع النهارية (٦ أنماط)</span>
            </div>
            <div className="space-y-1">
              {lightThemes.map((t) => {
                const selected = t.id === themeId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      onSelectTheme(t.id);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-right border transition-colors ${
                      selected
                        ? 'bg-[#F2F8F6] border-[#0F5C4D]'
                        : 'bg-[#FAFBF9] border-transparent hover:border-[#D4DCD1]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        aria-hidden="true"
                        data-theme-swatch="true"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-black/15 overflow-hidden"
                        style={{ backgroundColor: t.swatches[0] }}
                      >
                        <span
                          data-theme-swatch="true"
                          className="h-3.5 w-3.5 rounded-full border border-black/10"
                          style={{ backgroundColor: t.swatches[2] }}
                        />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#18231F] truncate">
                          {t.label}
                        </div>
                        <div className="text-[10px] text-[#5C6B65] truncate">
                          {t.description}
                        </div>
                      </div>
                    </div>
                    {selected && (
                      <Check className="h-3.5 w-3.5 text-[#0F5C4D] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2 Dark Modes */}
          <div className="space-y-1.5 pt-2 border-t border-[#ECEFE9]">
            <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-[#5C6B65]">
              <Moon className="h-3 w-3" />
              <span>الأوضاع الليلية (نمطان)</span>
            </div>
            <div className="space-y-1">
              {darkThemes.map((t) => {
                const selected = t.id === themeId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      onSelectTheme(t.id);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-right border transition-colors ${
                      selected
                        ? 'bg-[#F2F8F6] border-[#0F5C4D]'
                        : 'bg-[#FAFBF9] border-transparent hover:border-[#D4DCD1]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        aria-hidden="true"
                        data-theme-swatch="true"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/15 overflow-hidden"
                        style={{ backgroundColor: t.swatches[0] }}
                      >
                        <span
                          data-theme-swatch="true"
                          className="h-3.5 w-3.5 rounded-full border border-white/20"
                          style={{ backgroundColor: t.swatches[2] }}
                        />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#18231F] truncate">
                          {t.label}
                        </div>
                        <div className="text-[10px] text-[#5C6B65] truncate">
                          {t.description}
                        </div>
                      </div>
                    </div>
                    {selected && (
                      <Check className="h-3.5 w-3.5 text-[#0F5C4D] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
