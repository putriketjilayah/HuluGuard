import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExpectedWasteItem, ExpeditionRecord } from '../types/huluguard';
import {
  applyOfficerCheckinVerification,
  buildExpeditionCheckinQrPayload,
  computeQrPayloadDigest,
  parseExpeditionCheckinQrPayload,
} from './qrStampDomain';

const SAMPLE_EXPEDITION: ExpeditionRecord = {
  id: '66666666-ffff-4666-8666-000000000099',
  hiker_uuid: '11111111-aaaa-4111-8111-000000000001',
  hiker_id: 'HK-7K2M9P',
  hiker_name: 'Raka Pratama',
  mountain_id: 'b8a1d7c0-1111-4000-8000-000000000001',
  trail_id: 'c8a1d7c0-1111-4000-8000-000000000101',
  expedition_date: '2026-12-05',
  checkin_status: 'AWAITING_CHECKIN',
  descent_status: 'NOT_STARTED',
  verification_status: null,
  officer_id: null,
  points_earned: 0,
  consent_accepted: true,
  consent_accepted_at: '2026-12-05T00:00:00.000Z',
  personal_notes: '',
  is_demo: true,
  created_at: '2026-12-05T00:00:00.000Z',
  updated_at: '2026-12-05T00:05:00.000Z',
  sync_status: 'PENDING_SYNC',
  version: 1,
};

const SAMPLE_EXPECTED: ExpectedWasteItem[] = [
  {
    id: 'ew-1',
    expedition_id: SAMPLE_EXPEDITION.id,
    class_name: 'plastic_packaging',
    expected_quantity: 4,
  },
  {
    id: 'ew-2',
    expedition_id: 'other-expedition-id',
    class_name: 'metal_can',
    expected_quantity: 2,
  },
];

test('buildExpeditionCheckinQrPayload encodes individual expedition and omits sensitive fields', () => {
  const json = buildExpeditionCheckinQrPayload(SAMPLE_EXPEDITION, SAMPLE_EXPECTED);
  assert.equal(json.includes('phone_number'), false);
  assert.equal(json.includes('+62'), false);
  assert.equal(json.includes('otp'), false);
  assert.equal(json.includes('HK-7K2M9P'), true);

  const parsed = parseExpeditionCheckinQrPayload(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.payload.expedition_id, SAMPLE_EXPEDITION.id);
    assert.equal(parsed.payload.hiker_id, 'HK-7K2M9P');
    assert.equal(parsed.payload.expected_waste.length, 1);
    assert.equal(parsed.payload.expected_waste[0].class_name, 'plastic_packaging');
    assert.equal(parsed.payload.expected_waste[0].expected_quantity, 4);
  }
});

test('parseExpeditionCheckinQrPayload rejects malformed or unsupported QR text', () => {
  assert.deepEqual(parseExpeditionCheckinQrPayload('   '), {
    ok: false,
    errorCode: 'EMPTY',
  });
  assert.deepEqual(parseExpeditionCheckinQrPayload('not-json'), {
    ok: false,
    errorCode: 'INVALID_FORMAT',
  });
  assert.deepEqual(
    parseExpeditionCheckinQrPayload(JSON.stringify({ type: 'OTHER_TYPE' })),
    { ok: false, errorCode: 'UNSUPPORTED_TYPE' }
  );
  assert.deepEqual(
    parseExpeditionCheckinQrPayload(
      JSON.stringify({ type: 'HULUGUARD_CHECKIN_QR_V1', expedition_id: 'abc' })
    ),
    { ok: false, errorCode: 'MISSING_FIELDS' }
  );
});

test('applyOfficerCheckinVerification requires rejection note and stamps VERIFIED_CHECKIN cleanly', () => {
  const payload = buildExpeditionCheckinQrPayload(SAMPLE_EXPEDITION, SAMPLE_EXPECTED);
  const digest = computeQrPayloadDigest(payload);
  assert.match(digest, /^HG-[0-9A-F]{4}-[0-9A-F]{4}$/);

  const missingNote = applyOfficerCheckinVerification({
    expedition: SAMPLE_EXPEDITION,
    officerId: 'PTG-04',
    officerName: 'Surya Handoko',
    postName: 'Pos Cibodas',
    decision: 'REJECTED',
    verificationNote: ' ',
    qrPayloadDigest: digest,
  });
  assert.equal(missingNote.ok, false);
  if (!missingNote.ok) {
    assert.equal(missingNote.errorCode, 'REJECTION_NOTE_REQUIRED');
  }

  const stamped = applyOfficerCheckinVerification({
    expedition: SAMPLE_EXPEDITION,
    officerId: 'PTG-04',
    officerName: 'Surya Handoko',
    postName: 'Pos Cibodas',
    decision: 'VERIFIED_CHECKIN',
    verificationNote: 'Logistik sesuai pemeriksaan fisik pos.',
    qrPayloadDigest: digest,
    nowIso: '2026-12-05T01:30:00.000Z',
  });
  assert.equal(stamped.ok, true);
  if (stamped.ok) {
    assert.equal(stamped.expedition.checkin_status, 'VERIFIED_CHECKIN');
    assert.equal(stamped.expedition.officer_id, 'PTG-04');
    assert.equal(stamped.expedition.version, 2);
    assert.equal(stamped.expedition.sync_status, 'PENDING_SYNC');
    assert.equal(stamped.verification.verification_stage, 'CHECKIN');
    assert.equal(stamped.verification.post_name, 'Pos Cibodas');
    assert.equal(stamped.verification.qr_payload_digest, digest);
    assert.equal(stamped.queueItem.record_type, 'VERIFICATION_STAMP');

    const payloadAfterStamp = buildExpeditionCheckinQrPayload(stamped.expedition, SAMPLE_EXPECTED);
    assert.equal(computeQrPayloadDigest(payloadAfterStamp), digest);
  }
});
