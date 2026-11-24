import {
  resolveLocalPrototypeAuth,
  savePersistedPrototypeAuth,
} from '../storage/prototypeOfflineStore';
import type {
  CheckinVisionAnalysis,
  DescentVisionAnalysis,
  ExpectedWasteEntry,
  GroupVerificationSession,
  PrototypeAuthSession,
  PrototypeUserRole,
} from '../types/prototype';

const CLIENT_RETRY_DELAY_MS = 1800;

function isTransientHttpOrNetworkStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export async function loginPrototypeAccount(params: {
  role: PrototypeUserRole;
  email?: string;
  password?: string;
  name?: string;
  isDemo?: boolean;
  isSignup?: boolean;
}): Promise<{ ok: true; session: PrototypeAuthSession }> {
  const localSession = await resolveLocalPrototypeAuth(params);

  try {
    const resp = await fetch('/api/auth/prototype/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const contentType = resp.headers.get('content-type') ?? '';
    if (resp.ok && contentType.includes('application/json')) {
      const json = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        session?: PrototypeAuthSession;
      } | null;
      if (json?.ok && json.session && json.session.token) {
        const mergedSession: PrototypeAuthSession = {
          ...localSession,
          ...json.session,
          display_name: params.name?.trim() || json.session.display_name || localSession.display_name,
        };
        await savePersistedPrototypeAuth(mergedSession);
        return { ok: true, session: mergedSession };
      }
    }
  } catch {
    // Offline or static mode uses persisted local session seamlessly
  }

  return { ok: true, session: localSession };
}

export async function analyzeCheckinPhotoWithGemini(params: {
  imageDataUrl?: string;
  imageDataUrls?: string[];
  groupName?: string;
  mountainName?: string;
}): Promise<{ ok: true; analysis: CheckinVisionAnalysis } | { ok: false; errorMessage: string }> {
  const urls =
    params.imageDataUrls && params.imageDataUrls.length > 0
      ? params.imageDataUrls
      : params.imageDataUrl
      ? [params.imageDataUrl]
      : [];

  let lastStatus = 0;
  let lastMessage = '';
  let lastDebugDetail = '';

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (attempt > 1) {
      await new Promise((r) => setTimeout(r, CLIENT_RETRY_DELAY_MS));
    }
    try {
      const resp = await fetch('/api/vision/analyze-checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...params,
          imageDataUrl: urls[0] ?? params.imageDataUrl ?? '',
          imageDataUrls: urls,
        }),
      });
      lastStatus = resp.status;
      const json = (await resp.json().catch(() => null)) as
        | ({ ok: true } & CheckinVisionAnalysis)
        | { ok?: false; message?: string; error?: string; debugDetail?: string }
        | null;

      if (resp.ok && json && json.ok) {
        return {
          ok: true,
          analysis: {
            engine: json.engine,
            analyzed_at: json.analyzed_at,
            expected_waste_list: json.expected_waste_list,
            excluded_reusable_gear: json.excluded_reusable_gear,
            scene_summary: json.scene_summary,
          },
        };
      }

      lastMessage =
        (json && 'message' in json && json.message) ||
        'Gagal menganalisis foto bawaan secara otomatis. Silakan tambah item manual di bawah.';
      lastDebugDetail =
        (json && 'debugDetail' in json && json.debugDetail) || `HTTP ${resp.status}`;

      if (!isTransientHttpOrNetworkStatus(resp.status)) {
        break;
      }
    } catch (err) {
      lastStatus = 0;
      lastDebugDetail = err instanceof Error ? err.message : String(err);
      lastMessage =
        'Koneksi ke server analisis foto terganggu. Ketuk Periksa Ulang atau tambah item manual di bawah.';
    }
  }

  console.error('[HuluGuard Vision Check-in Error]', {
    status: lastStatus || 'NETWORK_ERROR',
    detail: lastDebugDetail || lastMessage,
  });

  return {
    ok: false,
    errorMessage: lastMessage,
  };
}

export async function analyzeDescentPhotoWithGemini(params: {
  descentImageDataUrl?: string;
  descentImageDataUrls?: string[];
  checkinImageDataUrl?: string | null;
  checkinImageDataUrls?: string[];
  expectedWasteList: ExpectedWasteEntry[];
  groupName?: string;
  mountainName?: string;
}): Promise<{ ok: true; analysis: DescentVisionAnalysis } | { ok: false; errorMessage: string }> {
  const descentUrls =
    params.descentImageDataUrls && params.descentImageDataUrls.length > 0
      ? params.descentImageDataUrls
      : params.descentImageDataUrl
      ? [params.descentImageDataUrl]
      : [];
  const checkinUrls =
    params.checkinImageDataUrls && params.checkinImageDataUrls.length > 0
      ? params.checkinImageDataUrls
      : params.checkinImageDataUrl
      ? [params.checkinImageDataUrl]
      : [];

  let lastStatus = 0;
  let lastMessage = '';
  let lastDebugDetail = '';

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (attempt > 1) {
      await new Promise((r) => setTimeout(r, CLIENT_RETRY_DELAY_MS));
    }
    try {
      const resp = await fetch('/api/vision/analyze-descent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...params,
          descentImageDataUrl: descentUrls[0] ?? params.descentImageDataUrl ?? '',
          descentImageDataUrls: descentUrls,
          checkinImageDataUrl: checkinUrls[0] ?? params.checkinImageDataUrl ?? null,
          checkinImageDataUrls: checkinUrls,
        }),
      });
      lastStatus = resp.status;
      const json = (await resp.json().catch(() => null)) as
        | ({ ok: true } & DescentVisionAnalysis)
        | { ok?: false; message?: string; error?: string; debugDetail?: string }
        | null;

      if (resp.ok && json && json.ok) {
        return {
          ok: true,
          analysis: {
            engine: json.engine,
            analyzed_at: json.analyzed_at,
            recommended_status: json.recommended_status,
            comparison_rows: json.comparison_rows,
            extra_items_found: json.extra_items_found,
            ai_explanation: json.ai_explanation,
            lighting_or_damage_flags: json.lighting_or_damage_flags,
          },
        };
      }

      lastMessage =
        (json && 'message' in json && json.message) ||
        'Gagal mencocokkan foto sampah turun. Silakan coba lagi.';
      lastDebugDetail =
        (json && 'debugDetail' in json && json.debugDetail) || `HTTP ${resp.status}`;

      if (!isTransientHttpOrNetworkStatus(resp.status)) {
        break;
      }
    } catch (err) {
      lastStatus = 0;
      lastDebugDetail = err instanceof Error ? err.message : String(err);
      lastMessage =
        'Tidak dapat terhubung ke layanan analisis foto. Pastikan koneksi internet aktif lalu coba lagi.';
    }
  }

  console.error('[HuluGuard Vision Descent Error]', {
    status: lastStatus || 'NETWORK_ERROR',
    detail: lastDebugDetail || lastMessage,
  });

  return {
    ok: false,
    errorMessage: lastMessage,
  };
}

export async function fetchPrototypeSessionsFromServer(): Promise<GroupVerificationSession[] | null> {
  try {
    const resp = await fetch('/api/prototype/sessions');
    if (!resp.ok) return null;
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      sessions?: GroupVerificationSession[];
    } | null;
    if (!json?.ok || !Array.isArray(json.sessions)) return null;
    return json.sessions;
  } catch {
    return null;
  }
}

export async function savePrototypeSessionOnServer(
  session: GroupVerificationSession
): Promise<boolean> {
  try {
    const resp = await fetch('/api/prototype/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(session),
    });
    return resp.ok;
  } catch {
    return false;
  }
}
