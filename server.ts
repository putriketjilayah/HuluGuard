import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_HOTSPOT_CLASSES = new Set([
  'plastik',
  'kertas/kardus',
  'kaca/logam',
  'organik',
  'kain',
  'elektronik',
  'baterai',
  'tisu/popok',
  'lainnya',
]);

const ALLOWED_SEVERITIES = new Set(['ringan', 'sedang', 'parah']);
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 8 * 1024 * 1024; // ~6MB raw image after base64 overhead

interface AnalyzeHotspotBody {
  imageBase64?: unknown;
  mimeType?: unknown;
  consentGranted?: unknown;
  language?: unknown;
}

interface ParsedHotspotGemini {
  kelas_sampah: string[];
  estimasi_volumeLiter: number;
  tingkat_keparahan: 'ringan' | 'sedang' | 'parah';
  confidence: number;
  catatan: string;
}

function validateAndSanitizeGeminiPayload(raw: unknown): ParsedHotspotGemini | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (!Array.isArray(obj.kelas_sampah)) return null;
  const kelas = obj.kelas_sampah
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => ALLOWED_HOTSPOT_CLASSES.has(item));

  const uniqueKelas = Array.from(new Set(kelas));

  if (typeof obj.estimasi_volumeLiter !== 'number' || !Number.isFinite(obj.estimasi_volumeLiter)) {
    return null;
  }
  const volume = Math.max(0, Math.round(obj.estimasi_volumeLiter * 10) / 10);

  if (
    typeof obj.tingkat_keparahan !== 'string' ||
    !ALLOWED_SEVERITIES.has(obj.tingkat_keparahan.trim().toLowerCase())
  ) {
    return null;
  }
  const severity = obj.tingkat_keparahan.trim().toLowerCase() as 'ringan' | 'sedang' | 'parah';

  if (typeof obj.confidence !== 'number' || !Number.isFinite(obj.confidence)) {
    return null;
  }
  const confidence = Math.min(1, Math.max(0, Math.round(obj.confidence * 100) / 100));

  const catatan = typeof obj.catatan === 'string' ? obj.catatan.trim().slice(0, 400) : '';
  if (!catatan) return null;

  return {
    kelas_sampah: confidence === 0 ? [] : uniqueKelas,
    estimasi_volumeLiter: confidence === 0 ? 0 : volume,
    tingkat_keparahan: severity,
    confidence,
    catatan,
  };
}

const ALLOWED_SYNC_STATUSES = new Set([
  'LOCAL_ONLY',
  'PENDING_SYNC',
  'SYNCED',
  'SYNC_FAILED',
  'CONFLICT_REVIEW',
]);

interface ServerStoredExpedition {
  id: string;
  hiker_uuid: string;
  mountain_id: string;
  descent_status: string;
  verification_status: string | null;
  officer_id: string | null;
  points_earned: number;
  updated_at: string;
  version: number;
}

interface ServerStoredHotspot {
  id: string;
  mountain_id: string;
  reporter_hiker_uuid: string;
  tingkat_keparahan: string;
  estimasi_volume_liter: number;
  status: string;
  officer_corrected: boolean;
  officer_id: string | null;
  points_awarded: number;
  updated_at: string;
  version: number;
}

interface ServerStoredProfile {
  id: string;
  hiker_id: string;
  full_name: string;
  preferred_language: string;
  updated_at: string;
  version: number;
}

const syncMemoryStore = {
  processedIdempotencyKeys: new Set<string>(),
  expeditions: new Map<string, ServerStoredExpedition>(),
  hotspots: new Map<string, ServerStoredHotspot>(),
  profiles: new Map<string, ServerStoredProfile>(),
};

function checkServerExpeditionConflict(
  incoming: ServerStoredExpedition,
  existing: ServerStoredExpedition | undefined
): { hasConflict: boolean; reason: string | null } {
  if (!existing) return { hasConflict: false, reason: null };

  const officerLocked =
    existing.verification_status !== null || existing.officer_id !== null;
  const officerChanged =
    existing.verification_status !== incoming.verification_status ||
    existing.officer_id !== incoming.officer_id;
  const staleVersion = incoming.version < existing.version;
  const diverged =
    incoming.version === existing.version &&
    incoming.updated_at !== existing.updated_at;

  if (officerLocked && (officerChanged || staleVersion || diverged)) {
    return {
      hasConflict: true,
      reason: 'Keputusan verifikasi petugas di server dilindungi dari timpa otomatis (CONFLICT_REVIEW).',
    };
  }

  return { hasConflict: false, reason: null };
}

function checkServerHotspotConflict(
  incoming: ServerStoredHotspot,
  existing: ServerStoredHotspot | undefined
): { hasConflict: boolean; reason: string | null } {
  if (!existing) return { hasConflict: false, reason: null };

  const officerLocked = existing.officer_corrected || existing.officer_id !== null;
  const statusDiverged =
    existing.status !== incoming.status || existing.officer_id !== incoming.officer_id;
  const staleOrSameVersionDiverged =
    incoming.version < existing.version ||
    (incoming.version === existing.version && incoming.updated_at !== existing.updated_at);

  if (officerLocked && (statusDiverged || staleOrSameVersionDiverged)) {
    return {
      hasConflict: true,
      reason: 'Keputusan koreksi petugas pada titik sampah dilindungi (CONFLICT_REVIEW).',
    };
  }

  return { hasConflict: false, reason: null };
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProduction = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '10mb' }));

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        error: 'INVALID_REQUEST_JSON',
        message: 'Format JSON permintaan tidak valid.',
      });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const rawKey = process.env.GEMINI_API_KEY?.trim() ?? '';
    const geminiConfigured = Boolean(rawKey && rawKey !== 'MY_GEMINI_API_KEY');
    res.json({
      ok: true,
      service: 'huluguard-server',
      geminiConfigured,
      syncedRecords: {
        profiles: syncMemoryStore.profiles.size,
        expeditions: syncMemoryStore.expeditions.size,
        hotspots: syncMemoryStore.hotspots.size,
      },
    });
  });

  app.post('/api/sync', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawExpeditions = Array.isArray(body.expeditions) ? body.expeditions : [];
    const rawProfiles = Array.isArray(body.profiles) ? body.profiles : [];
    const rawHotspots = Array.isArray(body.hotspots) ? body.hotspots : [];
    const rawQueue = Array.isArray(body.queue) ? body.queue : [];

    const nowIso = new Date().toISOString();
    const expeditionResults: Array<{ id: string; sync_status: 'SYNCED' | 'CONFLICT_REVIEW'; message: string | null }> = [];
    const profileResults: Array<{ id: string; sync_status: 'SYNCED' }> = [];
    const hotspotResults: Array<{ id: string; sync_status: 'SYNCED' | 'CONFLICT_REVIEW'; message: string | null }> = [];
    const queueResults: Array<{ id: string; idempotency_key: string; status: 'SYNCED' | 'CONFLICT_REVIEW'; deduplicated: boolean }> = [];

    for (const rawProf of rawProfiles) {
      if (!rawProf || typeof rawProf !== 'object') continue;
      const p = rawProf as Record<string, unknown>;
      if (typeof p.id !== 'string' || typeof p.hiker_id !== 'string') continue;

      const stored: ServerStoredProfile = {
        id: p.id,
        hiker_id: p.hiker_id,
        full_name: typeof p.full_name === 'string' ? p.full_name.slice(0, 120) : '',
        preferred_language: typeof p.preferred_language === 'string' ? p.preferred_language : 'id-ID',
        updated_at: typeof p.updated_at === 'string' ? p.updated_at : nowIso,
        version: typeof p.version === 'number' && Number.isFinite(p.version) ? p.version : 1,
      };
      syncMemoryStore.profiles.set(stored.id, stored);
      profileResults.push({ id: stored.id, sync_status: 'SYNCED' });
    }

    for (const rawExp of rawExpeditions) {
      if (!rawExp || typeof rawExp !== 'object') continue;
      const e = rawExp as Record<string, unknown>;
      if (typeof e.id !== 'string' || typeof e.mountain_id !== 'string') continue;

      const incomingStatus = typeof e.sync_status === 'string' && ALLOWED_SYNC_STATUSES.has(e.sync_status)
        ? e.sync_status
        : 'PENDING_SYNC';

      if (incomingStatus === 'CONFLICT_REVIEW') {
        expeditionResults.push({
          id: e.id,
          sync_status: 'CONFLICT_REVIEW',
          message: 'Konflik verifikasi petugas tetap ditandai untuk tinjauan manual.',
        });
        continue;
      }

      const incoming: ServerStoredExpedition = {
        id: e.id,
        hiker_uuid: typeof e.hiker_uuid === 'string' ? e.hiker_uuid : '',
        mountain_id: e.mountain_id,
        descent_status: typeof e.descent_status === 'string' ? e.descent_status : 'NOT_STARTED',
        verification_status: typeof e.verification_status === 'string' ? e.verification_status : null,
        officer_id: typeof e.officer_id === 'string' ? e.officer_id : null,
        points_earned: typeof e.points_earned === 'number' && Number.isFinite(e.points_earned) ? e.points_earned : 0,
        updated_at: typeof e.updated_at === 'string' ? e.updated_at : nowIso,
        version: typeof e.version === 'number' && Number.isFinite(e.version) ? e.version : 1,
      };

      const existing = syncMemoryStore.expeditions.get(incoming.id);
      const conflict = checkServerExpeditionConflict(incoming, existing);
      if (conflict.hasConflict) {
        expeditionResults.push({
          id: incoming.id,
          sync_status: 'CONFLICT_REVIEW',
          message: conflict.reason,
        });
      } else {
        syncMemoryStore.expeditions.set(incoming.id, incoming);
        expeditionResults.push({
          id: incoming.id,
          sync_status: 'SYNCED',
          message: null,
        });
      }
    }

    for (const rawSpot of rawHotspots) {
      if (!rawSpot || typeof rawSpot !== 'object') continue;
      const s = rawSpot as Record<string, unknown>;
      if (typeof s.id !== 'string' || typeof s.mountain_id !== 'string') continue;

      const incoming: ServerStoredHotspot = {
        id: s.id,
        mountain_id: s.mountain_id,
        reporter_hiker_uuid: typeof s.reporter_hiker_uuid === 'string' ? s.reporter_hiker_uuid : '',
        tingkat_keparahan: typeof s.tingkat_keparahan === 'string' ? s.tingkat_keparahan : 'sedang',
        estimasi_volume_liter:
          typeof s.estimasi_volume_liter === 'number' && Number.isFinite(s.estimasi_volume_liter)
            ? s.estimasi_volume_liter
            : 0,
        status: typeof s.status === 'string' ? s.status : 'dilaporkan',
        officer_corrected: Boolean(s.officer_corrected),
        officer_id: typeof s.officer_id === 'string' ? s.officer_id : null,
        points_awarded:
          typeof s.points_awarded === 'number' && Number.isFinite(s.points_awarded)
            ? s.points_awarded
            : 0,
        updated_at: typeof s.updated_at === 'string' ? s.updated_at : nowIso,
        version: typeof s.version === 'number' && Number.isFinite(s.version) ? s.version : 1,
      };

      const existing = syncMemoryStore.hotspots.get(incoming.id);
      const conflict = checkServerHotspotConflict(incoming, existing);
      if (conflict.hasConflict) {
        hotspotResults.push({
          id: incoming.id,
          sync_status: 'CONFLICT_REVIEW',
          message: conflict.reason,
        });
      } else {
        syncMemoryStore.hotspots.set(incoming.id, incoming);
        hotspotResults.push({
          id: incoming.id,
          sync_status: 'SYNCED',
          message: null,
        });
      }
    }

    for (const rawItem of rawQueue) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const q = rawItem as Record<string, unknown>;
      if (typeof q.id !== 'string' || typeof q.idempotency_key !== 'string') continue;
      const recordId = typeof q.record_id === 'string' ? q.record_id : '';

      const deduplicated = syncMemoryStore.processedIdempotencyKeys.has(q.idempotency_key);
      const expConflict = expeditionResults.some(
        (r) => r.id === recordId && r.sync_status === 'CONFLICT_REVIEW'
      );
      const spotConflict = hotspotResults.some(
        (r) => r.id === recordId && r.sync_status === 'CONFLICT_REVIEW'
      );
      const finalStatus = expConflict || spotConflict ? 'CONFLICT_REVIEW' : 'SYNCED';

      if (!expConflict && !spotConflict) {
        syncMemoryStore.processedIdempotencyKeys.add(q.idempotency_key);
      }

      queueResults.push({
        id: q.id,
        idempotency_key: q.idempotency_key,
        status: finalStatus,
        deduplicated,
      });
    }

    res.json({
      ok: true,
      synced_at: nowIso,
      expeditionResults,
      profileResults,
      hotspotResults,
      queueResults,
    });
  });

  app.get('/api/mountains/summary', (_req: Request, res: Response) => {
    const byMountain = new Map<
      string,
      {
        mountain_id: string;
        total_expeditions: number;
        verified_descents: number;
        hotspot_total: number;
        hotspot_cleaned: number;
        severe_active_count: number;
        estimated_volume_liter: number;
      }
    >();

    const ensure = (mountainId: string) => {
      const existing = byMountain.get(mountainId);
      if (existing) return existing;
      const created = {
        mountain_id: mountainId,
        total_expeditions: 0,
        verified_descents: 0,
        hotspot_total: 0,
        hotspot_cleaned: 0,
        severe_active_count: 0,
        estimated_volume_liter: 0,
      };
      byMountain.set(mountainId, created);
      return created;
    };

    for (const exp of syncMemoryStore.expeditions.values()) {
      const m = ensure(exp.mountain_id);
      m.total_expeditions += 1;
      if (exp.descent_status === 'VERIFIED_DESCENT') {
        m.verified_descents += 1;
      }
    }

    for (const hs of syncMemoryStore.hotspots.values()) {
      const m = ensure(hs.mountain_id);
      m.hotspot_total += 1;
      m.estimated_volume_liter =
        Math.round((m.estimated_volume_liter + hs.estimasi_volume_liter) * 10) / 10;
      if (hs.status === 'bersih') {
        m.hotspot_cleaned += 1;
      } else if (hs.tingkat_keparahan === 'parah') {
        m.severe_active_count += 1;
      }
    }

    res.json({
      ok: true,
      generated_at: new Date().toISOString(),
      mountains: Array.from(byMountain.values()),
    });
  });

  app.post('/api/ai/analyze-hotspot', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as AnalyzeHotspotBody;

    // Privacy gate: explicit user consent is mandatory before forwarding photo to Gemini
    if (body.consentGranted !== true) {
      res.status(400).json({
        error: 'CONSENT_REQUIRED',
        message:
          'Persetujuan eksplisit pengguna wajib diberikan di UI sebelum foto dikirim ke Gemini API.',
      });
      return;
    }

    if (typeof body.mimeType !== 'string' || !ALLOWED_MIME_TYPES.has(body.mimeType)) {
      res.status(400).json({
        error: 'INVALID_IMAGE_MIME',
        message: 'Format foto harus JPEG, PNG, atau WebP.',
      });
      return;
    }

    if (
      typeof body.imageBase64 !== 'string' ||
      body.imageBase64.length < 32 ||
      body.imageBase64.length > MAX_BASE64_LENGTH
    ) {
      res.status(400).json({
        error: 'INVALID_IMAGE_PAYLOAD',
        message: 'Ukuran foto tidak valid atau melebihi batas kompresi 6 MB.',
      });
      return;
    }

    // Strip optional data URL prefix and never accept/forward GPS coordinates to Gemini
    const cleanBase64 = body.imageBase64.replace(/^data:[^;]+;base64,/, '').trim();
    const responseLanguage = body.language === 'en' ? 'English' : 'Bahasa Indonesia';

    const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'GEMINI_NOT_CONFIGURED',
        message:
          'GEMINI_API_KEY belum tersedia di server. Gunakan deteksi offline perangkat atau laporkan tanpa deteksi.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const prompt = [
        'Kamu adalah asisten verifikasi awal titik sampah jalur pendakian gunung dan area hulu sungai di Indonesia.',
        'Analisis foto berikut untuk memperkirakan jenis sampah, perkiraan volume dalam liter, dan tingkat keparahan.',
        'Gunakan HANYA 9 kelas berikut pada field kelas_sampah: plastik, kertas/kardus, kaca/logam, organik, kain, elektronik, baterai, tisu/popok, lainnya.',
        'Gunakan tingkat_keparahan salah satu dari: ringan, sedang, parah.',
        'ATURAN KETAT: Jika foto terlalu buram, gelap, atau tidak ada sampah terlihat, WAJIB kembalikan confidence: 0, kelas_sampah: [], estimasi_volumeLiter: 0, tingkat_keparahan: "ringan", dan tuliskan alasannya di catatan. Jangan pernah memaksakan klasifikasi.',
        `Tulis field catatan secara singkat dan jelas dalam ${responseLanguage} (maksimal 200 karakter).`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: body.mimeType,
                  data: cleanBase64,
                },
              },
            ],
          },
        ],
        config: {
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              kelas_sampah: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              estimasi_volumeLiter: {
                type: Type.NUMBER,
              },
              tingkat_keparahan: {
                type: Type.STRING,
              },
              confidence: {
                type: Type.NUMBER,
              },
              catatan: {
                type: Type.STRING,
              },
            },
            required: [
              'kelas_sampah',
              'estimasi_volumeLiter',
              'tingkat_keparahan',
              'confidence',
              'catatan',
            ],
          },
        },
      });

      const text = response.text;
      if (!text) {
        res.status(502).json({
          error: 'INVALID_GEMINI_RESPONSE',
          message: 'Respons Gemini kosong atau tidak terbaca.',
        });
        return;
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(text);
      } catch {
        res.status(502).json({
          error: 'INVALID_GEMINI_RESPONSE',
          message: 'Respons Gemini bukan JSON valid.',
        });
        return;
      }

      const validated = validateAndSanitizeGeminiPayload(parsedJson);
      if (!validated) {
        res.status(502).json({
          error: 'INVALID_GEMINI_RESPONSE',
          message: 'Struktur JSON Gemini tidak sesuai skema yang diwajibkan.',
        });
        return;
      }

      res.json({
        ...validated,
        sumber: 'gemini',
        perlu_verifikasi_online: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghubungi layanan Gemini.';
      res.status(502).json({
        error: 'GEMINI_UPSTREAM_FAILED',
        message: `Gagal menganalisis foto via Gemini: ${msg}`,
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HuluGuard server running at http://0.0.0.0:${PORT}`);
  });
}

void startServer();
