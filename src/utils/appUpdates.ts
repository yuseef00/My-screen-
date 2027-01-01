export const APP_CURRENT_VERSION = 'v2.1.0';
export const ADMIN_EMAIL_ALLOWLIST = ['ywsfkrt300@gmail.com'] as const;

export const RELEASE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
export const RELEASE_VERSION_PATTERN = /^v?[0-9]+(?:\.[0-9]+){1,3}(?:-[a-zA-Z0-9.-]+)?$/;
export const RELEASE_NOTES_MAX_LENGTH = 1500;
export const RELEASE_URL_MAX_LENGTH = 600;
export const ANNOUNCEMENT_TITLE_MAX_LENGTH = 120;
export const ANNOUNCEMENT_MESSAGE_MAX_LENGTH = 600;

export interface AppReleaseRecord {
  id: string;
  version: string;
  isMandatory: boolean;
  downloadUrl: string;
  notes: string;
  isActive: boolean;
  publishedBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AnnouncementRecord {
  id: string;
  title: string;
  message: string;
  level: 'info' | 'warning' | 'update';
  isActive: boolean;
  createdBy: string;
  createdAtMs: number;
}

export interface ReleaseFormInput {
  version: string;
  isMandatory: boolean;
  downloadUrl: string;
  notes: string;
}

export interface ValidationResult<T> {
  ok: true;
  data: T;
}

export interface ValidationError {
  ok: false;
  error: string;
}

export function isBootstrappedAdminEmail(email: string | null | undefined, emailVerified: boolean | undefined): boolean {
  if (!email || !emailVerified) return false;
  const normalized = email.trim().toLowerCase();
  return (ADMIN_EMAIL_ALLOWLIST as readonly string[]).includes(normalized);
}

export function normalizeReleaseVersion(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  return cleaned.startsWith('v') || cleaned.startsWith('V') ? `v${cleaned.slice(1)}` : `v${cleaned}`;
}

export function normalizeReleaseId(version: string): string {
  const normalized = normalizeReleaseVersion(version).toLowerCase();
  return normalized.replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
}

export function parseVersionTuple(version: string): number[] | null {
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0];
  if (!/^[0-9]+(?:\.[0-9]+){1,3}$/.test(cleaned)) return null;
  return cleaned.split('.').map((part) => Number.parseInt(part, 10));
}

export function compareVersions(a: string, b: string): number {
  const ta = parseVersionTuple(a);
  const tb = parseVersionTuple(b);
  if (!ta || !tb) return 0;
  const maxLen = Math.max(ta.length, tb.length);
  for (let i = 0; i < maxLen; i += 1) {
    const va = ta[i] ?? 0;
    const vb = tb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0;
}

export function sanitizeReleaseUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > RELEASE_URL_MAX_LENGTH) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function validateReleaseInput(
  input: ReleaseFormInput
): ValidationResult<{ id: string; version: string; isMandatory: boolean; downloadUrl: string; notes: string }> | ValidationError {
  const version = normalizeReleaseVersion(input.version);
  if (!version || !RELEASE_VERSION_PATTERN.test(version)) {
    return {
      ok: false,
      error: 'يرجى إدخال رقم إصدار صحيح مثل v2.2.0 أو 2.2.1.',
    };
  }

  const id = normalizeReleaseId(version);
  if (!id || !RELEASE_ID_PATTERN.test(id)) {
    return {
      ok: false,
      error: 'تعذّر إنشاء معرّف صالح لهذا الإصدار.',
    };
  }

  const downloadUrl = sanitizeReleaseUrl(input.downloadUrl);
  if (!downloadUrl) {
    return {
      ok: false,
      error: 'يرجى إدخال رابط تحديث صحيح يبدأ بـ https:// أو http://.',
    };
  }

  const notes = input.notes.trim().slice(0, RELEASE_NOTES_MAX_LENGTH);
  if (notes.length < 3) {
    return {
      ok: false,
      error: 'يرجى كتابة ملاحظات واضحة للتحديث للمستخدمين.',
    };
  }

  return {
    ok: true,
    data: {
      id,
      version,
      isMandatory: Boolean(input.isMandatory),
      downloadUrl,
      notes,
    },
  };
}

export function splitReleaseNotes(notes: string): string[] {
  const cleaned = notes.trim();
  if (!cleaned) return [];
  const byLines = cleaned
    .split(/\r?\n+/)
    .map((line) => line.replace(/^[\s•\-*✓✔]+/, '').trim())
    .filter(Boolean);
  if (byLines.length > 1) return byLines;
  const byPunctuation = cleaned
    .split(/[،,؛;]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 3);
  return byPunctuation.length > 1 ? byPunctuation : [cleaned];
}

export function shouldShowUpdateModal(
  activeRelease: AppReleaseRecord | null,
  currentVersion: string,
  dismissedVersion: string | null
): boolean {
  if (!activeRelease || !activeRelease.isActive) return false;
  if (!isNewerVersion(activeRelease.version, currentVersion)) return false;
  if (activeRelease.isMandatory) return true;
  return dismissedVersion !== activeRelease.version;
}
