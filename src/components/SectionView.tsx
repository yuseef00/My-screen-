import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Globe,
  Layers,
  LayoutGrid,
  Loader2,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { MediaCard } from './MediaCard';
import { PosterArtwork } from './PosterArtwork';
import {
  searchFullSeriesFromSources,
  type FullScrapedSeriesClient,
} from '../services/catalogService';
import {
  calculateProgressPercent,
  filterAndSortCatalog,
  getCategoryDisplayLabel,
  groupCatalogByCategoryLists,
  normalizeArabicSearch,
  toArabicDigits,
} from '../utils/catalogLogic';
import type { MediaItem, SectionId, WatchProgressEntry } from '../types/media';

interface SectionViewProps {
  section: Exclude<SectionId, 'home'>;
  items: MediaItem[];
  watchProgress: WatchProgressEntry[];
  updatedFavoriteIds: Set<string>;
  searchQuery: string;
  initialGenre?: string;
  onOpenDetail: (itemId: string) => void;
  onPlayItem?: (item: MediaItem) => void;
  onSearchQueryUpdate?: (query: string) => void;
  onOpenExternalItem?: (scraped: FullScrapedSeriesClient, autoPlay?: boolean) => void;
  onClearSearch: () => void;
}

const SECTION_TITLES: Record<Exclude<SectionId, 'home'>, { title: string; subtitle: string }> = {
  series: { title: 'المسلسلات', subtitle: 'أحدث المسلسلات العربية والتركية والهندية والآسيوية والأجنبية' },
  movies: { title: 'الأفلام', subtitle: 'أفلام سينمائية عربية وهندية وأجنبية للمشاهدة المباشرة' },
  live: { title: 'التلفاز', subtitle: 'قنوات التلفاز المباشرة العربية والعالمية على مدار الساعة' },
  trending: { title: 'الأكثر مشاهدة', subtitle: 'الأعمال الأعلى تقييماً ومتابعة في شاشتي' },
  continue: { title: 'متابعة المشاهدة', subtitle: 'استأنف مشاهدة أعمالك من حيث توقفت' },
  sports: { title: 'رياضة', subtitle: 'تغطية مباشرة للمباريات والملخصات الأسبوعية' },
  search: { title: 'نتائج البحث', subtitle: 'ابحث وصفِّ الأعمال حسب النوع والسنة والتقييم' },
};

export function SectionView({
  section,
  items,
  watchProgress,
  updatedFavoriteIds,
  searchQuery,
  initialGenre,
  onOpenDetail,
  onPlayItem,
  onSearchQueryUpdate,
  onOpenExternalItem,
  onClearSearch,
}: SectionViewProps) {
  const [genre, setGenre] = useState<string>(initialGenre || 'الكل');
  const [year, setYear] = useState<string>('الكل');
  const [country, setCountry] = useState<string>('الكل');
  const [localChannelQuery, setLocalChannelQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<'trending' | 'rating' | 'newest'>('trending');
  const [visibleCount, setVisibleCount] = useState<number>(40);
  const [groupedMode, setGroupedMode] = useState<boolean>(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  // Cross-site & external web search state when section === 'search'
  const [inlineSearchDraft, setInlineSearchDraft] = useState<string>(searchQuery);
  const [extLoading, setExtLoading] = useState<boolean>(false);
  const [extResults, setExtResults] = useState<FullScrapedSeriesClient[]>([]);
  const [extMessage, setExtMessage] = useState<string>('');
  const [extForceMode, setExtForceMode] = useState<boolean>(false);
  const lastExtLookupKeyRef = useRef<string>('');

  useEffect(() => {
    setInlineSearchDraft(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    setGenre(initialGenre || 'الكل');
    setYear('الكل');
    setCountry('الكل');
    setVisibleCount(40);
    setGroupedMode(false);
  }, [section, initialGenre]);

  const runExternalSearch = useCallback(async (rawQ: string, forceExternal = false) => {
    const clean = rawQ.trim();
    if (clean.length < 2) {
      setExtResults([]);
      setExtMessage('');
      return;
    }
    const lookupSignature = `${clean.toLowerCase()}::${forceExternal ? 'ext' : 'std'}`;
    if (lastExtLookupKeyRef.current === lookupSignature) return;
    lastExtLookupKeyRef.current = lookupSignature;

    setExtLoading(true);
    setExtForceMode(forceExternal);
    setExtMessage('');
    try {
      const res = await searchFullSeriesFromSources(clean, forceExternal);
      setExtResults(res.results);
      setExtMessage(res.message);
    } finally {
      setExtLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section !== 'search') return;
    const clean = searchQuery.trim();
    if (clean.length < 2) {
      setExtResults([]);
      setExtMessage('');
      lastExtLookupKeyRef.current = '';
      return;
    }
    const timer = window.setTimeout(() => {
      void runExternalSearch(clean, false);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [section, searchQuery, runExternalSearch]);

  const isLiveSection = section === 'live';
  const supportsGroupedLists = section === 'series' || section === 'movies';

  const progressMap = useMemo(
    () => new Map(watchProgress.map((p) => [p.itemId, p])),
    [watchProgress]
  );

  const genres = useMemo(() => {
    const base = items.filter((item) => {
      if (section === 'series') return item.category === 'series';
      if (section === 'movies') return item.category === 'movie';
      if (section === 'live') return item.category === 'live';
      if (section === 'sports') return item.category === 'sports';
      return true;
    });
    return ['الكل', ...Array.from(new Set(base.map((i) => i.genre)))];
  }, [items, section]);

  const countries = useMemo(() => {
    if (!isLiveSection) return [];
    const counts = new Map<string, number>();
    for (const item of items) {
      if (item.category !== 'live' || !item.countryArabic) continue;
      counts.set(item.countryArabic, (counts.get(item.countryArabic) ?? 0) + 1);
    }
    const sortedCountries = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name)
      .slice(0, 16);
    return ['الكل', ...sortedCountries];
  }, [items, isLiveSection]);

  const years = useMemo(() => {
    const unique = Array.from(new Set(items.map((i) => String(i.year)))).sort(
      (a, b) => Number(b) - Number(a)
    );
    return ['الكل', ...unique];
  }, [items]);

  const filtered = useMemo(() => {
    const base = filterAndSortCatalog(items, {
      section,
      genre,
      year: isLiveSection ? 'الكل' : year,
      source: 'all',
      minRating: 0,
      query: section === 'search' ? searchQuery : '',
      sortBy,
      continueIds: watchProgress.map((w) => w.itemId),
    });

    if (!isLiveSection) return base;

    const normQ = normalizeArabicSearch(localChannelQuery);
    return base.filter((ch) => {
      if (country !== 'الكل' && ch.countryArabic !== country) return false;
      if (normQ) {
        const hay = normalizeArabicSearch(
          `${ch.title} ${ch.genre} ${ch.countryArabic || ''} ${ch.description}`
        );
        if (!hay.includes(normQ)) return false;
      }
      return true;
    });
  }, [
    items,
    section,
    genre,
    year,
    country,
    localChannelQuery,
    sortBy,
    searchQuery,
    watchProgress,
    isLiveSection,
  ]);

  const meta = SECTION_TITLES[section];

  const resetFilters = () => {
    setGenre('الكل');
    setYear('الكل');
    setCountry('الكل');
    setLocalChannelQuery('');
    setSortBy('trending');
    setVisibleCount(40);
    setGroupedMode(false);
    if (section === 'search') onClearSearch();
  };

  const categoryGroups = useMemo(
    () => (supportsGroupedLists ? groupCatalogByCategoryLists(filtered) : []),
    [filtered, supportsGroupedLists]
  );

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="flex flex-col gap-6 min-w-0">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-ink">{meta.title}</h1>
          <p className="text-sm lg:text-base text-muted mt-1">
            {section === 'search' && searchQuery
              ? `نتائج البحث عن: «${searchQuery}» · ${toArabicDigits(filtered.length + extResults.length)} عمل`
              : isLiveSection
                ? `${meta.subtitle} · ${toArabicDigits(filtered.length)} قناة`
                : `${meta.subtitle} · ${toArabicDigits(filtered.length)} عمل`}
          </p>
        </div>

        {/* Sort Segmented Control (or Quick Channel Search on Live Section) */}
        {isLiveSection ? (
          <div className="relative w-full md:w-72">
            <Search
              className="w-4 h-4 accent-text absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={localChannelQuery}
              onChange={(e) => {
                setLocalChannelQuery(e.target.value);
                setVisibleCount(40);
              }}
              placeholder="ابحث عن اسم القناة أو الدولة..."
              aria-label="بحث في القنوات المباشرة"
              className="tv-focus w-full pr-10 pl-4 py-2.5 rounded-xl surface-panel text-sm font-semibold text-ink placeholder:text-muted"
            />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 self-start">
            {supportsGroupedLists && genre === 'الكل' && (
              <button
                type="button"
                onClick={() => setGroupedMode((v) => !v)}
                className={`tv-focus inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs lg:text-sm font-semibold border cursor-pointer transition-colors ${
                  groupedMode
                    ? 'accent-bg border-transparent'
                    : 'surface-panel text-muted hover:text-ink'
                }`}
              >
                {groupedMode ? (
                  <>
                    <LayoutGrid className="w-4 h-4" aria-hidden="true" />
                    <span>عرض الشبكة</span>
                  </>
                ) : (
                  <>
                    <Layers className="w-4 h-4 accent-text" aria-hidden="true" />
                    <span>قوائم التصنيفات</span>
                  </>
                )}
              </button>
            )}
            <div
              role="group"
              aria-label="ترتيب النتائج"
              className="inline-flex items-center gap-1 p-1 rounded-xl surface-panel"
            >
              {(
                [
                  { id: 'trending', label: 'الأكثر مشاهدة' },
                  { id: 'rating', label: 'الأعلى تقييماً' },
                  { id: 'newest', label: 'الأحدث' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSortBy(opt.id)}
                  className={`tv-focus px-3 py-1.5 rounded-lg text-xs lg:text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    sortBy === opt.id
                      ? 'accent-bg'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Inline Global Search Bar when in Search Section */}
      {section === 'search' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = inlineSearchDraft.trim();
            if (onSearchQueryUpdate) onSearchQueryUpdate(q);
            lastExtLookupKeyRef.current = '';
            void runExternalSearch(q, false);
          }}
          className="surface-panel rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-5 h-5 accent-text absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={inlineSearchDraft}
              onChange={(e) => {
                setInlineSearchDraft(e.target.value);
                onSearchQueryUpdate?.(e.target.value);
              }}
              placeholder="اكتب اسم أي مسلسل أو فيلم (حتى من خارج القائمة والمواقع الأخرى)..."
              aria-label="البحث الشامل"
              className="tv-focus w-full min-h-[44px] pr-11 pl-4 py-2.5 rounded-xl surface-elevated text-sm sm:text-base font-semibold text-ink placeholder:text-muted"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={inlineSearchDraft.trim().length < 2 || extLoading}
              className="tv-focus inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-xl accent-bg text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              {extLoading && !extForceMode ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="w-4 h-4" aria-hidden="true" />
              )}
              <span>بحث</span>
            </button>
            <button
              type="button"
              disabled={inlineSearchDraft.trim().length < 2 || extLoading}
              onClick={() => {
                lastExtLookupKeyRef.current = '';
                void runExternalSearch(inlineSearchDraft.trim(), true);
              }}
              className="tv-focus inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] rounded-xl surface-elevated hover:border-[var(--accent)] text-xs sm:text-sm font-bold text-ink cursor-pointer disabled:opacity-50"
            >
              {extLoading && extForceMode ? (
                <Loader2 className="w-4 h-4 animate-spin accent-text" aria-hidden="true" />
              ) : (
                <Globe className="w-4 h-4 accent-text" aria-hidden="true" />
              )}
              <span>بحث في مواقع أخرى</span>
            </button>
          </div>
        </form>
      )}

      {/* Quick Filter Toolbar (hide clutter in search mode when there are no local matches) */}
      {!(section === 'search' && filtered.length === 0) && (
        <div className="surface-panel rounded-2xl p-3.5 sm:p-4 flex flex-col gap-3">
          <div className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-2 pb-1 sm:pb-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-muted ml-2 shrink-0">
              <SlidersHorizontal className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
              <span>التصنيف:</span>
            </span>
            {genres.map((g) => {
              const label =
                g === 'الكل' || !supportsGroupedLists
                  ? g
                  : getCategoryDisplayLabel(section === 'movies' ? 'movie' : 'series', g);
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    setGenre(g);
                    setGroupedMode(false);
                    setVisibleCount(40);
                  }}
                  className={`tv-focus px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                    genre === g
                      ? 'accent-bg border-transparent'
                      : 'surface-elevated text-muted hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {isLiveSection && countries.length > 1 ? (
            <div className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-2 pt-2.5 pb-1 sm:pb-0 border-t border-line">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-muted ml-1 shrink-0">
                <Globe className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                <span>الدولة:</span>
              </span>
              {countries.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setCountry(c);
                    setVisibleCount(40);
                  }}
                  className={`tv-focus px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                    country === c
                      ? 'accent-bg border-transparent'
                      : 'surface-elevated text-muted hover:text-ink'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-line">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-muted ml-1">السنة:</span>
                {years.map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => setYear(y)}
                    className={`tv-focus px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border cursor-pointer transition-colors ${
                      year === y
                        ? 'accent-bg border-transparent'
                        : 'surface-elevated text-muted hover:text-ink'
                    }`}
                  >
                    {y === 'الكل' ? y : toArabicDigits(y)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Cross-Site / External Web Search Results (Shown in Search Section) */}
      {section === 'search' && searchQuery.trim().length >= 2 && (
        <section
          aria-label="نتائج البحث من المصادر والمواقع الخارجية"
          className="surface-panel rounded-2xl p-4 sm:p-5 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe className="w-5 h-5 accent-text shrink-0" aria-hidden="true" />
              <div className="flex flex-col">
                <h2 className="font-headline text-base sm:text-lg font-bold text-ink">
                  نتائج المصادر والمواقع الخارجية
                </h2>
                <span className="text-xs text-muted">
                  {extLoading
                    ? 'جاري البحث عبر المصادر والمواقع الخارجية وجلب المواسم والحلقات...'
                    : extMessage || `نتائج فورية من المصادر والمواقع الأخرى (${toArabicDigits(extResults.length)})`}
                </span>
              </div>
            </div>
            {!extLoading && !extForceMode && (
              <button
                type="button"
                onClick={() => {
                  lastExtLookupKeyRef.current = '';
                  void runExternalSearch(searchQuery, true);
                }}
                className="tv-focus inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl surface-elevated hover:border-[var(--accent)] text-xs font-bold accent-text cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>توسيع البحث خارجياً</span>
              </button>
            )}
          </div>

          {extLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[1, 2, 3].map((idx) => (
                <div
                  key={`ext-skel-${idx}`}
                  className="p-3 rounded-xl surface-elevated flex items-center gap-3 animate-pulse"
                >
                  <div className="w-16 h-22 rounded-lg bg-white/10 shrink-0" />
                  <div className="flex-1 flex flex-col gap-2">
                    <div className="h-4 w-3/4 rounded bg-white/10" />
                    <div className="h-3 w-1/2 rounded bg-white/10" />
                    <div className="h-7 w-24 rounded-full bg-white/10 mt-1" />
                  </div>
                </div>
              ))}
            </div>
          ) : extResults.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {extResults.map((scraped) => (
                <div
                  key={scraped.key}
                  className="surface-card rounded-2xl p-3 flex items-center gap-3.5 text-right"
                >
                  <button
                    type="button"
                    onClick={() => onOpenExternalItem?.(scraped, false)}
                    aria-label={`فتح ${scraped.title}`}
                    className="tv-focus w-18 h-24 rounded-xl overflow-hidden bg-[#090F15] shrink-0 relative cursor-pointer"
                  >
                    <PosterArtwork
                      src={scraped.posterUrl}
                      alt={scraped.title}
                      theme={{
                        from: '#0B1B2B',
                        via: '#16324A',
                        to: '#081018',
                        accent: '#06B6D4',
                        motif: scraped.category === 'movie' ? 'cinema' : 'city',
                      }}
                      className="w-full h-full"
                    />
                  </button>

                  <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold">
                      <span className="accent-text">
                        {scraped.isExternalDiscovery
                          ? 'موقع خارجي'
                          : scraped.category === 'movie'
                            ? 'فيلم متاح'
                            : 'مكتمل المواسم'}
                      </span>
                      <span className="text-muted opacity-50" aria-hidden="true">·</span>
                      <span className="text-muted tabular-nums">
                        {scraped.category === 'movie'
                          ? 'مشاهدة مباشرة'
                          : `${toArabicDigits(scraped.seasonsCount)} ${scraped.seasonsCount === 1 ? 'موسم' : 'مواسم'} · ${toArabicDigits(scraped.episodesCount)} ح`}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenExternalItem?.(scraped, false)}
                      className="tv-focus text-right font-title text-sm font-bold text-ink line-clamp-1 hover:text-[var(--accent)] cursor-pointer rounded"
                    >
                      {scraped.title}
                    </button>

                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => onOpenExternalItem?.(scraped, false)}
                        className="tv-focus inline-flex items-center gap-1 px-3 py-1.5 rounded-full accent-bg text-xs font-bold cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                        <span>
                          {scraped.category === 'movie' ? 'مشاهدة الفيلم' : 'عرض الحلقات'}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted">
              لم تتوفر نتائج إضافية من المواقع الخارجية لـ «{searchQuery}». جرّب كتابة الاسم بدقة أو بكلمة أقصر.
            </p>
          )}
        </section>
      )}

      {/* Results Grid, Collapsible Category Lists, or Empty State */}
      {filtered.length === 0 ? (
        section === 'search' && (extLoading || extResults.length > 0) ? null : (
          <div className="surface-panel rounded-2xl p-12 text-center flex flex-col items-center gap-4">
            <h2 className="text-xl font-bold text-ink">لا توجد نتائج مطابقة للفلتر</h2>
            <p className="text-sm text-muted">
              جرّب تغيير التصنيف أو مسح كلمات البحث لإظهار المزيد من العناوين.
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="tv-focus inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold accent-bg cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>إعادة ضبط الفلاتر</span>
            </button>
          </div>
        )
      ) : groupedMode && categoryGroups.length > 0 ? (
        <div className="flex flex-col gap-3 pb-8">
          {categoryGroups.map((group) => {
            const isOpen = Boolean(expandedGroups[group.id]);
            return (
              <div
                key={group.id}
                className="surface-panel rounded-2xl overflow-hidden border border-line transition-colors"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleGroup(group.id)}
                  className="tv-focus w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-right hover:bg-white/[0.03] cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex -space-x-2 space-x-reverse shrink-0" aria-hidden="true">
                      {group.items.slice(0, 3).map((preview) => (
                        <div
                          key={preview.id}
                          className="w-8 h-11 rounded-lg overflow-hidden border border-white/15 bg-[#090F15] relative"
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
                    <div className="flex flex-col min-w-0">
                      <span className="font-headline text-base sm:text-lg font-bold text-ink truncate">
                        {group.title}
                      </span>
                      <span className="text-xs text-muted tabular-nums">
                        {toArabicDigits(group.items.length)} عمل —{' '}
                        {isOpen ? 'اضغط للإغلاق' : 'اضغط للعرض'}
                      </span>
                    </div>
                  </div>
                  <span className="w-9 h-9 rounded-full surface-elevated flex items-center justify-center shrink-0">
                    <ChevronDown
                      className={`w-4 h-4 accent-text transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </span>
                </button>
                {isOpen && (
                  <div className="p-4 pt-2 border-t border-line grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4">
                    {group.items.map((item) => {
                      const saved = progressMap.get(item.id);
                      const percent = saved
                        ? calculateProgressPercent(saved.currentTimeSec, saved.durationSec)
                        : 0;
                      return (
                        <MediaCard
                          key={item.id}
                          item={item}
                          progressPercent={percent}
                          isFavoriteUpdated={updatedFavoriteIds.has(item.id)}
                          onOpen={(id) => onOpenDetail(id)}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-6 pb-8">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4">
            {filtered.slice(0, visibleCount).map((item) => {
              const saved = progressMap.get(item.id);
              const percent = saved
                ? calculateProgressPercent(saved.currentTimeSec, saved.durationSec)
                : 0;
              return (
                <MediaCard
                  key={item.id}
                  item={item}
                  progressPercent={percent}
                  isFavoriteUpdated={updatedFavoriteIds.has(item.id)}
                  onOpen={(id) => {
                    if (item.category === 'live' && onPlayItem) {
                      onPlayItem(item);
                    } else {
                      onOpenDetail(id);
                    }
                  }}
                />
              );
            })}
          </div>
          {filtered.length > visibleCount && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + 40)}
                className="tv-focus px-8 py-3 rounded-full accent-bg text-sm font-bold cursor-pointer tabular-nums"
              >
                عرض المزيد ({toArabicDigits(filtered.length - visibleCount)} متبقٍ)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
