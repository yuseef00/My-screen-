import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { resolveStaticAssetUrl } from '../utils/apiConfig';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isPermissionError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    isPermissionError: false,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const msg = error?.message || '';
    const isPermissionError =
      msg.includes('Missing or insufficient permissions') ||
      msg.includes('operationType');
    return { hasError: true, isPermissionError };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application error caught by ErrorBoundary:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center p-6 bg-[var(--surface-dim)] text-[var(--text-primary)]"
        >
          <div className="surface-panel rounded-2xl max-w-md w-full p-8 text-center flex flex-col items-center gap-4">
            <img
              src={resolveStaticAssetUrl('/assets/aistudio/jpeg_6e6ea67d.png')}
              alt="شاشتي"
              className="w-16 h-16 rounded-2xl object-contain"
            />
            <h1 className="text-xl font-bold">
              {this.state.isPermissionError
                ? 'تعذّر الوصول لبيانات الحساب'
                : 'حدث خطأ غير متوقع'}
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              {this.state.isPermissionError
                ? 'يرجى تسجيل الدخول مجدداً أو تحديث الصفحة لمزامنة بيانات حسابك بشكل سليم.'
                : 'نعتذر عن هذا الخلل المؤقت. يمكنك تحديث الصفحة للعودة مباشرة إلى شاشتي.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="tv-focus inline-flex items-center gap-2 px-6 py-2.5 rounded-full accent-bg text-sm font-bold cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>تحديث الصفحة</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
