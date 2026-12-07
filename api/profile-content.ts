import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleJournalsRequest } from '../lib/server/journalsHandler.js';
import { handleEventsRequest } from '../lib/server/eventsHandler.js';

function resolveContentSection(req: VercelRequest): 'journals' | 'events' {
  const section = req.query?.section || req.query?.type;
  if (section === 'events') return 'events';
  if (section === 'journals') return 'journals';
  const url = typeof req.url === 'string' ? req.url.toLowerCase() : '';
  if (url.includes('/api/events') || url.includes('section=events')) {
    return 'events';
  }
  return 'journals';
}

/**
 * Unified Profile Content Serverless Function:
 * - /api/journals | /api/profile-content?section=journals -> Nhật ký CRUD & privacy checks
 * - /api/events | /api/profile-content?section=events -> Sự kiện cá nhân & doanh nghiệp CRUD & RSVP
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const section = resolveContentSection(req);
  const requestEvent = {
    httpMethod: (req.method || 'GET').toUpperCase(),
    headers: req.headers as Record<string, string | string[] | undefined>,
    body: req.body ? JSON.stringify(req.body) : null,
    query: req.query as Record<string, string | string[] | undefined>,
  };

  const result =
    section === 'events'
      ? await handleEventsRequest(requestEvent)
      : await handleJournalsRequest(requestEvent);

  if (result.headers) {
    for (const [k, v] of Object.entries(result.headers)) {
      res.setHeader(k, v);
    }
  }

  return res.status(result.statusCode).send(result.body);
}
