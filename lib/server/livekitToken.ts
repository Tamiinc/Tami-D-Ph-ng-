import crypto from 'crypto';
import { AccessToken } from 'livekit-server-sdk';

const FIREBASE_PROJECT_ID = 'tami-chat';
const CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_ROOM_RE = /^[a-zA-Z0-9._-]{1,128}$/;
const ACTIVE_CALL_STATUSES = new Set([
  'initiating',
  'ringing',
  'unavailable',
  'connecting',
  'connected',
  'reconnecting',
]);
const RINGING_MAX_AGE_MS = 125_000;

let cachedCerts: Record<string, string> = {};
let certsExpireAt = 0;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && now < certsExpireAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const res = await fetch(CERTS_URL);
  if (!res.ok) {
    throw new Error('AUTH_CERTS_FETCH_FAILED');
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;

  cachedCerts = (await res.json()) as Record<string, string>;
  certsExpireAt = now + maxAgeMs;
  return cachedCerts;
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

interface VerifiedFirebaseUser {
  uid: string;
  name?: string;
  email?: string;
}

class TokenAuthError extends Error {
  constructor(code: string) {
    super(code);
    this.name = 'TokenAuthError';
  }
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new TokenAuthError('INVALID_TOKEN_FORMAT');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: any;
  let payload: any;
  try {
    header = JSON.parse(decodeBase64Url(headerB64).toString('utf8'));
    payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8'));
  } catch {
    throw new TokenAuthError('INVALID_TOKEN_ENCODING');
  }

  if (
    !header ||
    header.alg !== 'RS256' ||
    typeof header.kid !== 'string' ||
    !header.kid ||
    (header.typ !== undefined && header.typ !== 'JWT')
  ) {
    throw new TokenAuthError('UNSUPPORTED_TOKEN_HEADER');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload?.exp !== 'number' || payload.exp <= nowSec) {
    throw new TokenAuthError('TOKEN_EXPIRED');
  }
  if (typeof payload?.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new TokenAuthError('TOKEN_IAT_INVALID');
  }
  if (payload.exp - payload.iat > 86400) {
    throw new TokenAuthError('TOKEN_TTL_EXCESSIVE');
  }
  if (typeof payload?.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new TokenAuthError('TOKEN_AUTH_TIME_INVALID');
  }
  if (payload?.aud !== FIREBASE_PROJECT_ID) {
    throw new TokenAuthError('TOKEN_AUDIENCE_MISMATCH');
  }
  if (payload?.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new TokenAuthError('TOKEN_ISSUER_MISMATCH');
  }
  if (typeof payload?.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new TokenAuthError('TOKEN_UID_INVALID');
  }

  let certs = await getFirebasePublicCerts(false);
  let cert = certs[header.kid];
  if (!cert) {
    certs = await getFirebasePublicCerts(true);
    cert = certs[header.kid];
  }
  if (!cert) {
    throw new TokenAuthError('TOKEN_CERT_NOT_FOUND');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = decodeBase64Url(signatureB64);
  if (!verifier.verify(cert, signature)) {
    throw new TokenAuthError('TOKEN_SIGNATURE_INVALID');
  }

  return {
    uid: payload.sub,
    name: typeof payload.name === 'string' ? payload.name : undefined,
    email: typeof payload.email === 'string' ? payload.email : undefined,
  };
}

async function verifyCallParticipation(
  callId: string,
  roomName: string,
  uid: string,
  idToken: string
): Promise<{ ok: true; verifiedRoomName: string } | { ok: false; reason: 'FORBIDDEN' | 'CALL_ENDED' }> {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/active_calls/${encodeURIComponent(
    callId
  )}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (!res.ok) {
    return { ok: false, reason: 'FORBIDDEN' };
  }

  const doc = (await res.json()) as any;
  const fields = doc?.fields;
  if (!fields) return { ok: false, reason: 'FORBIDDEN' };

  const docStatus = fields.status?.stringValue;
  if (!docStatus || !ACTIVE_CALL_STATUSES.has(docStatus)) {
    return { ok: false, reason: 'CALL_ENDED' };
  }

  // Reject stale un-answered ringing sessions older than 2 minutes
  const createdRaw = fields.createdAtMs?.integerValue ?? fields.createdAtMs?.doubleValue;
  const createdAtMs =
    typeof createdRaw === 'string' || typeof createdRaw === 'number' ? Number(createdRaw) : NaN;
  if (
    (docStatus === 'initiating' || docStatus === 'ringing' || docStatus === 'unavailable') &&
    Number.isFinite(createdAtMs) &&
    Date.now() - createdAtMs > RINGING_MAX_AGE_MS
  ) {
    return { ok: false, reason: 'CALL_ENDED' };
  }

  // Fail closed: Firestore call doc MUST have an exact matching roomName
  const docRoom = fields.roomName?.stringValue;
  if (!docRoom || docRoom !== roomName) {
    return { ok: false, reason: 'FORBIDDEN' };
  }

  const callerId = fields.callerId?.stringValue;
  const calleeId = fields.calleeId?.stringValue;
  const participantValues: string[] =
    fields.participantIds?.arrayValue?.values?.map((v: any) => v.stringValue).filter(Boolean) || [];

  const isMember = callerId === uid || calleeId === uid || participantValues.includes(uid);
  return isMember ? { ok: true, verifiedRoomName: docRoom } : { ok: false, reason: 'FORBIDDEN' };
}

const NO_STORE_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  Pragma: 'no-cache',
};

export interface ServerFunctionRequest {
  httpMethod: string;
  headers: Record<string, string | string[] | undefined>;
  body: string | null;
}

export interface ServerFunctionResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(direct)) return direct[0];
  return direct;
}

export async function handleLiveKitTokenRequest(
  event: ServerFunctionRequest
): Promise<ServerFunctionResponse> {
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      },
      body: '',
    };
  }

  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: NO_STORE_HEADERS,
      body: JSON.stringify({ error: 'METHOD_NOT_ALLOWED' }),
    };
  }

  try {
    const authHeader = getHeader(event.headers, 'authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return {
        statusCode: 401,
        headers: NO_STORE_HEADERS,
        body: JSON.stringify({ error: 'MISSING_AUTH_TOKEN' }),
      };
    }

    const idToken = authHeader.slice('Bearer '.length).trim();
    const verifiedUser = await verifyFirebaseIdToken(idToken);

    let parsedBody: Record<string, unknown>;
    try {
      parsedBody = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
    } catch {
      return {
        statusCode: 400,
        headers: NO_STORE_HEADERS,
        body: JSON.stringify({ error: 'INVALID_REQUEST_BODY' }),
      };
    }

    const { callId, roomName, participantName } = parsedBody;

    if (
      typeof callId !== 'string' ||
      !SAFE_ID_RE.test(callId) ||
      typeof roomName !== 'string' ||
      !SAFE_ROOM_RE.test(roomName)
    ) {
      return {
        statusCode: 400,
        headers: NO_STORE_HEADERS,
        body: JSON.stringify({ error: 'INVALID_CALL_OR_ROOM' }),
      };
    }

    const check = await verifyCallParticipation(callId, roomName, verifiedUser.uid, idToken);
    if (!check.ok) {
      return {
        statusCode: check.reason === 'CALL_ENDED' ? 410 : 403,
        headers: NO_STORE_HEADERS,
        body: JSON.stringify({
          error: check.reason === 'CALL_ENDED' ? 'CALL_ALREADY_ENDED' : 'FORBIDDEN_ROOM_ACCESS',
        }),
      };
    }

    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;
    const wsUrl = process.env.LIVEKIT_URL;

    if (!apiKey || !apiSecret || !wsUrl) {
      return {
        statusCode: 503,
        headers: NO_STORE_HEADERS,
        body: JSON.stringify({
          error: 'LIVEKIT_NOT_CONFIGURED',
          message: 'Máy chủ chưa cấu hình kết nối cuộc gọi LiveKit.',
        }),
      };
    }

    const displayName =
      typeof participantName === 'string' && participantName.trim()
        ? participantName.trim().slice(0, 80)
        : verifiedUser.name || verifiedUser.uid;

    const at = new AccessToken(apiKey, apiSecret, {
      identity: verifiedUser.uid,
      name: displayName,
      ttl: '30m',
    });

    at.addGrant({
      roomJoin: true,
      room: check.verifiedRoomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    const token = await at.toJwt();
    return {
      statusCode: 200,
      headers: NO_STORE_HEADERS,
      body: JSON.stringify({ token, wsUrl, identity: verifiedUser.uid }),
    };
  } catch (err: unknown) {
    if (err instanceof TokenAuthError) {
      return {
        statusCode: 401,
        headers: NO_STORE_HEADERS,
        body: JSON.stringify({ error: 'UNAUTHORIZED' }),
      };
    }

    return {
      statusCode: 500,
      headers: NO_STORE_HEADERS,
      body: JSON.stringify({ error: 'SERVER_ERROR' }),
    };
  }
}
