import type {
  ExpeditionRecord,
  HikerProfile,
  HotspotReport,
  SyncLogEntry,
  SyncQueueItem,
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

export function buildHotspotSyncQueueItem(
  hotspot: HotspotReport,
  actionSummary: string
): SyncQueueItem {
  return {
    id: generateUuid(),
    idempotency_key: `idem-hotspot-${hotspot.id}-v${hotspot.version}`,
    record_id: hotspot.id,
    record_type: 'HOTSPOT_REPORT',
    action_summary: actionSummary,
    base_version: hotspot.version,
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
  hotspotResults: Array<{
    id: string;
    sync_status: 'SYNCED' | 'CONFLICT_REVIEW';
    message: string | null;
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
  syncedAt: string | null;
  errorMessage: string | null;
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  hotspots: HotspotReport[];
  queue: SyncQueueItem[];
  logs: SyncLogEntry[];
}

export function markSyncFailurePreservingLocal(params: {
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  hotspots: HotspotReport[];
  queue: SyncQueueItem[];
  reason: string;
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

  const nextHotspots = params.hotspots.map((hs) => {
    if (hs.sync_status === 'PENDING_SYNC' || hs.sync_status === 'LOCAL_ONLY') {
      logs.push({
        id: generateUuid(),
        record_id: hs.id,
        record_type: 'HOTSPOT_REPORT',
        sync_status: 'SYNC_FAILED',
        error_message: params.reason,
        synced_at: nowIso,
      });
      return {
        ...hs,
        sync_status: 'SYNC_FAILED' as const,
      };
    }
    return hs;
  });

  const nextQueue = params.queue.map((item) =>
    item.status === 'PENDING'
      ? {
          ...item,
          status: 'FAILED' as const,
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
    syncedAt: null,
    errorMessage: params.reason,
    expeditions: nextExpeditions,
    profiles: nextProfiles,
    hotspots: nextHotspots,
    queue: nextQueue,
    logs,
  };
}

export function reconcileSyncServerResponse(params: {
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  hotspots: HotspotReport[];
  queue: SyncQueueItem[];
  serverPayload: ServerSyncResponsePayload;
}): SyncExecutionResult {
  const { serverPayload } = params;
  const logs: SyncLogEntry[] = [];
  const expMap = new Map(serverPayload.expeditionResults.map((r) => [r.id, r]));
  const profMap = new Map(serverPayload.profileResults.map((r) => [r.id, r]));
  const spotMap = new Map(serverPayload.hotspotResults.map((r) => [r.id, r]));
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

  const nextHotspots = params.hotspots.map((hs) => {
    const res = spotMap.get(hs.id);
    if (!res) return hs;
    logs.push({
      id: generateUuid(),
      record_id: hs.id,
      record_type: 'HOTSPOT_REPORT',
      sync_status: res.sync_status,
      error_message: res.message,
      synced_at: serverPayload.synced_at,
    });
    return {
      ...hs,
      sync_status: res.sync_status,
    };
  });

  const nextQueue = params.queue.map((item) => {
    const res = queueMap.get(item.id);
    if (!res) return item;
    return {
      ...item,
      status: res.status,
    };
  });

  return {
    ok: true,
    syncedAt: serverPayload.synced_at,
    errorMessage: null,
    expeditions: nextExpeditions,
    profiles: nextProfiles,
    hotspots: nextHotspots,
    queue: nextQueue,
    logs,
  };
}

export async function runHybridCloudSync(params: {
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  hotspots: HotspotReport[];
  queue: SyncQueueItem[];
  fetchFn?: typeof fetch;
}): Promise<SyncExecutionResult> {
  const pendingExpeditions = params.expeditions.filter(
    (e) => e.sync_status !== 'SYNCED'
  );
  const pendingProfiles = params.profiles.filter(
    (p) => p.sync_status !== 'SYNCED'
  );
  const pendingHotspots = params.hotspots.filter(
    (h) => h.sync_status !== 'SYNCED'
  );
  const pendingQueue = params.queue.filter(
    (q) => q.status === 'PENDING' || q.status === 'FAILED'
  );

  // Strip photos from hotspot sync payload so sync stays light & fast on slow networks
  const lightweightHotspots = pendingHotspots.map(({ photo_data_url: _omit, ...rest }) => rest);

  const fetcher = params.fetchFn ?? fetch;

  try {
    const response = await fetcher('/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        expeditions: pendingExpeditions,
        profiles: pendingProfiles,
        hotspots: lightweightHotspots,
        queue: pendingQueue,
      }),
    });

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
      hotspots: params.hotspots,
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

export function runSimulatedCloudSync(params: {
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  hotspots?: HotspotReport[];
  queue: SyncQueueItem[];
}): {
  expeditions: ExpeditionRecord[];
  profiles: HikerProfile[];
  hotspots: HotspotReport[];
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

  const nextHotspots = (params.hotspots ?? []).map((hs) => {
    if (hs.sync_status !== 'SYNCED') {
      logs.push({
        id: generateUuid(),
        record_id: hs.id,
        record_type: 'HOTSPOT_REPORT',
        sync_status: 'SYNCED',
        error_message: null,
        synced_at: nowIso,
      });
      return {
        ...hs,
        sync_status: 'SYNCED' as const,
      };
    }
    return hs;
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
    hotspots: nextHotspots,
    queue: nextQueue,
    logs,
  };
}
