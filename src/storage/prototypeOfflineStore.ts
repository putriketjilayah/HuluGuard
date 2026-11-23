import type { GroupVerificationSession, PrototypeAuthSession } from '../types/prototype';

const DB_NAME = 'huluguard_prototype_offline_v1';
const DB_VERSION = 2;
const SESSIONS_STORE = 'hiker_sessions';
const DRAFT_STORE = 'draft_state';
const AUTH_STORE = 'auth_state';
const ACTIVE_DRAFT_KEY = 'active_session_id';
const ACTIVE_AUTH_KEY = 'current_user';

const LS_SESSIONS_KEY = 'huluguard.semifinal.live_sessions.v1';
const LS_ACTIVE_SESSION_KEY = 'huluguard.semifinal.active_session_id.v1';
const LS_AUTH_KEY = 'huluguard.semifinal.auth_session.v1';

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
