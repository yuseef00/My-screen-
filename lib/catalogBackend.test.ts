import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedCatalogUrl,
  isAllowedSourceId,
  isBlockedChallengeHtml,
  isPrivateIpAddress,
  isPublicHttpUrl,
  isValidStreamProbeResponse,
  issueLogoToken,
  issueStreamToken,
  verifySignedPayload,
} from './catalogBackend';

test('stateless signed stream and logo tokens round-trip and reject tampering', () => {
  const token = issueStreamToken('https://example.com/live/stream.m3u8', 'https://example.com/');
  const verified = verifySignedPayload<{ u: string; r?: string; e: number }>(token);
  assert.equal(verified?.u, 'https://example.com/live/stream.m3u8');
  assert.equal(verified?.r, 'https://example.com/');

  const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
  assert.equal(verifySignedPayload(tampered), null);

  const logoProxyUrl = issueLogoToken('https://upload.wikimedia.org/logo.png');
  assert.ok(logoProxyUrl.startsWith('/api/image-proxy?t='));
  const rawLogoToken = decodeURIComponent(logoProxyUrl.split('?t=')[1] || '');
  const logoVerified = verifySignedPayload<{ u: string; e: number }>(rawLogoToken);
  assert.equal(logoVerified?.u, 'https://upload.wikimedia.org/logo.png');
});

test('isPublicHttpUrl and isPrivateIpAddress block loopback, private, IPv6-mapped, CGNAT, and obfuscated URLs', () => {
  assert.equal(isPublicHttpUrl('http://localhost:3000/test'), null);
  assert.equal(isPublicHttpUrl('http://127.0.0.1/admin'), null);
  assert.equal(isPublicHttpUrl('http://0.0.0.0/secret'), null);
  assert.equal(isPublicHttpUrl('http://169.254.169.254/latest/meta-data'), null);
  assert.equal(isPublicHttpUrl('http://192.168.1.5/stream.m3u8'), null);
  assert.equal(isPublicHttpUrl('http://10.0.0.1/stream.m3u8'), null);
  assert.equal(isPublicHttpUrl('http://100.64.0.1/internal'), null);
  assert.equal(isPublicHttpUrl('http://[::ffff:127.0.0.1]/admin'), null);
  assert.equal(isPublicHttpUrl('http://2130706433/admin'), null);
  assert.equal(isPublicHttpUrl('http://0x7f000001/admin'), null);
  assert.equal(isPublicHttpUrl('https://user:pass@example.com/stream.m3u8'), null);
  assert.equal(isPrivateIpAddress('::ffff:7f00:1'), true);
  assert.equal(isPrivateIpAddress('fd00::1'), true);
  assert.equal(isPrivateIpAddress('fe80::1'), true);
  assert.equal(isPrivateIpAddress('8.8.8.8'), false);
  assert.ok(isPublicHttpUrl('https://iptv-org.github.io/api/channels.json'));
});

test('isAllowedSourceId and isAllowedCatalogUrl enforce strict allowlist', () => {
  assert.equal(isAllowedSourceId('krmze'), true);
  assert.equal(isAllowedSourceId('krmzi'), true);
  assert.equal(isAllowedSourceId('lazora'), true);
  assert.equal(isAllowedSourceId('larozaa'), true);
  assert.equal(isAllowedSourceId('evil'), false);
  assert.ok(isAllowedCatalogUrl('https://krmze.org/episodes.php'));
  assert.ok(isAllowedCatalogUrl('https://krmzi.org/series-list/'));
  assert.ok(isAllowedCatalogUrl('https://lazora1.beauty/watch.php?vid=ad6617bd9'));
  assert.equal(isAllowedCatalogUrl('https://evil.example.com/series'), null);
});

test('isBlockedChallengeHtml detects Cloudflare/bot-challenge pages while accepting real catalog HTML', () => {
  assert.equal(isBlockedChallengeHtml('<html><title>Just a moment...</title><div class="cf-browser-verification"></div></html>'), true);
  assert.equal(isBlockedChallengeHtml('<html><body>tiny</body></html>'), true);
  const realHtml = `<html><body>${'<div class="kz-card"><a href="/video.php?vid=1">مسلسل جديد</a></div>'.repeat(8)}</body></html>`;
  assert.equal(isBlockedChallengeHtml(realHtml), false);
});

test('isValidStreamProbeResponse rejects HTML error pages and validates real HLS/MP4 signatures', () => {
  assert.equal(isValidStreamProbeResponse('hls', 200, 'text/html; charset=utf-8', '<html>Deleted</html>'), false);
  assert.equal(isValidStreamProbeResponse('hls', 200, 'application/vnd.apple.mpegurl', '#EXTM3U\n#EXT-X-VERSION:3'), true);
  assert.equal(isValidStreamProbeResponse('hls', 200, 'application/octet-stream', '#EXTM3U\nsegment.ts'), true);
  assert.equal(isValidStreamProbeResponse('mp4', 206, 'video/mp4', '\x00\x00\x00\x18ftyp'), true);
  assert.equal(isValidStreamProbeResponse('mp4', 200, 'text/html', '<!doctype html><html>404</html>'), false);
});
