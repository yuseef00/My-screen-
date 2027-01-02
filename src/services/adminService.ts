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
import {
  formatSeasonLabelArabic,
  makeSeriesLookupKey,
  mergeSeriesSeasons,
} from '../utils/catalogLogic';
import type { Episode, MediaItem, Season, SourceId } from '../types/media';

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

export type CustomSourceTemplateType = 'auto' | 'larozaa' | 'krmze' | 'krmzi';

export interface CustomSourceDomainRecord {
  id: string;
  label: string;
  host: string;
  templateType: CustomSourceTemplateType;
  enabled: boolean;
  notes: string;
  createdBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

const VALID_CUSTOM_TEMPLATES = new Set<CustomSourceTemplateType>(['auto', 'larozaa', 'krmze', 'krmzi']);

function mapCustomSource(id: string, data: Record<string, unknown>): CustomSourceDomainRecord {
  const rawTpl = data.templateType as CustomSourceTemplateType;
  return {
    id,
    label: typeof data.label === 'string' ? data.label : id,
    host: typeof data.host === 'string' ? data.host : '',
    templateType: VALID_CUSTOM_TEMPLATES.has(rawTpl) ? rawTpl : 'auto',
    enabled: data.enabled !== false,
    notes: typeof data.notes === 'string' ? data.notes : '',
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : '',
    createdAtMs: toMs(data.createdAt),
    updatedAtMs: toMs(data.updatedAt),
  };
}

export async function fetchCustomSources(): Promise<CustomSourceDomainRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'customSources'), limit(20)));
    return snap.docs
      .map((d) => mapCustomSource(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch {
    return [];
  }
}

export async function fetchEnabledCustomSources(): Promise<CustomSourceDomainRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'customSources'), where('enabled', '==', true), limit(20))
    );
    return snap.docs.map((d) => mapCustomSource(d.id, d.data() as Record<string, unknown>));
  } catch {
    return [];
  }
}

export async function addCustomSourceDomain(
  uid: string,
  input: {
    label: string;
    host: string;
    templateType: CustomSourceTemplateType;
    notes?: string;
  }
): Promise<{ ok: true; source: CustomSourceDomainRecord } | { ok: false; error: string }> {
  const label = input.label.trim().slice(0, 80);
  if (label.length < 2) {
    return { ok: false, error: 'يرجى إدخال اسم واضح للمصدر (حرفين على الأقل).' };
  }
  const normalizedHost = normalizeClientMirrorHost(input.host);
  if (!normalizedHost) {
    return { ok: false, error: 'صيغة النطاق غير صالحة. أدخل نطاقاً فقط مثل example.com بدون مسار.' };
  }
  const templateType: CustomSourceTemplateType = VALID_CUSTOM_TEMPLATES.has(input.templateType)
    ? input.templateType
    : 'auto';
  const notes = (input.notes || '').trim().slice(0, 240);
  const slug = normalizedHost.replace(/[^a-z0-9]/g, '-').slice(0, 32).replace(/^-+|-+$/g, '') || 'site';
  const id = `cs-${slug}-${Date.now().toString(36).slice(-4)}`.slice(0, 48);

  try {
    await setDoc(doc(db, 'customSources', id), {
      id,
      label,
      host: normalizedHost,
      templateType,
      enabled: true,
      notes,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = Date.now();
    return {
      ok: true,
      source: {
        id,
        label,
        host: normalizedHost,
        templateType,
        enabled: true,
        notes,
        createdBy: uid,
        createdAtMs: now,
        updatedAtMs: now,
      },
    };
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      return { ok: false, error: 'تعذّر الحفظ. تحقق من الاتصال بالإنترنت.' };
    }
    handleFirestoreError(err, OperationType.CREATE, `customSources/${id}`);
  }
}

export async function toggleCustomSourceDomain(id: string, enabled: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'customSources', id), {
      enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isOfflineFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.UPDATE, `customSources/${id}`);
  }
}

export async function deleteCustomSourceDomain(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'customSources', id));
  } catch (err) {
    if (isOfflineFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.DELETE, `customSources/${id}`);
  }
}

export interface ImportedSeriesPayload {
  title: string;
  category: 'series' | 'movie';
  genre: string;
  year: number;
  posterUrl?: string;
  description?: string;
  source: SourceId;
  externalUrl?: string;
  seasons: Season[];
}

export interface ImportedSeriesRecord extends MediaItem {
  normalizedKey: string;
  seasonsCount: number;
  episodesCount: number;
  updatedAtMs: number;
}

function stableSeriesHash(key: string): string {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let h2 = 5381;
  for (let i = 0; i < key.length; i++) {
    h2 = ((h2 << 5) + h2 + key.charCodeAt(i)) >>> 0;
  }
  return `imp-${(h >>> 0).toString(36)}-${h2.toString(36)}`.slice(0, 48);
}

function sanitizeEpisodeForFirestore(ep: Episode, seasonNum: number): Record<string, unknown> {
  const obj: Record<string, unknown> = {
    id: (ep.id || `s${seasonNum}-ep-${ep.number}`).slice(0, 80),
    number: Math.max(1, Math.min(5000, Math.floor(ep.number))),
    title: (ep.title || `الحلقة ${ep.number}`).slice(0, 160),
    durationSec: Number.isFinite(ep.durationSec) ? Math.max(0, Math.min(86400, Math.round(ep.durationSec))) : 2520,
    durationLabel: (ep.durationLabel || '٤٢ د').slice(0, 24),
  };
  if (typeof ep.externalUrl === 'string' && ep.externalUrl.length > 0 && ep.externalUrl.length <= 500) {
    obj.externalUrl = ep.externalUrl;
  }
  if (typeof ep.thumbnail === 'string' && ep.thumbnail.length > 0 && ep.thumbnail.length <= 500) {
    obj.thumbnail = ep.thumbnail;
  }
  return obj;
}

function mapFirestoreSeasonEpisodes(rawList: unknown, seasonNumber: number): Episode[] {
  if (!Array.isArray(rawList)) return [];
  const out: Episode[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const num = Number(rec.number);
    if (!Number.isFinite(num) || num <= 0) continue;
    out.push({
      id: typeof rec.id === 'string' ? rec.id : `s${seasonNumber}-ep-${num}`,
      number: Math.floor(num),
      title: typeof rec.title === 'string' ? rec.title : `الحلقة ${num}`,
      description: `الحلقة ${num} متاحة للمشاهدة المباشرة.`,
      durationSec: typeof rec.durationSec === 'number' ? rec.durationSec : 2520,
      durationLabel: typeof rec.durationLabel === 'string' ? rec.durationLabel : '٤٢ د',
      externalUrl: typeof rec.externalUrl === 'string' ? rec.externalUrl : undefined,
      thumbnail: typeof rec.thumbnail === 'string' ? rec.thumbnail : undefined,
      subtitles: [],
    });
  }
  return out.sort((a, b) => a.number - b.number);
}

export async function fetchImportedSeriesCatalog(): Promise<ImportedSeriesRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'importedSeries'), limit(50)));
    if (snap.empty) return [];

    const records = await Promise.all(
      snap.docs.map(async (d) => {
        const data = d.data() as Record<string, unknown>;
        const seasonsSnap = await getDocs(
          query(collection(db, 'importedSeries', d.id, 'seasons'), limit(50))
        ).catch(() => null);

        const seasons: Season[] = [];
        if (seasonsSnap) {
          for (const sd of seasonsSnap.docs) {
            const sData = sd.data() as Record<string, unknown>;
            const sNum = Number(sData.seasonNumber) || 1;
            const episodes = mapFirestoreSeasonEpisodes(sData.episodes, sNum);
            if (episodes.length === 0) continue;
            seasons.push({
              number: sNum,
              label: typeof sData.label === 'string' ? sData.label : formatSeasonLabelArabic(sNum),
              episodes,
            });
          }
          seasons.sort((a, b) => a.number - b.number);
        }

        const sourceRaw = data.source as SourceId;
        const source: SourceId = VALID_SOURCE_IDS.has(sourceRaw) ? sourceRaw : 'larozaa';
        const posterUrl = typeof data.posterUrl === 'string' && data.posterUrl ? data.posterUrl : undefined;
        const totalEpisodes = seasons.reduce((acc, s) => acc + s.episodes.length, 0);
        const latestEp =
          typeof data.latestEpisodeNumber === 'number'
            ? data.latestEpisodeNumber
            : seasons.reduce(
                (m, s) => Math.max(m, s.episodes.reduce((em, e) => Math.max(em, e.number), 0)),
                0
              );

        return {
          id: d.id,
          normalizedKey: typeof data.normalizedKey === 'string' ? data.normalizedKey : makeSeriesLookupKey(String(data.title || d.id)),
          title: typeof data.title === 'string' ? data.title : d.id,
          category: data.category === 'movie' ? 'movie' : 'series',
          genre: typeof data.genre === 'string' ? data.genre : 'دراما عربية',
          year: typeof data.year === 'number' ? data.year : new Date().getFullYear(),
          rating: 8.6,
          viewsScore: 88,
          quality: 'عالية الدقة',
          durationLabel: '٤٢ د',
          durationSec: 2520,
          description: typeof data.description === 'string' ? data.description : 'مسلسل كامل الحلقات.',
          posterUrl,
          backdropUrl: posterUrl,
          posterTheme: { from: '#0B1622', via: '#122638', to: '#070D14', accent: '#4CD7F6', motif: 'city' },
          isTrending: true,
          isFeatured: false,
          source,
          externalUrl: typeof data.externalUrl === 'string' ? data.externalUrl : seasons[0]?.episodes[0]?.externalUrl,
          latestEpisodeNumber: latestEp,
          seasonsCount: seasons.length || Number(data.seasonsCount) || 1,
          episodesCount: totalEpisodes || Number(data.episodesCount) || 0,
          seasons,
          cast: [],
          updatedAtMs: toMs(data.updatedAt),
        } satisfies ImportedSeriesRecord;
      })
    );

    return records
      .filter((r) => r.seasons.length > 0)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch {
    return [];
  }
}

export async function saveOrMergeImportedSeries(
  uid: string,
  payload: ImportedSeriesPayload
): Promise<
  | {
      ok: true;
      mode: 'created' | 'merged';
      id: string;
      addedCount: number;
      totalSeasons: number;
      totalEpisodes: number;
      record: ImportedSeriesRecord;
    }
  | { ok: false; error: string }
> {
  const title = payload.title.trim().slice(0, 160);
  const normalizedKey = makeSeriesLookupKey(title).slice(0, 160);
  if (!title || !normalizedKey) {
    return { ok: false, error: 'اسم المسلسل غير صالح.' };
  }
  const incomingSeasons = payload.seasons
    .filter((s) => s.number >= 1 && s.number <= 50 && s.episodes.length > 0)
    .map((s) => ({
      number: s.number,
      label: (s.label || formatSeasonLabelArabic(s.number)).slice(0, 60),
      episodes: s.episodes.slice(0, 500),
    }));
  if (incomingSeasons.length === 0) {
    return { ok: false, error: 'لا توجد حلقات صالحة لحفظها.' };
  }

  const seriesId = stableSeriesHash(normalizedKey);
  const seriesRef = doc(db, 'importedSeries', seriesId);

  try {
    const existingSnap = await getDoc(seriesRef);
    let existingSeasons: Season[] = [];
    let isUpdate = false;
    let existingData: Record<string, unknown> | null = null;

    if (existingSnap.exists()) {
      isUpdate = true;
      existingData = existingSnap.data() as Record<string, unknown>;
      const seasonsSnap = await getDocs(
        query(collection(db, 'importedSeries', seriesId, 'seasons'), limit(50))
      );
      for (const sd of seasonsSnap.docs) {
        const sData = sd.data() as Record<string, unknown>;
        const sNum = Number(sData.seasonNumber) || 1;
        existingSeasons.push({
          number: sNum,
          label: typeof sData.label === 'string' ? sData.label : formatSeasonLabelArabic(sNum),
          episodes: mapFirestoreSeasonEpisodes(sData.episodes, sNum),
        });
      }
    }

    const merged = isUpdate
      ? mergeSeriesSeasons(existingSeasons, incomingSeasons)
      : {
          seasons: incomingSeasons,
          addedCount: incomingSeasons.reduce((acc, s) => acc + s.episodes.length, 0),
          updatedSeasons: incomingSeasons.length,
        };

    const totalEpisodes = merged.seasons.reduce((acc, s) => acc + s.episodes.length, 0);
    const totalSeasons = merged.seasons.length;
    const latestEp = merged.seasons.reduce(
      (m, s) => Math.max(m, s.episodes.reduce((em, e) => Math.max(em, e.number), 0)),
      0
    );
    const safePoster =
      payload.posterUrl && payload.posterUrl.length <= 600
        ? payload.posterUrl
        : typeof existingData?.posterUrl === 'string'
          ? existingData.posterUrl
          : undefined;
    const safeExternal =
      payload.externalUrl && payload.externalUrl.length <= 600
        ? payload.externalUrl
        : typeof existingData?.externalUrl === 'string'
          ? existingData.externalUrl
          : undefined;
    const safeGenre = (payload.genre || (existingData?.genre as string) || 'دراما عربية').slice(0, 60);
    const safeYear = Math.max(1950, Math.min(2035, Math.floor(payload.year || new Date().getFullYear())));
    const safeDesc = (
      payload.description ||
      `عمل درامي كامل يضم ${totalSeasons} مواسم و${totalEpisodes} حلقة.`
    ).slice(0, 800);
    const safeSource: SourceId = VALID_SOURCE_IDS.has(payload.source) ? payload.source : 'larozaa';

    const batch = writeBatch(db);
    const parentDoc: Record<string, unknown> = {
      id: seriesId,
      title,
      normalizedKey,
      category: payload.category === 'movie' ? 'movie' : 'series',
      genre: safeGenre,
      year: safeYear,
      source: safeSource,
      seasonsCount: Math.max(1, Math.min(50, totalSeasons)),
      episodesCount: Math.max(0, Math.min(2500, totalEpisodes)),
      latestEpisodeNumber: Math.max(0, Math.min(5000, latestEp)),
      description: safeDesc,
      updatedAt: serverTimestamp(),
    };
    if (safePoster) parentDoc.posterUrl = safePoster;
    if (safeExternal) parentDoc.externalUrl = safeExternal;

    if (isUpdate) {
      batch.update(seriesRef, {
        title,
        genre: safeGenre,
        year: safeYear,
        ...(safePoster ? { posterUrl: safePoster } : {}),
        description: safeDesc,
        source: safeSource,
        ...(safeExternal ? { externalUrl: safeExternal } : {}),
        seasonsCount: Math.max(1, Math.min(50, totalSeasons)),
        episodesCount: Math.max(0, Math.min(2500, totalEpisodes)),
        latestEpisodeNumber: Math.max(0, Math.min(5000, latestEp)),
        updatedAt: serverTimestamp(),
      });
    } else {
      parentDoc.createdBy = uid;
      parentDoc.createdAt = serverTimestamp();
      batch.set(seriesRef, parentDoc);
    }

    const existingSeasonKeys = new Set(existingSeasons.map((s) => `s${s.number}`));
    for (const s of merged.seasons) {
      const seasonKey = `s${s.number}`;
      const sRef = doc(db, 'importedSeries', seriesId, 'seasons', seasonKey);
      const boundedEpisodes = s.episodes.slice(0, 500).map((ep) => sanitizeEpisodeForFirestore(ep, s.number));
      if (existingSeasonKeys.has(seasonKey)) {
        batch.update(sRef, {
          label: s.label.slice(0, 60),
          episodesCount: boundedEpisodes.length,
          episodes: boundedEpisodes,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(sRef, {
          seriesId,
          seasonNumber: s.number,
          label: s.label.slice(0, 60),
          episodesCount: boundedEpisodes.length,
          episodes: boundedEpisodes,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();

    const record: ImportedSeriesRecord = {
      id: seriesId,
      normalizedKey,
      title,
      category: payload.category === 'movie' ? 'movie' : 'series',
      genre: safeGenre,
      year: safeYear,
      rating: 8.6,
      viewsScore: 88,
      quality: 'عالية الدقة',
      durationLabel: '٤٢ د',
      durationSec: 2520,
      description: safeDesc,
      posterUrl: safePoster,
      backdropUrl: safePoster,
      posterTheme: { from: '#0B1622', via: '#122638', to: '#070D14', accent: '#4CD7F6', motif: 'city' },
      isTrending: true,
      isFeatured: false,
      source: safeSource,
      externalUrl: safeExternal || merged.seasons[0]?.episodes[0]?.externalUrl,
      latestEpisodeNumber: latestEp,
      seasonsCount: totalSeasons,
      episodesCount: totalEpisodes,
      seasons: merged.seasons,
      cast: [],
      updatedAtMs: Date.now(),
    };

    return {
      ok: true,
      mode: isUpdate ? 'merged' : 'created',
      id: seriesId,
      addedCount: merged.addedCount,
      totalSeasons,
      totalEpisodes,
      record,
    };
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      return { ok: false, error: 'تعذّر الحفظ. تحقق من الاتصال بالإنترنت.' };
    }
    handleFirestoreError(err, OperationType.WRITE, `importedSeries/${seriesId}`);
  }
}

export async function deleteImportedSeries(seriesId: string): Promise<void> {
  try {
    const seasonsSnap = await getDocs(
      query(collection(db, 'importedSeries', seriesId, 'seasons'), limit(50))
    );
    const batch = writeBatch(db);
    for (const sd of seasonsSnap.docs) {
      batch.delete(sd.ref);
    }
    batch.delete(doc(db, 'importedSeries', seriesId));
    await batch.commit();
  } catch (err) {
    if (isOfflineFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.DELETE, `importedSeries/${seriesId}`);
  }
}

