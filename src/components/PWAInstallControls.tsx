import { useEffect, useRef, useState } from 'react';
import { Download, Tv, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { normalizeRemoteAction } from '../utils/tvPlatform';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, tvPlatform, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!showGuide) return;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      const action = normalizeRemoteAction(e, false);
      if (action === 'back') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setShowGuide(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [showGuide]);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="tv-focus inline-flex items-center gap-2 px-4 py-2 rounded-full accent-bg text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap shadow-sm"
      >
        <Download className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
        <span>تثبيت التطبيق على الشاشة</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="tv-focus inline-flex items-center gap-2 px-4 py-2 rounded-full surface-panel hover:border-[var(--accent)] text-xs sm:text-sm font-bold text-ink cursor-pointer whitespace-nowrap"
      >
        <Tv className="w-4 h-4 accent-text" strokeWidth={2} aria-hidden="true" />
        <span>{isIOS ? 'إضافة للشاشة الرئيسية' : 'تثبيت على شاشة التلفاز'}</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="دليل التثبيت على الشاشة"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="surface-panel rounded-2xl p-6 max-w-md w-full flex flex-col gap-4 text-right shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-ink">
                {isIOS ? 'تثبيت شاشتي على iPhone / iPad' : 'تشغيل شاشتي على شاشة التلفاز'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="إغلاق الدليل"
                className="tv-focus w-9 h-9 rounded-full surface-elevated flex items-center justify-center text-ink cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-sm text-muted leading-relaxed flex flex-col gap-2 list-decimal pr-5">
                <li>اضغط زر المشاركة في متصفح Safari.</li>
                <li>اختر «إضافة إلى الشاشة الرئيسية» لتشغيل شاشتي بملء الشاشة.</li>
              </ol>
            ) : (
              <div className="text-sm text-muted leading-relaxed flex flex-col gap-2.5">
                <p>
                  <strong className="text-ink">شاشات Android TV و Google TV:</strong> افتح التطبيق من
                  متصفح التلفاز واضغط «إضافة للشاشة الرئيسية» أو «تثبيت التطبيق» ليعمل كتطبيق تلفاز مستقل.
                </p>
                <p>
                  <strong className="text-ink">شاشات إل جي (LG webOS):</strong>{' '}
                  {tvPlatform === 'webos'
                    ? 'متصفح webOS يدعم التشغيل الفوري بأسهم الريموت وزر الرجوع وتبديل القنوات.'
                    : 'افتح رابط شاشتي من متصفح الشاشة وأضفه إلى الشريط السريع للتشغيل الكامل بأسهم الريموت وتبديل القنوات وزر الرجوع.'}
                </p>
              </div>
            )}

            <button
              ref={closeBtnRef}
              type="button"
              onClick={() => setShowGuide(false)}
              className="tv-focus w-full py-2.5 rounded-xl accent-bg text-sm font-bold cursor-pointer"
            >
              فهمت، إغلاق
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-full bg-amber-600 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-xl"
    >
      <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>وضع عدم الاتصال — يتم استخدام البيانات المحفوظة</span>
    </div>
  );
}
