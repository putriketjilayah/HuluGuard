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
  isDemo?: boolean;
}): Promise<
  { ok: true; session: PrototypeAuthSession } | { ok: false; errorMessage: string }
> {
  try {
    const resp = await fetch('/api/auth/prototype/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const json = (await resp.json().catch(() => null)) as
      | { ok?: true; session?: PrototypeAuthSession }
      | { ok?: false; message?: string }
      | null;
    if (!resp.ok || !json || !json.ok || !('session' in json) || !json.session) {
      return {
        ok: false,
        errorMessage:
          (json && 'message' in json && json.message) || 'Gagal masuk. Periksa email & kata sandi.',
      };
    }
    return { ok: true, session: json.session };
  } catch {
    // Allow seamless Demo login when testing completely offline on trail
    if (params.isDemo) {
      const cleanEmail =
        params.role === 'PETUGAS' ? 'ranger.basecamp@huluguard.id' : 'pendaki@huluguard.id';
      return {
        ok: true,
        session: {
          role: params.role,
          user_id: `${params.role.toLowerCase()}-OFFLINE`,
          hiker_id: params.role === 'PENDAKI' ? 'HGR-DEMO01' : undefined,
          display_name: params.role === 'PETUGAS' ? 'Ranger Surya Handoko' : 'Raka Pratama',
          email: cleanEmail,
          post_name: params.role === 'PETUGAS' ? 'Pos Basecamp Cibodas' : undefined,
          token: `offline-demo-${Date.now()}`,
          is_demo: true,
          logged_in_at: new Date().toISOString(),
        },
      };
    }
    return {
      ok: false,
      errorMessage: 'Server tidak terjangkau. Gunakan tombol Demo Masuk untuk mode offline.',
    };
  }
}

export async function analyzeCheckinPhotoWithGemini(params: {
  imageDataUrl: string;
  groupName?: string;
  mountainName?: string;
}): Promise<{ ok: true; analysis: CheckinVisionAnalysis } | { ok: false; errorMessage: string }> {
  try {
    const resp = await fetch('/api/vision/analyze-checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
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
  descentImageDataUrl: string;
  checkinImageDataUrl?: string | null;
  expectedWasteList: ExpectedWasteEntry[];
  groupName?: string;
  mountainName?: string;
}): Promise<{ ok: true; analysis: DescentVisionAnalysis } | { ok: false; errorMessage: string }> {
  try {
    const resp = await fetch('/api/vision/analyze-descent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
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
