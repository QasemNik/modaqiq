'use client';

import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export default class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'حدث خطأ غير متوقع في واجهة التطبيق.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Modaqiq UI ErrorBoundary:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      let displayMessage = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage) as {
          error?: string;
          operationType?: string;
        };
        if (parsed && typeof parsed.error === 'string') {
          displayMessage = `تعذّر إتمام عملية المزامنة السحابية (${parsed.operationType || 'read'}): ${parsed.error}`;
        }
      } catch {
        // Non-JSON error message
      }

      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center bg-[#F8F9F7] p-6"
        >
          <div className="max-w-md w-full bg-white border border-[#E1E5DF] rounded-xl p-6 space-y-4 text-right shadow-sm">
            <div className="flex items-center gap-2.5 text-[#991B1B]">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h2 className="text-base font-bold">تنبيه تقني في التطبيق</h2>
            </div>
            <p className="text-xs leading-relaxed text-[#4C5C56]">
              {displayMessage}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                if (typeof window !== 'undefined') {
                  window.location.reload();
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F5C4D] hover:bg-[#0B493D] transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>إعادة تحميل المحرّر</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
