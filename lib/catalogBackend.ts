import crypto from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import {
  decodeKrmziPostServers,
  deduplicateCatalogSeries,
  extractDirectStreamUrl,
  extractKrmzePlayerEmbeds,
  extractSeriesTitleFromEpisode,
  extractSeriesUrlFromKrmzeVideoHtml,
  mergeEpisodesAcrossSources,
  parseKrmzeHtml,
  parseKrmzeSeriesEpisodes,
  parseKrmziHtml,
  parseKrmziSeriesEpisodes,
  parseLarozaaHtml,
  parseLarozaaPlayServers,
  parseLarozaaSeriesEpisodes,
  toArabicDigits,
} from '../src/utils/catalogLogic.js';
import {
  buildLiveChannelsCatalog,
  type IptvChannelRaw,
  type IptvLogoRaw,
  type IptvStreamRaw,
  type ResolvedLiveStreamCandidate,
} from '../src/utils/liveChannelsLogic.js';
import type { Episode, MediaItem, PlaybackServer, SourceId } from '../src/types/media';

export { toArabicDigits };

const ALLOWED_HOSTS = new Set(['krmze.org', 'krmzi.org', 'lazora1.beauty', 'larozaa-tv.website']);
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface FeedEntry {
  url: string;
  category: 'series' | 'movie';
  genre: string;
}

interface SourceFeedConfig {
  label: string;
  host: string;
  feeds: FeedEntry[];
}

export const ALLOWED_SOURCES: Record<SourceId, SourceFeedConfig> = {
  krmze: {
    label: 'مكتبة الدراما التركية',
    host: 'krmze.org',
    feeds: [
      { url: 'https://krmze.org/', category: 'series', genre: 'دراما تركية' },
      { url: 'https://krmze.org/episodes.php', category: 'series', genre: 'دراما تركية' },
      { url: 'https://krmze.org/episodes.php?page=2', category: 'series', genre: 'دراما تركية' },
      { url: 'https://krmze.org/episodes.php?page=3', category: 'series', genre: 'دراما تركية' },
      { url: 'https://krmze.org/series.php', category: 'series', genre: 'دراما تركية' },
      { url: 'https://krmze.org/movies.php', category: 'movie', genre: 'أفلام تركية' },
    ],
  },
  krmzi: {
    label: 'مكتبة الدراما',
    host: 'krmzi.org',
    feeds: [
      { url: 'https://krmzi.org/', category: 'series', genre: 'دراما تركية' },
      { url: 'https://krmzi.org/series-list/', category: 'series', genre: 'دراما تركية' },
      { url: 'https://krmzi.org/series-list/page/2/', category: 'series', genre: 'دراما تركية' },
      { url: 'https://krmzi.org/series-list/page/3/', category: 'series', genre: 'دراما تركية' },
      { url: 'https://krmzi.org/series-list/page/4/', category: 'series', genre: 'دراما تركية' },
      { url: 'https://krmzi.org/series-list/page/5/', category: 'series', genre: 'دراما تركية' },
    ],
  },
  lazora: {
    label: 'مكتبة الترفيه الشاملة',
    host: 'lazora1.beauty',
    feeds: [
      { url: 'https://lazora1.beauty/category.php?cat=turkish-series', category: 'series', genre: 'دراما تركية' },
      { url: 'https://lazora1.beauty/category.php?cat=foreign-tv-series', category: 'series', genre: 'دراما أجنبية' },
      { url: 'https://lazora1.beauty/category.php?cat=asian-dramas', category: 'series', genre: 'دراما آسيوية' },
      { url: 'https://lazora1.beauty/category.php?cat=arabic-tv-series', category: 'series', genre: 'دراما عربية' },
      { url: 'https://lazora1.beauty/category.php?cat=indian-movies', category: 'movie', genre: 'أفلام هندية' },
      { url: 'https://lazora1.beauty/category.php?cat=foreign-films', category: 'movie', genre: 'أفلام أجنبية' },
      { url: 'https://lazora1.beauty/category.php?cat=arabic-movies', category: 'movie', genre: 'أفلام عربية' },
      { url: 'https://lazora1.beauty/main', category: 'series', genre: 'دراما عربية' },
      { url: 'https://lazora1.beauty/episodes.php', category: 'series', genre: 'دراما عربية' },
      { url: 'https://lazora1.beauty/all-series.php', category: 'series', genre: 'دراما عربية' },
      { url: 'https://lazora1.beauty/movies.php', category: 'movie', genre: 'أفلام' },
    ],
  },
  larozaa: {
    label: 'مكتبة المسلسلات والأفلام',
    host: 'larozaa-tv.website',
    feeds: [
      {
        url: 'https://larozaa-tv.website/category.php?cat=11indian-series',
        category: 'series',
        genre: 'دراما هندية',
      },
      {
        url: 'https://larozaa-tv.website/category.php?cat=turkish-3isk-seriess48',
        category: 'series',
        genre: 'دراما تركية',
      },
      {
        url: 'https://larozaa-tv.website/category.php?cat=turkish-3isk-seriess48&page=2',
        category: 'series',
        genre: 'دراما تركية',
      },
      {
        url: 'https://larozaa-tv.website/category.php?cat=english-series10',
        category: 'series',
        genre: 'دراما أجنبية',
      },
      {
        url: 'https://larozaa-tv.website/category.php?cat=6-asya',
        category: 'series',
        genre: 'دراما آسيوية',
      },
      {
        url: 'https://larozaa-tv.website/category.php?cat=6-anime-series',
        category: 'series',
        genre: 'أنمي وكرتون',
      },
      {
        url: 'https://larozaa-tv.website/category.php?cat=ramadan-2026',
        category: 'series',
        genre: 'مسلسلات رمضان',
      },
      {
        url: 'https://larozaa-tv.website/category.php?cat=ramadan-2026&page=2',
        category: 'series',
        genre: 'مسلسلات رمضان',
      },
      {
        url: 'https://larozaa-tv.website/category.php?cat=arabic-series46',
        category: 'series',
        genre: 'دراما عربية',
      },
      {
        url: 'https://larozaa-tv.website/category.php?cat=arabic-series46&page=2',
        category: 'series',
        genre: 'دراما عربية',
      },
      { url: 'https://larozaa-tv.website/newvideos1.php', category: 'series', genre: 'دراما عربية' },
      {
        url: 'https://larozaa-tv.website/category.php?cat=arabic-movies35',
        category: 'movie',
        genre: 'أفلام عربية',
      },
      {
        url: 'https://larozaa-tv.website/category.php?cat=all_movies_13',
        category: 'movie',
        genre: 'أفلام',
      },
    ],
  },
};

const CATALOG_TTL_MS = 10 * 60 * 1000;
const EPISODES_TTL_MS = 5 * 60 * 1000;
const LIVE_CHANNELS_TTL_MS = 30 * 60 * 1000;
const STREAM_TOKEN_TTL_MS = 6 * 60 * 60 * 1000;

const IPTV_API_ENDPOINTS = {
  channels: 'https://iptv-org.github.io/api/channels.json',
  streams: 'https://iptv-org.github.io/api/streams.json',
  logos: 'https://iptv-org.github.io/api/logos.json',
};

const catalogCache = new Map<string, { expiresAt: number; payload: unknown }>();
const episodesCache = new Map<string, { expiresAt: number; payload: unknown }>();
const playerCache = new Map<string, { expiresAt: number; payload: unknown }>();

export interface LiveChannelsCacheEntry {
  expiresAt: number;
  items: MediaItem[];
  streamsByChannel: Map<string, ResolvedLiveStreamCandidate[]>;
}

let liveChannelsCache: LiveChannelsCacheEntry | null = null;
let liveChannelsInflight: Promise<LiveChannelsCacheEntry> | null = null;

interface SignedStreamPayload {
  u: string;
  r?: string;
  a?: string;
  e: number;
}

interface SignedLogoPayload {
  u: string;
  e: number;
}

// Derived at runtime so multiple stateless serverless containers (e.g., Vercel) share the same
// signing key when STREAM_TOKEN_SECRET or VERCEL_PROJECT_ID is configured without hardcoding secrets.
function getTokenSigningKey(): Buffer {
  const envSeed =
    process.env.STREAM_TOKEN_SECRET ||
    process.env.VERCEL_PROJECT_ID ||
    process.env.VERCEL_URL ||
    process.cwd();
  return crypto.createHash('sha256').update(envSeed).digest();
}

function signPayload(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getTokenSigningKey())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySignedPayload<T extends { e?: number }>(token: string): T | null {
  if (!token || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig || !/^[A-Za-z0-9_-]+$/.test(encoded) || !/^[A-Za-z0-9_-]+$/.test(sig)) {
    return null;
  }

  const expected = crypto
    .createHmac('sha256', getTokenSigningKey())
    .update(encoded)
    .digest();
  const provided = Buffer.from(sig, 'base64url');
  if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.e !== 'number' || Date.now() > parsed.e) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isPublicHttpUrl(rawUrl: string): URL | null {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host === '[::1]' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

export function issueLogoToken(url: string): string {
  const safe = isPublicHttpUrl(url);
  if (!safe) return url;
  const payload: SignedLogoPayload = {
    u: safe.toString(),
    e: Date.now() + STREAM_TOKEN_TTL_MS,
  };
  return `/api/image-proxy?t=${encodeURIComponent(signPayload(payload))}`;
}

export function issueStreamToken(url: string, referer = '', userAgent?: string): string {
  const payload: SignedStreamPayload = {
    u: url,
    e: Date.now() + STREAM_TOKEN_TTL_MS,
  };
  if (referer) payload.r = referer;
  if (userAgent) payload.a = userAgent;
  return signPayload(payload);
}

function getCached<T>(
  map: Map<string, { expiresAt: number; payload: unknown }>,
  key: string
): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.payload as T;
}

function setCached(
  map: Map<string, { expiresAt: number; payload: unknown }>,
  key: string,
  payload: unknown,
  ttlMs = EPISODES_TTL_MS
): void {
  if (map.size > 250) {
    const oldestKey = map.keys().next().value;
    if (oldestKey) map.delete(oldestKey);
  }
  map.set(key, { expiresAt: Date.now() + ttlMs, payload });
}

export function isAllowedSourceId(value: unknown): value is SourceId {
  return value === 'krmze' || value === 'krmzi' || value === 'lazora' || value === 'larozaa';
}

export function isAllowedCatalogUrl(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!ALLOWED_HOSTS.has(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
}

function proxyPosterUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  return isAllowedCatalogUrl(rawUrl)
    ? `/api/image-proxy?url=${encodeURIComponent(rawUrl)}`
    : rawUrl;
}

function wrapProxyPoster(item: MediaItem): MediaItem {
  const proxiedPoster = proxyPosterUrl(item.posterUrl);
  return {
    ...item,
    posterUrl: proxiedPoster,
    backdropUrl: proxiedPoster,
    seasons: item.seasons.map((season) => ({
      ...season,
      episodes: season.episodes.map((ep) => ({
        ...ep,
        thumbnail: proxiedPoster || ep.thumbnail,
      })),
    })),
  };
}

async function fetchFeedHtml(
  url: string,
  allowedHost: string,
  referer?: string,
  timeoutMs = 9000
): Promise<string | null> {
  let currentUrl = url;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop < 3; hop++) {
      const parsed = new URL(currentUrl);
      if (
        (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
        parsed.hostname !== allowedHost
      ) {
        return null;
      }

      const headers: Record<string, string> = {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
        'Cache-Control': 'no-cache',
        'Upgrade-Insecure-Requests': '1',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': referer ? 'same-origin' : 'none',
      };
      if (referer) headers.Referer = referer;

      const response = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers,
      });

      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc) return null;
        currentUrl = new URL(loc, parsed.toString()).toString();
        continue;
      }

      if (!response.ok) {
        console.warn(`Feed fetch non-OK (${response.status}): ${parsed.hostname}`);
        return null;
      }
      const ct = response.headers.get('content-type') || '';
      if (!ct.includes('text/html') && !ct.includes('application/xhtml')) return null;
      return (await response.text()).slice(0, 950_000);
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchEmbedPage(
  embedUrl: string,
  referer: string,
  timeoutMs = 5500
): Promise<string | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const parsed = new URL(embedUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const response = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: referer,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        'Accept-Language': 'ar,en;q=0.7',
      },
    });
    if (!response.ok) return null;
    return (await response.text()).slice(0, 450_000);
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function extractNativeStreams(
  candidates: PlaybackServer[],
  upstreamReferer: string
): Promise<PlaybackServer[]> {
  const toProbe = candidates.slice(0, 6);
  const results = await Promise.all(
    toProbe.map(async (srv) => {
      try {
        const html = await fetchEmbedPage(srv.embedUrl, upstreamReferer, 5000);
        if (!html) return null;
        const stream = extractDirectStreamUrl(html);
        if (!stream) return null;
        const embedOrigin = new URL(srv.embedUrl).origin + '/';
        const checkCtrl = new AbortController();
        const checkTimer = setTimeout(() => checkCtrl.abort(), 3500);
        try {
          const checkRes = await fetch(stream.url, {
            method: 'GET',
            redirect: 'follow',
            signal: checkCtrl.signal,
            headers: {
              'User-Agent': BROWSER_UA,
              Referer: embedOrigin,
              Range: stream.kind === 'mp4' ? 'bytes=0-1024' : 'bytes=0-4096',
            },
          });
          if (!checkRes.ok && checkRes.status !== 206) {
            return null;
          }
          void checkRes.body?.cancel().catch(() => {});
        } catch {
          return null;
        } finally {
          clearTimeout(checkTimer);
        }
        const token = issueStreamToken(stream.url, embedOrigin);
        return {
          embedUrl: `/api/hls-proxy?t=${encodeURIComponent(token)}`,
          type: stream.kind,
        };
      } catch {
        return null;
      }
    })
  );

  const valid: PlaybackServer[] = [];
  for (const item of results) {
    if (!item) continue;
    const num = valid.length + 1;
    valid.push({
      id: `native-${num}`,
      label: `سيرفر ${toArabicDigits(num)}`,
      embedUrl: item.embedUrl,
      type: item.type,
    });
  }
  return valid;
}

function getRequestOrigin(req: IncomingMessage): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const protoRaw = Array.isArray(protoHeader) ? protoHeader[0] : protoHeader;
  const explicitProto = protoRaw?.split(',')[0]?.trim().toLowerCase();
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
  const hostRaw = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
  const host = hostRaw?.split(',')[0]?.trim() || '';
  if (!host || !/^[a-zA-Z0-9.\-:[\]]+$/.test(host)) return '';
  const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
  const proto =
    explicitProto === 'http' || explicitProto === 'https'
      ? explicitProto
      : isLocalHost
        ? 'http'
        : 'https';
  return `${proto}://${host}`;
}

function rewriteHlsPlaylist(
  body: string,
  basePlaylistUrl: string,
  referer: string,
  userAgent?: string,
  proxyOrigin = ''
): string {
  const lines = body.split(/\r?\n/);
  const rewritten: string[] = [];
  const proxyPrefix = proxyOrigin ? `${proxyOrigin}/api/hls-proxy?t=` : '/api/hls-proxy?t=';

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      rewritten.push(line);
      continue;
    }

    if (trimmed.startsWith('#')) {
      const updated = line.replace(/URI=["']([^"']+)["']/gi, (_m, rawUri: string) => {
        try {
          const abs = new URL(rawUri, basePlaylistUrl);
          if (!isPublicHttpUrl(abs.toString())) return _m;
          const tok = issueStreamToken(abs.toString(), referer, userAgent);
          return `URI="${proxyPrefix}${encodeURIComponent(tok)}"`;
        } catch {
          return _m;
        }
      });
      rewritten.push(updated);
      continue;
    }

    try {
      const abs = new URL(trimmed, basePlaylistUrl);
      if (!isPublicHttpUrl(abs.toString())) {
        rewritten.push(line);
        continue;
      }
      const tok = issueStreamToken(abs.toString(), referer, userAgent);
      rewritten.push(`${proxyPrefix}${encodeURIComponent(tok)}`);
    } catch {
      rewritten.push(line);
    }
  }

  return rewritten.join('\n');
}

export async function fetchSourceCatalog(rawSource: SourceId): Promise<MediaItem[]> {
  const cacheKey = `cat-${rawSource}`;
  const cached = getCached<MediaItem[]>(catalogCache, cacheKey);
  if (cached) return cached;

  const config = ALLOWED_SOURCES[rawSource];
  const feedResults = await Promise.all(
    config.feeds.map(async (feed) => {
      const html = await fetchFeedHtml(feed.url, config.host);
      if (!html) return [];
      if (rawSource === 'krmze') {
        return parseKrmzeHtml(html, feed.url, feed.category, feed.genre);
      }
      if (rawSource === 'krmzi') {
        return parseKrmziHtml(html, feed.url, feed.category, feed.genre);
      }
      return parseLarozaaHtml(html, feed.url, feed.category, feed.genre, rawSource);
    })
  );

  const flat = feedResults.flat();
  const deduped = deduplicateCatalogSeries(flat);
  const finalItems = deduped.map((item, idx) =>
    wrapProxyPoster({
      ...item,
      id: `${rawSource}-${item.category}-${idx + 1}`,
      viewsScore: Math.max(40, 98 - (idx % 58)),
      isTrending: idx < 10,
      isFeatured: idx === 0,
    })
  );

  if (finalItems.length > 0) {
    setCached(catalogCache, cacheKey, finalItems, CATALOG_TTL_MS);
  }
  return finalItems;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 15000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getLiveChannelsDataset(): Promise<LiveChannelsCacheEntry> {
  if (liveChannelsCache && Date.now() < liveChannelsCache.expiresAt) {
    return liveChannelsCache;
  }
  if (liveChannelsInflight) return liveChannelsInflight;

  liveChannelsInflight = (async () => {
    try {
      const [channelsRaw, streamsRaw, logosRaw] = await Promise.all([
        fetchJsonWithTimeout<IptvChannelRaw[]>(IPTV_API_ENDPOINTS.channels, 18000),
        fetchJsonWithTimeout<IptvStreamRaw[]>(IPTV_API_ENDPOINTS.streams, 18000),
        fetchJsonWithTimeout<IptvLogoRaw[]>(IPTV_API_ENDPOINTS.logos, 18000),
      ]);

      if (!Array.isArray(channelsRaw) || !Array.isArray(streamsRaw)) {
        return {
          expiresAt: Date.now() + 60_000,
          items: liveChannelsCache?.items ?? [],
          streamsByChannel: liveChannelsCache?.streamsByChannel ?? new Map(),
        };
      }

      const built = buildLiveChannelsCatalog(
        channelsRaw,
        streamsRaw,
        Array.isArray(logosRaw) ? logosRaw : [],
        360
      );

      const itemsWithLogos = built.items.map((item) => {
        const logoProxy = item.posterUrl ? issueLogoToken(item.posterUrl) : undefined;
        return {
          ...item,
          posterUrl: logoProxy,
          backdropUrl: logoProxy,
          seasons: item.seasons.map((s) => ({
            ...s,
            episodes: s.episodes.map((ep) => ({
              ...ep,
              thumbnail: logoProxy || ep.thumbnail,
            })),
          })),
        };
      });

      const entry: LiveChannelsCacheEntry = {
        expiresAt: Date.now() + LIVE_CHANNELS_TTL_MS,
        items: itemsWithLogos,
        streamsByChannel: built.streamsByChannel,
      };
      if (entry.items.length > 0) {
        liveChannelsCache = entry;
      }
      return entry;
    } finally {
      liveChannelsInflight = null;
    }
  })();

  return liveChannelsInflight;
}

function inferSourceIdFromUrl(parsed: URL): SourceId {
  switch (parsed.hostname) {
    case 'krmze.org':
      return 'krmze';
    case 'krmzi.org':
      return 'krmzi';
    case 'lazora1.beauty':
      return 'lazora';
    default:
      return 'larozaa';
  }
}

async function fetchEpisodesForSingleUrl(parsed: URL): Promise<{
  source: SourceId;
  seriesTitle?: string;
  posterUrl?: string;
  episodes: Episode[];
} | null> {
  const source = inferSourceIdFromUrl(parsed);

  if (parsed.hostname === 'krmze.org') {
    let seriesUrl: string | null =
      parsed.pathname === '/series.php' && parsed.searchParams.get('s')
        ? parsed.toString()
        : null;
    let fallbackPoster: string | undefined;

    if (!seriesUrl) {
      const epHtml = await fetchFeedHtml(parsed.toString(), 'krmze.org', 'https://krmze.org/');
      if (epHtml) {
        const ogImg = epHtml.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1];
        if (ogImg) fallbackPoster = ogImg;
        const foundSeries = extractSeriesUrlFromKrmzeVideoHtml(epHtml, parsed.toString());
        if (foundSeries) {
          const candidate = isAllowedCatalogUrl(foundSeries);
          if (candidate) seriesUrl = candidate.toString();
        }
      }
    }

    if (!seriesUrl) return null;
    const serHtml = await fetchFeedHtml(seriesUrl, 'krmze.org', 'https://krmze.org/');
    if (!serHtml) return null;

    const parsedSeries = parseKrmzeSeriesEpisodes(serHtml, seriesUrl, fallbackPoster);
    return {
      source,
      seriesTitle: parsedSeries.seriesTitle
        ? extractSeriesTitleFromEpisode(parsedSeries.seriesTitle)
        : undefined,
      posterUrl: parsedSeries.posterUrl,
      episodes: parsedSeries.episodes,
    };
  }

  if (parsed.hostname === 'krmzi.org') {
    let seriesUrl: string | null = parsed.pathname.includes('/series/')
      ? parsed.toString()
      : null;
    let fallbackPoster: string | undefined;

    if (!seriesUrl) {
      const epHtml = await fetchFeedHtml(parsed.toString(), 'krmzi.org', 'https://krmzi.org/');
      if (epHtml) {
        const ogImg = epHtml.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1];
        if (ogImg) fallbackPoster = ogImg;
        const serMatch = epHtml.match(/href=["'](https:\/\/krmzi\.org\/series\/[^"']+)["']/i);
        if (serMatch?.[1]) {
          const candidate = isAllowedCatalogUrl(serMatch[1]);
          if (candidate) seriesUrl = candidate.toString();
        }
      }
    }

    if (!seriesUrl) return null;
    const serHtml = await fetchFeedHtml(seriesUrl, 'krmzi.org', 'https://krmzi.org/');
    if (!serHtml) return null;

    const firstParsed = parseKrmziSeriesEpisodes(serHtml, seriesUrl, fallbackPoster);
    const extraPages = new Set<string>();
    const pageRe = /href=["'](https:\/\/krmzi\.org\/series\/[^"']+\/page\/([2-9])\/?)["']/gi;
    let pm: RegExpExecArray | null;
    while ((pm = pageRe.exec(serHtml)) !== null && extraPages.size < 4) {
      const safePage = isAllowedCatalogUrl(pm[1]);
      if (safePage && safePage.toString() !== seriesUrl) {
        extraPages.add(safePage.toString());
      }
    }

    let allEpisodes = firstParsed.episodes;
    if (extraPages.size > 0) {
      const extraHtmls = await Promise.all(
        Array.from(extraPages).map((pageUrl) =>
          fetchFeedHtml(pageUrl, 'krmzi.org', seriesUrl || 'https://krmzi.org/')
        )
      );
      const extraLists = extraHtmls
        .map((h, i) =>
          h ? parseKrmziSeriesEpisodes(h, Array.from(extraPages)[i], fallbackPoster).episodes : []
        )
        .filter((eps) => eps.length > 0);
      if (extraLists.length > 0) {
        allEpisodes = mergeEpisodesAcrossSources([
          { source: 'krmzi', episodes: firstParsed.episodes },
          ...extraLists.map((episodes) => ({ source: 'krmzi' as const, episodes })),
        ]);
      }
    }

    return {
      source,
      seriesTitle: firstParsed.seriesTitle
        ? extractSeriesTitleFromEpisode(firstParsed.seriesTitle)
        : undefined,
      posterUrl: firstParsed.posterUrl,
      episodes: allEpisodes,
    };
  }

  if (parsed.hostname === 'larozaa-tv.website' || parsed.hostname === 'lazora1.beauty') {
    const origin = `https://${parsed.hostname}/`;
    let html = await fetchFeedHtml(parsed.toString(), parsed.hostname, origin);
    if (!html) {
      const vid = parsed.searchParams.get('vid');
      if (vid && /^[a-zA-Z0-9_-]{3,40}$/.test(vid)) {
        html = await fetchFeedHtml(
          `${origin}play.php?vid=${encodeURIComponent(vid)}`,
          parsed.hostname,
          parsed.toString()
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
      parsed.toString(),
      currentTitle,
      parsed.toString()
    );

    return {
      source,
      seriesTitle: currentTitle ? extractSeriesTitleFromEpisode(currentTitle) : undefined,
      posterUrl: parsedSeries.posterUrl,
      episodes: parsedSeries.episodes,
    };
  }

  return null;
}

export async function getSeriesEpisodesPayload(
  rawUrl: string,
  rawAltUrls: string[] = []
): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const parsed = isAllowedCatalogUrl(rawUrl);
  if (!parsed) {
    return { status: 400, body: { ok: false, episodes: [], message: 'العرض غير متاح.' } };
  }

  const targetUrls: URL[] = [parsed];
  const seenHosts = new Set<string>([parsed.hostname]);
  for (const rawAlt of rawAltUrls) {
    if (typeof rawAlt !== 'string' || !rawAlt.trim()) continue;
    const altParsed = isAllowedCatalogUrl(rawAlt.trim());
    if (!altParsed || seenHosts.has(altParsed.hostname)) continue;
    seenHosts.add(altParsed.hostname);
    targetUrls.push(altParsed);
    if (targetUrls.length >= 4) break;
  }

  const cacheKey = targetUrls
    .map((u) => u.toString())
    .sort()
    .join('|');
  const cached = getCached<Record<string, unknown>>(episodesCache, cacheKey);
  if (cached) return { status: 200, body: cached };

  try {
    const results = await Promise.all(targetUrls.map((u) => fetchEpisodesForSingleUrl(u)));
    const validResults = results.filter(
      (r): r is NonNullable<typeof r> => Boolean(r && r.episodes.length > 0)
    );

    if (validResults.length === 0) {
      return {
        status: 200,
        body: { ok: false, episodes: [], message: 'لا تتوفر حلقات إضافية حالياً.' },
      };
    }

    const mergedEpisodes = mergeEpisodesAcrossSources(
      validResults.map((r) => ({ source: r.source, episodes: r.episodes }))
    );

    const bestPosterRaw = validResults.find((r) => r.posterUrl)?.posterUrl;
    const proxiedPoster = proxyPosterUrl(bestPosterRaw);
    const bestTitle = validResults.find((r) => r.seriesTitle)?.seriesTitle;

    const proxiedEpisodes: Episode[] = mergedEpisodes.map((ep) => ({
      ...ep,
      thumbnail: proxyPosterUrl(ep.thumbnail) || proxiedPoster,
    }));

    const payload = {
      ok: proxiedEpisodes.length > 0,
      seriesTitle: bestTitle,
      posterUrl: proxiedPoster,
      episodes: proxiedEpisodes,
      message:
        proxiedEpisodes.length > 0
          ? `جميع الحلقات (${toArabicDigits(proxiedEpisodes.length)})`
          : 'لا تتوفر حلقات حالياً.',
    };
    if (payload.ok) setCached(episodesCache, cacheKey, payload);
    return { status: 200, body: payload };
  } catch {
    return { status: 502, body: { ok: false, episodes: [], message: 'تعذّر الاتصال مؤقتاً.' } };
  }
}

export async function getPlayerResolvePayload(rawUrl: string): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const parsed = isAllowedCatalogUrl(rawUrl);
  if (!parsed) {
    return { status: 400, body: { ok: false, servers: [], message: 'العرض غير متاح.' } };
  }

  const cacheKey = parsed.toString();
  const cached = getCached<Record<string, unknown>>(playerCache, cacheKey);
  if (cached) return { status: 200, body: cached };

  try {
    if (parsed.hostname === 'krmze.org') {
      let targetEpisodeUrl = parsed.toString();
      let html = await fetchFeedHtml(targetEpisodeUrl, 'krmze.org', 'https://krmze.org/');
      if (!html) {
        return { status: 200, body: { ok: false, servers: [], message: 'تعذّر بدء العرض حالياً.' } };
      }

      if (parsed.pathname === '/series.php') {
        const parsedSeries = parseKrmzeSeriesEpisodes(html, targetEpisodeUrl);
        const firstEpUrl = parsedSeries.episodes[0]?.externalUrl;
        if (firstEpUrl) {
          const safeEp = isAllowedCatalogUrl(firstEpUrl);
          if (safeEp) {
            targetEpisodeUrl = safeEp.toString();
            html =
              (await fetchFeedHtml(targetEpisodeUrl, 'krmze.org', parsed.toString())) || html;
          }
        }
      }

      const pageEmbeds = extractKrmzePlayerEmbeds(html, targetEpisodeUrl);
      const rawEmbedUrls: string[] = [];
      let upstreamReferer = 'https://krmze.org/';

      if (pageEmbeds.iframeUrls.length > 0) {
        const primaryWrapper = pageEmbeds.iframeUrls[0];
        const wrapperHtml = await fetchEmbedPage(primaryWrapper, 'https://krmze.org/', 5500);
        if (wrapperHtml) {
          const parsedWrapper = extractKrmzePlayerEmbeds(wrapperHtml, primaryWrapper);
          if (parsedWrapper.iframeUrls.length > 0 || parsedWrapper.serverTabUrls.length > 0) {
            try {
              upstreamReferer = `${new URL(primaryWrapper).origin}/`;
            } catch {
              upstreamReferer = 'https://krmze.org/';
            }
            rawEmbedUrls.push(...parsedWrapper.iframeUrls);
            const extraTabs = parsedWrapper.serverTabUrls
              .filter((tabUrl) => !/[?&]serv=1\b/i.test(tabUrl))
              .slice(0, 4);
            const tabHtmls = await Promise.all(
              extraTabs.map((tabUrl) => fetchEmbedPage(tabUrl, 'https://krmze.org/', 4500))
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

      const nativeServers = await extractNativeStreams(candidates, upstreamReferer);
      const finalServers = nativeServers.length > 0 ? nativeServers : candidates;

      const payload = {
        ok: finalServers.length > 0,
        servers: finalServers,
        message: finalServers.length > 0 ? 'جاهز للتشغيل.' : 'الفيديو غير متاح حالياً.',
      };
      if (payload.ok) setCached(playerCache, cacheKey, payload, 20 * 60 * 1000);
      return { status: 200, body: payload };
    }

    if (parsed.hostname === 'krmzi.org') {
      let targetEpisodeUrl = parsed.toString();
      let html = await fetchFeedHtml(targetEpisodeUrl, 'krmzi.org', 'https://krmzi.org/');
      if (!html) {
        return { status: 200, body: { ok: false, servers: [], message: 'تعذّر بدء العرض حالياً.' } };
      }

      if (parsed.pathname.includes('/series/')) {
        const parsedSeries = parseKrmziSeriesEpisodes(html, targetEpisodeUrl);
        const firstEpUrl = parsedSeries.episodes[0]?.externalUrl;
        if (firstEpUrl) {
          const safeEp = isAllowedCatalogUrl(firstEpUrl);
          if (safeEp) {
            targetEpisodeUrl = safeEp.toString();
            html =
              (await fetchFeedHtml(targetEpisodeUrl, 'krmzi.org', parsed.toString())) || html;
          }
        }
      }

      let candidates: PlaybackServer[] = [];
      const postMatch = html.match(/post=([A-Za-z0-9+/=_%-]+)/);
      if (postMatch?.[1]) {
        candidates = decodeKrmziPostServers(postMatch[1]);
      }

      const nativeServers = await extractNativeStreams(candidates, 'https://qesen.net/');
      const finalServers = nativeServers.length > 0 ? nativeServers : candidates;

      const payload = {
        ok: finalServers.length > 0,
        servers: finalServers,
        message: finalServers.length > 0 ? 'جاهز للتشغيل.' : 'الفيديو غير متاح حالياً.',
      };
      if (payload.ok) setCached(playerCache, cacheKey, payload, 20 * 60 * 1000);
      return { status: 200, body: payload };
    }

    if (parsed.hostname === 'larozaa-tv.website' || parsed.hostname === 'lazora1.beauty') {
      const vid = parsed.searchParams.get('vid');
      if (!vid || !/^[a-zA-Z0-9_-]{3,40}$/.test(vid)) {
        return { status: 200, body: { ok: false, servers: [], message: 'الفيديو غير متاح.' } };
      }

      const origin = `https://${parsed.hostname}/`;
      const playUrl = `${origin}play.php?vid=${encodeURIComponent(vid)}`;
      const referer = parsed.toString();
      const playHtml = await fetchFeedHtml(playUrl, parsed.hostname, referer);
      if (!playHtml) {
        return {
          status: 200,
          body: { ok: false, servers: [], message: 'تعذّر تشغيل الفيديو حالياً.' },
        };
      }

      const candidates = parseLarozaaPlayServers(playHtml);
      const nativeServers = await extractNativeStreams(candidates, origin);
      const finalServers = nativeServers.length > 0 ? nativeServers : candidates;

      const payload = {
        ok: finalServers.length > 0,
        servers: finalServers,
        message: finalServers.length > 0 ? 'جاهز للتشغيل.' : 'الفيديو غير متاح حالياً.',
      };
      if (payload.ok) setCached(playerCache, cacheKey, payload, 20 * 60 * 1000);
      return { status: 200, body: payload };
    }

    return { status: 400, body: { ok: false, servers: [], message: 'الفيديو غير متاح.' } };
  } catch {
    return { status: 502, body: { ok: false, servers: [], message: 'تعذّر تشغيل الفيديو حالياً.' } };
  }
}

export async function getLiveResolvePayload(channelIdRaw: string): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const channelId = channelIdRaw.trim();
  if (!channelId || channelId.length > 120) {
    return { status: 400, body: { ok: false, servers: [], message: 'القناة غير متوفرة.' } };
  }

  const cacheKey = `live:${channelId}`;
  const cached = getCached<{ ok: boolean; servers: PlaybackServer[]; message: string }>(
    playerCache,
    cacheKey
  );
  if (cached) return { status: 200, body: cached };

  try {
    const dataset = await getLiveChannelsDataset();
    const candidates = dataset.streamsByChannel.get(channelId);
    if (!candidates || candidates.length === 0) {
      return {
        status: 200,
        body: { ok: false, servers: [], message: 'البث غير متاح لهذه القناة حالياً.' },
      };
    }

    const probed = await Promise.all(
      candidates.map(async (cand, originalIndex) => {
        const safe = isPublicHttpUrl(cand.url);
        if (!safe) return null;
        const checkCtrl = new AbortController();
        const timer = setTimeout(() => checkCtrl.abort(), 3000);
        let alive = false;
        try {
          const headers: Record<string, string> = {
            'User-Agent': cand.userAgent || BROWSER_UA,
            Accept: '*/*',
          };
          if (cand.referrer) headers.Referer = cand.referrer;
          const probeRes = await fetch(safe.toString(), {
            method: 'GET',
            redirect: 'follow',
            signal: checkCtrl.signal,
            headers,
          });
          alive = probeRes.ok;
          void probeRes.body?.cancel().catch(() => {});
        } catch {
          alive = false;
        } finally {
          clearTimeout(timer);
        }

        const token = issueStreamToken(safe.toString(), cand.referrer || '', cand.userAgent);
        return {
          alive,
          originalIndex,
          embedUrl: `/api/hls-proxy?t=${encodeURIComponent(token)}`,
          type: 'hls' as const,
        };
      })
    );

    const ordered = probed
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => Number(b.alive) - Number(a.alive) || a.originalIndex - b.originalIndex);

    const servers: PlaybackServer[] = ordered.map((item, idx) => ({
      id: `live-srv-${idx + 1}`,
      label: `سيرفر ${toArabicDigits(idx + 1)}`,
      embedUrl: item.embedUrl,
      type: item.type,
    }));

    const payload = {
      ok: servers.length > 0,
      servers,
      message: servers.length > 0 ? 'البث جاهز للتشغيل.' : 'البث غير متاح حالياً.',
    };
    if (payload.ok) setCached(playerCache, cacheKey, payload, 10 * 60 * 1000);
    return { status: 200, body: payload };
  } catch {
    return { status: 502, body: { ok: false, servers: [], message: 'تعذّر تشغيل القناة حالياً.' } };
  }
}

export function applyApiCorsHeaders(req: IncomingMessage, res: ServerResponse): boolean {
  const origin = req.headers.origin;
  if (origin && origin !== 'null') {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range');
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export async function handleImageProxy(
  req: IncomingMessage,
  res: ServerResponse,
  token: string,
  rawUrl: string
): Promise<void> {
  if (applyApiCorsHeaders(req, res)) return;

  let targetUrl: URL | null = null;
  let isTokenLogo = false;

  if (token) {
    const entry = verifySignedPayload<SignedLogoPayload>(token);
    if (entry?.u) {
      targetUrl = isPublicHttpUrl(entry.u);
      isTokenLogo = true;
    }
  } else if (rawUrl) {
    targetUrl = isAllowedCatalogUrl(rawUrl);
  }

  if (!targetUrl) {
    res.statusCode = 400;
    res.end();
    return;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6500);
  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: 'GET',
      redirect: isTokenLogo ? 'follow' : 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        ...(isTokenLogo ? {} : { Referer: `https://${targetUrl.hostname}/` }),
        Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
      },
    });
    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    if (!upstream.ok || !contentType.startsWith('image/')) {
      res.statusCode = 404;
      res.end();
      return;
    }
    const contentLength = Number(upstream.headers.get('content-length') || '0');
    if (contentLength > 4_000_000) {
      res.statusCode = 413;
      res.end();
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.byteLength > 4_000_000) {
      res.statusCode = 413;
      res.end();
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(buf);
  } catch {
    res.statusCode = 502;
    res.end();
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function handleHlsProxy(
  req: IncomingMessage,
  res: ServerResponse,
  token: string
): Promise<void> {
  if (applyApiCorsHeaders(req, res)) return;

  const entry = verifySignedPayload<SignedStreamPayload>(token);
  if (!entry?.u) {
    res.statusCode = 400;
    res.end();
    return;
  }
  const safeTarget = isPublicHttpUrl(entry.u);
  if (!safeTarget) {
    res.statusCode = 400;
    res.end();
    return;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const headers: Record<string, string> = {
      'User-Agent': entry.a || BROWSER_UA,
      Accept: '*/*',
    };
    if (entry.r) {
      try {
        headers.Referer = entry.r;
        headers.Origin = new URL(entry.r).origin;
      } catch {
        // ignore malformed optional referer
      }
    }
    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string') {
      headers.Range = rangeHeader;
    }

    const upstream = await fetch(safeTarget.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers,
    });

    if (!upstream.ok && upstream.status !== 206) {
      res.statusCode = upstream.status;
      res.end();
      return;
    }

    const ct = (upstream.headers.get('content-type') || '').toLowerCase();
    const isPlaylist =
      ct.includes('mpegurl') ||
      ct.includes('x-mpegurl') ||
      /\.m3u8(\?|$)/i.test(safeTarget.toString());

    if (isPlaylist) {
      const text = (await upstream.text()).slice(0, 1_000_000);
      const rewritten = rewriteHlsPlaylist(
        text,
        upstream.url || safeTarget.toString(),
        entry.r || '',
        entry.a,
        getRequestOrigin(req)
      );
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.end(rewritten);
      return;
    }

    const finalCt = ct || 'video/mp2t';
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', finalCt);
    const cl = upstream.headers.get('content-length');
    if (cl) res.setHeader('Content-Length', cl);
    const cr = upstream.headers.get('content-range');
    if (cr) res.setHeader('Content-Range', cr);
    const ar = upstream.headers.get('accept-ranges');
    if (ar) res.setHeader('Accept-Ranges', ar);
    res.setHeader('Cache-Control', 'private, max-age=600');

    const body = upstream.body;
    if (!body) {
      res.end();
      return;
    }

    const reader = body.getReader();
    req.on('close', () => {
      void reader.cancel().catch(() => {});
    });

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        res.write(Buffer.from(value));
      }
    }
    res.end();
  } catch {
    if (!res.headersSent) {
      res.statusCode = 502;
    }
    res.end();
  } finally {
    clearTimeout(timeoutId);
  }
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

export function readQueryParam(req: IncomingMessage, key: string): string {
  try {
    const parsed = new URL(req.url || '/', 'http://localhost');
    return parsed.searchParams.get(key) || '';
  } catch {
    return '';
  }
}

export function readQueryParams(req: IncomingMessage, key: string): string[] {
  try {
    const parsed = new URL(req.url || '/', 'http://localhost');
    return parsed.searchParams.getAll(key).filter((v) => Boolean(v && v.trim()));
  } catch {
    return [];
  }
}
