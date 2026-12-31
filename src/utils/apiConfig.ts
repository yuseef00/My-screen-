export const DEFAULT_PACKAGED_API_ORIGIN =
  'https://ais-pre-q25mq7ntw53nzwm7j4jsfs-268599048625.us-east1.run.app';

export interface RuntimeOriginEnv {
  protocol?: string;
  hostname?: string;
  isCapacitorNative?: boolean;
  configuredBaseUrl?: string;
  buildTarget?: string;
}

export function normalizeBaseOrigin(rawUrl: string | undefined | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
    return '';
  } catch {
    return '';
  }
}

export function detectRuntimeOriginEnv(): RuntimeOriginEnv {
  const configuredBaseUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined;
  const buildTarget =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_BUILD_TARGET as string | undefined)
      : undefined;

  if (typeof window === 'undefined') {
    return { configuredBaseUrl, buildTarget };
  }

  const cap = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  const isCapacitorNative =
    typeof cap?.isNativePlatform === 'function' ? Boolean(cap.isNativePlatform()) : false;

  return {
    protocol: window.location?.protocol,
    hostname: window.location?.hostname,
    isCapacitorNative,
    configuredBaseUrl,
    buildTarget,
  };
}

export function isPackagedAppRuntime(env: RuntimeOriginEnv = detectRuntimeOriginEnv()): boolean {
  if (env.protocol === 'file:') return true;
  if (env.isCapacitorNative) return true;
  if (env.buildTarget === 'android' || env.buildTarget === 'webos') return true;
  return false;
}

export function getEffectiveApiOrigin(env: RuntimeOriginEnv = detectRuntimeOriginEnv()): string {
  const explicitOrigin = normalizeBaseOrigin(env.configuredBaseUrl);
  if (explicitOrigin) return explicitOrigin;
  if (isPackagedAppRuntime(env)) return DEFAULT_PACKAGED_API_ORIGIN;
  return '';
}

export function resolveApiUrl(
  pathOrUrl: string,
  env: RuntimeOriginEnv = detectRuntimeOriginEnv()
): string {
  if (!pathOrUrl) return pathOrUrl;
  if (!pathOrUrl.startsWith('/api/')) return pathOrUrl;
  const origin = getEffectiveApiOrigin(env);
  return origin ? `${origin}${pathOrUrl}` : pathOrUrl;
}

export function resolveStaticAssetUrl(
  pathOrUrl: string | undefined,
  env: RuntimeOriginEnv = detectRuntimeOriginEnv()
): string | undefined {
  if (!pathOrUrl) return pathOrUrl;
  if (pathOrUrl.startsWith('/api/')) {
    return resolveApiUrl(pathOrUrl, env);
  }
  if (
    env.protocol === 'file:' ||
    env.buildTarget === 'webos' ||
    env.buildTarget === 'android'
  ) {
    if (pathOrUrl.startsWith('/') && !pathOrUrl.startsWith('//')) {
      return `.${pathOrUrl}`;
    }
  }
  return pathOrUrl;
}

export function shouldRegisterServiceWorker(
  env: RuntimeOriginEnv = detectRuntimeOriginEnv()
): boolean {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  if (isPackagedAppRuntime(env)) return false;
  return env.protocol === 'http:' || env.protocol === 'https:';
}
