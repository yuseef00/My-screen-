import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Loader2,
  Lock,
  LockOpen,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  SkipBack,
  SkipForward,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PosterArtwork } from './PosterArtwork';
import { resolveLiveChannelServers, resolvePlayerServers } from '../services/catalogService';
import {
  clampNumber,
  computeNextFocusIndex,
  formatDurationArabic,
  sanitizeMediaUrl,
  shouldResumeFromTime,
  toArabicDigits,
  type ArrowDirection,
} from '../utils/catalogLogic';
import { isPackagedAppRuntime, resolveApiUrl } from '../utils/apiConfig';
import { normalizeRemoteAction } from '../utils/tvPlatform';
import type { Episode, PlaybackServer, PlayerTarget } from '../types/media';

interface VideoPlayerModalProps {
  target: PlayerTarget;
  onProgressUpdate: (currentTimeSec: number, durationSec: number, immediate?: boolean) => void;
  onSwitchEpisode?: (episode: Episode) => void;
  onSwitchLiveChannel?: (direction: 'next' | 'prev') => void;
  onClose: () => void;
}

interface QualityOption {
  index: number; // -1 = auto
  label: string;
  height: number;
}

const SPEED_OPTIONS = [0.5, 1, 1.25, 1.5, 2];
const AUTO_HIDE_DELAY_MS = 3500;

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
  const hideTimerRef = useRef<number | null>(null);
  const lockHintTimerRef = useRef<number | null>(null);
  const lastWakeByMoveRef = useRef<number>(0);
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
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [realDuration, setRealDuration] = useState<number>(fallbackDuration);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(85);
  const [speed, setSpeed] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPip, setIsPip] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [unlockHintVisible, setUnlockHintVisible] = useState(false);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
  const [tuneMenuOpen, setTuneMenuOpen] = useState(false);
  const [videoBuffering, setVideoBuffering] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [resumeBannerSec, setResumeBannerSec] = useState<number | null>(null);

  const [qualityOptions, setQualityOptions] = useState<QualityOption[]>([]);
  const [activeQualityIdx, setActiveQualityIdx] = useState<number>(-1);

  const [loadingServers, setLoadingServers] = useState(Boolean(liveChannelId || streamTargetUrl));
  const [servers, setServers] = useState<PlaybackServer[]>([]);
  const [activeServerIdx, setActiveServerIdx] = useState<number>(0);
  const [serverError, setServerError] = useState<string | null>(null);
  const [retryingSameServer, setRetryingSameServer] = useState(false);
  const [autoSwitchServer, setAutoSwitchServer] = useState(true);

  const anyMenuOpen = speedMenuOpen || qualityMenuOpen || tuneMenuOpen;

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

  const activeServer = useMemo(() => {
    const chosen = servers[activeServerIdx] || servers[0];
    if (!chosen) return null;
    const safeUrl = isSafePlayerUrl(chosen.embedUrl);
    if (!safeUrl) return null;
    return { ...chosen, embedUrl: safeUrl };
  }, [servers, activeServerIdx]);

  const isNativeVideo = activeServer?.type === 'hls' || activeServer?.type === 'mp4';
  const isIframeFallback = activeServer?.type === 'iframe';

  const closeAllMenus = useCallback(() => {
    setSpeedMenuOpen(false);
    setQualityMenuOpen(false);
    setTuneMenuOpen(false);
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleAutoHide = useCallback(() => {
    clearHideTimer();
    if (!isPlaying || anyMenuOpen || loadingServers || videoBuffering || isIframeFallback) {
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, AUTO_HIDE_DELAY_MS);
  }, [anyMenuOpen, clearHideTimer, isIframeFallback, isPlaying, loadingServers, videoBuffering]);

  const wakeControls = useCallback((fromMove = false) => {
    if (isLocked) {
      setUnlockHintVisible(true);
      if (lockHintTimerRef.current) window.clearTimeout(lockHintTimerRef.current);
      lockHintTimerRef.current = window.setTimeout(() => setUnlockHintVisible(false), AUTO_HIDE_DELAY_MS);
      return;
    }
    if (fromMove && !controlsVisible) {
      lastWakeByMoveRef.current = Date.now();
    }
    setControlsVisible(true);
    scheduleAutoHide();
  }, [controlsVisible, isLocked, scheduleAutoHide]);

  const handleStageTap = useCallback(() => {
    if (isLocked) {
      setUnlockHintVisible((prev) => !prev);
      if (lockHintTimerRef.current) window.clearTimeout(lockHintTimerRef.current);
      lockHintTimerRef.current = window.setTimeout(() => setUnlockHintVisible(false), AUTO_HIDE_DELAY_MS);
      return;
    }
    if (anyMenuOpen) {
      closeAllMenus();
      scheduleAutoHide();
      return;
    }
    if (isPlaying && controlsVisible && !loadingServers && !videoBuffering) {
      if (Date.now() - lastWakeByMoveRef.current < 350) {
        scheduleAutoHide();
        return;
      }
      clearHideTimer();
      setControlsVisible(false);
      return;
    }
    setControlsVisible(true);
    scheduleAutoHide();
  }, [
    anyMenuOpen,
    clearHideTimer,
    closeAllMenus,
    controlsVisible,
    isLocked,
    isPlaying,
    loadingServers,
    scheduleAutoHide,
    videoBuffering,
  ]);

  // Automatically hide controls whenever playback is active, and show them when paused/loading
  useEffect(() => {
    if (isLocked) {
      setControlsVisible(false);
      clearHideTimer();
      return;
    }
    if (!isPlaying || anyMenuOpen || loadingServers || videoBuffering || isIframeFallback) {
      clearHideTimer();
      setControlsVisible(true);
      return;
    }
    scheduleAutoHide();
    return clearHideTimer;
  }, [anyMenuOpen, clearHideTimer, isIframeFallback, isLocked, isPlaying, loadingServers, scheduleAutoHide, videoBuffering]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      if (lockHintTimerRef.current) window.clearTimeout(lockHintTimerRef.current);
    };
  }, [clearHideTimer]);

  // Auto-focus primary player control when player opens so TV D-pad works right away
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const root = containerRef.current;
      if (!root) return;
      const playBtn = root.querySelector<HTMLElement>('[data-player-primary="true"]');
      const backBtn = root.querySelector<HTMLElement>('[aria-label="العودة إلى تفاصيل الحلقة"]');
      (playBtn || backBtn)?.focus();
    }, 90);
    return () => window.clearTimeout(timer);
  }, [target.episode.id, loadingServers]);

  const failedServerIdsRef = useRef<Set<string>>(new Set());
  const serverRetryCountRef = useRef<Map<string, number>>(new Map());

  const selectNextWorkingServer = useCallback(
    (failedIdx?: number): boolean => {
      const currentIdx = typeof failedIdx === 'number' ? failedIdx : activeServerIdx;
      const failedSrv = servers[currentIdx];
      if (failedSrv) {
        failedServerIdsRef.current.add(failedSrv.id);
      }
      setRetryingSameServer(false);
      for (let i = 0; i < servers.length; i += 1) {
        const idx = (currentIdx + 1 + i) % servers.length;
        const candidate = servers[idx];
        if (candidate && !failedServerIdsRef.current.has(candidate.id)) {
          setActiveServerIdx(idx);
          setVideoBuffering(false);
          return true;
        }
      }
      setVideoBuffering(false);
      return false;
    },
    [activeServerIdx, servers]
  );

  // Patient auto-server failover: give current server generous buffering grace period (12s normal / 18s slow)
  useEffect(() => {
    if (!autoSwitchServer || !videoBuffering || !isPlaying || isIframeFallback || servers.length <= 1) {
      return;
    }
    const conn = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number } }).connection;
    const isSlowNet =
      conn?.effectiveType === 'slow-2g' ||
      conn?.effectiveType === '2g' ||
      conn?.effectiveType === '3g' ||
      (typeof conn?.downlink === 'number' && conn.downlink > 0 && conn.downlink < 1.5);
    const stallTimeoutMs = isSlowNet ? 18000 : 12000;

    const failoverTimer = window.setTimeout(() => {
      if (videoBuffering && autoSwitchServer) {
        selectNextWorkingServer(activeServerIdx);
      }
    }, stallTimeoutMs);
    return () => window.clearTimeout(failoverTimer);
  }, [autoSwitchServer, videoBuffering, isPlaying, isIframeFallback, activeServerIdx, servers.length, selectNextWorkingServer]);

  // Resolve playback streams for the active episode or live channel
  useEffect(() => {
    didSeekInitialRef.current = null;
    failedServerIdsRef.current.clear();
    serverRetryCountRef.current.clear();
    setRetryingSameServer(false);
    setResumeBannerSec(null);
    setBufferedPercent(0);
    setQualityOptions([]);
    setActiveQualityIdx(-1);
    setCurrentTime(clampNumber(target.initialTimeSec ?? 0, 0, fallbackDuration - 1));
    setRealDuration(fallbackDuration);
    setActiveServerIdx(0);
    closeAllMenus();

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
  }, [closeAllMenus, liveChannelId, streamTargetUrl, target.episode.id, target.initialTimeSec, fallbackDuration]);

  // Attach HLS.js (with auto + real quality levels) or direct MP4 source to <video>
  useEffect(() => {
    if (!isNativeVideo || !activeServer || !videoRef.current) return;
    const video = videoRef.current;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setVideoBuffering(true);
    setRetryingSameServer(false);
    setQualityOptions([]);
    setActiveQualityIdx(-1);

    const tryNextServer = () => {
      if (!autoSwitchServer) {
        setVideoBuffering(false);
        setRetryingSameServer(false);
        setServerError('انقطع البث على هذا السيرفر. يمكنك اختيار سيرفر آخر من القائمة.');
        return;
      }
      const switched = selectNextWorkingServer(activeServerIdx);
      if (!switched) {
        setServerError('تعذّر تشغيل الفيديو على هذا السيرفر، جرّب سيرفراً آخر.');
      }
    };

    if (activeServer.type === 'hls') {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: !isPackagedAppRuntime(),
          lowLatencyMode: Boolean(target.item.isLive),
          maxBufferLength: target.item.isLive ? 18 : 30,
          startLevel: -1,
        });
        hlsRef.current = hls;
        hls.loadSource(activeServer.embedUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
          setVideoBuffering(false);
          setRetryingSameServer(false);
          serverRetryCountRef.current.set(activeServer.id, 0);
          const uniqueHeights = new Map<number, number>();
          (data.levels || []).forEach((lvl, idx) => {
            if (lvl.height && !uniqueHeights.has(lvl.height)) {
              uniqueHeights.set(lvl.height, idx);
            }
          });
          const sortedLevels = Array.from(uniqueHeights.entries())
            .sort((a, b) => b[0] - a[0])
            .map(([height, index]) => ({
              index,
              height,
              label: height >= 2160 ? '4K' : `${height}p`,
            }));
          if (sortedLevels.length > 0) {
            setQualityOptions([{ index: -1, height: 0, label: 'تلقائي' }, ...sortedLevels]);
          }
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
          void video
            .play()
            .then(() => {
              setIsPlaying(true);
              scheduleAutoHide();
            })
            .catch(() => setIsPlaying(false));
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          const retries = serverRetryCountRef.current.get(activeServer.id) ?? 0;
          if (retries < 1 && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            serverRetryCountRef.current.set(activeServer.id, retries + 1);
            setRetryingSameServer(true);
            setVideoBuffering(true);
            window.setTimeout(() => {
              if (hlsRef.current === hls) {
                hls.startLoad();
              }
            }, 900);
            return;
          }
          if (retries < 1 && data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            serverRetryCountRef.current.set(activeServer.id, retries + 1);
            setRetryingSameServer(true);
            setVideoBuffering(true);
            hls.recoverMediaError();
            return;
          }
          hls.destroy();
          hlsRef.current = null;
          tryNextServer();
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

  const handleSelectQuality = useCallback((levelIdx: number) => {
    setActiveQualityIdx(levelIdx);
    setQualityMenuOpen(false);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIdx;
    }
  }, []);

  // Fallback timer for non-stream preview items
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
    const t = window.setTimeout(() => setResumeBannerSec(null), 6500);
    return () => window.clearTimeout(t);
  }, [resumeBannerSec]);

  const seekBy = useCallback(
    (deltaSec: number) => {
      if (target.item.isLive || isLocked) return;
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
    [isLocked, isNativeVideo, realDuration, target.item.isLive, wakeControls]
  );

  const togglePlayPause = useCallback(() => {
    if (isLocked) {
      wakeControls();
      return;
    }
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
    setControlsVisible(true);
    scheduleAutoHide();
  }, [isLocked, isNativeVideo, scheduleAutoHide, wakeControls]);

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
        if (isLocked) {
          setUnlockHintVisible(true);
          return;
        }
        if (anyMenuOpen) {
          closeAllMenus();
          return;
        }
        closePlayerCleanly();
        return;
      }

      if (isLocked) return;

      if (!isIframeFallback && (action === 'play_pause' || e.key === ' ')) {
        if (
          action === 'play_pause' ||
          !targetEl ||
          targetEl === document.body ||
          targetEl.tagName.toLowerCase() === 'video'
        ) {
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
        if (isNativeVideo && v && !v.paused) v.pause();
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
        const isNativeClickKey =
          e.key === 'Enter' || e.key === 'NumpadEnter' || e.key === ' ';
        if (
          !isNativeClickKey &&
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
        if (isRange && (dir === 'ArrowLeft' || dir === 'ArrowRight')) return;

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
    anyMenuOpen,
    closeAllMenus,
    closePlayerCleanly,
    isIframeFallback,
    isLocked,
    isNativeVideo,
    onSwitchLiveChannel,
    seekBy,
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
        await (
          v as HTMLVideoElement & { requestPictureInPicture?: () => Promise<void> }
        ).requestPictureInPicture?.();
      }
    } catch {
      // Ignore unsupported PiP errors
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

  const updateBuffered = (video: HTMLVideoElement) => {
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : realDuration;
    if (dur <= 0 || video.buffered.length === 0) return;
    const end = video.buffered.end(video.buffered.length - 1);
    setBufferedPercent(clampNumber((end / dur) * 100, 0, 100));
  };

  const playedPercent = realDuration > 0 ? clampNumber((currentTime / realDuration) * 100, 0, 100) : 0;

  const activeQualityLabel = useMemo(() => {
    const chosen = qualityOptions.find((q) => q.index === activeQualityIdx);
    if (chosen && chosen.index !== -1) return chosen.label;
    const highest = qualityOptions.find((q) => q.height > 0);
    return highest ? highest.label : 'HD';
  }, [activeQualityIdx, qualityOptions]);

  const showChrome = !isLocked && (controlsVisible || isIframeFallback || loadingServers || !isPlaying);

  const subtitleText = target.item.isLive
    ? [target.item.genre, target.item.countryArabic].filter(Boolean).join(' · ') || 'بث مباشر متواصل'
    : target.item.category === 'series'
      ? `الموسم ${toArabicDigits(target.seasonNumber)} · الحلقة ${toArabicDigits(target.episode.number)}`
      : `${target.item.genre} · ${toArabicDigits(target.item.year)}`;

  return (
    <div
      ref={containerRef}
      data-player-dialog="true"
      role="dialog"
      aria-modal="true"
      aria-label={`مشغل الفيديو: ${target.item.title}`}
      onMouseMove={() => wakeControls(true)}
      className="fixed inset-0 z-50 bg-[#090F15] flex flex-col justify-between overflow-hidden select-none tv-safe-frame"
    >
      {/* Active Video / Backdrop Surface */}
      {isNativeVideo && activeServer ? (
        <video
          ref={videoRef}
          playsInline
          autoPlay
          onClick={handleStageTap}
          onPlay={() => setIsPlaying(true)}
          onPause={() => {
            setIsPlaying(false);
            setControlsVisible(true);
            onProgressUpdate(latestProgressRef.current.time, latestProgressRef.current.duration, true);
          }}
          onWaiting={() => setVideoBuffering(true)}
          onCanPlay={() => setVideoBuffering(false)}
          onProgress={(e) => updateBuffered(e.currentTarget)}
          onTimeUpdate={(e) => {
            setCurrentTime(e.currentTarget.currentTime);
            updateBuffered(e.currentTarget);
          }}
          onEnded={() => {
            setIsPlaying(false);
            setControlsVisible(true);
            onProgressUpdate(realDuration, realDuration, true);
          }}
          onLoadedMetadata={(e) => {
            const dur =
              Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0
                ? e.currentTarget.duration
                : fallbackDuration;
            setRealDuration(dur);
            updateBuffered(e.currentTarget);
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
            const switched = selectNextWorkingServer(activeServerIdx);
            if (!switched) {
              setServerError('تعذّر تشغيل الفيديو على هذا السيرفر، جرّب سيرفراً آخر.');
            }
          }}
          className="absolute inset-0 w-full h-full object-contain bg-[#090F15] cursor-pointer"
        />
      ) : isIframeFallback && activeServer ? (
        <div className="absolute inset-0 pt-[72px] bg-[#090F15]">
          <iframe
            key={activeServer.embedUrl}
            src={activeServer.embedUrl}
            title={target.item.title}
            className="w-full h-full border-0 bg-[#090F15]"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            referrerPolicy="no-referrer"
          />
        </div>
      ) : (
        <div className="absolute inset-0 overflow-hidden cursor-pointer" onClick={handleStageTap}>
          <PosterArtwork
            src={target.episode.thumbnail || target.item.backdropUrl || target.item.posterUrl}
            alt={target.item.title}
            theme={target.item.posterTheme}
            className="w-full h-full opacity-70"
            imgClassName={isPlaying && !loadingServers ? 'player-ken-burns' : ''}
          />
        </div>
      )}

      {/* High-Contrast Scrims (fade out completely during hands-free playback) */}
      {!isIframeFallback && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-gradient-to-b from-[#090F15]/90 via-[#090F15]/15 to-[#090F15]/95 transition-opacity duration-300 ${
            showChrome ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Screen-Lock Floating Unlock Pill */}
      {isLocked && (
        <div
          className={`relative z-30 flex justify-end p-5 transition-opacity duration-200 ${
            unlockHintVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setIsLocked(false);
              setUnlockHintVisible(false);
              setControlsVisible(true);
              scheduleAutoHide();
            }}
            aria-label="إلغاء قفل الشاشة"
            className="tv-focus inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#1A2027]/85 backdrop-blur-xl border border-[#4CD7F6]/60 text-[#4CD7F6] font-label font-bold text-sm shadow-2xl cursor-pointer"
          >
            <Lock className="w-4 h-4" aria-hidden="true" />
            <span>إلغاء القفل</span>
          </button>
        </div>
      )}

      {/* Top Contextual Player Header */}
      <header
        className={`relative z-20 p-4 sm:p-6 flex flex-wrap items-center justify-between gap-3 transition-opacity duration-300 ${
          isIframeFallback ? 'bg-[#090F15]/95 border-b border-[#4CD7F6]/20' : ''
        } ${showChrome ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      >
        {/* Right (RTL Start): Back Pill + Episode Title */}
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <button
            type="button"
            onClick={closePlayerCleanly}
            aria-label="العودة إلى تفاصيل الحلقة"
            className="tv-focus inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#1A2027]/70 backdrop-blur-xl border border-[#4CD7F6]/40 text-[#DDE3EC] hover:border-[#4CD7F6]/80 font-label font-bold text-sm transition-colors cursor-pointer shrink-0"
          >
            <ArrowRight className="w-4 h-4 text-[#4CD7F6]" strokeWidth={2.2} aria-hidden="true" />
            <span>رجوع</span>
          </button>
          <div className="flex flex-col min-w-0">
            <h1 className="font-headline font-bold text-base sm:text-xl text-[#DDE3EC] truncate">
              {target.item.title}
            </h1>
            <p className="text-xs sm:text-sm text-[#BCC9CD] truncate">{subtitleText}</p>
          </div>
        </div>

        {/* Left (RTL End): Live/Quality Badge, Screen Lock & Tune/Servers */}
        <div className="flex items-center gap-2 shrink-0 relative">
          {target.item.isLive ? (
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-rose-500/20 border border-rose-400/50 text-rose-300 text-xs font-label font-bold">
              <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" aria-hidden="true" />
              <span>مباشر · {activeQualityLabel}</span>
            </span>
          ) : (
            <span className="hidden sm:inline-flex px-3.5 py-1.5 rounded-full bg-[#06B6D4]/20 border border-[#4CD7F6]/50 text-[#4CD7F6] text-xs font-label font-bold tabular-nums">
              {activeQualityLabel}
            </span>
          )}

          {!isIframeFallback && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                setIsLocked(true);
                setUnlockHintVisible(true);
                setControlsVisible(false);
                if (lockHintTimerRef.current) window.clearTimeout(lockHintTimerRef.current);
                lockHintTimerRef.current = window.setTimeout(
                  () => setUnlockHintVisible(false),
                  2500
                );
              }}
              aria-label="قفل الشاشة"
              title="قفل الشاشة"
              className="tv-focus w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#1A2027]/70 backdrop-blur-xl border border-[#3D494C]/60 hover:border-[#4CD7F6]/70 flex items-center justify-center text-[#DDE3EC] transition-colors cursor-pointer"
            >
              <LockOpen className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
            </button>
          )}

          {servers.length > 1 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setSpeedMenuOpen(false);
                  setQualityMenuOpen(false);
                  setTuneMenuOpen((o) => !o);
                }}
                aria-label="اختيار السيرفر وإعدادات العرض"
                title="السيرفرات"
                className={`tv-focus w-10 h-10 sm:w-11 sm:h-11 rounded-full backdrop-blur-xl border flex items-center justify-center transition-colors cursor-pointer ${
                  tuneMenuOpen
                    ? 'bg-[#06B6D4]/25 border-[#4CD7F6] text-[#4CD7F6]'
                    : 'bg-[#1A2027]/70 border-[#3D494C]/60 hover:border-[#4CD7F6]/70 text-[#DDE3EC]'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
              </button>

              {tuneMenuOpen && (
                <div className="absolute left-0 top-13 min-w-[230px] rounded-2xl border border-[#4CD7F6]/35 bg-[#161C22]/95 backdrop-blur-xl p-2 flex flex-col gap-1.5 shadow-2xl z-30">
                  <span className="px-2.5 pt-1 text-[11px] font-label font-semibold text-[#BCC9CD]">
                    سيرفرات التشغيل
                  </span>
                  {servers.slice(0, 8).map((srv, idx) => {
                    const isActive = idx === activeServerIdx;
                    const isFailed = failedServerIdsRef.current.has(srv.id);
                    const isFast = typeof srv.latencyMs === 'number' && srv.latencyMs <= 700;
                    const metaParts: string[] = [];
                    if (srv.hasMultiQuality) metaParts.push('جودات متعددة');
                    if (typeof srv.latencyMs === 'number') {
                      metaParts.push(`${isFast ? 'سريع · ' : ''}${srv.latencyMs}ms`);
                    }
                    const metaText = isFailed ? 'غير مستجيب' : metaParts.join(' · ');
                    return (
                      <button
                        key={srv.id}
                        type="button"
                        onClick={() => {
                          failedServerIdsRef.current.delete(srv.id);
                          setServerError(null);
                          setActiveServerIdx(idx);
                          setTuneMenuOpen(false);
                        }}
                        className={`tv-focus px-3 py-2 rounded-xl text-xs font-label font-bold text-right cursor-pointer transition-colors flex items-center justify-between gap-3 ${
                          isActive
                            ? 'bg-[#06B6D4] text-[#00424F]'
                            : isFailed
                              ? 'text-[#BCC9CD]/60 hover:bg-white/10'
                              : 'text-[#DDE3EC] hover:bg-white/10'
                        }`}
                      >
                        <span className="truncate">{srv.label.replace(/خادم/g, 'سيرفر')}</span>
                        {metaText && (
                          <span
                            className={`text-[10px] font-semibold tabular-nums shrink-0 ${
                              isActive ? 'text-[#003640]/85' : 'text-[#4CD7F6]'
                            }`}
                          >
                            {metaText}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  <div className="mt-1 pt-1.5 border-t border-[#3D494C]/40 flex items-center justify-between gap-2 px-1.5">
                    <span className="text-[11px] font-label text-[#BCC9CD]">
                      تبديل تلقائي عند الانقطاع
                    </span>
                    <button
                      type="button"
                      onClick={() => setAutoSwitchServer((v) => !v)}
                      className={`tv-focus px-2.5 py-0.5 rounded-full text-[10px] font-label font-bold border cursor-pointer ${
                        autoSwitchServer
                          ? 'bg-[#06B6D4]/20 border-[#4CD7F6]/50 text-[#4CD7F6]'
                          : 'bg-[#090F15]/80 border-[#3D494C]/55 text-[#BCC9CD]'
                      }`}
                    >
                      {autoSwitchServer ? 'مفعّل' : 'يدوي'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Center Status / Buffering / Resume Banner */}
      {!isIframeFallback && (
        <div
          onClick={handleStageTap}
          className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 gap-4 cursor-pointer"
        >
          {(loadingServers || videoBuffering) && (
            <div className="flex flex-col items-center gap-3 px-6 py-4 rounded-2xl bg-[#1A2027]/80 backdrop-blur-xl border border-[#4CD7F6]/35 shadow-2xl pointer-events-none">
              <Loader2 className="w-10 h-10 text-[#4CD7F6] animate-spin" aria-hidden="true" />
              <p className="text-sm sm:text-base font-label font-bold text-[#DDE3EC]">
                {loadingServers
                  ? 'جارٍ تشغيل الفيديو...'
                  : retryingSameServer
                    ? 'جارٍ تثبيت البث على نفس السيرفر...'
                    : 'جارٍ التحميل...'}
              </p>
            </div>
          )}

          {serverError && !loadingServers && (
            <div className="px-5 py-3 rounded-full bg-[#1A2027]/90 backdrop-blur-xl border border-rose-400/40 text-sm font-label font-semibold text-[#DDE3EC] shadow-xl">
              {serverError}
            </div>
          )}

          {resumeBannerSec !== null && !loadingServers && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-3 px-4 py-2 rounded-full bg-[#1A2027]/85 backdrop-blur-xl border border-[#4CD7F6]/40 text-xs sm:text-sm font-label font-semibold text-[#DDE3EC] shadow-xl"
            >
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
                className="tv-focus px-3 py-1 rounded-full bg-[#06B6D4]/25 border border-[#4CD7F6]/50 text-[#4CD7F6] text-xs font-bold cursor-pointer"
              >
                من البداية
              </button>
            </div>
          )}
        </div>
      )}

      {/* Bottom Frosted-Glass Player Control Dock */}
      {!isIframeFallback && !loadingServers && (
        <div
          className={`relative z-20 px-3 sm:px-6 pb-4 sm:pb-6 transition-all duration-300 ${
            showChrome
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 translate-y-4 pointer-events-none'
          }`}
        >
          <section
            aria-label="أزرار التحكم في المشغل"
            className="w-full max-w-6xl mx-auto rounded-[28px] border border-[#4CD7F6]/35 bg-[#1A2027]/72 backdrop-blur-xl p-4 sm:p-6 flex flex-col gap-3.5 sm:gap-4 shadow-2xl"
          >
            {/* Progress / Scrub Bar Row */}
            {target.item.isLive ? (
              <div className="flex items-center justify-between gap-3 px-1">
                <span className="inline-flex items-center gap-2 text-xs font-label font-bold text-rose-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" aria-hidden="true" />
                  <span>بث مباشر متواصل</span>
                </span>
                <span className="text-xs text-[#BCC9CD] truncate">{subtitleText}</span>
              </div>
            ) : (
              <div className="flex items-center gap-3 sm:gap-4" dir="ltr">
                <span className="text-[13px] font-label font-semibold text-[#DDE3EC] tabular-nums w-14 text-right shrink-0">
                  {formatDurationArabic(currentTime)}
                </span>
                <div className="relative flex-1 h-5 flex items-center group">
                  <div className="relative w-full h-2 rounded-full bg-[#2F353C]/85 border border-[#3D494C]/40 overflow-hidden">
                    {/* Buffered track */}
                    <div
                      className="absolute inset-y-0 left-0 rounded-full bg-[#4CD7F6]/25 transition-all duration-200"
                      style={{ width: `${bufferedPercent}%` }}
                    />
                    {/* Active playback track */}
                    <div
                      className="absolute inset-y-0 left-0 rounded-full bg-[#06B6D4]"
                      style={{ width: `${playedPercent}%` }}
                    />
                  </div>
                  {/* Circular Cyan Thumb */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-[#4CD7F6] border-2 border-[#090F15] shadow-lg transition-transform group-hover:scale-110"
                    style={{ left: `${playedPercent}%` }}
                  />
                  {/* Interactive accessible range overlay */}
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
                      wakeControls();
                    }}
                    className="tv-focus absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>
                <span className="text-[13px] font-label font-semibold text-[#BCC9CD] tabular-nums w-14 text-left shrink-0">
                  {formatDurationArabic(realDuration)}
                </span>
              </div>
            )}

            {/* Transport & Utility Controls Row */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Right (RTL Start): Next/Prev Episode or Live Channel + Volume Pill */}
              <div className="flex items-center gap-2">
                {target.item.isLive && onSwitchLiveChannel ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onSwitchLiveChannel('prev')}
                      aria-label="القناة السابقة"
                      className="tv-focus w-10 h-10 rounded-full bg-[#252B31]/75 border border-[#3D494C]/60 hover:border-[#4CD7F6]/70 text-[#DDE3EC] flex items-center justify-center cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSwitchLiveChannel('next')}
                      aria-label="القناة التالية"
                      className="tv-focus inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#252B31]/75 border border-[#3D494C]/60 hover:border-[#4CD7F6]/70 text-[#DDE3EC] font-label font-semibold text-xs sm:text-sm cursor-pointer"
                    >
                      <Tv className="w-4 h-4 text-[#4CD7F6]" aria-hidden="true" />
                      <span>القناة التالية</span>
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </>
                ) : (
                  <>
                    {nextEpisode && onSwitchEpisode && (
                      <button
                        type="button"
                        onClick={() => onSwitchEpisode(nextEpisode)}
                        className="tv-focus inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#252B31]/75 border border-[#3D494C]/60 hover:border-[#4CD7F6]/70 text-[#DDE3EC] font-label font-semibold text-xs sm:text-sm cursor-pointer whitespace-nowrap"
                      >
                        <SkipBack className="w-4 h-4" aria-hidden="true" />
                        <span>الحلقة التالية</span>
                      </button>
                    )}
                    {prevEpisode && onSwitchEpisode && (
                      <button
                        type="button"
                        onClick={() => onSwitchEpisode(prevEpisode)}
                        aria-label={`الحلقة السابقة ${toArabicDigits(prevEpisode.number)}`}
                        title="الحلقة السابقة"
                        className="tv-focus w-10 h-10 rounded-full bg-[#252B31]/75 border border-[#3D494C]/60 hover:border-[#4CD7F6]/70 text-[#DDE3EC] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <SkipForward className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </>
                )}

                {/* Volume Pill */}
                <div className="hidden sm:flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#252B31]/75 border border-[#3D494C]/60">
                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
                    className="tv-focus text-[#DDE3EC] hover:text-[#4CD7F6] cursor-pointer rounded-full"
                  >
                    {muted || volume === 0 ? (
                      <VolumeX className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Volume2 className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                  <div className="relative w-20 h-4 flex items-center" dir="ltr">
                    <div className="w-full h-1.5 rounded-full bg-[#090F15] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#4CD7F6]"
                        style={{ width: `${muted ? 0 : volume}%` }}
                      />
                    </div>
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
                        wakeControls();
                      }}
                      className="tv-focus absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              {/* Center: Primary Playback Transport (-10s, Play/Pause, +10s) */}
              <div className="flex items-center gap-3 sm:gap-4 mx-auto sm:mx-0" dir="ltr">
                {!target.item.isLive && (
                  <button
                    type="button"
                    onClick={() => seekBy(-10)}
                    aria-label="ترجيع ١٠ ثوانٍ"
                    title="ترجيع ١٠ ثوانٍ"
                    className="tv-focus relative w-12 h-12 rounded-full bg-[#252B31]/80 border border-[#3D494C]/60 hover:border-[#4CD7F6]/70 text-[#DDE3EC] flex items-center justify-center active:scale-95 transition-all cursor-pointer"
                  >
                    <RotateCcw className="w-6 h-6" strokeWidth={1.8} aria-hidden="true" />
                    <span className="absolute text-[9px] font-bold leading-none mt-0.5 tabular-nums">10</span>
                  </button>
                )}

                <button
                  type="button"
                  data-player-primary="true"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                  className="tv-focus w-14 h-14 rounded-full bg-[#06B6D4] text-[#00424F] flex items-center justify-center hover:opacity-90 active:scale-95 transition-all shadow-xl cursor-pointer shrink-0"
                >
                  {isPlaying ? (
                    <Pause className="w-7 h-7 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="w-7 h-7 fill-current translate-x-0.5" aria-hidden="true" />
                  )}
                </button>

                {!target.item.isLive && (
                  <button
                    type="button"
                    onClick={() => seekBy(10)}
                    aria-label="تقديم ١٠ ثوانٍ"
                    title="تقديم ١٠ ثوانٍ"
                    className="tv-focus relative w-12 h-12 rounded-full bg-[#252B31]/80 border border-[#3D494C]/60 hover:border-[#4CD7F6]/70 text-[#DDE3EC] flex items-center justify-center active:scale-95 transition-all cursor-pointer"
                  >
                    <RotateCw className="w-6 h-6" strokeWidth={1.8} aria-hidden="true" />
                    <span className="absolute text-[9px] font-bold leading-none mt-0.5 tabular-nums">10</span>
                  </button>
                )}
              </div>

              {/* Left (RTL End): Quality, Speed, PiP & Fullscreen */}
              <div className="flex items-center gap-2 relative">
                {qualityOptions.length > 0 && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setSpeedMenuOpen(false);
                        setTuneMenuOpen(false);
                        setQualityMenuOpen((o) => !o);
                      }}
                      aria-label="جودة الفيديو"
                      className={`tv-focus inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-label font-bold tabular-nums cursor-pointer transition-colors ${
                        qualityMenuOpen
                          ? 'bg-[#06B6D4]/25 border-[#4CD7F6] text-[#4CD7F6]'
                          : 'bg-[#252B31]/75 border-[#3D494C]/60 hover:border-[#4CD7F6]/70 text-[#DDE3EC]'
                      }`}
                    >
                      <span>{activeQualityLabel}</span>
                    </button>
                    {qualityMenuOpen && (
                      <div className="absolute bottom-12 left-0 bg-[#161C22]/95 backdrop-blur-xl border border-[#4CD7F6]/35 rounded-2xl p-1.5 flex flex-col gap-1 min-w-[110px] shadow-2xl">
                        {qualityOptions.map((q) => (
                          <button
                            key={q.index}
                            type="button"
                            onClick={() => handleSelectQuality(q.index)}
                            className={`tv-focus px-3 py-1.5 rounded-xl text-xs font-label font-bold text-right tabular-nums cursor-pointer ${
                              activeQualityIdx === q.index
                                ? 'bg-[#06B6D4] text-[#00424F]'
                                : 'text-[#DDE3EC] hover:bg-white/10'
                            }`}
                          >
                            {q.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {!target.item.isLive && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setQualityMenuOpen(false);
                        setTuneMenuOpen(false);
                        setSpeedMenuOpen((o) => !o);
                      }}
                      aria-label="سرعة التشغيل"
                      className={`tv-focus inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-label font-bold tabular-nums cursor-pointer transition-colors ${
                        speedMenuOpen
                          ? 'bg-[#06B6D4]/25 border-[#4CD7F6] text-[#4CD7F6]'
                          : 'bg-[#252B31]/75 border-[#3D494C]/60 hover:border-[#4CD7F6]/70 text-[#DDE3EC]'
                      }`}
                    >
                      <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{toArabicDigits(String(speed).replace('.', '٫'))}×</span>
                    </button>
                    {speedMenuOpen && (
                      <div className="absolute bottom-12 left-0 bg-[#161C22]/95 backdrop-blur-xl border border-[#4CD7F6]/35 rounded-2xl p-1.5 flex flex-col gap-1 min-w-[100px] shadow-2xl">
                        {SPEED_OPTIONS.map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            onClick={() => {
                              setSpeed(sp);
                              setSpeedMenuOpen(false);
                            }}
                            className={`tv-focus px-3 py-1.5 rounded-xl text-xs font-label font-bold text-right tabular-nums cursor-pointer ${
                              speed === sp
                                ? 'bg-[#06B6D4] text-[#00424F]'
                                : 'text-[#DDE3EC] hover:bg-white/10'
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
                    className={`tv-focus w-10 h-10 rounded-full border flex items-center justify-center cursor-pointer transition-colors ${
                      isPip
                        ? 'bg-[#06B6D4]/25 border-[#4CD7F6] text-[#4CD7F6]'
                        : 'bg-[#252B31]/75 border-[#3D494C]/60 hover:border-[#4CD7F6]/70 text-[#DDE3EC]'
                    }`}
                  >
                    <PictureInPicture2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
                  className="tv-focus w-10 h-10 rounded-full bg-[#252B31]/75 border border-[#3D494C]/60 hover:border-[#4CD7F6]/70 text-[#DDE3EC] flex items-center justify-center cursor-pointer transition-colors"
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
