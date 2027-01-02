import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEpisodeRanges,
  calculateProgressPercent,
  computeFavoriteUpdates,
  computeNextFocusIndex,
  computePersonalizedRecommendations,
  decodeKrmziPostServers,
  deduplicateCatalogSeries,
  extractDailymotionVideoId,
  extractDirectStreamUrl,
  extractEpisodeNumberFromTitle,
  extractGenericPlayableServers,
  extractGenericSeriesOrMovieFromHtml,
  hasExplicitEpisodeNumber,
  extractKrmzePlayerEmbeds,
  extractRootSeriesName,
  extractSeasonNumberFromTitle,
  extractSeriesTitleFromEpisode,
  extractSeriesUrlFromKrmzeVideoHtml,
  filterAndSortCatalog,
  formatDurationArabic,
  formatRatingArabic,
  getActiveSubtitle,
  getCategoryDisplayLabel,
  getLatestEpisodeNumber,
  getQuickSearchResults,
  getRelatedItems,
  groupCatalogByCategoryLists,
  groupEpisodesIntoSeasons,
  makeSeriesLookupKey,
  mergeEpisodesAcrossSources,
  mergeSeriesSeasons,
  normalizeArabicSearch,
  parseBingSearchUrls,
  parseDuckDuckGoLiteUrls,
  parseDuckDuckGoSearchUrls,
  parseExternalHtmlCatalog,
  parseKrmzeSeriesEpisodes,
  parseKrmziSeriesEpisodes,
  parseLarozaaPlayServers,
  parseLarozaaSeriesEpisodes,
  sanitizeMediaUrl,
  scoreArabicRelevance,
  shouldResumeFromTime,
  toArabicDigits,
  unpackDeanEdwards,
} from './catalogLogic';
import { detectTvPlatform, normalizeRemoteAction } from './tvPlatform';
import type { MediaItem } from '../types/media';

const sampleItems: MediaItem[] = [
  {
    id: 'm1',
    title: 'كثبان الصحراء',
    category: 'movie',
    genre: 'مغامرة',
    year: 2025,
    rating: 9.2,
    viewsScore: 99,
    quality: 'فائقة الدقة',
    durationLabel: '٢ س ١٠ د',
    durationSec: 7800,
    description: 'رحلة ملحمية عبر الصحراء العربية',
    posterTheme: { from: '#000', via: '#111', to: '#222', accent: '#38bdf8', motif: 'dune' },
    isTrending: true,
    source: 'krmzi',
    cast: [{ id: 'c1', name: 'باسل خياط', role: 'بطولة', initial: 'ب' }],
    seasons: [],
  },
  {
    id: 's1',
    title: 'صالون زهرة',
    category: 'series',
    genre: 'دراما اجتماعية',
    year: 2024,
    rating: 8.6,
    viewsScore: 92,
    quality: 'فائقة الدقة',
    durationLabel: '٤٢ د',
    durationSec: 2520,
    description: 'مواقف إنسانية وكوميدية داخل الحي',
    posterTheme: { from: '#000', via: '#111', to: '#222', accent: '#38bdf8', motif: 'salon' },
    isTrending: true,
    source: 'larozaa',
    cast: [{ id: 'c2', name: 'نادين نجيم', role: 'زهرة', initial: 'ن' }],
    seasons: [],
  },
];

test('toArabicDigits converts ASCII numerals', () => {
  assert.equal(toArabicDigits('2026'), '٢٠٢٦');
  assert.equal(toArabicDigits('42:15'), '٤٢:١٥');
});

test('formatDurationArabic formats minutes and hours properly', () => {
  assert.equal(formatDurationArabic(75), '٠١:١٥');
  assert.equal(formatDurationArabic(3665), '١:٠١:٠٥');
  assert.equal(formatDurationArabic(-10), '٠٠:٠٠');
});

test('formatRatingArabic formats clamped rating with Arabic decimal separator', () => {
  assert.equal(formatRatingArabic(9.24), '٩٫٢');
  assert.equal(formatRatingArabic(14), '١٠٫٠');
});

test('calculateProgressPercent clamps between 0 and 100', () => {
  assert.equal(calculateProgressPercent(50, 100), 50);
  assert.equal(calculateProgressPercent(150, 100), 100);
  assert.equal(calculateProgressPercent(10, 0), 0);
});

test('getActiveSubtitle returns matching Arabic cue', () => {
  const cues = [
    { start: 0, end: 5, text: 'السطر الأول' },
    { start: 5, end: 12, text: 'السطر الثاني' },
  ];
  assert.equal(getActiveSubtitle(cues, 2.5), 'السطر الأول');
  assert.equal(getActiveSubtitle(cues, 7), 'السطر الثاني');
  assert.equal(getActiveSubtitle(cues, 20), '');
});

test('sanitizeMediaUrl allows safe URLs and blocks javascript/data schemes', () => {
  assert.equal(sanitizeMediaUrl('/src/assets/images/hero.jpg'), '/src/assets/images/hero.jpg');
  assert.equal(sanitizeMediaUrl('https://krmzi.org/poster.jpg'), 'https://krmzi.org/poster.jpg');
  assert.equal(sanitizeMediaUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeMediaUrl('data:text/html,<script>alert(1)</script>'), undefined);
});

test('normalizeArabicSearch normalizes hamza and taa marbuta', () => {
  assert.equal(normalizeArabicSearch('أحلام زهرة'), 'احلام زهره');
  assert.equal(normalizeArabicSearch('مُغامَرة'), 'مغامره');
});

test('filterAndSortCatalog filters by section, Arabic query, and source', () => {
  const byQuery = filterAndSortCatalog(sampleItems, {
    section: 'search',
    genre: 'الكل',
    year: 'الكل',
    source: 'all',
    minRating: 0,
    query: 'زهره',
    sortBy: 'rating',
  });
  assert.equal(byQuery.length, 1);
  assert.equal(byQuery[0].id, 's1');

  const bySource = filterAndSortCatalog(sampleItems, {
    section: 'trending',
    genre: 'الكل',
    year: 'الكل',
    source: 'krmzi',
    minRating: 8,
    query: '',
    sortBy: 'trending',
  });
  assert.equal(bySource.length, 1);
  assert.equal(bySource[0].id, 'm1');
});

test('computeNextFocusIndex navigates 2D TV grid visually', () => {
  const rects = [
    { left: 200, right: 300, top: 0, bottom: 100 }, // 0: top-right
    { left: 50, right: 150, top: 0, bottom: 100 }, // 1: top-left
    { left: 200, right: 300, top: 150, bottom: 250 }, // 2: bottom-right
    { left: 50, right: 150, top: 150, bottom: 250 }, // 3: bottom-left
  ];
  assert.equal(computeNextFocusIndex(0, rects, 'ArrowLeft'), 1);
  assert.equal(computeNextFocusIndex(1, rects, 'ArrowRight'), 0);
  assert.equal(computeNextFocusIndex(0, rects, 'ArrowDown'), 2);
  assert.equal(computeNextFocusIndex(2, rects, 'ArrowUp'), 0);
});

test('parseExternalHtmlCatalog extracts safe Arabic entries and rejects unsafe hrefs and noise', () => {
  const sampleHtml = `
    <div>
      <a href="/home">الرئيسية</a>
      <a href="/brand"><img src="https://krmzi.org/site-logo.png" alt="موقع قرمزي" /></a>
      <a href="/series/desert-wind"><img src="https://krmzi.org/a.jpg" alt="رياح الصحراء الموسم الأول" /></a>
      <a href="javascript:alert(1)">مسلسل غير آمن</a>
      <a href="/movie/night"><h3>فيلم صدى الليل</h3></a>
      <a href="/brand2"><img src="https://krmzi.org/logo.png" alt="مسلسل الليل الطويل" /></a>
    </div>
  `;
  const parsed = parseExternalHtmlCatalog(sampleHtml, 'https://krmzi.org', 'krmzi');
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].title, 'رياح الصحراء الموسم الأول');
  assert.equal(parsed[0].externalUrl, 'https://krmzi.org/series/desert-wind');
  assert.equal(parsed[1].externalUrl, undefined); // unsafe scheme stripped
  assert.equal(parsed[2].category, 'movie');
  assert.equal(parsed[3].posterUrl, undefined); // site logo filtered out
});

test('parseExternalHtmlCatalog handles real krmzi block-post markup with background-image posters', () => {
  const krmziHtml = `
    <div class="block-post">
      <a href="https://krmzi.org/episode/test-29/" title="مسلسل تحت الأرض الحلقة 29 - قرمزي">
        <div class="episodeNum"><span>حلقة</span><span>29</span></div>
        <div class="posterThumb"><div class="imgBg" style="background-image:url(https://krmzi.org/wp-content/uploads/2025/12/Yeralti.jpg);"></div></div>
        <div class="title">مسلسل تحت الأرض الحلقة 29</div>
      </a>
    </div>
  `;
  const parsed = parseExternalHtmlCatalog(krmziHtml, 'https://krmzi.org/', 'krmzi');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'مسلسل تحت الأرض');
  assert.equal(parsed[0].posterUrl, 'https://krmzi.org/wp-content/uploads/2025/12/Yeralti.jpg');
  assert.equal(parsed[0].seasons[0].episodes[0].number, 29);
});

test('parseExternalHtmlCatalog handles real larozaa thumbnail markup with duration and video.php links', () => {
  const larozaaHtml = `
    <div class="thumbnail">
      <div class="pm-video-thumb">
        <span class="pm-label-duration">42:03</span>
        <a href="https://larozaa-tv.website/video.php?vid=218f9a51e" title="مسلسل احلى نصيب الحلقة 70 السبعون">
          <img src="/uploads/thumbs/optimized/test.webp" data-original-thumbnail="https://larozaa-tv.website/uploads/thumbs/test.jpg" alt="مسلسل احلى نصيب الحلقة 70 السبعون" />
        </a>
      </div>
    </div>
  `;
  const parsed = parseExternalHtmlCatalog(larozaaHtml, 'https://larozaa-tv.website/newvideos.php', 'larozaa');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'مسلسل احلى نصيب');
  assert.equal(parsed[0].posterUrl, 'https://larozaa-tv.website/uploads/thumbs/optimized/test.webp');
  assert.equal(parsed[0].durationLabel, '٤٢:٠٣');
  assert.equal(parsed[0].durationSec, 2523);
  assert.equal(parsed[0].seasons[0].episodes[0].number, 70);
  // Zero source name leakage in descriptions or subtitles
  assert.equal(/(كرمزي|قرمزي|لاروزا|المصدر الأصلي)/.test(parsed[0].description), false);
  assert.equal(/(كرمزي|قرمزي|لاروزا|المصدر الأصلي)/.test(parsed[0].seasons[0].episodes[0].description), false);
});

test('parseExternalHtmlCatalog handles real krmze.org kz-card markup and skips upcoming placeholders', () => {
  const krmzeHtml = `
    <a href="https://krmze.org/series.php?s=romance" class="kz-card"><span class="kz-t1">رومانسي</span></a>
    <a title="مسلسل جوهر" class="kz-card" href="https://krmze.org/series.php?s=cevher">
      <div class="kz-pic"><img src="https://krmze.org/uploads/thumbs/kz/cevher.webp" /><span class="kz-nt kz-a kz-x"><u>قريبًا</u></span></div>
      <span class="kz-t1">مسلسل جوهر</span>
    </a>
    <a title="مسلسل الأعراف الحلقة 96 مترجمة" class="kz-card" href="https://krmze.org/video.php?vid=98baf4176">
      <div class="kz-pic"><img src="https://krmze.org/uploads/thumbs/kz/arafta.webp" /><span class="kz-nt kz-b"><b>96</b></span></div>
      <span class="kz-t1">مسلسل الأعراف <q>الحلقة 96 مترجمة</q></span>
    </a>
  `;
  const parsed = parseExternalHtmlCatalog(krmzeHtml, 'https://krmze.org/episodes.php', 'krmze');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].source, 'krmze');
  assert.equal(parsed[0].title, 'مسلسل الأعراف');
  assert.equal(parsed[0].posterUrl, 'https://krmze.org/uploads/thumbs/kz/arafta.webp');
  assert.equal(parsed[0].seasons[0].episodes[0].number, 96);
});

test('extractSeriesTitleFromEpisode strips episode suffix cleanly', () => {
  assert.equal(extractSeriesTitleFromEpisode('مسلسل احلى نصيب الحلقة 70 السبعون'), 'مسلسل احلى نصيب');
  assert.equal(extractSeriesTitleFromEpisode('مسلسل تحت الأرض الحلقة 29 - قرمزي'), 'مسلسل تحت الأرض');
  assert.equal(extractSeriesTitleFromEpisode('مسلسل المدينة البعيدة الحلقة 79 مترجمة'), 'مسلسل المدينة البعيدة');
});

test('extractSeriesUrlFromKrmzeVideoHtml prefers partOfSeries URL and ignores genre links', () => {
  const html = `
    <a href="https://krmze.org/series.php?s=romance">رومانسي</a>
    <script type="application/ld+json">
      {"partOfSeries":{"@type":"TVSeries","name":"المدينة البعيدة","url":"https://krmze.org/series.php?s=uzak-sehir"}}
    </script>
  `;
  assert.equal(
    extractSeriesUrlFromKrmzeVideoHtml(html, 'https://krmze.org/video.php?vid=a1f14b15e'),
    'https://krmze.org/series.php?s=uzak-sehir'
  );
});

test('parseKrmzeSeriesEpisodes scopes to #episodes and sorts episodes ascending with duration', () => {
  const html = `
    <h1>مسلسل الأعراف</h1>
    <meta property="og:image" content="https://krmze.org/uploads/thumbs/arafta.webp" />
    <section id="episodes">
      <a title="مسلسل الأعراف الحلقة 96" class="kz-card" href="https://krmze.org/video.php?vid=ep96" data-ep="96">
        <div class="kz-pic"><img src="https://krmze.org/uploads/thumbs/ep96.webp" /><strong>96</strong><i>2:13:20</i></div>
      </a>
      <a title="مسلسل الأعراف الحلقة 94" class="kz-card" href="https://krmze.org/video.php?vid=ep94" data-ep="94">
        <div class="kz-pic"><img src="https://krmze.org/uploads/thumbs/ep94.webp" /><strong>94</strong><i>2:05:10</i></div>
      </a>
    </section>
    <section id="kz-rel">
      <a title="مسلسل آخر الحلقة 1" class="kz-card" href="https://krmze.org/video.php?vid=other1" data-ep="1"></a>
    </section>
  `;
  const result = parseKrmzeSeriesEpisodes(html, 'https://krmze.org/series.php?s=arafta');
  assert.equal(result.episodes.length, 2);
  assert.deepEqual(result.episodes.map((e) => e.number), [94, 96]);
  assert.equal(result.episodes[0].durationLabel, '٢:٠٥:١٠');
  assert.equal(result.episodes[0].externalUrl, 'https://krmze.org/video.php?vid=ep94');
});

test('extractKrmzePlayerEmbeds extracts embed iframe and server tabs without self-frames', () => {
  const html = `
    <iframe src="https://cdnplus.sbs/embed-abc123.html"></iframe>
    <iframe src="https://w.anaplayer.online/albaplayer/test/?serv=0"></iframe>
    <a href="https://w.anaplayer.online/albaplayer/test/?serv=1">S1</a>
    <a href="https://w.anaplayer.online/albaplayer/test/?serv=2">S2</a>
  `;
  const extracted = extractKrmzePlayerEmbeds(
    html,
    'https://w.anaplayer.online/albaplayer/test/'
  );
  assert.deepEqual(extracted.iframeUrls, ['https://cdnplus.sbs/embed-abc123.html']);
  assert.deepEqual(extracted.serverTabUrls, [
    'https://w.anaplayer.online/albaplayer/test/?serv=1',
    'https://w.anaplayer.online/albaplayer/test/?serv=2',
  ]);
});

test('decodeKrmziPostServers decodes base64 JSON payload into safe neutral servers', () => {
  const payload = JSON.stringify({
    servers: [
      { name: 'ok', id: '18483421907457' },
      { name: 'Arab HD', id: 'aq2twc1ezchg' },
      { name: 'estream', id: 'db13ghkowsr9' },
      { name: 'Arab HD', id: '../../bad-id' }, // rejected
    ],
  });
  const encoded = Buffer.from(payload, 'utf8').toString('base64');
  const servers = decodeKrmziPostServers(encoded);
  assert.equal(servers.length, 3);
  assert.equal(servers[0].label, 'سيرفر ١');
  assert.equal(servers[0].embedUrl, 'https://arabhd.onl/embed-aq2twc1ezchg.html');
  assert.equal(servers[1].embedUrl, 'https://ok.ru/videoembed/18483421907457');
  assert.equal(servers[2].embedUrl, 'https://arabveturk.com/embed-db13ghkowsr9.html');
});

test('parseKrmziSeriesEpisodes extracts all episodes sorted ascending', () => {
  const html = `
    <h1>مسلسل تحت الأرض</h1>
    <meta property="og:image" content="https://krmzi.org/poster.jpg" />
    <div class="block-post">
      <a href="https://krmzi.org/episode/test-3/" title="مسلسل تحت الأرض الحلقة 3 - قرمزي">
        <div class="episodeNum"><span>حلقة</span><span>3</span></div>
      </a>
    </div>
    <div class="block-post">
      <a href="https://krmzi.org/episode/test-1/" title="مسلسل تحت الأرض الحلقة 1 - قرمزي">
        <div class="episodeNum"><span>حلقة</span><span>1</span></div>
      </a>
    </div>
    <div class="block-post">
      <a href="https://krmzi.org/episode/test-2/" title="مسلسل تحت الأرض الحلقة 2 - قرمزي">
        <div class="episodeNum"><span>حلقة</span><span>2</span></div>
      </a>
    </div>
  `;
  const result = parseKrmziSeriesEpisodes(html, 'https://krmzi.org/series/test/');
  assert.equal(result.episodes.length, 3);
  assert.deepEqual(result.episodes.map((e) => e.number), [1, 2, 3]);
  assert.equal(result.episodes[0].externalUrl, 'https://krmzi.org/episode/test-1/');
});

test('parseLarozaaSeriesEpisodes groups all episodes of the same series sorted ascending', () => {
  const html = `
    <meta property="og:image" content="https://larozaa-tv.website/uploads/thumbs/p.jpg" />
    <a href="video.php?vid=bbb" title="مسلسل احلى نصيب الحلقة 2 الثانية"></a>
    <a href="video.php?vid=aaa" title="مسلسل احلى نصيب الحلقة 1 الاولى"></a>
    <a href="video.php?vid=zzz" title="مسلسل آخر مختلف الحلقة 5"></a>
  `;
  const result = parseLarozaaSeriesEpisodes(
    html,
    'https://larozaa-tv.website/video.php?vid=bbb',
    'مسلسل احلى نصيب الحلقة 2 الثانية',
    'https://larozaa-tv.website/video.php?vid=bbb'
  );
  assert.equal(result.episodes.length, 2);
  assert.deepEqual(result.episodes.map((e) => e.number), [1, 2]);
});

test('parseLarozaaPlayServers extracts prioritized neutral embed servers and drops unsafe URLs', () => {
  const html = `
    <button data-embed-url="javascript:alert(1)">bad</button>
    <button data-embed-url="https://voe.sx/e/abc123">s1</button>
    <button data-embed-url="https://mp5.okhd.site/embed-xyz.html">s2</button>
    <iframe src="https://vidoba.org/embed-123.html"></iframe>
    <iframe src="https://mp5.okhd.site/embed-xyz.html"></iframe>
  `;
  const servers = parseLarozaaPlayServers(html);
  assert.equal(servers.length, 3);
  assert.equal(servers[0].label, 'سيرفر ١');
  assert.equal(servers[0].embedUrl, 'https://mp5.okhd.site/embed-xyz.html');
  assert.equal(servers[1].embedUrl, 'https://vidoba.org/embed-123.html');
  assert.equal(servers[2].embedUrl, 'https://voe.sx/e/abc123');
});

test('unpackDeanEdwards safely unpacks packed video player scripts without eval', () => {
  const packed = `eval(function(p,a,c,k,e,d){while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+c.toString(a)+'\\\\b','g'),k[c]);return p}('0:"1://2.3/4.5"',6,6,'file|https|cdn|test|master|m3u8'.split('|')))`;
  const unpacked = unpackDeanEdwards(packed);
  assert.equal(unpacked, 'file:"https://cdn.test/master.m3u8"');
});

test('extractDirectStreamUrl finds HLS m3u8 inside packed JS or raw HTML and rejects ads', () => {
  const packed = `eval(function(p,a,c,k,e,d){return p}('0:"1://2.3/4.5"',6,6,'file|https|cdn|stream|master|m3u8'.split('|')))`;
  const hls = extractDirectStreamUrl(packed);
  assert.deepEqual(hls, { url: 'https://cdn.stream/master.m3u8', kind: 'hls' });

  const mp4Html = `<video src="https://cdn.stream/video.mp4"></video>`;
  assert.deepEqual(extractDirectStreamUrl(mp4Html), {
    url: 'https://cdn.stream/video.mp4',
    kind: 'mp4',
  });

  const adHtml = `<script>var x = "https://ads.example/preroll.m3u8";</script>`;
  assert.equal(extractDirectStreamUrl(adHtml), null);
});

test('deduplicateCatalogSeries merges duplicate episodes into one clean series card', () => {
  const items: MediaItem[] = [
    { ...sampleItems[1], id: 'a1', title: 'مسلسل احلى نصيب الحلقة 70 السبعون' },
    { ...sampleItems[1], id: 'a2', title: 'مسلسل احلى نصيب الحلقة 69' },
    { ...sampleItems[0], id: 'm1', title: 'فيلم ليلة هادئة' },
  ];
  const deduped = deduplicateCatalogSeries(items);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].title, 'مسلسل احلى نصيب');
  assert.equal(deduped[1].title, 'فيلم ليلة هادئة');
});

test('getLatestEpisodeNumber returns max episode across hint and seasons', () => {
  const ser: MediaItem = {
    ...sampleItems[1],
    latestEpisodeNumber: 12,
    seasons: [
      {
        number: 1,
        label: 'الموسم الأول',
        episodes: [
          {
            id: 'e1',
            number: 14,
            title: 'حلقة 14',
            description: '',
            durationSec: 2520,
            durationLabel: '٤٢ د',
            subtitles: [],
          },
        ],
      },
    ],
  };
  assert.equal(getLatestEpisodeNumber(ser), 14);
  assert.equal(getLatestEpisodeNumber(sampleItems[1]), 0);
});

test('computeFavoriteUpdates detects only favorited series with newer episodes than seen map', () => {
  const items: MediaItem[] = [
    { ...sampleItems[1], id: 'fav-new', title: 'مسلسل جديد', latestEpisodeNumber: 10 },
    { ...sampleItems[1], id: 'fav-same', title: 'مسلسل قديم', latestEpisodeNumber: 5 },
    { ...sampleItems[1], id: 'fav-untracked', title: 'مسلسل غير مسجل', latestEpisodeNumber: 8 },
    { ...sampleItems[1], id: 'not-fav', title: 'غير مفضل', latestEpisodeNumber: 20 },
  ];
  const updates = computeFavoriteUpdates(
    items,
    ['fav-new', 'fav-same', 'fav-untracked'],
    { 'fav-new': 7, 'fav-same': 5 }
  );
  assert.equal(updates.length, 1);
  assert.equal(updates[0].itemId, 'fav-new');
  assert.equal(updates[0].previousEpisode, 7);
  assert.equal(updates[0].latestEpisode, 10);
  assert.equal(updates[0].newCount, 3);
});

test('shouldResumeFromTime ignores tiny offsets and nearly-finished episodes', () => {
  assert.equal(shouldResumeFromTime(4, 2520), false);
  assert.equal(shouldResumeFromTime(350, 2520), true);
  assert.equal(shouldResumeFromTime(2510, 2520), false);
  assert.equal(shouldResumeFromTime(15, 25), false);
});

test('getQuickSearchResults prioritizes title prefix matches over actor/genre matches', () => {
  const res = getQuickSearchResults(sampleItems, 'صالون', 5);
  assert.equal(res.length, 1);
  assert.equal(res[0].id, 's1');

  const actorRes = getQuickSearchResults(sampleItems, 'خياط', 5);
  assert.equal(actorRes.length, 1);
  assert.equal(actorRes[0].id, 'm1');
});

test('buildEpisodeRanges splits long episode lists cleanly into Arabic-numbered buckets', () => {
  const eps = Array.from({ length: 65 }, (_, i) => ({
    id: `ep-${i + 1}`,
    number: i + 1,
    title: `حلقة ${i + 1}`,
    description: '',
    durationSec: 2400,
    durationLabel: '٤٠ د',
    subtitles: [],
  }));
  const ranges = buildEpisodeRanges(eps, 30);
  assert.equal(ranges.length, 3);
  assert.equal(ranges[0].label, '١ – ٣٠');
  assert.equal(ranges[1].label, '٣١ – ٦٠');
  assert.equal(ranges[2].label, '٦١ – ٦٥');
});

test('getRelatedItems excludes current item and prioritizes matching category and genre', () => {
  const items: MediaItem[] = [
    sampleItems[0],
    sampleItems[1],
    { ...sampleItems[1], id: 's2', title: 'عمل درامي آخر', genre: 'دراما اجتماعية', viewsScore: 60 },
    { ...sampleItems[0], id: 'm2', title: 'فيلم آخر', genre: 'أكشن', viewsScore: 80 },
  ];
  const related = getRelatedItems(items, sampleItems[1], 2);
  assert.equal(related.length, 2);
  assert.equal(related[0].id, 's2');
  assert.equal(related.some((i) => i.id === 's1'), false);
});

test('parseExternalHtmlCatalog handles lazora1.beauty watch.php cards even with large inline ribon style blocks', () => {
  const spacerStyle = `<style>.ribon{${'border-radius:4px;'.repeat(110)}}</style>`;
  const lazoraHtml = `
    <div class="thumbnail">
      ${spacerStyle}
      <div class="pm-video-thumb">
        <span class="pm-label-duration">45:10</span>
        <a class="pm-watch-later-add" title="Watch Later" href="#modal-login-form"></a>
        <a href="https://lazora1.beauty/watch.php?vid=ad6617bd9" title="مسلسل سلمى الحلقة 12 مترجمة - لازورا">
          <img src="https://lazora1.beauty/uploads/thumbs/salma.webp" alt="مسلسل سلمى الحلقة 12" />
        </a>
      </div>
    </div>
  `;
  const parsed = parseExternalHtmlCatalog(lazoraHtml, 'https://lazora1.beauty/main', 'lazora');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].source, 'lazora');
  assert.equal(parsed[0].title, 'مسلسل سلمى');
  assert.equal(parsed[0].posterUrl, 'https://lazora1.beauty/uploads/thumbs/salma.webp');
  assert.equal(parsed[0].externalUrl, 'https://lazora1.beauty/watch.php?vid=ad6617bd9');
  assert.equal(parsed[0].seasons[0].episodes[0].number, 12);
});

test('parseLarozaaSeriesEpisodes handles lazora1.beauty watch.php episode links sorted ascending', () => {
  const html = `
    <meta property="og:image" content="https://lazora1.beauty/uploads/thumbs/salma.webp" />
    <a href="https://lazora1.beauty/watch.php?vid=ep20" title="مسلسل سلمى الحلقة 20"></a>
    <a href="https://lazora1.beauty/watch.php?vid=ep18" title="مسلسل سلمى الحلقة 18"></a>
  `;
  const res = parseLarozaaSeriesEpisodes(
    html,
    'https://lazora1.beauty/watch.php?vid=ep20',
    'مسلسل سلمى الحلقة 20',
    'https://lazora1.beauty/watch.php?vid=ep20'
  );
  assert.equal(res.episodes.length, 2);
  assert.deepEqual(res.episodes.map((e) => e.number), [18, 20]);
});

test('deduplicateCatalogSeries enriches metadata across sources (poster, max episode, views boost)', () => {
  const items: MediaItem[] = [
    {
      ...sampleItems[1],
      id: 'k1',
      title: 'مسلسل المداح الحلقة 5',
      posterUrl: undefined,
      latestEpisodeNumber: 5,
      viewsScore: 70,
      source: 'larozaa',
    },
    {
      ...sampleItems[1],
      id: 'k2',
      title: 'المداح الحلقة 14 مترجمة',
      posterUrl: 'https://lazora1.beauty/uploads/thumbs/maddah.webp',
      latestEpisodeNumber: 14,
      viewsScore: 80,
      source: 'lazora',
    },
  ];
  const deduped = deduplicateCatalogSeries(items);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].posterUrl, 'https://lazora1.beauty/uploads/thumbs/maddah.webp');
  assert.equal(deduped[0].latestEpisodeNumber, 14);
  assert.equal(deduped[0].viewsScore, 83);
});

test('scoreArabicRelevance supports multi-token Arabic queries regardless of order or tatweel', () => {
  const items: MediaItem[] = [
    { ...sampleItems[0], id: 'm1', title: 'رحلة الجبل الطويل' },
    { ...sampleItems[0], id: 'm2', title: 'الصحراء المنسية', description: 'رحلة طويلة' },
  ];
  assert.ok(scoreArabicRelevance(items[0], 'الجــبل رحله') > scoreArabicRelevance(items[1], 'الجبل رحله'));
  const ranked = getQuickSearchResults(items, 'طويل رحله', 5);
  assert.equal(ranked[0].id, 'm1');
  const strict = getQuickSearchResults(items, 'جبل طويل', 5);
  assert.equal(strict.length, 1);
  assert.equal(strict[0].id, 'm1');
});

test('computePersonalizedRecommendations prioritizes genres watched/favorited and skips already watched', () => {
  const catalog: MediaItem[] = [
    { ...sampleItems[1], id: 'ind-1', title: 'مسلسل هندي 1', genre: 'دراما هندية', viewsScore: 70 },
    { ...sampleItems[1], id: 'ind-2', title: 'مسلسل هندي 2', genre: 'دراما هندية', viewsScore: 65 },
    { ...sampleItems[1], id: 'trk-1', title: 'مسلسل تركي 1', genre: 'دراما تركية', viewsScore: 95 },
  ];
  const recs = computePersonalizedRecommendations(
    catalog,
    [{ itemId: 'ind-1', seasonNumber: 1, episodeId: 'e1', currentTimeSec: 1200, durationSec: 2400, updatedAt: Date.now() }],
    ['ind-1'],
    2
  );
  assert.equal(recs[0].id, 'ind-2');
});

test('groupCatalogByCategoryLists separates Indian, Turkish, Arabic series and movies cleanly in priority order', () => {
  const catalog: MediaItem[] = [
    { ...sampleItems[0], id: 'mov-ar', genre: 'أفلام عربية' },
    { ...sampleItems[1], id: 'ser-trk', genre: 'دراما تركية' },
    { ...sampleItems[1], id: 'ser-ind', genre: 'هندية' },
    { ...sampleItems[1], id: 'ser-ar', genre: 'دراما عربية' },
  ];
  assert.equal(getCategoryDisplayLabel('series', 'هندية'), 'المسلسلات الهندية');
  const groups = groupCatalogByCategoryLists(catalog);
  assert.deepEqual(
    groups.map((g) => g.title),
    ['المسلسلات الهندية', 'المسلسلات التركية', 'المسلسلات العربية', 'الأفلام العربية']
  );
});

test('parseLarozaaSeriesEpisodes handles title-before-href, prevents season mixing, and avoids phantom episodes', () => {
  const html = `
    <a title="مسلسل بيت بابا 2 الحلقة 1" href="https://larozaa-tv.website/video.php?vid=s2e1"></a>
    <a href="https://larozaa-tv.website/video.php?vid=s2e2" title="مسلسل بيت بابا 2 الحلقة 2"></a>
    <a href="https://larozaa-tv.website/video.php?vid=s1e1" title="مسلسل بيت بابا الحلقة 1"></a>
    <a href="https://larozaa-tv.website/video.php?vid=s1e2" title="مسلسل بيت بابا الحلقة 2"></a>
  `;
  const res = parseLarozaaSeriesEpisodes(
    html,
    'https://larozaa-tv.website/video.php?vid=hub2',
    'مسلسل بيت بابا 2',
    'https://larozaa-tv.website/video.php?vid=hub2'
  );
  assert.deepEqual(res.episodes.map((e) => e.number), [1, 2]);
  assert.equal(res.episodes[0].externalUrl, 'https://larozaa-tv.website/video.php?vid=s2e1');
});

test('deduplicateCatalogSeries preserves alternateUrls and mergeEpisodesAcrossSources fills all episodes', () => {
  const items: MediaItem[] = [
    {
      ...sampleItems[1],
      id: 'krmzi-1',
      title: 'مسلسل هذا البحر سوف يفيض',
      source: 'krmzi',
      externalUrl: 'https://krmzi.org/series/sea/',
      latestEpisodeNumber: 44,
    },
    {
      ...sampleItems[1],
      id: 'krmze-1',
      title: 'مسلسل هذا البحر سوف يفيض',
      source: 'krmze',
      externalUrl: 'https://krmze.org/series.php?s=sea',
      latestEpisodeNumber: 45,
    },
  ];
  const deduped = deduplicateCatalogSeries(items);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].externalUrl, 'https://krmze.org/series.php?s=sea');
  assert.deepEqual(deduped[0].alternateUrls, ['https://krmzi.org/series/sea/']);

  const merged = mergeEpisodesAcrossSources([
    {
      source: 'krmze',
      episodes: [
        { id: 'kz-44', number: 44, title: '44', description: '', durationSec: 2500, durationLabel: '42', externalUrl: 'https://krmze.org/v44', subtitles: [] },
        { id: 'kz-45', number: 45, title: '45', description: '', durationSec: 2500, durationLabel: '42', externalUrl: 'https://krmze.org/v45', subtitles: [] },
      ],
    },
    {
      source: 'krmzi',
      episodes: [
        { id: 'km-1', number: 1, title: '1', description: '', durationSec: 2500, durationLabel: '42', externalUrl: 'https://krmzi.org/ep1', subtitles: [] },
        { id: 'km-44', number: 44, title: '44', description: '', durationSec: 2500, durationLabel: '42', externalUrl: 'https://krmzi.org/ep44', subtitles: [] },
      ],
    },
  ]);
  assert.deepEqual(merged.map((e) => e.number), [1, 44, 45]);
  assert.equal(merged[0].externalUrl, 'https://krmzi.org/ep1');
  assert.equal(merged[1].externalUrl, 'https://krmze.org/v44');
});

test('normalizeRemoteAction handles Android TV D-Pad arrows, OK/DPadCenter, and Back keys', () => {
  assert.equal(normalizeRemoteAction({ key: 'ArrowUp' }), 'up');
  assert.equal(normalizeRemoteAction({ key: 'ArrowDown' }), 'down');
  assert.equal(normalizeRemoteAction({ key: 'ArrowLeft' }), 'left');
  assert.equal(normalizeRemoteAction({ key: 'ArrowRight' }), 'right');
  assert.equal(normalizeRemoteAction({ key: 'OK' }), 'select');
  assert.equal(normalizeRemoteAction({ key: 'DPadCenter' }), 'select');
  assert.equal(normalizeRemoteAction({ keyCode: 23 }), 'select');
  assert.equal(normalizeRemoteAction({ keyCode: 66 }), 'select');
  assert.equal(normalizeRemoteAction({ key: ' ' }, false), 'select');
  assert.equal(normalizeRemoteAction({ key: ' ' }, true), null);
  assert.equal(normalizeRemoteAction({ keyCode: 4 }), 'back');
  assert.equal(detectTvPlatform('Mozilla/5.0 (Linux; Android 11; Chromecast) AppleWebKit/537.36'), 'android-tv');
});

test('extractEpisodeNumberFromTitle handles Arabic-Indic digits and numeric HTML entity decoding in catalog parsing', () => {
  assert.equal(extractEpisodeNumberFromTitle('مسلسل الحفرة الحلقة ١٥'), 15);
  assert.equal(extractEpisodeNumberFromTitle('Drama Ep. 22'), 22);
  const html = `<div class="kz-card"><a class="kz-card" href="https://krmze.org/video.php?vid=abc123" title="&#1605;&#1587;&#1604;&#1587;&#1604; &#1575;&#1604;&#1605;&#1583;&#1610;&#1606;&#1577;"><span>&#1605;&#1587;&#1604;&#1587;&#1604;</span></a></div>`;
  const parsed = parseExternalHtmlCatalog(html, 'https://krmze.org/', 'krmze');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'مسلسل المدينة');
  const servers = parseLarozaaPlayServers(
    '<iframe src="https://exoclick.com/ad"></iframe><iframe src="https://okhd.site/embed/123"></iframe>'
  );
  assert.equal(servers.length, 1);
  assert.equal(servers[0].embedUrl, 'https://okhd.site/embed/123');
});

test('hasExplicitEpisodeNumber detects real episode labels and rejects unnumbered series hubs', () => {
  assert.equal(hasExplicitEpisodeNumber('مسلسل الحمال الحلقة 3'), true);
  assert.equal(hasExplicitEpisodeNumber('مسلسل الحمال الحلقة الثالثة عشر'), false);
  assert.equal(hasExplicitEpisodeNumber('مسلسل الحمال مترجم'), false);
  assert.equal(hasExplicitEpisodeNumber('مسلسل بيت بابا 2'), true);
  assert.equal(hasExplicitEpisodeNumber('Drama Episode 14'), true);
});

test('parseLarozaaSeriesEpisodes skips unnumbered series-hub and promo links when real episodes exist', () => {
  const html = `
    <a href="https://lazora1.forum/watch.php?vid=hub" title="مسلسل الحمال مترجم"></a>
    <a href="https://lazora1.forum/watch.php?vid=promo" title="برومو مسلسل الحمال الحلقة 4 اعلان"></a>
    <a href="https://lazora1.forum/watch.php?vid=ep1" title="مسلسل الحمال الحلقة 1"></a>
    <a href="https://lazora1.forum/watch.php?vid=ep2" title="مسلسل الحمال الحلقة 2"></a>
    <a href="https://lazora1.forum/watch.php?vid=ep3" title="مسلسل الحمال الحلقة 3"></a>
  `;
  const res = parseLarozaaSeriesEpisodes(
    html,
    'https://lazora1.forum/watch.php?vid=ep3',
    'مسلسل الحمال الحلقة 3',
    'https://lazora1.forum/watch.php?vid=ep3'
  );
  assert.deepEqual(res.episodes.map((e) => e.number), [1, 2, 3]);
  assert.equal(res.episodes.some((e) => e.externalUrl?.includes('vid=hub')), false);
  assert.equal(res.episodes.some((e) => e.externalUrl?.includes('vid=promo')), false);
});

test('mergeEpisodesAcrossSources drops unnumbered bogus entries when explicit numbered episodes exist', () => {
  const merged = mergeEpisodesAcrossSources([
    {
      source: 'krmze',
      episodes: [
        { id: 'kz-1', number: 1, title: 'مسلسل الحمال الحلقة 1', description: '', durationSec: 2500, durationLabel: '42', externalUrl: 'https://krmze.org/ep1', subtitles: [] },
        { id: 'kz-2', number: 2, title: 'مسلسل الحمال الحلقة 2', description: '', durationSec: 2500, durationLabel: '42', externalUrl: 'https://krmze.org/ep2', subtitles: [] },
      ],
    },
    {
      source: 'lazora',
      episodes: [
        { id: 'lz-hub', number: 4, title: 'مسلسل الحمال مترجم', description: '', durationSec: 2500, durationLabel: '42', externalUrl: 'https://lazora1.forum/watch.php?vid=hub', subtitles: [] },
        { id: 'lz-zero', number: 0, title: 'مسلسل الحمال الحلقة 0', description: '', durationSec: 2500, durationLabel: '42', externalUrl: 'https://lazora1.forum/watch.php?vid=zero', subtitles: [] },
        { id: 'lz-3', number: 3, title: 'مسلسل الحمال الحلقة 3', description: '', durationSec: 2500, durationLabel: '42', externalUrl: 'https://lazora1.forum/watch.php?vid=ep3', subtitles: [] },
      ],
    },
  ]);
  assert.deepEqual(merged.map((e) => e.number), [1, 2, 3]);
  assert.equal(merged.some((e) => e.id === 'lz-hub'), false);
  assert.equal(merged.some((e) => e.id === 'lz-zero'), false);
});

test('extractSeasonNumberFromTitle and extractRootSeriesName handle Arabic multi-season series accurately', () => {
  assert.equal(extractSeasonNumberFromTitle('مسلسل الهيبة الجزء الاول الحلقة 13 الثالثة عشر'), 1);
  assert.equal(extractSeasonNumberFromTitle('مسلسل الهيبة 2 - العودة الحلقة 14 الرابعة عشر'), 2);
  assert.equal(extractSeasonNumberFromTitle('مسلسل الهيبة 3 - الحصاد الحلقة 17'), 3);
  assert.equal(extractSeasonNumberFromTitle('مسلسل الهيبة 4 - الرد الحلقة 18'), 4);
  assert.equal(extractSeasonNumberFromTitle('مسلسل الهيبة الموسم الخامس الحلقة 1'), 5);
  assert.equal(extractSeasonNumberFromTitle('مسلسل بيت بابا 2 الحلقة 1'), 2);
  assert.equal(extractSeasonNumberFromTitle('مسلسل الأعراف الحلقة 96 مترجمة'), 1);

  assert.equal(makeSeriesLookupKey('مسلسل الهيبة الجزء الاول الحلقة 13'), 'الهيبه');
  assert.equal(makeSeriesLookupKey('مسلسل الهيبة 2 - العودة الحلقة 14'), 'الهيبه');
  assert.equal(makeSeriesLookupKey('الهيبة 4 - الرد'), 'الهيبه');
  assert.equal(extractRootSeriesName('مسلسل الهيبة 3 - الحصاد الحلقة 17'), 'مسلسل الهيبة');
});

test('groupEpisodesIntoSeasons and mergeSeriesSeasons preserve all seasons and count added episodes', () => {
  const seasons = groupEpisodesIntoSeasons([
    {
      seasonNumber: 2,
      source: 'larozaa',
      episode: { id: 'a', number: 2, title: 'مسلسل الهيبة 2 الحلقة 2', description: '', durationSec: 2500, durationLabel: '٤٢ د', externalUrl: 'https://laroza-tv.lol/v2', subtitles: [] },
    },
    {
      seasonNumber: 1,
      source: 'larozaa',
      episode: { id: 'b', number: 1, title: 'مسلسل الهيبة الجزء الاول الحلقة 1', description: '', durationSec: 2500, durationLabel: '٤٢ د', externalUrl: 'https://laroza-tv.lol/v1', subtitles: [] },
    },
    {
      seasonNumber: 2,
      source: 'lazora',
      episode: { id: 'c', number: 1, title: 'مسلسل الهيبة 2 الحلقة 1', description: '', durationSec: 2500, durationLabel: '٤٢ د', externalUrl: 'https://lazora1.forum/v1', subtitles: [] },
    },
    {
      seasonNumber: 2,
      source: 'lazora',
      episode: { id: 'hub', number: 99, title: 'مسلسل الهيبة مترجم', description: '', durationSec: 2500, durationLabel: '٤٢ د', externalUrl: 'https://lazora1.forum/hub', subtitles: [] },
    },
  ]);

  assert.equal(seasons.length, 2);
  assert.deepEqual(seasons.map((s) => s.number), [1, 2]);
  assert.deepEqual(seasons[1].episodes.map((e) => e.number), [1, 2]);

  const merged = mergeSeriesSeasons(seasons, [
    {
      number: 2,
      label: 'الموسم الثاني',
      episodes: [
        { id: 'd', number: 2, title: 'مسلسل الهيبة 2 الحلقة 2', description: '', durationSec: 2500, durationLabel: '٤٢ د', externalUrl: 'https://laroza-tv.lol/v2', subtitles: [] },
        { id: 'e', number: 3, title: 'مسلسل الهيبة 2 الحلقة 3', description: '', durationSec: 2500, durationLabel: '٤٢ د', externalUrl: 'https://laroza-tv.lol/v3', subtitles: [] },
      ],
    },
    {
      number: 3,
      label: 'الموسم الثالث',
      episodes: [
        { id: 'f', number: 1, title: 'مسلسل الهيبة 3 الحلقة 1', description: '', durationSec: 2500, durationLabel: '٤٢ د', externalUrl: 'https://laroza-tv.lol/v31', subtitles: [] },
      ],
    },
  ]);

  assert.equal(merged.addedCount, 2);
  assert.deepEqual(merged.seasons.map((s) => s.number), [1, 2, 3]);
  assert.deepEqual(merged.seasons[1].episodes.map((e) => e.number), [1, 2, 3]);
});

test('parseDuckDuckGoSearchUrls extracts external streaming candidates while filtering wikis and social links', () => {
  const html = `
    <a class="result__a" href="https://ar.wikipedia.org/wiki/Wadi">ويكيبيديا</a>
    <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D123">يوتيوب</a>
    <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdrama-ext.example%2Fseries%2Fwadi">مسلسل وادي الذئاب</a>
    <a class="result__a" href="https://other-stream.example/watch/12">موقع اخر</a>
  `;
  const urls = parseDuckDuckGoSearchUrls(html);
  assert.equal(urls.length, 2);
  assert.equal(urls[0].url, 'https://drama-ext.example/series/wadi');
  assert.equal(urls[1].url, 'https://other-stream.example/watch/12');
});

test('extractGenericPlayableServers and extractGenericSeriesOrMovieFromHtml extract episodes, seasons, and clean streams', () => {
  const seriesHtml = `
    <html>
      <head>
        <meta property="og:image" content="https://drama-ext.example/poster.jpg" />
        <meta name="description" content="قصة مشوقة من موقع خارجي" />
      </head>
      <body>
        <h1>مسلسل وادي الذئاب الجزء الأول</h1>
        <a href="https://drama-ext.example/episode/1">الحلقة 1</a>
        <a href="https://drama-ext.example/episode/2">الحلقة 2</a>
        <a href="https://drama-ext.example/season-2">الموسم الثاني</a>
      </body>
    </html>
  `;
  const parsed = extractGenericSeriesOrMovieFromHtml(seriesHtml, 'https://drama-ext.example/series/wadi');
  assert.equal(parsed.category, 'series');
  assert.equal(parsed.episodes.length, 2);
  assert.equal(parsed.episodes[0].seasonNumber, 1);
  assert.deepEqual(parsed.episodes.map((e) => e.episode.number), [1, 2]);
  assert.deepEqual(parsed.seasonLinks, ['https://drama-ext.example/season-2']);

  const playerHtml = `
    <iframe src="https://googletagmanager.com/ns.html?id=1"></iframe>
    <button data-embed="https://cdn-player.example/embed/abc">سيرفر احتياطي</button>
    <iframe src="https://streamhost.example/e/xyz123"></iframe>
    <script>var file = "https://cdn-hls.example/master.m3u8";</script>
  `;
  const servers = extractGenericPlayableServers(playerHtml, 'https://drama-ext.example/episode/1');
  assert.equal(servers.length, 3);
  assert.equal(servers[0].type, 'hls');
  assert.equal(servers[0].embedUrl, 'https://cdn-hls.example/master.m3u8');
  assert.equal(servers.some((s) => s.embedUrl.includes('googletagmanager')), false);
});

test('parseBingSearchUrls, parseDuckDuckGoLiteUrls, and extractDailymotionVideoId decode redirects and filter spam', () => {
  const b64Target = 'a1' + Buffer.from('https://stream-arab.example/bab-alhara', 'utf8').toString('base64url');
  const b64Adult = 'a1' + Buffer.from('https://porn-spam.example/x', 'utf8').toString('base64url');
  const b64JustWatch = 'a1' + Buffer.from('https://www.justwatch.com/eg/tv-show/bb-lhr', 'utf8').toString('base64url');

  const bingHtml = `
    <h2><a href="https://www.bing.com/ck/a?!&&u=${b64Adult}">spam</a></h2>
    <h2><a href="https://www.bing.com/ck/a?!&&u=${b64JustWatch}">justwatch</a></h2>
    <h2><a href="https://www.bing.com/ck/a?!&&u=${b64Target}">مسلسل باب الحارة</a></h2>
  `;
  const bingUrls = parseBingSearchUrls(bingHtml);
  assert.equal(bingUrls.length, 1);
  assert.equal(bingUrls[0].url, 'https://stream-arab.example/bab-alhara');

  const liteHtml = `
    <a class="result-link" href="//lite.duckduckgo.com/l/?uddg=https%3A%2F%2Fdrama-arab.example%2Fep1">باب الحارة</a>
    <a class="result-link" href="https://www.gawby.com/ar/show/1">Gawby</a>
  `;
  const liteUrls = parseDuckDuckGoLiteUrls(liteHtml);
  assert.equal(liteUrls.length, 1);
  assert.equal(liteUrls[0].url, 'https://drama-arab.example/ep1');

  assert.equal(extractDailymotionVideoId('https://www.dailymotion.com/video/x9q2m5a'), 'x9q2m5a');
  assert.equal(extractDailymotionVideoId('https://www.dailymotion.com/embed/video/x9q2m5k?autoplay=1'), 'x9q2m5k');
  assert.equal(extractDailymotionVideoId('https://dai.ly/x9q2m5g'), 'x9q2m5g');
  assert.equal(extractDailymotionVideoId('https://example.com/video/x9q2m5a'), null);
});
