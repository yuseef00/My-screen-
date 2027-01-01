import { detectTvPlatform, isTvPlatform } from './tvPlatform';
import type { AppSettings, ThemeModeId } from '../types/media';

export interface ThemeModeConfig {
  id: ThemeModeId;
  label: string;
  subtitle: string;
  accentHex: string;
  accentOnHex: string;
  previewBg: string;
  previewCard: string;
  previewText: string;
}

export const THEME_MODES: Record<ThemeModeId, ThemeModeConfig> = {
  night: {
    id: 'night',
    label: 'الوضع الليلي',
    subtitle: 'واجهة داكنة زجاجية مريحة للمشاهدة المسائية',
    accentHex: '#4CD7F6',
    accentOnHex: '#00424F',
    previewBg: '#0E141A',
    previewCard: '#1A2027',
    previewText: '#DDE3EC',
  },
  day: {
    id: 'day',
    label: 'الوضع النهاري',
    subtitle: 'واجهة فاتحة واضحة للمشاهدة النهارية',
    accentHex: '#00687A',
    accentOnHex: '#FFFFFF',
    previewBg: '#F7F9FF',
    previewCard: '#E9EEF7',
    previewText: '#161C22',
  },
};

export const DEFAULT_SETTINGS: AppSettings = {
  userName: 'زائر شاشتي',
  themeMode: 'night',
  fontFamily: 'cairo',
  parentalControl: true,
  tvMode: 'auto',
  dataSourceMode: 'live',
  activeSources: {
    krmze: true,
    krmzi: true,
    lazora: true,
    larozaa: true,
  },
};

export function resolveTvModeActive(tvMode: AppSettings['tvMode'], userAgent: string): boolean {
  if (tvMode === 'on') return true;
  if (tvMode === 'off') return false;
  return isTvPlatform(detectTvPlatform(userAgent));
}

export function applyThemeVariables(settings: AppSettings): void {
  const mode: ThemeModeId = settings.themeMode === 'day' ? 'day' : 'night';
  const root = document.documentElement;
  root.classList.toggle('dark', mode === 'night');
  root.style.colorScheme = mode === 'night' ? 'dark' : 'light';
  root.style.setProperty(
    '--font-active',
    settings.fontFamily === 'tajawal'
      ? '"Tajawal", "Cairo", sans-serif'
      : '"Cairo", "Tajawal", sans-serif'
  );
  root.style.setProperty(
    '--font-display',
    settings.fontFamily === 'tajawal'
      ? '"Tajawal", "Cairo", sans-serif'
      : '"Cairo", "Tajawal", sans-serif'
  );

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const detectedPlatform = detectTvPlatform(ua);
  const tvActive = resolveTvModeActive(settings.tvMode, ua);
  root.dataset.tvPlatform = detectedPlatform;
  root.dataset.tvMode = tvActive ? 'true' : 'false';

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', mode === 'night' ? '#0E141A' : '#F7F9FF');
  }
}
