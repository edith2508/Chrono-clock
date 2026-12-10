import { PermissionMatrix, SensitivityLevel } from './types';

export interface NativeBackgroundClip {
  fileName: string;
  mimeType: string;
  timestamp: number;
  durationSec: number;
  trigger: 'motion' | 'continuous';
  base64Data: string;
  thumbnailDataUrl?: string;
}

export interface PlatformCapabilities {
  runtime: 'apk' | 'browser';
  formFactor: 'mobile' | 'tablet' | 'desktop';
  supportsScreenOffCamera: boolean;
  supportsBatteryExemption: boolean;
  supportsOledBlackout: boolean;
  supportsMonitorConsole: boolean;
  supportsWakeLock: boolean;
  isSecureContext: boolean;
  isAppleTouchDevice: boolean;
}

export interface NativeCapabilitiesSnapshot {
  isNativeApk: boolean;
  supportsScreenOffCapture: boolean;
  batteryUnrestricted: boolean | null;
  hasTorch: boolean;
  sdkInt: number | null;
  androidRelease: string | null;
  webViewMajorVersion: number | null;
  appVersionName: string | null;
  appVersionCode: number | null;
}

interface ForegroundCameraPluginApi {
  startService?: (opts: {
    title: string;
    body: string;
    lens?: 'environment' | 'user';
    motionEnabled?: boolean;
    continuousRecording?: boolean;
    sensitivity?: SensitivityLevel;
    micEnabled?: boolean;
    postMotionSec?: number;
    allowScreenOffCapture?: boolean;
  }) => Promise<{ ok?: boolean; reason?: string; batteryUnrestricted?: boolean }>;
  updateConfig?: (opts: {
    lens?: 'environment' | 'user';
    motionEnabled?: boolean;
    continuousRecording?: boolean;
    sensitivity?: SensitivityLevel;
    micEnabled?: boolean;
    postMotionSec?: number;
    allowScreenOffCapture?: boolean;
  }) => Promise<{ ok?: boolean }>;
  stopService?: () => Promise<void>;
  releaseNativeCamera?: () => Promise<void>;
  setTorch?: (opts: { enabled: boolean }) => Promise<{ ok: boolean }>;
  getCapabilities?: () => Promise<{
    isNativeApk?: boolean;
    supportsScreenOffCapture?: boolean;
    batteryUnrestricted?: boolean;
    hasTorch?: boolean;
    sdkInt?: number;
    androidRelease?: string;
    webViewMajorVersion?: number;
    appVersionName?: string;
    appVersionCode?: number;
  }>;
  requestBatteryExemption?: () => Promise<{ requested: boolean }>;
  drainBackgroundClips?: () => Promise<{ clips?: NativeBackgroundClip[] }>;
  saveBackupFile?: (opts: {
    fileName: string;
    content: string;
  }) => Promise<{ ok?: boolean; location?: string; error?: string }>;
  addListener?: (
    eventName: 'screenStateChanged' | 'nativeMotionEvent',
    cb: (data: Record<string, unknown>) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      ForegroundCamera?: ForegroundCameraPluginApi;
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

export function getDeviceFormFactor(): 'mobile' | 'tablet' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  if (w < 640) return 'mobile';
  if (w < 1024 || coarse) return 'tablet';
  return 'desktop';
}

export function hasNativeForegroundPlugin(): boolean {
  if (!isAndroidApk()) return false;
  const plugin = (window as CapacitorWindow).Capacitor?.Plugins?.ForegroundCamera;
  return Boolean(plugin && typeof plugin.startService === 'function');
}

export function isAppleWebKitTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1)
  );
}

export function getPlatformCapabilities(): PlatformCapabilities {
  const runtime = getRuntimeLabel();
  const hasNative = hasNativeForegroundPlugin();
  const hasWakeLock =
    typeof navigator !== 'undefined' &&
    'wakeLock' in navigator;
  const isSecure =
    runtime === 'apk' ||
    (typeof window !== 'undefined' &&
      (window.isSecureContext ||
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1'));

  return {
    runtime,
    formFactor: getDeviceFormFactor(),
    supportsScreenOffCamera: runtime === 'apk' && hasNative,
    supportsBatteryExemption: runtime === 'apk' && hasNative,
    supportsOledBlackout: true,
    supportsMonitorConsole: true,
    supportsWakeLock: hasWakeLock,
    isSecureContext: isSecure,
    isAppleTouchDevice: isAppleWebKitTouchDevice(),
  };
}

export async function getNativeCapabilitiesSnapshot(): Promise<NativeCapabilitiesSnapshot | null> {
  const plugin = getForegroundPlugin();
  if (!plugin?.getCapabilities) return null;
  try {
    const res = await plugin.getCapabilities();
    return {
      isNativeApk: Boolean(res?.isNativeApk),
      supportsScreenOffCapture: Boolean(res?.supportsScreenOffCapture),
      batteryUnrestricted:
        typeof res?.batteryUnrestricted === 'boolean' ? res.batteryUnrestricted : null,
      hasTorch: Boolean(res?.hasTorch),
      sdkInt: typeof res?.sdkInt === 'number' ? res.sdkInt : null,
      androidRelease: typeof res?.androidRelease === 'string' ? res.androidRelease : null,
      webViewMajorVersion:
        typeof res?.webViewMajorVersion === 'number' && res.webViewMajorVersion > 0
          ? res.webViewMajorVersion
          : null,
      appVersionName: typeof res?.appVersionName === 'string' ? res.appVersionName : null,
      appVersionCode: typeof res?.appVersionCode === 'number' ? res.appVersionCode : null,
    };
  } catch {
    return null;
  }
}

export async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function getForegroundPlugin(): ForegroundCameraPluginApi | null {
  if (!isAndroidApk()) return null;
  return (window as CapacitorWindow).Capacitor?.Plugins?.ForegroundCamera || null;
}

export async function saveBackupFilePortable(
  fileName: string,
  content: string
): Promise<{ ok: boolean; location?: string }> {
  const plugin = getForegroundPlugin();
  if (plugin?.saveBackupFile) {
    try {
      const res = await plugin.saveBackupFile({ fileName, content });
      if (res?.ok) {
        return { ok: true, location: res.location || fileName };
      }
    } catch {}
  }

  try {
    const file = new File([content], fileName, { type: 'application/json' });
    const nav = navigator as Navigator & {
      canShare?: (data: { files?: File[] }) => boolean;
      share?: (data: { files?: File[]; title?: string }) => Promise<void>;
    };
    if (isAndroidApk() && nav.canShare?.({ files: [file] }) && nav.share) {
      await nav.share({ files: [file], title: 'Clock Security Backup' });
      return { ok: true, location: fileName };
    }
  } catch {}

  try {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { ok: true, location: fileName };
  } catch {
    return { ok: false };
  }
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
        batteryPromise = nav
          .getBattery()
          .then((b) => {
            cachedBatteryManager = b;
            return b;
          })
          .catch(() => null);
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
  label = 'Bedside Clock',
  config?: {
    lens: 'environment' | 'user';
    motionEnabled: boolean;
    continuousRecording: boolean;
    sensitivity: SensitivityLevel;
    micEnabled: boolean;
    postMotionSec: number;
    allowScreenOffCapture: boolean;
  }
): Promise<{ active: boolean; batteryUnrestricted: boolean | null }> {
  const plugin = getForegroundPlugin();
  if (!plugin) return { active: false, batteryUnrestricted: null };
  try {
    if (enabled) {
      const res = await plugin.startService?.({
        title: `${label} Active`,
        body: 'Keeping background alarm & clock timing synchronized.',
        lens: config?.lens ?? 'environment',
        motionEnabled: config?.motionEnabled ?? true,
        continuousRecording: config?.continuousRecording ?? false,
        sensitivity: config?.sensitivity ?? 'medium',
        micEnabled: config?.micEnabled ?? false,
        postMotionSec: config?.postMotionSec ?? 30,
        allowScreenOffCapture: config?.allowScreenOffCapture ?? true,
      });
      return {
        active: res?.ok !== false,
        batteryUnrestricted:
          typeof res?.batteryUnrestricted === 'boolean' ? res.batteryUnrestricted : null,
      };
    }
    await plugin.stopService?.();
    return { active: false, batteryUnrestricted: null };
  } catch {
    return { active: false, batteryUnrestricted: null };
  }
}

export async function updateNativeForegroundConfig(config: {
  lens: 'environment' | 'user';
  motionEnabled: boolean;
  continuousRecording: boolean;
  sensitivity: SensitivityLevel;
  micEnabled: boolean;
  postMotionSec: number;
  allowScreenOffCapture: boolean;
}): Promise<void> {
  const plugin = getForegroundPlugin();
  if (!plugin?.updateConfig) return;
  try {
    await plugin.updateConfig(config);
  } catch {}
}

export async function releaseNativeBackgroundCamera(): Promise<void> {
  const plugin = getForegroundPlugin();
  if (!plugin?.releaseNativeCamera) return;
  try {
    await plugin.releaseNativeCamera();
  } catch {}
}

export async function drainNativeBackgroundClips(): Promise<NativeBackgroundClip[]> {
  const plugin = getForegroundPlugin();
  if (!plugin?.drainBackgroundClips) return [];
  try {
    const res = await plugin.drainBackgroundClips();
    return Array.isArray(res?.clips) ? res.clips : [];
  } catch {
    return [];
  }
}

export async function checkNativeBatteryUnrestricted(): Promise<boolean | null> {
  const plugin = getForegroundPlugin();
  if (!plugin?.getCapabilities) return null;
  try {
    const res = await plugin.getCapabilities();
    return typeof res?.batteryUnrestricted === 'boolean' ? res.batteryUnrestricted : null;
  } catch {
    return null;
  }
}

export async function requestNativeBatteryExemption(): Promise<boolean> {
  const plugin = getForegroundPlugin();
  if (!plugin?.requestBatteryExemption) return false;
  try {
    const res = await plugin.requestBatteryExemption();
    return Boolean(res?.requested);
  } catch {
    return false;
  }
}

export async function applyHardwareTorch(
  stream: MediaStream | null,
  enabled: boolean
): Promise<boolean> {
  const plugin = getForegroundPlugin();
  if (plugin?.setTorch) {
    try {
      const res = await plugin.setTorch({ enabled });
      if (res?.ok) return true;
    } catch {}
  }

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

export async function requestSinglePermission(key: keyof PermissionMatrix): Promise<boolean> {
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
