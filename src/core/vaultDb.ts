import {
  CameraPolicy,
  PairedCameraPeer,
  PermissionMatrix,
  TrustedMonitorPeer,
  VaultMediaItem,
} from './types';
import { generateDeviceId, generateRandomAccessKey } from '../services/cryptoTrust';

const VAULT_DB_NAME = 'chronocam_v2_vault';
const VAULT_STORE = 'media_items';
const PIN_HASH_KEY = 'chronocam_v2_pin_hash';
const PIN_SETUP_DONE_KEY = 'chronocam_v2_pin_configured';
const ONBOARDING_DONE_KEY = 'chronocam_v2_onboarding_done';
const PERMS_KEY = 'chronocam_v2_permissions';
const POLICY_KEY = 'chronocam_v2_camera_policy';
const ROOM_ID_KEY = 'chronocam_v2_room_id';
const ACCESS_KEY_KEY = 'chronocam_v2_access_key';
const DEVICE_ID_KEY = 'chronocam_v2_device_identity';
const TRUSTED_MONITORS_KEY = 'chronocam_v2_trusted_monitors';
const PAIRED_CAMERAS_KEY = 'chronocam_v2_paired_cameras';

export const DEFAULT_POLICY: CameraPolicy = {
  cameraName: 'Primary Camera',
  policyVersion: 1,
  updatedAt: Date.now(),
  updatedBy: 'Camera Device',
  quality: '720p',
  lens: 'environment',
  orientation: 0,
  mirrorX: false,
  flipY: false,
  nightBoost: 'auto',
  micEnabled: false,
  armStatus: 'armed',
  scheduleArmTime: '22:00',
  scheduleDisarmTime: '06:30',
  scheduleDays: [0, 1, 2, 3, 4, 5, 6],
  recordingStrategy: 'event',
  eventMotionEnabled: true,
  preMotionSec: 5,
  postMotionSec: 30,
  motionSensitivity: 'medium',
  notifyMonitorOnMotion: true,
  segmentMinutes: 10,
  maxVaultMB: 500,
  autoDisguiseDelaySec: 30,
  autoBlackoutAfterDisguise: false,
  startCameraInDisguise: false,
  allowScreenOffNativeCapture: true,
  privacyMode: false,
  audioDetectionEnabled: false,
  tamperDetectEnabled: true,
  motionZones: [
    {
      id: 'zone_full_entry',
      label: 'Primary Frame',
      x: 0.12,
      y: 0.14,
      w: 0.76,
      h: 0.72,
      enabled: true,
    },
  ],
  privacyMasks: [],
  antiTheft: {
    enabled: false,
    sensitivity: 'medium',
    lockClockPin: true,
    soundSiren: true,
    recordLockedClip: true,
    flashTorchStrobe: false,
    alertTrustedMonitors: true,
  },
  preferredTransport: 'relay',
  offlinePin: String(Math.floor(100000 + Math.random() * 899999)),
  allowQuickPinPairing: true,
  strictTrustOnly: true,
};

async function hashPinStr(pin: string): Promise<string> {
  try {
    if (window.crypto?.subtle) {
      const buf = await window.crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(`cc_v2_pin_${pin}`)
      );
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {}
  let h = 2166136261;
  for (let i = 0; i < pin.length; i++) {
    h ^= pin.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16)}`;
}

export function isPinConfigured(): boolean {
  return localStorage.getItem(PIN_SETUP_DONE_KEY) === 'true';
}

export async function configureSecurityPin(pin: string): Promise<void> {
  const digest = await hashPinStr(pin);
  localStorage.setItem(PIN_HASH_KEY, digest);
  localStorage.setItem(PIN_SETUP_DONE_KEY, 'true');
}

export async function verifySecurityPin(pin: string): Promise<boolean> {
  const stored = localStorage.getItem(PIN_HASH_KEY);
  if (!stored) return pin === '1234';
  const digest = await hashPinStr(pin);
  return digest === stored;
}

export function isOnboardingCompleted(): boolean {
  return localStorage.getItem(ONBOARDING_DONE_KEY) === 'true';
}

export function markOnboardingCompleted(): void {
  localStorage.setItem(ONBOARDING_DONE_KEY, 'true');
}

export function getSavedPermissions(): PermissionMatrix {
  try {
    const raw = localStorage.getItem(PERMS_KEY);
    if (raw) return JSON.parse(raw) as PermissionMatrix;
  } catch {}
  return { camera: false, microphone: false, notifications: false, sensorsAndStorage: false };
}

export function savePermissionsMatrix(perms: PermissionMatrix): void {
  try {
    localStorage.setItem(PERMS_KEY, JSON.stringify(perms));
  } catch {}
}

export function getOrCreateCameraRoomId(): string {
  const existing = localStorage.getItem(ROOM_ID_KEY);
  if (existing && /^\d{6}$/.test(existing)) return existing;
  const fresh = String(Math.floor(100000 + Math.random() * 899999));
  localStorage.setItem(ROOM_ID_KEY, fresh);
  return fresh;
}

export function getOrCreateCameraAccessKey(): string {
  const existing = localStorage.getItem(ACCESS_KEY_KEY);
  if (existing && existing.length >= 8) return existing;
  const fresh = generateRandomAccessKey(12);
  localStorage.setItem(ACCESS_KEY_KEY, fresh);
  return fresh;
}

export function getOrCreateDeviceInfo(): { deviceId: string; deviceName: string } {
  try {
    const raw = localStorage.getItem(DEVICE_ID_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  const deviceId = generateDeviceId();
  const created = { deviceId, deviceName: `Unit-${deviceId.slice(-4).toUpperCase()}` };
  localStorage.setItem(DEVICE_ID_KEY, JSON.stringify(created));
  return created;
}

export function getCameraPolicy(): CameraPolicy {
  try {
    const raw = localStorage.getItem(POLICY_KEY);
    if (!raw) {
      localStorage.setItem(POLICY_KEY, JSON.stringify(DEFAULT_POLICY));
      return { ...DEFAULT_POLICY };
    }
    const parsed = JSON.parse(raw) as Partial<CameraPolicy>;
    return {
      ...DEFAULT_POLICY,
      ...parsed,
      antiTheft: { ...DEFAULT_POLICY.antiTheft, ...(parsed.antiTheft || {}) },
      motionZones: Array.isArray(parsed.motionZones) ? parsed.motionZones : DEFAULT_POLICY.motionZones,
      privacyMasks: Array.isArray(parsed.privacyMasks) ? parsed.privacyMasks : [],
      scheduleDays: Array.isArray(parsed.scheduleDays)
        ? parsed.scheduleDays
        : DEFAULT_POLICY.scheduleDays,
      preferredTransport:
        parsed.preferredTransport === 'offline_direct' ||
        (parsed.preferredTransport as string) === 'offline_qr'
          ? 'offline_direct'
          : 'relay',
    };
  } catch {
    return { ...DEFAULT_POLICY };
  }
}

export function saveCameraPolicy(next: CameraPolicy): CameraPolicy {
  try {
    localStorage.setItem(POLICY_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function getTrustedMonitors(): TrustedMonitorPeer[] {
  try {
    const raw = localStorage.getItem(TRUSTED_MONITORS_KEY);
    return raw ? (JSON.parse(raw) as TrustedMonitorPeer[]) : [];
  } catch {
    return [];
  }
}

export function upsertTrustedMonitor(peer: {
  monitorId: string;
  label: string;
  fingerprint: string;
}): TrustedMonitorPeer[] {
  const list = getTrustedMonitors();
  const now = Date.now();
  const existing = list.find((m) => m.monitorId === peer.monitorId);
  const next = existing
    ? list.map((m) =>
        m.monitorId === peer.monitorId
          ? { ...m, label: peer.label || m.label, lastSeenAt: now }
          : m
      )
    : [
        {
          monitorId: peer.monitorId,
          label: peer.label,
          fingerprint: peer.fingerprint,
          pairedAt: now,
          lastSeenAt: now,
          revoked: false,
        },
        ...list,
      ];
  localStorage.setItem(TRUSTED_MONITORS_KEY, JSON.stringify(next));
  return next;
}

export function setMonitorRevoked(monitorId: string, revoked: boolean): TrustedMonitorPeer[] {
  const next = getTrustedMonitors().map((m) =>
    m.monitorId === monitorId ? { ...m, revoked } : m
  );
  localStorage.setItem(TRUSTED_MONITORS_KEY, JSON.stringify(next));
  return next;
}

export function removeTrustedMonitor(monitorId: string): TrustedMonitorPeer[] {
  const next = getTrustedMonitors().filter((m) => m.monitorId !== monitorId);
  localStorage.setItem(TRUSTED_MONITORS_KEY, JSON.stringify(next));
  return next;
}

export function getPairedCameras(): PairedCameraPeer[] {
  try {
    const raw = localStorage.getItem(PAIRED_CAMERAS_KEY);
    const parsed = raw ? (JSON.parse(raw) as PairedCameraPeer[]) : [];
    return parsed.map((p) => ({
      ...p,
      transport:
        p.transport === 'offline_direct' || (p.transport as string) === 'offline_qr'
          ? 'offline_direct'
          : 'relay',
    }));
  } catch {
    return [];
  }
}

export function upsertPairedCamera(peer: PairedCameraPeer): PairedCameraPeer[] {
  const list = getPairedCameras();
  const exists = list.some((c) => c.roomId === peer.roomId);
  const next = exists
    ? list.map((c) => (c.roomId === peer.roomId ? { ...c, ...peer } : c))
    : [peer, ...list];
  localStorage.setItem(PAIRED_CAMERAS_KEY, JSON.stringify(next));
  return next;
}

export function removePairedCamera(roomId: string): PairedCameraPeer[] {
  const next = getPairedCameras().filter((c) => c.roomId !== roomId);
  localStorage.setItem(PAIRED_CAMERAS_KEY, JSON.stringify(next));
  return next;
}

// IndexedDB Evidence Vault (cached persistent connection to eliminate open/close churn)
let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(VAULT_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VAULT_STORE)) {
        const s = db.createObjectStore(VAULT_STORE, { keyPath: 'id' });
        s.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {}
        cachedDbPromise = null;
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error);
    };
  });
  return cachedDbPromise;
}

export async function listVaultItems(cameraRoomId?: string): Promise<VaultMediaItem[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(VAULT_STORE, 'readonly');
      const req = tx.objectStore(VAULT_STORE).getAll();
      req.onsuccess = () => {
        const raw = (req.result as VaultMediaItem[]) || [];
        const filtered = cameraRoomId
          ? raw.filter((item) => item.cameraRoomId === cameraRoomId)
          : raw;
        filtered.sort((a, b) => b.timestamp - a.timestamp);
        resolve(filtered);
      };
      req.onerror = () => {
        reject(req.error);
      };
    });
  } catch {
    return [];
  }
}

export async function getVaultItemById(id: string): Promise<VaultMediaItem | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(VAULT_STORE, 'readonly');
      const req = tx.objectStore(VAULT_STORE).get(id);
      req.onsuccess = () => resolve((req.result as VaultMediaItem) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function listVaultMetadata(
  cameraRoomId?: string,
  limit = 60
): Promise<Array<Omit<VaultMediaItem, 'blob'>>> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(VAULT_STORE, 'readonly');
      const store = tx.objectStore(VAULT_STORE);
      const index = store.indexNames.contains('timestamp') ? store.index('timestamp') : null;
      const req = index ? index.openCursor(null, 'prev') : store.openCursor();
      const out: Array<Omit<VaultMediaItem, 'blob'>> = [];

      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor || (index && out.length >= limit)) {
          if (!index) out.sort((a, b) => b.timestamp - a.timestamp);
          resolve(out.slice(0, limit));
          return;
        }
        const val = cursor.value as VaultMediaItem;
        if (!cameraRoomId || val.cameraRoomId === cameraRoomId) {
          const { blob: _b, dataUrl: _d, ...rest } = val;
          out.push(rest);
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getVaultSummary(cameraRoomId?: string): Promise<{
  count: number;
  lockedCount: number;
  totalBytes: number;
}> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(VAULT_STORE, 'readonly');
      const req = tx.objectStore(VAULT_STORE).openCursor();
      let count = 0;
      let lockedCount = 0;
      let totalBytes = 0;

      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve({ count, lockedCount, totalBytes });
          return;
        }
        const val = cursor.value as VaultMediaItem;
        if (!cameraRoomId || val.cameraRoomId === cameraRoomId) {
          count += 1;
          if (val.locked) lockedCount += 1;
          totalBytes += val.sizeBytes || 0;
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return { count: 0, lockedCount: 0, totalBytes: 0 };
  }
}

export async function saveVaultItem(item: VaultMediaItem, maxVaultMB = 500): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE, 'readwrite');
    tx.objectStore(VAULT_STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  if (maxVaultMB > 0) {
    const limitBytes = maxVaultMB * 1024 * 1024;
    const summaryRows: Array<{ id: string; timestamp: number; sizeBytes: number; locked: boolean }> =
      await new Promise((resolve, reject) => {
        const tx = db.transaction(VAULT_STORE, 'readonly');
        const req = tx.objectStore(VAULT_STORE).openCursor();
        const rows: Array<{ id: string; timestamp: number; sizeBytes: number; locked: boolean }> = [];
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) {
            resolve(rows);
            return;
          }
          const v = cursor.value as VaultMediaItem;
          rows.push({
            id: v.id,
            timestamp: v.timestamp,
            sizeBytes: v.sizeBytes || 0,
            locked: Boolean(v.locked),
          });
          cursor.continue();
        };
        req.onerror = () => reject(req.error);
      });

    let total = summaryRows.reduce((s, r) => s + r.sizeBytes, 0);
    if (total > limitBytes) {
      const prunable = summaryRows
        .filter((r) => !r.locked)
        .sort((a, b) => a.timestamp - b.timestamp);
      for (const old of prunable) {
        if (total <= limitBytes) break;
        await deleteVaultItem(old.id);
        total -= old.sizeBytes;
      }
    }
  }
}

export async function toggleVaultItemLock(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE, 'readwrite');
    const store = tx.objectStore(VAULT_STORE);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const found = getReq.result as VaultMediaItem | undefined;
      if (found) {
        store.put({ ...found, locked: !found.locked });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteVaultItem(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE, 'readwrite');
    tx.objectStore(VAULT_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
