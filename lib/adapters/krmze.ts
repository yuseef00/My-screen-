import {
  extractKrmzePlayerEmbeds,
  extractSeriesTitleFromEpisode,
  extractSeriesUrlFromKrmzeVideoHtml,
  parseExternalHtmlCatalog,
  parseKrmzeHtml,
  parseKrmzeSeriesEpisodes,
  toArabicDigits,
} from '../../src/utils/catalogLogic.js';
import type { PlaybackServer } from '../../src/types/media';
import { buildFeedUrls, type FeedEntry, type SourceAdapter } from './types.js';

const KRMZE_FEEDS: FeedEntry[] = [
  { path: '/', category: 'series', genre: 'دراما تركية' },
  { path: '/episodes.php', category: 'series', genre: 'دراما تركية' },
  { path: '/episodes.php?page=2', category: 'series', genre: 'دراما تركية' },
  { path: '/episodes.php?page=3', category: 'series', genre: 'دراما تركية' },
  { path: '/series.php', category: 'series', genre: 'دراما تركية' },
  { path: '/movies.php', category: 'movie', genre: 'أفلام تركية' },
];

export const krmzeAdapter: SourceAdapter = {
  id: 'krmze',
  label: 'مكتبة الدراما التركية',
  defaultHost: 'krmze.org',
  envMirrorKey: 'SOURCE_MIRROR_KRMZE',
  expectedSignature: {
    cardMarkers: ['kz-card'],
    anchorPatterns: ['video.php', 'series.php'],
    minHealthyItems: 8,
    minPosterRatio: 0.65,
  },
  getFeeds: (host) => buildFeedUrls(host, KRMZE_FEEDS),
  parseCatalogFeed: (html, feedUrl, category, genre) => {
    const exact = parseKrmzeHtml(html, feedUrl, category, genre);
    if (exact.length > 0) {
      return { items: exact, usedFallbackParser: false };
    }
    const fallback = parseExternalHtmlCatalog(html, feedUrl, 'krmze');
    return { items: fallback, usedFallbackParser: fallback.length > 0 };
  },
  fetchEpisodes: async (parsedUrl, activeHost, helpers) => {
    const origin = `https://${activeHost}/`;
    let seriesUrl: string | null =
      parsedUrl.pathname === '/series.php' && parsedUrl.searchParams.get('s')
        ? parsedUrl.toString()
        : null;
    let fallbackPoster: string | undefined;

    if (!seriesUrl) {
      const epHtml = await helpers.fetchFeedHtml(parsedUrl.toString(), activeHost, origin);
      if (epHtml) {
        const ogImg = epHtml.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1];
        if (ogImg) fallbackPoster = ogImg;
        const foundSeries = extractSeriesUrlFromKrmzeVideoHtml(epHtml, parsedUrl.toString());
        if (foundSeries) {
          const candidate = helpers.isAllowedUrlForHost(foundSeries, activeHost);
          if (candidate) seriesUrl = candidate.toString();
        }
      }
    }

    if (!seriesUrl) return null;
    const serHtml = await helpers.fetchFeedHtml(seriesUrl, activeHost, origin);
    if (!serHtml) return null;

    const parsedSeries = parseKrmzeSeriesEpisodes(serHtml, seriesUrl, fallbackPoster);
    return {
      source: 'krmze',
      seriesTitle: parsedSeries.seriesTitle
        ? extractSeriesTitleFromEpisode(parsedSeries.seriesTitle)
        : undefined,
      posterUrl: parsedSeries.posterUrl,
      episodes: parsedSeries.episodes,
    };
  },
  resolvePlayer: async (parsedUrl, activeHost, helpers) => {
    const origin = `https://${activeHost}/`;
    let targetEpisodeUrl = parsedUrl.toString();
    let html = await helpers.fetchFeedHtml(targetEpisodeUrl, activeHost, origin);
    if (!html) {
      return { ok: false, servers: [], message: 'تعذّر بدء العرض حالياً.' };
    }

    if (parsedUrl.pathname === '/series.php') {
      const parsedSeries = parseKrmzeSeriesEpisodes(html, targetEpisodeUrl);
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

    const pageEmbeds = extractKrmzePlayerEmbeds(html, targetEpisodeUrl);
    const rawEmbedUrls: string[] = [];
    let upstreamReferer = origin;

    if (pageEmbeds.iframeUrls.length > 0) {
      const primaryWrapper = pageEmbeds.iframeUrls[0];
      const wrapperHtml = await helpers.fetchEmbedPage(primaryWrapper, origin, 5500);
      if (wrapperHtml) {
        const parsedWrapper = extractKrmzePlayerEmbeds(wrapperHtml, primaryWrapper);
        if (parsedWrapper.iframeUrls.length > 0 || parsedWrapper.serverTabUrls.length > 0) {
          try {
            upstreamReferer = `${new URL(primaryWrapper).origin}/`;
          } catch {
            upstreamReferer = origin;
          }
          rawEmbedUrls.push(...parsedWrapper.iframeUrls);
          const extraTabs = parsedWrapper.serverTabUrls
            .filter((tabUrl) => !/[?&]serv=1\b/i.test(tabUrl))
            .slice(0, 4);
          const tabHtmls = await Promise.all(
            extraTabs.map((tabUrl) => helpers.fetchEmbedPage(tabUrl, origin, 4500))
          );
          for (let i = 0; i < tabHtmls.length; i++) {
            const tabHtml = tabHtmls[i];
            if (!tabHtml) continue;
            const tabExtracted = extractKrmzePlayerEmbeds(tabHtml, extraTabs[i]);
            rawEmbedUrls.push(...tabExtracted.iframeUrls);
          }
        } else {
          rawEmbedUrls.push(...pageEmbeds.iframeUrls);
        }
      } else {
        rawEmbedUrls.push(...pageEmbeds.iframeUrls);
      }
    }

    const uniqueEmbeds: string[] = [];
    const seenEmbeds = new Set<string>();
    for (const u of rawEmbedUrls) {
      if (seenEmbeds.has(u)) continue;
      seenEmbeds.add(u);
      uniqueEmbeds.push(u);
    }

    const candidates: PlaybackServer[] = uniqueEmbeds.slice(0, 8).map((embedUrl, idx) => ({
      id: `srv-${idx + 1}`,
      label: `سيرفر ${toArabicDigits(idx + 1)}`,
      embedUrl,
      type: 'iframe',
    }));

    const nativeServers = await helpers.extractNativeStreams(candidates, upstreamReferer);
    const finalServers = nativeServers.length > 0 ? nativeServers : candidates;

    return {
      ok: finalServers.length > 0,
      servers: finalServers,
      message: finalServers.length > 0 ? 'جاهز للتشغيل.' : 'الفيديو غير متاح حالياً.',
    };
  },
};
