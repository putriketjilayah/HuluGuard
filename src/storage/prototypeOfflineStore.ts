import type {
  CommunityPost,
  GroupVerificationSession,
  PrototypeAuthSession,
  PrototypeNotification,
  PrototypeRegisteredUser,
  PrototypeUserRole,
} from '../types/prototype';
import { SAMPLE_COMMUNITY_POSTS } from '../utils/prototypeDomain';

const DB_NAME = 'huluguard_prototype_offline_v1';
const DB_VERSION = 5;
const SESSIONS_STORE = 'hiker_sessions';
const DRAFT_STORE = 'draft_state';
const AUTH_STORE = 'auth_state';
const USERS_STORE = 'prototype_users';
const NOTIFS_STORE = 'notifications';
const COMMUNITY_STORE = 'community_posts';
const ACTIVE_DRAFT_KEY = 'active_session_id';
const ACTIVE_AUTH_KEY = 'current_user';

const LS_SESSIONS_KEY = 'huluguard.semifinal.live_sessions.v1';
const LS_ACTIVE_SESSION_KEY = 'huluguard.semifinal.active_session_id.v1';
const LS_AUTH_KEY = 'huluguard.semifinal.auth_session.v1';
const LS_USERS_KEY = 'huluguard.semifinal.users.v1';
const LS_NOTIFS_KEY = 'huluguard.semifinal.notifications.v1';
const LS_COMMUNITY_KEY = 'huluguard.semifinal.community_posts.v1';

export const DEMO_PROTOTYPE_ACCOUNTS: Record<PrototypeUserRole, PrototypeRegisteredUser> = {
  PENDAKI: {
    id: 'pendaki-294624',
    hiker_id: 'HGR-294624',
    role: 'PENDAKI',
    name: 'Raka Pratama',
    email: 'pendaki@huluguard.id',
    password: 'pendaki123',
    city: 'Bogor',
    trust_score: 4.9,
    verified_hikes_count: 12,
    plus_one_count: 3,
    review_violation_count: 0,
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
    notify_discrepancy: true,
    trust_score: 5.0,
    verified_hikes_count: 0,
    plus_one_count: 0,
    review_violation_count: 0,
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
      if (!db.objectStoreNames.contains(NOTIFS_STORE)) {
        db.createObjectStore(NOTIFS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(COMMUNITY_STORE)) {
        db.createObjectStore(COMMUNITY_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open offline store'));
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
    // Fallback remains in web cache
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
    // Ignore store errors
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
    // Ignore store errors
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

export function deterministicHex6(input: string): string {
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

export function deriveNameFromEmail(email: string, role: PrototypeUserRole): string {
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
    // Fallback remains
  }
}

export async function resolveLocalPrototypeAuth(params: {
  role: PrototypeUserRole;
  email?: string;
  password?: string;
  name?: string;
  firebaseUid?: string;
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
      firebase_uid: params.firebaseUid ?? prev.firebase_uid,
      name: trimmedName || prev.name,
      password: params.password && params.password.trim() ? params.password.trim() : prev.password,
      is_demo: Boolean(params.isDemo || prev.is_demo),
    };
    existingUsers[existingIndex] = targetUser;
  } else {
    const code = deterministicHex6(`${role}:${normalizedEmail}`);
    targetUser = {
      id: params.firebaseUid || `${role.toLowerCase()}-${code}`,
      firebase_uid: params.firebaseUid,
      hiker_id: role === 'PENDAKI' ? `HGR-${code}` : undefined,
      role,
      name: trimmedName || (params.isDemo ? demoTemplate.name : deriveNameFromEmail(normalizedEmail, role)),
      email: normalizedEmail,
      password: cleanPassword,
      post_name: role === 'PETUGAS' ? 'Pos Basecamp Cibodas' : undefined,
      trust_score: params.isDemo ? (role === 'PENDAKI' ? 4.9 : 5.0) : 5.0,
      verified_hikes_count: params.isDemo && role === 'PENDAKI' ? 12 : 0,
      plus_one_count: params.isDemo && role === 'PENDAKI' ? 3 : 0,
      review_violation_count: 0,
      is_demo: Boolean(params.isDemo),
      created_at: new Date().toISOString(),
    };
    existingUsers.push(targetUser);
  }

  await persistRegisteredUser(targetUser, existingUsers);

  const authSession: PrototypeAuthSession = {
    role: targetUser.role,
    user_id: targetUser.id,
    firebase_uid: targetUser.firebase_uid,
    hiker_id: targetUser.hiker_id,
    display_name: targetUser.name,
    email: targetUser.email,
    bio: targetUser.bio,
    phone: targetUser.phone,
    city: targetUser.city,
    emergency_contact: targetUser.emergency_contact,
    post_name: targetUser.post_name,
    notify_discrepancy: targetUser.notify_discrepancy ?? true,
    trust_score: targetUser.trust_score ?? 5.0,
    verified_hikes_count: targetUser.verified_hikes_count ?? 0,
    plus_one_count: targetUser.plus_one_count ?? 0,
    review_violation_count: targetUser.review_violation_count ?? 0,
    token: `local-session-${targetUser.id}-${Date.now()}`,
    is_demo: Boolean(params.isDemo || targetUser.is_demo),
    logged_in_at: new Date().toISOString(),
  };

  await savePersistedPrototypeAuth(authSession);
  return authSession;
}

export async function updateLocalPrototypeProfile(
  session: PrototypeAuthSession,
  updates: {
    display_name?: string;
    bio?: string;
    phone?: string;
    city?: string;
    emergency_contact?: string;
    post_name?: string;
    notify_discrepancy?: boolean;
    trust_score?: number;
    verified_hikes_count?: number;
    plus_one_count?: number;
    review_violation_count?: number;
  }
): Promise<PrototypeAuthSession> {
  const nextSession: PrototypeAuthSession = {
    ...session,
    display_name:
      updates.display_name !== undefined && updates.display_name.trim()
        ? updates.display_name.trim()
        : session.display_name,
    bio: updates.bio !== undefined ? updates.bio.trim().slice(0, 180) : session.bio,
    phone: updates.phone !== undefined ? updates.phone.trim() : session.phone,
    city: updates.city !== undefined ? updates.city.trim() : session.city,
    emergency_contact:
      updates.emergency_contact !== undefined
        ? updates.emergency_contact.trim()
        : session.emergency_contact,
    post_name:
      updates.post_name !== undefined && updates.post_name.trim()
        ? updates.post_name.trim()
        : session.post_name,
    notify_discrepancy:
      updates.notify_discrepancy !== undefined
        ? updates.notify_discrepancy
        : session.notify_discrepancy,
    trust_score:
      updates.trust_score !== undefined ? updates.trust_score : session.trust_score,
    verified_hikes_count:
      updates.verified_hikes_count !== undefined
        ? updates.verified_hikes_count
        : session.verified_hikes_count,
    plus_one_count:
      updates.plus_one_count !== undefined
        ? updates.plus_one_count
        : session.plus_one_count,
    review_violation_count:
      updates.review_violation_count !== undefined
        ? updates.review_violation_count
        : session.review_violation_count,
  };

  const users = readRegisteredUsersSync();
  const idx = users.findIndex(
    (u) => u.role === session.role && u.email.toLowerCase() === session.email.toLowerCase()
  );
  if (idx >= 0) {
    const updatedUser: PrototypeRegisteredUser = {
      ...users[idx],
      name: nextSession.display_name,
      bio: nextSession.bio,
      phone: nextSession.phone,
      city: nextSession.city,
      emergency_contact: nextSession.emergency_contact,
      post_name: nextSession.post_name,
      notify_discrepancy: nextSession.notify_discrepancy,
      trust_score: nextSession.trust_score,
      verified_hikes_count: nextSession.verified_hikes_count,
      plus_one_count: nextSession.plus_one_count,
      review_violation_count: nextSession.review_violation_count,
    };
    users[idx] = updatedUser;
    await persistRegisteredUser(updatedUser, users);
  }

  await savePersistedPrototypeAuth(nextSession);
  return nextSession;
}

export async function clearCompletedSessionPhotos(
  email: string,
  hikerId?: string
): Promise<{ clearedCount: number; updatedSessions: GroupVerificationSession[] }> {
  const current = await loadPersistedPrototypeSessions();
  let clearedCount = 0;
  const emailLower = email.toLowerCase();

  const updatedSessions = current.map((s) => {
    const belongs =
      (s.hiker_email && s.hiker_email.toLowerCase() === emailLower) ||
      (hikerId && s.hiker_id === hikerId);
    const hasPhotos = Boolean(
      s.checkin_photo_url ||
        s.descent_photo_url ||
        (s.checkin_photo_urls && s.checkin_photo_urls.length > 0) ||
        (s.descent_photo_urls && s.descent_photo_urls.length > 0)
    );
    if (belongs && s.expedition_stage === 'CLEARED' && hasPhotos) {
      clearedCount += 1;
      return {
        ...s,
        checkin_photo_url: null,
        checkin_photo_urls: [],
        descent_photo_url: null,
        descent_photo_urls: [],
      };
    }
    return s;
  });

  writeLocalStorageMirror(updatedSessions);
  try {
    const db = await openOfflineDb();
    if (db) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SESSIONS_STORE, 'readwrite');
        const store = tx.objectStore(SESSIONS_STORE);
        for (const s of updatedSessions) {
          store.put(s);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
  } catch {
    // Ignore store errors
  }

  return { clearedCount, updatedSessions };
}

export async function deleteLocalPrototypeAccount(
  session: PrototypeAuthSession
): Promise<GroupVerificationSession[]> {
  const emailLower = session.email.toLowerCase();
  const remainingUsers = readRegisteredUsersSync().filter(
    (u) => !(u.role === session.role && u.email.toLowerCase() === emailLower)
  );
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LS_USERS_KEY, JSON.stringify(remainingUsers));
    } catch {
      // Ignore quota issue
    }
  }

  const allSessions = await loadPersistedPrototypeSessions();
  const remainingSessions = allSessions.filter(
    (s) =>
      !(
        (s.hiker_email && s.hiker_email.toLowerCase() === emailLower) ||
        (session.hiker_id && s.hiker_id === session.hiker_id)
      )
  );
  writeLocalStorageMirror(remainingSessions);

  const notifs = readLocalNotifsSync().filter(
    (n) =>
      !(
        n.recipient_role === session.role &&
        ((n.recipient_email && n.recipient_email.toLowerCase() === emailLower) ||
          (session.hiker_id && n.recipient_hiker_id === session.hiker_id))
      )
  );
  writeLocalNotifsMirror(notifs);

  try {
    const db = await openOfflineDb();
    if (db) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([USERS_STORE, SESSIONS_STORE, NOTIFS_STORE], 'readwrite');
        tx.objectStore(USERS_STORE).delete(session.user_id);
        for (const s of allSessions) {
          if (
            (s.hiker_email && s.hiker_email.toLowerCase() === emailLower) ||
            (session.hiker_id && s.hiker_id === session.hiker_id)
          ) {
            tx.objectStore(SESSIONS_STORE).delete(s.id);
          }
        }
        for (const n of readLocalNotifsSync()) {
          if (n.recipient_email?.toLowerCase() === emailLower) {
            tx.objectStore(NOTIFS_STORE).delete(n.id);
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
  } catch {
    // Ignore store errors
  }

  await savePersistedPrototypeAuth(null);
  await saveActiveDraftSessionId(null);
  return remainingSessions;
}

function readLocalNotifsSync(): PrototypeNotification[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LS_NOTIFS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter(
          (n): n is PrototypeNotification =>
            Boolean(n) && typeof n === 'object' && typeof (n as PrototypeNotification).id === 'string'
        )
      : [];
  } catch {
    return [];
  }
}

function writeLocalNotifsMirror(items: PrototypeNotification[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_NOTIFS_KEY, JSON.stringify(items.slice(0, 80)));
  } catch {
    // Ignore quota issue
  }
}

export async function loadPrototypeNotifications(): Promise<PrototypeNotification[]> {
  const lsNotifs = readLocalNotifsSync();
  try {
    const db = await openOfflineDb();
    if (!db) return lsNotifs;
    const idbItems = await new Promise<PrototypeNotification[]>((resolve, reject) => {
      const tx = db.transaction(NOTIFS_STORE, 'readonly');
      const req = tx.objectStore(NOTIFS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as PrototypeNotification[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    const byId = new Map<string, PrototypeNotification>();
    for (const n of lsNotifs) byId.set(n.id, n);
    for (const n of idbItems) byId.set(n.id, n);
    return Array.from(byId.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch {
    return lsNotifs.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
}

export async function addPrototypeNotification(
  notif: PrototypeNotification
): Promise<PrototypeNotification[]> {
  const existing = await loadPrototypeNotifications();
  const next = [notif, ...existing.filter((n) => n.id !== notif.id)].slice(0, 80);
  writeLocalNotifsMirror(next);
  try {
    const db = await openOfflineDb();
    if (db) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(NOTIFS_STORE, 'readwrite');
        tx.objectStore(NOTIFS_STORE).put(notif);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
  } catch {
    // Fallback remains
  }
  return next;
}

export async function markAllNotificationsRead(
  role: PrototypeUserRole,
  email?: string,
  hikerId?: string
): Promise<PrototypeNotification[]> {
  const existing = await loadPrototypeNotifications();
  const emailLower = email?.toLowerCase();
  const updated = existing.map((n) => {
    const matchesRole = n.recipient_role === role;
    const matchesTarget =
      (!n.recipient_email && !n.recipient_hiker_id) ||
      (emailLower && n.recipient_email?.toLowerCase() === emailLower) ||
      (hikerId && n.recipient_hiker_id === hikerId);
    return matchesRole && matchesTarget ? { ...n, read: true } : n;
  });
  writeLocalNotifsMirror(updated);
  try {
    const db = await openOfflineDb();
    if (db) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(NOTIFS_STORE, 'readwrite');
        const store = tx.objectStore(NOTIFS_STORE);
        for (const item of updated) {
          store.put(item);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
  } catch {
    // Ignore store errors
  }
  return updated;
}

// =========================================================================
// Community Posts Offline Persistence & Queue
// =========================================================================
function readLocalCommunitySync(): CommunityPost[] {
  if (typeof window === 'undefined') return SAMPLE_COMMUNITY_POSTS;
  try {
    const raw = window.localStorage.getItem(LS_COMMUNITY_KEY);
    if (!raw) return SAMPLE_COMMUNITY_POSTS;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return SAMPLE_COMMUNITY_POSTS;
    return parsed.filter(
      (p): p is CommunityPost =>
        Boolean(p) && typeof p === 'object' && typeof (p as CommunityPost).id === 'string'
    );
  } catch {
    return SAMPLE_COMMUNITY_POSTS;
  }
}

function writeLocalCommunityMirror(posts: CommunityPost[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_COMMUNITY_KEY, JSON.stringify(posts.slice(0, 100)));
  } catch {
    try {
      const compact = posts.slice(0, 50).map((p) => ({
        ...p,
        photo_url: p.photo_url && p.photo_url.length < 90_000 ? p.photo_url : undefined,
      }));
      window.localStorage.setItem(LS_COMMUNITY_KEY, JSON.stringify(compact));
    } catch {
      // Ignore quota issue
    }
  }
}

export async function loadPersistedCommunityPosts(): Promise<CommunityPost[]> {
  const lsPosts = readLocalCommunitySync();
  try {
    const db = await openOfflineDb();
    if (!db) return lsPosts;
    const idbItems = await new Promise<CommunityPost[]>((resolve, reject) => {
      const tx = db.transaction(COMMUNITY_STORE, 'readonly');
      const req = tx.objectStore(COMMUNITY_STORE).getAll();
      req.onsuccess = () => resolve((req.result as CommunityPost[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    const byId = new Map<string, CommunityPost>();
    for (const s of SAMPLE_COMMUNITY_POSTS) byId.set(s.id, s);
    for (const p of lsPosts) byId.set(p.id, p);
    for (const p of idbItems) byId.set(p.id, p);
    return Array.from(byId.values()).sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.created_at.localeCompare(a.created_at);
    });
  } catch {
    return lsPosts;
  }
}

export async function savePersistedCommunityPost(
  post: CommunityPost,
  allPosts?: CommunityPost[]
): Promise<void> {
  if (allPosts) {
    writeLocalCommunityMirror(allPosts);
  } else {
    const existing = readLocalCommunitySync().filter((p) => p.id !== post.id);
    writeLocalCommunityMirror([post, ...existing]);
  }
  try {
    const db = await openOfflineDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(COMMUNITY_STORE, 'readwrite');
      tx.objectStore(COMMUNITY_STORE).put(post);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback remains
  }
}
