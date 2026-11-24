import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse } from '@google/genai';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { WasteCategoryId } from '../src/types/prototype.ts';

export const GEMINI_VISION_MODEL = 'gemini-4-hydrogen';
export const GEMINI_VISION_FALLBACK_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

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
  return /503|UNAVAILABLE|high demand|429|RESOURCE_EXHAUSTED|quota|500|INTERNAL|ECONNRESET|ETIMEDOUT|fetch failed|temporarily unavailable|TIMEOUT/i.test(
    msg
  );
}

export function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg);
}

export function isRetryableOrFallbackModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return isTransientVisionError(err) || /404|NOT_FOUND/i.test(msg);
}

async function callVisionWithTimeout(
  ai: GoogleGenAI,
  modelName: string,
  contents: { parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> },
  responseSchema: Record<string, unknown>,
  timeoutMs: number
): Promise<GenerateContentResponse> {
  const isGemini4 = modelName.startsWith('gemini-4-');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const apiPromise = ai.models.generateContent({
      model: modelName,
      contents,
      config: {
        seed: 42,
        responseMimeType: 'application/json',
        responseSchema,
        ...(isGemini4 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
      },
    });
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`VISION_TIMEOUT after ${timeoutMs}ms`));
      }, timeoutMs);
    });
    return await Promise.race([apiPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Calls active gemini-4-hydrogen once (11s timeout guard) and immediately falls back
 * to gemini-3.1-flash-lite without hammering rate limits or exceeding serverless timeouts.
 */
export async function generateGeminiVisionWithRetry(
  ai: GoogleGenAI,
  params: {
    contents: { parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> };
    responseSchema: Record<string, unknown>;
  }
): Promise<{ response: GenerateContentResponse; modelUsed: string }> {
  let lastError: unknown;
  const modelErrors: string[] = [];

  for (let mIdx = 0; mIdx < GEMINI_VISION_FALLBACK_MODELS.length; mIdx += 1) {
    const modelName = GEMINI_VISION_FALLBACK_MODELS[mIdx];
    const isFinalFallbackModel = mIdx === GEMINI_VISION_FALLBACK_MODELS.length - 1;
    const maxAttempts = isFinalFallbackModel ? 2 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, 600));
      }
      try {
        const response = await callVisionWithTimeout(
          ai,
          modelName,
          params.contents,
          params.responseSchema,
          attempt === 0 ? 11000 : 8500
        );
        return { response, modelUsed: modelName };
      } catch (err) {
        lastError = err;
        const errMsg = err instanceof Error ? err.message : String(err);
        const summary = `${modelName}#${attempt + 1}: ${errMsg.replace(/\s+/g, ' ').slice(0, 140)}`;
        modelErrors.push(summary);
        console.error(`[HuluGuard Gemini Vision] ${summary}`);
        if (/404|NOT_FOUND/i.test(errMsg) || isQuotaExceededError(err)) {
          break;
        }
        if (!isRetryableOrFallbackModelError(err)) {
          throw err;
        }
      }
    }
  }
  if (lastError instanceof Error) {
    (lastError as Error & { modelErrors?: string[] }).modelErrors = modelErrors;
  }
  throw lastError;
}

export function mapGeminiErrorResponse(err: unknown): {
  status: number;
  message: string;
  debugDetail: string;
} {
  const rawMsg = err instanceof Error ? err.message : String(err);
  const modelErrors =
    err instanceof Error && Array.isArray((err as Error & { modelErrors?: string[] }).modelErrors)
      ? (err as Error & { modelErrors?: string[] }).modelErrors!.join(' | ').slice(0, 800)
      : '';
  const debugDetail =
    modelErrors || `${GEMINI_VISION_MODEL}: ${rawMsg.replace(/\s+/g, ' ').slice(0, 240)}`;
  const combined = `${rawMsg} ${modelErrors}`;

  if (/403|PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(combined)) {
    return {
      status: 403,
      message: 'Akses layanan analisis foto ditolak atau kunci API server belum valid.',
      debugDetail,
    };
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(combined)) {
    return {
      status: 429,
      message:
        'Kuota permintaan pemindaian AI sementara penuh. Tunggu sebentar lalu ketuk Periksa Ulang, atau tambah item manual di bawah.',
      debugDetail,
    };
  }
  if (isTransientVisionError(err) || /503|UNAVAILABLE|high demand|TIMEOUT/i.test(combined)) {
    return {
      status: 503,
      message:
        'Server analisis foto sedang padat sementara. Ketuk Periksa Ulang beberapa detik lagi, atau lanjutkan input item manual di bawah.',
      debugDetail,
    };
  }
  if (/404|NOT_FOUND/i.test(combined)) {
    return {
      status: 502,
      message: 'Layanan analisis foto tidak tersedia sementara. Silakan input item manual di bawah.',
      debugDetail,
    };
  }
  return {
    status: 502,
    message: 'Gagal memproses foto otomatis. Kamu tetap dapat menambah atau mengoreksi item di bawah.',
    debugDetail,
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
