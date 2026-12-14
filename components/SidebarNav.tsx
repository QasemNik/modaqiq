'use client';

import React from 'react';
import {
  BookMarked,
  BookOpen,
  Feather,
  FileCheck2,
  ScanText,
  GitCompareArrows,
  SlidersHorizontal,
  Settings2,
  Download,
  X,
} from 'lucide-react';
import { EditorialDocument, EditorialEdit, WorkspaceTab } from '@/lib/types';

interface SidebarNavProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  document: EditorialDocument | null;
  edits: EditorialEdit[];
  activeRulesCount: number;
  onDownloadSampleDocx: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'editor',
    label: 'محرّر المستندات',
    description: 'رفع Word والتدقيق التفاعلي',
    icon: FileCheck2,
  },
  {
    id: 'tashkeel',
    label: 'التشكيل',
    description: 'إدخال النص وإعرابه وتشكيله تلقائياً',
    icon: Feather,
  },
  {
    id: 'hadith_search',
    label: 'البحث في الأحاديث',
    description: 'بحث واستيراد قواعد الكتب الحديثية',
    icon: BookMarked,
  },
  {
    id: 'ocr',
    label: 'استخراج النص (OCR)',
    description: 'تحويل PDF وصور إلى Word',
    icon: ScanText,
  },
  {
    id: 'diff',
    label: 'المقارنة والمطابقة',
    description: 'مطابقة الخام والمُصحّح',
    icon: GitCompareArrows,
  },
  {
    id: 'rules',
    label: 'قواعد التحرير',
    description: 'القرآن والحديث والقواعد المخصّصة',
    icon: SlidersHorizontal,
  },
  {
    id: 'settings',
    label: 'إعدادات المحرّك',
    description: 'الوضع الأوفلاين واتصال الذكاء الاصطناعي',
    icon: Settings2,
  },
];

export default function SidebarNav({
  activeTab,
  onSelectTab,
  document,
  edits,
  activeRulesCount,
  onDownloadSampleDocx,
  mobileOpen,
  onCloseMobile,
}: SidebarNavProps) {
  const acceptedCount = edits.filter((e) => e.status === 'accepted').length;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#F1F3F0] border-l border-[#E1E5DF] text-[#18231F]">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-5 h-16 border-b border-[#E1E5DF]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#0F5C4D] text-white">
            <BookOpen className="h-4 w-4" />
          </div>
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-arabic-book text-xl font-bold tracking-tight text-[#18231F] whitespace-nowrap">
              مدقّق
            </span>
            <span className="text-[11px] font-mono font-medium text-[#5C6B65] whitespace-nowrap">
              Modaqiq
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="إغلاق القائمة"
          className="lg:hidden p-1.5 rounded-md text-[#52605B] hover:bg-[#E4E8E2] hover:text-[#18231F] transition-colors"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary Workspace Navigation */}
      <nav aria-label="أقسام المنصة" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        <div className="px-2 pb-2 text-xs font-medium text-[#5C6B65]">
          مساحات العمل
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          let countText = '';
          if (item.id === 'diff' && edits.length > 0) {
            countText = `${acceptedCount}/${edits.length}`;
          } else if (item.id === 'rules') {
            countText = String(activeRulesCount);
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-right transition-colors duration-150 ${
                isActive
                  ? 'bg-[#FFFFFF] text-[#0F5C4D] border border-[#D8DFD5]'
                  : 'text-[#3B4A44] hover:bg-[#E8ECE6] hover:text-[#18231F] border border-transparent'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-[#0F5C4D]' : 'text-[#5C6B65]'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold leading-tight whitespace-nowrap truncate">
                    {item.label}
                  </div>
                  <div className="text-[11px] text-[#5C6B65] truncate mt-0.5">
                    {item.description}
                  </div>
                </div>
              </div>
              {countText && (
                <span className="font-mono text-xs tabular-nums text-[#5C6B65] shrink-0">
                  {countText}
                </span>
              )}
            </button>
          );
        })}

        {/* Active Document Summary */}
        <div className="pt-6 mt-4 border-t border-[#E1E5DF] px-2">
          <div className="text-xs font-medium text-[#5C6B65] mb-2">
            المستند المفتوح حالياً
          </div>
          {document ? (
            <div className="space-y-1.5 text-xs text-[#3B4A44]">
              <div className="font-semibold text-[#18231F] truncate" title={document.fileName}>
                {document.fileName}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[#5C6B65] tabular-nums">
                <span>{document.paragraphs.length} فقرة</span>
                <span aria-hidden="true">·</span>
                <span>{document.wordCount.toLocaleString('ar-EG')} كلمة</span>
                {document.footnoteCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{document.footnoteCount} حاشية</span>
                  </>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#5C6B65] leading-relaxed">
              لم يُرفع مستند بعد. ارفع ملف Word (.docx) أو جرّب النص التراثي النموذجي.
            </p>
          )}
        </div>
      </nav>

      {/* Client Sample Download Footer */}
      <div className="p-3 border-t border-[#E1E5DF] space-y-2">
        <button
          type="button"
          onClick={onDownloadSampleDocx}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#18231F] bg-[#FFFFFF] border border-[#D8DFD5] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span>تحميل ملف Word نموذجي</span>
        </button>
        <div className="text-[11px] text-center text-[#5C6B65] leading-snug">
          مرجعية التحرير العلمي · مستلهم من المكتبات التراثية
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Right Sidebar */}
      <aside className="hidden lg:block w-[264px] shrink-0 h-screen sticky top-0 no-print">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden no-print">
          <div
            className="fixed inset-0 bg-[#18231F]/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <aside className="fixed inset-y-0 right-0 w-[280px] max-w-[85vw] z-10 shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
