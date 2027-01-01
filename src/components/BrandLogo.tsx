import { resolveStaticAssetUrl } from '../utils/apiConfig';

interface BrandLogoProps {
  compact?: boolean;
}

const LOGO_SRC = resolveStaticAssetUrl('/assets/aistudio/1000527841_9d80364f.png')!;

export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <span
        className={`relative rounded-xl overflow-hidden shrink-0 bg-[#070C12] border accent-border shadow-lg flex items-center justify-center ${
          compact ? 'w-9 h-9' : 'w-10 h-10 sm:w-11 sm:h-11'
        }`}
        aria-hidden="true"
      >
        <img
          src={LOGO_SRC}
          alt=""
          className="w-full h-full object-contain p-1 pointer-events-none"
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
