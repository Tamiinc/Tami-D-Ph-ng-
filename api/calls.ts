import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleLiveKitTokenRequest } from '../lib/server/livekitToken.js';
import { handleCallAvailabilityRequest } from '../lib/server/callAvailabilityHandler.js';

function normalizeBody(body: unknown): string | null {
  if (body == null) return null;
  if (typeof body === 'string') return body;
  if (Buffer.isBuffer(body)) return body.toString('utf8');
  return JSON.stringify(body);
}

function resolveCallAction(req: VercelRequest): 'token' | 'availability' {
  const action = req.query?.action || req.query?.target || req.query?.endpoint;
  if (action === 'availability') return 'availability';
  if (action === 'token') return 'token';
  const url = typeof req.url === 'string' ? req.url.toLowerCase() : '';
  if (url.includes('call-availability') || url.includes('/availability')) {
    return 'availability';
  }
  return 'token';
}

/**
 * Unified Call Management Serverless Function:
 * - POST /api/livekit-token | /api/calls?action=token -> generates signed LiveKit room token
 * - POST /api/call-availability | /api/calls?action=availability -> checks callee online/offline/busy status
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const action = resolveCallAction(req);
  const normalizedBody = normalizeBody(req.body);
  const requestEvent = {
    httpMethod: (req.method || 'GET').toUpperCase(),
    headers: req.headers as Record<string, string | string[] | undefined>,
    body: normalizedBody,
    bodyObj: req.body,
  };

  const result =
    action === 'availability'
      ? await handleCallAvailabilityRequest(requestEvent)
      : await handleLiveKitTokenRequest(requestEvent);

  if (result.headers) {
    for (const [key, value] of Object.entries(result.headers)) {
      res.setHeader(key, value);
    }
  }

  return res.status(result.statusCode).send(result.body);
}
