import type {
  AuthSession,
  HikerPhone,
  HikerProfile,
  LanguageCode,
  OfficerRoleLevel,
  OfficerSession,
  TrustedDevice,
} from '../types/huluguard';
import {
  generateUniversalHikerId,
  generateUuid,
  normalizePhoneE164,
} from '../utils/hikerDomain';

export interface OtpDispatchResult {
  e164Phone: string;
  isDemoMode: boolean;
  demoOtpCode?: string;
}

export interface AuthProviderConfig {
  otpEndpoint: string | null;
}

export const DEFAULT_AUTH_CONFIG: AuthProviderConfig = {
  otpEndpoint: null,
};

export function isAuthConfigured(config: AuthProviderConfig = DEFAULT_AUTH_CONFIG): boolean {
  return Boolean(config.otpEndpoint);
}

export function requestOtpDemo(rawPhone: string): OtpDispatchResult {
  const e164Phone = normalizePhoneE164(rawPhone);
  if (!e164Phone) {
    throw new Error('INVALID_PHONE');
  }

  // Generate a deterministic 6-digit demo OTP only for local developer verification in DEMO MODE
  const numericSeed = e164Phone
    .replace(/\D/g, '')
    .split('')
    .reduce((acc, ch, i) => (acc + Number(ch) * (i + 7)) % 900000, 100000);
  const demoOtpCode = String(numericSeed).padStart(6, '4').slice(0, 6);

  return {
    e164Phone,
    isDemoMode: true,
    demoOtpCode,
  };
}

export function createAccountForPhone(params: {
  e164Phone: string;
  fullName: string;
  language: LanguageCode;
  existingHikerIds: string[];
}): {
  profile: HikerProfile;
  phone: HikerPhone;
  device: TrustedDevice;
  session: AuthSession;
} {
  const nowIso = new Date().toISOString();
  const hikerUuid = generateUuid();
  const hikerId = generateUniversalHikerId(params.existingHikerIds);
  const deviceId = generateUuid();

  const profile: HikerProfile = {
    id: hikerUuid,
    hiker_id: hikerId,
    full_name: params.fullName.trim(),
    avatar_data_url: null,
    password_configured: false,
    preferred_language: params.language,
    account_status: 'ACTIVE',
    created_at: nowIso,
    updated_at: nowIso,
    sync_status: 'PENDING_SYNC',
    version: 1,
  };

  const phone: HikerPhone = {
    id: generateUuid(),
    hiker_id: hikerUuid,
    phone_number: params.e164Phone,
    is_verified: true,
    is_primary: true,
    verified_at: nowIso,
    created_at: nowIso,
  };

  const device: TrustedDevice = {
    id: deviceId,
    hiker_id: hikerUuid,
    device_name: detectDeviceLabel(),
    device_status: 'TRUSTED',
    last_active_at: nowIso,
    created_at: nowIso,
    is_current_device: true,
  };

  const session: AuthSession = {
    session_id: generateUuid(),
    hiker_uuid: hikerUuid,
    hiker_id: hikerId,
    method: 'otp',
    is_demo: true,
    authenticated_at: nowIso,
    device_id: deviceId,
  };

  return { profile, phone, device, session };
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Device';
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'Android Mobile Browser';
  if (/iphone|ipad/i.test(ua)) return 'iOS Safari Browser';
  return 'Desktop Web Browser';
}

export interface OfficerAuthStatusResponse {
  ok: boolean;
  initialized: boolean;
  needsBootstrap: boolean;
  isDemoMode: boolean;
  presets: Array<{
    officer_id: string;
    officer_name: string;
    post_name: string;
    role_level: OfficerRoleLevel;
  }>;
}

export async function fetchOfficerAuthStatus(): Promise<OfficerAuthStatusResponse | null> {
  try {
    const resp = await fetch('/api/auth/officer/status');
    if (!resp.ok) return null;
    return (await resp.json()) as OfficerAuthStatusResponse;
  } catch {
    return null;
  }
}

export async function bootstrapOfficerPasscode(params: {
  officerId: string;
  passcode: string;
}): Promise<{ ok: boolean; token?: string; session?: OfficerSession; errorMessage?: string }> {
  try {
    const resp = await fetch('/api/auth/officer/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      token?: string;
      session?: OfficerSession;
      message?: string;
    } | null;
    if (!resp.ok || !json?.ok || !json.token || !json.session) {
      return {
        ok: false,
        errorMessage: json?.message ?? 'Gagal mengatur passcode petugas.',
      };
    }
    return { ok: true, token: json.token, session: json.session };
  } catch {
    return { ok: false, errorMessage: 'Tidak dapat menghubungi server autentikasi petugas.' };
  }
}

export async function loginOfficerWithPasscode(params: {
  officerId: string;
  passcode: string;
}): Promise<{ ok: boolean; token?: string; session?: OfficerSession; errorMessage?: string }> {
  try {
    const resp = await fetch('/api/auth/officer/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      token?: string;
      session?: OfficerSession;
      message?: string;
    } | null;
    if (!resp.ok || !json?.ok || !json.token || !json.session) {
      return {
        ok: false,
        errorMessage: json?.message ?? 'ID atau passcode petugas tidak valid.',
      };
    }
    return { ok: true, token: json.token, session: json.session };
  } catch {
    return { ok: false, errorMessage: 'Server autentikasi petugas sedang offline.' };
  }
}

export async function verifyOfficerBearerSession(
  token: string
): Promise<{ valid: boolean; session?: OfficerSession }> {
  if (!token) return { valid: false };
  try {
    const resp = await fetch('/api/auth/officer/session', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return { valid: false };
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      session?: OfficerSession;
    } | null;
    if (!json?.ok || !json.session) return { valid: false };
    return { valid: true, session: json.session };
  } catch {
    return { valid: false };
  }
}

export async function logoutOfficerServerSession(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await fetch('/api/auth/officer/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Offline-graceful: client still clears in-memory officer token
  }
}

export async function registerOrLoginHikerToken(params: {
  hikerUuid: string;
  hikerId: string;
  fullName: string;
  preferredLanguage: LanguageCode;
  password?: string;
  mode?: 'otp' | 'password';
}): Promise<{ ok: boolean; token?: string; passwordConfigured?: boolean; errorMessage?: string }> {
  try {
    const resp = await fetch('/api/auth/hiker/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      token?: string;
      passwordConfigured?: boolean;
      message?: string;
    } | null;
    if (!resp.ok || !json?.ok || !json.token) {
      return {
        ok: false,
        errorMessage: json?.message ?? 'Autentikasi akun pendaki gagal.',
      };
    }
    return {
      ok: true,
      token: json.token,
      passwordConfigured: Boolean(json.passwordConfigured),
    };
  } catch {
    return { ok: false, errorMessage: 'Server sedang offline; masuk lokal tetap aktif.' };
  }
}

export async function updateHikerPasswordOnServer(params: {
  token: string;
  newPassword: string;
}): Promise<{ ok: boolean; errorMessage?: string }> {
  try {
    const resp = await fetch('/api/auth/hiker/password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify({ newPassword: params.newPassword }),
    });
    const json = (await resp.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
    if (!resp.ok || !json?.ok) {
      return { ok: false, errorMessage: json?.message ?? 'Gagal memperbarui kata sandi.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, errorMessage: 'Server offline; kata sandi tidak dapat diubah sekarang.' };
  }
}

export async function logoutHikerServerSession(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await fetch('/api/auth/hiker/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Offline-graceful logout
  }
}

export async function deleteHikerAccountOnServer(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await fetch('/api/auth/hiker/delete', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Offline-graceful local wipe
  }
}
