import { useEffect, useRef } from 'react';
import { PlayCircle } from 'lucide-react';
import { resolveStaticAssetUrl } from '../utils/apiConfig';

interface SplashScreenProps {
  ready: boolean;
  onEnter: () => void;
}

const LOGO_SRC = resolveStaticAssetUrl('/assets/aistudio/jpeg_6e6ea67d.png')!;

export function SplashScreen({ ready, onEnter }: SplashScreenProps) {
  const enterBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    enterBtnRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="شاشة بداية تطبيق شاشتي"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#090F15] p-6"
    >
      {/* Subtle atmospheric glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(6,182,212,0.18),rgba(9,15,21,0.96)_62%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-96 h-96 rounded-full bg-[#06B6D4]/20 blur-3xl"
      />

      {/* Centered frosted-glass launch card */}
      <section className="relative z-10 w-full max-w-lg rounded-[28px] border border-[#4CD7F6]/40 bg-[#1A2027]/70 backdrop-blur-xl p-8 sm:p-10 flex flex-col items-center text-center gap-6 shadow-2xl">
        {/* Official brand mark */}
        <div className="p-2.5 rounded-[22px] bg-[#090F15]/80 border border-[#4CD7F6]/50 shadow-2xl">
          <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-2xl overflow-hidden bg-[#070C12]">
            <img
              src={LOGO_SRC}
              alt="شعار شاشتي"
              className="absolute left-1/2 -translate-x-1/2 top-[-12%] w-[185%] h-auto max-w-none pointer-events-none [clip-path:inset(0_0_45%_0)]"
            />
          </div>
        </div>

        {/* Title & tagline */}
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display font-extrabold text-3xl sm:text-5xl text-[#DDE3EC]">
            شاشتي
          </h1>
          <p className="text-sm sm:text-base text-[#BCC9CD] [text-wrap:pretty]">
            عالمك العربي للبث المباشر والمسلسلات والأفلام بدقة 4K
          </p>
        </div>

        {/* Frosted progress indicator */}
        <div className="w-full max-w-xs flex flex-col gap-2">
          <div className="w-full h-2 rounded-full bg-[#252B31]/80 overflow-hidden border border-[#4CD7F6]/20">
            <div
              className={`h-full rounded-full bg-[#06B6D4] transition-all duration-700 ${
                ready ? 'w-full' : 'w-3/4 animate-pulse'
              }`}
            />
          </div>
          <span className="text-xs text-[#BCC9CD]">
            {ready ? 'المكتبة جاهزة للمشاهدة' : 'جارٍ تجهيز تجربة المشاهدة...'}
          </span>
        </div>

        {/* Primary entry action */}
        <button
          ref={enterBtnRef}
          type="button"
          onClick={onEnter}
          className="tv-focus inline-flex items-center gap-2.5 px-8 py-3 rounded-full bg-[#06B6D4] text-[#00424F] font-display font-bold text-sm sm:text-base hover:opacity-95 active:scale-95 transition-all shadow-lg cursor-pointer"
        >
          <PlayCircle className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
          <span>ابدأ المشاهدة</span>
        </button>
      </section>
    </div>
  );
}
