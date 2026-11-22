import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import type { OfflineAppState } from '../hooks/useOfflineStatus';
import { useI18n } from '../i18n/I18nContext';
import { createQrLoginSession, requestOtpDemo } from '../services/authService';
import type { AuthMethod, HikerPhone, HikerProfile, QrLoginSession } from '../types/huluguard';
import {
  buildQrPairingPayload,
  isQrSessionValid,
  normalizePhoneE164,
} from '../utils/hikerDomain';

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
  onCompleteQrDemoAuth: (session: QrLoginSession) => Promise<void>;
}

/**
 * Deterministic SVG visual matrix encoding only non-sensitive ephemeral pairing metadata.
 */
function buildDeterministicMatrix(seedText: string, size = 21): boolean[][] {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = isBorder || isInner;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;

      hash = Math.imul(hash ^ (r * 31 + c * 17), 16777619);
      grid[r][c] = (hash >>> 0) % 2 === 0;
    }
  }

  return grid;
}

export const AuthLoginScreen: React.FC<AuthLoginScreenProps> = ({
  offlineState,
  existingPhones,
  existingHikers,
  onBack,
  onCompleteOtpAuth,
  onCompleteQrDemoAuth,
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

  // Method B: QR Pairing Session
  const [qrSession, setQrSession] = useState<QrLoginSession>(() => createQrLoginSession(120));
  const [secondsRemaining, setSecondsRemaining] = useState(120);
  const [qrStatusNotice, setQrStatusNotice] = useState<string | null>(null);

  const matchedExistingHiker = useMemo(() => {
    const e164 = normalizePhoneE164(rawPhone);
    if (!e164) return null;
    const phoneMatch = existingPhones.find((p) => p.phone_number === e164);
    if (!phoneMatch) return null;
    return existingHikers.find((h) => h.id === phoneMatch.hiker_id) ?? null;
  }, [rawPhone, existingPhones, existingHikers]);

  useEffect(() => {
    if (method !== 'qr') return;
    const interval = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((Date.parse(qrSession.expires_at) - Date.now()) / 1000));
      setSecondsRemaining(rem);
      if (rem === 0 && qrSession.status === 'PENDING') {
        setQrSession((prev) => ({ ...prev, status: 'EXPIRED' }));
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [method, qrSession.expires_at, qrSession.status]);

  const qrPayload = useMemo(() => buildQrPairingPayload(qrSession), [qrSession]);
  const qrMatrix = useMemo(() => buildDeterministicMatrix(qrPayload), [qrPayload]);
  const qrIsValid = isQrSessionValid(qrSession);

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

  const handleRegenerateQr = () => {
    const next = createQrLoginSession(120);
    setQrSession(next);
    setSecondsRemaining(120);
    setQrStatusNotice(null);
  };

  const handleSimulateQrApprove = async () => {
    if (!isQrSessionValid(qrSession)) return;
    const approved: QrLoginSession = {
      ...qrSession,
      status: 'APPROVED',
    };
    setQrSession(approved);
    setQrStatusNotice(t('auth.qrApprovedStatus'));
    await onCompleteQrDemoAuth(approved);
  };

  const handleSimulateQrReject = () => {
    setQrSession((prev) => ({ ...prev, status: 'REJECTED' }));
    setQrStatusNotice(t('auth.qrRejectedStatus'));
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

          {/* Method Switch Tabs */}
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
              aria-selected={method === 'qr'}
              onClick={() => setMethod('qr')}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                method === 'qr'
                  ? 'bg-[#263F35] text-[#F7F5ED]'
                  : 'text-[#3E5246] hover:text-[#263F35]'
              }`}
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              <span>{t('auth.tabQr')}</span>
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

          {/* METHOD B: Log in with QR */}
          {method === 'qr' && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-[#263F35]">
                  {t('auth.qrTitle')}
                </h2>
                <p className="text-sm leading-relaxed text-[#3E5246]">
                  {t('auth.qrDescription')}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-6 rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/45 p-5">
                {/* Deterministic Ephemeral Pairing QR SVG */}
                <div className="shrink-0 rounded-xl bg-white p-3 border border-[#263F35]/15">
                  <svg
                    width="148"
                    height="148"
                    viewBox="0 0 21 21"
                    role="img"
                    aria-label={t('auth.qrTitle')}
                    className={qrIsValid ? 'opacity-100' : 'opacity-35'}
                  >
                    <rect width="21" height="21" fill="#FFFFFF" />
                    {qrMatrix.map((row, r) =>
                      row.map((cell, c) =>
                        cell ? (
                          <rect
                            key={`${r}-${c}`}
                            x={c}
                            y={r}
                            width={1}
                            height={1}
                            fill="#263F35"
                          />
                        ) : null
                      )
                    )}
                  </svg>
                </div>

                <div className="flex-1 space-y-3 text-xs text-[#3E5246]">
                  <p className="leading-relaxed">{t('auth.qrSecurityNote')}</p>

                  <div className="font-mono text-[#263F35] space-y-1">
                    <div>
                      session: {qrSession.session_id.slice(0, 8)}… · nonce: {qrSession.nonce.slice(0, 8)}…
                    </div>
                    <div>
                      {qrIsValid ? (
                        <span>
                          {t('auth.qrExpiresIn')}{' '}
                          <strong className="tabular-nums">{secondsRemaining}</strong>{' '}
                          {t('auth.qrSeconds')}
                        </span>
                      ) : (
                        <span className="text-[#8C3B2B] font-sans font-medium">
                          {t('auth.qrExpired')}
                        </span>
                      )}
                    </div>
                  </div>

                  {qrStatusNotice ? (
                    <div className="flex items-center gap-2 text-xs font-medium text-[#263F35]">
                      <CheckCircle2 className="h-4 w-4 text-[#263F35]" aria-hidden="true" />
                      <span>{qrStatusNotice}</span>
                    </div>
                  ) : (
                    <p className="text-xs text-[#607565]">{t('common.qrWaitingStatus')}</p>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row flex-wrap gap-3">
                <button
                  type="button"
                  disabled={!qrIsValid || !offlineState.isOnline}
                  onClick={() => void handleSimulateQrApprove()}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#263F35] px-4 py-2.5 text-sm font-medium text-[#F7F5ED] hover:bg-[#1E332B] disabled:opacity-50"
                >
                  {t('auth.qrSimulateApprove')}
                </button>
                <button
                  type="button"
                  disabled={!qrIsValid}
                  onClick={handleSimulateQrReject}
                  className="min-h-[44px] rounded-xl border border-[#263F35]/20 px-4 py-2.5 text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD] disabled:opacity-50"
                >
                  {t('auth.qrSimulateReject')}
                </button>
                <button
                  type="button"
                  onClick={handleRegenerateQr}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#263F35]/20 px-4 py-2.5 text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>{t('auth.qrGenerateNew')}</span>
                </button>
              </div>
            </div>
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
