import { useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  User,
  UserCheck,
  Users,
} from 'lucide-react';
import { loginPrototypeAccount } from '../services/geminiVisionService';
import { DEMO_PROTOTYPE_ACCOUNTS } from '../storage/prototypeOfflineStore';
import type { PrototypeAuthSession, PrototypeUserRole } from '../types/prototype';

interface PrototypeLoginScreenProps {
  onLoginSuccess: (session: PrototypeAuthSession) => void;
}

function MountainTrailIllustration() {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#DCE4D5] bg-[#E8EFE4]">
      <svg
        viewBox="0 0 360 150"
        className="block h-36 w-full sm:h-40"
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
        {/* Pale lime sun */}
        <circle cx="292" cy="36" r="18" fill="#D4E8B8" opacity="0.9" />
        {/* Distant mist ridge */}
        <path
          d="M0 112 L58 64 L112 92 L176 42 L238 86 L296 58 L360 100 L360 150 L0 150 Z"
          fill="#B7C8B3"
        />
        {/* Main dark peak */}
        <path
          d="M28 130 L108 62 L162 102 L222 46 L310 130 Z"
          fill="#4A6B57"
        />
        {/* Foreground hillside */}
        <path
          d="M0 124 Q90 102 180 120 T360 114 L360 150 L0 150 Z"
          fill="#1B3B2B"
        />
        {/* Winding white trail */}
        <path
          d="M174 150 C168 134 196 126 184 114 C172 102 198 94 214 82"
          fill="none"
          stroke="#F8F9F5"
          strokeWidth="5"
          strokeLinecap="round"
        />
        {/* Stylized pine silhouettes */}
        <g fill="#132B1F">
          <polygon points="34,126 42,102 50,126" />
          <polygon points="56,128 65,98 74,128" />
          <polygon points="82,130 89,110 96,130" />
          <polygon points="274,126 283,96 292,126" />
          <polygon points="302,128 310,104 318,128" />
          <polygon points="326,126 333,108 340,126" />
        </g>
        {/* Minimal hiker figure */}
        <circle cx="187" cy="107" r="3" fill="#C8E3A6" />
        <rect x="184.5" y="110.5" width="5" height="8" rx="2" fill="#F8F9F5" />
      </svg>
    </div>
  );
}

export function PrototypeLoginScreen({ onLoginSuccess }: PrototypeLoginScreenProps) {
  const [selectedRole, setSelectedRole] = useState<PrototypeUserRole>('PENDAKI');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [helperNotice, setHelperNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHelperNotice(null);

    if (!email.trim()) {
      setHelperNotice('Masukkan email atau gunakan tombol Masuk Demo di bawah.');
      return;
    }

    setIsSubmitting(true);
    const res = await loginPrototypeAccount({
      role: selectedRole,
      name: isRegisterMode ? fullName.trim() || undefined : undefined,
      email: email.trim(),
      password: password || 'demo123',
      isDemo: false,
      isSignup: isRegisterMode,
    });
    setIsSubmitting(false);
    onLoginSuccess(res.session);
  };

  const handleDemoLogin = async (role: PrototypeUserRole) => {
    setHelperNotice(null);
    setSelectedRole(role);
    setIsSubmitting(true);
    const res = await loginPrototypeAccount({
      role,
      isDemo: true,
    });
    setIsSubmitting(false);
    onLoginSuccess(res.session);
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
    <div className="min-h-dvh bg-[#EDF1EA] sm:py-6">
      <div className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col justify-between bg-[#F8F9F5] px-5 py-6 sm:min-h-[840px] sm:rounded-3xl sm:border sm:border-[#DCE3D6] sm:shadow-sm">
        <div className="space-y-4">
          {/* Top Brand Header */}
          <header className="flex items-center justify-between gap-2">
            <div>
              <p className="text-2xl font-extrabold tracking-tight text-[#1B3B2B]">
                hulu guard
              </p>
              <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-[#5C6F63]">
                JAGA ALAM, JAGA LANGKAH.
              </p>
            </div>

            <span className="rounded-full bg-[#E8F0E4] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#1B3B2B]">
              {selectedRole === 'PENDAKI' ? 'PENDAKI' : 'PETUGAS'}
            </span>
          </header>

          {/* Mountain Trail Illustration */}
          <MountainTrailIllustration />

          {/* Greeting */}
          <div className="space-y-1 pt-1">
            <h1 className="text-[24px] font-bold leading-tight tracking-tight text-[#1B3B2B]">
              {isRegisterMode
                ? selectedRole === 'PETUGAS'
                  ? 'Daftar akun petugas'
                  : 'Daftar akun pendaki'
                : 'Selamat datang kembali'}
            </h1>
            <p className="text-sm text-[#5C6F63]">
              {selectedRole === 'PENDAKI'
                ? 'Masuk dan mulai langkah baikmu untuk gunung yang lebih bersih.'
                : 'Masuk sebagai Petugas Basecamp untuk verifikasi QR & pencocokan sampah.'}
            </p>
          </div>

          {/* Separate Role Selector */}
          <div
            role="tablist"
            aria-label="Pilih Peran Login"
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
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition ${
                selectedRole === 'PENDAKI'
                  ? 'bg-[#1B3B2B] text-[#F8F9F5]'
                  : 'text-[#1B3B2B]/80 hover:bg-white/60'
              }`}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Login Pendaki</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={selectedRole === 'PETUGAS'}
              onClick={() => {
                setSelectedRole('PETUGAS');
                setHelperNotice(null);
              }}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition ${
                selectedRole === 'PETUGAS'
                  ? 'bg-[#1B3B2B] text-[#F8F9F5]'
                  : 'text-[#1B3B2B]/80 hover:bg-white/60'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Login Petugas</span>
            </button>
          </div>

          {selectedRole === 'PETUGAS' && (
            <p className="rounded-xl border border-[#DCE4D5] bg-[#E8F0E4]/65 px-3 py-2 text-[11px] text-[#1B3B2B]">
              Portal Petugas (Ranger / Guide / Basecamp) untuk memindai QR Check-in &amp; memverifikasi foto Descent sebelum-sesudah.
            </p>
          )}

          {/* Email & Password Form (No strict HTML5 blocker for demo resilience) */}
          <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            {isRegisterMode && (
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#1B3B2B]">Nama lengkap</span>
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
                        ? 'Nama petugas basecamp'
                        : 'Nama lengkap pendaki'
                    }
                    className="min-h-[46px] w-full rounded-xl border border-[#DCE3D6] bg-white pl-10 pr-3.5 text-sm text-[#1B3B2B] placeholder:text-[#8E9E93] focus:border-[#1B3B2B] focus:outline-none"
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
                      ? 'Masukkan email petugas kamu'
                      : 'Masukkan email kamu'
                  }
                  className="min-h-[46px] w-full rounded-xl border border-[#DCE3D6] bg-white pl-10 pr-3.5 text-sm text-[#1B3B2B] placeholder:text-[#8E9E93] focus:border-[#1B3B2B] focus:outline-none"
                />
              </div>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#1B3B2B]">Kata sandi</span>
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
                  placeholder="Masukkan kata sandi"
                  className="min-h-[46px] w-full rounded-xl border border-[#DCE3D6] bg-white pl-10 pr-11 text-sm text-[#1B3B2B] placeholder:text-[#8E9E93] focus:border-[#1B3B2B] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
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

            <div className="flex items-center justify-between text-xs">
              <span className="text-[11px] text-[#5C6F63]">
                {isRegisterMode
                  ? 'Akun baru otomatis tersimpan & masuk'
                  : 'Akun baru otomatis terdaftar saat masuk'}
              </span>
              <button
                type="button"
                onClick={() =>
                  setHelperNotice(
                    'Ketuk salah satu akun contoh di bawah atau gunakan tombol Masuk Demo.'
                  )
                }
                className="font-semibold text-[#1B3B2B] hover:underline"
              >
                Lupa kata sandi?
              </button>
            </div>

            {helperNotice && (
              <p
                role="status"
                className="rounded-xl border border-[#1B3B2B]/20 bg-[#E8F0E4] px-3 py-2 text-xs font-medium text-[#1B3B2B]"
              >
                {helperNotice}
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B3B2B] px-4 py-2.5 text-sm font-semibold text-[#F8F9F5] transition hover:bg-[#142D20] disabled:opacity-60"
            >
              <span>{isRegisterMode ? 'Daftar & Masuk' : 'Masuk'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          {/* Quick Demo Buttons */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center gap-2 text-[11px] text-[#5C6F63]">
              <span className="h-px flex-1 bg-[#DCE3D6]" />
              <span>Akses Cepat Demo</span>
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
                <span>Masuk Demo Pendaki</span>
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleDemoLogin('PETUGAS')}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#1B3B2B]/20 bg-[#E8F0E4] px-3 py-2 text-xs font-bold text-[#1B3B2B] transition hover:bg-[#DAE7D4] disabled:opacity-60"
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Masuk Demo Petugas</span>
              </button>
            </div>
          </div>

          <p className="text-center text-xs text-[#5C6F63]">
            {isRegisterMode ? 'Sudah punya akun?' : 'Belum punya akun?'}{' '}
            <button
              type="button"
              onClick={() => {
                setIsRegisterMode((prev) => !prev);
                setHelperNotice(null);
              }}
              className="font-bold text-[#1B3B2B] hover:underline"
            >
              {isRegisterMode ? 'Masuk sekarang' : 'Daftar sekarang'}
            </button>
          </p>

          {/* Clear Demo Account Credentials Card */}
          <section
            aria-label="Contoh Akun Demo"
            className="rounded-2xl border border-[#DCE4D5] bg-white p-3 text-left"
          >
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#5C6F63]">
              Contoh Akun Demo (Ketuk untuk isi form)
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => handleFillDemoAccount('PENDAKI')}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#E3E7DE] bg-[#F8F9F5] px-3 py-2 text-left transition hover:border-[#1B3B2B]/35"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#1B3B2B]">
                    Pendaki · {DEMO_PROTOTYPE_ACCOUNTS.PENDAKI.email}
                  </p>
                  <p className="font-mono text-[11px] text-[#5C6F63]">
                    Kata sandi: {DEMO_PROTOTYPE_ACCOUNTS.PENDAKI.password}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-[#C8E3A6] px-2.5 py-0.5 text-[10px] font-bold text-[#1B3B2B]">
                  Isi Form
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleFillDemoAccount('PETUGAS')}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#E3E7DE] bg-[#F8F9F5] px-3 py-2 text-left transition hover:border-[#1B3B2B]/35"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#1B3B2B]">
                    Petugas · {DEMO_PROTOTYPE_ACCOUNTS.PETUGAS.email}
                  </p>
                  <p className="font-mono text-[11px] text-[#5C6F63]">
                    Kata sandi: {DEMO_PROTOTYPE_ACCOUNTS.PETUGAS.password}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-[#E8F0E4] px-2.5 py-0.5 text-[10px] font-bold text-[#1B3B2B]">
                  Isi Form
                </span>
              </button>
            </div>
          </section>
        </div>

        {/* Bottom Footer Caption + Transparent AI Note */}
        <footer className="mt-6 space-y-2 border-t border-[#E3E7DE] pt-3.5 text-center">
          <div>
            <p className="text-xs font-bold text-[#1B3B2B]">Bawa turun sampahmu.</p>
            <p className="text-[11px] text-[#5C6F63]">
              Foto barangmu. Kenali sampahmu. Jaga gunungmu.
            </p>
          </div>
          <p className="font-mono text-[10px] text-[#5C6F63]">
            AI Aktif: Gemini Multimodal Vision · Edge YOLOv11n: Final Day
          </p>
        </footer>
      </div>
    </div>
  );
}
