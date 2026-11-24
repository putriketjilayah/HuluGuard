import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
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
import type {
  DescentComparisonRow,
  ExcludedReusableGear,
  ExpectedWasteEntry,
  ExtraTrailWasteEntry,
  GroupVerificationSession,
  PrototypeAuthSession,
  PrototypeUserRole,
  VerificationStatus,
  WasteCategoryId,
} from './src/types/prototype.ts';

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
  prototypeSessions: GroupVerificationSession[];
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
    prototypeSessions: [],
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
      prototypeSessions: Array.isArray(parsed.prototypeSessions) ? parsed.prototypeSessions : [],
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
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;
  const isProduction = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '15mb' }));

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

  // ---------------------------------------------------------------------------
  // Gemini Multimodal Vision API Proxy (Semifinal Prototype)
  // ---------------------------------------------------------------------------
  const GEMINI_VISION_MODEL = 'gemini-4-hydrogen';
  const GEMINI_VISION_FALLBACK_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;
  const WASTE_CAT_ORDER: WasteCategoryId[] = [
    'plastic_bottle',
    'food_wrapper',
    'metal_can',
    'other_waste',
  ];

  function parseInlineImageDataUrl(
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

  function parseInlineImageDataUrlList(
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

  function getConfiguredGeminiClient():
    | { ok: true; ai: GoogleGenAI }
    | { ok: false; status: number; message: string } {
    const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      return {
        ok: false,
        status: 503,
        message:
          'GEMINI_API_KEY belum terpasang di Settings > Secrets pada AI Studio. Silakan konfigurasikan kunci API terlebih dahulu.',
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

  function isTransientVisionError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err);
    return /503|UNAVAILABLE|high demand|429|RESOURCE_EXHAUSTED|quota|500|INTERNAL|ECONNRESET|ETIMEDOUT|fetch failed|temporarily unavailable|TIMEOUT/i.test(
      msg
    );
  }

  function isQuotaExceededError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err);
    return /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg);
  }

  function isRetryableOrFallbackModelError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err);
    return isTransientVisionError(err) || /404|NOT_FOUND/i.test(msg);
  }

  async function callVisionWithTimeout(
    ai: GoogleGenAI,
    modelName: string,
    contents: {
      parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }>;
    },
    responseSchema: Record<string, unknown>,
    timeoutMs: number
  ) {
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

  async function generateServerVisionWithRetry(
    ai: GoogleGenAI,
    params: {
      contents: {
        parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }>;
      };
      responseSchema: Record<string, unknown>;
    }
  ) {
    let lastError: unknown;
    const modelErrors: string[] = [];

    for (let mIdx = 0; mIdx < GEMINI_VISION_FALLBACK_MODELS.length; mIdx += 1) {
      const modelName = GEMINI_VISION_FALLBACK_MODELS[mIdx];
      const isFinalFallbackModel = mIdx === GEMINI_VISION_FALLBACK_MODELS.length - 1;
      // Primary model: 1 clean call (11s guard). Final fallback: at most 1 quick 503 retry (no retry on 429 quota).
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

  function mapGeminiErrorResponse(err: unknown): {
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

  function normalizeWasteCategoryServer(raw: string): WasteCategoryId {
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

  app.post('/api/vision/analyze-checkin', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const parsedImages = parseInlineImageDataUrlList(body.imageDataUrl, body.imageDataUrls, 6);
    if (!parsedImages.ok) {
      res.status(400).json({ ok: false, message: parsedImages.message });
      return;
    }

    const clientCheck = getConfiguredGeminiClient();
    if (!clientCheck.ok) {
      res.status(clientCheck.status).json({ ok: false, message: clientCheck.message });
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
      const { response, modelUsed } = await generateServerVisionWithRetry(clientCheck.ai, {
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
                  category: {
                    type: Type.STRING,
                    description:
                      'Must be one of: plastic_bottle, food_wrapper, metal_can, other_waste',
                  },
                  item_label: {
                    type: Type.STRING,
                    description: 'Indonesian label for the item (e.g. Botol Air Mineral 600ml)',
                  },
                  quantity: {
                    type: Type.INTEGER,
                    description: 'Count of items visible (>= 1)',
                  },
                  confidence: {
                    type: Type.NUMBER,
                    description: 'Confidence score between 0.0 and 1.0',
                  },
                  visual_notes: {
                    type: Type.STRING,
                    description: 'Short Indonesian note describing location/appearance',
                  },
                },
                required: ['category', 'item_label', 'quantity', 'confidence', 'visual_notes'],
              },
            },
            excluded_reusable_gear: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  item_name: {
                    type: Type.STRING,
                    description: 'Indonesian name of reusable equipment (e.g. Tumbler Stainless)',
                  },
                  quantity: {
                    type: Type.INTEGER,
                  },
                  confidence: {
                    type: Type.NUMBER,
                  },
                  reason: {
                    type: Type.STRING,
                    description: 'Reason excluded as reusable gear',
                  },
                },
                required: ['item_name', 'quantity', 'confidence', 'reason'],
              },
            },
            scene_summary: {
              type: Type.STRING,
              description:
                'Brief Indonesian summary of lighting condition and total logistics visibility',
            },
          },
          required: ['detected_waste_items', 'excluded_reusable_gear', 'scene_summary'],
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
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

      res.json({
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
      res.status(mapped.status).json({
        ok: false,
        message: mapped.message,
        debugDetail: mapped.debugDetail,
      });
    }
  });

  app.post('/api/vision/analyze-descent', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const parsedDescents = parseInlineImageDataUrlList(
      body.descentImageDataUrl,
      body.descentImageDataUrls,
      6
    );
    if (!parsedDescents.ok) {
      res.status(400).json({ ok: false, message: parsedDescents.message });
      return;
    }

    const parsedCheckinsRes = parseInlineImageDataUrlList(
      body.checkinImageDataUrl,
      body.checkinImageDataUrls,
      6
    );
    const parsedCheckins = parsedCheckinsRes.ok ? parsedCheckinsRes.images : [];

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
      res.status(clientCheck.status).json({ ok: false, message: clientCheck.message });
      return;
    }

    const promptText = [
      'Kamu adalah sistem pencocokan visual sampah pendakian HuluGuard.',
      parsedCheckins.length > 0
        ? `${parsedCheckins.length} gambar pertama adalah FOTO CHECK-IN (sebelum mendaki). ${parsedDescents.images.length} gambar berikutnya adalah FOTO SAMPAH TURUN (DESCENT).`
        : `${parsedDescents.images.length} gambar berikut adalah FOTO SAMPAH TURUN (DESCENT) yang dibawa pendaki saat turun.`,
      'Daftar barang target sampah hasil check-in (Sebelum mendaki):',
      expectedSummaryLines.length > 0
        ? expectedSummaryLines.join('\n')
        : '(Daftar target kosong: setiap sampah yang dibawa turun dihitung sebagai sampah ekstra / Plus-One)',
      `Total target per kategori: plastic_bottle=${expectedByCat.plastic_bottle}, food_wrapper=${expectedByCat.food_wrapper}, metal_can=${expectedByCat.metal_can}, other_waste=${expectedByCat.other_waste}.`,
      'Instruksi analisis visual:',
      '1. Hitung jumlah total kemasan/sampah pada seluruh FOTO DESCENT untuk TEPAT 4 kategori: "plastic_bottle" (Botol Plastik & Botol Kaca seperti botol minuman/kecap/saus), "food_wrapper" (Bungkus/Sachet), "metal_can" (Kaleng), "other_waste" (Sampah seperti styrofoam, sendok plastik sekali pakai, tisu).',
      '2. PENTING: Kemasan bekas pendakian sering kali sudah GEPENG (diremas), TERLIPAT, PENYOK, SOBEK, atau KOTOR/BERLUMPUR. Tetap kenali dengan akurat sebagai item sampah yang sah.',
      '3. Abaikan perlengkapan pakai ulang (tumbler, kotak makan, nesting, kompor) jika ikut terlihat di foto descent.',
      '4. Tentukan recommended_status secara objektif ("Match", "Review", atau "Plus-One").',
      '5. Berikan "ai_explanation" sangat ringkas (maksimal 1 kalimat) tanpa estimasi berat kg.',
    ].join('\n');

    const parts: Array<
      { inlineData: { mimeType: string; data: string } } | { text: string }
    > = [
      ...parsedCheckins.map((img) => ({ inlineData: img })),
      ...parsedDescents.images.map((img) => ({ inlineData: img })),
      { text: promptText },
    ];

    try {
      const { response, modelUsed } = await generateServerVisionWithRetry(clientCheck.ai, {
        contents: { parts },
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommended_status: {
              type: Type.STRING,
              description: 'Exactly one of: Match, Review, Plus-One',
            },
            category_counts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  category: { type: Type.STRING },
                  descent_detected_qty: { type: Type.INTEGER },
                  confidence: { type: Type.NUMBER },
                  condition_notes: {
                    type: Type.STRING,
                    description:
                      'Indonesian visual note (e.g., gepeng/terlipat/kotor/utuh)',
                  },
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
            ai_explanation: {
              type: Type.STRING,
              description: 'Concise Indonesian explanation for Ranger human-in-the-loop panel',
            },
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
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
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

      res.json({
        ok: true,
        engine: `Gemini Multimodal Vision (${modelUsed})`,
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
      res.status(mapped.status).json({
        ok: false,
        message: mapped.message,
        debugDetail: mapped.debugDetail,
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Semifinal Prototype Session History Persistence
  // ---------------------------------------------------------------------------
  app.get('/api/prototype/sessions', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      sessions: persistedStore.prototypeSessions.slice().reverse(),
    });
  });

  app.post('/api/prototype/sessions', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<GroupVerificationSession>;
    const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : crypto.randomUUID();
    const groupName =
      typeof body.group_name === 'string' ? body.group_name.trim().slice(0, 120) : '';
    if (!groupName) {
      res.status(400).json({ ok: false, message: 'Nama kelompok pendaki wajib diisi.' });
      return;
    }

    const validStatus = (val: unknown): VerificationStatus =>
      val === 'Review' || val === 'Plus-One' ? val : 'Match';

    const sanitizePhoto = (url: unknown): string | null => {
      if (typeof url !== 'string' || !url.startsWith('data:image/')) return null;
      return url.length <= 2_500_000 ? url : null;
    };

    const validStage = (val: unknown) => {
      if (
        val === 'DRAFT_CHECKIN' ||
        val === 'QR_CHECKIN_ISSUED' ||
        val === 'ACTIVE_HIKING' ||
        val === 'DESCENT_ANALYZED' ||
        val === 'CLEARED'
      ) {
        return val;
      }
      return 'CLEARED';
    };

    const sanitizeText = (val: unknown, maxLen: number): string | null =>
      typeof val === 'string' && val.trim() ? val.trim().slice(0, maxLen) : null;

    const sanitizePhotoArray = (val: unknown): string[] =>
      Array.isArray(val)
        ? val
            .map((u) => sanitizePhoto(u))
            .filter((u): u is string => u !== null)
            .slice(0, 6)
        : [];

    const checkinPhotoUrls = sanitizePhotoArray(body.checkin_photo_urls);
    const descentPhotoUrls = sanitizePhotoArray(body.descent_photo_urls);

    const record: GroupVerificationSession = {
      id,
      hiker_id: sanitizeText(body.hiker_id, 40) ?? undefined,
      hiker_email: sanitizeText(body.hiker_email, 160) ?? undefined,
      group_name: groupName,
      ranger_name:
        typeof body.ranger_name === 'string' && body.ranger_name.trim()
          ? body.ranger_name.trim().slice(0, 100)
          : 'Ranger Basecamp',
      mountain_id: typeof body.mountain_id === 'string' ? body.mountain_id : '',
      mountain_name:
        typeof body.mountain_name === 'string' ? body.mountain_name.trim().slice(0, 120) : '',
      trail_name:
        typeof body.trail_name === 'string' ? body.trail_name.trim().slice(0, 120) : '',
      entry_post: sanitizeText(body.entry_post, 120) ?? undefined,
      exit_post: sanitizeText(body.exit_post, 120) ?? undefined,
      expedition_stage: validStage(body.expedition_stage),
      checkin_code: sanitizeText(body.checkin_code, 32) ?? undefined,
      descent_code: sanitizeText(body.descent_code, 32) ?? undefined,
      checkin_photo_url: sanitizePhoto(body.checkin_photo_url) ?? checkinPhotoUrls[0] ?? null,
      checkin_photo_urls: checkinPhotoUrls.length > 0 ? checkinPhotoUrls : undefined,
      descent_photo_url: sanitizePhoto(body.descent_photo_url) ?? descentPhotoUrls[0] ?? null,
      descent_photo_urls: descentPhotoUrls.length > 0 ? descentPhotoUrls : undefined,
      checkin_analysis: body.checkin_analysis ?? null,
      expected_waste_list: Array.isArray(body.expected_waste_list) ? body.expected_waste_list : [],
      excluded_reusable_gear: Array.isArray(body.excluded_reusable_gear)
        ? body.excluded_reusable_gear
        : [],
      checkin_qr_payload: sanitizeText(body.checkin_qr_payload, 8000),
      checkin_qr_digest: sanitizeText(body.checkin_qr_digest, 40),
      checkin_verified_at: sanitizeText(body.checkin_verified_at, 64),
      descent_analysis: body.descent_analysis ?? null,
      descent_qr_payload: sanitizeText(body.descent_qr_payload, 8000),
      descent_qr_digest: sanitizeText(body.descent_qr_digest, 40),
      ai_recommended_status: validStatus(body.ai_recommended_status),
      final_status: validStatus(body.final_status),
      ranger_decision:
        body.ranger_decision === 'Catat Kekurangan / Tindak Lanjut' ||
        body.ranger_decision === 'Verifikasi Reward Plus-One'
          ? body.ranger_decision
          : 'Setujui Match',
      ranger_note: typeof body.ranger_note === 'string' ? body.ranger_note.trim().slice(0, 400) : '',
      cleared_at: sanitizeText(body.cleared_at, 64),
      pending_sync: false,
      is_sample: false,
      created_at:
        typeof body.created_at === 'string' ? body.created_at : new Date().toISOString(),
      verified_at:
        typeof body.verified_at === 'string' ? body.verified_at : new Date().toISOString(),
    };

    const existingIdx = persistedStore.prototypeSessions.findIndex((s) => s.id === record.id);
    if (existingIdx >= 0) {
      persistedStore.prototypeSessions[existingIdx] = record;
    } else {
      persistedStore.prototypeSessions.push(record);
    }
    if (persistedStore.prototypeSessions.length > 100) {
      persistedStore.prototypeSessions = persistedStore.prototypeSessions.slice(-100);
    }
    flushStoreToDisk();

    res.json({ ok: true, session: record });
  });

  // ---------------------------------------------------------------------------
  // Prototype Role Login (Pendaki & Petugas Basecamp)
  // ---------------------------------------------------------------------------
  const prototypeTokens = new Map<string, PrototypeAuthSession>();

  app.post('/api/auth/prototype/login', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const role: PrototypeUserRole = body.role === 'PETUGAS' ? 'PETUGAS' : 'PENDAKI';
    const isDemo = Boolean(body.isDemo);
    const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const customName = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';

    const normalizedInputEmail = rawEmail
      ? rawEmail.includes('@')
        ? rawEmail
        : `${rawEmail.replace(/\s+/g, '.')}@huluguard.id`
      : '';

    const token = crypto.randomBytes(24).toString('hex');
    const cleanEmail =
      normalizedInputEmail ||
      (role === 'PETUGAS' ? 'ranger.basecamp@huluguard.id' : 'pendaki@huluguard.id');
    const nameFromEmail = cleanEmail
      .split('@')[0]
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
      .trim();

    const deterministicHash = crypto
      .createHash('sha256')
      .update(`${role}:${cleanEmail}`)
      .digest('hex')
      .slice(0, 6)
      .toUpperCase();

    const session: PrototypeAuthSession = {
      role,
      user_id: `${role.toLowerCase()}-${deterministicHash}`,
      hiker_id: role === 'PENDAKI' ? `HGR-${deterministicHash}` : undefined,
      display_name:
        customName ||
        (isDemo
          ? role === 'PETUGAS'
            ? 'Ranger Surya Handoko'
            : 'Raka Pratama'
          : nameFromEmail || (role === 'PETUGAS' ? 'Petugas Basecamp' : 'Pendaki HuluGuard')),
      email: cleanEmail,
      post_name: role === 'PETUGAS' ? 'Pos Basecamp Cibodas' : undefined,
      token,
      is_demo: isDemo,
      logged_in_at: new Date().toISOString(),
    };

    prototypeTokens.set(token, session);
    res.json({ ok: true, session });
  });

  app.get('/api/auth/prototype/session', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ ok: false, message: 'Token sesi tidak ditemukan.' });
      return;
    }
    const session = prototypeTokens.get(token);
    if (!session) {
      res.status(401).json({ ok: false, message: 'Sesi tidak ditemukan atau sudah berakhir.' });
      return;
    }
    res.json({ ok: true, session });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    if (hmrDisabled) {
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return { accept(){}, dispose(){}, prune(){}, invalidate(){}, decline(){}, on(){}, off(){}, send(){} };
}
export function injectQuery(url) {
  return url;
}
`);
      });
    }
    app.get('/sw.js', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.type('application/javascript').send(`
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window' });
    for (const client of clients) {
      client.navigate(client.url);
    }
  })());
});
`);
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

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`HuluGuard server running at http://0.0.0.0:${PORT}`);
  });
}

void startServer();
