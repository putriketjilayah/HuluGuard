import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOUNTAIN_REGISTRY } from './src/constants/mountains.ts';
import type {
  MountainCatalogAuditEntry,
  MountainRegistry,
  OfficerRoleLevel,
  OfficerSession,
  TrailOperationalStatus,
  TrailRegistry,
} from './src/types/huluguard.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STORE_DIR = path.resolve(__dirname, '.data');
const STORE_FILE = path.resolve(STORE_DIR, 'huluguard-store.json');

interface OfficerPreset {
  officer_id: string;
  officer_name: string;
  post_name: string;
  role_level: OfficerRoleLevel;
}

const OFFICER_PRESETS: OfficerPreset[] = [
  {
    officer_id: 'PTG-04',
    officer_name: 'Surya Handoko',
    post_name: 'Pos Cibodas',
    role_level: 'petugas',
  },
  {
    officer_id: 'PTG-02',
    officer_name: 'Bima Wijaya',
    post_name: 'Pos Camp David',
    role_level: 'petugas',
  },
  {
    officer_id: 'PTG-01',
    officer_name: 'Dian Lestari',
    post_name: 'Pos Cidahu',
    role_level: 'petugas',
  },
  {
    officer_id: 'ADM-01',
    officer_name: 'Koordinator Hulu Nasional',
    post_name: 'Pusat Kendali HuluGuard',
    role_level: 'admin',
  },
];

interface ScryptHashRecord {
  salt: string;
  hash: string;
}

interface ServerStoredExpedition {
  id: string;
  hiker_uuid: string;
  mountain_id: string;
  trail_id?: string;
  checkin_status?: string;
  descent_status: string;
  verification_status: string | null;
  officer_id: string | null;
  points_earned: number;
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

interface TrailStatusOverride {
  mountain_id: string;
  trail_id: string;
  operational_status: TrailOperationalStatus;
  updated_at: string;
  updated_by_officer_id: string;
}

interface PersistedServerStore {
  processedIdempotencyKeys: string[];
  expeditions: Record<string, ServerStoredExpedition>;
  profiles: Record<string, ServerStoredProfile>;
  hikerCredentials: Record<string, ScryptHashRecord>;
  officerCredentialHash: ScryptHashRecord | null;
  catalogOverrides: Record<string, TrailStatusOverride>;
  catalogExtraMountains: MountainRegistry[];
  catalogAudits: MountainCatalogAuditEntry[];
}

interface OfficerTokenEntry {
  token: string;
  session: OfficerSession;
  expiresAtMs: number;
}

interface HikerTokenEntry {
  token: string;
  hikerUuid: string;
  hikerId: string;
  expiresAtMs: number;
}

const ALLOWED_SYNC_STATUSES = new Set([
  'LOCAL_ONLY',
  'PENDING_SYNC',
  'SYNCED',
  'SYNC_FAILED',
  'CONFLICT_REVIEW',
]);

const ALLOWED_TRAIL_STATUSES = new Set<TrailOperationalStatus>([
  'OPEN',
  'CLOSED',
  'TEMPORARILY_CLOSED',
  'UNKNOWN',
]);

function hashSecretScrypt(secret: string): ScryptHashRecord {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifySecretScrypt(secret: string, record: ScryptHashRecord): boolean {
  try {
    const derived = crypto.scryptSync(secret, record.salt, 64);
    const stored = Buffer.from(record.hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function timingSafeComparePlain(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function loadStoreFromDisk(): PersistedServerStore {
  const empty: PersistedServerStore = {
    processedIdempotencyKeys: [],
    expeditions: {},
    profiles: {},
    hikerCredentials: {},
    officerCredentialHash: null,
    catalogOverrides: {},
    catalogExtraMountains: [],
    catalogAudits: [],
  };

  try {
    if (!fs.existsSync(STORE_FILE)) {
      return empty;
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedServerStore>;
    return {
      processedIdempotencyKeys: Array.isArray(parsed.processedIdempotencyKeys)
        ? parsed.processedIdempotencyKeys
        : [],
      expeditions: parsed.expeditions && typeof parsed.expeditions === 'object' ? parsed.expeditions : {},
      profiles: parsed.profiles && typeof parsed.profiles === 'object' ? parsed.profiles : {},
      hikerCredentials:
        parsed.hikerCredentials && typeof parsed.hikerCredentials === 'object'
          ? parsed.hikerCredentials
          : {},
      officerCredentialHash: parsed.officerCredentialHash ?? null,
      catalogOverrides:
        parsed.catalogOverrides && typeof parsed.catalogOverrides === 'object'
          ? parsed.catalogOverrides
          : {},
      catalogExtraMountains: Array.isArray(parsed.catalogExtraMountains)
        ? parsed.catalogExtraMountains
        : [],
      catalogAudits: Array.isArray(parsed.catalogAudits) ? parsed.catalogAudits : [],
    };
  } catch {
    return empty;
  }
}

const persistedStore: PersistedServerStore = loadStoreFromDisk();
const processedIdemSet = new Set<string>(persistedStore.processedIdempotencyKeys);
const officerTokens = new Map<string, OfficerTokenEntry>();
const hikerTokens = new Map<string, HikerTokenEntry>();

function flushStoreToDisk() {
  try {
    if (!fs.existsSync(STORE_DIR)) {
      fs.mkdirSync(STORE_DIR, { recursive: true });
    }
    persistedStore.processedIdempotencyKeys = Array.from(processedIdemSet).slice(-5000);
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(persistedStore, null, 2), 'utf8');
    fs.renameSync(tmpFile, STORE_FILE);
  } catch (err) {
    console.error('Failed to persist server store:', err);
  }
}

function getMergedMountainCatalog(): MountainRegistry[] {
  const byId = new Map<string, MountainRegistry>();
  for (const m of MOUNTAIN_REGISTRY) {
    byId.set(m.id, { ...m, trails: m.trails.map((t) => ({ ...t })) });
  }
  for (const extra of persistedStore.catalogExtraMountains) {
    if (!extra || typeof extra.id !== 'string') continue;
    const existing = byId.get(extra.id);
    if (!existing) {
      byId.set(extra.id, { ...extra, trails: extra.trails.map((t) => ({ ...t })) });
    } else {
      const trailMap = new Map(existing.trails.map((t) => [t.id, t]));
      for (const tr of extra.trails ?? []) {
        trailMap.set(tr.id, { ...tr, mountain_id: extra.id });
      }
      byId.set(extra.id, {
        ...existing,
        ...extra,
        trails: Array.from(trailMap.values()),
      });
    }
  }

  return Array.from(byId.values()).map((m) => ({
    ...m,
    trails: m.trails.map((tr) => {
      const override = persistedStore.catalogOverrides[`${m.id}:${tr.id}`];
      if (!override) return tr;
      return {
        ...tr,
        operational_status: override.operational_status,
        trail_status: override.operational_status === 'OPEN' ? ('OPEN' as const) : ('CLOSED' as const),
        status_updated_at: override.updated_at,
        last_verified_at: override.updated_at,
        data_verified: true,
      };
    }),
  }));
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function resolveOfficerFromToken(token: string | null): OfficerTokenEntry | null {
  if (!token) return null;
  const entry = officerTokens.get(token);
  if (!entry) return null;
  if (entry.expiresAtMs <= Date.now()) {
    officerTokens.delete(token);
    return null;
  }
  return entry;
}

function resolveHikerFromToken(token: string | null): HikerTokenEntry | null {
  if (!token) return null;
  const entry = hikerTokens.get(token);
  if (!entry) return null;
  if (entry.expiresAtMs <= Date.now()) {
    hikerTokens.delete(token);
    return null;
  }
  return entry;
}

function isOfficerAuthInitialized(): boolean {
  const envPass = process.env.OFFICER_PASSCODE?.trim() ?? '';
  return Boolean(envPass || persistedStore.officerCredentialHash);
}

function checkOfficerPasscode(passcode: string): boolean {
  const envPass = process.env.OFFICER_PASSCODE?.trim() ?? '';
  if (envPass) {
    return timingSafeComparePlain(passcode, envPass);
  }
  if (persistedStore.officerCredentialHash) {
    return verifySecretScrypt(passcode, persistedStore.officerCredentialHash);
  }
  return false;
}

function issueOfficerToken(preset: OfficerPreset): OfficerTokenEntry {
  const token = crypto.randomBytes(32).toString('hex');
  const nowMs = Date.now();
  const expiresAtMs = nowMs + 8 * 60 * 60 * 1000;
  const entry: OfficerTokenEntry = {
    token,
    expiresAtMs,
    session: {
      officer_id: preset.officer_id,
      officer_name: preset.officer_name,
      post_name: preset.post_name,
      role_level: preset.role_level,
      authenticated_at: new Date(nowMs).toISOString(),
      expires_at: new Date(expiresAtMs).toISOString(),
      is_demo: !process.env.OFFICER_PASSCODE,
    },
  };
  officerTokens.set(token, entry);
  return entry;
}

function issueHikerToken(hikerUuid: string, hikerId: string): HikerTokenEntry {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAtMs = Date.now() + 24 * 60 * 60 * 1000;
  const entry: HikerTokenEntry = {
    token,
    hikerUuid,
    hikerId,
    expiresAtMs,
  };
  hikerTokens.set(token, entry);
  return entry;
}

function checkServerExpeditionConflict(
  incoming: ServerStoredExpedition,
  existing: ServerStoredExpedition | undefined,
  allowOfficerRevision: boolean
): { hasConflict: boolean; reason: string | null } {
  if (!existing) return { hasConflict: false, reason: null };

  if (allowOfficerRevision && incoming.version > existing.version) {
    return { hasConflict: false, reason: null };
  }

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
      reason:
        'Keputusan verifikasi petugas di server dilindungi dari timpa otomatis (CONFLICT_REVIEW).',
    };
  }

  return { hasConflict: false, reason: null };
}

function sanitizeIncomingMountains(raw: unknown): {
  ok: boolean;
  items: MountainRegistry[];
  message?: string;
} {
  if (!Array.isArray(raw) || raw.length === 0) {
    return {
      ok: false,
      items: [],
      message: 'Payload impor harus berupa array gunung yang tidak kosong.',
    };
  }
  const items: MountainRegistry[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      return { ok: false, items: [], message: 'Objek gunung tidak valid.' };
    }
    const obj = entry as Record<string, unknown>;
    if (
      typeof obj.id !== 'string' ||
      typeof obj.mountain_name !== 'string' ||
      typeof obj.province !== 'string' ||
      !Array.isArray(obj.trails)
    ) {
      return {
        ok: false,
        items: [],
        message: 'Setiap gunung wajib memiliki id, mountain_name, province, dan trails.',
      };
    }

    const trails: TrailRegistry[] = [];
    for (const tr of obj.trails) {
      if (!tr || typeof tr !== 'object') continue;
      const t = tr as Record<string, unknown>;
      if (typeof t.id !== 'string' || typeof t.trail_name !== 'string') continue;
      const opStatus: TrailOperationalStatus =
        typeof t.operational_status === 'string' &&
        ALLOWED_TRAIL_STATUSES.has(t.operational_status as TrailOperationalStatus)
          ? (t.operational_status as TrailOperationalStatus)
          : 'UNKNOWN';

      trails.push({
        id: t.id.trim().slice(0, 80),
        mountain_id: obj.id.trim().slice(0, 80),
        trail_name: t.trail_name.trim().slice(0, 120),
        basecamp_name:
          typeof t.basecamp_name === 'string' ? t.basecamp_name.trim().slice(0, 120) : t.trail_name.trim(),
        starting_location:
          typeof t.starting_location === 'string'
            ? t.starting_location.trim().slice(0, 160)
            : obj.province.trim(),
        post_name:
          typeof t.post_name === 'string' ? t.post_name.trim().slice(0, 120) : t.trail_name.trim(),
        latitude: typeof t.latitude === 'number' && Number.isFinite(t.latitude) ? t.latitude : null,
        longitude: typeof t.longitude === 'number' && Number.isFinite(t.longitude) ? t.longitude : null,
        managing_authority:
          typeof t.managing_authority === 'string'
            ? t.managing_authority.trim().slice(0, 160)
            : typeof obj.managing_authority === 'string'
            ? obj.managing_authority.trim().slice(0, 160)
            : 'Belum Terverifikasi',
        operational_status: opStatus,
        trail_status: opStatus === 'OPEN' ? 'OPEN' : 'CLOSED',
        status_updated_at:
          typeof t.status_updated_at === 'string' ? t.status_updated_at : new Date().toISOString(),
        source_url:
          typeof t.source_url === 'string'
            ? t.source_url.trim().slice(0, 300)
            : typeof obj.source_url === 'string'
            ? obj.source_url.trim().slice(0, 300)
            : '',
        last_verified_at:
          typeof t.last_verified_at === 'string' ? t.last_verified_at : new Date().toISOString(),
        data_verified: Boolean(t.data_verified),
      });
    }

    const elev =
      typeof obj.elevation_masl === 'number' && Number.isFinite(obj.elevation_masl)
        ? obj.elevation_masl
        : typeof obj.elevation_m === 'number' && Number.isFinite(obj.elevation_m)
        ? obj.elevation_m
        : 0;

    items.push({
      id: obj.id.trim().slice(0, 80),
      mountain_name: obj.mountain_name.trim().slice(0, 120),
      alternative_names: Array.isArray(obj.alternative_names)
        ? obj.alternative_names
            .filter((x): x is string => typeof x === 'string')
            .map((x) => x.trim().slice(0, 80))
        : [],
      island:
        typeof obj.island === 'string'
          ? (obj.island as MountainRegistry['island'])
          : 'Jawa',
      province: obj.province.trim().slice(0, 80),
      regency: typeof obj.regency === 'string' ? obj.regency.trim().slice(0, 120) : obj.province.trim(),
      country: 'Indonesia',
      elevation_masl: elev,
      elevation_m: elev,
      managing_authority:
        typeof obj.managing_authority === 'string'
          ? obj.managing_authority.trim().slice(0, 160)
          : 'Belum Terverifikasi',
      mountain_status:
        obj.mountain_status === 'CLOSED' ||
        obj.mountain_status === 'MAINTENANCE' ||
        obj.mountain_status === 'UNKNOWN'
          ? obj.mountain_status
          : 'ACTIVE',
      source_url: typeof obj.source_url === 'string' ? obj.source_url.trim().slice(0, 300) : '',
      last_verified_at:
        typeof obj.last_verified_at === 'string' ? obj.last_verified_at : new Date().toISOString(),
      data_verified: Boolean(obj.data_verified),
      trails,
    });
  }
  return { ok: true, items };
}

function requireOfficerAuth(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const token = extractBearerToken(req);
  const entry = resolveOfficerFromToken(token);
  if (!entry) {
    res.status(401).json({
      ok: false,
      error: 'OFFICER_UNAUTHORIZED',
      message: 'Akses ditolak. Login akun Petugas terotorisasi wajib dilakukan.',
    });
    return;
  }
  (req as Request & { officerSession?: OfficerSession }).officerSession = entry.session;
  next();
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProduction = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '4mb' }));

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
    res.json({
      ok: true,
      service: 'huluguard-server',
      isDemoMode: true,
      officerInitialized: isOfficerAuthInitialized(),
      syncedRecords: {
        profiles: Object.keys(persistedStore.profiles).length,
        expeditions: Object.keys(persistedStore.expeditions).length,
        mountains: getMergedMountainCatalog().length,
      },
    });
  });

  // ---------------------------------------------------------------------------
  // Officer Authentication & Session Management
  // ---------------------------------------------------------------------------
  app.get('/api/auth/officer/status', (_req: Request, res: Response) => {
    const initialized = isOfficerAuthInitialized();
    const envConfigured = Boolean(process.env.OFFICER_PASSCODE?.trim());
    res.json({
      ok: true,
      initialized,
      needsBootstrap: !initialized && !envConfigured,
      isDemoMode: true,
      presets: OFFICER_PRESETS,
    });
  });

  app.post('/api/auth/officer/bootstrap', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const envPass = process.env.OFFICER_PASSCODE?.trim() ?? '';
    if (envPass || persistedStore.officerCredentialHash) {
      res.status(403).json({
        ok: false,
        error: 'ALREADY_INITIALIZED',
        message: 'Passcode petugas sudah dikonfigurasi di server.',
      });
      return;
    }

    const officerId = typeof body.officerId === 'string' ? body.officerId.trim() : '';
    const passcode = typeof body.passcode === 'string' ? body.passcode : '';
    const preset = OFFICER_PRESETS.find((p) => p.officer_id === officerId);
    if (!preset) {
      res.status(400).json({
        ok: false,
        error: 'INVALID_OFFICER_ID',
        message: 'Pilih ID Petugas resmi yang terdaftar.',
      });
      return;
    }

    if (passcode.trim().length < 6 || passcode.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'WEAK_PASSCODE',
        message: 'Passcode petugas minimal 6 karakter.',
      });
      return;
    }

    persistedStore.officerCredentialHash = hashSecretScrypt(passcode);
    flushStoreToDisk();

    const issued = issueOfficerToken(preset);
    res.json({
      ok: true,
      token: issued.token,
      session: issued.session,
    });
  });

  app.post('/api/auth/officer/login', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const officerId = typeof body.officerId === 'string' ? body.officerId.trim() : '';
    const passcode = typeof body.passcode === 'string' ? body.passcode : '';

    if (!isOfficerAuthInitialized()) {
      res.status(409).json({
        ok: false,
        error: 'OFFICER_NOT_INITIALIZED',
        message: 'Passcode petugas belum diatur. Gunakan pengaturan awal petugas.',
      });
      return;
    }

    const preset = OFFICER_PRESETS.find((p) => p.officer_id === officerId);
    if (!preset || !passcode || !checkOfficerPasscode(passcode)) {
      res.status(401).json({
        ok: false,
        error: 'INVALID_CREDENTIALS',
        message: 'ID Petugas atau passcode salah. Akses ditolak.',
      });
      return;
    }

    const issued = issueOfficerToken(preset);
    res.json({
      ok: true,
      token: issued.token,
      session: issued.session,
    });
  });

  app.get('/api/auth/officer/session', (req: Request, res: Response) => {
    const entry = resolveOfficerFromToken(extractBearerToken(req));
    if (!entry) {
      res.status(401).json({
        ok: false,
        error: 'OFFICER_UNAUTHORIZED',
        message: 'Sesi petugas tidak aktif atau kedaluwarsa.',
      });
      return;
    }
    res.json({ ok: true, session: entry.session });
  });

  app.post('/api/auth/officer/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      officerTokens.delete(token);
    }
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Hiker Authentication & Account Settings
  // ---------------------------------------------------------------------------
  app.post('/api/auth/hiker/login', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const mode = body.mode === 'password' ? 'password' : 'otp';
    const rawHikerUuid = typeof body.hikerUuid === 'string' ? body.hikerUuid.trim() : '';
    const rawHikerId = typeof body.hikerId === 'string' ? body.hikerId.trim().toUpperCase() : '';
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
    const preferredLanguage = body.preferredLanguage === 'en' ? 'en' : 'id-ID';
    const password = typeof body.password === 'string' ? body.password : '';

    let resolvedProfile: ServerStoredProfile | undefined = rawHikerUuid
      ? persistedStore.profiles[rawHikerUuid]
      : undefined;

    if (!resolvedProfile && rawHikerId) {
      resolvedProfile = Object.values(persistedStore.profiles).find(
        (p) => p.hiker_id.toUpperCase() === rawHikerId
      );
    }

    const targetUuid = resolvedProfile?.id ?? rawHikerUuid;
    const targetHikerId = resolvedProfile?.hiker_id ?? rawHikerId;

    if (!targetUuid || !targetHikerId) {
      res.status(400).json({
        ok: false,
        error: 'MISSING_HIKER_IDENTITY',
        message: 'Identitas akun pendaki tidak ditemukan.',
      });
      return;
    }

    const existingCred = persistedStore.hikerCredentials[targetUuid];
    if (mode === 'password') {
      if (!existingCred || !password || !verifySecretScrypt(password, existingCred)) {
        res.status(401).json({
          ok: false,
          error: 'INVALID_HIKER_PASSWORD',
          message: 'Kata sandi salah atau belum dikonfigurasi untuk akun ini.',
        });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    if (!resolvedProfile) {
      persistedStore.profiles[targetUuid] = {
        id: targetUuid,
        hiker_id: targetHikerId,
        full_name: fullName || targetHikerId,
        preferred_language: preferredLanguage,
        updated_at: nowIso,
        version: 1,
      };
      flushStoreToDisk();
    } else if (fullName && fullName !== resolvedProfile.full_name) {
      persistedStore.profiles[targetUuid] = {
        ...resolvedProfile,
        full_name: fullName,
        preferred_language: preferredLanguage,
        updated_at: nowIso,
      };
      flushStoreToDisk();
    }

    const issued = issueHikerToken(targetUuid, targetHikerId);
    res.json({
      ok: true,
      token: issued.token,
      passwordConfigured: Boolean(existingCred),
    });
  });

  app.post('/api/auth/hiker/password', (req: Request, res: Response) => {
    const hikerAuth = resolveHikerFromToken(extractBearerToken(req));
    if (!hikerAuth) {
      res.status(401).json({
        ok: false,
        error: 'HIKER_UNAUTHORIZED',
        message: 'Silakan masuk ulang sebelum memperbarui kata sandi.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'WEAK_PASSWORD',
        message: 'Kata sandi minimal 6 karakter.',
      });
      return;
    }

    persistedStore.hikerCredentials[hikerAuth.hikerUuid] = hashSecretScrypt(newPassword);
    flushStoreToDisk();
    res.json({ ok: true });
  });

  app.post('/api/auth/hiker/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      hikerTokens.delete(token);
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/hiker/delete', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const hikerAuth = resolveHikerFromToken(token);
    if (!hikerAuth || !token) {
      res.status(401).json({
        ok: false,
        error: 'HIKER_UNAUTHORIZED',
        message: 'Autentikasi akun diperlukan untuk menghapus akun.',
      });
      return;
    }

    delete persistedStore.profiles[hikerAuth.hikerUuid];
    delete persistedStore.hikerCredentials[hikerAuth.hikerUuid];
    for (const [expId, exp] of Object.entries(persistedStore.expeditions)) {
      if (exp.hiker_uuid === hikerAuth.hikerUuid) {
        delete persistedStore.expeditions[expId];
      }
    }
    hikerTokens.delete(token);
    flushStoreToDisk();
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Protected Hybrid Cloud Sync (/api/sync)
  // ---------------------------------------------------------------------------
  app.post('/api/sync', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const officerAuth = resolveOfficerFromToken(token);
    const hikerAuth = resolveHikerFromToken(token);

    if (!officerAuth && !hikerAuth) {
      res.status(401).json({
        ok: false,
        error: 'UNAUTHORIZED',
        message: 'Token sinkronisasi tidak valid atau sesi telah berakhir.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawExpeditions = Array.isArray(body.expeditions) ? body.expeditions : [];
    const rawProfiles = Array.isArray(body.profiles) ? body.profiles : [];
    const rawQueue = Array.isArray(body.queue) ? body.queue : [];

    const nowIso = new Date().toISOString();
    const expeditionResults: Array<{
      id: string;
      sync_status: 'SYNCED' | 'CONFLICT_REVIEW';
      message: string | null;
    }> = [];
    const profileResults: Array<{ id: string; sync_status: 'SYNCED' }> = [];
    const queueResults: Array<{
      id: string;
      idempotency_key: string;
      status: 'SYNCED' | 'CONFLICT_REVIEW';
      deduplicated: boolean;
    }> = [];

    const explicitRevisionExpIds = new Set<string>();
    if (officerAuth) {
      for (const rawItem of rawQueue) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const q = rawItem as Record<string, unknown>;
        if (q.record_type === 'DESCENT_REVISION' && typeof q.record_id === 'string') {
          explicitRevisionExpIds.add(q.record_id);
        }
      }
    }

    for (const rawProf of rawProfiles) {
      if (!rawProf || typeof rawProf !== 'object') continue;
      const p = rawProf as Record<string, unknown>;
      if (typeof p.id !== 'string' || typeof p.hiker_id !== 'string') continue;

      // Hikers may only sync their own profile; Officers may sync synced hiker profiles
      if (hikerAuth && !officerAuth && p.id !== hikerAuth.hikerUuid) {
        continue;
      }

      const stored: ServerStoredProfile = {
        id: p.id,
        hiker_id: p.hiker_id,
        full_name: typeof p.full_name === 'string' ? p.full_name.slice(0, 120) : '',
        preferred_language: typeof p.preferred_language === 'string' ? p.preferred_language : 'id-ID',
        updated_at: typeof p.updated_at === 'string' ? p.updated_at : nowIso,
        version: typeof p.version === 'number' && Number.isFinite(p.version) ? p.version : 1,
      };
      persistedStore.profiles[stored.id] = stored;
      profileResults.push({ id: stored.id, sync_status: 'SYNCED' });
    }

    for (const rawExp of rawExpeditions) {
      if (!rawExp || typeof rawExp !== 'object') continue;
      const e = rawExp as Record<string, unknown>;
      if (typeof e.id !== 'string' || typeof e.mountain_id !== 'string') continue;

      const hikerUuid = typeof e.hiker_uuid === 'string' ? e.hiker_uuid : '';
      if (hikerAuth && !officerAuth && hikerUuid !== hikerAuth.hikerUuid) {
        continue;
      }

      const incomingStatus =
        typeof e.sync_status === 'string' && ALLOWED_SYNC_STATUSES.has(e.sync_status)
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

      const existing = persistedStore.expeditions[e.id];

      // Prevent Hiker accounts from modifying or forging officer-finalized verification fields
      const sanitizedIncoming: ServerStoredExpedition = officerAuth
        ? {
            id: e.id,
            hiker_uuid: hikerUuid,
            mountain_id: e.mountain_id,
            trail_id: typeof e.trail_id === 'string' ? e.trail_id : existing?.trail_id,
            checkin_status:
              typeof e.checkin_status === 'string' ? e.checkin_status : existing?.checkin_status,
            descent_status:
              typeof e.descent_status === 'string' ? e.descent_status : 'NOT_STARTED',
            verification_status:
              typeof e.verification_status === 'string' ? e.verification_status : null,
            officer_id: typeof e.officer_id === 'string' ? e.officer_id : null,
            points_earned:
              typeof e.points_earned === 'number' && Number.isFinite(e.points_earned)
                ? e.points_earned
                : 0,
            updated_at: typeof e.updated_at === 'string' ? e.updated_at : nowIso,
            version: typeof e.version === 'number' && Number.isFinite(e.version) ? e.version : 1,
          }
        : {
            id: e.id,
            hiker_uuid: hikerUuid,
            mountain_id: e.mountain_id,
            trail_id: typeof e.trail_id === 'string' ? e.trail_id : existing?.trail_id,
            checkin_status: existing?.checkin_status ?? 'AWAITING_CHECKIN',
            descent_status:
              existing?.descent_status === 'VERIFIED_DESCENT'
                ? 'VERIFIED_DESCENT'
                : typeof e.descent_status === 'string' && e.descent_status !== 'VERIFIED_DESCENT'
                ? e.descent_status
                : 'NOT_STARTED',
            verification_status: existing?.verification_status ?? null,
            officer_id: existing?.officer_id ?? null,
            points_earned: existing?.points_earned ?? 0,
            updated_at: typeof e.updated_at === 'string' ? e.updated_at : nowIso,
            version: typeof e.version === 'number' && Number.isFinite(e.version) ? e.version : 1,
          };

      const allowOfficerRevision =
        Boolean(officerAuth) && explicitRevisionExpIds.has(sanitizedIncoming.id);
      const conflict = checkServerExpeditionConflict(
        sanitizedIncoming,
        existing,
        allowOfficerRevision
      );

      if (conflict.hasConflict) {
        expeditionResults.push({
          id: sanitizedIncoming.id,
          sync_status: 'CONFLICT_REVIEW',
          message: conflict.reason,
        });
      } else {
        persistedStore.expeditions[sanitizedIncoming.id] = sanitizedIncoming;
        expeditionResults.push({
          id: sanitizedIncoming.id,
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

      const deduplicated = processedIdemSet.has(q.idempotency_key);
      const expConflict = expeditionResults.some(
        (r) => r.id === recordId && r.sync_status === 'CONFLICT_REVIEW'
      );
      const finalStatus = expConflict ? 'CONFLICT_REVIEW' : 'SYNCED';

      if (!expConflict) {
        processedIdemSet.add(q.idempotency_key);
      }

      queueResults.push({
        id: q.id,
        idempotency_key: q.idempotency_key,
        status: finalStatus,
        deduplicated,
      });
    }

    flushStoreToDisk();

    res.json({
      ok: true,
      synced_at: nowIso,
      expeditionResults,
      profileResults,
      queueResults,
    });
  });

  // ---------------------------------------------------------------------------
  // Protected Officer Inspection Endpoints
  // ---------------------------------------------------------------------------
  app.post(
    '/api/inspections/checkin-stamp',
    requireOfficerAuth,
    (req: Request, res: Response) => {
      const officer = (req as Request & { officerSession?: OfficerSession }).officerSession!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const expId = typeof body.expedition_id === 'string' ? body.expedition_id : '';
      const hikerUuid = typeof body.hiker_uuid === 'string' ? body.hiker_uuid : '';
      const mountainId = typeof body.mountain_id === 'string' ? body.mountain_id : '';
      const decision = body.decision === 'REJECTED' ? 'REJECTED' : 'VERIFIED_CHECKIN';
      const version =
        typeof body.version === 'number' && Number.isFinite(body.version) ? body.version : 1;

      if (!expId) {
        res.status(400).json({ ok: false, message: 'ID ekspedisi wajib diisi.' });
        return;
      }

      const existing = persistedStore.expeditions[expId];
      const nowIso = new Date().toISOString();
      persistedStore.expeditions[expId] = {
        id: expId,
        hiker_uuid: hikerUuid || existing?.hiker_uuid || '',
        mountain_id: mountainId || existing?.mountain_id || '',
        trail_id: existing?.trail_id,
        checkin_status: decision,
        descent_status: existing?.descent_status ?? 'NOT_STARTED',
        verification_status: existing?.verification_status ?? null,
        officer_id: officer.officer_id,
        points_earned: existing?.points_earned ?? 0,
        updated_at: nowIso,
        version: Math.max(version, (existing?.version ?? 0) + 1),
      };
      flushStoreToDisk();

      res.json({ ok: true, synced_at: nowIso, officer_id: officer.officer_id });
    }
  );

  app.post(
    '/api/inspections/descent-finalize',
    requireOfficerAuth,
    (req: Request, res: Response) => {
      const officer = (req as Request & { officerSession?: OfficerSession }).officerSession!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const expId = typeof body.expedition_id === 'string' ? body.expedition_id : '';
      const hikerUuid = typeof body.hiker_uuid === 'string' ? body.hiker_uuid : '';
      const mountainId = typeof body.mountain_id === 'string' ? body.mountain_id : '';
      const verificationStatus =
        body.verification_status === 'REVIEW' || body.verification_status === 'PLUS_ONE'
          ? body.verification_status
          : 'MATCH';
      const pointsEarned =
        typeof body.points_earned === 'number' && Number.isFinite(body.points_earned)
          ? body.points_earned
          : 0;
      const version =
        typeof body.version === 'number' && Number.isFinite(body.version) ? body.version : 1;

      if (!expId) {
        res.status(400).json({ ok: false, message: 'ID ekspedisi wajib diisi.' });
        return;
      }

      const existing = persistedStore.expeditions[expId];
      const nowIso = new Date().toISOString();
      persistedStore.expeditions[expId] = {
        id: expId,
        hiker_uuid: hikerUuid || existing?.hiker_uuid || '',
        mountain_id: mountainId || existing?.mountain_id || '',
        trail_id: existing?.trail_id,
        checkin_status: 'VERIFIED_CHECKIN',
        descent_status: 'VERIFIED_DESCENT',
        verification_status: verificationStatus,
        officer_id: officer.officer_id,
        points_earned: pointsEarned,
        updated_at: nowIso,
        version: Math.max(version, (existing?.version ?? 0) + 1),
      };
      flushStoreToDisk();

      res.json({ ok: true, synced_at: nowIso, officer_id: officer.officer_id });
    }
  );

  app.post(
    '/api/inspections/descent-revise',
    requireOfficerAuth,
    (req: Request, res: Response) => {
      const officer = (req as Request & { officerSession?: OfficerSession }).officerSession!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const expId = typeof body.expedition_id === 'string' ? body.expedition_id : '';
      const hikerUuid = typeof body.hiker_uuid === 'string' ? body.hiker_uuid : '';
      const mountainId = typeof body.mountain_id === 'string' ? body.mountain_id : '';
      const revisionReason =
        typeof body.revision_reason === 'string' ? body.revision_reason.trim() : '';
      const verificationStatus =
        body.verification_status === 'REVIEW' || body.verification_status === 'PLUS_ONE'
          ? body.verification_status
          : 'MATCH';
      const pointsEarned =
        typeof body.points_earned === 'number' && Number.isFinite(body.points_earned)
          ? body.points_earned
          : 0;
      const version =
        typeof body.version === 'number' && Number.isFinite(body.version) ? body.version : 1;

      if (!expId || revisionReason.length < 3) {
        res.status(400).json({
          ok: false,
          message: 'ID ekspedisi dan alasan revisi (minimal 3 karakter) wajib diisi.',
        });
        return;
      }

      const existing = persistedStore.expeditions[expId];
      const nowIso = new Date().toISOString();
      persistedStore.expeditions[expId] = {
        id: expId,
        hiker_uuid: hikerUuid || existing?.hiker_uuid || '',
        mountain_id: mountainId || existing?.mountain_id || '',
        trail_id: existing?.trail_id,
        checkin_status: 'VERIFIED_CHECKIN',
        descent_status: 'VERIFIED_DESCENT',
        verification_status: verificationStatus,
        officer_id: officer.officer_id,
        points_earned: pointsEarned,
        updated_at: nowIso,
        version: Math.max(version, (existing?.version ?? 0) + 1),
      };
      flushStoreToDisk();

      res.json({ ok: true, synced_at: nowIso, officer_id: officer.officer_id });
    }
  );

  // ---------------------------------------------------------------------------
  // National Mountain & Trail Catalog API
  // ---------------------------------------------------------------------------
  app.get('/api/mountains', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      mountains: getMergedMountainCatalog(),
      audits: persistedStore.catalogAudits.slice(-50).reverse(),
    });
  });

  app.post(
    '/api/mountains/trail-status',
    requireOfficerAuth,
    (req: Request, res: Response) => {
      const officer = (req as Request & { officerSession?: OfficerSession }).officerSession!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const mountainId = typeof body.mountain_id === 'string' ? body.mountain_id.trim() : '';
      const trailId = typeof body.trail_id === 'string' ? body.trail_id.trim() : '';
      const status = typeof body.operational_status === 'string' ? body.operational_status : '';
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

      if (
        !mountainId ||
        !trailId ||
        !ALLOWED_TRAIL_STATUSES.has(status as TrailOperationalStatus) ||
        reason.length < 3
      ) {
        res.status(400).json({
          ok: false,
          message: 'Parameter gunung, jalur, status valid, dan alasan (min. 3 karakter) wajib diisi.',
        });
        return;
      }

      const catalog = getMergedMountainCatalog();
      const targetMountain = catalog.find((m) => m.id === mountainId);
      const targetTrail = targetMountain?.trails.find((t) => t.id === trailId);
      if (!targetMountain || !targetTrail) {
        res.status(404).json({ ok: false, message: 'Gunung atau jalur tidak ditemukan.' });
        return;
      }

      const nowIso = new Date().toISOString();
      persistedStore.catalogOverrides[`${mountainId}:${trailId}`] = {
        mountain_id: mountainId,
        trail_id: trailId,
        operational_status: status as TrailOperationalStatus,
        updated_at: nowIso,
        updated_by_officer_id: officer.officer_id,
      };

      const auditEntry: MountainCatalogAuditEntry = {
        id: crypto.randomUUID(),
        action: 'TRAIL_STATUS_UPDATE',
        mountain_id: mountainId,
        trail_id: trailId,
        previous_status: targetTrail.operational_status,
        new_status: status as TrailOperationalStatus,
        officer_id: officer.officer_id,
        officer_name: officer.officer_name,
        reason,
        created_at: nowIso,
      };
      persistedStore.catalogAudits.push(auditEntry);
      flushStoreToDisk();

      res.json({
        ok: true,
        mountains: getMergedMountainCatalog(),
        audits: persistedStore.catalogAudits.slice(-50).reverse(),
      });
    }
  );

  app.post(
    '/api/mountains/import',
    requireOfficerAuth,
    (req: Request, res: Response) => {
      const officer = (req as Request & { officerSession?: OfficerSession }).officerSession!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (reason.length < 3) {
        res.status(400).json({
          ok: false,
          message: 'Alasan pembaruan database gunung wajib diisi (min. 3 karakter).',
        });
        return;
      }

      const validated = sanitizeIncomingMountains(body.entries);
      if (!validated.ok) {
        res.status(400).json({ ok: false, message: validated.message });
        return;
      }

      const existingMap = new Map(
        persistedStore.catalogExtraMountains.map((m) => [m.id, m])
      );
      for (const item of validated.items) {
        existingMap.set(item.id, item);
      }
      persistedStore.catalogExtraMountains = Array.from(existingMap.values());

      const nowIso = new Date().toISOString();
      persistedStore.catalogAudits.push({
        id: crypto.randomUUID(),
        action: 'CATALOG_IMPORT',
        mountain_id: validated.items[0].id,
        officer_id: officer.officer_id,
        officer_name: officer.officer_name,
        reason: `${reason} (${validated.items.length} gunung)`,
        created_at: nowIso,
      });
      flushStoreToDisk();

      res.json({
        ok: true,
        mountains: getMergedMountainCatalog(),
        audits: persistedStore.catalogAudits.slice(-50).reverse(),
      });
    }
  );

  app.get('/api/mountains/summary', (_req: Request, res: Response) => {
    const byMountain = new Map<
      string,
      {
        mountain_id: string;
        total_expeditions: number;
        verified_descents: number;
      }
    >();

    for (const exp of Object.values(persistedStore.expeditions)) {
      const current = byMountain.get(exp.mountain_id) ?? {
        mountain_id: exp.mountain_id,
        total_expeditions: 0,
        verified_descents: 0,
      };
      current.total_expeditions += 1;
      if (exp.descent_status === 'VERIFIED_DESCENT') {
        current.verified_descents += 1;
      }
      byMountain.set(exp.mountain_id, current);
    }

    res.json({
      ok: true,
      generated_at: new Date().toISOString(),
      mountains: Array.from(byMountain.values()),
    });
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
