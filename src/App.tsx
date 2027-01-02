import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, updateProfile, type User as FirebaseUser } from 'firebase/auth';
import { auth } from './firebase';
import { TopBar } from './components/TopBar';
import { SideRailDock } from './components/SideRailDock';
import { SplashScreen } from './components/SplashScreen';
import { HomeView } from './components/HomeView';
import { SectionView } from './components/SectionView';
import { DetailView } from './components/DetailView';
import { SettingsView } from './components/SettingsView';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { AdminDashboardView } from './components/AdminDashboardView';
import { AppUpdateModal } from './components/AppUpdateModal';
import { OfflineIndicator } from './components/PWAInstallControls';
import { INITIAL_WATCH_PROGRESS, MOCK_CATALOG } from './data/mockCatalog';
import {
  loadCatalog,
  scrapedResultToMediaItem,
  type FullScrapedSeriesClient,
} from './services/catalogService';
import {
  checkUserIsAdmin,
  fetchActiveAnnouncements,
  fetchActiveAppRelease,
} from './services/adminService';
import {
  addFavoriteInFirestore,
  ensureUserProfile,
  removeFavoriteInFirestore,
  resetUserPassword,
  saveWatchProgressInFirestore,
  signInWithEmailPassword,
  signInWithGoogle,
  signOutUser,
  signUpWithEmailPassword,
  subscribeUserFavorites,
  subscribeUserProfile,
  subscribeUserWatchProgress,
  updateFavoriteSeenInFirestore,
  updateUserProfilePatch,
} from './services/userDataService';
import { applyThemeVariables, DEFAULT_SETTINGS } from './utils/theme';
import {
  mapFirebaseAuthErrorArabic,
  validateEmailAddress,
  validateSignInInput,
  validateSignUpInput,
} from './utils/authValidation';
import {
  computeFavoriteUpdates,
  getLatestEpisodeNumber,
  makeSeriesLookupKey,
  mergeSeriesSeasons,
  toArabicDigits,
} from './utils/catalogLogic';
import { getWrappedChannelIndex } from './utils/tvPlatform';
import {
  APP_CURRENT_VERSION,
  shouldShowUpdateModal,
  type AnnouncementRecord,
  type AppReleaseRecord,
} from './utils/appUpdates';
import { usePersistedState } from './hooks/usePersistedState';
import { useArrowNavigation } from './hooks/useArrowNavigation';
import type {
  AppSettings,
  Episode,
  MediaItem,
  PlayerTarget,
  ScreenId,
  SectionId,
  SourceFetchResult,
  WatchProgressEntry,
} from './types/media';

export default function App() {
  const [rawSettings, setSettings] = usePersistedState<AppSettings>(
    'shashty-settings-v2',
    DEFAULT_SETTINGS
  );
  const settings = useMemo<AppSettings>(
    () => ({
      ...DEFAULT_SETTINGS,
      ...rawSettings,
      activeSources: {
        ...DEFAULT_SETTINGS.activeSources,
        ...(rawSettings?.activeSources || {}),
      },
    }),
    [rawSettings]
  );

  // Local guest persistence (active when signed out)
  const [localFavorites, setLocalFavorites] = usePersistedState<string[]>(
    'shashty-favorites-v1',
    []
  );
  const [localSeenEpisodes, setLocalSeenEpisodes] = usePersistedState<Record<string, number>>(
    'shashty-seen-episodes-v1',
    {}
  );
  const [localWatchProgress, setLocalWatchProgress] = usePersistedState<WatchProgressEntry[]>(
    'shashty-progress-v1',
    INITIAL_WATCH_PROGRESS
  );

  // Firebase Auth & Cloud Firestore state (active when signed in)
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudFavorites, setCloudFavorites] = useState<string[]>([]);
  const [cloudSeenEpisodes, setCloudSeenEpisodes] = useState<Record<string, number>>({});
  const [cloudWatchProgress, setCloudWatchProgress] = useState<WatchProgressEntry[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [activeRelease, setActiveRelease] = useState<AppReleaseRecord | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [previewRelease, setPreviewRelease] = useState<AppReleaseRecord | null>(null);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = usePersistedState<string | null>(
    'shashty-dismissed-update-v1',
    null
  );

  const favorites = authUser ? cloudFavorites : localFavorites;
  const seenEpisodes = authUser ? cloudSeenEpisodes : localSeenEpisodes;
  const watchProgress = authUser ? cloudWatchProgress : localWatchProgress;

  const notifiedUpdatesRef = useRef(false);
  const lastCloudProgressSyncRef = useRef<number>(0);
  const pendingSignUpNameRef = useRef<string | null>(null);

  const [catalog, setCatalog] = useState<MediaItem[]>([]);
  const [sourceResults, setSourceResults] = useState<SourceFetchResult[]>([]);
  const [isSyncing, setIsSyncing] = useState(true);

  const [screen, setScreen] = useState<ScreenId>({ type: 'home' });
  const [history, setHistory] = useState<ScreenId[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [playerTarget, setPlayerTarget] = useState<PlayerTarget | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem('shashty_splash_seen') !== '1';
    } catch {
      return false;
    }
  });

  const dismissSplash = useCallback(() => {
    setShowSplash(false);
    try {
      window.sessionStorage.setItem('shashty_splash_seen', '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!showSplash) return;
    if (!isSyncing && catalog.length > 0) {
      const t = window.setTimeout(dismissSplash, 900);
      return () => window.clearTimeout(t);
    }
    const safety = window.setTimeout(dismissSplash, 4500);
    return () => window.clearTimeout(safety);
  }, [showSplash, isSyncing, catalog.length, dismissSplash]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 2800);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  // Apply Night / Day mode class & active Arabic font immediately
  useEffect(() => {
    applyThemeVariables(settings);
  }, [settings]);

  // Firebase Authentication listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Verify admin authorization for the signed-in account
  useEffect(() => {
    if (!authReady || !authUser) {
      setIsAdmin(false);
      return;
    }
    let cancelled = false;
    void checkUserIsAdmin(authUser).then((ok) => {
      if (!cancelled) setIsAdmin(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, authUser]);

  // Check active app update & global announcements once on startup
  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetchActiveAppRelease(), fetchActiveAnnouncements()]).then(
      ([rel, anns]) => {
        if (cancelled) return;
        setActiveRelease(rel);
        setAnnouncements(anns);
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // Subscribe to signed-in user's Firestore profile, favorites, and watch progress
  useEffect(() => {
    if (!authReady || !authUser) {
      setCloudFavorites([]);
      setCloudSeenEpisodes({});
      setCloudWatchProgress([]);
      return;
    }

    let cancelled = false;
    let unsubProfile: (() => void) | undefined;
    let unsubFavs: (() => void) | undefined;
    let unsubProgress: (() => void) | undefined;

    void ensureUserProfile(authUser, settings, pendingSignUpNameRef.current || undefined)
      .then((profile) => {
        pendingSignUpNameRef.current = null;
        if (cancelled) return;
        setSettings((prev) => ({
          ...prev,
          userName: profile.displayName,
          themeMode: profile.themeMode,
          fontFamily: profile.fontFamily,
          parentalControl: profile.parentalControl,
        }));

        unsubProfile = subscribeUserProfile(authUser.uid, (nextProfile) => {
          setSettings((prev) => ({
            ...prev,
            userName: nextProfile.displayName,
            themeMode: nextProfile.themeMode,
            fontFamily: nextProfile.fontFamily,
            parentalControl: nextProfile.parentalControl,
          }));
        });

        unsubFavs = subscribeUserFavorites(authUser.uid, (ids, seenMap) => {
          setCloudFavorites(ids);
          setCloudSeenEpisodes(seenMap);
        });

        unsubProgress = subscribeUserWatchProgress(authUser.uid, (entries) => {
          setCloudWatchProgress(entries);
        });
      })
      .catch(() => {
        if (!cancelled) {
          showToast('تعذّر مزامنة بيانات الحساب حالياً');
        }
      });

    return () => {
      cancelled = true;
      unsubProfile?.();
      unsubFavs?.();
      unsubProgress?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, authUser?.uid]);

  const syncSources = useCallback(
    async (notify = false) => {
      setIsSyncing(true);
      try {
        const result = await loadCatalog(settings.dataSourceMode, settings.activeSources);
        setCatalog(result.items);
        setSourceResults(result.sourceResults);
        if (notify) {
          const liveSuccessCount = result.sourceResults.filter(
            (r) => r.ok && !r.usedFallback
          ).length;
          if (liveSuccessCount > 0) {
            showToast('تم تحديث القائمة بنجاح');
          } else {
            showToast('تعذّر التحديث حالياً');
          }
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [settings.dataSourceMode, settings.activeSources, showToast]
  );

  useEffect(() => {
    void syncSources(false);
  }, [syncSources]);

  const favoriteUpdates = useMemo(
    () => computeFavoriteUpdates(catalog, favorites, seenEpisodes),
    [catalog, favorites, seenEpisodes]
  );

  const updatedFavoriteIds = useMemo(
    () => new Set(favoriteUpdates.map((u) => u.itemId)),
    [favoriteUpdates]
  );

  useEffect(() => {
    if (notifiedUpdatesRef.current || catalog.length === 0 || favoriteUpdates.length === 0) {
      return;
    }
    notifiedUpdatesRef.current = true;
    showToast(
      favoriteUpdates.length === 1
        ? `حلقة جديدة متاحة من «${favoriteUpdates[0].title}»`
        : `تتوفر حلقات جديدة في ${toArabicDigits(favoriteUpdates.length)} من مسلسلاتك المفضلة`
    );
  }, [catalog.length, favoriteUpdates, showToast]);

  const markItemSeen = useCallback(
    (itemId: string) => {
      const target = catalog.find((i) => i.id === itemId);
      if (!target || target.category !== 'series') return;
      const latest = getLatestEpisodeNumber(target);
      if (latest <= 0) return;

      if (authUser) {
        if ((cloudSeenEpisodes[itemId] ?? 0) < latest && cloudFavorites.includes(itemId)) {
          void updateFavoriteSeenInFirestore(authUser.uid, itemId, latest);
        }
      } else {
        setLocalSeenEpisodes((prev) =>
          (prev[itemId] ?? 0) >= latest ? prev : { ...prev, [itemId]: latest }
        );
      }
    },
    [authUser, catalog, cloudFavorites, cloudSeenEpisodes, setLocalSeenEpisodes]
  );

  const markAllUpdatesRead = useCallback(() => {
    if (authUser) {
      for (const upd of favoriteUpdates) {
        void updateFavoriteSeenInFirestore(authUser.uid, upd.itemId, upd.latestEpisode);
      }
    } else {
      setLocalSeenEpisodes((prev) => {
        const next = { ...prev };
        for (const upd of favoriteUpdates) {
          next[upd.itemId] = Math.max(next[upd.itemId] ?? 0, upd.latestEpisode);
        }
        return next;
      });
    }
    showToast('تم تحديد جميع التنبيهات كمقروءة');
  }, [authUser, favoriteUpdates, setLocalSeenEpisodes, showToast]);

  const navigate = useCallback((next: ScreenId) => {
    setScreen((prev) => {
      setHistory((h) => [...h.slice(-10), prev]);
      return next;
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goBack = useCallback(() => {
    if (playerTarget) {
      setPlayerTarget(null);
      return;
    }
    if (searchOpen) {
      setSearchOpen(false);
      return;
    }
    setHistory((h) => {
      if (h.length === 0) {
        setScreen({ type: 'home' });
        return [];
      }
      const prev = h[h.length - 1];
      setScreen(prev);
      return h.slice(0, -1);
    });
  }, [playerTarget, searchOpen]);

  const canGoBack =
    playerTarget !== null || searchOpen || history.length > 0 || screen.type !== 'home';
  const prevCanGoBackRef = useRef(false);
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;

  // Guard hardware Back button on Android TV WebView / LG webOS browsers via history state
  useEffect(() => {
    if (canGoBack && !prevCanGoBackRef.current) {
      try {
        window.history.pushState({ shashtyBackGuard: true }, '');
      } catch {
        // ignore sandboxed history errors
      }
    }
    prevCanGoBackRef.current = canGoBack;
  }, [canGoBack]);

  useEffect(() => {
    const onPopState = () => {
      goBackRef.current();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useArrowNavigation({
    enabled: playerTarget === null,
    onBack: goBack,
  });

  const handleNavigateHome = useCallback(() => {
    setSearchOpen(false);
    setHistory([]);
    setScreen({ type: 'home' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleNavigateSection = useCallback(
    (section: Exclude<SectionId, 'home'>, initialGenre?: string) => {
      if (section !== 'search') {
        setSearchOpen(false);
      }
      navigate({ type: 'section', section, initialGenre });
    },
    [navigate]
  );

  const handleOpenDetail = useCallback(
    (itemId: string, seasonNumber?: number, episodeId?: string) => {
      markItemSeen(itemId);
      navigate({ type: 'detail', itemId, seasonNumber, episodeId });
    },
    [markItemSeen, navigate]
  );

  const handleEpisodesLoaded = useCallback(
    (
      itemId: string,
      payload: { episodes: Episode[]; posterUrl?: string; seriesTitle?: string }
    ) => {
      setCatalog((prev) =>
        prev.map((entry) => {
          if (entry.id !== itemId) return entry;
          const maxEp = payload.episodes.reduce(
            (acc, ep) => (ep.number > acc ? ep.number : acc),
            entry.latestEpisodeNumber ?? 0
          );
          return {
            ...entry,
            title: payload.seriesTitle || entry.title,
            posterUrl: payload.posterUrl || entry.posterUrl,
            backdropUrl: payload.posterUrl || entry.backdropUrl,
            latestEpisodeNumber: maxEp > 0 ? maxEp : entry.latestEpisodeNumber,
            seasons: [
              {
                number: entry.seasons[0]?.number ?? 1,
                label: entry.seasons[0]?.label ?? 'الموسم الأول',
                episodes: payload.episodes,
              },
              ...entry.seasons.slice(1),
            ],
          };
        })
      );
      const maxLoaded = payload.episodes.reduce(
        (acc, ep) => (ep.number > acc ? ep.number : acc),
        0
      );
      if (maxLoaded > 0 && !authUser) {
        setLocalSeenEpisodes((prev) =>
          (prev[itemId] ?? 0) >= maxLoaded ? prev : { ...prev, [itemId]: maxLoaded }
        );
      }
      setPlayerTarget((prev) => {
        if (!prev || prev.item.id !== itemId) return prev;
        return {
          ...prev,
          item: {
            ...prev.item,
            seasons: [
              {
                number: prev.item.seasons[0]?.number ?? 1,
                label: prev.item.seasons[0]?.label ?? 'الموسم الأول',
                episodes: payload.episodes,
              },
            ],
          },
        };
      });
    },
    [authUser, setLocalSeenEpisodes]
  );

  const handlePlayEpisode = useCallback(
    (item: MediaItem, seasonNumber: number, episode: Episode) => {
      const saved = watchProgress.find(
        (w) => w.itemId === item.id && w.episodeId === episode.id
      );
      setPlayerTarget({
        item,
        seasonNumber,
        episode,
        initialTimeSec: saved?.currentTimeSec ?? 0,
      });
    },
    [watchProgress]
  );

  const handlePlayItemDirect = useCallback(
    (item: MediaItem, seasonNumber?: number, episodeId?: string) => {
      const season =
        item.seasons.find((s) => s.number === seasonNumber) || item.seasons[0];
      const ep =
        season?.episodes.find((e) => e.id === episodeId) || season?.episodes[0];
      if (!ep) {
        handleOpenDetail(item.id);
        return;
      }
      handlePlayEpisode(item, season.number, ep);
    },
    [handleOpenDetail, handlePlayEpisode]
  );

  const handleOpenExternalSearchResult = useCallback(
    (scraped: FullScrapedSeriesClient, autoPlay = false) => {
      const converted = scrapedResultToMediaItem(scraped);
      const targetKey = makeSeriesLookupKey(scraped.title);
      const existing = catalog.find(
        (item) =>
          item.category === converted.category &&
          (item.id === converted.id ||
            (targetKey.length >= 2 && makeSeriesLookupKey(item.title) === targetKey))
      );

      let targetItem: MediaItem;
      if (existing) {
        const merged = mergeSeriesSeasons(existing.seasons, converted.seasons);
        const latest = merged.seasons.reduce(
          (m, s) => Math.max(m, s.episodes.reduce((em, e) => Math.max(em, e.number), 0)),
          existing.latestEpisodeNumber ?? 0
        );
        targetItem = {
          ...existing,
          posterUrl: existing.posterUrl || converted.posterUrl,
          backdropUrl: existing.backdropUrl || converted.backdropUrl,
          externalUrl: existing.externalUrl || converted.externalUrl,
          seasons: merged.seasons,
          latestEpisodeNumber: latest,
        };
        setCatalog((prev) => prev.map((it) => (it.id === existing.id ? targetItem : it)));
      } else {
        targetItem = converted;
        setCatalog((prev) => [converted, ...prev.filter((it) => it.id !== converted.id)]);
      }

      if (autoPlay) {
        handlePlayItemDirect(targetItem);
      } else {
        markItemSeen(targetItem.id);
        navigate({ type: 'detail', itemId: targetItem.id });
      }
    },
    [catalog, handlePlayItemDirect, markItemSeen, navigate]
  );

  const liveChannels = useMemo(
    () => catalog.filter((item) => item.category === 'live'),
    [catalog]
  );

  const handleSwitchLiveChannel = useCallback(
    (direction: 'next' | 'prev') => {
      if (!playerTarget?.item.isLive || liveChannels.length <= 1) return;
      const currentIdx = liveChannels.findIndex((ch) => ch.id === playerTarget.item.id);
      const nextIdx = getWrappedChannelIndex(currentIdx, liveChannels.length, direction);
      const nextChannel = liveChannels[nextIdx];
      if (!nextChannel) return;
      handlePlayItemDirect(nextChannel);
      showToast(`القناة: ${nextChannel.title}`);
    },
    [handlePlayItemDirect, liveChannels, playerTarget, showToast]
  );

  const handleProgressUpdate = useCallback(
    (currentTimeSec: number, durationSec: number, immediate = false) => {
      if (!playerTarget) return;

      if (authUser) {
        const now = Date.now();
        if (!immediate && now - lastCloudProgressSyncRef.current < 3500) return;
        lastCloudProgressSyncRef.current = now;
        void saveWatchProgressInFirestore(
          authUser.uid,
          {
            item: playerTarget.item,
            seasonNumber: playerTarget.seasonNumber,
            episodeId: playerTarget.episode.id,
            episodeNumber: playerTarget.episode.number,
            currentTimeSec,
            durationSec,
          },
          settings
        );
      } else {
        setLocalWatchProgress((prev) => {
          const filtered = prev.filter((p) => p.itemId !== playerTarget.item.id);
          return [
            {
              itemId: playerTarget.item.id,
              seasonNumber: playerTarget.seasonNumber,
              episodeId: playerTarget.episode.id,
              episodeNumber: playerTarget.episode.number,
              currentTimeSec,
              durationSec,
              updatedAt: Date.now(),
            },
            ...filtered,
          ];
        });
      }
    },
    [authUser, playerTarget, setLocalWatchProgress, settings]
  );

  const handleToggleFavorite = useCallback(
    (itemId: string) => {
      const item = catalog.find((i) => i.id === itemId);
      const exists = favorites.includes(itemId);

      if (authUser) {
        if (exists) {
          void removeFavoriteInFirestore(authUser.uid, itemId).then(() => {
            showToast('تمت الإزالة من المفضلة');
          });
        } else if (item) {
          const latest = item.category === 'series' ? getLatestEpisodeNumber(item) : 0;
          void addFavoriteInFirestore(authUser.uid, item, latest, settings).then(() => {
            showToast('تمت الإضافة إلى المفضلة وحفظها في حسابك');
          });
        }
        return;
      }

      setLocalFavorites((prev) => {
        if (!exists && item && item.category === 'series') {
          const latest = getLatestEpisodeNumber(item);
          if (latest > 0) {
            setLocalSeenEpisodes((sPrev) => ({ ...sPrev, [itemId]: latest }));
          }
        }
        showToast(
          exists
            ? 'تمت الإزالة من المفضلة'
            : 'تمت الإضافة إلى المفضلة — ستصلك تنبيهات الحلقات الجديدة'
        );
        return exists ? prev.filter((id) => id !== itemId) : [...prev, itemId];
      });
    },
    [authUser, catalog, favorites, setLocalFavorites, setLocalSeenEpisodes, settings, showToast]
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings((prev) => ({ ...prev, ...patch }));
      if (authUser) {
        const cloudPatch: Parameters<typeof updateUserProfilePatch>[1] = {};
        if (patch.themeMode) cloudPatch.themeMode = patch.themeMode;
        if (patch.fontFamily) cloudPatch.fontFamily = patch.fontFamily;
        if (typeof patch.parentalControl === 'boolean') {
          cloudPatch.parentalControl = patch.parentalControl;
        }
        if (Object.keys(cloudPatch).length > 0) {
          void updateUserProfilePatch(authUser.uid, cloudPatch);
        }
      }
      if (patch.themeMode) {
        showToast(
          patch.themeMode === 'night' ? 'تم تفعيل الوضع الليلي' : 'تم تفعيل الوضع النهاري'
        );
      } else if (patch.fontFamily) {
        showToast('تم تحديث الخط العربي');
      } else if (patch.tvMode) {
        showToast(
          patch.tvMode === 'on'
            ? 'تم تفعيل وضع شاشة التلفاز'
            : patch.tvMode === 'off'
              ? 'تم إيقاف وضع التلفاز اليدوي'
              : 'تم ضبط وضع التلفاز على التلقائي'
        );
      }
    },
    [authUser, setSettings, showToast]
  );

  const handleGoogleSignIn = useCallback(async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      const user = await signInWithGoogle();
      await ensureUserProfile(user, settings);
      showToast('تم تسجيل الدخول وربط حسابك بنجاح');
    } catch (err) {
      setAuthError(mapFirebaseAuthErrorArabic(err));
    } finally {
      setAuthBusy(false);
    }
  }, [settings, showToast]);

  const handleEmailSignUp = useCallback(
    async (input: { displayName: string; email: string; password: string }): Promise<boolean> => {
      setAuthError(null);
      const validated = validateSignUpInput(input);
      if (!validated.ok) {
        setAuthError(validated.error);
        return false;
      }

      setAuthBusy(true);
      pendingSignUpNameRef.current = validated.data.displayName;
      try {
        const user = await signUpWithEmailPassword(
          validated.data.displayName,
          validated.data.email,
          validated.data.password
        );
        await ensureUserProfile(user, settings, validated.data.displayName);
        setSettings((prev) => ({ ...prev, userName: validated.data.displayName }));
        showToast('تم إنشاء حسابك وحفظ بياناتك بنجاح');
        return true;
      } catch (err) {
        pendingSignUpNameRef.current = null;
        setAuthError(mapFirebaseAuthErrorArabic(err));
        return false;
      } finally {
        pendingSignUpNameRef.current = null;
        setAuthBusy(false);
      }
    },
    [setSettings, settings, showToast]
  );

  const handleEmailSignIn = useCallback(
    async (input: { email: string; password: string }): Promise<boolean> => {
      setAuthError(null);
      const validated = validateSignInInput(input);
      if (!validated.ok) {
        setAuthError(validated.error);
        return false;
      }

      setAuthBusy(true);
      try {
        const user = await signInWithEmailPassword(validated.data.email, validated.data.password);
        await ensureUserProfile(user, settings);
        showToast('مرحباً بعودتك! تم تسجيل الدخول بنجاح');
        return true;
      } catch (err) {
        setAuthError(mapFirebaseAuthErrorArabic(err));
        return false;
      } finally {
        setAuthBusy(false);
      }
    },
    [settings, showToast]
  );

  const handlePasswordReset = useCallback(
    async (rawEmail: string): Promise<boolean> => {
      setAuthError(null);
      const validated = validateEmailAddress(rawEmail);
      if (!validated.ok) {
        setAuthError(validated.error);
        return false;
      }

      setAuthBusy(true);
      try {
        await resetUserPassword(validated.data);
        showToast('تم إرسال رابط استعادة كلمة المرور');
        return true;
      } catch (err) {
        setAuthError(mapFirebaseAuthErrorArabic(err));
        return false;
      } finally {
        setAuthBusy(false);
      }
    },
    [showToast]
  );

  const handleUpdateDisplayName = useCallback(
    async (nextName: string) => {
      setSettings((prev) => ({ ...prev, userName: nextName }));
      if (authUser) {
        await Promise.all([
          updateProfile(authUser, { displayName: nextName }).catch(() => undefined),
          updateUserProfilePatch(authUser.uid, { displayName: nextName }),
        ]);
      }
      showToast('تم تحديث اسم الحساب');
    },
    [authUser, setSettings, showToast]
  );

  const handleLogoutConfirmed = useCallback(async () => {
    await signOutUser();
    setSettings((prev) => ({ ...prev, userName: DEFAULT_SETTINGS.userName }));
    showToast('تم تسجيل الخروج بنجاح');
    handleNavigateHome();
  }, [handleNavigateHome, setSettings, showToast]);

  const activeDetailItem =
    screen.type === 'detail'
      ? catalog.find((i) => i.id === screen.itemId) || catalog[0] || MOCK_CATALOG[0]
      : null;

  const showLiveUpdateModal = shouldShowUpdateModal(
    activeRelease,
    APP_CURRENT_VERSION,
    dismissedUpdateVersion
  );
  const modalRelease = previewRelease || (showLiveUpdateModal ? activeRelease : null);
  const heroBackdrop = catalog.find((i) => i.backdropUrl || i.posterUrl)?.backdropUrl || catalog.find((i) => i.posterUrl)?.posterUrl;

  if (screen.type === 'admin') {
    return (
      <div className="min-h-screen bg-[#090F15] text-[#DDE3EC]">
        <AdminDashboardView
          authUser={authUser}
          isAdmin={isAdmin}
          catalog={catalog}
          isSyncing={isSyncing}
          onSyncSources={() => void syncSources(true)}
          onSeriesImported={(record) => {
            setCatalog((prev) => {
              const targetKey = makeSeriesLookupKey(record.title);
              const idx = prev.findIndex(
                (item) =>
                  item.category === 'series' &&
                  makeSeriesLookupKey(item.title) === targetKey
              );
              if (idx >= 0) {
                const existing = prev[idx];
                const merged = mergeSeriesSeasons(existing.seasons, record.seasons);
                const latest = merged.seasons.reduce(
                  (m, s) => Math.max(m, s.episodes.reduce((em, e) => Math.max(em, e.number), 0)),
                  existing.latestEpisodeNumber ?? 0
                );
                const next = [...prev];
                next[idx] = {
                  ...existing,
                  posterUrl: existing.posterUrl || record.posterUrl,
                  backdropUrl: existing.backdropUrl || record.posterUrl,
                  seasons: merged.seasons,
                  latestEpisodeNumber: latest,
                };
                return next;
              }
              return [record, ...prev];
            });
          }}
          onPreviewUpdate={(rel) => setPreviewRelease(rel)}
          onOpenSection={(section) => handleNavigateSection(section)}
          onExitToApp={handleNavigateHome}
          onAnnouncementsChanged={setAnnouncements}
          onActiveReleaseChanged={setActiveRelease}
          onToast={showToast}
        />

        {previewRelease && (
          <AppUpdateModal
            release={previewRelease}
            backdropUrl={heroBackdrop}
            previewMode
            onDismiss={() => setPreviewRelease(null)}
          />
        )}

        {toastMsg && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-full surface-panel text-sm font-bold text-ink whitespace-nowrap shadow-2xl"
          >
            {toastMsg}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="tv-ambient-bg tv-safe-frame min-h-screen flex overflow-x-clip">
      {/* Right-Hand Frosted-Glass TV Navigation Rail (RTL Start) */}
      <SideRailDock
        screen={screen}
        isAdmin={isAdmin}
        onNavigateHome={handleNavigateHome}
        onNavigateSection={handleNavigateSection}
        onNavigateSettings={() => navigate({ type: 'settings' })}
        onNavigateAdmin={() => navigate({ type: 'admin' })}
      />

      {/* Main TV Stage */}
      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          screen={screen}
          userName={settings.userName}
          authUser={authUser}
          catalog={catalog}
          searchOpen={searchOpen}
          searchQuery={searchQuery}
          favoriteUpdates={favoriteUpdates}
          announcements={announcements}
          onNavigateHome={handleNavigateHome}
          onNavigateSection={handleNavigateSection}
          onNavigateSettings={() => navigate({ type: 'settings' })}
          onOpenDetail={(id) => {
            const hit = catalog.find((i) => i.id === id);
            if (hit?.category === 'live') {
              handlePlayItemDirect(hit);
            } else {
              handleOpenDetail(id);
            }
          }}
          onMarkAllUpdatesRead={markAllUpdatesRead}
          onToggleSearch={() => setSearchOpen((o) => !o)}
          onSearchChange={(q) => {
            setSearchQuery(q);
            if (q.trim() && !(screen.type === 'section' && screen.section === 'search')) {
              navigate({ type: 'section', section: 'search' });
            }
          }}
          onSearchSubmit={() => {
            navigate({ type: 'section', section: 'search' });
          }}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 min-w-0">
          {screen.type === 'home' && (
            <HomeView
              items={catalog}
              watchProgress={watchProgress}
              favoriteIds={favorites}
              updatedFavoriteIds={updatedFavoriteIds}
              onOpenDetail={handleOpenDetail}
              onPlayItem={handlePlayItemDirect}
              onOpenSection={handleNavigateSection}
              onGlobalSearch={(q) => {
                setSearchQuery(q);
                setSearchOpen(false);
                navigate({ type: 'section', section: 'search' });
              }}
            />
          )}

          {screen.type === 'section' && (
            <SectionView
              section={screen.section}
              items={catalog}
              watchProgress={watchProgress}
              updatedFavoriteIds={updatedFavoriteIds}
              searchQuery={searchQuery}
              initialGenre={screen.initialGenre}
              onOpenDetail={(id) => handleOpenDetail(id)}
              onPlayItem={(item) => handlePlayItemDirect(item)}
              onSearchQueryUpdate={(q) => setSearchQuery(q)}
              onOpenExternalItem={handleOpenExternalSearchResult}
              onClearSearch={() => {
                setSearchQuery('');
                setSearchOpen(false);
              }}
            />
          )}

          {screen.type === 'detail' && activeDetailItem && (
            <DetailView
              item={activeDetailItem}
              catalog={catalog}
              watchProgress={watchProgress}
              updatedFavoriteIds={updatedFavoriteIds}
              initialSeasonNumber={screen.seasonNumber}
              initialEpisodeId={screen.episodeId}
              isFavorite={favorites.includes(activeDetailItem.id)}
              onToggleFavorite={handleToggleFavorite}
              onEpisodesLoaded={handleEpisodesLoaded}
              onPlayEpisode={handlePlayEpisode}
              onOpenRelated={(id) => handleOpenDetail(id)}
              onBack={goBack}
            />
          )}

          {screen.type === 'settings' && (
            <SettingsView
              settings={settings}
              authUser={authUser}
              authReady={authReady}
              authBusy={authBusy}
              authError={authError}
              favoritesCount={favorites.length}
              watchHistoryCount={watchProgress.length}
              sourceResults={sourceResults}
              isSyncing={isSyncing}
              onGoogleSignIn={handleGoogleSignIn}
              onEmailSignUp={handleEmailSignUp}
              onEmailSignIn={handleEmailSignIn}
              onPasswordReset={handlePasswordReset}
              onClearAuthError={() => setAuthError(null)}
              onUpdateDisplayName={handleUpdateDisplayName}
              onUpdateSettings={handleUpdateSettings}
              onSyncSources={() => void syncSources(true)}
              onBack={goBack}
              onLogoutConfirmed={handleLogoutConfirmed}
              isAdmin={isAdmin}
              onOpenAdmin={() => navigate({ type: 'admin' })}
            />
          )}
        </main>
      </div>

      {showSplash && (
        <SplashScreen ready={!isSyncing && catalog.length > 0} onEnter={dismissSplash} />
      )}

      {playerTarget && (
        <VideoPlayerModal
          target={playerTarget}
          onProgressUpdate={handleProgressUpdate}
          onSwitchEpisode={(ep) => {
            lastCloudProgressSyncRef.current = 0;
            handlePlayEpisode(playerTarget.item, playerTarget.seasonNumber, ep);
          }}
          onSwitchLiveChannel={playerTarget.item.isLive ? handleSwitchLiveChannel : undefined}
          onClose={() => {
            lastCloudProgressSyncRef.current = 0;
            setPlayerTarget(null);
          }}
        />
      )}

      {modalRelease && !showSplash && (
        <AppUpdateModal
          release={modalRelease}
          backdropUrl={heroBackdrop}
          previewMode={Boolean(previewRelease)}
          onDismiss={() => {
            if (previewRelease) {
              setPreviewRelease(null);
            } else if (activeRelease) {
              setDismissedUpdateVersion(activeRelease.version);
            }
          }}
        />
      )}

      <OfflineIndicator />

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-full surface-panel text-sm font-bold text-ink whitespace-nowrap shadow-2xl"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
