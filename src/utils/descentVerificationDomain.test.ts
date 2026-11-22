import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  DescentWasteItem,
  ExpectedWasteItem,
  ExpeditionRecord,
} from '../types/huluguard';
import {
  applyOfficerDescentRevision,
  applyOfficerDescentVerification,
  buildDescentComparisonRows,
  classifyDescentOutcome,
  computePointsForStatus,
} from './descentVerificationDomain';

const BASE_EXPEDITION: ExpeditionRecord = {
  id: '66666666-ffff-4666-8666-000000000077',
  hiker_uuid: '11111111-aaaa-4111-8111-000000000001',
  hiker_id: 'HK-7K2M9P',
  hiker_name: 'Raka Pratama',
  mountain_id: 'b8a1d7c0-1111-4000-8000-000000000001',
  trail_id: 'c8a1d7c0-1111-4000-8000-000000000101',
  expedition_date: '2026-12-08',
  checkin_status: 'VERIFIED_CHECKIN',
  descent_status: 'REPORTED',
  verification_status: null,
  officer_id: 'PTG-04',
  points_earned: 0,
  consent_accepted: true,
  consent_accepted_at: '2026-12-08T00:00:00.000Z',
  personal_notes: '',
  is_demo: true,
  created_at: '2026-12-08T00:00:00.000Z',
  updated_at: '2026-12-08T01:00:00.000Z',
  sync_status: 'PENDING_SYNC',
  version: 2,
};

const EXPECTED: ExpectedWasteItem[] = [
  {
    id: 'ew-1',
    expedition_id: BASE_EXPEDITION.id,
    class_name: 'plastic_packaging',
    expected_quantity: 3,
  },
  {
    id: 'ew-2',
    expedition_id: BASE_EXPEDITION.id,
    class_name: 'metal_can',
    expected_quantity: 1,
  },
];

const REPORTED_MATCH: DescentWasteItem[] = [
  {
    id: 'dw-1',
    expedition_id: BASE_EXPEDITION.id,
    class_name: 'plastic_packaging',
    quantity: 3,
    manual_correction: false,
    ai_detected_quantity: 3,
    created_at: '2026-12-08T08:00:00.000Z',
  },
  {
    id: 'dw-2',
    expedition_id: BASE_EXPEDITION.id,
    class_name: 'metal_can',
    quantity: 1,
    manual_correction: false,
    ai_detected_quantity: 1,
    created_at: '2026-12-08T08:00:00.000Z',
  },
];

test('buildDescentComparisonRows & classifyDescentOutcome detect MATCH, REVIEW (-5/item), and PLUS_ONE', () => {
  const matchRows = buildDescentComparisonRows({
    expectedWaste: EXPECTED,
    reportedDescent: REPORTED_MATCH,
  });
  const matchSummary = classifyDescentOutcome(matchRows);
  assert.equal(matchSummary.suggestedStatus, 'MATCH');
  assert.equal(matchSummary.suggestedPoints, 10);
  assert.equal(matchSummary.shortfallCount, 0);
  assert.equal(matchSummary.extraCount, 0);

  // Officer finds 1 missing metal_can -> REVIEW (-5 pts)
  const reviewRows = buildDescentComparisonRows({
    expectedWaste: EXPECTED,
    reportedDescent: REPORTED_MATCH,
    officerCounts: { metal_can: 0 },
  });
  const reviewSummary = classifyDescentOutcome(reviewRows);
  assert.equal(reviewSummary.suggestedStatus, 'REVIEW');
  assert.equal(reviewSummary.suggestedPoints, -5);
  assert.equal(reviewSummary.shortfallCount, 1);
  assert.equal(reviewSummary.correctedClassesCount, 1);

  // Officer verifies all expected plus 2 extra plastic bottles picked from trail -> PLUS_ONE (15 pts)
  const plusRows = buildDescentComparisonRows({
    expectedWaste: EXPECTED,
    reportedDescent: REPORTED_MATCH,
    officerCounts: { plastic_bottle: 2 },
  });
  const plusSummary = classifyDescentOutcome(plusRows);
  assert.equal(plusSummary.suggestedStatus, 'PLUS_ONE');
  assert.equal(plusSummary.suggestedPoints, 15);
  assert.equal(plusSummary.extraCount, 2);
});

test('Negative points penalty caps cleanly at -50', () => {
  assert.equal(computePointsForStatus('REVIEW', 0), 0);
  assert.equal(computePointsForStatus('REVIEW', 1), -5);
  assert.equal(computePointsForStatus('REVIEW', 3), -15);
  assert.equal(computePointsForStatus('REVIEW', 10), -50);
  assert.equal(computePointsForStatus('REVIEW', 25), -50);
});

test('applyOfficerDescentVerification & applyOfficerDescentRevision enforce rules and preserve audit trail', () => {
  assert.equal(computePointsForStatus('MATCH'), 10);
  assert.equal(computePointsForStatus('PLUS_ONE'), 15);

  const notCheckedIn = applyOfficerDescentVerification({
    expedition: { ...BASE_EXPEDITION, checkin_status: 'AWAITING_CHECKIN' },
    expectedWaste: EXPECTED,
    reportedDescent: REPORTED_MATCH,
    officerCounts: {},
    finalDecision: 'MATCH',
    officerId: 'PTG-04',
    officerName: 'Surya Handoko',
    postName: 'Pos Cibodas',
    verificationNote: '',
    qrPayloadDigest: 'HG-1234-ABCD',
  });
  assert.equal(notCheckedIn.ok, false);
  if (!notCheckedIn.ok) {
    assert.equal(notCheckedIn.errorCode, 'CHECKIN_NOT_VERIFIED');
  }

  const missingReviewNote = applyOfficerDescentVerification({
    expedition: BASE_EXPEDITION,
    expectedWaste: EXPECTED,
    reportedDescent: REPORTED_MATCH,
    officerCounts: { metal_can: 0 },
    finalDecision: 'REVIEW',
    officerId: 'PTG-04',
    officerName: 'Surya Handoko',
    postName: 'Pos Cibodas',
    verificationNote: ' ',
    qrPayloadDigest: 'HG-1234-ABCD',
  });
  assert.equal(missingReviewNote.ok, false);
  if (!missingReviewNote.ok) {
    assert.equal(missingReviewNote.errorCode, 'NOTE_REQUIRED_FOR_REVIEW_OR_OVERRIDE');
  }

  // Initial finalize: REVIEW with 1 missing metal_can -> -5 points
  const initialReview = applyOfficerDescentVerification({
    expedition: BASE_EXPEDITION,
    expectedWaste: EXPECTED,
    reportedDescent: REPORTED_MATCH,
    officerCounts: { metal_can: 0 },
    finalDecision: 'REVIEW',
    officerId: 'PTG-04',
    officerName: 'Surya Handoko',
    postName: 'Pos Cibodas',
    verificationNote: 'Kaleng logam belum ditemukan di tas turun.',
    qrPayloadDigest: 'HG-1234-ABCD',
    nowIso: '2026-12-08T09:00:00.000Z',
  });

  assert.equal(initialReview.ok, true);
  if (!initialReview.ok) return;
  assert.equal(initialReview.expedition.points_earned, -5);
  assert.equal(initialReview.expedition.verification_status, 'REVIEW');
  assert.equal(initialReview.ledgerEntry.points_delta, -5);

  // Attempting revision without reason must fail
  const missingRevisionReason = applyOfficerDescentRevision({
    expedition: initialReview.expedition,
    existingVerification: initialReview.verification,
    expectedWaste: EXPECTED,
    reportedDescent: REPORTED_MATCH,
    officerCounts: { metal_can: 1 },
    finalDecision: 'MATCH',
    officerId: 'PTG-04',
    officerName: 'Surya Handoko',
    postName: 'Pos Cibodas',
    revisionReason: '  ',
    qrPayloadDigest: 'HG-1234-ABCD',
  });
  assert.equal(missingRevisionReason.ok, false);
  if (!missingRevisionReason.ok) {
    assert.equal(missingRevisionReason.errorCode, 'REVISION_REASON_REQUIRED');
  }

  // Valid officer revision to MATCH (10 pts) appends immutable audit trail
  const revised = applyOfficerDescentRevision({
    expedition: initialReview.expedition,
    existingVerification: initialReview.verification,
    expectedWaste: EXPECTED,
    reportedDescent: REPORTED_MATCH,
    officerCounts: { metal_can: 1, plastic_packaging: 3 },
    finalDecision: 'MATCH',
    officerId: 'PTG-04',
    officerName: 'Surya Handoko',
    postName: 'Pos Cibodas',
    revisionReason: 'Kaleng ditemukan terselip di kantong samping setelah pengecekan ulang.',
    qrPayloadDigest: 'HG-1234-ABCD',
    nowIso: '2026-12-08T09:20:00.000Z',
  });
  assert.equal(revised.ok, true);
  if (revised.ok) {
    assert.equal(revised.expedition.verification_status, 'MATCH');
    assert.equal(revised.expedition.points_earned, 10);
    assert.equal(revised.expedition.version, initialReview.expedition.version + 1);
    assert.equal(revised.verification.points_awarded, 10);
    assert.equal(revised.verification.revision_history?.length, 1);
    const entry = revised.verification.revision_history![0];
    assert.equal(entry.revision_number, 1);
    assert.equal(entry.before_status, 'REVIEW');
    assert.equal(entry.before_points, -5);
    assert.equal(entry.after_status, 'MATCH');
    assert.equal(entry.after_points, 10);
    assert.equal(revised.queueItem.record_type, 'DESCENT_REVISION');
  }
});
