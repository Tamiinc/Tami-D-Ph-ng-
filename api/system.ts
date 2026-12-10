import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleVersionRequest } from '../lib/server/versionHandler.js';
import { handleIpLocationRequest } from '../lib/server/ipLocationHandler.js';
import { handleMaintenanceRequest } from '../lib/server/maintenanceHandler.js';

function resolveSystemEndpoint(req: VercelRequest): 'version' | 'ip-location' | 'maintenance' {
  const endpoint = req.query?.endpoint || req.query?.target;
  if (endpoint === 'maintenance') return 'maintenance';
  if (endpoint === 'ip-location' || endpoint === 'location') return 'ip-location';
  if (endpoint === 'version') return 'version';
  const url = typeof req.url === 'string' ? req.url.toLowerCase() : '';
  if (url.includes('maintenance')) return 'maintenance';
  if (url.includes('ip-location')) return 'ip-location';
  return 'version';
}

/**
 * Unified System & Diagnostics Serverless Function:
 * - GET /api/version | /api/system?endpoint=version -> returns live build version metadata
 * - GET /api/ip-location | /api/system?endpoint=ip-location -> resolves client IP & geolocation for TamiOS
 * - GET /api/maintenance | /api/system?endpoint=maintenance -> returns authoritative server time & maintenance window status
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const endpoint = resolveSystemEndpoint(req);
  const method = (req.method || 'GET').toUpperCase();

  const result =
    endpoint === 'maintenance'
      ? await handleMaintenanceRequest({
          httpMethod: method,
        })
      : endpoint === 'ip-location'
        ? await handleIpLocationRequest({
            httpMethod: method,
            headers: req.headers as Record<string, string | string[] | undefined>,
            clientIp: typeof req.socket?.remoteAddress === 'string' ? req.socket.remoteAddress : null,
          })
        : await handleVersionRequest({
            httpMethod: method,
          });

  if (result.headers) {
    for (const [k, v] of Object.entries(result.headers)) {
      res.setHeader(k, v);
    }
  }

  return res.status(result.statusCode).send(result.body);
}
