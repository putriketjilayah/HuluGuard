import type {
  DescentComparisonRow,
  ExpectedWasteEntry,
  ExtraTrailWasteEntry,
  GroupVerificationSession,
  RangerFinalDecision,
  VerificationStatus,
  WasteCategoryId,
} from '../types/prototype';

export const WASTE_CATEGORIES: WasteCategoryId[] = [
  'plastic_bottle',
  'food_wrapper',
  'metal_can',
  'other_waste',
];

export interface WasteCategoryMeta {
  id: WasteCategoryId;
  shortLabel: string;
  label: string;
  examples: string;
  chartColor: string;
}

export const WASTE_CATEGORY_META: Record<WasteCategoryId, WasteCategoryMeta> = {
  plastic_bottle: {
    id: 'plastic_bottle',
    shortLabel: 'Botol Plastik/Kaca',
    label: 'Botol Plastik & Kaca',
    examples: 'Botol air mineral plastik, botol minuman kaca, botol kecap/saus kaca, botol sirup',
    chartColor: '#263F35',
  },
  food_wrapper: {
    id: 'food_wrapper',
    shortLabel: 'Bungkus/Sachet',
    label: 'Bungkus Makanan & Sachet',
    examples: 'Bungkus makanan, mi instan, sachet, plastik kemasan / alas makanan',
    chartColor: '#8C623D',
  },
  metal_can: {
    id: 'metal_can',
    shortLabel: 'Kaleng',
    label: 'Kaleng',
    examples: 'Kaleng minuman, kaleng makanan (sarden/kornet), kemasan logam',
    chartColor: '#607565',
  },
  other_waste: {
    id: 'other_waste',
    shortLabel: 'Sampah Lainnya',
    label: 'Sampah Lainnya',
    examples: 'Wadah styrofoam, sendok/garpu plastik sekali pakai, tisu bekas, sampah lainnya',
    chartColor: '#4A5859',
  },
};

export function normalizeCategoryId(raw: string): WasteCategoryId {
  const clean = raw.trim().toLowerCase();
  if (
    clean === 'plastic_bottle' ||
    clean.includes('botol') ||
    clean.includes('bottle') ||
    clean.includes('kaca') ||
    clean.includes('glass') ||
    clean.includes('beling') ||
    clean.includes('sirup') ||
    clean.includes('kecap')
  ) {
    return 'plastic_bottle';
  }
  if (
    clean === 'food_wrapper' ||
    clean.includes('bungkus') ||
    clean.includes('wrapper') ||
    clean.includes('sachet') ||
    clean.includes('makanan') ||
    clean.includes('kemasan')
  ) {
    return 'food_wrapper';
  }
  if (clean === 'metal_can' || clean.includes('kaleng') || clean.includes('can') || clean.includes('logam')) {
    return 'metal_can';
  }
  return 'other_waste';
}

export function buildDiscrepancyHighlights(params: {
  recommendedStatus: VerificationStatus;
  comparisonRows: DescentComparisonRow[];
  extraItems?: ExtraTrailWasteEntry[];
}): {
  headline: string;
  chips: string[];
  hasShortfall: boolean;
} {
  const shortages = params.comparisonRows
    .filter((r) => r.difference < 0)
    .map((r) => `${r.difference} ${WASTE_CATEGORY_META[r.category].label}`);
  const extrasFromRows = params.comparisonRows
    .filter((r) => r.difference > 0)
    .map((r) => `+${r.difference} ${WASTE_CATEGORY_META[r.category].label}`);
  const extraCount = (params.extraItems ?? []).reduce(
    (s, x) => s + Math.max(0, Math.round(x.quantity)),
    0
  );

  if (shortages.length > 0) {
    return {
      headline: `Selisih: ${shortages.join(', ')}`,
      chips: shortages,
      hasShortfall: true,
    };
  }
  if (extraCount > 0 || extrasFromRows.length > 0) {
    const totalPlus =
      extraCount > 0
        ? extraCount
        : params.comparisonRows.reduce((s, r) => s + Math.max(0, r.difference), 0);
    return {
      headline: `Sampah Ekstra (+${totalPlus} Item)`,
      chips: extrasFromRows,
      hasShortfall: false,
    };
  }
  return {
    headline: params.recommendedStatus === 'Plus-One' ? 'Sampah Ekstra' : 'Match · Lengkap',
    chips: [],
    hasShortfall: false,
  };
}

export function sumExpectedByCategory(
  expectedList: ExpectedWasteEntry[]
): Record<WasteCategoryId, number> {
  const totals: Record<WasteCategoryId, number> = {
    plastic_bottle: 0,
    food_wrapper: 0,
    metal_can: 0,
    other_waste: 0,
  };
  for (const item of expectedList) {
    totals[item.category] += Math.max(0, Math.round(item.quantity));
  }
  return totals;
}

export function recomputeComparisonRows(params: {
  expectedList: ExpectedWasteEntry[];
  existingRows: DescentComparisonRow[];
  extraItems?: ExtraTrailWasteEntry[];
}): {
  rows: DescentComparisonRow[];
  suggestedStatus: VerificationStatus;
  shortfallTotal: number;
  extraTotal: number;
} {
  const expectedByCat = sumExpectedByCategory(params.expectedList);
  const existingMap = new Map<WasteCategoryId, DescentComparisonRow>();
  for (const row of params.existingRows) {
    existingMap.set(row.category, row);
  }

  let shortfallTotal = 0;
  let extraTotalFromRows = 0;

  const rows: DescentComparisonRow[] = WASTE_CATEGORIES.map((category) => {
    const prev = existingMap.get(category);
    const expected_qty = expectedByCat[category];
    const descent_detected_qty = prev ? Math.max(0, Math.round(prev.descent_detected_qty)) : 0;
    const difference = descent_detected_qty - expected_qty;
    if (difference < 0) {
      shortfallTotal += Math.abs(difference);
    } else if (difference > 0) {
      extraTotalFromRows += difference;
    }
    return {
      category,
      expected_qty,
      descent_detected_qty,
      difference,
      confidence: prev ? prev.confidence : 0.9,
      condition_notes: prev?.condition_notes ?? '',
    };
  });

  const extraItemsCount = (params.extraItems ?? []).reduce(
    (sum, item) => sum + Math.max(0, Math.round(item.quantity)),
    0
  );
  const extraTotal = Math.max(extraTotalFromRows, extraItemsCount);

  let suggestedStatus: VerificationStatus = 'Match';
  if (shortfallTotal > 0) {
    suggestedStatus = 'Review';
  } else if (extraTotal > 0) {
    suggestedStatus = 'Plus-One';
  }

  return {
    rows,
    suggestedStatus,
    shortfallTotal,
    extraTotal,
  };
}

export function mapDecisionToFinalStatus(decision: RangerFinalDecision): VerificationStatus {
  if (decision === 'Setujui Match') return 'Match';
  if (decision === 'Verifikasi Reward Plus-One') return 'Plus-One';
  return 'Review';
}

export interface WasteCompositionStat {
  category: WasteCategoryId;
  label: string;
  count: number;
  percentage: number;
  chartColor: string;
}

export interface ManagerDashboardStats {
  totalGroups: number;
  liveGroupsCount: number;
  sampleGroupsCount: number;
  matchCount: number;
  reviewCount: number;
  plusOneCount: number;
  totalExpectedItems: number;
  totalDescentItems: number;
  totalReusableExcluded: number;
  totalPlusOneExtraItems: number;
  composition: WasteCompositionStat[];
}

export function aggregateManagerDashboardStats(
  sessions: GroupVerificationSession[]
): ManagerDashboardStats {
  let liveGroupsCount = 0;
  let sampleGroupsCount = 0;
  let matchCount = 0;
  let reviewCount = 0;
  let plusOneCount = 0;
  let totalExpectedItems = 0;
  let totalDescentItems = 0;
  let totalReusableExcluded = 0;
  let totalPlusOneExtraItems = 0;

  const categoryCounts: Record<WasteCategoryId, number> = {
    plastic_bottle: 0,
    food_wrapper: 0,
    metal_can: 0,
    other_waste: 0,
  };

  for (const s of sessions) {
    if (s.is_sample) {
      sampleGroupsCount += 1;
    } else {
      liveGroupsCount += 1;
    }

    if (s.final_status === 'Match') matchCount += 1;
    else if (s.final_status === 'Review') reviewCount += 1;
    else if (s.final_status === 'Plus-One') plusOneCount += 1;

    totalReusableExcluded += s.excluded_reusable_gear.reduce(
      (sum, g) => sum + Math.max(0, g.quantity),
      0
    );

    const rows = s.descent_analysis?.comparison_rows ?? [];
    if (rows.length > 0) {
      for (const r of rows) {
        totalExpectedItems += r.expected_qty;
        totalDescentItems += r.descent_detected_qty;
        categoryCounts[r.category] += r.descent_detected_qty > 0 ? r.descent_detected_qty : r.expected_qty;
      }
    } else {
      for (const item of s.expected_waste_list) {
        totalExpectedItems += item.quantity;
        categoryCounts[item.category] += item.quantity;
      }
    }

    if (s.descent_analysis?.extra_items_found) {
      totalPlusOneExtraItems += s.descent_analysis.extra_items_found.reduce(
        (sum, ex) => sum + Math.max(0, ex.quantity),
        0
      );
    }
  }

  const grandCategorySum = WASTE_CATEGORIES.reduce(
    (sum, cat) => sum + categoryCounts[cat],
    0
  );

  const composition: WasteCompositionStat[] = WASTE_CATEGORIES.map((category) => {
    const count = categoryCounts[category];
    const percentage =
      grandCategorySum > 0 ? Math.round((count / grandCategorySum) * 1000) / 10 : 0;
    return {
      category,
      label: WASTE_CATEGORY_META[category].label,
      count,
      percentage,
      chartColor: WASTE_CATEGORY_META[category].chartColor,
    };
  });

  return {
    totalGroups: sessions.length,
    liveGroupsCount,
    sampleGroupsCount,
    matchCount,
    reviewCount,
    plusOneCount,
    totalExpectedItems,
    totalDescentItems,
    totalReusableExcluded,
    totalPlusOneExtraItems,
    composition,
  };
}

export const SAMPLE_PROTOTYPE_SESSIONS: GroupVerificationSession[] = [
  {
    id: 'sample-session-gede-01',
    group_name: 'Kelompok Edelweiss-04 (Sampel)',
    ranger_name: 'Ranger Surya Handoko',
    mountain_id: 'b8a1d7c0-1111-4000-8000-000000000001',
    mountain_name: 'Gunung Gede Pangrango',
    trail_name: 'Cibodas',
    checkin_photo_url: null,
    descent_photo_url: null,
    checkin_analysis: {
      engine: 'Gemini Multimodal Vision (Sampel Simulasi)',
      analyzed_at: '2026-11-21T06:30:00.000Z',
      expected_waste_list: [
        {
          id: 'smp-gede-1',
          category: 'plastic_bottle',
          item_label: 'Botol Air Mineral 600ml',
          quantity: 4,
          confidence: 0.96,
          visual_notes: '4 botol PET bening terlihat jelas di sisi kanan logistik.',
        },
        {
          id: 'smp-gede-2',
          category: 'food_wrapper',
          item_label: 'Bungkus Mi Instan & Sachet Kopi',
          quantity: 7,
          confidence: 0.92,
          visual_notes: '5 bungkus mi instan + 2 sachet minuman energi.',
        },
        {
          id: 'smp-gede-3',
          category: 'metal_can',
          item_label: 'Kaleng Sarden & Kornet',
          quantity: 2,
          confidence: 0.94,
          visual_notes: '2 kaleng makanan siap saji berlabel merah.',
        },
      ],
      excluded_reusable_gear: [
        {
          id: 'smp-gede-gear-1',
          item_name: 'Tumbler Stainless 1L',
          quantity: 2,
          confidence: 0.97,
          reason: 'Perlengkapan minum pakai ulang (bukan target sampah).',
        },
        {
          id: 'smp-gede-gear-2',
          item_name: 'Nesting & Kompor Portable',
          quantity: 1,
          confidence: 0.95,
          reason: 'Alat masak pakai ulang.',
        },
      ],
      scene_summary: 'Data simulasi check-in kelompok 4 orang dengan logistik lengkap.',
    },
    expected_waste_list: [
      {
        id: 'smp-gede-1',
        category: 'plastic_bottle',
        item_label: 'Botol Air Mineral 600ml',
        quantity: 4,
        confidence: 0.96,
        visual_notes: '4 botol PET bening terlihat jelas di sisi kanan logistik.',
      },
      {
        id: 'smp-gede-2',
        category: 'food_wrapper',
        item_label: 'Bungkus Mi Instan & Sachet Kopi',
        quantity: 7,
        confidence: 0.92,
        visual_notes: '5 bungkus mi instan + 2 sachet minuman energi.',
      },
      {
        id: 'smp-gede-3',
        category: 'metal_can',
        item_label: 'Kaleng Sarden & Kornet',
        quantity: 2,
        confidence: 0.94,
        visual_notes: '2 kaleng makanan siap saji berlabel merah.',
      },
    ],
    excluded_reusable_gear: [
      {
        id: 'smp-gede-gear-1',
        item_name: 'Tumbler Stainless 1L',
        quantity: 2,
        confidence: 0.97,
        reason: 'Perlengkapan minum pakai ulang (bukan target sampah).',
      },
      {
        id: 'smp-gede-gear-2',
        item_name: 'Nesting & Kompor Portable',
        quantity: 1,
        confidence: 0.95,
        reason: 'Alat masak pakai ulang.',
      },
    ],
    descent_analysis: {
      engine: 'Gemini Multimodal Vision (Sampel Simulasi)',
      analyzed_at: '2026-11-22T15:10:00.000Z',
      recommended_status: 'Match',
      comparison_rows: [
        {
          category: 'plastic_bottle',
          expected_qty: 4,
          descent_detected_qty: 4,
          difference: 0,
          confidence: 0.95,
          condition_notes: '4 botol terdeteksi (2 dalam keadaan gepeng/diremas).',
        },
        {
          category: 'food_wrapper',
          expected_qty: 7,
          descent_detected_qty: 7,
          difference: 0,
          confidence: 0.91,
          condition_notes: '7 bungkus terlipat rapi dalam kantong sampah.',
        },
        {
          category: 'metal_can',
          expected_qty: 2,
          descent_detected_qty: 2,
          difference: 0,
          confidence: 0.96,
          condition_notes: '2 kaleng terbuka dan sedikit penyok dikenali.',
        },
        {
          category: 'other_waste',
          expected_qty: 0,
          descent_detected_qty: 0,
          difference: 0,
          confidence: 0.99,
          condition_notes: 'Tidak ada item tambahan.',
        },
      ],
      extra_items_found: [],
      ai_explanation:
        'Seluruh 13 item sampah wajib turun terdeteksi lengkap saat descent, termasuk 2 botol plastik yang sudah gepeng dan 2 kaleng bekas yang penyok.',
      lighting_or_damage_flags: ['Botol diremas dikenali', 'Kemasan terlipat terverifikasi'],
    },
    ai_recommended_status: 'Match',
    final_status: 'Match',
    ranger_decision: 'Setujui Match',
    ranger_note: 'Sampah turun lengkap dalam trash bag tertutup rapi.',
    is_sample: true,
    created_at: '2026-11-21T06:30:00.000Z',
    verified_at: '2026-11-22T15:15:00.000Z',
  },
  {
    id: 'sample-session-merbabu-02',
    group_name: 'Kelompok Savana Merbabu-11 (Sampel)',
    ranger_name: 'Ranger Bima Wijaya',
    mountain_id: 'b8a1d7c0-4444-4000-8000-000000000004',
    mountain_name: 'Gunung Merbabu',
    trail_name: 'Selo',
    checkin_photo_url: null,
    descent_photo_url: null,
    checkin_analysis: null,
    expected_waste_list: [
      {
        id: 'smp-mrb-1',
        category: 'plastic_bottle',
        item_label: 'Botol Minuman Isotonik',
        quantity: 3,
        confidence: 0.94,
        visual_notes: '3 botol plastik berwarna biru.',
      },
      {
        id: 'smp-mrb-2',
        category: 'food_wrapper',
        item_label: 'Bungkus Snack & Mi Instan',
        quantity: 6,
        confidence: 0.9,
        visual_notes: '6 bungkus plastik makanan ringan.',
      },
      {
        id: 'smp-mrb-3',
        category: 'other_waste',
        item_label: 'Kemasan Tisu Basah',
        quantity: 2,
        confidence: 0.89,
        visual_notes: '2 bungkus tisu basah plastik.',
      },
    ],
    excluded_reusable_gear: [
      {
        id: 'smp-mrb-gear-1',
        item_name: 'Kotak Makan Silikon Lipat',
        quantity: 2,
        confidence: 0.93,
        reason: 'Wadah makan pakai ulang.',
      },
    ],
    descent_analysis: {
      engine: 'Gemini Multimodal Vision (Sampel Simulasi)',
      analyzed_at: '2026-11-22T14:00:00.000Z',
      recommended_status: 'Review',
      comparison_rows: [
        {
          category: 'plastic_bottle',
          expected_qty: 3,
          descent_detected_qty: 3,
          difference: 0,
          confidence: 0.95,
          condition_notes: '3 botol plastik kembali utuh.',
        },
        {
          category: 'food_wrapper',
          expected_qty: 6,
          descent_detected_qty: 4,
          difference: -2,
          confidence: 0.84,
          condition_notes: 'Hanya 4 bungkus terlihat; 2 bungkus kemungkinan masih di tas atau tertinggal.',
        },
        {
          category: 'metal_can',
          expected_qty: 0,
          descent_detected_qty: 0,
          difference: 0,
          confidence: 0.98,
          condition_notes: 'Sesuai (0).',
        },
        {
          category: 'other_waste',
          expected_qty: 2,
          descent_detected_qty: 2,
          difference: 0,
          confidence: 0.88,
          condition_notes: '2 kemasan tisu basah kotor berlumpur berhasil dikenali.',
        },
      ],
      extra_items_found: [],
      ai_explanation:
        'Terdeteksi selisih -2 pada kategori bungkus makanan (food_wrapper): 4 dari 6 bungkus terlihat pada foto turun, sedangkan 2 kemasan lainnya belum ditemukan. Perlu konfirmasi fisik Ranger.',
      lighting_or_damage_flags: ['Selisih bungkus makanan (-2)', 'Kemasan kotor berlumpur terdeteksi'],
    },
    ai_recommended_status: 'Review',
    final_status: 'Review',
    ranger_decision: 'Catat Kekurangan / Tindak Lanjut',
    ranger_note: '2 bungkus mi instan belum dimakan dicek di carrier dan dicatat pengembaliannya.',
    is_sample: true,
    created_at: '2026-11-21T07:15:00.000Z',
    verified_at: '2026-11-22T14:05:00.000Z',
  },
  {
    id: 'sample-session-rinjani-03',
    group_name: 'Kelompok Sembalun Clean-Up (Sampel)',
    ranger_name: 'Ranger Dian Lestari',
    mountain_id: 'b8a1d7c0-6666-4000-8000-000000000006',
    mountain_name: 'Gunung Rinjani',
    trail_name: 'Sembalun',
    checkin_photo_url: null,
    descent_photo_url: null,
    checkin_analysis: null,
    expected_waste_list: [
      {
        id: 'smp-rnj-1',
        category: 'plastic_bottle',
        item_label: 'Botol Air Mineral',
        quantity: 5,
        confidence: 0.95,
        visual_notes: '5 botol air mineral 1.5L.',
      },
      {
        id: 'smp-rnj-2',
        category: 'food_wrapper',
        item_label: 'Bungkus Logistik Makanan',
        quantity: 8,
        confidence: 0.91,
        visual_notes: '8 bungkus makanan ringan & mie.',
      },
      {
        id: 'smp-rnj-3',
        category: 'metal_can',
        item_label: 'Kaleng Makanan',
        quantity: 3,
        confidence: 0.94,
        visual_notes: '3 kaleng lauk.',
      },
    ],
    excluded_reusable_gear: [
      {
        id: 'smp-rnj-gear-1',
        item_name: 'Botol Aluminium & Tumbler',
        quantity: 3,
        confidence: 0.96,
        reason: 'Perlengkapan pakai ulang.',
      },
    ],
    descent_analysis: {
      engine: 'Gemini Multimodal Vision (Sampel Simulasi)',
      analyzed_at: '2026-11-22T16:40:00.000Z',
      recommended_status: 'Plus-One',
      comparison_rows: [
        {
          category: 'plastic_bottle',
          expected_qty: 5,
          descent_detected_qty: 8,
          difference: 3,
          confidence: 0.93,
          condition_notes: '8 botol terdeteksi (+3 botol ekstra hasil pungutan jalur dalam kondisi kusam/gepeng).',
        },
        {
          category: 'food_wrapper',
          expected_qty: 8,
          descent_detected_qty: 10,
          difference: 2,
          confidence: 0.89,
          condition_notes: '10 bungkus terdeteksi (+2 bungkus ekstra lama ditemukan di jalur).',
        },
        {
          category: 'metal_can',
          expected_qty: 3,
          descent_detected_qty: 3,
          difference: 0,
          confidence: 0.95,
          condition_notes: '3 kaleng sesuai daftar awal.',
        },
        {
          category: 'other_waste',
          expected_qty: 0,
          descent_detected_qty: 1,
          difference: 1,
          confidence: 0.87,
          condition_notes: '1 canister gas bekas berkarat dipungut dari jalur.',
        },
      ],
      extra_items_found: [
        {
          id: 'smp-rnj-ex-1',
          category: 'plastic_bottle',
          item_label: 'Botol Plastik Pungutan Jalur',
          quantity: 3,
          notes: 'Botol kusam/penyok dari sekitar Pos 3.',
        },
        {
          id: 'smp-rnj-ex-2',
          category: 'food_wrapper',
          item_label: 'Bungkus Makanan Lama',
          quantity: 2,
          notes: 'Kemasan kotor ditemukan di jalur.',
        },
        {
          id: 'smp-rnj-ex-3',
          category: 'other_waste',
          item_label: 'Tabung Gas Bekas',
          quantity: 1,
          notes: 'Tabung gas portabel kosong dari camp.',
        },
      ],
      ai_explanation:
        'Seluruh sampah bawaan awal kelompok kembali 100%, ditambah 6 item sampah ekstra (3 botol plastik, 2 bungkus makanan kotor, 1 tabung gas bekas) yang dipungut di jalur pendakian. Layak mendapat reward Plus-One.',
      lighting_or_damage_flags: ['Sampah ekstra jalur (+6 item)', 'Kemasan kusam/gepeng terverifikasi'],
    },
    ai_recommended_status: 'Plus-One',
    final_status: 'Plus-One',
    ranger_decision: 'Verifikasi Reward Plus-One',
    ranger_note: 'Kelompok membawa turun 1 kantong ekstra sampah jalur dari Pos 3 Sembalun.',
    is_sample: true,
    created_at: '2026-11-20T05:45:00.000Z',
    verified_at: '2026-11-22T16:45:00.000Z',
  },
];
