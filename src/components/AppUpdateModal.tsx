import { useEffect } from 'react';
import { CheckCircle2, Download, ShieldAlert, X } from 'lucide-react';
import { resolveStaticAssetUrl } from '../utils/apiConfig';
import {
  sanitizeReleaseUrl,
  splitReleaseNotes,
  type AppReleaseRecord,
} from '../utils/appUpdates';
import { normalizeRemoteAction } from '../utils/tvPlatform';

interface AppUpdateModalProps {
  release: AppReleaseRecord;
  backdropUrl?: string;
  previewMode?: boolean;
  onDismiss: () => void;
}

const LOGO_SRC = resolveStaticAssetUrl('/assets/aistudio/jpeg_6e6ea67d.png')!;

export function AppUpdateModal({
  release,
  backdropUrl,
  previewMode = false,
  onDismiss,
}: AppUpdateModalProps) {
  const safeDownloadUrl = sanitizeReleaseUrl(release.downloadUrl);
  const noteItems = splitReleaseNotes(release.notes);
  const canDismiss = previewMode || !release.isMandatory;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (canDismiss && normalizeRemoteAction(e, false) === 'back') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [canDismiss, onDismiss]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="تحديث جديد متوفر"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-hidden bg-[#090F15]"
    >
      {/* Dimmed TV App Backdrop */}
      {backdropUrl && (
        <img
          src={backdropUrl}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover opacity-25 blur-sm pointer-events-none"
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[#090F15]/80"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full bg-[#06B6D4]/15 blur-3xl"
      />

      {/* Centered Frosted-Glass Update Dialog */}
      <section className="relative z-10 w-full max-w-lg rounded-[28px] border border-[#4CD7F6]/45 p-6 sm:p-8 flex flex-col gap-6 shadow-2xl overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[#1A2027]/78 backdrop-blur-xl"
        />

        {/* Preview Close Indicator */}
        {previewMode && (
          <div className="relative z-10 flex items-center justify-between gap-2 pb-3 border-b border-[#4CD7F6]/20">
            <span className="text-xs font-label font-semibold text-[#4CD7F6]">
              معاينة نافذة التحديث كما تظهر للمشاهدين
            </span>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="إغلاق المعاينة"
              className="tv-focus w-8 h-8 rounded-full bg-[#252B31]/80 border border-[#3D494C]/60 flex items-center justify-center text-[#DDE3EC] hover:border-[#4CD7F6] cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Header: Logo + Update Title + Version Badge */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="relative w-12 h-12 rounded-2xl overflow-hidden shrink-0 bg-[#070C12] border border-[#4CD7F6]/40 shadow-lg"
              aria-hidden="true"
            >
              <img
                src={LOGO_SRC}
                alt=""
                className="absolute left-1/2 -translate-x-1/2 top-[-12%] w-[185%] h-auto max-w-none pointer-events-none [clip-path:inset(0_0_45%_0)]"
              />
            </span>
            <div className="flex flex-col min-w-0">
              <h1 className="font-headline text-xl sm:text-[22px] font-bold text-[#DDE3EC] leading-snug">
                تحديث جديد متوفر
              </h1>
              <span className="font-body text-xs sm:text-[13px] text-[#BCC9CD] truncate">
                تطبيق شاشتي للتلفاز الذكي
              </span>
            </div>
          </div>

          <span
            dir="ltr"
            className="px-3.5 py-1 rounded-full bg-[#06B6D4]/20 border border-[#4CD7F6]/50 text-[#4CD7F6] text-xs font-label font-bold tabular-nums shrink-0"
          >
            {release.version}
          </span>
        </div>

        {/* Release Notes Checklist */}
        <div className="relative z-10 rounded-2xl bg-[#090F15]/70 border border-[#3D494C]/50 p-5 flex flex-col gap-3">
          <span className="font-title text-[15px] font-bold text-[#DDE3EC]">
            ما الجديد في هذا الإصدار:
          </span>
          <ul className="flex flex-col gap-2.5">
            {noteItems.map((note, idx) => (
              <li key={idx} className="flex items-start gap-2.5">
                <CheckCircle2
                  className="w-5 h-5 text-[#4CD7F6] shrink-0 mt-0.5"
                  strokeWidth={2.2}
                  aria-hidden="true"
                />
                <span className="font-body text-sm text-[#BCC9CD] leading-relaxed">
                  {note}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Mandatory Notice */}
        {release.isMandatory && !previewMode && (
          <div className="relative z-10 flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-500/12 border border-amber-400/35 text-amber-200 text-xs font-label font-semibold">
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>هذا التحديث إجباري للاستمرار في استخدام أحدث مميزات شاشتي.</span>
          </div>
        )}

        {/* Actions */}
        <div className="relative z-10 flex flex-wrap items-center justify-end gap-3">
          {canDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="tv-focus inline-flex items-center justify-center px-6 py-2.5 rounded-full bg-[#252B31]/80 border border-[#3D494C]/60 text-[#DDE3EC] hover:border-[#4CD7F6]/60 font-label text-sm font-semibold transition-colors cursor-pointer"
            >
              {previewMode ? 'إغلاق المعاينة' : 'لاحقاً'}
            </button>
          )}

          {safeDownloadUrl ? (
            <a
              href={safeDownloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="tv-focus inline-flex items-center justify-center gap-2 px-7 py-2.5 rounded-full bg-[#06B6D4] text-[#003640] hover:bg-[#4CD7F6] font-label text-sm font-extrabold shadow-lg transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
              <span>تحديث الآن</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex items-center justify-center gap-2 px-7 py-2.5 rounded-full bg-[#06B6D4]/40 text-[#003640]/70 font-label text-sm font-bold cursor-not-allowed"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>رابط غير متاح</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
