import React from 'react';
import { ArrowRight, Globe, KeyRound, Mountain, ShieldCheck, Sparkles } from 'lucide-react';
import type { OfflineAppState } from '../hooks/useOfflineStatus';
import { useI18n } from '../i18n/I18nContext';
import type { LanguageCode, UserRole } from '../types/huluguard';
import { MountainAccent } from './MountainAccent';
import { PWAInstallButton } from './PWAInstallButton';

interface RoleSelectorProps {
  offlineState: OfflineAppState;
  currentRole: UserRole;
  hasActiveSession: boolean;
  activeHikerName: string | null;
  activeHikerId: string | null;
  onChangeLanguage: (lang: LanguageCode) => void;
  onQuickStartDemo: (role: UserRole) => void;
  onOpenAuthScreen: () => void;
}

export const RoleSelector: React.FC<RoleSelectorProps> = ({
  offlineState,
  currentRole,
  hasActiveSession,
  activeHikerName,
  activeHikerId,
  onChangeLanguage,
  onQuickStartDemo,
  onOpenAuthScreen,
}) => {
  const { language, t } = useI18n();

  return (
    <div className="min-h-dvh bg-[#F7F5ED] text-[#263F35] flex flex-col justify-between">
      <header className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-5 pt-6 pb-4">
        <div className="flex items-baseline gap-3">
          <span className="text-xl font-semibold tracking-tight text-[#263F35]">
            {t('app.name')}
          </span>
          <span className="text-xs text-[#607565] hidden sm:inline">
            {t('app.tagline')}
          </span>
        </div>

        {/* Language Toggle right on Onboarding */}
        <div className="flex items-center gap-2" role="group" aria-label={t('onboarding.selectLanguageLabel')}>
          <Globe className="h-4 w-4 text-[#607565]" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onChangeLanguage('id-ID')}
            aria-pressed={language === 'id-ID'}
            className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              language === 'id-ID'
                ? 'bg-[#263F35] text-[#F7F5ED]'
                : 'border border-[#263F35]/20 bg-[#EAE9DD]/60 text-[#263F35] hover:bg-[#EAE9DD]'
            }`}
          >
            🇮🇩 Bahasa Indonesia
          </button>
          <button
            type="button"
            onClick={() => onChangeLanguage('en')}
            aria-pressed={language === 'en'}
            className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              language === 'en'
                ? 'bg-[#263F35] text-[#F7F5ED]'
                : 'border border-[#263F35]/20 bg-[#EAE9DD]/60 text-[#263F35] hover:bg-[#EAE9DD]'
            }`}
          >
            🇬🇧 English
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-6 md:py-10 flex flex-col justify-center">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          {/* Editorial Intro & Quiet Mountain Accent */}
          <div className="lg:col-span-6 space-y-5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#607565]">
              <span>{t('onboarding.eyebrow')}</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#8C623D]">{t('app.demoBadge')}</span>
            </div>

            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#263F35] leading-tight text-balance">
              {t('onboarding.headline')}
            </h1>

            <p className="text-base leading-relaxed text-[#3E5246] max-w-xl">
              {t('onboarding.description')}
            </p>

            <div className="relative overflow-hidden rounded-2xl border border-[#263F35]/10 bg-[#EAE9DD]/50 pt-4">
              <div className="px-5 pb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#3E5246]">
                <span>{t('onboarding.localNote')}</span>
                <span className="font-medium text-[#263F35]">
                  {offlineState.isOnline ? t('app.onlineStatus') : t('app.offlineStatus')}
                </span>
              </div>
              <MountainAccent className="h-24 w-full" />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenAuthScreen}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#263F35] px-5 py-2.5 text-sm font-medium text-[#F7F5ED] transition-colors hover:bg-[#1E332B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#263F35]"
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                <span>{t('onboarding.openAuth')}</span>
              </button>

              <PWAInstallButton />
            </div>
          </div>

          {/* Role Selection + Quick Demo Start */}
          <div className="lg:col-span-6 space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-[#3E5246]">
                {t('onboarding.rolePickerTitle')}
              </p>
              {hasActiveSession && activeHikerId && (
                <span className="text-xs font-mono text-[#607565]">
                  {activeHikerName} ({activeHikerId})
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => onQuickStartDemo('pendaki')}
              className="group w-full min-h-[112px] rounded-2xl border border-[#263F35]/15 bg-[#EAE9DD]/60 p-6 text-left transition-colors hover:border-[#263F35] hover:bg-[#EAE9DD] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#263F35]"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <Mountain className="h-5 w-5 text-[#263F35]" aria-hidden="true" />
                    <span className="text-lg font-semibold text-[#263F35]">
                      {t('onboarding.roleHikerTitle')}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-[#3E5246]">
                    {t('onboarding.roleHikerDesc')}
                  </p>
                </div>
                <ArrowRight
                  className="h-5 w-5 shrink-0 text-[#607565] transition-transform group-hover:translate-x-0.5 group-hover:text-[#263F35]"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-3 flex items-center gap-2 text-xs font-medium text-[#263F35]">
                <Sparkles className="h-3.5 w-3.5 text-[#607565]" aria-hidden="true" />
                <span>{t('onboarding.continueDemoAccount')}</span>
                {currentRole === 'pendaki' && hasActiveSession && (
                  <span className="text-[#607565]">· {t('settings.activeLanguageLabel')}</span>
                )}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onQuickStartDemo('petugas')}
              className="group w-full min-h-[112px] rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 text-left transition-colors hover:border-[#263F35] hover:bg-[#EAE9DD]/55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#263F35]"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <ShieldCheck className="h-5 w-5 text-[#263F35]" aria-hidden="true" />
                    <span className="text-lg font-semibold text-[#263F35]">
                      {t('onboarding.roleOfficerTitle')}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-[#3E5246]">
                    {t('onboarding.roleOfficerDesc')}
                  </p>
                </div>
                <ArrowRight
                  className="h-5 w-5 shrink-0 text-[#607565] transition-transform group-hover:translate-x-0.5 group-hover:text-[#263F35]"
                  aria-hidden="true"
                />
              </div>
            </button>
          </div>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-5xl px-5 py-5 border-t border-[#263F35]/8 text-xs text-[#607565] flex flex-wrap items-center justify-between gap-2">
        <span>
          {t('app.name')} · {t('app.tagline')}
        </span>
        <span>{t('onboarding.switchAnytime')}</span>
      </footer>
    </div>
  );
};
