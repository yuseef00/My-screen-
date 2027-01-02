import type { SourceId } from '../../src/types/media';
import { validateMirrorHostname } from '../sourceDriftDetector.js';
import { krmzeAdapter } from './krmze.js';
import { krmziAdapter } from './krmzi.js';
import { larozaaAdapter } from './larozaa.js';
import { lazoraAdapter } from './lazora.js';
import type { SourceAdapter } from './types.js';

export type {
  AdapterFetchHelpers,
  FeedEntry,
  ParseFeedResult,
  ResolvedEpisodesResult,
  ResolvedPlayerResult,
  SourceAdapter,
} from './types.js';

export const SOURCE_ADAPTERS: Record<SourceId, SourceAdapter> = {
  krmze: krmzeAdapter,
  krmzi: krmziAdapter,
  lazora: lazoraAdapter,
  larozaa: larozaaAdapter,
};

export const SOURCE_IDS: SourceId[] = ['krmze', 'krmzi', 'lazora', 'larozaa'];

export function getSourceAdapter(sourceId: SourceId): SourceAdapter {
  return SOURCE_ADAPTERS[sourceId];
}

export function getAllSourceAdapters(): SourceAdapter[] {
  return SOURCE_IDS.map((id) => SOURCE_ADAPTERS[id]);
}

/**
 * Resolves the active hostname for a source:
 * 1. Explicit validated mirror override (e.g., from admin Firestore config or query param)
 * 2. Environment variable (SOURCE_MIRROR_KRMZE, etc.)
 * 3. Adapter defaultHost
 */
export function resolveActiveHostForSource(
  sourceId: SourceId,
  overrideHost?: string | null
): string {
  const adapter = SOURCE_ADAPTERS[sourceId];
  const validatedOverride = overrideHost ? validateMirrorHostname(overrideHost) : null;
  if (validatedOverride) return validatedOverride;

  const envValue = process.env[adapter.envMirrorKey];
  const validatedEnv = envValue ? validateMirrorHostname(envValue) : null;
  if (validatedEnv) return validatedEnv;

  return adapter.defaultHost;
}

export function resolveAdapterByHostname(
  hostname: string,
  mirrorOverrides?: Partial<Record<SourceId, string>>
): { adapter: SourceAdapter; activeHost: string } | null {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) return null;

  for (const id of SOURCE_IDS) {
    const adapter = SOURCE_ADAPTERS[id];
    const activeHost = resolveActiveHostForSource(id, mirrorOverrides?.[id]);
    if (normalized === activeHost || normalized === adapter.defaultHost) {
      return { adapter, activeHost };
    }
  }
  return null;
}
