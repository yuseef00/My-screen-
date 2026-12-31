import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ChevronLeft,
  ChevronRight,
  Gauge,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { PosterArtwork } from './PosterArtwork';
import { resolveLiveChannelServers, resolvePlayerServers } from '../services/catalogService';
import { computeNextFocusIndex, type ArrowDirection } from '../utils/catalogLogic';
import {
  clampNumber,
  formatDurationArabic,
  sanitizeMediaUrl,
  shouldResumeFromTime,
  toArabicDigits,
} from '../utils/catalogLogic';
import { resolveApiUrl } from '../utils/apiConfig';
import { normalizeRemoteAction } from '../utils/tvPlatform';
import type {
  Episode,
  PlaybackServer,
  PlayerTarget,
} from '../types/media';

interface VideoPlayerModalProps {
  target: PlayerTarget;
  onProgressUpdate: (currentTimeSec: number, durationSec: number, immediate?: boolean) => void;
  onSwitchEpisode?: (episode: Episode) => void;
  onSwitchLiveChannel?: (direction: 'next' | 'prev') => void;
  onClose: () => void;
}

const SPEED_OPTIONS = [0.5, 1, 1.25, 1.5, 2];

function isSafePlayerUrl(raw: string): string | null {
  if (raw.startsWith('/api/hls-proxy?t=')) return resolveApiUrl(raw);
  const safe = sanitizeMediaUrl(raw);
  if (safe && (safe.startsWith('https://') || safe.startsWith('http://'))) {
    return safe;
  }
  return null;
}

export function VideoPlayerModal({
  target,
  onProgressUpdate,
  onSwitchEpisode,
  onSwitchLiveChannel,
  onClose,
}: VideoPlayerModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const didSeekInitialRef = useRef<string | null>(null);
  const latestProgressRef = useRef<{ time: number; duration: number }>({
    time: target.initialTimeSec ?? 0,
    duration: Math.max(60, target.episode.durationSec || 2520),
  });

  const fallbackDuration = Math.max(60, target.episode.durationSec || 2520);
  const liveChannelId = target.item.liveChannelId;
  const streamTargetUrl = target.episode.externalUrl || target.item.externalUrl;

  const [isPlaying, setIsPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(() =>
    clampNumber(target.initialTimeSec ?? 0, 0, fallbackDuration - 1)
  );
  const [realDuration, setRealDuration] = useState<number>(fallbackDuration);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(90);
  const [speed, setSpeed] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPip, setIsPip] = useState(false);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [videoBuffering, setVideoBuffering] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [resumeBannerSec, setResumeBannerSec] = useState<number | null>(null);

  const [loadingServers, setLoadingServers] = useState(Boolean(liveChannelId || streamTargetUrl));
  const [servers, setServers] = useState<PlaybackServer[]>([]);
  const [activeServerIdx, setActiveServerIdx] = useState<number>(0);
  const [serverError, setServerError] = useState<string | null>(null);

  const pipSupported =
    typeof document !== 'undefined' &&
    Boolean((document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled);

  const seasonEpisodes = useMemo(() => {
    const season = target.item.seasons.find((s) => s.number === target.seasonNumber);
    return (season?.episodes ?? []).slice().sort((a, b) => a.number - b.number);
  }, [target.item.seasons, target.seasonNumber]);

  const currentEpIndex = seasonEpisodes.findIndex((e) => e.id === target.episode.id);
  const prevEpisode = currentEpIndex > 0 ? seasonEpisodes[currentEpIndex - 1] : null;
  const nextEpisode =
    currentEpIndex >= 0 && currentEpIndex < seasonEpisodes.length - 1
      ? seasonEpisodes[currentEpIndex + 1]
      : null;

  const hideTimerRef = useRef<number | null>(null);
  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (isPlaying && !speedMenuOpen) {
        setControlsVisible(false);
      }
    }, 4500);
  }, [isPlaying, speedMenuOpen]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  // Auto-focus primary player control when player opens so TV D-pad works right away
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const root = containerRef.current;
      if (!root) return;
      const playBtn = root.querySelector<HTMLElement>('[data-player-primary="true"]');
      const closeBtn = root.querySelector<HTMLElement>('[aria-label="إغلاق المشغل"]');
      (playBtn || closeBtn)?.focus();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [target.episode.id, loadingServers]);

  // Resolve playback streams for the active episode or live channel
  useEffect(() => {
    didSeekInitialRef.current = null;
    setResumeBannerSec(null);
    setCurrentTime(clampNumber(target.initialTimeSec ?? 0, 0, fallbackDuration - 1));
    setRealDuration(fallbackDuration);
    setActiveServerIdx(0);

    if (!liveChannelId && !streamTargetUrl) {
      setLoadingServers(false);
      setServers([]);
      setServerError(null);
      return;
    }

    let cancelled = false;
    setLoadingServers(true);
    setServers([]);
    setServerError(null);

    const resolverPromise = liveChannelId
      ? resolveLiveChannelServers(liveChannelId)
      : resolvePlayerServers(streamTargetUrl!);

    void resolverPromise.then((res) => {
      if (cancelled) return;
      setLoadingServers(false);
      if (res.ok && res.servers.length > 0) {
        setServers(res.servers);
        setActiveServerIdx(0);
      } else {
        setServerError(
          liveChannelId
            ? 'البث المباشر لهذه القناة غير متاح مؤقتاً، جرّب قناة أخرى.'
            : 'الفيديو غير متاح حالياً.'
        );
      }
    });

    return () => {
      cancelled = true;
    };
  }, [liveChannelId, streamTargetUrl, target.episode.id, target.initialTimeSec, fallbackDuration]);

  const activeServer = useMemo(() => {
    const chosen = servers[activeServerIdx] || servers[0];
    if (!chosen) return null;
    const safeUrl = isSafePlayerUrl(chosen.embedUrl);
    if (!safeUrl) return null;
    return { ...chosen, embedUrl: safeUrl };
  }, [servers, activeServerIdx]);

  const isNativeVideo = activeServer?.type === 'hls' || activeServer?.type === 'mp4';
  const isIframeFallback = activeServer?.type === 'iframe';

  // Attach HLS.js (automatic quality) or direct MP4 source to <video>
  useEffect(() => {
    if (!isNativeVideo || !activeServer || !videoRef.current) return;
    const video = videoRef.current;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setVideoBuffering(true);

    const tryNextServer = () => {
      if (activeServerIdx + 1 < servers.length) {
        setActiveServerIdx((idx) => idx + 1);
      } else {
        setVideoBuffering(false);
        setServerError('تعذّر تشغيل الفيديو على هذا السيرفر، جرّب سيرفراً آخر.');
      }
    };

    if (activeServer.type === 'hls') {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: Boolean(target.item.isLive),
          maxBufferLength: target.item.isLive ? 18 : 30,
          startLevel: -1,
        });
        hlsRef.current = hls;
        hls.loadSource(activeServer.embedUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setVideoBuffering(false);
          if (
            didSeekInitialRef.current !== target.episode.id &&
            shouldResumeFromTime(
              target.initialTimeSec ?? 0,
              Number.isFinite(video.duration) && video.duration > 0 ? video.duration : fallbackDuration
            )
          ) {
            const resumeAt = target.initialTimeSec ?? 0;
            didSeekInitialRef.current = target.episode.id;
            video.currentTime = resumeAt;
            setCurrentTime(resumeAt);
            setResumeBannerSec(resumeAt);
          }
          void video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) {
            hls.destroy();
            hlsRef.current = null;
            tryNextServer();
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = activeServer.embedUrl;
        void video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      } else {
        tryNextServer();
      }
    } else {
      video.src = activeServer.embedUrl;
      void video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeServer?.embedUrl, activeServer?.type, isNativeVideo]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !isNativeVideo) return;
    v.muted = muted;
    v.volume = clampNumber(volume / 100, 0, 1);
    v.playbackRate = speed;
  }, [muted, volume, speed, isNativeVideo]);

  // Fallback timer for non-stream preview items (no auto-advance on completion)
  useEffect(() => {
    if (isNativeVideo || isIframeFallback || loadingServers || !isPlaying) return;
    const timer = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = prev + 0.5 * speed;
        if (next >= realDuration) {
          setIsPlaying(false);
          return realDuration;
        }
        return next;
      });
    }, 500);
    return () => window.clearInterval(timer);
  }, [isNativeVideo, isIframeFallback, loadingServers, isPlaying, speed, realDuration]);

  useEffect(() => {
    latestProgressRef.current = { time: currentTime, duration: realDuration };
  }, [currentTime, realDuration]);

  useEffect(() => {
    if (isIframeFallback) return;
    const saveTimer = window.setInterval(() => {
      onProgressUpdate(latestProgressRef.current.time, latestProgressRef.current.duration, false);
    }, 5000);
    return () => {
      window.clearInterval(saveTimer);
      onProgressUpdate(latestProgressRef.current.time, latestProgressRef.current.duration, true);
    };
  }, [isIframeFallback, onProgressUpdate]);

  useEffect(() => {
    if (resumeBannerSec === null) return;
    const t = window.setTimeout(() => setResumeBannerSec(null), 7000);
    return () => window.clearTimeout(t);
  }, [resumeBannerSec]);

  const seekBy = useCallback(
    (deltaSec: number) => {
      if (target.item.isLive) return;
      const v = videoRef.current;
      if (isNativeVideo && v && Number.isFinite(v.duration) && v.duration > 0) {
        const next = clampNumber(v.currentTime + deltaSec, 0, v.duration);
        v.currentTime = next;
        setCurrentTime(next);
      } else {
        setCurrentTime((t) => clampNumber(t + deltaSec, 0, realDuration));
      }
      wakeControls();
    },
    [isNativeVideo, realDuration, target.item.isLive, wakeControls]
  );

  const togglePlayPause = useCallback(() => {
    const v = videoRef.current;
    if (isNativeVideo && v) {
      if (v.paused) {
        void v.play().then(() => setIsPlaying(true)).catch(() => {});
      } else {
        v.pause();
        setIsPlaying(false);
      }
    } else {
      setIsPlaying((p) => !p);
    }
    wakeControls();
  }, [isNativeVideo, wakeControls]);

  const closePlayerCleanly = useCallback(() => {
    if (!isIframeFallback) {
      onProgressUpdate(latestProgressRef.current.time, latestProgressRef.current.duration, true);
    }
    onClose();
  }, [isIframeFallback, onClose, onProgressUpdate]);

  // Unified Android TV & LG webOS Remote Navigation inside VideoPlayerModal
  useEffect(() => {
    const directionMap: Record<string, ArrowDirection> = {
      up: 'ArrowUp',
      down: 'ArrowDown',
      left: 'ArrowLeft',
      right: 'ArrowRight',
    };

    const onKey = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const isRange =
        targetEl?.tagName?.toLowerCase() === 'input' &&
        targetEl.getAttribute('type') === 'range';

      const action = normalizeRemoteAction(e, false);

      if (action) {
        document.documentElement.dataset.inputMode = 'remote';
        wakeControls();
      }

      if (action === 'back') {
        e.preventDefault();
        if (speedMenuOpen) {
          setSpeedMenuOpen(false);
          return;
        }
        closePlayerCleanly();
        return;
      }

      if (!isIframeFallback && (action === 'play_pause' || e.key === ' ')) {
        // Space on a focused button toggles click naturally unless we intercept non-button targets
        if (action === 'play_pause' || !targetEl || targetEl === document.body || targetEl.tagName.toLowerCase() === 'video') {
          e.preventDefault();
          togglePlayPause();
          return;
        }
      }

      if (!isIframeFallback && action === 'play') {
        e.preventDefault();
        const v = videoRef.current;
        if (isNativeVideo && v && v.paused) {
          void v.play().then(() => setIsPlaying(true)).catch(() => {});
        } else {
          setIsPlaying(true);
        }
        return;
      }

      if (!isIframeFallback && (action === 'pause' || action === 'stop')) {
        e.preventDefault();
        const v = videoRef.current;
        if (isNativeVideo && v && !v.paused) {
          v.pause();
        }
        setIsPlaying(false);
        return;
      }

      if (!isIframeFallback && action === 'rewind') {
        e.preventDefault();
        seekBy(-10);
        return;
      }

      if (!isIframeFallback && action === 'fast_forward') {
        e.preventDefault();
        seekBy(10);
        return;
      }

      if (target.item.isLive && onSwitchLiveChannel) {
        if (action === 'channel_up') {
          e.preventDefault();
          onSwitchLiveChannel('next');
          return;
        }
        if (action === 'channel_down') {
          e.preventDefault();
          onSwitchLiveChannel('prev');
          return;
        }
      }

      if (action === 'select') {
        if (
          e.key !== 'Enter' &&
          e.key !== 'NumpadEnter' &&
          targetEl &&
          targetEl !== document.body &&
          typeof targetEl.click === 'function'
        ) {
          e.preventDefault();
          targetEl.click();
        }
        return;
      }

      if (action && action in directionMap) {
        const dir = directionMap[action];
        if (isRange && (dir === 'ArrowLeft' || dir === 'ArrowRight')) {
          return;
        }

        const root = containerRef.current;
        if (!root) return;

        const nodes = Array.from(
          root.querySelectorAll<HTMLElement>('button:not([disabled]), input[type="range"]:not([disabled])')
        ).filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && el.offsetParent !== null;
        });

        const active = document.activeElement as HTMLElement | null;
        const currentIndex = active ? nodes.indexOf(active) : -1;

        if (currentIndex === -1) {
          if (!isIframeFallback && (dir === 'ArrowLeft' || dir === 'ArrowRight') && !target.item.isLive) {
            e.preventDefault();
            seekBy(dir === 'ArrowRight' ? 10 : -10);
            return;
          }
          if (nodes.length > 0) {
            e.preventDefault();
            nodes[0].focus();
          }
          return;
        }

        const rects = nodes.map((el) => el.getBoundingClientRect());
        const nextIndex = computeNextFocusIndex(currentIndex, rects, dir);
        if (nextIndex >= 0 && nextIndex !== currentIndex) {
          e.preventDefault();
          nodes[nextIndex].focus();
        }
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    closePlayerCleanly,
    isIframeFallback,
    isNativeVideo,
    onSwitchLiveChannel,
    seekBy,
    speedMenuOpen,
    target.item.isLive,
    togglePlayPause,
    wakeControls,
  ]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onEnterPip = () => setIsPip(true);
    const onLeavePip = () => setIsPip(false);
    v.addEventListener('enterpictureinpicture', onEnterPip);
    v.addEventListener('leavepictureinpicture', onLeavePip);
    return () => {
      v.removeEventListener('enterpictureinpicture', onEnterPip);
      v.removeEventListener('leavepictureinpicture', onLeavePip);
    };
  }, [isNativeVideo, activeServer?.embedUrl]);

  const togglePictureInPicture = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      const doc = document as Document & {
        pictureInPictureElement?: Element | null;
        exitPictureInPicture?: () => Promise<void>;
      };
      if (doc.pictureInPictureElement) {
        await doc.exitPictureInPicture?.();
      } else {
        await (v as HTMLVideoElement & { requestPictureInPicture?: () => Promise<void> }).requestPictureInPicture?.();
      }
    } catch {
      // Ignore if browser rejects PiP request
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      setIsFullscreen((f) => !f);
    }
  };

  return (
    <div
      ref={containerRef}
      data-player-dialog="true"
      role="dialog"
      aria-modal="true"
      aria-label={`مشغل الفيديو: ${target.item.title}`}
      onMouseMove={wakeControls}
      className="fixed inset-0 z-50 bg-black flex flex-col justify-between overflow-hidden select-none tv-safe-frame"
    >
      {/* Main Media Surface */}
      {isNativeVideo && activeServer ? (
        <video
          ref={videoRef}
          playsInline
          autoPlay
          onClick={togglePlayPause}
          onPlay={() => setIsPlaying(true)}
          onPause={() => {
            setIsPlaying(false);
            onProgressUpdate(latestProgressRef.current.time, latestProgressRef.current.duration, true);
          }}
          onWaiting={() => setVideoBuffering(true)}
          onCanPlay={() => setVideoBuffering(false)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => {
            setIsPlaying(false);
            onProgressUpdate(realDuration, realDuration, true);
          }}
          onLoadedMetadata={(e) => {
            const dur =
              Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0
                ? e.currentTarget.duration
                : fallbackDuration;
            setRealDuration(dur);
            if (
              didSeekInitialRef.current !== target.episode.id &&
              shouldResumeFromTime(target.initialTimeSec ?? 0, dur)
            ) {
              const resumeAt = target.initialTimeSec ?? 0;
              didSeekInitialRef.current = target.episode.id;
              e.currentTarget.currentTime = resumeAt;
              setCurrentTime(resumeAt);
              setResumeBannerSec(resumeAt);
            }
          }}
          onError={() => {
            if (activeServerIdx + 1 < servers.length) {
              setActiveServerIdx((idx) => idx + 1);
            }
          }}
          className="absolute inset-0 w-full h-full object-contain bg-black cursor-pointer"
        />
      ) : isIframeFallback && activeServer ? (
        <div className="absolute inset-0 pt-16 bg-black">
          <iframe
            key={activeServer.embedUrl}
            src={activeServer.embedUrl}
            title={target.item.title}
            className="w-full h-full border-0 bg-black"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            referrerPolicy="no-referrer"
          />
        </div>
      ) : (
        <div className="absolute inset-0 overflow-hidden">
          <PosterArtwork
            src={target.episode.thumbnail || target.item.backdropUrl || target.item.posterUrl}
            alt={target.item.title}
            theme={target.item.posterTheme}
            className="w-full h-full opacity-70"
            imgClassName={isPlaying && !loadingServers ? 'player-ken-burns' : ''}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#05080a] via-transparent to-[#05080a]/85" />
        </div>
      )}

      {/* Top Bar: Title + Manual Servers + Close */}
      <div
        className={`relative z-20 px-4 lg:px-7 py-4 bg-gradient-to-b from-black/90 via-black/65 to-transparent flex flex-wrap items-center justify-between gap-3 transition-opacity duration-300 ${
          controlsVisible || isIframeFallback || loadingServers || !isPlaying
            ? 'opacity-100'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex flex-col min-w-0">
          {target.item.isLive && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-400">
              <span className="w-2 h-2 rounded-full bg-rose-500" aria-hidden="true" />
              <span>بث مباشر</span>
            </div>
          )}
          <h2 className="text-base lg:text-xl font-bold text-white truncate">
            {target.item.title}
            {target.item.category === 'series' &&
              ` — الحلقة ${toArabicDigits(target.episode.number)}`}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {servers.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto max-w-[55vw]">
              {servers.slice(0, 5).map((srv, idx) => (
                <button
                  key={srv.id}
                  type="button"
                  onClick={() => setActiveServerIdx(idx)}
                  className={`tv-focus px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border transition-colors ${
                    idx === activeServerIdx
                      ? 'accent-bg border-transparent'
                      : 'bg-[#171c20]/90 border-white/15 text-[#d2dde6] hover:border-white/40'
                  }`}
                >
                  {srv.label.replace(/خادم/g, 'سيرفر')}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={closePlayerCleanly}
            aria-label="إغلاق المشغل"
            className="tv-focus w-11 h-11 rounded-full aspect-square bg-[#171c20]/90 border border-white/25 text-white flex items-center justify-center hover:border-white cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>
      </div>

      {/* Center Status / Circular Play Button / Resume Notice */}
      {!isIframeFallback && (
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 gap-4 pointer-events-none">
          {(loadingServers || videoBuffering) && (
            <div className="flex flex-col items-center gap-3 px-6 py-4 rounded-2xl bg-black/80 border border-white/15">
              <Loader2 className="w-11 h-11 accent-text animate-spin" />
              <p className="text-sm lg:text-base font-bold text-white">
                {loadingServers ? 'جارٍ تشغيل الفيديو...' : 'جارٍ التحميل...'}
              </p>
            </div>
          )}

          {!loadingServers && !videoBuffering && !isPlaying && (
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label="تشغيل الفيديو"
              className="pointer-events-auto tv-focus w-24 h-24 rounded-full aspect-square shrink-0 accent-bg flex items-center justify-center shadow-2xl hover:scale-105 transition-transform cursor-pointer"
            >
              <Play className="w-11 h-11 fill-current" />
            </button>
          )}

          {serverError && !loadingServers && (
            <div className="pointer-events-auto px-5 py-3 rounded-full bg-black/85 border border-white/20 text-sm font-semibold text-white">
              {serverError}
            </div>
          )}

          {resumeBannerSec !== null && !loadingServers && (
            <div className="pointer-events-auto flex items-center gap-3 px-4 py-2 rounded-full bg-[#0f1418] border border-white/20 text-xs lg:text-sm font-semibold text-white shadow-xl">
              <span className="tabular-nums">
                متابعة من {formatDurationArabic(resumeBannerSec)}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (videoRef.current) videoRef.current.currentTime = 0;
                  setCurrentTime(0);
                  setResumeBannerSec(null);
                  onProgressUpdate(0, realDuration);
                }}
                className="tv-focus px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer"
              >
                من البداية
              </button>
            </div>
          )}
        </div>
      )}

      {/* Clean Bottom Controls Bar (TV Remote & Mouse friendly) */}
      {!isIframeFallback && !loadingServers && (
        <div
          className={`relative z-20 px-5 lg:px-8 pb-6 pt-10 bg-gradient-to-t from-black/95 via-black/80 to-transparent flex flex-col gap-3.5 transition-opacity duration-300 ${
            controlsVisible || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Progress Scrubber (or Live Broadcast Bar) */}
          {target.item.isLive ? (
            <div className="flex items-center justify-between gap-3 px-1">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-rose-400">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" aria-hidden="true" />
                <span>بث مباشر متواصل</span>
              </div>
              {target.item.countryArabic && (
                <span className="text-xs font-semibold text-slate-300">
                  {target.item.genre} · {target.item.countryArabic}
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-[#e2e8f0] tabular-nums w-16 text-left">
                {formatDurationArabic(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(1, Math.floor(realDuration))}
                step={1}
                value={Math.floor(Math.min(currentTime, realDuration))}
                aria-label="شريط التقدم"
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (isNativeVideo && videoRef.current) {
                    videoRef.current.currentTime = next;
                  }
                  setCurrentTime(next);
                }}
                className="tv-slider tv-focus flex-1"
              />
              <span className="text-xs font-semibold text-[#cbd5df] tabular-nums w-16 text-right">
                {formatDurationArabic(realDuration)}
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Circular Play/Pause Button */}
              <button
                type="button"
                data-player-primary="true"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                className="tv-focus w-14 h-14 rounded-full aspect-square shrink-0 accent-bg flex items-center justify-center shadow-lg hover:scale-105 transition-transform cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-7 h-7 fill-current" />
                ) : (
                  <Play className="w-7 h-7 fill-current" />
                )}
              </button>

              {target.item.isLive && onSwitchLiveChannel && (
                <>
                  <button
                    type="button"
                    onClick={() => onSwitchLiveChannel('prev')}
                    aria-label="القناة السابقة"
                    title="القناة السابقة"
                    className="tv-focus inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#171c20]/90 border border-white/15 text-xs font-bold text-white hover:border-white/40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    <span>القناة السابقة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSwitchLiveChannel('next')}
                    aria-label="القناة التالية"
                    title="القناة التالية"
                    className="tv-focus inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#171c20]/90 border border-white/15 text-xs font-bold text-white hover:border-white/40 cursor-pointer"
                  >
                    <Tv className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                    <span>القناة التالية</span>
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                </>
              )}

              {prevEpisode && onSwitchEpisode && (
                <button
                  type="button"
                  onClick={() => onSwitchEpisode(prevEpisode)}
                  aria-label={`الحلقة السابقة ${toArabicDigits(prevEpisode.number)}`}
                  title="الحلقة السابقة"
                  className="tv-focus w-10 h-10 rounded-full aspect-square shrink-0 bg-[#171c20]/90 border border-white/15 text-white flex items-center justify-center hover:border-white/40 cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}

              {nextEpisode && onSwitchEpisode && (
                <button
                  type="button"
                  onClick={() => onSwitchEpisode(nextEpisode)}
                  aria-label={`الحلقة التالية ${toArabicDigits(nextEpisode.number)}`}
                  title="الحلقة التالية"
                  className="tv-focus w-10 h-10 rounded-full aspect-square shrink-0 bg-[#171c20]/90 border border-white/15 text-white flex items-center justify-center hover:border-white/40 cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              {!target.item.isLive && (
                <>
                  <button
                    type="button"
                    onClick={() => seekBy(-10)}
                    aria-label="ترجيع ١٠ ثوانٍ"
                    className="tv-focus inline-flex items-center gap-1 px-3 py-2 rounded-full bg-[#171c20]/90 border border-white/15 text-xs font-bold text-white cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    <span className="tabular-nums">−١٠</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => seekBy(10)}
                    aria-label="تقديم ١٠ ثوانٍ"
                    className="tv-focus inline-flex items-center gap-1 px-3 py-2 rounded-full bg-[#171c20]/90 border border-white/15 text-xs font-bold text-white cursor-pointer"
                  >
                    <RotateCw className="w-4 h-4" aria-hidden="true" />
                    <span className="tabular-nums">+١٠</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
                className="tv-focus w-10 h-10 rounded-full aspect-square shrink-0 bg-[#171c20]/90 border border-white/15 text-white flex items-center justify-center cursor-pointer"
              >
                {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : volume}
                aria-label="مستوى الصوت"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  if (v > 0) setMuted(false);
                }}
                className="tv-slider tv-focus hidden sm:block w-24"
              />
            </div>

            <div className="flex items-center gap-2 relative">
              {/* Speed Menu (hidden for Live TV) */}
              {!target.item.isLive && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setSpeedMenuOpen((o) => !o)}
                    aria-label="سرعة التشغيل"
                    className="tv-focus inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#171c20]/90 border border-white/15 text-xs font-bold text-white tabular-nums cursor-pointer"
                  >
                    <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{toArabicDigits(String(speed).replace('.', '٫'))}×</span>
                  </button>
                  {speedMenuOpen && (
                    <div className="absolute bottom-12 left-0 bg-[#11161c] border border-white/20 rounded-xl p-1.5 flex flex-col gap-1 min-w-[100px] shadow-2xl">
                      {SPEED_OPTIONS.map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => {
                            setSpeed(sp);
                            setSpeedMenuOpen(false);
                          }}
                          className={`tv-focus px-3 py-1.5 rounded-lg text-xs font-semibold text-right tabular-nums cursor-pointer ${
                            speed === sp ? 'accent-bg' : 'text-[#e6ebf0] hover:bg-white/10'
                          }`}
                        >
                          {toArabicDigits(String(sp).replace('.', '٫'))}×
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {isNativeVideo && pipSupported && (
                <button
                  type="button"
                  onClick={togglePictureInPicture}
                  aria-label={isPip ? 'إنهاء صورة داخل صورة' : 'صورة داخل صورة'}
                  className={`tv-focus w-10 h-10 rounded-full aspect-square shrink-0 border flex items-center justify-center cursor-pointer ${
                    isPip
                      ? 'accent-bg-soft border'
                      : 'bg-[#171c20]/90 border-white/15 text-white'
                  }`}
                >
                  <PictureInPicture2 className="w-4 h-4" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
                className="tv-focus w-10 h-10 rounded-full aspect-square shrink-0 bg-[#171c20]/90 border border-white/15 text-white flex items-center justify-center cursor-pointer"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
