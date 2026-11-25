import type {
  DescentComparisonRow,
  ExpectedWasteEntry,
  VerificationStatus,
  WasteCategoryId,
} from '../types/prototype';
import { sumExpectedByCategory } from './prototypeDomain';

export interface HikerCheckinQrPayload {
  type: 'HULUGUARD_HIKER_CHECKIN_V1';
  session_id: string;
  hiker_id: string;
  hiker_name: string;
  mountain_name: string;
  trail_name: string;
  checkin_code: string;
  total_expected: number;
  category_totals: Record<WasteCategoryId, number>;
  items_summary: Array<{
    category: WasteCategoryId;
    label: string;
    qty: number;
  }>;
  issued_at: string;
}

export interface HikerDescentQrPayload {
  type: 'HULUGUARD_HIKER_DESCENT_V1';
  session_id: string;
  hiker_id: string;
  hiker_name: string;
  mountain_name: string;
  trail_name: string;
  descent_code: string;
  recommended_status: VerificationStatus;
  comparison_summary: Array<{
    category: WasteCategoryId;
    expected: number;
    detected: number;
    diff: number;
  }>;
  extra_count: number;
  issued_at: string;
}

export function generateHikerUniqueId(): string {
  const randomPart =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()
      : Math.floor(100000 + Math.random() * 899999).toString(16).toUpperCase().slice(0, 6);
  return `HGR-${randomPart}`;
}

export function generateUniqueTripCode(prefix: 'HG-NAIK' | 'HG-TURUN', seed: string): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let hash = 2166136261;
  const input = `${prefix}:${seed}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let code = '';
  let state = hash >>> 0;
  for (let i = 0; i < 4; i++) {
    code += alphabet[state % alphabet.length];
    state = Math.imul(state ^ (i + 17), 2654435761) >>> 0;
  }
  return `${prefix}-${code}`;
}

export function computePrototypeQrDigest(payloadJson: string): string {
  let hash = 2166136261;
  for (let i = 0; i < payloadJson.length; i++) {
    hash ^= payloadJson.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const firstPart = hex.slice(0, 4);
  let secondPart = hex.slice(4, 8);
  if (firstPart.endsWith('4') && secondPart.startsWith('4')) {
    secondPart = `A${secondPart.slice(1)}`;
  }
  return `HG-${firstPart}-${secondPart}`;
}

export function buildCheckinQrPayload(params: {
  sessionId: string;
  hikerId: string;
  hikerName: string;
  mountainName: string;
  trailName: string;
  expectedWasteList: ExpectedWasteEntry[];
  checkinCode?: string;
  issuedAt?: string;
}): { payloadJson: string; digest: string; uniqueCode: string; parsed: HikerCheckinQrPayload } {
  const issuedAt = params.issuedAt ?? new Date().toISOString();
  const uniqueCode =
    params.checkinCode ||
    generateUniqueTripCode('HG-NAIK', `${params.sessionId}:${params.hikerId}:${issuedAt}`);
  const totals = sumExpectedByCategory(params.expectedWasteList);
  const totalExpected = params.expectedWasteList.reduce(
    (sum, item) => sum + Math.max(0, Math.round(item.quantity)),
    0
  );
  const parsed: HikerCheckinQrPayload = {
    type: 'HULUGUARD_HIKER_CHECKIN_V1',
    session_id: params.sessionId,
    hiker_id: params.hikerId,
    hiker_name: params.hikerName.trim() || 'Pendaki HuluGuard',
    mountain_name: params.mountainName,
    trail_name: params.trailName,
    checkin_code: uniqueCode,
    total_expected: totalExpected,
    category_totals: totals,
    items_summary: params.expectedWasteList.slice(0, 12).map((item) => ({
      category: item.category,
      label: item.item_label,
      qty: item.quantity,
    })),
    issued_at: issuedAt,
  };
  const payloadJson = JSON.stringify(parsed);
  return {
    payloadJson,
    digest: computePrototypeQrDigest(payloadJson),
    uniqueCode,
    parsed,
  };
}

export function buildDescentQrPayload(params: {
  sessionId: string;
  hikerId: string;
  hikerName: string;
  mountainName: string;
  trailName: string;
  recommendedStatus: VerificationStatus;
  comparisonRows: DescentComparisonRow[];
  extraCount: number;
  descentCode?: string;
  issuedAt?: string;
}): { payloadJson: string; digest: string; uniqueCode: string; parsed: HikerDescentQrPayload } {
  const issuedAt = params.issuedAt ?? new Date().toISOString();
  const uniqueCode =
    params.descentCode ||
    generateUniqueTripCode('HG-TURUN', `${params.sessionId}:${params.hikerId}:${issuedAt}`);
  const parsed: HikerDescentQrPayload = {
    type: 'HULUGUARD_HIKER_DESCENT_V1',
    session_id: params.sessionId,
    hiker_id: params.hikerId,
    hiker_name: params.hikerName.trim() || 'Pendaki HuluGuard',
    mountain_name: params.mountainName,
    trail_name: params.trailName,
    descent_code: uniqueCode,
    recommended_status: params.recommendedStatus,
    comparison_summary: params.comparisonRows.map((row) => ({
      category: row.category,
      expected: row.expected_qty,
      detected: row.descent_detected_qty,
      diff: row.difference,
    })),
    extra_count: Math.max(0, Math.round(params.extraCount)),
    issued_at: issuedAt,
  };
  const payloadJson = JSON.stringify(parsed);
  return {
    payloadJson,
    digest: computePrototypeQrDigest(payloadJson),
    uniqueCode,
    parsed,
  };
}

export type ParsedHikerQrResult =
  | { ok: true; kind: 'CHECKIN'; payload: HikerCheckinQrPayload; digest: string }
  | { ok: true; kind: 'DESCENT'; payload: HikerDescentQrPayload; digest: string }
  | { ok: true; kind: 'LOOKUP_ID'; identifier: string }
  | { ok: false; message: string };

export function parseHikerQrOrLookupInput(rawInput: string): ParsedHikerQrResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      message: 'Masukkan kode naik/turun (HG-NAIK-..., HG-TURUN-...), ID Pendaki, atau pindai QR.',
    };
  }

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (
        parsed.type === 'HULUGUARD_HIKER_CHECKIN_V1' &&
        typeof parsed.session_id === 'string' &&
        typeof parsed.hiker_id === 'string'
      ) {
        return {
          ok: true,
          kind: 'CHECKIN',
          payload: parsed as unknown as HikerCheckinQrPayload,
          digest: computePrototypeQrDigest(trimmed),
        };
      }
      if (
        parsed.type === 'HULUGUARD_HIKER_DESCENT_V1' &&
        typeof parsed.session_id === 'string' &&
        typeof parsed.hiker_id === 'string'
      ) {
        return {
          ok: true,
          kind: 'DESCENT',
          payload: parsed as unknown as HikerDescentQrPayload,
          digest: computePrototypeQrDigest(trimmed),
        };
      }
      return { ok: false, message: 'Format QR HuluGuard tidak dikenali.' };
    } catch {
      return { ok: false, message: 'Data QR Code tidak valid atau terpotong.' };
    }
  }

  return {
    ok: true,
    kind: 'LOOKUP_ID',
    identifier: trimmed.toUpperCase(),
  };
}
