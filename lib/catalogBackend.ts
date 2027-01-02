import crypto from 'crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'http';
import {
  deduplicateCatalogSeries,
  decodeKrmziPostServers,
  extractDailymotionVideoId,
  extractDirectStreamUrl,
  extractEpisodeNumberFromTitle,
  extractGenericPlayableServers,
  extractGenericSeriesOrMovieFromHtml,
  extractRootSeriesName,
  extractSeasonNumberFromTitle,
  extractSeriesTitleFromEpisode,
  groupEpisodesIntoSeasons,
  hasExplicitEpisodeNumber,
  makeSeriesLookupKey,
  mergeEpisodesAcrossSources,
  normalizeArabicSearch,
  parseBingSearchUrls,
  parseDuckDuckGoLiteUrls,
  parseDuckDuckGoSearchUrls,
  parseExternalHtmlCatalog,
  parseKrmzeSeriesEpisodes,
  parseKrmziSeriesEpisodes,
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
  detectIncompleteSeries,
  detectSourceDrift,
  validateMirrorHostname,
  type HtmlStructureFingerprint,
  type IncompleteSeriesReport,
  type SourceDriftReport,
  type SourceHealthSummary,
} from './sourceDriftDetector.js';
import type { Episode, MediaItem, PlaybackServer, Season, SourceId } from '../src/types/media';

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
const autoAdoptedMirrors = new Map<SourceId, string>();
const AUTO_CONFIG_FILENAME = 'sources-auto-config.json';

export type CustomSourceTemplate = 'auto' | 'larozaa' | 'krmze' | 'krmzi';

export function isValidCustomSourceTemplate(value: unknown): value is CustomSourceTemplate {
  return value === 'auto' || value === 'larozaa' || value === 'krmze' || value === 'krmzi';
}

const customSourceHosts = new Map<string, CustomSourceTemplate>();
const MAX_CUSTOM_SOURCE_HOSTS = 20;

const discoveredExternalHosts = new Map<string, number>();
const MAX_DISCOVERED_EXTERNAL_HOSTS = 60;
const DISCOVERED_EXTERNAL_TTL_MS = 2 * 60 * 60 * 1000;

export async function registerDiscoveredExternalHost(rawHost: string): Promise<string | null> {
  const validHost = validateMirrorHostname(rawHost);
  if (!validHost) return null;
  const isPublic = await assertResolvesToPublicIp(validHost);
  if (!isPublic) return null;
  if (!discoveredExternalHosts.has(validHost) && discoveredExternalHosts.size >= MAX_DISCOVERED_EXTERNAL_HOSTS) {
    const oldest = discoveredExternalHosts.keys().next().value;
    if (oldest) discoveredExternalHosts.delete(oldest);
  }
  discoveredExternalHosts.set(validHost, Date.now() + DISCOVERED_EXTERNAL_TTL_MS);
  return validHost;
}

function isDiscoveredExternalHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase();
  const expiresAt = discoveredExternalHosts.get(clean);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    discoveredExternalHosts.delete(clean);
    return false;
  }
  return true;
}

export function registerCustomSourceHost(rawHost: string, template: CustomSourceTemplate = 'auto'): string | null {
  const validHost = validateMirrorHostname(rawHost);
  if (!validHost) return null;
  if (!customSourceHosts.has(validHost) && customSourceHosts.size >= MAX_CUSTOM_SOURCE_HOSTS) {
    const oldest = customSourceHosts.keys().next().value;
    if (oldest) customSourceHosts.delete(oldest);
  }
  customSourceHosts.set(validHost, template);
  return validHost;
}

export function getRegisteredCustomSourceHosts(): Record<string, CustomSourceTemplate> {
  return Object.fromEntries(customSourceHosts.entries());
}

function getAutoConfigPath(): string {
  const baseDir = path.resolve(process.cwd());
  const resolved = path.resolve(baseDir, AUTO_CONFIG_FILENAME);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid auto-config path');
  }
  return resolved;
}

export function loadAutoAdoptedMirrorsFromDisk(): Record<string, string> {
  try {
    const filePath = getAutoConfigPath();
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as {
      mirrors?: Record<string, unknown>;
      customHosts?: Record<string, unknown>;
    };
    const mirrors = parsed?.mirrors;
    if (mirrors && typeof mirrors === 'object') {
      for (const id of SOURCE_IDS) {
        const val = mirrors[id];
        const valid = typeof val === 'string' ? validateMirrorHostname(val) : null;
        if (valid) {
          autoAdoptedMirrors.set(id, valid);
          const adapter = SOURCE_ADAPTERS[id];
          ALLOWED_SOURCES[id] = {
            label: adapter.label,
            host: valid,
            feeds: adapter.getFeeds(valid),
          };
        }
      }
    }
    const customHosts = parsed?.customHosts;
    if (customHosts && typeof customHosts === 'object') {
      for (const [host, tpl] of Object.entries(customHosts).slice(0, MAX_CUSTOM_SOURCE_HOSTS)) {
        const safeTpl: CustomSourceTemplate = isValidCustomSourceTemplate(tpl) ? tpl : 'auto';
        registerCustomSourceHost(host, safeTpl);
      }
    }
  } catch {
    // Soft fail when running in read-only/stateless environments without an auto-config file
  }
  return Object.fromEntries(autoAdoptedMirrors.entries());
}

export function saveAutoAdoptedMirrorsToDisk(): boolean {
  try {
    const filePath = getAutoConfigPath();
    const mirrors: Partial<Record<SourceId, string>> = {};
    for (const [id, host] of autoAdoptedMirrors.entries()) {
      const valid = validateMirrorHostname(host);
      if (valid) mirrors[id] = valid;
    }
    const customHosts: Record<string, CustomSourceTemplate> = {};
    for (const [host, tpl] of customSourceHosts.entries()) {
      const valid = validateMirrorHostname(host);
      if (valid) customHosts[valid] = tpl;
    }
    const payload = {
      updatedAt: new Date().toISOString(),
      mirrors,
      ...(Object.keys(customHosts).length > 0 ? { customHosts } : {}),
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function getAutoAdoptedMirrors(): Partial<Record<SourceId, string>> {
  const out: Partial<Record<SourceId, string>> = {};
  for (const [id, host] of autoAdoptedMirrors.entries()) {
    out[id] = host;
  }
  return out;
}

function getEffectiveMirrorMap(): Partial<Record<SourceId, string>> {
  return getAutoAdoptedMirrors();
}

function resolveEffectiveHost(sourceId: SourceId, explicitMirror?: string | null): string {
  const validatedExplicit = explicitMirror ? validateMirrorHostname(explicitMirror) : null;
  if (validatedExplicit) return validatedExplicit;

  const autoHost = autoAdoptedMirrors.get(sourceId);
  if (autoHost) {
    const validAuto = validateMirrorHostname(autoHost);
    if (validAuto) return validAuto;
  }

  return resolveActiveHostForSource(sourceId);
}

// Softly restore previously auto-adopted mirrors at module initialization
loadAutoAdoptedMirrorsFromDisk();

function getTrustedConfiguredHosts(): Set<string> {
  const hosts = new Set<string>(DEFAULT_ALLOWED_HOSTS);
  for (const id of SOURCE_IDS) {
    hosts.add(resolveEffectiveHost(id));
  }
  for (const customHost of customSourceHosts.keys()) {
    hosts.add(customHost);
  }
  const now = Date.now();
  for (const [extHost, expiresAt] of discoveredExternalHosts.entries()) {
    if (now <= expiresAt) {
      hosts.add(extHost);
    } else {
      discoveredExternalHosts.delete(extHost);
    }
  }
  return hosts;
}

export function computeServerPriorityScore(params: {
  type: 'hls' | 'mp4' | 'iframe' | 'video';
  hasMultiQuality?: boolean;
  latencyMs?: number;
  verified?: boolean;
}): number {
  let score = 100;
  if (params.type === 'hls') {
    score = params.hasMultiQuality ? 1000 : 700;
  } else if (params.type === 'mp4' || params.type === 'video') {
    score = 400;
  }
  if (params.verified) score += 50;
  if (typeof params.latencyMs === 'number' && Number.isFinite(params.latencyMs) && params.latencyMs > 0) {
    score -= Math.min(Math.round(params.latencyMs / 25), 250);
  }
  return score;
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
  const toProbe = candidates.slice(0, 8);
  const results = await Promise.all(
    toProbe.map(async (srv) => {
      try {
        const html = await fetchEmbedPage(srv.embedUrl, upstreamReferer, 5000);
        if (!html) return null;
        const stream = extractDirectStreamUrl(html);
        if (!stream || !isPublicHttpUrl(stream.url)) return null;
        const embedOrigin = new URL(srv.embedUrl).origin + '/';
        const probeStarted = Date.now();
        const checkRes = await safePublicFetch(stream.url, {
          timeoutMs: 4200,
          maxRedirects: 3,
          headers: {
            'User-Agent': pickBrowserUserAgent(),
            Referer: embedOrigin,
            Range: stream.kind === 'mp4' ? 'bytes=0-1024' : 'bytes=0-8192',
          },
        });
        const latencyMs = Math.max(1, Date.now() - probeStarted);
        if (!checkRes) return null;
        const ct = checkRes.headers.get('content-type') || '';
        const sample = await readStreamProbeSample(checkRes, stream.kind === 'hls' ? 4096 : 1024);
        if (!isValidStreamProbeResponse(stream.kind, checkRes.status, ct, sample)) {
          return null;
        }
        const hasMultiQuality =
          stream.kind === 'hls' && /#EXT-X-STREAM-INF/i.test(sample);
        const priorityScore = computeServerPriorityScore({
          type: stream.kind,
          hasMultiQuality,
          latencyMs,
          verified: true,
        });
        const token = issueStreamToken(stream.url, embedOrigin);
        return {
          embedUrl: `/api/hls-proxy?t=${encodeURIComponent(token)}`,
          type: stream.kind,
          latencyMs,
          hasMultiQuality,
          priorityScore,
          verified: true,
        };
      } catch {
        return null;
      }
    })
  );

  const ranked = results
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => b.priorityScore - a.priorityScore || a.latencyMs - b.latencyMs);

  return ranked.map((item, idx) => {
    const num = idx + 1;
    return {
      id: `native-${num}`,
      label: `سيرفر ${toArabicDigits(num)}`,
      embedUrl: item.embedUrl,
      type: item.type,
      latencyMs: item.latencyMs,
      hasMultiQuality: item.hasMultiQuality,
      priorityScore: item.priorityScore,
      verified: item.verified,
    };
  });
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
  allowAutoAdopt?: boolean;
}

export async function fetchSourceCatalog(
  rawSource: SourceId,
  options: FetchCatalogOptions = {}
): Promise<MediaItem[]> {
  const adapter = getSourceAdapter(rawSource);
  const allowAutoAdopt = options.allowAutoAdopt !== false;
  const effectiveDefaultHost = resolveEffectiveHost(rawSource);
  const activeHost = resolveEffectiveHost(rawSource, options.mirrorHost);
  const isCustomMirror = activeHost !== effectiveDefaultHost;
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

      // Single-level safe auto-adoption when upstream redirects to a verified public mirror
      if (
        allowAutoAdopt &&
        !isCustomMirror &&
        finalItems.length === 0 &&
        detectedRedirectHost &&
        detectedRedirectHost.toLowerCase() !== activeHost.toLowerCase()
      ) {
        const candidateHost = validateMirrorHostname(detectedRedirectHost);
        if (candidateHost && (await assertResolvesToPublicIp(candidateHost))) {
          const adoptedItems = await fetchSourceCatalog(rawSource, {
            mirrorHost: candidateHost,
            forceRefresh: true,
            allowAutoAdopt: false,
          });
          if (adoptedItems.length > 0) {
            autoAdoptedMirrors.set(rawSource, candidateHost);
            ALLOWED_SOURCES[rawSource] = {
              label: adapter.label,
              host: candidateHost,
              feeds: adapter.getFeeds(candidateHost),
            };
            saveAutoAdoptedMirrorsToDisk();

            const adoptedPosters = adoptedItems.filter((item) => Boolean(item.posterUrl)).length;
            const adoptedReport = detectSourceDrift({
              source: rawSource,
              label: adapter.label,
              defaultHost: adapter.defaultHost,
              activeHost: candidateHost,
              expected: adapter.expectedSignature,
              feedsTotal: feeds.length,
              feedsOk: Math.max(1, feeds.length),
              feedsBlocked: 0,
              feedsRedirected: 0,
              itemCount: adoptedItems.length,
              itemsWithPoster: adoptedPosters,
              usedFallbackParser: false,
              usedStaleCache: false,
              latencyMs: Date.now() - startedAt,
            });
            adoptedReport.autoAdopted = true;
            adoptedReport.adoptedMirrorHost = candidateHost;
            adoptedReport.detectedRedirectHost = candidateHost;
            adoptedReport.changes.unshift(
              `تم اعتماد النطاق الجديد تلقائياً بعد التحقق: ${candidateHost}`
            );
            sourceHealthReports.set(rawSource, adoptedReport);

            setCached(catalogCache, cacheKey, adoptedItems, CATALOG_TTL_MS);
            staleCatalogCache.set(cacheKey, {
              expiresAt: Date.now() + CATALOG_STALE_TTL_MS,
              items: adoptedItems,
            });
            return adoptedItems;
          }
        }
      }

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

      if (usedFallbackParser && finalItems.length > 0) {
        report.autoAdopted = true;
        report.adoptedLayout = 'generic-fallback';
        report.changes.unshift('تم اعتماد بنية الصفحة الاحتياطية تلقائياً واستخراج الأعمال الحقيقية');
      }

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

export function getStoredSourceHealthSummary(
  incompleteSeries?: IncompleteSeriesReport[]
): SourceHealthSummary {
  const reports: SourceDriftReport[] = SOURCE_IDS.map((id) => {
    const existing = sourceHealthReports.get(id);
    if (existing) return existing;
    const adapter = getSourceAdapter(id);
    const activeHost = resolveEffectiveHost(id);
    return {
      source: id,
      label: adapter.label,
      defaultHost: adapter.defaultHost,
      activeHost,
      status: 'offline',
      itemCount: 0,
      posterCoverage: 0,
      feedsTotal: adapter.getFeeds(activeHost).length,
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
  return buildSourceHealthSummary(reports, Date.now(), {
    autoAdoptedMirrors: getAutoAdoptedMirrors(),
    incompleteSeries,
  });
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

function buildGenericExternalAdapter(activeHost: string): ReturnType<typeof getSourceAdapter> {
  const baseAdapter = getSourceAdapter('lazora');
  return {
    ...baseAdapter,
    defaultHost: activeHost,
    fetchEpisodes: async (parsedUrl, host, helpers) => {
      const origin = `https://${host}/`;
      const html = await helpers.fetchFeedHtml(parsedUrl.toString(), host, origin, 8000);
      if (!html) return null;

      if (html.includes('kz-card')) {
        const kz = parseKrmzeSeriesEpisodes(html, parsedUrl.toString());
        if (kz.episodes.length > 0) {
          return { source: 'krmze', seriesTitle: kz.seriesTitle, posterUrl: kz.posterUrl, episodes: kz.episodes };
        }
      }
      if (html.includes('block-post')) {
        const km = parseKrmziSeriesEpisodes(html, parsedUrl.toString());
        if (km.episodes.length > 0) {
          return { source: 'krmzi', seriesTitle: km.seriesTitle, posterUrl: km.posterUrl, episodes: km.episodes };
        }
      }
      const generic = extractGenericSeriesOrMovieFromHtml(html, parsedUrl.toString());
      return {
        source: 'larozaa',
        seriesTitle: generic.title,
        posterUrl: generic.posterUrl,
        episodes: generic.episodes.map((e) => e.episode),
      };
    },
    resolvePlayer: async (parsedUrl, host, helpers) => {
      const origin = `https://${host}/`;
      const pageUrl = parsedUrl.toString();

      // Native Dailymotion video metadata resolution (returns verified direct HLS + embed fallback)
      const dmVideoId = extractDailymotionVideoId(pageUrl);
      if (dmVideoId) {
        try {
          const metaRes = await safePublicFetch(
            `https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(dmVideoId)}`,
            {
              timeoutMs: 6500,
              maxRedirects: 2,
              headers: {
                'User-Agent': pickBrowserUserAgent(),
                Referer: 'https://www.dailymotion.com/',
                Accept: 'application/json,*/*;q=0.8',
              },
            }
          );
          const dmServers: PlaybackServer[] = [];
          if (metaRes && metaRes.ok) {
            const metaJson = (await metaRes.json().catch(() => null)) as {
              qualities?: Record<string, Array<{ type?: string; url?: string }>>;
              error?: unknown;
            } | null;
            const autoList = metaJson?.qualities?.auto;
            const hlsUrl = Array.isArray(autoList)
              ? autoList.find((q) => typeof q?.url === 'string' && isPublicHttpUrl(q.url))?.url
              : undefined;
            if (hlsUrl) {
              const token = issueStreamToken(hlsUrl, 'https://www.dailymotion.com/');
              dmServers.push({
                id: 'dm-hls-1',
                label: 'سيرفر ١ (بث مباشر)',
                embedUrl: `/api/hls-proxy?t=${encodeURIComponent(token)}`,
                type: 'hls',
                verified: true,
                hasMultiQuality: true,
                priorityScore: 120,
              });
            }
          }
          dmServers.push({
            id: 'dm-embed-2',
            label: dmServers.length > 0 ? 'سيرفر ٢ (احتياطي)' : 'سيرفر ١',
            embedUrl: `https://www.dailymotion.com/embed/video/${encodeURIComponent(dmVideoId)}?autoplay=1`,
            type: 'iframe',
            verified: true,
            priorityScore: 70,
          });
          return { ok: true, servers: dmServers, message: 'جاهز للتشغيل.' };
        } catch {
          return {
            ok: true,
            servers: [
              {
                id: 'dm-embed-1',
                label: 'سيرفر ١',
                embedUrl: `https://www.dailymotion.com/embed/video/${encodeURIComponent(dmVideoId)}?autoplay=1`,
                type: 'iframe',
              },
            ],
            message: 'جاهز للتشغيل.',
          };
        }
      }

      const html = await helpers.fetchFeedHtml(pageUrl, host, origin, 7500);
      if (!html) {
        return { ok: false, servers: [], message: 'تعذّر الوصول إلى صفحة المشاهدة الخارجية حالياً.' };
      }

      const postParam = parsedUrl.searchParams.get('post');
      if (postParam) {
        const krmziServers = decodeKrmziPostServers(postParam);
        if (krmziServers.length > 0) {
          const native = await helpers.extractNativeStreams(krmziServers, origin);
          const best = native.length > 0 ? native : krmziServers;
          return { ok: true, servers: best, message: 'جاهز للتشغيل.' };
        }
      }

      let candidates = extractGenericPlayableServers(html, pageUrl);
      if (html.includes('play.php?vid=') || /serv/i.test(html)) {
        const larozaCandidates = parseLarozaaPlayServers(html);
        if (larozaCandidates.length > candidates.length) {
          candidates = larozaCandidates;
        }
      }

      if (candidates.length === 0) {
        const parsedPage = extractGenericSeriesOrMovieFromHtml(html, pageUrl);
        if (parsedPage.watchUrl) {
          const watchParsed = isAllowedUrlForHost(parsedPage.watchUrl, host);
          if (watchParsed) {
            const watchHtml = await helpers.fetchFeedHtml(watchParsed.toString(), host, pageUrl, 7500);
            if (watchHtml) {
              candidates = extractGenericPlayableServers(watchHtml, watchParsed.toString());
              if (candidates.length === 0) {
                candidates = parseLarozaaPlayServers(watchHtml);
              }
            }
          }
        }
      }

      if (candidates.length === 0) {
        return { ok: false, servers: [], message: 'لم يُعثر على سيرفر تشغيل متاح لهذا العمل.' };
      }

      const nativeServers = await helpers.extractNativeStreams(candidates, origin);
      const finalServers = nativeServers.length > 0 ? nativeServers : candidates;
      return {
        ok: finalServers.length > 0,
        servers: finalServers,
        message: finalServers.length > 0 ? 'جاهز للتشغيل.' : 'الفيديو غير متاح حالياً.',
      };
    },
  };
}

function resolveAdapterForAnyAllowedHost(hostname: string): {
  adapter: ReturnType<typeof getSourceAdapter>;
  activeHost: string;
} | null {
  const matched = resolveAdapterByHostname(hostname, getEffectiveMirrorMap());
  if (matched) return matched;
  const normalized = hostname.trim().toLowerCase();
  const customTpl = customSourceHosts.get(normalized);
  if (customTpl) {
    const sourceId: SourceId = customTpl === 'auto' ? 'lazora' : customTpl;
    return { adapter: getSourceAdapter(sourceId), activeHost: normalized };
  }
  if (isDiscoveredExternalHost(normalized)) {
    return { adapter: buildGenericExternalAdapter(normalized), activeHost: normalized };
  }
  return null;
}

function extractTrailingSeasonNumber(normTitle: string): number {
  const m = normTitle.match(/(?:الموسم|الجزء|season|s)\s*(\d{1,2})\s*$/i);
  if (m) return Number(m[1]) || 1;
  const trailing = normTitle.match(/\s(\d{1,2})\s*$/);
  if (trailing) {
    const n = Number(trailing[1]);
    if (n >= 2 && n <= 20) return n;
  }
  return 1;
}

export async function fetchCustomSourceCatalog(
  rawHost: string,
  template: CustomSourceTemplate = 'auto',
  persist = false
): Promise<{
  ok: boolean;
  host: string;
  template: CustomSourceTemplate;
  detectedTemplate: CustomSourceTemplate;
  itemCount: number;
  items: MediaItem[];
  message: string;
}> {
  const validHost = validateMirrorHostname(rawHost);
  if (!validHost) {
    return {
      ok: false,
      host: '',
      template,
      detectedTemplate: template,
      itemCount: 0,
      items: [],
      message: 'صيغة النطاق غير صالحة. أدخل نطاقاً فقط مثل example.com.',
    };
  }

  const isPublic = await assertResolvesToPublicIp(validHost);
  if (!isPublic) {
    return {
      ok: false,
      host: validHost,
      template,
      detectedTemplate: template,
      itemCount: 0,
      items: [],
      message: 'هذا النطاق لا يشير إلى موقع عام صالح.',
    };
  }

  const cacheKey = `custom-${validHost}-${template}`;
  if (!persist) {
    const cached = getCached<{
      ok: boolean;
      host: string;
      template: CustomSourceTemplate;
      detectedTemplate: CustomSourceTemplate;
      itemCount: number;
      items: MediaItem[];
      message: string;
    }>(catalogCache, cacheKey);
    if (cached) return cached;
  }

  const candidatePaths =
    template === 'krmze'
      ? ['/', '/episodes.php', '/series.php', '/movies.php']
      : template === 'krmzi'
        ? ['/', '/series-list/', '/series-list/page/2/']
        : template === 'larozaa'
          ? ['/main', '/episodes.php', '/all-series.php', '/movies.php', '/']
          : ['/', '/main', '/episodes.php', '/all-series.php', '/series.php', '/series-list/', '/movies.php'];

  const origin = `https://${validHost}/`;
  const fetchedPages = await Promise.all(
    candidatePaths.map(async (p) => {
      const url = `https://${validHost}${p}`;
      const diag = await fetchFeedHtmlWithDiagnostics(url, validHost, origin, 8000);
      return { url, path: p, html: diag.html };
    })
  );

  const okPages = fetchedPages.filter((p): p is { url: string; path: string; html: string } => Boolean(p.html));
  if (okPages.length === 0) {
    return {
      ok: false,
      host: validHost,
      template,
      detectedTemplate: template,
      itemCount: 0,
      items: [],
      message: 'تعذّر الوصول إلى صفحات هذا النطاق حالياً أو توجد حماية تمنع السحب.',
    };
  }

  const tryTemplate = (tpl: Exclude<CustomSourceTemplate, 'auto'>): MediaItem[] => {
    const adapter = getSourceAdapter(tpl);
    const out: MediaItem[] = [];
    for (const page of okPages) {
      const cat: 'series' | 'movie' = page.path.includes('movie') ? 'movie' : 'series';
      const parsed = adapter.parseCatalogFeed(
        page.html,
        page.url,
        cat,
        cat === 'movie' ? 'أفلام' : 'مسلسلات'
      );
      if (parsed.items.length > 0 && !parsed.usedFallbackParser) {
        out.push(...parsed.items);
      }
    }
    return out;
  };

  let detectedTemplate: CustomSourceTemplate = template;
  let rawItems: MediaItem[] = [];

  if (template === 'auto') {
    for (const candidateTpl of ['larozaa', 'krmze', 'krmzi'] as const) {
      const found = tryTemplate(candidateTpl);
      if (found.length > rawItems.length) {
        rawItems = found;
        detectedTemplate = candidateTpl;
      }
    }
  } else {
    rawItems = tryTemplate(template);
  }

  if (rawItems.length === 0) {
    const fallbackSource: SourceId = template === 'krmze' ? 'krmze' : template === 'krmzi' ? 'krmzi' : 'lazora';
    rawItems = okPages.flatMap((page) =>
      parseExternalHtmlCatalog(page.html, page.url, fallbackSource)
    );
    detectedTemplate = 'auto';
  }

  const deduped = deduplicateCatalogSeries(rawItems);
  const safeHostTag = validHost.replace(/[^a-z0-9]/gi, '-').slice(0, 28);
  const finalItems = deduped.map((item, idx) =>
    wrapProxyPoster({
      ...item,
      id: `custom-${safeHostTag}-${item.category}-${idx + 1}`,
      viewsScore: Math.max(40, 95 - (idx % 55)),
      isTrending: idx < 8,
      isFeatured: false,
    })
  );

  if (finalItems.length > 0) {
    registerCustomSourceHost(validHost, detectedTemplate);
    if (persist) {
      saveAutoAdoptedMirrorsToDisk();
    }
  }

  const result = {
    ok: finalItems.length > 0,
    host: validHost,
    template,
    detectedTemplate,
    itemCount: finalItems.length,
    items: finalItems,
    message:
      finalItems.length > 0
        ? `تم سحب ${toArabicDigits(finalItems.length)} عمل بنجاح من ${validHost}.`
        : 'تم الوصول إلى الموقع لكن لم يُعثر على بطاقات أعمال متوافقة.',
  };

  if (result.ok) {
    setCached(catalogCache, cacheKey, result, CATALOG_TTL_MS);
  }
  return result;
}

async function fetchEpisodesForSingleUrl(parsed: URL): Promise<{
  source: SourceId;
  seriesTitle?: string;
  posterUrl?: string;
  episodes: Episode[];
} | null> {
  const matched = resolveAdapterForAnyAllowedHost(parsed.hostname);
  if (!matched) return null;
  return matched.adapter.fetchEpisodes(parsed, matched.activeHost, createAdapterHelpers());
}

export async function findCrossSourceEpisodesForTitle(
  rawTitle: string,
  excludeUrls: string[] = []
): Promise<{
  matchedSources: SourceId[];
  results: Array<{
    source: SourceId;
    seriesTitle?: string;
    posterUrl?: string;
    episodes: Episode[];
  }>;
}> {
  const targetRoot = normalizeArabicSearch(extractSeriesTitleFromEpisode(rawTitle || ''));
  if (!targetRoot || targetRoot.length < 2) {
    return { matchedSources: [], results: [] };
  }
  const targetSeason = extractTrailingSeasonNumber(targetRoot);

  const excludedSet = new Set(excludeUrls.map((u) => u.trim()));

  // Gather cached catalogs first; fetch missing ones only when cache is empty
  const catalogs = await Promise.all(
    SOURCE_IDS.map(async (sourceId) => {
      const cached = getCached<MediaItem[]>(catalogCache, `cat-${sourceId}`);
      if (cached && cached.length > 0) return cached;
      const stale = staleCatalogCache.get(`cat-${sourceId}`);
      if (stale && stale.items.length > 0) return stale.items;
      return fetchSourceCatalog(sourceId).catch(() => [] as MediaItem[]);
    })
  );

  const matchingUrls: URL[] = [];
  const seenHosts = new Set<string>();

  for (const catalog of catalogs) {
    for (const item of catalog) {
      if (item.category !== 'series' || !item.externalUrl) continue;
      if (excludedSet.has(item.externalUrl)) continue;
      const candRoot = normalizeArabicSearch(extractSeriesTitleFromEpisode(item.title));
      if (!candRoot || candRoot.length < 2) continue;
      if (extractTrailingSeasonNumber(candRoot) !== targetSeason) continue;

      const isMatch =
        candRoot === targetRoot ||
        (targetRoot.length >= 4 && candRoot.includes(targetRoot)) ||
        (candRoot.length >= 4 && targetRoot.includes(candRoot));
      if (!isMatch) continue;

      const parsed = isAllowedCatalogUrl(item.externalUrl);
      if (!parsed || seenHosts.has(parsed.hostname)) continue;
      seenHosts.add(parsed.hostname);
      matchingUrls.push(parsed);
      if (matchingUrls.length >= 3) break;
    }
    if (matchingUrls.length >= 3) break;
  }

  if (matchingUrls.length === 0) {
    return { matchedSources: [], results: [] };
  }

  const fetched = await Promise.all(matchingUrls.map((u) => fetchEpisodesForSingleUrl(u)));
  const valid = fetched.filter(
    (r): r is NonNullable<typeof r> => Boolean(r && r.episodes.length > 0)
  );
  const matchedSources = Array.from(new Set(valid.map((r) => r.source)));
  return { matchedSources, results: valid };
}

export async function inspectAndRepairIncompleteSeries(
  items: MediaItem[],
  maxToCheck = 12
): Promise<IncompleteSeriesReport[]> {
  const candidates = detectIncompleteSeries(items, 3).slice(0, maxToCheck);
  if (candidates.length === 0) return [];

  const repairedReports = await Promise.all(
    candidates.map(async (entry) => {
      try {
        const res = await getSeriesEpisodesPayload(entry.externalUrl, [], entry.title);
        const body = res.body as {
          episodes?: Episode[];
          matchedSources?: SourceId[];
        };
        const foundCount = Array.isArray(body.episodes) ? body.episodes.length : entry.loadedEpisodes;
        return {
          ...entry,
          repairedEpisodes: foundCount,
          matchedSources: body.matchedSources,
          repaired: foundCount > entry.loadedEpisodes,
        };
      } catch {
        return entry;
      }
    })
  );

  return repairedReports;
}

export async function getSeriesEpisodesPayload(
  rawUrl: string,
  rawAltUrls: string[] = [],
  seriesTitleHint = ''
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

  const normalizedHint = seriesTitleHint.trim().slice(0, 120);
  const cacheKey = `${targetUrls
    .map((u) => u.toString())
    .sort()
    .join('|')}::${normalizeArabicSearch(normalizedHint)}`;
  const cached = getCached<Record<string, unknown>>(episodesCache, cacheKey);
  if (cached) return { status: 200, body: cached };

  try {
    const results = await Promise.all(targetUrls.map((u) => fetchEpisodesForSingleUrl(u)));
    const validResults = results.filter(
      (r): r is NonNullable<typeof r> => Boolean(r && r.episodes.length > 0)
    );

    let allSourcesResults = [...validResults];
    let mergedEpisodes = mergeEpisodesAcrossSources(
      allSourcesResults.map((r) => ({ source: r.source, episodes: r.episodes }))
    );

    const minEp = mergedEpisodes.length > 0 ? mergedEpisodes[0].number : 0;
    const maxEp = mergedEpisodes.length > 0 ? mergedEpisodes[mergedEpisodes.length - 1].number : 0;
    const hasOpeningGap = minEp > 1 && mergedEpisodes.length < 30;
    const hasMiddleGap = maxEp - mergedEpisodes.length >= 2 && mergedEpisodes.length < 60;

    // Automatically search across all other sources when a series has few episodes, missing opening episodes, or gaps
    let crossMatchedSources: SourceId[] = [];
    if (mergedEpisodes.length <= 2 || hasOpeningGap || hasMiddleGap) {
      const searchTitle =
        normalizedHint || validResults.find((r) => r.seriesTitle)?.seriesTitle || '';
      if (searchTitle.length >= 2) {
        const cross = await findCrossSourceEpisodesForTitle(
          searchTitle,
          targetUrls.map((u) => u.toString())
        );
        if (cross.results.length > 0) {
          crossMatchedSources = cross.matchedSources;
          allSourcesResults = [...allSourcesResults, ...cross.results];
          mergedEpisodes = mergeEpisodesAcrossSources(
            allSourcesResults.map((r) => ({ source: r.source, episodes: r.episodes }))
          );
        }
      }
    }

    if (mergedEpisodes.length === 0) {
      return {
        status: 200,
        body: { ok: false, episodes: [], message: 'لا تتوفر حلقات إضافية حالياً.' },
      };
    }

    const bestPosterRaw = allSourcesResults.find((r) => r.posterUrl)?.posterUrl;
    const proxiedPoster = proxyPosterUrl(bestPosterRaw);
    const bestTitle = allSourcesResults.find((r) => r.seriesTitle)?.seriesTitle || normalizedHint || undefined;

    const proxiedEpisodes: Episode[] = mergedEpisodes.map((ep) => ({
      ...ep,
      thumbnail: proxyPosterUrl(ep.thumbnail) || proxiedPoster,
    }));

    const allMatchedSources = Array.from(
      new Set([...allSourcesResults.map((r) => r.source), ...crossMatchedSources])
    );

    const payload = {
      ok: proxiedEpisodes.length > 0,
      seriesTitle: bestTitle,
      posterUrl: proxiedPoster,
      episodes: proxiedEpisodes,
      ...(allMatchedSources.length > 0 ? { matchedSources: allMatchedSources } : {}),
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

export interface FullScrapedSeriesResult {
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

function decodeBasicHtmlEntitiesServer(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function stripTagsServer(input: string): string {
  return decodeBasicHtmlEntitiesServer(input.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractRawVideoCardsFromSearchHtml(
  html: string,
  pageUrl: string,
  sourceId: SourceId
): Array<{
  title: string;
  url: string;
  posterUrl?: string;
  source: SourceId;
  isSeriesHub: boolean;
}> {
  const out: Array<{
    title: string;
    url: string;
    posterUrl?: string;
    source: SourceId;
    isSeriesHub: boolean;
  }> = [];
  const seen = new Set<string>();

  const anchorRe = /<a\b([^>]*href=["']([^"']+)["'][^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html)) !== null && out.length < 220) {
    const attrs = m[1];
    const rawHref = m[2];
    const inner = m[3];

    if (!/(?:watch\.php\?vid=|video\.php\?vid=|series\.php\?s=|\/series\/|\/episode\/)/i.test(rawHref)) {
      continue;
    }

    let absUrl: string;
    try {
      const u = new URL(rawHref, pageUrl);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
      absUrl = u.toString();
    } catch {
      continue;
    }

    if (seen.has(absUrl)) continue;

    const titleAttr = attrs.match(/\btitle=["']([^"']{2,160})["']/i)?.[1];
    const imgAlt = inner.match(/\balt=["']([^"']{2,160})["']/i)?.[1];
    const hMatch = inner.match(/<(?:h[1-4]|span)[^>]*class=["'][^"']*(?:title|kz-t1)[^"']*["'][^>]*>([\s\S]*?)<\/(?:h[1-4]|span)>/i)?.[1];
    const rawTitle = stripTagsServer(titleAttr || hMatch || imgAlt || inner);
    if (!rawTitle || rawTitle.length < 3) continue;
    if (/(?:قريباً|قريبا|برومو|اعلان|إعلان|trailer|promo|teaser)/i.test(rawTitle)) continue;

    const imgSrc = inner.match(/<img\b[^>]*?(?:data-original-thumbnail|data-src|src)=["']([^"']+)["']/i)?.[1];
    const bgSrc = inner.match(/background-image\s*:\s*url\(\s*["']?([^"')]+)["']?\s*\)/i)?.[1];
    const rawImg = imgSrc || bgSrc;
    let posterUrl: string | undefined;
    if (rawImg && !/(logo|icon|favicon|avatar|placeholder)/i.test(rawImg)) {
      try {
        const pu = new URL(rawImg, pageUrl);
        if (pu.protocol === 'https:' || pu.protocol === 'http:') {
          posterUrl = pu.toString();
        }
      } catch {
        posterUrl = undefined;
      }
    }

    const isSeriesHub = /(?:series\.php\?s=|\/series\/)/i.test(absUrl);
    seen.add(absUrl);
    out.push({ title: rawTitle, url: absUrl, posterUrl, source: sourceId, isSeriesHub });
  }

  return out;
}

function queryMatchesRoot(targetQueryKey: string, candidateTitle: string): number {
  const candKey = makeSeriesLookupKey(candidateTitle);
  if (!candKey || !targetQueryKey) return 0;
  if (candKey === targetQueryKey) return 100;
  if (candKey.startsWith(targetQueryKey + ' ') || candKey.startsWith(targetQueryKey)) return 85;
  const qTokens = targetQueryKey.split(' ').filter((t) => t.length >= 2);
  if (qTokens.length > 0 && qTokens.every((t) => candKey.includes(t))) {
    return 70;
  }
  if (targetQueryKey.length >= 4 && candKey.includes(targetQueryKey)) return 65;
  return 0;
}

export interface SearchAndScrapeOptions {
  includeExternalWeb?: boolean;
  includeMovies?: boolean;
  forceExternalWeb?: boolean;
}

/**
 * Searches all built-in, admin-registered custom sources, and external web streaming sites by name,
 * follows pagination & multi-season series pages, and groups all seasons/episodes cleanly.
 */
export async function searchAndScrapeFullSeries(
  rawQuery: string,
  options: SearchAndScrapeOptions = {}
): Promise<{
  ok: boolean;
  query: string;
  results: FullScrapedSeriesResult[];
  searchedSources: string[];
  message: string;
}> {
  const query = rawQuery.trim().replace(/\s+/g, ' ').slice(0, 80);
  const queryKey = makeSeriesLookupKey(query);
  if (query.length < 2 || queryKey.length < 2) {
    return {
      ok: false,
      query,
      results: [],
      searchedSources: [],
      message: 'يرجى كتابة اسم مسلسل من حرفين على الأقل.',
    };
  }

  const includeExternalWeb = options.includeExternalWeb !== false;
  const includeMovies = options.includeMovies !== false;
  const forceExternalWeb = options.forceExternalWeb === true;
  const encoded = encodeURIComponent(query);
  const helpers = createAdapterHelpers();
  const searchedSources: string[] = [];

  type RawBucketEntry = {
    source: SourceId;
    category: 'series' | 'movie';
    seasonNumber: number;
    episode: Episode;
    rootTitle: string;
    posterUrl?: string;
    seriesUrl?: string;
    matchScore: number;
    isExternalDiscovery?: boolean;
    externalDomain?: string;
  };

  const collected: RawBucketEntry[] = [];
  const coveredHosts = new Set<string>();

  const searchHostTask = async (
    sourceId: SourceId,
    activeHost: string,
    template: 'larozaa' | 'krmze' | 'krmzi'
  ): Promise<void> => {
    const origin = `https://${activeHost}/`;
    searchedSources.push(activeHost);
    coveredHosts.add(activeHost.toLowerCase());

    try {
      if (template === 'larozaa') {
        const firstUrl = `${origin}search.php?keywords=${encoded}`;
        const firstDiag = await fetchFeedHtmlWithDiagnostics(firstUrl, activeHost, origin, 8500);
        if (!firstDiag.html) return;

        const pageUrls = new Set<string>([firstUrl]);
        const pageRe = /search\.php\?[^"'<>]*\bpage=([2-9])\b/gi;
        let pm: RegExpExecArray | null;
        while ((pm = pageRe.exec(firstDiag.html)) !== null && pageUrls.size < 8) {
          pageUrls.add(`${origin}search.php?keywords=${encoded}&page=${pm[1]}`);
        }

        const extraUrls = Array.from(pageUrls).slice(1);
        const extraHtmls = await Promise.all(
          extraUrls.map((u) => fetchFeedHtmlWithDiagnostics(u, activeHost, firstUrl, 7500))
        );

        const allPages = [
          { url: firstUrl, html: firstDiag.html },
          ...extraHtmls
            .map((d, i) => ({ url: extraUrls[i], html: d.html || '' }))
            .filter((p) => p.html.length > 0),
        ];

        const seenEpUrls = new Set<string>();
        for (const page of allPages) {
          const cards = extractRawVideoCardsFromSearchHtml(page.html, page.url, sourceId);
          for (const card of cards) {
            if (seenEpUrls.has(card.url)) continue;
            const matchScore = queryMatchesRoot(queryKey, card.title);
            if (matchScore <= 0) continue;

            if (!hasExplicitEpisodeNumber(card.title)) {
              if (includeMovies && (/فيلم|movie|film/i.test(card.title) || matchScore >= 85)) {
                seenEpUrls.add(card.url);
                collected.push({
                  source: sourceId,
                  category: 'movie',
                  seasonNumber: 1,
                  rootTitle: cleanMovieRootTitle(card.title),
                  posterUrl: card.posterUrl,
                  seriesUrl: card.url,
                  matchScore,
                  episode: {
                    id: `srch-mov-${sourceId}-${seenEpUrls.size}`,
                    number: 1,
                    title: card.title,
                    description: 'فيلم كامل متاح للمشاهدة المباشرة.',
                    durationSec: 6300,
                    durationLabel: '١ س ٤٥ د',
                    thumbnail: card.posterUrl,
                    externalUrl: card.url,
                    subtitles: [],
                  },
                });
              }
              continue;
            }

            seenEpUrls.add(card.url);
            const normCardBase = makeSeriesLookupKey(card.title);
            const bareSeasonMatch = normCardBase.match(
              new RegExp(`^${queryKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(\\d{1,2})(?:\\s|$)`)
            );
            const seasonNumber = bareSeasonMatch
              ? Math.max(1, Math.min(30, Number(bareSeasonMatch[1])))
              : extractSeasonNumberFromTitle(card.title);
            const epNum = extractEpisodeNumberFromTitle(card.title, 0);
            if (epNum <= 0) continue;

            const rootTitle = bareSeasonMatch
              ? (query.startsWith('مسلسل') ? query : `مسلسل ${query}`)
              : extractRootSeriesName(card.title);
            collected.push({
              source: sourceId,
              category: 'series',
              seasonNumber,
              rootTitle,
              posterUrl: card.posterUrl,
              seriesUrl: card.url,
              matchScore,
              episode: {
                id: `srch-${sourceId}-s${seasonNumber}-ep-${epNum}`,
                number: epNum,
                title: card.title,
                description: `الحلقة ${toArabicDigits(epNum)} متاحة للمشاهدة المباشرة.`,
                durationSec: 2520,
                durationLabel: '٤٢ د',
                thumbnail: card.posterUrl,
                externalUrl: card.url,
                subtitles: [],
              },
            });
          }
        }
        return;
      }

      // krmze or krmzi: search page returns series/episode cards; follow series pages for full episode lists
      const searchUrl =
        template === 'krmzi'
          ? `${origin}search/${encoded}/`
          : `${origin}search.php?keywords=${encoded}`;
      const diag = await fetchFeedHtmlWithDiagnostics(searchUrl, activeHost, origin, 8500);
      if (!diag.html) return;

      const cards = extractRawVideoCardsFromSearchHtml(diag.html, searchUrl, sourceId);
      const adapter = getSourceAdapter(sourceId);
      const targetSeriesUrls: Array<{ url: URL; title: string; matchScore: number; posterUrl?: string }> = [];
      const seenUrls = new Set<string>();

      for (const card of cards) {
        const matchScore = queryMatchesRoot(queryKey, card.title);
        if (matchScore <= 0) continue;
        if (seenUrls.has(card.url)) continue;
        const parsed = isAllowedCatalogUrl(card.url);
        if (!parsed) continue;
        seenUrls.add(card.url);
        targetSeriesUrls.push({
          url: parsed,
          title: card.title,
          matchScore,
          posterUrl: card.posterUrl,
        });
        if (targetSeriesUrls.length >= 6) break;
      }

      const resolvedLists = await Promise.all(
        targetSeriesUrls.map(async (target) => {
          try {
            const res = await adapter.fetchEpisodes(target.url, activeHost, helpers);
            return { target, res };
          } catch {
            return { target, res: null };
          }
        })
      );

      for (const { target, res } of resolvedLists) {
        if (!res || res.episodes.length === 0) continue;
        const seasonTitle = res.seriesTitle || target.title;
        const seasonNumber = extractSeasonNumberFromTitle(seasonTitle);
        const rootTitle = extractRootSeriesName(seasonTitle);
        const bestPoster = res.posterUrl || target.posterUrl;
        for (const ep of res.episodes) {
          collected.push({
            source: sourceId,
            category: 'series',
            seasonNumber,
            rootTitle,
            posterUrl: bestPoster,
            seriesUrl: target.url.toString(),
            matchScore: target.matchScore,
            episode: ep,
          });
        }
      }
    } catch {
      // Skip failing host cleanly so other sources still succeed
    }
  };

  // Search all 4 built-in sources in parallel
  const tasks: Promise<void>[] = SOURCE_IDS.map((sid) => {
    const activeHost = resolveEffectiveHost(sid);
    const tpl: 'larozaa' | 'krmze' | 'krmzi' =
      sid === 'krmze' ? 'krmze' : sid === 'krmzi' ? 'krmzi' : 'larozaa';
    return searchHostTask(sid, activeHost, tpl);
  });

  // Also search up to 3 registered custom domains
  let customCount = 0;
  for (const [host, customTpl] of customSourceHosts.entries()) {
    if (customCount >= 3) break;
    customCount += 1;
    const tpl: 'larozaa' | 'krmze' | 'krmzi' =
      customTpl === 'krmze' ? 'krmze' : customTpl === 'krmzi' ? 'krmzi' : 'larozaa';
    const sid: SourceId = customTpl === 'auto' ? 'lazora' : customTpl;
    tasks.push(searchHostTask(sid, host, tpl));
  }

  await Promise.all(tasks);

  // Tier 2: Discover and pull from additional external streaming sites across the web
  // whenever built-in sources do not already have rich matches or forceExternalWeb is requested.
  const builtInStrongMatches = collected.filter((c) => c.matchScore >= 85).length;
  if (includeExternalWeb && (forceExternalWeb || builtInStrongMatches < 5)) {
    const dmTask = (async () => {
      try {
        const searchUrls = [
          `https://api.dailymotion.com/videos?search=${encodeURIComponent(`${query} الحلقة`)}&limit=45&fields=id,title,duration,thumbnail_720_url,url`,
        ];
        if (includeMovies) {
          searchUrls.push(
            `https://api.dailymotion.com/videos?search=${encodeURIComponent(`فيلم ${query}`)}&limit=12&fields=id,title,duration,thumbnail_720_url,url`
          );
        }
        const responses = await Promise.all(
          searchUrls.map((u) =>
            safePublicFetch(u, {
              timeoutMs: 6000,
              maxRedirects: 2,
              headers: {
                'User-Agent': pickBrowserUserAgent(),
                Accept: 'application/json',
              },
            })
          )
        );

        let registeredDm = false;
        const seenDmIds = new Set<string>();

        for (let rIdx = 0; rIdx < responses.length; rIdx++) {
          const res = responses[rIdx];
          if (!res || !res.ok) continue;
          const payload = (await res.json().catch(() => null)) as {
            list?: Array<{
              id?: string;
              title?: string;
              duration?: number;
              thumbnail_720_url?: string;
              url?: string;
            }>;
          } | null;
          const videos = Array.isArray(payload?.list) ? payload.list : [];
          for (const vid of videos) {
            const id = typeof vid.id === 'string' ? vid.id.trim() : '';
            const title = typeof vid.title === 'string' ? vid.title.trim() : '';
            const duration = Number(vid.duration || 0);
            if (!id || !title || seenDmIds.has(id)) continue;
            // Require >= 7 minutes to exclude trailers/shorts/promos
            if (duration < 420) continue;
            if (/(?:قريباً|قريبا|برومو|اعلان|إعلان|trailer|promo|teaser)/i.test(title)) continue;

            const matchScore = queryMatchesRoot(queryKey, title);
            if (matchScore <= 0) continue;

            if (!registeredDm) {
              const dmHost = await registerDiscoveredExternalHost('www.dailymotion.com');
              if (!dmHost) return;
              registeredDm = true;
              if (!searchedSources.includes('dailymotion.com')) {
                searchedSources.push('dailymotion.com');
              }
            }

            seenDmIds.add(id);
            const watchPageUrl = `https://www.dailymotion.com/video/${id}`;
            const thumb =
              typeof vid.thumbnail_720_url === 'string' && isPublicHttpUrl(vid.thumbnail_720_url)
                ? vid.thumbnail_720_url
                : undefined;

            const isSeriesEp = hasExplicitEpisodeNumber(title) || rIdx === 0;
            if (isSeriesEp && hasExplicitEpisodeNumber(title)) {
              const epNum = extractEpisodeNumberFromTitle(title, 0);
              if (epNum <= 0 || epNum > 1500) continue;
              const seasonNumber = extractSeasonNumberFromTitle(title);
              const rootTitle = extractRootSeriesName(title);
              const mins = Math.max(1, Math.round(duration / 60));

              collected.push({
                source: 'larozaa',
                category: 'series',
                seasonNumber,
                rootTitle,
                posterUrl: thumb,
                seriesUrl: watchPageUrl,
                matchScore,
                isExternalDiscovery: true,
                externalDomain: 'dailymotion.com',
                episode: {
                  id: `dm-${id}-s${seasonNumber}-ep-${epNum}`,
                  number: epNum,
                  title,
                  description: `الحلقة ${toArabicDigits(epNum)} متاحة للمشاهدة المباشرة.`,
                  durationSec: duration,
                  durationLabel: `${toArabicDigits(mins)} د`,
                  thumbnail: thumb,
                  externalUrl: watchPageUrl,
                  subtitles: [],
                },
              });
            } else if (includeMovies && rIdx === 1 && duration >= 2400 && /فيلم|كامل|movie|film/i.test(title)) {
              const rootTitle = cleanMovieRootTitle(title);
              const hours = Math.floor(duration / 3600);
              const mins = Math.round((duration % 3600) / 60);
              collected.push({
                source: 'larozaa',
                category: 'movie',
                seasonNumber: 1,
                rootTitle,
                posterUrl: thumb,
                seriesUrl: watchPageUrl,
                matchScore,
                isExternalDiscovery: true,
                externalDomain: 'dailymotion.com',
                episode: {
                  id: `dm-mov-${id}`,
                  number: 1,
                  title,
                  description: 'فيلم كامل متاح للمشاهدة المباشرة.',
                  durationSec: duration,
                  durationLabel: hours > 0 ? `${toArabicDigits(hours)} س ${toArabicDigits(mins)} د` : `${toArabicDigits(mins)} د`,
                  thumbnail: thumb,
                  externalUrl: watchPageUrl,
                  subtitles: [],
                },
              });
            }
          }
        }
      } catch {
        // Soft fail Dailymotion discovery
      }
    })();

    const webEnginesTask = (async () => {
      try {
        const searchTerms = encodeURIComponent(`${query} مسلسل حلقات مشاهدة`);
        let candidates: Array<{ title: string; url: string }> = [];

        // Engine 1: DuckDuckGo HTML
        const ddgRes = await safePublicFetch(`https://html.duckduckgo.com/html/?q=${searchTerms}`, {
          timeoutMs: 5500,
          maxRedirects: 2,
          headers: {
            'User-Agent': pickBrowserUserAgent(),
            Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
            'Accept-Language': 'ar,en;q=0.8',
          },
        });
        if (ddgRes && ddgRes.status === 200) {
          const ddgHtml = (await ddgRes.text()).slice(0, 450_000);
          candidates = parseDuckDuckGoSearchUrls(ddgHtml, 12);
        }

        // Engine 2: DuckDuckGo Lite + Bing HTML fallback if DDG HTML hit 202/empty
        if (candidates.length === 0) {
          const [liteRes, bingRes] = await Promise.all([
            safePublicFetch(`https://lite.duckduckgo.com/lite/?q=${searchTerms}`, {
              timeoutMs: 5500,
              maxRedirects: 2,
              headers: {
                'User-Agent': pickBrowserUserAgent(),
                Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
                'Accept-Language': 'ar,en;q=0.8',
              },
            }),
            safePublicFetch(`https://www.bing.com/search?q=${searchTerms}`, {
              timeoutMs: 5500,
              maxRedirects: 2,
              headers: {
                'User-Agent': pickBrowserUserAgent(),
                Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
                'Accept-Language': 'ar,en;q=0.8',
              },
            }),
          ]);

          if (liteRes && liteRes.status === 200) {
            const liteHtml = (await liteRes.text()).slice(0, 450_000);
            candidates.push(...parseDuckDuckGoLiteUrls(liteHtml, 10));
          }
          if (bingRes && bingRes.status === 200) {
            const bingHtml = (await bingRes.text()).slice(0, 500_000);
            candidates.push(...parseBingSearchUrls(bingHtml, 10));
          }
        }

        const freshCandidates: Array<{ title: string; url: string; host: string }> = [];
        for (const cand of candidates) {
          let host = '';
          try {
            host = new URL(cand.url).hostname.toLowerCase();
          } catch {
            continue;
          }
          if (!host || coveredHosts.has(host)) continue;
          const registeredHost = await registerDiscoveredExternalHost(host);
          if (!registeredHost) continue;
          coveredHosts.add(host);
          freshCandidates.push({ ...cand, host: registeredHost });
          if (freshCandidates.length >= 5) break;
        }

        await Promise.all(
          freshCandidates.map(async (cand) => {
            try {
              searchedSources.push(cand.host);
              const origin = `https://${cand.host}/`;
              const diag = await fetchFeedHtmlWithDiagnostics(cand.url, cand.host, origin, 6500);
              if (!diag.html) return;

              const generic = extractGenericSeriesOrMovieFromHtml(diag.html, cand.url);
              const candidateTitle = generic.title || cand.title || '';
              const matchScore = Math.max(
                queryMatchesRoot(queryKey, candidateTitle),
                queryMatchesRoot(queryKey, cand.title)
              );
              if (matchScore <= 0) return;

              let allGenericEps = [...generic.episodes];
              if (generic.seasonLinks.length > 0 && allGenericEps.length < 40) {
                const extraPages = await Promise.all(
                  generic.seasonLinks.slice(0, 2).map((sUrl) =>
                    fetchFeedHtmlWithDiagnostics(sUrl, cand.host, cand.url, 5500)
                  )
                );
                for (let idx = 0; idx < extraPages.length; idx++) {
                  const extraHtml = extraPages[idx].html;
                  if (!extraHtml) continue;
                  const extraParsed = extractGenericSeriesOrMovieFromHtml(
                    extraHtml,
                    generic.seasonLinks[idx]
                  );
                  allGenericEps = [...allGenericEps, ...extraParsed.episodes];
                }
              }

              if (allGenericEps.length === 0) return;

              // Verify playability for single-item external pages so info-only/dead aggregators don't appear
              if (allGenericEps.length === 1 && !generic.hasDirectServers) {
                let playable = false;
                const probeTarget = generic.watchUrl || allGenericEps[0].episode.externalUrl;
                if (probeTarget) {
                  const watchParsed = isAllowedUrlForHost(probeTarget, cand.host);
                  if (watchParsed) {
                    const watchHtml = await fetchFeedHtml(watchParsed.toString(), cand.host, cand.url, 5000);
                    if (watchHtml) {
                      const probeServers = extractGenericPlayableServers(watchHtml, watchParsed.toString());
                      playable = probeServers.length > 0 || parseLarozaaPlayServers(watchHtml).length > 0;
                    }
                  }
                }
                if (!playable) return;
              }

              const rootTitle =
                generic.category === 'movie'
                  ? cleanMovieRootTitle(candidateTitle)
                  : extractRootSeriesName(candidateTitle);

              for (const entry of allGenericEps) {
                collected.push({
                  source: 'larozaa',
                  category: generic.category,
                  seasonNumber: entry.seasonNumber,
                  rootTitle,
                  posterUrl: generic.posterUrl || entry.episode.thumbnail,
                  seriesUrl: cand.url,
                  matchScore,
                  isExternalDiscovery: true,
                  externalDomain: cand.host,
                  episode: entry.episode,
                });
              }
            } catch {
              // Ignore individual external host errors cleanly
            }
          })
        );
      } catch {
        // Soft fail external web discovery
      }
    })();

    await Promise.all([dmTask, webEnginesTask]);
  }

  // Group collected entries by normalized root series key + category so all seasons merge cleanly!
  const grouped = new Map<
    string,
    {
      title: string;
      category: 'series' | 'movie';
      posterUrl?: string;
      externalUrl?: string;
      matchScore: number;
      isExternalDiscovery?: boolean;
      externalDomain?: string;
      sources: Set<SourceId>;
      entries: Array<{ seasonNumber: number; source: SourceId; episode: Episode }>;
    }
  >();

  for (const item of collected) {
    const baseKey = makeSeriesLookupKey(item.rootTitle);
    if (!baseKey) continue;
    const key = `${item.category}:${baseKey}`;
    let bucket = grouped.get(key);
    if (!bucket) {
      const displayTitle =
        item.category === 'movie'
          ? item.rootTitle.startsWith('فيلم')
            ? item.rootTitle
            : `فيلم ${item.rootTitle}`
          : item.rootTitle.startsWith('مسلسل')
            ? item.rootTitle
            : `مسلسل ${item.rootTitle}`;
      bucket = {
        title: displayTitle,
        category: item.category,
        posterUrl: item.posterUrl,
        externalUrl: item.seriesUrl,
        matchScore: item.matchScore,
        isExternalDiscovery: item.isExternalDiscovery,
        externalDomain: item.externalDomain,
        sources: new Set<SourceId>(),
        entries: [],
      };
      grouped.set(key, bucket);
    }
    bucket.matchScore = Math.max(bucket.matchScore, item.matchScore);
    if (!bucket.posterUrl && item.posterUrl) bucket.posterUrl = item.posterUrl;
    if (!bucket.externalUrl && item.seriesUrl) bucket.externalUrl = item.seriesUrl;
    if (!item.isExternalDiscovery) {
      bucket.isExternalDiscovery = false;
    }
    bucket.sources.add(item.source);
    bucket.entries.push({
      seasonNumber: item.seasonNumber,
      source: item.source,
      episode: item.episode,
    });
  }

  const results: FullScrapedSeriesResult[] = [];
  for (const [key, bucket] of grouped.entries()) {
    const rawSeasons =
      bucket.category === 'movie'
        ? [
            {
              number: 1,
              label: 'الفيلم كامل',
              episodes: [bucket.entries[0].episode],
            },
          ]
        : groupEpisodesIntoSeasons(bucket.entries);
    if (rawSeasons.length === 0) continue;

    const proxiedPoster = proxyPosterUrl(bucket.posterUrl);
    const seasons: Season[] = rawSeasons.map((s) => ({
      ...s,
      episodes: s.episodes.map((ep) => ({
        ...ep,
        thumbnail: proxyPosterUrl(ep.thumbnail) || proxiedPoster,
      })),
    }));

    const episodesCount = seasons.reduce((acc, s) => acc + s.episodes.length, 0);
    const latestEpisodeNumber = seasons.reduce(
      (acc, s) =>
        Math.max(
          acc,
          s.episodes.reduce((m, e) => (e.number > m ? e.number : m), 0)
        ),
      0
    );
    const matchedSources = Array.from(bucket.sources);

    results.push({
      key,
      title: bucket.title,
      category: bucket.category,
      genre:
        bucket.category === 'movie'
          ? 'أفلام'
          : matchedSources.includes('krmze') || matchedSources.includes('krmzi')
            ? 'دراما تركية'
            : 'دراما عربية',
      year: new Date().getFullYear(),
      posterUrl: proxiedPoster,
      description:
        bucket.category === 'movie'
          ? 'فيلم كامل متاح للمشاهدة المباشرة.'
          : `عمل درامي كامل يضم ${toArabicDigits(seasons.length)} ${seasons.length === 1 ? 'موسم' : 'مواسم'} و${toArabicDigits(episodesCount)} حلقة.`,
      source: matchedSources[0] || 'larozaa',
      matchedSources,
      externalUrl: bucket.externalUrl,
      ...(bucket.isExternalDiscovery ? { isExternalDiscovery: true } : {}),
      ...(bucket.externalDomain ? { externalDomain: bucket.externalDomain } : {}),
      seasonsCount: seasons.length,
      episodesCount,
      latestEpisodeNumber,
      seasons,
    });
  }

  // Re-rank with exact key match strongly prioritized, then matchScore, then episode count
  results.sort((a, b) => {
    const aPure = a.key.replace(/^(?:series|movie):/, '');
    const bPure = b.key.replace(/^(?:series|movie):/, '');
    const exactA = aPure === queryKey ? 1 : 0;
    const exactB = bPure === queryKey ? 1 : 0;
    if (exactA !== exactB) return exactB - exactA;
    const scoreA = grouped.get(a.key)?.matchScore ?? 0;
    const scoreB = grouped.get(b.key)?.matchScore ?? 0;
    if (scoreA !== scoreB) return scoreB - scoreA;
    return b.episodesCount - a.episodesCount || b.seasonsCount - a.seasonsCount;
  });

  const limited = results.slice(0, 12);
  return {
    ok: limited.length > 0,
    query,
    results: limited,
    searchedSources,
    message:
      limited.length > 0
        ? `تم العثور على ${toArabicDigits(limited.length)} عمل مطابق من المصادر والمواقع المتاحة.`
        : `لم يُعثر على نتائج مطابقة لـ «${query}» في المصادر أو المواقع الخارجية حالياً.`,
  };
}

function cleanMovieRootTitle(title: string): string {
  return title
    .replace(/\s*(?:مترجم|مترجمة|مدبلج|مدبلجة|اون\s*لاين|أون\s*لاين|كامل|HD|WEB-?DL|BluRay|4K|1080p|720p)+\s*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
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
    const matched = resolveAdapterForAnyAllowedHost(parsed.hostname);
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
        let hasMultiQuality = false;
        const headers: Record<string, string> = {
          'User-Agent': cand.userAgent || pickBrowserUserAgent(),
          Accept: '*/*',
        };
        if (cand.referrer) headers.Referer = cand.referrer;
        const probeStarted = Date.now();
        const probeRes = await safePublicFetch(safe.toString(), {
          timeoutMs: 3600,
          maxRedirects: 3,
          headers,
        });
        const latencyMs = Math.max(1, Date.now() - probeStarted);
        if (probeRes) {
          const ct = probeRes.headers.get('content-type') || '';
          const sample = await readStreamProbeSample(probeRes, 4096);
          alive = isValidStreamProbeResponse('hls', probeRes.status, ct, sample);
          hasMultiQuality = alive && /#EXT-X-STREAM-INF/i.test(sample);
        }

        const priorityScore = alive
          ? computeServerPriorityScore({
              type: 'hls',
              hasMultiQuality,
              latencyMs,
              verified: true,
            })
          : 0;
        const token = issueStreamToken(safe.toString(), cand.referrer || '', cand.userAgent);
        return {
          alive,
          hasMultiQuality,
          latencyMs,
          priorityScore,
          originalIndex,
          embedUrl: `/api/hls-proxy?t=${encodeURIComponent(token)}`,
          type: 'hls' as const,
        };
      })
    );

    const ordered = probed
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort(
        (a, b) =>
          Number(b.alive) - Number(a.alive) ||
          b.priorityScore - a.priorityScore ||
          a.latencyMs - b.latencyMs ||
          a.originalIndex - b.originalIndex
      );

    const servers: PlaybackServer[] = ordered.map((item, idx) => ({
      id: `live-srv-${idx + 1}`,
      label: `سيرفر ${toArabicDigits(idx + 1)}`,
      embedUrl: item.embedUrl,
      type: item.type,
      ...(item.alive
        ? {
            latencyMs: item.latencyMs,
            hasMultiQuality: item.hasMultiQuality,
            priorityScore: item.priorityScore,
            verified: true,
          }
        : {}),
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
