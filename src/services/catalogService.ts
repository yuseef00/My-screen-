import { MOCK_CATALOG } from '../data/mockCatalog';
import { resolveApiUrl } from '../utils/apiConfig';
import { deduplicateCatalogSeries, toArabicDigits } from '../utils/catalogLogic';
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

export async function fetchFromSource(source: SourceId): Promise<SourceFetchResult> {
  const meta = SOURCE_META[source];

  try {
    const response = await fetch(
      resolveApiUrl(`/api/sources/fetch?source=${encodeURIComponent(source)}`),
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      }
    );

    if (!response.ok) {
      return {
        source,
        sourceLabel: meta.label,
        endpointUrl: '',
        ok: false,
        usedFallback: true,
        itemCount: 0,
        message: 'تعذّر تحديث القائمة حالياً.',
        fetchedAt: Date.now(),
        items: [],
      };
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

    return {
      source,
      sourceLabel: meta.label,
      endpointUrl: '',
      ok: false,
      usedFallback: true,
      itemCount: 0,
      message: data.message || 'القائمة غير متاحة حالياً.',
      fetchedAt: Date.now(),
      items: [],
    };
  } catch {
    return {
      source,
      sourceLabel: meta.label,
      endpointUrl: '',
      ok: false,
      usedFallback: true,
      itemCount: 0,
      message: 'تعذّر الاتصال مؤقتاً.',
      fetchedAt: Date.now(),
      items: [],
    };
  }
}

export async function fetchLiveChannels(): Promise<MediaItem[]> {
  try {
    const response = await fetch(resolveApiUrl('/api/live/channels'), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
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

export async function loadCatalog(
  _mode: DataSourceMode,
  activeSources: Record<SourceId, boolean>
): Promise<{
  items: MediaItem[];
  sourceResults: SourceFetchResult[];
}> {
  const allSourceIds: SourceId[] = ['krmze', 'krmzi', 'lazora', 'larozaa'];
  const enabledSources = allSourceIds.filter((s) => activeSources[s] !== false);
  const targetSources: SourceId[] = enabledSources.length > 0 ? enabledSources : allSourceIds;

  const [results, liveChannels] = await Promise.all([
    Promise.all(targetSources.map((source) => fetchFromSource(source))),
    fetchLiveChannels(),
  ]);

  const vodItems = results.filter((r) => !r.usedFallback).flatMap((r) => r.items);
  const sportsItems = MOCK_CATALOG.filter((i) => i.category === 'sports');
  const effectiveLive =
    liveChannels.length > 0
      ? liveChannels
      : MOCK_CATALOG.filter((i) => i.category === 'live');

  if (vodItems.length > 0 || liveChannels.length > 0) {
    const baseVod =
      vodItems.length > 0
        ? vodItems
        : MOCK_CATALOG.filter((i) => i.category === 'series' || i.category === 'movie');
    const mergedVod = deduplicateCatalogSeries([...baseVod, ...sportsItems]);
    return { items: [...mergedVod, ...effectiveLive], sourceResults: results };
  }

  return { items: MOCK_CATALOG, sourceResults: results };
}

export async function fetchSeriesEpisodes(
  externalUrl: string,
  alternateUrls?: string[]
): Promise<SeriesEpisodesResponse> {
  try {
    const params = new URLSearchParams({ url: externalUrl });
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
