import { parseExternalHtmlCatalog, parseLarozaaHtml } from '../../src/utils/catalogLogic.js';
import { fetchLarozaaStyleEpisodes, resolveLarozaaStylePlayer } from './lazora.js';
import { buildFeedUrls, type FeedEntry, type SourceAdapter } from './types.js';

const LAROZAA_FEEDS: FeedEntry[] = [
  { path: '/category.php?cat=11indian-series', category: 'series', genre: 'دراما هندية' },
  { path: '/category.php?cat=turkish-3isk-seriess48', category: 'series', genre: 'دراما تركية' },
  {
    path: '/category.php?cat=turkish-3isk-seriess48&page=2',
    category: 'series',
    genre: 'دراما تركية',
  },
  { path: '/category.php?cat=english-series10', category: 'series', genre: 'دراما أجنبية' },
  { path: '/category.php?cat=6-asya', category: 'series', genre: 'دراما آسيوية' },
  { path: '/category.php?cat=6-anime-series', category: 'series', genre: 'أنمي وكرتون' },
  { path: '/category.php?cat=ramadan-2026', category: 'series', genre: 'مسلسلات رمضان' },
  { path: '/category.php?cat=ramadan-2026&page=2', category: 'series', genre: 'مسلسلات رمضان' },
  { path: '/category.php?cat=arabic-series46', category: 'series', genre: 'دراما عربية' },
  { path: '/category.php?cat=arabic-series46&page=2', category: 'series', genre: 'دراما عربية' },
  { path: '/newvideos1.php', category: 'series', genre: 'دراما عربية' },
  { path: '/category.php?cat=arabic-movies35', category: 'movie', genre: 'أفلام عربية' },
  { path: '/category.php?cat=all_movies_13', category: 'movie', genre: 'أفلام' },
];

export const larozaaAdapter: SourceAdapter = {
  id: 'larozaa',
  label: 'مكتبة المسلسلات والأفلام',
  defaultHost: 'larozaa-tv.website',
  envMirrorKey: 'SOURCE_MIRROR_LAROZAA',
  expectedSignature: {
    cardMarkers: ['thumbnail'],
    anchorPatterns: ['watch.php', 'video.php'],
    minHealthyItems: 10,
    minPosterRatio: 0.65,
  },
  getFeeds: (host) => buildFeedUrls(host, LAROZAA_FEEDS),
  parseCatalogFeed: (html, feedUrl, category, genre) => {
    const exact = parseLarozaaHtml(html, feedUrl, category, genre, 'larozaa');
    if (exact.length > 0) {
      return { items: exact, usedFallbackParser: false };
    }
    const fallback = parseExternalHtmlCatalog(html, feedUrl, 'larozaa');
    return { items: fallback, usedFallbackParser: fallback.length > 0 };
  },
  fetchEpisodes: (parsedUrl, activeHost, helpers) =>
    fetchLarozaaStyleEpisodes('larozaa', parsedUrl, activeHost, helpers),
  resolvePlayer: (parsedUrl, activeHost, helpers) =>
    resolveLarozaaStylePlayer(parsedUrl, activeHost, helpers),
};
