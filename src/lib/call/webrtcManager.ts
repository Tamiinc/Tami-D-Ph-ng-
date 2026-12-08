import {
  addDoc,
  collection,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '@/src/lib/firebase/config';
import { callSignalingClient } from '@/src/lib/call/signalingClient';
import type { CallNetworkHealth, NetworkEvaluationResult } from '@/src/lib/call/networkMonitor';

export type WebRtcRouteKind = 'checking' | 'p2p_host' | 'p2p_srflx' | 'turn_relay';

export interface WebRtcSessionCallbacks {
  onConnectionStateChange: (state: RTCPeerConnectionState) => void;
  onIceConnectionStateChange: (state: RTCIceConnectionState) => void;
  onLocalStream: (stream: MediaStream) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onRemoteTrackMuteChange?: (hasLiveVideo: boolean) => void;
  onNetworkMetrics: (result: NetworkEvaluationResult, route: WebRtcRouteKind) => void;
  onError: (message: string, fatal: boolean) => void;
}

const DEFAULT_FALLBACK_ICE: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: ['stun:stun.cloudflare.com:3478'] },
];

export async function fetchCallIceConfig(callId: string): Promise<{
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
}> {
  const user = auth.currentUser;
  if (!user) {
    return { iceServers: DEFAULT_FALLBACK_ICE, turnConfigured: false };
  }
  try {
    const idToken = await user.getIdToken();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `/api/calls?action=ice-config&callId=${encodeURIComponent(callId)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${idToken}` },
        signal: controller.signal,
        cache: 'no-store',
      }
    );
    window.clearTimeout(timer);
    if (!res.ok) {
      return { iceServers: DEFAULT_FALLBACK_ICE, turnConfigured: false };
    }
    const data = (await res.json().catch(() => null)) as any;
    const iceServers = Array.isArray(data?.iceServers) && data.iceServers.length > 0
      ? (data.iceServers as RTCIceServer[])
      : DEFAULT_FALLBACK_ICE;
    return {
      iceServers,
      turnConfigured: Boolean(data?.turnConfigured),
    };
  } catch {
    return { iceServers: DEFAULT_FALLBACK_ICE, turnConfigured: false };
  }
}

export class WebRtcCallSession {
  private readonly callId: string;
  private readonly localUid: string;
  private readonly peerUid: string;
  private readonly polite: boolean;
  private readonly callbacks: WebRtcSessionCallbacks;

  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream = new MediaStream();
  private remoteStream: MediaStream = new MediaStream();
  private makingOffer = false;
  private ignoreOffer = false;
  private isSettingRemoteAnswerPending = false;
  private destroyed = false;
  private iceRestartCount = 0;
  private iceRestartTimer: number | null = null;
  private statsTimer: number | null = null;
  private prevPacketsLost = 0;
  private prevPacketsReceived = 0;

  private pendingIceCandidates: RTCIceCandidateInit[] = [];
  private processedSignalKeys = new Set<string>();
  private processedFirestoreSignalIds = new Set<string>();
  private socketUnsubs: Array<() => void> = [];
  private firestoreSignalUnsub: Unsubscribe | null = null;
  private sessionStartMs = Date.now();
  private currentFacingMode: 'user' | 'environment' = 'user';
  private screenStream: MediaStream | null = null;
  private turnConfigured = false;

  constructor(params: {
    callId: string;
    localUid: string;
    peerUid: string;
    isCaller: boolean;
    facingMode?: 'user' | 'environment';
    callbacks: WebRtcSessionCallbacks;
  }) {
    this.callId = params.callId;
    this.localUid = params.localUid;
    this.peerUid = params.peerUid;
    // Callee is polite, Caller is impolite (standard Perfect Negotiation pattern)
    this.polite = !params.isCaller;
    this.currentFacingMode = params.facingMode || 'user';
    this.callbacks = params.callbacks;
  }

  getLocalStream(): MediaStream {
    return this.localStream;
  }

  getRemoteStream(): MediaStream {
    return this.remoteStream;
  }

  isTurnConfigured(): boolean {
    return this.turnConfigured;
  }

  async start(options: { initialVideo: boolean; initialMicMuted?: boolean }): Promise<void> {
    if (this.destroyed) return;
    this.sessionStartMs = Date.now();

    if (typeof window === 'undefined' || typeof RTCPeerConnection === 'undefined') {
      this.callbacks.onError('Trình duyệt trên thiết bị này không hỗ trợ WebRTC.', true);
      return;
    }

    const [{ iceServers, turnConfigured }] = await Promise.all([
      fetchCallIceConfig(this.callId),
      callSignalingClient.joinCall(this.callId),
    ]);
    this.turnConfigured = turnConfigured;

    if (this.destroyed) return;

    const pc = new RTCPeerConnection({
      iceServers,
      iceCandidatePoolSize: 8,
    });
    this.pc = pc;

    // Acquire microphone + optional camera BEFORE sending offer/answer
    await this.acquireInitialMedia(options);
    if (this.destroyed) return;

    for (const track of this.localStream.getTracks()) {
      pc.addTrack(track, this.localStream);
    }

    pc.ontrack = (event) => {
      if (this.destroyed) return;
      const incomingTrack = event.track;
      if (!this.remoteStream.getTracks().some((t) => t.id === incomingTrack.id)) {
        this.remoteStream.addTrack(incomingTrack);
      }
      incomingTrack.onunmute = () => {
        this.callbacks.onRemoteStream(this.remoteStream);
        this.callbacks.onRemoteTrackMuteChange?.(this.hasLiveRemoteVideo());
      };
      incomingTrack.onmute = () => {
        this.callbacks.onRemoteTrackMuteChange?.(this.hasLiveRemoteVideo());
      };
      incomingTrack.onended = () => {
        this.callbacks.onRemoteTrackMuteChange?.(this.hasLiveRemoteVideo());
      };
      this.callbacks.onRemoteStream(this.remoteStream);
      this.callbacks.onRemoteTrackMuteChange?.(this.hasLiveRemoteVideo());
    };

    pc.onnegotiationneeded = async () => {
      await this.negotiateOffer(false);
    };

    pc.onicecandidate = ({ candidate }) => {
      if (!candidate || this.destroyed) return;
      const candidateInit = candidate.toJSON();
      void this.sendSignal('ice-candidate', { candidate: candidateInit });
    };

    pc.oniceconnectionstatechange = () => {
      if (this.destroyed) return;
      const state = pc.iceConnectionState;
      this.callbacks.onIceConnectionStateChange(state);

      if (state === 'disconnected' || state === 'failed') {
        this.scheduleIceRestart(state === 'failed' ? 600 : 2500);
      } else if (state === 'connected' || state === 'completed') {
        this.clearIceRestartTimer();
        this.iceRestartCount = 0;
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.destroyed) return;
      const state = pc.connectionState;
      this.callbacks.onConnectionStateChange(state);
      if (state === 'failed' && this.iceRestartCount >= 3) {
        this.callbacks.onError(
          this.turnConfigured
            ? 'Kết nối WebRTC bị gián đoạn do mạng hoặc tường lửa không ổn định.'
            : 'Không thể thiết lập kết nối P2P trực tiếp giữa hai mạng (thiếu máy chủ TURN relay cho mạng NAT khắt khe).',
          true
        );
      }
    };

    this.bindSignalingListeners();
    this.startStatsPolling();

    // Ensure caller proactively kicks off negotiation if onnegotiationneeded hasn't fired
    if (!this.polite && !this.makingOffer && pc.signalingState === 'stable') {
      await this.negotiateOffer(false);
    }
  }

  private hasLiveRemoteVideo(): boolean {
    return this.remoteStream
      .getVideoTracks()
      .some((t) => t.readyState === 'live' && !t.muted && t.enabled);
  }

  private async acquireInitialMedia(options: {
    initialVideo: boolean;
    initialMicMuted?: boolean;
  }): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onError('Trình duyệt không hỗ trợ truy cập Micro/Camera.', true);
      return;
    }

    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: options.initialVideo
          ? {
              facingMode: { ideal: this.currentFacingMode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : false,
      });
      if (options.initialMicMuted) {
        stream.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      this.localStream = stream;
      this.callbacks.onLocalStream(this.localStream);
      return;
    } catch (err: any) {
      // If video failed (e.g. camera denied/busy), retry audio-only so call continues cleanly
      if (options.initialVideo) {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: false,
          });
          if (options.initialMicMuted) {
            audioOnly.getAudioTracks().forEach((t) => {
              t.enabled = false;
            });
          }
          this.localStream = audioOnly;
          this.callbacks.onLocalStream(this.localStream);
          this.callbacks.onError(
            err?.name === 'NotAllowedError'
              ? 'Không có quyền Camera — cuộc gọi vẫn tiếp tục bằng âm thanh.'
              : 'Không thể bật Camera, đang tiếp tục bằng âm thanh.',
            false
          );
          return;
        } catch (micErr: any) {
          this.callbacks.onError(
            micErr?.name === 'NotAllowedError'
              ? 'Bạn đã từ chối quyền Micro. Hãy cấp quyền Micro trong trình duyệt.'
              : 'Không tìm thấy hoặc không thể truy cập Micro thiết bị.',
            false
          );
          return;
        }
      }

      this.callbacks.onError(
        err?.name === 'NotAllowedError'
          ? 'Bạn đã từ chối quyền Micro. Hãy cấp quyền Micro trong trình duyệt.'
          : 'Không thể khởi tạo Micro thiết bị.',
        false
      );
    }
  }

  private async negotiateOffer(iceRestart: boolean): Promise<void> {
    const pc = this.pc;
    if (!pc || this.destroyed || this.makingOffer) return;
    if (pc.signalingState !== 'stable') return;

    try {
      this.makingOffer = true;
      const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      if (this.destroyed || pc.signalingState !== 'stable') return;
      await pc.setLocalDescription(offer);
      if (pc.localDescription) {
        await this.sendSignal('offer', {
          sdp: pc.localDescription.toJSON(),
          renegotiate: iceRestart,
        });
      }
    } catch (err) {
      console.warn('[WebRTC Negotiate Offer Warning]:', err);
    } finally {
      this.makingOffer = false;
    }
  }

  private bindSignalingListeners() {
    this.socketUnsubs.push(
      callSignalingClient.on('webrtc:offer', (payload) => {
        if (payload.callId !== this.callId || payload.fromUid !== this.peerUid) return;
        void this.handleRemoteDescription(payload.sdp);
      }),
      callSignalingClient.on('webrtc:answer', (payload) => {
        if (payload.callId !== this.callId || payload.fromUid !== this.peerUid) return;
        void this.handleRemoteDescription(payload.sdp);
      }),
      callSignalingClient.on('webrtc:ice-candidate', (payload) => {
        if (payload.callId !== this.callId || payload.fromUid !== this.peerUid) return;
        void this.handleRemoteIceCandidate(payload.candidate);
      })
    );

    // Resilient Firestore fallback listener (ensures SDP/ICE delivery even if Socket.IO drops or Vercel serverless is used)
    try {
      const q = query(
        collection(db, 'active_calls', this.callId, 'signals'),
        orderBy('createdAtMs', 'asc')
      );
      this.firestoreSignalUnsub = onSnapshot(
        q,
        (snap) => {
          for (const change of snap.docChanges()) {
            if (change.type !== 'added') continue;
            if (this.processedFirestoreSignalIds.has(change.doc.id)) continue;
            this.processedFirestoreSignalIds.add(change.doc.id);
            const data = change.doc.data() as any;
            if (data.fromUid === this.localUid || data.toUid !== this.localUid) continue;
            if (typeof data.createdAtMs === 'number' && data.createdAtMs < this.sessionStartMs - 15_000) {
              continue;
            }
            if (data.type === 'offer' || data.type === 'answer') {
              if (data.sdp) void this.handleRemoteDescription(data.sdp);
            } else if (data.type === 'ice-candidate' && data.candidate) {
              void this.handleRemoteIceCandidate(data.candidate);
            }
          }
        },
        () => {}
      );
    } catch {
      // Non-fatal
    }
  }

  private async sendSignal(
    type: 'offer' | 'answer' | 'ice-candidate',
    data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; renegotiate?: boolean }
  ) {
    if (this.destroyed) return;
    if (type === 'offer' && data.sdp) {
      callSignalingClient.sendOffer(this.callId, this.peerUid, data.sdp, Boolean(data.renegotiate));
    } else if (type === 'answer' && data.sdp) {
      callSignalingClient.sendAnswer(this.callId, this.peerUid, data.sdp);
    } else if (type === 'ice-candidate' && data.candidate) {
      callSignalingClient.sendIceCandidate(this.callId, this.peerUid, data.candidate);
    }

    // Mirror offer/answer to Firestore subcollection always as fallback for serverless/reconnecting peers;
    // Mirror ICE candidates to Firestore if Socket.IO is disconnected or initial handshake
    if (type !== 'ice-candidate' || !callSignalingClient.isConnected()) {
      try {
        await addDoc(collection(db, 'active_calls', this.callId, 'signals'), {
          type,
          fromUid: this.localUid,
          toUid: this.peerUid,
          sdp: data.sdp ? { type: data.sdp.type, sdp: data.sdp.sdp } : null,
          candidate: data.candidate ? data.candidate : null,
          createdAtMs: Date.now(),
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal
      }
    }
  }

  private async handleRemoteDescription(description: RTCSessionDescriptionInit) {
    const pc = this.pc;
    if (!pc || this.destroyed || !description?.type || !description?.sdp) return;

    const sigKey = `${description.type}:${description.sdp.slice(0, 120)}`;
    if (description.type === 'answer' && pc.signalingState === 'stable') return;
    if (this.processedSignalKeys.has(sigKey) && description.type === 'answer') return;
    this.processedSignalKeys.add(sigKey);

    try {
      const readyForOffer =
        !this.makingOffer &&
        (pc.signalingState === 'stable' || this.isSettingRemoteAnswerPending);
      const offerCollision = description.type === 'offer' && !readyForOffer;

      this.ignoreOffer = !this.polite && offerCollision;
      if (this.ignoreOffer) {
        return;
      }

      this.isSettingRemoteAnswerPending = description.type === 'answer';
      await pc.setRemoteDescription(new RTCSessionDescription(description));
      this.isSettingRemoteAnswerPending = false;

      // Flush buffered ICE candidates that arrived prior to remoteDescription
      while (this.pendingIceCandidates.length > 0) {
        const queued = this.pendingIceCandidates.shift();
        if (queued) {
          await pc.addIceCandidate(new RTCIceCandidate(queued)).catch(() => {});
        }
      }

      if (description.type === 'offer') {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (pc.localDescription) {
          await this.sendSignal('answer', { sdp: pc.localDescription.toJSON() });
        }
      }
    } catch (err) {
      this.isSettingRemoteAnswerPending = false;
      console.warn('[WebRTC Remote Description Warning]:', err);
    }
  }

  private async handleRemoteIceCandidate(candidate: RTCIceCandidateInit) {
    const pc = this.pc;
    if (!pc || this.destroyed || !candidate) return;
    const key = `ice:${candidate.candidate || ''}`;
    if (this.processedSignalKeys.has(key)) return;
    this.processedSignalKeys.add(key);

    if (!pc.remoteDescription || !pc.remoteDescription.type) {
      this.pendingIceCandidates.push(candidate);
      return;
    }

    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      if (!this.ignoreOffer) {
        // Ignore stale ICE candidate mismatch during renegotiation
      }
    }
  }

  private clearIceRestartTimer() {
    if (this.iceRestartTimer !== null) {
      window.clearTimeout(this.iceRestartTimer);
      this.iceRestartTimer = null;
    }
  }

  private scheduleIceRestart(delayMs: number) {
    if (this.destroyed || this.iceRestartTimer !== null || this.iceRestartCount >= 3) return;
    this.iceRestartTimer = window.setTimeout(() => {
      this.iceRestartTimer = null;
      if (this.destroyed || !this.pc) return;
      if (
        this.pc.iceConnectionState === 'connected' ||
        this.pc.iceConnectionState === 'completed'
      ) {
        return;
      }
      this.iceRestartCount += 1;
      if (typeof this.pc.restartIce === 'function') {
        try {
          this.pc.restartIce();
        } catch {}
      }
      if (!this.polite) {
        void this.negotiateOffer(true);
      }
    }, delayMs);
  }

  private startStatsPolling() {
    this.statsTimer = window.setInterval(async () => {
      const pc = this.pc;
      if (!pc || this.destroyed) return;
      try {
        const stats = await pc.getStats();
        let rttMs = 0;
        let packetsLostDelta = 0;
        let packetsReceivedDelta = 0;
        let jitterMs = 0;
        let route: WebRtcRouteKind = 'checking';

        let selectedPairId: string | null = null;
        const candidateTypes = new Map<string, string>();

        stats.forEach((report: any) => {
          if (report.type === 'transport' && report.selectedCandidatePairId) {
            selectedPairId = report.selectedCandidatePairId;
          }
          if (report.type === 'local-candidate' || report.type === 'remote-candidate') {
            candidateTypes.set(report.id, report.candidateType || '');
          }
        });

        stats.forEach((report: any) => {
          if (
            report.type === 'candidate-pair' &&
            (report.id === selectedPairId || report.nominated || report.state === 'succeeded')
          ) {
            if (typeof report.currentRoundTripTime === 'number') {
              rttMs = Math.max(rttMs, Math.round(report.currentRoundTripTime * 1000));
            }
            const localType = candidateTypes.get(report.localCandidateId) || '';
            const remoteType = candidateTypes.get(report.remoteCandidateId) || '';
            if (localType === 'relay' || remoteType === 'relay') {
              route = 'turn_relay';
            } else if (localType === 'srflx' || remoteType === 'srflx' || localType === 'prflx') {
              route = 'p2p_srflx';
            } else if (localType === 'host') {
              route = 'p2p_host';
            }
          }
          if (report.type === 'inbound-rtp' && (report.kind === 'audio' || report.kind === 'video')) {
            if (typeof report.jitter === 'number') {
              jitterMs = Math.max(jitterMs, Math.round(report.jitter * 1000));
            }
            const lost = typeof report.packetsLost === 'number' ? report.packetsLost : 0;
            const rec = typeof report.packetsReceived === 'number' ? report.packetsReceived : 0;
            packetsLostDelta += lost;
            packetsReceivedDelta += rec;
          }
        });

        const deltaLost = Math.max(0, packetsLostDelta - this.prevPacketsLost);
        const deltaRec = Math.max(0, packetsReceivedDelta - this.prevPacketsReceived);
        this.prevPacketsLost = packetsLostDelta;
        this.prevPacketsReceived = packetsReceivedDelta;

        const totalDelta = deltaLost + deltaRec;
        const packetLossPct =
          totalDelta > 0 ? Math.round((deltaLost / totalDelta) * 1000) / 10 : 0;

        let health: CallNetworkHealth = 'good';
        if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
          health = 'reconnecting';
        } else if (rttMs > 450 || packetLossPct > 5 || jitterMs > 75) {
          health = 'unstable';
        }

        this.callbacks.onNetworkMetrics(
          {
            health,
            affectedTarget: health === 'unstable' || health === 'reconnecting' ? 'remote' : null,
            metrics: {
              packetLossPct,
              rttMs,
              jitterMs,
              bitrateKbps: 0,
              timestampMs: Date.now(),
            },
          },
          route
        );
      } catch {
        // Non-fatal
      }
    }, 2500);
  }

  async setMicrophoneEnabled(enabled: boolean): Promise<boolean> {
    if (this.destroyed) return false;
    let audioTracks = this.localStream.getAudioTracks();
    if (enabled && audioTracks.length === 0 && navigator.mediaDevices?.getUserMedia) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        const track = s.getAudioTracks()[0];
        if (track) {
          this.localStream.addTrack(track);
          this.pc?.addTrack(track, this.localStream);
          this.callbacks.onLocalStream(this.localStream);
          audioTracks = [track];
        }
      } catch {
        return false;
      }
    }
    audioTracks.forEach((t) => {
      t.enabled = enabled;
    });
    callSignalingClient.sendMediaState(this.callId, {
      micMuted: !enabled,
      camOff: !this.hasLiveLocalVideo(),
      screenSharing: Boolean(this.screenStream),
    });
    return true;
  }

  private hasLiveLocalVideo(): boolean {
    return this.localStream
      .getVideoTracks()
      .some((t) => t.readyState === 'live' && t.enabled);
  }

  async setCameraEnabled(enabled: boolean): Promise<boolean> {
    if (this.destroyed) return false;
    const pc = this.pc;

    if (!enabled) {
      const videoTracks = this.localStream.getVideoTracks();
      for (const track of videoTracks) {
        track.stop();
        this.localStream.removeTrack(track);
        const sender = pc?.getSenders().find((s) => s.track?.id === track.id);
        if (sender && pc) {
          await sender.replaceTrack(null).catch(() => {});
        }
      }
      this.callbacks.onLocalStream(this.localStream);
      callSignalingClient.sendMediaState(this.callId, {
        micMuted: !this.localStream.getAudioTracks().some((t) => t.enabled),
        camOff: true,
        screenSharing: Boolean(this.screenStream),
      });
      return true;
    }

    if (!navigator.mediaDevices?.getUserMedia) return false;

    const camStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: this.currentFacingMode },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });

    const newTrack = camStream.getVideoTracks()[0];
    if (!newTrack) return false;

    // Stop previous camera track cleanly
    for (const oldTrack of this.localStream.getVideoTracks()) {
      oldTrack.stop();
      this.localStream.removeTrack(oldTrack);
    }
    this.localStream.addTrack(newTrack);

    const videoSender = pc?.getSenders().find((s) => s.track?.kind === 'video' || !s.track);
    if (videoSender) {
      await videoSender.replaceTrack(newTrack).catch(() => {
        pc?.addTrack(newTrack, this.localStream);
      });
    } else if (pc) {
      pc.addTrack(newTrack, this.localStream);
    }

    this.callbacks.onLocalStream(this.localStream);
    callSignalingClient.sendMediaState(this.callId, {
      micMuted: !this.localStream.getAudioTracks().some((t) => t.enabled),
      camOff: false,
      screenSharing: Boolean(this.screenStream),
    });
    return true;
  }

  async switchCamera(nextMode: 'user' | 'environment'): Promise<boolean> {
    this.currentFacingMode = nextMode;
    if (!this.hasLiveLocalVideo()) return false;
    return this.setCameraEnabled(true);
  }

  async setScreenShareEnabled(enabled: boolean): Promise<boolean> {
    if (this.destroyed || !this.pc) return false;
    if (!enabled) {
      if (this.screenStream) {
        this.screenStream.getTracks().forEach((t) => t.stop());
        this.screenStream = null;
      }
      return true;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) return false;
    const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    const screenTrack = screen.getVideoTracks()[0];
    if (!screenTrack) return false;
    this.screenStream = screen;

    const sender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
    if (sender) {
      await sender.replaceTrack(screenTrack);
    } else {
      this.pc.addTrack(screenTrack, screen);
    }

    screenTrack.onended = () => {
      this.screenStream = null;
      const camTrack = this.localStream.getVideoTracks()[0] || null;
      if (sender && this.pc) {
        void sender.replaceTrack(camTrack).catch(() => {});
      }
    };

    return true;
  }

  cleanup() {
    this.destroyed = true;
    this.clearIceRestartTimer();
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    for (const unsub of this.socketUnsubs) {
      try {
        unsub();
      } catch {}
    }
    this.socketUnsubs = [];
    if (this.firestoreSignalUnsub) {
      this.firestoreSignalUnsub();
      this.firestoreSignalUnsub = null;
    }
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => t.stop());
      this.screenStream = null;
    }
    this.localStream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {}
    });
    this.remoteStream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {}
    });
    if (this.pc) {
      try {
        this.pc.close();
      } catch {}
      this.pc = null;
    }
  }
}
