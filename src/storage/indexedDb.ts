import { MOUNTAIN_REGISTRY } from '../constants/mountains';
import {
  DEFAULT_APP_SETTINGS,
  DEMO_CHECKIN_ITEMS,
  DEMO_DESCENT_WASTE,
  DEMO_DEVICES,
  DEMO_EXPECTED_WASTE,
  DEMO_EXPEDITIONS,
  DEMO_HIKERS,
  DEMO_PHONES,
  DEMO_POINT_LEDGER,
  DEMO_SESSION,
  DEMO_VERIFICATIONS,
} from '../data/demoData';
import type {
  AppSettings,
  AuthSession,
  CheckinItem,
  DescentWasteItem,
  ExpectedWasteItem,
  ExpeditionPhoto,
  ExpeditionRecord,
  HikerPhone,
  HikerProfile,
  HotspotReport,
  MountainCatalogAuditEntry,
  MountainRegistry,
  PointLedgerEntry,
  SyncLogEntry,
  SyncQueueItem,
  TrustedDevice,
  VerificationRecord,
} from '../types/huluguard';

const DB_NAME = 'huluguard_offline_db';
const DB_VERSION = 6;

const STORES = {
  HIKERS: 'hikers',
  PHONES: 'hiker_phones',
  DEVICES: 'devices',
  EXPEDITIONS: 'expeditions',
  PHOTOS: 'expedition_photos',
  CHECKIN_ITEMS: 'checkin_items',
  EXPECTED_WASTE: 'expected_waste',
  DESCENT_WASTE: 'descent_waste',
  VERIFICATIONS: 'verifications',
  POINT_LEDGER: 'point_ledger',
  HOTSPOTS: 'hotspots', // Kept only for non-destructive schema migration of older clients
  SYNC_QUEUE: 'sync_queue',
  SYNC_LOGS: 'sync_logs',
  SETTINGS: 'settings',
  SESSIONS: 'sessions',
  MOUNTAIN_CATALOG: 'mountain_catalog',
  CATALOG_AUDITS: 'catalog_audits',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.HIKERS)) {
        const s = db.createObjectStore(STORES.HIKERS, { keyPath: 'id' });
        s.createIndex('hiker_id', 'hiker_id', { unique: true });
      }
      if (!db.objectStoreNames.contains(STORES.PHONES)) {
        const s = db.createObjectStore(STORES.PHONES, { keyPath: 'id' });
        s.createIndex('hiker_id', 'hiker_id', { unique: false });
        s.createIndex('phone_number', 'phone_number', { unique: true });
      }
      if (!db.objectStoreNames.contains(STORES.DEVICES)) {
        const s = db.createObjectStore(STORES.DEVICES, { keyPath: 'id' });
        s.createIndex('hiker_id', 'hiker_id', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.EXPEDITIONS)) {
        const s = db.createObjectStore(STORES.EXPEDITIONS, { keyPath: 'id' });
        s.createIndex('hiker_uuid', 'hiker_uuid', { unique: false });
        s.createIndex('mountain_id', 'mountain_id', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.PHOTOS)) {
        const s = db.createObjectStore(STORES.PHOTOS, { keyPath: 'id' });
        s.createIndex('expedition_id', 'expedition_id', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.CHECKIN_ITEMS)) {
        const s = db.createObjectStore(STORES.CHECKIN_ITEMS, { keyPath: 'id' });
        s.createIndex('expedition_id', 'expedition_id', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.EXPECTED_WASTE)) {
        const s = db.createObjectStore(STORES.EXPECTED_WASTE, { keyPath: 'id' });
        s.createIndex('expedition_id', 'expedition_id', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.DESCENT_WASTE)) {
        const s = db.createObjectStore(STORES.DESCENT_WASTE, { keyPath: 'id' });
        s.createIndex('expedition_id', 'expedition_id', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.VERIFICATIONS)) {
        const s = db.createObjectStore(STORES.VERIFICATIONS, { keyPath: 'id' });
        s.createIndex('expedition_id', 'expedition_id', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.POINT_LEDGER)) {
        const s = db.createObjectStore(STORES.POINT_LEDGER, { keyPath: 'id' });
        s.createIndex('hiker_uuid', 'hiker_uuid', { unique: false });
        s.createIndex('expedition_id', 'expedition_id', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.HOTSPOTS)) {
        const s = db.createObjectStore(STORES.HOTSPOTS, { keyPath: 'id' });
        s.createIndex('mountain_id', 'mountain_id', { unique: false });
        s.createIndex('reporter_hiker_uuid', 'reporter_hiker_uuid', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.SYNC_QUEUE)) {
        db.createObjectStore(STORES.SYNC_QUEUE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.SYNC_LOGS)) {
        db.createObjectStore(STORES.SYNC_LOGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.SESSIONS)) {
        db.createObjectStore(STORES.SESSIONS, { keyPath: 'session_id' });
      }
      if (!db.objectStoreNames.contains(STORES.MOUNTAIN_CATALOG)) {
        db.createObjectStore(STORES.MOUNTAIN_CATALOG, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.CATALOG_AUDITS)) {
        db.createObjectStore(STORES.CATALOG_AUDITS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });

  return dbPromise;
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => {
      const err = tx.error;
      if (err && err.name === 'QuotaExceededError') {
        reject(new Error('STORAGE_FULL_QUOTA_EXCEEDED'));
        return;
      }
      reject(err ?? new Error('IndexedDB transaction failed'));
    };
    tx.onabort = () => {
      const err = tx.error;
      if (err && err.name === 'QuotaExceededError') {
        reject(new Error('STORAGE_FULL_QUOTA_EXCEEDED'));
        return;
      }
      reject(err ?? new Error('IndexedDB transaction aborted'));
    };
  });
}

export interface FullStoreSnapshot {
  settings: AppSettings;
  hikers: HikerProfile[];
  phones: HikerPhone[];
  devices: TrustedDevice[];
  expeditions: ExpeditionRecord[];
  photos: ExpeditionPhoto[];
  checkinItems: CheckinItem[];
  expectedWaste: ExpectedWasteItem[];
  descentWaste: DescentWasteItem[];
  verifications: VerificationRecord[];
  pointLedger: PointLedgerEntry[];
  syncQueue: SyncQueueItem[];
  syncLogs: SyncLogEntry[];
  activeSession: AuthSession | null;
  mountainCatalog: MountainRegistry[];
  catalogAudits: MountainCatalogAuditEntry[];
}

export async function initializeOfflineStore(): Promise<FullStoreSnapshot> {
  const db = await openDb();
  const existingSettings = await getSettings();

  if (!existingSettings) {
    const tx = db.transaction(
      [
        STORES.SETTINGS,
        STORES.HIKERS,
        STORES.PHONES,
        STORES.DEVICES,
        STORES.EXPEDITIONS,
        STORES.CHECKIN_ITEMS,
        STORES.EXPECTED_WASTE,
        STORES.DESCENT_WASTE,
        STORES.VERIFICATIONS,
        STORES.POINT_LEDGER,
        STORES.SYNC_QUEUE,
        STORES.MOUNTAIN_CATALOG,
      ],
      'readwrite'
    );
    tx.objectStore(STORES.SETTINGS).put(DEFAULT_APP_SETTINGS);
    for (const h of DEMO_HIKERS) tx.objectStore(STORES.HIKERS).put(h);
    for (const p of DEMO_PHONES) tx.objectStore(STORES.PHONES).put(p);
    for (const d of DEMO_DEVICES) tx.objectStore(STORES.DEVICES).put(d);
    for (const e of DEMO_EXPEDITIONS) tx.objectStore(STORES.EXPEDITIONS).put(e);
    for (const ci of DEMO_CHECKIN_ITEMS) tx.objectStore(STORES.CHECKIN_ITEMS).put(ci);
    for (const ew of DEMO_EXPECTED_WASTE) tx.objectStore(STORES.EXPECTED_WASTE).put(ew);
    for (const dw of DEMO_DESCENT_WASTE) tx.objectStore(STORES.DESCENT_WASTE).put(dw);
    for (const v of DEMO_VERIFICATIONS) tx.objectStore(STORES.VERIFICATIONS).put(v);
    for (const pl of DEMO_POINT_LEDGER) tx.objectStore(STORES.POINT_LEDGER).put(pl);
    for (const m of MOUNTAIN_REGISTRY) tx.objectStore(STORES.MOUNTAIN_CATALOG).put(m);

    tx.objectStore(STORES.SYNC_QUEUE).put({
      id: '99999999-aaaa-4999-8999-000000000001',
      idempotency_key: 'idem-demo-nadia-v1',
      record_id: DEMO_EXPEDITIONS[3].id,
      record_type: 'EXPEDITION',
      action_summary: 'Expedition check-in awaiting sync (HK-4N8Q3W)',
      base_version: 1,
      created_at: '2026-11-20T01:42:00.000Z',
      status: 'PENDING',
    } satisfies SyncQueueItem);

    await txDone(tx);
  } else {
    // Ensure national mountain catalog is seeded when upgrading from DB_VERSION < 6
    const txCheck = db.transaction([STORES.MOUNTAIN_CATALOG], 'readonly');
    const cachedMountains = await reqPromise<MountainRegistry[]>(
      txCheck.objectStore(STORES.MOUNTAIN_CATALOG).getAll()
    );
    if (cachedMountains.length < MOUNTAIN_REGISTRY.length) {
      const existingIds = new Set(cachedMountains.map((m) => m.id));
      const txSeed = db.transaction([STORES.MOUNTAIN_CATALOG], 'readwrite');
      const store = txSeed.objectStore(STORES.MOUNTAIN_CATALOG);
      for (const m of MOUNTAIN_REGISTRY) {
        if (!existingIds.has(m.id)) {
          store.put(m);
        }
      }
      await txDone(txSeed);
    }
  }

  return loadAllStoreData();
}

export async function loadAllStoreData(): Promise<FullStoreSnapshot> {
  const db = await openDb();
  const tx = db.transaction(
    [
      STORES.SETTINGS,
      STORES.HIKERS,
      STORES.PHONES,
      STORES.DEVICES,
      STORES.EXPEDITIONS,
      STORES.PHOTOS,
      STORES.CHECKIN_ITEMS,
      STORES.EXPECTED_WASTE,
      STORES.DESCENT_WASTE,
      STORES.VERIFICATIONS,
      STORES.POINT_LEDGER,
      STORES.SYNC_QUEUE,
      STORES.SYNC_LOGS,
      STORES.SESSIONS,
      STORES.MOUNTAIN_CATALOG,
      STORES.CATALOG_AUDITS,
    ],
    'readonly'
  );

  const [
    settingsRes,
    hikers,
    phones,
    devices,
    expeditions,
    photos,
    checkinItems,
    expectedWaste,
    descentWaste,
    verifications,
    pointLedger,
    syncQueue,
    syncLogs,
    sessions,
    mountainCatalog,
    catalogAudits,
  ] = await Promise.all([
    reqPromise<AppSettings | undefined>(tx.objectStore(STORES.SETTINGS).get('app_settings')),
    reqPromise<HikerProfile[]>(tx.objectStore(STORES.HIKERS).getAll()),
    reqPromise<HikerPhone[]>(tx.objectStore(STORES.PHONES).getAll()),
    reqPromise<TrustedDevice[]>(tx.objectStore(STORES.DEVICES).getAll()),
    reqPromise<ExpeditionRecord[]>(tx.objectStore(STORES.EXPEDITIONS).getAll()),
    reqPromise<ExpeditionPhoto[]>(tx.objectStore(STORES.PHOTOS).getAll()),
    reqPromise<CheckinItem[]>(tx.objectStore(STORES.CHECKIN_ITEMS).getAll()),
    reqPromise<ExpectedWasteItem[]>(tx.objectStore(STORES.EXPECTED_WASTE).getAll()),
    reqPromise<DescentWasteItem[]>(tx.objectStore(STORES.DESCENT_WASTE).getAll()),
    reqPromise<VerificationRecord[]>(tx.objectStore(STORES.VERIFICATIONS).getAll()),
    reqPromise<PointLedgerEntry[]>(tx.objectStore(STORES.POINT_LEDGER).getAll()),
    reqPromise<SyncQueueItem[]>(tx.objectStore(STORES.SYNC_QUEUE).getAll()),
    reqPromise<SyncLogEntry[]>(tx.objectStore(STORES.SYNC_LOGS).getAll()),
    reqPromise<AuthSession[]>(tx.objectStore(STORES.SESSIONS).getAll()),
    reqPromise<MountainRegistry[]>(tx.objectStore(STORES.MOUNTAIN_CATALOG).getAll()),
    reqPromise<MountainCatalogAuditEntry[]>(tx.objectStore(STORES.CATALOG_AUDITS).getAll()),
  ]);

  return {
    settings: settingsRes ?? DEFAULT_APP_SETTINGS,
    hikers: hikers.sort((a, b) => b.created_at.localeCompare(a.created_at)),
    phones,
    devices,
    expeditions: expeditions.sort((a, b) => b.created_at.localeCompare(a.created_at)),
    photos: photos.sort((a, b) => a.captured_at.localeCompare(b.captured_at)),
    checkinItems,
    expectedWaste,
    descentWaste,
    verifications: verifications.sort((a, b) => b.verified_at.localeCompare(a.verified_at)),
    pointLedger: pointLedger.sort((a, b) => b.created_at.localeCompare(a.created_at)),
    syncQueue: syncQueue.sort((a, b) => b.created_at.localeCompare(a.created_at)),
    syncLogs: syncLogs.sort((a, b) => b.synced_at.localeCompare(a.synced_at)),
    activeSession: sessions[0] ?? null,
    mountainCatalog:
      mountainCatalog.length > 0
        ? mountainCatalog.sort((a, b) => a.mountain_name.localeCompare(b.mountain_name))
        : MOUNTAIN_REGISTRY,
    catalogAudits: catalogAudits.sort((a, b) => b.created_at.localeCompare(a.created_at)),
  };
}

export async function getSettings(): Promise<AppSettings | null> {
  const db = await openDb();
  const tx = db.transaction(STORES.SETTINGS, 'readonly');
  const res = await reqPromise<AppSettings | undefined>(
    tx.objectStore(STORES.SETTINGS).get('app_settings')
  );
  return res ?? null;
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.SETTINGS, 'readwrite');
  tx.objectStore(STORES.SETTINGS).put(settings);
  await txDone(tx);
}

export async function saveSession(session: AuthSession | null): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.SESSIONS, 'readwrite');
  const store = tx.objectStore(STORES.SESSIONS);
  store.clear();
  if (session) {
    store.put(session);
  }
  await txDone(tx);
}

export async function saveHikerAccountBundle(params: {
  profile: HikerProfile;
  phone?: HikerPhone;
  device?: TrustedDevice;
  queueItem?: SyncQueueItem;
}): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    [STORES.HIKERS, STORES.PHONES, STORES.DEVICES, STORES.SYNC_QUEUE],
    'readwrite'
  );
  tx.objectStore(STORES.HIKERS).put(params.profile);
  if (params.phone) tx.objectStore(STORES.PHONES).put(params.phone);
  if (params.device) tx.objectStore(STORES.DEVICES).put(params.device);
  if (params.queueItem) tx.objectStore(STORES.SYNC_QUEUE).put(params.queueItem);
  await txDone(tx);
}

export async function saveDeviceRecord(device: TrustedDevice): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.DEVICES, 'readwrite');
  tx.objectStore(STORES.DEVICES).put(device);
  await txDone(tx);
}

export async function saveExpeditionRecord(
  expedition: ExpeditionRecord,
  queueItem?: SyncQueueItem
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORES.EXPEDITIONS, STORES.SYNC_QUEUE], 'readwrite');
  tx.objectStore(STORES.EXPEDITIONS).put(expedition);
  if (queueItem) tx.objectStore(STORES.SYNC_QUEUE).put(queueItem);
  await txDone(tx);
}

export async function saveExpeditionPhoto(photo: ExpeditionPhoto): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.PHOTOS, 'readwrite');
  tx.objectStore(STORES.PHOTOS).put(photo);
  await txDone(tx);
}

export async function deleteExpeditionPhoto(photoId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.PHOTOS, 'readwrite');
  tx.objectStore(STORES.PHOTOS).delete(photoId);
  await txDone(tx);
}

export async function saveCheckinAndExpectedWaste(params: {
  expedition: ExpeditionRecord;
  checkinItems: CheckinItem[];
  expectedWaste: ExpectedWasteItem[];
  queueItem: SyncQueueItem;
}): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    [STORES.EXPEDITIONS, STORES.CHECKIN_ITEMS, STORES.EXPECTED_WASTE, STORES.SYNC_QUEUE],
    'readwrite'
  );

  tx.objectStore(STORES.EXPEDITIONS).put(params.expedition);

  const checkinStore = tx.objectStore(STORES.CHECKIN_ITEMS);
  const existingCheckin = await reqPromise<CheckinItem[]>(checkinStore.getAll());
  for (const item of existingCheckin) {
    if (item.expedition_id === params.expedition.id) {
      checkinStore.delete(item.id);
    }
  }
  for (const item of params.checkinItems) {
    checkinStore.put(item);
  }

  const expectedStore = tx.objectStore(STORES.EXPECTED_WASTE);
  const existingExpected = await reqPromise<ExpectedWasteItem[]>(expectedStore.getAll());
  for (const item of existingExpected) {
    if (item.expedition_id === params.expedition.id) {
      expectedStore.delete(item.id);
    }
  }
  for (const item of params.expectedWaste) {
    expectedStore.put(item);
  }

  tx.objectStore(STORES.SYNC_QUEUE).put(params.queueItem);
  await txDone(tx);
}

export async function saveDescentWasteItems(params: {
  expedition: ExpeditionRecord;
  descentItems: DescentWasteItem[];
  queueItem: SyncQueueItem;
}): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    [STORES.EXPEDITIONS, STORES.DESCENT_WASTE, STORES.SYNC_QUEUE],
    'readwrite'
  );

  tx.objectStore(STORES.EXPEDITIONS).put(params.expedition);

  const descentStore = tx.objectStore(STORES.DESCENT_WASTE);
  const existingDescent = await reqPromise<DescentWasteItem[]>(descentStore.getAll());
  for (const item of existingDescent) {
    if (item.expedition_id === params.expedition.id) {
      descentStore.delete(item.id);
    }
  }
  for (const item of params.descentItems) {
    descentStore.put(item);
  }

  tx.objectStore(STORES.SYNC_QUEUE).put(params.queueItem);
  await txDone(tx);
}

export async function saveVerificationStamp(params: {
  expedition: ExpeditionRecord;
  verification: VerificationRecord;
  queueItem: SyncQueueItem;
}): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    [STORES.EXPEDITIONS, STORES.VERIFICATIONS, STORES.SYNC_QUEUE],
    'readwrite'
  );
  tx.objectStore(STORES.EXPEDITIONS).put(params.expedition);
  tx.objectStore(STORES.VERIFICATIONS).put(params.verification);
  tx.objectStore(STORES.SYNC_QUEUE).put(params.queueItem);
  await txDone(tx);
}

export async function saveDescentVerification(params: {
  expedition: ExpeditionRecord;
  descentItems: DescentWasteItem[];
  verification: VerificationRecord;
  ledgerEntry: PointLedgerEntry;
  queueItem: SyncQueueItem;
}): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    [
      STORES.EXPEDITIONS,
      STORES.DESCENT_WASTE,
      STORES.VERIFICATIONS,
      STORES.POINT_LEDGER,
      STORES.SYNC_QUEUE,
    ],
    'readwrite'
  );

  tx.objectStore(STORES.EXPEDITIONS).put(params.expedition);

  const descentStore = tx.objectStore(STORES.DESCENT_WASTE);
  const existingDescent = await reqPromise<DescentWasteItem[]>(descentStore.getAll());
  for (const item of existingDescent) {
    if (item.expedition_id === params.expedition.id) {
      descentStore.delete(item.id);
    }
  }
  for (const item of params.descentItems) {
    descentStore.put(item);
  }

  tx.objectStore(STORES.VERIFICATIONS).put(params.verification);

  // Replace any prior ledger entry for this same expedition so initial scoring & revisions stay idempotent
  const ledgerStore = tx.objectStore(STORES.POINT_LEDGER);
  const existingLedger = await reqPromise<PointLedgerEntry[]>(ledgerStore.getAll());
  for (const entry of existingLedger) {
    if (entry.expedition_id === params.expedition.id) {
      ledgerStore.delete(entry.id);
    }
  }
  ledgerStore.put(params.ledgerEntry);

  tx.objectStore(STORES.SYNC_QUEUE).put(params.queueItem);
  await txDone(tx);
}

export async function deleteExpeditionRecord(expeditionId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    [
      STORES.EXPEDITIONS,
      STORES.PHOTOS,
      STORES.CHECKIN_ITEMS,
      STORES.EXPECTED_WASTE,
      STORES.DESCENT_WASTE,
      STORES.VERIFICATIONS,
      STORES.POINT_LEDGER,
      STORES.SYNC_QUEUE,
    ],
    'readwrite'
  );
  tx.objectStore(STORES.EXPEDITIONS).delete(expeditionId);

  const photoStore = tx.objectStore(STORES.PHOTOS);
  for (const p of await reqPromise<ExpeditionPhoto[]>(photoStore.getAll())) {
    if (p.expedition_id === expeditionId) photoStore.delete(p.id);
  }

  const checkinStore = tx.objectStore(STORES.CHECKIN_ITEMS);
  for (const c of await reqPromise<CheckinItem[]>(checkinStore.getAll())) {
    if (c.expedition_id === expeditionId) checkinStore.delete(c.id);
  }

  const expectedStore = tx.objectStore(STORES.EXPECTED_WASTE);
  for (const ew of await reqPromise<ExpectedWasteItem[]>(expectedStore.getAll())) {
    if (ew.expedition_id === expeditionId) expectedStore.delete(ew.id);
  }

  const descentStore = tx.objectStore(STORES.DESCENT_WASTE);
  for (const dw of await reqPromise<DescentWasteItem[]>(descentStore.getAll())) {
    if (dw.expedition_id === expeditionId) descentStore.delete(dw.id);
  }

  const verificationStore = tx.objectStore(STORES.VERIFICATIONS);
  for (const v of await reqPromise<VerificationRecord[]>(verificationStore.getAll())) {
    if (v.expedition_id === expeditionId) verificationStore.delete(v.id);
  }

  const ledgerStore = tx.objectStore(STORES.POINT_LEDGER);
  for (const l of await reqPromise<PointLedgerEntry[]>(ledgerStore.getAll())) {
    if (l.expedition_id === expeditionId) ledgerStore.delete(l.id);
  }

  const queueStore = tx.objectStore(STORES.SYNC_QUEUE);
  for (const item of await reqPromise<SyncQueueItem[]>(queueStore.getAll())) {
    if (item.record_id === expeditionId) queueStore.delete(item.id);
  }

  await txDone(tx);
}

export async function saveMountainCatalogCache(
  mountains: MountainRegistry[],
  audits: MountainCatalogAuditEntry[] = []
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORES.MOUNTAIN_CATALOG, STORES.CATALOG_AUDITS], 'readwrite');
  const mStore = tx.objectStore(STORES.MOUNTAIN_CATALOG);
  mStore.clear();
  for (const m of mountains) {
    mStore.put(m);
  }
  const aStore = tx.objectStore(STORES.CATALOG_AUDITS);
  for (const a of audits) {
    aStore.put(a);
  }
  await txDone(tx);
}

export async function deleteHikerAccountLocal(hikerUuid: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    [
      STORES.HIKERS,
      STORES.PHONES,
      STORES.DEVICES,
      STORES.SESSIONS,
      STORES.EXPEDITIONS,
      STORES.PHOTOS,
      STORES.CHECKIN_ITEMS,
      STORES.EXPECTED_WASTE,
      STORES.DESCENT_WASTE,
      STORES.VERIFICATIONS,
      STORES.POINT_LEDGER,
      STORES.SYNC_QUEUE,
    ],
    'readwrite'
  );

  tx.objectStore(STORES.HIKERS).delete(hikerUuid);
  tx.objectStore(STORES.SESSIONS).clear();

  const phoneStore = tx.objectStore(STORES.PHONES);
  for (const p of await reqPromise<HikerPhone[]>(phoneStore.getAll())) {
    if (p.hiker_id === hikerUuid) phoneStore.delete(p.id);
  }

  const devStore = tx.objectStore(STORES.DEVICES);
  for (const d of await reqPromise<TrustedDevice[]>(devStore.getAll())) {
    if (d.hiker_id === hikerUuid) devStore.delete(d.id);
  }

  const expStore = tx.objectStore(STORES.EXPEDITIONS);
  const removedExpIds = new Set<string>();
  for (const e of await reqPromise<ExpeditionRecord[]>(expStore.getAll())) {
    if (e.hiker_uuid === hikerUuid) {
      removedExpIds.add(e.id);
      expStore.delete(e.id);
    }
  }

  const photoStore = tx.objectStore(STORES.PHOTOS);
  for (const p of await reqPromise<ExpeditionPhoto[]>(photoStore.getAll())) {
    if (p.hiker_uuid === hikerUuid || removedExpIds.has(p.expedition_id)) photoStore.delete(p.id);
  }

  const checkinStore = tx.objectStore(STORES.CHECKIN_ITEMS);
  for (const c of await reqPromise<CheckinItem[]>(checkinStore.getAll())) {
    if (removedExpIds.has(c.expedition_id)) checkinStore.delete(c.id);
  }

  const expectedStore = tx.objectStore(STORES.EXPECTED_WASTE);
  for (const ew of await reqPromise<ExpectedWasteItem[]>(expectedStore.getAll())) {
    if (removedExpIds.has(ew.expedition_id)) expectedStore.delete(ew.id);
  }

  const descentStore = tx.objectStore(STORES.DESCENT_WASTE);
  for (const dw of await reqPromise<DescentWasteItem[]>(descentStore.getAll())) {
    if (removedExpIds.has(dw.expedition_id)) descentStore.delete(dw.id);
  }

  const verStore = tx.objectStore(STORES.VERIFICATIONS);
  for (const v of await reqPromise<VerificationRecord[]>(verStore.getAll())) {
    if (v.hiker_uuid === hikerUuid || removedExpIds.has(v.expedition_id)) verStore.delete(v.id);
  }

  const ledgerStore = tx.objectStore(STORES.POINT_LEDGER);
  for (const l of await reqPromise<PointLedgerEntry[]>(ledgerStore.getAll())) {
    if (l.hiker_uuid === hikerUuid || removedExpIds.has(l.expedition_id)) ledgerStore.delete(l.id);
  }

  const qStore = tx.objectStore(STORES.SYNC_QUEUE);
  for (const q of await reqPromise<SyncQueueItem[]>(qStore.getAll())) {
    if (q.record_id === hikerUuid || removedExpIds.has(q.record_id)) qStore.delete(q.id);
  }

  await txDone(tx);
}

export async function saveHotspotReport(
  hotspot: HotspotReport,
  queueItem?: SyncQueueItem
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORES.HOTSPOTS, STORES.SYNC_QUEUE], 'readwrite');
  tx.objectStore(STORES.HOTSPOTS).put(hotspot);
  if (queueItem) tx.objectStore(STORES.SYNC_QUEUE).put(queueItem);
  await txDone(tx);
}

export async function persistSyncResult(params: {
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  queue: SyncQueueItem[];
  logs: SyncLogEntry[];
  settings: AppSettings;
}): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    [
      STORES.EXPEDITIONS,
      STORES.HIKERS,
      STORES.SYNC_QUEUE,
      STORES.SYNC_LOGS,
      STORES.SETTINGS,
    ],
    'readwrite'
  );
  for (const e of params.expeditions) tx.objectStore(STORES.EXPEDITIONS).put(e);
  for (const h of params.profiles) tx.objectStore(STORES.HIKERS).put(h);
  for (const q of params.queue) tx.objectStore(STORES.SYNC_QUEUE).put(q);
  for (const l of params.logs) tx.objectStore(STORES.SYNC_LOGS).put(l);
  tx.objectStore(STORES.SETTINGS).put(params.settings);
  await txDone(tx);
}

export async function resetToDemoData(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(Object.values(STORES), 'readwrite');
  for (const storeName of Object.values(STORES)) {
    tx.objectStore(storeName).clear();
  }
  tx.objectStore(STORES.SETTINGS).put(DEFAULT_APP_SETTINGS);
  for (const h of DEMO_HIKERS) tx.objectStore(STORES.HIKERS).put(h);
  for (const p of DEMO_PHONES) tx.objectStore(STORES.PHONES).put(p);
  for (const d of DEMO_DEVICES) tx.objectStore(STORES.DEVICES).put(d);
  for (const e of DEMO_EXPEDITIONS) tx.objectStore(STORES.EXPEDITIONS).put(e);
  for (const ci of DEMO_CHECKIN_ITEMS) tx.objectStore(STORES.CHECKIN_ITEMS).put(ci);
  for (const ew of DEMO_EXPECTED_WASTE) tx.objectStore(STORES.EXPECTED_WASTE).put(ew);
  for (const dw of DEMO_DESCENT_WASTE) tx.objectStore(STORES.DESCENT_WASTE).put(dw);
  for (const v of DEMO_VERIFICATIONS) tx.objectStore(STORES.VERIFICATIONS).put(v);
  for (const pl of DEMO_POINT_LEDGER) tx.objectStore(STORES.POINT_LEDGER).put(pl);
  for (const m of MOUNTAIN_REGISTRY) tx.objectStore(STORES.MOUNTAIN_CATALOG).put(m);
  tx.objectStore(STORES.SESSIONS).put(DEMO_SESSION);
  tx.objectStore(STORES.SYNC_QUEUE).put({
    id: '99999999-aaaa-4999-8999-000000000001',
    idempotency_key: 'idem-demo-nadia-v1',
    record_id: DEMO_EXPEDITIONS[3].id,
    record_type: 'EXPEDITION',
    action_summary: 'Expedition check-in awaiting sync (HK-4N8Q3W)',
    base_version: 1,
    created_at: '2026-11-20T01:42:00.000Z',
    status: 'PENDING',
  } satisfies SyncQueueItem);

  await txDone(tx);
}

export async function clearAllLocalData(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(Object.values(STORES), 'readwrite');
  for (const storeName of Object.values(STORES)) {
    tx.objectStore(storeName).clear();
  }
  for (const m of MOUNTAIN_REGISTRY) tx.objectStore(STORES.MOUNTAIN_CATALOG).put(m);
  tx.objectStore(STORES.SETTINGS).put({ ...DEFAULT_APP_SETTINGS, demo_seeded: false });
  await txDone(tx);
}

export async function loginWithDemoSession(): Promise<AuthSession> {
  const db = await openDb();
  const tx = db.transaction([STORES.SESSIONS], 'readwrite');
  tx.objectStore(STORES.SESSIONS).clear();
  tx.objectStore(STORES.SESSIONS).put(DEMO_SESSION);
  await txDone(tx);
  return DEMO_SESSION;
}
