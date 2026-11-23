import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse } from '@google/genai';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { WasteCategoryId } from '../src/types/prototype.ts';

export const GEMINI_VISION_MODEL = 'gemini-4-hydrogen';
export const GEMINI_VISION_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

export const WASTE_CAT_ORDER: WasteCategoryId[] = [
  'plastic_bottle',
  'food_wrapper',
  'metal_can',
  'other_waste',
];

export type ServerlessReq = IncomingMessage & { body?: unknown };
export type ServerlessRes = ServerResponse;

export async function readJsonBody(req: ServerlessReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function sendJson(res: ServerlessRes, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function parseInlineImageDataUrl(
  rawUrl: unknown
): { ok: true; mimeType: string; data: string } | { ok: false; message: string } {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, message: 'Data gambar wajib disertakan.' };
  }
  const match = rawUrl
    .trim()
    .match(/^data:(image\/(?:jpeg|jpg|png|webp|heic|heif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return {
      ok: false,
      message: 'Format gambar harus berupa data URL JPEG, PNG, WEBP, atau HEIC yang valid.',
    };
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64Data = match[2].replace(/\s+/g, '');
  const approxBytes = Math.floor((base64Data.length * 3) / 4);
  if (approxBytes < 32 || approxBytes > 10 * 1024 * 1024) {
    return {
      ok: false,
      message: 'Ukuran gambar harus antara 32 byte hingga 10 MB.',
    };
  }
  return { ok: true, mimeType, data: base64Data };
}

export function parseInlineImageDataUrlList(
  singleRaw: unknown,
  arrayRaw: unknown,
  maxCount = 6
):
  | { ok: true; images: Array<{ mimeType: string; data: string }> }
  | { ok: false; message: string } {
  const candidates: unknown[] = [];
  if (Array.isArray(arrayRaw)) {
    for (const item of arrayRaw) {
      if (typeof item === 'string' && item.trim()) {
        candidates.push(item);
      }
    }
  }
  if (candidates.length === 0 && typeof singleRaw === 'string' && singleRaw.trim()) {
    candidates.push(singleRaw);
  }
  if (candidates.length === 0) {
    return { ok: false, message: 'Minimal satu foto wajib disertakan.' };
  }

  const images: Array<{ mimeType: string; data: string }> = [];
  for (const raw of candidates.slice(0, maxCount)) {
    const parsed = parseInlineImageDataUrl(raw);
    if (!parsed.ok) {
      return parsed;
    }
    images.push({ mimeType: parsed.mimeType, data: parsed.data });
  }
  return { ok: true, images };
}

export function getConfiguredGeminiClient():
  | { ok: true; ai: GoogleGenAI }
  | { ok: false; status: number; message: string } {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      ok: false,
      status: 503,
      message:
        'GEMINI_API_KEY belum dikonfigurasi pada Environment Variables server.',
    };
  }
  return {
    ok: true,
    ai: new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    }),
  };
}

export function isTransientVisionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /503|UNAVAILABLE|high demand|429|RESOURCE_EXHAUSTED|quota|500|INTERNAL|ECONNRESET|ETIMEDOUT|temporarily unavailable/i.test(
    msg
  );
}

export async function generateGeminiVisionWithRetry(
  ai: GoogleGenAI,
  params: {
    contents: { parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> };
    responseSchema: Record<string, unknown>;
  }
): Promise<{ response: GenerateContentResponse; modelUsed: string }> {
  const attempts: Array<{ model: string; delayMs: number; useLowThinking: boolean }> = [
    { model: GEMINI_VISION_MODEL, delayMs: 0, useLowThinking: true },
    { model: GEMINI_VISION_FALLBACK_MODEL, delayMs: 400, useLowThinking: false },
    { model: GEMINI_VISION_FALLBACK_MODEL, delayMs: 1200, useLowThinking: false },
  ];

  let lastError: unknown;
  for (const step of attempts) {
    if (step.delayMs > 0) {
      await new Promise((r) => setTimeout(r, step.delayMs));
    }
    try {
      const response = await ai.models.generateContent({
        model: step.model,
        contents: params.contents,
        config: {
          seed: 42,
          ...(step.useLowThinking
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : { temperature: 0.1 }),
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
        },
      });
      return { response, modelUsed: step.model };
    } catch (err) {
      lastError = err;
      if (!isTransientVisionError(err)) {
        throw err;
      }
    }
  }
  throw lastError;
}

export function mapGeminiErrorResponse(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (/403|PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(msg)) {
    return {
      status: 403,
      message: 'Akses layanan analisis foto ditolak atau kunci API server belum valid.',
    };
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    return {
      status: 429,
      message:
        'Kuota pemindaian otomatis server sedang penuh atau batas harian tercapai. Tunggu beberapa saat lalu ketuk Periksa Ulang, atau tambah item secara manual di bawah.',
    };
  }
  if (isTransientVisionError(err)) {
    return {
      status: 503,
      message:
        'Server analisis foto sedang mengalami lonjakan antrean sementara. Tunggu beberapa detik lalu ketuk Periksa Ulang.',
    };
  }
  if (/404|NOT_FOUND/i.test(msg)) {
    return {
      status: 502,
      message: 'Layanan analisis foto tidak tersedia sementara.',
    };
  }
  return {
    status: 502,
    message: 'Gagal memproses foto. Pastikan foto jelas lalu coba lagi.',
  };
}

export function normalizeWasteCategoryServer(raw: string): WasteCategoryId {
  const clean = raw.trim().toLowerCase();
  if (
    clean === 'plastic_bottle' ||
    clean.includes('bottle') ||
    clean.includes('botol') ||
    clean.includes('kaca') ||
    clean.includes('glass') ||
    clean.includes('beling') ||
    clean.includes('kecap') ||
    clean.includes('sirup')
  ) {
    return 'plastic_bottle';
  }
  if (
    clean === 'food_wrapper' ||
    clean.includes('wrapper') ||
    clean.includes('bungkus') ||
    clean.includes('sachet') ||
    clean.includes('makanan') ||
    clean.includes('kemasan')
  ) {
    return 'food_wrapper';
  }
  if (clean === 'metal_can' || clean.includes('can') || clean.includes('kaleng') || clean.includes('logam')) {
    return 'metal_can';
  }
  return 'other_waste';
}
