import test from 'node:test';
import assert from 'node:assert/strict';
import { MOUNTAIN_REGISTRY } from '../constants/mountains';
import {
  applyTrailStatusOverrideToCatalog,
  filterMountainsByProvinceAndQuery,
  getCatalogCompletenessStats,
  getCatalogProvinces,
  getTrailsForMountain,
  isTrailBlockedStatus,
  validateMountainImportPayload,
} from './mountainCatalogDomain';

test('National catalog covers all 8 Indonesian regions and exposes completeness metrics', () => {
  const stats = getCatalogCompletenessStats(MOUNTAIN_REGISTRY);
  assert.ok(stats.totalMountains >= 25);
  assert.equal(stats.islandsCovered, 8);
  assert.ok(stats.provincesCovered >= 15);
  assert.ok(stats.totalTrails >= 35);

  const provinces = getCatalogProvinces(MOUNTAIN_REGISTRY);
  assert.ok(provinces.includes('Jawa Barat'));
  assert.ok(provinces.includes('Nusa Tenggara Barat'));
  assert.ok(provinces.includes('Papua Tengah'));
});

test('Cascading search matches alternative mountain names and filters by province', () => {
  const byAltName = filterMountainsByProvinceAndQuery({
    catalog: MOUNTAIN_REGISTRY,
    province: 'ALL',
    query: 'Carstensz',
  });
  assert.ok(byAltName.some((m) => m.mountain_name.includes('Puncak Jaya')));

  const jawaBarat = filterMountainsByProvinceAndQuery({
    catalog: MOUNTAIN_REGISTRY,
    province: 'Jawa Barat',
    query: 'Gede',
  });
  assert.equal(jawaBarat.length, 1);
  assert.equal(jawaBarat[0].mountain_name, 'Gunung Gede Pangrango');

  const trails = getTrailsForMountain(jawaBarat[0].id, MOUNTAIN_REGISTRY);
  assert.ok(trails.some((t) => t.trail_name === 'Cibodas'));
});

test('Closed and temporarily closed trails block registration while UNKNOWN raises warning', () => {
  const closedTrailMountain = MOUNTAIN_REGISTRY.find((m) =>
    m.trails.some((t) => t.operational_status === 'CLOSED' || t.operational_status === 'TEMPORARILY_CLOSED')
  );
  assert.ok(closedTrailMountain);
  const blockedTrail = closedTrailMountain.trails.find(
    (t) => t.operational_status === 'CLOSED' || t.operational_status === 'TEMPORARILY_CLOSED'
  );
  const blockedCheck = isTrailBlockedStatus(closedTrailMountain, blockedTrail);
  assert.equal(blockedCheck.blocked, true);

  const unknownMountain = MOUNTAIN_REGISTRY.find((m) =>
    m.trails.some((t) => t.operational_status === 'UNKNOWN')
  );
  assert.ok(unknownMountain);
  const unknownTrail = unknownMountain.trails.find((t) => t.operational_status === 'UNKNOWN');
  const unknownCheck = isTrailBlockedStatus(unknownMountain, unknownTrail);
  assert.equal(unknownCheck.blocked, false);
  assert.equal(unknownCheck.isUnknownWarning, true);
});

test('Officer trail status override and JSON catalog import validation work cleanly', () => {
  const targetM = MOUNTAIN_REGISTRY[0];
  const targetT = targetM.trails[0];
  const updated = applyTrailStatusOverrideToCatalog(MOUNTAIN_REGISTRY, {
    mountain_id: targetM.id,
    trail_id: targetT.id,
    operational_status: 'TEMPORARILY_CLOSED',
    updated_at: '2026-11-22T00:00:00.000Z',
  });
  const updatedM = updated.find((m) => m.id === targetM.id)!;
  const updatedT = updatedM.trails.find((t) => t.id === targetT.id)!;
  assert.equal(updatedT.operational_status, 'TEMPORARILY_CLOSED');
  assert.equal(isTrailBlockedStatus(updatedM, updatedT).blocked, true);

  const invalidImport = validateMountainImportPayload({ notAnArray: true });
  assert.equal(invalidImport.ok, false);

  const validImport = validateMountainImportPayload([
    {
      id: 'b8a1d7c0-9999-4000-8000-000000009999',
      mountain_name: 'Gunung Uji Nasional',
      province: 'Jawa Tengah',
      elevation_masl: 2565,
      trails: [
        {
          id: 'c8a1d7c0-9999-4000-8000-000000009901',
          trail_name: 'Jalur Resmi Timur',
          operational_status: 'OPEN',
          data_verified: true,
        },
      ],
    },
  ]);
  assert.equal(validImport.ok, true);
  assert.equal(validImport.items.length, 1);
  assert.equal(validImport.items[0].trails[0].operational_status, 'OPEN');
});
