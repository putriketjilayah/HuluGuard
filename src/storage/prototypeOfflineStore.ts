import type {
  GroupVerificationSession,
  PrototypeAuthSession,
  PrototypeRegisteredUser,
  PrototypeUserRole,
} from '../types/prototype';

const DB_NAME = 'huluguard_prototype_offline_v1';
const DB_VERSION = 3;
const SESSIONS_STORE = 'hiker_sessions';
const DRAFT_STORE = 'draft_state';
const AUTH_STORE = 'auth_state';
const USERS_STORE = 'prototype_users';
const ACTIVE_DRAFT_KEY = 'active_session_id';
const ACTIVE_AUTH_KEY = 'current_user';

const LS_SESSIONS_KEY = 'huluguard.semifinal.live_sessions.v1';
const LS_ACTIVE_SESSION_KEY = 'huluguard.semifinal.active_session_id.v1';
const LS_AUTH_KEY = 'huluguard.semifinal.auth_session.v1';
const LS_USERS_KEY = 'huluguard.semifinal.users.v1';

export const DEMO_PROTOTYPE_ACCOUNTS: Record<PrototypeUserRole, PrototypeRegisteredUser> = {
  PENDAKI: {
    id: 'pendaki-294624',
    hiker_id: 'HGR-294624',
    role: 'PENDAKI',
    name: 'Raka Pratama',
    email: 'pendaki@huluguard.id',
    password: 'pendaki123',
    is_demo: true,
    created_at: '2026-11-01T06:00:00.000Z',
  },
  PETUGAS: {
    id: 'petugas-810342',
    role: 'PETUGAS',
    name: 'Ranger Surya Handoko',
    email: 'ranger.basecamp@huluguard.id',
    password: 'petugas123',
    post_name: 'Pos Basecamp Cibodas',
    is_demo: true,
    created_at: '2026-11-01T06:00:00.000Z',
  },
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openOfflineDb(): Promise<IDBDatabase> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        db.createObjectStore(SESSIONS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(DRAFT_STORE)) {
        db.createObjectStore(DRAFT_STORE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(AUTH_STORE)) {
        db.createObjectStore(AUTH_STORE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(USERS_STORE)) {
        db.createObjectStore(USERS_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });

  return dbPromise;
}

function readLocalStorageFallback(): GroupVerificationSession[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LS_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is GroupVerificationSession =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as GroupVerificationSession).id === 'string'
    );
  } catch {
    return [];
  }
}

function writeLocalStorageMirror(sessions: GroupVerificationSession[]): void {
  if (typeof window === 'undefined') return;
  const liveOnly = sessions.filter((s) => !s.is_sample);
  try {
    window.localStorage.setItem(LS_SESSIONS_KEY, JSON.stringify(liveOnly));
  } catch {
    try {
      const lightweight = liveOnly.map((s) => ({
        ...s,
        checkin_photo_url:
          s.checkin_photo_url && s.checkin_photo_url.length < 120_000
            ? s.checkin_photo_url
            : null,
        descent_photo_url:
          s.descent_photo_url && s.descent_photo_url.length < 120_000
            ? s.descent_photo_url
            : null,
      }));
      window.localStorage.setItem(LS_SESSIONS_KEY, JSON.stringify(lightweight));
    } catch {
      // Ignore quota limitations gracefully
    }
  }
}

export async function loadPersistedPrototypeSessions(): Promise<GroupVerificationSession[]> {
  const lsFallback = readLocalStorageFallback();
  try {
    const db = await openOfflineDb();
    if (!db) return lsFallback;

    const idbRecords = await new Promise<GroupVerificationSession[]>((resolve, reject) => {
      const tx = db.transaction(SESSIONS_STORE, 'readonly');
      const store = tx.objectStore(SESSIONS_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as GroupVerificationSession[]) ?? []);
      req.onerror = () => reject(req.error);
    });

    const mergedById = new Map<string, GroupVerificationSession>();
    for (const s of lsFallback) {
      if (!s.is_sample) mergedById.set(s.id, s);
    }
    for (const s of idbRecords) {
      if (!s.is_sample) mergedById.set(s.id, s);
    }
    return Array.from(mergedById.values());
  } catch {
    return lsFallback;
  }
}

export async function savePersistedPrototypeSession(
  session: GroupVerificationSession,
  allSessions?: GroupVerificationSession[]
): Promise<void> {
  if (allSessions) {
    writeLocalStorageMirror(allSessions);
  } else {
    const existing = readLocalStorageFallback().filter((s) => s.id !== session.id);
    writeLocalStorageMirror([session, ...existing]);
  }

  try {
    const db = await openOfflineDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SESSIONS_STORE, 'readwrite');
      tx.objectStore(SESSIONS_STORE).put(session);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback remains in localStorage
  }
}

export async function saveActiveDraftSessionId(sessionId: string | null): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      if (sessionId) {
        window.localStorage.setItem(LS_ACTIVE_SESSION_KEY, sessionId);
      } else {
        window.localStorage.removeItem(LS_ACTIVE_SESSION_KEY);
      }
    } catch {
      // Ignore error
    }
  }

  try {
    const db = await openOfflineDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE, 'readwrite');
      const store = tx.objectStore(DRAFT_STORE);
      if (sessionId) {
        store.put({ key: ACTIVE_DRAFT_KEY, sessionId });
      } else {
        store.delete(ACTIVE_DRAFT_KEY);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IDB errors
  }
}

export async function loadActiveDraftSessionId(): Promise<string | null> {
  let lsId: string | null = null;
  if (typeof window !== 'undefined') {
    try {
      lsId = window.localStorage.getItem(LS_ACTIVE_SESSION_KEY);
    } catch {
      lsId = null;
    }
  }

  try {
    const db = await openOfflineDb();
    if (!db) return lsId;
    const record = await new Promise<{ key: string; sessionId?: string } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(DRAFT_STORE, 'readonly');
        const req = tx.objectStore(DRAFT_STORE).get(ACTIVE_DRAFT_KEY);
        req.onsuccess = () =>
          resolve(req.result as { key: string; sessionId?: string } | undefined);
        req.onerror = () => reject(req.error);
      }
    );
    return record?.sessionId ?? lsId;
  } catch {
    return lsId;
  }
}

export function readSyncPrototypeAuthFallback(): PrototypeAuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LS_AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PrototypeAuthSession | null;
    if (!parsed || typeof parsed.email !== 'string' || typeof parsed.role !== 'string') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function savePersistedPrototypeAuth(
  session: PrototypeAuthSession | null
): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      if (session) {
        window.localStorage.setItem(LS_AUTH_KEY, JSON.stringify(session));
      } else {
        window.localStorage.removeItem(LS_AUTH_KEY);
      }
    } catch {
      // Ignore quota issue
    }
  }

  try {
    const db = await openOfflineDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUTH_STORE, 'readwrite');
      const store = tx.objectStore(AUTH_STORE);
      if (session) {
        store.put({ key: ACTIVE_AUTH_KEY, session });
      } else {
        store.delete(ACTIVE_AUTH_KEY);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IDB errors
  }
}

export async function loadPersistedPrototypeAuth(): Promise<PrototypeAuthSession | null> {
  const lsAuth = readSyncPrototypeAuthFallback();
  try {
    const db = await openOfflineDb();
    if (!db) return lsAuth;
    const record = await new Promise<{ key: string; session?: PrototypeAuthSession } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(AUTH_STORE, 'readonly');
        const req = tx.objectStore(AUTH_STORE).get(ACTIVE_AUTH_KEY);
        req.onsuccess = () =>
          resolve(req.result as { key: string; session?: PrototypeAuthSession } | undefined);
        req.onerror = () => reject(req.error);
      }
    );
    return record?.session ?? lsAuth;
  } catch {
    return lsAuth;
  }
}

function deterministicHex6(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const combined = ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16)).slice(0, 6);
  return combined.toUpperCase();
}

function deriveNameFromEmail(email: string, role: PrototypeUserRole): string {
  const local = email.split('@')[0] ?? '';
  const cleaned = local
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
  if (cleaned) return cleaned;
  return role === 'PETUGAS' ? 'Petugas Basecamp' : 'Pendaki HuluGuard';
}

function readRegisteredUsersSync(): PrototypeRegisteredUser[] {
  const defaults = [DEMO_PROTOTYPE_ACCOUNTS.PENDAKI, DEMO_PROTOTYPE_ACCOUNTS.PETUGAS];
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(LS_USERS_KEY);
    if (!raw) {
      window.localStorage.setItem(LS_USERS_KEY, JSON.stringify(defaults));
      return defaults;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      window.localStorage.setItem(LS_USERS_KEY, JSON.stringify(defaults));
      return defaults;
    }
    const byKey = new Map<string, PrototypeRegisteredUser>();
    for (const d of defaults) {
      byKey.set(`${d.role}:${d.email.toLowerCase()}`, d);
    }
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as PrototypeRegisteredUser).email === 'string' &&
        typeof (item as PrototypeRegisteredUser).role === 'string'
      ) {
        const u = item as PrototypeRegisteredUser;
        byKey.set(`${u.role}:${u.email.toLowerCase()}`, u);
      }
    }
    return Array.from(byKey.values());
  } catch {
    return defaults;
  }
}

async function persistRegisteredUser(user: PrototypeRegisteredUser, allUsers: PrototypeRegisteredUser[]): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LS_USERS_KEY, JSON.stringify(allUsers));
    } catch {
      // Ignore quota issue
    }
  }
  try {
    const db = await openOfflineDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(USERS_STORE, 'readwrite');
      tx.objectStore(USERS_STORE).put(user);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback remains in localStorage
  }
}

export async function resolveLocalPrototypeAuth(params: {
  role: PrototypeUserRole;
  email?: string;
  password?: string;
  name?: string;
  isDemo?: boolean;
  isSignup?: boolean;
}): Promise<PrototypeAuthSession> {
  const role: PrototypeUserRole = params.role === 'PETUGAS' ? 'PETUGAS' : 'PENDAKI';
  const demoTemplate = DEMO_PROTOTYPE_ACCOUNTS[role];
  const rawEmail = (params.email ?? '').trim();
  const normalizedEmail = params.isDemo || !rawEmail
    ? demoTemplate.email
    : rawEmail.includes('@')
    ? rawEmail.toLowerCase()
    : `${rawEmail.toLowerCase().replace(/\s+/g, '.')}@huluguard.id`;

  const existingUsers = readRegisteredUsersSync();
  const existingIndex = existingUsers.findIndex(
    (u) => u.role === role && u.email.toLowerCase() === normalizedEmail
  );

  let targetUser: PrototypeRegisteredUser;
  const trimmedName = (params.name ?? '').trim();
  const cleanPassword = (params.password ?? '').trim() || demoTemplate.password;

  if (existingIndex >= 0) {
    const prev = existingUsers[existingIndex];
    targetUser = {
      ...prev,
      name: trimmedName || prev.name,
      password: params.password && params.password.trim() ? params.password.trim() : prev.password,
      is_demo: Boolean(params.isDemo || prev.is_demo),
    };
    existingUsers[existingIndex] = targetUser;
  } else {
    const code = deterministicHex6(`${role}:${normalizedEmail}`);
    targetUser = {
      id: `${role.toLowerCase()}-${code}`,
      hiker_id: role === 'PENDAKI' ? `HGR-${code}` : undefined,
      role,
      name: trimmedName || (params.isDemo ? demoTemplate.name : deriveNameFromEmail(normalizedEmail, role)),
      email: normalizedEmail,
      password: cleanPassword,
      post_name: role === 'PETUGAS' ? 'Pos Basecamp Cibodas' : undefined,
      is_demo: Boolean(params.isDemo),
      created_at: new Date().toISOString(),
    };
    existingUsers.push(targetUser);
  }

  await persistRegisteredUser(targetUser, existingUsers);

  const authSession: PrototypeAuthSession = {
    role: targetUser.role,
    user_id: targetUser.id,
    hiker_id: targetUser.hiker_id,
    display_name: targetUser.name,
    email: targetUser.email,
    post_name: targetUser.post_name,
    token: `local-session-${targetUser.id}-${Date.now()}`,
    is_demo: Boolean(params.isDemo || targetUser.is_demo),
    logged_in_at: new Date().toISOString(),
  };

  await savePersistedPrototypeAuth(authSession);
  return authSession;
}
