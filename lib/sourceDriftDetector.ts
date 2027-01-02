import crypto from 'node:crypto';
import net from 'node:net';
import type { MediaItem, SourceId } from '../src/types/media';

export type SourceHealthStatus = 'healthy' | 'degraded' | 'changed' | 'blocked' | 'offline';

export interface SourceExpectedSignature {
  /** Substrings / class names that the primary exact parser expects to appear in catalog HTML. */
  cardMarkers: string[];
  /** URL path markers typically present in card anchors (e.g., 'watch.php', '/series/'). */
  anchorPatterns: string[];
  /** Minimum item count expected across the source's feeds under healthy operation. */
  minHealthyItems: number;
  /** Minimum fraction (0..1) of items expected to carry a poster image. */
  minPosterRatio: number;
}

export interface HtmlStructureFingerprint {
  byteLength: number;
  anchorCount: number;
  imgCount: number;
  headingCount: number;
  matchedCardMarkers: string[];
  missingCardMarkers: string[];
  matchedAnchorPatterns: string[];
  topClasses: string[];
  titleSample: string;
  hasChallenge: boolean;
  signatureHash: string;
}

export interface SourceDriftReport {
  source: SourceId;
  label: string;
  defaultHost: string;
  activeHost: string;
  status: SourceHealthStatus;
  itemCount: number;
  posterCoverage: number;
  feedsTotal: number;
  feedsOk: number;
  feedsBlocked: number;
  feedsRedirected: number;
  usedFallbackParser: boolean;
  usedStaleCache: boolean;
  detectedRedirectHost?: string;
  autoAdopted?: boolean;
  adoptedMirrorHost?: string;
  adoptedLayout?: string;
  lastCheckedAt: number;
  latencyMs: number;
  signatureHash?: string;
  previousSignatureHash?: string;
  changes: string[];
  fingerprint?: HtmlStructureFingerprint;
}

export interface IncompleteSeriesReport {
  id: string;
  title: string;
  source: SourceId;
  externalUrl: string;
  loadedEpisodes: number;
  expectedEpisodes: number;
  repairedEpisodes?: number;
  matchedSources?: SourceId[];
  repaired?: boolean;
}

export interface SourceHealthSummary {
  checkedAt: number;
  totalSources: number;
  healthyCount: number;
  degradedCount: number;
  changedCount: number;
  blockedCount: number;
  offlineCount: number;
  hasAnyDrift: boolean;
  autoAdoptedMirrors?: Partial<Record<SourceId, string>>;
  incompleteSeries?: IncompleteSeriesReport[];
  reports: SourceDriftReport[];
}

const RESERVED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.lan',
  '.arpa',
  '.home',
  '.invalid',
  '.test',
  '.example',
];

const CHALLENGE_REGEX =
  /cf-browser-verification|__cf_chl_|challenge-platform|turnstile|just a moment\.\.\.|attention required!\s*\|\s*cloudflare|ddos-guard|enable javascript and cookies to continue|access denied\s*[-–|]?\s*cloudflare|error\s*1020|hcaptcha\.com\/1\/api\.js/i;

/**
 * Strictly validates a dynamic mirror hostname supplied via Admin UI, Firestore, or env vars.
 * Rejects schemes, paths, ports, credentials, IP literals, localhost, and reserved TLDs.
 * Returns normalized lowercase bare hostname (e.g., "lazora2.beauty") or null.
 */
export function validateMirrorHostname(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let candidate = raw.trim().toLowerCase();
  if (!candidate || candidate.length > 253) return null;

  // Allow admins to paste a bare origin URL (https://new-mirror.com/) while rejecting paths/queries/creds
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
      if (parsed.username || parsed.password || parsed.port) return null;
      if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) return null;
      candidate = parsed.hostname.toLowerCase();
    } catch {
      return null;
    }
  }

  candidate = candidate.replace(/\.+$/, '');
  if (!candidate || candidate.length > 253) return null;

  // Reject any URL delimiters, whitespace, ports, brackets, or userinfo
  if (/[/\\?#:\s@[\]]/.test(candidate)) return null;

  // Reject all bare IP literals (IPv4, IPv6, obfuscated integer/hex)
  if (net.isIP(candidate) !== 0) return null;
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(candidate)) return null;
  if (/^\d+(?:\.\d+){1,3}$/.test(candidate)) return null;

  if (candidate === 'localhost') return null;
  if (RESERVED_HOST_SUFFIXES.some((suffix) => candidate.endsWith(suffix))) return null;

  const labels = candidate.split('.');
  if (labels.length < 2) return null;
  for (const label of labels) {
    if (!label || label.length > 63) return null;
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) return null;
  }

  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,24}$/.test(tld)) return null;

  return candidate;
}

export function detectChallengeMarkup(html: string): boolean {
  if (!html || typeof html !== 'string') return true;
  const trimmed = html.trim();
  if (trimmed.length < 120) return true;
  return CHALLENGE_REGEX.test(trimmed.slice(0, 6000));
}

export function computeHtmlFingerprint(
  html: string,
  expected: Pick<SourceExpectedSignature, 'cardMarkers' | 'anchorPatterns'>
): HtmlStructureFingerprint {
  const safeHtml = typeof html === 'string' ? html : '';
  const byteLength = Buffer.byteLength(safeHtml, 'utf8');
  const anchorCount = (safeHtml.match(/<a\b[^>]*href=/gi) || []).length;
  const imgCount = (safeHtml.match(/<img\b/gi) || []).length;
  const headingCount = (safeHtml.match(/<h[1-3]\b/gi) || []).length;
  const hasChallenge = detectChallengeMarkup(safeHtml);

  const lower = safeHtml.toLowerCase();
  const matchedCardMarkers: string[] = [];
  const missingCardMarkers: string[] = [];
  for (const marker of expected.cardMarkers) {
    if (lower.includes(marker.toLowerCase())) {
      matchedCardMarkers.push(marker);
    } else {
      missingCardMarkers.push(marker);
    }
  }

  const matchedAnchorPatterns = expected.anchorPatterns.filter((pat) =>
    lower.includes(pat.toLowerCase())
  );

  // Sample the most frequent layout CSS classes (ignores tiny utility tokens)
  const classFreq = new Map<string, number>();
  const classRe = /\bclass=["']([^"']{1,160})["']/gi;
  let cm: RegExpExecArray | null;
  let scanned = 0;
  while ((cm = classRe.exec(safeHtml)) !== null && scanned < 600) {
    scanned += 1;
    const tokens = cm[1].split(/\s+/);
    for (const rawTok of tokens) {
      const tok = rawTok.trim().toLowerCase();
      if (tok.length < 3 || tok.length > 40) continue;
      if (!/^[a-z][a-z0-9_-]*$/.test(tok)) continue;
      classFreq.set(tok, (classFreq.get(tok) ?? 0) + 1);
    }
  }

  const topClasses = Array.from(classFreq.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([cls]) => cls);

  const rawTitle = safeHtml.match(/<title[^>]*>([^<]{1,120})<\/title>/i)?.[1] || '';
  const titleSample = rawTitle.replace(/\s+/g, ' ').trim().slice(0, 90);

  const hashInput = JSON.stringify({
    matchedCardMarkers: [...matchedCardMarkers].sort(),
    matchedAnchorPatterns: [...matchedAnchorPatterns].sort(),
    topClasses: [...topClasses].slice(0, 8),
  });
  const signatureHash = crypto.createHash('sha256').update(hashInput).digest('hex').slice(0, 12);

  return {
    byteLength,
    anchorCount,
    imgCount,
    headingCount,
    matchedCardMarkers,
    missingCardMarkers,
    matchedAnchorPatterns,
    topClasses,
    titleSample,
    hasChallenge,
    signatureHash,
  };
}

export interface DetectSourceDriftParams {
  source: SourceId;
  label: string;
  defaultHost: string;
  activeHost: string;
  expected: SourceExpectedSignature;
  feedsTotal: number;
  feedsOk: number;
  feedsBlocked: number;
  feedsRedirected: number;
  detectedRedirectHost?: string;
  itemCount: number;
  itemsWithPoster: number;
  usedFallbackParser: boolean;
  usedStaleCache: boolean;
  latencyMs: number;
  fingerprint?: HtmlStructureFingerprint;
  previous?: Pick<SourceDriftReport, 'itemCount' | 'signatureHash'>;
  now?: number;
}

export function detectSourceDrift(params: DetectSourceDriftParams): SourceDriftReport {
  const {
    source,
    label,
    defaultHost,
    activeHost,
    expected,
    feedsTotal,
    feedsOk,
    feedsBlocked,
    feedsRedirected,
    detectedRedirectHost,
    itemCount,
    itemsWithPoster,
    usedFallbackParser,
    usedStaleCache,
    latencyMs,
    fingerprint,
    previous,
    now = Date.now(),
  } = params;

  const posterCoverage = itemCount > 0 ? Math.round((itemsWithPoster / itemCount) * 100) / 100 : 0;
  const changes: string[] = [];
  let status: SourceHealthStatus = 'healthy';

  const setSeverity = (next: SourceHealthStatus) => {
    const rank: Record<SourceHealthStatus, number> = {
      healthy: 0,
      degraded: 1,
      changed: 2,
      blocked: 3,
      offline: 4,
    };
    if (rank[next] > rank[status]) {
      status = next;
    }
  };

  if (detectedRedirectHost && detectedRedirectHost.toLowerCase() !== activeHost.toLowerCase()) {
    changes.push(`الموقع يحوّل الآن إلى نطاق جديد: ${detectedRedirectHost}`);
    setSeverity('changed');
  } else if (feedsRedirected > 0 && feedsOk === 0) {
    changes.push('الموقع يرسل إعادة توجيه إلى نطاق غير معتمد');
    setSeverity('changed');
  }

  if (feedsOk === 0 && feedsBlocked > 0) {
    changes.push('تم رصد صفحة حماية أو حظر مؤقت من المصدر');
    setSeverity('blocked');
  } else if (feedsOk === 0 && feedsRedirected === 0) {
    changes.push('تعذّر الوصول إلى صفحات المصدر حالياً');
    setSeverity('offline');
  }

  if (feedsOk > 0) {
    if (fingerprint && fingerprint.missingCardMarkers.length > 0 && fingerprint.matchedCardMarkers.length === 0) {
      changes.push(
        `اختفت وسوم البطاقات المتوقعة (${fingerprint.missingCardMarkers.join('، ')})`
      );
      setSeverity('changed');
    }

    if (usedFallbackParser) {
      changes.push('تم تفعيل المحلّل الاحتياطي تلقائياً بسبب تغيّر بنية الصفحة');
      setSeverity('changed');
    }

    if (itemCount === 0) {
      changes.push('الصفحات تستجيب لكن لم يُستخرج أي عمل — يُرجّح تغيّر تصميم الموقع');
      setSeverity('changed');
    } else if (itemCount < expected.minHealthyItems) {
      changes.push(`انخفاض عدد الأعمال المسحوبة (${itemCount} من أصل ${expected.minHealthyItems} متوقع على الأقل)`);
      setSeverity('degraded');
    }

    if (itemCount > 0 && posterCoverage < expected.minPosterRatio) {
      const pct = Math.round(posterCoverage * 100);
      changes.push(`نسبة صور الأغلفة منخفضة (${pct}%) — قد يكون وسم الصورة قد تغيّر`);
      setSeverity('degraded');
    }

    if (feedsBlocked > 0) {
      changes.push(`حجب مؤقت في ${feedsBlocked} من أصل ${feedsTotal} أقسام`);
      setSeverity('degraded');
    }

    if (previous?.itemCount && previous.itemCount >= 10 && itemCount > 0) {
      const dropRatio = (previous.itemCount - itemCount) / previous.itemCount;
      if (dropRatio >= 0.45) {
        changes.push(`تراجع حاد بنسبة ${Math.round(dropRatio * 100)}% مقارنة بآخر فحص`);
        setSeverity('changed');
      }
    }

    if (
      previous?.signatureHash &&
      fingerprint?.signatureHash &&
      previous.signatureHash !== fingerprint.signatureHash
    ) {
      changes.push('تغيّرت بصمة هيكل الصفحة عن آخر فحص ناجح');
      if (itemCount === 0 || usedFallbackParser || fingerprint.matchedCardMarkers.length === 0) {
        setSeverity('changed');
      } else {
        setSeverity('degraded');
      }
    }
  }

  if (usedStaleCache) {
    changes.push('يتم عرض آخر نسخة حقيقية محفوظة لحين عودة المصدر للعمل الطبيعي');
  }

  return {
    source,
    label,
    defaultHost,
    activeHost,
    status,
    itemCount,
    posterCoverage,
    feedsTotal,
    feedsOk,
    feedsBlocked,
    feedsRedirected,
    usedFallbackParser,
    usedStaleCache,
    ...(detectedRedirectHost ? { detectedRedirectHost } : {}),
    lastCheckedAt: now,
    latencyMs: Math.max(0, Math.round(latencyMs)),
    ...(fingerprint ? { signatureHash: fingerprint.signatureHash, fingerprint } : {}),
    ...(previous?.signatureHash ? { previousSignatureHash: previous.signatureHash } : {}),
    changes,
  };
}

export function detectIncompleteSeries(
  items: MediaItem[],
  minEpisodesThreshold = 3
): IncompleteSeriesReport[] {
  const reports: IncompleteSeriesReport[] = [];
  const seenUrls = new Set<string>();

  for (const item of items) {
    if (item.category !== 'series' || !item.externalUrl) continue;
    if (seenUrls.has(item.externalUrl)) continue;

    const loadedEpisodes = item.seasons.reduce((sum, s) => sum + (s.episodes?.length ?? 0), 0);
    const expectedEpisodes = Math.max(minEpisodesThreshold, item.latestEpisodeNumber ?? 0);
    const missingGap = (item.latestEpisodeNumber ?? 0) - loadedEpisodes;

    if (loadedEpisodes < minEpisodesThreshold || missingGap >= 2) {
      seenUrls.add(item.externalUrl);
      reports.push({
        id: item.id,
        title: item.title,
        source: item.source,
        externalUrl: item.externalUrl,
        loadedEpisodes,
        expectedEpisodes,
      });
    }
  }

  return reports.sort((a, b) => {
    const gapA = a.expectedEpisodes - a.loadedEpisodes;
    const gapB = b.expectedEpisodes - b.loadedEpisodes;
    return gapB - gapA || a.loadedEpisodes - b.loadedEpisodes;
  });
}

export function buildSourceHealthSummary(
  reports: SourceDriftReport[],
  checkedAt = Date.now(),
  extras?: {
    autoAdoptedMirrors?: Partial<Record<SourceId, string>>;
    incompleteSeries?: IncompleteSeriesReport[];
  }
): SourceHealthSummary {
  let healthyCount = 0;
  let degradedCount = 0;
  let changedCount = 0;
  let blockedCount = 0;
  let offlineCount = 0;

  for (const r of reports) {
    if (r.status === 'healthy') healthyCount += 1;
    else if (r.status === 'degraded') degradedCount += 1;
    else if (r.status === 'changed') changedCount += 1;
    else if (r.status === 'blocked') blockedCount += 1;
    else offlineCount += 1;
  }

  return {
    checkedAt,
    totalSources: reports.length,
    healthyCount,
    degradedCount,
    changedCount,
    blockedCount,
    offlineCount,
    hasAnyDrift: changedCount > 0 || blockedCount > 0 || offlineCount > 0 || degradedCount > 0,
    ...(extras?.autoAdoptedMirrors && Object.keys(extras.autoAdoptedMirrors).length > 0
      ? { autoAdoptedMirrors: extras.autoAdoptedMirrors }
      : {}),
    ...(extras?.incompleteSeries && extras.incompleteSeries.length > 0
      ? { incompleteSeries: extras.incompleteSeries }
      : {}),
    reports,
  };
}
