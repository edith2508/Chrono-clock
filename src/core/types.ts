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
export type ConnectionTransport = 'relay' | 'offline_pin' | 'offline_qr';
export type CameraHardwareStatus =
  | 'streaming'
  | 'paused_contention'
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
  // Auto-Disguise Policy
  autoDisguiseDelaySec: AutoDisguiseDelaySec;
  autoBlackoutAfterDisguise: boolean;
  startCameraInDisguise: boolean;
  // Zones & Privacy Masks
  motionZones: NormalizedBox[];
  privacyMasks: NormalizedBox[];
  // Anti-Theft
  antiTheft: AntiTheftRules;
  // Connectivity Preferences
  preferredTransport: ConnectionTransport;
  offlinePin: string; // 6-digit PIN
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

export interface CameraHealthTelemetry {
  cameraId: string;
  cameraName: string;
  policyVersion: number;
  updatedBy: string;
  // Hardware Health
  runtime: 'browser' | 'apk';
  foregroundServiceActive: boolean;
  hardwareStatus: CameraHardwareStatus;
  contentionNotice: string | null;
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
  recordingReason: 'none' | 'motion' | 'manual' | 'continuous' | 'theft';
  recordingDurationSec: number;
  manualRecordLock: boolean;
  postMotionRemainingSec: number | null;
  motionDetected: boolean;
  motionScore?: number; // 0..100 live motion energy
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
  trigger: 'motion' | 'manual' | 'continuous' | 'schedule_boundary' | 'theft';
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
    | 'HOLD_TALK_END'
    | 'VAULT_LIST_REQ'
    | 'VAULT_ITEM_LOCK'
    | 'VAULT_ITEM_DELETE'
    | 'VAULT_ITEM_DOWNLOAD_REQ'
    | 'REQUEST_HEALTH'
    | 'RESTART_STREAM'
    | 'TEST_MOTION';
  policyPatch?: Partial<CameraPolicy>;
  enabled?: boolean;
  itemId?: string;
}

export interface CameraProtocolMessage {
  type:
    | 'POLICY_AND_HEALTH'
    | 'COMMAND_ACK'
    | 'MOTION_ALERT'
    | 'THEFT_ALERT'
    | 'CONTENTION_ALERT'
    | 'SNAPSHOT_CAPTURED'
    | 'VAULT_LIST_RES'
    | 'VAULT_ITEM_CHUNK'
    | 'TALK_MUTEX_DENIED';
  cmdId?: string;
  ok?: boolean;
  message?: string;
  policy?: CameraPolicy;
  health?: CameraHealthTelemetry;
  snapshotDataUrl?: string;
  vaultItems?: Array<Omit<VaultMediaItem, 'blob'>>;
  vaultTransfer?: {
    itemId: string;
    chunkIndex: number;
    totalChunks: number;
    mimeType: string;
    kind: VaultMediaItem['kind'];
    trigger: VaultMediaItem['trigger'];
    timestamp: number;
    durationSec?: number;
    cameraLabel: string;
    thumbnailDataUrl?: string;
    dataB64Chunk: string;
  };
  timestamp: number;
}
