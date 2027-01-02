import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  Clapperboard,
  Clock,
  Film,
  Flame,
  Layers,
  Play,
  PlayCircle,
  Radio,
  RotateCcw,
  Sparkles,
  Star,
  Trophy,
  Tv,
  Wand2,
} from 'lucide-react';
import { PosterArtwork } from './PosterArtwork';
import { MediaCard } from './MediaCard';
import { resolveStaticAssetUrl } from '../utils/apiConfig';
import {
  calculateProgressPercent,
  computePersonalizedRecommendations,
  formatRatingArabic,
  getLatestEpisodeNumber,
  groupCatalogByCategoryLists,
  toArabicDigits,
} from '../utils/catalogLogic';
import type { MediaItem, SectionId, WatchProgressEntry } from '../types/media';

interface HomeViewProps {
  items: MediaItem[];
  watchProgress: WatchProgressEntry[];
  favoriteIds: string[];
  updatedFavoriteIds: Set<string>;
  onOpenDetail: (itemId: string, seasonNumber?: number, episodeId?: string) => void;
  onPlayItem: (item: MediaItem, seasonNumber?: number, episodeId?: string) => void;
  onOpenSection: (section: Exclude<SectionId, 'home'>, initialGenre?: string) => void;
}

function compactDisplayTitle(title: string): string {
  const cleaned = title
    .replace(/^\s*(?:فيلم|مسلسل)\s+/i, '')
    .replace(/\s*(?:مترجم|مترجمة|مدبلج|مدبلجة|اون\s*لاين|أون\s*لاين|كامل|HD|WEB-?DL|BluRay|4K|1080p|720p)+\s*$/gi, '')
    .replace(/\s*(?:مترجم|مترجمة|مدبلج|مدبلجة|اون\s*لاين|أون\s*لاين|HD|WEB-?DL|BluRay|4K)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || title;
}

export function HomeView({
  items,
  watchProgress,
  favoriteIds,
  updatedFavoriteIds,
  onOpenDetail,
  onPlayItem,
  onOpenSection,
}: HomeViewProps) {
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const featured = items.find((i) => i.isFeatured) || items[0];

  const moviesBento = items
    .filter((i) => i.category === 'movie' && i.id !== featured?.id)
    .slice(0, 3);
  const seriesBento = items
    .filter((i) => i.category === 'series' && i.id !== featured?.id)
    .slice(0, 3);
  const liveBento = items.filter((i) => i.category === 'live').slice(0, 3);

  const bentoUsedIds = new Set<string>([
    ...(featured ? [featured.id] : []),
    ...moviesBento.map((i) => i.id),
    ...seriesBento.map((i) => i.id),
  ]);

  const trendingBento = items
    .filter((i) => i.category !== 'live' && !bentoUsedIds.has(i.id))
    .slice(0, 3);
  const fallbackTrending =
    trendingBento.length >= 3
      ? trendingBento
      : items.filter((i) => i.category !== 'live' && i.id !== featured?.id).slice(0, 3);

  const sportsItems = items.filter((i) => i.category === 'sports').slice(0, 2);
  const newEpisodeSeries = items
    .filter((i) => i.category === 'series' && (i.hasNewEpisode || updatedFavoriteIds.has(i.id)))
    .slice(0, 10);
  const allSeries = items.filter((i) => i.category === 'series');

  const recommendedItems = useMemo(
    () => computePersonalizedRecommendations(items, watchProgress, favoriteIds, 10),
    [items, watchProgress, favoriteIds]
  );

  const categoryGroups = useMemo(() => groupCatalogByCategoryLists(items), [items]);

  const toggleCategoryGroup = (groupId: string) => {
    setExpandedCategories((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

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

  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;

  if (!featured) {
    return (
      <div className="surface-panel rounded-[28px] p-10 sm:p-14 text-center flex flex-col items-center gap-5 max-w-lg mx-auto my-12">
        <div className="w-20 h-20 rounded-2xl accent-bg-soft border flex items-center justify-center">
          <Tv className="w-10 h-10 accent-text" aria-hidden="true" />
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
            {isOnline ? 'عذراً، لا يوجد محتوى متاح حالياً' : 'لا يوجد اتصال بالإنترنت'}
          </h2>
          <p className="text-muted text-sm leading-relaxed">
            {isOnline
              ? 'يرجى التحقق من مصادر البث أو إعادة المحاولة لاحقاً.'
              : 'تحقق من شبكة Wi-Fi أو بيانات الاتصال لديك ثم اضغط إعادة المحاولة.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="tv-focus inline-flex items-center gap-2 px-7 py-3 rounded-full accent-bg text-sm font-bold cursor-pointer shadow-lg"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          <span>إعادة المحاولة</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 lg:gap-10 min-w-0">
      {/* Atmospheric Frosted TV Hero Banner */}
      <section
        aria-label="العرض الرئيسي"
        className="relative rounded-[28px] overflow-hidden bg-[#080E14] border border-white/10 shadow-[0_24px_60px_rgba(0,0,0,0.48)] min-h-[300px] sm:min-h-[340px] lg:min-h-[380px] flex items-center"
      >
        {/* Full-bleed atmospheric backdrop */}
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <PosterArtwork
            src={featured.backdropUrl || featured.posterUrl}
            alt=""
            theme={featured.posterTheme}
            className="w-full h-full scale-105 opacity-50"
            imgClassName="object-center"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(to left, rgba(8,14,20,0.97) 0%, rgba(8,14,20,0.86) 44%, rgba(8,14,20,0.34) 100%)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(to top, rgba(8,14,20,0.94) 0%, rgba(8,14,20,0.12) 48%, rgba(8,14,20,0.5) 100%)',
            }}
          />
        </div>

        <div className="relative z-10 w-full p-5 sm:p-8 lg:p-11 grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-10 items-center">
          {/* Right (RTL Start): Title, clean unboxed metadata, description, CTAs */}
          <div className="md:col-span-8 flex flex-col gap-3.5 sm:gap-4 order-2 md:order-1">
            <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm text-[#BCC9CD]">
              <span className="font-label font-bold text-[#4CD7F6]">
                اختيار اليوم
              </span>
              <span aria-hidden="true" className="opacity-45">·</span>
              <span className="inline-flex items-center gap-1 text-[#FFB873] font-bold tabular-nums">
                <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                {formatRatingArabic(featured.rating)}
              </span>
              <span aria-hidden="true" className="opacity-45">·</span>
              <span>{featured.genre}</span>
              <span aria-hidden="true" className="opacity-45">·</span>
              <span className="tabular-nums">{toArabicDigits(featured.year)}</span>
              {featured.quality && (
                <>
                  <span aria-hidden="true" className="opacity-45">·</span>
                  <span>{featured.quality}</span>
                </>
              )}
            </div>

            <h1 className="font-display font-extrabold text-2xl sm:text-4xl lg:text-[46px] text-[#F1F5F9] leading-[1.15] [text-wrap:balance] drop-shadow-sm">
              {featured.title}
            </h1>

            <p className="text-xs sm:text-sm lg:text-base text-[#CBD5E1]/90 leading-relaxed line-clamp-2 max-w-[56ch]">
              {featured.description}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onPlayItem(featured)}
                className="tv-focus inline-flex items-center gap-2 px-7 py-3 rounded-full bg-[#06B6D4] text-[#00343F] font-label font-bold text-sm sm:text-base hover:bg-[#22D3EE] active:scale-[0.98] transition-all shadow-[0_10px_28px_rgba(6,182,212,0.3)] cursor-pointer whitespace-nowrap"
              >
                <PlayCircle className="w-5 h-5" strokeWidth={2.3} aria-hidden="true" />
                <span>شاهد الآن</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenDetail(featured.id)}
                className="tv-focus inline-flex items-center gap-1.5 px-6 py-3 rounded-full bg-white/10 backdrop-blur-xl border border-white/20 text-[#F1F5F9] font-label font-semibold text-sm sm:text-base hover:bg-white/15 hover:border-white/35 transition-all cursor-pointer whitespace-nowrap"
              >
                <span>تفاصيل الحلقات</span>
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Left (RTL End): Crisp uncropped hero poster */}
          <div className="md:col-span-4 flex justify-center md:justify-end order-1 md:order-2">
            <button
              type="button"
              onClick={() => onOpenDetail(featured.id)}
              aria-label={`فتح ${featured.title}`}
              className="tv-focus relative rounded-[22px] overflow-hidden border border-white/15 shadow-[0_24px_50px_rgba(0,0,0,0.6)] bg-[#090F15] cursor-pointer max-w-[158px] sm:max-w-[190px] lg:max-w-[218px] w-full aspect-[3/4] shrink-0 group"
            >
              <PosterArtwork
                src={featured.posterUrl || featured.backdropUrl}
                alt={featured.title}
                theme={featured.posterTheme}
                fit="contain"
                className="absolute inset-0 w-full h-full"
                imgClassName="bg-[#090F15] transition-transform duration-300 group-hover:scale-[1.03]"
              />
            </button>
          </div>
        </div>
      </section>

      {/* 2×2 Frosted-Glass Bento Grid */}
      <section
        aria-label="الأقسام الرئيسية"
        className="grid grid-cols-1 xl:grid-cols-2 gap-7 lg:gap-8"
      >
        {/* Quadrant 1 (Top-Right): الأفلام */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-xl sm:text-[22px] font-bold text-ink">
              الأفلام
            </h2>
            <button
              type="button"
              onClick={() => onOpenSection('movies')}
              className="tv-focus font-label text-sm font-semibold accent-text hover:opacity-80 cursor-pointer rounded-md px-1"
            >
              عرض الكل
            </button>
          </div>
          <div className="grid grid-cols-3 gap-3 sm:gap-4 items-stretch">
            {moviesBento.map((movie) => (
              <button
                key={`bento-m-${movie.id}`}
                type="button"
                onClick={() => onOpenDetail(movie.id)}
                className="surface-card tv-focus h-full rounded-2xl overflow-hidden flex flex-col text-right cursor-pointer group"
              >
                <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#090F15] shrink-0">
                  <PosterArtwork
                    src={movie.posterUrl}
                    alt={movie.title}
                    theme={movie.posterTheme}
                    className="absolute inset-0 w-full h-full"
                    imgClassName="transition-transform duration-300 group-hover:scale-[1.04]"
                  />
                </div>
                <div className="p-2.5 sm:p-3 flex flex-col gap-1 flex-1 justify-between min-w-0">
                  <span dir="auto" title={movie.title} className="font-title text-xs sm:text-sm font-bold text-ink line-clamp-1">
                    {compactDisplayTitle(movie.title)}
                  </span>
                  <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs text-muted tabular-nums">
                    <span className="inline-flex items-center gap-0.5 star-gold font-semibold shrink-0">
                      <Star className="w-3 h-3 fill-current" aria-hidden="true" />
                      {formatRatingArabic(movie.rating)}
                    </span>
                    <span className="truncate">{toArabicDigits(movie.year)}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Quadrant 2 (Top-Left): المسلسلات */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-xl sm:text-[22px] font-bold text-ink">
              المسلسلات
            </h2>
            <button
              type="button"
              onClick={() => onOpenSection('series')}
              className="tv-focus font-label text-sm font-semibold accent-text hover:opacity-80 cursor-pointer rounded-md px-1"
            >
              عرض الكل
            </button>
          </div>
          <div className="grid grid-cols-3 gap-3 sm:gap-4 items-stretch">
            {seriesBento.map((ser) => {
              const latestEp = getLatestEpisodeNumber(ser);
              return (
                <button
                  key={`bento-s-${ser.id}`}
                  type="button"
                  onClick={() => onOpenDetail(ser.id)}
                  className="surface-card tv-focus h-full rounded-2xl overflow-hidden flex flex-col text-right cursor-pointer group"
                >
                  <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#090F15] shrink-0">
                    <PosterArtwork
                      src={ser.posterUrl}
                      alt={ser.title}
                      theme={ser.posterTheme}
                      className="absolute inset-0 w-full h-full"
                      imgClassName="transition-transform duration-300 group-hover:scale-[1.04]"
                    />
                    {latestEp > 1 && (
                      <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md bg-[#090F15]/80 border border-white/10 text-[10px] font-bold text-[#DDE3EC] tabular-nums">
                        ح {toArabicDigits(latestEp)}
                      </span>
                    )}
                  </div>
                  <div className="p-2.5 sm:p-3 flex flex-col gap-1 flex-1 justify-between min-w-0">
                    <span dir="auto" title={ser.title} className="font-title text-xs sm:text-sm font-bold text-ink line-clamp-1">
                      {compactDisplayTitle(ser.title)}
                    </span>
                    <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs text-muted tabular-nums">
                      <span className="inline-flex items-center gap-0.5 star-gold font-semibold shrink-0">
                        <Star className="w-3 h-3 fill-current" aria-hidden="true" />
                        {formatRatingArabic(ser.rating)}
                      </span>
                      <span className="truncate">{toArabicDigits(ser.year)}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Quadrant 3 (Bottom-Right): التلفاز (Glowing Cyan Glass Tiles) */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-xl sm:text-[22px] font-bold text-ink">
              التلفاز
            </h2>
            <button
              type="button"
              onClick={() => onOpenSection('live')}
              className="tv-focus font-label text-sm font-semibold accent-text hover:opacity-80 cursor-pointer rounded-md px-1"
            >
              كل القنوات
            </button>
          </div>
          <div className="grid grid-cols-3 gap-3 sm:gap-4 items-stretch flex-1">
            {liveBento.map((ch, idx) => (
              <button
                key={`bento-l-${ch.id}`}
                type="button"
                onClick={() => onPlayItem(ch)}
                className="glass-live-tile tv-focus h-full rounded-2xl p-3.5 sm:p-5 flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer min-h-[168px]"
              >
                {ch.posterUrl ? (
                  <div className="w-16 h-12 sm:w-20 sm:h-14 rounded-2xl accent-bg-soft border flex items-center justify-center p-2 overflow-hidden bg-[#090F15]/80">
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
                  <span className="w-12 h-12 rounded-2xl accent-bg-soft border flex items-center justify-center">
                    {idx % 2 === 0 ? (
                      <Radio className="w-6 h-6" strokeWidth={2} aria-hidden="true" />
                    ) : (
                      <Tv className="w-6 h-6" strokeWidth={2} aria-hidden="true" />
                    )}
                  </span>
                )}
                <span dir="auto" className="font-title text-xs sm:text-sm font-bold text-ink line-clamp-1">
                  {ch.title}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400" aria-hidden="true" />
                  <span>{ch.countryArabic ? `متصل · ${ch.countryArabic}` : 'متصل الآن'}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Quadrant 4 (Bottom-Left): الأكثر مشاهدة */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="w-5 h-5 accent-text" strokeWidth={2} aria-hidden="true" />
              <h2 className="font-headline text-xl sm:text-[22px] font-bold text-ink">
                الأكثر مشاهدة
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('trending')}
              className="tv-focus font-label text-sm font-semibold accent-text hover:opacity-80 cursor-pointer rounded-md px-1"
            >
              عرض الكل
            </button>
          </div>
          <div className="grid grid-cols-3 gap-3 sm:gap-4 items-stretch">
            {fallbackTrending.map((entry) => (
              <button
                key={`bento-t-${entry.id}`}
                type="button"
                onClick={() => onOpenDetail(entry.id)}
                className="surface-card tv-focus h-full rounded-2xl overflow-hidden flex flex-col text-right cursor-pointer group"
              >
                <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#090F15] shrink-0">
                  <PosterArtwork
                    src={entry.posterUrl}
                    alt={entry.title}
                    theme={entry.posterTheme}
                    className="absolute inset-0 w-full h-full"
                    imgClassName="transition-transform duration-300 group-hover:scale-[1.04]"
                  />
                </div>
                <div className="p-2.5 sm:p-3 flex flex-col gap-1 flex-1 justify-between min-w-0">
                  <span dir="auto" title={entry.title} className="font-title text-xs sm:text-sm font-bold text-ink line-clamp-1">
                    {compactDisplayTitle(entry.title)}
                  </span>
                  <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs text-muted tabular-nums">
                    <span className="inline-flex items-center gap-0.5 star-gold font-semibold shrink-0">
                      <Star className="w-3 h-3 fill-current" aria-hidden="true" />
                      {formatRatingArabic(entry.rating)}
                    </span>
                    <span className="truncate">{entry.genre}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* New Episodes Today Row */}
      {newEpisodeSeries.length > 0 && (
        <section aria-label="حلقات جديدة اليوم" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 accent-text" strokeWidth={2} aria-hidden="true" />
              <h2 className="font-headline text-xl font-bold text-ink">حلقات جديدة اليوم</h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('series')}
              className="tv-focus inline-flex items-center gap-1 text-sm font-label font-semibold accent-text hover:opacity-85 cursor-pointer rounded-md px-1"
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
              <h2 className="font-headline text-xl font-bold text-ink">متابعة المشاهدة</h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('continue')}
              className="tv-focus inline-flex items-center gap-1 text-sm font-label font-semibold accent-text hover:opacity-85 cursor-pointer rounded-md px-1"
            >
              <span>عرض الكل</span>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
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
                  <div className="relative aspect-video w-full overflow-hidden bg-[#090F15]">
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
                    <span className="font-title text-sm font-bold text-ink truncate">{item.title}</span>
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
              <h2 className="font-headline text-xl font-bold text-ink">رياضة</h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('sports')}
              className="tv-focus inline-flex items-center gap-1 text-sm font-label font-semibold accent-text hover:opacity-85 cursor-pointer rounded-md px-1"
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
                className="glass-live-tile tv-focus relative rounded-[20px] overflow-hidden min-h-[160px] flex items-end text-right cursor-pointer group"
              >
                <PosterArtwork
                  src={sp.backdropUrl || sp.posterUrl}
                  alt={sp.title}
                  theme={sp.posterTheme}
                  className="absolute inset-0 w-full h-full"
                  imgClassName="transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#090F15]/95 via-[#090F15]/55 to-transparent" />
                <div className="relative z-10 p-5 flex flex-col gap-1 w-full">
                  <div className="flex items-center gap-2 text-xs text-[#BCC9CD]">
                    {sp.isLive && (
                      <span className="inline-flex items-center gap-1 text-rose-400 font-bold">
                        <span className="w-2 h-2 rounded-full bg-rose-400" aria-hidden="true" />
                        <span>مباشر</span>
                      </span>
                    )}
                    {sp.isLive && <span aria-hidden="true">·</span>}
                    <span className="tabular-nums">{sp.durationLabel}</span>
                  </div>
                  <span className="font-headline text-lg sm:text-xl font-bold text-[#DDE3EC]">
                    {sp.title}
                  </span>
                  <span className="text-xs sm:text-sm text-[#BCC9CD] line-clamp-1">
                    {sp.description}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Personalized Recommendations Row ("مقترح لك") */}
      {recommendedItems.length > 0 && (
        <section aria-label="مقترح لك" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wand2 className="w-5 h-5 accent-text" strokeWidth={2} aria-hidden="true" />
              <div className="flex flex-col">
                <h2 className="font-headline text-xl font-bold text-ink">مقترح لك</h2>
                <span className="text-xs text-muted">
                  مختارات مخصصة وفق مشاهداتك ومفضلتك
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('trending')}
              className="tv-focus inline-flex items-center gap-1 text-sm font-label font-semibold accent-text hover:opacity-85 cursor-pointer rounded-md px-1"
            >
              <span>المزيد</span>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {recommendedItems.map((rec) => {
              const saved = progressMap.get(rec.id);
              const percent = saved
                ? calculateProgressPercent(saved.currentTimeSec, saved.durationSec)
                : 0;
              return (
                <MediaCard
                  key={`rec-${rec.id}`}
                  item={rec}
                  progressPercent={percent}
                  isFavoriteUpdated={updatedFavoriteIds.has(rec.id)}
                  onOpen={onOpenDetail}
                />
              );
            })}
          </div>
        </section>
      )}

      {/* Standalone Expandable Category Lists */}
      {categoryGroups.length > 0 && (
        <section aria-label="قوائم التصنيفات" className="flex flex-col gap-4 pb-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 accent-text" strokeWidth={2} aria-hidden="true" />
              <div className="flex flex-col">
                <h2 className="font-headline text-xl font-bold text-ink">التصنيفات والقوائم</h2>
                <span className="text-xs text-muted">
                  اضغط على أي تصنيف لفتح قائمته كاملة
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('series')}
              className="tv-focus inline-flex items-center gap-1 text-sm font-label font-semibold accent-text hover:opacity-85 cursor-pointer rounded-md px-1 tabular-nums"
            >
              <span>تصفح الكل ({toArabicDigits(allSeries.length)})</span>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col gap-3">
            {categoryGroups.map((group) => {
              const isExpanded = Boolean(expandedCategories[group.id]);
              const isMovieGroup = group.category === 'movie';
              const shownItems = group.items.slice(0, 15);
              return (
                <div
                  key={group.id}
                  className="surface-panel rounded-2xl overflow-hidden border border-line transition-colors"
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => toggleCategoryGroup(group.id)}
                    className="tv-focus w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-right hover:bg-white/[0.03] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span className="w-10 h-10 rounded-xl accent-bg-soft border flex items-center justify-center shrink-0">
                        {isMovieGroup ? (
                          <Film className="w-5 h-5" strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <Clapperboard className="w-5 h-5" strokeWidth={2} aria-hidden="true" />
                        )}
                      </span>
                      <div className="flex flex-col min-w-0">
                        <span className="font-headline text-base sm:text-lg font-bold text-ink truncate">
                          {group.title}
                        </span>
                        <span className="text-xs text-muted tabular-nums">
                          {toArabicDigits(group.items.length)} عمل ·{' '}
                          {isExpanded ? 'اضغط للإغلاق' : 'اضغط للفتح'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div
                        className="hidden sm:flex items-center -space-x-2 space-x-reverse"
                        aria-hidden="true"
                      >
                        {group.items.slice(0, 4).map((preview) => (
                          <div
                            key={preview.id}
                            className="w-8 h-11 rounded-lg overflow-hidden border border-white/15 bg-[#090F15] relative shadow-sm"
                          >
                            <PosterArtwork
                              src={preview.posterUrl}
                              alt=""
                              theme={preview.posterTheme}
                              className="w-full h-full"
                            />
                          </div>
                        ))}
                      </div>
                      <span
                        className={`w-9 h-9 rounded-full surface-elevated flex items-center justify-center transition-colors ${
                          isExpanded ? 'border-[var(--accent)]' : ''
                        }`}
                      >
                        <ChevronDown
                          className={`w-4 h-4 accent-text transition-transform duration-200 ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </span>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="p-4 sm:p-5 pt-3 border-t border-line flex flex-col gap-4">
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4">
                        {shownItems.map((entry) => {
                          const saved = progressMap.get(entry.id);
                          const percent = saved
                            ? calculateProgressPercent(saved.currentTimeSec, saved.durationSec)
                            : 0;
                          return (
                            <MediaCard
                              key={`${group.id}-${entry.id}`}
                              item={entry}
                              progressPercent={percent}
                              isFavoriteUpdated={updatedFavoriteIds.has(entry.id)}
                              onOpen={onOpenDetail}
                            />
                          );
                        })}
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenSection(isMovieGroup ? 'movies' : 'series', group.genre)
                          }
                          className="tv-focus inline-flex items-center gap-1.5 px-4 py-2 rounded-full surface-elevated hover:border-[var(--accent)] text-xs sm:text-sm font-label font-bold accent-text cursor-pointer tabular-nums"
                        >
                          <Play className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            عرض الكل في {group.title} ({toArabicDigits(group.items.length)})
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
