import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HikerWorkspace } from './components/HikerWorkspace';
import { OfficerWorkspace } from './components/OfficerWorkspace';
import { PrototypeLoginScreen } from './components/PrototypeLoginScreen';
import {
  buildSessionFromFirebaseUser,
  initializeFirebaseConnectionCheck,
  loadStewardsLeaderboardFromFirestore,
  signOutFromFirebase,
  subscribeToCommunityPostsFromFirestore,
  subscribeToFirebaseAuthChanges,
  subscribeToHikesFromFirestore,
  subscribeToUserProfileFromFirestore,
  syncCommunityPostToFirestore,
  syncHikeToFirestore,
  syncUserProfileToFirestore,
  toggleCommunityPostSupportInFirestore,
  updateHikerTrustScoreInFirestore,
} from './services/firebaseSyncService';
import {
  fetchPrototypeSessionsFromServer,
  savePrototypeSessionOnServer,
} from './services/geminiVisionService';
import {
  addPrototypeNotification,
  clearCompletedSessionPhotos,
  deleteLocalPrototypeAccount,
  loadPersistedCommunityPosts,
  loadPersistedPrototypeAuth,
  loadPersistedPrototypeSessions,
  loadPrototypeNotifications,
  markAllNotificationsRead,
  readSyncPrototypeAuthFallback,
  savePersistedCommunityPost,
  savePersistedPrototypeAuth,
  savePersistedPrototypeSession,
  updateLocalPrototypeProfile,
} from './storage/prototypeOfflineStore';
import type {
  CommunityPost,
  CommunityPostTag,
  GroupVerificationSession,
  PrototypeAuthSession,
  PrototypeNotification,
  StewardLeaderboardEntry,
  VerificationStatus,
} from './types/prototype';
import {
  SAMPLE_COMMUNITY_POSTS,
  SAMPLE_PROTOTYPE_SESSIONS,
  SAMPLE_STEWARDS_LEADERBOARD,
} from './utils/prototypeDomain';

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
      owner_uid: winner.owner_uid ?? loser.owner_uid,
      entry_post: winner.entry_post ?? loser.entry_post,
      exit_post: winner.exit_post ?? loser.exit_post,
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
      score_audit: winner.score_audit ?? loser.score_audit,
    });
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.is_sample !== b.is_sample) return a.is_sample ? 1 : -1;
    return b.created_at.localeCompare(a.created_at);
  });
}

function mergeCommunityPostLists(
  incoming: CommunityPost[],
  existing: CommunityPost[]
): CommunityPost[] {
  const byId = new Map<string, CommunityPost>();
  for (const p of existing) {
    byId.set(p.id, p);
  }
  for (const p of incoming) {
    const prev = byId.get(p.id);
    if (!prev || p.updated_at.localeCompare(prev.updated_at) >= 0) {
      byId.set(p.id, p);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.created_at.localeCompare(a.created_at);
  });
}

export default function App() {
  const [authSession, setAuthSession] = useState<PrototypeAuthSession | null>(() =>
    readSyncPrototypeAuthFallback()
  );
  const [liveSessions, setLiveSessions] = useState<GroupVerificationSession[]>([]);
  const [notifications, setNotifications] = useState<PrototypeNotification[]>([]);
  const [communityPosts, setCommunityPosts] = useState<CommunityPost[]>(SAMPLE_COMMUNITY_POSTS);
  const [stewardsLeaderboard, setStewardsLeaderboard] = useState<StewardLeaderboardEntry[]>(
    SAMPLE_STEWARDS_LEADERBOARD
  );
  const liveSessionsRef = useRef<GroupVerificationSession[]>([]);
  const communityPostsRef = useRef<CommunityPost[]>(SAMPLE_COMMUNITY_POSTS);
  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    liveSessionsRef.current = liveSessions;
  }, [liveSessions]);

  useEffect(() => {
    communityPostsRef.current = communityPosts;
  }, [communityPosts]);

  // Initialize Firestore connection check & Firebase Auth state observer
  // Auto-hydrates session from Firestore on fresh devices/tabs when Firebase Auth is active
  useEffect(() => {
    void initializeFirebaseConnectionCheck();
    const unsubAuth = subscribeToFirebaseAuthChanges((fbUser) => {
      setFirebaseUid(fbUser?.uid ?? null);
      if (fbUser) {
        setAuthSession((current) => {
          if (current && (current.firebase_uid === fbUser.uid || current.user_id === fbUser.uid)) {
            return current;
          }
          // Restore session asynchronously from Firestore when local storage is empty or mismatched
          void buildSessionFromFirebaseUser(
            fbUser,
            current?.role ?? 'PENDAKI',
            current?.display_name,
            Boolean(current?.is_demo),
            true
          ).then((restored) => {
            setAuthSession((prev) => prev ?? restored);
          });
          return current;
        });
      }
    });
    return () => unsubAuth();
  }, []);

  const hydrateData = useCallback(async (activeRef: { active: boolean }) => {
    const [persistedAuth, offlineSessions, persistedNotifs, persistedPosts] = await Promise.all([
      loadPersistedPrototypeAuth(),
      loadPersistedPrototypeSessions(),
      loadPrototypeNotifications(),
      loadPersistedCommunityPosts(),
    ]);

    if (!activeRef.active) return;
    if (persistedAuth) {
      setAuthSession((prev) => prev ?? persistedAuth);
    }
    setNotifications(persistedNotifs);
    if (persistedPosts.length > 0) {
      setCommunityPosts((prev) => {
        const merged = mergeCommunityPostLists(persistedPosts, prev);
        communityPostsRef.current = merged;
        return merged;
      });
    }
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

  // Hydrate persistent Auth + Offline sessions + Community + Server sessions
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

  // Firestore Real-Time Subscriptions for Profile, Hikes, Community Posts, and Leaderboard
  useEffect(() => {
    if (!authSession || !firebaseUid) return;

    const unsubProfile = subscribeToUserProfileFromFirestore(firebaseUid, (updates) => {
      setAuthSession((prev) => {
        if (!prev) return prev;
        const merged: PrototypeAuthSession = {
          ...prev,
          ...updates,
          role: prev.role,
        };
        void savePersistedPrototypeAuth(merged);
        return merged;
      });
    });

    const unsubHikes = subscribeToHikesFromFirestore(authSession.role, (cloudHikes) => {
      setLiveSessions((prev) => {
        const merged = mergeSessionLists(cloudHikes, prev).filter((s) => !s.is_sample);
        liveSessionsRef.current = merged;
        return merged;
      });
    });

    const unsubCommunity = subscribeToCommunityPostsFromFirestore((cloudPosts) => {
      setCommunityPosts((prev) => {
        const merged = mergeCommunityPostLists(cloudPosts, prev);
        communityPostsRef.current = merged;
        return merged;
      });
    });

    void loadStewardsLeaderboardFromFirestore().then((entries) => {
      setStewardsLeaderboard(entries);
    });

    return () => {
      if (unsubProfile) unsubProfile();
      if (unsubHikes) unsubHikes();
      if (unsubCommunity) unsubCommunity();
    };
  }, [authSession?.role, authSession?.user_id, firebaseUid]);

  // Flush pending offline queues whenever online or Firebase auth becomes active
  const flushPendingOfflineQueues = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const currentSessions = await loadPersistedPrototypeSessions();
    const pendingSessions = currentSessions.filter((s) => !s.is_sample && s.pending_sync);
    for (const item of pendingSessions) {
      const [serverOk, cloudOk] = await Promise.all([
        savePrototypeSessionOnServer(item),
        syncHikeToFirestore(item, firebaseUid ?? undefined),
      ]);
      if (serverOk || cloudOk) {
        const syncedItem = { ...item, pending_sync: false };
        await savePersistedPrototypeSession(syncedItem);
        setLiveSessions((prev) => {
          const merged = mergeSessionLists([syncedItem], prev).filter((s) => !s.is_sample);
          liveSessionsRef.current = merged;
          return merged;
        });
      }
    }

    const currentPosts = await loadPersistedCommunityPosts();
    const pendingPosts = currentPosts.filter((p) => p.pending_sync);
    for (const post of pendingPosts) {
      const synced = await syncCommunityPostToFirestore(post);
      if (synced) {
        const cleanPost: CommunityPost = { ...post, pending_sync: false };
        await savePersistedCommunityPost(cleanPost);
        setCommunityPosts((prev) => mergeCommunityPostLists([cleanPost], prev));
      }
    }
  }, [firebaseUid]);

  useEffect(() => {
    if (isOnline && firebaseUid) {
      void flushPendingOfflineQueues();
    }
  }, [isOnline, firebaseUid, flushPendingOfflineQueues]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void flushPendingOfflineQueues();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [flushPendingOfflineQueues]);

  const allOfficerSessions = useMemo(
    () => mergeSessionLists(liveSessions, SAMPLE_PROTOTYPE_SESSIONS),
    [liveSessions]
  );

  const handleLoginSuccess = useCallback((session: PrototypeAuthSession) => {
    setAuthSession(session);
    void savePersistedPrototypeAuth(session);
    void syncUserProfileToFirestore(session);
  }, []);

  const handleLogout = useCallback(() => {
    setAuthSession(null);
    liveSessionsRef.current = [];
    setLiveSessions([]);
    void savePersistedPrototypeAuth(null);
    void signOutFromFirebase();
    if (typeof window !== 'undefined') {
      window.history.replaceState({ hgLoggedOut: true }, '');
    }
  }, []);

  const handleUpsertSession = useCallback(
    async (session: GroupVerificationSession) => {
      const withOwner: GroupVerificationSession = {
        ...session,
        owner_uid: session.owner_uid || firebaseUid || authSession?.firebase_uid || authSession?.user_id,
        pending_sync: true,
        is_sample: false,
      };

      const nextLiveList = mergeSessionLists([withOwner], liveSessionsRef.current).filter(
        (s) => !s.is_sample
      );
      liveSessionsRef.current = nextLiveList;
      setLiveSessions(nextLiveList);

      await savePersistedPrototypeSession(withOwner, nextLiveList);

      if (typeof navigator === 'undefined' || navigator.onLine) {
        const [serverOk, cloudOk] = await Promise.all([
          savePrototypeSessionOnServer(withOwner),
          syncHikeToFirestore(withOwner, firebaseUid ?? undefined),
        ]);
        if (serverOk || cloudOk) {
          const clean: GroupVerificationSession = { ...withOwner, pending_sync: false };
          const syncedList = mergeSessionLists([clean], liveSessionsRef.current).filter(
            (s) => !s.is_sample
          );
          liveSessionsRef.current = syncedList;
          setLiveSessions(syncedList);
          await savePersistedPrototypeSession(clean, syncedList);
        }
      }
    },
    [authSession?.firebase_uid, authSession?.user_id, firebaseUid]
  );

  const handleOfficerTrustScoreUpdate = useCallback(
    async (
      ownerUid: string | undefined,
      finalStatus: VerificationStatus,
      previousFinalStatus?: VerificationStatus,
      wasAlreadyCleared?: boolean
    ) => {
      await updateHikerTrustScoreInFirestore({
        ownerUid,
        finalStatus,
        previousFinalStatus,
        wasAlreadyCleared,
      });
      const entries = await loadStewardsLeaderboardFromFirestore();
      setStewardsLeaderboard(entries);
    },
    []
  );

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
      trust_score?: number;
      verified_hikes_count?: number;
      plus_one_count?: number;
      review_violation_count?: number;
    }) => {
      if (!authSession) return;
      const updated = await updateLocalPrototypeProfile(authSession, updates);
      setAuthSession(updated);
      await syncUserProfileToFirestore(updated);
    },
    [authSession]
  );

  const handleCreateCommunityPost = useCallback(
    async (params: {
      tag: CommunityPostTag;
      mountain_name: string;
      trail_name?: string;
      content: string;
      photo_url?: string;
      pinned?: boolean;
    }) => {
      if (!authSession) return;
      const nowIso = new Date().toISOString();
      const post: CommunityPost = {
        id: `post-${Date.now()}-${Math.round(Math.random() * 1000)}`,
        author_uid: firebaseUid || authSession.firebase_uid || authSession.user_id,
        author_name: authSession.display_name,
        author_role: authSession.role,
        author_hiker_id: authSession.hiker_id,
        author_trust_score: authSession.trust_score ?? 5.0,
        kind:
          authSession.role === 'PETUGAS' && params.tag === 'Pengumuman Basecamp'
            ? 'announcement'
            : 'post',
        tag: params.tag,
        mountain_name: params.mountain_name,
        trail_name: params.trail_name,
        content: params.content,
        photo_url: params.photo_url,
        supporter_uids: [],
        pinned: Boolean(params.pinned && authSession.role === 'PETUGAS'),
        pending_sync: true,
        created_at: nowIso,
        updated_at: nowIso,
      };

      const nextList = mergeCommunityPostLists([post], communityPostsRef.current);
      communityPostsRef.current = nextList;
      setCommunityPosts(nextList);
      await savePersistedCommunityPost(post, nextList);

      const synced = await syncCommunityPostToFirestore(post);
      if (synced) {
        const cleanPost = { ...post, pending_sync: false };
        const cleanList = mergeCommunityPostLists([cleanPost], communityPostsRef.current);
        communityPostsRef.current = cleanList;
        setCommunityPosts(cleanList);
        await savePersistedCommunityPost(cleanPost, cleanList);
      }
    },
    [authSession, firebaseUid]
  );

  const handleToggleCommunitySupport = useCallback(
    async (post: CommunityPost) => {
      if (!authSession) return;
      const actorUid = firebaseUid || authSession.firebase_uid || authSession.user_id;
      const already = post.supporter_uids.includes(actorUid);
      const nextSupporters = already
        ? post.supporter_uids.filter((u) => u !== actorUid)
        : [...post.supporter_uids, actorUid];

      const updatedPost: CommunityPost = {
        ...post,
        supporter_uids: nextSupporters,
        updated_at: new Date().toISOString(),
      };
      const nextList = mergeCommunityPostLists([updatedPost], communityPostsRef.current);
      communityPostsRef.current = nextList;
      setCommunityPosts(nextList);
      await savePersistedCommunityPost(updatedPost, nextList);

      await toggleCommunityPostSupportInFirestore(post, actorUid);
    },
    [authSession, firebaseUid]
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
    await signOutFromFirebase();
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
        communityPosts={communityPosts}
        stewardsLeaderboard={stewardsLeaderboard}
        onUpsertSession={handleUpsertSession}
        onFinalizeTrustScore={handleOfficerTrustScoreUpdate}
        onAddNotification={handleAddNotification}
        onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        onUpdateProfile={handleUpdateProfile}
        onCreateCommunityPost={handleCreateCommunityPost}
        onToggleCommunitySupport={handleToggleCommunitySupport}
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
      communityPosts={communityPosts}
      stewardsLeaderboard={stewardsLeaderboard}
      onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
      onUpsertSession={handleUpsertSession}
      onAddNotification={handleAddNotification}
      onUpdateProfile={handleUpdateProfile}
      onCreateCommunityPost={handleCreateCommunityPost}
      onToggleCommunitySupport={handleToggleCommunitySupport}
      onClearCompletedPhotos={handleClearCompletedPhotos}
      onDeleteAccount={handleDeleteAccount}
      onLogout={handleLogout}
    />
  );
}
