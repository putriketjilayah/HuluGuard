import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aggregateManagerDashboardStats,
  buildDiscrepancyHighlights,
  computeHikerTrustScore,
  getTrustScoreBand,
  mapDecisionToFinalStatus,
  normalizeCategoryId,
  recomputeComparisonRows,
  SAMPLE_PROTOTYPE_SESSIONS,
} from './prototypeDomain.ts';
import type { ExpectedWasteEntry } from '../types/prototype.ts';
import { MOUNTAIN_REGISTRY } from '../constants/mountains.ts';

import {
  buildCheckinQrPayload,
  buildDescentQrPayload,
  generateHikerUniqueId,
  generateUniqueTripCode,
  parseHikerQrOrLookupInput,
} from './prototypeQr.ts';
import {
  DEMO_PROTOTYPE_ACCOUNTS,
  resolveLocalPrototypeAuth,
  updateLocalPrototypeProfile,
} from '../storage/prototypeOfflineStore.ts';

test('normalizeCategoryId maps raw category strings strictly to the 4 mandatory categories', () => {
  assert.equal(normalizeCategoryId('plastic_bottle'), 'plastic_bottle');
  assert.equal(normalizeCategoryId('Botol Plastik Mineral'), 'plastic_bottle');
  assert.equal(normalizeCategoryId('Botol Kaca Kecap'), 'plastic_bottle');
  assert.equal(normalizeCategoryId('glass bottle syrup'), 'plastic_bottle');
  assert.equal(normalizeCategoryId('food_wrapper'), 'food_wrapper');
  assert.equal(normalizeCategoryId('Bungkus Mi Instan'), 'food_wrapper');
  assert.equal(normalizeCategoryId('metal_can'), 'metal_can');
  assert.equal(normalizeCategoryId('Kaleng Sarden'), 'metal_can');
  assert.equal(normalizeCategoryId('tisu basah / baterai'), 'other_waste');
  assert.equal(normalizeCategoryId('styrofoam kotak makan sekali pakai'), 'other_waste');
});

test('recomputeComparisonRows detects Match, Review, and Plus-One accurately when expected items change', () => {
  const expected: ExpectedWasteEntry[] = [
    {
      id: '1',
      category: 'plastic_bottle',
      item_label: 'Botol Mineral',
      quantity: 3,
      confidence: 0.94,
      visual_notes: '',
    },
    {
      id: '2',
      category: 'food_wrapper',
      item_label: 'Bungkus Mie',
      quantity: 2,
      confidence: 0.9,
      visual_notes: '',
    },
  ];

  const matchRes = recomputeComparisonRows({
    expectedList: expected,
    existingRows: [
      { category: 'plastic_bottle', expected_qty: 3, descent_detected_qty: 3, difference: 0, confidence: 0.95, condition_notes: '' },
      { category: 'food_wrapper', expected_qty: 2, descent_detected_qty: 2, difference: 0, confidence: 0.9, condition_notes: '' },
    ],
  });
  assert.equal(matchRes.suggestedStatus, 'Match');
  assert.equal(matchRes.shortfallTotal, 0);

  const reviewRes = recomputeComparisonRows({
    expectedList: expected,
    existingRows: [
      { category: 'plastic_bottle', expected_qty: 3, descent_detected_qty: 2, difference: -1, confidence: 0.92, condition_notes: '' },
      { category: 'food_wrapper', expected_qty: 2, descent_detected_qty: 2, difference: 0, confidence: 0.9, condition_notes: '' },
    ],
  });
  assert.equal(reviewRes.suggestedStatus, 'Review');
  assert.equal(reviewRes.shortfallTotal, 1);

  const plusOneRes = recomputeComparisonRows({
    expectedList: expected,
    existingRows: [
      { category: 'plastic_bottle', expected_qty: 3, descent_detected_qty: 5, difference: 2, confidence: 0.91, condition_notes: '' },
      { category: 'food_wrapper', expected_qty: 2, descent_detected_qty: 2, difference: 0, confidence: 0.9, condition_notes: '' },
    ],
  });
  assert.equal(plusOneRes.suggestedStatus, 'Plus-One');
  assert.equal(plusOneRes.extraTotal, 2);
});

test('aggregateManagerDashboardStats computes totals and waste composition percentages cleanly', () => {
  const stats = aggregateManagerDashboardStats(SAMPLE_PROTOTYPE_SESSIONS);
  assert.equal(stats.totalGroups, 3);
  assert.equal(stats.sampleGroupsCount, 3);
  assert.equal(stats.liveGroupsCount, 0);
  assert.equal(stats.matchCount, 1);
  assert.equal(stats.reviewCount, 1);
  assert.equal(stats.plusOneCount, 1);
  assert.ok(stats.totalReusableExcluded >= 4);
  assert.equal(stats.composition.length, 4);

  const pctSum = stats.composition.reduce((acc, row) => acc + row.percentage, 0);
  assert.ok(pctSum >= 99.5 && pctSum <= 100.5, `Expected ~100% composition sum, got ${pctSum}`);

  assert.equal(mapDecisionToFinalStatus('Setujui Match'), 'Match');
  assert.equal(mapDecisionToFinalStatus('Catat Kekurangan / Tindak Lanjut'), 'Review');
  assert.equal(mapDecisionToFinalStatus('Verifikasi Reward Plus-One'), 'Plus-One');
});

test('buildCheckinQrPayload & buildDescentQrPayload encode individual hiker ID, unique trip code, and round-trip parse cleanly', () => {
  const hikerId = generateHikerUniqueId();
  assert.match(hikerId, /^HGR-[A-Z0-9]{6}$/);

  const naikCode = generateUniqueTripCode('HG-NAIK', 'session-1');
  const turunCode = generateUniqueTripCode('HG-TURUN', 'session-1');
  assert.match(naikCode, /^HG-NAIK-[2-9A-HJ-NP-Z]{4}$/);
  assert.match(turunCode, /^HG-TURUN-[2-9A-HJ-NP-Z]{4}$/);

  const checkinQr = buildCheckinQrPayload({
    sessionId: 'live-test-01',
    hikerId,
    hikerName: 'Raka Pratama',
    mountainName: 'Gunung Gede Pangrango',
    trailName: 'Cibodas',
    checkinCode: naikCode,
    expectedWasteList: [
      {
        id: 'i1',
        category: 'plastic_bottle',
        item_label: 'Botol Air Mineral',
        quantity: 2,
        confidence: 0.95,
        visual_notes: '',
      },
    ],
  });
  assert.match(checkinQr.digest, /^HG-[A-F0-9]{4}-[A-F0-9]{4}$/);
  assert.equal(checkinQr.uniqueCode, naikCode);

  const parsedCheckin = parseHikerQrOrLookupInput(checkinQr.payloadJson);
  assert.equal(parsedCheckin.ok, true);
  if (parsedCheckin.ok && parsedCheckin.kind === 'CHECKIN') {
    assert.equal(parsedCheckin.payload.hiker_id, hikerId);
    assert.equal(parsedCheckin.payload.total_expected, 2);
    assert.equal(parsedCheckin.payload.checkin_code, naikCode);
  } else {
    assert.fail('Expected parsed Check-in QR payload');
  }

  const descentQr = buildDescentQrPayload({
    sessionId: 'live-test-01',
    hikerId,
    hikerName: 'Raka Pratama',
    mountainName: 'Gunung Gede Pangrango',
    trailName: 'Cibodas',
    descentCode: turunCode,
    recommendedStatus: 'Match',
    comparisonRows: [
      {
        category: 'plastic_bottle',
        expected_qty: 2,
        descent_detected_qty: 2,
        difference: 0,
        confidence: 0.96,
        condition_notes: 'Gepeng lengkap',
      },
    ],
    extraCount: 0,
  });
  assert.equal(descentQr.uniqueCode, turunCode);

  const parsedDescent = parseHikerQrOrLookupInput(descentQr.payloadJson);
  assert.equal(parsedDescent.ok, true);
  if (parsedDescent.ok && parsedDescent.kind === 'DESCENT') {
    assert.equal(parsedDescent.payload.recommended_status, 'Match');
    assert.equal(parsedDescent.payload.hiker_id, hikerId);
    assert.equal(parsedDescent.payload.descent_code, turunCode);
  } else {
    assert.fail('Expected parsed Descent QR payload');
  }

  const lookup = parseHikerQrOrLookupInput(hikerId);
  assert.equal(lookup.ok, true);
  if (lookup.ok && lookup.kind === 'LOOKUP_ID') {
    assert.equal(lookup.identifier, hikerId);
  }

  const naikLookup = parseHikerQrOrLookupInput(naikCode);
  assert.equal(naikLookup.ok, true);
  if (naikLookup.ok && naikLookup.kind === 'LOOKUP_ID') {
    assert.equal(naikLookup.identifier, naikCode);
  }
});

test('buildDiscrepancyHighlights summarizes Match, shortfall Review, and Plus-One cleanly', () => {
  const matchInfo = buildDiscrepancyHighlights({
    recommendedStatus: 'Match',
    comparisonRows: [
      { category: 'plastic_bottle', expected_qty: 2, descent_detected_qty: 2, difference: 0, confidence: 0.95, condition_notes: '' },
    ],
  });
  assert.equal(matchInfo.hasShortfall, false);
  assert.ok(matchInfo.headline.includes('Match'));

  const reviewInfo = buildDiscrepancyHighlights({
    recommendedStatus: 'Review',
    comparisonRows: [
      { category: 'plastic_bottle', expected_qty: 3, descent_detected_qty: 1, difference: -2, confidence: 0.9, condition_notes: '' },
    ],
  });
  assert.equal(reviewInfo.hasShortfall, true);
  assert.ok(reviewInfo.headline.includes('Selisih:'));
  assert.ok(reviewInfo.chips.some((chip) => chip.includes('-2') && chip.includes('Botol')));

  const plusOneInfo = buildDiscrepancyHighlights({
    recommendedStatus: 'Plus-One',
    comparisonRows: [
      { category: 'food_wrapper', expected_qty: 2, descent_detected_qty: 4, difference: 2, confidence: 0.9, condition_notes: '' },
    ],
  });
  assert.equal(plusOneInfo.hasShortfall, false);
  assert.ok(plusOneInfo.headline.includes('+2'));
});

test('MOUNTAIN_REGISTRY includes newly added Indonesian mountains', () => {
  assert.ok(MOUNTAIN_REGISTRY.length >= 50);
  const names = new Set(MOUNTAIN_REGISTRY.map((m) => m.mountain_name));
  for (const required of ['Gunung Andong', 'Gunung Ungaran', 'Gunung Bromo', 'Gunung Penanggungan']) {
    assert.ok(names.has(required), `Missing mountain: ${required}`);
  }
});

test('resolveLocalPrototypeAuth auto-registers unknown login, supports signup with name, and handles demo roles', async () => {
  // 1. Short password & unregistered email auto-registers cleanly for PENDAKI
  const autoHiker = await resolveLocalPrototypeAuth({
    role: 'PENDAKI',
    email: 'baru.naik@gmail.com',
    password: '123',
    isDemo: false,
  });
  assert.equal(autoHiker.role, 'PENDAKI');
  assert.equal(autoHiker.email, 'baru.naik@gmail.com');
  assert.ok(autoHiker.hiker_id?.startsWith('HGR-'));

  // 2. Explicit Signup saves full name & role for PETUGAS cleanly
  const signupOfficer = await resolveLocalPrototypeAuth({
    role: 'PETUGAS',
    name: 'Dewi Anggraini',
    email: 'dewi.ranger',
    password: 'ok',
    isSignup: true,
  });
  assert.equal(signupOfficer.role, 'PETUGAS');
  assert.equal(signupOfficer.display_name, 'Dewi Anggraini');
  assert.equal(signupOfficer.email, 'dewi.ranger@huluguard.id');

  // 3. Demo login returns seeded Demo account cleanly
  const demoHiker = await resolveLocalPrototypeAuth({
    role: 'PENDAKI',
    isDemo: true,
  });
  assert.equal(demoHiker.email, DEMO_PROTOTYPE_ACCOUNTS.PENDAKI.email);
  assert.equal(demoHiker.display_name, DEMO_PROTOTYPE_ACCOUNTS.PENDAKI.name);

  // 4. Profile update persists bio & emergency contact cleanly
  const updated = await updateLocalPrototypeProfile(demoHiker, {
    bio: 'Pendaki tektok siap bawa turun semua sampah',
    emergency_contact: 'Ibu Sari · 081299988877',
  });
  assert.equal(updated.bio, 'Pendaki tektok siap bawa turun semua sampah');
  assert.equal(updated.emergency_contact, 'Ibu Sari · 081299988877');
});

test('computeHikerTrustScore and getTrustScoreBand compute Gojek-style 0.0-5.0 ratings and bands accurately', () => {
  const newSummary = computeHikerTrustScore([], false);
  assert.equal(newSummary.score, 5.0);
  assert.equal(newSummary.isNewHiker, true);
  assert.equal(newSummary.band, 'trusted');

  const demoSummary = computeHikerTrustScore([], true);
  assert.equal(demoSummary.score, 4.9);
  assert.equal(demoSummary.verifiedHikesCount, 12);
  assert.equal(demoSummary.plusOneCount, 3);
  assert.equal(demoSummary.isNewHiker, false);

  const baseSession = SAMPLE_PROTOTYPE_SESSIONS[0];
  const liveViolations = Array.from({ length: 4 }).map((_, i) => ({
    ...baseSession,
    id: `viol-${i}`,
    is_sample: false,
    expedition_stage: 'CLEARED' as const,
    final_status: 'Review' as const,
  }));
  // Starts at 5.0, 4 violations * -0.5 = 3.0 -> attention band
  const attentionSummary = computeHikerTrustScore(liveViolations, false);
  assert.equal(attentionSummary.score, 3.0);
  assert.equal(attentionSummary.reviewViolationCount, 4);
  assert.equal(attentionSummary.band, 'attention');

  // Adding 1 more violation drops to 2.5 -> priority band
  const prioritySummary = computeHikerTrustScore(
    [
      ...liveViolations,
      {
        ...baseSession,
        id: 'viol-4',
        is_sample: false,
        expedition_stage: 'CLEARED' as const,
        final_status: 'Review' as const,
      },
    ],
    false
  );
  assert.equal(prioritySummary.score, 2.5);
  assert.equal(prioritySummary.band, 'priority');

  // Verify getTrustScoreBand labels
  assert.equal(getTrustScoreBand(4.8, false).band, 'trusted');
  assert.equal(getTrustScoreBand(3.6, false).band, 'attention');
  assert.equal(getTrustScoreBand(2.2, false).band, 'priority');
});

test('SAMPLE_PROTOTYPE_SESSIONS include cross-trail entry_post and exit_post continuity fields', () => {
  const gede = SAMPLE_PROTOTYPE_SESSIONS.find((s) => s.id === 'sample-session-gede-01');
  assert.ok(gede);
  assert.equal(gede.entry_post, 'Pos Cibodas');
  assert.equal(gede.exit_post, 'Pos Gunung Putri');

  const rinjani = SAMPLE_PROTOTYPE_SESSIONS.find((s) => s.id === 'sample-session-rinjani-03');
  assert.ok(rinjani);
  assert.equal(rinjani.entry_post, 'Pos Sembalun');
  assert.equal(rinjani.exit_post, 'Pos Torean');
});

