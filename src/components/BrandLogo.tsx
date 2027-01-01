import { resolveStaticAssetUrl } from '../utils/apiConfig';

interface BrandLogoProps {
  compact?: boolean;
}

const LOGO_SRC = resolveStaticAssetUrl('/assets/aistudio/jpeg_6e6ea67d.png')!;

export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <span
        className={`relative rounded-xl overflow-hidden shrink-0 bg-[#070C12] border accent-border shadow-lg ${
          compact ? 'w-9 h-9' : 'w-10 h-10 sm:w-11 sm:h-11'
        }`}
        aria-hidden="true"
      >
        <img
          src={LOGO_SRC}
          alt=""
          className="absolute left-1/2 -translate-x-1/2 top-[-12%] w-[185%] h-auto max-w-none pointer-events-none [clip-path:inset(0_0_45%_0)]"
        />
      </span>
      <span
        className={`font-display font-extrabold tracking-tight accent-text ${
          compact ? 'text-xl' : 'text-[22px] sm:text-2xl'
        }`}
      >
        شاشتي
      </span>
    </span>
  );
}
