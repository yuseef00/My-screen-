import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSourceHealthSummary,
  computeHtmlFingerprint,
  detectSourceDrift,
  validateMirrorHostname,
} from './sourceDriftDetector.js';
import {
  getAllSourceAdapters,
  resolveActiveHostForSource,
  resolveAdapterByHostname,
} from './adapters/index.js';

test('validateMirrorHostname accepts clean hostnames and bare origins only', () => {
  assert.equal(validateMirrorHostname('lazora2.beauty'), 'lazora2.beauty');
  assert.equal(validateMirrorHostname('  HTTPS://New-Mirror.Example.Org/  '), 'new-mirror.example.org');
  assert.equal(validateMirrorHostname('sub.krmzi.org'), 'sub.krmzi.org');

  // Reject unsafe / invalid inputs
  assert.equal(validateMirrorHostname(''), null);
  assert.equal(validateMirrorHostname('localhost'), null);
  assert.equal(validateMirrorHostname('app.localhost'), null);
  assert.equal(validateMirrorHostname('internal.local'), null);
  assert.equal(validateMirrorHostname('127.0.0.1'), null);
  assert.equal(validateMirrorHostname('192.168.1.5'), null);
  assert.equal(validateMirrorHostname('169.254.169.254'), null);
  assert.equal(validateMirrorHostname('0x7f000001'), null);
  assert.equal(validateMirrorHostname('2130706433'), null);
  assert.equal(validateMirrorHostname('[::1]'), null);
  assert.equal(validateMirrorHostname('https://user:pass@evil.com/'), null);
  assert.equal(validateMirrorHostname('https://evil.com:8443/'), null);
  assert.equal(validateMirrorHostname('https://evil.com/path'), null);
  assert.equal(validateMirrorHostname('evil.com/admin'), null);
  assert.equal(validateMirrorHostname('evil.com?x=1'), null);
  assert.equal(validateMirrorHostname('not-a-domain'), null);
  assert.equal(validateMirrorHostname('bad host.com'), null);
});

test('computeHtmlFingerprint extracts expected markers and deterministic hash', () => {
  const sampleHtml = `
    <!doctype html><html><head><title>مكتبة المسلسلات</title></head><body>
      <div class="container grid-cards">
        <a class="kz-card" href="/video.php?vid=1"><img src="/p1.jpg" alt="عمل 1" /><h3>مسلسل ١</h3></a>
        <a class="kz-card" href="/series.php?s=2"><img src="/p2.jpg" alt="عمل 2" /><h3>مسلسل ٢</h3></a>
      </div>
    </body></html>
  `;
  const fp1 = computeHtmlFingerprint(sampleHtml, {
    cardMarkers: ['kz-card'],
    anchorPatterns: ['video.php', 'series.php'],
  });
  const fp2 = computeHtmlFingerprint(sampleHtml, {
    cardMarkers: ['kz-card'],
    anchorPatterns: ['video.php', 'series.php'],
  });

  assert.equal(fp1.signatureHash, fp2.signatureHash);
  assert.deepEqual(fp1.matchedCardMarkers, ['kz-card']);
  assert.deepEqual(fp1.missingCardMarkers, []);
  assert.deepEqual(fp1.matchedAnchorPatterns, ['video.php', 'series.php']);
  assert.equal(fp1.anchorCount, 2);
  assert.equal(fp1.imgCount, 2);
  assert.equal(fp1.headingCount, 2);
  assert.equal(fp1.hasChallenge, false);
});

test('detectSourceDrift classifies healthy, changed, redirect, blocked, degraded, and offline states', () => {
  const expected = {
    cardMarkers: ['kz-card'],
    anchorPatterns: ['video.php'],
    minHealthyItems: 10,
    minPosterRatio: 0.7,
  };

  const healthyFp = computeHtmlFingerprint(
    `<html><head><title>OK</title></head><body><div class="wrap">${'<a class="kz-card" href="/video.php?v=1"><img src="a.jpg" alt="item" /></a>'.repeat(5)}</div></body></html>`,
    expected
  );

  const healthy = detectSourceDrift({
    source: 'krmze',
    label: 'مكتبة الدراما التركية',
    defaultHost: 'krmze.org',
    activeHost: 'krmze.org',
    expected,
    feedsTotal: 6,
    feedsOk: 6,
    feedsBlocked: 0,
    feedsRedirected: 0,
    itemCount: 24,
    itemsWithPoster: 22,
    usedFallbackParser: false,
    usedStaleCache: false,
    latencyMs: 320,
    fingerprint: healthyFp,
  });
  assert.equal(healthy.status, 'healthy');
  assert.equal(healthy.changes.length, 0);

  const redirectDrift = detectSourceDrift({
    source: 'lazora',
    label: 'مكتبة الترفيه',
    defaultHost: 'lazora1.beauty',
    activeHost: 'lazora1.beauty',
    expected,
    feedsTotal: 4,
    feedsOk: 0,
    feedsBlocked: 0,
    feedsRedirected: 4,
    detectedRedirectHost: 'lazora2.beauty',
    itemCount: 0,
    itemsWithPoster: 0,
    usedFallbackParser: false,
    usedStaleCache: true,
    latencyMs: 180,
  });
  assert.equal(redirectDrift.status, 'changed');
  assert.equal(redirectDrift.detectedRedirectHost, 'lazora2.beauty');
  assert.ok(redirectDrift.changes.some((c) => c.includes('lazora2.beauty')));

  const layoutDrift = detectSourceDrift({
    source: 'krmze',
    label: 'مكتبة الدراما التركية',
    defaultHost: 'krmze.org',
    activeHost: 'krmze.org',
    expected,
    feedsTotal: 4,
    feedsOk: 4,
    feedsBlocked: 0,
    feedsRedirected: 0,
    itemCount: 15,
    itemsWithPoster: 12,
    usedFallbackParser: true,
    usedStaleCache: false,
    latencyMs: 410,
    fingerprint: {
      ...healthyFp,
      matchedCardMarkers: [],
      missingCardMarkers: ['kz-card'],
      signatureHash: 'newhash12345',
    },
    previous: { itemCount: 40, signatureHash: 'oldhash12345' },
  });
  assert.equal(layoutDrift.status, 'changed');
  assert.ok(layoutDrift.changes.some((c) => c.includes('المحلّل الاحتياطي')));
  assert.ok(layoutDrift.changes.some((c) => c.includes('تراجع حاد')));

  const blocked = detectSourceDrift({
    source: 'krmzi',
    label: 'مكتبة الدراما',
    defaultHost: 'krmzi.org',
    activeHost: 'krmzi.org',
    expected,
    feedsTotal: 4,
    feedsOk: 0,
    feedsBlocked: 4,
    feedsRedirected: 0,
    itemCount: 0,
    itemsWithPoster: 0,
    usedFallbackParser: false,
    usedStaleCache: false,
    latencyMs: 500,
  });
  assert.equal(blocked.status, 'blocked');

  const degraded = detectSourceDrift({
    source: 'larozaa',
    label: 'مكتبة المسلسلات والأفلام',
    defaultHost: 'larozaa-tv.website',
    activeHost: 'larozaa-tv.website',
    expected,
    feedsTotal: 4,
    feedsOk: 4,
    feedsBlocked: 0,
    feedsRedirected: 0,
    itemCount: 12,
    itemsWithPoster: 4,
    usedFallbackParser: false,
    usedStaleCache: false,
    latencyMs: 300,
    fingerprint: healthyFp,
  });
  assert.equal(degraded.status, 'degraded');

  const offline = detectSourceDrift({
    source: 'krmzi',
    label: 'مكتبة الدراما',
    defaultHost: 'krmzi.org',
    activeHost: 'krmzi.org',
    expected,
    feedsTotal: 4,
    feedsOk: 0,
    feedsBlocked: 0,
    feedsRedirected: 0,
    itemCount: 0,
    itemsWithPoster: 0,
    usedFallbackParser: false,
    usedStaleCache: false,
    latencyMs: 8000,
  });
  assert.equal(offline.status, 'offline');

  const summary = buildSourceHealthSummary([healthy, redirectDrift, blocked, degraded, offline]);
  assert.equal(summary.totalSources, 5);
  assert.equal(summary.healthyCount, 1);
  assert.equal(summary.changedCount, 1);
  assert.equal(summary.blockedCount, 1);
  assert.equal(summary.degradedCount, 1);
  assert.equal(summary.offlineCount, 1);
  assert.equal(summary.hasAnyDrift, true);
});

test('source adapter registry exposes all 4 modular adapters and resolves mirrors safely', () => {
  const adapters = getAllSourceAdapters();
  assert.deepEqual(
    adapters.map((a) => a.id),
    ['krmze', 'krmzi', 'lazora', 'larozaa']
  );

  assert.equal(resolveActiveHostForSource('lazora', 'lazora2.beauty'), 'lazora2.beauty');
  assert.equal(resolveActiveHostForSource('lazora', '127.0.0.1'), 'lazora1.beauty');
  assert.equal(resolveAdapterByHostname('krmze.org')?.adapter.id, 'krmze');
  assert.equal(
    resolveAdapterByHostname('lazora2.beauty', { lazora: 'lazora2.beauty' })?.adapter.id,
    'lazora'
  );
  assert.equal(resolveAdapterByHostname('unknown.example'), null);
});
