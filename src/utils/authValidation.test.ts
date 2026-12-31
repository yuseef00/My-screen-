import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapFirebaseAuthErrorArabic,
  validateDisplayName,
  validateEmailAddress,
  validatePassword,
  validateSignInInput,
  validateSignUpInput,
} from './authValidation';

test('validateDisplayName trims whitespace and enforces length bounds', () => {
  assert.equal(validateDisplayName('   ').ok, false);
  assert.equal(validateDisplayName('أ').ok, false);
  const res = validateDisplayName('  أحمد   محمد  ');
  assert.equal(res.ok, true);
  if (res.ok) assert.equal(res.data, 'أحمد محمد');
});

test('validateEmailAddress normalizes and validates format', () => {
  assert.equal(validateEmailAddress('').ok, false);
  assert.equal(validateEmailAddress('not-an-email').ok, false);
  const res = validateEmailAddress('  Yousef@Example.COM ');
  assert.equal(res.ok, true);
  if (res.ok) assert.equal(res.data, 'yousef@example.com');
});

test('validatePassword enforces minimum 6 characters', () => {
  assert.equal(validatePassword('').ok, false);
  assert.equal(validatePassword('12345').ok, false);
  assert.equal(validatePassword('123456').ok, true);
});

test('validateSignUpInput validates all 3 required fields cleanly', () => {
  const missingName = validateSignUpInput({
    displayName: '',
    email: 'user@example.com',
    password: 'password123',
  });
  assert.equal(missingName.ok, false);

  const valid = validateSignUpInput({
    displayName: 'سارة علي',
    email: 'Sara@Example.com',
    password: 'secret99',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.deepEqual(valid.data, {
      displayName: 'سارة علي',
      email: 'sara@example.com',
      password: 'secret99',
    });
  }
});

test('validateSignInInput accepts valid credentials and rejects missing password', () => {
  assert.equal(validateSignInInput({ email: 'a@b.co', password: '' }).ok, false);
  assert.equal(validateSignInInput({ email: 'a@b.co', password: 'pass' }).ok, true);
});

test('mapFirebaseAuthErrorArabic translates common Firebase Auth error codes to Arabic', () => {
  assert.match(
    mapFirebaseAuthErrorArabic({ code: 'auth/email-already-in-use' }),
    /مسجل مسبقاً/
  );
  assert.match(
    mapFirebaseAuthErrorArabic({ code: 'auth/invalid-credential' }),
    /غير صحيحة/
  );
  assert.match(
    mapFirebaseAuthErrorArabic({ code: 'auth/operation-not-allowed' }),
    /Firebase Authentication/
  );
  assert.match(
    mapFirebaseAuthErrorArabic({ code: 'auth/weak-password' }),
    /٦ أحرف/
  );
});
