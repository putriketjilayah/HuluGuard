import React from 'react';
import {
  ClipboardCheck,
  Compass,
  History,
  MapPin,
  Mountain,
  PlusSquare,
  Settings,
  ShieldCheck,
  UserCircle2,
} from 'lucide-react';
import type { OfflineAppState } from '../hooks/useOfflineStatus';
import { useI18n } from '../i18n/I18nContext';
import type { AppPage, UserRole } from '../types/huluguard';

interface AppShellProps {
  role: UserRole;
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onSwitchRole: () => void;
  offlineState: OfflineAppState;
  activeHikerId: string | null;
  children: React.ReactNode;
}

interface NavItem {
  id: AppPage;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
}

const HIKER_NAV: NavItem[] = [
  { id: 'beranda', labelKey: 'nav.home', icon: Compass },
  { id: 'ekspedisi', labelKey: 'nav.expeditions', icon: PlusSquare },
  { id: 'peta', labelKey: 'nav.map', icon: MapPin },
  { id: 'riwayat', labelKey: 'nav.history', icon: History },
  { id: 'profil', labelKey: 'nav.profile', icon: UserCircle2 },
];

const OFFICER_NAV: NavItem[] = [
  { id: 'beranda', labelKey: 'nav.home', icon: Compass },
  { id: 'pemeriksaan', labelKey: 'nav.inspections', icon: ClipboardCheck },
  { id: 'peta', labelKey: 'nav.map', icon: MapPin },
  { id: 'riwayat', labelKey: 'nav.history', icon: History },
  { id: 'pengaturan', labelKey: 'nav.settings', icon: Settings },
];

export const AppShell: React.FC<AppShellProps> = ({
  role,
  activePage,
  onNavigate,
  onSwitchRole,
  offlineState,
  activeHikerId,
  children,
}) => {
  const { t } = useI18n();
  const navItems = role === 'pendaki' ? HIKER_NAV : OFFICER_NAV;
  const roleLabel = role === 'pendaki' ? t('nav.hiker') : t('nav.officer');

  return (
    <div className="min-h-dvh bg-[#F7F5ED] text-[#263F35] flex flex-col">
      {/* Zone 1–3 Desktop & Mobile Compact Top Bar (<= 64px) */}
      <header className="sticky top-0 z-30 h-[52px] md:h-16 border-b border-[#263F35]/10 bg-[#F7F5ED]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 md:gap-8 px-4 sm:px-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('beranda')}
            className="text-lg font-semibold tracking-tight text-[#263F35] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#263F35]"
          >
            {t('app.name')}
          </button>

          {/* Zone 2: Desktop Single-Line Navigation */}
          <nav
            aria-label={t('nav.home')}
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {navItems.map((item) => {
              const isActive =
                activePage === item.id ||
                (role === 'pendaki' && item.id === 'profil' && activePage === 'pengaturan');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`py-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    isActive
                      ? 'border-[#263F35] text-[#263F35] font-semibold'
                      : 'border-transparent text-[#607565] hover:text-[#263F35]'
                  }`}
                >
                  {t(item.labelKey)}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action (Role Switcher) */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onSwitchRole}
              className="inline-flex min-h-[40px] md:min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/75 px-3.5 py-1.5 text-xs sm:text-sm font-medium text-[#263F35] transition-colors hover:bg-[#EAE9DD] whitespace-nowrap shrink-0"
            >
              {role === 'petugas' ? (
                <ShieldCheck className="h-4 w-4 text-[#263F35]" aria-hidden="true" />
              ) : (
                <Mountain className="h-4 w-4 text-[#263F35]" aria-hidden="true" />
              )}
              <span>
                {t('nav.rolePrefix')}: {roleLabel}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Quiet non-sticky connectivity, demo indicator, & identity strip */}
      <div className="border-b border-[#263F35]/8 bg-[#EAE9DD]/45">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2 text-xs text-[#3E5246]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#263F35]">
              {offlineState.isOnline ? t('app.onlineStatus') : t('app.offlineStatus')}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {offlineState.modelReadyOffline
                ? t('app.modelReady')
                : t('app.modelPending')}
            </span>
            {offlineState.isDemoMode && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold tracking-wide text-[#8C623D]">
                  {t('app.demoBadge')}
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-3 text-[#607565]">
            {role === 'pendaki' && activeHikerId && (
              <span className="font-mono font-semibold text-[#263F35]">
                {activeHikerId}
              </span>
            )}
            <span className="hidden sm:inline">{t('app.tagline')}</span>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 pt-6 pb-24 md:pb-12">
        {children}
      </main>

      {/* Mobile Bottom Tab Bar (64px height; 52 + 64 = 116px / 844px = 13.7% <= 15% cap) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe border-t border-[#263F35]/12 bg-[#F7F5ED]/95 backdrop-blur-md"
      >
        <div className="grid h-full grid-cols-5 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              activePage === item.id ||
              (role === 'pendaki' && item.id === 'profil' && activePage === 'pengaturan');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
                  isActive
                    ? 'text-[#263F35] font-semibold'
                    : 'text-[#607565] hover:text-[#263F35]'
                }`}
              >
                <Icon
                  className={`h-5 w-5 ${isActive ? 'stroke-[2.2]' : 'stroke-[1.7]'}`}
                  aria-hidden="true"
                />
                <span className="text-[11px] leading-tight whitespace-nowrap truncate max-w-full">
                  {t(item.labelKey)}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
