import type {
  MountainRegistry,
  TrailOperationalStatus,
  TrailRegistry,
} from '../types/huluguard';
import { MOUNTAIN_REGISTRY } from '../constants/mountains';

export interface CatalogCompletenessStats {
  totalMountains: number;
  totalTrails: number;
  verifiedMountains: number;
  verifiedTrails: number;
  openTrails: number;
  closedTrails: number;
  unknownTrails: number;
  islandsCovered: number;
  provincesCovered: number;
}

export function getCatalogProvinces(
  catalog: MountainRegistry[] = MOUNTAIN_REGISTRY
): string[] {
  return Array.from(new Set(catalog.map((m) => m.province))).sort((a, b) =>
    a.localeCompare(b, 'id-ID')
  );
}

export function filterMountainsByProvinceAndQuery(params: {
  catalog?: MountainRegistry[];
  province?: string;
  query?: string;
}): MountainRegistry[] {
  const catalog = params.catalog ?? MOUNTAIN_REGISTRY;
  const prov = params.province?.trim();
  const q = params.query?.trim().toLowerCase() ?? '';

  return catalog.filter((m) => {
    if (prov && prov !== 'ALL' && m.province !== prov) {
      return false;
    }
    if (!q) return true;
    const altMatch = m.alternative_names.some((alt) =>
      alt.toLowerCase().includes(q)
    );
    return (
      m.mountain_name.toLowerCase().includes(q) ||
      m.province.toLowerCase().includes(q) ||
      m.regency.toLowerCase().includes(q) ||
      m.island.toLowerCase().includes(q) ||
      altMatch
    );
  });
}

export function getTrailsForMountain(
  mountainId: string,
  catalog: MountainRegistry[] = MOUNTAIN_REGISTRY
): TrailRegistry[] {
  const mountain = catalog.find((m) => m.id === mountainId);
  return mountain ? mountain.trails : [];
}

export function isTrailBlockedStatus(
  mountain: MountainRegistry | undefined,
  trail: TrailRegistry | undefined
): {
  blocked: boolean;
  reasonCode:
    | 'NONE'
    | 'MOUNTAIN_CLOSED'
    | 'TRAIL_CLOSED'
    | 'TRAIL_TEMPORARILY_CLOSED';
  isUnknownWarning: boolean;
} {
  if (!mountain || !trail) {
    return { blocked: true, reasonCode: 'TRAIL_CLOSED', isUnknownWarning: false };
  }
  if (mountain.mountain_status === 'CLOSED') {
    return {
      blocked: true,
      reasonCode: 'MOUNTAIN_CLOSED',
      isUnknownWarning: false,
    };
  }
  if (trail.operational_status === 'CLOSED') {
    return {
      blocked: true,
      reasonCode: 'TRAIL_CLOSED',
      isUnknownWarning: false,
    };
  }
  if (trail.operational_status === 'TEMPORARILY_CLOSED') {
    return {
      blocked: true,
      reasonCode: 'TRAIL_TEMPORARILY_CLOSED',
      isUnknownWarning: false,
    };
  }
  return {
    blocked: false,
    reasonCode: 'NONE',
    isUnknownWarning:
      trail.operational_status === 'UNKNOWN' ||
      mountain.mountain_status === 'UNKNOWN' ||
      !trail.data_verified,
  };
}

export function getCatalogCompletenessStats(
  catalog: MountainRegistry[] = MOUNTAIN_REGISTRY
): CatalogCompletenessStats {
  const islands = new Set<string>();
  const provinces = new Set<string>();
  let totalTrails = 0;
  let verifiedMountains = 0;
  let verifiedTrails = 0;
  let openTrails = 0;
  let closedTrails = 0;
  let unknownTrails = 0;

  for (const m of catalog) {
    islands.add(m.island);
    provinces.add(m.province);
    if (m.data_verified) verifiedMountains += 1;
    for (const t of m.trails) {
      totalTrails += 1;
      if (t.data_verified) verifiedTrails += 1;
      if (t.operational_status === 'OPEN') openTrails += 1;
      else if (
        t.operational_status === 'CLOSED' ||
        t.operational_status === 'TEMPORARILY_CLOSED'
      ) {
        closedTrails += 1;
      } else {
        unknownTrails += 1;
      }
    }
  }

  return {
    totalMountains: catalog.length,
    totalTrails,
    verifiedMountains,
    verifiedTrails,
    openTrails,
    closedTrails,
    unknownTrails,
    islandsCovered: islands.size,
    provincesCovered: provinces.size,
  };
}

export function applyTrailStatusOverrideToCatalog(
  catalog: MountainRegistry[],
  params: {
    mountain_id: string;
    trail_id: string;
    operational_status: TrailOperationalStatus;
    updated_at: string;
  }
): MountainRegistry[] {
  return catalog.map((m) => {
    if (m.id !== params.mountain_id) return m;
    const nextTrails = m.trails.map((t) => {
      if (t.id !== params.trail_id) return t;
      return {
        ...t,
        operational_status: params.operational_status,
        trail_status: params.operational_status === 'OPEN' ? ('OPEN' as const) : ('CLOSED' as const),
        status_updated_at: params.updated_at,
        last_verified_at: params.updated_at,
        data_verified: true,
      };
    });
    return {
      ...m,
      trails: nextTrails,
    };
  });
}

export function mergeMountainCatalogEntries(
  baseCatalog: MountainRegistry[],
  incomingEntries: MountainRegistry[]
): MountainRegistry[] {
  const byId = new Map<string, MountainRegistry>();
  for (const m of baseCatalog) {
    byId.set(m.id, { ...m, trails: m.trails.map((t) => ({ ...t })) });
  }
  for (const inc of incomingEntries) {
    if (!inc || typeof inc.id !== 'string' || typeof inc.mountain_name !== 'string') {
      continue;
    }
    const existing = byId.get(inc.id);
    if (!existing) {
      byId.set(inc.id, {
        ...inc,
        elevation_m: inc.elevation_masl ?? inc.elevation_m,
        elevation_masl: inc.elevation_masl ?? inc.elevation_m,
        trails: Array.isArray(inc.trails) ? inc.trails : [],
      });
      continue;
    }
    const trailMap = new Map(existing.trails.map((t) => [t.id, t]));
    for (const tr of inc.trails ?? []) {
      trailMap.set(tr.id, {
        ...tr,
        mountain_id: inc.id,
        trail_status: tr.operational_status === 'OPEN' ? 'OPEN' : 'CLOSED',
      });
    }
    byId.set(inc.id, {
      ...existing,
      ...inc,
      elevation_m: inc.elevation_masl ?? inc.elevation_m ?? existing.elevation_masl,
      elevation_masl: inc.elevation_masl ?? inc.elevation_m ?? existing.elevation_masl,
      trails: Array.from(trailMap.values()),
    });
  }
  return Array.from(byId.values());
}

export function validateMountainImportPayload(raw: unknown): {
  ok: boolean;
  items: MountainRegistry[];
  errors: string[];
} {
  if (!Array.isArray(raw)) {
    return {
      ok: false,
      items: [],
      errors: ['Format JSON impor harus berupa array daftar gunung.'],
    };
  }
  const items: MountainRegistry[] = [];
  const errors: string[] = [];
  const allowedStatus = new Set<TrailOperationalStatus>([
    'OPEN',
    'CLOSED',
    'TEMPORARILY_CLOSED',
    'UNKNOWN',
  ]);

  raw.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`Baris #${idx + 1}: objek tidak valid.`);
      return;
    }
    const obj = entry as Record<string, unknown>;
    if (
      typeof obj.id !== 'string' ||
      typeof obj.mountain_name !== 'string' ||
      typeof obj.province !== 'string' ||
      !Array.isArray(obj.trails)
    ) {
      errors.push(`Baris #${idx + 1}: field wajib id, mountain_name, province, trails.`);
      return;
    }

    const trails: TrailRegistry[] = [];
    for (const tr of obj.trails) {
      if (!tr || typeof tr !== 'object') continue;
      const t = tr as Record<string, unknown>;
      if (typeof t.id !== 'string' || typeof t.trail_name !== 'string') continue;
      const opStatus: TrailOperationalStatus =
        typeof t.operational_status === 'string' &&
        allowedStatus.has(t.operational_status as TrailOperationalStatus)
          ? (t.operational_status as TrailOperationalStatus)
          : 'UNKNOWN';
      trails.push({
        id: t.id,
        mountain_id: obj.id,
        trail_name: t.trail_name,
        basecamp_name: typeof t.basecamp_name === 'string' ? t.basecamp_name : t.trail_name,
        starting_location:
          typeof t.starting_location === 'string' ? t.starting_location : obj.province,
        post_name: typeof t.post_name === 'string' ? t.post_name : t.trail_name,
        latitude: typeof t.latitude === 'number' && Number.isFinite(t.latitude) ? t.latitude : null,
        longitude: typeof t.longitude === 'number' && Number.isFinite(t.longitude) ? t.longitude : null,
        managing_authority:
          typeof t.managing_authority === 'string'
            ? t.managing_authority
            : typeof obj.managing_authority === 'string'
            ? obj.managing_authority
            : 'Belum Terverifikasi',
        operational_status: opStatus,
        trail_status: opStatus === 'OPEN' ? 'OPEN' : 'CLOSED',
        status_updated_at:
          typeof t.status_updated_at === 'string'
            ? t.status_updated_at
            : new Date().toISOString(),
        source_url:
          typeof t.source_url === 'string'
            ? t.source_url
            : typeof obj.source_url === 'string'
            ? obj.source_url
            : '',
        last_verified_at:
          typeof t.last_verified_at === 'string'
            ? t.last_verified_at
            : new Date().toISOString(),
        data_verified: Boolean(t.data_verified),
      });
    }

    const elev =
      typeof obj.elevation_masl === 'number'
        ? obj.elevation_masl
        : typeof obj.elevation_m === 'number'
        ? obj.elevation_m
        : 0;
    items.push({
      id: obj.id,
      mountain_name: obj.mountain_name,
      alternative_names: Array.isArray(obj.alternative_names)
        ? obj.alternative_names.filter((x): x is string => typeof x === 'string')
        : [],
      island:
        typeof obj.island === 'string'
          ? (obj.island as MountainRegistry['island'])
          : 'Jawa',
      province: obj.province,
      regency: typeof obj.regency === 'string' ? obj.regency : obj.province,
      country: 'Indonesia',
      elevation_masl: elev,
      elevation_m: elev,
      managing_authority:
        typeof obj.managing_authority === 'string'
          ? obj.managing_authority
          : 'Belum Terverifikasi',
      mountain_status:
        obj.mountain_status === 'CLOSED' ||
        obj.mountain_status === 'MAINTENANCE' ||
        obj.mountain_status === 'UNKNOWN'
          ? obj.mountain_status
          : 'ACTIVE',
      source_url: typeof obj.source_url === 'string' ? obj.source_url : '',
      last_verified_at:
        typeof obj.last_verified_at === 'string'
          ? obj.last_verified_at
          : new Date().toISOString(),
      data_verified: Boolean(obj.data_verified),
      trails,
    });
  });

  return {
    ok: errors.length === 0 && items.length > 0,
    items,
    errors,
  };
}
