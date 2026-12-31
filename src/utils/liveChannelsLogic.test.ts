import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLiveChannelsCatalog,
  translateCategoryArabic,
  translateCountryArabic,
} from './liveChannelsLogic';

test('translateCountryArabic and translateCategoryArabic localize codes properly', () => {
  assert.equal(translateCountryArabic('SA'), 'السعودية');
  assert.equal(translateCountryArabic('qa'), 'قطر');
  assert.equal(translateCountryArabic('EG'), 'مصر');
  assert.equal(translateCategoryArabic(['news', 'general']), 'إخبارية');
  assert.equal(translateCategoryArabic(['sports']), 'رياضية');
  assert.equal(translateCategoryArabic([]), 'عامة');
});

test('buildLiveChannelsCatalog merges channels, streams, and logos while filtering closed/NSFW', () => {
  const channels = [
    {
      id: 'AlJazeera.qa',
      name: 'Al Jazeera',
      alt_names: ['Al Jazeera Arabic'],
      country: 'QA',
      categories: ['news'],
      is_nsfw: false,
      closed: null,
    },
    {
      id: 'DubaiTV.ae',
      name: 'Dubai TV',
      country: 'AE',
      categories: ['general'],
      is_nsfw: false,
      closed: null,
    },
    {
      id: 'ClosedChan.sa',
      name: 'Closed Channel',
      country: 'SA',
      categories: ['general'],
      is_nsfw: false,
      closed: '2024-01-01',
    },
    {
      id: 'NsfwChan.us',
      name: 'Bad Channel',
      country: 'US',
      categories: ['xxx'],
      is_nsfw: true,
      closed: null,
    },
    {
      id: 'NoStream.eg',
      name: 'No Stream Egypt',
      country: 'EG',
      categories: ['general'],
      is_nsfw: false,
      closed: null,
    },
  ];

  const streams = [
    {
      channel: 'AlJazeera.qa',
      url: 'https://live-hls-web-aja.getaj.net/AJA/index.m3u8',
      quality: '1080p',
      referrer: null,
      user_agent: null,
    },
    {
      channel: 'AlJazeera.qa',
      url: 'http://legacy.example.com/aja.m3u8',
      quality: '480p',
      referrer: 'https://aljazeera.net/',
      user_agent: 'CustomUA/1.0',
    },
    {
      channel: 'AlJazeera.qa',
      url: 'javascript:alert(1)',
      quality: null,
    },
    {
      channel: 'DubaiTV.ae',
      url: 'https://cdn.dubai.ae/live.m3u8',
      quality: '720p',
    },
    {
      channel: 'ClosedChan.sa',
      url: 'https://closed.example.com/live.m3u8',
    },
    {
      channel: 'NsfwChan.us',
      url: 'https://bad.example.com/live.m3u8',
    },
  ];

  const logos = [
    {
      channel: 'AlJazeera.qa',
      in_use: true,
      format: 'PNG',
      url: 'https://cdn.example.com/aj.png',
    },
    {
      channel: 'AlJazeera.qa',
      in_use: false,
      format: 'PNG',
      url: 'https://cdn.example.com/aj-old.png',
    },
    {
      channel: 'DubaiTV.ae',
      in_use: true,
      format: 'SVG',
      url: 'https://cdn.example.com/dubai.svg',
    },
  ];

  const result = buildLiveChannelsCatalog(channels, streams, logos, 50);

  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].id, 'live-AlJazeera.qa');
  assert.equal(result.items[0].title, 'الجزيرة');
  assert.equal(result.items[0].countryArabic, 'قطر');
  assert.equal(result.items[0].genre, 'إخبارية');
  assert.equal(result.items[0].posterUrl, 'https://cdn.example.com/aj.png');
  assert.equal(result.items[0].isLive, true);

  // Verify dangerous URL was stripped & HTTPS stream ranked first
  const ajStreams = result.streamsByChannel.get('AlJazeera.qa');
  assert.ok(ajStreams);
  assert.equal(ajStreams.length, 2);
  assert.equal(ajStreams[0].url, 'https://live-hls-web-aja.getaj.net/AJA/index.m3u8');
  assert.equal(ajStreams[1].referrer, 'https://aljazeera.net/');
  assert.equal(ajStreams[1].userAgent, 'CustomUA/1.0');
});
