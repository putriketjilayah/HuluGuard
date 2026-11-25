import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
  UserCheck,
  Users,
} from 'lucide-react';
import { LanguageSwitchButton, useAppLocale } from '../i18n/appLocale';
import {
  loginWithEmailFirebase,
  loginWithGoogleFirebase,
  sendPasswordResetFirebase,
} from '../services/firebaseSyncService';
import { DEMO_PROTOTYPE_ACCOUNTS } from '../storage/prototypeOfflineStore';
import type { PrototypeAuthSession, PrototypeUserRole } from '../types/prototype';
import { HuluGuardLogo } from './HuluGuardLogo';

interface PrototypeLoginScreenProps {
  onLoginSuccess: (session: PrototypeAuthSession) => void;
}

function MountainTrailIllustration() {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#DCE4D5] bg-[#E8EFE4]">
      <svg
        viewBox="0 0 360 150"
        className="block h-36 w-full sm:h-44"
        role="img"
        aria-label="Ilustrasi pegunungan dan jalur pendakian HuluGuard"
      >
        <defs>
          <linearGradient id="hgSkyGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#EFF4EB" />
            <stop offset="100%" stopColor="#DDE8D7" />
          </linearGradient>
        </defs>
        <rect width="360" height="150" fill="url(#hgSkyGrad)" />
        <circle cx="292" cy="36" r="18" fill="#D4E8B8" opacity="0.9" />
        <path
          d="M0 112 L58 64 L112 92 L176 42 L238 86 L296 58 L360 100 L360 150 L0 150 Z"
          fill="#B7C8B3"
        />
        <path
          d="M28 130 L108 62 L162 102 L222 46 L310 130 Z"
          fill="#4A6B57"
        />
        <path
          d="M0 124 Q90 102 180 120 T360 114 L360 150 L0 150 Z"
          fill="#1B3B2B"
        />
        <path
          d="M174 150 C168 134 196 126 184 114 C172 102 198 94 214 82"
          fill="none"
          stroke="#F8F9F5"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <g fill="#132B1F">
          <polygon points="34,126 42,102 50,126" />
          <polygon points="56,128 65,98 74,128" />
          <polygon points="82,130 89,110 96,130" />
          <polygon points="274,126 283,96 292,126" />
          <polygon points="302,128 310,104 318,128" />
          <polygon points="326,126 333,108 340,126" />
        </g>
        <circle cx="187" cy="107" r="3" fill="#C8E3A6" />
        <rect x="184.5" y="110.5" width="5" height="8" rx="2" fill="#F8F9F5" />
      </svg>
    </div>
  );
}

export function PrototypeLoginScreen({ onLoginSuccess }: PrototypeLoginScreenProps) {
  const { tr } = useAppLocale();
  const [selectedRole, setSelectedRole] = useState<PrototypeUserRole>('PENDAKI');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [helperNotice, setHelperNotice] = useState<{
    tone: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHelperNotice(null);

    if (!email.trim()) {
      setHelperNotice({
        tone: 'info',
        text: tr(
          'Masukkan email atau gunakan tombol Masuk dengan Google / Demo di bawah.',
          'Enter your email or use Sign in with Google / Demo below.'
        ),
      });
      return;
    }

    setIsSubmitting(true);
    const res = await loginWithEmailFirebase({
      role: selectedRole,
      name: isRegisterMode ? fullName.trim() || undefined : undefined,
      email: email.trim(),
      password: password || 'demo123',
      isDemo: false,
      isSignup: isRegisterMode,
    });
    setIsSubmitting(false);

    if (!res.ok || !res.session) {
      setHelperNotice({
        tone: 'error',
        text:
          res.message ??
          tr(
            'Gagal masuk. Periksa email dan kata sandi kamu.',
            'Sign in failed. Please check your email and password.'
          ),
      });
      return;
    }

    onLoginSuccess(res.session);
  };

  const handleGoogleLogin = async () => {
    setHelperNotice(null);
    setIsSubmitting(true);
    const res = await loginWithGoogleFirebase(selectedRole);
    setIsSubmitting(false);

    if (!res.ok) {
      setHelperNotice({ tone: 'error', text: res.message });
      return;
    }

    onLoginSuccess(res.session);
  };

  const handleForgotPassword = async () => {
    setHelperNotice(null);
    if (!email.trim()) {
      setHelperNotice({
        tone: 'info',
        text: tr(
          'Ketik alamat email akunmu di kolom Email terlebih dahulu, lalu ketuk Lupa kata sandi? untuk menerima tautan reset.',
          'Type your account email in the Email field first, then click Forgot password? to receive a reset link.'
        ),
      });
      return;
    }
    setIsSendingReset(true);
    const res = await sendPasswordResetFirebase(email);
    setIsSendingReset(false);
    setHelperNotice({
      tone: res.ok ? 'success' : 'error',
      text: res.message,
    });
  };

  const handleDemoLogin = async (role: PrototypeUserRole) => {
    setHelperNotice(null);
    setSelectedRole(role);
    const template = DEMO_PROTOTYPE_ACCOUNTS[role];
    setIsSubmitting(true);
    const res = await loginWithEmailFirebase({
      role,
      email: template.email,
      password: template.password,
      name: template.name,
      isDemo: true,
    });
    setIsSubmitting(false);
    if (res.session) {
      onLoginSuccess(res.session);
    }
  };

  const handleFillDemoAccount = (role: PrototypeUserRole) => {
    const account = DEMO_PROTOTYPE_ACCOUNTS[role];
    setSelectedRole(role);
    setEmail(account.email);
    setPassword(account.password);
    if (isRegisterMode) {
      setFullName(account.name);
    }
    setHelperNotice(null);
  };

  return (
    <div className="min-h-dvh bg-[#EDF1EA] md:flex md:items-center md:justify-center md:p-6 lg:p-10">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between bg-[#F8F9F5] px-5 py-6 md:min-h-0 md:max-w-5xl md:rounded-3xl md:border md:border-[#DCE3D6] md:p-8 md:shadow-sm">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-12 md:items-stretch lg:gap-8">
          {/* Left Hero / Brand Panel */}
          <div className="flex min-w-0 flex-col justify-between space-y-5 md:col-span-5 md:border-r md:border-[#E3E7DE] md:pr-6">
            <div className="space-y-4">
              <header className="flex items-start justify-between gap-2">
                <HuluGuardLogo size="md" showSubtitle />
                <LanguageSwitchButton compact className="mt-0.5 shrink-0" />
              </header>

              <MountainTrailIllustration />

              <div className="min-w-0 space-y-2">
                <h1 className="text-[24px] font-extrabold leading-[1.2] tracking-[-0.025em] text-[#1B3B2B] sm:text-[27px] lg:text-[30px] text-balance break-words">
                  {tr(
                    'Biar keindahannya nggak berhenti di kita.',
                    "So the beauty doesn't end with us."
                  )}
                </h1>
                <p className="text-xs leading-[1.6] text-[#5C6F63] sm:text-sm break-words">
                  {selectedRole === 'PENDAKI'
                    ? tr(
                        'Catat bawaan sebelum naik, gunakan QR lintas pos masuk-keluar, dan bangun skor kepercayaan zero-waste.',
                        'Log your items before ascending, use cross-post entry/exit QR passes, and build your zero-waste trust score.'
                      )
                    : tr(
                        'Portal Basecamp untuk verifikasi QR Check-in/Turun, foto before-after berdampingan, dan pengumuman pos.',
                        'Basecamp Portal for Check-in/Descent QR verification, side-by-side before-after photo checks, and post alerts.'
                      )}
                </p>
              </div>
            </div>

            <div className="hidden space-y-2.5 rounded-2xl border border-[#DCE3D6] bg-white p-4 md:block">
              <div className="flex items-center gap-2 text-xs font-bold text-[#1B3B2B]">
                <Compass className="h-4 w-4 shrink-0 text-[#1B3B2B]" aria-hidden="true" />
                <span>
                  {tr('Mendukung Lintas Jalur & Offline', 'Cross-Trail & Offline-First Ready')}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[#5C6F63]">
                {tr(
                  'Naik dari Pos A dan turun di Pos B tetap terhubung otomatis. Data tersimpan aman di perangkat saat sinyal hilang di jalur gunung.',
                  'Ascend from Post A and descend at Post B seamlessly. Your logs and photos stay saved offline on device until signal returns.'
                )}
              </p>
              <div className="flex items-center gap-2 pt-1 text-[11px] font-semibold text-[#1B3B2B]">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#5C6F63]" aria-hidden="true" />
                <span>
                  {tr(
                    'Skor Kepercayaan Pendaki · Verifikasi Transparan',
                    'Hiker Trust Score · Transparent Verification'
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Right Auth Form Panel */}
          <div className="flex min-w-0 flex-col justify-between space-y-4 md:col-span-7">
            <div className="space-y-3.5">
              {/* Role Selector Tabs */}
              <div
                role="tablist"
                aria-label={tr('Pilih Peran Login', 'Select Login Role')}
                className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#E8F0E4] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedRole === 'PENDAKI'}
                  onClick={() => {
                    setSelectedRole('PENDAKI');
                    setHelperNotice(null);
                  }}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition ${
                    selectedRole === 'PENDAKI'
                      ? 'bg-[#1B3B2B] text-[#F8F9F5] shadow-xs'
                      : 'text-[#1B3B2B]/80 hover:bg-white/60'
                  }`}
                >
                  <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{tr('Login Pendaki', 'Hiker Login')}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedRole === 'PETUGAS'}
                  onClick={() => {
                    setSelectedRole('PETUGAS');
                    setHelperNotice(null);
                  }}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition ${
                    selectedRole === 'PETUGAS'
                      ? 'bg-[#1B3B2B] text-[#F8F9F5] shadow-xs'
                      : 'text-[#1B3B2B]/80 hover:bg-white/60'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{tr('Login Petugas', 'Officer Login')}</span>
                </button>
              </div>

              {selectedRole === 'PETUGAS' && (
                <p className="rounded-xl border border-[#DCE4D5] bg-[#E8F0E4]/65 px-3 py-2 text-[11px] leading-relaxed text-[#1B3B2B]">
                  {tr(
                    'Portal Petugas Basecamp untuk memindai QR Check-in/Turun, mengecek selisih sampah secara transparan, dan menyinkronkan skor pendaki.',
                    'Basecamp Officer Portal to scan Check-in/Descent QR codes, audit waste discrepancies transparently, and sync hiker scores.'
                  )}
                </p>
              )}

              <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
                {isRegisterMode && (
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-[#1B3B2B]">
                      {tr('Nama lengkap', 'Full name')}
                    </span>
                    <div className="relative">
                      <User
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C6F63]"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={
                          selectedRole === 'PETUGAS'
                            ? tr('Nama petugas basecamp', 'Basecamp officer name')
                            : tr('Nama lengkap pendaki', 'Hiker full name')
                        }
                        className="min-h-[44px] w-full rounded-xl border border-[#DCE3D6] bg-white pl-10 pr-3.5 text-sm text-[#1B3B2B] placeholder:text-[#8E9E93] focus:border-[#1B3B2B] focus:outline-none"
                      />
                    </div>
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#1B3B2B]">Email</span>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C6F63]"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      inputMode="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={
                        selectedRole === 'PETUGAS'
                          ? tr('Masukkan email petugas kamu', 'Enter officer email')
                          : tr('Masukkan email kamu', 'Enter your email')
                      }
                      className="min-h-[44px] w-full rounded-xl border border-[#DCE3D6] bg-white pl-10 pr-3.5 text-sm text-[#1B3B2B] placeholder:text-[#8E9E93] focus:border-[#1B3B2B] focus:outline-none"
                    />
                  </div>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#1B3B2B]">
                    {tr('Kata Sandi', 'Password')}
                  </span>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C6F63]"
                      aria-hidden="true"
                    />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={isRegisterMode ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={tr('Masukkan kata sandi', 'Enter your password')}
                      className="min-h-[44px] w-full rounded-xl border border-[#DCE3D6] bg-white pl-10 pr-11 text-sm text-[#1B3B2B] placeholder:text-[#8E9E93] focus:border-[#1B3B2B] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? tr('Sembunyikan kata sandi', 'Hide password')
                          : tr('Lihat kata sandi', 'Show password')
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#5C6F63] hover:text-[#1B3B2B]"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[11px] text-[#5C6F63]">
                    {isRegisterMode
                      ? tr(
                          'Akun baru langsung aktif lintas gunung',
                          'New account works across all trails'
                        )
                      : tr(
                          'Sinkron otomatis lintas perangkat',
                          'Automatically synced across devices'
                        )}
                  </span>
                  <button
                    type="button"
                    disabled={isSendingReset}
                    onClick={() => void handleForgotPassword()}
                    className="font-semibold text-[#1B3B2B] hover:underline disabled:opacity-60"
                  >
                    {isSendingReset
                      ? tr('Mengirim tautan...', 'Sending link...')
                      : tr('Lupa kata sandi?', 'Forgot password?')}
                  </button>
                </div>

                {helperNotice && (
                  <p
                    role="status"
                    className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
                      helperNotice.tone === 'error'
                        ? 'border-[#B34232]/25 bg-[#FDF1EF] text-[#B34232]'
                        : helperNotice.tone === 'success'
                        ? 'border-[#C8E3A6] bg-[#E8F0E4] text-[#1B3B2B]'
                        : 'border-[#1B3B2B]/20 bg-[#E8F0E4] text-[#1B3B2B]'
                    }`}
                  >
                    {helperNotice.tone === 'success' && (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{helperNotice.text}</span>
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B3B2B] px-4 py-2.5 text-sm font-semibold text-[#F8F9F5] transition hover:bg-[#142D20] disabled:opacity-60"
                >
                  <span>
                    {isSubmitting
                      ? tr('Memproses...', 'Signing in...')
                      : isRegisterMode
                      ? tr('Daftar & Masuk', 'Sign Up & Continue')
                      : tr('Masuk', 'Sign In')}
                  </span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </form>

              <div className="flex items-center gap-2 text-[11px] text-[#5C6F63]">
                <span className="h-px flex-1 bg-[#DCE3D6]" />
                <span>{tr('atau', 'or')}</span>
                <span className="h-px flex-1 bg-[#DCE3D6]" />
              </div>

              {/* Real Firebase Google Sign-In Button */}
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleGoogleLogin()}
                className="flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#DCE3D6] bg-white px-4 text-xs font-bold text-[#1B3B2B] transition hover:bg-[#E8F0E4]/70 disabled:opacity-60"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>
                  {tr('Masuk dengan Google', 'Sign in with Google')} (
                  {selectedRole === 'PENDAKI'
                    ? tr('Pendaki', 'Hiker')
                    : tr('Petugas', 'Officer')}
                  )
                </span>
              </button>

              {/* Quick Demo Buttons */}
              <div className="space-y-2 pt-0.5">
                <div className="flex items-center gap-2 text-[11px] text-[#5C6F63]">
                  <span className="h-px flex-1 bg-[#DCE3D6]" />
                  <span>{tr('Akses Cepat Demo', 'Quick Demo Access')}</span>
                  <span className="h-px flex-1 bg-[#DCE3D6]" />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleDemoLogin('PENDAKI')}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#C8E3A6] px-3 py-2 text-xs font-bold text-[#1B3B2B] transition hover:bg-[#BAE08F] disabled:opacity-60"
                  >
                    <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{tr('Demo Pendaki', 'Demo Hiker')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleDemoLogin('PETUGAS')}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#1B3B2B]/20 bg-[#E8F0E4] px-3 py-2 text-xs font-bold text-[#1B3B2B] transition hover:bg-[#DAE7D4] disabled:opacity-60"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{tr('Demo Petugas', 'Demo Officer')}</span>
                  </button>
                </div>
              </div>

              <p className="text-center text-xs text-[#5C6F63]">
                {isRegisterMode
                  ? tr('Sudah punya akun?', 'Already have an account?')
                  : tr('Belum punya akun?', "Don't have an account?")}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setIsRegisterMode((prev) => !prev);
                    setHelperNotice(null);
                  }}
                  className="font-bold text-[#1B3B2B] hover:underline"
                >
                  {isRegisterMode
                    ? tr('Masuk sekarang', 'Sign in now')
                    : tr('Daftar sekarang', 'Sign up now')}
                </button>
              </p>

              {/* Clear Demo Account Credentials Card */}
              <section
                aria-label={tr('Contoh Akun Demo', 'Sample Demo Accounts')}
                className="rounded-2xl border border-[#DCE4D5] bg-white p-3 text-left"
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#5C6F63]">
                  {tr(
                    'Contoh Akun Demo (Ketuk untuk isi form)',
                    'Demo Accounts (Tap to autofill)'
                  )}
                </p>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => handleFillDemoAccount('PENDAKI')}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E3E7DE] bg-[#F8F9F5] px-3 py-2 text-left transition hover:border-[#1B3B2B]/35"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#1B3B2B]">
                        {tr('Pendaki', 'Hiker')} · {DEMO_PROTOTYPE_ACCOUNTS.PENDAKI.email}
                      </p>
                      <p className="font-mono text-[11px] text-[#5C6F63]">
                        {tr('Sandi', 'Pass')}: {DEMO_PROTOTYPE_ACCOUNTS.PENDAKI.password}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleFillDemoAccount('PETUGAS')}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E3E7DE] bg-[#F8F9F5] px-3 py-2 text-left transition hover:border-[#1B3B2B]/35"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#1B3B2B]">
                        {tr('Petugas', 'Officer')} · {DEMO_PROTOTYPE_ACCOUNTS.PETUGAS.email}
                      </p>
                      <p className="font-mono text-[11px] text-[#5C6F63]">
                        {tr('Sandi', 'Pass')}: {DEMO_PROTOTYPE_ACCOUNTS.PETUGAS.password}
                      </p>
                    </div>
                  </button>
                </div>
              </section>
            </div>
          </div>
        </div>

        {/* Bottom Footer Caption */}
        <footer className="mt-6 border-t border-[#E3E7DE] pt-3.5 text-center">
          <p className="text-xs font-bold text-[#1B3B2B]">
            {tr('Menjaga Alam, Merawat Masa Depan.', 'Protecting Nature, Nurturing the Future.')}
          </p>
          <p className="text-[11px] text-[#5C6F63]">
            {tr(
              'Foto barangmu. Kenali sampahmu. Jaga gunungmu.',
              'Capture your gear. Track your waste. Protect the mountain.'
            )}
          </p>
        </footer>
      </div>
    </div>
  );
}
