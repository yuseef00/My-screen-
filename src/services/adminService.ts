import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { db, handleFirestoreError, isOfflineFirestoreError, OperationType } from '../firebase';
import {
  ANNOUNCEMENT_MESSAGE_MAX_LENGTH,
  ANNOUNCEMENT_TITLE_MAX_LENGTH,
  isBootstrappedAdminEmail,
  validateReleaseInput,
  type AnnouncementRecord,
  type AppReleaseRecord,
  type ReleaseFormInput,
} from '../utils/appUpdates';

export interface SubscriberSummary {
  uid: string;
  displayName: string;
  email: string;
  themeMode: 'night' | 'day';
  updatedAtMs: number;
}

function toMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function mapRelease(id: string, data: Record<string, unknown>): AppReleaseRecord {
  return {
    id,
    version: typeof data.version === 'string' ? data.version : id,
    isMandatory: Boolean(data.isMandatory),
    downloadUrl: typeof data.downloadUrl === 'string' ? data.downloadUrl : '',
    notes: typeof data.notes === 'string' ? data.notes : '',
    isActive: Boolean(data.isActive),
    publishedBy: typeof data.publishedBy === 'string' ? data.publishedBy : '',
    createdAtMs: toMs(data.createdAt),
    updatedAtMs: toMs(data.updatedAt),
  };
}

function mapAnnouncement(id: string, data: Record<string, unknown>): AnnouncementRecord {
  const levelRaw = data.level;
  const level: AnnouncementRecord['level'] =
    levelRaw === 'warning' || levelRaw === 'update' ? levelRaw : 'info';
  return {
    id,
    title: typeof data.title === 'string' ? data.title : '',
    message: typeof data.message === 'string' ? data.message : '',
    level,
    isActive: Boolean(data.isActive),
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : '',
    createdAtMs: toMs(data.createdAt),
  };
}

export async function checkUserIsAdmin(user: FirebaseUser | null): Promise<boolean> {
  if (!user) return false;
  if (isBootstrappedAdminEmail(user.email, user.emailVerified)) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function fetchAppReleases(): Promise<AppReleaseRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'appReleases'), limit(25)));
    const list = snap.docs.map((d) => mapRelease(d.id, d.data() as Record<string, unknown>));
    return list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (err) {
    if (isOfflineFirestoreError(err)) return [];
    // Public read may fail silently before rules are deployed or offline; avoid crashing home screen.
    return [];
  }
}

export async function fetchActiveAppRelease(): Promise<AppReleaseRecord | null> {
  try {
    const snap = await getDocs(
      query(collection(db, 'appReleases'), where('isActive', '==', true), limit(5))
    );
    const list = snap.docs
      .map((d) => mapRelease(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return list[0] ?? null;
  } catch {
    return null;
  }
}

export async function publishAppRelease(
  uid: string,
  rawInput: ReleaseFormInput
): Promise<{ ok: true; release: AppReleaseRecord } | { ok: false; error: string }> {
  const validated = validateReleaseInput(rawInput);
  if (!validated.ok) return validated;

  const { id, version, isMandatory, downloadUrl, notes } = validated.data;
  try {
    const existingSnap = await getDocs(query(collection(db, 'appReleases'), limit(25)));
    const existingDoc = existingSnap.docs.find((d) => d.id === id);
    const batch = writeBatch(db);

    for (const d of existingSnap.docs) {
      if (d.id !== id && d.data().isActive === true) {
        batch.update(d.ref, {
          isActive: false,
          updatedAt: serverTimestamp(),
        });
      }
    }

    const targetRef = doc(db, 'appReleases', id);
    if (existingDoc) {
      batch.update(targetRef, {
        version,
        isMandatory,
        downloadUrl,
        notes,
        isActive: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(targetRef, {
        id,
        version,
        isMandatory,
        downloadUrl,
        notes,
        isActive: true,
        publishedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    const now = Date.now();
    return {
      ok: true,
      release: {
        id,
        version,
        isMandatory,
        downloadUrl,
        notes,
        isActive: true,
        publishedBy: uid,
        createdAtMs: now,
        updatedAtMs: now,
      },
    };
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      return { ok: false, error: 'تعذّر الاتصال بقاعدة البيانات. تحقق من الإنترنت وحاول مجدداً.' };
    }
    handleFirestoreError(err, OperationType.WRITE, `appReleases/${id}`);
  }
}

export async function activateAppRelease(releaseId: string): Promise<void> {
  try {
    const existingSnap = await getDocs(query(collection(db, 'appReleases'), limit(25)));
    const batch = writeBatch(db);
    for (const d of existingSnap.docs) {
      const shouldBeActive = d.id === releaseId;
      if (Boolean(d.data().isActive) !== shouldBeActive) {
        batch.update(d.ref, {
          isActive: shouldBeActive,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (err) {
    if (isOfflineFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.UPDATE, `appReleases/${releaseId}`);
  }
}

export async function deleteAppRelease(releaseId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'appReleases', releaseId));
  } catch (err) {
    if (isOfflineFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.DELETE, `appReleases/${releaseId}`);
  }
}

export async function fetchAnnouncements(): Promise<AnnouncementRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'announcements'), limit(20)));
    return snap.docs
      .map((d) => mapAnnouncement(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    if (isOfflineFirestoreError(err)) return [];
    return [];
  }
}

export async function fetchActiveAnnouncements(): Promise<AnnouncementRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'announcements'), where('isActive', '==', true), limit(10))
    );
    return snap.docs
      .map((d) => mapAnnouncement(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

export async function createAnnouncement(
  uid: string,
  input: { title: string; message: string; level: AnnouncementRecord['level'] }
): Promise<{ ok: true; announcement: AnnouncementRecord } | { ok: false; error: string }> {
  const title = input.title.trim().slice(0, ANNOUNCEMENT_TITLE_MAX_LENGTH);
  const message = input.message.trim().slice(0, ANNOUNCEMENT_MESSAGE_MAX_LENGTH);
  if (title.length < 2) {
    return { ok: false, error: 'يرجى إدخال عنوان واضح للإشعار.' };
  }
  if (message.length < 3) {
    return { ok: false, error: 'يرجى إدخال نص الإشعار.' };
  }
  const id = `ann-${Date.now().toString(36)}`;
  try {
    await setDoc(doc(db, 'announcements', id), {
      id,
      title,
      message,
      level: input.level,
      isActive: true,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      ok: true,
      announcement: {
        id,
        title,
        message,
        level: input.level,
        isActive: true,
        createdBy: uid,
        createdAtMs: Date.now(),
      },
    };
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      return { ok: false, error: 'تعذّر حفظ الإشعار في الوقت الحالي.' };
    }
    handleFirestoreError(err, OperationType.CREATE, `announcements/${id}`);
  }
}

export async function toggleAnnouncementActive(id: string, isActive: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'announcements', id), {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isOfflineFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.UPDATE, `announcements/${id}`);
  }
}

export async function deleteAnnouncement(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'announcements', id));
  } catch (err) {
    if (isOfflineFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.DELETE, `announcements/${id}`);
  }
}

export async function fetchSubscribersSummary(): Promise<SubscriberSummary[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          uid: d.id,
          displayName: typeof data.displayName === 'string' ? data.displayName : 'مستخدم شاشتي',
          email: typeof data.email === 'string' ? data.email : '',
          themeMode: data.themeMode === 'day' ? 'day' : 'night',
          updatedAtMs: toMs(data.updatedAt),
        } satisfies SubscriberSummary;
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (err) {
    if (isOfflineFirestoreError(err)) return [];
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}
