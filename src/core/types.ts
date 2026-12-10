export type AppScreenMode = 'disguise' | 'hub' | 'camera' | 'monitor' | 'vault';

export type SecurityQuality = '240p' | '360p' | '480p' | '720p' | '1080p';
export type LensFacing = 'environment' | 'user';
export type OrientationAngle = 0 | 90 | 180 | 270;
export type RecordingStrategy = 'event' | 'continuous';
export type ArmStatus = 'armed' | 'scheduled' | 'disarmed';
export type PreMotionWindow = 0 | 3 | 5 | 10;
export type PostMotionStopWindow = 15 | 30 | 60 | 120;
export type SensitivityLevel = 'low' | 'medium' | 'high';
export type AutoDisguiseDelaySec = 0 | 15 | 30 | 60 | 120;
export type ConnectionTransport = 'relay' | 'offline_direct';

export type CameraLifecycleState =
  | 'off'
  | 'starting'
  | 'standby_disarmed'
  | 'standby_armed'
  | 'streaming'
  | 'recording'
  | 'screen_off_native'
  | 'recovering'
  | 'stopping';

export type CameraHardwareStatus =
  | 'streaming'
  | 'paused_contention'
  | 'screen_off_native'
  | 'recovering'
  | 'starting'
  | 'stopped';

export interface NormalizedBox {
  id: string;
  label: string;
  x: number; // 0..1
  y: number;
  w: number;
  h: number;
  enabled: boolean;
}

export interface AntiTheftRules {
  enabled: boolean;
  sensitivity: SensitivityLevel;
  lockClockPin: boolean;
  soundSiren: boolean;
  recordLockedClip: boolean;
  flashTorchStrobe: boolean;
  alertTrustedMonitors: boolean;
}

export interface CameraPolicy {
  cameraName: string;
  policyVersion: number;
  updatedAt: number;
  updatedBy: string;
  // Optics & Quality
  quality: SecurityQuality;
  lens: LensFacing;
  orientation: OrientationAngle;
  mirrorX: boolean;
  flipY: boolean;
  nightBoost: 'off' | 'auto';
  micEnabled: boolean;
  // Arming & Auto-Schedule
  armStatus: ArmStatus;
  scheduleArmTime: string; // HH:mm
  scheduleDisarmTime: string; // HH:mm
  scheduleDays: number[]; // 0-6
  // Recording
  recordingStrategy: RecordingStrategy;
  eventMotionEnabled: boolean;
  preMotionSec: PreMotionWindow;
  postMotionSec: PostMotionStopWindow;
  motionSensitivity: SensitivityLevel;
  notifyMonitorOnMotion: boolean;
  segmentMinutes: 5 | 10 | 30;
  maxVaultMB: number;
  // Auto-Disguise & Screen-Off Policy
  autoDisguiseDelaySec: AutoDisguiseDelaySec;
  autoBlackoutAfterDisguise: boolean;
  startCameraInDisguise: boolean;
  allowScreenOffNativeCapture: boolean; // Android APK only
  // Privacy Shutter & Extra Sensors
  privacyMode: boolean;
  audioDetectionEnabled: boolean;
  tamperDetectEnabled: boolean;
  // Zones & Privacy Masks
  motionZones: NormalizedBox[];
  privacyMasks: NormalizedBox[];
  // Anti-Theft
  antiTheft: AntiTheftRules;
  // Connectivity Preferences
  preferredTransport: ConnectionTransport;
  offlinePin: string; // Unified 6-digit Quick-Pair PIN (when Quick PIN enabled)
  allowQuickPinPairing: boolean;
  strictTrustOnly: boolean;
}

export type ConnectionLinkPhase =
  | 'idle'
  | 'relay_connecting'
  | 'waiting_peer'
  | 'negotiating'
  | 'connected'
  | 'recovering'
  | 'error';

export type SecurityEventKind =
  | 'motion'
  | 'sound'
  | 'tamper'
  | 'theft'
  | 'clip'
  | 'snapshot'
  | 'peer'
  | 'policy'
  | 'privacy';

export interface SecurityEventEntry {
  id: string;
  cameraId: string;
  cameraName: string;
  kind: SecurityEventKind;
  message: string;
  timestamp: number;
}

export interface CameraHealthTelemetry {
  cameraId: string;
  cameraName: string;
  policyVersion: number;
  updatedBy: string;
  // Lifecycle & Hardware Health
  lifecycleState: CameraLifecycleState;
  runtime: 'browser' | 'apk';
  foregroundServiceActive: boolean;
  batteryUnrestricted: boolean | null;
  hardwareStatus: CameraHardwareStatus;
  contentionNotice: string | null;
  privacyModeActive: boolean;
  batteryPct: number | null;
  isCharging: boolean | null;
  storageUsedMB: number;
  storageQuotaMB: number;
  vaultItemCount: number;
  lockedItemCount: number;
  actualWidth: number;
  actualHeight: number;
  fps: number;
  hasTorch: boolean;
  torchOn: boolean;
  sirenActive: boolean;
  uptimeSec: number;
  // Network & Link
  transport: ConnectionTransport;
  relayConnected: boolean;
  linkPhase: ConnectionLinkPhase;
  rttMs: number | null;
  bitrateKbps: number | null;
  connectedMonitorsCount: number;
  connectedMonitorNames: string[];
  scheduleArmedNow: boolean;
  // Active Recording & Mutex
  isRecording: boolean;
  recordingReason: 'none' | 'motion' | 'sound' | 'manual' | 'continuous' | 'theft';
  recordingDurationSec: number;
  manualRecordLock: boolean;
  postMotionRemainingSec: number | null;
  motionDetected: boolean;
  motionScore?: number; // 0..100 live motion energy
  soundDetected?: boolean;
  soundLevel?: number; // 0..100 live mic energy
  tamperDetected?: boolean;
  activeTalkHolder: { monitorId: string; monitorName: string; acquiredAt: number } | null;
  timestamp: number;
}

export interface TrustedMonitorPeer {
  monitorId: string;
  label: string;
  fingerprint: string;
  pairedAt: number;
  lastSeenAt: number;
  revoked: boolean;
}

export interface PairedCameraPeer {
  roomId: string;
  offlinePin?: string;
  label: string;
  accessKey: string;
  fingerprint: string;
  transport: ConnectionTransport;
  pairedAt: number;
  lastConnectedAt: number | null;
  autoReconnect: boolean;
}

export interface VaultMediaItem {
  id: string;
  cameraRoomId: string;
  cameraLabel: string;
  kind: 'clip' | 'snapshot' | 'theft_evidence';
  trigger: 'motion' | 'sound' | 'manual' | 'continuous' | 'schedule_boundary' | 'theft';
  timestamp: number;
  durationSec?: number;
  sizeBytes: number;
  mimeType: string;
  locked: boolean;
  thumbnailDataUrl?: string;
  dataUrl?: string;
  blob?: Blob;
  note?: string;
  source: 'camera' | 'monitor';
  originItemId?: string;
}

export interface PermissionMatrix {
  camera: boolean;
  microphone: boolean;
  notifications: boolean;
  sensorsAndStorage: boolean;
}

export interface MonitorCommandPayload {
  cmdId: string;
  monitorId: string;
  monitorName: string;
  baseVersion?: number;
  type:
    | 'UPDATE_POLICY'
    | 'TOGGLE_CAMERA_REC'
    | 'CAPTURE_SNAPSHOT'
    | 'TOGGLE_TORCH'
    | 'SET_SIREN'
    | 'HOLD_TALK_START'
    | 'HOLD_TALK_PING'
    | 'HOLD_TALK_END'
    | 'SPEAK_PRESET'
    | 'VAULT_LIST_REQ'
    | 'VAULT_ITEM_LOCK'
    | 'VAULT_ITEM_DELETE'
    | 'VAULT_ITEM_DOWNLOAD_REQ'
    | 'VAULT_ITEM_CANCEL_REQ'
    | 'REQUEST_HEALTH'
    | 'RESTART_STREAM'
    | 'TEST_MOTION';
  policyPatch?: Partial<CameraPolicy>;
  enabled?: boolean;
  itemId?: string;
  spokenText?: string;
}

export interface CameraProtocolMessage {
  type:
    | 'POLICY_AND_HEALTH'
    | 'COMMAND_ACK'
    | 'MOTION_ALERT'
    | 'SOUND_ALERT'
    | 'TAMPER_ALERT'
    | 'THEFT_ALERT'
    | 'CONTENTION_ALERT'
    | 'SNAPSHOT_CAPTURED'
    | 'VAULT_LIST_RES'
    | 'VAULT_ITEM_CHUNK'
    | 'EVENT_LOG_RES'
    | 'TALK_MUTEX_GRANTED'
    | 'TALK_MUTEX_DENIED';
  cmdId?: string;
  ok?: boolean;
  message?: string;
  policy?: CameraPolicy;
  health?: CameraHealthTelemetry;
  snapshotDataUrl?: string;
  vaultItems?: Array<Omit<VaultMediaItem, 'blob'>>;
  events?: SecurityEventEntry[];
  vaultTransfer?: {
    itemId: string;
    chunkIndex: number;
    totalChunks: number;
    totalBytes?: number;
    mimeType: string;
    kind: VaultMediaItem['kind'];
    trigger: VaultMediaItem['trigger'];
    timestamp: number;
    durationSec?: number;
    cameraLabel: string;
    locked?: boolean;
    note?: string;
    thumbnailDataUrl?: string;
    dataB64Chunk: string;
  };
  timestamp: number;
}
