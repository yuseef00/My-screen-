import type {
  Episode,
  FavoriteEpisodeUpdate,
  FilterOptions,
  MediaItem,
  PlaybackServer,
  PosterTheme,
  Season,
  SourceId,
  SubtitleCue,
  WatchProgressEntry,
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
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // remove tashkeel & tatweel
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

const ARABIC_STOPWORDS = new Set([
  'مسلسل',
  'فيلم',
  'افلام',
  'مسلسلات',
  'الحلقه',
  'حلقه',
  'مترجم',
  'مترجمه',
  'مدبلج',
  'مدبلجه',
  'اون',
  'لاين',
  'كامل',
  'كامله',
  'hd',
  'في',
  'من',
  'على',
  'عن',
]);

function extractSearchTokens(text: string): string[] {
  const norm = normalizeArabicSearch(text);
  if (!norm) return [];
  return norm
    .split(/[\s\-–|_:.,/()]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !ARABIC_STOPWORDS.has(t));
}

/**
 * Multi-token Arabic relevance scorer across title, genre, cast, and description.
 * Returns 0 when the query does not match.
 */
export function scoreArabicRelevance(item: MediaItem, rawQuery: string): number {
  const normQuery = normalizeArabicSearch(rawQuery || '');
  if (!normQuery) return 0;

  const titleNorm = normalizeArabicSearch(item.title);
  const genreNorm = normalizeArabicSearch(item.genre);
  const castNorm = normalizeArabicSearch(item.cast.map((c) => c.name).join(' '));
  const descNorm = normalizeArabicSearch(item.description);

  const tokens = normQuery.split(/\s+/).filter((t) => t.length >= 1);
  if (tokens.length === 0) return 0;

  let score = 0;

  if (titleNorm === normQuery) {
    score += 500;
  } else if (titleNorm.startsWith(normQuery)) {
    score += 360;
  } else if (titleNorm.includes(normQuery)) {
    score += 240;
  }

  let matchedInTitle = 0;
  let matchedAnywhere = 0;
  const fullHaystack = `${titleNorm} ${genreNorm} ${castNorm} ${descNorm}`;

  for (const token of tokens) {
    if (titleNorm.includes(token)) {
      matchedInTitle += 1;
      matchedAnywhere += 1;
      score += 55;
    } else if (genreNorm.includes(token) || castNorm.includes(token)) {
      matchedAnywhere += 1;
      score += 32;
    } else if (descNorm.includes(token)) {
      matchedAnywhere += 1;
      score += 18;
    } else if (fullHaystack.includes(token)) {
      matchedAnywhere += 1;
      score += 12;
    }
  }

  if (matchedAnywhere === 0) return 0;

  // Require all meaningful tokens to match when query has 2+ tokens
  if (tokens.length > 1 && matchedAnywhere < tokens.length) {
    return 0;
  }

  if (matchedInTitle === tokens.length) {
    score += 120;
  }

  score += item.viewsScore * 0.25 + item.rating * 1.5;
  if (item.posterUrl) score += 8;

  return score;
}

export function filterAndSortCatalog(items: MediaItem[], options: FilterOptions): MediaItem[] {
  const normalizedQuery = normalizeArabicSearch(options.query || '');
  const continueSet = new Set(options.continueIds || []);
  const relevanceById = new Map<string, number>();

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
      const rel = scoreArabicRelevance(item, normalizedQuery);
      if (rel <= 0) return false;
      relevanceById.set(item.id, rel);
    }

    return true;
  });

  const sorted = [...filtered];
  if (normalizedQuery && options.sortBy === 'trending') {
    sorted.sort(
      (a, b) =>
        (relevanceById.get(b.id) ?? 0) - (relevanceById.get(a.id) ?? 0) ||
        b.viewsScore - a.viewsScore
    );
  } else if (options.sortBy === 'rating') {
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
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

const NAV_NOISE_PATTERNS = [
  /^(الرئيسيه|المسلسلات|الافلام|رمضان|قائمه المسلسلات|اضيف حديثا|الاكثر مشاهده|اتصل بنا|تواصل|تسجيل|دخول|سياسه|شروط|الخصوصيه|مسلسلات|افلام|القناه|البث المباشر|الاعلانات|مباشر|المزيد|عرض الكل)$/i,
  /(موقع قرمزي|موقع كرمزي|موقع لاروزا|فيديو لاروزا|موقع لازورا|فيديو لازورا|قصه عشق|قصة عشق|برستيج|تليجرام|انستغرام|فيسبوك|تويتر|يوتيوب)/i,
];

const NOISE_KEYWORDS = /(قريبا|قريبآ|قادم|إعلان|اعلان|coming|soon|teaser|trailer|الحلقة 0|ح 0)/i;

function isSiteNoiseTitle(normalizedTitle: string): boolean {
  if (normalizedTitle.length < 5) return true;
  if (NAV_NOISE_PATTERNS.some((re) => re.test(normalizedTitle))) return true;
  if (NOISE_KEYWORDS.test(normalizedTitle)) return true;
  if (normalizedTitle.length < 8 && !/(مسلسل|فيلم|حلقه|الحلقه)/.test(normalizedTitle)) {
    return true;
  }
  return false;
}

function cleanExternalTitle(raw: string): string {
  return stripHtmlTags(raw)
    .replace(/\s*[-–|]\s*(قرمزي|كرمزي|لاروزا|فيديو لاروزا|لازورا|فيديو لازورا|lazora|قصة عشق).*$/i, '')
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
 * Exact parser for larozaa-tv.website & lazora1.beauty (.thumbnail cards with video.php / watch.php links and pm-label-duration).
 */
export function parseLarozaaHtml(
  html: string,
  baseUrl: string,
  defaultCategory: 'series' | 'movie' = 'series',
  genreLabel?: string,
  sourceId: SourceId = 'larozaa'
): MediaItem[] {
  if (!html || typeof html !== 'string') return [];

  const blocks = html.split('<div class="thumbnail">').slice(1);
  const seen = new Set<string>();
  const results: MediaItem[] = [];

  for (const rawBlock of blocks) {
    if (results.length >= 60) break;
    // Cards on lazora1.beauty may embed an inline .ribon <style> block before <img>
    const block = rawBlock.slice(0, 2800);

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

    const videoTitleMatch =
      block.match(
        /<a\b[^>]*href=["'][^"']*(?:video\.php|watch\.php|episode)[^"']*["'][^>]*title=["']([^"']+)["']/i
      ) ||
      block.match(
        /<a\b[^>]*title=["']([^"']+)["'][^>]*href=["'][^"']*(?:video\.php|watch\.php|episode)[^"']*["']/i
      );
    const h3Match = block.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const altMatch = block.match(/<img\b[^>]*alt=["']([^"']+)["']/i);
    const rawTitle = videoTitleMatch?.[1] || h3Match?.[1] || altMatch?.[1] || '';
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
        id: `ext-${sourceId}-${isMovie ? 'mov' : 'ep'}-${results.length + 1}`,
        title: displayTitle,
        category: isMovie ? 'movie' : 'series',
        genre: genreLabel || (isMovie ? 'أفلام' : 'دراما عربية'),
        sourceId,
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

const KRMZE_GENRE_SLUGS = new Set([
  'romance',
  'family',
  'action-adventure',
  'crime',
  'war',
  'history',
  'comedy',
  'drama',
  'historical',
  'turkish',
]);

function isKrmzeGenreOrNavUrl(url: URL): boolean {
  if (url.pathname === '/series.php') {
    const slug = (url.searchParams.get('s') || '').toLowerCase();
    if (!slug || KRMZE_GENRE_SLUGS.has(slug)) return true;
  }
  return false;
}

/**
 * Exact parser for krmze.org (<a class="kz-card"> cards for episodes, series, and movies).
 */
export function parseKrmzeHtml(
  html: string,
  baseUrl: string,
  defaultCategory: 'series' | 'movie' = 'series',
  genreLabel?: string
): MediaItem[] {
  if (!html || typeof html !== 'string') return [];

  const cardPattern = /<a\b([^>]*class=["'][^"']*\bkz-card\b[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi;
  const seen = new Set<string>();
  const results: MediaItem[] = [];

  let match: RegExpExecArray | null;
  while ((match = cardPattern.exec(html)) !== null && results.length < 80) {
    const attrs = match[1];
    const inner = match[2];

    // Skip upcoming placeholders ("قريبًا") and actor/nav cards without playable videos
    if (/kz-x\b/i.test(inner) || /<u>\s*قريب[اً]?\s*<\/u>/i.test(inner)) {
      continue;
    }

    const hrefMatch = attrs.match(/\bhref=["']([^"']+)["']/i);
    if (!hrefMatch) continue;

    let externalUrl: string | undefined;
    let parsedUrl: URL | undefined;
    try {
      const u = new URL(hrefMatch[1], baseUrl);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
      if (isKrmzeGenreOrNavUrl(u)) continue;
      if (!/\/(?:video\.php|series\.php|movies?\.php|watch\.php)/i.test(u.pathname)) continue;
      externalUrl = u.toString();
      parsedUrl = u;
    } catch {
      continue;
    }

    const titleAttrMatch = attrs.match(/\btitle=["']([^"']+)["']/i);
    const t1Match = inner.match(/<span\s+class=["'][^"']*\bkz-t1\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const rawTitle = titleAttrMatch?.[1] || t1Match?.[1] || '';
    const title = cleanExternalTitle(rawTitle);
    if (!title || title.length < 3 || !/[\u0600-\u06FF]/.test(title)) continue;

    const isMovie =
      defaultCategory === 'movie' ||
      /فيلم/.test(title) ||
      (parsedUrl ? /movies?\.php/i.test(parsedUrl.pathname) : false);
    const displayTitle = isMovie ? title : extractSeriesTitleFromEpisode(title) || title;

    const norm = normalizeArabicSearch(displayTitle);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);

    const imgMatch = inner.match(/<img\b[^>]*?(?:data-src|src)=["']([^"']+)["']/i);
    let posterUrl: string | undefined;
    const rawPoster = imgMatch?.[1];
    if (rawPoster && !/(logo|icon|favicon|avatar)/i.test(rawPoster)) {
      try {
        const pu = new URL(rawPoster, baseUrl);
        if (pu.protocol === 'https:' || pu.protocol === 'http:') {
          posterUrl = pu.toString();
        }
      } catch {
        posterUrl = undefined;
      }
    }

    const dataEpMatch = attrs.match(/\bdata-ep=["'](\d+)["']/i);
    const bEpMatch = inner.match(/<(?:b|strong)>(\d+)<\/(?:b|strong)>/i);
    const titleEpMatch = title.match(/(?:الحلقة|الحلقه)\s*(\d+)/);
    const epNum = Number(dataEpMatch?.[1] || bEpMatch?.[1] || titleEpMatch?.[1] || 1);
    const durMatch = inner.match(/<i>([\d:]+)<\/i>/i)?.[1];

    results.push(
      buildScrapedItem({
        id: `ext-krmze-${isMovie ? 'mov' : 'ep'}-${results.length + 1}`,
        title: displayTitle,
        category: isMovie ? 'movie' : 'series',
        genre: genreLabel || (isMovie ? 'أفلام تركية' : 'دراما تركية'),
        sourceId: 'krmze',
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
 * Delegates to dedicated Krmze / Krmzi / Larozaa card parsers when matching structure is present.
 */
export function parseExternalHtmlCatalog(
  html: string,
  baseUrl: string,
  sourceId: SourceId
): MediaItem[] {
  if (!html || typeof html !== 'string') return [];

  if (sourceId === 'krmze' && html.includes('kz-card')) {
    const krmzeItems = parseKrmzeHtml(html, baseUrl);
    if (krmzeItems.length > 0) return krmzeItems;
  }

  if (sourceId === 'krmzi' && html.includes('block-post')) {
    const krmziItems = parseKrmziHtml(html, baseUrl);
    if (krmziItems.length > 0) return krmziItems;
  }

  if ((sourceId === 'larozaa' || sourceId === 'lazora') && html.includes('class="thumbnail"')) {
    const larozaaItems = parseLarozaaHtml(html, baseUrl, 'series', undefined, sourceId);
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

export function hasExplicitEpisodeNumber(title: string): boolean {
  if (!title || typeof title !== 'string') return false;
  const normalizedDigits = title.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  if (/(?:الحلقه|الحلقة|حلقه|حلقة|ep(?:isode)?)\s*\.?\s*\d{1,4}/i.test(normalizedDigits)) {
    return true;
  }
  return /(?:^|\s)\d{1,3}\s*$/.test(normalizedDigits.trim());
}

export function extractEpisodeNumberFromTitle(title: string, fallback = 1): number {
  const normalizedDigits = title.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  const m = normalizedDigits.match(/(?:الحلقه|الحلقة|حلقه|حلقة|ep(?:isode)?)\s*\.?\s*(\d{1,4})/i);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const trailing = normalizedDigits.match(/\b(\d{1,3})\s*$/);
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
    .replace(/\s*(?:مترجم(?:ة)?|مدبلج(?:ة)?)\s*$/i, '')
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
 * Extracts the series landing page URL from a krmze.org/video.php?vid=... HTML page.
 */
export function extractSeriesUrlFromKrmzeVideoHtml(html: string, baseUrl: string): string | null {
  if (!html || typeof html !== 'string') return null;

  const jsonLdMatch = html.match(
    /"partOfSeries"\s*:\s*\{[^}]*"url"\s*:\s*"([^"]+)"/i
  );
  if (jsonLdMatch?.[1]) {
    try {
      const candidate = new URL(jsonLdMatch[1].replace(/\\\//g, '/'), baseUrl);
      if (
        (candidate.protocol === 'https:' || candidate.protocol === 'http:') &&
        !isKrmzeGenreOrNavUrl(candidate)
      ) {
        return candidate.toString();
      }
    } catch {
      // fall through to anchor search
    }
  }

  const linkRe = /<a\b[^>]*href=["']([^"']*series\.php\?s=[^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    try {
      const candidate = new URL(m[1], baseUrl);
      if (
        (candidate.protocol === 'https:' || candidate.protocol === 'http:') &&
        !isKrmzeGenreOrNavUrl(candidate)
      ) {
        return candidate.toString();
      }
    } catch {
      // ignore invalid URL
    }
  }

  return null;
}

/**
 * Extracts ALL episodes from a krmze.org/series.php?s=... page (sorted ascending 1..N).
 */
export function parseKrmzeSeriesEpisodes(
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

  const epStart = html.indexOf('id="episodes"');
  let epSection = epStart !== -1 ? html.slice(epStart) : html;
  const endSectionIdx = epSection.indexOf('</section>');
  if (epStart !== -1 && endSectionIdx !== -1) {
    epSection = epSection.slice(0, endSectionIdx);
  }

  const cardPattern = /<a\b([^>]*class=["'][^"']*\bkz-card\b[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi;
  const byVid = new Map<string, Episode>();

  let match: RegExpExecArray | null;
  while ((match = cardPattern.exec(epSection)) !== null) {
    const attrs = match[1];
    const inner = match[2];
    const hrefMatch = attrs.match(/\bhref=["']([^"']*video\.php\?vid=([a-zA-Z0-9_-]+)[^"']*)["']/i);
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

    const vid = hrefMatch[2];
    if (byVid.has(vid)) continue;

    const titleAttrMatch = attrs.match(/\btitle=["']([^"']+)["']/i);
    const t1Match = inner.match(/<span\s+class=["'][^"']*\bkz-t1\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const title = cleanExternalTitle(titleAttrMatch?.[1] || t1Match?.[1] || '');
    if (!title) continue;

    const dataEp = attrs.match(/\bdata-ep=["'](\d+)["']/i)?.[1];
    const strongEp = inner.match(/<(?:strong|b)>(\d+)<\/(?:strong|b)>/i)?.[1];
    const number =
      Number(dataEp || strongEp) || extractEpisodeNumberFromTitle(title, byVid.size + 1);
    const durLabel = inner.match(/<i>([\d:]+)<\/i>/i)?.[1];

    const imgMatch = inner.match(/<img\b[^>]*?(?:data-src|src)=["']([^"']+)["']/i);
    let thumb: string | undefined = posterUrl;
    if (imgMatch?.[1] && !/(logo|icon|favicon)/i.test(imgMatch[1])) {
      try {
        const pu = new URL(imgMatch[1], baseUrl);
        if (pu.protocol === 'https:' || pu.protocol === 'http:') {
          thumb = pu.toString();
        }
      } catch {
        thumb = posterUrl;
      }
    }

    byVid.set(
      vid,
      buildEpisodeObject({
        id: `kz-ep-${vid}`,
        number,
        title,
        durationLabel: durLabel,
        durationSec: durLabel ? parseDurationLabelToSec(durLabel) : undefined,
        thumbnail: thumb,
        externalUrl,
      })
    );
  }

  const episodes = Array.from(byVid.values()).sort((a, b) => a.number - b.number);
  return { seriesTitle, posterUrl, episodes };
}

/**
 * Extracts embed iframe URLs and multi-server tab links (?serv=N) from krmze.org
 * video pages or wrapper players (vidtube.buzz, w.anaplayer.online/albaplayer, etc.).
 */
export function extractKrmzePlayerEmbeds(
  html: string,
  baseUrl: string
): {
  iframeUrls: string[];
  serverTabUrls: string[];
} {
  if (!html || typeof html !== 'string') {
    return { iframeUrls: [], serverTabUrls: [] };
  }

  let baseOriginPath = '';
  try {
    const bu = new URL(baseUrl);
    baseOriginPath = `${bu.origin}${bu.pathname}`;
  } catch {
    baseOriginPath = '';
  }

  const iframeUrls: string[] = [];
  const seenIframes = new Set<string>();
  const iframeRe = /<iframe\b[^>]*src=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = iframeRe.exec(html)) !== null) {
    const raw = m[1].startsWith('//') ? `https:${m[1]}` : m[1];
    const safe = sanitizeMediaUrl(raw);
    if (!safe || seenIframes.has(safe)) continue;
    if (/(doubleclick|googlesyndication|googletagmanager|popads|adsterra|exoclick|juicyads|hilltopads|propellerads|onclickads|youtube-nocookie\.com\/embed)/i.test(safe)) {
      continue;
    }
    if (baseOriginPath && safe.startsWith(baseOriginPath) && /[?&]serv=0\b/i.test(safe)) {
      continue;
    }
    seenIframes.add(safe);
    iframeUrls.push(safe);
  }

  const serverTabUrls: string[] = [];
  const seenTabs = new Set<string>();
  const tabRe = /<a\b[^>]*href=["']([^"']*[?&]serv=[1-9]\d*[^"']*)["']/gi;
  while ((m = tabRe.exec(html)) !== null && serverTabUrls.length < 8) {
    try {
      const resolved = new URL(m[1], baseUrl).toString();
      const safe = sanitizeMediaUrl(resolved);
      if (!safe || seenTabs.has(safe)) continue;
      seenTabs.add(safe);
      serverTabUrls.push(safe);
    } catch {
      // ignore invalid URL
    }
  }

  return { iframeUrls, serverTabUrls };
}

function extractTrailingSeasonMarker(normalizedRoot: string): string | null {
  const m = normalizedRoot.match(/(?:\s+|الموسم\s+)(\d+|الاول|الثاني|الثالث|الرابع|الخامس)\s*$/);
  if (!m) return null;
  const token = m[1];
  if (token === 'الاول' || token === '1') return '1';
  if (token === 'الثاني') return '2';
  if (token === 'الثالث') return '3';
  if (token === 'الرابع') return '4';
  if (token === 'الخامس') return '5';
  return token;
}

function isMatchingSeriesRoot(seriesRoot: string, candidateRoot: string): boolean {
  if (!seriesRoot || !candidateRoot) return false;
  if (seriesRoot === candidateRoot) return true;

  const expectedSeason = extractTrailingSeasonMarker(seriesRoot);
  const candidateSeason = extractTrailingSeasonMarker(candidateRoot);
  // Do not mix Season 1 ("بيت بابا") with Season 2 ("بيت بابا 2")
  if (expectedSeason !== candidateSeason) return false;

  return candidateRoot.includes(seriesRoot) || seriesRoot.includes(candidateRoot);
}

/**
 * Extracts ALL episodes of the same series from a Larozaa / Lazora watch page (sorted ascending 1..N).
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

  const anchorPattern = /<a\b([^>]*?(?:video|watch)\.php\?vid=[a-zA-Z0-9_-]+[^>]*)>/gi;
  const byNumber = new Map<number, { episode: Episode; exactMatch: boolean }>();
  const seenVids = new Set<string>();
  let fallbackSingle: Episode | null = null;
  const promoRegex = /(?:برومو|اعلان|إعلان|تشويق|تريلر|trailer|promo|teaser)/i;

  let match: RegExpExecArray | null;
  while ((match = anchorPattern.exec(html)) !== null) {
    const attrs = match[1];
    const hrefMatch = attrs.match(/\bhref=["']([^"']*(?:video|watch)\.php\?vid=([a-zA-Z0-9_-]+)[^"']*)["']/i);
    if (!hrefMatch) continue;
    const rawHref = hrefMatch[1];
    const vid = hrefMatch[2];
    if (seenVids.has(vid)) continue;

    const titleMatch = attrs.match(/\btitle=["']([^"']+)["']/i);
    const rawTitle = cleanExternalTitle(titleMatch?.[1] || '');
    if (!rawTitle || promoRegex.test(rawTitle)) continue;

    const candidateRoot = normalizeArabicSearch(extractSeriesTitleFromEpisode(rawTitle));
    if (seriesRoot.length >= 4 && !isMatchingSeriesRoot(seriesRoot, candidateRoot)) {
      continue;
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

    seenVids.add(vid);

    // Reject series-hub/overview links that carry no explicit episode number so they never become phantom episodes
    if (!hasExplicitEpisodeNumber(rawTitle)) {
      if (!fallbackSingle && candidateRoot === seriesRoot) {
        fallbackSingle = buildEpisodeObject({
          id: `l-ep-${vid}`,
          number: 1,
          title: rawTitle,
          thumbnail: posterUrl,
          externalUrl: resolvedUrl,
        });
      }
      continue;
    }

    const epNum = extractEpisodeNumberFromTitle(rawTitle, byNumber.size + 1);
    const exactMatch = candidateRoot === seriesRoot;
    const existing = byNumber.get(epNum);
    if (!existing || (!existing.exactMatch && exactMatch)) {
      byNumber.set(epNum, {
        exactMatch,
        episode: buildEpisodeObject({
          id: `l-ep-${vid}`,
          number: epNum,
          title: rawTitle,
          thumbnail: posterUrl,
          externalUrl: resolvedUrl,
        }),
      });
    }
  }

  // Ensure the currently viewed episode is present ONLY if it is actually an episode URL
  // (avoid adding a series-hub title without an episode number as a phantom episode N+1)
  if (currentUrl) {
    try {
      const vid = new URL(currentUrl).searchParams.get('vid');
      const hasExplicitEp = hasExplicitEpisodeNumber(currentTitle) && !promoRegex.test(currentTitle);
      if (vid && !seenVids.has(vid) && (hasExplicitEp || byNumber.size === 0)) {
        const epNum = extractEpisodeNumberFromTitle(currentTitle, byNumber.size + 1);
        if (!byNumber.has(epNum)) {
          byNumber.set(epNum, {
            exactMatch: true,
            episode: buildEpisodeObject({
              id: `l-ep-${vid}`,
              number: epNum,
              title: cleanExternalTitle(currentTitle),
              thumbnail: posterUrl,
              externalUrl: currentUrl,
            }),
          });
        }
      }
    } catch {
      // ignore invalid currentUrl
    }
  }

  if (byNumber.size === 0 && fallbackSingle) {
    return { posterUrl, episodes: [fallbackSingle] };
  }

  const episodes = Array.from(byNumber.values())
    .map((entry) => entry.episode)
    .sort((a, b) => a.number - b.number);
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
    if (/(doubleclick|googlesyndication|googletagmanager|popads|adsterra|exoclick|juicyads|hilltopads|propellerads|onclickads|betting|casino)/i.test(safe)) {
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

function canonicalDedupKey(item: MediaItem): string {
  const base =
    item.category === 'series'
      ? extractSeriesTitleFromEpisode(item.title) || item.title
      : cleanExternalTitle(item.title);
  const stripped = normalizeArabicSearch(base)
    .replace(/^(?:مسلسل|فيلم)\s+/, '')
    .replace(/\s*(?:مترجم|مترجمه|مدبلج|مدبلجه|كامل|اون لاين|hd|4k)+\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${item.category}:${stripped || normalizeArabicSearch(base)}`;
}

function collectDistinctAlternateUrls(
  primaryUrl: string | undefined,
  ...items: MediaItem[]
): string[] | undefined {
  const seenHosts = new Set<string>();
  const seenUrls = new Set<string>();
  if (primaryUrl) {
    seenUrls.add(primaryUrl);
    try {
      seenHosts.add(new URL(primaryUrl).hostname);
    } catch {
      // ignore invalid URL
    }
  }

  const alts: string[] = [];
  for (const it of items) {
    const candidates = [it.externalUrl, ...(it.alternateUrls || [])];
    for (const u of candidates) {
      if (!u || seenUrls.has(u)) continue;
      let host = '';
      try {
        host = new URL(u).hostname;
      } catch {
        continue;
      }
      if (seenHosts.has(host)) continue;
      seenUrls.add(u);
      seenHosts.add(host);
      alts.push(u);
      if (alts.length >= 4) return alts;
    }
  }
  return alts.length > 0 ? alts : undefined;
}

const EPISODE_SOURCE_PRIORITY: Record<SourceId, number> = {
  krmze: 4,
  lazora: 3,
  krmzi: 2,
  larozaa: 1,
};

/**
 * Merges episode lists fetched across multiple sources for the same series into a complete 1..N list,
 * preferring sources with faster native HLS playback when the same episode number appears in multiple providers.
 */
export function mergeEpisodesAcrossSources(
  lists: Array<{ source: SourceId; episodes: Episode[] }>
): Episode[] {
  const byNumber = new Map<number, { priority: number; episode: Episode }>();
  const hasAnyExplicit = lists.some((list) =>
    list.episodes.some((ep) => ep && hasExplicitEpisodeNumber(ep.title))
  );

  for (const list of lists) {
    const priority = EPISODE_SOURCE_PRIORITY[list.source] ?? 0;
    for (const ep of list.episodes) {
      if (!ep || !Number.isFinite(ep.number) || ep.number <= 0) continue;
      if (hasAnyExplicit && !hasExplicitEpisodeNumber(ep.title)) continue;
      const existing = byNumber.get(ep.number);
      if (!existing || priority > existing.priority) {
        byNumber.set(ep.number, { priority, episode: ep });
      }
    }
  }

  return Array.from(byNumber.values())
    .map((entry) => entry.episode)
    .sort((a, b) => a.number - b.number);
}

/**
 * Deduplicates series & movie cards across multiple pages/sources by canonical Arabic title,
 * merging the richest metadata (real poster priority, max latestEpisodeNumber, alternateUrls, and multi-source viewsScore boost).
 */
export function deduplicateCatalogSeries(items: MediaItem[]): MediaItem[] {
  const byKey = new Map<string, MediaItem>();

  for (const item of items) {
    const cleanTitle =
      item.category === 'series'
        ? extractSeriesTitleFromEpisode(item.title) || item.title
        : item.title;
    const normalizedItem: MediaItem =
      item.category === 'series' && cleanTitle !== item.title
        ? { ...item, title: cleanTitle }
        : item;

    const key = canonicalDedupKey(normalizedItem);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, normalizedItem);
      continue;
    }

    const bestPoster = existing.posterUrl || normalizedItem.posterUrl;
    const bestBackdrop = existing.backdropUrl || normalizedItem.backdropUrl || bestPoster;
    const bestEpisodeNum = Math.max(
      existing.latestEpisodeNumber ?? 0,
      normalizedItem.latestEpisodeNumber ?? 0
    );
    const preferIncomingSource =
      (!existing.posterUrl && Boolean(normalizedItem.posterUrl)) ||
      (normalizedItem.source === 'krmze' && existing.source !== 'krmze');

    const primary = preferIncomingSource ? normalizedItem : existing;
    const secondary = preferIncomingSource ? existing : normalizedItem;
    const alternateUrls = collectDistinctAlternateUrls(primary.externalUrl, primary, secondary);

    byKey.set(key, {
      ...primary,
      posterUrl: bestPoster,
      backdropUrl: bestBackdrop,
      alternateUrls,
      latestEpisodeNumber:
        bestEpisodeNum > 0 ? bestEpisodeNum : primary.latestEpisodeNumber,
      hasNewEpisode: Boolean(existing.hasNewEpisode || normalizedItem.hasNewEpisode),
      isTrending: Boolean(existing.isTrending || normalizedItem.isTrending),
      viewsScore: Math.min(100, Math.max(existing.viewsScore, normalizedItem.viewsScore) + 3),
      rating: Math.max(existing.rating, normalizedItem.rating),
      description:
        primary.description.length >= secondary.description.length
          ? primary.description
          : secondary.description,
      seasons:
        primary.seasons[0]?.episodes.length >= secondary.seasons[0]?.episodes.length
          ? primary.seasons
          : secondary.seasons,
    });
  }

  return Array.from(byKey.values());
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
 * Returns top instant live search matches ranked by multi-token Arabic relevance.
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
    const rank = scoreArabicRelevance(item, norm);
    if (rank > 0) {
      scored.push({ item, rank });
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
 * Picks up to `maxItems` similar series/movies using category, genre, title keyword overlap,
 * and rating/year proximity.
 */
export function getRelatedItems(
  catalog: MediaItem[],
  currentItem: MediaItem,
  maxItems = 5
): MediaItem[] {
  const currentTokens = new Set(extractSearchTokens(currentItem.title));
  const candidates = catalog.filter((i) => i.id !== currentItem.id);
  const scored = candidates.map((cand) => {
    let score = cand.viewsScore * 0.12 + cand.rating * 1.5;
    if (cand.category === currentItem.category) score += 50;
    if (cand.genre === currentItem.genre) score += 40;
    if (cand.posterUrl) score += 10;
    if (Math.abs(cand.year - currentItem.year) <= 1) score += 6;

    if (currentTokens.size > 0) {
      const candTokens = extractSearchTokens(cand.title);
      let overlap = 0;
      for (const tok of candTokens) {
        if (currentTokens.has(tok)) overlap += 1;
      }
      score += overlap * 18;
    }

    return { cand, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxItems).map((s) => s.cand);
}

/**
 * Personalized recommendation engine driven by watchProgress recency + completion
 * and favorite series/movies affinity across genre, category, and title keywords.
 */
export function computePersonalizedRecommendations(
  catalog: MediaItem[],
  watchProgress: WatchProgressEntry[],
  favoriteIds: string[],
  maxItems = 10
): MediaItem[] {
  const vodCatalog = catalog.filter((i) => i.category === 'series' || i.category === 'movie');
  if (vodCatalog.length === 0) return [];

  const watchedIds = new Set(watchProgress.map((w) => w.itemId));
  const favSet = new Set(favoriteIds);
  const byId = new Map(vodCatalog.map((i) => [i.id, i]));

  const genreWeights = new Map<string, number>();
  const categoryWeights = new Map<string, number>();
  const tokenWeights = new Map<string, number>();

  const addSignal = (item: MediaItem, weight: number) => {
    genreWeights.set(item.genre, (genreWeights.get(item.genre) ?? 0) + weight);
    categoryWeights.set(item.category, (categoryWeights.get(item.category) ?? 0) + weight * 0.6);
    for (const tok of extractSearchTokens(item.title)) {
      tokenWeights.set(tok, (tokenWeights.get(tok) ?? 0) + weight * 0.5);
    }
  };

  for (const favId of favSet) {
    const item = byId.get(favId);
    if (item) addSignal(item, 4);
  }

  const now = Date.now();
  for (const entry of watchProgress) {
    const item = byId.get(entry.itemId);
    if (!item) continue;
    const daysAgo = Math.max(0, (now - (entry.updatedAt || now)) / 86_400_000);
    const recencyBoost = daysAgo < 3 ? 3 : daysAgo < 14 ? 2 : 1;
    const pct = calculateProgressPercent(entry.currentTimeSec, entry.durationSec);
    const completionBoost = pct >= 25 ? 1.5 : 1;
    addSignal(item, recencyBoost * completionBoost);
  }

  const hasSignals = genreWeights.size > 0;
  const candidates = vodCatalog.filter((item) => !watchedIds.has(item.id));
  const pool = candidates.length >= maxItems ? candidates : vodCatalog;

  const scored = pool.map((item) => {
    let score = item.viewsScore * 0.4 + item.rating * 3 + (item.isTrending ? 12 : 0);
    if (item.posterUrl) score += 8;
    if (item.hasNewEpisode) score += 10;

    if (hasSignals) {
      score += (genreWeights.get(item.genre) ?? 0) * 18;
      score += (categoryWeights.get(item.category) ?? 0) * 10;
      for (const tok of extractSearchTokens(item.title)) {
        score += (tokenWeights.get(tok) ?? 0) * 14;
      }
    }

    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score);

  // Enforce gentle genre diversity (at most 4 items from a single genre) so "مقترح لك" stays varied
  const selected: MediaItem[] = [];
  const genreCap = new Map<string, number>();
  for (const entry of scored) {
    const count = genreCap.get(entry.item.genre) ?? 0;
    if (hasSignals && count >= 4 && selected.length < maxItems) continue;
    selected.push(entry.item);
    genreCap.set(entry.item.genre, count + 1);
    if (selected.length >= maxItems) break;
  }

  if (selected.length < maxItems) {
    const usedIds = new Set(selected.map((s) => s.id));
    for (const entry of scored) {
      if (usedIds.has(entry.item.id)) continue;
      selected.push(entry.item);
      usedIds.add(entry.item.id);
      if (selected.length >= maxItems) break;
    }
  }

  return selected;
}

export interface CategoryListGroup {
  id: string;
  title: string;
  category: 'series' | 'movie';
  genre: string;
  items: MediaItem[];
}

const SERIES_GENRE_DISPLAY_MAP: Record<string, string> = {
  'دراما هندية': 'المسلسلات الهندية',
  هندية: 'المسلسلات الهندية',
  'دراما تركية': 'المسلسلات التركية',
  'دراما عربية': 'المسلسلات العربية',
  'مسلسلات رمضان': 'مسلسلات رمضان',
  'دراما أجنبية': 'المسلسلات الأجنبية',
  أجنبية: 'المسلسلات الأجنبية',
  'دراما آسيوية': 'المسلسلات الآسيوية',
  آسيوية: 'المسلسلات الآسيوية',
  'أنمي وكرتون': 'الأنمي والكرتون',
  أنمي: 'الأنمي والكرتون',
  'دراما اجتماعية': 'الدراما الاجتماعية',
};

const MOVIE_GENRE_DISPLAY_MAP: Record<string, string> = {
  'أفلام عربية': 'الأفلام العربية',
  'أفلام أجنبية': 'الأفلام الأجنبية',
  'أفلام هندية': 'الأفلام الهندية',
  'أفلام تركية': 'الأفلام التركية',
  أفلام: 'أفلام متنوعة',
};

const CATEGORY_GROUP_PRIORITY = [
  'المسلسلات الهندية',
  'المسلسلات التركية',
  'المسلسلات العربية',
  'مسلسلات رمضان',
  'المسلسلات الأجنبية',
  'المسلسلات الآسيوية',
  'الأنمي والكرتون',
  'الأفلام العربية',
  'الأفلام الأجنبية',
  'الأفلام الهندية',
  'الأفلام التركية',
  'أفلام متنوعة',
];

export function getCategoryDisplayLabel(
  category: MediaItem['category'],
  rawGenre: string
): string {
  const g = rawGenre.trim();
  if (category === 'movie') {
    return MOVIE_GENRE_DISPLAY_MAP[g] || g || 'أفلام متنوعة';
  }
  return SERIES_GENRE_DISPLAY_MAP[g] || g || 'مسلسلات متنوعة';
}

/**
 * Groups series & movies into clean standalone category lists ordered consistently
 * so every classification (Indian, Turkish, Arabic, Foreign, Asian, Anime, Movies...)
 * renders in its own collapsible list.
 */
export function groupCatalogByCategoryLists(items: MediaItem[]): CategoryListGroup[] {
  const groups = new Map<string, CategoryListGroup>();

  for (const item of items) {
    if (item.category !== 'series' && item.category !== 'movie') continue;
    const title = getCategoryDisplayLabel(item.category, item.genre);
    const key = `${item.category}:${title}`;
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      groups.set(key, {
        id: key,
        title,
        category: item.category,
        genre: item.genre,
        items: [item],
      });
    }
  }

  const ordered = Array.from(groups.values());
  ordered.sort((a, b) => {
    const idxA = CATEGORY_GROUP_PRIORITY.indexOf(a.title);
    const idxB = CATEGORY_GROUP_PRIORITY.indexOf(b.title);
    const rankA = idxA === -1 ? 99 : idxA;
    const rankB = idxB === -1 ? 99 : idxB;
    if (rankA !== rankB) return rankA - rankB;
    return b.items.length - a.items.length;
  });

  return ordered;
}

const ARABIC_SEASON_ORDINAL_MAP: Array<[RegExp, number]> = [
  [/(?:الموسم|الجزء|الجزئ)\s*(?:الاول|الأول|الاوّل|1)(?:\s|$|[-–:])/i, 1],
  [/(?:الموسم|الجزء|الجزئ)\s*(?:الثاني|الثانى|2)(?:\s|$|[-–:])/i, 2],
  [/(?:الموسم|الجزء|الجزئ)\s*(?:الثالث|3)(?:\s|$|[-–:])/i, 3],
  [/(?:الموسم|الجزء|الجزئ)\s*(?:الرابع|4)(?:\s|$|[-–:])/i, 4],
  [/(?:الموسم|الجزء|الجزئ)\s*(?:الخامس|5)(?:\s|$|[-–:])/i, 5],
  [/(?:الموسم|الجزء|الجزئ)\s*(?:السادس|6)(?:\s|$|[-–:])/i, 6],
  [/(?:الموسم|الجزء|الجزئ)\s*(?:السابع|7)(?:\s|$|[-–:])/i, 7],
  [/(?:الموسم|الجزء|الجزئ)\s*(?:الثامن|8)(?:\s|$|[-–:])/i, 8],
  [/(?:الموسم|الجزء|الجزئ)\s*(?:التاسع|9)(?:\s|$|[-–:])/i, 9],
  [/(?:الموسم|الجزء|الجزئ)\s*(?:العاشر|10)(?:\s|$|[-–:])/i, 10],
];

const ARABIC_SEASON_LABELS: Record<number, string> = {
  1: 'الموسم الأول',
  2: 'الموسم الثاني',
  3: 'الموسم الثالث',
  4: 'الموسم الرابع',
  5: 'الموسم الخامس',
  6: 'الموسم السادس',
  7: 'الموسم السابع',
  8: 'الموسم الثامن',
  9: 'الموسم التاسع',
  10: 'الموسم العاشر',
};

const PROMO_EPISODE_RE = /(?:برومو|اعلان|إعلان|تشويق|تريلر|trailer|promo|teaser)/i;

export function formatSeasonLabelArabic(seasonNumber: number): string {
  const safe = Math.max(1, Math.floor(seasonNumber));
  return ARABIC_SEASON_LABELS[safe] || `الموسم ${toArabicDigits(safe)}`;
}

/**
 * Extracts season/part number from Arabic or English series titles
 * (supports "الجزء الاول", "الموسم الثاني", "الهيبة 2 - العودة الحلقة 14", "بيت بابا 2", "Season 3", etc.).
 */
export function extractSeasonNumberFromTitle(rawTitle: string): number {
  if (!rawTitle || typeof rawTitle !== 'string') return 1;
  const ascii = rawTitle
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\s+/g, ' ')
    .trim();

  // Check explicit Arabic season/part words before stripping episode suffix
  const beforeEpisode = ascii.replace(/(?:الحلقة|الحلقه|حلقة|حلقه|ep(?:isode)?)\s*\.?\s*\d+.*$/i, '').trim();

  for (const [re, num] of ARABIC_SEASON_ORDINAL_MAP) {
    if (re.test(beforeEpisode)) return num;
  }

  const explicitNum = beforeEpisode.match(/(?:الموسم|الجزء|الجزئ|season)\s*(\d{1,2})(?:\s|$|[-–:])/i);
  if (explicitNum) {
    const n = Number(explicitNum[1]);
    if (n >= 1 && n <= 30) return n;
  }

  const shortMarker = beforeEpisode.match(/(?:^|\s)(?:ج|م|s)\s*0?(\d{1,2})(?:\s|$|[-–:])/i);
  if (shortMarker) {
    const n = Number(shortMarker[1]);
    if (n >= 1 && n <= 30) return n;
  }

  // Matches "مسلسل الهيبة 2 - العودة" (number right before subtitle dash)
  const beforeDash = beforeEpisode.match(/\s(\d{1,2})\s*[-–:]\s*\S/);
  if (beforeDash) {
    const n = Number(beforeDash[1]);
    if (n >= 1 && n <= 25) return n;
  }

  // Matches trailing season digit right after title (e.g. "مسلسل بيت بابا 2"), ignoring years like 2026
  const trailing = beforeEpisode.match(/\s(\d{1,2})\s*$/);
  if (trailing) {
    const n = Number(trailing[1]);
    if (n >= 2 && n <= 25) return n;
  }

  return 1;
}

/**
 * Extracts the root series name without episode, season/part, or subtitle/dubbed suffixes
 * so every season of the same show can be grouped together cleanly.
 */
export function extractRootSeriesName(rawTitle: string): string {
  const base = extractSeriesTitleFromEpisode(rawTitle)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\s*[-–|:]?\s*(?:الموسم|الجزء|الجزئ)\s*(?:الاول|الأول|الاوّل|الثاني|الثانى|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|\d{1,2}).*$/i, '')
    .replace(/\s*[-–|:]?\s*(?:season|s)\s*\d{1,2}.*$/i, '')
    .replace(/\s+(?:ج|م)\s*\d{1,2}(?:\s+[-–:].*)?$/i, '')
    .replace(/\s+\d{1,2}\s*[-–:]\s*[\u0600-\u06FFA-Za-z].*$/i, '')
    .replace(/\s+\d{1,2}\s*$/i, '')
    .replace(/\s*(?:مترجم(?:ة)?|مدبلج(?:ة)?|كامل(?:ة)?|اون\s*لاين|أون\s*لاين)\s*$/i, '')
    .replace(/[-–:|]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return base || extractSeriesTitleFromEpisode(rawTitle);
}

/**
 * Normalizes a series root name into a consistent comparison key for matching & merging.
 */
export function makeSeriesLookupKey(rawTitle: string): string {
  const root = extractRootSeriesName(rawTitle);
  return normalizeArabicSearch(root)
    .replace(/^(?:مسلسل|فيلم|برنامج|انمي|كرتون)\s+/, '')
    .replace(/[-–:|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SEASON_SOURCE_PRIORITY: Record<SourceId, number> = {
  krmze: 1,
  krmzi: 2,
  lazora: 3,
  larozaa: 4,
};

/**
 * Groups episodes with detected season numbers into clean sorted Season[] arrays,
 * filtering bogus/promo/unnumbered entries and preferring the strongest source per episode.
 */
export function groupEpisodesIntoSeasons(
  entries: Array<{ seasonNumber: number; source: SourceId; episode: Episode }>
): Season[] {
  const bySeason = new Map<
    number,
    Array<{ source: SourceId; episode: Episode; explicit: boolean }>
  >();

  for (const entry of entries) {
    const ep = entry.episode;
    if (!ep || !Number.isFinite(ep.number) || ep.number <= 0) continue;
    if (PROMO_EPISODE_RE.test(ep.title || '')) continue;
    const seasonNum = Math.max(1, Math.min(50, Math.floor(entry.seasonNumber || 1)));
    const bucket = bySeason.get(seasonNum) || [];
    bucket.push({
      source: entry.source,
      episode: ep,
      explicit: hasExplicitEpisodeNumber(ep.title || ''),
    });
    bySeason.set(seasonNum, bucket);
  }

  const seasons: Season[] = [];
  const sortedSeasonNums = Array.from(bySeason.keys()).sort((a, b) => a - b);

  for (const seasonNum of sortedSeasonNums) {
    const rawBucket = bySeason.get(seasonNum) || [];
    const hasAnyExplicit = rawBucket.some((x) => x.explicit);
    const filtered = hasAnyExplicit ? rawBucket.filter((x) => x.explicit) : rawBucket;

    const bestByEpNum = new Map<number, { source: SourceId; episode: Episode }>();
    for (const candidate of filtered) {
      const existing = bestByEpNum.get(candidate.episode.number);
      if (!existing) {
        bestByEpNum.set(candidate.episode.number, candidate);
        continue;
      }
      const existingHasUrl = Boolean(existing.episode.externalUrl);
      const candHasUrl = Boolean(candidate.episode.externalUrl);
      if (candHasUrl && !existingHasUrl) {
        bestByEpNum.set(candidate.episode.number, candidate);
        continue;
      }
      if (candHasUrl === existingHasUrl) {
        const candRank = SEASON_SOURCE_PRIORITY[candidate.source] ?? 99;
        const existRank = SEASON_SOURCE_PRIORITY[existing.source] ?? 99;
        if (candRank < existRank) {
          bestByEpNum.set(candidate.episode.number, {
            source: candidate.source,
            episode: {
              ...candidate.episode,
              thumbnail: candidate.episode.thumbnail || existing.episode.thumbnail,
            },
          });
        } else if (!existing.episode.thumbnail && candidate.episode.thumbnail) {
          bestByEpNum.set(candidate.episode.number, {
            source: existing.source,
            episode: {
              ...existing.episode,
              thumbnail: candidate.episode.thumbnail,
            },
          });
        }
      }
    }

    const episodes = Array.from(bestByEpNum.values())
      .map((x) => ({
        ...x.episode,
        id: x.episode.id.startsWith(`s${seasonNum}-`)
          ? x.episode.id
          : `s${seasonNum}-ep-${x.episode.number}`,
      }))
      .sort((a, b) => a.number - b.number);

    if (episodes.length > 0) {
      seasons.push({
        number: seasonNum,
        label: formatSeasonLabelArabic(seasonNum),
        episodes,
      });
    }
  }

  return seasons;
}

/**
 * Merges incoming multi-season episode lists into an existing series' seasons
 * without losing existing episodes, reporting exact newly added episode count.
 */
export function mergeSeriesSeasons(
  existingSeasons: Season[],
  incomingSeasons: Season[]
): { seasons: Season[]; addedCount: number; updatedSeasons: number } {
  const seasonMap = new Map<number, { label: string; episodesByNum: Map<number, Episode> }>();

  for (const s of existingSeasons) {
    const map = new Map<number, Episode>();
    for (const ep of s.episodes) {
      if (ep.number > 0) map.set(ep.number, ep);
    }
    seasonMap.set(s.number, {
      label: s.label || formatSeasonLabelArabic(s.number),
      episodesByNum: map,
    });
  }

  let addedCount = 0;
  const touchedSeasons = new Set<number>();

  for (const s of incomingSeasons) {
    let bucket = seasonMap.get(s.number);
    if (!bucket) {
      bucket = {
        label: s.label || formatSeasonLabelArabic(s.number),
        episodesByNum: new Map<number, Episode>(),
      };
      seasonMap.set(s.number, bucket);
    }
    for (const ep of s.episodes) {
      if (ep.number <= 0) continue;
      const existing = bucket.episodesByNum.get(ep.number);
      if (!existing) {
        bucket.episodesByNum.set(ep.number, ep);
        addedCount += 1;
        touchedSeasons.add(s.number);
      } else if (!existing.externalUrl && ep.externalUrl) {
        bucket.episodesByNum.set(ep.number, {
          ...existing,
          ...ep,
          thumbnail: ep.thumbnail || existing.thumbnail,
        });
        touchedSeasons.add(s.number);
      } else if (!existing.thumbnail && ep.thumbnail) {
        bucket.episodesByNum.set(ep.number, {
          ...existing,
          thumbnail: ep.thumbnail,
        });
      }
    }
  }

  const seasons = Array.from(seasonMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([num, data]) => ({
      number: num,
      label: data.label,
      episodes: Array.from(data.episodesByNum.values()).sort((a, b) => a.number - b.number),
    }))
    .filter((s) => s.episodes.length > 0);

  return { seasons, addedCount, updatedSeasons: touchedSeasons.size };
}

const EXCLUDED_EXTERNAL_DOMAINS = [
  'youtube.com',
  'youtu.be',
  'music.youtube.com',
  'facebook.com',
  'instagram.com',
  'twitter.com',
  'x.com',
  'tiktok.com',
  'wikipedia.org',
  'imdb.com',
  'elcinema.com',
  'netflix.com',
  'shahid.mbc.net',
  'watchit.com',
  'starzplay.com',
  'osn.com',
  'justwatch.com',
  'play.yango.com',
  'tv.apple.com',
  'watch.plex.tv',
  'gawby.com',
  'shoofaflam.tv',
  'wattpad.com',
  'pinterest.com',
  'linkedin.com',
  'reddit.com',
  'apple.com',
  'google.com',
  'play.google.com',
  'apps.apple.com',
  'dailymotion.com',
];

const ADULT_OR_SPAM_HOST_RE =
  /(porn|xxx|sex|xnxx|xvideos|xhamster|erotic|camgirl|escort|hentai|nsfw|onlyfans|adult|tube8|redtube|spank|chaturbate|stripchat)/i;

const AD_OR_TRACKER_URL_RE =
  /(doubleclick|googlesyndication|googletagmanager|google-analytics|popads|adsterra|exoclick|juicyads|hilltopads|propellerads|onclickads|facebook\.com\/plugins|platform\.twitter|yandex\.ru\/metrika|mc\.yandex|addthis|sharethis|disqus\.com|gravatar\.com)/i;

function isAcceptableExternalDiscoveryHost(host: string): boolean {
  const cleanHost = host.toLowerCase().replace(/^www\./, '');
  if (!cleanHost || !cleanHost.includes('.')) return false;
  if (ADULT_OR_SPAM_HOST_RE.test(cleanHost)) return false;
  if (EXCLUDED_EXTERNAL_DOMAINS.some((dom) => cleanHost === dom || cleanHost.endsWith(`.${dom}`))) {
    return false;
  }
  return true;
}

export function extractDailymotionVideoId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const h = u.hostname.toLowerCase().replace(/^www\./, '');
    if (h !== 'dailymotion.com' && h !== 'dai.ly') return null;
    const m = u.pathname.match(/(?:\/embed)?\/video\/([a-zA-Z0-9]+)/i);
    if (m?.[1]) return m[1];
    if (h === 'dai.ly') {
      const shortId = u.pathname.replace(/^\/+/, '').split('/')[0];
      return shortId && /^[a-zA-Z0-9]+$/.test(shortId) ? shortId : null;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Extracts clean public HTTP(S) candidate URLs from DuckDuckGo HTML search results,
 * filtering out social networks, wikis, paywalled/aggregator catalogs, adult spam, and tracking URLs.
 */
export function parseDuckDuckGoSearchUrls(
  html: string,
  maxResults = 14
): Array<{ title: string; url: string }> {
  if (!html || typeof html !== 'string') return [];
  const results: Array<{ title: string; url: string }> = [];
  const seenHosts = new Set<string>();

  const linkRe = /<a\b([^>]*class=["'][^"']*result__a[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null && results.length < maxResults) {
    const attrs = m[1];
    const title = cleanExternalTitle(stripHtmlTags(m[2]));
    const hrefMatch = attrs.match(/\bhref=["']([^"']+)["']/i);
    if (!hrefMatch) continue;

    let rawTarget = hrefMatch[1].replace(/&amp;/g, '&');
    try {
      const ddg = new URL(rawTarget, 'https://html.duckduckgo.com');
      const uddg = ddg.searchParams.get('uddg');
      if (uddg) {
        rawTarget = uddg;
      }
      const targetUrl = new URL(rawTarget);
      if (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') continue;
      const host = targetUrl.hostname.toLowerCase().replace(/^www\./, '');
      if (!isAcceptableExternalDiscoveryHost(host)) continue;
      if (seenHosts.has(host)) continue;
      seenHosts.add(host);
      results.push({ title: title || host, url: targetUrl.toString() });
    } catch {
      continue;
    }
  }

  return results;
}

/**
 * Extracts clean public HTTP(S) candidate URLs from DuckDuckGo Lite search HTML.
 */
export function parseDuckDuckGoLiteUrls(
  html: string,
  maxResults = 14
): Array<{ title: string; url: string }> {
  if (!html || typeof html !== 'string') return [];
  const results: Array<{ title: string; url: string }> = [];
  const seenHosts = new Set<string>();

  const linkRe = /<a\b([^>]*class=["'][^"']*result-link[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null && results.length < maxResults) {
    const attrs = m[1];
    const title = cleanExternalTitle(stripHtmlTags(m[2]));
    const hrefMatch = attrs.match(/\bhref=["']([^"']+)["']/i);
    if (!hrefMatch) continue;

    let rawTarget = hrefMatch[1].replace(/&amp;/g, '&');
    try {
      const ddg = new URL(rawTarget, 'https://lite.duckduckgo.com');
      const uddg = ddg.searchParams.get('uddg');
      if (uddg) {
        rawTarget = uddg;
      }
      const targetUrl = new URL(rawTarget);
      if (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') continue;
      const host = targetUrl.hostname.toLowerCase().replace(/^www\./, '');
      if (!isAcceptableExternalDiscoveryHost(host)) continue;
      if (seenHosts.has(host)) continue;
      seenHosts.add(host);
      results.push({ title: title || host, url: targetUrl.toString() });
    } catch {
      continue;
    }
  }

  return results;
}

/**
 * Extracts clean public HTTP(S) candidate URLs from Bing HTML search results,
 * decoding Bing `ck/a` base64url `u=a1...` click redirects cleanly.
 */
export function parseBingSearchUrls(
  html: string,
  maxResults = 14
): Array<{ title: string; url: string }> {
  if (!html || typeof html !== 'string') return [];
  const results: Array<{ title: string; url: string }> = [];
  const seenHosts = new Set<string>();

  const linkRe = /<h2[^>]*>\s*<a\b([^>]*href=["'](https?:\/\/[^"']+)["'][^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null && results.length < maxResults) {
    let rawTarget = m[2].replace(/&amp;/g, '&');
    const title = cleanExternalTitle(stripHtmlTags(m[3]));
    try {
      const bingUrl = new URL(rawTarget);
      const uParam = bingUrl.searchParams.get('u');
      if (uParam && uParam.startsWith('a1') && uParam.length > 6) {
        const b64 = uParam.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        const decoded = atob(b64);
        const bytes = new Uint8Array(decoded.length);
        for (let i = 0; i < decoded.length; i++) {
          bytes[i] = decoded.charCodeAt(i);
        }
        rawTarget = new TextDecoder('utf-8').decode(bytes);
      }
      const targetUrl = new URL(rawTarget);
      if (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') continue;
      const host = targetUrl.hostname.toLowerCase().replace(/^www\./, '');
      if (!isAcceptableExternalDiscoveryHost(host)) continue;
      if (seenHosts.has(host)) continue;
      seenHosts.add(host);
      results.push({ title: title || host, url: targetUrl.toString() });
    } catch {
      continue;
    }
  }

  return results;
}

/**
 * Generic HTML video server extractor for external sites:
 * picks clean <iframe> embed URLs, server button data-* embed links, <video>/<source>, and direct HLS/MP4 URLs.
 */
export function extractGenericPlayableServers(
  html: string,
  baseUrl: string
): PlaybackServer[] {
  if (!html || typeof html !== 'string') return [];
  const servers: PlaybackServer[] = [];
  const seenUrls = new Set<string>();

  const pushServer = (rawUrl: string, preferredType?: 'hls' | 'mp4' | 'iframe') => {
    if (!rawUrl || servers.length >= 12) return;
    let normalized = rawUrl.trim();
    if (normalized.startsWith('//')) normalized = `https:${normalized}`;
    let abs: string;
    try {
      const u = new URL(normalized, baseUrl);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return;
      abs = u.toString();
    } catch {
      return;
    }
    if (AD_OR_TRACKER_URL_RE.test(abs)) return;
    if (/\.(?:css|js|png|jpe?g|gif|webp|svg|ico|woff2?|ttf)(?:\?|$)/i.test(abs)) return;
    if (seenUrls.has(abs)) return;
    seenUrls.add(abs);

    const detectedType: 'hls' | 'mp4' | 'iframe' =
      preferredType ||
      (/\.m3u8(?:\?|$)/i.test(abs)
        ? 'hls'
        : /\.mp4(?:\?|$)/i.test(abs)
          ? 'mp4'
          : 'iframe');

    const num = servers.length + 1;
    servers.push({
      id: `ext-srv-${num}`,
      label: `سيرفر ${toArabicDigits(num)}`,
      embedUrl: abs,
      type: detectedType,
    });
  };

  // 1. Direct stream URL inside HTML / scripts (HLS or MP4)
  const direct = extractDirectStreamUrl(html);
  if (direct?.url) {
    pushServer(direct.url, direct.kind);
  }

  // 2. HTML5 <video> / <source> tags
  const sourceRe = /<(?:video|source)\b[^>]*\bsrc=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = sourceRe.exec(html)) !== null) {
    pushServer(m[1]);
  }

  // 3. Server tabs with data-src / data-url / data-embed / data-watch attributes
  const dataAttrRe = /\bdata-(?:embed|src|url|watch|video|link)=["'](https?:\/\/[^"']+|\/\/[^"']+)["']/gi;
  while ((m = dataAttrRe.exec(html)) !== null) {
    pushServer(m[1], 'iframe');
  }

  // 4. All embedded <iframe> players
  const iframeRe = /<iframe\b[^>]*\b(?:data-src|src)=["']([^"']+)["']/gi;
  while ((m = iframeRe.exec(html)) !== null) {
    pushServer(m[1], 'iframe');
  }

  return servers;
}

export interface GenericParsedExternalPage {
  title?: string;
  posterUrl?: string;
  description?: string;
  category: 'series' | 'movie';
  episodes: Array<{ seasonNumber: number; episode: Episode }>;
  seasonLinks: string[];
  watchUrl?: string;
  hasDirectServers: boolean;
}

/**
 * Extracts title, poster, episode links across seasons, season hub links, or direct watch URLs
 * from any Arabic streaming series or movie webpage.
 */
export function extractGenericSeriesOrMovieFromHtml(
  html: string,
  pageUrl: string
): GenericParsedExternalPage {
  if (!html || typeof html !== 'string') {
    return { category: 'series', episodes: [], seasonLinks: [], hasDirectServers: false };
  }

  const h1Raw = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const ogTitleRaw =
    html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:title["']/i)?.[1];
  const titleTagRaw = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  const rawTitle = cleanExternalTitle(stripHtmlTags(h1Raw || ogTitleRaw || titleTagRaw || ''));

  const ogImg =
    html.match(/<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/i)?.[1];
  const twitterImg =
    html.match(/<meta\b[^>]*name=["']twitter:image["'][^>]*content=["']([^"']+)["']/i)?.[1];
  const posterImg =
    html.match(/<img\b[^>]*class=["'][^"']*(?:poster|thumb|cover)[^"']*["'][^>]*\b(?:data-src|src)=["']([^"']+)["']/i)?.[1];
  const rawPoster = ogImg || twitterImg || posterImg;
  let posterUrl: string | undefined;
  if (rawPoster && !/(logo|icon|favicon|avatar)/i.test(rawPoster)) {
    try {
      const pu = new URL(rawPoster, pageUrl);
      if (pu.protocol === 'https:' || pu.protocol === 'http:') {
        posterUrl = pu.toString();
      }
    } catch {
      posterUrl = undefined;
    }
  }

  const descRaw =
    html.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i)?.[1];
  const description = descRaw ? cleanExternalTitle(stripHtmlTags(descRaw)).slice(0, 240) : undefined;

  const episodes: Array<{ seasonNumber: number; episode: Episode }> = [];
  const seenEpKeys = new Set<string>();
  const seasonLinks: string[] = [];
  const seenSeasonUrls = new Set<string>();
  let watchUrl: string | undefined;

  let pageHost = '';
  try {
    pageHost = new URL(pageUrl).hostname.toLowerCase();
  } catch {
    pageHost = '';
  }

  const anchorRe = /<a\b([^>]*href=["']([^"']+)["'][^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html)) !== null && episodes.length < 180) {
    const attrs = m[1];
    const rawHref = m[2];
    const inner = m[3];
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;

    let absUrl: string;
    let parsedHref: URL;
    try {
      parsedHref = new URL(rawHref, pageUrl);
      if (parsedHref.protocol !== 'https:' && parsedHref.protocol !== 'http:') continue;
      if (pageHost && parsedHref.hostname.toLowerCase() !== pageHost) continue;
      absUrl = parsedHref.toString();
    } catch {
      continue;
    }

    const titleAttr = attrs.match(/\btitle=["']([^"']+)["']/i)?.[1];
    const linkText = cleanExternalTitle(stripHtmlTags(titleAttr || inner));
    if (!linkText || PROMO_EPISODE_RE.test(linkText)) continue;

    // Explicit watch CTA button (e.g. "مشاهدة الآن", "سيرفرات المشاهدة", "?do=watch")
    if (
      !watchUrl &&
      (/مشاهدة(?:\s+الفيلم|\s+الحلقة|\s+مباشرة|\s+الآن)?/i.test(linkText) ||
        /[?&]do=watch\b|\/watch\b|play\.php\?/i.test(parsedHref.pathname + parsedHref.search))
    ) {
      watchUrl = absUrl;
    }

    const hasEpWord =
      /(?:الحلقه|الحلقة|حلقه|حلقة|ep(?:isode)?)/i.test(linkText) ||
      /(?:\/episode\/|watch\.php\?vid=|video\.php\?vid=|[-/]ep[-/]?\d+)/i.test(absUrl);

    if (hasEpWord) {
      const epNumFromUrl = absUrl.match(/(?:episode|حلقة|الحلقة|ep)[-_/%20]*(\d{1,4})/i)?.[1];
      const epNum = extractEpisodeNumberFromTitle(linkText, Number(epNumFromUrl || 0));
      if (epNum <= 0 || epNum > 1500) continue;

      const seasonNumber = extractSeasonNumberFromTitle(
        `${rawTitle} ${linkText}`
      );
      const dedupeKey = `${seasonNumber}:${epNum}`;
      if (seenEpKeys.has(dedupeKey)) continue;
      seenEpKeys.add(dedupeKey);

      episodes.push({
        seasonNumber,
        episode: buildEpisodeObject({
          id: `ext-s${seasonNumber}-ep-${epNum}`,
          number: epNum,
          title: linkText.length >= 3 ? linkText : `${rawTitle || 'مسلسل'} الحلقة ${toArabicDigits(epNum)}`,
          thumbnail: posterUrl,
          externalUrl: absUrl,
        }),
      });
      continue;
    }

    // Collect season navigation links (الموسم الثاني / الجزء الثالث)
    if (
      /(?:الموسم|الجزء|season)\s*(?:الاول|الأول|الثاني|الثالث|الرابع|الخامس|السادس|\d+)/i.test(
        linkText
      ) &&
      absUrl !== pageUrl &&
      !seenSeasonUrls.has(absUrl) &&
      seasonLinks.length < 6
    ) {
      seenSeasonUrls.add(absUrl);
      seasonLinks.push(absUrl);
    }
  }

  const directServers = extractGenericPlayableServers(html, pageUrl);
  const hasDirectServers = directServers.length > 0;
  const isMovie =
    episodes.length === 0 &&
    (/فيلم|movie|film/i.test(rawTitle) || (!/مسلسل|حلقة/.test(rawTitle) && (hasDirectServers || Boolean(watchUrl))));

  if (episodes.length === 0 && (hasDirectServers || watchUrl)) {
    episodes.push({
      seasonNumber: 1,
      episode: buildEpisodeObject({
        id: isMovie ? 'ext-movie-main' : 'ext-ep-1',
        number: 1,
        title: rawTitle || (isMovie ? 'مشاهدة الفيلم كامل' : 'الحلقة ١'),
        durationSec: isMovie ? 6300 : 2520,
        durationLabel: isMovie ? '١ س ٤٥ د' : '٤٢ د',
        thumbnail: posterUrl,
        externalUrl: watchUrl || pageUrl,
      }),
    });
  }

  return {
    title: rawTitle || undefined,
    posterUrl,
    description,
    category: isMovie ? 'movie' : 'series',
    episodes,
    seasonLinks,
    watchUrl,
    hasDirectServers,
  };
}




