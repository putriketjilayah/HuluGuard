import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  KeyRound,
  ShieldAlert,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import type { OfflineAppState } from '../hooks/useOfflineStatus';
import { useI18n } from '../i18n/I18nContext';
import { requestOtpDemo } from '../services/authService';
import type { AuthMethod, HikerPhone, HikerProfile } from '../types/huluguard';
import { normalizePhoneE164 } from '../utils/hikerDomain';

interface AuthLoginScreenProps {
  offlineState: OfflineAppState;
  existingPhones: HikerPhone[];
  existingHikers: HikerProfile[];
  onBack: () => void;
  onCompleteOtpAuth: (params: {
    e164Phone: string;
    fullName: string;
    existingHikerUuid: string | null;
  }) => Promise<void>;
  onCompletePasswordAuth: (params: {
    identity: string;
    password: string;
  }) => Promise<{ ok: boolean; errorMessage?: string }>;
}

export const AuthLoginScreen: React.FC<AuthLoginScreenProps> = ({
  offlineState,
  existingPhones,
  existingHikers,
  onBack,
  onCompleteOtpAuth,
  onCompletePasswordAuth,
}) => {
  const { t } = useI18n();
  const [method, setMethod] = useState<AuthMethod>('otp');

  // Method A: Phone + OTP
  const [rawPhone, setRawPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [otpStep, setOtpStep] = useState<'input' | 'verify'>('input');
  const [generatedOtp, setGeneratedOtp] = useState<string | null>(null);
  const [normalizedPhone, setNormalizedPhone] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [submittingOtp, setSubmittingOtp] = useState(false);

  // Method B: Password Login
  const [identityInput, setIdentityInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [submittingPassword, setSubmittingPassword] = useState(false);

  const matchedExistingHiker = useMemo(() => {
    const e164 = normalizePhoneE164(rawPhone);
    if (!e164) return null;
    const phoneMatch = existingPhones.find((p) => p.phone_number === e164);
    if (!phoneMatch) return null;
    return existingHikers.find((h) => h.id === phoneMatch.hiker_id) ?? null;
  }, [rawPhone, existingPhones, existingHikers]);

  const handleRequestOtp = (e: React.FormEvent) => {
    e.preventDefault();
    setOtpError(null);

    const e164 = normalizePhoneE164(rawPhone);
    if (!e164) {
      setOtpError(t('auth.invalidPhoneError'));
      return;
    }

    if (!matchedExistingHiker && fullName.trim().length < 2) {
      setOtpError(t('auth.invalidNameError'));
      return;
    }

    const res = requestOtpDemo(rawPhone);
    setNormalizedPhone(res.e164Phone);
    setGeneratedOtp(res.demoOtpCode ?? null);
    setOtpStep('verify');
    setOtpInput('');
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtpError(null);

    const cleanCode = otpInput.trim();
    if (!/^\d{6}$/.test(cleanCode) || cleanCode !== generatedOtp) {
      setOtpError(t('auth.invalidOtpError'));
      return;
    }

    if (!normalizedPhone) {
      setOtpError(t('auth.invalidPhoneError'));
      return;
    }

    setSubmittingOtp(true);
    try {
      await onCompleteOtpAuth({
        e164Phone: normalizedPhone,
        fullName: matchedExistingHiker ? matchedExistingHiker.full_name : fullName.trim(),
        existingHikerUuid: matchedExistingHiker?.id ?? null,
      });
    } finally {
      setSubmittingOtp(false);
    }
  };

  const handleSubmitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    if (!identityInput.trim()) {
      setPasswordError(t('auth.passwordAccountNotFound'));
      return;
    }
    if (passwordInput.length < 6) {
      setPasswordError(t('settings.passwordLengthError'));
      return;
    }

    setSubmittingPassword(true);
    try {
      const res = await onCompletePasswordAuth({
        identity: identityInput.trim(),
        password: passwordInput,
      });
      if (!res.ok) {
        setPasswordError(res.errorMessage ?? t('auth.passwordAccountNotFound'));
      }
    } finally {
      setSubmittingPassword(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F7F5ED] text-[#263F35] px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t('common.back')}</span>
          </button>
          <span className="text-sm font-semibold tracking-tight text-[#263F35]">
            {t('app.name')}
          </span>
        </div>

        {/* Explicit Demo Mode Banner */}
        <div className="rounded-2xl border border-[#B78D68]/40 bg-[#EAE9DD]/75 p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#8C623D]">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('auth.demoNoticeTitle')}</span>
          </div>
          <p className="text-xs leading-relaxed text-[#3E5246]">
            {t('auth.demoNoticeBody')}
          </p>
        </div>

        {/* Offline Connectivity Warning */}
        {!offlineState.isOnline && (
          <div className="rounded-2xl border border-[#8C3B2B]/30 bg-[#F4E6E2] p-4 flex items-start gap-3 text-sm text-[#6B2D20]">
            <WifiOff className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{t('auth.offlineWarning')}</p>
          </div>
        )}

        <section className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-5 sm:p-7 space-y-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#263F35]">
              {t('auth.title')}
            </h1>
            <p className="mt-1 text-xs text-[#607565]">
              {t('app.oneHikerPrinciple')}
            </p>
          </div>

          {/* Method Switch Tabs: Phone OTP + Password (QR Login removed per #1) */}
          <div
            role="tablist"
            aria-label={t('auth.title')}
            className="grid grid-cols-2 gap-2 rounded-xl bg-[#EAE9DD]/70 p-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={method === 'otp'}
              onClick={() => setMethod('otp')}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                method === 'otp'
                  ? 'bg-[#263F35] text-[#F7F5ED]'
                  : 'text-[#3E5246] hover:text-[#263F35]'
              }`}
            >
              <Smartphone className="h-4 w-4" aria-hidden="true" />
              <span>{t('auth.tabOtp')}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={method === 'password'}
              onClick={() => setMethod('password')}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                method === 'password'
                  ? 'bg-[#263F35] text-[#F7F5ED]'
                  : 'text-[#3E5246] hover:text-[#263F35]'
              }`}
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>{t('auth.tabPassword')}</span>
            </button>
          </div>

          {/* METHOD A: Phone Number + OTP */}
          {method === 'otp' && otpStep === 'input' && (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label
                  htmlFor="auth-phone-input"
                  className="block text-sm font-medium text-[#263F35]"
                >
                  {t('auth.phoneLabel')}
                </label>
                <input
                  id="auth-phone-input"
                  type="tel"
                  value={rawPhone}
                  onChange={(e) => setRawPhone(e.target.value)}
                  placeholder={t('auth.phonePlaceholder')}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                />
                <p className="mt-1.5 text-xs text-[#607565]">
                  {t('auth.phoneHint')}
                </p>
              </div>

              {matchedExistingHiker ? (
                <div className="rounded-xl border border-[#607565]/30 bg-[#EAE9DD]/60 p-3.5 text-xs text-[#263F35] space-y-1">
                  <p className="font-medium">{t('common.existingAccountFound')}</p>
                  <p className="font-semibold text-sm">
                    {matchedExistingHiker.full_name} ·{' '}
                    <span className="font-mono">{matchedExistingHiker.hiker_id}</span>
                  </p>
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="auth-fullname-input"
                    className="block text-sm font-medium text-[#263F35]"
                  >
                    {t('auth.fullNameLabel')}
                  </label>
                  <input
                    id="auth-fullname-input"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={t('auth.fullNamePlaceholder')}
                    className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                  />
                  <p className="mt-1.5 text-xs text-[#607565]">
                    {t('common.newAccountNotice')}
                  </p>
                </div>
              )}

              {otpError && (
                <p role="alert" className="text-sm font-medium text-[#8C3B2B]">
                  {otpError}
                </p>
              )}

              <button
                type="submit"
                disabled={!offlineState.isOnline}
                className="w-full min-h-[46px] rounded-xl bg-[#263F35] px-5 py-2.5 text-sm font-medium text-[#F7F5ED] transition-colors hover:bg-[#1E332B] disabled:opacity-50"
              >
                {t('auth.sendOtpBtn')}
              </button>
            </form>
          )}

          {method === 'otp' && otpStep === 'verify' && (
            <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-4">
              <div className="rounded-xl border border-[#263F35]/15 bg-[#EAE9DD]/60 p-4 space-y-1.5">
                <p className="text-xs text-[#3E5246]">
                  {t('auth.otpSentNotice')}{' '}
                  <span className="font-mono font-semibold text-[#263F35]">
                    {normalizedPhone}
                  </span>
                </p>
                <p className="text-xl font-mono font-bold tracking-widest text-[#263F35]">
                  {generatedOtp}
                </p>
              </div>

              <div>
                <label
                  htmlFor="auth-otp-code"
                  className="block text-sm font-medium text-[#263F35]"
                >
                  {t('auth.otpLabel')}
                </label>
                <input
                  id="auth-otp-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  placeholder={t('auth.otpPlaceholder')}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-base font-mono tracking-widest text-[#263F35] focus:border-[#263F35] focus:outline-none"
                />
              </div>

              {otpError && (
                <p role="alert" className="text-sm font-medium text-[#8C3B2B]">
                  {otpError}
                </p>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="submit"
                  disabled={submittingOtp}
                  className="flex-1 min-h-[46px] rounded-xl bg-[#263F35] px-5 py-2.5 text-sm font-medium text-[#F7F5ED] transition-colors hover:bg-[#1E332B] disabled:opacity-50"
                >
                  {t('auth.verifyOtpBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpStep('input');
                    setOtpError(null);
                  }}
                  className="min-h-[46px] rounded-xl border border-[#263F35]/20 px-4 py-2.5 text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                >
                  {t('auth.changePhoneBtn')}
                </button>
              </div>
            </form>
          )}

          {/* METHOD B: Account Password */}
          {method === 'password' && (
            <form onSubmit={(e) => void handleSubmitPassword(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="auth-password-identity"
                  className="block text-sm font-medium text-[#263F35]"
                >
                  {t('auth.passwordIdentityLabel')}
                </label>
                <input
                  id="auth-password-identity"
                  type="text"
                  value={identityInput}
                  onChange={(e) => setIdentityInput(e.target.value)}
                  placeholder={t('auth.passwordIdentityPlaceholder')}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password-secret"
                  className="block text-sm font-medium text-[#263F35]"
                >
                  {t('auth.passwordInputLabel')}
                </label>
                <input
                  id="auth-password-secret"
                  type="password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder={t('auth.passwordInputPlaceholder')}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                />
              </div>

              {passwordError && (
                <p role="alert" className="text-sm font-medium text-[#8C3B2B]">
                  {passwordError}
                </p>
              )}

              <button
                type="submit"
                disabled={!offlineState.isOnline || submittingPassword}
                className="w-full min-h-[46px] rounded-xl bg-[#263F35] px-5 py-2.5 text-sm font-medium text-[#F7F5ED] transition-colors hover:bg-[#1E332B] disabled:opacity-50"
              >
                {t('auth.passwordLoginBtn')}
              </button>
            </form>
          )}

          {/* Data Consent Transparency Footer */}
          <div className="border-t border-[#263F35]/10 pt-4 space-y-1">
            <h3 className="text-xs font-semibold text-[#263F35]">
              {t('auth.consentTitle')}
            </h3>
            <p className="text-xs leading-relaxed text-[#607565]">
              {t('auth.consentSummary')}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
};
