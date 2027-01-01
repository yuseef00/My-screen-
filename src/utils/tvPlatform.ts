export type TvPlatformId = 'android-tv' | 'webos' | 'smart-tv' | 'browser';

export type RemoteAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'select'
  | 'back'
  | 'play_pause'
  | 'play'
  | 'pause'
  | 'stop'
  | 'rewind'
  | 'fast_forward'
  | 'channel_up'
  | 'channel_down';

export interface RemoteKeyEventLike {
  key?: string;
  code?: string;
  keyCode?: number;
  which?: number;
}

export function detectTvPlatform(userAgent: string): TvPlatformId {
  const ua = (userAgent || '').toLowerCase();
  if (!ua) return 'browser';

  if (
    ua.includes('web0s') ||
    ua.includes('webos') ||
    ua.includes('netcast') ||
    (ua.includes('lg browser') && (ua.includes('tv') || ua.includes('smarttv')))
  ) {
    return 'webos';
  }

  if (
    ua.includes('android tv') ||
    ua.includes('googletv') ||
    ua.includes('bravia') ||
    ua.includes('aftb') ||
    ua.includes('aftm') ||
    ua.includes('afts') ||
    ua.includes('aftt') ||
    ua.includes('aftk') ||
    ua.includes('shield') ||
    ua.includes('mibox') ||
    ua.includes('chromecast') ||
    ua.includes('leanback') ||
    (ua.includes('android') && (ua.includes('smarttv') || ua.includes('smart-tv') || ua.includes(' tv')))
  ) {
    return 'android-tv';
  }

  if (
    ua.includes('tizen') ||
    ua.includes('smart-tv') ||
    ua.includes('smarttv') ||
    ua.includes('hbbtv') ||
    ua.includes('hisense') ||
    ua.includes('vidaa') ||
    ua.includes('viera')
  ) {
    return 'smart-tv';
  }

  return 'browser';
}

export function isTvPlatform(platform: TvPlatformId): boolean {
  return platform !== 'browser';
}

export function getPlatformLabelArabic(platform: TvPlatformId): string {
  switch (platform) {
    case 'android-tv':
      return 'أندرويد تي في (Android TV)';
    case 'webos':
      return 'شاشات إل جي (LG webOS)';
    case 'smart-tv':
      return 'شاشة ذكية (Smart TV)';
    default:
      return 'متصفح الويب / الجهاز الحالي';
  }
}

export function normalizeRemoteAction(
  eventLike: RemoteKeyEventLike,
  isTypingText = false
): RemoteAction | null {
  const key = eventLike.key || '';
  const code = eventLike.code || '';
  const keyCode = eventLike.keyCode || eventLike.which || 0;

  // Back keys across Browser (Escape), Android TV (keyCode 4 / BrowserBack / GoBack),
  // LG webOS (keyCode 461), and Smart TVs (10009 / Back)
  if (
    key === 'Escape' ||
    key === 'BrowserBack' ||
    key === 'GoBack' ||
    key === 'XF86Back' ||
    key === 'Back' ||
    code === 'BrowserBack' ||
    keyCode === 461 ||
    keyCode === 4 ||
    keyCode === 10009
  ) {
    return 'back';
  }

  if ((key === 'Backspace' || code === 'Backspace' || keyCode === 8) && !isTypingText) {
    return 'back';
  }

  // Standard 4-way D-Pad arrows
  if (key === 'ArrowUp' || key === 'Up' || keyCode === 38) return 'up';
  if (key === 'ArrowDown' || key === 'Down' || keyCode === 40) return 'down';
  if (key === 'ArrowLeft' || key === 'Left' || keyCode === 37) return 'left';
  if (key === 'ArrowRight' || key === 'Right' || keyCode === 39) return 'right';

  // Media keys (checked cleanly so LG webOS Pause keyCode 19 never collides)
  if (key === 'MediaPlayPause' || keyCode === 10252 || keyCode === 179) {
    return 'play_pause';
  }
  if (key === 'MediaPlay' || keyCode === 415) {
    return 'play';
  }
  if (key === 'MediaPause' || key === 'Pause' || code === 'Pause' || keyCode === 19) {
    return 'pause';
  }
  if (key === 'MediaStop' || keyCode === 413 || keyCode === 178) {
    return 'stop';
  }
  if (key === 'MediaRewind' || key === 'MediaTrackPrevious' || keyCode === 412) {
    return 'rewind';
  }
  if (key === 'MediaFastForward' || key === 'MediaTrackNext' || keyCode === 417) {
    return 'fast_forward';
  }

  // TV Channel Up / Down (LG webOS 427/428 + Android ChannelUp/ChannelDown + PageUp/PageDown outside text inputs)
  if (key === 'ChannelUp' || keyCode === 427 || (!isTypingText && key === 'PageUp')) {
    return 'channel_up';
  }
  if (key === 'ChannelDown' || keyCode === 428 || (!isTypingText && key === 'PageDown')) {
    return 'channel_down';
  }

  // Center / OK / Select (Web Enter, Space outside text inputs, Android TV KEYCODE_DPAD_CENTER=23 / KEYCODE_ENTER=66)
  if (
    key === 'Enter' ||
    key === 'NumpadEnter' ||
    key === 'Select' ||
    key === 'Accept' ||
    key === 'OK' ||
    key === 'Ok' ||
    key === 'DPadCenter' ||
    (!isTypingText && (key === ' ' || code === 'Space')) ||
    keyCode === 13 ||
    keyCode === 23 ||
    keyCode === 66
  ) {
    return 'select';
  }

  return null;
}

export function getWrappedChannelIndex(
  currentIndex: number,
  totalCount: number,
  direction: 'next' | 'prev'
): number {
  if (totalCount <= 0) return -1;
  const safeCurrent = currentIndex >= 0 && currentIndex < totalCount ? currentIndex : 0;
  return direction === 'next'
    ? (safeCurrent + 1) % totalCount
    : (safeCurrent - 1 + totalCount) % totalCount;
}
