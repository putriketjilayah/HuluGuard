import type {
  DescentComparisonRow,
  DescentWasteItem,
  ExpectedWasteItem,
  ExpeditionRecord,
  PointLedgerEntry,
  SyncQueueItem,
  VerificationRecord,
  VerificationStatusCode,
  WasteClassId,
} from '../types/huluguard';
import { generateUuid } from './hikerDomain';

export const POINTS_BY_STATUS: Record<VerificationStatusCode, number> = {
  MATCH: 10,
  PLUS_ONE: 15,
  REVIEW: 0,
};

export function computePointsForStatus(status: VerificationStatusCode): number {
  return POINTS_BY_STATUS[status] ?? 0;
}

/**
 * Builds a deterministic per-class comparison between Expected Waste (from Check-in),
 * Hiker Reported Descent Waste, and Officer Physical Counts.
 */
export function buildDescentComparisonRows(params: {
  expectedWaste: ExpectedWasteItem[];
  reportedDescent: DescentWasteItem[];
  officerCounts?: Partial<Record<WasteClassId, number>>;
}): DescentComparisonRow[] {
  const expectedMap = new Map<WasteClassId, number>();
  for (const ew of params.expectedWaste) {
    if (ew.expected_quantity > 0) {
      expectedMap.set(
        ew.class_name,
        (expectedMap.get(ew.class_name) ?? 0) + ew.expected_quantity
      );
    }
  }

  const reportedMap = new Map<WasteClassId, number>();
  for (const dw of params.reportedDescent) {
    if (dw.quantity > 0) {
      reportedMap.set(
        dw.class_name,
        (reportedMap.get(dw.class_name) ?? 0) + dw.quantity
      );
    }
  }

  const classOrder: WasteClassId[] = [];
  const seen = new Set<WasteClassId>();

  for (const ew of params.expectedWaste) {
    if (ew.expected_quantity > 0 && !seen.has(ew.class_name)) {
      seen.add(ew.class_name);
      classOrder.push(ew.class_name);
    }
  }
  for (const dw of params.reportedDescent) {
    if (dw.quantity > 0 && !seen.has(dw.class_name)) {
      seen.add(dw.class_name);
      classOrder.push(dw.class_name);
    }
  }
  if (params.officerCounts) {
    for (const [cls, qty] of Object.entries(params.officerCounts) as Array<
      [WasteClassId, number | undefined]
    >) {
      if (typeof qty === 'number' && !seen.has(cls)) {
        seen.add(cls);
        classOrder.push(cls);
      }
    }
  }

  const rows: DescentComparisonRow[] = [];
  for (const className of classOrder) {
    const expectedQty = expectedMap.get(className) ?? 0;
    const reportedQty = reportedMap.get(className) ?? 0;
    const overrideQty = params.officerCounts?.[className];
    const verifiedQty =
      typeof overrideQty === 'number' ? Math.max(0, Math.floor(overrideQty)) : reportedQty;

    if (expectedQty === 0 && reportedQty === 0 && verifiedQty === 0) {
      continue;
    }

    rows.push({
      class_name: className,
      expected_quantity: expectedQty,
      reported_quantity: reportedQty,
      verified_quantity: verifiedQty,
      difference: verifiedQty - expectedQty,
      officer_corrected: verifiedQty !== reportedQty,
    });
  }

  return rows;
}

export interface DescentClassificationSummary {
  suggestedStatus: VerificationStatusCode;
  suggestedPoints: number;
  totalExpected: number;
  totalReported: number;
  totalVerified: number;
  shortfallCount: number;
  extraCount: number;
  correctedClassesCount: number;
}

/**
 * Evaluates per-class differences to recommend MATCH, REVIEW, or PLUS_ONE
 * plus individual hiker points. Humans still confirm the final status.
 */
export function classifyDescentOutcome(
  rows: DescentComparisonRow[]
): DescentClassificationSummary {
  let totalExpected = 0;
  let totalReported = 0;
  let totalVerified = 0;
  let shortfallCount = 0;
  let extraCount = 0;
  let correctedClassesCount = 0;

  for (const row of rows) {
    totalExpected += row.expected_quantity;
    totalReported += row.reported_quantity;
    totalVerified += row.verified_quantity;
    if (row.difference < 0) {
      shortfallCount += Math.abs(row.difference);
    } else if (row.difference > 0) {
      extraCount += row.difference;
    }
    if (row.officer_corrected) {
      correctedClassesCount += 1;
    }
  }

  let suggestedStatus: VerificationStatusCode = 'MATCH';
  if (shortfallCount > 0) {
    suggestedStatus = 'REVIEW';
  } else if (extraCount > 0) {
    suggestedStatus = 'PLUS_ONE';
  }

  return {
    suggestedStatus,
    suggestedPoints: computePointsForStatus(suggestedStatus),
    totalExpected,
    totalReported,
    totalVerified,
    shortfallCount,
    extraCount,
    correctedClassesCount,
  };
}

export type ApplyDescentVerificationResult =
  | {
      ok: true;
      expedition: ExpeditionRecord;
      descentItems: DescentWasteItem[];
      verification: VerificationRecord;
      ledgerEntry: PointLedgerEntry;
      queueItem: SyncQueueItem;
      summary: DescentClassificationSummary;
      rows: DescentComparisonRow[];
    }
  | {
      ok: false;
      errorCode:
        | 'OFFICER_REQUIRED'
        | 'CHECKIN_NOT_VERIFIED'
        | 'NOTE_REQUIRED_FOR_REVIEW_OR_OVERRIDE';
    };

/**
 * Applies Officer physical inspection corrections, final human status decision
 * (`MATCH`, `REVIEW`, `PLUS_ONE`), Digital Descent Stamp, and individual Hiker Points.
 */
export function applyOfficerDescentVerification(params: {
  expedition: ExpeditionRecord;
  expectedWaste: ExpectedWasteItem[];
  reportedDescent: DescentWasteItem[];
  officerCounts: Partial<Record<WasteClassId, number>>;
  finalDecision: VerificationStatusCode;
  officerId: string;
  officerName: string;
  postName: string;
  verificationNote: string;
  qrPayloadDigest: string;
  nowIso?: string;
}): ApplyDescentVerificationResult {
  const cleanOfficerId = params.officerId.trim();
  if (!cleanOfficerId) {
    return { ok: false, errorCode: 'OFFICER_REQUIRED' };
  }

  if (params.expedition.checkin_status !== 'VERIFIED_CHECKIN') {
    return { ok: false, errorCode: 'CHECKIN_NOT_VERIFIED' };
  }

  const rows = buildDescentComparisonRows({
    expectedWaste: params.expectedWaste,
    reportedDescent: params.reportedDescent,
    officerCounts: params.officerCounts,
  });
  const summary = classifyDescentOutcome(rows);
  const cleanNote = params.verificationNote.trim();

  const needsExplanation =
    params.finalDecision === 'REVIEW' || params.finalDecision !== summary.suggestedStatus;
  if (needsExplanation && cleanNote.length < 3) {
    return { ok: false, errorCode: 'NOTE_REQUIRED_FOR_REVIEW_OR_OVERRIDE' };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const nextVersion = params.expedition.version + 1;
  const awardedPoints = computePointsForStatus(params.finalDecision);

  const existingByClass = new Map<WasteClassId, DescentWasteItem>();
  for (const item of params.reportedDescent) {
    existingByClass.set(item.class_name, item);
  }

  const updatedDescentItems: DescentWasteItem[] = rows
    .filter((r) => r.verified_quantity > 0 || r.reported_quantity > 0)
    .map((r) => {
      const prev = existingByClass.get(r.class_name);
      return {
        id: prev?.id ?? generateUuid(),
        expedition_id: params.expedition.id,
        class_name: r.class_name,
        quantity: r.verified_quantity,
        manual_correction: Boolean(prev?.manual_correction) || r.officer_corrected,
        ai_detected_quantity: prev?.ai_detected_quantity ?? 0,
        created_at: prev?.created_at ?? nowIso,
      };
    });

  const updatedExpedition: ExpeditionRecord = {
    ...params.expedition,
    descent_status: 'VERIFIED_DESCENT',
    verification_status: params.finalDecision,
    officer_id: cleanOfficerId,
    points_earned: awardedPoints,
    updated_at: nowIso,
    sync_status: 'PENDING_SYNC',
    version: nextVersion,
  };

  const verification: VerificationRecord = {
    id: generateUuid(),
    expedition_id: params.expedition.id,
    hiker_uuid: params.expedition.hiker_uuid,
    hiker_id: params.expedition.hiker_id,
    verification_stage: 'DESCENT',
    officer_id: cleanOfficerId,
    officer_name: params.officerName.trim() || cleanOfficerId,
    post_name: params.postName.trim() || 'Pos Pendakian',
    decision: params.finalDecision,
    verification_status: params.finalDecision,
    verification_note: cleanNote,
    qr_payload_digest: params.qrPayloadDigest,
    points_awarded: awardedPoints,
    comparison_snapshot: rows,
    verified_at: nowIso,
    sync_status: 'PENDING_SYNC',
  };

  const ledgerEntry: PointLedgerEntry = {
    id: generateUuid(),
    hiker_uuid: params.expedition.hiker_uuid,
    hiker_id: params.expedition.hiker_id,
    expedition_id: params.expedition.id,
    mountain_id: params.expedition.mountain_id,
    verification_status: params.finalDecision,
    points_delta: awardedPoints,
    reason_summary: `${params.finalDecision} · ${params.postName.trim() || 'Pos Pendakian'}`,
    awarded_by_officer_id: cleanOfficerId,
    created_at: nowIso,
    sync_status: 'PENDING_SYNC',
  };

  const queueItem: SyncQueueItem = {
    id: generateUuid(),
    idempotency_key: `idem-descent-verify-${params.expedition.id}-v${nextVersion}`,
    record_id: params.expedition.id,
    record_type: 'DESCENT_VERIFICATION',
    action_summary: `Descent ${params.finalDecision} (+${awardedPoints} pts) by ${cleanOfficerId} (${params.expedition.hiker_id})`,
    base_version: nextVersion,
    created_at: nowIso,
    status: 'PENDING',
  };

  return {
    ok: true,
    expedition: updatedExpedition,
    descentItems: updatedDescentItems,
    verification,
    ledgerEntry,
    queueItem,
    summary,
    rows,
  };
}
