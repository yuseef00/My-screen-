export type SectionId =
  | 'home'
  | 'series'
  | 'movies'
  | 'live'
  | 'trending'
  | 'continue'
  | 'sports'
  | 'search';

export type ScreenId =
  | { type: 'home' }
  | { type: 'section'; section: Exclude<SectionId, 'home'>; initialGenre?: string }
  | { type: 'detail'; itemId: string; seasonNumber?: number; episodeId?: string }
  | { type: 'settings' }
  | { type: 'admin' };

export type ThemeModeId = 'night' | 'day';

export type FontFamilyId = 'cairo' | 'tajawal';

export type SourceId = 'krmze' | 'krmzi' | 'lazora' | 'larozaa';

export type DataSourceMode = 'hybrid' | 'mock' | 'live';

export type QualityLabel = 'تلقائي' | 'فائقة الدقة' | 'عالية الدقة' | 'متوسطة' | 'عادية';

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

export interface CastMember {
  id: string;
  name: string;
  role: string;
  initial: string;
}

export interface Episode {
  id: string;
  number: number;
  title: string;
  description: string;
  durationSec: number;
  durationLabel: string;
  thumbnail?: string;
  progressPercent?: number;
  externalUrl?: string;
  subtitles: SubtitleCue[];
}

export interface PlaybackServer {
  id: string;
  label: string;
  embedUrl: string;
  type: 'hls' | 'mp4' | 'iframe' | 'video';
  latencyMs?: number;
  hasMultiQuality?: boolean;
  priorityScore?: number;
  verified?: boolean;
}

export interface SeriesEpisodesResponse {
  ok: boolean;
  seriesTitle?: string;
  description?: string;
  posterUrl?: string;
  episodes: Episode[];
  message?: string;
}

export interface PlayerResolveResponse {
  ok: boolean;
  servers: PlaybackServer[];
  message?: string;
}

export interface Season {
  number: number;
  label: string;
  episodes: Episode[];
}

export interface PosterTheme {
  from: string;
  via: string;
  to: string;
  accent: string;
  motif: 'dune' | 'city' | 'mountain' | 'ocean' | 'stadium' | 'salon' | 'cinema' | 'live';
}

export interface MediaItem {
  id: string;
  title: string;
  category: 'series' | 'movie' | 'live' | 'sports';
  genre: string;
  year: number;
  rating: number;
  viewsScore: number;
  quality: Exclude<QualityLabel, 'تلقائي'>;
  durationLabel: string;
  durationSec: number;
  description: string;
  posterUrl?: string;
  backdropUrl?: string;
  posterTheme: PosterTheme;
  isTrending?: boolean;
  isFeatured?: boolean;
  isLive?: boolean;
  liveChannelId?: string;
  liveChannelLabel?: string;
  countryCode?: string;
  countryArabic?: string;
  latestEpisodeNumber?: number;
  hasNewEpisode?: boolean;
  source: SourceId;
  externalUrl?: string;
  alternateUrls?: string[];
  seasons: Season[];
  cast: CastMember[];
}

export interface FavoriteEpisodeUpdate {
  itemId: string;
  title: string;
  posterUrl?: string;
  previousEpisode: number;
  latestEpisode: number;
  newCount: number;
}

export interface WatchProgressEntry {
  itemId: string;
  seasonNumber: number;
  episodeId: string;
  episodeNumber?: number;
  currentTimeSec: number;
  durationSec: number;
  updatedAt: number;
}

export type TvDisplayMode = 'auto' | 'on' | 'off';

export interface AppSettings {
  userName: string;
  themeMode: ThemeModeId;
  fontFamily: FontFamilyId;
  parentalControl: boolean;
  tvMode: TvDisplayMode;
  dataSourceMode: DataSourceMode;
  activeSources: Record<SourceId, boolean>;
}

export interface SourceFetchResult {
  source: SourceId;
  sourceLabel: string;
  endpointUrl: string;
  ok: boolean;
  usedFallback: boolean;
  itemCount: number;
  message: string;
  fetchedAt: number;
  items: MediaItem[];
}

export interface FilterOptions {
  section: Exclude<SectionId, 'home'>;
  genre: string;
  year: string;
  source: 'all' | SourceId;
  minRating: number;
  query: string;
  sortBy: 'trending' | 'rating' | 'newest';
  continueIds?: string[];
}

export interface PlayerTarget {
  item: MediaItem;
  seasonNumber: number;
  episode: Episode;
  initialTimeSec?: number;
}
