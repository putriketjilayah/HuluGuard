import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  DescentWasteItem,
  ExpectedWasteItem,
  ExpeditionRecord,
} from '../types/huluguard';
import {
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

test('buildDescentComparisonRows & classifyDescentOutcome detect MATCH, REVIEW, and PLUS_ONE', () => {
  const matchRows = buildDescentComparisonRows({
    expectedWaste: EXPECTED,
    reportedDescent: REPORTED_MATCH,
  });
  const matchSummary = classifyDescentOutcome(matchRows);
  assert.equal(matchSummary.suggestedStatus, 'MATCH');
  assert.equal(matchSummary.suggestedPoints, 10);
  assert.equal(matchSummary.shortfallCount, 0);
  assert.equal(matchSummary.extraCount, 0);

  // Officer finds 1 missing metal_can -> REVIEW (0 pts)
  const reviewRows = buildDescentComparisonRows({
    expectedWaste: EXPECTED,
    reportedDescent: REPORTED_MATCH,
    officerCounts: { metal_can: 0 },
  });
  const reviewSummary = classifyDescentOutcome(reviewRows);
  assert.equal(reviewSummary.suggestedStatus, 'REVIEW');
  assert.equal(reviewSummary.suggestedPoints, 0);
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

test('applyOfficerDescentVerification enforces check-in & note rules and issues individual points ledger', () => {
  assert.equal(computePointsForStatus('MATCH'), 10);
  assert.equal(computePointsForStatus('PLUS_ONE'), 15);
  assert.equal(computePointsForStatus('REVIEW'), 0);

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

  // Overriding MATCH to REVIEW without a note must fail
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

  // Finalizing PLUS_ONE awards 15 individual points and records DESCENT stamp + ledger + queue
  const finalized = applyOfficerDescentVerification({
    expedition: BASE_EXPEDITION,
    expectedWaste: EXPECTED,
    reportedDescent: REPORTED_MATCH,
    officerCounts: { plastic_bottle: 1 },
    finalDecision: 'PLUS_ONE',
    officerId: 'PTG-04',
    officerName: 'Surya Handoko',
    postName: 'Pos Cibodas',
    verificationNote: 'Membawa 1 botol plastik tambahan dari jalur.',
    qrPayloadDigest: 'HG-1234-ABCD',
    nowIso: '2026-12-08T09:15:00.000Z',
  });

  assert.equal(finalized.ok, true);
  if (finalized.ok) {
    assert.equal(finalized.expedition.descent_status, 'VERIFIED_DESCENT');
    assert.equal(finalized.expedition.verification_status, 'PLUS_ONE');
    assert.equal(finalized.expedition.points_earned, 15);
    assert.equal(finalized.expedition.version, 3);
    assert.equal(finalized.verification.verification_stage, 'DESCENT');
    assert.equal(finalized.verification.points_awarded, 15);
    assert.equal(finalized.ledgerEntry.hiker_uuid, BASE_EXPEDITION.hiker_uuid);
    assert.equal(finalized.ledgerEntry.hiker_id, 'HK-7K2M9P');
    assert.equal(finalized.ledgerEntry.points_delta, 15);
    assert.equal(finalized.queueItem.record_type, 'DESCENT_VERIFICATION');
    assert.equal(finalized.descentItems.some((d) => d.class_name === 'plastic_bottle' && d.manual_correction), true);
  }
});
