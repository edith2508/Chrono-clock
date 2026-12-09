import {
  CameraHardwareStatus,
  CameraPolicy,
  SecurityQuality,
} from './types';

export function getResolutionForQuality(q: SecurityQuality): { width: number; height: number; fps: number } {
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

export interface MediaPipelineCallbacks {
  onStatusChange: (status: CameraHardwareStatus, notice: string | null) => void;
  onMotionDetected: () => void;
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
 * Unified Media Compositor, Contention Guard, Motion Engine, and Conflict-Proof Recorder.
 */
export class CameraMediaPipeline {
  private policy: CameraPolicy;
  private callbacks: MediaPipelineCallbacks;

  private rawStream: MediaStream | null = null;
  private compositedStream: MediaStream | null = null;
  private hiddenVideo: HTMLVideoElement | null = null;
  private compositorCanvas: HTMLCanvasElement;
  private motionCanvas: HTMLCanvasElement;
  private previousFrameData: Uint8ClampedArray | null = null;
  private frameStackCanvas: HTMLCanvasElement;

  private loopTimer: number | null = null;
  private contentionTimer: number | null = null;
  private desiredActive = false;
  private currentStatus: CameraHardwareStatus = 'stopped';
  private exposureCooldownUntil = 0;

  // Recording state
  private ringChunks: Array<{ blob: Blob; ts: number }> = [];
  private activeRecorder: MediaRecorder | null = null;
  private activeChunks: Blob[] = [];
  private activeTrigger: 'motion' | 'manual' | 'continuous' | 'schedule_boundary' | 'theft' | null = null;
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

    this.motionCanvas = document.createElement('canvas');
    this.motionCanvas.width = 96;
    this.motionCanvas.height = 54;

    this.frameStackCanvas = document.createElement('canvas');
    this.frameStackCanvas.width = 1280;
    this.frameStackCanvas.height = 720;

    window.addEventListener('focus', this.handleOSResume);
    document.addEventListener('visibilitychange', this.handleVisibilityResume);
    navigator.mediaDevices?.addEventListener?.('devicechange', this.handleOSResume);
  }

  private handleVisibilityResume = () => {
    if (document.visibilityState === 'visible') {
      this.handleOSResume();
    }
  };

  private handleOSResume = () => {
    if (this.desiredActive && this.currentStatus === 'paused_contention') {
      void this.acquireHardwareStream();
    }
  };

  public updatePolicy(next: CameraPolicy): void {
    const lensChanged = next.lens !== this.policy.lens;
    const qualityChanged = next.quality !== this.policy.quality;
    const micChanged = next.micEnabled !== this.policy.micEnabled;
    const lowLightChanged = next.nightBoost !== this.policy.nightBoost;

    this.policy = next;

    if (lowLightChanged) {
      this.triggerExposureCooldown(1200);
    }
    if (this.desiredActive && (lensChanged || qualityChanged || micChanged)) {
      void this.acquireHardwareStream();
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
      return this.compositorCanvas.toDataURL('image/jpeg', 0.86);
    } catch {
      return undefined;
    }
  }

  public async start(): Promise<void> {
    this.desiredActive = true;
    await this.acquireHardwareStream();
  }

  public async stop(): Promise<void> {
    this.desiredActive = false;
    await this.finalizeActiveRecording('schedule_boundary', 'Stopped camera');
    this.stopPreRing();
    this.stopCompositorLoop();
    if (this.contentionTimer !== null) {
      clearTimeout(this.contentionTimer);
      this.contentionTimer = null;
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

  private async acquireHardwareStream(): Promise<void> {
    if (!this.desiredActive) return;
    if (this.contentionTimer !== null) {
      clearTimeout(this.contentionTimer);
      this.contentionTimer = null;
    }

    const res = getResolutionForQuality(this.policy.quality);
    this.setStatus('starting', null);

    try {
      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: this.policy.lens },
          width: { ideal: res.width },
          height: { ideal: res.height },
          frameRate: { ideal: res.fps, max: 30 },
        },
        audio: this.policy.micEnabled,
      };

      const prevRaw = this.rawStream;
      const newStream = await navigator.mediaDevices.getUserMedia(constraints);
      if (!this.desiredActive) {
        newStream.getTracks().forEach((t) => t.stop());
        return;
      }

      if (prevRaw) {
        prevRaw.getTracks().forEach((t) => t.stop());
      }
      this.rawStream = newStream;

      const vTrack = newStream.getVideoTracks()[0];
      if (vTrack) {
        vTrack.onended = () => {
          if (this.desiredActive) {
            void this.handleCameraContention('Camera hardware claimed by another app or OS interrupt.');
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

      const canvasStream = this.compositorCanvas.captureStream(res.fps);
      newStream.getAudioTracks().forEach((a) => canvasStream.addTrack(a));
      this.compositedStream = canvasStream;

      this.startCompositorLoop(res.fps);
      this.startPreRing();
      this.setStatus('streaming', null);
    } catch (err) {
      const errName = err instanceof Error ? err.name : '';
      const isContention =
        errName === 'NotReadableError' ||
        errName === 'AbortError' ||
        errName === 'TrackStartError';

      await this.handleCameraContention(
        isContention
          ? 'Camera busy (used by another app). Waiting safely to resume...'
          : `Camera access waiting: ${err instanceof Error ? err.message : 'Device unavailable'}`
      );
    }
  }

  private async handleCameraContention(reason: string): Promise<void> {
    if (!this.desiredActive) return;
    // Seal any ongoing recording BEFORE losing tracks so nothing corrupts!
    await this.finalizeActiveRecording('schedule_boundary', 'Saved safely before camera interrupt');
    this.stopPreRing();
    this.setStatus('paused_contention', reason);

    // Draw clean standby frame onto compositor so remote Monitors don't freeze on stale image
    const ctx = this.compositorCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#070a0e';
      ctx.fillRect(0, 0, this.compositorCanvas.width, this.compositorCanvas.height);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 22px "Manrope", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        'Camera Paused — Another App Requested Camera',
        this.compositorCanvas.width / 2,
        this.compositorCanvas.height / 2 - 12
      );
      ctx.font = '400 16px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#38bdf8';
      ctx.fillText(
        'Auto-recovering safely once camera hardware is released...',
        this.compositorCanvas.width / 2,
        this.compositorCanvas.height / 2 + 22
      );
    }

    if (this.contentionTimer === null) {
      this.contentionTimer = window.setTimeout(() => {
        this.contentionTimer = null;
        void this.acquireHardwareStream();
      }, 3500);
    }
  }

  private startCompositorLoop(fps: number): void {
    this.stopCompositorLoop();
    const intervalMs = Math.max(33, Math.round(1000 / Math.min(25, fps)));
    let tickCount = 0;

    this.loopTimer = window.setInterval(() => {
      if (!this.hiddenVideo || this.hiddenVideo.readyState < 2) return;
      const ctx = this.compositorCanvas.getContext('2d');
      if (!ctx) return;

      const cw = this.compositorCanvas.width;
      const ch = this.compositorCanvas.height;

      ctx.save();
      ctx.translate(cw / 2, ch / 2);
      ctx.rotate((this.policy.orientation * Math.PI) / 180);
      ctx.scale(this.policy.mirrorX ? -1 : 1, this.policy.flipY ? -1 : 1);

      const drawW = this.policy.orientation === 90 || this.policy.orientation === 270 ? ch : cw;
      const drawH = this.policy.orientation === 90 || this.policy.orientation === 270 ? cw : ch;

      if (this.policy.nightBoost === 'auto') {
        ctx.filter = 'brightness(1.32) contrast(1.12)';
      } else {
        ctx.filter = 'none';
      }
      ctx.drawImage(this.hiddenVideo, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.filter = 'none';
      ctx.restore();

      // Temporal low-light smoothing blend when Low-Light Boost = Auto
      if (this.policy.nightBoost === 'auto') {
        const stackCtx = this.frameStackCanvas.getContext('2d');
        if (stackCtx) {
          stackCtx.globalAlpha = 0.45;
          stackCtx.drawImage(this.compositorCanvas, 0, 0, cw, ch);
          ctx.save();
          ctx.globalAlpha = 0.25;
          ctx.drawImage(this.frameStackCanvas, 0, 0, cw, ch);
          ctx.restore();
        }
      }

      // Draw Privacy Masks directly onto emitted frame
      for (const mask of this.policy.privacyMasks) {
        if (!mask.enabled) continue;
        ctx.fillStyle = '#05070b';
        ctx.fillRect(mask.x * cw, mask.y * ch, mask.w * cw, mask.h * ch);
      }

      // Motion detection every ~3rd frame (~150-220ms) when armed & enabled
      tickCount += 1;
      if (
        tickCount % 3 === 0 &&
        this.policy.armStatus !== 'disarmed' &&
        (this.policy.eventMotionEnabled || this.policy.notifyMonitorOnMotion) &&
        Date.now() > this.exposureCooldownUntil
      ) {
        this.runMotionCheck();
      }
    }, intervalMs);
  }

  private stopCompositorLoop(): void {
    if (this.loopTimer !== null) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
  }

  private runMotionCheck(): void {
    const mCtx = this.motionCanvas.getContext('2d', { willReadFrequently: true });
    if (!mCtx) return;
    const mw = this.motionCanvas.width;
    const mh = this.motionCanvas.height;
    mCtx.drawImage(this.compositorCanvas, 0, 0, mw, mh);
    const frame = mCtx.getImageData(0, 0, mw, mh).data;

    if (!this.previousFrameData) {
      this.previousFrameData = new Uint8ClampedArray(frame);
      return;
    }

    const activeZones = this.policy.motionZones.filter((z) => z.enabled);
    const sensitivityDiff =
      this.policy.motionSensitivity === 'high'
        ? 18
        : this.policy.motionSensitivity === 'low'
          ? 36
          : 25;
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

    this.previousFrameData = new Uint8ClampedArray(frame);
    if (checkedPixels > 0 && changedPixels / checkedPixels >= triggerPct) {
      this.callbacks.onMotionDetected();
    }
  }

  private startPreRing(): void {
    this.stopPreRing();
    if (!this.compositedStream || this.policy.preMotionSec === 0) return;
    try {
      const rec = new MediaRecorder(this.compositedStream, { mimeType: this.mimeType });
      rec.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0) return;
        const now = Date.now();
        this.ringChunks.push({ blob: ev.data, ts: now });
        const maxAge = (this.policy.preMotionSec + 1) * 1000;
        this.ringChunks = this.ringChunks.filter((c) => now - c.ts <= maxAge);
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
      // Upgrade in-progress motion recording cleanly if Manual or Theft takes priority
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
      this.activeChunks =
        trigger === 'motion' && this.ringChunks.length > 0
          ? this.ringChunks.map((c) => c.blob)
          : [];

      const rec = new MediaRecorder(this.compositedStream, { mimeType: this.mimeType });
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.activeChunks.push(ev.data);
        }
      };
      rec.start(1000);
      this.activeRecorder = rec;
      return true;
    } catch {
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
      rec.onstop = (ev) => {
        if (origStop) origStop.call(rec, ev);
        resolve();
      };
      try {
        rec.stop();
      } catch {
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
  }
}
