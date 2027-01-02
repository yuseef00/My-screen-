import type { Episode, MediaItem, PlaybackServer, SourceId } from '../../src/types/media';
import type { SourceExpectedSignature } from '../sourceDriftDetector.js';

export interface FeedEntry {
  /** Path and optional query relative to https://{activeHost} (e.g., '/episodes.php?page=2'). */
  path: string;
  category: 'series' | 'movie';
  genre: string;
}

export interface AdapterFetchHelpers {
  fetchFeedHtml: (
    url: string,
    allowedHost: string,
    referer?: string,
    timeoutMs?: number
  ) => Promise<string | null>;
  fetchEmbedPage: (
    embedUrl: string,
    referer: string,
    timeoutMs?: number
  ) => Promise<string | null>;
  extractNativeStreams: (
    candidates: PlaybackServer[],
    upstreamReferer: string
  ) => Promise<PlaybackServer[]>;
  isAllowedUrlForHost: (rawUrl: string, activeHost: string) => URL | null;
}

export interface ResolvedEpisodesResult {
  source: SourceId;
  seriesTitle?: string;
  posterUrl?: string;
  episodes: Episode[];
}

export interface ResolvedPlayerResult {
  ok: boolean;
  servers: PlaybackServer[];
  message: string;
}

export interface ParseFeedResult {
  items: MediaItem[];
  usedFallbackParser: boolean;
}

export interface SourceAdapter {
  id: SourceId;
  label: string;
  defaultHost: string;
  envMirrorKey: string;
  expectedSignature: SourceExpectedSignature;
  getFeeds: (host: string) => Array<{ url: string; category: 'series' | 'movie'; genre: string }>;
  parseCatalogFeed: (
    html: string,
    feedUrl: string,
    category: 'series' | 'movie',
    genre: string
  ) => ParseFeedResult;
  fetchEpisodes: (
    parsedUrl: URL,
    activeHost: string,
    helpers: AdapterFetchHelpers
  ) => Promise<ResolvedEpisodesResult | null>;
  resolvePlayer: (
    parsedUrl: URL,
    activeHost: string,
    helpers: AdapterFetchHelpers
  ) => Promise<ResolvedPlayerResult>;
}

export function buildFeedUrls(host: string, entries: FeedEntry[]) {
  return entries.map((entry) => ({
    url: `https://${host}${entry.path}`,
    category: entry.category,
    genre: entry.genre,
  }));
}
