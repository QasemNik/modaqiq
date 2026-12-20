'use client';

import React from 'react';
import { Menu, Upload, Download, FileCheck2, Shield, ShieldCheck } from 'lucide-react';
import { EditorialDocument, ExportMode, WorkspaceTab } from '@/lib/types';
import { AppThemeId } from '@/lib/theme-preferences';
import ThemeSwitcher from './ThemeSwitcher';

interface TopBarProps {
  activeTab: WorkspaceTab;
  document: EditorialDocument | null;
  exportMode: ExportMode;
  themeId: AppThemeId;
  strictPrivacyMode: boolean;
  onToggleStrictPrivacy: () => void;
  onSelectTheme: (themeId: AppThemeId) => void;
  onOpenMobileMenu: () => void;
  onTriggerUpload: () => void;
  onExportDocx: (modeOverride?: ExportMode) => void;
  isExporting: boolean;
}

const TAB_LABELS: Record<WorkspaceTab, string> = {
  editor: 'محرّر المستندات',
  tashkeel: 'التشكيل',
  hadith_search: 'البحث في الأحاديث',
  ocr: 'استخراج النص العربي (OCR)',
  diff: 'المقارنة والمطابقة',
  rules: 'قواعد التحرير',
  settings: 'إعدادات المحرّك والاتصال',
};

export default function TopBar({
  activeTab,
  document,
  exportMode,
  themeId,
  strictPrivacyMode,
  onToggleStrictPrivacy,
  onSelectTheme,
  onOpenMobileMenu,
  onTriggerUpload,
  onExportDocx,
  isExporting,
}: TopBarProps) {
  const isTrackPrimary = exportMode === 'track_changes';

  return (
    <header className="sticky top-0 z-30 h-16 bg-[#FFFFFF]/95 backdrop-blur-sm border-b border-[#E1E5DF] px-4 lg:px-8 flex items-center justify-between gap-3 no-print">
      {/* Right Zone (RTL start): Mobile menu + Contextual Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="فتح القائمة"
          className="lg:hidden p-2 rounded-md text-[#3B4A44] hover:bg-[#F1F3F0] transition-colors shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>

        <nav aria-label="مسار التنقل" className="flex items-center gap-2 text-sm min-w-0">
          <span className="font-semibold text-[#18231F] whitespace-nowrap shrink-0">
            {TAB_LABELS[activeTab]}
          </span>
          {document && (activeTab === 'editor' || activeTab === 'diff') && (
            <>
              <span className="text-[#9AA5A0] shrink-0">/</span>
              <span
                className="text-[#5C6B65] truncate max-w-[140px] sm:max-w-[220px]"
                title={document.fileName}
              >
                {document.fileName}
              </span>
            </>
          )}
        </nav>
      </div>

      {/* Left Zone (RTL end): Privacy Toggle + Theme Switcher + Upload + Dual Word Downloads */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleStrictPrivacy}
          aria-pressed={strictPrivacyMode}
          title={
            strictPrivacyMode
              ? 'وضع الخصوصية الصارم مفعّل: تُحجب جميع الطلبات السحابية وتعمل المعالجة محلياً فقط. انقر للتبديل.'
              : 'وضع الخصوصية الصارم معطّل: يُسمح بالمحرّكات المحلية والسحابية حسب الإعداد. انقر لتفعيل الوضع المحلي فقط.'
          }
          className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
            strictPrivacyMode
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534] hover:bg-[#DCFCE7]'
              : 'bg-[#FFFFFF] border-[#D4DCD1] text-[#3B4A44] hover:border-[#0F5C4D] hover:text-[#0F5C4D]'
          }`}
        >
          {strictPrivacyMode ? (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Shield className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="hidden lg:inline">
            {strictPrivacyMode ? 'محلي فقط' : 'محلي / سحابي'}
          </span>
        </button>

        <ThemeSwitcher themeId={themeId} onSelectTheme={onSelectTheme} />

        <button
          type="button"
          onClick={onTriggerUpload}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap shrink-0"
        >
          <Upload className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden md:inline">رفع Word</span>
        </button>

        {document && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onExportDocx('track_changes')}
              disabled={isExporting}
              title="تحميل ملف Word مع تفعيل تعقّب التغييرات (Track Changes) لمراجعة كل تعديل داخل Microsoft Word"
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                isTrackPrimary
                  ? 'text-white bg-[#0F5C4D] hover:bg-[#0B493D]'
                  : 'text-[#0F5C4D] bg-[#EEF6F3] border border-[#B8D7CE] hover:bg-[#E1F0EA]'
              }`}
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isExporting ? 'جارٍ...' : 'Word (Track Changes)'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onExportDocx('clean')}
              disabled={isExporting}
              title="تحميل ملف Word المُصحّح بالنص النهائي النظيف الجاهز للطباعة والنشر"
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                !isTrackPrimary
                  ? 'text-white bg-[#0F5C4D] hover:bg-[#0B493D]'
                  : 'text-[#18231F] bg-[#FFFFFF] border border-[#CBD4C8] hover:border-[#0F5C4D] hover:text-[#0F5C4D]'
              }`}
            >
              <FileCheck2 className="h-3.5 w-3.5 shrink-0 text-[#0F5C4D]" />
              <span className="hidden sm:inline">Word المُصحّح</span>
              <span className="sm:hidden">المُصحّح</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
