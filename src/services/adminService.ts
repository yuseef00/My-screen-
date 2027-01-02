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

export type SourceHealthStatusClient = 'healthy' | 'degraded' | 'changed' | 'blocked' | 'offline';

export interface SourceDriftReportClient {
  source: 'krmze' | 'krmzi' | 'lazora' | 'larozaa';
  label: string;
  defaultHost: string;
  activeHost: string;
  status: SourceHealthStatusClient;
  itemCount: number;
  posterCoverage: number;
  feedsTotal: number;
  feedsOk: number;
  feedsBlocked: number;
  feedsRedirected: number;
  usedFallbackParser: boolean;
  usedStaleCache: boolean;
  detectedRedirectHost?: string;
  lastCheckedAt: number;
  latencyMs: number;
  signatureHash?: string;
  previousSignatureHash?: string;
  changes: string[];
}

export interface SourceHealthSummaryClient {
  ok: boolean;
  checkedAt: number;
  totalSources: number;
  healthyCount: number;
  degradedCount: number;
  changedCount: number;
  blockedCount: number;
  offlineCount: number;
  hasAnyDrift: boolean;
  reports: SourceDriftReportClient[];
}

export interface SourceMirrorConfigRecord {
  sourceId: 'krmze' | 'krmzi' | 'lazora' | 'larozaa';
  mirrorHost: string;
  enabled: boolean;
  notes: string;
  updatedBy: string;
  updatedAtMs: number;
}

const VALID_SOURCE_IDS = new Set(['krmze', 'krmzi', 'lazora', 'larozaa']);
const MIRROR_HOST_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

export function normalizeClientMirrorHost(raw: string): string | null {
  let candidate = raw.trim().toLowerCase();
  if (!candidate) return '';
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      if (parsed.username || parsed.password || parsed.port) return null;
      if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) return null;
      candidate = parsed.hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  candidate = candidate.replace(/\.+$/, '');
  if (!candidate || candidate.length > 253) return null;
  if (candidate === 'localhost' || /\.(local|internal|lan|arpa|localhost|invalid|test|example)$/.test(candidate)) {
    return null;
  }
  if (/^\d+(?:\.\d+){1,3}$/.test(candidate)) return null;
  if (!MIRROR_HOST_RE.test(candidate)) return null;
  return candidate;
}

export async function fetchSourceConfigs(): Promise<Record<string, SourceMirrorConfigRecord>> {
  const result: Record<string, SourceMirrorConfigRecord> = {};
  try {
    const snap = await getDocs(
      query(collection(db, 'sourceConfigs'), limit(10))
    );
    for (const d of snap.docs) {
      if (!VALID_SOURCE_IDS.has(d.id)) continue;
      const data = d.data() as Record<string, unknown>;
      result[d.id] = {
        sourceId: d.id as SourceMirrorConfigRecord['sourceId'],
        mirrorHost: typeof data.mirrorHost === 'string' ? data.mirrorHost : '',
        enabled: data.enabled !== false,
        notes: typeof data.notes === 'string' ? data.notes : '',
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
        updatedAtMs: toMs(data.updatedAt),
      };
    }
  } catch {
    // Public/admin fallback: silently use adapter defaults if offline or rules not yet deployed
  }
  return result;
}

export async function fetchEnabledSourceMirrors(): Promise<Partial<Record<'krmze' | 'krmzi' | 'lazora' | 'larozaa', { mirrorHost: string; enabled: boolean }>>> {
  const result: Partial<Record<'krmze' | 'krmzi' | 'lazora' | 'larozaa', { mirrorHost: string; enabled: boolean }>> = {};
  try {
    const snap = await getDocs(
      query(collection(db, 'sourceConfigs'), where('enabled', '==', true), limit(10))
    );
    for (const d of snap.docs) {
      if (!VALID_SOURCE_IDS.has(d.id)) continue;
      const data = d.data() as Record<string, unknown>;
      result[d.id as 'krmze' | 'krmzi' | 'lazora' | 'larozaa'] = {
        mirrorHost: typeof data.mirrorHost === 'string' ? data.mirrorHost : '',
        enabled: data.enabled !== false,
      };
    }
  } catch {
    // Ignore when offline or before rules deploy
  }
  return result;
}

export async function saveSourceMirrorConfig(
  uid: string,
  input: {
    sourceId: SourceMirrorConfigRecord['sourceId'];
    mirrorHost: string;
    enabled: boolean;
    notes?: string;
  }
): Promise<{ ok: true; config: SourceMirrorConfigRecord } | { ok: false; error: string }> {
  if (!VALID_SOURCE_IDS.has(input.sourceId)) {
    return { ok: false, error: 'معرّف المصدر غير صالح.' };
  }
  const normalizedHost = normalizeClientMirrorHost(input.mirrorHost);
  if (normalizedHost === null) {
    return { ok: false, error: 'صيغة النطاق غير صالحة. أدخل نطاقاً فقط مثل example.com بدون مسار.' };
  }
  const notes = (input.notes || '').trim().slice(0, 240);
  try {
    const ref = doc(db, 'sourceConfigs', input.sourceId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        mirrorHost: normalizedHost,
        enabled: input.enabled,
        notes,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        sourceId: input.sourceId,
        mirrorHost: normalizedHost,
        enabled: input.enabled,
        notes,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }
    return {
      ok: true,
      config: {
        sourceId: input.sourceId,
        mirrorHost: normalizedHost,
        enabled: input.enabled,
        notes,
        updatedBy: uid,
        updatedAtMs: Date.now(),
      },
    };
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      return { ok: false, error: 'تعذّر الحفظ. تحقق من الاتصال بالإنترنت.' };
    }
    handleFirestoreError(err, OperationType.WRITE, `sourceConfigs/${input.sourceId}`);
  }
}

export async function fetchSourcesHealthSummary(
  apiBaseUrl: string,
  probe = false
): Promise<SourceHealthSummaryClient | null> {
  try {
    const res = await fetch(`${apiBaseUrl}${probe ? '?probe=1' : ''}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<SourceHealthSummaryClient>;
    if (!data || !Array.isArray(data.reports)) return null;
    return {
      ok: Boolean(data.ok),
      checkedAt: typeof data.checkedAt === 'number' ? data.checkedAt : Date.now(),
      totalSources: typeof data.totalSources === 'number' ? data.totalSources : data.reports.length,
      healthyCount: typeof data.healthyCount === 'number' ? data.healthyCount : 0,
      degradedCount: typeof data.degradedCount === 'number' ? data.degradedCount : 0,
      changedCount: typeof data.changedCount === 'number' ? data.changedCount : 0,
      blockedCount: typeof data.blockedCount === 'number' ? data.blockedCount : 0,
      offlineCount: typeof data.offlineCount === 'number' ? data.offlineCount : 0,
      hasAnyDrift: Boolean(data.hasAnyDrift),
      reports: data.reports,
    };
  } catch {
    return null;
  }
}
