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
    subtitle: 'واجهة داكنة مريحة للمشاهدة المسائية',
    accentHex: '#38bdf8',
    accentOnHex: '#042638',
    previewBg: '#090d11',
    previewCard: '#141b23',
    previewText: '#f1f5f9',
  },
  day: {
    id: 'day',
    label: 'الوضع النهاري',
    subtitle: 'واجهة فاتحة واضحة للمشاهدة النهارية',
    accentHex: '#0284c7',
    accentOnHex: '#ffffff',
    previewBg: '#f4f6f9',
    previewCard: '#ffffff',
    previewText: '#0f172a',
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
    krmzi: true,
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

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const detectedPlatform = detectTvPlatform(ua);
  const tvActive = resolveTvModeActive(settings.tvMode, ua);
  root.dataset.tvPlatform = detectedPlatform;
  root.dataset.tvMode = tvActive ? 'true' : 'false';

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', mode === 'night' ? '#090d11' : '#f3f6fa');
  }
}
