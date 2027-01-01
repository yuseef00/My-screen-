import { Clapperboard, Film, Home, Radio, Settings, Trophy } from 'lucide-react';
import type { ScreenId, SectionId } from '../types/media';

interface SideRailDockProps {
  screen: ScreenId;
  onNavigateHome: () => void;
  onNavigateSection: (section: Exclude<SectionId, 'home'>) => void;
  onNavigateSettings: () => void;
}

export function SideRailDock({
  screen,
  onNavigateHome,
  onNavigateSection,
  onNavigateSettings,
}: SideRailDockProps) {
  const items: {
    key: string;
    label: string;
    active: boolean;
    icon: typeof Home;
    action: () => void;
  }[] = [
    {
      key: 'home',
      label: 'الرئيسية',
      active: screen.type === 'home',
      icon: Home,
      action: onNavigateHome,
    },
    {
      key: 'series',
      label: 'المسلسلات',
      active:
        screen.type === 'detail' ||
        (screen.type === 'section' && screen.section === 'series'),
      icon: Clapperboard,
      action: () => onNavigateSection('series'),
    },
    {
      key: 'movies',
      label: 'الأفلام',
      active: screen.type === 'section' && screen.section === 'movies',
      icon: Film,
      action: () => onNavigateSection('movies'),
    },
    {
      key: 'live',
      label: 'بث مباشر',
      active: screen.type === 'section' && screen.section === 'live',
      icon: Radio,
      action: () => onNavigateSection('live'),
    },
    {
      key: 'sports',
      label: 'رياضة',
      active: screen.type === 'section' && screen.section === 'sports',
      icon: Trophy,
      action: () => onNavigateSection('sports'),
    },
  ];

  return (
    <aside
      aria-label="شريط التنقل السريع"
      className="hidden lg:flex flex-col items-center shrink-0 w-14 sticky top-24 self-start"
    >
      <div className="surface-panel rounded-2xl p-2 flex flex-col items-center gap-2">
        {items.map((entry) => {
          const Icon = entry.icon;
          return (
            <button
              key={entry.key}
              type="button"
              onClick={entry.action}
              aria-label={entry.label}
              title={entry.label}
              className={`tv-focus w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                entry.active
                  ? 'accent-bg shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/5'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
            </button>
          );
        })}

        <div className="w-6 h-px bg-slate-900/10 dark:bg-white/10 my-0.5" aria-hidden="true" />

        <button
          type="button"
          onClick={onNavigateSettings}
          aria-label="الحساب والإعدادات"
          title="الحساب والإعدادات"
          className={`tv-focus w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
            screen.type === 'settings'
              ? 'accent-bg shadow-sm'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/5'
          }`}
        >
          <Settings className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
