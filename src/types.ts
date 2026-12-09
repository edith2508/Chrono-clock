export type AppMode = 'disguise' | 'camera_node' | 'controller' | 'vault';

export type CameraFacing = 'user' | 'environment';

export type StreamQuality = '240p' | '360p' | '480p' | '720p' | '1080p';

export type WifiBandPreference = 'auto' | '2.4ghz' | '5ghz';

export type PreMotionMode = 'auto' | 'off' | '3s' | '5s' | '10s';

export type StoreForwardMode = 'off' | 'ask' | 'auto';

export type DeviceHardwareTier = 'conservation' | 'balanced' | 'performance';

export type RecordingSegmentMinutes = 0 | 5 | 10 | 30;

export type TimeLapseIntervalSec = 5 | 10 | 30 | 60 | 300;

export type TimeLapseMode = 'video_timelapse' | 'silent_snapshot_patrol';

export type SecurityAccentTheme = 'amber' | 'emerald' | 'crimson';

export type MotionSensitivity = 'low' | 'medium' | 'high';

export type PostMotionStopSec = 0 | 15 | 30 | 60 | 120 | 300;

export type MotionRecordTarget = 'camera' | 'monitor';

export type NightVisionMode = 'off' | 'starlight' | 'phosphor';

export type StreamRotation = 0 | 90 | 180 | 270;

export type DualCameraLayout = 'pip' | 'split' | 'dual_separate';

export interface DualCameraConfig {
  enabled: boolean;
  layout: DualCameraLayout;
  primaryFacing: CameraFacing;
}

export type ClockOrientation = 'auto' | 'vertical' | 'landscape';

export type BuiltInSoundId = 'chime' | 'digital' | 'radar' | 'harp' | 'bell' | 'sunrise';
export type ClockSoundId = BuiltInSoundId | string; // 'custom:<id>' for uploaded audio

export interface CustomSoundItem {
  id: string;
  name: string;
  dataUrl: string;
  mimeType: string;
  createdAt: number;
}

export type ClockTickStyle = 'classic' | 'soft' | 'wood' | 'off';
export type ClockFontStyle = 'mono' | 'rounded' | 'serif';

export interface NormalizedRect {
  id: string;
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
  label?: string;
}

export type AcousticTriggerType = 'glass_break' | 'smoke_alarm' | 'loud_noise';

export interface AcousticConfig {
  enabled: boolean;
  sensitivity: MotionSensitivity;
  detectGlassBreak: boolean;
  detectSmokeAlarm: boolean;
  detectLoudNoise: boolean;
  autoRecordOnAcoustic: boolean;
  baselineDb?: number;
  calibratedAt?: number;
}

export interface AcousticEvent {
  id: string;
  timestamp: number;
  type: AcousticTriggerType;
  decibels: number;
  peakFreqHz: number;
  label: string;
}

export type AiObjectClass = 'person' | 'pet' | 'vehicle' | 'other';

export interface AiFilterConfig {
  enabled: boolean;
  preferWebGpu: boolean;
  alertClasses: AiObjectClass[];
  minConfidence: number; // 0.35 .. 0.85
  ignoreLightingNoise: boolean;
}

export interface AiClassificationResult {
  label: AiObjectClass | 'lighting_noise';
  confidence: number; // 0..1
  backend: 'webgpu' | 'cpu';
  inferenceMs: number;
  bbox?: NormalizedRect;
}

export type TamperReason = 'pickup_tilt' | 'impact_bump' | 'bluetooth_lost';

export interface TamperConfig {
  enabled: boolean;
  sensitivity: MotionSensitivity;
  soundAlarmOnTamper: boolean;
  autoRecordOnTamper: boolean;
  lockClockOnTamper: boolean;
  bluetoothDeviceName?: string;
}

export interface TamperEvent {
  id: string;
  timestamp: number;
  reason: TamperReason;
  magnitude: number;
  label: string;
}

export type LowLightMode = 'off' | 'auto' | 'always';

export interface LowLightConfig {
  mode: LowLightMode;
  stackFrames: 2 | 3 | 4;
  boostGain: number; // 1.2 .. 2.4
}

export interface BeaconConfig {
  autoScheduleEnabled: boolean;
  intervalMinutes: 15 | 30 | 60;
  ultrasonicFrequencyHz: number;
}

export interface BeaconVerificationResult {
  id: string;
  timestamp: number;
  status: 'passed' | 'warning' | 'failed';
  acousticLoopbackOk: boolean;
  acousticSnrDb: number;
  lensClear: boolean;
  storageOk: boolean;
  summary: string;
}

export type DomainPresetId =
  | 'home_security'
  | 'outdoor_parking'
  | 'car_sentry'
  | 'elderly_care'
  | 'nursery_pet'
  | 'shop_counter';

export interface InactivityWatchConfig {
  enabled: boolean;
  timeoutMinutes: 60 | 120 | 180 | 240 | 360;
  activeStart: string; // HH:mm
  activeEnd: string; // HH:mm
}

export interface ArmScheduleConfig {
  enabled: boolean;
  armTime: string; // HH:mm
  disarmTime: string; // HH:mm
  days: number[]; // 0-6 (Sun-Sat)
  autoStartRecording: boolean;
  autoEnableMotion: boolean;
}

export interface AlertNotificationConfig {
  webhookUrl: string;
  pushNotificationsEnabled: boolean;
  notifyOnMotion: boolean;
  notifyOnAcoustic: boolean;
  notifyOnTamper: boolean;
  notifyOnInactivity: boolean;
  notifyOnLowBattery: boolean;
  lowBatteryThreshold: number;
  notifyOnConnectionLost: boolean;
}

export interface AlarmItem {
  id: string;
  time: string; // HH:mm
  label: string;
  enabled: boolean;
  days: number[]; // 0-6 (Sun-Sat)
  soundId?: ClockSoundId;
}

export interface WorldClockCity {
  id: string;
  name: string;
  timeZone: string;
}

export type ParcelWatchMode = 'arrival' | 'missing' | 'both';

export interface ParcelWatchConfig {
  enabled: boolean;
  mode: ParcelWatchMode;
  sensitivity: MotionSensitivity;
  autoRecordOnParcel: boolean;
  zones: NormalizedRect[];
}

export interface ParcelEvent {
  id: string;
  timestamp: number;
  kind: 'arrival' | 'missing';
  zoneId: string;
  zoneLabel: string;
  changePct: number;
  snapshotDataUrl?: string;
}

export interface ThermalGuardConfig {
  enabled: boolean;
  lowBatteryThresholdPct: number; // default 20
  autoStepDownQuality: boolean;
  batterySaverIdleMotionMs: number; // default 2000 when hidden & unplugged
}

export type ThermalThrottleLevel = 'normal' | 'battery_saver' | 'thermal_throttle';

export interface ThermalGuardStatus {
  level: ThermalThrottleLevel;
  reason?: string;
  effectiveQuality?: StreamQuality;
  effectiveFps?: number;
  cpuLagMs: number;
}

export interface PreMotionConfig {
  mode: PreMotionMode;
  pauseOnLowBattery: boolean;
}

export interface VoiceQuickReplyItem {
  id: string;
  label: string;
  dataUrl?: string;
  mimeType?: string;
  spokenText?: string;
  isBuiltIn?: boolean;
  durationSec?: number;
  createdAt: number;
}

export interface NetworkDiagnosticsSnapshot {
  effectiveType?: string;
  downlinkMbps?: number;
  rttMs?: number;
  saveData?: boolean;
}

export interface MotionEvent {
  id: string;
  timestamp: number;
  score: number;
  snapshotDataUrl?: string;
  stripThumbnails?: string[];
  detectedClass?: AiObjectClass | 'lighting_noise';
  confidence?: number;
  bbox?: NormalizedRect;
  aiBackend?: 'webgpu' | 'cpu';
}

export type OfflineEventType =
  | 'motion_detected'
  | 'acoustic_triggered'
  | 'tamper_detected'
  | 'beacon_checked'
  | 'ai_filtered'
  | 'segment_saved'
  | 'timelapse_saved'
  | 'camera_recovered'
  | 'low_battery'
  | 'storage_pruned'
  | 'unauthorized_attempt'
  | 'inactivity_alert'
  | 'parcel_alert'
  | 'thermal_throttle'
  | 'schedule_armed'
  | 'schedule_disarmed';

export interface OfflineActivityEvent {
  id: string;
  type: OfflineEventType;
  timestamp: number;
  summary: string;
  synced: boolean;
}

export interface OfflineCumulativeStats {
  motionCount: number;
  acousticCount: number;
  tamperCount: number;
  aiFilteredCount: number;
  inactivityAlertsCount: number;
  parcelAlertsCount: number;
  segmentsSaved: number;
  timeLapseClipsSaved: number;
  recoveriesCount: number;
  storagePrunedCount: number;
  unauthorizedAttempts: number;
  lowBatteryEvents: number;
}

export interface OfflineSessionMeta {
  disconnectedSince: number | null;
  lastMonitorSeenAt: number | null;
  stats: OfflineCumulativeStats;
}

export interface OfflineSyncSummary {
  disconnectedAt: number | null;
  reconnectedAt: number;
  disconnectedDurationSec: number;
  motionCount: number;
  acousticCount: number;
  tamperCount: number;
  aiFilteredCount: number;
  inactivityAlertsCount: number;
  parcelAlertsCount?: number;
  segmentsSaved: number;
  timeLapseClipsSaved: number;
  recoveriesCount: number;
  storagePrunedCount: number;
  unauthorizedAttempts: number;
  pendingMediaCount?: number;
  pendingMediaBytes?: number;
  events: OfflineActivityEvent[];
}

export interface CameraTaskState {
  armed: boolean;
  wantRecording: boolean;
  wantTimeLapse: boolean;
  timeLapseIntervalSec: TimeLapseIntervalSec;
  timeLapseMode?: TimeLapseMode;
  patrolScheduleEnabled?: boolean;
  patrolStart?: string;
  patrolEnd?: string;
  wantMotionDetection: boolean;
  wantAcousticTrigger: boolean;
  wantTamperLock: boolean;
  quality: StreamQuality;
  facingMode: CameraFacing;
  micEnabled: boolean;
  segmentMinutes: RecordingSegmentMinutes;
  mirrorX?: boolean;
  flipY?: boolean;
  streamRotation?: StreamRotation;
  motionRecordTarget?: MotionRecordTarget;
  dualCameraEnabled?: boolean;
  dualCameraLayout?: DualCameraLayout;
  wifiBandPreference?: WifiBandPreference;
  preMotionMode?: PreMotionMode;
  updatedAt: number;
}

export interface DeviceIdentity {
  deviceId: string;
  deviceName: string;
  createdAt: number;
}

export interface TrustedCameraPeer {
  roomId: string;
  cameraDeviceId?: string;
  label: string;
  accessKey: string;
  fingerprint: string;
  pairedAt: number;
  lastConnectedAt: number | null;
  autoReconnect: boolean;
  manuallyDisconnected: boolean;
}

export interface TrustedControllerPeer {
  deviceId: string;
  label: string;
  fingerprint: string;
  pairedAt: number;
  lastSeenAt: number;
  revoked: boolean;
}

export interface RemotePolicyPayload {
  activePresetId?: DomainPresetId;
  presetModified?: boolean;
  quality?: StreamQuality;
  wifiBandPreference?: WifiBandPreference;
  storeForwardMode?: StoreForwardMode;
  preMotion?: Partial<PreMotionConfig>;
  parcelWatch?: Partial<ParcelWatchConfig>;
  thermalGuard?: Partial<ThermalGuardConfig>;
  segmentMinutes?: RecordingSegmentMinutes;
  maxVaultMB?: number;
  motionDetectionEnabled?: boolean;
  motionSensitivity?: MotionSensitivity;
  autoRecordOnMotion?: boolean;
  postMotionStopSec?: PostMotionStopSec;
  motionRecordTarget?: MotionRecordTarget;
  mirrorX?: boolean;
  flipY?: boolean;
  streamRotation?: StreamRotation;
  dualCamera?: Partial<DualCameraConfig>;
  micEnabled?: boolean;
  timeLapseEnabled?: boolean;
  timeLapseIntervalSec?: TimeLapseIntervalSec;
  timeLapseMode?: TimeLapseMode;
  patrolScheduleEnabled?: boolean;
  patrolStart?: string;
  patrolEnd?: string;
  armSchedule?: ArmScheduleConfig;
  motionZones?: NormalizedRect[];
  privacyMasks?: NormalizedRect[];
  acoustic?: Partial<AcousticConfig>;
  aiFilter?: Partial<AiFilterConfig>;
  tamper?: Partial<TamperConfig>;
  lowLight?: Partial<LowLightConfig>;
  beacon?: Partial<BeaconConfig>;
  inactivityWatch?: Partial<InactivityWatchConfig>;
}

export interface DisguiseSettings {
  pinHash: string;
  activePresetId: DomainPresetId;
  presetModified: boolean;
  securityAccentTheme?: SecurityAccentTheme;
  oledBrightness: number;
  colorTheme: 'amber' | 'emerald' | 'cyan' | 'red' | 'mono';
  dockStyle: 'apple_standby' | 'minimal_oled';
  clockOrientation: ClockOrientation;
  clockRotation: 0 | 90 | 180 | 270;
  is24Hour: boolean;
  showSeconds: boolean;
  showDate: boolean;
  powerSaverAutoDim: boolean;
  autoDimSeconds: number;
  // Expanded Clock component customization
  clockFont: ClockFontStyle;
  showAnalogDial: boolean;
  hourlyChime: boolean;
  tickStyle: ClockTickStyle;
  alarmSoundId: ClockSoundId;
  timerSoundId: ClockSoundId;
  soundVolume: number; // 0.1 .. 1.0
  snoozeMinutes: 1 | 5 | 10 | 15;
  vibrateOnAlert: boolean;
  timerAutoRepeat: boolean;
  // Surveillance settings
  motionDetectionEnabled: boolean;
  motionSensitivity: MotionSensitivity;
  autoRecordOnMotion: boolean;
  postMotionStopSec: PostMotionStopSec;
  motionRecordTarget: MotionRecordTarget;
  mirrorX: boolean;
  flipY: boolean;
  streamRotation: StreamRotation;
  dualCamera: DualCameraConfig;
  wifiBandPreference: WifiBandPreference;
  storeForwardMode: StoreForwardMode;
  preMotion: PreMotionConfig;
  parcelWatch: ParcelWatchConfig;
  thermalGuard: ThermalGuardConfig;
  nightVisionBoost: boolean;
  micEnabled: boolean;
  segmentMinutes: RecordingSegmentMinutes;
  maxVaultMB: number; // 0 = unlimited
  timeLapseEnabled: boolean;
  timeLapseIntervalSec: TimeLapseIntervalSec;
  timeLapseMode?: TimeLapseMode;
  patrolScheduleEnabled?: boolean;
  patrolStart?: string;
  patrolEnd?: string;
  strictTrustOnly: boolean;
  motionZones: NormalizedRect[];
  privacyMasks: NormalizedRect[];
  acoustic: AcousticConfig;
  aiFilter: AiFilterConfig;
  tamper: TamperConfig;
  lowLight: LowLightConfig;
  beacon: BeaconConfig;
  inactivityWatch: InactivityWatchConfig;
  armSchedule: ArmScheduleConfig;
  alerts: AlertNotificationConfig;
}

export interface DeviceTelemetry {
  activePresetId?: DomainPresetId;
  presetModified?: boolean;
  batteryLevel: number | null;
  isCharging: boolean | null;
  isRecordingLocally: boolean;
  recordingDurationSec: number;
  isTimeLapseActive?: boolean;
  timeLapseFrames?: number;
  timeLapseIntervalSec?: TimeLapseIntervalSec;
  timeLapseMode?: TimeLapseMode;
  patrolScheduleEnabled?: boolean;
  patrolStart?: string;
  patrolEnd?: string;
  cameraFacing: CameraFacing;
  cameraCount: number;
  hasTorch: boolean;
  isTorchOn: boolean;
  isSirenActive?: boolean;
  quality: StreamQuality;
  fps: number;
  wifiBandPreference?: WifiBandPreference;
  networkStats?: NetworkDiagnosticsSnapshot;
  hardwareTier?: DeviceHardwareTier;
  preMotionConfig?: PreMotionConfig;
  preMotionActiveSec?: number;
  preMotionBufferReady?: boolean;
  lastPreMotionHandoffSec?: number;
  lastPreMotionHandoffAt?: number;
  storeForwardMode?: StoreForwardMode;
  pendingSyncCount?: number;
  parcelWatch?: ParcelWatchConfig;
  thermalGuard?: ThermalGuardConfig;
  thermalStatus?: ThermalGuardStatus;
  motionDetected: boolean;
  motionDetectionEnabled: boolean;
  autoRecordOnMotion?: boolean;
  postMotionStopSec?: PostMotionStopSec;
  motionRecordTarget?: MotionRecordTarget;
  mirrorX?: boolean;
  flipY?: boolean;
  streamRotation?: StreamRotation;
  dualCamera?: DualCameraConfig;
  dualCameraNotice?: string | null;
  connectedMonitorsCount?: number;
  motionSensitivity?: MotionSensitivity;
  motionZones?: NormalizedRect[];
  privacyMasks?: NormalizedRect[];
  acousticEnabled?: boolean;
  acousticDb?: number;
  acousticBaselineDb?: number;
  acousticCalibrating?: boolean;
  acousticConfig?: AcousticConfig;
  aiFilterEnabled?: boolean;
  aiBackend?: 'webgpu' | 'cpu';
  aiAlertClasses?: AiObjectClass[];
  aiIgnoreLightingNoise?: boolean;
  lastAiDetection?: {label: string; confidence: number; timestamp: number} | null;
  tamperEnabled?: boolean;
  tamperTriggeredAt?: number | null;
  tamperConfig?: TamperConfig;
  bluetoothTetherName?: string | null;
  lowLightMode?: LowLightMode;
  lowLightStackingActive?: boolean;
  lowLightConfig?: LowLightConfig;
  ambientLightLevel?: number;
  lastBeaconCheck?: BeaconVerificationResult | null;
  beaconConfig?: BeaconConfig;
  inactivityWatch?: InactivityWatchConfig;
  lastHumanActivityAt?: number | null;
  armSchedule?: ArmScheduleConfig;
  micEnabled: boolean;
  pttActive?: boolean;
  segmentMinutes: RecordingSegmentMinutes;
  maxVaultMB?: number;
  recentMotionAt: number | null;
  cameraDeviceId?: string;
  fingerprint?: string;
  timestamp: number;
}

export type RemoteVaultActionKind =
  | 'trash'
  | 'restore'
  | 'delete_perm'
  | 'star'
  | 'note'
  | 'empty_trash'
  | 'restore_all';

export interface RemoteVaultItemMeta {
  id: string;
  timestamp: number;
  type: 'video' | 'snapshot';
  sizeBytes: number;
  durationSec?: number;
  source: 'camera_local' | 'controller_remote';
  filename: string;
  quality?: StreamQuality;
  motionTriggered?: boolean;
  acousticTriggered?: boolean;
  tamperTriggered?: boolean;
  detectedClass?: AiObjectClass | 'lighting_noise';
  isTimeLapse?: boolean;
  isPatrolSnapshot?: boolean;
  segmentIndex?: number;
  deletedAt?: number | null;
  isStarred?: boolean;
  note?: string;
  thumbnailDataUrl?: string;
  offlineCaptured?: boolean;
  syncedToMonitors?: boolean;
}

export type RemoteCommand = (
  | {type: 'START_LOCAL_RECORDING'}
  | {type: 'STOP_LOCAL_RECORDING'}
  | {type: 'START_TIMELAPSE'; intervalSec?: TimeLapseIntervalSec; mode?: TimeLapseMode}
  | {type: 'STOP_TIMELAPSE'}
  | {type: 'SET_TIMELAPSE_INTERVAL'; intervalSec: TimeLapseIntervalSec}
  | {type: 'CAPTURE_SNAPSHOT'}
  | {type: 'SWITCH_CAMERA'; facingMode?: CameraFacing}
  | {type: 'SET_STREAM_QUALITY'; quality: StreamQuality}
  | {type: 'TOGGLE_TORCH'; enabled: boolean}
  | {type: 'TOGGLE_MOTION_DETECTION'; enabled: boolean}
  | {type: 'TOGGLE_ACOUSTIC_TRIGGER'; enabled: boolean}
  | {type: 'CALIBRATE_ACOUSTIC_BASELINE'}
  | {type: 'TOGGLE_TAMPER_LOCK'; enabled: boolean}
  | {type: 'SET_LOW_LIGHT_MODE'; mode: LowLightMode}
  | {type: 'RUN_BEACON_CHECK'}
  | {type: 'TOGGLE_AI_FILTER'; enabled: boolean; alertClasses?: AiObjectClass[]}
  | {
      type: 'UPDATE_ZONES_AND_MASKS';
      motionZones: NormalizedRect[];
      privacyMasks: NormalizedRect[];
      parcelZones?: NormalizedRect[];
    }
  | {type: 'RESET_PARCEL_BASELINE'}
  | {type: 'TOGGLE_MIC'; enabled: boolean}
  | {type: 'PTT_STATE'; active: boolean}
  | {type: 'TRIGGER_ALERT_SOUND'}
  | {type: 'SET_SIREN_STATE'; enabled: boolean}
  | {type: 'SET_MIRROR_FLIP'; mirrorX: boolean; flipY: boolean}
  | {type: 'SET_STREAM_ORIENTATION'; rotation: StreamRotation}
  | {type: 'TOGGLE_DUAL_CAMERA'; enabled: boolean; layout?: DualCameraLayout}
  | {type: 'PLAY_VOICE_REPLY'; label: string; spokenText?: string; dataUrl?: string}
  | {type: 'APPLY_DOMAIN_PRESET'; presetId: DomainPresetId}
  | {type: 'SYNC_POLICY'; policy: RemotePolicyPayload}
  | {type: 'VAULT_LIST_REQ'; includeTrashed?: boolean}
  | {type: 'VAULT_STREAM_REQ'; itemId: string; reqId: string}
  | {type: 'VAULT_ACTION_REQ'; action: RemoteVaultActionKind; itemId?: string; note?: string}
  | {type: 'PENDING_SYNC_REQ'}
  | {type: 'MARK_SYNCED'; itemIds?: string[]; markAll?: boolean}
  | {type: 'ACK_OFFLINE_SYNC'; upToTimestamp: number}
  | {type: 'REQUEST_STATUS'}
) & {cmdId?: string};

export type RemoteResponse =
  | {type: 'COMMAND_ACK'; cmdId: string; commandType: string; ok: boolean; message?: string; timestamp: number}
  | {type: 'STATUS_UPDATE'; telemetry: DeviceTelemetry}
  | {type: 'SNAPSHOT_RESULT'; dataUrl: string; timestamp: number}
  | {type: 'RECORDING_STATE_CHANGED'; isRecording: boolean; durationSec: number}
  | {type: 'QUALITY_CHANGED'; quality: StreamQuality}
  | {type: 'POLICY_APPLIED'; timestamp: number}
  | {type: 'PRESET_APPLIED'; presetId: DomainPresetId; timestamp: number}
  | {
      type: 'ZONES_UPDATED';
      motionZones: NormalizedRect[];
      privacyMasks: NormalizedRect[];
      parcelZones?: NormalizedRect[];
    }
  | {type: 'MOTION_DETECTED'; event: MotionEvent}
  | {type: 'PARCEL_ALERT'; event: ParcelEvent}
  | {type: 'THERMAL_ALERT'; status: ThermalGuardStatus; timestamp: number}
  | {type: 'VOICE_REPLY_ACK'; label: string; ok: boolean; message?: string; timestamp: number}
  | {type: 'MOTION_RECORD_COMMAND'; action: 'start' | 'stop'; postMotionStopSec: PostMotionStopSec; timestamp: number}
  | {type: 'ACOUSTIC_ALERT'; event: AcousticEvent}
  | {
      type: 'ACOUSTIC_CALIBRATION_RESULT';
      ok: boolean;
      baselineDb: number;
      calibratedAt: number;
      message?: string;
    }
  | {type: 'TAMPER_ALERT'; event: TamperEvent}
  | {type: 'INACTIVITY_ALERT'; lastActivityAt: number; silentMinutes: number; timestamp: number}
  | {type: 'BEACON_RESULT'; result: BeaconVerificationResult}
  | {type: 'LOW_BATTERY_ALERT'; batteryLevel: number; isCharging: boolean; timestamp: number}
  | {type: 'VAULT_LIST_RES'; active: RemoteVaultItemMeta[]; trashed: RemoteVaultItemMeta[]; maxVaultMB: number; totalUsedMB: number}
  | {type: 'PENDING_SYNC_RES'; items: RemoteVaultItemMeta[]}
  | {type: 'VAULT_STREAM_CHUNK'; reqId: string; itemId: string; chunkIndex: number; totalChunks: number; mimeType: string; dataB64: string; durationSec?: number; filename?: string}
  | {type: 'VAULT_STREAM_ERR'; reqId: string; itemId: string; message: string}
  | {type: 'VAULT_ACTION_RES'; action: RemoteVaultActionKind; itemId?: string; ok: boolean; message?: string}
  | {type: 'SYNC_OFFLINE_REPORT'; report: OfflineSyncSummary}
  | {type: 'RECOVERY_NOTICE'; message: string; timestamp: number}
  | {type: 'TRUST_REJECTED'; reason: string}
  | {type: 'ERROR_NOTICE'; message: string};

export interface SavedRecording {
  id: string;
  timestamp: number;
  type: 'video' | 'snapshot';
  dataUrl?: string;
  thumbnailDataUrl?: string;
  blob?: Blob;
  sizeBytes: number;
  durationSec?: number;
  source: 'camera_local' | 'controller_remote';
  filename: string;
  quality?: StreamQuality;
  motionTriggered?: boolean;
  acousticTriggered?: boolean;
  tamperTriggered?: boolean;
  parcelTriggered?: boolean;
  preMotionIncluded?: boolean;
  preMotionSec?: number;
  offlineCaptured?: boolean;
  syncedToMonitors?: boolean;
  detectedClass?: AiObjectClass | 'lighting_noise';
  isTimeLapse?: boolean;
  isPatrolSnapshot?: boolean;
  segmentIndex?: number;
  deletedAt?: number | null;
  isStarred?: boolean;
  note?: string;
}

export interface OnboardingChecklistState {
  completedSteps: string[];
  dismissed: boolean;
  updatedAt: number;
}

