import { PermissionMatrix } from './types';

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      ForegroundCamera?: {
        startService?: (opts: { title: string; body: string }) => Promise<void>;
        stopService?: () => Promise<void>;
        setTorch?: (opts: { enabled: boolean }) => Promise<{ ok: boolean }>;
        enterAodClock?: (opts: { enabled: boolean }) => Promise<void>;
      };
      LocalNotifications?: {
        requestPermissions?: () => Promise<{ display: string }>;
        schedule?: (opts: unknown) => Promise<void>;
      };
    };
  };
}

export function isAndroidApk(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as CapacitorWindow).Capacitor;
  if (!cap) return false;
  try {
    return Boolean(cap.isNativePlatform?.() || cap.getPlatform?.() === 'android');
  } catch {
    return false;
  }
}

export function getRuntimeLabel(): 'apk' | 'browser' {
  return isAndroidApk() ? 'apk' : 'browser';
}

let cachedBatteryManager: { level: number; charging: boolean } | null = null;
let batteryPromise: Promise<{ level: number; charging: boolean } | null> | null = null;

export async function getBatteryHealth(): Promise<{
  batteryPct: number | null;
  isCharging: boolean | null;
}> {
  try {
    if (cachedBatteryManager) {
      return {
        batteryPct: Math.round(cachedBatteryManager.level * 100),
        isCharging: Boolean(cachedBatteryManager.charging),
      };
    }
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; charging: boolean }>;
    };
    if (nav.getBattery) {
      if (!batteryPromise) {
        batteryPromise = nav.getBattery().then((b) => {
          cachedBatteryManager = b;
          return b;
        }).catch(() => null);
      }
      const b = await batteryPromise;
      if (b) {
        return {
          batteryPct: Math.round(b.level * 100),
          isCharging: Boolean(b.charging),
        };
      }
    }
  } catch {}
  return { batteryPct: null, isCharging: null };
}

export async function getStorageQuotaStats(): Promise<{ usedMB: number; quotaMB: number }> {
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      const usedMB = Math.round(((est.usage || 0) / (1024 * 1024)) * 10) / 10;
      const quotaMB = Math.round((est.quota || 512 * 1024 * 1024) / (1024 * 1024));
      return { usedMB, quotaMB };
    }
  } catch {}
  return { usedMB: 0, quotaMB: 512 };
}

export async function setNativeForegroundService(
  enabled: boolean,
  label = 'Bedside Clock'
): Promise<boolean> {
  if (!isAndroidApk()) return false;
  try {
    const plugin = (window as CapacitorWindow).Capacitor?.Plugins?.ForegroundCamera;
    if (enabled) {
      await plugin?.startService?.({
        title: `${label} Active`,
        body: 'Keeping background alarm & clock timing synchronized.',
      });
    } else {
      await plugin?.stopService?.();
    }
    return true;
  } catch {
    return false;
  }
}

export async function applyHardwareTorch(
  stream: MediaStream | null,
  enabled: boolean
): Promise<boolean> {
  // 1. Try Capacitor native Camera2 torch if running as Android APK
  if (isAndroidApk()) {
    try {
      const plugin = (window as CapacitorWindow).Capacitor?.Plugins?.ForegroundCamera;
      const res = await plugin?.setTorch?.({ enabled });
      if (res?.ok) return true;
    } catch {}
  }

  // 2. Try standard Web ImageCapture/Track constraint torch on Android Chrome
  const track = stream?.getVideoTracks()?.[0];
  if (!track) return false;
  try {
    const caps = track.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean };
    if (caps && caps.torch) {
      await track.applyConstraints({
        advanced: [{ torch: enabled } as MediaTrackConstraintSet & { torch: boolean }],
      });
      return true;
    }
  } catch {}
  return false;
}

export function trackHasTorch(stream: MediaStream | null): boolean {
  if (isAndroidApk()) return true;
  const track = stream?.getVideoTracks()?.[0];
  if (!track) return false;
  try {
    const caps = track.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean };
    return Boolean(caps?.torch);
  } catch {
    return false;
  }
}

export async function requestSinglePermission(
  key: keyof PermissionMatrix
): Promise<boolean> {
  try {
    if (key === 'camera') {
      const s = await navigator.mediaDevices.getUserMedia({ video: true });
      s.getTracks().forEach((t) => t.stop());
      return true;
    }
    if (key === 'microphone') {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      return true;
    }
    if (key === 'notifications') {
      if (isAndroidApk()) {
        const res = await (
          window as CapacitorWindow
        ).Capacitor?.Plugins?.LocalNotifications?.requestPermissions?.();
        if (res?.display === 'granted') return true;
      }
      if ('Notification' in window) {
        const perm = await Notification.requestPermission();
        return perm === 'granted';
      }
      return true;
    }
    if (key === 'sensorsAndStorage') {
      const dm = window.DeviceMotionEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (dm?.requestPermission) {
        const res = await dm.requestPermission();
        return res === 'granted';
      }
      if (navigator.storage?.persist) {
        await navigator.storage.persist().catch(() => {});
      }
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function sendSystemNotification(title: string, body: string): void {
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body, icon: '/icon-192.png' });
    }
  } catch {}
}
