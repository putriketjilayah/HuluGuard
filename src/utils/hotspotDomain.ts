import { MOUNTAIN_REGISTRY } from '../constants/mountains';
import type {
  ContributorBadge,
  ExpeditionRecord,
  HotspotAiAnalysis,
  HotspotClassId,
  HotspotReport,
  HotspotSeverity,
  HotspotStatus,
  LeaderboardEntry,
  MountainWasteReport,
} from '../types/huluguard';

export const HOTSPOT_CLASSES: HotspotClassId[] = [
  'plastik',
  'kertas/kardus',
  'kaca/logam',
  'organik',
  'kain',
  'elektronik',
  'baterai',
  'tisu/popok',
  'lainnya',
];

export const HOTSPOT_SEVERITIES: HotspotSeverity[] = ['ringan', 'sedang', 'parah'];
export const HOTSPOT_STATUSES: HotspotStatus[] = ['dilaporkan', 'terverifikasi', 'bersih'];

export interface MountainGeoAnchor {
  mountain_id: string;
  lat: number;
  lng: number;
  watershed_name: string;
  default_area_label: string;
}

export const MOUNTAIN_GEO_ANCHORS: Record<string, MountainGeoAnchor> = {
  'b8a1d7c0-1111-4000-8000-000000000001': {
    mountain_id: 'b8a1d7c0-1111-4000-8000-000000000001',
    lat: -6.7426,
    lng: 106.9896,
    watershed_name: 'Hulu Sungai Ciliwung',
    default_area_label: 'Jalur Cibodas · Kandang Badak / Hulu Ciliwung',
  },
  'b8a1d7c0-2222-4000-8000-000000000002': {
    mountain_id: 'b8a1d7c0-2222-4000-8000-000000000002',
    lat: -6.7165,
    lng: 106.7332,
    watershed_name: 'Hulu Sungai Cisadane',
    default_area_label: 'Jalur Cidahu · Kawah Ratu / Hulu Cisadane',
  },
  'b8a1d7c0-3333-4000-8000-000000000003': {
    mountain_id: 'b8a1d7c0-3333-4000-8000-000000000003',
    lat: -7.3198,
    lng: 107.7311,
    watershed_name: 'Hulu Sungai Cimanuk',
    default_area_label: 'Pondok Saladah · Hulu Cimanuk',
  },
  'b8a1d7c0-4444-4000-8000-000000000004': {
    mountain_id: 'b8a1d7c0-4444-4000-8000-000000000004',
    lat: -7.4549,
    lng: 110.4401,
    watershed_name: 'Hulu Sungai Progo',
    default_area_label: 'Pos 3 Selo · Sabana 1 / Hulu Progo',
  },
  'b8a1d7c0-5555-4000-8000-000000000005': {
    mountain_id: 'b8a1d7c0-5555-4000-8000-000000000005',
    lat: -7.1904,
    lng: 109.9218,
    watershed_name: 'Hulu Sungai Serayu',
    default_area_label: 'Sunrise Camp · Hulu Serayu',
  },
  'b8a1d7c0-6666-4000-8000-000000000006': {
    mountain_id: 'b8a1d7c0-6666-4000-8000-000000000006',
    lat: -8.4112,
    lng: 116.4573,
    watershed_name: 'Hulu Sungai Kokok Putih',
    default_area_label: 'Plawangan Sembalun · Danau Segara Anak',
  },
};

export function getMountainGeoAnchor(mountainId: string): MountainGeoAnchor {
  return (
    MOUNTAIN_GEO_ANCHORS[mountainId] ?? {
      mountain_id: mountainId,
      lat: -6.7426,
      lng: 106.9896,
      watershed_name: 'Hulu Sungai Kawasan Gunung',
      default_area_label: 'Area Jalur Pendakian & Hulu Sungai',
    }
  );
}

export function parseGeminiHotspotJson(
  raw: unknown
): Omit<HotspotAiAnalysis, 'sumber' | 'perlu_verifikasi_online'> | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (!Array.isArray(obj.kelas_sampah)) return null;
  const validClasses = obj.kelas_sampah
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().toLowerCase() as HotspotClassId)
    .filter((item) => HOTSPOT_CLASSES.includes(item));

  if (typeof obj.estimasi_volumeLiter !== 'number' || !Number.isFinite(obj.estimasi_volumeLiter)) {
    return null;
  }

  if (
    typeof obj.tingkat_keparahan !== 'string' ||
    !HOTSPOT_SEVERITIES.includes(obj.tingkat_keparahan.trim().toLowerCase() as HotspotSeverity)
  ) {
    return null;
  }

  if (typeof obj.confidence !== 'number' || !Number.isFinite(obj.confidence)) {
    return null;
  }

  const catatan = typeof obj.catatan === 'string' ? obj.catatan.trim() : '';
  if (!catatan) return null;

  const confidence = Math.min(1, Math.max(0, Math.round(obj.confidence * 100) / 100));
  const severity = obj.tingkat_keparahan.trim().toLowerCase() as HotspotSeverity;

  return {
    kelas_sampah: confidence === 0 ? [] : Array.from(new Set(validClasses)),
    estimasi_volumeLiter: confidence === 0 ? 0 : Math.max(0, Math.round(obj.estimasi_volumeLiter * 10) / 10),
    tingkat_keparahan: severity,
    confidence,
    catatan,
  };
}

export function computeHotspotPoints(status: HotspotStatus, severity: HotspotSeverity): number {
  if (status === 'dilaporkan') return 5;
  if (status === 'terverifikasi') {
    return severity === 'parah' ? 25 : severity === 'sedang' ? 20 : 15;
  }
  // bersih
  return severity === 'parah' ? 40 : severity === 'sedang' ? 30 : 25;
}

export function applyOfficerHotspotReview(params: {
  hotspot: HotspotReport;
  officerId: string;
  officerName: string;
  nextClasses: HotspotClassId[];
  nextVolumeLiter: number;
  nextSeverity: HotspotSeverity;
  nextStatus: HotspotStatus;
  officerNote: string;
  nowIso?: string;
}): HotspotReport {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const cleanClasses = Array.from(
    new Set(params.nextClasses.filter((c) => HOTSPOT_CLASSES.includes(c)))
  );
  const cleanVolume = Math.max(0, Math.round(params.nextVolumeLiter * 10) / 10);
  const points = computeHotspotPoints(params.nextStatus, params.nextSeverity);

  const ai = params.hotspot.ai_analysis;
  const aiChanged =
    !ai ||
    ai.tingkat_keparahan !== params.nextSeverity ||
    Math.abs(ai.estimasi_volumeLiter - cleanVolume) > 0.1 ||
    ai.kelas_sampah.join(',') !== cleanClasses.join(',');

  return {
    ...params.hotspot,
    kelas_sampah: cleanClasses.length > 0 ? cleanClasses : ['lainnya'],
    estimasi_volume_liter: cleanVolume,
    tingkat_keparahan: params.nextSeverity,
    status: params.nextStatus,
    officer_corrected: params.hotspot.officer_corrected || aiChanged,
    officer_id: params.officerId,
    officer_name: params.officerName,
    officer_note: params.officerNote.trim(),
    verified_at:
      params.nextStatus === 'terverifikasi' || params.nextStatus === 'bersih'
        ? params.hotspot.verified_at ?? nowIso
        : params.hotspot.verified_at,
    cleaned_at: params.nextStatus === 'bersih' ? nowIso : null,
    points_awarded: points,
    ai_analysis: params.hotspot.ai_analysis
      ? {
          ...params.hotspot.ai_analysis,
          perlu_verifikasi_online:
            params.nextStatus === 'dilaporkan'
              ? params.hotspot.ai_analysis.perlu_verifikasi_online
              : false,
        }
      : null,
    updated_at: nowIso,
    sync_status: 'PENDING_SYNC',
    version: params.hotspot.version + 1,
  };
}

export function computeContributorBadges(params: {
  hikerUuid: string;
  hotspots: HotspotReport[];
  expeditions: ExpeditionRecord[];
}): ContributorBadge[] {
  const myHotspots = params.hotspots.filter(
    (h) => h.reporter_hiker_uuid === params.hikerUuid
  );
  const verifiedSpots = myHotspots.filter(
    (h) => h.status === 'terverifikasi' || h.status === 'bersih'
  ).length;
  const cleanedSpots = myHotspots.filter((h) => h.status === 'bersih').length;
  const verifiedDescents = params.expeditions.filter(
    (e) => e.hiker_uuid === params.hikerUuid && e.descent_status === 'VERIFIED_DESCENT'
  ).length;
  const plusOneCount = params.expeditions.filter(
    (e) => e.hiker_uuid === params.hikerUuid && e.verification_status === 'PLUS_ONE'
  ).length;

  return [
    {
      id: 'badge_reporter',
      title_id: 'Pelapor Hulu Aktif',
      title_en: 'Active Watershed Reporter',
      description_id: 'Laporkan minimal 1 titik sampah di jalur pendakian atau hulu sungai.',
      description_en: 'Submit at least 1 trail or watershed waste hotspot report.',
      earned: myHotspots.length >= 1,
      progress: Math.min(1, myHotspots.length),
      target: 1,
    },
    {
      id: 'badge_verified',
      title_id: 'Penjaga Hulu Terverifikasi',
      title_en: 'Verified Upstream Guardian',
      description_id: 'Memiliki 2 laporan titik sampah yang diverifikasi petugas.',
      description_en: 'Have 2 hotspot reports verified by post officers.',
      earned: verifiedSpots >= 2,
      progress: Math.min(2, verifiedSpots),
      target: 2,
    },
    {
      id: 'badge_cleanup',
      title_id: 'Relawan Titik Bersih',
      title_en: 'Clean-Up Volunteer',
      description_id: 'Berkontribusi hingga 1 titik sampah berstatus bersih.',
      description_en: 'Contribute to at least 1 hotspot reaching Cleaned status.',
      earned: cleanedSpots >= 1,
      progress: Math.min(1, cleanedSpots),
      target: 1,
    },
    {
      id: 'badge_plusone',
      title_id: 'Pembawa Turun Plus-One',
      title_en: 'Plus-One Trail Steward',
      description_id: 'Selesaikan ekspedisi terverifikasi atau bawa turun sampah ekstra.',
      description_en: 'Complete verified descent inspections or bring extra trail waste down.',
      earned: verifiedDescents >= 2 || plusOneCount >= 1,
      progress: Math.min(2, verifiedDescents + plusOneCount),
      target: 2,
    },
  ];
}

export function computeMountainLeaderboard(params: {
  mountainId: string | 'ALL';
  expeditions: ExpeditionRecord[];
  hotspots: HotspotReport[];
}): LeaderboardEntry[] {
  const map = new Map<string, LeaderboardEntry>();

  const ensureEntry = (uuid: string, hikerId: string, name: string): LeaderboardEntry => {
    const existing = map.get(uuid);
    if (existing) return existing;
    const created: LeaderboardEntry = {
      hiker_uuid: uuid,
      hiker_id: hikerId,
      hiker_name: name,
      points: 0,
      verified_spots: 0,
      cleaned_spots: 0,
      expeditions_completed: 0,
    };
    map.set(uuid, created);
    return created;
  };

  for (const exp of params.expeditions) {
    if (params.mountainId !== 'ALL' && exp.mountain_id !== params.mountainId) continue;
    const entry = ensureEntry(exp.hiker_uuid, exp.hiker_id, exp.hiker_name);
    entry.points += exp.points_earned;
    if (exp.descent_status === 'VERIFIED_DESCENT') {
      entry.expeditions_completed += 1;
    }
  }

  for (const spot of params.hotspots) {
    if (params.mountainId !== 'ALL' && spot.mountain_id !== params.mountainId) continue;
    const entry = ensureEntry(
      spot.reporter_hiker_uuid,
      spot.reporter_hiker_id,
      spot.reporter_name
    );
    entry.points += spot.points_awarded;
    if (spot.status === 'terverifikasi' || spot.status === 'bersih') {
      entry.verified_spots += 1;
    }
    if (spot.status === 'bersih') {
      entry.cleaned_spots += 1;
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.cleaned_spots !== a.cleaned_spots) return b.cleaned_spots - a.cleaned_spots;
    return a.hiker_id.localeCompare(b.hiker_id);
  });
}

export function computeMountainReports(params: {
  expeditions: ExpeditionRecord[];
  hotspots: HotspotReport[];
}): MountainWasteReport[] {
  return MOUNTAIN_REGISTRY.map((mountain) => {
    const mExps = params.expeditions.filter((e) => e.mountain_id === mountain.id);
    const mSpots = params.hotspots.filter((h) => h.mountain_id === mountain.id);
    return {
      mountain_id: mountain.id,
      mountain_name: mountain.mountain_name,
      province: mountain.province,
      total_expeditions: mExps.length,
      verified_descents: mExps.filter((e) => e.descent_status === 'VERIFIED_DESCENT').length,
      hotspot_total: mSpots.length,
      hotspot_reported: mSpots.filter((s) => s.status === 'dilaporkan').length,
      hotspot_verified: mSpots.filter((s) => s.status === 'terverifikasi').length,
      hotspot_cleaned: mSpots.filter((s) => s.status === 'bersih').length,
      severe_active_count: mSpots.filter(
        (s) => s.tingkat_keparahan === 'parah' && s.status !== 'bersih'
      ).length,
      estimated_volume_liter: Math.round(
        mSpots.reduce((sum, s) => sum + s.estimasi_volume_liter, 0) * 10
      ) / 10,
    };
  });
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatMountainReportsCsv(reports: MountainWasteReport[]): string {
  const headers = [
    'mountain_id',
    'mountain_name',
    'province',
    'total_expeditions',
    'verified_descents',
    'hotspot_total',
    'hotspot_reported',
    'hotspot_verified',
    'hotspot_cleaned',
    'severe_active_count',
    'estimated_volume_liter',
  ];
  const rows = reports.map((r) =>
    [
      r.mountain_id,
      r.mountain_name,
      r.province,
      r.total_expeditions,
      r.verified_descents,
      r.hotspot_total,
      r.hotspot_reported,
      r.hotspot_verified,
      r.hotspot_cleaned,
      r.severe_active_count,
      r.estimated_volume_liter,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

export function formatMountainReportsJson(
  reports: MountainWasteReport[],
  generatedAt = new Date().toISOString()
): string {
  return JSON.stringify(
    {
      service: 'HuluGuard',
      stage: 'Stage 6 Mountain & Watershed Audit',
      generated_at: generatedAt,
      mountains: reports,
    },
    null,
    2
  );
}

