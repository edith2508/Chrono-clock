import React, {useEffect, useRef, useState} from 'react';
import QRCode from 'qrcode';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BatteryCharging,
  Camera,
  Check,
  Clock,
  Copy,
  EyeOff,
  Flashlight,
  FolderLock,
  HardDrive,
  Lock,
  Mic,
  MicOff,
  MoonStar,
  Play,
  QrCode,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Square,
  SwitchCamera,
  Trash2,
  UserCheck,
  UserX,
  Eye,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  CameraHardwareStatus,
  CameraHealthTelemetry,
  CameraLifecycleState,
  CameraPolicy,
  ConnectionLinkPhase,
  SecurityEventEntry,
  TrustedMonitorPeer,
} from '../core/types';
import {
  copyTextSafely,
  getNativeCapabilitiesSnapshot,
  getPlatformCapabilities,
  NativeCapabilitiesSnapshot,
} from '../core/platform';
import {encodeQuickPairToken} from '../core/pairingCodec';
import {SlideToSiren} from './SlideToSiren';
import {PolicyForm} from './PolicyForm';
import {ZoneMaskEditor} from './ZoneMaskEditor';
import {QrCameraScanner} from './QrCameraScanner';

interface CameraDeviceViewProps {
  roomId: string;
  accessKey: string;
  policy: CameraPolicy;
  health: CameraHealthTelemetry;
  trustedMonitors: TrustedMonitorPeer[];
  isCameraActive: boolean;
  hardwareStatus: CameraHardwareStatus;
  contentionNotice: string | null;
  previewStream: MediaStream | null;
  relayConnected: boolean;
  linkPhase: ConnectionLinkPhase;
  torchOn: boolean;
  sirenActive: boolean;
  isRecording: boolean;
  recordingDurationSec: number;
  postMotionRemainingSec: number | null;
  motionDetected: boolean;
  soundDetected: boolean;
  tamperDetected: boolean;
  securityEvents: SecurityEventEntry[];
  activeTalkHolder: {monitorId: string; monitorName: string; acquiredAt: number} | null;
  autoDisguiseCountdownSec: number | null;
  batteryUnrestricted: boolean | null;
  onRequestBatteryExemption: () => Promise<boolean>;
  onCancelAutoDisguise: () => void;
  onStartCamera: () => Promise<void>;
  onStopCamera: () => Promise<void>;
  onUpdatePolicy: (patch: Partial<CameraPolicy>) => void;
  onToggleManualRec: () => Promise<void>;
  onCaptureSnapshot: () => Promise<string | undefined>;
  onToggleTorch: () => Promise<boolean>;
  onToggleSiren: () => void;
  onTriggerMotionTest: () => void;
  onTriggerTheftTest: () => void;
  onRevokeMonitor: (id: string, revoked: boolean) => void;
  onDeleteMonitor: (id: string) => void;
  onAcceptDirectQrOffer?: (
    offerStr: string
  ) => Promise<{ok: boolean; answerPayload?: string; error?: string}>;
  onForceRecoverHardware: () => void;
  onUnlockAudio: () => void;
  onReconnectRelay: () => void;
  onOpenVault: () => void;
  onBackToHub: () => void;
  onLockToClock: () => void;
  onStealthBlackout: () => void;
}

const LIFECYCLE_BADGE: Record<CameraLifecycleState, {label: string; cls: string}> = {
  off: {label: 'Standby Off', cls: 'bg-zinc-800 text-zinc-400 border border-white/10'},
  starting: {label: 'Starting Optics', cls: 'bg-amber-500/20 text-amber-300 border border-amber-500/40'},
  standby_disarmed: {label: 'Disarmed', cls: 'bg-zinc-800 text-zinc-300 border border-white/15'},
  standby_armed: {label: 'Standby Armed', cls: 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35'},
  streaming: {label: 'Streaming Live', cls: 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'},
  recording: {label: 'Recording Active', cls: 'bg-rose-600/25 text-rose-200 border border-rose-500/50'},
  screen_off_native: {label: 'Screen-Off Native', cls: 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'},
  recovering: {label: 'Recovering Hardware', cls: 'bg-amber-500/20 text-amber-300 border border-amber-500/45'},
  stopping: {label: 'Stopping...', cls: 'bg-zinc-800 text-zinc-400 border border-white/10'},
};

const LINK_PHASE_LABEL: Record<ConnectionLinkPhase, string> = {
  idle: 'Standby Offline',
  relay_connecting: 'Connecting to Relay...',
  waiting_peer: 'Relay Online · Ready for Monitor',
  negotiating: 'Negotiating Encrypted P2P...',
  connected: 'E2EE Streaming Active',
  recovering: 'Recovering Relay Signal...',
  error: 'Signal Interrupted',
};

export const CameraDeviceView: React.FC<CameraDeviceViewProps> = ({
  roomId,
  accessKey,
  policy,
  health,
  trustedMonitors,
  isCameraActive,
  hardwareStatus,
  contentionNotice,
  previewStream,
  relayConnected,
  linkPhase,
  torchOn,
  sirenActive,
  isRecording,
  recordingDurationSec,
  postMotionRemainingSec,
  motionDetected,
  soundDetected,
  tamperDetected,
  securityEvents,
  activeTalkHolder,
  autoDisguiseCountdownSec,
  batteryUnrestricted,
  onRequestBatteryExemption,
  onCancelAutoDisguise,
  onStartCamera,
  onStopCamera,
  onUpdatePolicy,
  onToggleManualRec,
  onCaptureSnapshot,
  onToggleTorch,
  onToggleSiren,
  onTriggerMotionTest,
  onTriggerTheftTest,
  onRevokeMonitor,
  onDeleteMonitor,
  onAcceptDirectQrOffer,
  onForceRecoverHardware,
  onUnlockAudio,
  onReconnectRelay,
  onOpenVault,
  onBackToHub,
  onLockToClock,
  onStealthBlackout,
}) => {
  const caps = getPlatformCapabilities();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedId, setCopiedId] = useState(false);
  const [showZones, setShowZones] = useState(false);
  const [activeTab, setActiveTab] = useState<'policy' | 'pairing'>('policy');
  const [directOfferInput, setDirectOfferInput] = useState('');
  const [directAnswerOut, setDirectAnswerOut] = useState('');
  const [directAnswerQr, setDirectAnswerQr] = useState('');
  const [directErr, setDirectErr] = useState('');
  const [directBusy, setDirectBusy] = useState(false);
  const [confirmStopRec, setConfirmStopRec] = useState(false);
  const [confirmDeleteMonitorId, setConfirmDeleteMonitorId] = useState<string | null>(null);
  const [nativeInfo, setNativeInfo] = useState<NativeCapabilitiesSnapshot | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (caps.runtime === 'apk') {
      void getNativeCapabilitiesSnapshot().then((snap) => {
        if (snap) setNativeInfo(snap);
      });
    }
  }, [caps.runtime]);

  useEffect(() => {
    if (videoRef.current && previewStream) {
      if (videoRef.current.srcObject !== previewStream) {
        videoRef.current.srcObject = previewStream;
      }
      void videoRef.current.play().catch(() => {});
    }
  }, [previewStream]);

  useEffect(() => {
    const payload = encodeQuickPairToken({
      roomId,
      accessKey,
      pin: policy.allowQuickPinPairing ? policy.offlinePin : undefined,
      name: policy.cameraName,
    });
    QRCode.toDataURL(payload, {
      margin: 1,
      width: 240,
      color: {dark: '#f4f4f5', light: '#0a0c10'},
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [accessKey, policy.allowQuickPinPairing, policy.cameraName, policy.offlinePin, roomId]);

  const copyPayload = async () => {
    const payload = encodeQuickPairToken({
      roomId,
      accessKey,
      pin: policy.allowQuickPinPairing ? policy.offlinePin : undefined,
      name: policy.cameraName,
    });
    const ok = await copyTextSafely(payload);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    }
  };

  const handleDirectOfferToken = async (rawToken: string) => {
    if (!onAcceptDirectQrOffer) return;
    setDirectErr('');
    if (!isCameraActive) {
      setDirectErr('Turn On Camera Unit before accepting a Direct Offline Offer.');
      return;
    }
    setDirectBusy(true);
    const res = await onAcceptDirectQrOffer(rawToken);
    setDirectBusy(false);
    if (!res.ok || !res.answerPayload) {
      setDirectErr(res.error || 'Could not process Monitor Direct Offer.');
      return;
    }
    setDirectAnswerOut(res.answerPayload);
    QRCode.toDataURL(res.answerPayload, {
      width: 240,
      margin: 1,
      color: {dark: '#f4f4f5', light: '#0a0c10'},
    })
      .then(setDirectAnswerQr)
      .catch(() => {});
  };

  const lifecycleMeta = LIFECYCLE_BADGE[health.lifecycleState] || LIFECYCLE_BADGE.off;

  return (
    <div className="sec-cmd min-h-dvh w-full safe-pb pb-10">
      {/* Compact Sticky Header */}
      <header className="sticky top-0 z-30 bg-[#050608]/95 backdrop-blur-md border-b border-white/10 px-3 sm:px-5 py-2.5 safe-pt">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackToHub}
              className="p-2 rounded-xl sc-card text-zinc-300 hover:text-white shrink-0"
              title="Back to Security Hub"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-zinc-100 truncate">
                  {policy.cameraName}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase whitespace-nowrap ${lifecycleMeta.cls}`}
                >
                  {lifecycleMeta.label}
                </span>
              </div>
              <div className="text-[11px] text-zinc-400 sc-mono truncate">
                ID {roomId} · {policy.allowQuickPinPairing ? `PIN ${policy.offlinePin}` : 'PIN Off'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onOpenVault}
              className="px-2.5 sm:px-3 py-2 rounded-xl sc-card text-xs font-semibold text-zinc-200 hover:border-amber-500/45 flex items-center gap-1.5"
            >
              <FolderLock className="w-3.5 h-3.5 text-amber-400" />
              <span>Vault</span>
              <span className="sc-mono text-zinc-400">({health.vaultItemCount})</span>
            </button>
            <button
              type="button"
              onClick={onStealthBlackout}
              className="px-2.5 sm:px-3 py-2 rounded-xl sc-card text-xs font-semibold text-amber-300 flex items-center gap-1.5"
              title="OLED Blackout Display"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Stealth OLED</span>
            </button>
            <button
              type="button"
              onClick={onLockToClock}
              className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Clock</span>
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto p-3 sm:p-5 space-y-3.5">
        {!caps.isSecureContext && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-start gap-2.5 text-xs text-rose-200">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">HTTPS Required for Camera &amp; Encryption</div>
              <div className="opacity-90 mt-0.5">
                Browsers block camera hardware and encryption on plain HTTP addresses. Open via{' '}
                <strong className="text-white">HTTPS</strong> (or <code className="sc-mono">localhost</code>).
              </div>
            </div>
          </div>
        )}

        {nativeInfo?.webViewMajorVersion !== null &&
          nativeInfo?.webViewMajorVersion !== undefined &&
          nativeInfo.webViewMajorVersion > 0 &&
          nativeInfo.webViewMajorVersion < 111 && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/45 flex items-start gap-2.5 text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  Outdated Android System WebView (v{nativeInfo.webViewMajorVersion})
                </div>
                <div className="opacity-90 mt-0.5">
                  Android {nativeInfo.androidRelease || '7–9'} detected with an older WebView engine. Update{' '}
                  <strong className="text-white">Android System WebView</strong> in Google Play Store for full layout, video, and QR performance.
                </div>
              </div>
            </div>
          )}

        {/* Connection Lifecycle & Runtime Status Strip */}
        <div className="p-3 rounded-xl sc-panel flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 text-xs min-w-0">
            {relayConnected ? (
              <Wifi className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <div className="min-w-0">
              <span className="font-bold text-zinc-100">
                {isCameraActive ? LINK_PHASE_LABEL[linkPhase] : 'Camera Standby Offline'}
              </span>
              <span className="text-zinc-400 ml-2 sc-mono text-[11px]">
                {health.scheduleArmedNow ? '· Guard Armed' : '· Standby'}
                {health.connectedMonitorsCount > 0
                  ? ` · ${health.connectedMonitorsCount} Monitor(s)`
                  : ''}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isCameraActive &&
              hardwareStatus !== 'streaming' &&
              hardwareStatus !== 'screen_off_native' && (
                <button
                  type="button"
                  onClick={onForceRecoverHardware}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Recover Lens
                </button>
              )}
            {isCameraActive && !relayConnected && (
              <button
                type="button"
                onClick={onReconnectRelay}
                className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/45 text-amber-300 text-xs font-bold flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Reconnect Relay
              </button>
            )}
          </div>
        </div>

        {/* Honest Platform & Screen-Off Capability Strip */}
        {!caps.supportsScreenOffCamera ? (
          <div className="p-3 rounded-xl sc-card border-amber-500/30 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div className="p-1.5 rounded-lg sc-well text-zinc-400 shrink-0">
                <Lock className="w-4 h-4 text-amber-400" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2 font-semibold text-zinc-200">
                  <span>Screen-Off Hardware Recording</span>
                  <span className="px-1.5 py-0.5 rounded bg-zinc-800 border border-amber-500/35 text-[10px] font-bold uppercase text-amber-300">
                    APK Only · Disabled in Browser
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                  Browsers pause camera hardware when locked with the side power button. Use{' '}
                  <strong className="text-amber-300">Stealth OLED</strong> to black out the screen while keeping the camera running, or install the Android APK.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onStealthBlackout}
              className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-bold flex items-center gap-1.5 shrink-0"
            >
              <EyeOff className="w-3.5 h-3.5" /> Stealth OLED
            </button>
          </div>
        ) : (
          <div className="p-3 rounded-xl sc-card border-emerald-500/30 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2 font-semibold text-zinc-100">
                  <span>Android Background Screen-Off Service</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                      policy.allowScreenOffNativeCapture
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {policy.allowScreenOffNativeCapture ? 'Armed for Power-Button Off' : 'Disabled in Policy'}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Pressing the side power button hands off cleanly to CameraGuardianService and imports MP4 clips on unlock.
                </p>
              </div>
            </div>
            {batteryUnrestricted === false && (
              <button
                type="button"
                onClick={() => void onRequestBatteryExemption()}
                className="px-3 py-2 rounded-xl bg-amber-500 text-zinc-950 text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                <BatteryCharging className="w-3.5 h-3.5" /> Allow Unrestricted Battery
              </button>
            )}
          </div>
        )}

        {/* Active Incoming Intercom Speaker Notice */}
        {isCameraActive && activeTalkHolder && (
          <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/45 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-200">
            <div className="flex items-center gap-2 font-semibold">
              <Volume2 className="w-4 h-4 text-emerald-400 animate-pulse" />
              <span>
                Incoming Intercom Audio:{' '}
                <strong className="text-white">{activeTalkHolder.monitorName}</strong> is speaking
                live on this device.
              </span>
            </div>
            <button
              type="button"
              onClick={onUnlockAudio}
              className="px-3 py-1 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-bold"
            >
              Ensure Speaker Unmuted
            </button>
          </div>
        )}

        {/* Auto-Disguise Countdown Grace Notice */}
        {isCameraActive && autoDisguiseCountdownSec !== null && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
              <Clock className="w-4 h-4 text-amber-400 animate-pulse" />
              <span>
                Auto-Disguise active: Locking screen back into Bedside Clock in{' '}
                <strong className="sc-mono text-white">{autoDisguiseCountdownSec}s</strong> while
                camera runs silently.
              </span>
            </div>
            <button
              type="button"
              onClick={onCancelAutoDisguise}
              className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold"
            >
              Keep Screen Open
            </button>
          </div>
        )}

        {/* Hardware App Contention Recovery Notice */}
        {hardwareStatus === 'paused_contention' && contentionNotice && (
          <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/45 flex items-center gap-3 text-xs text-amber-200">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <div className="font-bold">OS Hardware Conflict Safely Handled</div>
              <div className="text-amber-300/90 mt-0.5">{contentionNotice}</div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
          {/* LEFT COLUMN: Viewfinder + Power + Quick Hardware Controls */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl sc-card overflow-hidden">
              <div className="relative aspect-video bg-[#040507] flex items-center justify-center">
                {isCameraActive && previewStream ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center space-y-3 p-6">
                    <div className="w-14 h-14 mx-auto rounded-2xl sc-well flex items-center justify-center text-zinc-500">
                      <Camera className="w-7 h-7" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-zinc-200">
                        Autonomous Camera Ready
                      </div>
                      <div className="text-xs text-zinc-400 mt-1 max-w-sm">
                        Works standalone with motion recording &amp; schedules or linked with trusted
                        Monitors.
                      </div>
                    </div>
                  </div>
                )}

                {/* Privacy Shutter Active Overlay */}
                {isCameraActive && policy.privacyMode && (
                  <div className="absolute inset-0 bg-[#050608]/95 flex flex-col items-center justify-center gap-2.5 p-4 text-center z-10">
                    <EyeOff className="w-7 h-7 text-amber-400" />
                    <div className="text-xs font-bold text-zinc-100">Privacy Shutter Active</div>
                    <p className="text-[11px] text-zinc-400 max-w-xs">
                      Video &amp; microphone muted to all monitors while staying standby-linked.
                    </p>
                    <button
                      type="button"
                      onClick={() => onUpdatePolicy({privacyMode: false})}
                      className="px-4 py-2 rounded-xl bg-amber-500 text-zinc-950 text-xs font-bold"
                    >
                      Resume Camera Optics
                    </button>
                  </div>
                )}

                {/* HUD Overlay Badges */}
                {isCameraActive && (
                  <>
                    <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5 z-20">
                      <span className="px-2 py-1 rounded-lg bg-black/75 border border-zinc-700 text-[11px] font-bold sc-mono text-zinc-200 flex items-center gap-1.5">
                        <Radio className="w-3 h-3 text-emerald-400 animate-pulse" />
                        {health.actualWidth}×{health.actualHeight} · {health.fps}fps
                      </span>
                      <span
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold sc-mono uppercase ${
                          health.scheduleArmedNow
                            ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                            : 'bg-zinc-900/85 border border-zinc-700 text-zinc-400'
                        }`}
                      >
                        {policy.armStatus === 'disarmed'
                          ? 'Disarmed'
                          : health.scheduleArmedNow
                            ? `Armed · Motion ${health.motionScore ?? 0}%`
                            : 'Sched Standby'}
                      </span>
                      {motionDetected && (
                        <span className="px-2 py-1 rounded-lg bg-amber-500 text-zinc-950 text-[10px] font-extrabold uppercase">
                          Motion
                        </span>
                      )}
                      {soundDetected && (
                        <span className="px-2 py-1 rounded-lg bg-amber-400 text-zinc-950 text-[10px] font-extrabold uppercase">
                          Sound
                        </span>
                      )}
                      {tamperDetected && (
                        <span className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-extrabold uppercase">
                          Tamper
                        </span>
                      )}
                    </div>

                    {isRecording && (
                      <div className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold sc-mono flex items-center gap-1.5 shadow-lg z-20">
                        <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                        REC {recordingDurationSec}s
                        {postMotionRemainingSec !== null && ` (+${postMotionRemainingSec}s)`}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Camera Master Power + Below-Feed Quick Controls */}
              <div className="p-3.5 sm:p-4 space-y-3 bg-[#0a0c10]">
                <div className="flex flex-wrap items-center gap-2">
                  {!isCameraActive ? (
                    <button
                      type="button"
                      onClick={() => void onStartCamera()}
                      className="flex-1 min-w-[180px] h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/15"
                    >
                      <Play className="w-4 h-4 fill-current" /> Turn On Camera Unit
                    </button>
                  ) : confirmStopRec ? (
                    <div className="flex-1 min-w-[200px] flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmStopRec(false);
                          void onStopCamera();
                        }}
                        className="flex-1 h-11 rounded-xl bg-rose-600 text-white text-xs font-extrabold uppercase tracking-wider px-3"
                      >
                        Stop Recording &amp; Off
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmStopRec(false)}
                        className="h-11 px-3 rounded-xl sc-panel text-xs font-semibold text-zinc-200"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (isRecording) {
                          setConfirmStopRec(true);
                        } else {
                          void onStopCamera();
                        }
                      }}
                      className="flex-1 min-w-[180px] h-11 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/50 text-rose-300 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" /> Turn Off Camera Unit
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={!isCameraActive}
                    onClick={() => void onToggleManualRec()}
                    className={`px-3.5 h-11 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                      !isCameraActive
                        ? 'sc-btn-shadow-off'
                        : isRecording
                          ? 'bg-rose-600 text-white'
                          : 'sc-panel hover:border-amber-500/45 text-zinc-200'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5" /> {isRecording ? 'Stop Rec' : 'Record'}
                  </button>

                  <button
                    type="button"
                    disabled={!isCameraActive}
                    onClick={() => void onCaptureSnapshot()}
                    className={`px-3.5 h-11 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                      !isCameraActive
                        ? 'sc-btn-shadow-off'
                        : 'sc-panel hover:border-amber-500/45 text-zinc-200'
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5 text-amber-400" /> Snap
                  </button>
                </div>

                {/* Quick Hardware Row */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <button
                    type="button"
                    disabled={!isCameraActive}
                    onClick={() =>
                      onUpdatePolicy({
                        lens: policy.lens === 'environment' ? 'user' : 'environment',
                      })
                    }
                    className={`h-11 rounded-xl px-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      !isCameraActive
                        ? 'sc-btn-shadow-off'
                        : 'sc-panel hover:border-white/25 text-zinc-200'
                    }`}
                  >
                    <SwitchCamera className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">{policy.lens === 'environment' ? 'Rear Lens' : 'Front Lens'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isCameraActive || !health.hasTorch}
                    onClick={() => void onToggleTorch()}
                    className={`h-11 rounded-xl px-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      !isCameraActive || !health.hasTorch
                        ? 'sc-btn-shadow-off'
                        : torchOn
                          ? 'bg-amber-500 text-zinc-950 font-bold'
                          : 'sc-panel text-zinc-200'
                    }`}
                  >
                    <Flashlight className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Torch {torchOn ? 'On' : 'Off'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdatePolicy({micEnabled: !policy.micEnabled})}
                    className={`h-11 rounded-xl px-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      policy.micEnabled
                        ? 'bg-emerald-500/20 border border-emerald-400/45 text-emerald-300'
                        : 'sc-btn-shadow-off'
                    }`}
                  >
                    {policy.micEnabled ? (
                      <Mic className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">Mic {policy.micEnabled ? 'On' : 'Off'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePolicy({
                        nightBoost: policy.nightBoost === 'auto' ? 'off' : 'auto',
                      })
                    }
                    className={`h-11 rounded-xl px-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      policy.nightBoost === 'auto'
                        ? 'bg-amber-500/20 border border-amber-500/45 text-amber-300'
                        : 'sc-btn-shadow-off'
                    }`}
                  >
                    <MoonStar className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Night {policy.nightBoost === 'auto' ? 'Auto' : 'Off'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdatePolicy({privacyMode: !policy.privacyMode})}
                    className={`col-span-2 sm:col-span-1 h-11 rounded-xl px-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      policy.privacyMode
                        ? 'bg-amber-500 text-zinc-950 font-bold'
                        : 'sc-panel text-zinc-200 hover:border-white/25'
                    }`}
                  >
                    {policy.privacyMode ? (
                      <EyeOff className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Eye className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <span className="truncate">{policy.privacyMode ? 'Privacy On' : 'Privacy'}</span>
                  </button>
                </div>

                <SlideToSiren
                  active={sirenActive}
                  disabled={!isCameraActive}
                  onActivate={onToggleSiren}
                  onSilence={onToggleSiren}
                />
              </div>
            </div>

            {/* Live Health Diagnostics Summary */}
            <div className="p-4 rounded-2xl sc-panel grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                  <BatteryCharging className="w-3 h-3 text-emerald-400" /> Battery
                </div>
                <div className="text-sm font-bold sc-mono text-zinc-100 mt-0.5 tabular-nums">
                  {health.batteryPct !== null ? `${health.batteryPct}%` : 'AC / Web'}{' '}
                  {health.isCharging ? '⚡' : ''}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                  <HardDrive className="w-3 h-3 text-amber-400" /> Vault Usage
                </div>
                <div className="text-sm font-bold sc-mono text-zinc-100 mt-0.5 tabular-nums">
                  {health.storageUsedMB} MB ({health.vaultItemCount} files)
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                  <Activity className="w-3 h-3 text-amber-400" /> Monitors
                </div>
                <div className="text-sm font-bold sc-mono text-zinc-100 mt-0.5 tabular-nums">
                  {health.connectedMonitorsCount} Linked
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-400" /> Runtime
                </div>
                <div className="text-sm font-bold sc-mono text-zinc-100 mt-0.5">
                  {caps.runtime === 'apk' ? 'Android APK' : 'Browser'}
                </div>
              </div>
            </div>

            {/* On-Device Recent Security Activity Log */}
            {securityEvents.length > 0 && (
              <div className="p-4 rounded-2xl sc-panel space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  Recent Camera Activity ({securityEvents.length})
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                  {securityEvents.slice(0, 12).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg sc-well text-[11px]"
                    >
                      <span
                        className={`font-medium truncate ${
                          ev.kind === 'theft' || ev.kind === 'tamper'
                            ? 'text-rose-300'
                            : ev.kind === 'motion' || ev.kind === 'sound'
                              ? 'text-amber-300'
                              : 'text-zinc-200'
                        }`}
                      >
                        {ev.message}
                      </span>
                      <span className="text-[10px] sc-mono text-zinc-500 shrink-0 tabular-nums">
                        {new Date(ev.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Policy & Zones | Pair Monitor */}
          <div className="lg:col-span-5 space-y-4">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl sc-well">
              {(
                [
                  {id: 'policy', label: 'Policy & Zones'},
                  {id: 'pairing', label: 'Pair Monitor'},
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                    activeTab === t.id
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {activeTab === 'pairing' && (
              <div className="space-y-4">
                {/* Quick Connect (QR + 6-Digit PIN + ID/Key) */}
                <div className="p-4 rounded-2xl sc-card space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                        Quick Connect (Wi-Fi / Mobile Data)
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Scan this QR or enter the 6-digit PIN on any Monitor device. Auto-upgrades to local LAN P2P when on the same Wi-Fi.
                      </p>
                    </div>
                    <QrCode className="w-5 h-5 text-amber-400 shrink-0" />
                  </div>

                  {/* Unified 6-Digit Connect PIN Box */}
                  <div className="p-3.5 rounded-xl sc-well flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                        Quick Connect PIN
                      </div>
                      <div className="text-2xl font-extrabold sc-mono tracking-[0.25em] text-amber-300 mt-0.5">
                        {policy.allowQuickPinPairing ? policy.offlinePin : 'OFF'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePolicy({allowQuickPinPairing: !policy.allowQuickPinPairing})
                        }
                        className={`px-2.5 py-2 rounded-lg text-[11px] font-semibold border ${
                          policy.allowQuickPinPairing
                            ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                            : 'sc-panel text-zinc-400'
                        }`}
                      >
                        {policy.allowQuickPinPairing ? 'Enabled' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        disabled={!policy.allowQuickPinPairing}
                        onClick={() =>
                          onUpdatePolicy({
                            offlinePin: String(Math.floor(100000 + Math.random() * 899999)),
                          })
                        }
                        className="px-3 py-2 rounded-lg sc-panel text-xs font-semibold text-zinc-200 flex items-center gap-1.5 hover:border-amber-500/45 disabled:opacity-40"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> New
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    {qrDataUrl && (
                      <img
                        src={qrDataUrl}
                        alt="Camera Pairing QR"
                        className="w-36 h-36 rounded-xl border border-white/15 shrink-0"
                      />
                    )}
                    <div className="w-full space-y-2 text-xs">
                      <div className="p-2.5 rounded-xl sc-well">
                        <div className="text-[10px] text-zinc-400 uppercase">Camera ID</div>
                        <div className="sc-mono font-bold text-zinc-100">{roomId}</div>
                      </div>
                      <div className="p-2.5 rounded-xl sc-well">
                        <div className="text-[10px] text-zinc-400 uppercase">Encryption Key</div>
                        <div className="sc-mono font-bold text-zinc-100 break-all">
                          {accessKey}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyPayload()}
                        className="w-full py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 font-semibold flex items-center justify-center gap-1.5"
                      >
                        {copiedId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId ? 'Pairing Payload Copied' : 'Copy Pairing Code'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Direct Offline (Zero Internet / Hotspot) Handshake */}
                {onAcceptDirectQrOffer && (
                  <div className="p-4 rounded-2xl sc-panel space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                          Offline Direct (Zero Internet / Hotspot)
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          On Monitor choose <strong>Offline Direct</strong>, then scan its Offer QR here and show the generated Answer QR back to the Monitor.
                        </p>
                      </div>
                      <WifiOff className="w-5 h-5 text-emerald-400 shrink-0" />
                    </div>

                    <QrCameraScanner
                      buttonLabel={
                        isCameraActive
                          ? 'Scan Monitor Offer QR'
                          : 'Turn On Camera Unit First to Scan Offer'
                      }
                      onScan={async (rawToken) => {
                        setDirectOfferInput(rawToken);
                        await handleDirectOfferToken(rawToken);
                      }}
                    />

                    <textarea
                      rows={2}
                      value={directOfferInput}
                      onChange={(e) => setDirectOfferInput(e.target.value)}
                      placeholder="Or paste Monitor Direct Offer code (CC2O:...)"
                      className="w-full px-3 py-2 rounded-xl sc-well text-[11px] sc-mono text-zinc-200 placeholder:text-zinc-500"
                    />
                    <button
                      type="button"
                      disabled={!isCameraActive || !directOfferInput.trim() || directBusy}
                      onClick={() => void handleDirectOfferToken(directOfferInput)}
                      className="w-full py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/45 text-emerald-300 text-xs font-bold disabled:opacity-45"
                    >
                      {directBusy
                        ? 'Processing Offer...'
                        : isCameraActive
                          ? 'Generate Direct Answer QR'
                          : 'Turn On Camera Unit First'}
                    </button>

                    {directErr && <div className="text-[11px] text-rose-400">{directErr}</div>}

                    {directAnswerOut && (
                      <div className="flex flex-col sm:flex-row items-center gap-3 p-3 rounded-xl sc-well">
                        {directAnswerQr && (
                          <img
                            src={directAnswerQr}
                            alt="Answer QR"
                            className="w-32 h-32 rounded-lg shrink-0"
                          />
                        )}
                        <div className="space-y-2 text-[11px] text-zinc-300 text-center sm:text-left">
                          <div>Show this Answer QR to your Monitor device&apos;s Step 2 scanner.</div>
                          <button
                            type="button"
                            onClick={() => void copyTextSafely(directAnswerOut)}
                            className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Copy className="w-3 h-3" /> Copy Answer Text
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Trusted Monitors List */}
                <div className="p-4 rounded-2xl sc-panel space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                    Trusted Monitors ({trustedMonitors.length})
                  </div>
                  {trustedMonitors.length === 0 ? (
                    <div className="text-xs text-zinc-500">
                      No monitors paired yet. Any monitor connecting with your QR/PIN is saved
                      here for instant future reconnects.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {trustedMonitors.map((m) => (
                        <div
                          key={m.monitorId}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl sc-well"
                        >
                          <div>
                            <div className="text-xs font-semibold text-zinc-100">{m.label}</div>
                            <div className="text-[10px] text-zinc-400 sc-mono">
                              Last seen: {new Date(m.lastSeenAt).toLocaleDateString()} ·{' '}
                              {m.revoked ? 'REVOKED' : 'TRUSTED'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onRevokeMonitor(m.monitorId, !m.revoked)}
                              className={`p-2 rounded-lg border text-xs ${
                                m.revoked
                                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                                  : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                              }`}
                              title={m.revoked ? 'Restore Trust' : 'Revoke Access'}
                            >
                              {m.revoked ? (
                                <UserCheck className="w-3.5 h-3.5" />
                              ) : (
                                <UserX className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {confirmDeleteMonitorId === m.monitorId ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteMonitorId(null);
                                    onDeleteMonitor(m.monitorId);
                                  }}
                                  className="px-2 py-1.5 rounded-lg bg-rose-600 text-white text-[10px] font-bold"
                                >
                                  Remove?
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteMonitorId(null)}
                                  className="px-2 py-1.5 rounded-lg sc-panel text-[10px] text-zinc-300"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMonitorId(m.monitorId)}
                                className="p-2 rounded-lg sc-panel text-zinc-400 hover:text-rose-400"
                                title="Remove completely"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'policy' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!isCameraActive}
                    onClick={onTriggerMotionTest}
                    className={`py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      !isCameraActive
                        ? 'sc-btn-shadow-off'
                        : 'sc-card hover:border-amber-500/45 text-amber-300'
                    }`}
                  >
                    <Activity className="w-4 h-4" /> Test Motion
                  </button>
                  <button
                    type="button"
                    disabled={!isCameraActive}
                    onClick={onTriggerTheftTest}
                    className={`py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      !isCameraActive
                        ? 'sc-btn-shadow-off'
                        : 'sc-card hover:border-rose-500/45 text-rose-300'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4" /> Test Anti-Theft
                  </button>
                </div>
                <PolicyForm
                  policy={policy}
                  targetRuntime={caps.runtime}
                  onPatch={onUpdatePolicy}
                  onOpenZones={() => setShowZones(true)}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {showZones && (
        <ZoneMaskEditor
          motionZones={policy.motionZones}
          privacyMasks={policy.privacyMasks}
          stream={previewStream}
          onSave={(motionZones, privacyMasks) => onUpdatePolicy({motionZones, privacyMasks})}
          onClose={() => setShowZones(false)}
        />
      )}
    </div>
  );
};
