import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Clapperboard,
  CloudCheck,
  CloudOff,
  Eye,
  Film,
  Globe,
  Loader2,
  Megaphone,
  Radio,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Trash2,
  Trophy,
  Tv,
  Upload,
  Users,
} from 'lucide-react';
import {
  activateAppRelease,
  createAnnouncement,
  deleteAnnouncement,
  deleteAppRelease,
  fetchAnnouncements,
  fetchAppReleases,
  fetchSourceConfigs,
  fetchSourcesHealthSummary,
  fetchSubscribersSummary,
  publishAppRelease,
  saveSourceMirrorConfig,
  toggleAnnouncementActive,
  type SourceDriftReportClient,
  type SourceHealthStatusClient,
  type SourceHealthSummaryClient,
  type SourceMirrorConfigRecord,
  type SubscriberSummary,
} from '../services/adminService';
import { SOURCE_META } from '../services/catalogService';
import { resolveApiUrl, resolveStaticAssetUrl } from '../utils/apiConfig';
import {
  APP_CURRENT_VERSION,
  ANNOUNCEMENT_MESSAGE_MAX_LENGTH,
  ANNOUNCEMENT_TITLE_MAX_LENGTH,
  RELEASE_NOTES_MAX_LENGTH,
  type AnnouncementRecord,
  type AppReleaseRecord,
} from '../utils/appUpdates';
import { toArabicDigits } from '../utils/catalogLogic';
import type { MediaItem, SectionId, SourceId } from '../types/media';

type AdminTabId = 'updates' | 'sources' | 'content' | 'subscribers' | 'announcements';

interface AdminDashboardViewProps {
  authUser: FirebaseUser | null;
  isAdmin: boolean;
  catalog: MediaItem[];
  isSyncing: boolean;
  onSyncSources: () => void;
  onPreviewUpdate: (release: AppReleaseRecord) => void;
  onOpenSection: (section: Exclude<SectionId, 'home'>) => void;
  onExitToApp: () => void;
  onAnnouncementsChanged: (list: AnnouncementRecord[]) => void;
  onActiveReleaseChanged: (release: AppReleaseRecord | null) => void;
  onToast: (msg: string) => void;
}

const LOGO_SRC = resolveStaticAssetUrl('/assets/aistudio/1000527841_9d80364f.png')!;

const SOURCE_ORDER: SourceId[] = ['krmze', 'krmzi', 'lazora', 'larozaa'];
const DEFAULT_SOURCE_HOSTS: Record<SourceId, string> = {
  krmze: 'krmze.org',
  krmzi: 'krmzi.org',
  lazora: 'lazora1.beauty',
  larozaa: 'larozaa-tv.website',
};

const HEALTH_STATUS_META: Record<
  SourceHealthStatusClient,
  { label: string; badgeClass: string }
> = {
  healthy: {
    label: 'سليم',
    badgeClass: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300',
  },
  degraded: {
    label: 'تراجع جزئي',
    badgeClass: 'bg-amber-500/15 border-amber-400/40 text-amber-200',
  },
  changed: {
    label: 'تغيّر بالبنية',
    badgeClass: 'bg-orange-500/20 border-orange-400/45 text-orange-200',
  },
  blocked: {
    label: 'محظور مؤقتاً',
    badgeClass: 'bg-rose-500/15 border-rose-400/40 text-rose-300',
  },
  offline: {
    label: 'غير متصل',
    badgeClass: 'bg-slate-500/20 border-slate-400/35 text-slate-300',
  },
};

function formatDateArabic(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

export function AdminDashboardView({
  authUser,
  isAdmin,
  catalog,
  isSyncing,
  onSyncSources,
  onPreviewUpdate,
  onOpenSection,
  onExitToApp,
  onAnnouncementsChanged,
  onActiveReleaseChanged,
  onToast,
}: AdminDashboardViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTabId>('updates');

  // Releases state
  const [releases, setReleases] = useState<AppReleaseRecord[]>([]);
  const [loadingReleases, setLoadingReleases] = useState(true);
  const [versionDraft, setVersionDraft] = useState('v2.2.0');
  const [isMandatoryDraft, setIsMandatoryDraft] = useState(true);
  const [downloadUrlDraft, setDownloadUrlDraft] = useState(
    'https://shsti-tv.vercel.app/releases/shashti-v2.2.0.apk'
  );
  const [notesDraft, setNotesDraft] = useState(
    'تحسين استقرار البث المباشر\nإضافة أزرار مشغّل الفيديو الجديدة\nتسريع التنقل بالريموت بين الحلقات'
  );
  const [publishing, setPublishing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Server health state
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);
  const [lastCheckTime, setLastCheckTime] = useState<string>('');

  // Subscribers state
  const [subscribers, setSubscribers] = useState<SubscriberSummary[]>([]);
  const [loadingSubscribers, setLoadingSubscribers] = useState(false);
  const [subscriberSearch, setSubscriberSearch] = useState('');

  // Announcements state
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [loadingAnnouncements, setLoadingAnnouncements] = useState(false);
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annLevel, setAnnLevel] = useState<AnnouncementRecord['level']>('update');
  const [savingAnn, setSavingAnn] = useState(false);
  const [annError, setAnnError] = useState<string | null>(null);

  // Source monitoring & dynamic mirror configs state
  const [sourceConfigs, setSourceConfigs] = useState<Record<string, SourceMirrorConfigRecord>>({});
  const [mirrorDrafts, setMirrorDrafts] = useState<Record<SourceId, string>>({
    krmze: '',
    krmzi: '',
    lazora: '',
    larozaa: '',
  });
  const [enabledDrafts, setEnabledDrafts] = useState<Record<SourceId, boolean>>({
    krmze: true,
    krmzi: true,
    lazora: true,
    larozaa: true,
  });
  const [healthSummary, setHealthSummary] = useState<SourceHealthSummaryClient | null>(null);
  const [probingSources, setProbingSources] = useState(false);
  const [savingSourceId, setSavingSourceId] = useState<SourceId | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);

  const activeRelease = useMemo(
    () => releases.find((r) => r.isActive) ?? null,
    [releases]
  );

  const catalogStats = useMemo(() => {
    let series = 0;
    let movies = 0;
    let live = 0;
    let sports = 0;
    for (const item of catalog) {
      if (item.category === 'series') series += 1;
      else if (item.category === 'movie') movies += 1;
      else if (item.category === 'live') live += 1;
      else if (item.category === 'sports') sports += 1;
    }
    return { series, movies, live, sports, total: catalog.length };
  }, [catalog]);

  const checkServerHealth = useCallback(async () => {
    try {
      const res = await fetch(resolveApiUrl('/api/health'));
      setServerOnline(res.ok);
    } catch {
      setServerOnline(false);
    }
    try {
      setLastCheckTime(
        new Intl.DateTimeFormat('ar-EG', { hour: '2-digit', minute: '2-digit' }).format(
          new Date()
        )
      );
    } catch {
      setLastCheckTime('');
    }
  }, []);

  const loadSourcesData = useCallback(async () => {
    const [configs, health] = await Promise.all([
      fetchSourceConfigs(),
      fetchSourcesHealthSummary(resolveApiUrl('/api/sources/health'), false),
    ]);
    setSourceConfigs(configs);
    setMirrorDrafts({
      krmze: configs.krmze?.mirrorHost || '',
      krmzi: configs.krmzi?.mirrorHost || '',
      lazora: configs.lazora?.mirrorHost || '',
      larozaa: configs.larozaa?.mirrorHost || '',
    });
    setEnabledDrafts({
      krmze: configs.krmze ? configs.krmze.enabled : true,
      krmzi: configs.krmzi ? configs.krmzi.enabled : true,
      lazora: configs.lazora ? configs.lazora.enabled : true,
      larozaa: configs.larozaa ? configs.larozaa.enabled : true,
    });
    if (health) setHealthSummary(health);
  }, []);

  const loadAdminData = useCallback(async () => {
    if (!authUser || !isAdmin) return;
    setLoadingReleases(true);
    setLoadingSubscribers(true);
    setLoadingAnnouncements(true);

    const [relList, annList] = await Promise.all([
      fetchAppReleases(),
      fetchAnnouncements(),
      checkServerHealth(),
      loadSourcesData(),
    ]);
    setReleases(relList);
    onActiveReleaseChanged(relList.find((r) => r.isActive) ?? null);
    setLoadingReleases(false);

    setAnnouncements(annList);
    onAnnouncementsChanged(annList.filter((a) => a.isActive));
    setLoadingAnnouncements(false);

    try {
      const subs = await fetchSubscribersSummary();
      setSubscribers(subs);
    } catch {
      setSubscribers([]);
    } finally {
      setLoadingSubscribers(false);
    }
  }, [authUser, checkServerHealth, isAdmin, loadSourcesData, onActiveReleaseChanged, onAnnouncementsChanged]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const handleProbeAllSources = async () => {
    setSourceError(null);
    setProbingSources(true);
    try {
      const summary = await fetchSourcesHealthSummary(resolveApiUrl('/api/sources/health'), true);
      if (!summary) {
        setSourceError('تعذّر إتمام الفحص المباشر حالياً.');
        return;
      }
      setHealthSummary(summary);
      onToast(
        summary.hasAnyDrift
          ? 'تم الفحص — تم رصد تغيرات أو ملاحظات في بعض المصادر'
          : 'تم الفحص — جميع المصادر تعمل بصورة طبيعية'
      );
    } finally {
      setProbingSources(false);
    }
  };

  const handleSaveSourceConfig = async (
    sourceId: SourceId,
    overrideMirrorHost?: string
  ) => {
    if (!authUser) return;
    setSourceError(null);
    setSavingSourceId(sourceId);
    try {
      const hostValue = overrideMirrorHost !== undefined ? overrideMirrorHost : mirrorDrafts[sourceId];
      const res = await saveSourceMirrorConfig(authUser.uid, {
        sourceId,
        mirrorHost: hostValue,
        enabled: enabledDrafts[sourceId],
        notes: overrideMirrorHost ? 'تم اعتماد نطاق التحويل المكتشف تلقائياً' : '',
      });
      if (!res.ok) {
        setSourceError(res.error);
        return;
      }
      setSourceConfigs((prev) => ({ ...prev, [sourceId]: res.config }));
      setMirrorDrafts((prev) => ({ ...prev, [sourceId]: res.config.mirrorHost }));
      onToast(`تم حفظ إعدادات ${SOURCE_META[sourceId].label}`);
    } catch {
      setSourceError('تعذّر حفظ الإعدادات. تأكد من صلاحيات المدير واتصال الإنترنت.');
    } finally {
      setSavingSourceId(null);
    }
  };

  const healthBySource = useMemo(() => {
    const map: Partial<Record<SourceId, SourceDriftReportClient>> = {};
    for (const r of healthSummary?.reports || []) {
      map[r.source] = r;
    }
    return map;
  }, [healthSummary]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) return;
    setFormError(null);
    setPublishing(true);
    try {
      const res = await publishAppRelease(authUser.uid, {
        version: versionDraft,
        isMandatory: isMandatoryDraft,
        downloadUrl: downloadUrlDraft,
        notes: notesDraft,
      });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      const next = await fetchAppReleases();
      setReleases(next);
      onActiveReleaseChanged(next.find((r) => r.isActive) ?? res.release);
      onToast(`تم نشر الإصدار ${res.release.version} بنجاح`);
    } catch {
      setFormError('تعذّر نشر التحديث. تأكد من صلاحيات المدير واتصال الإنترنت.');
    } finally {
      setPublishing(false);
    }
  };

  const handleActivate = async (rel: AppReleaseRecord) => {
    try {
      await activateAppRelease(rel.id);
      const next = await fetchAppReleases();
      setReleases(next);
      onActiveReleaseChanged(next.find((r) => r.isActive) ?? null);
      onToast(`تم تفعيل الإصدار ${rel.version}`);
    } catch {
      onToast('تعذّر تغيير الإصدار النشط حالياً');
    }
  };

  const handleDeleteRelease = async (rel: AppReleaseRecord) => {
    try {
      await deleteAppRelease(rel.id);
      const next = releases.filter((r) => r.id !== rel.id);
      setReleases(next);
      onActiveReleaseChanged(next.find((r) => r.isActive) ?? null);
      onToast(`تم حذف الإصدار ${rel.version}`);
    } catch {
      onToast('تعذّر حذف الإصدار حالياً');
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) return;
    setAnnError(null);
    setSavingAnn(true);
    try {
      const res = await createAnnouncement(authUser.uid, {
        title: annTitle,
        message: annMessage,
        level: annLevel,
      });
      if (!res.ok) {
        setAnnError(res.error);
        return;
      }
      const next = [res.announcement, ...announcements];
      setAnnouncements(next);
      onAnnouncementsChanged(next.filter((a) => a.isActive));
      setAnnTitle('');
      setAnnMessage('');
      onToast('تم نشر الإشعار العام بنجاح');
    } catch {
      setAnnError('تعذّر نشر الإشعار. تحقق من الصلاحيات وحاول مجدداً.');
    } finally {
      setSavingAnn(false);
    }
  };

  const handleToggleAnn = async (ann: AnnouncementRecord) => {
    try {
      await toggleAnnouncementActive(ann.id, !ann.isActive);
      const next = announcements.map((a) =>
        a.id === ann.id ? { ...a, isActive: !a.isActive } : a
      );
      setAnnouncements(next);
      onAnnouncementsChanged(next.filter((a) => a.isActive));
    } catch {
      onToast('تعذّر تحديث حالة الإشعار');
    }
  };

  const handleDeleteAnn = async (ann: AnnouncementRecord) => {
    try {
      await deleteAnnouncement(ann.id);
      const next = announcements.filter((a) => a.id !== ann.id);
      setAnnouncements(next);
      onAnnouncementsChanged(next.filter((a) => a.isActive));
      onToast('تم حذف الإشعار');
    } catch {
      onToast('تعذّر حذف الإشعار');
    }
  };

  const handlePreviewDraft = () => {
    onPreviewUpdate({
      id: 'preview',
      version: versionDraft.trim() || APP_CURRENT_VERSION,
      isMandatory: isMandatoryDraft,
      downloadUrl: downloadUrlDraft.trim() || 'https://shsti-tv.vercel.app',
      notes: notesDraft.trim() || 'تحسين استقرار البث وتسريع التنقل بين الحلقات.',
      isActive: true,
      publishedBy: authUser?.uid || 'admin',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    });
  };

  const filteredSubscribers = useMemo(() => {
    const q = subscriberSearch.trim().toLowerCase();
    if (!q) return subscribers;
    return subscribers.filter(
      (s) =>
        s.displayName.toLowerCase().includes(q) || s.email.toLowerCase().includes(q)
    );
  }, [subscriberSearch, subscribers]);

  if (!authUser || !isAdmin) {
    return (
      <div className="min-h-[65vh] flex items-center justify-center p-4">
        <div className="surface-panel rounded-[28px] border border-[#4CD7F6]/35 p-8 max-w-md w-full flex flex-col items-center text-center gap-4 shadow-2xl">
          <span className="w-14 h-14 rounded-2xl bg-[#06B6D4]/20 border border-[#4CD7F6]/40 flex items-center justify-center text-[#4CD7F6]">
            <ShieldCheck className="w-7 h-7" aria-hidden="true" />
          </span>
          <h1 className="font-headline text-xl font-bold text-ink">
            لوحة الإدارة مخصصة للمشرفين
          </h1>
          <p className="text-sm text-muted leading-relaxed">
            يرجى تسجيل الدخول بحساب مدير النظام الموثّق للوصول إلى إدارة التحديثات والمشتركين.
          </p>
          <button
            type="button"
            onClick={onExitToApp}
            className="tv-focus inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#06B6D4] text-[#003640] font-label text-sm font-bold cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>العودة إلى التطبيق</span>
          </button>
        </div>
      </div>
    );
  }

  const navItems: { id: AdminTabId; label: string; icon: typeof Upload }[] = [
    { id: 'updates', label: 'تحديثات التطبيق', icon: Upload },
    { id: 'sources', label: 'المصادر والمراقبة', icon: Activity },
    { id: 'content', label: 'المحتوى والقنوات', icon: Tv },
    { id: 'subscribers', label: 'المشتركين', icon: Users },
    { id: 'announcements', label: 'الإشعارات العامة', icon: Megaphone },
  ];

  return (
    <div className="min-h-screen flex bg-[#090F15] text-[#DDE3EC] relative overflow-x-clip">
      {/* Right-Hand Admin Sidebar Rail (RTL Start) */}
      <aside
        aria-label="قائمة الإدارة"
        className="hidden md:flex flex-col justify-between w-56 shrink-0 h-screen sticky top-0 bg-[#090F15]/92 backdrop-blur-xl border-l border-[#4CD7F6]/20 p-6 z-20"
      >
        <div className="flex flex-col gap-8">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-xs font-semibold text-[#4CD7F6]">
              لوحة الإدارة
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#06B6D4]/20 border border-[#4CD7F6]/40 text-[#4CD7F6] text-[11px] font-label font-bold">
              Admin
            </span>
          </div>

          <nav className="flex flex-col gap-1.5">
            {navItems.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`tv-focus flex items-center gap-2.5 px-4 py-2.5 rounded-full font-label text-sm font-semibold transition-colors cursor-pointer border ${
                    active
                      ? 'bg-[#06B6D4]/20 border-[#4CD7F6]/50 text-[#4CD7F6]'
                      : 'border-transparent text-[#BCC9CD] hover:text-[#DDE3EC] hover:bg-[#1A2027]/70'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <button
          type="button"
          onClick={onExitToApp}
          className="tv-focus flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-[#1A2027]/70 border border-[#3D494C]/50 text-[#DDE3EC] hover:border-[#4CD7F6]/60 font-label text-sm font-semibold transition-colors cursor-pointer"
        >
          <Tv className="w-[18px] h-[18px] shrink-0 text-[#4CD7F6]" aria-hidden="true" />
          <span>معاينة التطبيق</span>
        </button>
      </aside>

      {/* Main Admin Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 px-4 sm:px-8 py-5 border-b border-[#4CD7F6]/15 bg-[#090F15]/80 backdrop-blur-xl sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 bg-[#070C12] border border-[#4CD7F6]/40 flex items-center justify-center p-1"
              aria-hidden="true"
            >
              <img
                src={LOGO_SRC}
                alt=""
                className="w-full h-full object-contain pointer-events-none"
              />
            </span>
            <div className="flex flex-col min-w-0">
              <span className="font-headline text-lg sm:text-[22px] font-bold text-[#4CD7F6] leading-tight truncate">
                شاشتي — الإدارة
              </span>
              <span className="font-body text-xs text-[#BCC9CD] truncate">
                التحكم بالإصدارات وتحديثات التطبيق
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handlePreviewDraft}
              className="tv-focus inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#1A2027]/75 border border-[#4CD7F6]/35 text-[#4CD7F6] hover:border-[#4CD7F6]/70 font-label text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-4 h-4" aria-hidden="true" />
              <span>معاينة نافذة التحديث</span>
            </button>

            <div className="inline-flex items-center gap-2 ps-1.5 pe-4 py-1 rounded-full bg-[#1A2027]/75 border border-[#4CD7F6]/30 text-[#DDE3EC]">
              <span className="w-8 h-8 rounded-full bg-[#06B6D4]/25 border border-[#4CD7F6]/50 flex items-center justify-center text-[#4CD7F6]">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="font-label text-xs sm:text-sm font-semibold">
                مدير النظام
              </span>
            </div>

            <button
              type="button"
              onClick={onExitToApp}
              className="md:hidden tv-focus inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#1A2027]/75 border border-[#3D494C]/50 text-[#DDE3EC] text-xs font-semibold cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span>التطبيق</span>
            </button>
          </div>
        </header>

        {/* Mobile Tab Strip */}
        <div className="md:hidden flex items-center gap-2 overflow-x-auto px-4 py-3 border-b border-[#4CD7F6]/15">
          {navItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-label font-semibold border cursor-pointer ${
                  active
                    ? 'bg-[#06B6D4]/20 border-[#4CD7F6]/50 text-[#4CD7F6]'
                    : 'bg-[#1A2027]/60 border-[#3D494C]/40 text-[#BCC9CD]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Workspace Content */}
        <main className="p-4 sm:p-8 flex flex-col gap-6 sm:gap-8 max-w-6xl w-full mx-auto">
          {/* KPI Summary Row */}
          <section aria-label="ملخص الحالة" className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
            <div className="relative rounded-[24px] border border-[#4CD7F6]/30 bg-[#1A2027]/65 backdrop-blur-xl p-6 flex items-center justify-between overflow-hidden">
              <div className="flex flex-col gap-1">
                <span className="font-body text-sm text-[#BCC9CD]">الإصدار المنشور حالياً</span>
                <span dir="ltr" className="font-headline text-2xl sm:text-[28px] font-bold text-[#DDE3EC] tabular-nums text-right">
                  {activeRelease?.version || APP_CURRENT_VERSION}
                </span>
              </div>
              <span className="w-12 h-12 rounded-full bg-[#06B6D4]/20 border border-[#4CD7F6]/40 flex items-center justify-center text-[#4CD7F6] shrink-0">
                <BadgeCheck className="w-6 h-6" aria-hidden="true" />
              </span>
            </div>

            <div className="relative rounded-[24px] border border-[#3D494C]/45 bg-[#1A2027]/65 backdrop-blur-xl p-6 flex items-center justify-between overflow-hidden">
              <div className="flex flex-col gap-1">
                <span className="font-body text-sm text-[#BCC9CD]">الحسابات المسجلة</span>
                <span className="font-headline text-2xl sm:text-[28px] font-bold text-[#DDE3EC] tabular-nums">
                  {loadingSubscribers ? '...' : toArabicDigits(subscribers.length)}
                </span>
              </div>
              <span className="w-12 h-12 rounded-full bg-[#252B31]/80 border border-[#3D494C]/45 flex items-center justify-center text-[#7BD0FF] shrink-0">
                <Smartphone className="w-6 h-6" aria-hidden="true" />
              </span>
            </div>

            <div className="relative rounded-[24px] border border-[#3D494C]/45 bg-[#1A2027]/65 backdrop-blur-xl p-6 flex items-center justify-between overflow-hidden">
              <div className="flex flex-col gap-1">
                <span className="font-body text-sm text-[#BCC9CD]">حالة خادم التحديثات</span>
                <span
                  className={`font-headline text-2xl sm:text-[28px] font-bold ${
                    serverOnline === false ? 'text-rose-400' : 'text-[#4CD7F6]'
                  }`}
                >
                  {serverOnline === null ? 'جارٍ الفحص...' : serverOnline ? 'متصل' : 'غير متصل'}
                </span>
              </div>
              <span
                className={`w-12 h-12 rounded-full flex items-center justify-center border shrink-0 ${
                  serverOnline === false
                    ? 'bg-rose-500/15 border-rose-400/40 text-rose-400'
                    : 'bg-[#06B6D4]/20 border-[#4CD7F6]/40 text-[#4CD7F6]'
                }`}
              >
                {serverOnline === false ? (
                  <CloudOff className="w-6 h-6" aria-hidden="true" />
                ) : (
                  <CloudCheck className="w-6 h-6" aria-hidden="true" />
                )}
              </span>
            </div>
          </section>

          {/* TAB 1: APP UPDATES */}
          {activeTab === 'updates' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Publish Update Form (7 cols) */}
              <section
                aria-label="إصدار تحديث جديد"
                className="lg:col-span-7 rounded-[28px] border border-[#4CD7F6]/35 bg-[#1A2027]/65 backdrop-blur-xl p-6 sm:p-8 flex flex-col gap-6 shadow-2xl"
              >
                <div className="flex flex-col gap-1.5">
                  <h1 className="font-headline text-2xl sm:text-[28px] font-bold text-[#DDE3EC]">
                    إرسال تحديث جديد للتطبيق
                  </h1>
                  <p className="font-body text-sm text-[#BCC9CD]">
                    سيصل إشعار التحديث تلقائياً لجميع أجهزة التلفاز والهواتف عند فتح التطبيق.
                  </p>
                </div>

                <form onSubmit={handlePublish} className="flex flex-col gap-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="flex flex-col gap-1.5">
                      <span className="font-label text-sm font-semibold text-[#DDE3EC]">
                        رقم الإصدار الجديد
                      </span>
                      <input
                        type="text"
                        dir="ltr"
                        maxLength={32}
                        value={versionDraft}
                        onChange={(e) => {
                          setVersionDraft(e.target.value);
                          if (formError) setFormError(null);
                        }}
                        placeholder="v2.2.0"
                        className="tv-focus w-full rounded-2xl bg-[#090F15]/80 border border-[#4CD7F6]/30 px-4 py-2.5 text-sm text-[#DDE3EC] text-left focus:border-[#4CD7F6] outline-none"
                      />
                    </label>

                    <div className="flex flex-col gap-1.5">
                      <span className="font-label text-sm font-semibold text-[#DDE3EC]">
                        نوع التحديث
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setIsMandatoryDraft(true)}
                          className={`tv-focus px-3 py-2.5 rounded-2xl font-label text-xs sm:text-sm font-semibold border transition-colors cursor-pointer ${
                            isMandatoryDraft
                              ? 'bg-[#06B6D4]/20 border-[#4CD7F6]/60 text-[#4CD7F6]'
                              : 'bg-[#090F15]/80 border-[#3D494C]/45 text-[#BCC9CD] hover:text-[#DDE3EC]'
                          }`}
                        >
                          تحديث إجباري
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsMandatoryDraft(false)}
                          className={`tv-focus px-3 py-2.5 rounded-2xl font-label text-xs sm:text-sm font-semibold border transition-colors cursor-pointer ${
                            !isMandatoryDraft
                              ? 'bg-[#06B6D4]/20 border-[#4CD7F6]/60 text-[#4CD7F6]'
                              : 'bg-[#090F15]/80 border-[#3D494C]/45 text-[#BCC9CD] hover:text-[#DDE3EC]'
                          }`}
                        >
                          اختياري
                        </button>
                      </div>
                    </div>
                  </div>

                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-sm font-semibold text-[#DDE3EC]">
                      رابط ملف التحديث المباشر (APK / Store)
                    </span>
                    <input
                      type="url"
                      dir="ltr"
                      maxLength={600}
                      value={downloadUrlDraft}
                      onChange={(e) => {
                        setDownloadUrlDraft(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="https://shsti-tv.vercel.app/releases/shashti-v2.2.0.apk"
                      className="tv-focus w-full rounded-2xl bg-[#090F15]/80 border border-[#4CD7F6]/30 px-4 py-2.5 text-sm text-[#DDE3EC] text-left focus:border-[#4CD7F6] outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-sm font-semibold text-[#DDE3EC]">
                      ملاحظات التحديث للمستخدمين
                    </span>
                    <textarea
                      rows={3}
                      maxLength={RELEASE_NOTES_MAX_LENGTH}
                      value={notesDraft}
                      onChange={(e) => {
                        setNotesDraft(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="اكتب كل ميزة جديدة في سطر مستقل..."
                      className="tv-focus w-full rounded-2xl bg-[#090F15]/80 border border-[#4CD7F6]/30 px-4 py-3 text-sm text-[#DDE3EC] leading-relaxed focus:border-[#4CD7F6] outline-none"
                    />
                  </label>

                  {formError && (
                    <div
                      role="alert"
                      className="px-4 py-2.5 rounded-xl bg-rose-500/12 border border-rose-400/35 text-rose-300 text-xs sm:text-sm font-semibold"
                    >
                      {formError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                    <button
                      type="submit"
                      disabled={publishing}
                      className="tv-focus inline-flex items-center gap-2 px-7 py-2.5 rounded-full bg-[#06B6D4] text-[#003640] hover:bg-[#4CD7F6] font-label text-sm font-extrabold shadow-lg disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {publishing ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Upload className="w-4 h-4" strokeWidth={2.3} aria-hidden="true" />
                      )}
                      <span>{publishing ? 'جارٍ النشر...' : 'نشر التحديث الآن'}</span>
                    </button>

                    <span className="font-body text-xs text-[#BCC9CD]">
                      {lastCheckTime ? `آخر فحص للخادم: ${lastCheckTime}` : `الإصدار الحالي للتطبيق: ${APP_CURRENT_VERSION}`}
                    </span>
                  </div>
                </form>
              </section>

              {/* Release History (5 cols) */}
              <section
                aria-label="سجل الإصدارات السابقة"
                className="lg:col-span-5 rounded-[28px] border border-[#3D494C]/45 bg-[#1A2027]/65 backdrop-blur-xl p-6 flex flex-col gap-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-xl font-bold text-[#DDE3EC]">
                    سجل الإصدارات
                  </h2>
                  <span className="font-body text-xs text-[#BCC9CD] tabular-nums">
                    {toArabicDigits(releases.length)} إصدار
                  </span>
                </div>

                {loadingReleases ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#BCC9CD]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#4CD7F6]" aria-hidden="true" />
                    <span>جارٍ تحميل السجل...</span>
                  </div>
                ) : releases.length === 0 ? (
                  <div className="py-8 px-4 rounded-2xl bg-[#090F15]/60 border border-[#3D494C]/35 text-center flex flex-col gap-1.5">
                    <span className="text-sm font-bold text-[#DDE3EC]">لا توجد إصدارات منشورة بعد</span>
                    <span className="text-xs text-[#BCC9CD]">
                      استخدم النموذج لنشر أول تحديث يظهر لمستخدمي شاشتي.
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5 max-h-[420px] overflow-y-auto pl-1">
                    {releases.map((rel) => (
                      <div
                        key={rel.id}
                        className={`rounded-2xl p-4 flex flex-col gap-2.5 border ${
                          rel.isActive
                            ? 'bg-[#090F15]/80 border-[#4CD7F6]/45'
                            : 'bg-[#090F15]/55 border-[#3D494C]/35'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-col gap-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                dir="ltr"
                                className="font-title text-base font-bold text-[#DDE3EC] tabular-nums"
                              >
                                {rel.version}
                              </span>
                              {rel.isActive && (
                                <span className="px-2.5 py-0.5 rounded-full bg-[#06B6D4]/20 border border-[#4CD7F6]/40 text-[#4CD7F6] text-[11px] font-label font-semibold">
                                  نشط حالياً
                                </span>
                              )}
                              {rel.isMandatory && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[11px] font-label font-semibold">
                                  إجباري
                                </span>
                              )}
                            </div>
                            <span className="font-body text-xs text-[#BCC9CD] line-clamp-2">
                              {rel.notes}
                            </span>
                          </div>
                          <span className="font-body text-[11px] text-[#BCC9CD] tabular-nums shrink-0">
                            {formatDateArabic(rel.updatedAtMs)}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 pt-1 border-t border-[#3D494C]/30">
                          <button
                            type="button"
                            onClick={() => onPreviewUpdate(rel)}
                            className="tv-focus px-3 py-1 rounded-full bg-[#252B31]/80 border border-[#3D494C]/45 text-xs font-label font-semibold text-[#DDE3EC] hover:border-[#4CD7F6]/60 cursor-pointer"
                          >
                            معاينة
                          </button>
                          {!rel.isActive && (
                            <button
                              type="button"
                              onClick={() => void handleActivate(rel)}
                              className="tv-focus px-3 py-1 rounded-full bg-[#06B6D4]/20 border border-[#4CD7F6]/45 text-xs font-label font-semibold text-[#4CD7F6] hover:bg-[#06B6D4]/30 cursor-pointer"
                            >
                              تفعيل
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteRelease(rel)}
                            aria-label={`حذف ${rel.version}`}
                            className="tv-focus mr-auto w-7 h-7 rounded-full flex items-center justify-center text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 2: SOURCES & AUTOMATIC DRIFT MONITORING */}
          {activeTab === 'sources' && (
            <section
              aria-label="مراقبة المصادر والنطاقات البديلة"
              className="rounded-[28px] border border-[#4CD7F6]/30 bg-[#1A2027]/65 backdrop-blur-xl p-6 sm:p-8 flex flex-col gap-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <h2 className="font-headline text-2xl font-bold text-[#DDE3EC]">
                    مراقبة المصادر واكتشاف التغيرات
                  </h2>
                  <p className="font-body text-sm text-[#BCC9CD]">
                    فحص بنية المواقع تلقائياً وتحديث النطاقات البديلة فوراً دون إعادة بناء التطبيق.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleProbeAllSources()}
                    disabled={probingSources}
                    className="tv-focus inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#06B6D4] text-[#003640] hover:bg-[#4CD7F6] font-label text-sm font-extrabold disabled:opacity-60 cursor-pointer"
                  >
                    {probingSources ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Activity className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>{probingSources ? 'جارٍ الفحص الشامل...' : 'فحص شامل الآن'}</span>
                  </button>
                </div>
              </div>

              {healthSummary && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 border-y border-[#3D494C]/40 text-sm">
                  <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold tabular-nums">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    سليم: {toArabicDigits(healthSummary.healthyCount)}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-orange-200 font-semibold tabular-nums">
                    <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                    تغيّر بالبنية: {toArabicDigits(healthSummary.changedCount)}
                  </span>
                  <span className="text-amber-200 font-semibold tabular-nums">
                    تراجع: {toArabicDigits(healthSummary.degradedCount)}
                  </span>
                  <span className="text-rose-300 font-semibold tabular-nums">
                    محظور: {toArabicDigits(healthSummary.blockedCount)}
                  </span>
                  <span className="text-slate-300 font-semibold tabular-nums">
                    غير متصل: {toArabicDigits(healthSummary.offlineCount)}
                  </span>
                </div>
              )}

              {sourceError && (
                <div
                  role="alert"
                  className="px-4 py-2.5 rounded-xl bg-rose-500/12 border border-rose-400/35 text-rose-300 text-xs sm:text-sm font-semibold"
                >
                  {sourceError}
                </div>
              )}

              <div className="flex flex-col divide-y divide-[#3D494C]/40">
                {SOURCE_ORDER.map((sourceId) => {
                  const report = healthBySource[sourceId];
                  const statusMeta = HEALTH_STATUS_META[report?.status || 'offline'];
                  const defaultHost = DEFAULT_SOURCE_HOSTS[sourceId];
                  const savedHost = sourceConfigs[sourceId]?.mirrorHost || '';
                  const draftHost = mirrorDrafts[sourceId] ?? '';
                  const isEnabled = enabledDrafts[sourceId] !== false;
                  const isSaving = savingSourceId === sourceId;
                  const posterPct = report ? Math.round(report.posterCoverage * 100) : 0;

                  return (
                    <div key={sourceId} className="py-5 first:pt-1 last:pb-1 flex flex-col gap-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex flex-col gap-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-title text-base font-bold text-[#DDE3EC]">
                              {SOURCE_META[sourceId].label}
                            </span>
                            <span
                              dir="ltr"
                              className="text-xs font-mono text-[#7BD0FF]"
                            >
                              {report?.activeHost || savedHost || defaultHost}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full border text-[11px] font-label font-semibold ${statusMeta.badgeClass}`}
                            >
                              {statusMeta.label}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#BCC9CD] tabular-nums">
                            <span>الأعمال: {toArabicDigits(report?.itemCount ?? 0)}</span>
                            <span>·</span>
                            <span>الأغلفة: {toArabicDigits(posterPct)}%</span>
                            <span>·</span>
                            <span>
                              الأقسام: {toArabicDigits(report?.feedsOk ?? 0)}/{toArabicDigits(report?.feedsTotal ?? 0)}
                            </span>
                            {report?.lastCheckedAt ? (
                              <>
                                <span>·</span>
                                <span>آخر فحص: {formatDateArabic(report.lastCheckedAt)}</span>
                              </>
                            ) : null}
                            {report?.latencyMs ? (
                              <>
                                <span>·</span>
                                <span dir="ltr">{report.latencyMs}ms</span>
                              </>
                            ) : null}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setEnabledDrafts((prev) => ({ ...prev, [sourceId]: !isEnabled }))
                          }
                          className={`tv-focus px-3.5 py-1.5 rounded-full text-xs font-label font-semibold border cursor-pointer shrink-0 ${
                            isEnabled
                              ? 'bg-[#06B6D4]/20 border-[#4CD7F6]/45 text-[#4CD7F6]'
                              : 'bg-[#090F15]/80 border-[#3D494C]/50 text-[#BCC9CD]'
                          }`}
                        >
                          {isEnabled ? 'مفعّل' : 'موقوف'}
                        </button>
                      </div>

                      {report && report.changes.length > 0 && (
                        <div className="rounded-2xl bg-[#090F15]/70 border border-amber-400/25 px-4 py-3 flex flex-col gap-1.5">
                          {report.changes.map((msg, i) => (
                            <div
                              key={`${sourceId}-chg-${i}`}
                              className="flex items-start gap-2 text-xs text-amber-100 leading-relaxed"
                            >
                              <AlertTriangle
                                className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                              <span>{msg}</span>
                            </div>
                          ))}
                          {report.detectedRedirectHost && (
                            <div className="pt-1.5">
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() =>
                                  void handleSaveSourceConfig(sourceId, report.detectedRedirectHost)
                                }
                                className="tv-focus inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-400/20 border border-amber-300/50 text-amber-100 text-xs font-label font-bold hover:bg-amber-400/30 disabled:opacity-60 cursor-pointer"
                              >
                                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>اعتماد النطاق الجديد ({report.detectedRedirectHost})</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2.5">
                        <label className="flex-1 min-w-[220px] flex items-center gap-2 rounded-2xl bg-[#090F15]/80 border border-[#3D494C]/55 px-3.5 py-2 focus-within:border-[#4CD7F6]">
                          <Globe className="w-4 h-4 text-[#7BD0FF] shrink-0" aria-hidden="true" />
                          <input
                            type="text"
                            dir="ltr"
                            value={draftHost}
                            onChange={(e) =>
                              setMirrorDrafts((prev) => ({
                                ...prev,
                                [sourceId]: e.target.value,
                              }))
                            }
                            placeholder={`النطاق الافتراضي: ${defaultHost}`}
                            className="w-full bg-transparent text-xs sm:text-sm text-[#DDE3EC] placeholder:text-[#BCC9CD]/55 outline-none text-left"
                          />
                        </label>

                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleSaveSourceConfig(sourceId)}
                          className="tv-focus inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#252B31]/90 border border-[#4CD7F6]/40 text-[#4CD7F6] hover:bg-[#06B6D4]/20 font-label text-xs sm:text-sm font-semibold disabled:opacity-60 cursor-pointer"
                        >
                          {isSaving ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Save className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>حفظ الإعداد</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* TAB 3: CONTENT & CHANNELS */}
          {activeTab === 'content' && (
            <section className="rounded-[28px] border border-[#4CD7F6]/30 bg-[#1A2027]/65 backdrop-blur-xl p-6 sm:p-8 flex flex-col gap-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <h2 className="font-headline text-2xl font-bold text-[#DDE3EC]">
                    ملخص المحتوى والقنوات المباشرة
                  </h2>
                  <p className="font-body text-sm text-[#BCC9CD]">
                    الأعداد الحالية المحمّلة من مكتبة شاشتي الحقيقية.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onSyncSources}
                  disabled={isSyncing}
                  className="tv-focus inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#06B6D4] text-[#003640] font-label text-sm font-bold disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{isSyncing ? 'جارٍ التحديث...' : 'مزامنة المكتبة الآن'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {(
                  [
                    { id: 'series', label: 'المسلسلات', count: catalogStats.series, icon: Clapperboard },
                    { id: 'movies', label: 'الأفلام', count: catalogStats.movies, icon: Film },
                    { id: 'live', label: 'التلفاز', count: catalogStats.live, icon: Radio },
                    { id: 'sports', label: 'الرياضة', count: catalogStats.sports, icon: Trophy },
                  ] as const
                ).map((entry) => {
                  const Icon = entry.icon;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => onOpenSection(entry.id)}
                      className="tv-focus rounded-2xl bg-[#090F15]/75 border border-[#3D494C]/45 hover:border-[#4CD7F6]/55 p-5 flex flex-col gap-3 text-right transition-colors cursor-pointer"
                    >
                      <span className="w-10 h-10 rounded-xl bg-[#06B6D4]/20 border border-[#4CD7F6]/35 flex items-center justify-center text-[#4CD7F6]">
                        <Icon className="w-5 h-5" aria-hidden="true" />
                      </span>
                      <div className="flex flex-col gap-0.5">
                        <span className="font-body text-xs text-[#BCC9CD]">{entry.label}</span>
                        <span className="font-headline text-2xl font-bold text-[#DDE3EC] tabular-nums">
                          {toArabicDigits(entry.count)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* TAB 3: SUBSCRIBERS */}
          {activeTab === 'subscribers' && (
            <section className="rounded-[28px] border border-[#4CD7F6]/30 bg-[#1A2027]/65 backdrop-blur-xl p-6 sm:p-8 flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <h2 className="font-headline text-2xl font-bold text-[#DDE3EC]">
                    المشتركين المسجلين
                  </h2>
                  <p className="font-body text-sm text-[#BCC9CD]">
                    قائمة الحسابات الحقيقية المحفوظة في قاعدة البيانات.
                  </p>
                </div>
                <input
                  type="search"
                  value={subscriberSearch}
                  onChange={(e) => setSubscriberSearch(e.target.value)}
                  placeholder="ابحث بالاسم أو البريد..."
                  className="tv-focus w-full sm:w-64 rounded-full bg-[#090F15]/80 border border-[#4CD7F6]/30 px-4 py-2 text-sm text-[#DDE3EC] placeholder:text-[#BCC9CD]/70 focus:border-[#4CD7F6] outline-none"
                />
              </div>

              {loadingSubscribers ? (
                <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#BCC9CD]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#4CD7F6]" aria-hidden="true" />
                  <span>جارٍ تحميل الحسابات...</span>
                </div>
              ) : filteredSubscribers.length === 0 ? (
                <div className="py-8 px-4 rounded-2xl bg-[#090F15]/60 border border-[#3D494C]/35 text-center text-sm text-[#BCC9CD]">
                  لا توجد حسابات مطابقة للعرض حالياً.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse">
                    <thead>
                      <tr className="border-b border-[#3D494C]/45 text-xs font-label text-[#BCC9CD]">
                        <th className="py-3 px-3">الاسم</th>
                        <th className="py-3 px-3">البريد الإلكتروني</th>
                        <th className="py-3 px-3">المظهر</th>
                        <th className="py-3 px-3">آخر تحديث</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSubscribers.map((sub) => (
                        <tr
                          key={sub.uid}
                          className="border-b border-[#3D494C]/25 text-sm hover:bg-[#090F15]/40"
                        >
                          <td className="py-3 px-3 font-semibold text-[#DDE3EC]">
                            {sub.displayName}
                          </td>
                          <td className="py-3 px-3 text-[#BCC9CD]" dir="ltr">
                            {sub.email}
                          </td>
                          <td className="py-3 px-3 text-xs text-[#4CD7F6]">
                            {sub.themeMode === 'day' ? 'نهاري' : 'ليلي'}
                          </td>
                          <td className="py-3 px-3 text-xs text-[#BCC9CD] tabular-nums">
                            {formatDateArabic(sub.updatedAtMs)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* TAB 4: GLOBAL ANNOUNCEMENTS */}
          {activeTab === 'announcements' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section className="lg:col-span-6 rounded-[28px] border border-[#4CD7F6]/35 bg-[#1A2027]/65 backdrop-blur-xl p-6 sm:p-8 flex flex-col gap-5">
                <div className="flex flex-col gap-1">
                  <h2 className="font-headline text-2xl font-bold text-[#DDE3EC]">
                    إرسال إشعار عام
                  </h2>
                  <p className="font-body text-sm text-[#BCC9CD]">
                    تظهر الإشعارات النشطة في جرس التنبيهات لجميع مستخدمي التطبيق.
                  </p>
                </div>

                <form onSubmit={handleCreateAnnouncement} className="flex flex-col gap-4">
                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-sm font-semibold text-[#DDE3EC]">
                      عنوان الإشعار
                    </span>
                    <input
                      type="text"
                      maxLength={ANNOUNCEMENT_TITLE_MAX_LENGTH}
                      value={annTitle}
                      onChange={(e) => {
                        setAnnTitle(e.target.value);
                        if (annError) setAnnError(null);
                      }}
                      placeholder="مثال: إضافة قنوات رياضية جديدة"
                      className="tv-focus w-full rounded-2xl bg-[#090F15]/80 border border-[#4CD7F6]/30 px-4 py-2.5 text-sm text-[#DDE3EC] focus:border-[#4CD7F6] outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-sm font-semibold text-[#DDE3EC]">
                      نص الإشعار
                    </span>
                    <textarea
                      rows={3}
                      maxLength={ANNOUNCEMENT_MESSAGE_MAX_LENGTH}
                      value={annMessage}
                      onChange={(e) => {
                        setAnnMessage(e.target.value);
                        if (annError) setAnnError(null);
                      }}
                      placeholder="اكتب تفاصيل الرسالة التي ستظهر للمستخدمين..."
                      className="tv-focus w-full rounded-2xl bg-[#090F15]/80 border border-[#4CD7F6]/30 px-4 py-3 text-sm text-[#DDE3EC] focus:border-[#4CD7F6] outline-none"
                    />
                  </label>

                  <div className="flex items-center gap-2">
                    {(
                      [
                        { id: 'update', label: 'تحديث' },
                        { id: 'info', label: 'معلومة' },
                        { id: 'warning', label: 'تنبيه' },
                      ] as const
                    ).map((lv) => (
                      <button
                        key={lv.id}
                        type="button"
                        onClick={() => setAnnLevel(lv.id)}
                        className={`tv-focus px-4 py-1.5 rounded-full text-xs font-label font-semibold border cursor-pointer ${
                          annLevel === lv.id
                            ? 'bg-[#06B6D4]/20 border-[#4CD7F6]/60 text-[#4CD7F6]'
                            : 'bg-[#090F15]/75 border-[#3D494C]/45 text-[#BCC9CD]'
                        }`}
                      >
                        {lv.label}
                      </button>
                    ))}
                  </div>

                  {annError && (
                    <div role="alert" className="px-4 py-2 rounded-xl bg-rose-500/12 border border-rose-400/35 text-rose-300 text-xs font-semibold">
                      {annError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingAnn}
                    className="tv-focus self-start inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#06B6D4] text-[#003640] hover:bg-[#4CD7F6] font-label text-sm font-extrabold disabled:opacity-60 cursor-pointer"
                  >
                    {savingAnn ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Megaphone className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>{savingAnn ? 'جارٍ الإرسال...' : 'نشر الإشعار'}</span>
                  </button>
                </form>
              </section>

              <section className="lg:col-span-6 rounded-[28px] border border-[#3D494C]/45 bg-[#1A2027]/65 backdrop-blur-xl p-6 flex flex-col gap-4">
                <h3 className="font-headline text-xl font-bold text-[#DDE3EC]">
                  الإشعارات المنشورة
                </h3>
                {loadingAnnouncements ? (
                  <div className="py-8 flex items-center justify-center gap-2 text-sm text-[#BCC9CD]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#4CD7F6]" aria-hidden="true" />
                    <span>جارٍ التحميل...</span>
                  </div>
                ) : announcements.length === 0 ? (
                  <div className="py-8 px-4 rounded-2xl bg-[#090F15]/60 border border-[#3D494C]/35 text-center text-sm text-[#BCC9CD]">
                    لا توجد إشعارات عامة منشورة حالياً.
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {announcements.map((ann) => (
                      <div
                        key={ann.id}
                        className="rounded-2xl bg-[#090F15]/70 border border-[#3D494C]/45 p-4 flex flex-col gap-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-title text-sm font-bold text-[#DDE3EC]">
                            {ann.title}
                          </span>
                          <span className="text-[11px] text-[#BCC9CD] tabular-nums shrink-0">
                            {formatDateArabic(ann.createdAtMs)}
                          </span>
                        </div>
                        <p className="text-xs text-[#BCC9CD] leading-relaxed">{ann.message}</p>
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => void handleToggleAnn(ann)}
                            className={`tv-focus px-3 py-1 rounded-full text-[11px] font-label font-semibold border cursor-pointer ${
                              ann.isActive
                                ? 'bg-[#06B6D4]/20 border-[#4CD7F6]/45 text-[#4CD7F6]'
                                : 'bg-[#252B31]/70 border-[#3D494C]/45 text-[#BCC9CD]'
                            }`}
                          >
                            {ann.isActive ? 'نشط' : 'موقوف'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteAnn(ann)}
                            aria-label="حذف الإشعار"
                            className="tv-focus mr-auto w-7 h-7 rounded-full flex items-center justify-center text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
