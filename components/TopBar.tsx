'use client';

import React from 'react';
import { Menu, Upload, Download } from 'lucide-react';
import { EditorialDocument, WorkspaceTab } from '@/lib/types';

interface TopBarProps {
  activeTab: WorkspaceTab;
  document: EditorialDocument | null;
  onOpenMobileMenu: () => void;
  onTriggerUpload: () => void;
  onExportDocx: () => void;
  isExporting: boolean;
}

const TAB_LABELS: Record<WorkspaceTab, string> = {
  editor: 'محرّر المستندات',
  diff: 'المقارنة والمطابقة',
  rules: 'قواعد التحرير',
  settings: 'إعدادات المحرّك والاتصال',
};

export default function TopBar({
  activeTab,
  document,
  onOpenMobileMenu,
  onTriggerUpload,
  onExportDocx,
  isExporting,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-16 bg-[#FFFFFF]/95 backdrop-blur-sm border-b border-[#E1E5DF] px-4 lg:px-8 flex items-center justify-between gap-6 no-print">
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
                className="text-[#5C6B65] truncate max-w-[180px] sm:max-w-[320px]"
                title={document.fileName}
              >
                {document.fileName}
              </span>
            </>
          )}
        </nav>
      </div>

      {/* Left Zone (RTL end): 1–2 Primary Actions */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onTriggerUpload}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D4DCD1] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap shrink-0"
        >
          <Upload className="h-3.5 w-3.5 shrink-0" />
          <span>رفع ملف Word</span>
        </button>

        {document && (
          <button
            type="button"
            onClick={onExportDocx}
            disabled={isExporting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>{isExporting ? 'جارٍ التصدير...' : 'تصدير Word المُصحّح'}</span>
          </button>
        )}
      </div>
    </header>
  );
}
