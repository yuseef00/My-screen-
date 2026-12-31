import { resolveStaticAssetUrl } from '../utils/apiConfig';

interface BrandLogoProps {
  compact?: boolean;
}

const LOGO_SRC = resolveStaticAssetUrl('/assets/aistudio/jpeg_6e6ea67d.png')!;

export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <span className="inline-flex items-center gap-2 sm:gap-2.5 select-none whitespace-nowrap shrink-0">
      <span
        className={`relative rounded-xl overflow-hidden shrink-0 bg-[#090d11] border border-slate-900/15 dark:border-white/15 shadow-sm ${
          compact ? 'w-9 h-8' : 'w-9 h-8 sm:w-11 sm:h-9'
        }`}
        aria-hidden="true"
      >
        <img
          src={LOGO_SRC}
          alt=""
          className="absolute left-1/2 -translate-x-1/2 top-[-24%] w-[180%] h-auto max-w-none pointer-events-none"
        />
      </span>
      <span
        className={`font-bold tracking-tight text-slate-900 dark:text-white ${
          compact ? 'text-xl' : 'text-xl sm:text-2xl'
        }`}
      >
        شاشتي
      </span>
    </span>
  );
}
