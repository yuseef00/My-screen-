import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PACKAGED_API_ORIGIN,
  getEffectiveApiOrigin,
  hasCustomApiOrigin,
  isPackagedAppRuntime,
  normalizeBaseOrigin,
  resolveApiUrl,
  resolveStaticAssetUrl,
  shouldRegisterServiceWorker,
} from './apiConfig';

test('normalizeBaseOrigin validates http/https URLs and strips trailing path', () => {
  assert.equal(normalizeBaseOrigin('https://example.com/api/v1/'), 'https://example.com');
  assert.equal(normalizeBaseOrigin('http://192.168.1.10:3000/'), 'http://192.168.1.10:3000');
  assert.equal(normalizeBaseOrigin('javascript:alert(1)'), '');
  assert.equal(normalizeBaseOrigin(''), '');
});

test('isPackagedAppRuntime detects webOS file:// and Capacitor Android builds', () => {
  assert.equal(isPackagedAppRuntime({ protocol: 'file:' }), true);
  assert.equal(isPackagedAppRuntime({ protocol: 'https:', isCapacitorNative: true }), true);
  assert.equal(isPackagedAppRuntime({ buildTarget: 'android' }), true);
  assert.equal(isPackagedAppRuntime({ buildTarget: 'webos' }), true);
  assert.equal(isPackagedAppRuntime({ protocol: 'https:', hostname: 'shashty.app' }), false);
});

test('resolveApiUrl preserves same-origin /api paths on web and prepends backend origin on APK/IPK', () => {
  assert.equal(
    resolveApiUrl('/api/live/channels', { protocol: 'https:', hostname: 'ais-dev.run.app' }),
    '/api/live/channels'
  );
  assert.equal(
    resolveApiUrl('/api/live/channels', { protocol: 'file:' }),
    `${DEFAULT_PACKAGED_API_ORIGIN}/api/live/channels`
  );
  assert.equal(
    resolveApiUrl('/api/hls-proxy?t=abc', {
      protocol: 'https:',
      isCapacitorNative: true,
      configuredBaseUrl: 'https://custom-shashty.example.com/path',
    }),
    'https://custom-shashty.example.com/api/hls-proxy?t=abc'
  );
  assert.equal(
    getEffectiveApiOrigin({ protocol: 'https:', hostname: 'localhost', isCapacitorNative: false }),
    ''
  );
});

test('resolveStaticAssetUrl converts leading-slash assets to ./ relative paths in packaged builds', () => {
  assert.equal(
    resolveStaticAssetUrl('/assets/aistudio/jpeg_6e6ea67d.png', { protocol: 'file:' }),
    './assets/aistudio/jpeg_6e6ea67d.png'
  );
  assert.equal(
    resolveStaticAssetUrl('/src/assets/images/hero.jpg', { buildTarget: 'webos' }),
    './src/assets/images/hero.jpg'
  );
  assert.equal(
    resolveStaticAssetUrl('/assets/aistudio/jpeg_6e6ea67d.png', { protocol: 'https:' }),
    '/assets/aistudio/jpeg_6e6ea67d.png'
  );
});

test('shouldRegisterServiceWorker disables SW inside file:// and Capacitor native webviews', () => {
  assert.equal(shouldRegisterServiceWorker({ protocol: 'file:' }), false);
  assert.equal(shouldRegisterServiceWorker({ protocol: 'https:', isCapacitorNative: true }), false);
  assert.equal(shouldRegisterServiceWorker({ protocol: 'https:', buildTarget: 'android' }), false);
});

test('hasCustomApiOrigin detects explicit backend URL overrides', () => {
  assert.equal(hasCustomApiOrigin({ protocol: 'file:' }), false);
  assert.equal(
    hasCustomApiOrigin({ protocol: 'file:', configuredBaseUrl: 'https://shashty.vercel.app' }),
    true
  );
  assert.equal(
    hasCustomApiOrigin({ protocol: 'file:', configuredBaseUrl: 'not-a-url' }),
    false
  );
});
