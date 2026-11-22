import type {
  ExpeditionRecord,
  HikerProfile,
  MountainCatalogAuditEntry,
  MountainRegistry,
  SyncLogEntry,
  SyncQueueItem,
  TrailOperationalStatus,
} from '../types/huluguard';
import { detectSyncConflict, generateUuid } from '../utils/hikerDomain';

export function buildExpeditionSyncQueueItem(
  expedition: ExpeditionRecord,
  actionSummary: string
): SyncQueueItem {
  return {
    id: generateUuid(),
    idempotency_key: `idem-exp-${expedition.id}-v${expedition.version}`,
    record_id: expedition.id,
    record_type: 'EXPEDITION',
    action_summary: actionSummary,
    base_version: expedition.version,
    created_at: new Date().toISOString(),
    status: 'PENDING',
  };
}

export function buildProfileSyncQueueItem(
  profile: HikerProfile,
  recordType: SyncQueueItem['record_type'],
  actionSummary: string
): SyncQueueItem {
  return {
    id: generateUuid(),
    idempotency_key: `idem-prof-${profile.id}-v${profile.version}-${recordType}`,
    record_id: profile.id,
    record_type: recordType,
    action_summary: actionSummary,
    base_version: profile.version,
    created_at: new Date().toISOString(),
    status: 'PENDING',
  };
}

export interface ServerSyncResponsePayload {
  ok: boolean;
  synced_at: string;
  expeditionResults: Array<{
    id: string;
    sync_status: 'SYNCED' | 'CONFLICT_REVIEW';
    message: string | null;
  }>;
  profileResults: Array<{
    id: string;
    sync_status: 'SYNCED';
  }>;
  queueResults: Array<{
    id: string;
    idempotency_key: string;
    status: 'SYNCED' | 'CONFLICT_REVIEW';
    deduplicated: boolean;
  }>;
}

export interface SyncExecutionResult {
  ok: boolean;
  unauthorized?: boolean;
  syncedAt: string | null;
  errorMessage: string | null;
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  queue: SyncQueueItem[];
  logs: SyncLogEntry[];
}

export function markSyncFailurePreservingLocal(params: {
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  queue: SyncQueueItem[];
  reason: string;
  unauthorized?: boolean;
  nowIso?: string;
}): SyncExecutionResult {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const logs: SyncLogEntry[] = [];

  const nextExpeditions = params.expeditions.map((exp) => {
    if (
      exp.sync_status === 'PENDING_SYNC' ||
      exp.sync_status === 'LOCAL_ONLY'
    ) {
      logs.push({
        id: generateUuid(),
        record_id: exp.id,
        record_type: 'EXPEDITION',
        sync_status: 'SYNC_FAILED',
        error_message: params.reason,
        synced_at: nowIso,
      });
      return {
        ...exp,
        sync_status: 'SYNC_FAILED' as const,
      };
    }
    return exp;
  });

  const nextProfiles = params.profiles.map((prof) => {
    if (prof.sync_status === 'PENDING_SYNC' || prof.sync_status === 'LOCAL_ONLY') {
      return {
        ...prof,
        sync_status: 'SYNC_FAILED' as const,
      };
    }
    return prof;
  });

  const nextQueue = params.queue.map((item) =>
    item.status === 'PENDING'
      ? {
          ...item,
          status: 'FAILED' as const,
          error_message: params.reason,
        }
      : item
  );

  if (logs.length === 0) {
    logs.push({
      id: generateUuid(),
      record_id: 'sync-batch',
      record_type: 'EXPEDITION',
      sync_status: 'SYNC_FAILED',
      error_message: params.reason,
      synced_at: nowIso,
    });
  }

  return {
    ok: false,
    unauthorized: params.unauthorized,
    syncedAt: null,
    errorMessage: params.reason,
    expeditions: nextExpeditions,
    profiles: nextProfiles,
    queue: nextQueue,
    logs,
  };
}

export function reconcileSyncServerResponse(params: {
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  queue: SyncQueueItem[];
  serverPayload: ServerSyncResponsePayload;
}): SyncExecutionResult {
  const { serverPayload } = params;
  const logs: SyncLogEntry[] = [];
  const expMap = new Map(serverPayload.expeditionResults.map((r) => [r.id, r]));
  const profMap = new Map(serverPayload.profileResults.map((r) => [r.id, r]));
  const queueMap = new Map(serverPayload.queueResults.map((r) => [r.id, r]));

  const nextExpeditions = params.expeditions.map((exp) => {
    const res = expMap.get(exp.id);
    if (!res) return exp;
    logs.push({
      id: generateUuid(),
      record_id: exp.id,
      record_type: 'EXPEDITION',
      sync_status: res.sync_status,
      error_message: res.message,
      synced_at: serverPayload.synced_at,
    });
    return {
      ...exp,
      sync_status: res.sync_status,
    };
  });

  const nextProfiles = params.profiles.map((prof) => {
    const res = profMap.get(prof.id);
    if (!res) return prof;
    logs.push({
      id: generateUuid(),
      record_id: prof.id,
      record_type: 'HIKER_PROFILE',
      sync_status: res.sync_status,
      error_message: null,
      synced_at: serverPayload.synced_at,
    });
    return {
      ...prof,
      sync_status: res.sync_status,
    };
  });

  const nextQueue = params.queue.map((item) => {
    const res = queueMap.get(item.id);
    if (!res) return item;
    return {
      ...item,
      status: res.status,
      error_message: undefined,
    };
  });

  return {
    ok: true,
    syncedAt: serverPayload.synced_at,
    errorMessage: null,
    expeditions: nextExpeditions,
    profiles: nextProfiles,
    queue: nextQueue,
    logs,
  };
}

export async function runHybridCloudSync(params: {
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  queue: SyncQueueItem[];
  authToken?: string | null;
  fetchFn?: typeof fetch;
}): Promise<SyncExecutionResult> {
  const pendingExpeditions = params.expeditions.filter(
    (e) => e.sync_status !== 'SYNCED'
  );
  // Strip base64 avatar image from bulk sync payload so slow mountain connections stay light
  const pendingProfiles = params.profiles
    .filter((p) => p.sync_status !== 'SYNCED')
    .map(({ avatar_data_url: _omitAvatar, ...rest }) => rest);
  const pendingQueue = params.queue.filter(
    (q) => q.status === 'PENDING' || q.status === 'FAILED'
  );

  const fetcher = params.fetchFn ?? fetch;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.authToken) {
    headers.Authorization = `Bearer ${params.authToken}`;
  }

  try {
    const response = await fetcher('/api/sync', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        expeditions: pendingExpeditions,
        profiles: pendingProfiles,
        queue: pendingQueue,
      }),
    });

    if (response.status === 401 || response.status === 403) {
      return markSyncFailurePreservingLocal({
        ...params,
        unauthorized: true,
        reason: `Sesi sinkronisasi tidak sah atau berakhir (HTTP ${response.status}). Data lokal tetap aman di IndexedDB.`,
      });
    }

    if (!response.ok) {
      return markSyncFailurePreservingLocal({
        ...params,
        reason: `Server sync mengembalikan HTTP ${response.status}. Catatan lokal tetap aman di IndexedDB.`,
      });
    }

    const payload = (await response.json()) as ServerSyncResponsePayload;
    if (!payload || payload.ok !== true) {
      return markSyncFailurePreservingLocal({
        ...params,
        reason: 'Respons server sync tidak valid. Catatan lokal tetap aman di IndexedDB.',
      });
    }

    return reconcileSyncServerResponse({
      expeditions: params.expeditions,
      profiles: params.profiles,
      queue: params.queue,
      serverPayload: payload,
    });
  } catch {
    return markSyncFailurePreservingLocal({
      ...params,
      reason: 'Gagal menjangkau server sync (offline/timeout). Catatan lokal tetap aman di IndexedDB.',
    });
  }
}

export async function fetchMountainCatalogFromServer(): Promise<{
  ok: boolean;
  mountains?: MountainRegistry[];
  audits?: MountainCatalogAuditEntry[];
}> {
  try {
    const resp = await fetch('/api/mountains');
    if (!resp.ok) return { ok: false };
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      mountains?: MountainRegistry[];
      audits?: MountainCatalogAuditEntry[];
    } | null;
    if (!json?.ok || !Array.isArray(json.mountains)) return { ok: false };
    return {
      ok: true,
      mountains: json.mountains,
      audits: Array.isArray(json.audits) ? json.audits : [],
    };
  } catch {
    return { ok: false };
  }
}

export async function updateTrailStatusOnServer(params: {
  officerToken: string;
  mountainId: string;
  trailId: string;
  operationalStatus: TrailOperationalStatus;
  reason: string;
}): Promise<{
  ok: boolean;
  mountains?: MountainRegistry[];
  audits?: MountainCatalogAuditEntry[];
  errorMessage?: string;
}> {
  try {
    const resp = await fetch('/api/mountains/trail-status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.officerToken}`,
      },
      body: JSON.stringify({
        mountain_id: params.mountainId,
        trail_id: params.trailId,
        operational_status: params.operationalStatus,
        reason: params.reason,
      }),
    });
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      mountains?: MountainRegistry[];
      audits?: MountainCatalogAuditEntry[];
      message?: string;
    } | null;
    if (!resp.ok || !json?.ok) {
      return {
        ok: false,
        errorMessage: json?.message ?? `HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      mountains: json.mountains,
      audits: json.audits,
    };
  } catch {
    return {
      ok: false,
      errorMessage: 'Tidak dapat menghubungi server saat memperbarui status jalur.',
    };
  }
}

export async function importMountainCatalogOnServer(params: {
  officerToken: string;
  entries: MountainRegistry[];
  reason: string;
}): Promise<{
  ok: boolean;
  mountains?: MountainRegistry[];
  audits?: MountainCatalogAuditEntry[];
  errorMessage?: string;
}> {
  try {
    const resp = await fetch('/api/mountains/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.officerToken}`,
      },
      body: JSON.stringify({
        entries: params.entries,
        reason: params.reason,
      }),
    });
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      mountains?: MountainRegistry[];
      audits?: MountainCatalogAuditEntry[];
      message?: string;
    } | null;
    if (!resp.ok || !json?.ok) {
      return {
        ok: false,
        errorMessage: json?.message ?? `HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      mountains: json.mountains,
      audits: json.audits,
    };
  } catch {
    return {
      ok: false,
      errorMessage: 'Gagal mengirim pembaruan database gunung ke server.',
    };
  }
}

export function runSimulatedCloudSync(params: {
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  queue: SyncQueueItem[];
}): {
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  queue: SyncQueueItem[];
  logs: SyncLogEntry[];
} {
  const nowIso = new Date().toISOString();
  const logs: SyncLogEntry[] = [];

  const nextExpeditions = params.expeditions.map((exp) => {
    if (exp.sync_status === 'CONFLICT_REVIEW') {
      logs.push({
        id: generateUuid(),
        record_id: exp.id,
        record_type: 'EXPEDITION',
        sync_status: 'CONFLICT_REVIEW',
        error_message: 'Officer verification decision conflict preserved for manual review.',
        synced_at: nowIso,
      });
      return exp;
    }

    if (
      exp.sync_status === 'PENDING_SYNC' ||
      exp.sync_status === 'LOCAL_ONLY' ||
      exp.sync_status === 'SYNC_FAILED'
    ) {
      const check = detectSyncConflict(
        {
          version: exp.version,
          updated_at: exp.updated_at,
          verification_status: exp.verification_status,
          officer_id: exp.officer_id,
        },
        {
          version: exp.version,
          updated_at: exp.updated_at,
          verification_status: exp.verification_status,
          officer_id: exp.officer_id,
        }
      );

      logs.push({
        id: generateUuid(),
        record_id: exp.id,
        record_type: 'EXPEDITION',
        sync_status: check.nextSyncStatus,
        error_message: null,
        synced_at: nowIso,
      });

      return {
        ...exp,
        sync_status: check.nextSyncStatus,
      };
    }

    return exp;
  });

  const nextProfiles = params.profiles.map((prof) => {
    if (prof.sync_status !== 'SYNCED') {
      logs.push({
        id: generateUuid(),
        record_id: prof.id,
        record_type: 'HIKER_PROFILE',
        sync_status: 'SYNCED',
        error_message: null,
        synced_at: nowIso,
      });
      return {
        ...prof,
        sync_status: 'SYNCED' as const,
      };
    }
    return prof;
  });

  const nextQueue = params.queue.map((item) => {
    const isConflict = nextExpeditions.some(
      (e) => e.id === item.record_id && e.sync_status === 'CONFLICT_REVIEW'
    );
    return {
      ...item,
      status: isConflict ? ('CONFLICT_REVIEW' as const) : ('SYNCED' as const),
    };
  });

  return {
    expeditions: nextExpeditions,
    profiles: nextProfiles,
    queue: nextQueue,
    logs,
  };
}
