'use client';

import React, { useEffect } from 'react';
import {
  CheckCircle2,
  Clock,
  FileText,
  FolderClock,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { WorkspaceDocumentSummary } from '@/lib/session-storage';

interface RecentDocumentsDrawerProps {
  isOpen: boolean;
  documents: WorkspaceDocumentSummary[];
  activeDocumentId: string | null;
  loadingDocId: string | null;
  onSelectDocument: (docId: string) => void;
  onDeleteDocument: (docId: string) => void;
  onClose: () => void;
}

function formatArabicRelativeTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export default function RecentDocumentsDrawer({
  isOpen,
  documents,
  activeDocumentId,
  loadingDocId,
  onSelectDocument,
  onDeleteDocument,
  onClose,
}: RecentDocumentsDrawerProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="الفصول والمستندات الأخيرة المحفوظة محلياً"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[85vh] bg-[#FFFFFF] border border-[#DCE3DA] rounded-2xl shadow-xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E1E5DF] bg-[#F8FAF8] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FolderClock className="h-4 w-4 text-[#0F5C4D]" />
            <div>
              <h2 className="text-sm font-bold text-[#18231F]">
                الفصول والمستندات المحفوظة ({documents.length})
              </h2>
              <p className="text-[11px] text-[#5C6B65]">
                محفوظة محلياً في متصفحك (IndexedDB) للتنقّل الفوري بين فصول الكتاب دون إعادة
                الرفع
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-[#5C6B65] hover:bg-[#EAEFE9] hover:text-[#18231F] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {documents.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#5C6B65]">
              لا توجد مستندات محفوظة بعد. عند رفع ملف Word سيُحفظ تلقائياً هنا.
            </div>
          ) : (
            documents.map((doc) => {
              const isActive = doc.id === activeDocumentId;
              const isLoading = doc.id === loadingDocId;
              return (
                <div
                  key={doc.id}
                  className={`p-4 rounded-xl border transition-colors ${
                    isActive
                      ? 'border-[#0F5C4D] bg-[#F2F8F6]'
                      : 'border-[#E1E5DF] bg-[#FFFFFF] hover:border-[#B8D7CE]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1 flex-1">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-[#0F5C4D] shrink-0" />
                        <span
                          className="text-sm font-bold text-[#18231F] truncate"
                          title={doc.fileName}
                        >
                          {doc.fileName}
                        </span>
                        {isActive && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0F5C4D] text-white text-[10px] font-semibold shrink-0">
                            <CheckCircle2 className="h-3 w-3" />
                            مفتوح حالياً
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5C6B65] tabular-nums">
                        <span>{doc.wordCount.toLocaleString('ar-EG')} كلمة</span>
                        <span>·</span>
                        <span>نحو {doc.estimatedPages} صفحة</span>
                        <span>·</span>
                        <span>
                          {doc.editsCount} ملاحظة ({doc.acceptedCount} مقبول /{' '}
                          {doc.pendingCount} قيد المراجعة)
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatArabicRelativeTime(doc.savedAt)}
                        </span>
                      </div>

                      {/* Review Progress Bar */}
                      <div className="pt-1.5 flex items-center gap-2.5">
                        <div className="flex-1 h-1.5 rounded-full bg-[#E6EBE4] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0F5C4D] transition-all"
                            style={{ width: `${doc.reviewPercent}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-semibold text-[#0F5C4D] tabular-nums shrink-0">
                          إنجاز المراجعة: {doc.reviewPercent}%
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => onSelectDocument(doc.id)}
                          disabled={Boolean(loadingDocId)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] disabled:opacity-60 transition-colors"
                        >
                          {isLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : null}
                          <span>فتح الفصل</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteDocument(doc.id)}
                        disabled={Boolean(loadingDocId)}
                        title="حذف هذا الفصل من السجل المحلي"
                        aria-label={`حذف ${doc.fileName}`}
                        className="p-1.5 rounded-lg text-[#7C8B84] hover:text-[#991B1B] hover:bg-[#FEF2F2] transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
