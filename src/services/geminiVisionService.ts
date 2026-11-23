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
    // Vercel static hosting or offline mode uses persisted local session seamlessly
  }

  return { ok: true, session: localSession };
}

export async function analyzeCheckinPhotoWithGemini(params: {
  imageDataUrl?: string;
  imageDataUrls?: string[];
  groupName?: string;
  mountainName?: string;
}): Promise<{ ok: true; analysis: CheckinVisionAnalysis } | { ok: false; errorMessage: string }> {
  try {
    const urls =
      params.imageDataUrls && params.imageDataUrls.length > 0
        ? params.imageDataUrls
        : params.imageDataUrl
        ? [params.imageDataUrl]
        : [];
    const resp = await fetch('/api/vision/analyze-checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...params,
        imageDataUrl: urls[0] ?? params.imageDataUrl ?? '',
        imageDataUrls: urls,
      }),
    });
    const json = (await resp.json().catch(() => null)) as
      | ({ ok: true } & CheckinVisionAnalysis)
      | { ok?: false; message?: string; error?: string }
      | null;

    if (!resp.ok || !json || !json.ok) {
      return {
        ok: false,
        errorMessage:
          (json && 'message' in json && json.message) ||
          'Gagal menganalisis foto check-in menggunakan Gemini Multimodal Vision.',
      };
    }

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
  } catch {
    return {
      ok: false,
      errorMessage:
        'Tidak dapat menghubungi server Gemini Vision. Pastikan koneksi internet aktif.',
    };
  }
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
  try {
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
    const json = (await resp.json().catch(() => null)) as
      | ({ ok: true } & DescentVisionAnalysis)
      | { ok?: false; message?: string; error?: string }
      | null;

    if (!resp.ok || !json || !json.ok) {
      return {
        ok: false,
        errorMessage:
          (json && 'message' in json && json.message) ||
          'Gagal mencocokkan foto descent menggunakan Gemini Multimodal Vision.',
      };
    }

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
  } catch {
    return {
      ok: false,
      errorMessage:
        'Tidak dapat menghubungi server Gemini Vision. Pastikan koneksi internet aktif.',
    };
  }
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
