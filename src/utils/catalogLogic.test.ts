import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEpisodeRanges,
  calculateProgressPercent,
  computeFavoriteUpdates,
  computeNextFocusIndex,
  decodeKrmziPostServers,
  deduplicateCatalogSeries,
  extractDirectStreamUrl,
  extractSeriesTitleFromEpisode,
  filterAndSortCatalog,
  formatDurationArabic,
  formatRatingArabic,
  getActiveSubtitle,
  getLatestEpisodeNumber,
  getQuickSearchResults,
  getRelatedItems,
  normalizeArabicSearch,
  parseExternalHtmlCatalog,
  parseKrmziSeriesEpisodes,
  parseLarozaaPlayServers,
  parseLarozaaSeriesEpisodes,
  sanitizeMediaUrl,
  shouldResumeFromTime,
  toArabicDigits,
  unpackDeanEdwards,
} from './catalogLogic';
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

test('extractSeriesTitleFromEpisode strips episode suffix cleanly', () => {
  assert.equal(extractSeriesTitleFromEpisode('مسلسل احلى نصيب الحلقة 70 السبعون'), 'مسلسل احلى نصيب');
  assert.equal(extractSeriesTitleFromEpisode('مسلسل تحت الأرض الحلقة 29 - قرمزي'), 'مسلسل تحت الأرض');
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

