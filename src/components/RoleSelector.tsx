import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Globe,
  KeyRound,
  Lock,
  Mountain,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { OfflineAppState } from '../hooks/useOfflineStatus';
import { useI18n } from '../i18n/I18nContext';
import {
  bootstrapOfficerPasscode,
  fetchOfficerAuthStatus,
  loginOfficerWithPasscode,
  type OfficerAuthStatusResponse,
} from '../services/authService';
import type { LanguageCode, OfficerSession, UserRole } from '../types/huluguard';
import { MountainAccent } from './MountainAccent';
import { PWAInstallButton } from './PWAInstallButton';

interface RoleSelectorProps {
  offlineState: OfflineAppState;
  currentRole: UserRole;
  hasActiveSession: boolean;
  activeHikerName: string | null;
  activeHikerId: string | null;
  onChangeLanguage: (lang: LanguageCode) => void;
  onEnterHikerWorkspace: () => void;
  onEnterOfficerWorkspace: (params: {
    token: string;
    session: OfficerSession;
  }) => Promise<void>;
  onOpenAuthScreen: () => void;
}

export const RoleSelector: React.FC<RoleSelectorProps> = ({
  offlineState,
  currentRole,
  hasActiveSession,
  activeHikerName,
  activeHikerId,
  onChangeLanguage,
  onEnterHikerWorkspace,
  onEnterOfficerWorkspace,
  onOpenAuthScreen,
}) => {
  const { language, t } = useI18n();

  const [officerPanelOpen, setOfficerPanelOpen] = useState(false);
  const [officerStatus, setOfficerStatus] = useState<OfficerAuthStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [selectedOfficerId, setSelectedOfficerId] = useState('PTG-04');
  const [passcode, setPasscode] = useState('');
  const [officerError, setOfficerError] = useState<string | null>(null);
  const [submittingOfficer, setSubmittingOfficer] = useState(false);

  useEffect(() => {
    if (!officerPanelOpen) return;
    let cancelled = false;
    setLoadingStatus(true);
    setOfficerError(null);
    void fetchOfficerAuthStatus().then((status) => {
      if (cancelled) return;
      setLoadingStatus(false);
      if (!status) {
        setOfficerError(t('onboarding.officerOfflineError'));
        return;
      }
      setOfficerStatus(status);
      if (status.presets[0] && !status.presets.some((p) => p.officer_id === selectedOfficerId)) {
        setSelectedOfficerId(status.presets[0].officer_id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [officerPanelOpen]);

  const handleSubmitOfficerAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setOfficerError(null);
    if (!offlineState.isOnline) {
      setOfficerError(t('onboarding.officerOfflineError'));
      return;
    }
    if (passcode.trim().length < 6) {
      setOfficerError(t('onboarding.officerPasscodePlaceholder'));
      return;
    }

    setSubmittingOfficer(true);
    try {
      const res = officerStatus?.needsBootstrap
        ? await bootstrapOfficerPasscode({
            officerId: selectedOfficerId,
            passcode,
          })
        : await loginOfficerWithPasscode({
            officerId: selectedOfficerId,
            passcode,
          });

      if (!res.ok || !res.token || !res.session) {
        setOfficerError(res.errorMessage ?? 'Login petugas gagal.');
        return;
      }

      setPasscode('');
      setOfficerPanelOpen(false);
      await onEnterOfficerWorkspace({ token: res.token, session: res.session });
    } finally {
      setSubmittingOfficer(false);
    }
  };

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

        <div
          className="flex items-center gap-2"
          role="group"
          aria-label={t('onboarding.selectLanguageLabel')}
        >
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

          {/* Role Selection + Protected Officer Login */}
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

            {/* Hiker Role Card */}
            <button
              type="button"
              data-testid="enter-hiker-btn"
              onClick={onEnterHikerWorkspace}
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

            {/* Officer Role Card (Opens Mandatory Server Auth Form — never unauthenticated bypass) */}
            {!officerPanelOpen ? (
              <button
                type="button"
                data-testid="open-officer-login-btn"
                onClick={() => setOfficerPanelOpen(true)}
                className="group w-full min-h-[112px] rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 text-left transition-colors hover:border-[#263F35] hover:bg-[#EAE9DD]/55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#263F35]"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2.5">
                      <Lock className="h-5 w-5 text-[#8C623D]" aria-hidden="true" />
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
            ) : (
              <form
                onSubmit={(e) => void handleSubmitOfficerAuth(e)}
                data-testid="officer-login-form"
                className="rounded-2xl border border-[#263F35]/25 bg-[#F7F5ED] p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
                      <ShieldCheck className="h-5 w-5 text-[#263F35]" aria-hidden="true" />
                      <h2>
                        {officerStatus?.needsBootstrap
                          ? t('onboarding.officerBootstrapTitle')
                          : t('onboarding.officerAuthTitle')}
                      </h2>
                    </div>
                    {officerStatus?.needsBootstrap && (
                      <p className="text-xs leading-relaxed text-[#3E5246]">
                        {t('onboarding.officerBootstrapDesc')}
                      </p>
                    )}
                  </div>
                </div>

                {loadingStatus ? (
                  <p className="text-xs text-[#607565]">{t('onboarding.officerAuthChecking')}</p>
                ) : (
                  <>
                    <div>
                      <label
                        htmlFor="officer-id-select"
                        className="block text-xs font-medium text-[#263F35]"
                      >
                        {t('onboarding.officerSelectLabel')}
                      </label>
                      <select
                        id="officer-id-select"
                        value={selectedOfficerId}
                        onChange={(e) => setSelectedOfficerId(e.target.value)}
                        className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                      >
                        {(officerStatus?.presets ?? [
                          {
                            officer_id: 'PTG-04',
                            officer_name: 'Surya Handoko',
                            post_name: 'Pos Cibodas',
                            role_level: 'petugas',
                          },
                        ]).map((preset) => (
                          <option key={preset.officer_id} value={preset.officer_id}>
                            {preset.officer_id} · {preset.officer_name} ({preset.post_name})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="officer-passcode-input"
                        className="block text-xs font-medium text-[#263F35]"
                      >
                        {t('onboarding.officerPasscodeLabel')}
                      </label>
                      <input
                        id="officer-passcode-input"
                        type="password"
                        value={passcode}
                        onChange={(e) => setPasscode(e.target.value)}
                        placeholder={t('onboarding.officerPasscodePlaceholder')}
                        className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                      />
                    </div>
                  </>
                )}

                {officerError && (
                  <p role="alert" className="text-xs font-medium text-[#8C3B2B]">
                    {officerError}
                  </p>
                )}

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="submit"
                    disabled={loadingStatus || submittingOfficer}
                    data-testid="officer-login-submit"
                    className="flex-1 min-h-[44px] rounded-xl bg-[#263F35] px-4 py-2 text-sm font-medium text-[#F7F5ED] hover:bg-[#1E332B] disabled:opacity-50"
                  >
                    {officerStatus?.needsBootstrap
                      ? t('onboarding.officerBootstrapBtn')
                      : t('onboarding.officerLoginBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOfficerPanelOpen(false);
                      setOfficerError(null);
                      setPasscode('');
                    }}
                    className="min-h-[44px] rounded-xl border border-[#263F35]/20 px-4 py-2 text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                  >
                    {t('onboarding.officerCancelBtn')}
                  </button>
                </div>
              </form>
            )}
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
