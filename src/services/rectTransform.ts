import {NormalizedRect, StreamRotation} from '../types';

export interface FrameTransformState {
  mirrorX: boolean;
  flipY: boolean;
  streamRotation: StreamRotation;
}

function invRotatePoint(u: number, v: number, rot: StreamRotation): [number, number] {
  if (rot === 90) return [v, -u];
  if (rot === 180) return [-u, -v];
  if (rot === 270) return [-v, u];
  return [u, v];
}

function fwdRotatePoint(u: number, v: number, rot: StreamRotation): [number, number] {
  if (rot === 90) return [-v, u];
  if (rot === 180) return [-u, -v];
  if (rot === 270) return [v, -u];
  return [u, v];
}

/**
 * Re-projects a normalized [0..1] rectangle (motion zone, privacy mask, or parcel zone)
 * whenever camera orientation (rotation, mirrorX, flipY) changes so drawn overlays
 * stay pinned to the exact same physical area in the room.
 *
 * Matches PrivacyStreamCompositor Canvas transform order:
 * scale(mirrorX ? -1 : 1, flipY ? -1 : 1) -> rotate(streamRotation).
 */
export function transformNormalizedRect(
  rect: NormalizedRect,
  from: FrameTransformState,
  to: FrameTransformState
): NormalizedRect {
  if (
    from.mirrorX === to.mirrorX &&
    from.flipY === to.flipY &&
    from.streamRotation === to.streamRotation
  ) {
    return rect;
  }

  const mapPoint = (px: number, py: number): [number, number] => {
    // 1. Center to [-0.5 .. +0.5]
    let u = px - 0.5;
    let v = py - 0.5;

    // 2. Inverse old scale -> inverse old rotation -> recover raw camera point
    if (from.mirrorX) u = -u;
    if (from.flipY) v = -v;
    [u, v] = invRotatePoint(u, v, from.streamRotation);

    // 3. Forward new rotation -> forward new scale
    [u, v] = fwdRotatePoint(u, v, to.streamRotation);
    if (to.mirrorX) u = -u;
    if (to.flipY) v = -v;

    return [Math.max(0, Math.min(1, u + 0.5)), Math.max(0, Math.min(1, v + 0.5))];
  };

  const [x1, y1] = mapPoint(rect.x, rect.y);
  const [x2, y2] = mapPoint(rect.x + rect.w, rect.y + rect.h);

  const minX = Math.max(0, Math.min(1, Math.min(x1, x2)));
  const minY = Math.max(0, Math.min(1, Math.min(y1, y2)));
  const maxX = Math.max(0, Math.min(1, Math.max(x1, x2)));
  const maxY = Math.max(0, Math.min(1, Math.max(y1, y2)));

  return {
    ...rect,
    x: Number(minX.toFixed(4)),
    y: Number(minY.toFixed(4)),
    w: Number(Math.max(0.02, maxX - minX).toFixed(4)),
    h: Number(Math.max(0.02, maxY - minY).toFixed(4)),
  };
}

export function transformNormalizedRects(
  rects: NormalizedRect[],
  from: FrameTransformState,
  to: FrameTransformState
): NormalizedRect[] {
  if (!rects || rects.length === 0) return [];
  if (
    from.mirrorX === to.mirrorX &&
    from.flipY === to.flipY &&
    from.streamRotation === to.streamRotation
  ) {
    return rects;
  }
  return rects.map((r) => transformNormalizedRect(r, from, to));
}

/**
 * Captures a compact 320x180 JPEG frame thumbnail from an active MediaStream.
 */
export async function captureThumbnailFromStream(
  stream: MediaStream | null
): Promise<string | null> {
  if (!stream) return null;
  const videoTrack = stream.getVideoTracks().find((t) => t.readyState === 'live');
  if (!videoTrack) return null;

  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = new MediaStream([videoTrack]);

    let done = false;
    const finish = (res: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      try {
        video.pause();
        video.srcObject = null;
      } catch {}
      resolve(res);
    };

    const timeout = window.setTimeout(() => finish(null), 2200);

    const draw = () => {
      try {
        const vw = video.videoWidth || 320;
        const vh = video.videoHeight || 180;
        const maxW = 320;
        const scale = Math.min(1, maxW / Math.max(vw, 1));
        const w = Math.max(64, Math.round(vw * scale));
        const h = Math.max(36, Math.round(vh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
        finish(canvas.toDataURL('image/jpeg', 0.68));
      } catch {
        finish(null);
      }
    };

    video.onloadeddata = () => {
      video.play().catch(() => {});
      requestAnimationFrame(() => draw());
    };
    video.onerror = () => finish(null);
  });
}

/**
 * Extracts a first-frame 320x180 JPEG thumbnail lazily from a stored Video Blob.
 */
export async function extractThumbnailFromVideoBlob(blob: Blob): Promise<string | null> {
  if (!blob || blob.size === 0) return null;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let done = false;
    const finish = (res: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
      URL.revokeObjectURL(url);
      resolve(res);
    };

    const timeout = window.setTimeout(() => finish(null), 3500);

    const captureFrame = () => {
      try {
        const vw = video.videoWidth || 320;
        const vh = video.videoHeight || 180;
        if (vw <= 0 || vh <= 0) {
          finish(null);
          return;
        }
        const scale = Math.min(1, 320 / vw);
        const w = Math.max(64, Math.round(vw * scale));
        const h = Math.max(36, Math.round(vh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
        finish(canvas.toDataURL('image/jpeg', 0.68));
      } catch {
        finish(null);
      }
    };

    video.onloadeddata = () => {
      try {
        const targetTime = Number.isFinite(video.duration) && video.duration > 0.4 ? 0.25 : 0;
        if (targetTime > 0) {
          video.currentTime = targetTime;
        } else {
          captureFrame();
        }
      } catch {
        captureFrame();
      }
    };

    video.onseeked = () => captureFrame();
    video.onerror = () => finish(null);
    video.src = url;
  });
}
