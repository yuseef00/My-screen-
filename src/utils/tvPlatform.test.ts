import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectTvPlatform,
  getPlatformLabelArabic,
  getWrappedChannelIndex,
  isTvPlatform,
  normalizeRemoteAction,
} from './tvPlatform';

test('detectTvPlatform recognizes LG webOS, Android TV, Smart TVs, and regular browsers', () => {
  assert.equal(
    detectTvPlatform(
      'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.5359.211 Safari/537.36 WebAppManager'
    ),
    'webos'
  );
  assert.equal(
    detectTvPlatform(
      'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K UR3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36'
    ),
    'android-tv'
  );
  assert.equal(
    detectTvPlatform(
      'Mozilla/5.0 (Linux; Android 11; AFTMM Build/NS6296) AppleWebKit/537.36 Chrome/110.0.0.0 Mobile Safari/537.36'
    ),
    'android-tv'
  );
  assert.equal(
    detectTvPlatform(
      'Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 Chrome/94.0.4606.31 TV Safari/537.36'
    ),
    'smart-tv'
  );
  assert.equal(
    detectTvPlatform(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36'
    ),
    'browser'
  );

  assert.equal(isTvPlatform('webos'), true);
  assert.equal(isTvPlatform('android-tv'), true);
  assert.equal(isTvPlatform('browser'), false);
  assert.ok(getPlatformLabelArabic('webos').includes('webOS'));
});

test('normalizeRemoteAction handles LG webOS back (461), Android TV back (4/GoBack), and text-input Backspace guard', () => {
  assert.equal(normalizeRemoteAction({ key: 'Unidentified', keyCode: 461 }), 'back');
  assert.equal(normalizeRemoteAction({ key: 'GoBack', keyCode: 4 }), 'back');
  assert.equal(normalizeRemoteAction({ key: 'BrowserBack' }), 'back');
  assert.equal(normalizeRemoteAction({ key: 'Escape' }), 'back');
  assert.equal(normalizeRemoteAction({ key: 'Backspace' }, false), 'back');
  assert.equal(normalizeRemoteAction({ key: 'Backspace' }, true), null);
});

test('normalizeRemoteAction handles D-Pad center, arrows, and webOS/Android media & channel keys', () => {
  assert.equal(normalizeRemoteAction({ key: 'ArrowLeft', keyCode: 37 }), 'left');
  assert.equal(normalizeRemoteAction({ key: 'ArrowUp', keyCode: 38 }), 'up');
  assert.equal(normalizeRemoteAction({ key: 'ArrowRight', keyCode: 39 }), 'right');
  assert.equal(normalizeRemoteAction({ key: 'ArrowDown', keyCode: 40 }), 'down');
  assert.equal(normalizeRemoteAction({ key: 'Unidentified', keyCode: 23 }), 'select');
  assert.equal(normalizeRemoteAction({ key: 'Enter', keyCode: 13 }), 'select');

  assert.equal(normalizeRemoteAction({ key: 'Unidentified', keyCode: 10252 }), 'play_pause');
  assert.equal(normalizeRemoteAction({ key: 'MediaPlay', keyCode: 415 }), 'play');
  assert.equal(normalizeRemoteAction({ key: 'Unidentified', keyCode: 19 }), 'pause');
  assert.equal(normalizeRemoteAction({ key: 'MediaStop', keyCode: 413 }), 'stop');
  assert.equal(normalizeRemoteAction({ key: 'MediaRewind', keyCode: 412 }), 'rewind');
  assert.equal(normalizeRemoteAction({ key: 'MediaFastForward', keyCode: 417 }), 'fast_forward');
  assert.equal(normalizeRemoteAction({ key: 'ChannelUp', keyCode: 427 }), 'channel_up');
  assert.equal(normalizeRemoteAction({ key: 'ChannelDown', keyCode: 428 }), 'channel_down');
});

test('getWrappedChannelIndex wraps cleanly across live channel boundaries', () => {
  assert.equal(getWrappedChannelIndex(0, 5, 'next'), 1);
  assert.equal(getWrappedChannelIndex(4, 5, 'next'), 0);
  assert.equal(getWrappedChannelIndex(0, 5, 'prev'), 4);
  assert.equal(getWrappedChannelIndex(-1, 0, 'next'), -1);
});
