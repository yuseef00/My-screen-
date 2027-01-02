import { MOCK_CATALOG } from '../data/mockCatalog';
import {
  fetchEnabledCustomSources,
  fetchEnabledSourceMirrors,
  fetchImportedSeriesCatalog,
  normalizeClientMirrorHost,
  type CustomSourceDomainRecord,
  type CustomSourceTemplateType,
} from './adminService';
import { resolveApiUrl } from '../utils/apiConfig';
import {
  deduplicateCatalogSeries,
  makeSeriesLookupKey,
  mergeSeriesSeasons,
  toArabicDigits,
} from '../utils/catalogLogic';
import {
  buildLiveChannelsCatalog,
  type IptvChannelRaw,
  type IptvLogoRaw,
  type IptvStreamRaw,
  type ResolvedLiveStreamCandidate,
} from '../utils/liveChannelsLogic';
import type {
  DataSourceMode,
  MediaItem,
  PlayerResolveResponse,
  Season,
  SeriesEpisodesResponse,
  SourceFetchResult,
  SourceId,
} from '../types/media';

const DIRECT_IPTV_API = {
  channels: 'https://iptv-org.github.io/api/channels.json',
  streams: 'https://iptv-org.github.io/api/streams.json',
  logos: 'https://iptv-org.github.io/api/logos.json',
};

let directLiveStreamsCache = new Map<string, ResolvedLiveStreamCandidate[]>();
let directLiveChannelsCache: MediaItem[] = [];

async function fetchDirectLiveDataset(): Promise<MediaItem[]> {
  if (directLiveChannelsCache.length > 0) return directLiveChannelsCache;
  try {
    const [channelsRes, streamsRes, logosRes] = await Promise.all([
      fetch(DIRECT_IPTV_API.channels, { headers: { Accept: 'application/json' } }),
      fetch(DIRECT_IPTV_API.streams, { headers: { Accept: 'application/json' } }),
      fetch(DIRECT_IPTV_API.logos, { headers: { Accept: 'application/json' } }),
    ]);
    if (!channelsRes.ok || !streamsRes.ok) return [];
    const [channelsRaw, streamsRaw, logosRaw] = await Promise.all([
      channelsRes.json() as Promise<IptvChannelRaw[]>,
      streamsRes.json() as Promise<IptvStreamRaw[]>,
      logosRes.ok ? (logosRes.json() as Promise<IptvLogoRaw[]>) : Promise.resolve([]),
    ]);
    if (!Array.isArray(channelsRaw) || !Array.isArray(streamsRaw)) return [];
    const built = buildLiveChannelsCatalog(
      channelsRaw,
      streamsRaw,
      Array.isArray(logosRaw) ? logosRaw : [],
      360
    );
    if (built.items.length > 0) {
      directLiveChannelsCache = built.items;
      directLiveStreamsCache = built.streamsByChannel;
    }
    return built.items;
  } catch {
    return [];
  }
}

export const SOURCE_META: Record<SourceId, { label: string; shortNote: string }> = {
  krmze: {
    label: 'مكتبة الدراما التركية',
    shortNote: 'أحدث المسلسلات والحلقات التركية المترجمة والمدبلجة',
  },
  krmzi: {
    label: 'مكتبة الدراما',
    shortNote: 'مسلسلات درامية كاملة الحلقات',
  },
  lazora: {
    label: 'مكتبة الترفيه الشاملة',
    shortNote: 'مسلسلات وأفلام عربية وتركية وأجنبية وآسيوية وهندية',
  },
  larozaa: {
    label: 'المكتبة العامة',
    shortNote: 'مسلسلات عربية ورمضانية وأفلام متنوعة',
  },
};

export async function fetchFromSource(
  source: SourceId,
  mirrorHost?: string
): Promise<SourceFetchResult> {
  const meta = SOURCE_META[source];
  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (!isOnline) {
    return {
      source,
      sourceLabel: meta.label,
      endpointUrl: '',
      ok: false,
      usedFallback: true,
      itemCount: 0,
      message: 'لا يوجد اتصال بالإنترنت حالياً.',
      fetchedAt: Date.now(),
      items: [],
    };
  }

  // Adaptive speed timeout based on network connection effectiveType / downlink
  const conn = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number } }).connection;
  const isSlowNet = conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g' || (conn?.downlink && conn.downlink < 1.2);
  const timeoutMs = isSlowNet ? 15000 : 8000;

  const validatedMirror = mirrorHost ? normalizeClientMirrorHost(mirrorHost) : '';
  const queryParams = new URLSearchParams({ source });
  if (validatedMirror) {
    queryParams.set('mirror', validatedMirror);
  }

  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), timeoutMs * attempt);
      const response = await fetch(
        resolveApiUrl(`/api/sources/fetch?${queryParams.toString()}`),
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        }
      );
      window.clearTimeout(timer);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as Partial<SourceFetchResult>;
      const fetchedItems = Array.isArray(data.items) ? data.items : [];

      if (data.ok && fetchedItems.length > 0) {
        return {
          source,
          sourceLabel: meta.label,
          endpointUrl: '',
          ok: true,
          usedFallback: false,
          itemCount: fetchedItems.length,
          message: data.message || `تم التحديث بنجاح.`,
          fetchedAt: Date.now(),
          items: fetchedItems,
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < 3) {
        await new Promise((r) => window.setTimeout(r, 600 * attempt));
      }
    }
  }

  return {
    source,
    sourceLabel: meta.label,
    endpointUrl: '',
    ok: false,
    usedFallback: true,
    itemCount: 0,
    message: lastError?.name === 'AbortError' ? 'انتهت مهلة الاتصال ببطء الشبكة.' : 'تعذّر الاتصال بالسيرفر حالياً.',
    fetchedAt: Date.now(),
    items: [],
  };
}

export async function fetchLiveChannels(): Promise<MediaItem[]> {
  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (!isOnline) return [];
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 9000);
    const response = await fetch(resolveApiUrl('/api/live/channels'), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (response.ok) {
      const data = (await response.json()) as { ok?: boolean; channels?: MediaItem[] };
      if (data.ok && Array.isArray(data.channels) && data.channels.length > 0) {
        return data.channels;
      }
    }
  } catch {
    // Fallback to direct public Live TV JSON dataset below
  }
  return fetchDirectLiveDataset();
}

export async function probeCustomSourceHost(
  host: string,
  templateType: CustomSourceTemplateType = 'auto',
  persist = false
): Promise<{
  ok: boolean;
  host: string;
  detectedTemplate: CustomSourceTemplateType;
  itemCount: number;
  items: MediaItem[];
  message: string;
}> {
  const validHost = normalizeClientMirrorHost(host);
  if (!validHost) {
    return {
      ok: false,
      host: '',
      detectedTemplate: templateType,
      itemCount: 0,
      items: [],
      message: 'صيغة النطاق غير صالحة.',
    };
  }
  try {
    const params = new URLSearchParams({ host: validHost, template: templateType });
    if (persist) params.set('persist', '1');
    const res = await fetch(resolveApiUrl(`/api/sources/custom-fetch?${params.toString()}`), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return {
        ok: false,
        host: validHost,
        detectedTemplate: templateType,
        itemCount: 0,
        items: [],
        message: 'تعذّر فحص هذا النطاق حالياً.',
      };
    }
    const data = (await res.json()) as Partial<{
      ok: boolean;
      host: string;
      detectedTemplate: CustomSourceTemplateType;
      itemCount: number;
      items: MediaItem[];
      message: string;
    }>;
    const items = Array.isArray(data.items) ? data.items : [];
    return {
      ok: Boolean(data.ok && items.length > 0),
      host: data.host || validHost,
      detectedTemplate: data.detectedTemplate || templateType,
      itemCount: items.length,
      items,
      message: data.message || (items.length > 0 ? 'تم السحب بنجاح.' : 'لم يُعثر على أعمال.'),
    };
  } catch {
    return {
      ok: false,
      host: validHost,
      detectedTemplate: templateType,
      itemCount: 0,
      items: [],
      message: 'تعذّر الاتصال بالنطاق حالياً.',
    };
  }
}

export interface FullScrapedSeriesClient {
  key: string;
  title: string;
  category: 'series' | 'movie';
  genre: string;
  year: number;
  posterUrl?: string;
  description: string;
  source: SourceId;
  matchedSources: SourceId[];
  externalUrl?: string;
  isExternalDiscovery?: boolean;
  externalDomain?: string;
  seasonsCount: number;
  episodesCount: number;
  latestEpisodeNumber: number;
  seasons: Season[];
}

export function scrapedResultToMediaItem(scraped: FullScrapedSeriesClient): MediaItem {
  const safeIdBase = scraped.key.replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '-').slice(0, 64);
  return {
    id: `ext-search-${safeIdBase || Date.now()}`,
    title: scraped.title,
    category: scraped.category === 'movie' ? 'movie' : 'series',
    genre: scraped.genre || (scraped.category === 'movie' ? 'أفلام' : 'دراما عربية'),
    year: scraped.year || new Date().getFullYear(),
    rating: 8.6,
    viewsScore: 92,
    quality: 'فائقة الدقة',
    durationLabel: scraped.category === 'movie' ? '١ س ٤٥ د' : '٤٢ د',
    durationSec: scraped.category === 'movie' ? 6300 : 2520,
    description: scraped.description,
    posterUrl: scraped.posterUrl,
    backdropUrl: scraped.posterUrl,
    posterTheme: {
      from: '#0B1B2B',
      via: '#16324A',
      to: '#081018',
      accent: '#06B6D4',
      motif: scraped.category === 'movie' ? 'cinema' : 'city',
    },
    isTrending: false,
    isFeatured: false,
    latestEpisodeNumber: scraped.latestEpisodeNumber,
    hasNewEpisode: scraped.category === 'series',
    source: scraped.source,
    externalUrl: scraped.externalUrl,
    seasons: scraped.seasons,
    cast: [],
  };
}

export async function searchFullSeriesFromSources(
  query: string,
  forceExternalWeb = false
): Promise<{
  ok: boolean;
  query: string;
  results: FullScrapedSeriesClient[];
  searchedSources: string[];
  message: string;
}> {
  const clean = query.trim();
  if (clean.length < 2) {
    return {
      ok: false,
      query: clean,
      results: [],
      searchedSources: [],
      message: 'يرجى كتابة اسم مسلسل أو فيلم من حرفين على الأقل.',
    };
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 35000);
    const params = new URLSearchParams({ q: clean });
    if (forceExternalWeb) params.set('external', '1');
    const res = await fetch(
      resolveApiUrl(`/api/series/search-scrape?${params.toString()}`),
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      }
    );
    window.clearTimeout(timer);
    if (!res.ok) {
      return {
        ok: false,
        query: clean,
        results: [],
        searchedSources: [],
        message: 'تعذّر البحث في المصادر حالياً. حاول مجدداً.',
      };
    }
    const data = (await res.json()) as Partial<{
      ok: boolean;
      query: string;
      results: FullScrapedSeriesClient[];
      searchedSources: string[];
      message: string;
    }>;
    const results = Array.isArray(data.results) ? data.results : [];
    return {
      ok: Boolean(data.ok && results.length > 0),
      query: data.query || clean,
      results,
      searchedSources: Array.isArray(data.searchedSources) ? data.searchedSources : [],
      message: data.message || (results.length > 0 ? 'تم العثور على النتائج.' : 'لا توجد نتائج مطابقة.'),
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      query: clean,
      results: [],
      searchedSources: [],
      message: isAbort ? 'استغرق البحث وقتاً أطول من المتوقع. جرّب كتابة الاسم بشكل أدق.' : 'تعذّر الاتصال بخدمة البحث حالياً.',
    };
  }
}

export async function loadCatalog(
  _mode: DataSourceMode,
  activeSources: Record<SourceId, boolean>
): Promise<{
  items: MediaItem[];
  sourceResults: SourceFetchResult[];
}> {
  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  const allSourceIds: SourceId[] = ['krmze', 'krmzi', 'lazora', 'larozaa'];
  const [remoteMirrors, customSources, importedSeries] = isOnline
    ? await Promise.all([
        fetchEnabledSourceMirrors(),
        fetchEnabledCustomSources(),
        fetchImportedSeriesCatalog(),
      ])
    : [{}, [] as CustomSourceDomainRecord[], []];
  const enabledSources = allSourceIds.filter((s) => activeSources[s] !== false);
  const targetSources: SourceId[] = enabledSources.length > 0 ? enabledSources : allSourceIds;

  const [results, customResults, liveChannels] = await Promise.all([
    Promise.all(
      targetSources.map((source) =>
        fetchFromSource(source, remoteMirrors[source]?.mirrorHost)
      )
    ),
    Promise.all(
      customSources.slice(0, 8).map((cs) => probeCustomSourceHost(cs.host, cs.templateType, false))
    ),
    fetchLiveChannels(),
  ]);

  const vodItems = [
    ...results.filter((r) => !r.usedFallback).flatMap((r) => r.items),
    ...customResults.filter((r) => r.ok).flatMap((r) => r.items),
  ];
  const sportsItems = MOCK_CATALOG.filter((i) => i.category === 'sports');
  const effectiveLive =
    liveChannels.length > 0
      ? liveChannels
      : isOnline
        ? MOCK_CATALOG.filter((i) => i.category === 'live')
        : [];

  if (vodItems.length > 0 || importedSeries.length > 0 || liveChannels.length > 0) {
    const baseVod =
      vodItems.length > 0
        ? vodItems
        : isOnline
          ? MOCK_CATALOG.filter((i) => i.category === 'series' || i.category === 'movie')
          : [];
    const mergedVod = deduplicateCatalogSeries([...baseVod, ...sportsItems]);

    // Merge admin-imported multi-season series into matching catalog items or append them cleanly
    const byKey = new Map<string, number>();
    mergedVod.forEach((item, idx) => {
      if (item.category === 'series') {
        const k = makeSeriesLookupKey(item.title);
        if (k && !byKey.has(k)) byKey.set(k, idx);
      }
    });

    const addedImported: MediaItem[] = [];
    for (const imp of importedSeries) {
      const k = imp.normalizedKey || makeSeriesLookupKey(imp.title);
      const matchIdx = k ? byKey.get(k) : undefined;
      if (matchIdx !== undefined) {
        const existing = mergedVod[matchIdx];
        const combined = mergeSeriesSeasons(existing.seasons, imp.seasons);
        const latest = combined.seasons.reduce(
          (m, s) => Math.max(m, s.episodes.reduce((em, e) => Math.max(em, e.number), 0)),
          existing.latestEpisodeNumber ?? 0
        );
        mergedVod[matchIdx] = {
          ...existing,
          posterUrl: existing.posterUrl || imp.posterUrl,
          backdropUrl: existing.backdropUrl || imp.posterUrl,
          seasons: combined.seasons,
          latestEpisodeNumber: latest,
        };
      } else {
        addedImported.push(imp);
      }
    }

    return { items: [...addedImported, ...mergedVod, ...effectiveLive], sourceResults: results };
  }

  // If offline and no items fetched, return empty array so UI can show authentic offline state without fake placeholders
  if (!isOnline) {
    return { items: [], sourceResults: results };
  }

  return { items: MOCK_CATALOG, sourceResults: results };
}

export async function fetchSeriesEpisodes(
  externalUrl: string,
  alternateUrls?: string[],
  seriesTitle?: string
): Promise<SeriesEpisodesResponse> {
  try {
    const params = new URLSearchParams({ url: externalUrl });
    if (seriesTitle && seriesTitle.trim()) {
      params.set('title', seriesTitle.trim());
    }
    for (const alt of alternateUrls || []) {
      if (alt && alt !== externalUrl) {
        params.append('alt', alt);
      }
    }
    const response = await fetch(
      resolveApiUrl(`/api/series/episodes?${params.toString()}`),
      { method: 'GET', headers: { Accept: 'application/json' } }
    );
    if (!response.ok) {
      return { ok: false, episodes: [], message: 'لا تتوفر حلقات إضافية حالياً.' };
    }
    const data = (await response.json()) as Partial<SeriesEpisodesResponse>;
    return {
      ok: Boolean(data.ok && Array.isArray(data.episodes) && data.episodes.length > 0),
      seriesTitle: data.seriesTitle,
      description: data.description,
      posterUrl: data.posterUrl,
      episodes: Array.isArray(data.episodes) ? data.episodes : [],
      message: data.message,
    };
  } catch {
    return { ok: false, episodes: [], message: 'تعذّر عرض الحلقات حالياً.' };
  }
}

export async function resolvePlayerServers(
  episodeUrl: string
): Promise<PlayerResolveResponse> {
  try {
    const response = await fetch(
      resolveApiUrl(`/api/player/resolve?url=${encodeURIComponent(episodeUrl)}`),
      { method: 'GET', headers: { Accept: 'application/json' } }
    );
    if (!response.ok) {
      return { ok: false, servers: [], message: 'تعذّر بدء العرض حالياً.' };
    }
    const data = (await response.json()) as Partial<PlayerResolveResponse>;
    return {
      ok: Boolean(data.ok && Array.isArray(data.servers) && data.servers.length > 0),
      servers: Array.isArray(data.servers) ? data.servers : [],
      message: data.message,
    };
  } catch {
    return { ok: false, servers: [], message: 'تعذّر بدء العرض حالياً.' };
  }
}

export async function resolveLiveChannelServers(
  channelId: string
): Promise<PlayerResolveResponse> {
  try {
    const response = await fetch(
      resolveApiUrl(`/api/live/resolve?id=${encodeURIComponent(channelId)}`),
      { method: 'GET', headers: { Accept: 'application/json' } }
    );
    if (response.ok) {
      const data = (await response.json()) as Partial<PlayerResolveResponse>;
      if (data.ok && Array.isArray(data.servers) && data.servers.length > 0) {
        return {
          ok: true,
          servers: data.servers,
          message: data.message,
        };
      }
    }
  } catch {
    // Fallback to direct live stream URLs cached from iptv-org.github.io
  }

  if (directLiveStreamsCache.size === 0) {
    await fetchDirectLiveDataset();
  }
  const directCandidates = directLiveStreamsCache.get(channelId) || [];
  if (directCandidates.length > 0) {
    return {
      ok: true,
      servers: directCandidates.map((cand, idx) => ({
        id: `live-direct-${idx + 1}`,
        label: `سيرفر ${toArabicDigits(idx + 1)}`,
        embedUrl: cand.url,
        type: 'hls' as const,
      })),
      message: 'البث جاهز للتشغيل.',
    };
  }

  return { ok: false, servers: [], message: 'تعذّر تشغيل القناة حالياً.' };
}
