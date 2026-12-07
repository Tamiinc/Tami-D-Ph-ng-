/**
 * Tami Chat Call Audio Manager
 * Enforces strict single-source playback (zero overlapping sounds) and real output routing:
 * - CONNECTING (`initiating`): silent (no waiting music yet)
 * - RINGING (`ringing` confirmed by server/device): normal Tami ringback (`incomingPhoneRing`)
 * - UNAVAILABLE (`unavailable` confirmed by server): `clear_morning_chime__2__86717299.mp3` loop
 * - INCOMING (`ringing` as callee): user's preferred incoming ringtone (`rooftop` or `classic`)
 * - ANSWERED / REJECTED / ENDED / FAILED: immediate stopAll()
 * - BUSY: stop waiting audio + clean short busy signal
 */

export const CALL_AUDIO_FILES = {
  incomingMelodic: '/assets/aistudio/rooftop_lemonade_a18152f4.mp3',
  callerWaiting: '/assets/aistudio/amber_morning_air_33a4efac.mp3',
  incomingPhoneRing: '/assets/aistudio/dragon-studio-phone-ringing-382734_5284fb88.mp3',
  unavailableWaiting: '/assets/aistudio/clear_morning_chime__2__86717299.mp3',
} as const;

export type IncomingRingtonePreference = 'rooftop' | 'classic';
export type ActiveCallAudioMode =
  | 'none'
  | 'caller_waiting'
  | 'caller_ringing'
  | 'caller_unavailable'
  | 'incoming_ring'
  | 'busy_tone'
  | 'preview';

export interface AudioOutputCapabilityReport {
  sinkIdSupported: boolean;
  devices: MediaDeviceInfo[];
  hasDistinctOutputs: boolean;
  hasDedicatedEarpiece: boolean;
  limitationReason: string | null;
}

export interface OutputRoutingResult {
  speakerOn: boolean;
  hardwareSwitched: boolean;
  appliedSinkId: string;
  appliedLabel?: string;
  limitationReason?: string;
}

const PREF_RINGTONE_KEY = 'tami_incoming_ringtone_pref';

class CallAudioManager {
  private activeAudio: HTMLAudioElement | null = null;
  private activeMode: ActiveCallAudioMode = 'none';
  private activeSrc: string | null = null;
  private blockedListener: ((blocked: boolean) => void) | null = null;
  private playSeq = 0;
  private gestureUnlocked = false;
  private gestureListenerInstalled = false;
  private speakerOn = true;
  private preferredSinkId = 'default';

  private audioCtx: AudioContext | null = null;
  private busyTimerIds: number[] = [];
  private activeOscillators: OscillatorNode[] = [];

  installGestureUnlocker() {
    if (this.gestureListenerInstalled || typeof window === 'undefined') return;
    this.gestureListenerInstalled = true;

    const unlock = () => {
      this.gestureUnlocked = true;
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      // If an audio playback is already waiting on autoplay unlock, resume it immediately
      if (this.activeAudio && this.activeAudio.paused && this.activeMode !== 'none') {
        void this.activeAudio
          .play()
          .then(() => {
            this.blockedListener?.(false);
          })
          .catch(() => {});
      }
      if (this.gestureUnlocked) {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        window.removeEventListener('touchstart', unlock, true);
      }
    };

    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('touchstart', unlock, true);
  }

  getIncomingPreference(): IncomingRingtonePreference {
    try {
      const val = localStorage.getItem(PREF_RINGTONE_KEY);
      return val === 'classic' ? 'classic' : 'rooftop';
    } catch {
      return 'rooftop';
    }
  }

  setIncomingPreference(pref: IncomingRingtonePreference) {
    try {
      localStorage.setItem(PREF_RINGTONE_KEY, pref);
    } catch {
      // Ignore storage error
    }
  }

  onAutoplayBlockedChange(cb: ((blocked: boolean) => void) | null) {
    this.blockedListener = cb;
  }

  getActiveMode(): ActiveCallAudioMode {
    return this.activeMode;
  }

  private clearBusyResources() {
    for (const id of this.busyTimerIds) {
      window.clearTimeout(id);
    }
    this.busyTimerIds = [];
    for (const osc of this.activeOscillators) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore already stopped oscillators
      }
    }
    this.activeOscillators = [];
  }

  /**
   * Stops and disposes all active sounds & busy tones immediately so zero overlap can occur.
   */
  stopAll() {
    this.playSeq += 1;
    this.clearBusyResources();

    if (this.activeMode !== 'none' || this.activeAudio) {
      console.info('[CallAudio:Stop]', {
        previousMode: this.activeMode,
        previousSrc: this.activeSrc,
      });
    }

    if (this.activeAudio) {
      try {
        this.activeAudio.onended = null;
        this.activeAudio.pause();
        this.activeAudio.currentTime = 0;
        this.activeAudio.removeAttribute('src');
        this.activeAudio.load();
      } catch {
        // Ignore cleanup errors
      }
      this.activeAudio = null;
    }

    this.activeMode = 'none';
    this.activeSrc = null;
    this.blockedListener?.(false);
  }

  private resolveTargetVolume(mode: ActiveCallAudioMode): number {
    if (this.speakerOn) {
      switch (mode) {
        case 'caller_unavailable':
          return 0.85;
        case 'caller_waiting':
          return 0.80;
        case 'caller_ringing':
          return 0.95;
        case 'incoming_ring':
          return 0.95;
        case 'busy_tone':
          return 0.70;
        case 'preview':
          return 0.85;
        default:
          return 1.0;
      }
    } else {
      // Handset / Earpiece mode (never muted, distinct intimate volume)
      switch (mode) {
        case 'caller_unavailable':
          return 0.35;
        case 'caller_waiting':
          return 0.32;
        case 'caller_ringing':
          return 0.38;
        case 'incoming_ring':
          return 0.38;
        case 'busy_tone':
          return 0.35;
        case 'preview':
          return 0.40;
        default:
          return 0.40;
      }
    }
  }

  private async tryApplySinkId(el: HTMLMediaElement, sinkId: string): Promise<boolean> {
    if (!sinkId) return false;
    const anyEl = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
    if (typeof anyEl.setSinkId !== 'function') return false;
    try {
      await anyEl.setSinkId(sinkId);
      return true;
    } catch {
      return false;
    }
  }

  private async playFile(src: string, mode: ActiveCallAudioMode, loop: boolean) {
    if (this.activeSrc === src && this.activeAudio) {
      // Audio for this track is already created and playing/starting.
      // Update volume in case speaker/earpiece mode toggled without interrupting stream
      this.activeAudio.volume = this.resolveTargetVolume(mode);
      this.activeMode = mode;
      if (this.activeAudio.paused && this.gestureUnlocked) {
        void this.activeAudio.play().catch(() => {});
      }
      return;
    }

    // Enforce strict single-source playback before starting anything new
    this.stopAll();
    const seq = ++this.playSeq;

    const audio = new Audio(src);
    audio.loop = loop;
    audio.preload = 'auto';
    audio.muted = false;
    audio.volume = this.resolveTargetVolume(mode);

    if (this.preferredSinkId && this.preferredSinkId !== 'default') {
      await this.tryApplySinkId(audio, this.preferredSinkId);
      if (this.playSeq !== seq) return;
    }

    this.activeAudio = audio;
    this.activeMode = mode;
    this.activeSrc = src;

    console.info('[CallAudio:Play]', {
      mode,
      src,
      volume: audio.volume,
      loop,
      speakerOn: this.speakerOn,
      sinkId: this.preferredSinkId,
    });

    if (!loop) {
      audio.onended = () => {
        if (this.activeAudio === audio && this.playSeq === seq) {
          this.stopAll();
        }
      };
    }

    try {
      await audio.play();
      if (this.playSeq !== seq) {
        audio.pause();
        audio.removeAttribute('src');
        return;
      }
      this.blockedListener?.(false);
    } catch (err: any) {
      if (this.playSeq !== seq) return;
      if (err?.name === 'NotAllowedError') {
        console.warn('[CallAudio:AutoplayBlocked]', { mode, src });
        this.blockedListener?.(true);
      } else {
        console.error('[CallAudio:Error]', {
          error: err?.message || String(err),
          mode,
          src,
        });
      }
    }
  }

  /**
   * Plays the user's requested clear morning chime (`clear_morning_chime__2__86717299.mp3`)
   * continuously and smoothly during the entire caller waiting / ringing phase.
   * Never cuts in and out, never stutters, and never repeats harsh phone dial beeps.
   */
  playCallerWaitingChime() {
    void this.playFile(CALL_AUDIO_FILES.unavailableWaiting, 'caller_waiting', true);
  }

  /**
   * Plays smooth caller waiting chime during ringing phase.
   */
  playCallerPhoneRinging() {
    void this.playFile(CALL_AUDIO_FILES.unavailableWaiting, 'caller_waiting', true);
  }

  /**
   * Plays smooth caller waiting chime when recipient is offline/unavailable.
   */
  playCallerUnavailableWaiting() {
    void this.playFile(CALL_AUDIO_FILES.unavailableWaiting, 'caller_unavailable', true);
  }

  /**
   * Plays incoming ringtone on recipient device respecting user's preference (`rooftop` vs `classic`).
   */
  playIncomingRing() {
    const pref = this.getIncomingPreference();
    const src =
      pref === 'classic'
        ? CALL_AUDIO_FILES.incomingPhoneRing
        : CALL_AUDIO_FILES.incomingMelodic;
    void this.playFile(src, 'incoming_ring', true);
  }

  /**
   * Stops any waiting music and plays a brief, clean non-overlapping busy tone cadence.
   */
  playBusyTone() {
    this.stopAll();
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const seq = ++this.playSeq;
    this.activeMode = 'busy_tone';

    try {
      if (!this.audioCtx || this.audioCtx.state === 'closed') {
        this.audioCtx = new AudioCtx();
      }
      const ctx = this.audioCtx;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      const scheduleBeep = (startOffsetSec: number, durationSec: number) => {
        const gain = ctx.createGain();
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc1.type = 'sine';
        osc2.type = 'sine';
        osc1.frequency.value = 480;
        osc2.frequency.value = 620;

        const peak = this.speakerOn ? 0.085 : 0.04;
        const startTime = ctx.currentTime + startOffsetSec;
        gain.gain.setValueAtTime(0.0001, startTime);
        gain.gain.exponentialRampToValueAtTime(peak, startTime + 0.02);
        gain.gain.setValueAtTime(peak, startTime + durationSec - 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(ctx.destination);

        osc1.start(startTime);
        osc2.start(startTime);
        osc1.stop(startTime + durationSec + 0.01);
        osc2.stop(startTime + durationSec + 0.01);
        this.activeOscillators.push(osc1, osc2);
      };

      scheduleBeep(0.02, 0.32);
      scheduleBeep(0.56, 0.32);

      const doneId = window.setTimeout(() => {
        if (this.playSeq === seq && this.activeMode === 'busy_tone') {
          this.stopAll();
        }
      }, 1050);
      this.busyTimerIds.push(doneId);
    } catch {
      this.activeMode = 'none';
    }
  }

  /**
   * Previews one of the provided MP3 files (e.g. from Settings).
   */
  previewSound(which: keyof typeof CALL_AUDIO_FILES) {
    void this.playFile(CALL_AUDIO_FILES[which], 'preview', false);
  }

  /**
   * Inspects real browser audio output routing support (`setSinkId` & `enumerateDevices`).
   * Honestly reports limitations on iOS Safari / mobile Chrome when earpiece routing is unavailable.
   */
  async inspectAudioOutputCapabilities(): Promise<AudioOutputCapabilityReport> {
    const sinkIdSupported =
      typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return {
        sinkIdSupported: false,
        devices: [],
        hasDistinctOutputs: false,
        hasDedicatedEarpiece: false,
        limitationReason:
          'Trình duyệt này không hỗ trợ liệt kê hoặc chuyển phần cứng đầu ra âm thanh.',
      };
    }

    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const outputs = all.filter((d) => d.kind === 'audiooutput');
      const hasDistinctOutputs = outputs.length > 1;
      const hasDedicatedEarpiece = outputs.some((d) =>
        /earpiece|receiver|handset|communications|headset|headphone|bluetooth|tai nghe/i.test(
          d.label || ''
        )
      );

      let limitationReason: string | null = null;
      if (!sinkIdSupported) {
        limitationReason =
          'Trình duyệt trên thiết bị này không hỗ trợ chuyển trực tiếp đầu ra loa (setSinkId); âm thanh phát qua đầu ra hệ thống hiện tại.';
      } else if (!hasDistinctOutputs) {
        limitationReason =
          'Thiết bị chỉ hiển thị 1 đầu ra âm thanh mặc định; trình duyệt web không cho phép ép loa thoại phần cứng riêng biệt.';
      }

      return {
        sinkIdSupported,
        devices: outputs,
        hasDistinctOutputs,
        hasDedicatedEarpiece,
        limitationReason,
      };
    } catch {
      return {
        sinkIdSupported,
        devices: [],
        hasDistinctOutputs: false,
        hasDedicatedEarpiece: false,
        limitationReason:
          'Chưa đọc được danh sách thiết bị âm thanh cho tới khi quyền micro được cấp.',
      };
    }
  }

  /**
   * Switches between Speaker (`speakerOn = true`) and Earpiece/Handset (`speakerOn = false`)
   * WITHOUT EVER muting the audio track.
   */
  async applyOutputRouting(params: {
    speakerOn: boolean;
    preferredDeviceId?: string;
    extraAudioElements?: HTMLAudioElement[];
  }): Promise<OutputRoutingResult> {
    const { speakerOn, preferredDeviceId, extraAudioElements = [] } = params;
    this.speakerOn = speakerOn;
    if (preferredDeviceId) {
      this.preferredSinkId = preferredDeviceId;
    }

    const targets: HTMLAudioElement[] = [];
    if (this.activeAudio) targets.push(this.activeAudio);
    for (const el of extraAudioElements) {
      if (el && !targets.includes(el)) targets.push(el);
    }

    // Apply volume profile immediately while strictly keeping muted = false
    const callVolume = speakerOn ? 1.0 : 0.40;
    for (const el of targets) {
      el.muted = false;
      el.volume =
        el === this.activeAudio ? this.resolveTargetVolume(this.activeMode) : callVolume;
    }

    const cap = await this.inspectAudioOutputCapabilities();
    if (!cap.sinkIdSupported) {
      console.info('[CallAudio:Routing]', {
        speakerOn,
        hardwareSwitched: false,
        appliedSinkId: 'default',
        volumeProfile: speakerOn ? 'speaker (1.0)' : 'earpiece (0.40)',
      });
      return {
        speakerOn,
        hardwareSwitched: false,
        appliedSinkId: 'default',
        limitationReason: cap.limitationReason || undefined,
      };
    }

    let chosenDevice: MediaDeviceInfo | undefined;
    if (preferredDeviceId && preferredDeviceId !== 'default') {
      chosenDevice = cap.devices.find((d) => d.deviceId === preferredDeviceId);
    } else if (!speakerOn) {
      chosenDevice = cap.devices.find((d) =>
        /earpiece|receiver|handset|communications|headset|headphone|bluetooth|tai nghe/i.test(
          d.label || ''
        )
      );
    } else {
      chosenDevice =
        cap.devices.find((d) => /speaker|loud|loa ngoài|external/i.test(d.label || '')) ||
        cap.devices.find((d) => d.deviceId === 'default');
    }

    const targetSinkId = chosenDevice?.deviceId || preferredDeviceId || 'default';
    let switchedCount = 0;
    for (const el of targets) {
      if (await this.tryApplySinkId(el, targetSinkId)) {
        switchedCount += 1;
      }
    }

    const hardwareSwitched = Boolean(
      cap.sinkIdSupported &&
        ((preferredDeviceId && preferredDeviceId !== 'default' && switchedCount > 0) ||
          (chosenDevice && chosenDevice.deviceId !== 'default' && switchedCount > 0))
    );

    if (hardwareSwitched) {
      this.preferredSinkId = targetSinkId;
    }

    console.info('[CallAudio:Routing]', {
      speakerOn,
      hardwareSwitched,
      appliedSinkId: targetSinkId,
      volumeProfile: speakerOn ? 'speaker (1.0)' : 'earpiece (0.40)',
    });

    return {
      speakerOn,
      hardwareSwitched,
      appliedSinkId: targetSinkId,
      appliedLabel: chosenDevice?.label || undefined,
      limitationReason: hardwareSwitched ? undefined : cap.limitationReason || undefined,
    };
  }

  /**
   * Called from a user gesture ("Nhấn để bật âm thanh") if browser autoplay blocked the ringtone.
   */
  async unlockPlayback(): Promise<boolean> {
    this.gestureUnlocked = true;
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
    if (!this.activeAudio) return false;
    try {
      await this.activeAudio.play();
      this.blockedListener?.(false);
      return true;
    } catch {
      return false;
    }
  }
}

export const callAudioManager = new CallAudioManager();
