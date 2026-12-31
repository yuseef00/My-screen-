import {
  ChevronLeft,
  Clock,
  Flame,
  Play,
  Radio,
  Sparkles,
  Star,
  Trophy,
  Tv,
} from 'lucide-react';
import { PosterArtwork } from './PosterArtwork';
import { MediaCard } from './MediaCard';
import { resolveStaticAssetUrl } from '../utils/apiConfig';
import {
  calculateProgressPercent,
  formatRatingArabic,
  toArabicDigits,
} from '../utils/catalogLogic';
import type { MediaItem, SectionId, WatchProgressEntry } from '../types/media';

interface HomeViewProps {
  items: MediaItem[];
  watchProgress: WatchProgressEntry[];
  updatedFavoriteIds: Set<string>;
  onOpenDetail: (itemId: string, seasonNumber?: number, episodeId?: string) => void;
  onPlayItem: (item: MediaItem, seasonNumber?: number, episodeId?: string) => void;
  onOpenSection: (section: Exclude<SectionId, 'home'>) => void;
}

export function HomeView({
  items,
  watchProgress,
  updatedFavoriteIds,
  onOpenDetail,
  onPlayItem,
  onOpenSection,
}: HomeViewProps) {
  const featured = items.find((i) => i.isFeatured) || items[0];
  const showcaseHighlight =
    items.find((i) => i.id !== featured?.id && i.posterUrl && i.category === 'series') ||
    featured;
  const liveItems = items.filter((i) => i.category === 'live').slice(0, 2);
  const movieGrid = items.filter((i) => i.category === 'movie' && i.id !== featured?.id).slice(0, 4);
  const seriesGrid = items.filter((i) => i.category === 'series').slice(0, 4);
  const sportsItems = items.filter((i) => i.category === 'sports').slice(0, 2);
  const newEpisodeSeries = items
    .filter((i) => i.category === 'series' && (i.hasNewEpisode || updatedFavoriteIds.has(i.id)))
    .slice(0, 10);

  const progressMap = new Map(watchProgress.map((p) => [p.itemId, p]));
  const continueItems = watchProgress
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((entry) => {
      const item = items.find((i) => i.id === entry.itemId);
      if (!item) return null;
      return { item, entry };
    })
    .filter((x): x is { item: MediaItem; entry: WatchProgressEntry } => x !== null)
    .slice(0, 6);

  if (!featured) {
    return (
      <div className="surface-panel rounded-2xl p-10 text-center flex flex-col items-center gap-4">
        <img
          src={resolveStaticAssetUrl('/assets/aistudio/jpeg_6e6ea67d.png')}
          alt="شاشتي"
          className="w-28 h-28 rounded-2xl object-contain animate-pulse"
        />
        <h2 className="text-xl font-bold text-ink">جارٍ تجهيز مكتبة شاشتي...</h2>
        <p className="text-muted">لحظات وتظهر جميع المسلسلات والأفلام.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 lg:gap-10 min-w-0">
      {/* Cinematic Hero Banner (high-contrast dark backdrop frame for poster visibility) */}
      <section
        aria-label="العمل المميز"
        className="relative rounded-2xl overflow-hidden flex items-center bg-[#0b1016] border border-line shadow-xl"
      >
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <PosterArtwork
            src={featured.backdropUrl || featured.posterUrl}
            alt=""
            theme={featured.posterTheme}
            className="w-full h-full scale-105 opacity-35"
            imgClassName="object-center"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(to left, rgba(9,13,17,0.95) 0%, rgba(9,13,17,0.82) 55%, rgba(9,13,17,0.62) 100%)',
            }}
          />
        </div>

        <div className="relative z-10 w-full p-5 sm:p-7 lg:p-9 grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-8 items-center">
          <div className="md:col-span-7 lg:col-span-8 flex flex-col gap-3.5 order-2 md:order-1">
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
              <span className="text-sky-400 font-bold">اختيار اليوم</span>
              <span aria-hidden="true">·</span>
              <span>{featured.genre}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{toArabicDigits(featured.year)}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 tabular-nums text-white font-semibold">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                {formatRatingArabic(featured.rating)}
              </span>
            </div>

            <h1 className="text-3xl lg:text-5xl font-bold text-white leading-tight [text-wrap:balance]">
              {featured.title}
            </h1>

            <p className="text-sm lg:text-base text-slate-300 leading-relaxed line-clamp-2 max-w-[58ch]">
              {featured.description}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onPlayItem(featured)}
                className="tv-focus inline-flex items-center gap-2.5 px-7 py-3 rounded-full font-bold text-sm lg:text-base accent-bg hover:opacity-95 transition-opacity cursor-pointer shadow-lg"
              >
                <Play className="w-5 h-5 fill-current" aria-hidden="true" />
                <span>مشاهدة الآن</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenDetail(featured.id)}
                className="tv-focus inline-flex items-center gap-2 px-5 py-3 rounded-full font-semibold text-sm lg:text-base bg-white/10 hover:bg-white/20 border border-white/20 text-white transition-colors cursor-pointer"
              >
                <span>التفاصيل</span>
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="md:col-span-5 lg:col-span-4 flex justify-center md:justify-end order-1 md:order-2">
            <button
              type="button"
              onClick={() => onOpenDetail(featured.id)}
              aria-label={`فتح ${featured.title}`}
              className="tv-focus relative rounded-2xl overflow-hidden border border-white/20 shadow-2xl bg-[#090d11] cursor-pointer max-w-[240px] w-full aspect-[3/4] shrink-0 group"
            >
              <PosterArtwork
                src={featured.posterUrl || featured.backdropUrl}
                alt={featured.title}
                theme={featured.posterTheme}
                fit="contain"
                className="absolute inset-0 w-full h-full"
                imgClassName="bg-[#090d11] transition-transform duration-300 group-hover:scale-[1.03]"
              />
            </button>
          </div>
        </div>
      </section>

      {/* 4-Column Quick Showcase Grid */}
      <section
        aria-label="الأقسام الرئيسية"
        className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5 items-stretch"
      >
        {/* Column 1: Live Channels */}
        <div className="flex flex-col gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onOpenSection('live')}
            className="tv-focus flex items-center justify-between px-1 rounded-md text-lg font-bold text-ink hover:text-[var(--accent)] cursor-pointer transition-colors"
          >
            <span>بث مباشر</span>
            <ChevronLeft className="w-4 h-4 text-muted" aria-hidden="true" />
          </button>
          <div className="flex-1 grid grid-rows-2 gap-4">
            {liveItems.map((ch, idx) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => onPlayItem(ch)}
                className="surface-card tv-focus rounded-2xl p-4 flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer min-h-[142px]"
              >
                {ch.posterUrl ? (
                  <div className="w-24 h-14 rounded-xl bg-[#1c2836] border border-line flex items-center justify-center p-2 overflow-hidden">
                    <PosterArtwork
                      src={ch.posterUrl}
                      alt={ch.title}
                      theme={ch.posterTheme}
                      fit="contain"
                      plainStage
                      className="w-full h-full"
                    />
                  </div>
                ) : (
                  <span className="w-14 h-14 rounded-2xl flex items-center justify-center accent-bg-soft border">
                    {idx === 0 ? (
                      <Radio className="w-7 h-7" strokeWidth={1.9} aria-hidden="true" />
                    ) : (
                      <Tv className="w-7 h-7" strokeWidth={1.9} aria-hidden="true" />
                    )}
                  </span>
                )}
                <div className="flex flex-col items-center gap-0.5 min-w-0 max-w-full">
                  <span dir="auto" className="font-bold text-base text-ink line-clamp-1">
                    {ch.title}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
                    <span className="w-2 h-2 rounded-full bg-rose-500" aria-hidden="true" />
                    <span>{ch.countryArabic ? `مباشر · ${ch.countryArabic}` : 'مباشر الآن'}</span>
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Column 2: Most Watched Highlight */}
        <div className="flex flex-col gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onOpenSection('trending')}
            className="tv-focus flex items-center justify-between px-1 rounded-md text-lg font-bold text-ink hover:text-[var(--accent)] cursor-pointer transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Flame className="w-5 h-5 accent-text" strokeWidth={2} aria-hidden="true" />
              <span>الأكثر مشاهدة</span>
            </span>
            <ChevronLeft className="w-4 h-4 text-muted" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onOpenDetail(showcaseHighlight.id)}
            className="surface-card tv-focus flex-1 relative rounded-2xl overflow-hidden min-h-[300px] flex items-end text-right cursor-pointer group"
          >
            <PosterArtwork
              src={showcaseHighlight.posterUrl}
              alt={showcaseHighlight.title}
              theme={showcaseHighlight.posterTheme}
              className="absolute inset-0 w-full h-full"
              imgClassName="transition-transform duration-300 group-hover:scale-[1.04]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/45 to-transparent" />
            <div className="relative z-10 w-full p-5 flex flex-col gap-1.5 leading-normal">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span className="text-sky-400 font-bold">{showcaseHighlight.genre}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums text-white font-semibold">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                  {formatRatingArabic(showcaseHighlight.rating)}
                </span>
              </div>
              <span className="text-2xl font-bold text-white leading-snug">{showcaseHighlight.title}</span>
              <span className="text-xs text-slate-300 tabular-nums leading-normal">
                {toArabicDigits(showcaseHighlight.year)}
              </span>
            </div>
          </button>
        </div>

        {/* Column 3: Featured Movies 2x2 */}
        <div className="flex flex-col gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onOpenSection('movies')}
            className="tv-focus flex items-center justify-between px-1 rounded-md text-lg font-bold text-ink hover:text-[var(--accent)] cursor-pointer transition-colors"
          >
            <span>الأفلام</span>
            <ChevronLeft className="w-4 h-4 text-muted" aria-hidden="true" />
          </button>
          <div className="surface-panel flex-1 rounded-2xl p-3 grid grid-cols-2 gap-3">
            {movieGrid.map((movie) => (
              <button
                key={movie.id}
                type="button"
                onClick={() => onOpenDetail(movie.id)}
                className="tv-focus relative rounded-xl overflow-hidden min-h-[132px] flex items-end text-right cursor-pointer border border-line group"
              >
                <PosterArtwork
                  src={movie.posterUrl}
                  alt={movie.title}
                  theme={movie.posterTheme}
                  className="absolute inset-0 w-full h-full"
                  imgClassName="transition-transform duration-300 group-hover:scale-[1.05]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
                <div className="relative z-10 p-3 w-full flex flex-col gap-0.5 min-w-0 leading-normal">
                  <span dir="auto" className="text-sm font-bold text-white truncate">
                    {movie.title}
                  </span>
                  <span className="text-xs text-slate-300 tabular-nums inline-flex items-center gap-1 leading-normal">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                    {formatRatingArabic(movie.rating)} · {toArabicDigits(movie.year)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Column 4: Latest Series 2x2 */}
        <div className="flex flex-col gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onOpenSection('series')}
            className="tv-focus flex items-center justify-between px-1 rounded-md text-lg font-bold text-ink hover:text-[var(--accent)] cursor-pointer transition-colors"
          >
            <span>أحدث المسلسلات</span>
            <ChevronLeft className="w-4 h-4 text-muted" aria-hidden="true" />
          </button>
          <div className="surface-panel flex-1 rounded-2xl p-3 grid grid-cols-2 gap-3">
            {seriesGrid.map((series) => (
              <button
                key={series.id}
                type="button"
                onClick={() => onOpenDetail(series.id)}
                className="tv-focus relative rounded-xl overflow-hidden min-h-[132px] flex items-end text-right cursor-pointer border border-line group"
              >
                <PosterArtwork
                  src={series.posterUrl}
                  alt={series.title}
                  theme={series.posterTheme}
                  className="absolute inset-0 w-full h-full"
                  imgClassName="transition-transform duration-300 group-hover:scale-[1.05]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
                <div className="relative z-10 p-3 w-full flex flex-col gap-0.5 min-w-0 leading-normal">
                  <span dir="auto" className="text-sm font-bold text-white truncate">
                    {series.title}
                  </span>
                  <span className="text-xs text-slate-300 tabular-nums inline-flex items-center gap-1 leading-normal">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                    {formatRatingArabic(series.rating)} · {toArabicDigits(series.year)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* New Episodes Today Showcase Row */}
      {newEpisodeSeries.length > 0 && (
        <section aria-label="حلقات جديدة اليوم" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 accent-text" strokeWidth={2} aria-hidden="true" />
              <h2 className="text-xl font-bold text-ink">حلقات جديدة اليوم</h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('series')}
              className="tv-focus inline-flex items-center gap-1 text-sm font-bold accent-text hover:opacity-85 cursor-pointer rounded-md px-1"
            >
              <span>كل المسلسلات</span>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {newEpisodeSeries.map((ser) => (
              <MediaCard
                key={`new-${ser.id}`}
                item={ser}
                isFavoriteUpdated={updatedFavoriteIds.has(ser.id)}
                onOpen={onOpenDetail}
              />
            ))}
          </div>
        </section>
      )}

      {/* Continue Watching Row */}
      {continueItems.length > 0 && (
        <section aria-label="متابعة المشاهدة" className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5 accent-text" strokeWidth={2} aria-hidden="true" />
              <h2 className="text-xl font-bold text-ink">متابعة المشاهدة</h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('continue')}
              className="tv-focus inline-flex items-center gap-1 text-sm font-bold accent-text hover:opacity-85 cursor-pointer rounded-md px-1"
            >
              <span>عرض الكل</span>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {continueItems.map(({ item, entry }) => {
              const saved = progressMap.get(item.id) || entry;
              const percent = calculateProgressPercent(saved.currentTimeSec, saved.durationSec);
              const season = item.seasons.find((s) => s.number === saved.seasonNumber);
              const ep = season?.episodes.find((e) => e.id === saved.episodeId);
              const epNum = ep?.number ?? saved.episodeNumber;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenDetail(item.id, saved.seasonNumber, saved.episodeId)}
                  className="surface-card tv-focus rounded-2xl overflow-hidden text-right flex flex-col cursor-pointer group"
                >
                  <div className="relative aspect-video w-full overflow-hidden">
                    <PosterArtwork
                      src={ep?.thumbnail || item.backdropUrl || item.posterUrl}
                      alt={item.title}
                      theme={item.posterTheme}
                      className="w-full h-full"
                      imgClassName="transition-transform duration-300 group-hover:scale-[1.04]"
                    />
                    <div className="absolute bottom-0 inset-x-0 h-1 bg-white/25">
                      <div
                        className="h-full"
                        style={{ width: `${percent}%`, backgroundColor: 'var(--accent)' }}
                      />
                    </div>
                  </div>
                  <div className="p-3 flex flex-col gap-0.5 min-w-0">
                    <span className="text-sm font-bold text-ink truncate">{item.title}</span>
                    <span className="text-xs text-muted truncate tabular-nums">
                      {item.category === 'series' && epNum
                        ? `الحلقة ${toArabicDigits(epNum)} · ${toArabicDigits(percent)}٪`
                        : `${toArabicDigits(percent)}٪`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Sports Spotlight Row */}
      {sportsItems.length > 0 && (
        <section aria-label="رياضة وبث مباشر" className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Trophy className="w-5 h-5 accent-text" strokeWidth={2} aria-hidden="true" />
              <h2 className="text-xl font-bold text-ink">رياضة</h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('sports')}
              className="tv-focus inline-flex items-center gap-1 text-sm font-bold accent-text hover:opacity-85 cursor-pointer rounded-md px-1"
            >
              <span>كل التغطيات</span>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {sportsItems.map((sp) => (
              <button
                key={sp.id}
                type="button"
                onClick={() => onOpenDetail(sp.id)}
                className="surface-card tv-focus relative rounded-2xl overflow-hidden min-h-[168px] flex items-end text-right cursor-pointer group"
              >
                <PosterArtwork
                  src={sp.backdropUrl || sp.posterUrl}
                  alt={sp.title}
                  theme={sp.posterTheme}
                  className="absolute inset-0 w-full h-full"
                  imgClassName="transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/50 to-transparent" />
                <div className="relative z-10 p-5 flex flex-col gap-1 w-full">
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    {sp.isLive && (
                      <span className="inline-flex items-center gap-1 text-rose-400 font-bold">
                        <span className="w-2 h-2 rounded-full bg-rose-500" aria-hidden="true" />
                        <span>مباشر</span>
                      </span>
                    )}
                    {sp.isLive && <span aria-hidden="true">·</span>}
                    <span className="tabular-nums">{sp.durationLabel}</span>
                  </div>
                  <span className="text-xl font-bold text-white">{sp.title}</span>
                  <span className="text-sm text-slate-300 line-clamp-1">{sp.description}</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Unified All Series Showcase Grid */}
      {(() => {
        const allSeries = items.filter((i) => i.category === 'series');
        const previewSeries = allSeries.slice(0, 20);
        if (previewSeries.length === 0) return null;
        return (
          <section aria-label="المسلسلات" className="flex flex-col gap-4 pb-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <h2 className="text-xl font-bold text-ink">المسلسلات</h2>
                <span className="text-xs text-muted tabular-nums">
                  {toArabicDigits(allSeries.length)} مسلسل متاح للمشاهدة الكاملة
                </span>
              </div>
              <button
                type="button"
                onClick={() => onOpenSection('series')}
                className="tv-focus inline-flex items-center gap-1 text-sm font-bold accent-text hover:opacity-85 cursor-pointer rounded-md px-1"
              >
                <span>عرض الكل</span>
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {previewSeries.map((ser) => {
                const saved = progressMap.get(ser.id);
                const percent = saved
                  ? calculateProgressPercent(saved.currentTimeSec, saved.durationSec)
                  : 0;
                return (
                  <MediaCard
                    key={ser.id}
                    item={ser}
                    progressPercent={percent}
                    isFavoriteUpdated={updatedFavoriteIds.has(ser.id)}
                    onOpen={onOpenDetail}
                  />
                );
              })}
            </div>
            {allSeries.length > previewSeries.length && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => onOpenSection('series')}
                  className="tv-focus px-7 py-2.5 rounded-full surface-panel hover:border-[var(--accent)] text-sm font-bold text-ink cursor-pointer tabular-nums"
                >
                  تصفح جميع المسلسلات ({toArabicDigits(allSeries.length)})
                </button>
              </div>
            )}
          </section>
        );
      })()}
    </div>
  );
}
