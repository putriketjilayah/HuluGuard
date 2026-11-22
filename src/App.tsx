import { useEffect, useMemo, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AuthLoginScreen } from './components/AuthLoginScreen';
import { ExpeditionsPage, type ExpeditionSubTab } from './components/ExpeditionsPage';
import { HikerHome } from './components/HikerHome';
import { HistoryPage } from './components/HistoryPage';
import { HotspotMapReportPage } from './components/HotspotMapReportPage';
import { InspectionsPage } from './components/InspectionsPage';
import { OfficerHome } from './components/OfficerHome';
import { ProfilePage } from './components/ProfilePage';
import { RoleSelector } from './components/RoleSelector';
import { SettingsPage } from './components/SettingsPage';
import { DEFAULT_APP_SETTINGS, DEMO_HIKER_RAKA_UUID } from './data/demoData';
import { useOfflineStatus } from './hooks/useOfflineStatus';
import { I18nProvider } from './i18n/I18nContext';
import {
  createAccountForPhone,
  detectDeviceLabel,
} from './services/authService';
import {
  buildExpeditionSyncQueueItem,
  buildHotspotSyncQueueItem,
  buildProfileSyncQueueItem,
  runHybridCloudSync,
} from './services/syncService';
import {
  clearAllLocalData,
  deleteExpeditionPhoto,
  deleteExpeditionRecord,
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
  saveHotspotReport,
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
  HotspotReport,
  LanguageCode,
  PointLedgerEntry,
  QrLoginSession,
  SyncLogEntry,
  SyncQueueItem,
  TrustedDevice,
  UserRole,
  VerificationRecord,
  VerificationStatusCode,
  WasteClassId,
} from './types/huluguard';
import { applyOfficerDescentVerification } from './utils/descentVerificationDomain';
import { detectSyncConflict, generateUuid } from './utils/hikerDomain';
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
  const [hotspots, setHotspots] = useState<HotspotReport[]>([]);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const [activeSession, setActiveSession] = useState<AuthSession | null>(null);

  useEffect(() => {
    document.documentElement.lang = settings.preferred_language === 'en' ? 'en' : 'id';
  }, [settings.preferred_language]);

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      try {
        const data = await initializeOfflineStore();
        if (cancelled) return;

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
        setHotspots(data.hotspots);
        setSyncQueue(data.syncQueue);
        setSyncLogs(data.syncLogs);
        setActiveSession(data.activeSession);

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
    setHotspots(data.hotspots);
    setSyncQueue(data.syncQueue);
    setSyncLogs(data.syncLogs);
    setActiveSession(data.activeSession);
    return data;
  };

  const handleChangeLanguage = async (lang: LanguageCode) => {
    const nextSettings: AppSettings = {
      ...settings,
      preferred_language: lang,
    };
    setSettings(nextSettings);
    await saveSettings(nextSettings);

    if (activeHiker) {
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

  const handleQuickStartDemo = async (chosenRole: UserRole) => {
    let currentHikers = hikers;
    let sessionToKeep = activeSession;
    if (currentHikers.length === 0) {
      await resetToDemoData();
      const fresh = await reloadStore();
      currentHikers = fresh.hikers;
      sessionToKeep = fresh.activeSession;
    }

    const resolvedSession = sessionToKeep ?? (await loginWithDemoSession());
    const nextSettings: AppSettings = {
      ...settings,
      active_role: chosenRole,
      demo_seeded: true,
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
    setActivePage('beranda');
    setViewMode('app');
  };

  const handleCompleteQrDemoAuth = async (_qrSession: QrLoginSession) => {
    let targetHiker = hikers.find((h) => h.id === DEMO_HIKER_RAKA_UUID) ?? hikers[0];
    if (!targetHiker) {
      await resetToDemoData();
      const fresh = await reloadStore();
      targetHiker = fresh.hikers[0];
    }

    const nowIso = new Date().toISOString();
    const deviceId = generateUuid();
    const device: TrustedDevice = {
      id: deviceId,
      hiker_id: targetHiker.id,
      device_name: `QR Paired · ${detectDeviceLabel()}`,
      device_status: 'TRUSTED',
      last_active_at: nowIso,
      created_at: nowIso,
      is_current_device: true,
    };

    const session: AuthSession = {
      session_id: generateUuid(),
      hiker_uuid: targetHiker.id,
      hiker_id: targetHiker.hiker_id,
      method: 'qr',
      is_demo: true,
      authenticated_at: nowIso,
      device_id: deviceId,
    };

    await saveDeviceRecord(device);
    await saveSession(session);
    await saveSettings({ ...settings, active_role: 'pendaki' });
    await reloadStore();
    setActivePage('beranda');
    setViewMode('app');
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
    const result = applyOfficerCheckinVerification({
      expedition: params.expedition,
      officerId: settings.officer_id,
      officerName: settings.officer_name,
      postName: params.postName,
      decision: params.decision,
      verificationNote: params.verificationNote,
      qrPayloadDigest: params.qrPayloadDigest,
    });
    if (!result.ok) {
      return false;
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
      officerId: settings.officer_id,
      officerName: settings.officer_name,
      postName: params.postName,
      verificationNote: params.verificationNote,
      qrPayloadDigest: params.qrPayloadDigest,
    });
    if (!result.ok) {
      return false;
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

  const handleSaveHotspot = async (hotspot: HotspotReport) => {
    const queueItem = buildHotspotSyncQueueItem(
      hotspot,
      `Hotspot report: ${hotspot.area_label} (${hotspot.status})`
    );
    await saveHotspotReport(hotspot, queueItem);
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

  const handleRevokeDevice = async (deviceId: string) => {
    const target = devices.find((d) => d.id === deviceId);
    if (!target) return;
    await saveDeviceRecord({ ...target, device_status: 'REVOKED' });
    await reloadStore();
  };

  const handleSimulateSync = async (): Promise<{
    ok: boolean;
    errorMessage: string | null;
  }> => {
    const result = await runHybridCloudSync({
      expeditions,
      profiles: hikers,
      hotspots,
      queue: syncQueue,
    });

    const nextSettings: AppSettings = {
      ...settings,
      last_sync_at: result.syncedAt ?? settings.last_sync_at,
    };

    await persistSyncResult({
      expeditions: result.expeditions,
      profiles: result.profiles,
      hotspots: result.hotspots,
      queue: result.queue,
      logs: result.logs,
      settings: nextSettings,
    });
    await reloadStore();
    return {
      ok: result.ok,
      errorMessage: result.errorMessage,
    };
  };

  useEffect(() => {
    if (!isReady || !offlineState.isOnline) return;
    const hasPending =
      syncQueue.some((q) => q.status === 'PENDING') &&
      (expeditions.some((e) => e.sync_status === 'PENDING_SYNC') ||
        hotspots.some((h) => h.sync_status === 'PENDING_SYNC') ||
        hikers.some((p) => p.sync_status === 'PENDING_SYNC'));
    if (!hasPending) return;

    const timer = window.setTimeout(() => {
      void handleSimulateSync();
    }, 800);
    return () => window.clearTimeout(timer);
    // Intentionally trigger when connectivity switches back online
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, offlineState.isOnline]);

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
    await reloadStore();
    setActivePage('beranda');
  };

  const handleClearAll = async () => {
    await clearAllLocalData();
    await reloadStore();
    setViewMode('onboarding');
  };

  const handleLogout = async () => {
    await saveSession(null);
    setActiveSession(null);
    setViewMode('onboarding');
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
          onCompleteQrDemoAuth={handleCompleteQrDemoAuth}
        />
      ) : viewMode === 'onboarding' || !activeHiker ? (
        <RoleSelector
          offlineState={offlineState}
          currentRole={settings.active_role}
          hasActiveSession={Boolean(activeSession)}
          activeHikerName={activeHiker?.full_name ?? null}
          activeHikerId={activeHiker?.hiker_id ?? null}
          onChangeLanguage={(lang) => void handleChangeLanguage(lang)}
          onQuickStartDemo={(r) => void handleQuickStartDemo(r)}
          onOpenAuthScreen={() => setViewMode('auth')}
        />
      ) : (
        <AppShell
          role={settings.active_role}
          activePage={activePage}
          onNavigate={(page) => {
            if (page === 'ekspedisi') setExpeditionSubTab('create');
            setActivePage(page);
          }}
          onSwitchRole={() => setViewMode('onboarding')}
          offlineState={offlineState}
          activeHikerId={activeHiker.hiker_id}
        >
          {activePage === 'beranda' && settings.active_role === 'pendaki' && (
            <HikerHome
              activeHiker={activeHiker}
              expeditions={expeditions}
              verifications={verifications}
              hotspots={hotspots}
              onNavigate={setActivePage}
              onOpenExpeditionPhotoStep={(tab) => {
                setExpeditionSubTab(tab);
                setActivePage('ekspedisi');
              }}
            />
          )}

          {activePage === 'beranda' && settings.active_role === 'petugas' && (
            <OfficerHome
              expeditions={expeditions}
              hotspots={hotspots}
              settings={settings}
              onNavigate={setActivePage}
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
              initialSubTab={expeditionSubTab}
              onCreateExpedition={handleCreateExpedition}
              onAddExpeditionPhoto={handleAddExpeditionPhoto}
              onDeleteExpeditionPhoto={handleDeleteExpeditionPhoto}
              onConfirmLogistics={handleConfirmLogistics}
              onConfirmDescent={handleConfirmDescent}
            />
          )}

          {activePage === 'peta' && (
            <HotspotMapReportPage
              activeHiker={activeHiker}
              expeditions={expeditions}
              hotspots={hotspots}
              offlineState={offlineState}
              onSaveHotspot={handleSaveHotspot}
            />
          )}

          {activePage === 'pemeriksaan' && (
            <InspectionsPage
              expeditions={expeditions}
              photos={photos}
              checkinItems={checkinItems}
              expectedWaste={expectedWaste}
              descentWaste={descentWaste}
              verifications={verifications}
              hotspots={hotspots}
              settings={settings}
              onIssueCheckinStamp={handleIssueCheckinStamp}
              onFinalizeDescent={handleFinalizeDescent}
              onUpdateHotspot={handleSaveHotspot}
            />
          )}

          {activePage === 'riwayat' && (
            <HistoryPage
              role={settings.active_role}
              activeHiker={activeHiker}
              expeditions={expeditions}
              verifications={verifications}
              hotspots={hotspots}
              onDeleteExpedition={handleDeleteExpedition}
            />
          )}

          {activePage === 'profil' && (
            <ProfilePage
              activeHiker={activeHiker}
              phones={phones}
              devices={devices}
              pointLedger={pointLedger}
              hotspots={hotspots}
              onUpdateFullName={handleUpdateFullName}
              onUpdatePhone={handleUpdatePhone}
              onRevokeDevice={handleRevokeDevice}
              onNavigate={setActivePage}
            />
          )}

          {activePage === 'pengaturan' && (
            <SettingsPage
              settings={settings}
              expeditions={expeditions}
              syncQueue={syncQueue}
              syncLogs={syncLogs}
              offlineState={offlineState}
              onChangeLanguage={(lang) => void handleChangeLanguage(lang)}
              onSimulateSync={handleSimulateSync}
              onSimulateConflict={handleSimulateConflict}
              onResetDemo={handleResetDemo}
              onClearAll={handleClearAll}
              onLogout={handleLogout}
            />
          )}
        </AppShell>
      )}
    </I18nProvider>
  );
}
