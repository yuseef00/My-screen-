import {
  decodeKrmziPostServers,
  extractSeriesTitleFromEpisode,
  mergeEpisodesAcrossSources,
  parseExternalHtmlCatalog,
  parseKrmziHtml,
  parseKrmziSeriesEpisodes,
} from '../../src/utils/catalogLogic.js';
import type { PlaybackServer } from '../../src/types/media';
import { buildFeedUrls, type FeedEntry, type SourceAdapter } from './types.js';

const KRMZI_FEEDS: FeedEntry[] = [
  { path: '/', category: 'series', genre: 'دراما تركية' },
  { path: '/series-list/', category: 'series', genre: 'دراما تركية' },
  { path: '/series-list/page/2/', category: 'series', genre: 'دراما تركية' },
  { path: '/series-list/page/3/', category: 'series', genre: 'دراما تركية' },
  { path: '/series-list/page/4/', category: 'series', genre: 'دراما تركية' },
  { path: '/series-list/page/5/', category: 'series', genre: 'دراما تركية' },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const krmziAdapter: SourceAdapter = {
  id: 'krmzi',
  label: 'مكتبة الدراما',
  defaultHost: 'krmzi.org',
  envMirrorKey: 'SOURCE_MIRROR_KRMZI',
  expectedSignature: {
    cardMarkers: ['block-post'],
    anchorPatterns: ['/series/', '/episode/'],
    minHealthyItems: 8,
    minPosterRatio: 0.65,
  },
  getFeeds: (host) => buildFeedUrls(host, KRMZI_FEEDS),
  parseCatalogFeed: (html, feedUrl, category, genre) => {
    const exact = parseKrmziHtml(html, feedUrl, category, genre);
    if (exact.length > 0) {
      return { items: exact, usedFallbackParser: false };
    }
    const fallback = parseExternalHtmlCatalog(html, feedUrl, 'krmzi');
    return { items: fallback, usedFallbackParser: fallback.length > 0 };
  },
  fetchEpisodes: async (parsedUrl, activeHost, helpers) => {
    const origin = `https://${activeHost}/`;
    const escapedHost = escapeRegExp(activeHost);
    let seriesUrl: string | null = parsedUrl.pathname.includes('/series/')
      ? parsedUrl.toString()
      : null;
    let fallbackPoster: string | undefined;

    if (!seriesUrl) {
      const epHtml = await helpers.fetchFeedHtml(parsedUrl.toString(), activeHost, origin);
      if (epHtml) {
        const ogImg = epHtml.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1];
        if (ogImg) fallbackPoster = ogImg;
        const serRe = new RegExp(`href=["'](https?://${escapedHost}/series/[^"']+)["']`, 'i');
        const serMatch = epHtml.match(serRe);
        if (serMatch?.[1]) {
          const candidate = helpers.isAllowedUrlForHost(serMatch[1], activeHost);
          if (candidate) seriesUrl = candidate.toString();
        }
      }
    }

    if (!seriesUrl) return null;
    const serHtml = await helpers.fetchFeedHtml(seriesUrl, activeHost, origin);
    if (!serHtml) return null;

    const firstParsed = parseKrmziSeriesEpisodes(serHtml, seriesUrl, fallbackPoster);
    const extraPages = new Set<string>();
    const pageRe = new RegExp(
      `href=["'](https?://${escapedHost}/series/[^"']+/page/([2-9])/?)["']`,
      'gi'
    );
    let pm: RegExpExecArray | null;
    while ((pm = pageRe.exec(serHtml)) !== null && extraPages.size < 4) {
      const safePage = helpers.isAllowedUrlForHost(pm[1], activeHost);
      if (safePage && safePage.toString() !== seriesUrl) {
        extraPages.add(safePage.toString());
      }
    }

    let allEpisodes = firstParsed.episodes;
    if (extraPages.size > 0) {
      const pageList = Array.from(extraPages);
      const extraHtmls = await Promise.all(
        pageList.map((pageUrl) => helpers.fetchFeedHtml(pageUrl, activeHost, seriesUrl || origin))
      );
      const extraLists = extraHtmls
        .map((h, i) => (h ? parseKrmziSeriesEpisodes(h, pageList[i], fallbackPoster).episodes : []))
        .filter((eps) => eps.length > 0);
      if (extraLists.length > 0) {
        allEpisodes = mergeEpisodesAcrossSources([
          { source: 'krmzi', episodes: firstParsed.episodes },
          ...extraLists.map((episodes) => ({ source: 'krmzi' as const, episodes })),
        ]);
      }
    }

    return {
      source: 'krmzi',
      seriesTitle: firstParsed.seriesTitle
        ? extractSeriesTitleFromEpisode(firstParsed.seriesTitle)
        : undefined,
      posterUrl: firstParsed.posterUrl,
      episodes: allEpisodes,
    };
  },
  resolvePlayer: async (parsedUrl, activeHost, helpers) => {
    const origin = `https://${activeHost}/`;
    let targetEpisodeUrl = parsedUrl.toString();
    let html = await helpers.fetchFeedHtml(targetEpisodeUrl, activeHost, origin);
    if (!html) {
      return { ok: false, servers: [], message: 'تعذّر بدء العرض حالياً.' };
    }

    if (parsedUrl.pathname.includes('/series/')) {
      const parsedSeries = parseKrmziSeriesEpisodes(html, targetEpisodeUrl);
      const firstEpUrl = parsedSeries.episodes[0]?.externalUrl;
      if (firstEpUrl) {
        const safeEp = helpers.isAllowedUrlForHost(firstEpUrl, activeHost);
        if (safeEp) {
          targetEpisodeUrl = safeEp.toString();
          html =
            (await helpers.fetchFeedHtml(targetEpisodeUrl, activeHost, parsedUrl.toString())) ||
            html;
        }
      }
    }

    let candidates: PlaybackServer[] = [];
    const postMatch = html.match(/post=([A-Za-z0-9+/=_%-]+)/);
    if (postMatch?.[1]) {
      candidates = decodeKrmziPostServers(postMatch[1]);
    }

    const nativeServers = await helpers.extractNativeStreams(candidates, 'https://qesen.net/');
    const finalServers = nativeServers.length > 0 ? nativeServers : candidates;

    return {
      ok: finalServers.length > 0,
      servers: finalServers,
      message: finalServers.length > 0 ? 'جاهز للتشغيل.' : 'الفيديو غير متاح حالياً.',
    };
  },
};
