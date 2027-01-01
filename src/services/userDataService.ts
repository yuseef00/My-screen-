import type { User } from 'firebase/auth';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isOfflineFirestoreError,
  OperationType,
} from '../firebase';
import { calculateProgressPercent } from '../utils/catalogLogic';
import type {
  AppSettings,
  FontFamilyId,
  MediaItem,
  ThemeModeId,
  WatchProgressEntry,
} from '../types/media';

export interface CloudUserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  themeMode: ThemeModeId;
  fontFamily: FontFamilyId;
  parentalControl: boolean;
}

const ensuredProfiles = new Set<string>();
const inFlightProfileEnsures = new Map<string, Promise<CloudUserProfile>>();

export function toSafeFirestoreId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || 'item';
}

function clampString(val: string, maxLen: number, fallback: string): string {
  const trimmed = (val || '').trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function safeOptionalPoster(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 600) return undefined;
  return trimmed;
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signUpWithEmailPassword(
  displayName: string,
  email: string,
  password: string
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(cred.user, { displayName });
  return cred.user;
}

export async function signInWithEmailPassword(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailPasswordHelper(email, password);
  return cred;
}

async function signInWithEmailPasswordHelper(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function resetUserPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email);
}

export async function signOutUser(): Promise<void> {
  ensuredProfiles.clear();
  await signOut(auth);
}

export async function ensureUserProfile(
  user: User,
  localSettings: AppSettings,
  overrideDisplayName?: string
): Promise<CloudUserProfile> {
  const uid = user.uid;
  const existingPromise = inFlightProfileEnsures.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async (): Promise<CloudUserProfile> => {
    const path = `users/${uid}`;
    const ref = doc(db, 'users', uid);

    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        ensuredProfiles.add(uid);
        const data = snap.data();
        return {
          uid,
          displayName: String(data.displayName || overrideDisplayName || user.displayName || 'مستخدم شاشتي'),
          email: String(data.email || user.email || ''),
          photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
          themeMode: data.themeMode === 'day' ? 'day' : 'night',
          fontFamily: data.fontFamily === 'tajawal' ? 'tajawal' : 'cairo',
          parentalControl: typeof data.parentalControl === 'boolean' ? data.parentalControl : true,
        };
      }

      const displayName = clampString(
        overrideDisplayName || user.displayName || localSettings.userName || 'مستخدم شاشتي',
        80,
        'مستخدم شاشتي'
      );
      const email = clampString(
        (user.email || `${uid}@shashty.app`).toLowerCase(),
        160,
        'user@shashty.app'
      );
      const photoURL = safeOptionalPoster(user.photoURL ?? undefined);

      const payload: Record<string, unknown> = {
        uid,
        displayName,
        email,
        themeMode: localSettings.themeMode === 'day' ? 'day' : 'night',
        fontFamily: localSettings.fontFamily === 'tajawal' ? 'tajawal' : 'cairo',
        parentalControl: Boolean(localSettings.parentalControl),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photoURL) {
        payload.photoURL = photoURL;
      }

      await setDoc(ref, payload);
      ensuredProfiles.add(uid);

      return {
        uid,
        displayName,
        email,
        photoURL,
        themeMode: localSettings.themeMode === 'day' ? 'day' : 'night',
        fontFamily: localSettings.fontFamily === 'tajawal' ? 'tajawal' : 'cairo',
        parentalControl: Boolean(localSettings.parentalControl),
      };
    } catch (error) {
      if (isOfflineFirestoreError(error)) {
        const displayName = clampString(
          overrideDisplayName || user.displayName || localSettings.userName || 'مستخدم شاشتي',
          80,
          'مستخدم شاشتي'
        );
        const email = clampString(
          (user.email || `${uid}@shashty.app`).toLowerCase(),
          160,
          'user@shashty.app'
        );
        return {
          uid,
          displayName,
          email,
          photoURL: safeOptionalPoster(user.photoURL ?? undefined),
          themeMode: localSettings.themeMode === 'day' ? 'day' : 'night',
          fontFamily: localSettings.fontFamily === 'tajawal' ? 'tajawal' : 'cairo',
          parentalControl: Boolean(localSettings.parentalControl),
        };
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    } finally {
      inFlightProfileEnsures.delete(uid);
    }
  })();

  inFlightProfileEnsures.set(uid, run);
  return run;
}

export async function updateUserProfilePatch(
  uid: string,
  patch: Partial<{
    displayName: string;
    themeMode: ThemeModeId;
    fontFamily: FontFamilyId;
    parentalControl: boolean;
  }>
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const updateBody: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (typeof patch.displayName === 'string') {
    updateBody.displayName = clampString(patch.displayName, 80, 'مستخدم شاشتي');
  }
  if (patch.themeMode === 'night' || patch.themeMode === 'day') {
    updateBody.themeMode = patch.themeMode;
  }
  if (patch.fontFamily === 'cairo' || patch.fontFamily === 'tajawal') {
    updateBody.fontFamily = patch.fontFamily;
  }
  if (typeof patch.parentalControl === 'boolean') {
    updateBody.parentalControl = patch.parentalControl;
  }

  try {
    await updateDoc(ref, updateBody);
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onProfile: (profile: CloudUserProfile) => void
): () => void {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) return;
      ensuredProfiles.add(uid);
      const data = snap.data();
      onProfile({
        uid,
        displayName: String(data.displayName || 'مستخدم شاشتي'),
        email: String(data.email || ''),
        photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
        themeMode: data.themeMode === 'day' ? 'day' : 'night',
        fontFamily: data.fontFamily === 'tajawal' ? 'tajawal' : 'cairo',
        parentalControl: typeof data.parentalControl === 'boolean' ? data.parentalControl : true,
      });
    },
    (error) => {
      if (isOfflineFirestoreError(error)) return;
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeUserFavorites(
  uid: string,
  onData: (favoriteIds: string[], seenMap: Record<string, number>) => void
): () => void {
  const path = `users/${uid}/favorites`;
  const q = query(collection(db, 'users', uid, 'favorites'), where('userId', '==', uid), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const ids: string[] = [];
      const seenMap: Record<string, number> = {};
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        const itemId = String(d.itemId || docSnap.id);
        ids.push(itemId);
        if (typeof d.lastSeenEpisode === 'number' && Number.isFinite(d.lastSeenEpisode)) {
          seenMap[itemId] = Math.max(0, Math.floor(d.lastSeenEpisode));
        }
      }
      onData(ids, seenMap);
    },
    (error) => {
      if (isOfflineFirestoreError(error)) return;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function addFavoriteInFirestore(
  uid: string,
  item: MediaItem,
  lastSeenEpisode: number,
  fallbackSettings: AppSettings
): Promise<void> {
  if (!ensuredProfiles.has(uid) && auth.currentUser) {
    await ensureUserProfile(auth.currentUser, fallbackSettings);
  }
  const safeId = toSafeFirestoreId(item.id);
  const path = `users/${uid}/favorites/${safeId}`;
  const ref = doc(db, 'users', uid, 'favorites', safeId);

  const payload: Record<string, unknown> = {
    userId: uid,
    itemId: safeId,
    title: clampString(item.title, 180, 'عمل بدون عنوان'),
    category: item.category,
    lastSeenEpisode: Math.max(0, Math.min(5000, Math.floor(lastSeenEpisode || 0))),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const poster = safeOptionalPoster(item.posterUrl);
  if (poster) {
    payload.posterUrl = poster;
  }

  try {
    await setDoc(ref, payload);
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateFavoriteSeenInFirestore(
  uid: string,
  itemId: string,
  lastSeenEpisode: number
): Promise<void> {
  const safeId = toSafeFirestoreId(itemId);
  const path = `users/${uid}/favorites/${safeId}`;
  const ref = doc(db, 'users', uid, 'favorites', safeId);
  try {
    await updateDoc(ref, {
      lastSeenEpisode: Math.max(0, Math.min(5000, Math.floor(lastSeenEpisode || 0))),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if item is not currently in favorites
  }
}

export async function removeFavoriteInFirestore(uid: string, itemId: string): Promise<void> {
  const safeId = toSafeFirestoreId(itemId);
  const path = `users/${uid}/favorites/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'favorites', safeId));
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function toMillis(ts: unknown): number {
  if (ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return Date.now();
}

export function subscribeUserWatchProgress(
  uid: string,
  onData: (entries: WatchProgressEntry[]) => void
): () => void {
  const path = `users/${uid}/watchProgress`;
  const q = query(
    collection(db, 'users', uid, 'watchProgress'),
    where('userId', '==', uid),
    limit(50)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const entries: WatchProgressEntry[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          itemId: String(d.itemId || docSnap.id),
          seasonNumber: Math.max(1, Number(d.seasonNumber || 1)),
          episodeId: String(d.episodeId || ''),
          episodeNumber: typeof d.episodeNumber === 'number' ? d.episodeNumber : undefined,
          currentTimeSec: Number(d.currentTimeSec || 0),
          durationSec: Math.max(1, Number(d.durationSec || 60)),
          updatedAt: toMillis(d.updatedAt),
        };
      });
      entries.sort((a, b) => b.updatedAt - a.updatedAt);
      onData(entries);
    },
    (error) => {
      if (isOfflineFirestoreError(error)) return;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveWatchProgressInFirestore(
  uid: string,
  params: {
    item: MediaItem;
    seasonNumber: number;
    episodeId: string;
    episodeNumber: number;
    currentTimeSec: number;
    durationSec: number;
  },
  fallbackSettings: AppSettings
): Promise<void> {
  if (!ensuredProfiles.has(uid) && auth.currentUser) {
    await ensureUserProfile(auth.currentUser, fallbackSettings);
  }

  const safeId = toSafeFirestoreId(params.item.id);
  const path = `users/${uid}/watchProgress/${safeId}`;
  const ref = doc(db, 'users', uid, 'watchProgress', safeId);

  const safeDuration = Math.max(1, Math.min(86400, Number(params.durationSec) || 60));
  const safeCurrent = Math.max(0, Math.min(safeDuration, Number(params.currentTimeSec) || 0));
  const progressPercent = calculateProgressPercent(safeCurrent, safeDuration);
  const poster = safeOptionalPoster(params.item.posterUrl || params.item.backdropUrl);

  const commonFields: Record<string, unknown> = {
    seasonNumber: Math.max(1, Math.min(100, Math.floor(params.seasonNumber || 1))),
    episodeId: clampString(params.episodeId, 140, 'ep-1'),
    episodeNumber: Math.max(0, Math.min(5000, Math.floor(params.episodeNumber || 1))),
    title: clampString(params.item.title, 180, 'عمل مشاهد'),
    currentTimeSec: safeCurrent,
    durationSec: safeDuration,
    progressPercent: Math.max(0, Math.min(100, Math.round(progressPercent))),
    updatedAt: serverTimestamp(),
  };
  if (poster) {
    commonFields.posterUrl = poster;
  }

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, commonFields);
    } else {
      await setDoc(ref, {
        userId: uid,
        itemId: safeId,
        ...commonFields,
      });
    }
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
