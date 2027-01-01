import type { MediaItem, PosterTheme } from '../types/media';
import { sanitizeMediaUrl, toArabicDigits } from './catalogLogic.js';

export interface IptvChannelRaw {
  id: string;
  name: string;
  alt_names?: string[];
  network?: string | null;
  country?: string;
  categories?: string[];
  is_nsfw?: boolean;
  closed?: string | null;
}

export interface IptvStreamRaw {
  channel: string | null;
  feed?: string | null;
  title?: string;
  url: string;
  quality?: string | null;
  user_agent?: string | null;
  referrer?: string | null;
}

export interface IptvLogoRaw {
  channel: string;
  feed?: string | null;
  in_use?: boolean;
  format?: string | null;
  url: string;
}

export interface ResolvedLiveStreamCandidate {
  url: string;
  quality?: string;
  referrer?: string;
  userAgent?: string;
  title?: string;
}

export interface LiveChannelBuildResult {
  items: MediaItem[];
  streamsByChannel: Map<string, ResolvedLiveStreamCandidate[]>;
}

export const ARAB_COUNTRY_CODES = new Set([
  'SA',
  'AE',
  'QA',
  'EG',
  'KW',
  'BH',
  'OM',
  'JO',
  'LB',
  'MA',
  'TN',
  'DZ',
  'IQ',
  'SY',
  'PS',
  'YE',
  'LY',
  'SD',
  'MR',
  'DJ',
  'SO',
  'KM',
]);

export const COUNTRY_ARABIC_NAMES: Record<string, string> = {
  SA: 'السعودية',
  AE: 'الإمارات',
  QA: 'قطر',
  EG: 'مصر',
  KW: 'الكويت',
  BH: 'البحرين',
  OM: 'عُمان',
  JO: 'الأردن',
  LB: 'لبنان',
  MA: 'المغرب',
  TN: 'تونس',
  DZ: 'الجزائر',
  IQ: 'العراق',
  SY: 'سوريا',
  PS: 'فلسطين',
  YE: 'اليمن',
  LY: 'ليبيا',
  SD: 'السودان',
  MR: 'موريتانيا',
  DJ: 'جيبوتي',
  SO: 'الصومال',
  KM: 'جزر القمر',
  UK: 'بريطانيا',
  GB: 'بريطانيا',
  US: 'أمريكا',
  FR: 'فرنسا',
  DE: 'ألمانيا',
  TR: 'تركيا',
  ES: 'إسبانيا',
  IT: 'إيطاليا',
  CA: 'كندا',
  AU: 'أستراليا',
  RU: 'روسيا',
  IN: 'الهند',
  PK: 'باكستان',
  INT: 'دولي',
};

export const CATEGORY_ARABIC_NAMES: Record<string, string> = {
  news: 'إخبارية',
  sports: 'رياضية',
  movies: 'أفلام',
  series: 'مسلسلات',
  kids: 'أطفال',
  animation: 'رسوم متحركة',
  documentary: 'وثائقية',
  entertainment: 'منوعات',
  lifestyle: 'منوعات',
  religious: 'دينية',
  music: 'موسيقى',
  business: 'اقتصادية',
  education: 'تعليمية',
  comedy: 'كوميديا',
  culture: 'ثقافة',
  cooking: 'طبخ',
  science: 'علوم',
  family: 'عائلية',
  classic: 'كلاسيكية',
  general: 'عامة',
};

const ARABIC_CHANNEL_TITLES: Record<string, string> = {
  'AlJazeera.qa': 'الجزيرة',
  'AlJazeera2.qa': 'الجزيرة ٢',
  'AlJazeeraDocumentary.qa': 'الجزيرة الوثائقية',
  'AlJazeeraMubasher.qa': 'الجزيرة مباشر',
  'AlJazeeraMubasher24.qa': 'الجزيرة مباشر ٢٤',
  'AlJazeeraMubasherBroadcast2.qa': 'الجزيرة مباشر ٢',
  'Alarabiya.ae': 'العربية',
  'AlArabiyaEnglish.sa': 'العربية الإنجليزية',
  'AlArabiyaEnglish.ae': 'العربية الإنجليزية',
  'AlArabiyaBusiness.ae': 'العربية بزنس',
  'AlArabiyaPrograms.ae': 'العربية برامج',
  'AlHadath.sa': 'الحدث',
  'AlArabyTV.qa': 'التلفزيون العربي',
  'AlArabyTV2.qa': 'العربي ٢',
  'AlEkhbariya.sa': 'الإخبارية السعودية',
  'AlSaudiya.sa': 'القناة السعودية',
  'AlSaudiyaAlaan.sa': 'السعودية الآن',
  'AsharqNews.sa': 'الشرق للأخبار',
  'AsharqDocumentary.sa': 'الشرق الوثائقية',
  'AsharqDiscovery.sa': 'الشرق ديسكفري',
  'CNBCArabiya.ae': 'سي إن بي سي عربية',
  'BBCArabic.uk': 'بي بي سي عربي',
  'SkyNewsArabia.ae': 'سكاي نيوز عربية',
  'SkyNewsArabiaVertical.ae': 'سكاي نيوز عربية ٢',
  'France24Arabic.fr': 'فرانس ٢٤ عربي',
  'DWArabic.de': 'دويتشه فيله عربي',
  'beINSports2.qa': 'بي إن سبورتس ٢',
  'beINSportsNews.qa': 'بي إن سبورتس الإخبارية',
  'beINSportsEnglish2.qa': 'بي إن سبورتس الإنجليزية ٢',
  'BahrainSports1.bh': 'البحرين الرياضية ١',
  'BahrainSports2.bh': 'البحرين الرياضية ٢',
  'BahrainTV.bh': 'تلفزيون البحرين',
  'BahrainInternational.bh': 'البحرين الدولية',
  'BahrainQuran.bh': 'البحرين للقرآن الكريم',
  'DubaiTV.ae': 'تلفزيون دبي',
  'DubaiTVInternational.ae': 'دبي الدولية',
  'DubaiSports1.ae': 'دبي الرياضية ١',
  'DubaiSports2.ae': 'دبي الرياضية ٢',
  'SamaDubai.ae': 'سما دبي',
  'AbuDhabiTV.ae': 'قناة أبوظبي',
  'AbuDhabiSports1.ae': 'أبوظبي الرياضية ١',
  'AbuDhabiSports2.ae': 'أبوظبي الرياضية ٢',
  'MajidKidsTV.ae': 'قناة ماجد للأطفال',
  'QatarTV.qa': 'تلفزيون قطر',
  'QatarTV2.qa': 'تلفزيون قطر ٢',
  'QatarTelevision.qa': 'تلفزيون قطر',
  'QatarTelevision2.qa': 'تلفزيون قطر ٢',
  'AlKass1.qa': 'الكاس ١',
  'AlKass2.qa': 'الكاس ٢',
  'KuwaitTV1.kw': 'تلفزيون الكويت ١',
  'KuwaitSport.kw': 'الكويت الرياضية',
  'OmanTV.om': 'تلفزيون عُمان',
  'OmanTVLive.om': 'عُمان مباشر',
  'OmanTVMubashir.om': 'عُمان مباشر',
  'OmanSportsTV.om': 'عُمان الرياضية',
  'RoyaTV.jo': 'قناة رؤيا',
  'JordanTV.jo': 'التلفزيون الأردني',
  'AlMayadeenTV.lb': 'الميادين',
  '2M.ma': 'القناة الثانية المغربية 2M',
  '2MMonde.ma': '2M الدولية',
  'AL24News.dz': 'الجزائر ٢٤ الإخبارية',
  'Aflam.sa': 'قناة أفلام',
  'AjmanTV.ae': 'تلفزيون عجمان',
  'SharjahTV.ae': 'تلفزيون الشارقة',
  'SharjahSports.ae': 'الشارقة الرياضية',
  'AlQuranAlKareemTV.sa': 'قناة القرآن الكريم',
  'AlSunnahAlNabawiyahTV.sa': 'قناة السنة النبوية',
};

const LIVE_THEMES: PosterTheme[] = [
  { from: '#0b2230', via: '#0d3145', to: '#0a0f12', accent: '#38bdf8', motif: 'live' },
  { from: '#13243a', via: '#193558', to: '#0a0f12', accent: '#38bdf8', motif: 'live' },
  { from: '#0c2721', via: '#123d34', to: '#0a0f12', accent: '#10b981', motif: 'live' },
  { from: '#241a2b', via: '#342340', to: '#0a0f12', accent: '#a78bfa', motif: 'live' },
];

export function translateCountryArabic(code?: string): string {
  if (!code) return 'دولي';
  const upper = code.trim().toUpperCase();
  return COUNTRY_ARABIC_NAMES[upper] || 'دولي';
}

export function translateCategoryArabic(categories?: string[]): string {
  if (!Array.isArray(categories) || categories.length === 0) return 'عامة';
  for (const cat of categories) {
    const key = String(cat).trim().toLowerCase();
    if (CATEGORY_ARABIC_NAMES[key]) return CATEGORY_ARABIC_NAMES[key];
  }
  return 'عامة';
}

function isFlagshipArabicChannel(ch: IptvChannelRaw): boolean {
  if (ARABIC_CHANNEL_TITLES[ch.id]) return true;
  const country = (ch.country || '').toUpperCase();
  const hay = `${ch.id} ${ch.name}`.toLowerCase();
  // Require Arab country or Arabic-brand word boundaries so "Roman"/"SMBC" don't match "Oman"/"MBC"
  const matchesPanArabBrand =
    /\b(jazeera|alarabiya|hadath|araby|ekhbariya|saudiya|asharq|skynewsarabia|bbc\s*arabic|france\s*24\s*arabic|dw\s*arabic|bein\s*sports?|alkass|almayadeen|rotana)\b/.test(
      hay
    );
  if (matchesPanArabBrand) return true;
  if (!ARAB_COUNTRY_CODES.has(country)) return false;
  return /\b(mbc|dubai|abudhabi|abu dhabi|majid|spacetoon|qatar|kuwait|oman|bahrain|roya|sharjah|ajman)\b/.test(
    hay
  );
}

function isArabicAudienceChannel(ch: IptvChannelRaw): boolean {
  const country = (ch.country || '').toUpperCase();
  if (ARAB_COUNTRY_CODES.has(country)) return true;
  const hay = `${ch.id} ${ch.name} ${(ch.alt_names || []).join(' ')}`.toLowerCase();
  return /\b(arabic|arabi|arabiya|jazeera|majid|spacetoon|rotana|iqraa|quran|sunnah|beinsports?)\b/.test(
    hay
  );
}

function chooseBestLogoUrl(logos: IptvLogoRaw[]): string | undefined {
  const usable = logos.filter((l) => l.in_use !== false && sanitizeMediaUrl(l.url));
  if (usable.length === 0) return undefined;
  const pngOrWebp = usable.find((l) => {
    const fmt = (l.format || '').toUpperCase();
    return fmt === 'PNG' || fmt === 'WEBP' || fmt === 'JPEG' || fmt === 'JPG';
  });
  return sanitizeMediaUrl((pngOrWebp || usable[0]).url);
}

function scoreStreamCandidate(s: IptvStreamRaw): number {
  let score = 0;
  if (s.url.startsWith('https://')) score += 40;
  if (/\.m3u8(\?|$)/i.test(s.url)) score += 30;
  if (/1080/i.test(s.quality || '')) score += 15;
  else if (/720/i.test(s.quality || '')) score += 10;
  if (!s.user_agent && !s.referrer) score += 5;
  return score;
}

/**
 * Pure builder uniting channels.json + streams.json + logos.json into clean
 * MediaItems + tokenized stream candidate lookup map.
 */
export function buildLiveChannelsCatalog(
  channels: IptvChannelRaw[],
  streams: IptvStreamRaw[],
  logos: IptvLogoRaw[],
  maxItems = 360
): LiveChannelBuildResult {
  const streamsByChannel = new Map<string, ResolvedLiveStreamCandidate[]>();
  const seenStreamUrls = new Map<string, Set<string>>();

  // Index playable streams by channel ID
  const groupedRawStreams = new Map<string, IptvStreamRaw[]>();
  for (const s of streams) {
    if (!s || !s.channel || typeof s.url !== 'string') continue;
    const safeUrl = sanitizeMediaUrl(s.url);
    if (!safeUrl) continue;
    if (!groupedRawStreams.has(s.channel)) groupedRawStreams.set(s.channel, []);
    groupedRawStreams.get(s.channel)!.push({ ...s, url: safeUrl });
  }

  for (const [channelId, rawList] of groupedRawStreams) {
    const sorted = [...rawList].sort((a, b) => scoreStreamCandidate(b) - scoreStreamCandidate(a));
    const urlSet = new Set<string>();
    const candidates: ResolvedLiveStreamCandidate[] = [];
    for (const s of sorted) {
      if (urlSet.has(s.url)) continue;
      urlSet.add(s.url);
      candidates.push({
        url: s.url,
        quality: s.quality || undefined,
        referrer: s.referrer ? sanitizeMediaUrl(s.referrer) : undefined,
        userAgent: s.user_agent || undefined,
        title: s.title || undefined,
      });
      if (candidates.length >= 5) break;
    }
    if (candidates.length > 0) {
      streamsByChannel.set(channelId, candidates);
      seenStreamUrls.set(channelId, urlSet);
    }
  }

  // Index active logos by channel ID
  const logosGrouped = new Map<string, IptvLogoRaw[]>();
  for (const lg of logos) {
    if (!lg || !lg.channel || !lg.url) continue;
    if (!logosGrouped.has(lg.channel)) logosGrouped.set(lg.channel, []);
    logosGrouped.get(lg.channel)!.push(lg);
  }

  const ranked: { channel: IptvChannelRaw; score: number; logo?: string }[] = [];
  for (const ch of channels) {
    if (!ch || !ch.id || !ch.name) continue;
    if (ch.closed || ch.is_nsfw) continue;
    const cats = Array.isArray(ch.categories) ? ch.categories : [];
    if (cats.includes('xxx') || cats.includes('radio')) continue;
    if (/\bradio\b/i.test(ch.name)) continue;

    const chanStreams = streamsByChannel.get(ch.id);
    if (!chanStreams || chanStreams.length === 0) continue;

    const logo = chooseBestLogoUrl(logosGrouped.get(ch.id) || []);
    const isArab = isArabicAudienceChannel(ch);
    const isFlagship = isFlagshipArabicChannel(ch);
    const isTopGlobalCat = cats.some((c) =>
      c === 'sports' || c === 'news' || c === 'kids' || c === 'documentary' || c === 'movies'
    );

    // Keep all Arab channels plus top global channels that have valid logos & HTTPS streams
    const hasHttps = chanStreams.some((s) => s.url.startsWith('https://'));
    if (!isArab && !(isTopGlobalCat && logo && hasHttps)) continue;

    let score = 10;
    if (isFlagship) score += 400;
    else if (isArab) score += 220;
    if (cats.includes('sports') || cats.includes('news')) score += 40;
    if (logo) score += 30;
    if (hasHttps) score += 25;
    score += Math.min(10, chanStreams.length * 3);

    ranked.push({ channel: ch, score, logo });
  }

  ranked.sort((a, b) => b.score - a.score || a.channel.name.localeCompare(b.channel.name));

  const selected = ranked.slice(0, maxItems);
  const selectedIds = new Set(selected.map((s) => s.channel.id));
  for (const key of Array.from(streamsByChannel.keys())) {
    if (!selectedIds.has(key)) {
      streamsByChannel.delete(key);
    }
  }

  const items: MediaItem[] = selected.map(({ channel, logo, score }, idx) => {
    const countryCode = (channel.country || 'INT').toUpperCase();
    const countryArabic = translateCountryArabic(countryCode);
    const genre = translateCategoryArabic(channel.categories);
    const localizedTitle = ARABIC_CHANNEL_TITLES[channel.id] || channel.name;
    const altNamesHint = Array.isArray(channel.alt_names)
      ? channel.alt_names.slice(0, 2).join(' · ')
      : '';
    const streamCount = streamsByChannel.get(channel.id)?.length ?? 1;

    return {
      id: `live-${channel.id}`,
      liveChannelId: channel.id,
      title: localizedTitle,
      category: 'live',
      genre,
      year: 2026,
      rating: 9.0,
      viewsScore: Math.min(100, Math.max(50, Math.round(score / 5))),
      quality: 'فائقة الدقة',
      durationLabel: 'بث مباشر',
      durationSec: 0,
      description: [
        `بث مباشر لقناة ${localizedTitle}`,
        `${genre} · ${countryArabic}`,
        channel.name !== localizedTitle ? channel.name : altNamesHint,
        streamCount > 1 ? `(${toArabicDigits(streamCount)} سيرفرات بث)` : '',
      ]
        .filter(Boolean)
        .join(' — '),
      posterUrl: logo,
      backdropUrl: logo,
      posterTheme: LIVE_THEMES[idx % LIVE_THEMES.length],
      isTrending: idx < 12,
      isLive: true,
      liveChannelLabel: `مباشر · ${countryArabic}`,
      countryCode,
      countryArabic,
      source: 'krmzi',
      cast: [],
      seasons: [
        {
          number: 1,
          label: 'البث المباشر',
          episodes: [
            {
              id: `live-ep-${channel.id}`,
              number: 1,
              title: `البث المباشر — ${localizedTitle}`,
              description: `قناة ${localizedTitle} (${countryArabic} · ${genre}) متاحة للمشاهدة المباشرة الآن.`,
              durationSec: 3600,
              durationLabel: 'مباشر',
              thumbnail: logo,
              subtitles: [],
            },
          ],
        },
      ],
    };
  });

  return { items, streamsByChannel };
}
