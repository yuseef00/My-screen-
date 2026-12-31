import type {
  Episode,
  FavoriteEpisodeUpdate,
  FilterOptions,
  MediaItem,
  PlaybackServer,
  PosterTheme,
  SourceId,
  SubtitleCue,
} from '../types/media';

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toArabicDigits(input: string | number): string {
  return String(input).replace(/\d/g, (digit) => ARABIC_DIGITS[Number(digit)] ?? digit);
}

export function formatDurationArabic(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return toArabicDigits(`${hours}:${pad(minutes)}:${pad(seconds)}`);
  }
  return toArabicDigits(`${pad(minutes)}:${pad(seconds)}`);
}

export function formatRatingArabic(rating: number): string {
  const safe = clampNumber(rating, 0, 10);
  return toArabicDigits(safe.toFixed(1).replace('.', '٫'));
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function calculateProgressPercent(currentTimeSec: number, durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  return Math.round(clampNumber((currentTimeSec / durationSec) * 100, 0, 100));
}

export function getActiveSubtitle(subtitles: SubtitleCue[], currentTimeSec: number): string {
  if (!Array.isArray(subtitles) || subtitles.length === 0) return '';
  const match = subtitles.find(
    (cue) => currentTimeSec >= cue.start && currentTimeSec < cue.end
  );
  return match ? match.text : '';
}

export function sanitizeMediaUrl(rawUrl: string | undefined | null): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('./src/assets/images/')) {
    return trimmed;
  }
  if (trimmed.startsWith('/api/image-proxy?url=') || trimmed.startsWith('/api/image-proxy?t=')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function normalizeArabicSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove tashkeel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

export function filterAndSortCatalog(items: MediaItem[], options: FilterOptions): MediaItem[] {
  const normalizedQuery = normalizeArabicSearch(options.query || '');
  const continueSet = new Set(options.continueIds || []);

  const filtered = items.filter((item) => {
    if (options.section === 'series' && item.category !== 'series') return false;
    if (options.section === 'movies' && item.category !== 'movie') return false;
    if (options.section === 'live' && item.category !== 'live') return false;
    if (options.section === 'sports' && item.category !== 'sports') return false;
    if (options.section === 'trending' && !item.isTrending && item.viewsScore < 80) return false;
    if (options.section === 'continue' && !continueSet.has(item.id)) return false;

    if (options.genre !== 'الكل' && item.genre !== options.genre) return false;
    if (options.year !== 'الكل' && String(item.year) !== options.year) return false;
    if (options.source !== 'all' && item.source !== options.source) return false;
    if (item.rating < options.minRating) return false;

    if (normalizedQuery) {
      const hay = normalizeArabicSearch(
        `${item.title} ${item.genre} ${item.description} ${item.cast.map((c) => c.name).join(' ')}`
      );
      if (!hay.includes(normalizedQuery)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  if (options.sortBy === 'rating') {
    sorted.sort((a, b) => b.rating - a.rating || b.viewsScore - a.viewsScore);
  } else if (options.sortBy === 'newest') {
    sorted.sort((a, b) => b.year - a.year || b.rating - a.rating);
  } else {
    sorted.sort((a, b) => b.viewsScore - a.viewsScore || b.rating - a.rating);
  }

  return sorted;
}

export interface RectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export type ArrowDirection = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

/**
 * Pure 2D spatial focus navigation for TV remote / arrow keys.
 * Works identically in RTL layouts since it operates on visual screen coordinates.
 */
export function computeNextFocusIndex(
  currentIndex: number,
  rects: RectLike[],
  direction: ArrowDirection
): number {
  if (rects.length === 0) return -1;
  if (currentIndex < 0 || currentIndex >= rects.length) return 0;

  const cur = rects[currentIndex];
  const cx = (cur.left + cur.right) / 2;
  const cy = (cur.top + cur.bottom) / 2;

  let bestIndex = -1;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 0; i < rects.length; i++) {
    if (i === currentIndex) continue;
    const cand = rects[i];
    const tx = (cand.left + cand.right) / 2;
    const ty = (cand.top + cand.bottom) / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    let primary = 0;
    let secondary = 0;

    if (direction === 'ArrowRight') {
      if (dx <= 6) continue;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (direction === 'ArrowLeft') {
      if (dx >= -6) continue;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (direction === 'ArrowDown') {
      if (dy <= 6) continue;
      primary = dy;
      secondary = Math.abs(dx);
    } else if (direction === 'ArrowUp') {
      if (dy >= -6) continue;
      primary = -dy;
      secondary = Math.abs(dx);
    }

    // Weight perpendicular drift more strongly so moving horizontally stays on row
    const score = primary + secondary * 2.6;
    if (score < bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  return bestIndex === -1 ? currentIndex : bestIndex;
}

const DEFAULT_FALLBACK_THEMES: PosterTheme[] = [
  { from: '#0c2330', via: '#103747', to: '#0a0f12', accent: '#38bdf8', motif: 'cinema' },
  { from: '#241a0d', via: '#3d2a12', to: '#0a0f12', accent: '#f59e0b', motif: 'dune' },
  { from: '#0b241d', via: '#114032', to: '#0a0f12', accent: '#10b981', motif: 'mountain' },
  { from: '#1c152e', via: '#2e214d', to: '#0a0f12', accent: '#a78bfa', motif: 'city' },
];

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const NAV_NOISE_PATTERNS = [
  /^(الرئيسيه|المسلسلات|الافلام|رمضان|قائمه المسلسلات|اضيف حديثا|الاكثر مشاهده|اتصل بنا|تواصل|تسجيل|دخول|سياسه|شروط|الخصوصيه|مسلسلات|افلام|القناه|البث المباشر|الاعلانات|مباشر|المزيد|عرض الكل)$/i,
  /(موقع قرمزي|موقع كرمزي|موقع لاروزا|فيديو لاروزا|قصه عشق|قصة عشق|برستيج|تليجرام|انستغرام|فيسبوك|تويتر|يوتيوب)/i,
];

function isSiteNoiseTitle(normalizedTitle: string): boolean {
  if (normalizedTitle.length < 6) return true;
  if (NAV_NOISE_PATTERNS.some((re) => re.test(normalizedTitle))) return true;
  if (normalizedTitle.length < 10 && !/(مسلسل|فيلم|حلقه)/.test(normalizedTitle)) {
    return true;
  }
  return false;
}

function cleanExternalTitle(raw: string): string {
  return stripHtmlTags(raw)
    .replace(/\s*[-–|]\s*(قرمزي|كرمزي|لاروزا|فيديو لاروزا|قصة عشق).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDurationLabelToSec(label: string): number {
  const parts = label.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 2520;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 2520;
}

function buildScrapedItem(params: {
  id: string;
  title: string;
  category: 'series' | 'movie';
  genre?: string;
  sourceId: SourceId;
  posterUrl?: string;
  externalUrl?: string;
  episodeNumber?: number;
  durationLabel?: string;
  durationSec?: number;
  index: number;
}): MediaItem {
  const epNum = params.episodeNumber ?? 1;
  const durSec = params.durationSec ?? (params.category === 'movie' ? 6300 : 2520);
  const durLabel =
    params.durationLabel
      ? toArabicDigits(params.durationLabel)
      : params.category === 'movie'
        ? '١ س ٤٥ د'
        : '٤٢ د';

  const safePoster = sanitizeMediaUrl(params.posterUrl);
  const safeExternal = sanitizeMediaUrl(params.externalUrl);
  const genre = params.genre || (params.category === 'movie' ? 'أفلام' : 'دراما');

  return {
    id: params.id,
    title: params.title,
    category: params.category,
    genre,
    year: 2026,
    rating: params.category === 'movie' ? 8.4 : 8.6,
    viewsScore: Math.max(40, 95 - (params.index % 55)),
    quality: 'عالية الدقة',
    durationLabel: durLabel,
    durationSec: durSec,
    description:
      params.category === 'movie'
        ? 'متاح الآن للمشاهدة بجودة عالية داخل مشغّل شاشتي.'
        : 'شاهد جميع الحلقات المتوفرة مباشرة وبجودة عالية داخل مشغّل شاشتي.',
    posterUrl: safePoster,
    backdropUrl: safePoster,
    posterTheme: DEFAULT_FALLBACK_THEMES[params.index % DEFAULT_FALLBACK_THEMES.length],
    isTrending: params.index < 12,
    latestEpisodeNumber: params.category === 'series' ? epNum : undefined,
    hasNewEpisode: params.category === 'series' && params.index < 12,
    source: params.sourceId,
    externalUrl: safeExternal,
    cast: [],
    seasons: [
      {
        number: 1,
        label: params.category === 'movie' ? 'الفيلم الكامل' : 'الموسم الأول',
        episodes: [
          {
            id: `${params.id}-ep${epNum}`,
            number: epNum,
            title: params.title,
            description:
              params.category === 'movie'
                ? 'اضغط مشاهدة الآن لبدء العرض.'
                : 'اختر الحلقة للمشاهدة الفورية داخل المشغّل.',
            durationSec: durSec,
            durationLabel: durLabel,
            thumbnail: safePoster,
            externalUrl: safeExternal,
            subtitles: [],
          },
        ],
      },
    ],
  };
}

/**
 * Exact parser for krmzi.org (.block-post cards with background-image posters).
 */
export function parseKrmziHtml(
  html: string,
  baseUrl: string,
  defaultCategory: 'series' | 'movie' = 'series',
  genreLabel?: string
): MediaItem[] {
  if (!html || typeof html !== 'string') return [];

  const blocks = html.split('<div class="block-post">').slice(1);
  const seen = new Set<string>();
  const results: MediaItem[] = [];

  for (const rawBlock of blocks) {
    if (results.length >= 60) break;
    const block = rawBlock.slice(0, 1600);

    const hrefMatch = block.match(/<a\b[^>]*href=["']([^"']+)["']/i);
    if (!hrefMatch) continue;

    let externalUrl: string | undefined;
    try {
      const u = new URL(hrefMatch[1], baseUrl);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        externalUrl = u.toString();
      }
    } catch {
      continue;
    }

    const titleDivMatch = block.match(/<div\s+class=["']title["'][^>]*>([\s\S]*?)<\/div>/i);
    const titleAttrMatch = block.match(/<a\b[^>]*title=["']([^"']+)["']/i);
    const rawTitle = titleDivMatch
      ? titleDivMatch[1]
      : titleAttrMatch
        ? titleAttrMatch[1]
        : '';
    const title = cleanExternalTitle(rawTitle);
    if (!title || title.length < 3 || !/[\u0600-\u06FF]/.test(title)) continue;

    const isMovie =
      defaultCategory === 'movie' ||
      /فيلم/.test(title) ||
      (externalUrl ? /\/movies?\//i.test(externalUrl) : false);
    const displayTitle = isMovie ? title : extractSeriesTitleFromEpisode(title) || title;

    const norm = normalizeArabicSearch(displayTitle);
    if (seen.has(norm)) continue;
    seen.add(norm);

    const bgMatch = block.match(/background-image\s*:\s*url\(\s*["']?([^"')]+)["']?\s*\)/i);
    const imgMatch = block.match(/<img\b[^>]*?(?:data-src|src)=["']([^"']+)["']/i);
    const rawPoster = bgMatch?.[1] || imgMatch?.[1];
    let posterUrl: string | undefined;
    if (rawPoster && !/(logo|icon|favicon)/i.test(rawPoster)) {
      try {
        const pu = new URL(rawPoster, baseUrl);
        if (pu.protocol === 'https:' || pu.protocol === 'http:') {
          posterUrl = pu.toString();
        }
      } catch {
        posterUrl = undefined;
      }
    }

    const epNumMatch = block.match(/<div\s+class=["']episodeNum["'][\s\S]*?<span>(\d+)<\/span>/i);
    const titleEpMatch = title.match(/الحلقة\s*(\d+)/);
    const epNum = Number(epNumMatch?.[1] || titleEpMatch?.[1] || 1);

    results.push(
      buildScrapedItem({
        id: `ext-krmzi-${isMovie ? 'mov' : 'ep'}-${results.length + 1}`,
        title: displayTitle,
        category: isMovie ? 'movie' : 'series',
        genre: genreLabel || (isMovie ? 'أفلام' : 'دراما تركية'),
        sourceId: 'krmzi',
        posterUrl,
        externalUrl,
        episodeNumber: Number.isFinite(epNum) ? epNum : 1,
        index: results.length,
      })
    );
  }

  return results;
}

/**
 * Exact parser for larozaa-tv.website (.thumbnail cards with video.php links and pm-label-duration).
 */
export function parseLarozaaHtml(
  html: string,
  baseUrl: string,
  defaultCategory: 'series' | 'movie' = 'series',
  genreLabel?: string
): MediaItem[] {
  if (!html || typeof html !== 'string') return [];

  const blocks = html.split('<div class="thumbnail">').slice(1);
  const seen = new Set<string>();
  const results: MediaItem[] = [];

  for (const rawBlock of blocks) {
    if (results.length >= 60) break;
    const block = rawBlock.slice(0, 1700);

    const hrefMatch = block.match(/<a\b[^>]*href=["']([^"']*(?:video\.php|watch\.php|episode)[^"']*)["'][^>]*>/i);
    if (!hrefMatch) continue;

    let externalUrl: string | undefined;
    try {
      const u = new URL(hrefMatch[1], baseUrl);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        externalUrl = u.toString();
      }
    } catch {
      continue;
    }

    const titleAttrMatch = block.match(/<a\b[^>]*title=["']([^"']+)["']/i);
    const altMatch = block.match(/<img\b[^>]*alt=["']([^"']+)["']/i);
    const h3Match = block.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const rawTitle = titleAttrMatch?.[1] || h3Match?.[1] || altMatch?.[1] || '';
    const title = cleanExternalTitle(rawTitle);
    if (!title || title.length < 3 || !/[\u0600-\u06FF]/.test(title)) continue;

    const isMovie = defaultCategory === 'movie' || /فيلم/.test(title);
    const displayTitle = isMovie ? title : extractSeriesTitleFromEpisode(title) || title;

    const norm = normalizeArabicSearch(displayTitle);
    if (seen.has(norm)) continue;
    seen.add(norm);

    const origThumb = block.match(/data-original-thumbnail=["']([^"']+)["']/i)?.[1];
    const srcThumb = block.match(/<img\b[^>]*?(?:data-src|data-echo|src)=["']([^"']+)["']/i)?.[1];
    const rawPoster = srcThumb || origThumb;
    let posterUrl: string | undefined;
    if (rawPoster && !/(custom-logo|logo|icon|favicon)/i.test(rawPoster)) {
      try {
        const pu = new URL(rawPoster, baseUrl);
        if (pu.protocol === 'https:' || pu.protocol === 'http:') {
          posterUrl = pu.toString();
        }
      } catch {
        posterUrl = undefined;
      }
    }

    const durMatch = block.match(/pm-label-duration["'][^>]*>([\d:]+)<\/span>/i)?.[1];
    const titleEpMatch = title.match(/الحلقة\s*(\d+)/);
    const epNum = Number(titleEpMatch?.[1] || 1);

    results.push(
      buildScrapedItem({
        id: `ext-larozaa-${isMovie ? 'mov' : 'ep'}-${results.length + 1}`,
        title: displayTitle,
        category: isMovie ? 'movie' : 'series',
        genre: genreLabel || (isMovie ? 'أفلام' : 'دراما عربية'),
        sourceId: 'larozaa',
        posterUrl,
        externalUrl,
        episodeNumber: Number.isFinite(epNum) ? epNum : 1,
        durationLabel: durMatch,
        durationSec: durMatch ? parseDurationLabelToSec(durMatch) : undefined,
        index: results.length,
      })
    );
  }

  return results;
}

/**
 * Safe regex-based HTML extractor for external Arabic streaming directory pages.
 * Delegates to dedicated Krmzi / Larozaa card parsers when matching structure is present.
 */
export function parseExternalHtmlCatalog(
  html: string,
  baseUrl: string,
  sourceId: SourceId
): MediaItem[] {
  if (!html || typeof html !== 'string') return [];

  if (sourceId === 'krmzi' && html.includes('block-post')) {
    const krmziItems = parseKrmziHtml(html, baseUrl);
    if (krmziItems.length > 0) return krmziItems;
  }

  if (sourceId === 'larozaa' && html.includes('class="thumbnail"')) {
    const larozaaItems = parseLarozaaHtml(html, baseUrl);
    if (larozaaItems.length > 0) return larozaaItems;
  }

  const anchorPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const seenTitles = new Set<string>();
  const results: MediaItem[] = [];

  let match: RegExpExecArray | null;
  while ((match = anchorPattern.exec(html)) !== null && results.length < 18) {
    const rawHref = match[1];
    const inner = match[2];

    const titleAttrMatch = inner.match(/\balt=["']([^"']{4,90})["']/i);
    const headingMatch = inner.match(/<h[2-4][^>]*>([\s\S]*?)<\/h[2-4]>/i);
    const rawText = headingMatch
      ? stripHtmlTags(headingMatch[1])
      : titleAttrMatch
        ? stripHtmlTags(titleAttrMatch[1])
        : stripHtmlTags(inner);

    const hasArabic = /[\u0600-\u06FF]/.test(rawText);
    if (!hasArabic || rawText.length < 6 || rawText.length > 72) continue;

    const normalized = normalizeArabicSearch(rawText);
    if (isSiteNoiseTitle(normalized)) continue;
    if (seenTitles.has(normalized)) continue;
    seenTitles.add(normalized);

    let resolvedHref: string | undefined;
    try {
      const candidate = new URL(rawHref, baseUrl);
      if (candidate.protocol === 'https:' || candidate.protocol === 'http:') {
        resolvedHref = candidate.toString();
      }
    } catch {
      resolvedHref = undefined;
    }

    const imgMatch = inner.match(/<img\b[^>]*?(?:data-src|src)=["']([^"']+)["']/i);
    let resolvedPoster: string | undefined;
    if (imgMatch && imgMatch[1]) {
      const rawImg = imgMatch[1];
      if (!/(logo|icon|favicon|avatar|badge|banner[-_]?site)/i.test(rawImg)) {
        try {
          const candidateImg = new URL(rawImg, baseUrl);
          if (candidateImg.protocol === 'https:' || candidateImg.protocol === 'http:') {
            resolvedPoster = candidateImg.toString();
          }
        } catch {
          resolvedPoster = undefined;
        }
      }
    }

    const isMovie = /فيلم|افلام/.test(rawText);
    const idx = results.length;
    results.push(
      buildScrapedItem({
        id: `ext-${sourceId}-${idx + 1}`,
        title: rawText,
        category: isMovie ? 'movie' : 'series',
        sourceId,
        posterUrl: resolvedPoster,
        externalUrl: resolvedHref,
        index: idx,
      })
    );
  }

  return results;
}

export function extractEpisodeNumberFromTitle(title: string, fallback = 1): number {
  const m = title.match(/(?:الحلقه|الحلقة|حلقه|حلقة)\s*(\d+)/i);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const trailing = title.match(/\b(\d{1,3})\s*$/);
  if (trailing) {
    const n = Number(trailing[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return fallback;
}

/**
 * Strips episode suffix from an Arabic series episode title so all episodes
 * of the same series can be grouped together cleanly.
 */
export function extractSeriesTitleFromEpisode(title: string): string {
  return cleanExternalTitle(title)
    .replace(/\s*[-–|]?\s*(?:الحلقة|الحلقه|حلقة|حلقه)\s*\d+.*$/i, '')
    .replace(/\s*[-–|]?\s*(?:الأخيرة|الاخيرة|والأخيرة|والاخيرة)\s*$/i, '')
    .replace(/\s*مترجم(?:ة)?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildEpisodeObject(params: {
  id: string;
  number: number;
  title: string;
  durationSec?: number;
  durationLabel?: string;
  thumbnail?: string;
  externalUrl?: string;
}): Episode {
  const durSec = params.durationSec ?? 2520;
  const durLabel = params.durationLabel ? toArabicDigits(params.durationLabel) : '٤٢ د';
  const safeThumb = sanitizeMediaUrl(params.thumbnail);
  const safeUrl = sanitizeMediaUrl(params.externalUrl);
  return {
    id: params.id,
    number: params.number,
    title: params.title,
    description: `الحلقة ${toArabicDigits(params.number)} متاحة للمشاهدة المباشرة.`,
    durationSec: durSec,
    durationLabel: durLabel,
    thumbnail: safeThumb,
    externalUrl: safeUrl,
    subtitles: [],
  };
}

function safeServerToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(trimmed)) return null;
  return trimmed;
}

function mapKrmziServerToEmbedUrl(name: string, id: string): string | null {
  const safeId = safeServerToken(id);
  if (!safeId) return null;
  switch (name.trim()) {
    case 'Arab HD':
      return `https://arabhd.onl/embed-${safeId}.html`;
    case 'estream':
      return `https://arabveturk.com/embed-${safeId}.html`;
    case 'ok':
      return `https://ok.ru/videoembed/${safeId}`;
    case 'box':
      return `https://youdboox.com/embed-${safeId}.html`;
    case 'now':
      return `https://extreamnow.org/embed-${safeId}.html`;
    case 'Red HD':
      return `https://iplayerhls.com/e/${safeId}`;
    case 'Pro HD':
      return `https://w.larhu.website/play.php?id=${safeId}`;
    case 'pro':
      return `https://mdna.upns.online/#${safeId}`;
    case 'facebook':
      return `https://app.videas.fr/embed/media/${safeId}`;
    case 'youtube_in':
      return `https://www.youtube.com/embed/${safeId}`;
    case 'dailymotion':
      return `https://geo.dailymotion.com/player.html?video=${safeId}`;
    default:
      return null;
  }
}

const KRMZI_SERVER_PRIORITY: Record<string, number> = {
  'Arab HD': 1,
  ok: 2,
  estream: 3,
  'Red HD': 4,
  box: 5,
  now: 6,
  'Pro HD': 7,
  pro: 8,
  dailymotion: 9,
  facebook: 10,
  youtube_in: 11,
};

/**
 * Decodes the base64url JSON `post=` payload found on Krmzi episode pages
 * into safe, neutral-labeled playable embed servers.
 */
export function decodeKrmziPostServers(postParam: string): PlaybackServer[] {
  if (!postParam || typeof postParam !== 'string') return [];
  try {
    const cleaned = decodeURIComponent(postParam).replace(/-/g, '+').replace(/_/g, '/');
    const jsonStr =
      typeof Buffer !== 'undefined'
        ? Buffer.from(cleaned, 'base64').toString('utf8')
        : atob(cleaned);
    const payload = JSON.parse(jsonStr) as {
      servers?: { name?: string; id?: string }[];
    };
    const rawList = Array.isArray(payload.servers) ? payload.servers : [];

    const ranked = rawList
      .map((entry) => {
        const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
        const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
        const embedUrl = mapKrmziServerToEmbedUrl(name, id);
        if (!embedUrl) return null;
        return {
          embedUrl,
          priority: KRMZI_SERVER_PRIORITY[name] ?? 50,
        };
      })
      .filter((x): x is { embedUrl: string; priority: number } => x !== null)
      .sort((a, b) => a.priority - b.priority);

    const seen = new Set<string>();
    const servers: PlaybackServer[] = [];
    for (const item of ranked) {
      if (seen.has(item.embedUrl)) continue;
      seen.add(item.embedUrl);
      const num = servers.length + 1;
      servers.push({
        id: `srv-${num}`,
        label: `سيرفر ${toArabicDigits(num)}`,
        embedUrl: item.embedUrl,
        type: 'iframe',
      });
    }
    return servers;
  } catch {
    return [];
  }
}

/**
 * Extracts ALL episodes from a Krmzi /series/... page (sorted ascending 1..N).
 */
export function parseKrmziSeriesEpisodes(
  html: string,
  baseUrl: string,
  fallbackPoster?: string
): {
  seriesTitle?: string;
  posterUrl?: string;
  episodes: Episode[];
} {
  if (!html || typeof html !== 'string') return { episodes: [] };

  const ogImg = html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1];
  const h1Raw = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const seriesTitle = h1Raw ? cleanExternalTitle(h1Raw) : undefined;
  const posterUrl = sanitizeMediaUrl(ogImg || fallbackPoster);

  const blocks = html.split('<div class="block-post">').slice(1);
  const byNumber = new Map<string, Episode>();

  for (const rawBlock of blocks) {
    const block = rawBlock.slice(0, 1500);
    const hrefMatch = block.match(/<a\b[^>]*href=["']([^"']+)["']/i);
    if (!hrefMatch) continue;

    let externalUrl: string | undefined;
    try {
      const u = new URL(hrefMatch[1], baseUrl);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        externalUrl = u.toString();
      }
    } catch {
      continue;
    }

    const titleDivMatch = block.match(/<div\s+class=["']title["'][^>]*>([\s\S]*?)<\/div>/i);
    const titleAttrMatch = block.match(/<a\b[^>]*title=["']([^"']+)["']/i);
    const title = cleanExternalTitle(titleDivMatch?.[1] || titleAttrMatch?.[1] || '');
    if (!title) continue;

    const epNumMatch = block.match(
      /<div\s+class=["']episodeNum["'][\s\S]*?<span>(\d+)<\/span>/i
    );
    const number = Number(epNumMatch?.[1]) || extractEpisodeNumberFromTitle(title, byNumber.size + 1);

    const bgMatch = block.match(/background-image\s*:\s*url\(\s*["']?([^"')]+)["']?\s*\)/i);
    const imgMatch = block.match(/<img\b[^>]*?(?:data-src|src)=["']([^"']+)["']/i);
    let thumb: string | undefined = posterUrl;
    const rawThumb = bgMatch?.[1] || imgMatch?.[1];
    if (rawThumb && !/(logo|icon|favicon)/i.test(rawThumb)) {
      try {
        const pu = new URL(rawThumb, baseUrl);
        if (pu.protocol === 'https:' || pu.protocol === 'http:') {
          thumb = pu.toString();
        }
      } catch {
        thumb = posterUrl;
      }
    }

    const dedupeKey = `${number}-${externalUrl}`;
    if (byNumber.has(dedupeKey)) continue;
    byNumber.set(
      dedupeKey,
      buildEpisodeObject({
        id: `k-ep-${number}`,
        number,
        title,
        thumbnail: thumb,
        externalUrl,
      })
    );
  }

  const episodes = Array.from(byNumber.values()).sort((a, b) => a.number - b.number);
  return { seriesTitle, posterUrl, episodes };
}

/**
 * Extracts ALL episodes of the same series from a Larozaa video.php page (sorted ascending 1..N).
 */
export function parseLarozaaSeriesEpisodes(
  html: string,
  baseUrl: string,
  currentTitle: string,
  currentUrl?: string
): {
  posterUrl?: string;
  episodes: Episode[];
} {
  if (!html || typeof html !== 'string') return { episodes: [] };

  const ogImg = html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1];
  const posterUrl = sanitizeMediaUrl(ogImg);
  const seriesRoot = normalizeArabicSearch(extractSeriesTitleFromEpisode(currentTitle));

  const linkPattern =
    /<a\b[^>]*href=["']([^"']*video\.php\?vid=([a-zA-Z0-9]+))["'][^>]*title=["']([^"']+)["'][^>]*>/gi;
  const byVid = new Map<string, Episode>();

  let match: RegExpExecArray | null;
  while ((match = linkPattern.exec(html)) !== null) {
    const rawHref = match[1];
    const vid = match[2];
    const rawTitle = cleanExternalTitle(match[3]);
    if (!rawTitle || byVid.has(vid)) continue;

    if (seriesRoot.length >= 4) {
      const candidateRoot = normalizeArabicSearch(extractSeriesTitleFromEpisode(rawTitle));
      if (!candidateRoot.includes(seriesRoot) && !seriesRoot.includes(candidateRoot)) {
        continue;
      }
    }

    let resolvedUrl: string | undefined;
    try {
      const u = new URL(rawHref, baseUrl);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        resolvedUrl = u.toString();
      }
    } catch {
      continue;
    }

    const epNum = extractEpisodeNumberFromTitle(rawTitle, byVid.size + 1);
    byVid.set(
      vid,
      buildEpisodeObject({
        id: `l-ep-${vid}`,
        number: epNum,
        title: rawTitle,
        thumbnail: posterUrl,
        externalUrl: resolvedUrl,
      })
    );
  }

  // Ensure the currently viewed episode is always present in the list
  if (currentUrl) {
    try {
      const vid = new URL(currentUrl).searchParams.get('vid');
      if (vid && !byVid.has(vid)) {
        const epNum = extractEpisodeNumberFromTitle(currentTitle, byVid.size + 1);
        byVid.set(
          vid,
          buildEpisodeObject({
            id: `l-ep-${vid}`,
            number: epNum,
            title: cleanExternalTitle(currentTitle),
            thumbnail: posterUrl,
            externalUrl: currentUrl,
          })
        );
      }
    } catch {
      // ignore invalid currentUrl
    }
  }

  const episodes = Array.from(byVid.values()).sort((a, b) => a.number - b.number);
  return { posterUrl, episodes };
}

const LAROZAA_HOST_PRIORITY = [
  'okhd.site',
  'vidoba.org',
  'vidmoly.net',
  'mp4plus.org',
  'anafast.org',
  'mixdrop.top',
  'voe.sx',
];

/**
 * Extracts safe playable embed server URLs from a Larozaa play.php?vid=... page.
 */
export function parseLarozaaPlayServers(html: string): PlaybackServer[] {
  if (!html || typeof html !== 'string') return [];

  const urls: string[] = [];
  const dataRe = /data-embed-url=["']([^"']+)["']/gi;
  const iframeRe = /<iframe\b[^>]*src=["']([^"']+)["']/gi;

  let m: RegExpExecArray | null;
  while ((m = dataRe.exec(html)) !== null) {
    urls.push(m[1]);
  }
  while ((m = iframeRe.exec(html)) !== null) {
    urls.push(m[1]);
  }

  const seen = new Set<string>();
  const validUrls: string[] = [];
  for (const raw of urls) {
    const safe = sanitizeMediaUrl(raw.startsWith('//') ? `https:${raw}` : raw);
    if (!safe || seen.has(safe)) continue;
    // Skip obvious ad/tracker frames
    if (/(doubleclick|googlesyndication|googletagmanager|popads|adsterra)/i.test(safe)) {
      continue;
    }
    seen.add(safe);
    validUrls.push(safe);
  }

  validUrls.sort((a, b) => {
    const score = (urlStr: string) => {
      try {
        const host = new URL(urlStr).hostname.toLowerCase();
        const idx = LAROZAA_HOST_PRIORITY.findIndex((p) => host.endsWith(p));
        return idx === -1 ? 50 : idx;
      } catch {
        return 99;
      }
    };
    return score(a) - score(b);
  });

  return validUrls.slice(0, 12).map((embedUrl, idx) => ({
    id: `srv-${idx + 1}`,
    label: `سيرفر ${toArabicDigits(idx + 1)}`,
    embedUrl,
    type: 'iframe',
  }));
}

/**
 * Pure, eval-free unpacker for Dean Edwards p,a,c,k,e,d video embed scripts.
 */
export function unpackDeanEdwards(html: string): string | null {
  if (!html || typeof html !== 'string') return null;
  const match = html.match(
    /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]+?\}\('((?:[^'\\]|\\.)*)',(\d+),(\d+),'((?:[^'\\]|\\.)*)'\.split\('\|'\)/
  );
  if (!match) return null;

  const p = match[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
  const radix = Number(match[2]);
  let count = Number(match[3]);
  const dictRaw = match[4].split('|');
  if (!Number.isFinite(radix) || radix < 2 || radix > 62 || !Number.isFinite(count) || count > 2000) {
    return null;
  }

  const encode = (n: number): string => {
    const prefix = n < radix ? '' : encode(Math.floor(n / radix));
    const rem = n % radix;
    const digit = rem > 35 ? String.fromCharCode(rem + 29) : rem.toString(36);
    return prefix + digit;
  };

  const lookup = new Map<string, string>();
  while (count-- > 0) {
    const key = encode(count);
    lookup.set(key, dictRaw[count] || key);
  }

  return p.replace(/\b\w+\b/g, (word) => lookup.get(word) ?? word);
}

/**
 * Extracts a direct playable HLS (.m3u8) or MP4 stream URL from an embed page HTML
 * (checking both raw HTML and safely unpacked player JS).
 */
export function extractDirectStreamUrl(
  html: string
): { url: string; kind: 'hls' | 'mp4' } | null {
  if (!html || typeof html !== 'string') return null;
  const unpacked = unpackDeanEdwards(html);
  const candidates = [unpacked, html].filter((s): s is string => Boolean(s));

  for (const text of candidates) {
    const hlsMatch = text.match(/https?:\/\/[^"'\s\\<>]+\.m3u8[^"'\s\\<>]*/i);
    if (hlsMatch?.[0]) {
      const cleaned = hlsMatch[0].replace(/\\\//g, '/');
      const safe = sanitizeMediaUrl(cleaned);
      if (safe && !/(preview|trailer|preroll|vast|ad_)/i.test(safe)) {
        return { url: safe, kind: 'hls' };
      }
    }
    const mp4Match = text.match(/https?:\/\/[^"'\s\\<>]+\.mp4[^"'\s\\<>]*/i);
    if (mp4Match?.[0]) {
      const cleaned = mp4Match[0].replace(/\\\//g, '/');
      const safe = sanitizeMediaUrl(cleaned);
      if (safe && !/(preview|trailer|preroll|vast|ad_)/i.test(safe)) {
        return { url: safe, kind: 'mp4' };
      }
    }
  }

  return null;
}

/**
 * Deduplicates series cards across multiple pages/categories by normalized series title,
 * keeping each series represented once with a clean series name.
 */
export function deduplicateCatalogSeries(items: MediaItem[]): MediaItem[] {
  const seen = new Set<string>();
  const out: MediaItem[] = [];

  for (const item of items) {
    const cleanTitle =
      item.category === 'series'
        ? extractSeriesTitleFromEpisode(item.title) || item.title
        : item.title;
    const key = `${item.category}:${normalizeArabicSearch(cleanTitle)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(
      item.category === 'series' && cleanTitle !== item.title
        ? { ...item, title: cleanTitle }
        : item
    );
  }

  return out;
}

/**
 * Returns the highest known episode number for a media item across seasons
 * and the catalog-level latestEpisodeNumber hint.
 */
export function getLatestEpisodeNumber(item: MediaItem): number {
  let maxEp = item.latestEpisodeNumber ?? 0;
  for (const season of item.seasons || []) {
    for (const ep of season.episodes || []) {
      if (Number.isFinite(ep.number) && ep.number > maxEp) {
        maxEp = ep.number;
      }
    }
  }
  return maxEp;
}

/**
 * Detects favorited series whose latest episode number exceeds the user's
 * last-seen episode number snapshot.
 */
export function computeFavoriteUpdates(
  items: MediaItem[],
  favoriteIds: string[],
  seenEpisodeMap: Record<string, number>
): FavoriteEpisodeUpdate[] {
  if (!Array.isArray(favoriteIds) || favoriteIds.length === 0) return [];
  const favSet = new Set(favoriteIds);
  const updates: FavoriteEpisodeUpdate[] = [];

  for (const item of items) {
    if (item.category !== 'series' || !favSet.has(item.id)) continue;
    const latestEpisode = getLatestEpisodeNumber(item);
    const hasSeenEntry = Object.prototype.hasOwnProperty.call(seenEpisodeMap, item.id);
    if (!hasSeenEntry) continue;
    const previousEpisode = seenEpisodeMap[item.id] ?? 0;
    if (latestEpisode > previousEpisode) {
      updates.push({
        itemId: item.id,
        title: item.title,
        posterUrl: item.posterUrl,
        previousEpisode,
        latestEpisode,
        newCount: latestEpisode - previousEpisode,
      });
    }
  }

  updates.sort((a, b) => b.newCount - a.newCount || b.latestEpisode - a.latestEpisode);
  return updates;
}

/**
 * Determines whether playback should automatically resume from saved time
 * (skipping tiny intro offsets and nearly-completed items).
 */
export function shouldResumeFromTime(savedTimeSec: number, durationSec: number): boolean {
  if (!Number.isFinite(savedTimeSec) || !Number.isFinite(durationSec)) return false;
  if (durationSec <= 30) return false;
  return savedTimeSec >= 10 && savedTimeSec < durationSec - 20;
}

/**
 * Returns top instant live search matches across title, genre, and cast.
 */
export function getQuickSearchResults(
  items: MediaItem[],
  query: string,
  maxItems = 6
): MediaItem[] {
  const norm = normalizeArabicSearch(query || '');
  if (!norm) return [];

  const scored: { item: MediaItem; rank: number }[] = [];
  for (const item of items) {
    const titleNorm = normalizeArabicSearch(item.title);
    const metaNorm = normalizeArabicSearch(
      `${item.genre} ${item.cast.map((c) => c.name).join(' ')}`
    );

    if (titleNorm.startsWith(norm)) {
      scored.push({ item, rank: 300 + item.viewsScore });
    } else if (titleNorm.includes(norm)) {
      scored.push({ item, rank: 200 + item.viewsScore });
    } else if (metaNorm.includes(norm)) {
      scored.push({ item, rank: 100 + item.viewsScore });
    }
  }

  scored.sort((a, b) => b.rank - a.rank);
  return scored.slice(0, maxItems).map((s) => s.item);
}

export interface EpisodeRangeBucket {
  key: string;
  label: string;
  episodes: Episode[];
}

/**
 * Splits large episode lists into manageable range tabs (e.g. ١ - ٣٠, ٣١ - ٦٠).
 */
export function buildEpisodeRanges(
  episodes: Episode[],
  chunkSize = 30
): EpisodeRangeBucket[] {
  if (!Array.isArray(episodes) || episodes.length === 0) return [];
  if (episodes.length <= chunkSize) {
    return [{ key: 'all', label: 'جميع الحلقات', episodes }];
  }

  const buckets: EpisodeRangeBucket[] = [];
  for (let i = 0; i < episodes.length; i += chunkSize) {
    const slice = episodes.slice(i, i + chunkSize);
    const firstNum = slice[0].number;
    const lastNum = slice[slice.length - 1].number;
    const minN = Math.min(firstNum, lastNum);
    const maxN = Math.max(firstNum, lastNum);
    buckets.push({
      key: `${i}`,
      label: `${toArabicDigits(minN)} – ${toArabicDigits(maxN)}`,
      episodes: slice,
    });
  }
  return buckets;
}

/**
 * Picks up to `maxItems` similar series/movies matching category & genre.
 */
export function getRelatedItems(
  catalog: MediaItem[],
  currentItem: MediaItem,
  maxItems = 5
): MediaItem[] {
  const candidates = catalog.filter((i) => i.id !== currentItem.id);
  const scored = candidates.map((cand) => {
    let score = cand.viewsScore * 0.1;
    if (cand.category === currentItem.category) score += 50;
    if (cand.genre === currentItem.genre) score += 35;
    if (cand.posterUrl) score += 10;
    return { cand, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxItems).map((s) => s.cand);
}


