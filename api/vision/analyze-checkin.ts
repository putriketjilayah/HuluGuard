import { ThinkingLevel, Type } from '@google/genai';
import crypto from 'node:crypto';
import type { ExcludedReusableGear, ExpectedWasteEntry } from '../../src/types/prototype.ts';
import {
  GEMINI_VISION_MODEL,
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
  const parsedImage = parseInlineImageDataUrl(body.imageDataUrl);
  if (!parsedImage.ok) {
    sendJson(res, 400, { ok: false, message: parsedImage.message });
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
    'Kamu adalah sistem Computer Vision HuluGuard di pos registrasi pendakian gunung Indonesia.',
    'Tugasmu menganalisis foto barang bawaan / logistik pendaki saat CHECK-IN sebelum mendaki.',
    groupName ? `Kelompok: ${groupName}.` : '',
    mountainName ? `Gunung/Jalur: ${mountainName}.` : '',
    'Aturan pengelompokan WAJIB:',
    '1. Kelompokkan semua kemasan sekali pakai & potensi sampah yang wajib dibawa turun ke dalam TEPAT 4 kategori berikut:',
    '   - "plastic_bottle": botol plastik air mineral, minuman isotonik, botol PET sekali pakai.',
    '   - "food_wrapper": bungkus makanan, mi instan, snack, sachet kopi/minuman, bungkus plastik sekali pakai.',
    '   - "metal_can": kaleng makanan/minuman (sarden, kornet, susu kaleng, minuman kaleng).',
    '   - "other_waste": sampah/kemasan sekali pakai lainnya (tisu basah kemasan, tabung gas portabel sekali pakai, baterai, kotak karton makanan/minuman).',
    '2. Pisahkan seluruh perlengkapan PAKAI ULANG (reusable gear) ke dalam array "excluded_reusable_gear", misalnya: tumbler, botol minum stainless/reusable, kotak makan reusable, alat masak/nesting, sendok/garpu logam, kompor. JANGAN masukkan barang pakai ulang ke daftar sampah wajib turun.',
    '3. Berikan confidence score realistis (0.0 sampai 1.0) dan visual_notes singkat berbahasa Indonesia untuk setiap item.',
    '4. Hanya laporkan item yang benar-benar terlihat di foto; jangan mengarang item yang tidak ada.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const response = await clientCheck.ai.models.generateContent({
      model: GEMINI_VISION_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: parsedImage.mimeType,
              data: parsedImage.data,
            },
          },
          { text: promptText },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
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
      engine: 'Gemini Multimodal Vision (gemini-4-hydrogen)',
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
    sendJson(res, mapped.status, { ok: false, message: mapped.message });
  }
}
