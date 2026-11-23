import crypto from 'node:crypto';
import type { PrototypeAuthSession, PrototypeUserRole } from '../../../src/types/prototype.ts';
import { readJsonBody, sendJson, type ServerlessReq, type ServerlessRes } from '../../_utils.ts';

export default async function handler(req: ServerlessReq, res: ServerlessRes): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, message: 'Method not allowed' });
    return;
  }

  const body = await readJsonBody(req);
  const role: PrototypeUserRole = body.role === 'PETUGAS' ? 'PETUGAS' : 'PENDAKI';
  const isDemo = Boolean(body.isDemo);
  const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const customName = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';

  const normalizedInputEmail = rawEmail
    ? rawEmail.includes('@')
      ? rawEmail
      : `${rawEmail.replace(/\s+/g, '.')}@huluguard.id`
    : '';

  const cleanEmail =
    normalizedInputEmail ||
    (role === 'PETUGAS' ? 'ranger.basecamp@huluguard.id' : 'pendaki@huluguard.id');
  const nameFromEmail = cleanEmail
    .split('@')[0]
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();

  const deterministicHash = crypto
    .createHash('sha256')
    .update(`${role}:${cleanEmail}`)
    .digest('hex')
    .slice(0, 6)
    .toUpperCase();

  const session: PrototypeAuthSession = {
    role,
    user_id: `${role.toLowerCase()}-${deterministicHash}`,
    hiker_id: role === 'PENDAKI' ? `HGR-${deterministicHash}` : undefined,
    display_name:
      customName ||
      (isDemo
        ? role === 'PETUGAS'
          ? 'Ranger Surya Handoko'
          : 'Raka Pratama'
        : nameFromEmail || (role === 'PETUGAS' ? 'Petugas Basecamp' : 'Pendaki HuluGuard')),
    email: cleanEmail,
    post_name: role === 'PETUGAS' ? 'Pos Basecamp Cibodas' : undefined,
    token: crypto.randomBytes(24).toString('hex'),
    is_demo: isDemo,
    logged_in_at: new Date().toISOString(),
  };

  sendJson(res, 200, { ok: true, session });
}
