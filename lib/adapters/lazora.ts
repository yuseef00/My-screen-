import {
  extractSeriesTitleFromEpisode,
  parseExternalHtmlCatalog,
  parseLarozaaHtml,
  parseLarozaaPlayServers,
  parseLarozaaSeriesEpisodes,
} from '../../src/utils/catalogLogic.js';
import type { SourceId } from '../../src/types/media';
import {
  buildFeedUrls,
  type AdapterFetchHelpers,
  type FeedEntry,
  type ResolvedEpisodesResult,
  type ResolvedPlayerResult,
  type SourceAdapter,
} from './types.js';

const LAZORA_FEEDS: FeedEntry[] = [
  { path: '/category.php?cat=turkish-series', category: 'series', genre: 'دراما تركية' },
  { path: '/category.php?cat=foreign-tv-series', category: 'series', genre: 'دراما أجنبية' },
  { path: '/category.php?cat=asian-dramas', category: 'series', genre: 'دراما آسيوية' },
  { path: '/category.php?cat=arabic-tv-series', category: 'series', genre: 'دراما عربية' },
  { path: '/category.php?cat=indian-movies', category: 'movie', genre: 'أفلام هندية' },
  { path: '/category.php?cat=foreign-films', category: 'movie', genre: 'أفلام أجنبية' },
  { path: '/category.php?cat=arabic-movies', category: 'movie', genre: 'أفلام عربية' },
  { path: '/main', category: 'series', genre: 'دراما عربية' },
  { path: '/episodes.php', category: 'series', genre: 'دراما عربية' },
  { path: '/all-series.php', category: 'series', genre: 'دراما عربية' },
  { path: '/movies.php', category: 'movie', genre: 'أفلام' },
];

export async function fetchLarozaaStyleEpisodes(
  sourceId: SourceId,
  parsedUrl: URL,
  activeHost: string,
  helpers: AdapterFetchHelpers
): Promise<ResolvedEpisodesResult | null> {
  const origin = `https://${activeHost}/`;
  let html = await helpers.fetchFeedHtml(parsedUrl.toString(), activeHost, origin);
  if (!html) {
    const vid = parsedUrl.searchParams.get('vid');
    if (vid && /^[a-zA-Z0-9_-]{3,40}$/.test(vid)) {
      html = await helpers.fetchFeedHtml(
        `${origin}play.php?vid=${encodeURIComponent(vid)}`,
        activeHost,
        parsedUrl.toString()
      );
    }
  }
  if (!html) return null;

  const titleMatch = html.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
  const h1Match =
    html
      .match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
      ?.replace(/<[^>]+>/g, ' ')
      .trim() || '';
  const currentTitle = (h1Match || titleMatch).replace(/\s+/g, ' ').trim();

  const parsedSeries = parseLarozaaSeriesEpisodes(
    html,
    parsedUrl.toString(),
    currentTitle,
    parsedUrl.toString()
  );

  return {
    source: sourceId,
    seriesTitle: currentTitle ? extractSeriesTitleFromEpisode(currentTitle) : undefined,
    posterUrl: parsedSeries.posterUrl,
    episodes: parsedSeries.episodes,
  };
}

export async function resolveLarozaaStylePlayer(
  parsedUrl: URL,
  activeHost: string,
  helpers: AdapterFetchHelpers
): Promise<ResolvedPlayerResult> {
  const vid = parsedUrl.searchParams.get('vid');
  if (!vid || !/^[a-zA-Z0-9_-]{3,40}$/.test(vid)) {
    return { ok: false, servers: [], message: 'الفيديو غير متاح.' };
  }

  const origin = `https://${activeHost}/`;
  const playUrl = `${origin}play.php?vid=${encodeURIComponent(vid)}`;
  const playHtml = await helpers.fetchFeedHtml(playUrl, activeHost, parsedUrl.toString());
  if (!playHtml) {
    return { ok: false, servers: [], message: 'تعذّر تشغيل الفيديو حالياً.' };
  }

  const candidates = parseLarozaaPlayServers(playHtml);
  const nativeServers = await helpers.extractNativeStreams(candidates, origin);
  const finalServers = nativeServers.length > 0 ? nativeServers : candidates;

  return {
    ok: finalServers.length > 0,
    servers: finalServers,
    message: finalServers.length > 0 ? 'جاهز للتشغيل.' : 'الفيديو غير متاح حالياً.',
  };
}

export const lazoraAdapter: SourceAdapter = {
  id: 'lazora',
  label: 'مكتبة الترفيه الشاملة',
  defaultHost: 'lazora1.beauty',
  envMirrorKey: 'SOURCE_MIRROR_LAZORA',
  expectedSignature: {
    cardMarkers: ['thumbnail'],
    anchorPatterns: ['watch.php', 'video.php'],
    minHealthyItems: 10,
    minPosterRatio: 0.65,
  },
  getFeeds: (host) => buildFeedUrls(host, LAZORA_FEEDS),
  parseCatalogFeed: (html, feedUrl, category, genre) => {
    const exact = parseLarozaaHtml(html, feedUrl, category, genre, 'lazora');
    if (exact.length > 0) {
      return { items: exact, usedFallbackParser: false };
    }
    const fallback = parseExternalHtmlCatalog(html, feedUrl, 'lazora');
    return { items: fallback, usedFallbackParser: fallback.length > 0 };
  },
  fetchEpisodes: (parsedUrl, activeHost, helpers) =>
    fetchLarozaaStyleEpisodes('lazora', parsedUrl, activeHost, helpers),
  resolvePlayer: (parsedUrl, activeHost, helpers) =>
    resolveLarozaaStylePlayer(parsedUrl, activeHost, helpers),
};
