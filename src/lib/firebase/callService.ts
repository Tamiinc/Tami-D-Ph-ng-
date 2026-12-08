import {
  collection,
  doc,
  addDoc,
  getDoc,
  updateDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, OperationType, handleFirestoreError } from './config';
import type { CallHistoryItem, CallSession, CallStatus } from '@/src/types/tami';

const CALLS_COLLECTION = 'active_calls';
const CALL_HISTORY_COLLECTION = 'call_history';
const PRESENCE_STALE_MS = 65_000;
export const CALL_RING_TIMEOUT_MS = 120_000;
const INCOMING_CALL_MAX_AGE_MS = 125_000;

export type { CallSession, CallStatus, CallHistoryItem };

export interface ServerCallAvailabilityResult {
  availability: 'online' | 'busy' | 'unavailable';
  isOnline: boolean;
  inCall: boolean;
  reason?: string;
  source: 'server_presence' | 'firestore_fallback';
}

/**
 * Queries the backend (`/api/call-availability` or `/api/calls?action=availability`)
 * with a strict 1200ms timeout, falling back instantly to direct Firestore presence
 * so the caller is NEVER stuck in CONNECTING.
 * Never infers `unavailable` merely because a callee has not answered yet.
 */
export async function checkServerCallAvailability(
  calleeId: string
): Promise<ServerCallAvailabilityResult | null> {
  if (!calleeId) return null;
  const user = auth.currentUser;
  if (!user) return null;

  // Run API check with strict 1200ms timeout
  const apiPromise = (async (): Promise<ServerCallAvailabilityResult | null> => {
    try {
      const idToken = await user.getIdToken();
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 1200);

      const res = await fetch('/api/calls?action=availability', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ calleeId }),
        signal: controller.signal,
      });
      window.clearTimeout(timer);

      if (res.ok) {
        const data = (await res.json().catch(() => null)) as any;
        if (
          data &&
          (data.availability === 'online' ||
            data.availability === 'busy' ||
            data.availability === 'unavailable')
        ) {
          return {
            availability: data.availability,
            isOnline: Boolean(data.isOnline),
            inCall: Boolean(data.inCall),
            reason: typeof data.reason === 'string' ? data.reason : undefined,
            source: 'server_presence',
          };
        }
      }
    } catch {
      // Fall through to instant direct Firestore presence snapshot
    }
    return null;
  })();

  const snap = await getUserPresenceSnapshot(calleeId);
  const directFallback: ServerCallAvailabilityResult | null = snap
    ? {
        availability: !snap.isOnline ? 'unavailable' : snap.inCall ? 'busy' : 'online',
        isOnline: snap.isOnline,
        inCall: snap.inCall,
        source: 'firestore_fallback',
      }
    : null;

  // If direct snapshot says unavailable or busy, or if API finishes quickly, use the most authoritative result
  const apiResult = await Promise.race([
    apiPromise,
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1000)),
  ]);

  return apiResult || directFallback;
}

/**
 * Fetches latest peer presence state once to surface offline/online/busy state in call UI.
 */
export async function getUserPresenceSnapshot(
  uid: string
): Promise<{ isOnline: boolean; inCall: boolean; lastSeen: number | null; showLastSeen: boolean } | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'presence', uid));
    if (!snap.exists()) {
      return { isOnline: false, inCall: false, lastSeen: null, showLastSeen: true };
    }
    const data = snap.data() as any;
    const lastSeen = typeof data.lastSeen === 'number' ? data.lastSeen : null;
    const isFresh = lastSeen ? Date.now() - lastSeen < PRESENCE_STALE_MS : false;
    const isOnline = Boolean(data.isOnline) && isFresh;
    return {
      isOnline,
      inCall: isOnline ? Boolean(data.inCall) : false,
      lastSeen,
      showLastSeen: data.showLastSeen ?? true,
    };
  } catch {
    return null;
  }
}

/**
 * Requests a LiveKit Access Token from the backend (/api/livekit-token or /api/calls?action=token),
 * authenticating with the current user's verified Firebase ID Token.
 */
export async function fetchLiveKitToken(
  callId: string,
  roomName: string,
  participantName: string
): Promise<{ token: string; wsUrl: string; identity: string }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('UNAUTHENTICATED_USER');
  }

  const idToken = await user.getIdToken();
  const res = await fetch('/api/calls?action=token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ callId, roomName, participantName }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `TOKEN_FETCH_FAILED_${res.status}`);
  }

  if (!data.token || !data.wsUrl) {
    throw new Error('INVALID_LIVEKIT_RESPONSE');
  }

  return data as { token: string; wsUrl: string; identity: string };
}

export interface CallCreationErrorDetails {
  code:
    | 'unauthenticated'
    | 'permission-denied'
    | 'unavailable'
    | 'deadline-exceeded'
    | 'self-call'
    | 'mock-user-call'
    | 'invalid-recipient'
    | 'account-unavailable'
    | 'resource-exhausted'
    | 'unknown';
  message: string;
  originalError?: unknown;
}

/**
 * Classifies raw Firestore / system errors into authoritative diagnostic codes
 * with user-facing Vietnamese descriptions.
 */
export function parseCallError(error: unknown): CallCreationErrorDetails {
  if (!error) {
    return { code: 'unknown', message: 'Không thể khởi tạo cuộc gọi. Vui lòng thử lại.' };
  }
  const rawMsg = error instanceof Error ? error.message : String(error);
  const code = (error as any)?.code || '';

  if (rawMsg.includes('unauthenticated') || code === 'unauthenticated' || rawMsg.includes('UNAUTHENTICATED')) {
    return {
      code: 'unauthenticated',
      message: 'Phiên đăng nhập đã hết hạn hoặc chưa xác thực. Vui lòng đăng nhập lại để gọi.',
      originalError: error,
    };
  }
  if (rawMsg.includes('self-call') || rawMsg.includes('SELF_CALL_NOT_ALLOWED')) {
    return {
      code: 'self-call',
      message: 'Không thể tự thực hiện cuộc gọi cho tài khoản của chính mình.',
      originalError: error,
    };
  }
  if (rawMsg.includes('mock-user-call')) {
    return {
      code: 'mock-user-call',
      message: 'Tài khoản mẫu chưa liên kết Firebase. Hãy chọn một tài khoản thành viên thực để gọi.',
      originalError: error,
    };
  }
  if (rawMsg.includes('account_unavailable') || rawMsg.includes('account-unavailable')) {
    return {
      code: 'account-unavailable',
      message: 'Tài khoản người nhận đang bị vô hiệu hóa hoặc không còn hoạt động, không thể thực hiện cuộc gọi.',
      originalError: error,
    };
  }
  if (rawMsg.includes('invalid-recipient') || rawMsg.includes('INVALID_RECIPIENT')) {
    return {
      code: 'invalid-recipient',
      message: 'Tài khoản người nhận không hợp lệ hoặc không tồn tại.',
      originalError: error,
    };
  }
  if (
    code === 'permission-denied' ||
    rawMsg.includes('permission-denied') ||
    rawMsg.includes('PERMISSION_DENIED') ||
    rawMsg.includes('Missing or insufficient permissions')
  ) {
    return {
      code: 'permission-denied',
      message: 'Quyền truy cập bị từ chối bởi Firestore Rules. Không có quyền tạo phiên gọi.',
      originalError: error,
    };
  }
  if (
    code === 'unavailable' ||
    rawMsg.includes('unavailable') ||
    rawMsg.includes('the client is offline') ||
    rawMsg.includes('Failed to get document because the client is offline')
  ) {
    return {
      code: 'unavailable',
      message: 'Không thể kết nối đến máy chủ Firestore. Vui lòng kiểm tra kết nối mạng.',
      originalError: error,
    };
  }
  if (code === 'deadline-exceeded' || rawMsg.includes('deadline-exceeded') || rawMsg.includes('DEADLINE_EXCEEDED')) {
    return {
      code: 'deadline-exceeded',
      message: 'Quá thời gian chờ phản hồi từ máy chủ Firestore (Timeout). Vui lòng thử lại.',
      originalError: error,
    };
  }
  if (code === 'resource-exhausted' || rawMsg.includes('resource-exhausted') || rawMsg.includes('Quota exceeded')) {
    return {
      code: 'resource-exhausted',
      message: 'Hạn ngạch Firestore của dự án đã vượt giới hạn (Quota exceeded).',
      originalError: error,
    };
  }

  return {
    code: 'unknown',
    message: 'Không thể khởi tạo cuộc gọi do lỗi hệ thống. Kiểm tra console để xem chi tiết.',
    originalError: error,
  };
}

/**
 * Initiates an outgoing 1-1 or group call in Firestore.
 * Sets the authoritative initial status based on real server presence:
 * - If callee is busy in another call: status = 'busy'
 * - If callee is confirmed offline/stale: status = 'unavailable'
 * - If callee is confirmed online: status = 'ringing'
 * - Fallback while handshake completes: status = 'initiating'
 *
 * Enforces strict schema constraints, UID authenticity, and only returns
 * after Firestore confirms document write.
 */
export async function initiateCall(params: {
  callerId: string;
  callerName: string;
  callerAvatar?: string;
  calleeId: string;
  calleeName: string;
  calleeAvatar?: string;
  conversationId?: string;
  isVideo: boolean;
  isGroup?: boolean;
  participantIds?: string[];
}): Promise<CallSession> {
  const user = auth.currentUser;
  if (!user) {
    const unauthErr = new Error('unauthenticated');
    (unauthErr as any).code = 'unauthenticated';
    throw unauthErr;
  }

  const {
    callerName,
    callerAvatar,
    calleeId: rawCalleeId,
    calleeName,
    calleeAvatar,
    conversationId,
    isVideo,
    isGroup = false,
    participantIds,
  } = params;

  // Authoritatively bind callerId to authenticated user UID
  const callerId = user.uid;
  const calleeId = (rawCalleeId || '').trim();

  if (!calleeId) {
    throw new Error('invalid-recipient');
  }

  if (calleeId.startsWith('user-') || calleeId.startsWith('conv-')) {
    throw new Error('mock-user-call');
  }

  if (!isGroup && callerId === calleeId) {
    throw new Error('self-call');
  }

  const members =
    participantIds && participantIds.length >= 2 && participantIds.includes(callerId)
      ? participantIds
      : [callerId, calleeId];

  // Guarantee callerId and calleeId exist in participantIds
  if (!members.includes(callerId)) members.unshift(callerId);
  if (!members.includes(calleeId)) members.push(calleeId);

  const cleanConvId =
    conversationId && !conversationId.startsWith('conv-') ? conversationId : null;
  const roomName = `tami-${cleanConvId ? cleanConvId.slice(0, 10) : 'call'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const serverCheck = !isGroup ? await checkServerCallAvailability(calleeId) : null;
  if (!isGroup) {
    if (serverCheck?.reason === 'account_unavailable') {
      throw new Error('account_unavailable');
    }
    const pubSnap = await getDoc(doc(db, 'public_profiles', calleeId)).catch(() => null);
    if (pubSnap && (!pubSnap.exists() || (pubSnap.data()?.account_status && pubSnap.data()?.account_status !== 'active'))) {
      throw new Error('account_unavailable');
    }
  }
  const initialStatus: CallStatus = isGroup
    ? 'ringing'
    : serverCheck?.availability === 'busy'
      ? 'busy'
      : serverCheck?.availability === 'unavailable'
        ? 'unavailable'
        : serverCheck?.availability === 'online'
          ? 'ringing'
          : 'initiating';

  const nowMs = Date.now();

  const docPayload: Record<string, any> = {
    roomName,
    conversationId: cleanConvId,
    callerId,
    callerName: (callerName || user.displayName || 'Thành viên Tami').slice(0, 100),
    callerAvatar: callerAvatar || user.photoURL || null,
    calleeId,
    calleeName: (calleeName || 'Thành viên Tami').slice(0, 100),
    calleeAvatar: calleeAvatar || null,
    participantIds: members,
    isGroup: Boolean(isGroup),
    isVideo: Boolean(isVideo),
    status: initialStatus,
    createdAt: serverTimestamp(),
    createdAtMs: nowMs,
  };

  if (initialStatus === 'ringing') {
    docPayload.ringingAtMs = nowMs;
  }

  try {
    const ref = await addDoc(collection(db, CALLS_COLLECTION), docPayload);
    console.info(`[Call Created]: Call session confirmed in Firestore with ID ${ref.id}, status: ${initialStatus}`);

    if (initialStatus === 'busy') {
      await recordCallHistory({
        callId: ref.id,
        conversationId: cleanConvId || undefined,
        callerId,
        callerName: docPayload.callerName,
        callerAvatar: docPayload.callerAvatar,
        calleeId,
        calleeName: docPayload.calleeName,
        calleeAvatar: docPayload.calleeAvatar,
        participantIds: members,
        isVideo: Boolean(isVideo),
        isGroup: Boolean(isGroup),
        status: 'busy',
        startedAtMs: nowMs,
        endedAtMs: nowMs,
        durationSeconds: 0,
      });
    }

    return {
      id: ref.id,
      roomName,
      conversationId: cleanConvId || undefined,
      callerId,
      callerName: docPayload.callerName,
      callerAvatar: docPayload.callerAvatar,
      calleeId,
      calleeName: docPayload.calleeName,
      calleeAvatar: docPayload.calleeAvatar,
      participantIds: members,
      isGroup: Boolean(isGroup),
      isVideo: Boolean(isVideo),
      status: initialStatus,
      createdAt: nowMs,
      createdAtMs: nowMs,
      ringingAtMs: initialStatus === 'ringing' ? nowMs : undefined,
    };
  } catch (error) {
    const parsed = parseCallError(error);
    console.error('[Create Call Failed in Firestore]:', {
      code: parsed.code,
      message: parsed.message,
      payload: docPayload,
      error,
    });
    handleFirestoreError(error, OperationType.CREATE, CALLS_COLLECTION);
    throw error;
  }
}

/**
 * Called by the recipient's active device the instant an `initiating` or `unavailable` invitation arrives,
 * confirming live connectivity & delivery so the caller switches from connecting/waiting chime to ringing.
 */
export async function ackCallDelivered(callId: string): Promise<void> {
  const now = Date.now();
  await updateCallStatus(callId, 'ringing', {
    deliveredAtMs: now,
    ringingAtMs: now,
  });
}

/**
 * Subscribes to all active incoming call invitations (`initiating`, `ringing`, or `unavailable`) for the current user.
 */
export function subscribeIncomingCalls(
  userId: string,
  onCalls: (calls: CallSession[]) => void
): Unsubscribe {
  const q = query(
    collection(db, CALLS_COLLECTION),
    where('participantIds', 'array-contains', userId)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const now = Date.now();
      const incomingList = snapshot.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) } as CallSession))
        .filter((c) => {
          if (c.callerId === userId) return false;
          if (c.status !== 'initiating' && c.status !== 'ringing' && c.status !== 'unavailable') {
            return false;
          }
          const createdMs =
            typeof c.createdAtMs === 'number'
              ? c.createdAtMs
              : typeof c.createdAt === 'number'
                ? c.createdAt
                : 0;
          if (createdMs > 0 && now - createdMs > INCOMING_CALL_MAX_AGE_MS) return false;
          return c.calleeId === userId || (c.isGroup && c.participantIds?.includes(userId));
        })
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

      onCalls(incomingList);
    },
    (error) => {
      console.warn('[Subscribe Incoming Calls Warning]:', error.message);
    }
  );
}

/**
 * Subscribes to real-time updates for a specific active call document so caller & callee stay synced.
 */
export function subscribeCallSession(
  callId: string,
  onUpdate: (call: CallSession | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, CALLS_COLLECTION, callId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate({ id: snap.id, ...(snap.data() as any) } as CallSession);
    },
    (error) => {
      console.warn('[Subscribe Call Session Warning]:', error.message);
    }
  );
}

/**
 * Updates active call status in Firestore.
 */
export async function updateCallStatus(
  callId: string,
  status: CallStatus,
  extra?: Partial<
    Pick<
      CallSession,
      'deliveredAtMs' | 'ringingAtMs' | 'connectedAtMs' | 'endedAtMs' | 'durationSeconds' | 'failureReason'
    >
  >
): Promise<void> {
  try {
    const docRef = doc(db, CALLS_COLLECTION, callId);
    await updateDoc(docRef, {
      status,
      ...(extra || {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('[Update Call Status Warning]:', error);
  }
}

/**
 * Records completed/missed/rejected/busy call metadata into `call_history`.
 */
export async function recordCallHistory(entry: Omit<CallHistoryItem, 'id'>): Promise<void> {
  try {
    await addDoc(collection(db, CALL_HISTORY_COLLECTION), {
      ...entry,
      callerAvatar: entry.callerAvatar || null,
      calleeAvatar: entry.calleeAvatar || null,
      conversationId: entry.conversationId || null,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('[Record Call History Warning]:', error);
  }
}

/**
 * Subscribes to the user's real-time call history ordered newest first.
 */
export function subscribeCallHistory(
  userId: string,
  onHistory: (items: CallHistoryItem[]) => void
): Unsubscribe {
  const q = query(
    collection(db, CALL_HISTORY_COLLECTION),
    where('participantIds', 'array-contains', userId)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) } as CallHistoryItem))
        .sort((a, b) => (b.startedAtMs || 0) - (a.startedAtMs || 0))
        .slice(0, 60);
      onHistory(items);
    },
    (error) => {
      console.warn('[Subscribe Call History Warning]:', error.message);
    }
  );
}
