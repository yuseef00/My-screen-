import { Play, Star } from 'lucide-react';
import { PosterArtwork } from './PosterArtwork';
import {
  formatRatingArabic,
  getLatestEpisodeNumber,
  toArabicDigits,
} from '../utils/catalogLogic';
import type { MediaItem } from '../types/media';

interface MediaCardProps {
  item: MediaItem;
  progressPercent?: number;
  isFavoriteUpdated?: boolean;
  onOpen: (itemId: string) => void;
}

export function MediaCard({
  item,
  progressPercent = 0,
  isFavoriteUpdated = false,
  onOpen,
}: MediaCardProps) {
  const isLiveChannel = item.category === 'live';
  const latestEp = item.category === 'series' ? getLatestEpisodeNumber(item) : 0;
  const showNewBadge =
    item.category === 'series' && (isFavoriteUpdated || item.hasNewEpisode);

  if (isLiveChannel) {
    return (
      <button
        type="button"
        onClick={() => onOpen(item.id)}
        className="glass-live-tile tv-focus rounded-2xl overflow-hidden text-right flex flex-col cursor-pointer group"
      >
        <div className="relative aspect-[16/10] w-full shrink-0 overflow-hidden bg-[#1c2836] flex items-center justify-center p-3">
          <PosterArtwork
            src={item.posterUrl}
            alt={item.title}
            theme={item.posterTheme}
            fit="contain"
            plainStage
            className="w-full h-full rounded-xl"
            imgClassName="p-2.5 transition-transform duration-300 group-hover:scale-[1.06]"
          />

          <span className="absolute top-2 right-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-black/75 border border-white/15 text-[10px] font-bold text-white">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" aria-hidden="true" />
            <span>مباشر</span>
          </span>

          {item.countryArabic && (
            <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-black/75 text-[10px] font-semibold text-slate-200">
              {item.countryArabic}
            </span>
          )}

          <div
            className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 bg-black/35 pointer-events-none"
            aria-hidden="true"
          >
            <span className="w-11 h-11 rounded-full accent-bg flex items-center justify-center shadow-xl">
              <Play className="w-5 h-5 fill-current" />
            </span>
          </div>
        </div>

        <div className="p-2.5 sm:p-3.5 flex flex-col gap-1 min-w-0">
          <span dir="auto" className="font-title text-[13px] sm:text-sm font-bold text-ink line-clamp-1">
            {item.title}
          </span>
          <div className="flex items-center justify-between gap-2 text-xs text-muted">
            <span className="truncate">{item.genre}</span>
            <span className="text-[11px] font-bold accent-text shrink-0">تشغيل مباشر</span>
          </div>
        </div>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpen(item.id)}
      className="surface-card tv-focus rounded-2xl overflow-hidden text-right flex flex-col cursor-pointer group"
    >
      <div className="relative aspect-[3/4] w-full shrink-0 overflow-hidden bg-[#090F15]">
        <PosterArtwork
          src={item.posterUrl}
          alt={item.title}
          theme={item.posterTheme}
          className="absolute inset-0 w-full h-full"
          imgClassName="transition-transform duration-300 group-hover:scale-[1.04]"
        />

        {/* Subtle bottom scrim only for clean episode/progress readability */}
        <div
          className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#090F15]/85 via-[#090F15]/30 to-transparent pointer-events-none"
          aria-hidden="true"
        />

        <div
          className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 bg-black/25 pointer-events-none"
          aria-hidden="true"
        >
          <span className="w-12 h-12 rounded-full accent-bg flex items-center justify-center shadow-[0_12px_28px_rgba(0,0,0,0.45)] ring-4 ring-white/15">
            <Play className="w-5 h-5 fill-current mr-0.5" />
          </span>
        </div>

        {/* Single clean corner badge */}
        {showNewBadge && (
          <span
            className={`absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold shadow-sm ${
              isFavoriteUpdated ? 'bg-rose-600 text-white' : 'accent-bg'
            }`}
          >
            {isFavoriteUpdated ? 'جديد بمفضلتك' : 'جديد'}
          </span>
        )}

        {/* Episode count badge */}
        {latestEp > 1 && (
          <span className="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-sm text-[11px] font-bold text-[#F1F5F9] tabular-nums">
            ح {toArabicDigits(latestEp)}
          </span>
        )}

        {/* Resume progress bar */}
        {progressPercent > 0 && (
          <div className="absolute bottom-0 inset-x-0 h-1 bg-white/25">
            <div
              className="h-full"
              style={{ width: `${progressPercent}%`, backgroundColor: 'var(--accent)' }}
            />
          </div>
        )}
      </div>

      {/* Crisp Metadata Footer (adapts cleanly to Day/Night mode) */}
      <div className="p-2.5 sm:p-3.5 flex flex-col gap-1 min-w-0">
        <span dir="auto" className="font-title text-[13px] sm:text-sm font-bold text-ink line-clamp-1">
          {item.title}
        </span>
        <div className="flex items-center justify-between gap-2 text-xs text-muted">
          <span className="truncate">{item.genre}</span>
          <span className="inline-flex items-center gap-1 shrink-0 font-semibold star-gold tabular-nums">
            <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            {formatRatingArabic(item.rating)}
          </span>
        </div>
      </div>
    </button>
  );
}
