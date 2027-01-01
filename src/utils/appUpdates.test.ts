import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareVersions,
  isBootstrappedAdminEmail,
  isNewerVersion,
  normalizeReleaseId,
  sanitizeReleaseUrl,
  shouldShowUpdateModal,
  splitReleaseNotes,
  validateReleaseInput,
  type AppReleaseRecord,
} from './appUpdates';

test('compareVersions and isNewerVersion compare semantic versions accurately', () => {
  assert.equal(compareVersions('v2.2.0', 'v2.1.0'), 1);
  assert.equal(compareVersions('2.1.0', 'v2.1.0'), 0);
  assert.equal(compareVersions('v2.0.9', 'v2.1.0'), -1);
  assert.equal(isNewerVersion('v2.10.0', 'v2.2.0'), true);
  assert.equal(isNewerVersion('v2.1.0', 'v2.1.0'), false);
});

test('sanitizeReleaseUrl rejects unsafe schemes and allows https/http', () => {
  assert.equal(sanitizeReleaseUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeReleaseUrl('data:text/html,<script>x</script>'), null);
  assert.equal(
    sanitizeReleaseUrl('https://shsti-tv.vercel.app/releases/shashti-v2.2.0.apk'),
    'https://shsti-tv.vercel.app/releases/shashti-v2.2.0.apk'
  );
});

test('validateReleaseInput normalizes version and generates safe Firestore ID', () => {
  const result = validateReleaseInput({
    version: '2.2.0',
    isMandatory: true,
    downloadUrl: 'https://shsti-tv.vercel.app/releases/shashti-v2.2.0.apk',
    notes: 'تحسين استقرار البث المباشر',
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.version, 'v2.2.0');
    assert.equal(result.data.id, 'v2-2-0');
    assert.equal(normalizeReleaseId('v2.2.0'), 'v2-2-0');
  }

  const bad = validateReleaseInput({
    version: 'invalid',
    isMandatory: false,
    downloadUrl: 'ftp://example.com/a.apk',
    notes: 'ok',
  });
  assert.equal(bad.ok, false);
});

test('splitReleaseNotes splits multi-line and Arabic comma-separated notes cleanly', () => {
  assert.deepEqual(splitReleaseNotes('- ميزة 1\n• ميزة 2'), ['ميزة 1', 'ميزة 2']);
  assert.deepEqual(
    splitReleaseNotes('تحسين البث المباشر، إضافة مشغّل جديد، تسريع التنقل'),
    ['تحسين البث المباشر', 'إضافة مشغّل جديد', 'تسريع التنقل']
  );
});

test('shouldShowUpdateModal respects mandatory flag and dismissed version', () => {
  const baseRelease: AppReleaseRecord = {
    id: 'v2-2-0',
    version: 'v2.2.0',
    isMandatory: false,
    downloadUrl: 'https://shsti-tv.vercel.app/releases/shashti.apk',
    notes: 'تحديث جديد',
    isActive: true,
    publishedBy: 'admin1',
    createdAtMs: 1,
    updatedAtMs: 1,
  };
  assert.equal(shouldShowUpdateModal(baseRelease, 'v2.1.0', null), true);
  assert.equal(shouldShowUpdateModal(baseRelease, 'v2.1.0', 'v2.2.0'), false);
  assert.equal(
    shouldShowUpdateModal({ ...baseRelease, isMandatory: true }, 'v2.1.0', 'v2.2.0'),
    true
  );
  assert.equal(shouldShowUpdateModal(baseRelease, 'v2.2.0', null), false);
});

test('isBootstrappedAdminEmail requires verified email match', () => {
  assert.equal(isBootstrappedAdminEmail('ywsfkrt300@gmail.com', true), true);
  assert.equal(isBootstrappedAdminEmail('ywsfkrt300@gmail.com', false), false);
  assert.equal(isBootstrappedAdminEmail('other@gmail.com', true), false);
});
