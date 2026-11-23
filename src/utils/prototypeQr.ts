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

export function computePrototypeQrDigest(payloadJson: string): string {
  let hash = 2166136261;
  for (let i = 0; i < payloadJson.length; i++) {
    hash ^= payloadJson.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `HG-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

export function buildCheckinQrPayload(params: {
  sessionId: string;
  hikerId: string;
  hikerName: string;
  mountainName: string;
  trailName: string;
  expectedWasteList: ExpectedWasteEntry[];
  issuedAt?: string;
}): { payloadJson: string; digest: string; parsed: HikerCheckinQrPayload } {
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
    total_expected: totalExpected,
    category_totals: totals,
    items_summary: params.expectedWasteList.slice(0, 12).map((item) => ({
      category: item.category,
      label: item.item_label,
      qty: item.quantity,
    })),
    issued_at: params.issuedAt ?? new Date().toISOString(),
  };
  const payloadJson = JSON.stringify(parsed);
  return {
    payloadJson,
    digest: computePrototypeQrDigest(payloadJson),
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
  issuedAt?: string;
}): { payloadJson: string; digest: string; parsed: HikerDescentQrPayload } {
  const parsed: HikerDescentQrPayload = {
    type: 'HULUGUARD_HIKER_DESCENT_V1',
    session_id: params.sessionId,
    hiker_id: params.hikerId,
    hiker_name: params.hikerName.trim() || 'Pendaki HuluGuard',
    mountain_name: params.mountainName,
    trail_name: params.trailName,
    recommended_status: params.recommendedStatus,
    comparison_summary: params.comparisonRows.map((row) => ({
      category: row.category,
      expected: row.expected_qty,
      detected: row.descent_detected_qty,
      diff: row.difference,
    })),
    extra_count: Math.max(0, Math.round(params.extraCount)),
    issued_at: params.issuedAt ?? new Date().toISOString(),
  };
  const payloadJson = JSON.stringify(parsed);
  return {
    payloadJson,
    digest: computePrototypeQrDigest(payloadJson),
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
    return { ok: false, message: 'Masukkan atau tempel teks QR Code atau ID Pendaki (HGR-...).' };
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
      return { ok: false, message: 'Format payload QR HuluGuard tidak dikenali.' };
    } catch {
      return { ok: false, message: 'Teks JSON QR Code tidak valid atau terpotong.' };
    }
  }

  return {
    ok: true,
    kind: 'LOOKUP_ID',
    identifier: trimmed.toUpperCase(),
  };
}
