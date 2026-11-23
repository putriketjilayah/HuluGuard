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

const STAGE_ORDER: Record<string, number> = {
  DRAFT_CHECKIN: 0,
  QR_CHECKIN_ISSUED: 1,
  ACTIVE_HIKING: 2,
  DESCENT_ANALYZED: 3,
  CLEARED: 4,
};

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
    if (!prev) {
      byId.set(s.id, s);
      continue;
    }
    const prevRank = STAGE_ORDER[prev.expedition_stage ?? 'DRAFT_CHECKIN'] ?? 0;
    const nextRank = STAGE_ORDER[s.expedition_stage ?? 'DRAFT_CHECKIN'] ?? 0;
    const chooseIncoming =
      nextRank > prevRank ||
      (nextRank === prevRank && s.verified_at.localeCompare(prev.verified_at) >= 0);

    const winner = chooseIncoming ? s : prev;
    const loser = chooseIncoming ? prev : s;

    byId.set(s.id, {
      ...winner,
      checkin_photo_url: winner.checkin_photo_url ?? loser.checkin_photo_url ?? null,
      checkin_photo_urls:
        winner.checkin_photo_urls && winner.checkin_photo_urls.length > 0
          ? winner.checkin_photo_urls
          : loser.checkin_photo_urls,
      descent_photo_url: winner.descent_photo_url ?? loser.descent_photo_url ?? null,
      descent_photo_urls:
        winner.descent_photo_urls && winner.descent_photo_urls.length > 0
          ? winner.descent_photo_urls
          : loser.descent_photo_urls,
      checkin_verified_at: winner.checkin_verified_at ?? loser.checkin_verified_at ?? null,
      cleared_at: winner.cleared_at ?? loser.cleared_at ?? null,
    });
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

  const hydrateData = useCallback(async (activeRef: { active: boolean }) => {
    const [persistedAuth, offlineSessions, persistedNotifs] = await Promise.all([
      loadPersistedPrototypeAuth(),
      loadPersistedPrototypeSessions(),
      loadPrototypeNotifications(),
    ]);

    if (!activeRef.active) return;
    if (persistedAuth) {
      setAuthSession((prev) => prev ?? persistedAuth);
    }
    setNotifications(persistedNotifs);
    if (offlineSessions.length > 0) {
      setLiveSessions((prev) => {
        const merged = mergeSessionLists(offlineSessions, prev).filter((s) => !s.is_sample);
        liveSessionsRef.current = merged;
        return merged;
      });
    }

    const serverSessions = await fetchPrototypeSessionsFromServer();
    if (!activeRef.active || !serverSessions) return;
    const serverLive = serverSessions.filter((s) => !s.is_sample);
    if (serverLive.length > 0) {
      setLiveSessions((prev) => {
        const merged = mergeSessionLists(serverLive, prev).filter((s) => !s.is_sample);
        liveSessionsRef.current = merged;
        return merged;
      });
    }
  }, []);

  // Hydrate persistent Auth + Offline sessions + Notifications + Server sessions on mount & auth switch
  useEffect(() => {
    const state = { active: true };
    void hydrateData(state);

    const handleFocus = () => {
      void hydrateData(state);
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      state.active = false;
      window.removeEventListener('focus', handleFocus);
    };
  }, [authSession?.user_id, hydrateData]);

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
    if (typeof window !== 'undefined') {
      window.history.replaceState({ hgLoggedOut: true }, '');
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
      bio?: string;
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
