import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOfficerHotspotReview,
  computeContributorBadges,
  computeMountainLeaderboard,
  computeMountainReports,
  formatMountainReportsCsv,
  formatMountainReportsJson,
  parseGeminiHotspotJson,
} from './hotspotDomain';
import {
  markSyncFailurePreservingLocal,
  reconcileSyncServerResponse,
} from '../services/syncService';
import type { ExpeditionRecord, HotspotReport, SyncQueueItem } from '../types/huluguard';

function makeHotspot(overrides: Partial<HotspotReport> = {}): HotspotReport {
  return {
    id: 'hs-1',
    reporter_hiker_uuid: 'u-1',
    reporter_hiker_id: 'HK-7K2M9P',
    reporter_name: 'Raka Pratama',
    mountain_id: 'b8a1d7c0-1111-4000-8000-000000000001',
    trail_id: 'c8a1d7c0-1111-4000-8000-000000000101',
    area_label: 'Kandang Badak',
    watershed_name: 'Hulu Sungai Ciliwung',
    latitude: -6.742,
    longitude: 106.989,
    gps_accuracy_m: 14,
    gps_source: 'gps',
    photo_data_url: 'data:image/jpeg;base64,test',
    gemini_consent_granted: true,
    ai_analysis: {
      kelas_sampah: ['plastik'],
      estimasi_volumeLiter: 12,
      tingkat_keparahan: 'sedang',
      confidence: 0.86,
      catatan: 'Tumpukan plastik di tepi jalur',
      sumber: 'gemini',
      perlu_verifikasi_online: false,
    },
    kelas_sampah: ['plastik'],
    estimasi_volume_liter: 12,
    tingkat_keparahan: 'sedang',
    status: 'dilaporkan',
    officer_corrected: false,
    officer_id: null,
    officer_name: null,
    officer_note: '',
    verified_at: null,
    cleaned_at: null,
    points_awarded: 5,
    captured_at: '2026-11-20T05:00:00.000Z',
    updated_at: '2026-11-20T05:00:00.000Z',
    sync_status: 'PENDING_SYNC',
    version: 1,
    ...overrides,
  };
}

test('parseGeminiHotspotJson validates schema and handles confidence 0 cleanly', () => {
  const valid = parseGeminiHotspotJson({
    kelas_sampah: ['plastik', 'organik', 'unknown_class'],
    estimasi_volumeLiter: 15,
    tingkat_keparahan: 'sedang',
    confidence: 0.86,
    catatan: 'Tumpukan kecil di tepi jalur',
  });
  assert.ok(valid);
  assert.deepEqual(valid.kelas_sampah, ['plastik', 'organik']);
  assert.equal(valid.tingkat_keparahan, 'sedang');

  const blurry = parseGeminiHotspotJson({
    kelas_sampah: ['plastik'],
    estimasi_volumeLiter: 5,
    tingkat_keparahan: 'ringan',
    confidence: 0,
    catatan: 'Foto terlalu buram, tidak ada sampah jelas',
  });
  assert.ok(blurry);
  assert.equal(blurry.confidence, 0);
  assert.deepEqual(blurry.kelas_sampah, []);
  assert.equal(blurry.estimasi_volumeLiter, 0);

  const malformed = parseGeminiHotspotJson({
    kelas_sampah: 'plastik',
    estimasi_volumeLiter: 'banyak',
  });
  assert.equal(malformed, null);
});

test('applyOfficerHotspotReview lets officer override AI output and awards cleaned points', () => {
  const initial = makeHotspot({
    ai_analysis: {
      kelas_sampah: ['plastik'],
      estimasi_volumeLiter: 12,
      tingkat_keparahan: 'sedang',
      confidence: 0.65,
      catatan: 'Offline estimate',
      sumber: 'offline',
      perlu_verifikasi_online: true,
    },
  });

  const reviewed = applyOfficerHotspotReview({
    hotspot: initial,
    officerId: 'PTG-04',
    officerName: 'Surya Handoko',
    nextClasses: ['plastik', 'kaca/logam'],
    nextVolumeLiter: 32,
    nextSeverity: 'parah',
    nextStatus: 'bersih',
    officerNote: 'Sudah dibersihkan tim pos Cibodas.',
    nowIso: '2026-11-21T07:00:00.000Z',
  });

  assert.equal(reviewed.status, 'bersih');
  assert.equal(reviewed.tingkat_keparahan, 'parah');
  assert.equal(reviewed.estimasi_volume_liter, 32);
  assert.equal(reviewed.officer_corrected, true);
  assert.equal(reviewed.points_awarded, 40);
  assert.equal(reviewed.ai_analysis?.perlu_verifikasi_online, false);
});

test('computeContributorBadges, computeMountainLeaderboard, and computeMountainReports aggregate per mountain', () => {
  const hotspots: HotspotReport[] = [
    makeHotspot({ id: 'h1', status: 'bersih', points_awarded: 30 }),
    makeHotspot({ id: 'h2', status: 'terverifikasi', points_awarded: 20 }),
  ];
  const expeditions: ExpeditionRecord[] = [
    {
      id: 'exp-1',
      hiker_uuid: 'u-1',
      hiker_id: 'HK-7K2M9P',
      hiker_name: 'Raka Pratama',
      mountain_id: 'b8a1d7c0-1111-4000-8000-000000000001',
      trail_id: 'c8a1d7c0-1111-4000-8000-000000000101',
      expedition_date: '2026-11-20',
      checkin_status: 'VERIFIED_CHECKIN',
      descent_status: 'VERIFIED_DESCENT',
      verification_status: 'PLUS_ONE',
      officer_id: 'PTG-04',
      points_earned: 15,
      consent_accepted: true,
      consent_accepted_at: '2026-11-20T00:00:00.000Z',
      personal_notes: '',
      is_demo: true,
      created_at: '2026-11-20T00:00:00.000Z',
      updated_at: '2026-11-20T06:00:00.000Z',
      sync_status: 'SYNCED',
      version: 2,
    },
  ];

  const badges = computeContributorBadges({
    hikerUuid: 'u-1',
    hotspots,
    expeditions,
  });
  assert.equal(badges.every((b) => b.earned), true);

  const board = computeMountainLeaderboard({
    mountainId: 'b8a1d7c0-1111-4000-8000-000000000001',
    expeditions,
    hotspots,
  });
  assert.equal(board.length, 1);
  assert.equal(board[0].points, 65);
  assert.equal(board[0].cleaned_spots, 1);

  const reports = computeMountainReports({ expeditions, hotspots });
  const gede = reports.find((r) => r.mountain_id === 'b8a1d7c0-1111-4000-8000-000000000001');
  assert.ok(gede);
  assert.equal(gede.hotspot_total, 2);
  assert.equal(gede.hotspot_cleaned, 1);
  assert.equal(gede.verified_descents, 1);

  const csv = formatMountainReportsCsv(reports);
  assert.ok(csv.includes('mountain_id,mountain_name,province'));
  assert.ok(csv.includes('Gunung Gede Pangrango'));

  const jsonParsed = JSON.parse(formatMountainReportsJson(reports, '2026-11-22T00:00:00.000Z'));
  assert.equal(jsonParsed.service, 'HuluGuard');
  assert.equal(jsonParsed.mountains.length, reports.length);
});

test('hybrid sync preserves local records on SYNC_FAILED and preserves CONFLICT_REVIEW', () => {
  const hs = makeHotspot({ id: 'hs-offline', sync_status: 'PENDING_SYNC' });
  const queue: SyncQueueItem[] = [
    {
      id: 'q-1',
      idempotency_key: 'idem-hs-offline-v1',
      record_id: hs.id,
      record_type: 'HOTSPOT_REPORT',
      action_summary: 'Hotspot test',
      base_version: 1,
      created_at: '2026-11-22T00:00:00.000Z',
      status: 'PENDING',
    },
  ];

  const failed = markSyncFailurePreservingLocal({
    expeditions: [],
    profiles: [],
    hotspots: [hs],
    queue,
    reason: 'Network offline',
    nowIso: '2026-11-22T01:00:00.000Z',
  });

  assert.equal(failed.ok, false);
  assert.equal(failed.hotspots.length, 1);
  assert.equal(failed.hotspots[0].sync_status, 'SYNC_FAILED');
  assert.equal(failed.queue[0].status, 'FAILED');

  const reconciled = reconcileSyncServerResponse({
    expeditions: [],
    profiles: [],
    hotspots: failed.hotspots,
    queue: failed.queue,
    serverPayload: {
      ok: true,
      synced_at: '2026-11-22T02:00:00.000Z',
      expeditionResults: [],
      profileResults: [],
      hotspotResults: [
        {
          id: 'hs-offline',
          sync_status: 'CONFLICT_REVIEW',
          message: 'Officer override preserved',
        },
      ],
      queueResults: [
        {
          id: 'q-1',
          idempotency_key: 'idem-hs-offline-v1',
          status: 'CONFLICT_REVIEW',
          deduplicated: false,
        },
      ],
    },
  });

  assert.equal(reconciled.ok, true);
  assert.equal(reconciled.hotspots[0].sync_status, 'CONFLICT_REVIEW');
  assert.equal(reconciled.queue[0].status, 'CONFLICT_REVIEW');
});

