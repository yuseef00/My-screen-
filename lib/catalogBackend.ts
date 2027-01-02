import crypto from 'crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type { IncomingMessage, ServerResponse } from 'http';
import {
  deduplicateCatalogSeries,
  extractDirectStreamUrl,
  mergeEpisodesAcrossSources,
  toArabicDigits,
} from '../src/utils/catalogLogic.js';
import {
  buildLiveChannelsCatalog,
  type IptvChannelRaw,
  type IptvLogoRaw,
  type IptvStreamRaw,
  type ResolvedLiveStreamCandidate,
} from '../src/utils/liveChannelsLogic.js';
import {
  SOURCE_ADAPTERS,
  SOURCE_IDS,
  getAllSourceAdapters,
  getSourceAdapter,
  resolveActiveHostForSource,
  resolveAdapterByHostname,
  type AdapterFetchHelpers,
} from './adapters/index.js';
import {
  buildSourceHealthSummary,
  computeHtmlFingerprint,
  detectSourceDrift,
  validateMirrorHostname,
  type HtmlStructureFingerprint,
  type SourceDriftReport,
  type SourceHealthSummary,
} from './sourceDriftDetector.js';
import type { Episode, MediaItem, PlaybackServer, SourceId } from '../src/types/media';

export { toArabicDigits, validateMirrorHostname };
export type { SourceDriftReport, SourceHealthSummary };

const DEFAULT_ALLOWED_HOSTS = new Set(getAllSourceAdapters().map((a) => a.defaultHost));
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

export const ALLOWED_SOURCES: Record<SourceId, SourceFeedConfig> = SOURCE_IDS.reduce(
  (acc, id) => {
    const adapter = SOURCE_ADAPTERS[id];
    const activeHost = resolveActiveHostForSource(id);
    acc[id] = {
      label: adapter.label,
      host: activeHost,
      feeds: adapter.getFeeds(activeHost),
    };
    return acc;
  },
  {} as Record<SourceId, SourceFeedConfig>
);

const sourceHealthReports = new Map<SourceId, SourceDriftReport>();

function getTrustedConfiguredHosts(): Set<string> {
  const hosts = new Set<string>(DEFAULT_ALLOWED_HOSTS);
  for (const id of SOURCE_IDS) {
    hosts.add(resolveActiveHostForSource(id));
  }
  return hosts;
}

const CATALOG_TTL_MS = 10 * 60 * 1000;
const CATALOG_STALE_TTL_MS = 6 * 60 * 60 * 1000;
const EPISODES_TTL_MS = 5 * 60 * 1000;
const LIVE_CHANNELS_TTL_MS = 30 * 60 * 1000;
const STREAM_TOKEN_TTL_MS = 6 * 60 * 60 * 1000;

const BROWSER_USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
];

function pickBrowserUserAgent(): string {
  return BROWSER_USER_AGENTS[Math.floor(Math.random() * BROWSER_USER_AGENTS.length)] || BROWSER_UA;
}

const IPTV_API_ENDPOINTS = {
  channels: 'https://iptv-org.github.io/api/channels.json',
  streams: 'https://iptv-org.github.io/api/streams.json',
  logos: 'https://iptv-org.github.io/api/logos.json',
};

const catalogCache = new Map<string, { expiresAt: number; payload: unknown }>();
const staleCatalogCache = new Map<string, { expiresAt: number; items: MediaItem[] }>();
const catalogInflight = new Map<string, Promise<MediaItem[]>>();
const episodesCache = new Map<string, { expiresAt: number; payload: unknown }>();
const playerCache = new Map<string, { expiresAt: number; payload: unknown }>();
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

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

export function isPrivateIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice(7);
    if (net.isIPv4(tail)) return isPrivateIpAddress(tail);
    const hexPair = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexPair) {
      const hi = parseInt(hexPair[1], 16);
      const lo = parseInt(hexPair[2], 16);
      const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateIpAddress(ipv4);
    }
    return true;
  }

  const version = net.isIP(ip);
  if (version === 4) {
    const octets = ip.split('.').map((p) => Number(p));
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && octets[2] === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // unique local fc00::/7
    if (/^fe[89ab]/.test(ip)) return true; // link-local fe80::/10
    if (ip.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

export function isPublicHttpUrl(rawUrl: string): URL | null {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return null;
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.lan') ||
      host.endsWith('.arpa')
    ) {
      return null;
    }
    // Reject obfuscated integer/hex/octal IPv4 literals (e.g. 2130706433, 0x7f000001, 0177.0.0.1)
    if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host)) return null;
    if (/^\d+(?:\.\d+){1,3}$/.test(host)) {
      if (host.split('.').some((part) => part.length > 1 && part.startsWith('0'))) return null;
      if (isPrivateIpAddress(host)) return null;
      return u;
    }
    if (host.includes(':')) {
      if (isPrivateIpAddress(host)) return null;
      return u;
    }
    if (!host.includes('.')) return null;
    return u;
  } catch {
    return null;
  }
}

async function assertResolvesToPublicIp(hostname: string): Promise<boolean> {
  const cleanHost = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(cleanHost)) return !isPrivateIpAddress(cleanHost);
  try {
    const records = await dns.lookup(cleanHost, { all: true, verbatim: true });
    if (!Array.isArray(records) || records.length === 0) return false;
    return records.every((rec) => !isPrivateIpAddress(rec.address));
  } catch {
    return false;
  }
}

export function isBlockedChallengeHtml(html: string): boolean {
  if (!html || typeof html !== 'string') return true;
  const trimmed = html.trim();
  if (trimmed.length < 120) return true;
  const head = trimmed.slice(0, 6000);
  if (
    /cf-browser-verification|__cf_chl_|challenge-platform|turnstile|just a moment\.\.\.|attention required!\s*\|\s*cloudflare|ddos-guard|enable javascript and cookies to continue|access denied\s*[-–|]?\s*cloudflare|error\s*1020|hcaptcha\.com\/1\/api\.js/i.test(
      head
    )
  ) {
    return true;
  }
  return false;
}

export function isValidStreamProbeResponse(
  kind: 'hls' | 'mp4',
  status: number,
  contentType: string,
  sampleText: string
): boolean {
  if (status < 200 || (status >= 300 && status !== 206)) return false;
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml') || ct.includes('application/json')) {
    return false;
  }
  const sampleTrim = sampleText.trimStart();
  if (/^<!doctype\s+html|^<html\b|^<head\b/i.test(sampleTrim)) return false;
  if (kind === 'hls') {
    return (
      sampleTrim.startsWith('#EXTM3U') ||
      ct.includes('mpegurl') ||
      ct.includes('x-mpegurl') ||
      ct.includes('vnd.apple')
    );
  }
  return ct.startsWith('video/') || ct.includes('octet-stream') || ct.includes('mp4') || status === 206;
}

export function checkApiRateLimit(
  req: IncomingMessage,
  bucket: string,
  maxPerMinute: number
): boolean {
  const fwd = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(fwd) ? fwd[0] : fwd;
  const clientIp = (rawIp?.split(',')[0] || req.socket?.remoteAddress || 'unknown').trim();
  const key = `${bucket}:${clientIp}`;
  const now = Date.now();
  const existing = rateLimitBuckets.get(key);
  if (!existing || now > existing.resetAt) {
    if (rateLimitBuckets.size > 4000) {
      for (const [k, v] of rateLimitBuckets.entries()) {
        if (now > v.resetAt) rateLimitBuckets.delete(k);
      }
    }
    rateLimitBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (existing.count >= maxPerMinute) return false;
  existing.count += 1;
  return true;
}

interface SafePublicFetchOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRedirects?: number;
  allowedHostname?: string;
}

async function safePublicFetch(
  initialUrl: string,
  options: SafePublicFetchOptions = {}
): Promise<Response | null> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxRedirects = options.maxRedirects ?? 4;
  let currentUrl = initialUrl;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const parsed = isPublicHttpUrl(currentUrl);
      if (!parsed) return null;
      if (options.allowedHostname && parsed.hostname.toLowerCase() !== options.allowedHostname.toLowerCase()) {
        return null;
      }
      const isPublicDns = await assertResolvesToPublicIp(parsed.hostname);
      if (!isPublicDns) return null;

      const response = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: options.headers,
      });

      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        void response.body?.cancel().catch(() => {});
        if (!loc) return null;
        currentUrl = new URL(loc, parsed.toString()).toString();
        continue;
      }

      return response;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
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
    if (!getTrustedConfiguredHosts().has(u.hostname.toLowerCase())) return null;
    return u;
  } catch {
    return null;
  }
}

function isAllowedUrlForHost(raw: string, allowedHost: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.hostname.toLowerCase() !== allowedHost.toLowerCase()) return null;
    return u;
  } catch {
    return null;
  }
}

function proxyPosterUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  if (isAllowedCatalogUrl(rawUrl)) {
    return `/api/image-proxy?url=${encodeURIComponent(rawUrl)}`;
  }
  // Posters from validated mirror domains use short-lived signed tokens instead of widening /api/image-proxy allowlist
  return isPublicHttpUrl(rawUrl) ? issueLogoToken(rawUrl) : rawUrl;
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

interface FeedFetchDiagnostic {
  html: string | null;
  outcome: 'ok' | 'blocked' | 'redirected' | 'error';
  status: number;
  redirectHost?: string;
}

async function fetchFeedHtmlWithDiagnostics(
  url: string,
  allowedHost: string,
  referer?: string,
  timeoutMs = 9500
): Promise<FeedFetchDiagnostic> {
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const headers: Record<string, string> = {
      'User-Agent': pickBrowserUserAgent(),
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache',
      'Upgrade-Insecure-Requests': '1',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': referer ? 'same-origin' : 'none',
    };
    if (referer) headers.Referer = referer;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response | null = null;
    try {
      let currentUrl = url;
      let redirectedOutHost: string | undefined;
      let lastStatus = 0;

      for (let hop = 0; hop <= 3; hop++) {
        const parsed = isPublicHttpUrl(currentUrl);
        if (!parsed) return { html: null, outcome: 'error', status: 0 };
        if (parsed.hostname.toLowerCase() !== allowedHost.toLowerCase()) {
          redirectedOutHost = validateMirrorHostname(parsed.hostname) ?? undefined;
          return {
            html: null,
            outcome: 'redirected',
            status: lastStatus || 302,
            redirectHost: redirectedOutHost,
          };
        }
        const isPublicDns = await assertResolvesToPublicIp(parsed.hostname);
        if (!isPublicDns) return { html: null, outcome: 'error', status: 0 };

        const res = await fetch(parsed.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers,
        });
        lastStatus = res.status;

        if (res.status >= 300 && res.status < 400) {
          const loc = res.headers.get('location');
          void res.body?.cancel().catch(() => {});
          if (!loc) return { html: null, outcome: 'redirected', status: res.status };
          const nextUrl = new URL(loc, parsed.toString());
          if (nextUrl.hostname.toLowerCase() !== allowedHost.toLowerCase()) {
            const safeRedirect = validateMirrorHostname(nextUrl.hostname) ?? undefined;
            return {
              html: null,
              outcome: 'redirected',
              status: res.status,
              redirectHost: safeRedirect,
            };
          }
          currentUrl = nextUrl.toString();
          continue;
        }

        response = res;
        break;
      }
    } catch {
      response = null;
    } finally {
      clearTimeout(timer);
    }

    if (response && response.ok) {
      const ct = (response.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html') || ct.includes('application/xhtml')) {
        const html = (await response.text()).slice(0, 950_000);
        if (!isBlockedChallengeHtml(html)) {
          return { html, outcome: 'ok', status: response.status };
        }
        console.warn(`Feed returned challenge/empty HTML: ${allowedHost}`);
        return { html: null, outcome: 'blocked', status: response.status };
      }
      void response.body?.cancel().catch(() => {});
      return { html: null, outcome: 'error', status: response.status };
    }

    const status = response?.status ?? 0;
    if (response) void response.body?.cancel().catch(() => {});
    if (status === 403 || status === 503) {
      return { html: null, outcome: 'blocked', status };
    }
    const retryable = status === 0 || status === 429 || status >= 500;
    if (!retryable || attempt === maxAttempts) {
      if (status) console.warn(`Feed fetch non-OK (${status}): ${allowedHost}`);
      return { html: null, outcome: status === 429 ? 'blocked' : 'error', status };
    }
    const backoff = 350 * attempt + Math.floor(Math.random() * 250);
    await new Promise((resolve) => setTimeout(resolve, backoff));
  }
  return { html: null, outcome: 'error', status: 0 };
}

async function fetchFeedHtml(
  url: string,
  allowedHost: string,
  referer?: string,
  timeoutMs = 9500
): Promise<string | null> {
  const result = await fetchFeedHtmlWithDiagnostics(url, allowedHost, referer, timeoutMs);
  return result.html;
}

async function fetchEmbedPage(
  embedUrl: string,
  referer: string,
  timeoutMs = 5500
): Promise<string | null> {
  const response = await safePublicFetch(embedUrl, {
    timeoutMs,
    maxRedirects: 3,
    headers: {
      'User-Agent': pickBrowserUserAgent(),
      Referer: referer,
      Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      'Accept-Language': 'ar,en;q=0.7',
    },
  });
  if (!response || !response.ok) {
    if (response) void response.body?.cancel().catch(() => {});
    return null;
  }
  const ct = (response.headers.get('content-type') || '').toLowerCase();
  if (ct && !ct.includes('text/html') && !ct.includes('application/xhtml') && !ct.includes('text/plain')) {
    void response.body?.cancel().catch(() => {});
    return null;
  }
  const html = (await response.text()).slice(0, 450_000);
  if (isBlockedChallengeHtml(html)) return null;
  return html;
}

async function readStreamProbeSample(response: Response, maxBytes = 2048): Promise<string> {
  const body = response.body;
  if (!body) return '';
  const reader = body.getReader();
  try {
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.byteLength;
    }
    return Buffer.concat(chunks).subarray(0, maxBytes).toString('utf8');
  } catch {
    return '';
  } finally {
    void reader.cancel().catch(() => {});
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
        if (!stream || !isPublicHttpUrl(stream.url)) return null;
        const embedOrigin = new URL(srv.embedUrl).origin + '/';
        const checkRes = await safePublicFetch(stream.url, {
          timeoutMs: 3800,
          maxRedirects: 3,
          headers: {
            'User-Agent': pickBrowserUserAgent(),
            Referer: embedOrigin,
            Range: stream.kind === 'mp4' ? 'bytes=0-1024' : 'bytes=0-4096',
          },
        });
        if (!checkRes) return null;
        const ct = checkRes.headers.get('content-type') || '';
        const sample = await readStreamProbeSample(checkRes, 1024);
        if (!isValidStreamProbeResponse(stream.kind, checkRes.status, ct, sample)) {
          return null;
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

function createAdapterHelpers(): AdapterFetchHelpers {
  return {
    fetchFeedHtml,
    fetchEmbedPage,
    extractNativeStreams,
    isAllowedUrlForHost,
  };
}

export interface FetchCatalogOptions {
  mirrorHost?: string | null;
  forceRefresh?: boolean;
}

export async function fetchSourceCatalog(
  rawSource: SourceId,
  options: FetchCatalogOptions = {}
): Promise<MediaItem[]> {
  const adapter = getSourceAdapter(rawSource);
  const activeHost = resolveActiveHostForSource(rawSource, options.mirrorHost);
  const isCustomMirror = activeHost !== resolveActiveHostForSource(rawSource);
  const cacheKey = isCustomMirror ? `cat-${rawSource}-${activeHost}` : `cat-${rawSource}`;

  if (!options.forceRefresh) {
    const cached = getCached<MediaItem[]>(catalogCache, cacheKey);
    if (cached) return cached;
  }

  const inflight = catalogInflight.get(cacheKey);
  if (inflight) return inflight;

  const job = (async () => {
    const startedAt = Date.now();
    try {
      const feeds = adapter.getFeeds(activeHost);
      let feedsOk = 0;
      let feedsBlocked = 0;
      let feedsRedirected = 0;
      let detectedRedirectHost: string | undefined;
      let usedFallbackParser = false;
      let primaryFingerprint: HtmlStructureFingerprint | undefined;

      const feedResults = await Promise.all(
        feeds.map(async (feed, index) => {
          const diag = await fetchFeedHtmlWithDiagnostics(feed.url, activeHost);
          if (diag.outcome === 'blocked') {
            feedsBlocked += 1;
            return [];
          }
          if (diag.outcome === 'redirected') {
            feedsRedirected += 1;
            if (!detectedRedirectHost && diag.redirectHost) {
              detectedRedirectHost = diag.redirectHost;
            }
            return [];
          }
          if (!diag.html) return [];

          feedsOk += 1;
          if (!primaryFingerprint || index === 0) {
            primaryFingerprint = computeHtmlFingerprint(diag.html, adapter.expectedSignature);
          }

          const parsed = adapter.parseCatalogFeed(
            diag.html,
            feed.url,
            feed.category,
            feed.genre
          );
          if (parsed.usedFallbackParser) {
            usedFallbackParser = true;
          }
          return parsed.items;
        })
      );

      const flat = feedResults.flat();
      const deduped = deduplicateCatalogSeries(flat);
      const itemsWithPoster = deduped.filter((item) => Boolean(item.posterUrl)).length;
      const finalItems = deduped.map((item, idx) =>
        wrapProxyPoster({
          ...item,
          id: `${rawSource}-${item.category}-${idx + 1}`,
          viewsScore: Math.max(40, 98 - (idx % 58)),
          isTrending: idx < 10,
          isFeatured: idx === 0,
        })
      );

      const stale = staleCatalogCache.get(cacheKey);
      const usedStaleCache =
        finalItems.length === 0 && Boolean(stale && Date.now() < stale.expiresAt && stale.items.length > 0);

      const previous = sourceHealthReports.get(rawSource);
      const report = detectSourceDrift({
        source: rawSource,
        label: adapter.label,
        defaultHost: adapter.defaultHost,
        activeHost,
        expected: adapter.expectedSignature,
        feedsTotal: feeds.length,
        feedsOk,
        feedsBlocked,
        feedsRedirected,
        detectedRedirectHost,
        itemCount: finalItems.length,
        itemsWithPoster,
        usedFallbackParser,
        usedStaleCache,
        latencyMs: Date.now() - startedAt,
        fingerprint: primaryFingerprint,
        previous: previous
          ? { itemCount: previous.itemCount, signatureHash: previous.signatureHash }
          : undefined,
      });

      if (!isCustomMirror) {
        sourceHealthReports.set(rawSource, report);
      }

      if (finalItems.length > 0) {
        setCached(catalogCache, cacheKey, finalItems, isCustomMirror ? 3 * 60 * 1000 : CATALOG_TTL_MS);
        staleCatalogCache.set(cacheKey, {
          expiresAt: Date.now() + CATALOG_STALE_TTL_MS,
          items: finalItems,
        });
        return finalItems;
      }

      // Serve last verified real catalog if upstream briefly blips/blocks
      if (usedStaleCache && stale) {
        return stale.items;
      }

      return [];
    } finally {
      catalogInflight.delete(cacheKey);
    }
  })();

  catalogInflight.set(cacheKey, job);
  return job;
}

export function getSourceHealthReport(sourceId: SourceId): SourceDriftReport | null {
  return sourceHealthReports.get(sourceId) ?? null;
}

export function getStoredSourceHealthSummary(): SourceHealthSummary {
  const reports: SourceDriftReport[] = SOURCE_IDS.map((id) => {
    const existing = sourceHealthReports.get(id);
    if (existing) return existing;
    const adapter = getSourceAdapter(id);
    return {
      source: id,
      label: adapter.label,
      defaultHost: adapter.defaultHost,
      activeHost: resolveActiveHostForSource(id),
      status: 'offline',
      itemCount: 0,
      posterCoverage: 0,
      feedsTotal: adapter.getFeeds(resolveActiveHostForSource(id)).length,
      feedsOk: 0,
      feedsBlocked: 0,
      feedsRedirected: 0,
      usedFallbackParser: false,
      usedStaleCache: false,
      lastCheckedAt: 0,
      latencyMs: 0,
      changes: ['لم يتم فحص هذا المصدر بعد — اضغط "فحص شامل الآن"'],
    };
  });
  return buildSourceHealthSummary(reports);
}

export async function runSourcesHealthCheck(
  mirrorOverrides?: Partial<Record<SourceId, string>>,
  forceRefresh = true
): Promise<SourceHealthSummary> {
  await Promise.all(
    SOURCE_IDS.map((id) =>
      fetchSourceCatalog(id, {
        mirrorHost: mirrorOverrides?.[id] ?? null,
        forceRefresh,
      })
    )
  );
  return getStoredSourceHealthSummary();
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

async function fetchEpisodesForSingleUrl(parsed: URL): Promise<{
  source: SourceId;
  seriesTitle?: string;
  posterUrl?: string;
  episodes: Episode[];
} | null> {
  const matched = resolveAdapterByHostname(parsed.hostname);
  if (!matched) return null;
  return matched.adapter.fetchEpisodes(parsed, matched.activeHost, createAdapterHelpers());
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
    const matched = resolveAdapterByHostname(parsed.hostname);
    if (!matched) {
      return { status: 400, body: { ok: false, servers: [], message: 'الفيديو غير متاح.' } };
    }

    const resolved = await matched.adapter.resolvePlayer(
      parsed,
      matched.activeHost,
      createAdapterHelpers()
    );
    const payload = {
      ok: resolved.ok,
      servers: resolved.servers,
      message: resolved.message,
    };
    if (payload.ok) setCached(playerCache, cacheKey, payload, 20 * 60 * 1000);
    return { status: 200, body: payload };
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
      candidates.slice(0, 8).map(async (cand, originalIndex) => {
        const safe = isPublicHttpUrl(cand.url);
        if (!safe) return null;
        let alive = false;
        const headers: Record<string, string> = {
          'User-Agent': cand.userAgent || pickBrowserUserAgent(),
          Accept: '*/*',
        };
        if (cand.referrer) headers.Referer = cand.referrer;
        const probeRes = await safePublicFetch(safe.toString(), {
          timeoutMs: 3200,
          maxRedirects: 3,
          headers,
        });
        if (probeRes) {
          const ct = probeRes.headers.get('content-type') || '';
          const sample = await readStreamProbeSample(probeRes, 512);
          alive = isValidStreamProbeResponse('hls', probeRes.status, ct, sample);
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

  try {
    const upstream = await safePublicFetch(targetUrl.toString(), {
      timeoutMs: 6500,
      maxRedirects: isTokenLogo ? 3 : 0,
      allowedHostname: isTokenLogo ? undefined : targetUrl.hostname,
      headers: {
        'User-Agent': pickBrowserUserAgent(),
        ...(isTokenLogo ? {} : { Referer: `https://${targetUrl.hostname}/` }),
        Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
      },
    });
    if (!upstream) {
      res.statusCode = 502;
      res.end();
      return;
    }
    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    if (!upstream.ok || !contentType.startsWith('image/')) {
      void upstream.body?.cancel().catch(() => {});
      res.statusCode = 404;
      res.end();
      return;
    }
    const contentLength = Number(upstream.headers.get('content-length') || '0');
    if (contentLength > 4_000_000) {
      void upstream.body?.cancel().catch(() => {});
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
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(buf);
  } catch {
    res.statusCode = 502;
    res.end();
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

  try {
    const headers: Record<string, string> = {
      'User-Agent': entry.a || pickBrowserUserAgent(),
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
    if (typeof rangeHeader === 'string' && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
      headers.Range = rangeHeader.trim();
    }

    const upstream = await safePublicFetch(safeTarget.toString(), {
      timeoutMs: 15000,
      maxRedirects: 4,
      headers,
    });
    if (!upstream) {
      res.statusCode = 502;
      res.end();
      return;
    }

    if (!upstream.ok && upstream.status !== 206) {
      void upstream.body?.cancel().catch(() => {});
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
