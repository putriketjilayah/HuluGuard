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

const CLIENT_REQUEST_TIMEOUT_MS = 24000;
const CLIENT_NETWORK_RETRY_DELAY_MS = 800;

async function postVisionJsonWithTimeout(
  url: string,
  payload: unknown
): Promise<{
  status: number;
  json: Record<string, unknown> | null;
  networkError?: string;
  timedOut?: boolean;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_REQUEST_TIMEOUT_MS);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const rawText = await resp.text().catch(() => '');
    let parsed: Record<string, unknown> | null = null;
    if (rawText) {
      try {
        const obj = JSON.parse(rawText) as unknown;
        if (obj && typeof obj === 'object') {
          parsed = obj as Record<string, unknown>;
        }
      } catch {
        parsed = null;
      }
    }
    return {
      status: resp.status,
      json: parsed,
      networkError: !parsed && !resp.ok ? rawText.slice(0, 180) : undefined,
    };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      status: 0,
      json: null,
      timedOut: isAbort,
      networkError: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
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
}): Promise<
  | { ok: true; analysis: CheckinVisionAnalysis }
  | { ok: false; offline?: boolean; errorMessage: string }
> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      offline: true,
      errorMessage:
        'Mode offline aktif. Analisis foto otomatis akan diproses saat koneksi kembali; kamu tetap bisa menambah item manual & menyimpan QR Check-in sekarang.',
    };
  }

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
      await new Promise((r) => setTimeout(r, CLIENT_NETWORK_RETRY_DELAY_MS));
    }
    const res = await postVisionJsonWithTimeout('/api/vision/analyze-checkin', {
      ...params,
      imageDataUrl: urls[0] ?? params.imageDataUrl ?? '',
      imageDataUrls: urls,
    });

    lastStatus = res.status;
    const json = res.json as
      | ({ ok: true } & CheckinVisionAnalysis)
      | { ok?: false; message?: string; error?: string; debugDetail?: string }
      | null;

    if (res.status >= 200 && res.status < 300 && json && json.ok) {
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

    if (res.timedOut) {
      lastMessage =
        'Waktu pemindaian foto habis karena server sedang lambat. Ketuk Periksa Ulang atau tambah item manual di bawah.';
      lastDebugDetail = res.networkError || 'Client timeout 24s';
      break;
    }

    if (res.status === 413) {
      lastMessage =
        'Ukuran foto terlalu besar untuk sekali kirim. Kurangi jumlah foto atau unggah bertahap.';
      lastDebugDetail = 'HTTP 413 Payload Too Large';
      break;
    }

    if (json && 'message' in json && typeof json.message === 'string' && json.message.trim()) {
      lastMessage = json.message;
      lastDebugDetail =
        ('debugDetail' in json && typeof json.debugDetail === 'string' && json.debugDetail) ||
        `HTTP ${res.status}`;
      // Server already ran primary + fallback model; do not double-burn quota on 429/503/502/403.
      break;
    }

    lastDebugDetail = res.networkError || `HTTP ${res.status || 'NETWORK_ERROR'}`;
    lastMessage =
      res.status >= 500
        ? 'Server analisis foto sedang padat atau kehabisan waktu (timeout). Ketuk Periksa Ulang atau tambah item manual di bawah.'
        : 'Koneksi ke server analisis foto terganggu. Pastikan internet aktif lalu ketuk Periksa Ulang.';

    // Only perform 1 quick retry on genuine socket drop (status 0) or gateway 504
    if (res.status !== 0 && res.status !== 504) {
      break;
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
}): Promise<
  | { ok: true; analysis: DescentVisionAnalysis }
  | { ok: false; offline?: boolean; errorMessage: string }
> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      offline: true,
      errorMessage:
        'Mode offline aktif. Foto sampah turun tersimpan di perangkat dan analisis otomatis akan disinkronkan saat koneksi kembali.',
    };
  }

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
      await new Promise((r) => setTimeout(r, CLIENT_NETWORK_RETRY_DELAY_MS));
    }
    const res = await postVisionJsonWithTimeout('/api/vision/analyze-descent', {
      ...params,
      descentImageDataUrl: descentUrls[0] ?? params.descentImageDataUrl ?? '',
      descentImageDataUrls: descentUrls,
      checkinImageDataUrl: checkinUrls[0] ?? params.checkinImageDataUrl ?? null,
      checkinImageDataUrls: checkinUrls,
    });

    lastStatus = res.status;
    const json = res.json as
      | ({ ok: true } & DescentVisionAnalysis)
      | { ok?: false; message?: string; error?: string; debugDetail?: string }
      | null;

    if (res.status >= 200 && res.status < 300 && json && json.ok) {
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

    if (res.timedOut) {
      lastMessage = 'Waktu pencocokan foto habis karena server sedang lambat. Silakan coba lagi.';
      lastDebugDetail = res.networkError || 'Client timeout 24s';
      break;
    }

    if (res.status === 413) {
      lastMessage = 'Ukuran foto terlalu besar untuk sekali kirim. Kurangi jumlah foto lalu coba lagi.';
      lastDebugDetail = 'HTTP 413 Payload Too Large';
      break;
    }

    if (json && 'message' in json && typeof json.message === 'string' && json.message.trim()) {
      lastMessage = json.message;
      lastDebugDetail =
        ('debugDetail' in json && typeof json.debugDetail === 'string' && json.debugDetail) ||
        `HTTP ${res.status}`;
      break;
    }

    lastDebugDetail = res.networkError || `HTTP ${res.status || 'NETWORK_ERROR'}`;
    lastMessage =
      res.status >= 500
        ? 'Server analisis foto sedang padat atau timeout. Silakan coba beberapa detik lagi.'
        : 'Tidak dapat terhubung ke layanan analisis foto. Pastikan koneksi internet aktif lalu coba lagi.';

    if (res.status !== 0 && res.status !== 504) {
      break;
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
