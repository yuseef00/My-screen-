import { useEffect, useMemo, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  Bell,
  BellRing,
  CheckCheck,
  ChevronLeft,
  Clapperboard,
  Film,
  Flame,
  Globe,
  Megaphone,
  Search,
  Star,
  User,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { PosterArtwork } from './PosterArtwork';
import {
  formatRatingArabic,
  getQuickSearchResults,
  toArabicDigits,
} from '../utils/catalogLogic';
import { normalizeRemoteAction } from '../utils/tvPlatform';
import type { AnnouncementRecord } from '../utils/appUpdates';
import type { SmartNotificationRecord } from '../utils/smartNotifications';
import type {
  FavoriteEpisodeUpdate,
  MediaItem,
  ScreenId,
  SectionId,
} from '../types/media';

interface TopBarProps {
  screen: ScreenId;
  userName: string;
  authUser: FirebaseUser | null;
  catalog: MediaItem[];
  searchOpen: boolean;
  searchQuery: string;
  favoriteUpdates: FavoriteEpisodeUpdate[];
  announcements?: AnnouncementRecord[];
  smartNotification?: SmartNotificationRecord | null;
  onNavigateHome: () => void;
  onNavigateSection: (section: Exclude<SectionId, 'home'>) => void;
  onNavigateSettings: () => void;
  onOpenDetail: (itemId: string) => void;
  onMarkAllUpdatesRead: () => void;
  onToggleSearch: () => void;
  onSearchChange: (query: string) => void;
  onSearchSubmit: () => void;
}

const NAV_ITEMS: { id: 'home' | Exclude<SectionId, 'home'>; label: string }[] = [
  { id: 'home', label: 'الرئيسية' },
  { id: 'series', label: 'المسلسلات' },
  { id: 'movies', label: 'الأفلام' },
  { id: 'live', label: 'التلفاز' },
  { id: 'sports', label: 'رياضة' },
];

export function TopBar({
  screen,
  userName,
  authUser,
  catalog,
  searchOpen,
  searchQuery,
  favoriteUpdates,
  announcements = [],
  smartNotification = null,
  onNavigateHome,
  onNavigateSection,
  onNavigateSettings,
  onOpenDetail,
  onMarkAllUpdatesRead,
  onToggleSearch,
  onSearchChange,
  onSearchSubmit,
}: TopBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const bellWrapRef = useRef<HTMLDivElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    if (searchOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!notifOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (bellWrapRef.current && !bellWrapRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (normalizeRemoteAction(e, false) === 'back') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [notifOpen]);

  const quickResults = useMemo(
    () => getQuickSearchResults(catalog, searchQuery, 6),
    [catalog, searchQuery]
  );

  const activeNavId =
    screen.type === 'home'
      ? 'home'
      : screen.type === 'section'
        ? screen.section
        : screen.type === 'detail'
          ? 'series'
          : '';

  return (
    <header className="sticky top-0 z-40 glass-rail border-b app-safe-top">
      <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3">
        {/* Right (RTL Start): Brand */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onNavigateHome}
            aria-label="العودة إلى الرئيسية — شاشتي"
            className="tv-focus rounded-xl px-1 py-1 shrink-0 cursor-pointer"
          >
            <BrandLogo />
          </button>
        </div>

        {/* Left (RTL End): Upgraded Search Button + Notifications + Account */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* Upgraded Search Trigger */}
          <button
            type="button"
            onClick={() => {
              setNotifOpen(false);
              onToggleSearch();
            }}
            aria-label={searchOpen ? 'إغلاق البحث' : 'فتح البحث'}
            aria-expanded={searchOpen}
            className={`tv-focus inline-flex items-center justify-center gap-2 w-9 h-9 sm:w-auto sm:h-10 sm:px-4 rounded-full border transition-all cursor-pointer ${
              searchOpen
                ? 'accent-bg border-transparent shadow-sm'
                : 'surface-elevated text-ink hover:border-[var(--accent)]'
            }`}
          >
            {searchOpen ? (
              <X className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
            ) : (
              <Search className="w-4 h-4 accent-text" strokeWidth={2.1} aria-hidden="true" />
            )}
            <span className="hidden sm:inline text-sm font-semibold">
              {searchOpen ? 'إغلاق' : 'ابحث عن مسلسل أو فيلم...'}
            </span>
          </button>

          {/* Upgraded Notifications Center */}
          <div ref={bellWrapRef} className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((o) => !o)}
              aria-label="إشعارات شاشتي"
              aria-expanded={notifOpen}
              className={`tv-focus relative w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                notifOpen
                  ? 'accent-bg border-transparent'
                  : 'surface-elevated text-ink hover:border-[var(--accent)]'
              }`}
            >
              {favoriteUpdates.length + announcements.length > 0 ? (
                <BellRing className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
              ) : (
                <Bell className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
              )}
              {favoriteUpdates.length + announcements.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[19px] h-[19px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                  {toArabicDigits(favoriteUpdates.length + announcements.length)}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute left-0 top-12 w-80 sm:w-96 surface-panel rounded-2xl p-3.5 flex flex-col gap-3 z-50 text-right shadow-2xl">
                <div className="flex items-center justify-between px-1 pb-2 border-b border-line">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg accent-bg-soft border flex items-center justify-center">
                      <BellRing className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                    </span>
                    <div className="flex flex-col">
                      <span className="text-sm font-bold text-ink">إشعارات شاشتي</span>
                      <span className="text-[11px] text-muted tabular-nums">
                        {favoriteUpdates.length + announcements.length > 0
                          ? `${toArabicDigits(favoriteUpdates.length + announcements.length)} تنبيه جديد`
                          : 'كل التنبيهات محدثة'}
                      </span>
                    </div>
                  </div>
                  {favoriteUpdates.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onMarkAllUpdatesRead();
                        setNotifOpen(false);
                      }}
                      className="tv-focus inline-flex items-center gap-1 text-xs font-bold accent-text hover:opacity-85 cursor-pointer rounded-lg px-2 py-1"
                    >
                      <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>قراءة الكل</span>
                    </button>
                  )}
                </div>

                {announcements.length > 0 && (
                  <div className="flex flex-col gap-2">
                    {announcements.map((ann) => (
                      <div
                        key={ann.id}
                        className="p-3 rounded-xl bg-[#06B6D4]/12 border border-[#4CD7F6]/35 flex flex-col gap-1 text-right"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-label font-bold text-[#4CD7F6]">
                          <Megaphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{ann.title}</span>
                        </div>
                        <p className="text-xs text-ink/90 leading-relaxed">{ann.message}</p>
                      </div>
                    ))}
                  </div>
                )}

                {smartNotification && (
                  <div className="p-3 rounded-xl accent-bg-soft border flex items-center gap-3 text-right">
                    <div className="relative w-12 h-16 rounded-lg overflow-hidden shrink-0 bg-[#090F15] border border-white/10 shadow-md">
                      <PosterArtwork
                        src={smartNotification.posterUrl}
                        alt=""
                        theme={{ from: '#0b2230', via: '#193545', to: '#0a0f12', accent: '#38bdf8', motif: 'dune' }}
                        className="w-full h-full"
                      />
                    </div>
                    <div className="flex flex-col gap-1 flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-label font-bold accent-text truncate">
                          {smartNotification.title}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full surface-elevated text-muted tabular-nums shrink-0">
                          {smartNotification.timeLabel}
                        </span>
                      </div>
                      <p className="text-xs text-ink leading-relaxed line-clamp-2">
                        {smartNotification.tagline}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onOpenDetail(smartNotification.itemId);
                        }}
                        className="tv-focus self-start mt-1 px-3 py-1 rounded-full accent-bg text-xs font-bold cursor-pointer"
                      >
                        شاهد الآن
                      </button>
                    </div>
                  </div>
                )}

                {favoriteUpdates.length === 0 && announcements.length === 0 ? (
                  <div className="py-5 px-3 flex flex-col items-center text-center gap-2.5">
                    <span className="w-11 h-11 rounded-2xl surface-elevated flex items-center justify-center text-muted">
                      <Bell className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
                    </span>
                    <p className="text-xs font-semibold text-ink">لا توجد إشعارات جديدة حالياً</p>
                    <p className="text-[11px] text-muted leading-relaxed max-w-[26ch]">
                      أضف أي مسلسل إلى مفضلتك لتظهر هنا تنبيهات فورية عند نزول الحلقات الجديدة.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onNavigateSection('series');
                      }}
                      className="tv-focus mt-1 px-4 py-1.5 rounded-full accent-bg text-xs font-bold cursor-pointer"
                    >
                      تصفح المسلسلات
                    </button>
                  </div>
                ) : favoriteUpdates.length > 0 ? (
                  <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
                    {favoriteUpdates.map((upd) => (
                      <button
                        key={upd.itemId}
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onOpenDetail(upd.itemId);
                        }}
                        className="tv-focus flex items-center gap-3 p-2.5 rounded-xl surface-elevated hover:border-[var(--accent)] text-right cursor-pointer transition-colors group"
                      >
                        <div className="w-12 h-16 rounded-lg overflow-hidden shrink-0 relative">
                          <PosterArtwork
                            src={upd.posterUrl}
                            alt={upd.title}
                            theme={{
                              from: '#0e141a',
                              via: '#1a2027',
                              to: '#090f15',
                              accent: '#4cd7f6',
                              motif: 'cinema',
                            }}
                            className="absolute inset-0 w-full h-full"
                          />
                        </div>
                        <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                          <span className="text-sm font-bold text-ink truncate">{upd.title}</span>
                          <span className="text-xs font-bold accent-text tabular-nums">
                            {upd.newCount > 1
                              ? `${toArabicDigits(upd.newCount)} حلقات جديدة — حتى ح ${toArabicDigits(upd.latestEpisode)}`
                              : `حلقة جديدة متاحة (ح ${toArabicDigits(upd.latestEpisode)})`}
                          </span>
                          <span className="text-[11px] text-muted">اضغط للمشاهدة الآن</span>
                        </div>
                        <ChevronLeft
                          className="w-4 h-4 text-muted group-hover:text-[var(--accent)] shrink-0"
                          aria-hidden="true"
                        />
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {/* Account Trigger */}
          <button
            type="button"
            onClick={onNavigateSettings}
            aria-label={`حساب ${userName}`}
            aria-current={screen.type === 'settings' ? 'page' : undefined}
            className={`tv-focus inline-flex items-center gap-2 p-1 sm:pl-3.5 sm:pr-1.5 sm:py-1.5 rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              screen.type === 'settings'
                ? 'accent-bg border-transparent'
                : 'surface-elevated text-ink hover:border-[var(--accent)]'
            }`}
          >
            {authUser?.photoURL ? (
              <img
                src={authUser.photoURL}
                alt=""
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-full object-cover border border-white/20"
              />
            ) : (
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center ${
                  screen.type === 'settings'
                    ? 'bg-white/20 text-current'
                    : 'accent-bg-soft border'
                }`}
              >
                <User className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
              </span>
            )}
            <span className="hidden sm:inline text-sm font-semibold max-w-[96px] truncate">
              {userName}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Compact Single-Row Navigation */}
      <nav
        aria-label="التنقل على الجوال"
        className="md:hidden flex items-center gap-1 overflow-x-auto px-4 pb-2 border-t border-line pt-1.5"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeNavId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                item.id === 'home' ? onNavigateHome() : onNavigateSection(item.id)
              }
              className={`tv-focus px-3 py-1.5 text-sm font-semibold whitespace-nowrap shrink-0 rounded-lg cursor-pointer ${
                isActive ? 'accent-bg' : 'text-muted'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Upgraded Expandable Search Bar + Instant Live Suggestions */}
      {searchOpen && (
        <div
          ref={searchWrapRef}
          className="border-t border-line bg-[var(--surface-panel)] py-3.5 shadow-lg"
        >
          <div className="max-w-[1600px] mx-auto px-3 sm:px-5 lg:px-8 flex flex-col gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSearchSubmit();
              }}
              className="relative max-w-2xl w-full"
            >
              <Search
                className="w-5 h-5 accent-text absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={2}
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="اكتب اسم المسلسل، الفيلم، النوع، أو الممثل..."
                aria-label="ابحث في مكتبة شاشتي"
                className="tv-focus w-full pr-12 pl-36 py-3 rounded-2xl surface-elevated text-ink placeholder:text-muted text-base font-medium"
              />
              <div className="absolute left-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label="مسح نص البحث"
                    className="tv-focus w-8 h-8 rounded-full flex items-center justify-center text-muted hover:text-ink cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="submit"
                  className="tv-focus px-4 py-1.5 rounded-xl text-sm font-bold accent-bg cursor-pointer whitespace-nowrap"
                >
                  بحث
                </button>
              </div>
            </form>

            {/* Instant Search Results or Quick Category Shortcuts */}
            {searchQuery.trim() ? (
              quickResults.length > 0 ? (
                <div className="flex flex-col gap-2 max-w-3xl">
                  <div className="flex items-center justify-between text-xs font-semibold text-muted px-1">
                    <span>نتائج فورية مطابقة</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          onToggleSearch();
                          onSearchSubmit();
                        }}
                        className="tv-focus inline-flex items-center gap-1 accent-text font-bold hover:underline cursor-pointer"
                      >
                        <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>بحث في كل المواقع</span>
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {quickResults.map((hit) => (
                      <button
                        key={hit.id}
                        type="button"
                        onClick={() => {
                          onToggleSearch();
                          onOpenDetail(hit.id);
                        }}
                        className="tv-focus flex items-center gap-3 p-2 rounded-xl surface-elevated hover:border-[var(--accent)] text-right cursor-pointer transition-colors"
                      >
                        <div className="w-11 h-14 rounded-lg overflow-hidden shrink-0 relative">
                          <PosterArtwork
                            src={hit.posterUrl}
                            alt={hit.title}
                            theme={hit.posterTheme}
                            className="absolute inset-0 w-full h-full"
                          />
                        </div>
                        <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                          <span dir="auto" className="text-sm font-bold text-ink truncate">
                            {hit.title}
                          </span>
                          <div className="flex items-center gap-1.5 text-[11px] text-muted">
                            <span>
                              {hit.category === 'movie'
                                ? 'فيلم'
                                : hit.category === 'series'
                                  ? 'مسلسل'
                                  : 'مباشر'}
                            </span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-0.5 text-ink font-semibold tabular-nums">
                              <Star className="w-3 h-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                              {formatRatingArabic(hit.rating)}
                            </span>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 max-w-2xl px-1">
                  <p className="text-xs text-muted">
                    غير متوفر في الواجهة؟ ابحث عنه في المصادر والمواقع الخارجية مباشرة:
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onToggleSearch();
                      onSearchSubmit();
                    }}
                    className="tv-focus inline-flex items-center gap-1.5 px-4 py-2 rounded-full accent-bg text-xs font-bold cursor-pointer shrink-0"
                  >
                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>البحث عن «{searchQuery}» في كل المواقع</span>
                  </button>
                </div>
              )
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted font-semibold ml-1">تصفح سريع:</span>
                {(
                  [
                    { id: 'trending', label: 'الأكثر مشاهدة', icon: Flame },
                    { id: 'series', label: 'أحدث المسلسلات', icon: Clapperboard },
                    { id: 'movies', label: 'أحدث الأفلام', icon: Film },
                  ] as const
                ).map((shortcut) => {
                  const Icon = shortcut.icon;
                  return (
                    <button
                      key={shortcut.id}
                      type="button"
                      onClick={() => {
                        onToggleSearch();
                        onNavigateSection(shortcut.id);
                      }}
                      className="tv-focus inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full surface-elevated text-ink font-semibold hover:border-[var(--accent)] cursor-pointer"
                    >
                      <Icon className="w-3.5 h-3.5 accent-text" strokeWidth={2} aria-hidden="true" />
                      <span>{shortcut.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
