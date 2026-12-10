import { getMaintenanceSnapshot } from '../shared/maintenanceSchedule.js';

export interface MaintenanceHandlerResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export async function handleMaintenanceRequest(req: {
  httpMethod: string;
}): Promise<MaintenanceHandlerResult> {
  const method = (req.httpMethod || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  };

  if (method === 'OPTIONS') {
    return { statusCode: 204, headers, body: '' };
  }

  if (method !== 'GET' && method !== 'HEAD') {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({
        ok: false,
        error: 'METHOD_NOT_ALLOWED',
        message: 'Only GET requests are supported.',
      }),
    };
  }

  const snapshot = getMaintenanceSnapshot(Date.now());
  return {
    statusCode: 200,
    headers,
    body: method === 'HEAD' ? '' : JSON.stringify(snapshot),
  };
}
