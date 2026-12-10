import {
  CameraHardwareStatus,
  CameraPolicy,
  SecurityQuality,
} from './types';

export function getResolutionForQuality(q: SecurityQuality): {
  width: number;
  height: number;
  fps: number;
} {
  switch (q) {
    case '240p':
      return { width: 426, height: 240, fps: 15 };
    case '360p':
      return { width: 640, height: 360, fps: 20 };
    case '480p':
      return { width: 854, height: 480, fps: 24 };
    case '1080p':
      return { width: 1920, height: 1080, fps: 30 };
    case '720p':
    default:
      return { width: 1280, height: 720, fps: 25 };
  }
}

export function pickSupportedVideoMimeType(): string {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=h264,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const m of candidates) {
    try {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) {
        return m;
      }
    } catch {}
  }
  return 'video/webm';
}

export function isScheduleWindowActive(p: CameraPolicy): boolean {
  if (p.armStatus === 'armed') return true;
  if (p.armStatus === 'disarmed') return false;
  const now = new Date();
  const days =
    Array.isArray(p.scheduleDays) && p.scheduleDays.length > 0
      ? p.scheduleDays
      : [0, 1, 2, 3, 4, 5, 6];
  if (!days.includes(now.getDay())) return false;
  const mins = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = p.scheduleArmTime.split(':').map(Number);
  const [eh, em] = p.scheduleDisarmTime.split(':').map(Number);
  const s = (sh || 0) * 60 + (sm || 0);
  const e = (eh || 0) * 60 + (em || 0);
  if (s === e) return true;
  if (s < e) return mins >= s && mins < e;
  return mins >= s || mins < e;
}

export interface MediaPipelineCallbacks {
  onStatusChange: (status: CameraHardwareStatus, notice: string | null) => void;
  onStreamUpdated?: (stream: MediaStream) => void;
  onRecordingStateChange?: (recording: boolean) => void;
  onMotionDetected: () => void;
  onMotionLevel?: (scorePct: number) => void;
  onClipFinalized: (payload: {
    blob: Blob;
    mimeType: string;
    durationSec: number;
    thumbnailDataUrl?: string;
    trigger: 'motion' | 'manual' | 'continuous' | 'schedule_boundary' | 'theft';
    locked: boolean;
    note: string;
  }) => void;
  onDimensionUpdate: (width: number, height: number, fps: number) => void;
}

/**
 * Conflict-Proof Camera Pipeline:
 * - Persistent compositor canvas & WebAudio mixer keep WebRTC + MediaRecorder alive
 *   across lens switches, quality steps, mic toggles, and OS camera contention recovery.
 * - Automatic constraint relaxation fallback (video-only / ideal facing) on desktop/mobile errors.
 */
export class CameraMediaPipeline {
  private policy: CameraPolicy;
  private callbacks: MediaPipelineCallbacks;

  private rawStream: MediaStream | null = null;
  private compositedStream: MediaStream | null = null;
  private hiddenVideo: HTMLVideoElement | null = null;
  private compositorCanvas: HTMLCanvasElement;
  private motionCanvas: HTMLCanvasElement;
  private frameStackCanvas: HTMLCanvasElement;
  private compositorCtx: CanvasRenderingContext2D | null = null;
  private motionCtx: CanvasRenderingContext2D | null = null;
  private frameStackCtx: CanvasRenderingContext2D | null = null;
  private previousFrameData: Uint8ClampedArray | null = null;

  // Persistent Audio Mixer so mic toggles work with zero SDP renegotiation
  private audioCtx: AudioContext | null = null;
  private audioDest: MediaStreamAudioDestinationNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private silentOsc: OscillatorNode | null = null;
  private acquiring = false;
  private contentionAttempts = 0;

  private loopTimer: number | null = null;
  private standbyTimer: number | null = null;
  private contentionTimer: number | null = null;
  private desiredActive = false;
  private currentStatus: CameraHardwareStatus = 'stopped';
  private exposureCooldownUntil = 0;
  private lastMotionEmitAt = 0;
  private isLowLightScene = false;
  private lastLumaCheckAt = 0;
  private compositorTickCount = 0;

  private powerContext = {
    monitorsConnected: 0,
    uiPreviewVisible: true,
  };

  // Recording state
  private ringInitChunk: Blob | null = null;
  private ringChunks: Array<{ blob: Blob; ts: number }> = [];
  private activeRecorder: MediaRecorder | null = null;
  private activeChunks: Blob[] = [];
  private activeTrigger:
    | 'motion'
    | 'manual'
    | 'continuous'
    | 'schedule_boundary'
    | 'theft'
    | null = null;
  private activeLocked = false;
  private activeStartedAt = 0;
  private firstFrameThumbnail: string | undefined = undefined;
  private mimeType: string = pickSupportedVideoMimeType();
  private preRingRecorder: MediaRecorder | null = null;

  constructor(initialPolicy: CameraPolicy, callbacks: MediaPipelineCallbacks) {
    this.policy = initialPolicy;
    this.callbacks = callbacks;

    this.compositorCanvas = document.createElement('canvas');
    this.compositorCanvas.width = 1280;
    this.compositorCanvas.height = 720;
    this.compositorCtx = this.compositorCanvas.getContext('2d', { alpha: false });

    this.motionCanvas = document.createElement('canvas');
    this.motionCanvas.width = 96;
    this.motionCanvas.height = 54;
    this.motionCtx = this.motionCanvas.getContext('2d', { willReadFrequently: true });

    this.frameStackCanvas = document.createElement('canvas');
    this.frameStackCanvas.width = 1280;
    this.frameStackCanvas.height = 720;
    this.frameStackCtx = this.frameStackCanvas.getContext('2d');

    window.addEventListener('focus', this.handleOSResume);
    document.addEventListener('visibilitychange', this.handleVisibilityResume);
    navigator.mediaDevices?.addEventListener?.('devicechange', this.handleOSResume);
  }

  private handleVisibilityResume = () => {
    if (document.visibilityState === 'visible') {
      this.handleOSResume();
      if (this.hiddenVideo && this.rawStream && this.hiddenVideo.paused) {
        void this.hiddenVideo.play().catch(() => {});
      }
      if (this.desiredActive && this.currentStatus === 'streaming') {
        this.rescheduleCompositorLoop();
      }
    }
  };

  private handleOSResume = () => {
    if (
      this.desiredActive &&
      (this.currentStatus === 'paused_contention' || this.currentStatus === 'recovering')
    ) {
      void this.acquireHardwareStream();
    }
  };

  public setPowerContext(next: {
    monitorsConnected?: number;
    uiPreviewVisible?: boolean;
  }): void {
    const prevFull = this.isHighPerformanceNeeded();
    if (typeof next.monitorsConnected === 'number') {
      this.powerContext.monitorsConnected = next.monitorsConnected;
    }
    if (typeof next.uiPreviewVisible === 'boolean') {
      this.powerContext.uiPreviewVisible = next.uiPreviewVisible;
    }
    const nextFull = this.isHighPerformanceNeeded();
    if (this.desiredActive && this.currentStatus === 'streaming' && prevFull !== nextFull) {
      this.rescheduleCompositorLoop();
    }
  }

  private isHighPerformanceNeeded(): boolean {
    return (
      this.powerContext.monitorsConnected > 0 ||
      this.powerContext.uiPreviewVisible ||
      this.isRecordingActive()
    );
  }

  private getTargetTickIntervalMs(): { intervalMs: number; motionEveryTicks: number; lumaIntervalMs: number } {
    const res = getResolutionForQuality(this.policy.quality);
    if (this.isHighPerformanceNeeded()) {
      return {
        intervalMs: Math.max(33, Math.round(1000 / Math.min(30, res.fps))),
        motionEveryTicks: 3,
        lumaIntervalMs: 2000,
      };
    }
    const armed = isScheduleWindowActive(this.policy);
    const needMotion =
      armed && (this.policy.eventMotionEnabled || this.policy.notifyMonitorOnMotion);
    if (needMotion) {
      // Armed stealth background mode: ~5.5 motion/sec check at ~80% lower GPU/CPU draw load
      return {
        intervalMs: 180,
        motionEveryTicks: 1,
        lumaIntervalMs: 3000,
      };
    }
    // Disarmed / schedule standby background mode: ultra-low-power 1 FPS heartbeat
    return {
      intervalMs: 1000,
      motionEveryTicks: 1,
      lumaIntervalMs: 5000,
    };
  }

  public syncPreRingState(): void {
    if (!this.desiredActive || this.currentStatus !== 'streaming') {
      this.stopPreRing();
      return;
    }
    const armed = isScheduleWindowActive(this.policy);
    const shouldRun =
      armed &&
      this.policy.recordingStrategy === 'event' &&
      this.policy.preMotionSec > 0 &&
      !this.isRecordingActive();

    if (shouldRun && !this.preRingRecorder) {
      this.startPreRing();
    } else if (!shouldRun && this.preRingRecorder) {
      this.stopPreRing();
    }
  }

  public updatePolicy(next: CameraPolicy): void {
    const lensChanged = next.lens !== this.policy.lens;
    const qualityChanged = next.quality !== this.policy.quality;
    const micChanged = next.micEnabled !== this.policy.micEnabled;
    const orientationChanged = next.orientation !== this.policy.orientation;
    const lowLightChanged = next.nightBoost !== this.policy.nightBoost;
    const preMotionChanged = next.preMotionSec !== this.policy.preMotionSec;

    this.policy = next;
    if (next.nightBoost === 'off') {
      this.isLowLightScene = false;
    }

    if (lowLightChanged || orientationChanged) {
      this.triggerExposureCooldown(1000);
    }

    if (orientationChanged && this.hiddenVideo) {
      const vw = this.hiddenVideo.videoWidth || getResolutionForQuality(next.quality).width;
      const vh = this.hiddenVideo.videoHeight || getResolutionForQuality(next.quality).height;
      const sideways = next.orientation === 90 || next.orientation === 270;
      this.compositorCanvas.width = sideways ? vh : vw;
      this.compositorCanvas.height = sideways ? vw : vh;
      this.frameStackCanvas.width = this.compositorCanvas.width;
      this.frameStackCanvas.height = this.compositorCanvas.height;
      this.callbacks.onDimensionUpdate(
        this.compositorCanvas.width,
        this.compositorCanvas.height,
        getResolutionForQuality(next.quality).fps
      );
    }

    if (this.desiredActive && (lensChanged || qualityChanged || micChanged)) {
      if (micChanged && !lensChanged && !qualityChanged && this.rawStream) {
        if (!next.micEnabled) {
          this.syncAudioMixer(null);
          this.rawStream.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
          return;
        }
        const existingAudio = this.rawStream.getAudioTracks().find((t) => t.readyState === 'live');
        if (existingAudio) {
          existingAudio.enabled = true;
          this.syncAudioMixer(this.rawStream);
          return;
        }
      }
      void this.acquireHardwareStream();
    } else if (this.desiredActive) {
      if (preMotionChanged && !this.isRecordingActive()) {
        this.stopPreRing();
      }
      this.syncPreRingState();
      this.rescheduleCompositorLoop();
    }
  }

  public triggerExposureCooldown(ms = 1200): void {
    this.exposureCooldownUntil = Math.max(this.exposureCooldownUntil, Date.now() + ms);
    this.previousFrameData = null;
  }

  public getCompositedStream(): MediaStream | null {
    return this.compositedStream;
  }

  public getRawStream(): MediaStream | null {
    return this.rawStream;
  }

  public getCompositorCanvas(): HTMLCanvasElement {
    return this.compositorCanvas;
  }

  public captureSnapshotDataUrl(): string | undefined {
    try {
      return this.compositorCanvas.toDataURL('image/jpeg', 0.88);
    } catch {
      return undefined;
    }
  }

  public async forceRecover(): Promise<void> {
    if (!this.desiredActive) return;
    this.contentionAttempts = 0;
    await this.acquireHardwareStream();
  }

  public async start(): Promise<void> {
    this.desiredActive = true;
    this.ensurePersistentCompositedStream();
    await this.acquireHardwareStream();
  }

  public async stop(): Promise<void> {
    this.desiredActive = false;

    window.removeEventListener('focus', this.handleOSResume);
    document.removeEventListener('visibilitychange', this.handleVisibilityResume);
    navigator.mediaDevices?.removeEventListener?.('devicechange', this.handleOSResume);

    await this.finalizeActiveRecording('schedule_boundary', 'Stopped camera');
    this.stopPreRing();
    this.stopCompositorLoop();
    this.stopStandbyLoop();

    if (this.contentionTimer !== null) {
      clearTimeout(this.contentionTimer);
      this.contentionTimer = null;
    }
    this.syncAudioMixer(null);
    if (this.silentOsc) {
      try {
        this.silentOsc.stop();
        this.silentOsc.disconnect();
      } catch {}
      this.silentOsc = null;
    }
    if (this.audioCtx) {
      try {
        await this.audioCtx.close();
      } catch {}
      this.audioCtx = null;
      this.audioDest = null;
    }
    if (this.rawStream) {
      this.rawStream.getTracks().forEach((t) => t.stop());
      this.rawStream = null;
    }
    if (this.compositedStream) {
      this.compositedStream.getTracks().forEach((t) => t.stop());
      this.compositedStream = null;
    }
    if (this.hiddenVideo) {
      this.hiddenVideo.srcObject = null;
      this.hiddenVideo = null;
    }
    this.setStatus('stopped', null);
  }

  private setStatus(status: CameraHardwareStatus, notice: string | null) {
    this.currentStatus = status;
    this.callbacks.onStatusChange(status, notice);
  }

  private ensurePersistentCompositedStream(): MediaStream {
    if (this.compositedStream) return this.compositedStream;

    const res = getResolutionForQuality(this.policy.quality);
    const stream = this.compositorCanvas.captureStream(res.fps);

    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        this.audioCtx = new Ctx();
        this.audioDest = this.audioCtx.createMediaStreamDestination();
        const osc = this.audioCtx.createOscillator();
        const carrierGain = this.audioCtx.createGain();
        osc.frequency.value = 60;
        carrierGain.gain.value = 0.00001;
        osc.connect(carrierGain);
        carrierGain.connect(this.audioDest);
        osc.start();
        this.silentOsc = osc;

        this.audioDest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      }
    } catch {}

    this.compositedStream = stream;
    return stream;
  }

  private syncAudioMixer(streamWithMic: MediaStream | null): void {
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {}
      this.micSource = null;
    }
    if (!streamWithMic || !this.audioCtx || !this.audioDest || !this.policy.micEnabled) {
      return;
    }
    const audioTracks = streamWithMic.getAudioTracks().filter((t) => t.readyState === 'live');
    if (audioTracks.length === 0) return;
    try {
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      const micOnly = new MediaStream(audioTracks);
      this.micSource = this.audioCtx.createMediaStreamSource(micOnly);
      this.micSource.connect(this.audioDest);
    } catch {}
  }

  private async requestWithFallback(
    res: { width: number; height: number; fps: number },
    wantAudio: boolean
  ): Promise<MediaStream> {
    const attempts: MediaStreamConstraints[] = [
      {
        video: {
          facingMode: { ideal: this.policy.lens },
          width: { ideal: res.width },
          height: { ideal: res.height },
          frameRate: { ideal: res.fps, max: 30 },
        },
        audio: wantAudio
          ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          : false,
      },
      {
        video: { facingMode: { ideal: this.policy.lens } },
        audio: wantAudio,
      },
      {
        video: true,
        audio: false,
      },
    ];

    let lastErr: unknown = null;
    for (const c of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia(c);
      } catch (err) {
        lastErr = err;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' && !c.audio) {
          throw err;
        }
      }
    }
    throw lastErr;
  }

  private async acquireHardwareStream(): Promise<void> {
    if (!this.desiredActive || this.acquiring) return;
    this.acquiring = true;

    if (this.contentionTimer !== null) {
      clearTimeout(this.contentionTimer);
      this.contentionTimer = null;
    }

    const res = getResolutionForQuality(this.policy.quality);
    this.setStatus(this.contentionAttempts > 0 ? 'recovering' : 'starting', null);

    try {
      const prevRaw = this.rawStream;
      if (prevRaw) {
        this.syncAudioMixer(null);
        prevRaw.getTracks().forEach((t) => t.stop());
        this.rawStream = null;
      }

      const newStream = await this.requestWithFallback(res, this.policy.micEnabled);
      if (!this.desiredActive) {
        newStream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.contentionAttempts = 0;
      this.stopStandbyLoop();
      this.rawStream = newStream;

      const vTrack = newStream.getVideoTracks()[0];
      if (vTrack) {
        vTrack.onended = () => {
          if (this.desiredActive) {
            void this.handleCameraContention(
              'Camera hardware interrupted by OS or another app.',
              false
            );
          }
        };
      }

      if (!this.hiddenVideo) {
        this.hiddenVideo = document.createElement('video');
        this.hiddenVideo.muted = true;
        this.hiddenVideo.playsInline = true;
        this.hiddenVideo.autoplay = true;
      }
      this.hiddenVideo.srcObject = newStream;
      await this.hiddenVideo.play().catch(() => {});

      const actualSettings = vTrack?.getSettings?.();
      const vw = actualSettings?.width || res.width;
      const vh = actualSettings?.height || res.height;
      const sideways = this.policy.orientation === 90 || this.policy.orientation === 270;
      this.compositorCanvas.width = sideways ? vh : vw;
      this.compositorCanvas.height = sideways ? vw : vh;
      this.frameStackCanvas.width = this.compositorCanvas.width;
      this.frameStackCanvas.height = this.compositorCanvas.height;

      this.callbacks.onDimensionUpdate(
        this.compositorCanvas.width,
        this.compositorCanvas.height,
        res.fps
      );

      const outStream = this.ensurePersistentCompositedStream();
      this.syncAudioMixer(newStream);

      this.setStatus('streaming', null);
      this.startCompositorLoop();
      this.syncPreRingState();
      this.callbacks.onStreamUpdated?.(outStream);
    } catch (err) {
      const errName = err instanceof Error ? err.name : '';
      const isFatalPermission = errName === 'NotAllowedError' || errName === 'NotFoundError';
      const isContention =
        errName === 'NotReadableError' ||
        errName === 'AbortError' ||
        errName === 'TrackStartError';

      await this.handleCameraContention(
        isContention
          ? 'Camera busy (used by another app). Auto-recovering when freed...'
          : errName === 'NotAllowedError'
            ? 'Camera permission blocked — grant Camera access and tap Retry.'
            : errName === 'NotFoundError'
              ? 'No camera hardware detected — attach a camera and tap Retry.'
              : `Camera hardware waiting: ${err instanceof Error ? err.message : 'Device unavailable'}`,
        isFatalPermission
      );
    } finally {
      this.acquiring = false;
    }
  }

  private drawStandbyFrame(reason: string): void {
    const ctx = this.compositorCtx || this.compositorCanvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    const w = this.compositorCanvas.width;
    const h = this.compositorCanvas.height;
    ctx.fillStyle = '#070a0e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f59e0b';
    ctx.font = '700 22px "Manrope", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CAMERA STANDBY / RECOVERY', w / 2, h / 2 - 14);
    ctx.font = '500 15px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#a1a1aa';
    ctx.fillText(reason.slice(0, 68), w / 2, h / 2 + 18);
    ctx.fillStyle = '#52525b';
    ctx.fillText(new Date().toLocaleTimeString(), w / 2, h / 2 + 44);
  }

  private stopStandbyLoop(): void {
    if (this.standbyTimer !== null) {
      clearInterval(this.standbyTimer);
      this.standbyTimer = null;
    }
  }

  private async handleCameraContention(reason: string, stopAutoRetry: boolean): Promise<void> {
    if (!this.desiredActive) return;
    this.stopCompositorLoop();
    await this.finalizeActiveRecording('schedule_boundary', 'Saved safely before camera interrupt');
    this.stopPreRing();
    this.setStatus('paused_contention', reason);

    this.drawStandbyFrame(reason);
    this.stopStandbyLoop();
    if (stopAutoRetry) {
      // Do not drain battery retrying blocked permissions or missing hardware until focus/Retry
      return;
    }

    this.standbyTimer = window.setInterval(() => {
      if (
        this.desiredActive &&
        this.currentStatus === 'paused_contention' &&
        (this.powerContext.uiPreviewVisible || this.powerContext.monitorsConnected > 0)
      ) {
        this.drawStandbyFrame(reason);
      }
    }, 4000);

    this.contentionAttempts += 1;
    const retryMs = Math.min(12000, 2500 + this.contentionAttempts * 1500);
    if (this.contentionTimer === null) {
      this.contentionTimer = window.setTimeout(() => {
        this.contentionTimer = null;
        void this.acquireHardwareStream();
      }, retryMs);
    }
  }

  private renderOneCompositorFrame(lumaIntervalMs: number, motionEveryTicks: number): void {
    if (!this.hiddenVideo) return;
    if (this.hiddenVideo.paused && this.rawStream) {
      void this.hiddenVideo.play().catch(() => {});
    }
    if (this.hiddenVideo.readyState < 2) return;
    const ctx = this.compositorCtx;
    if (!ctx) return;

    const cw = this.compositorCanvas.width;
    const ch = this.compositorCanvas.height;
    const useNightBoost = this.policy.nightBoost === 'auto' && this.isLowLightScene;

    ctx.save();
    ctx.translate(cw / 2, ch / 2);
    ctx.rotate((this.policy.orientation * Math.PI) / 180);
    ctx.scale(this.policy.mirrorX ? -1 : 1, this.policy.flipY ? -1 : 1);

    const drawW = this.policy.orientation === 90 || this.policy.orientation === 270 ? ch : cw;
    const drawH = this.policy.orientation === 90 || this.policy.orientation === 270 ? cw : ch;

    ctx.filter = useNightBoost ? 'brightness(1.34) contrast(1.14)' : 'none';
    ctx.drawImage(this.hiddenVideo, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.filter = 'none';
    ctx.restore();

    if (useNightBoost && this.frameStackCtx) {
      this.frameStackCtx.globalAlpha = 0.45;
      this.frameStackCtx.drawImage(this.compositorCanvas, 0, 0, cw, ch);
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.drawImage(this.frameStackCanvas, 0, 0, cw, ch);
      ctx.restore();
    }

    for (const mask of this.policy.privacyMasks) {
      if (!mask.enabled) continue;
      ctx.fillStyle = '#05070b';
      ctx.fillRect(mask.x * cw, mask.y * ch, mask.w * cw, mask.h * ch);
    }

    this.compositorTickCount += 1;
    const now = Date.now();
    const armed = isScheduleWindowActive(this.policy);
    const shouldCheckMotion =
      this.currentStatus === 'streaming' &&
      armed &&
      (this.policy.eventMotionEnabled || this.policy.notifyMonitorOnMotion) &&
      now > this.exposureCooldownUntil &&
      this.compositorTickCount % motionEveryTicks === 0;

    if (shouldCheckMotion) {
      this.runMotionCheck(now);
    } else if (!armed) {
      this.previousFrameData = null;
      this.callbacks.onMotionLevel?.(0);
      if (this.policy.nightBoost === 'auto' && now - this.lastLumaCheckAt >= lumaIntervalMs) {
        this.sampleSceneLuminance(now);
      }
    } else if (this.policy.nightBoost === 'auto' && now - this.lastLumaCheckAt >= lumaIntervalMs) {
      this.sampleSceneLuminance(now);
    }
  }

  private sampleSceneLuminance(now: number, preloadedFrame?: Uint8ClampedArray): void {
    this.lastLumaCheckAt = now;
    let frame = preloadedFrame;
    if (!frame) {
      const mCtx = this.motionCtx;
      if (!mCtx) return;
      const mw = this.motionCanvas.width;
      const mh = this.motionCanvas.height;
      mCtx.drawImage(this.compositorCanvas, 0, 0, mw, mh);
      frame = mCtx.getImageData(0, 0, mw, mh).data;
    }
    let sum = 0;
    let samples = 0;
    for (let i = 0; i < frame.length; i += 16) {
      sum += (frame[i] + frame[i + 1] + frame[i + 2]) / 3;
      samples += 1;
    }
    const avg = samples > 0 ? sum / samples : 128;
    // Hysteresis prevents night-boost flicker near threshold
    if (!this.isLowLightScene && avg < 72) {
      this.isLowLightScene = true;
    } else if (this.isLowLightScene && avg > 92) {
      this.isLowLightScene = false;
    }
  }

  private startCompositorLoop(): void {
    this.stopCompositorLoop();
    const scheduleNext = () => {
      if (!this.desiredActive || this.currentStatus !== 'streaming') return;
      const { intervalMs, motionEveryTicks, lumaIntervalMs } = this.getTargetTickIntervalMs();
      this.renderOneCompositorFrame(lumaIntervalMs, motionEveryTicks);
      this.loopTimer = window.setTimeout(scheduleNext, intervalMs);
    };
    scheduleNext();
  }

  private rescheduleCompositorLoop(): void {
    if (!this.desiredActive || this.currentStatus !== 'streaming') return;
    this.startCompositorLoop();
  }

  private stopCompositorLoop(): void {
    if (this.loopTimer !== null) {
      clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
  }

  private runMotionCheck(now = Date.now()): void {
    if (this.currentStatus !== 'streaming' || !this.hiddenVideo || this.hiddenVideo.readyState < 2) {
      this.previousFrameData = null;
      return;
    }

    const mCtx = this.motionCtx;
    if (!mCtx) return;
    const mw = this.motionCanvas.width;
    const mh = this.motionCanvas.height;
    mCtx.drawImage(this.compositorCanvas, 0, 0, mw, mh);
    const frame = mCtx.getImageData(0, 0, mw, mh).data;

    if (this.policy.nightBoost === 'auto' && now - this.lastLumaCheckAt >= 2500) {
      this.sampleSceneLuminance(now, frame);
    }

    if (!this.previousFrameData) {
      this.previousFrameData = new Uint8ClampedArray(frame);
      return;
    }

    const activeZones = this.policy.motionZones.filter((z) => z.enabled);
    const nightGrainPad = this.policy.nightBoost === 'auto' && this.isLowLightScene ? 6 : 0;
    const sensitivityDiff =
      (this.policy.motionSensitivity === 'high'
        ? 18
        : this.policy.motionSensitivity === 'low'
          ? 36
          : 25) + nightGrainPad;
    const triggerPct =
      this.policy.motionSensitivity === 'high'
        ? 0.015
        : this.policy.motionSensitivity === 'low'
          ? 0.055
          : 0.03;

    let checkedPixels = 0;
    let changedPixels = 0;

    for (let y = 0; y < mh; y += 2) {
      const ny = y / mh;
      for (let x = 0; x < mw; x += 2) {
        const nx = x / mw;
        if (activeZones.length > 0) {
          const inZone = activeZones.some(
            (z) => nx >= z.x && nx <= z.x + z.w && ny >= z.y && ny <= z.y + z.h
          );
          if (!inZone) continue;
        }
        checkedPixels += 1;
        const idx = (y * mw + x) * 4;
        const lumA = (frame[idx] + frame[idx + 1] + frame[idx + 2]) / 3;
        const lumB =
          (this.previousFrameData[idx] +
            this.previousFrameData[idx + 1] +
            this.previousFrameData[idx + 2]) /
          3;
        if (Math.abs(lumA - lumB) > sensitivityDiff) {
          changedPixels += 1;
        }
      }
    }

    this.previousFrameData.set(frame);
    const ratio = checkedPixels > 0 ? changedPixels / checkedPixels : 0;
    const energyPct = Math.min(100, Math.round((ratio / triggerPct) * 50));
    this.callbacks.onMotionLevel?.(energyPct);

    if (checkedPixels > 0 && ratio >= triggerPct && now - this.lastMotionEmitAt >= 800) {
      this.lastMotionEmitAt = now;
      this.callbacks.onMotionDetected();
    }
  }

  private startPreRing(): void {
    this.stopPreRing();
    if (!this.compositedStream || this.policy.preMotionSec === 0) return;
    if (!isScheduleWindowActive(this.policy) || this.policy.recordingStrategy !== 'event') return;
    try {
      const rec = new MediaRecorder(this.compositedStream, { mimeType: this.mimeType });
      rec.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0) return;
        const now = Date.now();
        if (!this.ringInitChunk) {
          // Preserve container EBML/header chunk forever so pruned clusters remain playable!
          this.ringInitChunk = ev.data;
          return;
        }
        this.ringChunks.push({ blob: ev.data, ts: now });
        const maxAge = this.policy.preMotionSec * 1000;
        if (this.ringChunks.length > 0 && now - this.ringChunks[0].ts > maxAge) {
          this.ringChunks = this.ringChunks.filter((c) => now - c.ts <= maxAge);
        }
      };
      rec.onerror = () => {
        this.stopPreRing();
      };
      rec.start(1000);
      this.preRingRecorder = rec;
    } catch {}
  }

  private stopPreRing(): void {
    if (this.preRingRecorder) {
      try {
        if (this.preRingRecorder.state !== 'inactive') this.preRingRecorder.stop();
      } catch {}
      this.preRingRecorder = null;
    }
    this.ringInitChunk = null;
    this.ringChunks = [];
  }

  public isRecordingActive(): boolean {
    return this.activeRecorder !== null && this.activeRecorder.state !== 'inactive';
  }

  public getActiveRecordingTrigger() {
    return this.activeTrigger;
  }

  public startRecording(
    trigger: 'motion' | 'manual' | 'continuous' | 'theft',
    locked = false
  ): boolean {
    if (!this.compositedStream) return false;
    if (this.activeRecorder && this.activeRecorder.state !== 'inactive') {
      if (trigger === 'manual' || trigger === 'theft') {
        this.activeTrigger = trigger;
        this.activeLocked = this.activeLocked || locked;
      }
      return true;
    }

    try {
      this.firstFrameThumbnail = this.captureSnapshotDataUrl();
      this.activeTrigger = trigger;
      this.activeLocked = locked;
      this.activeStartedAt = Date.now();

      // Snapshot pre-motion buffer with intact EBML header, then stop redundant pre-ring encoder during clip!
      const preChunks: Blob[] = [];
      if (trigger === 'motion' && this.ringInitChunk) {
        preChunks.push(this.ringInitChunk);
        for (const c of this.ringChunks) preChunks.push(c.blob);
      }
      this.activeChunks = preChunks;
      this.stopPreRing();

      const rec = new MediaRecorder(this.compositedStream, { mimeType: this.mimeType });
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.activeChunks.push(ev.data);
        }
      };
      rec.onerror = () => {
        void this.finalizeActiveRecording('schedule_boundary', 'Recovered clip on encoder error');
      };
      rec.start(1000);
      this.activeRecorder = rec;
      this.rescheduleCompositorLoop();
      this.callbacks.onRecordingStateChange?.(true);
      return true;
    } catch {
      this.activeTrigger = null;
      this.activeLocked = false;
      this.syncPreRingState();
      this.rescheduleCompositorLoop();
      this.callbacks.onRecordingStateChange?.(false);
      return false;
    }
  }

  public async finalizeActiveRecording(
    overrideTrigger?: 'schedule_boundary',
    note?: string
  ): Promise<void> {
    const rec = this.activeRecorder;
    if (!rec) return;
    this.activeRecorder = null;

    const trigger = overrideTrigger || this.activeTrigger || 'manual';
    const locked = this.activeLocked;
    const durationSec = Math.max(1, Math.round((Date.now() - this.activeStartedAt) / 1000));
    const thumb = this.firstFrameThumbnail || this.captureSnapshotDataUrl();

    await new Promise<void>((resolve) => {
      if (rec.state === 'inactive') {
        resolve();
        return;
      }
      const origStop = rec.onstop;
      const safetyTimer = window.setTimeout(resolve, 1500);
      rec.onstop = (ev) => {
        clearTimeout(safetyTimer);
        if (origStop) origStop.call(rec, ev);
        resolve();
      };
      try {
        rec.stop();
      } catch {
        clearTimeout(safetyTimer);
        resolve();
      }
    });

    if (this.activeChunks.length > 0) {
      const blob = new Blob(this.activeChunks, { type: this.mimeType });
      this.callbacks.onClipFinalized({
        blob,
        mimeType: this.mimeType,
        durationSec,
        thumbnailDataUrl: thumb,
        trigger,
        locked,
        note:
          note ||
          (trigger === 'theft'
            ? 'Locked Anti-Theft evidence'
            : trigger === 'motion'
              ? `Event motion (${this.policy.preMotionSec}s pre-buffer)`
              : trigger === 'continuous'
                ? 'Rolling segment'
                : 'Manual recording'),
      });
    }

    this.activeChunks = [];
    this.activeTrigger = null;
    this.activeLocked = false;
    this.callbacks.onRecordingStateChange?.(false);
    this.syncPreRingState();
    this.rescheduleCompositorLoop();
  }
}
