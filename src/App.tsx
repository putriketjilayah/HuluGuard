import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HikerWorkspace } from './components/HikerWorkspace';
import { OfficerWorkspace } from './components/OfficerWorkspace';
import { PrototypeLoginScreen } from './components/PrototypeLoginScreen';
import {
  fetchPrototypeSessionsFromServer,
  loginPrototypeAccount,
  savePrototypeSessionOnServer,
} from './services/geminiVisionService';
import {
  loadPersistedPrototypeAuth,
  loadPersistedPrototypeSessions,
  readSyncPrototypeAuthFallback,
  savePersistedPrototypeAuth,
  savePersistedPrototypeSession,
} from './storage/prototypeOfflineStore';
import type {
  GroupVerificationSession,
  PrototypeAuthSession,
  PrototypeUserRole,
} from './types/prototype';
import { SAMPLE_PROTOTYPE_SESSIONS } from './utils/prototypeDomain';

function mergeSessionLists(
  incoming: GroupVerificationSession[],
  existing: GroupVerificationSession[]
): GroupVerificationSession[] {
  const byId = new Map<string, GroupVerificationSession>();
  for (const s of existing) {
    byId.set(s.id, s);
  }
  for (const s of incoming) {
    const prev = byId.get(s.id);
    if (prev && !s.checkin_photo_url && prev.checkin_photo_url) {
      byId.set(s.id, {
        ...s,
        checkin_photo_url: prev.checkin_photo_url,
        descent_photo_url: s.descent_photo_url ?? prev.descent_photo_url,
      });
    } else {
      byId.set(s.id, s);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.is_sample !== b.is_sample) return a.is_sample ? 1 : -1;
    return b.created_at.localeCompare(a.created_at);
  });
}

export default function App() {
  const [authSession, setAuthSession] = useState<PrototypeAuthSession | null>(() =>
    readSyncPrototypeAuthFallback()
  );
  const [liveSessions, setLiveSessions] = useState<GroupVerificationSession[]>([]);
  const liveSessionsRef = useRef<GroupVerificationSession[]>([]);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    liveSessionsRef.current = liveSessions;
  }, [liveSessions]);

  // Hydrate persistent Auth + Offline IndexedDB/localStorage sessions + Server sessions
  useEffect(() => {
    let active = true;

    void (async () => {
      const [persistedAuth, offlineSessions] = await Promise.all([
        loadPersistedPrototypeAuth(),
        loadPersistedPrototypeSessions(),
      ]);

      if (!active) return;
      if (persistedAuth) {
        setAuthSession((prev) => prev ?? persistedAuth);
      }
      if (offlineSessions.length > 0) {
        setLiveSessions((prev) => {
          const merged = mergeSessionLists(offlineSessions, prev).filter((s) => !s.is_sample);
          liveSessionsRef.current = merged;
          return merged;
        });
      }

      const serverSessions = await fetchPrototypeSessionsFromServer();
      if (!active || !serverSessions) return;
      const serverLive = serverSessions.filter((s) => !s.is_sample);
      if (serverLive.length > 0) {
        setLiveSessions((prev) => {
          const merged = mergeSessionLists(serverLive, prev).filter((s) => !s.is_sample);
          liveSessionsRef.current = merged;
          return merged;
        });
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  // Online/offline watcher & automatic pending queue sync
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      const current = await loadPersistedPrototypeSessions();
      const pending = current.filter((s) => !s.is_sample && s.pending_sync);
      for (const item of pending) {
        const ok = await savePrototypeSessionOnServer(item);
        if (ok) {
          const syncedItem = { ...item, pending_sync: false };
          await savePersistedPrototypeSession(syncedItem);
          setLiveSessions((prev) => {
            const merged = mergeSessionLists([syncedItem], prev).filter((s) => !s.is_sample);
            liveSessionsRef.current = merged;
            return merged;
          });
        }
      }
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const allSessions = useMemo(
    () => mergeSessionLists(liveSessions, SAMPLE_PROTOTYPE_SESSIONS),
    [liveSessions]
  );

  const handleLoginSuccess = useCallback((session: PrototypeAuthSession) => {
    setAuthSession(session);
    void savePersistedPrototypeAuth(session);
  }, []);

  const handleLogout = useCallback(() => {
    setAuthSession(null);
    void savePersistedPrototypeAuth(null);
  }, []);

  const handleSwitchDemoRole = useCallback(async (targetRole: PrototypeUserRole) => {
    const res = await loginPrototypeAccount({ role: targetRole, isDemo: true });
    if (res.ok) {
      setAuthSession(res.session);
      await savePersistedPrototypeAuth(res.session);
    }
  }, []);

  const handleUpsertSession = useCallback(async (session: GroupVerificationSession) => {
    const withPending: GroupVerificationSession = {
      ...session,
      pending_sync: true,
      is_sample: false,
    };

    const nextLiveList = mergeSessionLists([withPending], liveSessionsRef.current).filter(
      (s) => !s.is_sample
    );
    liveSessionsRef.current = nextLiveList;
    setLiveSessions(nextLiveList);

    await savePersistedPrototypeSession(withPending, nextLiveList);

    if (typeof navigator === 'undefined' || navigator.onLine) {
      const syncedOk = await savePrototypeSessionOnServer(withPending);
      if (syncedOk) {
        const clean: GroupVerificationSession = { ...withPending, pending_sync: false };
        const syncedList = mergeSessionLists([clean], liveSessionsRef.current).filter(
          (s) => !s.is_sample
        );
        liveSessionsRef.current = syncedList;
        setLiveSessions(syncedList);
        await savePersistedPrototypeSession(clean, syncedList);
      }
    }
  }, []);

  if (!authSession) {
    return <PrototypeLoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  if (authSession.role === 'PETUGAS') {
    return (
      <OfficerWorkspace
        authSession={authSession}
        allSessions={allSessions}
        onUpsertSession={handleUpsertSession}
        onSwitchToHikerPortal={() => void handleSwitchDemoRole('PENDAKI')}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <HikerWorkspace
      authSession={authSession}
      savedLiveSessions={liveSessions}
      allSessions={allSessions}
      isOnline={isOnline}
      onUpsertSession={handleUpsertSession}
      onSwitchToOfficerPortal={() => void handleSwitchDemoRole('PETUGAS')}
      onLogout={handleLogout}
    />
  );
}
