import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HikerWorkspace } from './components/HikerWorkspace';
import { OfficerWorkspace } from './components/OfficerWorkspace';
import { PrototypeLoginScreen } from './components/PrototypeLoginScreen';
import {
  fetchPrototypeSessionsFromServer,
  savePrototypeSessionOnServer,
} from './services/geminiVisionService';
import {
  addPrototypeNotification,
  clearCompletedSessionPhotos,
  deleteLocalPrototypeAccount,
  loadPersistedPrototypeAuth,
  loadPersistedPrototypeSessions,
  loadPrototypeNotifications,
  markAllNotificationsRead,
  readSyncPrototypeAuthFallback,
  savePersistedPrototypeAuth,
  savePersistedPrototypeSession,
  updateLocalPrototypeProfile,
} from './storage/prototypeOfflineStore';
import type {
  GroupVerificationSession,
  PrototypeAuthSession,
  PrototypeNotification,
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
        checkin_photo_urls: s.checkin_photo_urls ?? prev.checkin_photo_urls,
        descent_photo_url: s.descent_photo_url ?? prev.descent_photo_url,
        descent_photo_urls: s.descent_photo_urls ?? prev.descent_photo_urls,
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
  const [notifications, setNotifications] = useState<PrototypeNotification[]>([]);
  const liveSessionsRef = useRef<GroupVerificationSession[]>([]);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    liveSessionsRef.current = liveSessions;
  }, [liveSessions]);

  // Hydrate persistent Auth + Offline sessions + Notifications + Server sessions
  useEffect(() => {
    let active = true;

    void (async () => {
      const [persistedAuth, offlineSessions, persistedNotifs] = await Promise.all([
        loadPersistedPrototypeAuth(),
        loadPersistedPrototypeSessions(),
        loadPrototypeNotifications(),
      ]);

      if (!active) return;
      if (persistedAuth) {
        setAuthSession((prev) => prev ?? persistedAuth);
      }
      if (persistedNotifs.length > 0) {
        setNotifications(persistedNotifs);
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

  const allOfficerSessions = useMemo(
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

  const handleAddNotification = useCallback(async (notif: PrototypeNotification) => {
    const next = await addPrototypeNotification(notif);
    setNotifications(next);
  }, []);

  const handleMarkAllNotificationsRead = useCallback(async () => {
    if (!authSession) return;
    const next = await markAllNotificationsRead(
      authSession.role,
      authSession.email,
      authSession.hiker_id
    );
    setNotifications(next);
  }, [authSession]);

  const handleUpdateProfile = useCallback(
    async (updates: {
      display_name?: string;
      phone?: string;
      city?: string;
      emergency_contact?: string;
      post_name?: string;
      notify_discrepancy?: boolean;
    }) => {
      if (!authSession) return;
      const updated = await updateLocalPrototypeProfile(authSession, updates);
      setAuthSession(updated);
    },
    [authSession]
  );

  const handleClearCompletedPhotos = useCallback(async (): Promise<number> => {
    if (!authSession) return 0;
    const { clearedCount, updatedSessions } = await clearCompletedSessionPhotos(
      authSession.email,
      authSession.hiker_id
    );
    liveSessionsRef.current = updatedSessions;
    setLiveSessions(updatedSessions);
    return clearedCount;
  }, [authSession]);

  const handleDeleteAccount = useCallback(async () => {
    if (!authSession) return;
    const remainingSessions = await deleteLocalPrototypeAccount(authSession);
    liveSessionsRef.current = remainingSessions;
    setLiveSessions(remainingSessions);
    const notifs = await loadPrototypeNotifications();
    setNotifications(notifs);
    setAuthSession(null);
  }, [authSession]);

  if (!authSession) {
    return <PrototypeLoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  if (authSession.role === 'PETUGAS') {
    return (
      <OfficerWorkspace
        authSession={authSession}
        allSessions={allOfficerSessions}
        notifications={notifications}
        onUpsertSession={handleUpsertSession}
        onAddNotification={handleAddNotification}
        onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        onUpdateProfile={handleUpdateProfile}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <HikerWorkspace
      authSession={authSession}
      savedLiveSessions={liveSessions}
      isOnline={isOnline}
      notifications={notifications}
      onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
      onUpsertSession={handleUpsertSession}
      onAddNotification={handleAddNotification}
      onUpdateProfile={handleUpdateProfile}
      onClearCompletedPhotos={handleClearCompletedPhotos}
      onDeleteAccount={handleDeleteAccount}
      onLogout={handleLogout}
    />
  );
}
