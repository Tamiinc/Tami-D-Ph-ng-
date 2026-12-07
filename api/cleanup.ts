import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleCleanupExpiredRequest } from '../lib/server/cleanupExpiredMessages.js';

function normalizeBody(body: unknown): string | null {
  if (body == null) return null;
  if (typeof body === 'string') return body;
  if (Buffer.isBuffer(body)) return body.toString('utf8');
  return JSON.stringify(body);
}

function resolveTriggerSource(req: VercelRequest): 'vercel_cron' | 'http_trigger' {
  const rawSource = Array.isArray(req.query?.source) ? req.query.source[0] : req.query?.source;
  if (rawSource === 'http_trigger') return 'http_trigger';
  const pathname = typeof req.url === 'string' ? req.url.split('?')[0].toLowerCase() : '';
  if (pathname.endsWith('/api/cleanup-expired')) return 'http_trigger';
  return 'vercel_cron';
}

/**
 * Unified Disappearing Messages & Attachments Cleanup Serverless Function:
 * - Handled by Vercel Cron via /api/cleanup or /api/cron/cleanup-expired
 * - Triggered on demand via /api/cleanup-expired
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const source = resolveTriggerSource(req);
  const result = await handleCleanupExpiredRequest(
    {
      httpMethod: (req.method || 'GET').toUpperCase(),
      headers: req.headers as Record<string, string | string[] | undefined>,
      body: normalizeBody(req.body),
    },
    source
  );

  if (result.headers) {
    for (const [key, value] of Object.entries(result.headers)) {
      res.setHeader(key, value);
    }
  }

  return res.status(result.statusCode).send(result.body);
}
