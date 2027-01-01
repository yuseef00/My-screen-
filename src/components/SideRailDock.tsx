import { useState } from 'react';
import {
  Clapperboard,
  Film,
  Flame,
  Home,
  Menu,
  Radio,
  Settings,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import type { ScreenId, SectionId } from '../types/media';

interface SideRailDockProps {
  screen: ScreenId;
  isAdmin?: boolean;
  onNavigateHome: () => void;
  onNavigateSection: (section: Exclude<SectionId, 'home'>) => void;
  onNavigateSettings: () => void;
  onNavigateAdmin?: () => void;
}

export function SideRailDock({
  screen,
  isAdmin = false,
  onNavigateHome,
  onNavigateSection,
  onNavigateSettings,
  onNavigateAdmin,
}: SideRailDockProps) {
  const [collapsed, setCollapsed] = useState(false);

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
      key: 'movies',
      label: 'الأفلام',
      active: screen.type === 'section' && screen.section === 'movies',
      icon: Film,
      action: () => onNavigateSection('movies'),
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
      key: 'live',
      label: 'البث المباشر',
      active: screen.type === 'section' && screen.section === 'live',
      icon: Radio,
      action: () => onNavigateSection('live'),
    },
    {
      key: 'trending',
      label: 'الأكثر مشاهدة',
      active: screen.type === 'section' && screen.section === 'trending',
      icon: Flame,
      action: () => onNavigateSection('trending'),
    },
    {
      key: 'sports',
      label: 'رياضة',
      active: screen.type === 'section' && screen.section === 'sports',
      icon: Trophy,
      action: () => onNavigateSection('sports'),
    },
  ];

  const isSettingsActive = screen.type === 'settings';

  return (
    <aside
      aria-label="القائمة الجانبية"
      className={`hidden md:flex flex-col justify-between shrink-0 h-screen sticky top-0 glass-rail border-l z-30 transition-[width] duration-200 ${
        collapsed ? 'w-[76px] p-3' : 'w-52 p-5'
      }`}
    >
      <div className="flex flex-col gap-7">
        {/* Menu Toggle + 4K TV Label */}
        <div
          className={`flex items-center ${
            collapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'توسيع القائمة' : 'طي القائمة'}
            title={collapsed ? 'توسيع القائمة' : 'طي القائمة'}
            className="tv-focus w-10 h-10 rounded-2xl surface-elevated flex items-center justify-center text-ink hover:border-[var(--accent)] transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
          </button>
          {!collapsed && (
            <span className="font-display text-xs font-bold tracking-wider accent-text">
              4K TV
            </span>
          )}
        </div>

        {/* Primary TV Categories */}
        <nav aria-label="أقسام شاشتي" className="flex flex-col gap-2">
          {items.map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.key}
                type="button"
                onClick={entry.action}
                aria-label={entry.label}
                aria-current={entry.active ? 'page' : undefined}
                title={collapsed ? entry.label : undefined}
                className={`tv-focus flex items-center rounded-2xl text-sm font-label font-semibold transition-colors cursor-pointer border ${
                  collapsed ? 'justify-center w-12 h-11 mx-auto px-0' : 'gap-2.5 px-3.5 py-2.5'
                } ${
                  entry.active
                    ? 'accent-bg-soft shadow-sm'
                    : 'border-transparent text-muted hover:text-ink hover:bg-slate-500/10'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={entry.active ? 2.2 : 1.9} aria-hidden="true" />
                {!collapsed && <span className="truncate">{entry.label}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Account Settings (+ Admin shortcut when authorized) */}
      <div className="flex flex-col gap-2">
        {isAdmin && onNavigateAdmin && (
          <button
            type="button"
            onClick={onNavigateAdmin}
            aria-label="لوحة الإدارة"
            title={collapsed ? 'لوحة الإدارة' : undefined}
            className={`tv-focus flex items-center rounded-2xl text-sm font-label font-semibold transition-colors cursor-pointer border bg-[#06B6D4]/15 border-[#4CD7F6]/45 text-[#4CD7F6] hover:bg-[#06B6D4]/25 ${
              collapsed ? 'justify-center w-12 h-11 mx-auto px-0' : 'gap-2.5 px-3.5 py-2.5'
            }`}
          >
            <ShieldCheck className="w-[18px] h-[18px] shrink-0" strokeWidth={2.1} aria-hidden="true" />
            {!collapsed && <span className="truncate">لوحة الإدارة</span>}
          </button>
        )}

        <button
          type="button"
          onClick={onNavigateSettings}
          aria-label="إعدادات الحساب"
          aria-current={isSettingsActive ? 'page' : undefined}
          title={collapsed ? 'إعدادات الحساب' : undefined}
          className={`tv-focus flex items-center rounded-2xl text-sm font-label font-semibold transition-colors cursor-pointer border ${
            collapsed ? 'justify-center w-12 h-11 mx-auto px-0' : 'gap-2.5 px-3.5 py-2.5'
          } ${
            isSettingsActive
              ? 'accent-bg-soft shadow-sm'
              : 'surface-elevated text-muted hover:text-ink hover:border-[var(--accent)]'
          }`}
        >
          <Settings className="w-[18px] h-[18px] shrink-0" strokeWidth={isSettingsActive ? 2.2 : 1.9} aria-hidden="true" />
          {!collapsed && <span className="truncate">إعدادات الحساب</span>}
        </button>
      </div>
    </aside>
  );
}
