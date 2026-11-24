import { getConfiguredGeminiClient, sendJson, type ServerlessReq, type ServerlessRes } from './_utils.ts';

export default async function handler(req: ServerlessReq, res: ServerlessRes): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, message: 'Method not allowed' });
    return;
  }

  const clientCheck = getConfiguredGeminiClient();
  sendJson(res, 200, {
    ok: true,
    service: 'huluguard-vercel-api',
    geminiConfigured: clientCheck.ok,
    timestamp: new Date().toISOString(),
  });
}
