import { useMemo, useState } from 'react';
import { Globe, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { MediaCard } from './MediaCard';
import {
  calculateProgressPercent,
  filterAndSortCatalog,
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
  onOpenDetail: (itemId: string) => void;
  onPlayItem?: (item: MediaItem) => void;
  onClearSearch: () => void;
}

const SECTION_TITLES: Record<Exclude<SectionId, 'home'>, { title: string; subtitle: string }> = {
  series: { title: 'المسلسلات', subtitle: 'أحدث المسلسلات العربية والدراما الاجتماعية والتشويق' },
  movies: { title: 'الأفلام', subtitle: 'أفلام سينمائية عربية ومترجمة للمشاهدة المباشرة' },
  live: { title: 'البث المباشر', subtitle: 'قنوات البث الحي العربية والعالمية على مدار الساعة' },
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
  onOpenDetail,
  onPlayItem,
  onClearSearch,
}: SectionViewProps) {
  const [genre, setGenre] = useState<string>('الكل');
  const [year, setYear] = useState<string>('الكل');
  const [country, setCountry] = useState<string>('الكل');
  const [localChannelQuery, setLocalChannelQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<'trending' | 'rating' | 'newest'>('trending');
  const [visibleCount, setVisibleCount] = useState<number>(40);

  const isLiveSection = section === 'live';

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
    if (section === 'search') onClearSearch();
  };

  return (
    <div className="flex flex-col gap-6 min-w-0">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-ink">{meta.title}</h1>
          <p className="text-sm lg:text-base text-muted mt-1">
            {section === 'search' && searchQuery
              ? `نتائج البحث عن: «${searchQuery}» · ${toArabicDigits(filtered.length)} عمل`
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
          <div
            role="group"
            aria-label="ترتيب النتائج"
            className="inline-flex items-center gap-1 p-1 rounded-xl surface-panel self-start"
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
        )}
      </div>

      {/* Quick Filter Toolbar */}
      <div className="surface-panel rounded-2xl p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-2 pb-1 sm:pb-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-muted ml-2 shrink-0">
            <SlidersHorizontal className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
            <span>التصنيف:</span>
          </span>
          {genres.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => {
                setGenre(g);
                setVisibleCount(40);
              }}
              className={`tv-focus px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                genre === g
                  ? 'accent-bg border-transparent'
                  : 'surface-elevated text-muted hover:text-ink'
              }`}
            >
              {g}
            </button>
          ))}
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

      {/* Results Grid or Empty State */}
      {filtered.length === 0 ? (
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
