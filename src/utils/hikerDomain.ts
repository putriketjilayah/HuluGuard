import type {
  ExpeditionRecord,
  QrLoginSession,
  SyncStatus,
} from '../types/huluguard';

const HIKER_ID_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateUuid(randomFn = Math.random): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const hex = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) {
      out += '-';
    } else if (i === 14) {
      out += '4';
    } else if (i === 19) {
      out += hex[(Math.floor(randomFn() * 16) & 0x3) | 0x8];
    } else {
      out += hex[Math.floor(randomFn() * 16)];
    }
  }
  return out;
}

export function generateUniversalHikerId(
  existingIds: Iterable<string> = [],
  randomFn = Math.random
): string {
  const used = new Set(existingIds);
  for (let attempt = 0; attempt < 100; attempt++) {
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += HIKER_ID_ALPHABET[Math.floor(randomFn() * HIKER_ID_ALPHABET.length)];
    }
    const candidate = `HK-${suffix}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  const fallback = Date.now().toString(36).toUpperCase().slice(-6).padStart(6, 'X');
  return `HK-${fallback}`;
}

export function normalizePhoneE164(rawInput: string, defaultCountryCode = '+62'): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    return null;
  }

  if (hasPlus) {
    return `+${digits}`;
  }

  if (digits.startsWith('0')) {
    const national = digits.replace(/^0+/, '');
    if (national.length < 7) return null;
    const ccDigits = defaultCountryCode.replace(/\D/g, '');
    return `+${ccDigits}${national}`;
  }

  if (digits.startsWith('62') && digits.length >= 10) {
    return `+${digits}`;
  }

  return `+${digits}`;
}

export function maskPhoneNumber(e164Phone: string): string {
  const clean = e164Phone.trim();
  if (clean.length <= 6) return '••••';
  const head = clean.slice(0, 4);
  const tail = clean.slice(-3);
  return `${head} •••• ${tail}`;
}

export function buildQrPairingPayload(session: QrLoginSession): string {
  // Security rule: never include passwords, OTPs, access tokens, or phone numbers.
  return JSON.stringify({
    type: 'HULUGUARD_DEVICE_PAIRING_V1',
    session_id: session.session_id,
    nonce: session.nonce,
    expires_at: session.expires_at,
  });
}

export function isQrSessionValid(session: QrLoginSession, nowMs = Date.now()): boolean {
  if (session.status !== 'PENDING') return false;
  const expiresMs = new Date(session.expires_at).getTime();
  return Number.isFinite(expiresMs) && nowMs < expiresMs;
}

export function detectSyncConflict(
  localRecord: Pick<ExpeditionRecord, 'version' | 'updated_at' | 'verification_status' | 'officer_id'>,
  remoteRecord: Pick<ExpeditionRecord, 'version' | 'updated_at' | 'verification_status' | 'officer_id'>
): {
  hasConflict: boolean;
  nextSyncStatus: SyncStatus;
  preserveOfficerDecision: boolean;
} {
  const officerLocked =
    remoteRecord.verification_status !== null ||
    remoteRecord.officer_id !== null ||
    localRecord.verification_status !== null ||
    localRecord.officer_id !== null;

  const versionDiverged =
    localRecord.version !== remoteRecord.version &&
    localRecord.updated_at !== remoteRecord.updated_at;

  const officerDecisionChanged =
    localRecord.verification_status !== remoteRecord.verification_status ||
    localRecord.officer_id !== remoteRecord.officer_id;

  if (officerLocked && (versionDiverged || officerDecisionChanged)) {
    return {
      hasConflict: true,
      nextSyncStatus: 'CONFLICT_REVIEW',
      preserveOfficerDecision: true,
    };
  }

  if (versionDiverged) {
    return {
      hasConflict: true,
      nextSyncStatus: 'CONFLICT_REVIEW',
      preserveOfficerDecision: false,
    };
  }

  return {
    hasConflict: false,
    nextSyncStatus: 'SYNCED',
    preserveOfficerDecision: false,
  };
}

export function computeHikerCrossMountainStats(
  hikerUuid: string,
  expeditions: ExpeditionRecord[]
) {
  const mine = expeditions.filter((e) => e.hiker_uuid === hikerUuid);
  const uniqueMountains = new Set(mine.map((e) => e.mountain_id));
  const totalPoints = mine.reduce((sum, e) => sum + e.points_earned, 0);
  const pendingSyncCount = mine.filter(
    (e) =>
      e.sync_status === 'PENDING_SYNC' ||
      e.sync_status === 'LOCAL_ONLY' ||
      e.sync_status === 'SYNC_FAILED'
  ).length;
  const conflictCount = mine.filter((e) => e.sync_status === 'CONFLICT_REVIEW').length;

  return {
    totalExpeditions: mine.length,
    uniqueMountainsCount: uniqueMountains.size,
    totalPoints,
    pendingSyncCount,
    conflictCount,
  };
}
