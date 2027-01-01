import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedCatalogUrl,
  isAllowedSourceId,
  isPublicHttpUrl,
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

test('isPublicHttpUrl blocks localhost and private network addresses', () => {
  assert.equal(isPublicHttpUrl('http://localhost:3000/test'), null);
  assert.equal(isPublicHttpUrl('http://127.0.0.1/admin'), null);
  assert.equal(isPublicHttpUrl('http://169.254.169.254/latest/meta-data'), null);
  assert.equal(isPublicHttpUrl('http://192.168.1.5/stream.m3u8'), null);
  assert.equal(isPublicHttpUrl('http://10.0.0.1/stream.m3u8'), null);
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
