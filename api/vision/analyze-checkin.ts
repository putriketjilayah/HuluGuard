import { Type } from '@google/genai';
import crypto from 'node:crypto';
import type { ExcludedReusableGear, ExpectedWasteEntry } from '../../src/types/prototype.ts';
import {
  generateGeminiVisionWithRetry,
  getConfiguredGeminiClient,
  mapGeminiErrorResponse,
  normalizeWasteCategoryServer,
  parseInlineImageDataUrlList,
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
  const parsedImages = parseInlineImageDataUrlList(body.imageDataUrl, body.imageDataUrls, 6);
  if (!parsedImages.ok) {
    sendJson(res, 400, { ok: false, message: parsedImages.message });
    return;
  }

  const clientCheck = getConfiguredGeminiClient();
  if (!clientCheck.ok) {
    sendJson(res, clientCheck.status, { ok: false, message: clientCheck.message });
    return;
  }

  const groupName = typeof body.groupName === 'string' ? body.groupName.trim().slice(0, 100) : '';
  const mountainName =
    typeof body.mountainName === 'string' ? body.mountainName.trim().slice(0, 100) : '';

  const promptText = [
    'Kamu adalah sistem pencatat logistik pendakian HuluGuard di pos gunung Indonesia.',
    `Tugasmu menganalisis ${parsedImages.images.length} foto barang bawaan / logistik pendaki saat CHECK-IN sebelum mendaki secara konsisten.`,
    groupName ? `Pendaki: ${groupName}.` : '',
    mountainName ? `Gunung/Jalur: ${mountainName}.` : '',
    'Aturan pengelompokan dan penamaan WAJIB (SANGAT KETAT):',
    '1. Kelompokkan semua kemasan sekali pakai & potensi sampah ke TEPAT 4 kategori berikut:',
    '   - "plastic_bottle": SEMUA botol sekali pakai baik BOTOL PLASTIK maupun BOTOL KACA (botol air mineral, minuman isotonik, botol kaca minuman, botol kecap/saus kaca, botol sirup/obat kaca yang rawan pecah di jalur).',
    '   - "food_wrapper": bungkus makanan, mi instan, snack, sachet minuman, plastik kemasan/alas makanan.',
    '   - "metal_can": kaleng minuman, kaleng makanan (sarden, kornet), kemasan logam.',
    '   - "other_waste": wadah styrofoam sekali pakai, sendok/garpu plastik sekali pakai, tisu bekas/tisu basah, tabung gas portabel sekali pakai, baterai, sampah lainnya.',
    '2. Pisahkan SELURUH perlengkapan PAKAI ULANG / DAPUR (reusable_gear) ke array "excluded_reusable_gear": tumbler, botol minum stainless/reusable, kotak makan reusable, nesting, alat makan berulang pakai, kompor. JANGAN masukkan barang pakai ulang ke daftar sampah wajib turun.',
    '3. Gunakan nama item Bahasa Indonesia yang ringkas, baku, dan konsisten (misal: "Botol Air Mineral", "Botol Kaca Minuman", "Botol Saus Kaca", "Bungkus Mi Instan", "Kaleng Minuman", "Wadah Styrofoam", "Sendok Plastik"). JANGAN mencantumkan estimasi berat (kg/gram).',
    '4. Jika ada lebih dari satu foto, gabungkan item yang sama ke jumlah total tanpa menduplikasi.',
    '5. Hanya laporkan item yang benar-benar terlihat di foto; jangan mengarang item yang tidak ada.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const { response, modelUsed } = await generateGeminiVisionWithRetry(clientCheck.ai, {
      contents: {
        parts: [
          ...parsedImages.images.map((img) => ({
            inlineData: {
              mimeType: img.mimeType,
              data: img.data,
            },
          })),
          { text: promptText },
        ],
      },
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detected_waste_items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: { type: Type.STRING },
                item_label: { type: Type.STRING },
                quantity: { type: Type.INTEGER },
                confidence: { type: Type.NUMBER },
                visual_notes: { type: Type.STRING },
              },
              required: ['category', 'item_label', 'quantity', 'confidence', 'visual_notes'],
            },
          },
          excluded_reusable_gear: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                item_name: { type: Type.STRING },
                quantity: { type: Type.INTEGER },
                confidence: { type: Type.NUMBER },
                reason: { type: Type.STRING },
              },
              required: ['item_name', 'quantity', 'confidence', 'reason'],
            },
          },
          scene_summary: { type: Type.STRING },
        },
        required: ['detected_waste_items', 'excluded_reusable_gear', 'scene_summary'],
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      detected_waste_items?: Array<Record<string, unknown>>;
      excluded_reusable_gear?: Array<Record<string, unknown>>;
      scene_summary?: unknown;
    };

    const expectedWasteList: ExpectedWasteEntry[] = (parsed.detected_waste_items ?? [])
      .map((row): ExpectedWasteEntry | null => {
        const qty = Math.max(0, Math.round(Number(row.quantity) || 0));
        if (qty <= 0) return null;
        const conf = Math.min(1, Math.max(0, Number(row.confidence) || 0.85));
        return {
          id: String(crypto.randomUUID()),
          category: normalizeWasteCategoryServer(String(row.category ?? 'other_waste')),
          item_label: String(row.item_label ?? 'Kemasan Sekali Pakai').trim().slice(0, 120),
          quantity: qty,
          confidence: Math.round(conf * 100) / 100,
          visual_notes: String(row.visual_notes ?? '').trim().slice(0, 220),
        };
      })
      .filter((x): x is ExpectedWasteEntry => x !== null);

    const excludedGear: ExcludedReusableGear[] = (parsed.excluded_reusable_gear ?? [])
      .map((row): ExcludedReusableGear | null => {
        const qty = Math.max(0, Math.round(Number(row.quantity) || 0));
        if (qty <= 0) return null;
        const conf = Math.min(1, Math.max(0, Number(row.confidence) || 0.85));
        return {
          id: String(crypto.randomUUID()),
          item_name: String(row.item_name ?? 'Perlengkapan Pakai Ulang').trim().slice(0, 120),
          quantity: qty,
          confidence: Math.round(conf * 100) / 100,
          reason: String(row.reason ?? 'Perlengkapan pakai ulang (bukan sampah).')
            .trim()
            .slice(0, 220),
        };
      })
      .filter((x): x is ExcludedReusableGear => x !== null);

    sendJson(res, 200, {
      ok: true,
      engine: `Gemini Multimodal Vision (${modelUsed})`,
      analyzed_at: new Date().toISOString(),
      expected_waste_list: expectedWasteList,
      excluded_reusable_gear: excludedGear,
      scene_summary:
        typeof parsed.scene_summary === 'string' && parsed.scene_summary.trim()
          ? parsed.scene_summary.trim()
          : 'Analisis logistik check-in selesai diproses oleh Gemini Vision.',
    });
  } catch (err) {
    const mapped = mapGeminiErrorResponse(err);
    sendJson(res, mapped.status, {
      ok: false,
      message: mapped.message,
      debugDetail: mapped.debugDetail,
    });
  }
}
