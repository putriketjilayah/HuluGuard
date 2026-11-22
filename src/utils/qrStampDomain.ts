import type {
  CheckinStampDecision,
  ExpectedWasteItem,
  ExpeditionCheckinQrPayload,
  ExpeditionRecord,
  SyncQueueItem,
  VerificationRecord,
  WasteClassId,
} from '../types/huluguard';
import { generateUuid } from './hikerDomain';

const VALID_WASTE_CLASSES = new Set<WasteClassId>([
  'plastic_bottle',
  'plastic_packaging',
  'glass',
  'glass_waste',
  'metal_can',
  'other_waste',
  'plastic',
  'carton_packaging',
  'disposable_container',
]);

/**
 * Builds the individual expedition Check-in QR payload.
 * Strictly linked to ONE hiker (`hiker_uuid`, `hiker_id`) and ONE expedition.
 * Security rule: NEVER include private phone numbers, OTPs, passwords, or auth tokens.
 */
export function buildExpeditionCheckinQrPayload(
  expedition: ExpeditionRecord,
  expectedWaste: ExpectedWasteItem[],
  issuedAt = expedition.logistics_confirmed_at || expedition.created_at
): string {
  const payload: ExpeditionCheckinQrPayload = {
    type: 'HULUGUARD_CHECKIN_QR_V1',
    expedition_id: expedition.id,
    hiker_uuid: expedition.hiker_uuid,
    hiker_id: expedition.hiker_id,
    hiker_name: expedition.hiker_name,
    mountain_id: expedition.mountain_id,
    trail_id: expedition.trail_id,
    expedition_date: expedition.expedition_date,
    expected_waste: expectedWaste
      .filter((ew) => ew.expedition_id === expedition.id && ew.expected_quantity > 0)
      .map((ew) => ({
        class_name: ew.class_name,
        expected_quantity: ew.expected_quantity,
      })),
    issued_at: issuedAt,
  };
  return JSON.stringify(payload);
}

export type ParseQrPayloadResult =
  | { ok: true; payload: ExpeditionCheckinQrPayload }
  | {
      ok: false;
      errorCode: 'EMPTY' | 'INVALID_FORMAT' | 'UNSUPPORTED_TYPE' | 'MISSING_FIELDS';
    };

export function parseExpeditionCheckinQrPayload(rawText: string): ParseQrPayloadResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, errorCode: 'EMPTY' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, errorCode: 'INVALID_FORMAT' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, errorCode: 'INVALID_FORMAT' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.type !== 'HULUGUARD_CHECKIN_QR_V1') {
    return { ok: false, errorCode: 'UNSUPPORTED_TYPE' };
  }

  const requiredStrings = [
    'expedition_id',
    'hiker_uuid',
    'hiker_id',
    'hiker_name',
    'mountain_id',
    'trail_id',
    'expedition_date',
  ];
  for (const key of requiredStrings) {
    if (typeof obj[key] !== 'string' || (obj[key] as string).trim().length === 0) {
      return { ok: false, errorCode: 'MISSING_FIELDS' };
    }
  }

  const expectedRaw = Array.isArray(obj.expected_waste) ? obj.expected_waste : [];
  const cleanExpected = expectedRaw
    .filter((entry): entry is { class_name: WasteClassId; expected_quantity: number } => {
      if (!entry || typeof entry !== 'object') return false;
      const item = entry as Record<string, unknown>;
      return (
        typeof item.class_name === 'string' &&
        VALID_WASTE_CLASSES.has(item.class_name as WasteClassId) &&
        typeof item.expected_quantity === 'number' &&
        item.expected_quantity >= 0
      );
    })
    .map((entry) => ({
      class_name: entry.class_name,
      expected_quantity: entry.expected_quantity,
    }));

  return {
    ok: true,
    payload: {
      type: 'HULUGUARD_CHECKIN_QR_V1',
      expedition_id: obj.expedition_id as string,
      hiker_uuid: obj.hiker_uuid as string,
      hiker_id: obj.hiker_id as string,
      hiker_name: obj.hiker_name as string,
      mountain_id: obj.mountain_id as string,
      trail_id: obj.trail_id as string,
      expedition_date: obj.expedition_date as string,
      expected_waste: cleanExpected,
      issued_at: typeof obj.issued_at === 'string' ? obj.issued_at : new Date().toISOString(),
    },
  };
}

/**
 * Deterministic human-readable check code for offline QR & stamp cross-verification.
 */
export function computeQrPayloadDigest(payloadJson: string): string {
  let hash = 2166136261;
  for (let i = 0; i < payloadJson.length; i++) {
    hash ^= payloadJson.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `HG-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

export type ApplyCheckinStampResult =
  | {
      ok: true;
      expedition: ExpeditionRecord;
      verification: VerificationRecord;
      queueItem: SyncQueueItem;
    }
  | {
      ok: false;
      errorCode: 'OFFICER_REQUIRED' | 'REJECTION_NOTE_REQUIRED';
    };

/**
 * Applies an Officer's physical Check-in post verification decision and issues
 * an immutable individual Digital Post Verification Stamp linked to ONE expedition.
 */
export function applyOfficerCheckinVerification(params: {
  expedition: ExpeditionRecord;
  officerId: string;
  officerName: string;
  postName: string;
  decision: CheckinStampDecision;
  verificationNote: string;
  qrPayloadDigest: string;
  nowIso?: string;
}): ApplyCheckinStampResult {
  const cleanOfficerId = params.officerId.trim();
  if (!cleanOfficerId) {
    return { ok: false, errorCode: 'OFFICER_REQUIRED' };
  }

  const cleanNote = params.verificationNote.trim();
  if (params.decision === 'REJECTED' && cleanNote.length < 3) {
    return { ok: false, errorCode: 'REJECTION_NOTE_REQUIRED' };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const nextVersion = params.expedition.version + 1;

  const updatedExpedition: ExpeditionRecord = {
    ...params.expedition,
    checkin_status: params.decision,
    officer_id: cleanOfficerId,
    updated_at: nowIso,
    sync_status: 'PENDING_SYNC',
    version: nextVersion,
  };

  const verification: VerificationRecord = {
    id: generateUuid(),
    expedition_id: params.expedition.id,
    hiker_uuid: params.expedition.hiker_uuid,
    hiker_id: params.expedition.hiker_id,
    verification_stage: 'CHECKIN',
    officer_id: cleanOfficerId,
    officer_name: params.officerName.trim() || cleanOfficerId,
    post_name: params.postName.trim() || 'Pos Pendakian',
    decision: params.decision,
    verification_status: null,
    verification_note: cleanNote,
    qr_payload_digest: params.qrPayloadDigest,
    verified_at: nowIso,
    sync_status: 'PENDING_SYNC',
  };

  const queueItem: SyncQueueItem = {
    id: generateUuid(),
    idempotency_key: `idem-stamp-checkin-${params.expedition.id}-v${nextVersion}`,
    record_id: params.expedition.id,
    record_type: 'VERIFICATION_STAMP',
    action_summary: `Check-in ${params.decision} by ${cleanOfficerId} (${params.expedition.hiker_id})`,
    base_version: nextVersion,
    created_at: nowIso,
    status: 'PENDING',
  };

  return {
    ok: true,
    expedition: updatedExpedition,
    verification,
    queueItem,
  };
}
