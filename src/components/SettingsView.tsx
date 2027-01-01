import { useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  ArrowRight,
  Bookmark,
  Check,
  Clock,
  CloudCheck,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  Tv,
  Type,
  UserCircle2,
  UserPlus,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallControls';
import { THEME_MODES } from '../utils/theme';
import { APP_CURRENT_VERSION } from '../utils/appUpdates';
import { toArabicDigits } from '../utils/catalogLogic';
import {
  getEffectiveApiOrigin,
  hasCustomApiOrigin,
  isPackagedAppRuntime,
  normalizeBaseOrigin,
  setSavedApiBaseUrl,
} from '../utils/apiConfig';
import { detectTvPlatform, getPlatformLabelArabic, normalizeRemoteAction } from '../utils/tvPlatform';
import type {
  AppSettings,
  FontFamilyId,
  SourceFetchResult,
  ThemeModeId,
  TvDisplayMode,
} from '../types/media';

interface SettingsViewProps {
  settings: AppSettings;
  authUser: FirebaseUser | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  favoritesCount: number;
  watchHistoryCount: number;
  sourceResults: SourceFetchResult[];
  isSyncing: boolean;
  onGoogleSignIn: () => Promise<void>;
  onEmailSignUp: (input: {
    displayName: string;
    email: string;
    password: string;
  }) => Promise<boolean>;
  onEmailSignIn: (input: { email: string; password: string }) => Promise<boolean>;
  onPasswordReset: (email: string) => Promise<boolean>;
  onClearAuthError: () => void;
  onUpdateDisplayName: (nextName: string) => Promise<void>;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSyncSources: () => void;
  onBack: () => void;
  onLogoutConfirmed: () => Promise<void>;
  isAdmin?: boolean;
  onOpenAdmin?: () => void;
}

export function SettingsView({
  settings,
  authUser,
  authReady,
  authBusy,
  authError,
  favoritesCount,
  watchHistoryCount,
  isSyncing,
  onGoogleSignIn,
  onEmailSignUp,
  onEmailSignIn,
  onPasswordReset,
  onClearAuthError,
  onUpdateDisplayName,
  onUpdateSettings,
  onSyncSources,
  onBack,
  onLogoutConfirmed,
  isAdmin = false,
  onOpenAdmin,
}: SettingsViewProps) {
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState(settings.userName);
  const [savingName, setSavingName] = useState(false);
  const [authTab, setAuthTab] = useState<'signup' | 'signin'>('signup');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetSentNotice, setResetSentNotice] = useState<string | null>(null);
  const isPackagedApp = isPackagedAppRuntime();
  const [serverUrlDraft, setServerUrlDraft] = useState(() =>
    isPackagedApp && hasCustomApiOrigin() ? getEffectiveApiOrigin() : ''
  );
  const [serverUrlNotice, setServerUrlNotice] = useState<string | null>(null);

  useEffect(() => {
    setNameDraft(settings.userName);
  }, [settings.userName]);

  useEffect(() => {
    if (!confirmLogoutOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (normalizeRemoteAction(e, false) === 'back') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setConfirmLogoutOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [confirmLogoutOpen]);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.trim();
    if (!cleaned || cleaned === settings.userName) return;
    setSavingName(true);
    try {
      await onUpdateDisplayName(cleaned);
    } finally {
      setSavingName(false);
    }
  };

  return (
    <div className="max-w-4xl w-full mx-auto flex flex-col gap-6 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">إعدادات الحساب</h1>
          <span
            className={`px-3 py-1 rounded-full text-xs font-label font-semibold border ${
              authUser
                ? 'accent-bg-soft'
                : 'surface-elevated text-muted'
            }`}
          >
            {authUser ? 'حساب نشط' : 'وضع الزائر'}
          </span>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="tv-focus inline-flex items-center gap-2 px-4 py-2 rounded-full surface-panel text-sm font-label font-semibold text-ink hover:border-[var(--accent)] cursor-pointer whitespace-nowrap"
        >
          <ArrowRight className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
          <span>العودة</span>
        </button>
      </div>

      {/* Account Hero Card */}
      <section aria-label="حساب المستخدم" className="surface-panel rounded-[28px] p-5 sm:p-7 flex flex-col gap-5 shadow-2xl">
        {!authReady ? (
          <div className="flex items-center gap-3 py-4 text-muted">
            <Loader2 className="w-5 h-5 animate-spin accent-text" aria-hidden="true" />
            <span className="text-sm font-semibold">جارٍ التحقق من حالة الحساب...</span>
          </div>
        ) : authUser ? (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                {authUser.photoURL ? (
                  <img
                    src={authUser.photoURL}
                    alt={settings.userName}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-2xl object-cover border border-line shrink-0"
                  />
                ) : (
                  <span className="w-16 h-16 rounded-2xl accent-bg-soft border flex items-center justify-center shrink-0">
                    <UserCircle2 className="w-8 h-8" strokeWidth={1.8} aria-hidden="true" />
                  </span>
                )}
                <div className="flex flex-col gap-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-bold text-ink truncate">{settings.userName}</h2>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                      <CloudCheck className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
                      <span>متصل بقاعدة البيانات</span>
                    </span>
                  </div>
                  <span className="text-sm text-muted truncate" dir="ltr">
                    {authUser.email}
                  </span>
                </div>
              </div>

              {/* Quick Stats */}
              <div className="flex items-center gap-3 shrink-0">
                <div className="surface-elevated rounded-xl px-4 py-2.5 flex items-center gap-2.5">
                  <Bookmark className="w-4 h-4 accent-text" strokeWidth={1.9} aria-hidden="true" />
                  <div className="flex flex-col">
                    <span className="text-xs text-muted">المفضلة</span>
                    <span className="text-base font-bold text-ink tabular-nums">
                      {toArabicDigits(favoritesCount)}
                    </span>
                  </div>
                </div>
                <div className="surface-elevated rounded-xl px-4 py-2.5 flex items-center gap-2.5">
                  <Clock className="w-4 h-4 accent-text" strokeWidth={1.9} aria-hidden="true" />
                  <div className="flex flex-col">
                    <span className="text-xs text-muted">المشاهدة</span>
                    <span className="text-base font-bold text-ink tabular-nums">
                      {toArabicDigits(watchHistoryCount)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Edit Display Name */}
            <form
              onSubmit={handleSaveName}
              className="flex flex-col sm:flex-row sm:items-center gap-3 pt-4 border-t border-line"
            >
              <label htmlFor="account-display-name" className="text-sm font-bold text-ink shrink-0">
                الاسم الظاهر في الحساب:
              </label>
              <div className="flex-1 flex items-center gap-2">
                <input
                  id="account-display-name"
                  type="text"
                  maxLength={80}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="أدخل اسمك..."
                  className="tv-focus flex-1 px-3.5 py-2 rounded-xl surface-elevated text-sm font-semibold text-ink placeholder:text-muted"
                />
                <button
                  type="submit"
                  disabled={savingName || !nameDraft.trim() || nameDraft.trim() === settings.userName}
                  className="tv-focus px-4 py-2 rounded-xl accent-bg text-sm font-bold disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {savingName ? 'جارٍ الحفظ...' : 'حفظ الاسم'}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-4">
                <span className="w-14 h-14 rounded-2xl accent-bg-soft border flex items-center justify-center shrink-0">
                  <UserPlus className="w-7 h-7" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <div className="flex flex-col gap-1">
                  <h2 className="text-xl font-bold text-ink">أنشئ حسابك أو سجّل الدخول</h2>
                  <p className="text-sm text-muted leading-relaxed max-w-xl">
                    سجّل بالاسم والبريد الإلكتروني وكلمة المرور لحفظ مفضلتك وسجل مشاهدتك عبر جميع أجهزتك.
                  </p>
                </div>
              </div>

              {/* Account Mode Toggle */}
              <div
                role="tablist"
                aria-label="طريقة الدخول أو إنشاء الحساب"
                className="inline-flex items-center gap-1 p-1 rounded-xl surface-elevated self-start shrink-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === 'signup'}
                  onClick={() => {
                    setAuthTab('signup');
                    setResetSentNotice(null);
                    onClearAuthError();
                  }}
                  className={`tv-focus px-4 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer transition-colors whitespace-nowrap ${
                    authTab === 'signup' ? 'accent-bg' : 'text-muted hover:text-ink'
                  }`}
                >
                  إنشاء حساب جديد
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === 'signin'}
                  onClick={() => {
                    setAuthTab('signin');
                    setResetSentNotice(null);
                    onClearAuthError();
                  }}
                  className={`tv-focus px-4 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer transition-colors whitespace-nowrap ${
                    authTab === 'signin' ? 'accent-bg' : 'text-muted hover:text-ink'
                  }`}
                >
                  تسجيل الدخول
                </button>
              </div>
            </div>

            {authTab === 'signup' ? (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  setResetSentNotice(null);
                  void onEmailSignUp({
                    displayName: fullName,
                    email,
                    password,
                  }).then((ok) => {
                    if (ok) {
                      setFullName('');
                      setEmail('');
                      setPassword('');
                    }
                  });
                }}
                className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-2 border-t border-line"
              >
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="signup-name" className="text-xs font-bold text-muted">
                    الاسم الكامل
                  </label>
                  <div className="relative">
                    <UserCircle2
                      className="w-4 h-4 accent-text absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="signup-name"
                      type="text"
                      autoComplete="name"
                      maxLength={80}
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (authError) onClearAuthError();
                      }}
                      placeholder="مثال: أحمد محمد"
                      className="tv-focus w-full pr-10 pl-3.5 py-2.5 rounded-xl surface-elevated text-sm font-semibold text-ink placeholder:text-muted"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="signup-email" className="text-xs font-bold text-muted">
                    البريد الإلكتروني
                  </label>
                  <div className="relative">
                    <Mail
                      className="w-4 h-4 accent-text absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="signup-email"
                      type="email"
                      dir="ltr"
                      autoComplete="email"
                      maxLength={160}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (authError) onClearAuthError();
                      }}
                      placeholder="name@example.com"
                      className="tv-focus w-full pr-10 pl-3.5 py-2.5 rounded-xl surface-elevated text-sm font-semibold text-ink placeholder:text-muted text-left"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="signup-password" className="text-xs font-bold text-muted">
                    كلمة المرور
                  </label>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 accent-text absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="signup-password"
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="new-password"
                      maxLength={128}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (authError) onClearAuthError();
                      }}
                      placeholder="٦ أحرف على الأقل"
                      className="tv-focus w-full pr-10 pl-10 py-2.5 rounded-xl surface-elevated text-sm font-semibold text-ink placeholder:text-muted text-left"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      className="tv-focus w-8 h-8 rounded-lg flex items-center justify-center text-muted hover:text-ink absolute left-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="md:col-span-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="tv-focus inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl accent-bg font-bold text-sm hover:opacity-95 disabled:opacity-60 cursor-pointer whitespace-nowrap shadow-sm"
                  >
                    {authBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <UserPlus className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                    )}
                    <span>{authBusy ? 'جارٍ إنشاء الحساب...' : 'إنشاء الحساب'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void onGoogleSignIn()}
                    disabled={authBusy}
                    className="tv-focus inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl surface-elevated text-ink hover:border-[var(--accent)] font-semibold text-sm disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <LogIn className="w-4 h-4 accent-text" strokeWidth={2} aria-hidden="true" />
                    <span>أو المتابعة بحساب جوجل</span>
                  </button>
                </div>
              </form>
            ) : (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  setResetSentNotice(null);
                  void onEmailSignIn({ email, password }).then((ok) => {
                    if (ok) {
                      setEmail('');
                      setPassword('');
                    }
                  });
                }}
                className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-2 border-t border-line"
              >
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="signin-email" className="text-xs font-bold text-muted">
                    البريد الإلكتروني
                  </label>
                  <div className="relative">
                    <Mail
                      className="w-4 h-4 accent-text absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="signin-email"
                      type="email"
                      dir="ltr"
                      autoComplete="email"
                      maxLength={160}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (authError) onClearAuthError();
                      }}
                      placeholder="name@example.com"
                      className="tv-focus w-full pr-10 pl-3.5 py-2.5 rounded-xl surface-elevated text-sm font-semibold text-ink placeholder:text-muted text-left"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="signin-password" className="text-xs font-bold text-muted">
                    كلمة المرور
                  </label>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 accent-text absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="signin-password"
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="current-password"
                      maxLength={128}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (authError) onClearAuthError();
                      }}
                      placeholder="أدخل كلمة المرور"
                      className="tv-focus w-full pr-10 pl-10 py-2.5 rounded-xl surface-elevated text-sm font-semibold text-ink placeholder:text-muted text-left"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      className="tv-focus w-8 h-8 rounded-lg flex items-center justify-center text-muted hover:text-ink absolute left-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      disabled={authBusy}
                      className="tv-focus inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl accent-bg font-bold text-sm hover:opacity-95 disabled:opacity-60 cursor-pointer whitespace-nowrap shadow-sm"
                    >
                      {authBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <LogIn className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                      )}
                      <span>{authBusy ? 'جارٍ تسجيل الدخول...' : 'تسجيل الدخول'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => {
                        setResetSentNotice(null);
                        void onPasswordReset(email).then((sent) => {
                          if (sent) {
                            setResetSentNotice(
                              'تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.'
                            );
                          }
                        });
                      }}
                      className="tv-focus text-xs sm:text-sm font-bold accent-text hover:underline cursor-pointer px-2 py-1"
                    >
                      نسيت كلمة المرور؟
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void onGoogleSignIn()}
                    disabled={authBusy}
                    className="tv-focus inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl surface-elevated text-ink hover:border-[var(--accent)] font-semibold text-sm disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <LogIn className="w-4 h-4 accent-text" strokeWidth={2} aria-hidden="true" />
                    <span>أو المتابعة بحساب جوجل</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {resetSentNotice && (
          <div
            role="status"
            className="px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-semibold"
          >
            {resetSentNotice}
          </div>
        )}

        {authError && (
          <div
            role="alert"
            className="px-4 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-300 text-xs sm:text-sm font-semibold"
          >
            {authError}
          </div>
        )}
      </section>

      {/* Appearance & Theme Settings */}
      <section aria-label="المظهر العام" className="surface-panel rounded-[28px] p-5 sm:p-7 flex flex-col gap-4">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {settings.themeMode === 'night' ? (
                <Moon className="w-5 h-5 accent-text" strokeWidth={1.9} aria-hidden="true" />
              ) : (
                <Sun className="w-5 h-5 accent-text" strokeWidth={1.9} aria-hidden="true" />
              )}
              <span className="text-base font-bold text-ink">مظهر التطبيق</span>
            </div>
            <span className="text-xs font-bold accent-text">
              {THEME_MODES[settings.themeMode].label}
            </span>
          </div>

          {/* Two Theme Modes Only: Night & Day */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(['night', 'day'] as ThemeModeId[]).map((modeId) => {
              const cfg = THEME_MODES[modeId];
              const active = settings.themeMode === modeId;
              const Icon = modeId === 'night' ? Moon : Sun;
              return (
                <button
                  key={modeId}
                  type="button"
                  onClick={() => onUpdateSettings({ themeMode: modeId })}
                  aria-pressed={active}
                  className={`tv-focus flex items-center justify-between gap-3 p-4 rounded-xl border text-right cursor-pointer transition-colors ${
                    active
                      ? 'accent-bg-soft border-[var(--accent)]'
                      : 'surface-elevated hover:border-[var(--accent)]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-11 h-11 rounded-xl flex items-center justify-center border shrink-0"
                      style={{
                        backgroundColor: cfg.previewBg,
                        borderColor: cfg.accentHex,
                        color: cfg.accentHex,
                      }}
                    >
                      <Icon className="w-5 h-5" strokeWidth={2} aria-hidden="true" />
                    </span>
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-bold text-ink">{cfg.label}</span>
                      <span className="text-xs text-muted line-clamp-1">{cfg.subtitle}</span>
                    </div>
                  </div>
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                      active
                        ? 'accent-bg border-transparent'
                        : 'border-slate-400/40 bg-transparent'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Arabic Font Selector */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-line">
          <div className="flex items-center gap-2.5">
            <Type className="w-5 h-5 accent-text" strokeWidth={1.9} aria-hidden="true" />
            <span className="text-base font-bold text-ink">الخط العربي</span>
          </div>
          <div className="flex items-center gap-2">
            {(
              [
                { id: 'cairo', label: 'خط القاهرة' },
                { id: 'tajawal', label: 'خط تجوال' },
              ] as { id: FontFamilyId; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onUpdateSettings({ fontFamily: f.id })}
                className={`tv-focus px-4 py-2 rounded-xl text-sm font-semibold border cursor-pointer transition-colors ${
                  settings.fontFamily === f.id
                    ? 'accent-bg border-transparent'
                    : 'surface-elevated text-ink hover:border-[var(--accent)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* TV Screen Mode & Install */}
        <div className="flex flex-col gap-3 pt-4 border-t border-line">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Tv className="w-5 h-5 accent-text" strokeWidth={1.9} aria-hidden="true" />
              <div className="flex flex-col">
                <span className="text-base font-bold text-ink">وضع شاشة التلفاز (Android TV & webOS)</span>
                <span className="text-xs text-muted">
                  الجهاز المكتشف: {getPlatformLabelArabic(detectTvPlatform(typeof navigator !== 'undefined' ? navigator.userAgent : ''))}
                </span>
              </div>
            </div>
            <PWAInstallButton />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                { id: 'auto', label: 'تلقائي حسب الشاشة', desc: 'يتفعّل تلقائياً على شاشات Android TV و LG webOS' },
                { id: 'on', label: 'تفعيل وضع التلفاز', desc: 'تكبير التركيز وحماية الحواف (Overscan) دائماً' },
                { id: 'off', label: 'وضع متصفح عادي', desc: 'ملء العرض بدون هوامش التلفاز الجانبية' },
              ] as { id: TvDisplayMode; label: string; desc: string }[]
            ).map((opt) => {
              const active = settings.tvMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ tvMode: opt.id })}
                  aria-pressed={active}
                  className={`tv-focus flex flex-col gap-1 p-3.5 rounded-xl border text-right cursor-pointer transition-colors ${
                    active
                      ? 'accent-bg-soft border-[var(--accent)]'
                      : 'surface-elevated hover:border-[var(--accent)]'
                  }`}
                >
                  <span className="text-sm font-bold text-ink">{opt.label}</span>
                  <span className="text-xs text-muted leading-relaxed">{opt.desc}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* General & Library Settings */}
      <section aria-label="التفضيلات والمكتبة" className="surface-panel rounded-[28px] p-5 sm:p-7 flex flex-col gap-3">
        {/* Parental Control */}
        <div className="flex items-center justify-between gap-4 px-4 py-3.5 rounded-xl surface-elevated">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 accent-text shrink-0" strokeWidth={1.9} aria-hidden="true" />
            <div className="flex flex-col">
              <span className="text-base font-bold text-ink">الرقابة الأبوية</span>
              <span className="text-xs text-muted">
                {settings.parentalControl ? 'مفعّلة لحماية المشاهدة العائلية' : 'متوقفة حالياً'}
              </span>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.parentalControl}
            aria-label="تبديل الرقابة الأبوية"
            onClick={() => onUpdateSettings({ parentalControl: !settings.parentalControl })}
            className={`tv-focus w-12 h-7 rounded-full p-1 flex items-center transition-colors cursor-pointer shrink-0 ${
              settings.parentalControl
                ? 'accent-bg justify-start'
                : 'bg-slate-300 dark:bg-slate-700 justify-end'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
          </button>
        </div>

        {/* Language */}
        <div className="flex items-center justify-between gap-4 px-4 py-3.5 rounded-xl surface-elevated">
          <div className="flex items-center gap-3">
            <Globe className="w-5 h-5 accent-text shrink-0" strokeWidth={1.9} aria-hidden="true" />
            <span className="text-base font-bold text-ink">اللغة</span>
          </div>
          <span className="text-sm font-bold accent-text">العربية</span>
        </div>

        {/* Shashty Library Refresh Row (kept as requested) */}
        <div className="flex items-center justify-between gap-4 px-4 py-3.5 rounded-xl surface-elevated">
          <div className="flex flex-col">
            <span className="text-base font-bold text-ink">مكتبة شاشتي</span>
            <span className="text-xs text-muted">
              تحديث قائمة أحدث المسلسلات والحلقات والأفلام
            </span>
          </div>
          <button
            type="button"
            onClick={onSyncSources}
            disabled={isSyncing}
            className="tv-focus inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold accent-bg disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
              strokeWidth={2}
              aria-hidden="true"
            />
            <span>{isSyncing ? 'جارٍ التحديث...' : 'تحديث القائمة'}</span>
          </button>
        </div>

        {/* Packaged APK / webOS Server URL Override */}
        {isPackagedApp && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const normalized = normalizeBaseOrigin(serverUrlDraft);
              if (!normalized) {
                setServerUrlNotice('يرجى إدخال رابط صحيح يبدأ بـ https://');
                return;
              }
              setSavedApiBaseUrl(normalized);
              setServerUrlDraft(normalized);
              setServerUrlNotice('تم حفظ رابط الخادم وتحديث المكتبة.');
              onSyncSources();
            }}
            className="flex flex-col gap-2.5 px-4 py-3.5 rounded-xl surface-elevated"
          >
            <div className="flex flex-col">
              <label htmlFor="packaged-server-url" className="text-sm font-bold text-ink">
                رابط خادم شاشتي (Vercel)
              </label>
              <span className="text-xs text-muted">
                أدخل رابط موقعك المنشور على Vercel لتعمل المسلسلات والحلقات والأفلام داخل التطبيق.
              </span>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                id="packaged-server-url"
                type="url"
                dir="ltr"
                value={serverUrlDraft}
                onChange={(e) => {
                  setServerUrlDraft(e.target.value);
                  if (serverUrlNotice) setServerUrlNotice(null);
                }}
                placeholder="https://your-shashty-app.vercel.app"
                className="tv-focus flex-1 px-3.5 py-2 rounded-xl bg-black/20 border border-line text-sm font-semibold text-ink placeholder:text-muted text-left"
              />
              <button
                type="submit"
                className="tv-focus px-5 py-2 rounded-full text-xs font-bold accent-bg cursor-pointer whitespace-nowrap"
              >
                حفظ وتحديث
              </button>
            </div>
            {serverUrlNotice && (
              <span className="text-xs font-semibold accent-text">{serverUrlNotice}</span>
            )}
          </form>
        )}

        {/* App Version & Admin Entry */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 rounded-xl surface-elevated">
          <div className="flex flex-col">
            <span className="text-base font-bold text-ink">إصدار التطبيق</span>
            <span className="text-xs text-muted tabular-nums" dir="ltr">
              {APP_CURRENT_VERSION}
            </span>
          </div>
          {isAdmin && onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="tv-focus inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#06B6D4]/20 border border-[#4CD7F6]/45 text-[#4CD7F6] hover:bg-[#06B6D4]/30 text-xs font-label font-bold cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>لوحة تحكم الإدارة</span>
            </button>
          )}
        </div>

        {/* Sign Out (shown when signed in) */}
        {authUser && (
          <button
            type="button"
            onClick={() => setConfirmLogoutOpen(true)}
            className="tv-focus flex items-center justify-between gap-4 px-4 py-3.5 rounded-xl surface-elevated hover:border-rose-500/60 text-right cursor-pointer transition-colors"
          >
            <span className="text-base font-bold text-rose-600 dark:text-rose-400">تسجيل الخروج</span>
            <LogOut className="w-5 h-5 text-rose-600 dark:text-rose-400" strokeWidth={1.9} aria-hidden="true" />
          </button>
        )}
      </section>

      {/* Inline Logout Confirmation Dialog */}
      {confirmLogoutOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تأكيد تسجيل الخروج"
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
        >
          <div className="surface-panel rounded-2xl p-6 max-w-md w-full flex flex-col gap-4 text-center shadow-2xl">
            <h2 className="text-xl font-bold text-ink">هل تريد تسجيل الخروج؟</h2>
            <p className="text-sm text-muted">
              تبقى بيانات حسابك ومفضلتك وسجل مشاهدتك محفوظة بأمان عند تسجيل الدخول مجدداً.
            </p>
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setConfirmLogoutOpen(false);
                  void onLogoutConfirmed();
                }}
                className="tv-focus px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold cursor-pointer"
              >
                نعم، تسجيل الخروج
              </button>
              <button
                type="button"
                onClick={() => setConfirmLogoutOpen(false)}
                className="tv-focus px-5 py-2.5 rounded-full surface-elevated text-ink text-sm font-semibold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
