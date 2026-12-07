import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handlePostsRequest } from '../lib/server/postsHandler.js';

/**
 * GET    /api/posts -> List public & own posts
 * POST   /api/posts -> Create authenticated post
 * PATCH  /api/posts -> Update own post
 * DELETE /api/posts -> Delete own post & cleanup media
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const result = await handlePostsRequest({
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
  return res.status(result.statusCode).send(result.body);
}
