import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleFilesRequest } from '../lib/server/filesHandler.js';

/**
 * GET  /api/files?action=download&conversationId=...&messageId=... -> Authorized private chat file download
 * POST /api/files (action: 'replace_sent_file' | 'delete_sent_file') -> Versioned sent file replace / recall
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const result = await handleFilesRequest({
    httpMethod: (req.method || 'GET').toUpperCase(),
    headers: req.headers as Record<string, string | string[] | undefined>,
    body: req.body ? JSON.stringify(req.body) : null,
    query: req.query as Record<string, string | string[] | undefined>,
  });

  if (result.headers) {
    for (const [k, v] of Object.entries(result.headers)) {
      res.setHeader(k, v);
    }
  }
  if (result.binaryBody) {
    return res.status(result.statusCode).send(result.binaryBody);
  }
  return res.status(result.statusCode).send(result.body);
}
