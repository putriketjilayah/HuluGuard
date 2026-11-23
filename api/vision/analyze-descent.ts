import { ThinkingLevel, Type } from '@google/genai';
import crypto from 'node:crypto';
import type {
  DescentComparisonRow,
  ExtraTrailWasteEntry,
  VerificationStatus,
  WasteCategoryId,
} from '../../src/types/prototype.ts';
import {
  GEMINI_VISION_MODEL,
  WASTE_CAT_ORDER,
  getConfiguredGeminiClient,
  mapGeminiErrorResponse,
  normalizeWasteCategoryServer,
  parseInlineImageDataUrl,
  readJsonBody,
  sendJson,
  type ServerlessReq,
  type ServerlessRes,
} from '../_utils.ts';

export default async function handler(req: ServerlessReq, res: ServerlessRes): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, message: 'Method not allowed' });
    return;
  }

  const body = await readJsonBody(req);
  const parsedDescent = parseInlineImageDataUrl(body.descentImageDataUrl);
  if (!parsedDescent.ok) {
    sendJson(res, 400, { ok: false, message: parsedDescent.message });
    return;
  }

  let parsedCheckin: { mimeType: string; data: string } | null = null;
  if (typeof body.checkinImageDataUrl === 'string' && body.checkinImageDataUrl.trim()) {
    const checkRes = parseInlineImageDataUrl(body.checkinImageDataUrl);
    if (checkRes.ok) {
      parsedCheckin = { mimeType: checkRes.mimeType, data: checkRes.data };
    }
  }

  const rawExpectedList = Array.isArray(body.expectedWasteList) ? body.expectedWasteList : [];
  const expectedByCat: Record<WasteCategoryId, number> = {
    plastic_bottle: 0,
    food_wrapper: 0,
    metal_can: 0,
    other_waste: 0,
  };
  const expectedSummaryLines: string[] = [];
  for (const item of rawExpectedList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const cat = normalizeWasteCategoryServer(String(obj.category ?? 'other_waste'));
    const qty = Math.max(0, Math.round(Number(obj.quantity) || 0));
    const label = typeof obj.item_label === 'string' ? obj.item_label.trim() : cat;
    if (qty > 0) {
      expectedByCat[cat] += qty;
      expectedSummaryLines.push(`- [${cat}] ${label}: ${qty}`);
    }
  }

  const clientCheck = getConfiguredGeminiClient();
  if (!clientCheck.ok) {
    sendJson(res, clientCheck.status, { ok: false, message: clientCheck.message });
    return;
  }

  const promptText = [
    'Kamu adalah sistem pencocokan visual sampah pendakian HuluGuard.',
    parsedCheckin
      ? 'Gambar 1 adalah FOTO CHECK-IN (barang bawaan saat naik). Gambar 2 adalah FOTO SAMPAH TURUN (DESCENT).'
      : 'Gambar berikut adalah FOTO SAMPAH TURUN (DESCENT) yang dibawa kelompok pendaki saat turun.',
    'Daftar Expected Waste List hasil check-in yang sudah dikonfirmasi Ranger:',
    expectedSummaryLines.length > 0
      ? expectedSummaryLines.join('\n')
      : '(Expected Waste List kosong: setiap sampah yang dibawa turun dihitung sebagai sampah ekstra / Plus-One)',
    `Total target per kategori: plastic_bottle=${expectedByCat.plastic_bottle}, food_wrapper=${expectedByCat.food_wrapper}, metal_can=${expectedByCat.metal_can}, other_waste=${expectedByCat.other_waste}.`,
    'Instruksi analisis visual:',
    '1. Hitung jumlah kemasan/sampah pada FOTO DESCENT untuk TEPAT 4 kategori: "plastic_bottle", "food_wrapper", "metal_can", "other_waste".',
    '2. PENTING: Kemasan bekas pendakian sering kali sudah GEPENG (diremas), TERLIPAT, PENYOK, SOBEK, atau KOTOR/BERLUMPUR. Tetap kenali dengan akurat sebagai item sampah yang sah.',
    '3. Abaikan perlengkapan pakai ulang (tumbler, kotak makan, alat masak) jika ikut terlihat di foto descent.',
    '4. Tentukan recommended_status secara objektif ("Match", "Review", atau "Plus-One").',
    '5. Berikan "ai_explanation" singkat dan jelas dalam Bahasa Indonesia.',
  ].join('\n');

  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
  if (parsedCheckin) {
    parts.push({ inlineData: parsedCheckin });
  }
  parts.push({
    inlineData: {
      mimeType: parsedDescent.mimeType,
      data: parsedDescent.data,
    },
  });
  parts.push({ text: promptText });

  try {
    const response = await clientCheck.ai.models.generateContent({
      model: GEMINI_VISION_MODEL,
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommended_status: { type: Type.STRING },
            category_counts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  category: { type: Type.STRING },
                  descent_detected_qty: { type: Type.INTEGER },
                  confidence: { type: Type.NUMBER },
                  condition_notes: { type: Type.STRING },
                },
                required: ['category', 'descent_detected_qty', 'confidence', 'condition_notes'],
              },
            },
            extra_items_found: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  category: { type: Type.STRING },
                  item_label: { type: Type.STRING },
                  quantity: { type: Type.INTEGER },
                  notes: { type: Type.STRING },
                },
                required: ['category', 'item_label', 'quantity', 'notes'],
              },
            },
            ai_explanation: { type: Type.STRING },
            lighting_or_damage_flags: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            'recommended_status',
            'category_counts',
            'extra_items_found',
            'ai_explanation',
            'lighting_or_damage_flags',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      recommended_status?: string;
      category_counts?: Array<Record<string, unknown>>;
      extra_items_found?: Array<Record<string, unknown>>;
      ai_explanation?: unknown;
      lighting_or_damage_flags?: unknown[];
    };

    const detectedMap = new Map<
      WasteCategoryId,
      { qty: number; confidence: number; notes: string }
    >();
    for (const row of parsed.category_counts ?? []) {
      const cat = normalizeWasteCategoryServer(String(row.category ?? 'other_waste'));
      const prev = detectedMap.get(cat);
      const qty = Math.max(0, Math.round(Number(row.descent_detected_qty) || 0));
      const conf = Math.min(1, Math.max(0, Number(row.confidence) || 0.85));
      const notes = String(row.condition_notes ?? '').trim().slice(0, 220);
      detectedMap.set(cat, {
        qty: (prev?.qty ?? 0) + qty,
        confidence: prev ? Math.min(prev.confidence, conf) : conf,
        notes: prev && prev.notes ? `${prev.notes}; ${notes}` : notes,
      });
    }

    let shortfallTotal = 0;
    let extraTotalFromDiff = 0;
    const comparisonRows: DescentComparisonRow[] = WASTE_CAT_ORDER.map((category) => {
      const expected_qty = expectedByCat[category];
      const det = detectedMap.get(category);
      const descent_detected_qty = det?.qty ?? 0;
      const difference = descent_detected_qty - expected_qty;
      if (difference < 0) shortfallTotal += Math.abs(difference);
      if (difference > 0) extraTotalFromDiff += difference;
      return {
        category,
        expected_qty,
        descent_detected_qty,
        difference,
        confidence: det ? Math.round(det.confidence * 100) / 100 : 0.9,
        condition_notes:
          det?.notes ||
          (expected_qty === 0 && descent_detected_qty === 0
            ? 'Tidak ada item pada kategori ini.'
            : 'Terverifikasi visual.'),
      };
    });

    const extraItemsFound: ExtraTrailWasteEntry[] = (parsed.extra_items_found ?? [])
      .map((row): ExtraTrailWasteEntry | null => {
        const qty = Math.max(0, Math.round(Number(row.quantity) || 0));
        if (qty <= 0) return null;
        return {
          id: String(crypto.randomUUID()),
          category: normalizeWasteCategoryServer(String(row.category ?? 'other_waste')),
          item_label: String(row.item_label ?? 'Sampah Jalur Ekstra').trim().slice(0, 120),
          quantity: qty,
          notes: String(row.notes ?? '').trim().slice(0, 220),
        };
      })
      .filter((x): x is ExtraTrailWasteEntry => x !== null);

    const extraCount = extraItemsFound.reduce((s, x) => s + x.quantity, 0);
    let recommendedStatus: VerificationStatus = 'Match';
    const rawRec = String(parsed.recommended_status ?? '').trim();
    if (shortfallTotal > 0 || rawRec === 'Review') {
      recommendedStatus = shortfallTotal > 0 ? 'Review' : rawRec === 'Review' ? 'Review' : 'Match';
    } else if (extraTotalFromDiff > 0 || extraCount > 0 || rawRec === 'Plus-One') {
      recommendedStatus = 'Plus-One';
    }

    const flags = Array.isArray(parsed.lighting_or_damage_flags)
      ? parsed.lighting_or_damage_flags
          .map((f) => String(f ?? '').trim())
          .filter(Boolean)
          .slice(0, 8)
      : [];

    sendJson(res, 200, {
      ok: true,
      engine: 'Gemini Multimodal Vision (gemini-4-hydrogen)',
      analyzed_at: new Date().toISOString(),
      recommended_status: recommendedStatus,
      comparison_rows: comparisonRows,
      extra_items_found: extraItemsFound,
      ai_explanation:
        typeof parsed.ai_explanation === 'string' && parsed.ai_explanation.trim()
          ? parsed.ai_explanation.trim()
          : 'Perbandingan visual selesai oleh Gemini Multimodal Vision.',
      lighting_or_damage_flags: flags,
    });
  } catch (err) {
    const mapped = mapGeminiErrorResponse(err);
    sendJson(res, mapped.status, { ok: false, message: mapped.message });
  }
}
