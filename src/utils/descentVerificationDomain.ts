import type {
  DescentComparisonRow,
  DescentWasteItem,
  ExpectedWasteItem,
  ExpeditionRecord,
  PointLedgerEntry,
  SyncQueueItem,
  VerificationRecord,
  VerificationRevisionEntry,
  VerificationStatusCode,
  WasteClassId,
} from '../types/huluguard';
import { generateUuid } from './hikerDomain';

export interface ScoringPolicy {
  matchPoints: number;
  plusOneBasePoints: number;
  shortfallPenaltyPerItem: number;
  maxPenaltyPoints: number; // Negative floor, e.g. -50
}

export const DEFAULT_SCORING_POLICY: ScoringPolicy = {
  matchPoints: 10,
  plusOneBasePoints: 15,
  shortfallPenaltyPerItem: 5,
  maxPenaltyPoints: -50,
};

export const POINTS_BY_STATUS: Record<VerificationStatusCode, number> = {
  MATCH: DEFAULT_SCORING_POLICY.matchPoints,
  PLUS_ONE: DEFAULT_SCORING_POLICY.plusOneBasePoints,
  REVIEW: 0,
};

/**
 * Computes individual hiker points strictly from human-verified final status
 * and verified shortfall/extra counts.
 * - MATCH -> +10
 * - PLUS_ONE -> +15
 * - REVIEW -> negative penalty (-5 per missing expected item, capped at -50) when shortfallCount > 0; 0 otherwise
 */
export function computePointsForStatus(
  status: VerificationStatusCode,
  shortfallCount = 0,
  policy: ScoringPolicy = DEFAULT_SCORING_POLICY
): number {
  if (status === 'MATCH') return policy.matchPoints;
  if (status === 'PLUS_ONE') return policy.plusOneBasePoints;
  if (status === 'REVIEW') {
    const cleanShortfall = Math.max(0, Math.floor(shortfallCount));
    if (cleanShortfall === 0) return 0;
    return Math.max(policy.maxPenaltyPoints, -cleanShortfall * policy.shortfallPenaltyPerItem);
  }
  return 0;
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
 * plus individual hiker points (including negative points on verified shortfalls).
 * Humans still confirm the final status.
 */
export function classifyDescentOutcome(
  rows: DescentComparisonRow[],
  policy: ScoringPolicy = DEFAULT_SCORING_POLICY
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
    suggestedPoints: computePointsForStatus(suggestedStatus, shortfallCount, policy),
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
        | 'NOTE_REQUIRED_FOR_REVIEW_OR_OVERRIDE'
        | 'NOT_FINALIZED_YET'
        | 'REVISION_REASON_REQUIRED';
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
  policy?: ScoringPolicy;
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
  const policy = params.policy ?? DEFAULT_SCORING_POLICY;
  const summary = classifyDescentOutcome(rows, policy);
  const cleanNote = params.verificationNote.trim();

  const needsExplanation =
    params.finalDecision === 'REVIEW' || params.finalDecision !== summary.suggestedStatus;
  if (needsExplanation && cleanNote.length < 3) {
    return { ok: false, errorCode: 'NOTE_REQUIRED_FOR_REVIEW_OR_OVERRIDE' };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const nextVersion = params.expedition.version + 1;
  const awardedPoints = computePointsForStatus(
    params.finalDecision,
    summary.shortfallCount,
    policy
  );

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
    revision_history: [],
    verified_at: nowIso,
    revised_at: null,
    sync_status: 'PENDING_SYNC',
  };

  const formattedPts = awardedPoints > 0 ? `+${awardedPoints}` : `${awardedPoints}`;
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
    action_summary: `Descent ${params.finalDecision} (${formattedPts} pts) by ${cleanOfficerId} (${params.expedition.hiker_id})`,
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

/**
 * Allows an authorized officer to revise a previously finalized descent inspection
 * (`VERIFIED_DESCENT`), preserving an immutable audit trail of before/after snapshots,
 * statuses, points, officer identity, and mandatory revision reason.
 */
export function applyOfficerDescentRevision(params: {
  expedition: ExpeditionRecord;
  existingVerification: VerificationRecord;
  expectedWaste: ExpectedWasteItem[];
  reportedDescent: DescentWasteItem[];
  officerCounts: Partial<Record<WasteClassId, number>>;
  finalDecision: VerificationStatusCode;
  officerId: string;
  officerName: string;
  postName: string;
  revisionReason: string;
  qrPayloadDigest: string;
  nowIso?: string;
  policy?: ScoringPolicy;
}): ApplyDescentVerificationResult {
  const cleanOfficerId = params.officerId.trim();
  if (!cleanOfficerId) {
    return { ok: false, errorCode: 'OFFICER_REQUIRED' };
  }

  if (params.expedition.descent_status !== 'VERIFIED_DESCENT') {
    return { ok: false, errorCode: 'NOT_FINALIZED_YET' };
  }

  const cleanReason = params.revisionReason.trim();
  if (cleanReason.length < 3) {
    return { ok: false, errorCode: 'REVISION_REASON_REQUIRED' };
  }

  const rows = buildDescentComparisonRows({
    expectedWaste: params.expectedWaste,
    reportedDescent: params.reportedDescent,
    officerCounts: params.officerCounts,
  });
  const policy = params.policy ?? DEFAULT_SCORING_POLICY;
  const summary = classifyDescentOutcome(rows, policy);

  const nowIso = params.nowIso ?? new Date().toISOString();
  const nextVersion = params.expedition.version + 1;
  const awardedPoints = computePointsForStatus(
    params.finalDecision,
    summary.shortfallCount,
    policy
  );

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

  const priorHistory = params.existingVerification.revision_history ?? [];
  const beforeStatus: VerificationStatusCode =
    params.existingVerification.verification_status ??
    params.expedition.verification_status ??
    'MATCH';
  const beforePoints =
    params.existingVerification.points_awarded ?? params.expedition.points_earned;
  const beforeRows = params.existingVerification.comparison_snapshot ?? [];

  const revisionEntry: VerificationRevisionEntry = {
    id: generateUuid(),
    revision_number: priorHistory.length + 1,
    officer_id: cleanOfficerId,
    officer_name: params.officerName.trim() || cleanOfficerId,
    reason: cleanReason,
    revised_at: nowIso,
    before_status: beforeStatus,
    after_status: params.finalDecision,
    before_points: beforePoints,
    after_points: awardedPoints,
    before_rows: beforeRows,
    after_rows: rows,
  };

  const updatedVerification: VerificationRecord = {
    ...params.existingVerification,
    officer_id: cleanOfficerId,
    officer_name: params.officerName.trim() || cleanOfficerId,
    post_name: params.postName.trim() || params.existingVerification.post_name || 'Pos Pendakian',
    decision: params.finalDecision,
    verification_status: params.finalDecision,
    verification_note: cleanReason,
    qr_payload_digest: params.qrPayloadDigest || params.existingVerification.qr_payload_digest,
    points_awarded: awardedPoints,
    comparison_snapshot: rows,
    revision_history: [...priorHistory, revisionEntry],
    revised_at: nowIso,
    sync_status: 'PENDING_SYNC',
  };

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

  const formattedPts = awardedPoints > 0 ? `+${awardedPoints}` : `${awardedPoints}`;
  const ledgerEntry: PointLedgerEntry = {
    id: generateUuid(),
    hiker_uuid: params.expedition.hiker_uuid,
    hiker_id: params.expedition.hiker_id,
    expedition_id: params.expedition.id,
    mountain_id: params.expedition.mountain_id,
    verification_status: params.finalDecision,
    points_delta: awardedPoints,
    reason_summary: `Revisi #${revisionEntry.revision_number} · ${params.finalDecision} · ${cleanReason}`,
    awarded_by_officer_id: cleanOfficerId,
    created_at: nowIso,
    sync_status: 'PENDING_SYNC',
  };

  const queueItem: SyncQueueItem = {
    id: generateUuid(),
    idempotency_key: `idem-descent-revise-${params.expedition.id}-v${nextVersion}`,
    record_id: params.expedition.id,
    record_type: 'DESCENT_REVISION',
    action_summary: `Revision #${revisionEntry.revision_number}: ${beforeStatus} (${beforePoints}) -> ${params.finalDecision} (${formattedPts} pts) by ${cleanOfficerId}`,
    base_version: nextVersion,
    created_at: nowIso,
    status: 'PENDING',
  };

  return {
    ok: true,
    expedition: updatedExpedition,
    descentItems: updatedDescentItems,
    verification: updatedVerification,
    ledgerEntry,
    queueItem,
    summary,
    rows,
  };
}
