import { useState } from 'react';
import { Film, Mountain, Radio, Tv, Waves } from 'lucide-react';
import { resolveStaticAssetUrl } from '../utils/apiConfig';
import type { PosterTheme } from '../types/media';

interface PosterArtworkProps {
  src?: string;
  alt: string;
  theme: PosterTheme;
  className?: string;
  imgClassName?: string;
  fit?: 'cover' | 'contain';
  plainStage?: boolean;
}

function MotifIcon({ motif }: { motif: PosterTheme['motif'] }) {
  const cls = 'w-12 h-12 opacity-25';
  switch (motif) {
    case 'mountain':
      return <Mountain className={cls} aria-hidden="true" />;
    case 'ocean':
      return <Waves className={cls} aria-hidden="true" />;
    case 'live':
      return <Radio className={cls} aria-hidden="true" />;
    case 'stadium':
      return <Tv className={cls} aria-hidden="true" />;
    default:
      return <Film className={cls} aria-hidden="true" />;
  }
}

export function PosterArtwork({
  src,
  alt,
  theme,
  className = '',
  imgClassName = '',
  fit = 'cover',
  plainStage = false,
}: PosterArtworkProps) {
  const resolvedSrc = resolveStaticAssetUrl(src);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  const failed = Boolean(resolvedSrc) && failedSrc === resolvedSrc;
  const loaded = Boolean(resolvedSrc) && loadedSrc === resolvedSrc;
  const showImage = Boolean(resolvedSrc) && !failed;
  const hasExplicitPosition = /\b(absolute|fixed|sticky)\b/.test(className);
  const positionClass = hasExplicitPosition ? '' : 'relative';
  const fitClass = fit === 'contain' ? 'object-contain' : 'object-cover';

  return (
    <div
      className={`${positionClass} overflow-hidden ${plainStage ? 'bg-[#1c2836]' : ''} ${className}`}
      style={
        plainStage
          ? undefined
          : {
              background: `radial-gradient(circle at 25% 20%, ${theme.accent}38, transparent 58%), linear-gradient(155deg, ${theme.from}, ${theme.via}, ${theme.to})`,
            }
      }
    >
      {!loaded && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-3">
          <svg
            viewBox="0 0 240 240"
            className="absolute inset-0 w-full h-full opacity-20"
            aria-hidden="true"
            preserveAspectRatio="xMidYMid slice"
          >
            <circle cx="190" cy="48" r="78" fill={theme.accent} fillOpacity="0.22" />
            <path
              d="M0 190 Q70 120 140 165 T240 140 L240 240 L0 240 Z"
              fill={theme.accent}
              fillOpacity="0.16"
            />
            <path
              d="M0 212 Q95 162 170 202 T240 185 L240 240 L0 240 Z"
              fill="#000000"
              fillOpacity="0.35"
            />
          </svg>
          <div className="relative w-12 h-12 sm:w-16 sm:h-16 rounded-xl overflow-hidden bg-[#070C12]/90 border border-[#4CD7F6]/45 shadow-xl flex items-center justify-center">
            <img
              src={resolveStaticAssetUrl('/assets/aistudio/1000527841_9d80364f.png')}
              alt=""
              className="w-full h-full object-contain p-1 opacity-80"
            />
          </div>
        </div>
      )}
      {showImage && (
        <img
          src={resolvedSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onLoad={() => setLoadedSrc(resolvedSrc ?? null)}
          onError={() => setFailedSrc(resolvedSrc ?? null)}
          className={`absolute inset-0 w-full h-full ${fitClass} transition-opacity duration-300 ${
            loaded ? 'opacity-100' : 'opacity-0'
          } ${imgClassName}`}
        />
      )}
    </div>
  );
}
