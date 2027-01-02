import { useState } from 'react';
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
        <div className="absolute inset-0 flex flex-col items-center justify-center p-4">
          <div
            className="absolute inset-0 opacity-45"
            style={{
              background: `radial-gradient(circle at 50% 42%, ${theme.accent}28 0%, transparent 62%)`,
            }}
            aria-hidden="true"
          />
          <div className="relative flex flex-col items-center justify-center gap-2">
            <img
              src={resolveStaticAssetUrl('/assets/aistudio/1000527841_9d80364f.png')}
              alt=""
              className="w-12 h-12 sm:w-16 sm:h-16 object-contain drop-shadow-[0_6px_18px_rgba(76,215,246,0.28)] opacity-85"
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
