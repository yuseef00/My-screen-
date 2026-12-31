import { MOCK_CATALOG } from '../data/mockCatalog';
import { resolveApiUrl } from '../utils/apiConfig';
import { deduplicateCatalogSeries } from '../utils/catalogLogic';
import type {
  DataSourceMode,
  MediaItem,
  PlayerResolveResponse,
  SeriesEpisodesResponse,
  SourceFetchResult,
  SourceId,
} from '../types/media';

export const SOURCE_META: Record<SourceId, { label: string; shortNote: string }> = {
  krmzi: {
    label: 'مكتبة الدراما',
    shortNote: 'مسلسلات درامية كاملة الحلقات',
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
    if (!response.ok) return [];
    const data = (await response.json()) as { ok?: boolean; channels?: MediaItem[] };
    return data.ok && Array.isArray(data.channels) ? data.channels : [];
  } catch {
    return [];
  }
}

export async function loadCatalog(
  _mode: DataSourceMode,
  activeSources: Record<SourceId, boolean>
): Promise<{
  items: MediaItem[];
  sourceResults: SourceFetchResult[];
}> {
  const enabledSources = (['krmzi', 'larozaa'] as SourceId[]).filter((s) => activeSources[s]);
  const targetSources: SourceId[] =
    enabledSources.length > 0 ? enabledSources : ['krmzi', 'larozaa'];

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
  externalUrl: string
): Promise<SeriesEpisodesResponse> {
  try {
    const response = await fetch(
      resolveApiUrl(`/api/series/episodes?url=${encodeURIComponent(externalUrl)}`),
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
    if (!response.ok) {
      return { ok: false, servers: [], message: 'تعذّر تشغيل القناة حالياً.' };
    }
    const data = (await response.json()) as Partial<PlayerResolveResponse>;
    return {
      ok: Boolean(data.ok && Array.isArray(data.servers) && data.servers.length > 0),
      servers: Array.isArray(data.servers) ? data.servers : [],
      message: data.message,
    };
  } catch {
    return { ok: false, servers: [], message: 'تعذّر تشغيل القناة حالياً.' };
  }
}
