import { useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AuthLoginScreen } from './components/AuthLoginScreen';
import { ExpeditionsPage, type ExpeditionSubTab } from './components/ExpeditionsPage';
import { HikerHome } from './components/HikerHome';
import { HistoryPage } from './components/HistoryPage';
import { InspectionsPage } from './components/InspectionsPage';
import { OfficerHome } from './components/OfficerHome';
import { ProfilePage } from './components/ProfilePage';
import { RoleSelector } from './components/RoleSelector';
import { SettingsPage } from './components/SettingsPage';
import { MOUNTAIN_REGISTRY } from './constants/mountains';
import { DEFAULT_APP_SETTINGS } from './data/demoData';
import { useOfflineStatus } from './hooks/useOfflineStatus';
import { I18nProvider } from './i18n/I18nContext';
import {
  createAccountForPhone,
  deleteHikerAccountOnServer,
  detectDeviceLabel,
  logoutHikerServerSession,
  logoutOfficerServerSession,
  registerOrLoginHikerToken,
  updateHikerPasswordOnServer,
  verifyOfficerBearerSession,
} from './services/authService';
import {
  buildExpeditionSyncQueueItem,
  buildProfileSyncQueueItem,
  fetchMountainCatalogFromServer,
  importMountainCatalogOnServer,
  runHybridCloudSync,
  updateTrailStatusOnServer,
} from './services/syncService';
import {
  clearAllLocalData,
  deleteExpeditionPhoto,
  deleteExpeditionRecord,
  deleteHikerAccountLocal,
  initializeOfflineStore,
  loadAllStoreData,
  loginWithDemoSession,
  persistSyncResult,
  resetToDemoData,
  saveCheckinAndExpectedWaste,
  saveDescentVerification,
  saveDescentWasteItems,
  saveDeviceRecord,
  saveExpeditionPhoto,
  saveExpeditionRecord,
  saveHikerAccountBundle,
  saveMountainCatalogCache,
  saveSession,
  saveSettings,
  saveVerificationStamp,
} from './storage/indexedDb';
import type {
  AppPage,
  AppSettings,
  AuthSession,
  CheckinItem,
  CheckinStampDecision,
  DescentWasteItem,
  ExpectedWasteItem,
  ExpeditionPhoto,
  ExpeditionRecord,
  HikerPhone,
  HikerProfile,
  LanguageCode,
  MountainCatalogAuditEntry,
  MountainRegistry,
  OfficerSession,
  PointLedgerEntry,
  SyncLogEntry,
  SyncQueueItem,
  TrailOperationalStatus,
  TrustedDevice,
  VerificationRecord,
  VerificationStatusCode,
  WasteClassId,
} from './types/huluguard';
import {
  applyOfficerDescentRevision,
  applyOfficerDescentVerification,
} from './utils/descentVerificationDomain';
import { detectSyncConflict, generateUuid, normalizePhoneE164 } from './utils/hikerDomain';
import { applyOfficerCheckinVerification } from './utils/qrStampDomain';

type ViewMode = 'onboarding' | 'auth' | 'app';

export default function App() {
  const offlineState = useOfflineStatus();

  const [isReady, setIsReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('onboarding');
  const [activePage, setActivePage] = useState<AppPage>('beranda');
  const [expeditionSubTab, setExpeditionSubTab] = useState<ExpeditionSubTab>('create');

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [hikers, setHikers] = useState<HikerProfile[]>([]);
  const [phones, setPhones] = useState<HikerPhone[]>([]);
  const [devices, setDevices] = useState<TrustedDevice[]>([]);
  const [expeditions, setExpeditions] = useState<ExpeditionRecord[]>([]);
  const [photos, setPhotos] = useState<ExpeditionPhoto[]>([]);
  const [checkinItems, setCheckinItems] = useState<CheckinItem[]>([]);
  const [expectedWaste, setExpectedWaste] = useState<ExpectedWasteItem[]>([]);
  const [descentWaste, setDescentWaste] = useState<DescentWasteItem[]>([]);
  const [verifications, setVerifications] = useState<VerificationRecord[]>([]);
  const [pointLedger, setPointLedger] = useState<PointLedgerEntry[]>([]);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const [activeSession, setActiveSession] = useState<AuthSession | null>(null);
  const [mountainCatalog, setMountainCatalog] = useState<MountainRegistry[]>(MOUNTAIN_REGISTRY);
  const [catalogAudits, setCatalogAudits] = useState<MountainCatalogAuditEntry[]>([]);

  // In-memory-only server-issued tokens (NEVER stored in IndexedDB/localStorage)
  const [hikerToken, setHikerToken] = useState<string | null>(null);
  const [officerToken, setOfficerToken] = useState<string | null>(null);
  const [officerSession, setOfficerSession] = useState<OfficerSession | null>(null);
  const isSyncingRef = useRef(false);

  useEffect(() => {
    document.documentElement.lang = settings.preferred_language === 'en' ? 'en' : 'id';
  }, [settings.preferred_language]);

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      try {
        const data = await initializeOfflineStore();
        if (cancelled) return;

        // Enforce role boundary: Officer access requires an active verified server token in memory.
        // On boot/refresh, never honor an unverified persisted 'petugas' role.
        let safeSettings = data.settings;
        if (safeSettings.active_role === 'petugas') {
          safeSettings = { ...safeSettings, active_role: 'pendaki' };
          await saveSettings(safeSettings);
        }

        setSettings(safeSettings);
        setHikers(data.hikers);
        setPhones(data.phones);
        setDevices(data.devices);
        setExpeditions(data.expeditions);
        setPhotos(data.photos);
        setCheckinItems(data.checkinItems);
        setExpectedWaste(data.expectedWaste);
        setDescentWaste(data.descentWaste);
        setVerifications(data.verifications);
        setPointLedger(data.pointLedger);
        setSyncQueue(data.syncQueue);
        setSyncLogs(data.syncLogs);
        setActiveSession(data.activeSession);
        setMountainCatalog(data.mountainCatalog);
        setCatalogAudits(data.catalogAudits);

        const params = new URLSearchParams(window.location.search);
        const autostart = params.get('autostart') === '1';

        if (autostart) {
          const demoSession = data.activeSession ?? (await loginWithDemoSession());
          if (!cancelled) {
            setActiveSession(demoSession);
            setViewMode('app');
          }
        } else if (
          data.activeSession &&
          data.hikers.some((h) => h.id === data.activeSession?.hiker_uuid)
        ) {
          setViewMode('app');
        }

        // Refresh official national mountain catalog from server when reachable
        if (navigator.onLine) {
          const remoteCatalog = await fetchMountainCatalogFromServer();
          if (!cancelled && remoteCatalog.ok && remoteCatalog.mountains) {
            setMountainCatalog(remoteCatalog.mountains);
            setCatalogAudits(remoteCatalog.audits ?? []);
            await saveMountainCatalogCache(
              remoteCatalog.mountains,
              remoteCatalog.audits ?? []
            );
          }
        }
      } catch {
        if (!cancelled) {
          setStorageError(
            'IndexedDB local storage is unavailable in this browser context.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsReady(true);
        }
      }
    }

    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  const activeHiker: HikerProfile | null = useMemo(() => {
    if (activeSession) {
      const matched = hikers.find((h) => h.id === activeSession.hiker_uuid);
      if (matched) return matched;
    }
    return hikers[0] ?? null;
  }, [activeSession, hikers]);

  // Effective role guard: never expose petugas view without verified officerSession & token
  const effectiveRole =
    settings.active_role === 'petugas' && officerSession && officerToken
      ? 'petugas'
      : 'pendaki';

  const reloadStore = async () => {
    const data = await loadAllStoreData();
    setSettings(data.settings);
    setHikers(data.hikers);
    setPhones(data.phones);
    setDevices(data.devices);
    setExpeditions(data.expeditions);
    setPhotos(data.photos);
    setCheckinItems(data.checkinItems);
    setExpectedWaste(data.expectedWaste);
    setDescentWaste(data.descentWaste);
    setVerifications(data.verifications);
    setPointLedger(data.pointLedger);
    setSyncQueue(data.syncQueue);
    setSyncLogs(data.syncLogs);
    setActiveSession(data.activeSession);
    setMountainCatalog(data.mountainCatalog);
    setCatalogAudits(data.catalogAudits);
    return data;
  };

  const ensureHikerServerToken = async (
    targetHiker: HikerProfile | null
  ): Promise<string | null> => {
    if (hikerToken) return hikerToken;
    if (!targetHiker || !offlineState.isOnline) return null;
    if (targetHiker.password_configured) {
      return null;
    }
    const authRes = await registerOrLoginHikerToken({
      hikerUuid: targetHiker.id,
      hikerId: targetHiker.hiker_id,
      fullName: targetHiker.full_name,
      preferredLanguage: targetHiker.preferred_language,
      mode: 'otp',
    });
    if (authRes.ok && authRes.token) {
      setHikerToken(authRes.token);
      return authRes.token;
    }
    return null;
  };

  const handleChangeLanguage = async (lang: LanguageCode) => {
    const nextSettings: AppSettings = {
      ...settings,
      preferred_language: lang,
    };
    setSettings(nextSettings);
    await saveSettings(nextSettings);

    if (activeHiker && activeSession) {
      const updatedProfile: HikerProfile = {
        ...activeHiker,
        preferred_language: lang,
        updated_at: new Date().toISOString(),
        sync_status: 'PENDING_SYNC',
        version: activeHiker.version + 1,
      };
      const queueItem = buildProfileSyncQueueItem(
        updatedProfile,
        'LANGUAGE_PREFERENCE',
        `Language preference set to ${lang}`
      );
      await saveHikerAccountBundle({
        profile: updatedProfile,
        queueItem,
      });
      await reloadStore();
    }
  };

  const handleEnterHikerWorkspace = async () => {
    let currentHikers = hikers;
    let sessionToKeep = activeSession;
    if (currentHikers.length === 0) {
      await resetToDemoData();
      const fresh = await reloadStore();
      currentHikers = fresh.hikers;
      sessionToKeep = fresh.activeSession;
    }

    const resolvedSession = sessionToKeep ?? (await loginWithDemoSession());
    const targetHiker =
      currentHikers.find((h) => h.id === resolvedSession.hiker_uuid) ?? currentHikers[0] ?? null;

    const nextSettings: AppSettings = {
      ...settings,
      active_role: 'pendaki',
      demo_seeded: true,
    };
    await saveSettings(nextSettings);
    setSettings(nextSettings);
    setActiveSession(resolvedSession);
    setActivePage('beranda');
    setViewMode('app');

    if (targetHiker && !targetHiker.password_configured && navigator.onLine) {
      void ensureHikerServerToken(targetHiker);
    }
  };

  const handleEnterOfficerWorkspace = async (params: {
    token: string;
    session: OfficerSession;
  }) => {
    const check = await verifyOfficerBearerSession(params.token);
    if (!check.valid || !check.session) {
      return;
    }
    setOfficerToken(params.token);
    setOfficerSession(check.session);

    let currentHikers = hikers;
    let resolvedSession = activeSession;
    if (currentHikers.length === 0) {
      await resetToDemoData();
      const fresh = await reloadStore();
      currentHikers = fresh.hikers;
      resolvedSession = fresh.activeSession;
    }
    if (!resolvedSession) {
      resolvedSession = await loginWithDemoSession();
    }

    const nextSettings: AppSettings = {
      ...settings,
      active_role: 'petugas',
      officer_id: check.session.officer_id,
      officer_name: check.session.officer_name,
    };
    await saveSettings(nextSettings);
    setSettings(nextSettings);
    setActiveSession(resolvedSession);
    setActivePage('beranda');
    setViewMode('app');
  };

  const handleCompleteOtpAuth = async (params: {
    e164Phone: string;
    fullName: string;
    existingHikerUuid: string | null;
  }) => {
    const nowIso = new Date().toISOString();

    if (params.existingHikerUuid) {
      const existing = hikers.find((h) => h.id === params.existingHikerUuid);
      if (existing) {
        const deviceId = generateUuid();
        const newDevice: TrustedDevice = {
          id: deviceId,
          hiker_id: existing.id,
          device_name: detectDeviceLabel(),
          device_status: 'TRUSTED',
          last_active_at: nowIso,
          created_at: nowIso,
          is_current_device: true,
        };
        const session: AuthSession = {
          session_id: generateUuid(),
          hiker_uuid: existing.id,
          hiker_id: existing.hiker_id,
          method: 'otp',
          is_demo: true,
          authenticated_at: nowIso,
          device_id: deviceId,
        };
        await saveDeviceRecord(newDevice);
        await saveSession(session);
        const nextSettings: AppSettings = { ...settings, active_role: 'pendaki' };
        await saveSettings(nextSettings);
        await reloadStore();
        setOfficerToken(null);
        setOfficerSession(null);
        if (offlineState.isOnline) {
          const authRes = await registerOrLoginHikerToken({
            hikerUuid: existing.id,
            hikerId: existing.hiker_id,
            fullName: existing.full_name,
            preferredLanguage: existing.preferred_language,
            mode: 'otp',
          });
          if (authRes.ok && authRes.token) {
            setHikerToken(authRes.token);
          }
        }
        setActivePage('beranda');
        setViewMode('app');
        return;
      }
    }

    const created = createAccountForPhone({
      e164Phone: params.e164Phone,
      fullName: params.fullName,
      language: settings.preferred_language,
      existingHikerIds: hikers.map((h) => h.hiker_id),
    });

    const queueItem = buildProfileSyncQueueItem(
      created.profile,
      'HIKER_PROFILE',
      `New individual hiker account (${created.profile.hiker_id})`
    );

    await saveHikerAccountBundle({
      profile: created.profile,
      phone: created.phone,
      device: created.device,
      queueItem,
    });
    await saveSession(created.session);
    await saveSettings({ ...settings, active_role: 'pendaki' });
    await reloadStore();
    setOfficerToken(null);
    setOfficerSession(null);

    if (offlineState.isOnline) {
      const authRes = await registerOrLoginHikerToken({
        hikerUuid: created.profile.id,
        hikerId: created.profile.hiker_id,
        fullName: created.profile.full_name,
        preferredLanguage: created.profile.preferred_language,
        mode: 'otp',
      });
      if (authRes.ok && authRes.token) {
        setHikerToken(authRes.token);
      }
    }

    setActivePage('beranda');
    setViewMode('app');
  };

  const handleCompletePasswordAuth = async (params: {
    identity: string;
    password: string;
  }): Promise<{ ok: boolean; errorMessage?: string }> => {
    const cleanIdentity = params.identity.trim();
    const upperIdentity = cleanIdentity.toUpperCase();
    const normalizedPhone = normalizePhoneE164(cleanIdentity);

    const phoneMatch = normalizedPhone
      ? phones.find((p) => p.phone_number === normalizedPhone)
      : undefined;

    const matchedHiker =
      (phoneMatch ? hikers.find((h) => h.id === phoneMatch.hiker_id) : undefined) ??
      hikers.find((h) => h.hiker_id.toUpperCase() === upperIdentity) ??
      hikers.find((h) => h.full_name.trim().toLowerCase() === cleanIdentity.toLowerCase()) ??
      null;

    if (!matchedHiker) {
      return {
        ok: false,
        errorMessage: 'Akun pendaki tidak ditemukan di perangkat ini. Gunakan OTP terlebih dahulu untuk mendaftar.',
      };
    }

    if (!offlineState.isOnline) {
      return {
        ok: false,
        errorMessage: 'Login kata sandi memerlukan koneksi ke server autentikasi.',
      };
    }

    const authRes = await registerOrLoginHikerToken({
      hikerUuid: matchedHiker.id,
      hikerId: matchedHiker.hiker_id,
      fullName: matchedHiker.full_name,
      preferredLanguage: matchedHiker.preferred_language,
      password: params.password,
      mode: 'password',
    });

    if (!authRes.ok || !authRes.token) {
      return {
        ok: false,
        errorMessage: authRes.errorMessage ?? 'Kata sandi salah atau belum dikonfigurasi.',
      };
    }

    const nowIso = new Date().toISOString();
    const deviceId = generateUuid();
    const device: TrustedDevice = {
      id: deviceId,
      hiker_id: matchedHiker.id,
      device_name: detectDeviceLabel(),
      device_status: 'TRUSTED',
      last_active_at: nowIso,
      created_at: nowIso,
      is_current_device: true,
    };
    const session: AuthSession = {
      session_id: generateUuid(),
      hiker_uuid: matchedHiker.id,
      hiker_id: matchedHiker.hiker_id,
      method: 'password',
      is_demo: false,
      authenticated_at: nowIso,
      device_id: deviceId,
    };
    await saveDeviceRecord(device);
    await saveSession(session);
    await saveSettings({ ...settings, active_role: 'pendaki' });
    await reloadStore();
    setOfficerToken(null);
    setOfficerSession(null);
    setHikerToken(authRes.token);
    setActivePage('beranda');
    setViewMode('app');
    return { ok: true };
  };

  const handleCreateExpedition = async (expedition: ExpeditionRecord) => {
    const queueItem = buildExpeditionSyncQueueItem(
      expedition,
      `New expedition (${expedition.hiker_id})`
    );
    await saveExpeditionRecord(expedition, queueItem);
    await reloadStore();
  };

  const handleAddExpeditionPhoto = async (photo: ExpeditionPhoto) => {
    await saveExpeditionPhoto(photo);
    setPhotos((prev) =>
      [...prev, photo].sort((a, b) => a.captured_at.localeCompare(b.captured_at))
    );
  };

  const handleDeleteExpeditionPhoto = async (photoId: string) => {
    await deleteExpeditionPhoto(photoId);
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
  };

  const handleConfirmLogistics = async (params: {
    expedition: ExpeditionRecord;
    items: CheckinItem[];
    expected: ExpectedWasteItem[];
  }) => {
    const nowIso = new Date().toISOString();
    const updatedExpedition: ExpeditionRecord = {
      ...params.expedition,
      logistics_confirmed_at: nowIso,
      updated_at: nowIso,
      sync_status: 'PENDING_SYNC',
      version: params.expedition.version + 1,
    };
    const queueItem: SyncQueueItem = {
      id: generateUuid(),
      idempotency_key: `idem-logistics-${updatedExpedition.id}-v${updatedExpedition.version}`,
      record_id: updatedExpedition.id,
      record_type: 'LOGISTICS_ITEMS',
      action_summary: `Logistics & Expected Waste confirmed (${updatedExpedition.hiker_id})`,
      base_version: updatedExpedition.version,
      created_at: nowIso,
      status: 'PENDING',
    };
    await saveCheckinAndExpectedWaste({
      expedition: updatedExpedition,
      checkinItems: params.items,
      expectedWaste: params.expected,
      queueItem,
    });
    await reloadStore();
  };

  const handleConfirmDescent = async (params: {
    expedition: ExpeditionRecord;
    items: DescentWasteItem[];
  }) => {
    const nowIso = new Date().toISOString();
    const updatedExpedition: ExpeditionRecord = {
      ...params.expedition,
      descent_status: 'REPORTED',
      descent_reported_at: nowIso,
      updated_at: nowIso,
      sync_status: 'PENDING_SYNC',
      version: params.expedition.version + 1,
    };
    const queueItem: SyncQueueItem = {
      id: generateUuid(),
      idempotency_key: `idem-descent-${updatedExpedition.id}-v${updatedExpedition.version}`,
      record_id: updatedExpedition.id,
      record_type: 'DESCENT_WASTE',
      action_summary: `Descent waste reported (${updatedExpedition.hiker_id})`,
      base_version: updatedExpedition.version,
      created_at: nowIso,
      status: 'PENDING',
    };
    await saveDescentWasteItems({
      expedition: updatedExpedition,
      descentItems: params.items,
      queueItem,
    });
    await reloadStore();
  };

  const handleIssueCheckinStamp = async (params: {
    expedition: ExpeditionRecord;
    postName: string;
    decision: CheckinStampDecision;
    verificationNote: string;
    qrPayloadDigest: string;
  }): Promise<boolean> => {
    if (!officerSession || !officerToken) {
      return false;
    }

    const result = applyOfficerCheckinVerification({
      expedition: params.expedition,
      officerId: officerSession.officer_id,
      officerName: officerSession.officer_name,
      postName: params.postName,
      decision: params.decision,
      verificationNote: params.verificationNote,
      qrPayloadDigest: params.qrPayloadDigest,
    });
    if (!result.ok) {
      return false;
    }

    if (offlineState.isOnline) {
      try {
        const resp = await fetch('/api/inspections/checkin-stamp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${officerToken}`,
          },
          body: JSON.stringify({
            expedition_id: result.expedition.id,
            hiker_uuid: result.expedition.hiker_uuid,
            mountain_id: result.expedition.mountain_id,
            decision: result.expedition.checkin_status,
            version: result.expedition.version,
          }),
        });
        if (!resp.ok) {
          if (resp.status === 401 || resp.status === 403) {
            return false;
          }
        }
      } catch {
        // Offline-graceful: keep locally in IndexedDB with PENDING_SYNC
      }
    }

    await saveVerificationStamp({
      expedition: result.expedition,
      verification: result.verification,
      queueItem: result.queueItem,
    });
    await reloadStore();
    return true;
  };

  const handleFinalizeDescent = async (params: {
    expedition: ExpeditionRecord;
    officerCounts: Partial<Record<WasteClassId, number>>;
    finalDecision: VerificationStatusCode;
    verificationNote: string;
    postName: string;
    qrPayloadDigest: string;
  }): Promise<boolean> => {
    if (!officerSession || !officerToken) {
      return false;
    }

    const expExpected = expectedWaste.filter(
      (ew) => ew.expedition_id === params.expedition.id
    );
    const expReported = descentWaste.filter(
      (dw) => dw.expedition_id === params.expedition.id
    );

    const result = applyOfficerDescentVerification({
      expedition: params.expedition,
      expectedWaste: expExpected,
      reportedDescent: expReported,
      officerCounts: params.officerCounts,
      finalDecision: params.finalDecision,
      officerId: officerSession.officer_id,
      officerName: officerSession.officer_name,
      postName: params.postName,
      verificationNote: params.verificationNote,
      qrPayloadDigest: params.qrPayloadDigest,
    });
    if (!result.ok) {
      return false;
    }

    if (offlineState.isOnline) {
      try {
        const resp = await fetch('/api/inspections/descent-finalize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${officerToken}`,
          },
          body: JSON.stringify({
            expedition_id: result.expedition.id,
            hiker_uuid: result.expedition.hiker_uuid,
            mountain_id: result.expedition.mountain_id,
            verification_status: result.expedition.verification_status,
            points_earned: result.expedition.points_earned,
            version: result.expedition.version,
          }),
        });
        if (resp.status === 401 || resp.status === 403) {
          return false;
        }
      } catch {
        // Offline-graceful: keep locally in IndexedDB with PENDING_SYNC
      }
    }

    await saveDescentVerification({
      expedition: result.expedition,
      descentItems: result.descentItems,
      verification: result.verification,
      ledgerEntry: result.ledgerEntry,
      queueItem: result.queueItem,
    });
    await reloadStore();
    return true;
  };

  const handleReviseDescent = async (params: {
    expedition: ExpeditionRecord;
    existingVerification: VerificationRecord;
    officerCounts: Partial<Record<WasteClassId, number>>;
    finalDecision: VerificationStatusCode;
    revisionReason: string;
    postName: string;
    qrPayloadDigest: string;
  }): Promise<boolean> => {
    if (!officerSession || !officerToken) {
      return false;
    }

    const expExpected = expectedWaste.filter(
      (ew) => ew.expedition_id === params.expedition.id
    );
    const expReported = descentWaste.filter(
      (dw) => dw.expedition_id === params.expedition.id
    );

    const result = applyOfficerDescentRevision({
      expedition: params.expedition,
      existingVerification: params.existingVerification,
      expectedWaste: expExpected,
      reportedDescent: expReported,
      officerCounts: params.officerCounts,
      finalDecision: params.finalDecision,
      officerId: officerSession.officer_id,
      officerName: officerSession.officer_name,
      postName: params.postName,
      revisionReason: params.revisionReason,
      qrPayloadDigest: params.qrPayloadDigest,
    });
    if (!result.ok) {
      return false;
    }

    if (offlineState.isOnline) {
      try {
        const resp = await fetch('/api/inspections/descent-revise', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${officerToken}`,
          },
          body: JSON.stringify({
            expedition_id: result.expedition.id,
            hiker_uuid: result.expedition.hiker_uuid,
            mountain_id: result.expedition.mountain_id,
            verification_status: result.expedition.verification_status,
            points_earned: result.expedition.points_earned,
            revision_reason: params.revisionReason,
            version: result.expedition.version,
          }),
        });
        if (resp.status === 401 || resp.status === 403) {
          return false;
        }
      } catch {
        // Offline-graceful: preserve locally with PENDING_SYNC
      }
    }

    await saveDescentVerification({
      expedition: result.expedition,
      descentItems: result.descentItems,
      verification: result.verification,
      ledgerEntry: result.ledgerEntry,
      queueItem: result.queueItem,
    });
    await reloadStore();
    return true;
  };

  const handleDeleteExpedition = async (expeditionId: string) => {
    await deleteExpeditionRecord(expeditionId);
    await reloadStore();
  };

  const handleUpdateFullName = async (fullName: string) => {
    if (!activeHiker) return;
    const updated: HikerProfile = {
      ...activeHiker,
      full_name: fullName,
      updated_at: new Date().toISOString(),
      sync_status: 'PENDING_SYNC',
      version: activeHiker.version + 1,
    };
    const queueItem = buildProfileSyncQueueItem(
      updated,
      'HIKER_PROFILE',
      `Updated full name (${updated.hiker_id})`
    );
    await saveHikerAccountBundle({ profile: updated, queueItem });
    await reloadStore();
  };

  const handleUpdateAvatar = async (dataUrl: string | null) => {
    if (!activeHiker) return;
    const updated: HikerProfile = {
      ...activeHiker,
      avatar_data_url: dataUrl,
      updated_at: new Date().toISOString(),
      sync_status: 'PENDING_SYNC',
      version: activeHiker.version + 1,
    };
    const queueItem = buildProfileSyncQueueItem(
      updated,
      'HIKER_PROFILE',
      `Updated profile avatar (${updated.hiker_id})`
    );
    await saveHikerAccountBundle({ profile: updated, queueItem });
    await reloadStore();
  };

  const handleUpdatePhone = async (e164Phone: string) => {
    if (!activeHiker) return;
    const nowIso = new Date().toISOString();
    const existingPrimary = phones.find(
      (p) => p.hiker_id === activeHiker.id && p.is_primary
    );
    const updatedPhone: HikerPhone = existingPrimary
      ? {
          ...existingPrimary,
          phone_number: e164Phone,
          is_verified: true,
          verified_at: nowIso,
        }
      : {
          id: generateUuid(),
          hiker_id: activeHiker.id,
          phone_number: e164Phone,
          is_verified: true,
          is_primary: true,
          verified_at: nowIso,
          created_at: nowIso,
        };

    const updatedProfile: HikerProfile = {
      ...activeHiker,
      updated_at: nowIso,
      sync_status: 'PENDING_SYNC',
      version: activeHiker.version + 1,
    };

    const queueItem = buildProfileSyncQueueItem(
      updatedProfile,
      'PHONE_UPDATE',
      `Updated primary E.164 phone (${activeHiker.hiker_id})`
    );

    await saveHikerAccountBundle({
      profile: updatedProfile,
      phone: updatedPhone,
      queueItem,
    });
    await reloadStore();
  };

  const handleUpdatePassword = async (
    newPassword: string
  ): Promise<{ ok: boolean; errorMessage?: string }> => {
    if (!activeHiker) {
      return { ok: false, errorMessage: 'Akun pendaki aktif tidak ditemukan.' };
    }
    const token = await ensureHikerServerToken(activeHiker);
    if (!token) {
      return {
        ok: false,
        errorMessage: 'Diperlukan sesi login aktif yang terautentikasi server untuk mengubah kata sandi.',
      };
    }
    const res = await updateHikerPasswordOnServer({ token, newPassword });
    if (!res.ok) return res;

    const updatedProfile: HikerProfile = {
      ...activeHiker,
      password_configured: true,
      updated_at: new Date().toISOString(),
      sync_status: 'PENDING_SYNC',
      version: activeHiker.version + 1,
    };
    const queueItem = buildProfileSyncQueueItem(
      updatedProfile,
      'HIKER_PROFILE',
      `Updated account password (${activeHiker.hiker_id})`
    );
    await saveHikerAccountBundle({ profile: updatedProfile, queueItem });
    await reloadStore();
    return { ok: true };
  };

  const handleRevokeDevice = async (deviceId: string) => {
    const target = devices.find((d) => d.id === deviceId);
    if (!target) return;
    await saveDeviceRecord({ ...target, device_status: 'REVOKED' });
    await reloadStore();
  };

  const handleUpdateTrailStatus = async (params: {
    mountainId: string;
    trailId: string;
    operationalStatus: TrailOperationalStatus;
    reason: string;
  }): Promise<{ ok: boolean; errorMessage?: string }> => {
    if (!officerToken) {
      return { ok: false, errorMessage: 'Otorisasi petugas diperlukan.' };
    }
    const res = await updateTrailStatusOnServer({
      officerToken,
      ...params,
    });
    if (!res.ok || !res.mountains) {
      return { ok: false, errorMessage: res.errorMessage };
    }
    setMountainCatalog(res.mountains);
    setCatalogAudits(res.audits ?? []);
    await saveMountainCatalogCache(res.mountains, res.audits ?? []);
    return { ok: true };
  };

  const handleImportMountainCatalog = async (params: {
    entries: MountainRegistry[];
    reason: string;
  }): Promise<{ ok: boolean; errorMessage?: string }> => {
    if (!officerToken) {
      return { ok: false, errorMessage: 'Otorisasi petugas diperlukan.' };
    }
    const res = await importMountainCatalogOnServer({
      officerToken,
      ...params,
    });
    if (!res.ok || !res.mountains) {
      return { ok: false, errorMessage: res.errorMessage };
    }
    setMountainCatalog(res.mountains);
    setCatalogAudits(res.audits ?? []);
    await saveMountainCatalogCache(res.mountains, res.audits ?? []);
    return { ok: true };
  };

  const handleSimulateSync = async (): Promise<{
    ok: boolean;
    errorMessage: string | null;
  }> => {
    if (isSyncingRef.current) {
      return { ok: false, errorMessage: 'Sinkronisasi sedang berjalan.' };
    }
    isSyncingRef.current = true;
    try {
      let authToken: string | null =
        effectiveRole === 'petugas' ? officerToken : hikerToken;
      if (!authToken && effectiveRole === 'pendaki' && activeHiker) {
        authToken = await ensureHikerServerToken(activeHiker);
      }

      const result = await runHybridCloudSync({
        expeditions,
        profiles: hikers,
        queue: syncQueue,
        authToken,
      });

      const nextSettings: AppSettings = {
        ...settings,
        last_sync_at: result.syncedAt ?? settings.last_sync_at,
      };

      await persistSyncResult({
        expeditions: result.expeditions,
        profiles: result.profiles,
        queue: result.queue,
        logs: result.logs,
        settings: nextSettings,
      });
      await reloadStore();
      return {
        ok: result.ok,
        errorMessage: result.errorMessage,
      };
    } finally {
      isSyncingRef.current = false;
    }
  };

  useEffect(() => {
    if (!isReady || !offlineState.isOnline || !activeSession) return;
    if (effectiveRole === 'pendaki' && activeHiker?.password_configured && !hikerToken) {
      return;
    }
    const hasPending =
      syncQueue.some((q) => q.status === 'PENDING') &&
      (expeditions.some((e) => e.sync_status === 'PENDING_SYNC') ||
        hikers.some((p) => p.sync_status === 'PENDING_SYNC'));
    if (!hasPending) return;

    const timer = window.setTimeout(() => {
      void handleSimulateSync();
    }, 800);
    return () => window.clearTimeout(timer);
    // Intentionally trigger when connectivity switches back online or session mounts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, offlineState.isOnline, activeSession?.session_id]);

  const handleSimulateConflict = async () => {
    const target =
      expeditions.find((e) => e.officer_id !== null) ?? expeditions[0];
    if (!target) return;

    const conflictCheck = detectSyncConflict(
      {
        version: target.version,
        updated_at: target.updated_at,
        verification_status: target.verification_status ?? 'MATCH',
        officer_id: target.officer_id ?? settings.officer_id,
      },
      {
        version: target.version + 1,
        updated_at: new Date().toISOString(),
        verification_status: target.verification_status ?? 'MATCH',
        officer_id: target.officer_id ?? settings.officer_id,
      }
    );

    const flagged: ExpeditionRecord = {
      ...target,
      officer_id: target.officer_id ?? settings.officer_id,
      verification_status: target.verification_status ?? 'MATCH',
      sync_status: conflictCheck.nextSyncStatus,
    };

    const logEntry: SyncLogEntry = {
      id: generateUuid(),
      record_id: target.id,
      record_type: 'EXPEDITION',
      sync_status: 'CONFLICT_REVIEW',
      error_message:
        'Officer verification decision protected from overwrite (CONFLICT_REVIEW).',
      synced_at: new Date().toISOString(),
    };

    await persistSyncResult({
      expeditions: [flagged],
      profiles: [],
      queue: [],
      logs: [logEntry],
      settings,
    });
    await reloadStore();
  };

  const handleResetDemo = async () => {
    await resetToDemoData();
    setOfficerToken(null);
    setOfficerSession(null);
    setHikerToken(null);
    await reloadStore();
    setActivePage('beranda');
  };

  const handleClearAll = async () => {
    await logoutHikerServerSession(hikerToken);
    await logoutOfficerServerSession(officerToken);
    setHikerToken(null);
    setOfficerToken(null);
    setOfficerSession(null);
    await clearAllLocalData();
    await reloadStore();
    setViewMode('onboarding');
  };

  const handleDeleteAccount = async () => {
    if (!activeHiker) return;
    await deleteHikerAccountOnServer(hikerToken);
    setHikerToken(null);
    setOfficerToken(null);
    setOfficerSession(null);
    await deleteHikerAccountLocal(activeHiker.id);
    await saveSettings({ ...settings, active_role: 'pendaki' });
    await reloadStore();
    setActivePage('beranda');
    setViewMode('onboarding');
  };

  const handleLogout = async () => {
    // Invalidate server session tokens, clear active IndexedDB session, and preserve unsynced local expeditions
    await logoutHikerServerSession(hikerToken);
    await logoutOfficerServerSession(officerToken);
    setHikerToken(null);
    setOfficerToken(null);
    setOfficerSession(null);
    await saveSession(null);
    const nextSettings: AppSettings = {
      ...settings,
      active_role: 'pendaki',
    };
    await saveSettings(nextSettings);
    setSettings(nextSettings);
    setActiveSession(null);
    setActivePage('beranda');
    setViewMode('onboarding');
  };

  const handleNavigate = (page: AppPage) => {
    if (page === 'pemeriksaan' && effectiveRole !== 'petugas') {
      setActivePage('beranda');
      return;
    }
    if (page === 'ekspedisi') setExpeditionSubTab('create');
    setActivePage(page);
  };

  return (
    <I18nProvider
      language={settings.preferred_language}
      onChangeLanguage={(lang) => void handleChangeLanguage(lang)}
    >
      {!isReady ? (
        <div className="min-h-dvh bg-[#F7F5ED] text-[#263F35] flex items-center justify-center p-6">
          <p className="text-sm text-[#3E5246]">HuluGuard…</p>
        </div>
      ) : storageError ? (
        <div className="min-h-dvh bg-[#F7F5ED] text-[#263F35] flex items-center justify-center p-6">
          <div className="max-w-md rounded-2xl border border-[#263F35]/15 bg-[#EAE9DD] p-6 space-y-2">
            <h1 className="text-lg font-semibold">IndexedDB Unavailable</h1>
            <p className="text-sm text-[#3E5246]">{storageError}</p>
          </div>
        </div>
      ) : viewMode === 'auth' ? (
        <AuthLoginScreen
          offlineState={offlineState}
          existingPhones={phones}
          existingHikers={hikers}
          onBack={() => setViewMode('onboarding')}
          onCompleteOtpAuth={handleCompleteOtpAuth}
          onCompletePasswordAuth={handleCompletePasswordAuth}
        />
      ) : viewMode === 'onboarding' || !activeSession || !activeHiker ? (
        <RoleSelector
          offlineState={offlineState}
          currentRole={effectiveRole}
          hasActiveSession={Boolean(activeSession)}
          activeHikerName={activeHiker?.full_name ?? null}
          activeHikerId={activeHiker?.hiker_id ?? null}
          onChangeLanguage={(lang) => void handleChangeLanguage(lang)}
          onEnterHikerWorkspace={() => void handleEnterHikerWorkspace()}
          onEnterOfficerWorkspace={handleEnterOfficerWorkspace}
          onOpenAuthScreen={() => setViewMode('auth')}
        />
      ) : (
        <AppShell
          role={effectiveRole}
          activePage={activePage}
          onNavigate={handleNavigate}
          onSwitchRole={() => setViewMode('onboarding')}
          offlineState={offlineState}
          activeHiker={activeHiker}
          officerSession={officerSession}
        >
          {activePage === 'beranda' && effectiveRole === 'pendaki' && (
            <HikerHome
              activeHiker={activeHiker}
              expeditions={expeditions}
              verifications={verifications}
              mountainCatalog={mountainCatalog}
              onNavigate={handleNavigate}
              onOpenExpeditionPhotoStep={(tab) => {
                setExpeditionSubTab(tab);
                setActivePage('ekspedisi');
              }}
            />
          )}

          {activePage === 'beranda' && effectiveRole === 'petugas' && officerSession && (
            <OfficerHome
              expeditions={expeditions}
              mountainCatalog={mountainCatalog}
              officerSession={officerSession}
              onNavigate={handleNavigate}
            />
          )}

          {activePage === 'ekspedisi' && (
            <ExpeditionsPage
              activeHiker={activeHiker}
              expeditions={expeditions}
              photos={photos}
              checkinItems={checkinItems}
              expectedWaste={expectedWaste}
              descentWaste={descentWaste}
              verifications={verifications}
              mountainCatalog={mountainCatalog}
              initialSubTab={expeditionSubTab}
              onCreateExpedition={handleCreateExpedition}
              onAddExpeditionPhoto={handleAddExpeditionPhoto}
              onDeleteExpeditionPhoto={handleDeleteExpeditionPhoto}
              onConfirmLogistics={handleConfirmLogistics}
              onConfirmDescent={handleConfirmDescent}
            />
          )}

          {activePage === 'pemeriksaan' && effectiveRole === 'petugas' && officerSession && (
            <InspectionsPage
              expeditions={expeditions}
              photos={photos}
              checkinItems={checkinItems}
              expectedWaste={expectedWaste}
              descentWaste={descentWaste}
              verifications={verifications}
              mountainCatalog={mountainCatalog}
              officerSession={officerSession}
              onIssueCheckinStamp={handleIssueCheckinStamp}
              onFinalizeDescent={handleFinalizeDescent}
              onReviseDescent={handleReviseDescent}
            />
          )}

          {activePage === 'riwayat' && (
            <HistoryPage
              role={effectiveRole}
              activeHiker={activeHiker}
              expeditions={expeditions}
              verifications={verifications}
              mountainCatalog={mountainCatalog}
              onDeleteExpedition={handleDeleteExpedition}
            />
          )}

          {activePage === 'profil' && (
            <ProfilePage
              activeHiker={activeHiker}
              phones={phones}
              devices={devices}
              pointLedger={pointLedger}
              mountainCatalog={mountainCatalog}
              onUpdateFullName={handleUpdateFullName}
              onUpdatePhone={handleUpdatePhone}
              onRevokeDevice={handleRevokeDevice}
              onNavigate={handleNavigate}
            />
          )}

          {activePage === 'pengaturan' && (
            <SettingsPage
              role={effectiveRole}
              activeHiker={activeHiker}
              phones={phones}
              settings={settings}
              officerSession={officerSession}
              expeditions={expeditions}
              syncQueue={syncQueue}
              syncLogs={syncLogs}
              mountainCatalog={mountainCatalog}
              catalogAudits={catalogAudits}
              offlineState={offlineState}
              onChangeLanguage={(lang) => void handleChangeLanguage(lang)}
              onUpdateFullName={handleUpdateFullName}
              onUpdatePhone={handleUpdatePhone}
              onUpdateAvatar={handleUpdateAvatar}
              onUpdatePassword={handleUpdatePassword}
              onUpdateTrailStatus={handleUpdateTrailStatus}
              onImportMountainCatalog={handleImportMountainCatalog}
              onSimulateSync={handleSimulateSync}
              onSimulateConflict={handleSimulateConflict}
              onResetDemo={handleResetDemo}
              onClearAll={handleClearAll}
              onDeleteAccount={handleDeleteAccount}
              onLogout={handleLogout}
            />
          )}
        </AppShell>
      )}
    </I18nProvider>
  );
}
