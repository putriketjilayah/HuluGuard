import type { MountainRegistry, WasteClassId } from '../types/huluguard';

export const MOUNTAIN_REGISTRY: MountainRegistry[] = [
  {
    id: 'b8a1d7c0-1111-4000-8000-000000000001',
    mountain_name: 'Gunung Gede Pangrango',
    province: 'Jawa Barat',
    country: 'Indonesia',
    elevation_m: 2958,
    mountain_status: 'ACTIVE',
    trails: [
      {
        id: 'c8a1d7c0-1111-4000-8000-000000000101',
        mountain_id: 'b8a1d7c0-1111-4000-8000-000000000001',
        trail_name: 'Cibodas',
        trail_status: 'OPEN',
        post_name: 'Pos Pendaftaran Cibodas',
      },
      {
        id: 'c8a1d7c0-1111-4000-8000-000000000102',
        mountain_id: 'b8a1d7c0-1111-4000-8000-000000000001',
        trail_name: 'Gunung Putri',
        trail_status: 'OPEN',
        post_name: 'Pos Gunung Putri',
      },
      {
        id: 'c8a1d7c0-1111-4000-8000-000000000103',
        mountain_id: 'b8a1d7c0-1111-4000-8000-000000000001',
        trail_name: 'Selabintana',
        trail_status: 'OPEN',
        post_name: 'Pos Selabintana',
      },
    ],
  },
  {
    id: 'b8a1d7c0-2222-4000-8000-000000000002',
    mountain_name: 'Gunung Salak',
    province: 'Jawa Barat',
    country: 'Indonesia',
    elevation_m: 2211,
    mountain_status: 'ACTIVE',
    trails: [
      {
        id: 'c8a1d7c0-2222-4000-8000-000000000201',
        mountain_id: 'b8a1d7c0-2222-4000-8000-000000000002',
        trail_name: 'Cidahu',
        trail_status: 'OPEN',
        post_name: 'Pos Cidahu',
      },
      {
        id: 'c8a1d7c0-2222-4000-8000-000000000202',
        mountain_id: 'b8a1d7c0-2222-4000-8000-000000000002',
        trail_name: 'Pasir Reungit',
        trail_status: 'OPEN',
        post_name: 'Pos Pasir Reungit',
      },
    ],
  },
  {
    id: 'b8a1d7c0-3333-4000-8000-000000000003',
    mountain_name: 'Gunung Papandayan',
    province: 'Jawa Barat',
    country: 'Indonesia',
    elevation_m: 2665,
    mountain_status: 'ACTIVE',
    trails: [
      {
        id: 'c8a1d7c0-3333-4000-8000-000000000301',
        mountain_id: 'b8a1d7c0-3333-4000-8000-000000000003',
        trail_name: 'Camp David',
        trail_status: 'OPEN',
        post_name: 'Pos Utama Camp David',
      },
      {
        id: 'c8a1d7c0-3333-4000-8000-000000000302',
        mountain_id: 'b8a1d7c0-3333-4000-8000-000000000003',
        trail_name: 'Pangalengan',
        trail_status: 'OPEN',
        post_name: 'Pos Pangalengan',
      },
    ],
  },
  {
    id: 'b8a1d7c0-4444-4000-8000-000000000004',
    mountain_name: 'Gunung Merbabu',
    province: 'Jawa Tengah',
    country: 'Indonesia',
    elevation_m: 3145,
    mountain_status: 'ACTIVE',
    trails: [
      {
        id: 'c8a1d7c0-4444-4000-8000-000000000401',
        mountain_id: 'b8a1d7c0-4444-4000-8000-000000000004',
        trail_name: 'Selo',
        trail_status: 'OPEN',
        post_name: 'Pos Pendakian Selo',
      },
      {
        id: 'c8a1d7c0-4444-4000-8000-000000000402',
        mountain_id: 'b8a1d7c0-4444-4000-8000-000000000004',
        trail_name: 'Wekas',
        trail_status: 'OPEN',
        post_name: 'Pos Wekas',
      },
      {
        id: 'c8a1d7c0-4444-4000-8000-000000000403',
        mountain_id: 'b8a1d7c0-4444-4000-8000-000000000004',
        trail_name: 'Suwanting',
        trail_status: 'OPEN',
        post_name: 'Pos Suwanting',
      },
    ],
  },
  {
    id: 'b8a1d7c0-5555-4000-8000-000000000005',
    mountain_name: 'Gunung Prau',
    province: 'Jawa Tengah',
    country: 'Indonesia',
    elevation_m: 2565,
    mountain_status: 'ACTIVE',
    trails: [
      {
        id: 'c8a1d7c0-5555-4000-8000-000000000501',
        mountain_id: 'b8a1d7c0-5555-4000-8000-000000000005',
        trail_name: 'Patak Banteng',
        trail_status: 'OPEN',
        post_name: 'Basecamp Patak Banteng',
      },
      {
        id: 'c8a1d7c0-5555-4000-8000-000000000502',
        mountain_id: 'b8a1d7c0-5555-4000-8000-000000000005',
        trail_name: 'Dieng',
        trail_status: 'OPEN',
        post_name: 'Basecamp Dieng',
      },
    ],
  },
  {
    id: 'b8a1d7c0-6666-4000-8000-000000000006',
    mountain_name: 'Gunung Rinjani',
    province: 'Nusa Tenggara Barat',
    country: 'Indonesia',
    elevation_m: 3726,
    mountain_status: 'ACTIVE',
    trails: [
      {
        id: 'c8a1d7c0-6666-4000-8000-000000000601',
        mountain_id: 'b8a1d7c0-6666-4000-8000-000000000006',
        trail_name: 'Sembalun',
        trail_status: 'OPEN',
        post_name: 'Pos Rinjani Sembalun',
      },
      {
        id: 'c8a1d7c0-6666-4000-8000-000000000602',
        mountain_id: 'b8a1d7c0-6666-4000-8000-000000000006',
        trail_name: 'Senaru',
        trail_status: 'OPEN',
        post_name: 'Pos Senaru',
      },
    ],
  },
];

// Language-independent Computer Vision class keys reserved for Stage 2 & Stage 5
export const CV_CLASS_KEYS: WasteClassId[] = [
  'plastic_bottle',
  'plastic_packaging',
  'glass',
  'glass_waste',
  'metal_can',
  'other_waste',
  'plastic',
  'carton_packaging',
  'disposable_container',
];

export function getMountainById(mountainId: string): MountainRegistry | undefined {
  return MOUNTAIN_REGISTRY.find((m) => m.id === mountainId);
}

export function getMountainName(mountainId: string): string {
  return getMountainById(mountainId)?.mountain_name ?? mountainId;
}

export function getTrailInfo(mountainId: string, trailId: string) {
  const mountain = getMountainById(mountainId);
  return mountain?.trails.find((t) => t.id === trailId);
}

export function getTrailName(mountainId: string, trailId: string): string {
  return getTrailInfo(mountainId, trailId)?.trail_name ?? trailId;
}
