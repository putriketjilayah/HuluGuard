import type {
  AuthSession,
  HikerPhone,
  HikerProfile,
  LanguageCode,
  QrLoginSession,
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
  qrPairingEndpoint: string | null;
}

export const DEFAULT_AUTH_CONFIG: AuthProviderConfig = {
  otpEndpoint: null,
  qrPairingEndpoint: null,
};

export function isAuthConfigured(config: AuthProviderConfig = DEFAULT_AUTH_CONFIG): boolean {
  return Boolean(config.otpEndpoint && config.qrPairingEndpoint);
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

export function createQrLoginSession(ttlSeconds = 120): QrLoginSession {
  const now = Date.now();
  return {
    session_id: generateUuid(),
    nonce: generateUuid().replace(/-/g, '').slice(0, 16),
    device_label: detectDeviceLabel(),
    created_at: new Date(now).toISOString(),
    expires_at: new Date(now + ttlSeconds * 1000).toISOString(),
    status: 'PENDING',
  };
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Device';
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'Android Mobile Browser';
  if (/iphone|ipad/i.test(ua)) return 'iOS Safari Browser';
  return 'Desktop Web Browser';
}
