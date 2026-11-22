import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHikerCrossMountainStats,
  detectSyncConflict,
  formatSignedPoints,
  generateUniversalHikerId,
  generateUuid,
  maskPhoneNumber,
  normalizePhoneE164,
} from './hikerDomain';
import type { ExpeditionRecord } from '../types/huluguard';

test('UUID and Universal Hiker ID stay distinct and properly formatted', () => {
  const uuid = generateUuid();
  assert.match(
    uuid,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  );

  const hikerId = generateUniversalHikerId(['HK-222222']);
  assert.match(hikerId, /^HK-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
  assert.notEqual(hikerId, 'HK-222222');
});

test('Phone normalization outputs E.164 and masks full number cleanly', () => {
  assert.equal(normalizePhoneE164('0812-3456-7890'), '+6281234567890');
  assert.equal(normalizePhoneE164('+62 812 3456 7890'), '+6281234567890');
  assert.equal(normalizePhoneE164('123'), null);
  assert.equal(maskPhoneNumber('+6281234567890'), '+628 •••• 890');
});

test('formatSignedPoints formats positive, zero, and negative points cleanly', () => {
  assert.equal(formatSignedPoints(10), '+10');
  assert.equal(formatSignedPoints(15), '+15');
  assert.equal(formatSignedPoints(0), '0');
  assert.equal(formatSignedPoints(-5), '-5');
  assert.equal(formatSignedPoints(-50), '-50');
});

test('Officer verification decisions are never silently overwritten during sync', () => {
  const conflict = detectSyncConflict(
    {
      version: 2,
      updated_at: '2026-11-21T02:00:00.000Z',
      verification_status: 'MATCH',
      officer_id: 'PTG-04',
    },
    {
      version: 3,
      updated_at: '2026-11-21T03:00:00.000Z',
      verification_status: 'REVIEW',
      officer_id: 'PTG-09',
    }
  );

  assert.equal(conflict.hasConflict, true);
  assert.equal(conflict.nextSyncStatus, 'CONFLICT_REVIEW');
  assert.equal(conflict.preserveOfficerDecision, true);
});

test('Multi-mountain expeditions aggregate per individual hiker UUID only including negative points', () => {
  const hikerUuid = 'aaaa1111-1111-4111-8111-111111111111';
  const otherUuid = 'bbbb2222-2222-4222-8222-222222222222';
  const base: Omit<
    ExpeditionRecord,
    'id' | 'hiker_uuid' | 'mountain_id' | 'points_earned' | 'sync_status'
  > = {
    hiker_id: 'HK-7K2M9P',
    hiker_name: 'Raka',
    trail_id: 't1',
    expedition_date: '2026-11-21',
    checkin_status: 'VERIFIED_CHECKIN',
    descent_status: 'VERIFIED_DESCENT',
    verification_status: 'MATCH',
    officer_id: 'PTG-01',
    consent_accepted: true,
    consent_accepted_at: '2026-11-21T00:00:00Z',
    personal_notes: '',
    is_demo: true,
    created_at: '2026-11-21T00:00:00Z',
    updated_at: '2026-11-21T00:00:00Z',
    version: 1,
  };

  const records: ExpeditionRecord[] = [
    { ...base, id: '1', hiker_uuid: hikerUuid, mountain_id: 'MT-1', points_earned: 10, sync_status: 'SYNCED' },
    { ...base, id: '2', hiker_uuid: hikerUuid, mountain_id: 'MT-2', points_earned: -5, sync_status: 'PENDING_SYNC' },
    { ...base, id: '3', hiker_uuid: otherUuid, mountain_id: 'MT-3', points_earned: 50, sync_status: 'SYNCED' },
  ];

  const stats = computeHikerCrossMountainStats(hikerUuid, records);
  assert.equal(stats.totalExpeditions, 2);
  assert.equal(stats.uniqueMountainsCount, 2);
  assert.equal(stats.totalPoints, 5);
  assert.equal(stats.pendingSyncCount, 1);
});
