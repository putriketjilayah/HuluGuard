import type { GroupVerificationSession } from '../../src/types/prototype.ts';
import { readJsonBody, sendJson, type ServerlessReq, type ServerlessRes } from '../_utils.ts';

declare global {
  var __huluVercelSessions: GroupVerificationSession[] | undefined;
}

function getMemorySessions(): GroupVerificationSession[] {
  if (!globalThis.__huluVercelSessions) {
    globalThis.__huluVercelSessions = [];
  }
  return globalThis.__huluVercelSessions;
}

export default async function handler(req: ServerlessReq, res: ServerlessRes): Promise<void> {
  const sessions = getMemorySessions();

  if (req.method === 'GET') {
    sendJson(res, 200, { ok: true, sessions: sessions.slice().reverse() });
    return;
  }

  if (req.method === 'POST') {
    const body = (await readJsonBody(req)) as Partial<GroupVerificationSession>;
    const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `hg-${Date.now()}`;
    const sanitizePhotoArray = (val: unknown): string[] =>
      Array.isArray(val)
        ? val.filter((u): u is string => typeof u === 'string' && u.startsWith('data:image/')).slice(0, 6)
        : [];

    const checkinPhotoUrls = sanitizePhotoArray(body.checkin_photo_urls);
    const descentPhotoUrls = sanitizePhotoArray(body.descent_photo_urls);

    const record: GroupVerificationSession = {
      id,
      hiker_id: typeof body.hiker_id === 'string' ? body.hiker_id : undefined,
      hiker_email: typeof body.hiker_email === 'string' ? body.hiker_email : undefined,
      group_name:
        typeof body.group_name === 'string' && body.group_name.trim()
          ? body.group_name.trim().slice(0, 120)
          : 'Pendaki HuluGuard',
      ranger_name:
        typeof body.ranger_name === 'string' && body.ranger_name.trim()
          ? body.ranger_name.trim().slice(0, 100)
          : 'Ranger Basecamp',
      mountain_id: typeof body.mountain_id === 'string' ? body.mountain_id : '',
      mountain_name: typeof body.mountain_name === 'string' ? body.mountain_name : '',
      trail_name: typeof body.trail_name === 'string' ? body.trail_name : '',
      expedition_stage: body.expedition_stage ?? 'CLEARED',
      checkin_code: typeof body.checkin_code === 'string' ? body.checkin_code : undefined,
      descent_code: typeof body.descent_code === 'string' ? body.descent_code : undefined,
      checkin_photo_url:
        typeof body.checkin_photo_url === 'string'
          ? body.checkin_photo_url
          : checkinPhotoUrls[0] ?? null,
      checkin_photo_urls: checkinPhotoUrls.length > 0 ? checkinPhotoUrls : undefined,
      descent_photo_url:
        typeof body.descent_photo_url === 'string'
          ? body.descent_photo_url
          : descentPhotoUrls[0] ?? null,
      descent_photo_urls: descentPhotoUrls.length > 0 ? descentPhotoUrls : undefined,
      checkin_analysis: body.checkin_analysis ?? null,
      expected_waste_list: Array.isArray(body.expected_waste_list) ? body.expected_waste_list : [],
      excluded_reusable_gear: Array.isArray(body.excluded_reusable_gear)
        ? body.excluded_reusable_gear
        : [],
      checkin_qr_payload:
        typeof body.checkin_qr_payload === 'string' ? body.checkin_qr_payload : null,
      checkin_qr_digest:
        typeof body.checkin_qr_digest === 'string' ? body.checkin_qr_digest : null,
      checkin_verified_at:
        typeof body.checkin_verified_at === 'string' ? body.checkin_verified_at : null,
      descent_analysis: body.descent_analysis ?? null,
      descent_qr_payload:
        typeof body.descent_qr_payload === 'string' ? body.descent_qr_payload : null,
      descent_qr_digest:
        typeof body.descent_qr_digest === 'string' ? body.descent_qr_digest : null,
      ai_recommended_status: body.ai_recommended_status ?? 'Match',
      final_status: body.final_status ?? 'Match',
      ranger_decision: body.ranger_decision ?? 'Setujui Match',
      ranger_note: typeof body.ranger_note === 'string' ? body.ranger_note : '',
      cleared_at: typeof body.cleared_at === 'string' ? body.cleared_at : null,
      pending_sync: false,
      is_sample: false,
      created_at:
        typeof body.created_at === 'string' ? body.created_at : new Date().toISOString(),
      verified_at:
        typeof body.verified_at === 'string' ? body.verified_at : new Date().toISOString(),
    };

    const idx = sessions.findIndex((s) => s.id === record.id);
    if (idx >= 0) {
      sessions[idx] = record;
    } else {
      sessions.push(record);
    }
    if (sessions.length > 50) {
      sessions.splice(0, sessions.length - 50);
    }

    sendJson(res, 200, { ok: true, session: record });
    return;
  }

  sendJson(res, 405, { ok: false, message: 'Method not allowed' });
}
