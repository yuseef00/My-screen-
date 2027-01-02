import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookmarkCheck,
  Calendar,
  Clapperboard,
  Clock,
  Heart,
  Loader2,
  Play,
  Search,
  Star,
} from 'lucide-react';
import { PosterArtwork } from './PosterArtwork';
import { MediaCard } from './MediaCard';
import { fetchSeriesEpisodes } from '../services/catalogService';
import {
  buildEpisodeRanges,
  calculateProgressPercent,
  formatDurationArabic,
  formatRatingArabic,
  getRelatedItems,
  toArabicDigits,
} from '../utils/catalogLogic';
import type { Episode, MediaItem, WatchProgressEntry } from '../types/media';

interface DetailViewProps {
  item: MediaItem;
  catalog: MediaItem[];
  watchProgress: WatchProgressEntry[];
  updatedFavoriteIds: Set<string>;
  initialSeasonNumber?: number;
  initialEpisodeId?: string;
  isFavorite: boolean;
  onToggleFavorite: (itemId: string) => void;
  onEpisodesLoaded: (
    itemId: string,
    payload: { episodes: Episode[]; posterUrl?: string; seriesTitle?: string }
  ) => void;
  onPlayEpisode: (item: MediaItem, seasonNumber: number, episode: Episode) => void;
  onOpenRelated: (itemId: string) => void;
  onBack: () => void;
}

export function DetailView({
  item,
  catalog,
  watchProgress,
  updatedFavoriteIds,
  initialSeasonNumber,
  initialEpisodeId,
  isFavorite,
  onToggleFavorite,
  onEpisodesLoaded,
  onPlayEpisode,
  onOpenRelated,
  onBack,
}: DetailViewProps) {
  const defaultSeason =
    item.seasons.find((s) => s.number === initialSeasonNumber) || item.seasons[0];
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(defaultSeason?.number ?? 1);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [episodeFilter, setEpisodeFilter] = useState('');
  const [selectedRangeKey, setSelectedRangeKey] = useState<string>('0');
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);
  const [episodeNotice, setEpisodeNotice] = useState<string | null>(null);
  const fetchedIdsRef = useRef<Set<string>>(new Set());
  const playButtonRef = useRef<HTMLButtonElement | null>(null);

  const activeSeason =
    item.seasons.find((s) => s.number === selectedSeasonNum) || item.seasons[0];

  const savedItemProgress = useMemo(
    () => watchProgress.find((p) => p.itemId === item.id),
    [watchProgress, item.id]
  );

  const defaultEp =
    activeSeason?.episodes.find((e) => e.id === (initialEpisodeId || savedItemProgress?.episodeId)) ||
    activeSeason?.episodes[0];

  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>(defaultEp?.id ?? '');

  useEffect(() => {
    const season = item.seasons.find((s) => s.number === initialSeasonNumber) || item.seasons[0];
    setSelectedSeasonNum(season?.number ?? 1);
    const ep =
      season?.episodes.find((e) => e.id === (initialEpisodeId || savedItemProgress?.episodeId)) ||
      season?.episodes[0];
    setSelectedEpisodeId(ep?.id ?? '');
    setEpisodeFilter('');
    setSelectedRangeKey('0');
    setEpisodeNotice(null);
    playButtonRef.current?.focus({ preventScroll: true });
  }, [item.id, initialSeasonNumber, initialEpisodeId, savedItemProgress?.episodeId, item.seasons]);

  useEffect(() => {
    const loadedCount = item.seasons[0]?.episodes.length ?? 0;
    const expectedMinCount = Math.max(2, item.latestEpisodeNumber ?? 0);
    if (
      item.category !== 'series' ||
      !item.externalUrl ||
      item.seasons.length > 1 ||
      (item.id.startsWith('imp-') && loadedCount > 0) ||
      fetchedIdsRef.current.has(item.id) ||
      loadedCount >= expectedMinCount
    ) {
      return;
    }

    let cancelled = false;
    fetchedIdsRef.current.add(item.id);
    setLoadingEpisodes(true);
    setEpisodeNotice(null);

    void fetchSeriesEpisodes(item.externalUrl, item.alternateUrls, item.title).then((res) => {
      if (cancelled) return;
      setLoadingEpisodes(false);
      if (res.ok && res.episodes.length > 0) {
        onEpisodesLoaded(item.id, {
          episodes: res.episodes,
          posterUrl: res.posterUrl,
          seriesTitle: res.seriesTitle,
        });
        const firstEp = res.episodes[0];
        if (firstEp) setSelectedEpisodeId(firstEp.id);
        setEpisodeNotice(
          res.episodes.length > 1
            ? `${toArabicDigits(res.episodes.length)} حلقة متوفرة`
            : null
        );
      } else {
        fetchedIdsRef.current.delete(item.id);
        if (res.message) setEpisodeNotice(res.message);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    item.id,
    item.title,
    item.category,
    item.externalUrl,
    item.alternateUrls,
    item.latestEpisodeNumber,
    item.seasons,
    onEpisodesLoaded,
  ]);

  const sortedEpisodes = useMemo(() => {
    const raw = activeSeason?.episodes ?? [];
    if (raw.length <= 1) return raw;
    return sortOrder === 'asc'
      ? [...raw].sort((a, b) => a.number - b.number)
      : [...raw].sort((a, b) => b.number - a.number);
  }, [activeSeason?.episodes, sortOrder]);

  const filteredEpisodes = useMemo(() => {
    const q = episodeFilter.trim();
    if (!q) return sortedEpisodes;
    return sortedEpisodes.filter(
      (ep) =>
        String(ep.number).includes(q) ||
        toArabicDigits(ep.number).includes(q) ||
        ep.title.includes(q)
    );
  }, [sortedEpisodes, episodeFilter]);

  const rangeBuckets = useMemo(
    () => buildEpisodeRanges(filteredEpisodes, 30),
    [filteredEpisodes]
  );

  const displayedEpisodes = useMemo(() => {
    if (rangeBuckets.length <= 1) return filteredEpisodes;
    const match = rangeBuckets.find((b) => b.key === selectedRangeKey) || rangeBuckets[0];
    return match?.episodes ?? filteredEpisodes;
  }, [rangeBuckets, selectedRangeKey, filteredEpisodes]);

  const activeEpisode =
    activeSeason?.episodes.find((e) => e.id === selectedEpisodeId) ||
    sortedEpisodes[0] ||
    activeSeason?.episodes[0];

  const relatedItems = useMemo(() => getRelatedItems(catalog, item, 5), [catalog, item]);
  const progressMap = useMemo(
    () => new Map(watchProgress.map((p) => [p.itemId, p])),
    [watchProgress]
  );

  const handleSeasonChange = (seasonNumber: number) => {
    setSelectedSeasonNum(seasonNumber);
    setSelectedRangeKey('0');
    const nextSeason = item.seasons.find((s) => s.number === seasonNumber);
    if (nextSeason?.episodes[0]) {
      setSelectedEpisodeId(nextSeason.episodes[0].id);
    }
  };

  const resumePercent =
    savedItemProgress && activeEpisode && savedItemProgress.episodeId === activeEpisode.id
      ? calculateProgressPercent(savedItemProgress.currentTimeSec, savedItemProgress.durationSec)
      : 0;

  return (
    <div className="flex flex-col gap-6 min-w-0 pb-10">
      {/* Top Breadcrumb & Back Row */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="tv-focus inline-flex items-center gap-2 px-4 py-2 rounded-full surface-panel text-sm font-semibold text-ink hover:border-[var(--accent)] cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
          <span>رجوع</span>
        </button>

        <div className="hidden sm:flex items-center gap-2 text-xs font-semibold text-muted">
          <span>{item.category === 'movie' ? 'الأفلام' : 'المسلسلات'}</span>
          <span>/</span>
          <span className="text-ink truncate max-w-[260px]">{item.title}</span>
        </div>
      </div>

      {/* Frosted-Glass Episode Preview Banner */}
      <section
        aria-label={`تفاصيل ${item.title}`}
        className="surface-panel rounded-[28px] p-5 sm:p-7 lg:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center shadow-2xl border border-[#4CD7F6]/30"
      >
        {/* Right (RTL Start): Series Info & Actions */}
        <div className="lg:col-span-7 flex flex-col gap-4 text-right order-2 lg:order-1">
          <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm">
            <span className="px-3.5 py-1 rounded-full accent-bg-soft border font-label font-semibold">
              {activeSeason?.label}
              {activeEpisode && item.category === 'series'
                ? ` · الحلقة ${toArabicDigits(activeEpisode.number)}`
                : ` · ${item.genre}`}
            </span>
            <span className="inline-flex items-center gap-1 star-gold font-bold tabular-nums">
              <Star className="w-4 h-4 fill-current" aria-hidden="true" />
              {formatRatingArabic(item.rating)}
            </span>
            <span className="inline-flex items-center gap-1 text-muted tabular-nums">
              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
              {toArabicDigits(item.year)}
            </span>
            {item.category === 'series' && sortedEpisodes.length > 0 && (
              <span className="inline-flex items-center gap-1 text-muted tabular-nums">
                <Clapperboard className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                {toArabicDigits(sortedEpisodes.length)} حلقة
              </span>
            )}
          </div>

          <h1 className="font-display font-extrabold text-2xl sm:text-4xl lg:text-[42px] text-ink leading-tight [text-wrap:balance]">
            {item.title}
          </h1>

          <p className="text-sm sm:text-base text-muted leading-relaxed max-w-[60ch]">
            {activeEpisode?.description || item.description}
          </p>

          {/* Primary & Secondary Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              ref={playButtonRef}
              type="button"
              onClick={() =>
                activeEpisode && onPlayEpisode(item, activeSeason?.number ?? 1, activeEpisode)
              }
              className="tv-focus inline-flex items-center gap-2 px-6 py-3 rounded-full text-sm sm:text-base font-label font-bold accent-bg hover:opacity-95 active:scale-95 transition-all cursor-pointer shadow-lg"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              <span>
                {item.category === 'series' && activeEpisode
                  ? resumePercent > 5
                    ? `متابعة الحلقة ${toArabicDigits(activeEpisode.number)} (${formatDurationArabic(
                        savedItemProgress?.currentTimeSec ?? 0
                      )})`
                    : `تشغيل الحلقة ${toArabicDigits(activeEpisode.number)}`
                  : resumePercent > 5
                    ? `متابعة المشاهدة (${formatDurationArabic(
                        savedItemProgress?.currentTimeSec ?? 0
                      )})`
                    : 'مشاهدة الآن'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onToggleFavorite(item.id)}
              className={`tv-focus inline-flex items-center gap-2 px-5 py-3 rounded-full text-sm sm:text-base font-label font-semibold border transition-colors cursor-pointer ${
                isFavorite
                  ? 'bg-rose-500/15 border-rose-400/60 text-rose-400'
                  : 'surface-elevated text-ink hover:border-[var(--accent)]'
              }`}
            >
              <Heart
                className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`}
                aria-hidden="true"
              />
              <span>{isFavorite ? 'في المفضلة' : 'إضافة للمفضلة'}</span>
            </button>
          </div>
        </div>

        {/* Left (RTL End): 16:9 Frosted Episode Preview Frame */}
        <div className="lg:col-span-5 relative rounded-[20px] overflow-hidden border border-[#4CD7F6]/40 aspect-video shadow-xl bg-[#090F15] order-1 lg:order-2">
          <PosterArtwork
            src={activeEpisode?.thumbnail || item.backdropUrl || item.posterUrl}
            alt={item.title}
            theme={item.posterTheme}
            className="absolute inset-0 w-full h-full"
            imgClassName="object-contain bg-[#090F15]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#090F15]/85 via-transparent to-transparent pointer-events-none"
          />
          <span className="absolute bottom-3 right-3 px-3 py-1 rounded-xl bg-[#1A2027]/85 backdrop-blur-md border border-[#4CD7F6]/40 text-xs font-label font-semibold text-[#DDE3EC] tabular-nums inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#4CD7F6]" aria-hidden="true" />
            <span>{activeEpisode?.durationLabel || item.durationLabel} · HD</span>
          </span>
        </div>
      </section>

      {/* Upgraded Seasons & Episodes Workspace */}
      <section aria-label="الحلقات" className="surface-panel rounded-[28px] p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-bold text-ink">
              {item.category === 'series' ? 'قائمة الحلقات' : 'العرض المتاح'}
            </h2>
            {loadingEpisodes && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold accent-text">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>جارٍ تجهيز جميع الحلقات...</span>
              </span>
            )}
            {!loadingEpisodes && episodeNotice && (
              <span className="px-2.5 py-0.5 rounded-full surface-elevated text-xs font-bold text-muted tabular-nums">
                {episodeNotice}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick Episode Search when > 8 episodes */}
            {sortedEpisodes.length > 8 && (
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={episodeFilter}
                  onChange={(e) => {
                    setEpisodeFilter(e.target.value);
                    setSelectedRangeKey('0');
                  }}
                  placeholder="رقم الحلقة..."
                  aria-label="تصفية الحلقات"
                  className="tv-focus w-36 pr-8 pl-3 py-1.5 rounded-xl surface-elevated text-xs font-semibold text-ink placeholder:text-muted"
                />
              </div>
            )}

            {sortedEpisodes.length > 2 && (
              <div className="flex items-center gap-1 p-1 rounded-xl surface-elevated">
                <button
                  type="button"
                  onClick={() => {
                    setSortOrder('asc');
                    setSelectedRangeKey('0');
                  }}
                  className={`tv-focus px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    sortOrder === 'asc' ? 'accent-bg' : 'text-muted hover:text-ink'
                  }`}
                >
                  الأولى أولاً
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSortOrder('desc');
                    setSelectedRangeKey('0');
                  }}
                  className={`tv-focus px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    sortOrder === 'desc' ? 'accent-bg' : 'text-muted hover:text-ink'
                  }`}
                >
                  الأحدث أولاً
                </button>
              </div>
            )}

            {item.seasons.length > 1 && (
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl surface-elevated">
                {item.seasons.map((season) => (
                  <button
                    key={season.number}
                    type="button"
                    onClick={() => handleSeasonChange(season.number)}
                    className={`tv-focus px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                      season.number === activeSeason?.number
                        ? 'accent-bg'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {season.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Episode Range Tabs when > 30 episodes */}
        {rangeBuckets.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 pb-1 border-b border-line">
            <span className="text-xs font-bold text-muted ml-1">نطاق الحلقات:</span>
            {rangeBuckets.map((bucket) => {
              const active =
                (rangeBuckets.find((b) => b.key === selectedRangeKey) || rangeBuckets[0])?.key ===
                bucket.key;
              return (
                <button
                  key={bucket.key}
                  type="button"
                  onClick={() => setSelectedRangeKey(bucket.key)}
                  className={`tv-focus px-3 py-1.5 rounded-xl text-xs font-bold tabular-nums cursor-pointer transition-colors ${
                    active ? 'accent-bg' : 'surface-elevated text-muted hover:text-ink'
                  }`}
                >
                  {bucket.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Episodes Grid / List */}
        {displayedEpisodes.length === 0 ? (
          <p className="text-sm text-muted py-4 text-center">لا توجد حلقات مطابقة لرقم البحث.</p>
        ) : sortedEpisodes.length > 6 ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
            {displayedEpisodes.map((ep) => {
              const isSelected = ep.id === activeEpisode?.id;
              const isSavedEp = savedItemProgress?.episodeId === ep.id;
              const epPercent = isSavedEp
                ? calculateProgressPercent(
                    savedItemProgress.currentTimeSec,
                    savedItemProgress.durationSec
                  )
                : 0;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => {
                    setSelectedEpisodeId(ep.id);
                    onPlayEpisode(item, activeSeason?.number ?? 1, ep);
                  }}
                  className={`tv-focus relative overflow-hidden flex flex-col items-center justify-center gap-1 p-3.5 rounded-xl border text-center transition-colors cursor-pointer ${
                    isSelected
                      ? 'accent-bg-soft border-[var(--accent)] font-bold'
                      : 'surface-elevated hover:border-[var(--accent)] text-ink'
                  }`}
                >
                  {isSavedEp && (
                    <BookmarkCheck
                      className="w-3.5 h-3.5 accent-text absolute top-2 left-2"
                      aria-hidden="true"
                    />
                  )}
                  <Play className="w-4 h-4 fill-current accent-text" aria-hidden="true" />
                  <span className="text-sm font-bold tabular-nums">
                    حلقة {toArabicDigits(ep.number)}
                  </span>
                  {epPercent > 0 && (
                    <div className="absolute bottom-0 inset-x-0 h-1 bg-slate-500/20">
                      <div
                        className="h-full"
                        style={{ width: `${epPercent}%`, backgroundColor: 'var(--accent)' }}
                      />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {displayedEpisodes.map((ep) => {
              const isSelected = ep.id === activeEpisode?.id;
              const isSavedEp = savedItemProgress?.episodeId === ep.id;
              const epPercent = isSavedEp
                ? calculateProgressPercent(
                    savedItemProgress.currentTimeSec,
                    savedItemProgress.durationSec
                  )
                : 0;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => {
                    setSelectedEpisodeId(ep.id);
                    onPlayEpisode(item, activeSeason?.number ?? 1, ep);
                  }}
                  className={`tv-focus relative overflow-hidden flex items-center justify-between gap-4 p-4 rounded-xl border text-right transition-colors cursor-pointer ${
                    isSelected
                      ? 'accent-bg-soft border-[var(--accent)]'
                      : 'surface-elevated hover:border-[var(--accent)]'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                        isSelected ? 'accent-bg' : 'surface-panel accent-text'
                      }`}
                    >
                      <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    </span>
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-base font-bold text-ink truncate">
                          {item.category === 'series'
                            ? `الحلقة ${toArabicDigits(ep.number)}: ${ep.title}`
                            : ep.title}
                        </span>
                        {isSavedEp && epPercent > 0 && (
                          <span className="px-2 py-0.5 rounded-full accent-bg text-[10px] font-bold tabular-nums shrink-0">
                            {toArabicDigits(epPercent)}٪
                          </span>
                        )}
                      </div>
                      <span className="text-sm text-muted line-clamp-1">{ep.description}</span>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-muted tabular-nums shrink-0">
                    {ep.durationLabel}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Cast row inside panel when available */}
        {item.cast.length > 0 && (
          <div className="pt-4 border-t border-line flex flex-col gap-3">
            <h3 className="text-lg font-bold text-ink">طاقم العمل</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
              {item.cast.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center gap-3 p-3 rounded-xl surface-elevated"
                >
                  <div className="w-10 h-10 rounded-full flex items-center justify-center accent-bg-soft border text-sm font-bold shrink-0">
                    {member.initial}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-bold text-ink truncate">{member.name}</span>
                    <span className="text-xs text-muted truncate">{member.role}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Related / Similar Works Shelf */}
      {relatedItems.length > 0 && (
        <section aria-label="أعمال مشابهة قد تعجبك" className="flex flex-col gap-4">
          <h2 className="text-xl font-bold text-ink">أعمال مشابهة قد تعجبك</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {relatedItems.map((rel) => {
              const saved = progressMap.get(rel.id);
              const percent = saved
                ? calculateProgressPercent(saved.currentTimeSec, saved.durationSec)
                : 0;
              return (
                <MediaCard
                  key={rel.id}
                  item={rel}
                  progressPercent={percent}
                  isFavoriteUpdated={updatedFavoriteIds.has(rel.id)}
                  onOpen={onOpenRelated}
                />
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
