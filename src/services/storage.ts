import {
  AlarmItem,
  CameraTaskState,
  CustomSoundItem,
  DeviceIdentity,
  DisguiseSettings,
  MotionEvent,
  OfflineActivityEvent,
  OfflineCumulativeStats,
  OfflineEventType,
  OfflineSessionMeta,
  OnboardingChecklistState,
  SavedRecording,
  TrustedCameraPeer,
  TrustedControllerPeer,
  VoiceQuickReplyItem,
  WorldClockCity,
} from '../types';
import {generateDeviceId, generateRandomAccessKey} from './cryptoTrust';

const DB_NAME = 'chronocam_vault_db';
const DB_VERSION = 3;
const STORE_RECORDINGS = 'recordings';
const STORE_SOUNDS = 'custom_sounds';
const STORE_VOICE_REPLIES = 'voice_replies';
const SETTINGS_KEY = 'chronocam_settings_v1';
const ALARMS_KEY = 'chronocam_alarms_v1';
const WORLD_CITIES_KEY = 'chronocam_world_cities_v1';
const MOTION_EVENTS_KEY = 'chronocam_motion_events_v1';
const STABLE_ROOM_KEY = 'chronocam_camera_room_id_v1';
const ACCESS_KEY_STORAGE = 'chronocam_camera_access_key_v1';
const DEVICE_IDENTITY_KEY = 'chronocam_device_identity_v1';
const TRUSTED_CAMERAS_KEY = 'chronocam_trusted_cameras_v1';
const TRUSTED_CONTROLLERS_KEY = 'chronocam_trusted_controllers_v1';
const CAMERA_TASK_KEY = 'chronocam_camera_task_v1';
const OFFLINE_EVENTS_KEY = 'chronocam_offline_events_v1';
const OFFLINE_META_KEY = 'chronocam_offline_meta_v1';
const MULTICAM_ROOMS_KEY = 'chronocam_multicam_rooms_v1';
const ONBOARDING_KEY = 'chronocam_onboarding_v1';

const DEFAULT_PIN = '1234';

const DEFAULT_SETTINGS: DisguiseSettings = {
  pinHash: '',
  activePresetId: 'home_security',
  presetModified: false,
  securityAccentTheme: 'amber',
  oledBrightness: 0.7,
  colorTheme: 'amber',
  dockStyle: 'apple_standby',
  clockOrientation: 'auto',
  clockRotation: 0,
  is24Hour: false,
  showSeconds: true,
  showDate: true,
  powerSaverAutoDim: false,
  autoDimSeconds: 30,
  clockFont: 'mono',
  showAnalogDial: false,
  hourlyChime: false,
  tickStyle: 'classic',
  alarmSoundId: 'chime',
  timerSoundId: 'bell',
  soundVolume: 0.8,
  snoozeMinutes: 5,
  vibrateOnAlert: true,
  timerAutoRepeat: false,
  motionDetectionEnabled: false,
  motionSensitivity: 'medium',
  autoRecordOnMotion: false,
  postMotionStopSec: 60,
  motionRecordTarget: 'camera',
  mirrorX: false,
  flipY: false,
  streamRotation: 0,
  dualCamera: {
    enabled: false,
    layout: 'pip',
    primaryFacing: 'environment',
  },
  wifiBandPreference: 'auto',
  storeForwardMode: 'ask',
  preMotion: {
    mode: 'auto',
    pauseOnLowBattery: true,
  },
  parcelWatch: {
    enabled: false,
    mode: 'both',
    sensitivity: 'medium',
    autoRecordOnParcel: true,
    zones: [],
  },
  thermalGuard: {
    enabled: true,
    lowBatteryThresholdPct: 20,
    autoStepDownQuality: true,
    batterySaverIdleMotionMs: 2000,
  },
  nightVisionBoost: false,
  micEnabled: false,
  segmentMinutes: 10,
  maxVaultMB: 500,
  timeLapseEnabled: false,
  timeLapseIntervalSec: 10,
  timeLapseMode: 'video_timelapse',
  patrolScheduleEnabled: false,
  patrolStart: '23:00',
  patrolEnd: '06:00',
  strictTrustOnly: true,
  motionZones: [],
  privacyMasks: [],
  acoustic: {
    enabled: false,
    sensitivity: 'medium',
    detectGlassBreak: true,
    detectSmokeAlarm: true,
    detectLoudNoise: true,
    autoRecordOnAcoustic: true,
  },
  aiFilter: {
    enabled: false,
    preferWebGpu: true,
    alertClasses: ['person'],
    minConfidence: 0.48,
    ignoreLightingNoise: true,
  },
  tamper: {
    enabled: false,
    sensitivity: 'medium',
    soundAlarmOnTamper: true,
    autoRecordOnTamper: true,
    lockClockOnTamper: true,
  },
  lowLight: {
    mode: 'off',
    stackFrames: 4,
    boostGain: 1.75,
  },
  beacon: {
    autoScheduleEnabled: false,
    intervalMinutes: 30,
    ultrasonicFrequencyHz: 17400,
  },
  inactivityWatch: {
    enabled: false,
    timeoutMinutes: 180,
    activeStart: '07:00',
    activeEnd: '22:00',
  },
  armSchedule: {
    enabled: false,
    armTime: '22:00',
    disarmTime: '06:30',
    days: [0, 1, 2, 3, 4, 5, 6],
    autoStartRecording: true,
    autoEnableMotion: true,
  },
  alerts: {
    webhookUrl: '',
    pushNotificationsEnabled: false,
    notifyOnMotion: true,
    notifyOnAcoustic: true,
    notifyOnTamper: true,
    notifyOnInactivity: true,
    notifyOnLowBattery: true,
    lowBatteryThreshold: 15,
    notifyOnConnectionLost: true,
  },
};

const DEFAULT_CITIES: WorldClockCity[] = [
  {id: 'nyc', name: 'New York, USA', timeZone: 'America/New_York'},
  {id: 'lon', name: 'London, UK', timeZone: 'Europe/London'},
  {id: 'tok', name: 'Tokyo, Japan', timeZone: 'Asia/Tokyo'},
];

const EMPTY_OFFLINE_STATS: OfflineCumulativeStats = {
  motionCount: 0,
  acousticCount: 0,
  tamperCount: 0,
  aiFilteredCount: 0,
  inactivityAlertsCount: 0,
  parcelAlertsCount: 0,
  segmentsSaved: 0,
  timeLapseClipsSaved: 0,
  recoveriesCount: 0,
  storagePrunedCount: 0,
  unauthorizedAttempts: 0,
  lowBatteryEvents: 0,
};

async function hashPin(pin: string): Promise<string> {
  try {
    if (window.crypto?.subtle) {
      const encoded = new TextEncoder().encode(`chronocam_salt_${pin}`);
      const digest = await window.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  let hash = 2166136261;
  for (let i = 0; i < pin.length; i++) {
    hash ^= pin.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv_${(hash >>> 0).toString(16)}`;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_RECORDINGS)) {
        const store = db.createObjectStore(STORE_RECORDINGS, {keyPath: 'id'});
        store.createIndex('timestamp', 'timestamp', {unique: false});
      }
      if (!db.objectStoreNames.contains(STORE_SOUNDS)) {
        db.createObjectStore(STORE_SOUNDS, {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains(STORE_VOICE_REPLIES)) {
        db.createObjectStore(STORE_VOICE_REPLIES, {keyPath: 'id'});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getSettings(): Promise<DisguiseSettings> {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      const defaultHash = await hashPin(DEFAULT_PIN);
      const initial = {...DEFAULT_SETTINGS, pinHash: defaultHash};
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<DisguiseSettings>;
    if (!parsed.pinHash) {
      parsed.pinHash = await hashPin(DEFAULT_PIN);
    }
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      dualCamera: {...DEFAULT_SETTINGS.dualCamera, ...(parsed.dualCamera || {})},
      preMotion: {...DEFAULT_SETTINGS.preMotion, ...(parsed.preMotion || {})},
      parcelWatch: {
        ...DEFAULT_SETTINGS.parcelWatch,
        ...(parsed.parcelWatch || {}),
        zones: Array.isArray(parsed.parcelWatch?.zones) ? parsed.parcelWatch!.zones : [],
      },
      thermalGuard: {...DEFAULT_SETTINGS.thermalGuard, ...(parsed.thermalGuard || {})},
      motionZones: Array.isArray(parsed.motionZones) ? parsed.motionZones : [],
      privacyMasks: Array.isArray(parsed.privacyMasks) ? parsed.privacyMasks : [],
      acoustic: {...DEFAULT_SETTINGS.acoustic, ...(parsed.acoustic || {})},
      aiFilter: {...DEFAULT_SETTINGS.aiFilter, ...(parsed.aiFilter || {})},
      tamper: {...DEFAULT_SETTINGS.tamper, ...(parsed.tamper || {})},
      lowLight: {...DEFAULT_SETTINGS.lowLight, ...(parsed.lowLight || {})},
      beacon: {...DEFAULT_SETTINGS.beacon, ...(parsed.beacon || {})},
      inactivityWatch: {...DEFAULT_SETTINGS.inactivityWatch, ...(parsed.inactivityWatch || {})},
      armSchedule: {...DEFAULT_SETTINGS.armSchedule, ...(parsed.armSchedule || {})},
      alerts: {...DEFAULT_SETTINGS.alerts, ...(parsed.alerts || {})},
    };
  } catch {
    return {...DEFAULT_SETTINGS};
  }
}

export async function saveSettings(partial: Partial<DisguiseSettings>): Promise<DisguiseSettings> {
  const current = await getSettings();
  const updated: DisguiseSettings = {
    ...current,
    ...partial,
    dualCamera: partial.dualCamera
      ? {...current.dualCamera, ...partial.dualCamera}
      : current.dualCamera,
    preMotion: partial.preMotion
      ? {...current.preMotion, ...partial.preMotion}
      : current.preMotion,
    parcelWatch: partial.parcelWatch
      ? {
          ...current.parcelWatch,
          ...partial.parcelWatch,
          zones: Array.isArray(partial.parcelWatch.zones)
            ? partial.parcelWatch.zones
            : current.parcelWatch.zones,
        }
      : current.parcelWatch,
    thermalGuard: partial.thermalGuard
      ? {...current.thermalGuard, ...partial.thermalGuard}
      : current.thermalGuard,
    acoustic: partial.acoustic ? {...current.acoustic, ...partial.acoustic} : current.acoustic,
    aiFilter: partial.aiFilter ? {...current.aiFilter, ...partial.aiFilter} : current.aiFilter,
    tamper: partial.tamper ? {...current.tamper, ...partial.tamper} : current.tamper,
    lowLight: partial.lowLight ? {...current.lowLight, ...partial.lowLight} : current.lowLight,
    beacon: partial.beacon ? {...current.beacon, ...partial.beacon} : current.beacon,
    inactivityWatch: partial.inactivityWatch
      ? {...current.inactivityWatch, ...partial.inactivityWatch}
      : current.inactivityWatch,
    armSchedule: partial.armSchedule
      ? {...current.armSchedule, ...partial.armSchedule}
      : current.armSchedule,
    alerts: partial.alerts ? {...current.alerts, ...partial.alerts} : current.alerts,
  };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(updated));
  } catch (err) {
    console.warn('Failed to persist settings:', err);
  }
  return updated;
}

export async function verifyPin(pin: string): Promise<boolean> {
  const settings = await getSettings();
  const candidateHash = await hashPin(pin);
  if (!settings.pinHash) {
    return pin === DEFAULT_PIN;
  }
  return candidateHash === settings.pinHash;
}

export async function setCustomPin(pin: string): Promise<void> {
  const pinHash = await hashPin(pin);
  await saveSettings({pinHash});
}

// ---------- Custom Clock Sounds (IndexedDB) ----------

export async function getCustomSounds(): Promise<CustomSoundItem[]> {
  try {
    const db = await openVaultDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SOUNDS, 'readonly');
      const req = tx.objectStore(STORE_SOUNDS).getAll();
      req.onsuccess = () => {
        const items = (req.result as CustomSoundItem[]) || [];
        items.sort((a, b) => b.createdAt - a.createdAt);
        db.close();
        resolve(items);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return [];
  }
}

export async function saveCustomSound(item: CustomSoundItem): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SOUNDS, 'readwrite');
    tx.objectStore(STORE_SOUNDS).put(item);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function deleteCustomSound(id: string): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SOUNDS, 'readwrite');
    tx.objectStore(STORE_SOUNDS).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

// ---------- Alarms & World Clock ----------

export async function getAlarms(): Promise<AlarmItem[]> {
  try {
    const raw = localStorage.getItem(ALARMS_KEY);
    if (!raw) {
      return [
        {
          id: 'default_alarm_1',
          time: '07:00',
          label: 'Wake Up',
          enabled: false,
          days: [1, 2, 3, 4, 5],
        },
      ];
    }
    return JSON.parse(raw) as AlarmItem[];
  } catch {
    return [];
  }
}

export async function saveAlarms(alarms: AlarmItem[]): Promise<void> {
  try {
    localStorage.setItem(ALARMS_KEY, JSON.stringify(alarms));
  } catch (err) {
    console.warn('Failed to save alarms:', err);
  }
}

export function getWorldClockCities(): WorldClockCity[] {
  try {
    const raw = localStorage.getItem(WORLD_CITIES_KEY);
    if (!raw) return DEFAULT_CITIES;
    const parsed = JSON.parse(raw) as WorldClockCity[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_CITIES;
  } catch {
    return DEFAULT_CITIES;
  }
}

export function saveWorldClockCities(cities: WorldClockCity[]): void {
  try {
    localStorage.setItem(WORLD_CITIES_KEY, JSON.stringify(cities));
  } catch {}
}

export function getMotionEvents(): MotionEvent[] {
  try {
    const raw = localStorage.getItem(MOTION_EVENTS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as MotionEvent[];
  } catch {
    return [];
  }
}

export function saveMotionEvent(event: MotionEvent): MotionEvent[] {
  const list = [event, ...getMotionEvents()].slice(0, 40);
  try {
    localStorage.setItem(MOTION_EVENTS_KEY, JSON.stringify(list));
  } catch {
    const trimmed = list.map((e) => ({...e, snapshotDataUrl: undefined}));
    try {
      localStorage.setItem(MOTION_EVENTS_KEY, JSON.stringify(trimmed));
    } catch {}
  }
  return list;
}

export function clearMotionEvents(): void {
  try {
    localStorage.removeItem(MOTION_EVENTS_KEY);
  } catch {}
}

export async function enforceVaultQuota(maxVaultMB: number): Promise<number> {
  if (!maxVaultMB || maxVaultMB <= 0) return 0;
  const maxBytes = maxVaultMB * 1024 * 1024;
  const all = await getAllRecordings(true);
  let total = all.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
  if (total <= maxBytes) return 0;

  let pruned = 0;
  const trashedOldest = all
    .filter((i) => !!i.deletedAt)
    .sort((a, b) => (a.deletedAt || a.timestamp) - (b.deletedAt || b.timestamp));
  const activeRegularOldest = all
    .filter((i) => !i.deletedAt && !i.isStarred)
    .sort((a, b) => a.timestamp - b.timestamp);
  const candidates = [...trashedOldest, ...activeRegularOldest];

  for (const item of candidates) {
    if (total <= maxBytes || all.length - pruned <= 1) break;
    await deleteRecording(item.id);
    total -= item.sizeBytes || 0;
    pruned += 1;
  }
  return pruned;
}

async function putRecordingRaw(item: SavedRecording): Promise<void> {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
    tx.objectStore(STORE_RECORDINGS).put(item);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      const err = tx.error;
      db.close();
      reject(err);
    };
  });
}

export async function saveRecording(
  item: SavedRecording
): Promise<{saved: boolean; prunedCount: number}> {
  let prunedCount = 0;
  try {
    await putRecordingRaw(item);
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'QuotaExceededError' || String(err).includes('Quota')) {
      const existing = await getAllRecordings(true);
      const trashedFirst = existing
        .filter((i) => !!i.deletedAt)
        .sort((a, b) => (a.deletedAt || a.timestamp) - (b.deletedAt || b.timestamp));
      const regularOldest = existing
        .filter((i) => !i.deletedAt && !i.isStarred)
        .sort((a, b) => a.timestamp - b.timestamp);
      const pruneCandidates = [...trashedFirst, ...regularOldest];
      for (const old of pruneCandidates.slice(0, 4)) {
        await deleteRecording(old.id);
        prunedCount += 1;
      }
      try {
        await putRecordingRaw(item);
      } catch {
        return {saved: false, prunedCount};
      }
    } else {
      throw err;
    }
  }

  const settings = await getSettings();
  prunedCount += await enforceVaultQuota(settings.maxVaultMB);
  return {saved: true, prunedCount};
}

export async function getAllRecordings(includeTrashed = false): Promise<SavedRecording[]> {
  try {
    const db = await openVaultDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_RECORDINGS, 'readonly');
      const req = tx.objectStore(STORE_RECORDINGS).getAll();
      req.onsuccess = () => {
        const raw = (req.result as SavedRecording[]) || [];
        const filtered = includeTrashed ? raw : raw.filter((item) => !item.deletedAt);
        filtered.sort((a, b) => b.timestamp - a.timestamp);
        db.close();
        resolve(filtered);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return [];
  }
}

export async function getRecordingById(id: string): Promise<SavedRecording | null> {
  const all = await getAllRecordings(true);
  return all.find((r) => r.id === id) || null;
}

export async function purgeExpiredTrash(maxAgeDays = 30): Promise<number> {
  const cutoff = Date.now() - maxAgeDays * 86_400_000;
  const all = await getAllRecordings(true);
  const expired = all.filter((item) => item.deletedAt && item.deletedAt < cutoff);
  for (const item of expired) {
    await deleteRecording(item.id);
  }
  return expired.length;
}

export async function getTrashedRecordings(): Promise<SavedRecording[]> {
  await purgeExpiredTrash(30);
  const all = await getAllRecordings(true);
  return all
    .filter((item) => !!item.deletedAt)
    .sort((a, b) => (b.deletedAt || b.timestamp) - (a.deletedAt || a.timestamp));
}

export async function moveRecordingToTrash(id: string): Promise<void> {
  const all = await getAllRecordings(true);
  const target = all.find((item) => item.id === id);
  if (!target) return;
  await putRecordingRaw({...target, deletedAt: Date.now()});
}

export async function restoreRecordingFromTrash(id: string): Promise<void> {
  const all = await getAllRecordings(true);
  const target = all.find((item) => item.id === id);
  if (!target) return;
  const next = {...target};
  delete next.deletedAt;
  await putRecordingRaw(next);
}

export async function moveAllToTrash(includeStarred = false): Promise<number> {
  const active = await getAllRecordings(false);
  const now = Date.now();
  let moved = 0;
  for (const item of active) {
    if (!includeStarred && item.isStarred) continue;
    await putRecordingRaw({...item, deletedAt: now});
    moved += 1;
  }
  return moved;
}

export async function restoreAllFromTrash(): Promise<number> {
  const trashed = await getTrashedRecordings();
  for (const item of trashed) {
    const next = {...item};
    delete next.deletedAt;
    await putRecordingRaw(next);
  }
  return trashed.length;
}

export async function emptyRecycleBin(): Promise<number> {
  const all = await getAllRecordings(true);
  const trashed = all.filter((item) => !!item.deletedAt);
  for (const item of trashed) {
    await deleteRecording(item.id);
  }
  return trashed.length;
}

export async function toggleStarRecording(id: string): Promise<boolean> {
  const all = await getAllRecordings(true);
  const target = all.find((item) => item.id === id);
  if (!target) return false;
  const nextStarred = !target.isStarred;
  await putRecordingRaw({...target, isStarred: nextStarred});
  return nextStarred;
}

export async function updateRecordingNote(id: string, note: string): Promise<void> {
  const all = await getAllRecordings(true);
  const target = all.find((item) => item.id === id);
  if (!target) return;
  const clean = note.trim();
  const next: SavedRecording = {...target, note: clean || undefined};
  if (!clean) delete next.note;
  await putRecordingRaw(next);
}

export async function updateRecordingThumbnail(
  id: string,
  thumbnailDataUrl: string
): Promise<void> {
  if (!thumbnailDataUrl) return;
  const all = await getAllRecordings(true);
  const target = all.find((item) => item.id === id);
  if (!target) return;
  if (target.thumbnailDataUrl === thumbnailDataUrl) return;
  await putRecordingRaw({...target, thumbnailDataUrl});
}

export async function deleteRecording(id: string): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
    tx.objectStore(STORE_RECORDINGS).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function clearAllRecordings(): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
    tx.objectStore(STORE_RECORDINGS).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

// ---------- Stable Room, Pair Secret & Device Identity ----------

export function getOrCreateStableRoomId(): string {
  try {
    const existing = localStorage.getItem(STABLE_ROOM_KEY);
    if (existing && /^\d{6}$/.test(existing)) return existing;
    const generated = String(Math.floor(100000 + Math.random() * 900000));
    localStorage.setItem(STABLE_ROOM_KEY, generated);
    return generated;
  } catch {
    return String(Math.floor(100000 + Math.random() * 900000));
  }
}

export function regenerateStableRoomId(): string {
  const generated = String(Math.floor(100000 + Math.random() * 900000));
  try {
    localStorage.setItem(STABLE_ROOM_KEY, generated);
  } catch {}
  return generated;
}

export function getOrCreateRoomAccessKey(): string {
  try {
    const existing = localStorage.getItem(ACCESS_KEY_STORAGE);
    if (existing && existing.length >= 8) return existing;
    const key = generateRandomAccessKey(12);
    localStorage.setItem(ACCESS_KEY_STORAGE, key);
    return key;
  } catch {
    return generateRandomAccessKey(12);
  }
}

export function regenerateRoomAccessKey(): string {
  const key = generateRandomAccessKey(12);
  try {
    localStorage.setItem(ACCESS_KEY_STORAGE, key);
  } catch {}
  return key;
}

export function getOrCreateDeviceIdentity(): DeviceIdentity {
  try {
    const raw = localStorage.getItem(DEVICE_IDENTITY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DeviceIdentity;
      if (parsed.deviceId) return parsed;
    }
  } catch {}
  const deviceId = generateDeviceId();
  const created: DeviceIdentity = {
    deviceId,
    deviceName: `Device-${deviceId.slice(-4).toUpperCase()}`,
    createdAt: Date.now(),
  };
  try {
    localStorage.setItem(DEVICE_IDENTITY_KEY, JSON.stringify(created));
  } catch {}
  return created;
}

export function updateDeviceName(name: string): DeviceIdentity {
  const cur = getOrCreateDeviceIdentity();
  const next = {...cur, deviceName: name.trim() || cur.deviceName};
  try {
    localStorage.setItem(DEVICE_IDENTITY_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

// ---------- Mutual Trust Lists ----------

export function getTrustedCameras(): TrustedCameraPeer[] {
  try {
    const raw = localStorage.getItem(TRUSTED_CAMERAS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as TrustedCameraPeer[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function upsertTrustedCamera(peer: TrustedCameraPeer): TrustedCameraPeer[] {
  const list = getTrustedCameras();
  const idx = list.findIndex((c) => c.roomId === peer.roomId);
  const next =
    idx >= 0 ? list.map((c, i) => (i === idx ? {...c, ...peer} : c)) : [peer, ...list];
  try {
    localStorage.setItem(TRUSTED_CAMERAS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function updateTrustedCameraState(
  roomId: string,
  partial: Partial<TrustedCameraPeer>
): TrustedCameraPeer[] {
  const next = getTrustedCameras().map((c) => (c.roomId === roomId ? {...c, ...partial} : c));
  try {
    localStorage.setItem(TRUSTED_CAMERAS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function renameTrustedCameraLabel(roomId: string, newLabel: string): TrustedCameraPeer[] {
  const clean = newLabel.trim() || `Camera ${roomId}`;
  return updateTrustedCameraState(roomId, {label: clean});
}

export function removeTrustedCamera(roomId: string): TrustedCameraPeer[] {
  const next = getTrustedCameras().filter((c) => c.roomId !== roomId);
  try {
    localStorage.setItem(TRUSTED_CAMERAS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function getTrustedControllers(): TrustedControllerPeer[] {
  try {
    const raw = localStorage.getItem(TRUSTED_CONTROLLERS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as TrustedControllerPeer[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function registerTrustedController(peer: {
  deviceId: string;
  label: string;
  fingerprint: string;
}): TrustedControllerPeer[] {
  const list = getTrustedControllers();
  const now = Date.now();
  const idx = list.findIndex((c) => c.deviceId === peer.deviceId);
  const next =
    idx >= 0
      ? list.map((c, i) =>
          i === idx
            ? {...c, label: peer.label || c.label, fingerprint: peer.fingerprint, lastSeenAt: now}
            : c
        )
      : [
          {
            deviceId: peer.deviceId,
            label: peer.label || `Monitor-${peer.deviceId.slice(-4).toUpperCase()}`,
            fingerprint: peer.fingerprint,
            pairedAt: now,
            lastSeenAt: now,
            revoked: false,
          },
          ...list,
        ];
  try {
    localStorage.setItem(TRUSTED_CONTROLLERS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function revokeTrustedController(deviceId: string, revoked = true): TrustedControllerPeer[] {
  const next = getTrustedControllers().map((c) =>
    c.deviceId === deviceId ? {...c, revoked} : c
  );
  try {
    localStorage.setItem(TRUSTED_CONTROLLERS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function removeTrustedController(deviceId: string): TrustedControllerPeer[] {
  const next = getTrustedControllers().filter((c) => c.deviceId !== deviceId);
  try {
    localStorage.setItem(TRUSTED_CONTROLLERS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function isControllerRevoked(deviceId: string): boolean {
  const found = getTrustedControllers().find((c) => c.deviceId === deviceId);
  return !!found?.revoked;
}

// ---------- Autonomous Camera Task & Durable Offline Session Tracking ----------

export function getCameraTaskState(): CameraTaskState | null {
  try {
    const raw = localStorage.getItem(CAMERA_TASK_KEY);
    return raw ? (JSON.parse(raw) as CameraTaskState) : null;
  } catch {
    return null;
  }
}

export function saveCameraTaskState(partial: Partial<CameraTaskState>): CameraTaskState {
  const current: CameraTaskState = getCameraTaskState() || {
    armed: false,
    wantRecording: false,
    wantTimeLapse: false,
    timeLapseIntervalSec: 10,
    timeLapseMode: 'video_timelapse',
    patrolScheduleEnabled: false,
    patrolStart: '23:00',
    patrolEnd: '06:00',
    wantMotionDetection: false,
    wantAcousticTrigger: false,
    wantTamperLock: false,
    quality: '360p',
    facingMode: 'environment',
    micEnabled: false,
    segmentMinutes: 10,
    mirrorX: false,
    flipY: false,
    motionRecordTarget: 'camera',
    dualCameraEnabled: false,
    dualCameraLayout: 'pip',
    wifiBandPreference: 'auto',
    preMotionMode: 'auto',
    updatedAt: Date.now(),
  };
  const updated: CameraTaskState = {...current, ...partial, updatedAt: Date.now()};
  try {
    localStorage.setItem(CAMERA_TASK_KEY, JSON.stringify(updated));
  } catch {}
  return updated;
}

export function getOfflineSessionMeta(): OfflineSessionMeta {
  try {
    const raw = localStorage.getItem(OFFLINE_META_KEY);
    if (!raw) {
      return {disconnectedSince: null, lastMonitorSeenAt: null, stats: {...EMPTY_OFFLINE_STATS}};
    }
    const parsed = JSON.parse(raw) as Partial<OfflineSessionMeta>;
    return {
      disconnectedSince: parsed.disconnectedSince ?? null,
      lastMonitorSeenAt: parsed.lastMonitorSeenAt ?? null,
      stats: {...EMPTY_OFFLINE_STATS, ...(parsed.stats || {})},
    };
  } catch {
    return {disconnectedSince: null, lastMonitorSeenAt: null, stats: {...EMPTY_OFFLINE_STATS}};
  }
}

function saveOfflineSessionMeta(meta: OfflineSessionMeta): void {
  try {
    localStorage.setItem(OFFLINE_META_KEY, JSON.stringify(meta));
  } catch {}
}

export function markMonitorDisconnectedNow(): OfflineSessionMeta {
  const meta = getOfflineSessionMeta();
  if (!meta.disconnectedSince) {
    meta.disconnectedSince = Date.now();
    saveOfflineSessionMeta(meta);
  }
  return meta;
}

export function markMonitorSeenNow(): OfflineSessionMeta {
  const meta = getOfflineSessionMeta();
  meta.lastMonitorSeenAt = Date.now();
  saveOfflineSessionMeta(meta);
  return meta;
}

export function getOfflineEvents(): OfflineActivityEvent[] {
  try {
    const raw = localStorage.getItem(OFFLINE_EVENTS_KEY);
    return raw ? (JSON.parse(raw) as OfflineActivityEvent[]) : [];
  } catch {
    return [];
  }
}

export function appendOfflineEvent(
  type: OfflineEventType,
  summary: string
): OfflineActivityEvent[] {
  const event: OfflineActivityEvent = {
    id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    timestamp: Date.now(),
    summary,
    synced: false,
  };
  const next = [event, ...getOfflineEvents()].slice(0, 120);
  try {
    localStorage.setItem(OFFLINE_EVENTS_KEY, JSON.stringify(next));
  } catch {}

  const meta = getOfflineSessionMeta();
  if (type === 'motion_detected') meta.stats.motionCount += 1;
  else if (type === 'acoustic_triggered') meta.stats.acousticCount += 1;
  else if (type === 'tamper_detected') meta.stats.tamperCount += 1;
  else if (type === 'ai_filtered') meta.stats.aiFilteredCount += 1;
  else if (type === 'inactivity_alert') meta.stats.inactivityAlertsCount += 1;
  else if (type === 'parcel_alert') meta.stats.parcelAlertsCount += 1;
  else if (type === 'segment_saved') meta.stats.segmentsSaved += 1;
  else if (type === 'timelapse_saved') meta.stats.timeLapseClipsSaved += 1;
  else if (type === 'camera_recovered') meta.stats.recoveriesCount += 1;
  else if (type === 'storage_pruned') meta.stats.storagePrunedCount += 1;
  else if (type === 'unauthorized_attempt') meta.stats.unauthorizedAttempts += 1;
  else if (type === 'low_battery') meta.stats.lowBatteryEvents += 1;
  saveOfflineSessionMeta(meta);

  return next;
}

export function markOfflineEventsSynced(upToTimestamp: number): void {
  const list = getOfflineEvents().map((evt) =>
    evt.timestamp <= upToTimestamp ? {...evt, synced: true} : evt
  );
  try {
    localStorage.setItem(OFFLINE_EVENTS_KEY, JSON.stringify(list));
  } catch {}

  const meta = getOfflineSessionMeta();
  meta.disconnectedSince = null;
  meta.lastMonitorSeenAt = upToTimestamp;
  meta.stats = {...EMPTY_OFFLINE_STATS};
  saveOfflineSessionMeta(meta);
}

// Dynamic multi-camera room list (no hardcoded 2x2 cap)
export function getMultiCamRooms(): string[] {
  try {
    const raw = localStorage.getItem(MULTICAM_ROOMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as string[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((r) => (typeof r === 'string' ? r.trim() : '')).filter(Boolean);
  } catch {
    return [];
  }
}

export function saveMultiCamRooms(rooms: string[]): void {
  try {
    const cleaned = Array.from(
      new Set(rooms.map((r) => r.trim()).filter((r) => r.length >= 4))
    );
    localStorage.setItem(MULTICAM_ROOMS_KEY, JSON.stringify(cleaned));
  } catch {}
}

// ---------- Store-and-Forward Delayed Media Sync Helpers ----------

export async function getUnsyncedOfflineRecordings(): Promise<SavedRecording[]> {
  const active = await getAllRecordings(false);
  return active.filter((item) => item.offlineCaptured && !item.syncedToMonitors);
}

export async function markRecordingsAsSynced(
  itemIds?: string[],
  markAll = false
): Promise<number> {
  const active = await getAllRecordings(false);
  let count = 0;
  const idSet = itemIds ? new Set(itemIds) : null;
  for (const item of active) {
    if (!item.offlineCaptured || item.syncedToMonitors) continue;
    if (markAll || (idSet && idSet.has(item.id))) {
      await putRecordingRaw({...item, syncedToMonitors: true});
      count += 1;
    }
  }
  return count;
}

// ---------- Pre-Recorded Voice Quick-Replies (IndexedDB + Built-in) ----------

export const BUILT_IN_VOICE_REPLIES: VoiceQuickReplyItem[] = [
  {
    id: 'builtin_parcel',
    label: 'Leave parcel at door',
    spokenText: 'Please leave the parcel at the front door. Thank you.',
    isBuiltIn: true,
    createdAt: 1,
  },
  {
    id: 'builtin_warning',
    label: 'Security warning',
    spokenText: 'Attention. You are being recorded on security camera. Please step away.',
    isBuiltIn: true,
    createdAt: 2,
  },
  {
    id: 'builtin_moment',
    label: 'Be right there',
    spokenText: 'Hello, please wait one moment. Someone is coming to the door.',
    isBuiltIn: true,
    createdAt: 3,
  },
];

export async function getCustomVoiceQuickReplies(): Promise<VoiceQuickReplyItem[]> {
  try {
    const db = await openVaultDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VOICE_REPLIES, 'readonly');
      const req = tx.objectStore(STORE_VOICE_REPLIES).getAll();
      req.onsuccess = () => {
        const items = (req.result as VoiceQuickReplyItem[]) || [];
        items.sort((a, b) => b.createdAt - a.createdAt);
        db.close();
        resolve(items);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return [];
  }
}

export async function saveVoiceQuickReply(item: VoiceQuickReplyItem): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_VOICE_REPLIES, 'readwrite');
    tx.objectStore(STORE_VOICE_REPLIES).put(item);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function deleteVoiceQuickReply(id: string): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_VOICE_REPLIES, 'readwrite');
    tx.objectStore(STORE_VOICE_REPLIES).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

// ---------- 1-Time Onboarding Checklist ----------

export function getOnboardingState(): OnboardingChecklistState {
  try {
    const raw = localStorage.getItem(ONBOARDING_KEY);
    if (!raw) {
      return {completedSteps: [], dismissed: false, updatedAt: 0};
    }
    const parsed = JSON.parse(raw) as Partial<OnboardingChecklistState>;
    return {
      completedSteps: Array.isArray(parsed.completedSteps) ? parsed.completedSteps : [],
      dismissed: !!parsed.dismissed,
      updatedAt: parsed.updatedAt || 0,
    };
  } catch {
    return {completedSteps: [], dismissed: false, updatedAt: 0};
  }
}

export function saveOnboardingState(
  partial: Partial<OnboardingChecklistState>
): OnboardingChecklistState {
  const current = getOnboardingState();
  const next: OnboardingChecklistState = {
    ...current,
    ...partial,
    completedSteps: Array.isArray(partial.completedSteps)
      ? Array.from(new Set(partial.completedSteps))
      : current.completedSteps,
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(ONBOARDING_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export async function isUsingDefaultPin(): Promise<boolean> {
  const settings = await getSettings();
  const defaultHash = await hashPin(DEFAULT_PIN);
  return !settings.pinHash || settings.pinHash === defaultHash;
}

// ---------- Factory Wipe ----------

export async function factoryWipeAllAppData(): Promise<void> {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('chronocam_')) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {}

  try {
    sessionStorage.clear();
  } catch {}

  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(
        [STORE_RECORDINGS, STORE_SOUNDS, STORE_VOICE_REPLIES],
        'readwrite'
      );
      tx.objectStore(STORE_RECORDINGS).clear();
      tx.objectStore(STORE_SOUNDS).clear();
      tx.objectStore(STORE_VOICE_REPLIES).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {}

  try {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  } catch {}
}


