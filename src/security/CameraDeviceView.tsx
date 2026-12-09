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
  HardDrive,
  Mic,
  MicOff,
  MoonStar,
  Play,
  QrCode,
  Radio,
  RefreshCw,
  Scan,
  ShieldCheck,
  Square,
  SwitchCamera,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import {CameraPolicy, TrustedMonitorPeer} from '../core/types';
import {SlideToSiren} from './SlideToSiren';
import {PolicyForm} from './PolicyForm';
import {ZoneMaskEditor} from './ZoneMaskEditor';

interface CameraDeviceViewProps {
  roomId: string;
  accessKey: string;
  policy: CameraPolicy;
  health: import('../core/types').CameraHealthTelemetry;
  trustedMonitors: TrustedMonitorPeer[];
  isCameraActive: boolean;
  hardwareStatus: import('../core/types').CameraHardwareStatus;
  contentionNotice: string | null;
  previewStream: MediaStream | null;
  torchOn: boolean;
  sirenActive: boolean;
  isRecording: boolean;
  recordingDurationSec: number;
  postMotionRemainingSec: number | null;
  motionDetected: boolean;
  autoDisguiseCountdownSec: number | null;
  onCancelAutoDisguise: () => void;
  onStartCamera: () => Promise<void>;
  onStopCamera: () => Promise<void>;
  onUpdatePolicy: (patch: Partial<CameraPolicy>) => void;
  onToggleManualRec: () => Promise<void>;
  onCaptureSnapshot: () => Promise<string | undefined>;
  onToggleTorch: () => Promise<boolean>;
  onToggleSiren: () => void;
  onTriggerMotionTest: () => void;
  onRevokeMonitor: (id: string, revoked: boolean) => void;
  onDeleteMonitor: (id: string) => void;
  onAcceptDirectQrOffer?: (
    offerStr: string
  ) => Promise<{ok: boolean; answerPayload?: string; error?: string}>;
  onBackToHub: () => void;
  onLockToClock: () => void;
  onStealthBlackout: () => void;
}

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
  torchOn,
  sirenActive,
  isRecording,
  recordingDurationSec,
  postMotionRemainingSec,
  motionDetected,
  autoDisguiseCountdownSec,
  onCancelAutoDisguise,
  onStartCamera,
  onStopCamera,
  onUpdatePolicy,
  onToggleManualRec,
  onCaptureSnapshot,
  onToggleTorch,
  onToggleSiren,
  onTriggerMotionTest,
  onRevokeMonitor,
  onDeleteMonitor,
  onAcceptDirectQrOffer,
  onBackToHub,
  onLockToClock,
  onStealthBlackout,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedId, setCopiedId] = useState(false);
  const [showZones, setShowZones] = useState(false);
  const [activeTab, setActiveTab] = useState<'controls' | 'pairing' | 'policy'>('controls');
  const [directOfferInput, setDirectOfferInput] = useState('');
  const [directAnswerOut, setDirectAnswerOut] = useState('');
  const [directAnswerQr, setDirectAnswerQr] = useState('');
  const [directErr, setDirectErr] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (videoRef.current && previewStream) {
      if (videoRef.current.srcObject !== previewStream) {
        videoRef.current.srcObject = previewStream;
      }
      void videoRef.current.play().catch(() => {});
    }
  }, [previewStream]);

  useEffect(() => {
    const payload = JSON.stringify({
      v: 2,
      roomId,
      accessKey,
      pin: policy.offlinePin,
      name: policy.cameraName,
    });
    QRCode.toDataURL(payload, {
      margin: 1,
      width: 240,
      color: {dark: '#e2e8f0', light: '#0b111b'},
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [accessKey, policy.cameraName, policy.offlinePin, roomId]);

  const copyPayload = async () => {
    const payload = JSON.stringify({
      roomId,
      accessKey,
      pin: policy.offlinePin,
      name: policy.cameraName,
    });
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {}
  };

  return (
    <div className="sec-cmd min-h-dvh w-full pb-12">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#05080d]/92 backdrop-blur-md border-b border-slate-800/80 px-4 py-3">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onBackToHub}
              className="p-2 rounded-xl sc-card text-slate-300 hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-100">{policy.cameraName}</span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                    isCameraActive
                      ? hardwareStatus === 'paused_contention'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                        : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {isCameraActive
                    ? hardwareStatus === 'paused_contention'
                      ? 'Paused (App Conflict)'
                      : 'Live Active'
                    : 'Standby Off'}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 sc-mono">
                ID {roomId} · Offline PIN {policy.offlinePin}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onStealthBlackout}
              className="px-3 py-2 rounded-xl sc-card text-xs font-semibold text-amber-300 flex items-center gap-1.5"
            >
              <EyeOff className="w-3.5 h-3.5" /> Stealth OLED
            </button>
            <button
              type="button"
              onClick={onLockToClock}
              className="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5" /> Lock Clock
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-4">
        {/* Auto-Disguise Countdown Grace Notice */}
        {isCameraActive && autoDisguiseCountdownSec !== null && (
          <div className="p-3 rounded-xl bg-sky-500/15 border border-sky-400/40 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-200">
              <Clock className="w-4 h-4 text-sky-400 animate-pulse" />
              <span>
                Auto-Disguise active: Locking screen back into Bedside Clock in{' '}
                <strong className="sc-mono text-white">{autoDisguiseCountdownSec}s</strong> while camera runs silently.
              </span>
            </div>
            <button
              type="button"
              onClick={onCancelAutoDisguise}
              className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold"
            >
              Keep Screen Open
            </button>
          </div>
        )}

        {/* Hardware App Contention Recovery Notice */}
        {hardwareStatus === 'paused_contention' && contentionNotice && (
          <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-400/45 flex items-center gap-3 text-xs text-amber-200">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <div className="font-bold">OS Hardware Conflict Safely Handled</div>
              <div className="text-amber-300/90 mt-0.5">{contentionNotice}</div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT COLUMN: Viewfinder + Power + Quick Hardware Controls */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl sc-card overflow-hidden">
              <div className="relative aspect-video bg-[#030508] flex items-center justify-center">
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
                    <div className="w-14 h-14 mx-auto rounded-2xl sc-well flex items-center justify-center text-slate-500">
                      <Camera className="w-7 h-7" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-slate-200">
                        Autonomous Camera Ready
                      </div>
                      <div className="text-xs text-slate-400 mt-1 max-w-sm">
                        Works standalone with motion recording &amp; schedules or linked with trusted Monitors.
                      </div>
                    </div>
                  </div>
                )}

                {/* HUD Overlay Badges */}
                {isCameraActive && (
                  <>
                    <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-1 rounded-lg bg-black/75 border border-slate-700 text-[11px] font-bold sc-mono text-slate-200 flex items-center gap-1.5">
                        <Radio className="w-3 h-3 text-emerald-400 animate-pulse" />
                        {health.actualWidth}×{health.actualHeight} · {health.fps}fps
                      </span>
                      {motionDetected && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-extrabold uppercase">
                          Motion
                        </span>
                      )}
                    </div>

                    {isRecording && (
                      <div className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold sc-mono flex items-center gap-1.5 shadow-lg">
                        <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                        REC {recordingDurationSec}s
                        {postMotionRemainingSec !== null && ` (+${postMotionRemainingSec}s)`}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Camera Master Power + Below-Feed Quick Controls */}
              <div className="p-4 space-y-3 bg-[#090e17]">
                <div className="flex flex-wrap items-center gap-2.5">
                  {!isCameraActive ? (
                    <button
                      type="button"
                      onClick={() => void onStartCamera()}
                      className="flex-1 min-w-[180px] h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/15"
                    >
                      <Play className="w-4 h-4 fill-current" /> Turn On Camera Unit
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void onStopCamera()}
                      className="flex-1 min-w-[180px] h-11 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/50 text-rose-300 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" /> Turn Off Camera Unit
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={!isCameraActive}
                    onClick={() => void onToggleManualRec()}
                    className={`px-4 h-11 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                      !isCameraActive
                        ? 'sc-btn-shadow-off'
                        : isRecording
                          ? 'bg-rose-600 text-white'
                          : 'sc-panel hover:border-sky-400/45 text-slate-200'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5" /> {isRecording ? 'Stop Rec' : 'Record Local'}
                  </button>

                  <button
                    type="button"
                    disabled={!isCameraActive}
                    onClick={() => void onCaptureSnapshot()}
                    className={`px-4 h-11 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                      !isCameraActive
                        ? 'sc-btn-shadow-off'
                        : 'sc-panel hover:border-sky-400/45 text-slate-200'
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5 text-sky-400" /> Snapshot
                  </button>
                </div>

                {/* Quick Hardware Row (Always visible, Shadow Black when offline) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    disabled={!isCameraActive}
                    onClick={() =>
                      onUpdatePolicy({
                        lens: policy.lens === 'environment' ? 'user' : 'environment',
                      })
                    }
                    className={`h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      !isCameraActive
                        ? 'sc-btn-shadow-off'
                        : 'sc-panel hover:border-slate-600 text-slate-200'
                    }`}
                  >
                    <SwitchCamera className="w-3.5 h-3.5 text-sky-400" />{' '}
                    {policy.lens === 'environment' ? 'Rear Lens' : 'Front Lens'}
                  </button>

                  <button
                    type="button"
                    disabled={!isCameraActive || !health.hasTorch}
                    onClick={() => void onToggleTorch()}
                    className={`h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      !isCameraActive || !health.hasTorch
                        ? 'sc-btn-shadow-off'
                        : torchOn
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'sc-panel text-slate-200'
                    }`}
                  >
                    <Flashlight className="w-3.5 h-3.5" /> Torch {torchOn ? 'On' : 'Off'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdatePolicy({micEnabled: !policy.micEnabled})}
                    className={`h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      policy.micEnabled
                        ? 'bg-emerald-500/20 border border-emerald-400/45 text-emerald-300'
                        : 'sc-btn-shadow-off'
                    }`}
                  >
                    {policy.micEnabled ? (
                      <Mic className="w-3.5 h-3.5" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5" />
                    )}
                    Mic {policy.micEnabled ? 'On' : 'Off'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePolicy({
                        nightBoost: policy.nightBoost === 'auto' ? 'off' : 'auto',
                      })
                    }
                    className={`h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      policy.nightBoost === 'auto'
                        ? 'bg-sky-500/20 border border-sky-400/45 text-sky-300'
                        : 'sc-btn-shadow-off'
                    }`}
                  >
                    <MoonStar className="w-3.5 h-3.5" /> Low-Light{' '}
                    {policy.nightBoost === 'auto' ? 'Auto' : 'Off'}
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
                <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <BatteryCharging className="w-3 h-3 text-emerald-400" /> Battery
                </div>
                <div className="text-sm font-bold sc-mono text-slate-100 mt-0.5">
                  {health.batteryPct !== null ? `${health.batteryPct}%` : 'AC / Web'}{' '}
                  {health.isCharging ? '⚡' : ''}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <HardDrive className="w-3 h-3 text-sky-400" /> Vault Usage
                </div>
                <div className="text-sm font-bold sc-mono text-slate-100 mt-0.5">
                  {health.storageUsedMB} MB ({health.vaultItemCount} files)
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Activity className="w-3 h-3 text-amber-400" /> Monitors Linked
                </div>
                <div className="text-sm font-bold sc-mono text-slate-100 mt-0.5">
                  {health.connectedMonitorsCount} Active
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-sky-400" /> Runtime
                </div>
                <div className="text-sm font-bold sc-mono text-slate-100 mt-0.5">
                  {health.runtime === 'apk' ? 'Android APK' : 'Browser'}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Pairing (6-Digit Offline PIN + QR + Trusted Monitors) & Autonomous Policy */}
          <div className="lg:col-span-5 space-y-4">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl sc-well">
              {(
                [
                  {id: 'controls', label: 'Status & Zones'},
                  {id: 'pairing', label: 'PIN & Pairing'},
                  {id: 'policy', label: 'Full Policy'},
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                    activeTab === t.id
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {activeTab === 'pairing' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl sc-card space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-sky-400">
                        Offline 6-Digit PIN &amp; QR Pairing
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Enter PIN or scan QR on any Monitor device. Saved monitors auto-reconnect even months later.
                      </p>
                    </div>
                    <QrCode className="w-5 h-5 text-sky-400 shrink-0" />
                  </div>

                  {/* Large 6-digit Offline PIN Display */}
                  <div className="p-3.5 rounded-xl sc-well flex items-center justify-between">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">
                        Offline Pair PIN
                      </div>
                      <div className="text-2xl font-extrabold sc-mono tracking-[0.25em] text-sky-300 mt-0.5">
                        {policy.offlinePin}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePolicy({
                          offlinePin: String(Math.floor(100000 + Math.random() * 899999)),
                        })
                      }
                      className="px-3 py-2 rounded-lg sc-panel text-xs font-semibold text-slate-200 flex items-center gap-1.5 hover:border-sky-400/45"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> New PIN
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    {qrDataUrl && (
                      <img
                        src={qrDataUrl}
                        alt="Camera Pairing QR"
                        className="w-36 h-36 rounded-xl border border-slate-700 shrink-0"
                      />
                    )}
                    <div className="w-full space-y-2 text-xs">
                      <div className="p-2.5 rounded-xl sc-well">
                        <div className="text-[10px] text-slate-400 uppercase">Relay Camera ID</div>
                        <div className="sc-mono font-bold text-slate-100">{roomId}</div>
                      </div>
                      <div className="p-2.5 rounded-xl sc-well">
                        <div className="text-[10px] text-slate-400 uppercase">Encryption Key</div>
                        <div className="sc-mono font-bold text-slate-100 break-all">
                          {accessKey}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyPayload()}
                        className="w-full py-2 rounded-xl bg-sky-500/15 border border-sky-400/40 text-sky-300 font-semibold flex items-center justify-center gap-1.5"
                      >
                        {copiedId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId ? 'Pairing Payload Copied' : 'Copy Pairing Code'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Trusted Monitors List */}
                <div className="p-4 rounded-2xl sc-panel space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                    Trusted Monitors ({trustedMonitors.length})
                  </div>
                  {trustedMonitors.length === 0 ? (
                    <div className="text-xs text-slate-500">
                      No monitors paired yet. Any monitor connecting with your PIN/QR is saved here for instant future reconnects.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {trustedMonitors.map((m) => (
                        <div
                          key={m.monitorId}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl sc-well"
                        >
                          <div>
                            <div className="text-xs font-semibold text-slate-100">{m.label}</div>
                            <div className="text-[10px] text-slate-400 sc-mono">
                              Last seen: {new Date(m.lastSeenAt).toLocaleDateString()} ·{' '}
                              {m.revoked ? 'REVOKED' : 'TRUSTED'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onRevokeMonitor(m.monitorId, !m.revoked)}
                              className={`p-1.5 rounded-lg border text-xs ${
                                m.revoked
                                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                                  : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                              }`}
                              title={m.revoked ? 'Restore Trust' : 'Revoke Access'}
                            >
                              {m.revoked ? (
                                <UserCheck className="w-3.5 h-3.5" />
                              ) : (
                                <UserX className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteMonitor(m.monitorId)}
                              className="p-1.5 rounded-lg sc-panel text-slate-400 hover:text-rose-400"
                              title="Remove completely"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Zero-Server Hotspot P2P Responder */}
                {onAcceptDirectQrOffer && (
                  <div className="p-4 rounded-2xl sc-panel space-y-2.5">
                    <div className="text-xs font-bold uppercase tracking-wider text-sky-400">
                      Zero-Server Direct Hotspot Handshake
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Connect with zero relay/internet by pasting a Direct Offer generated on Monitor.
                    </p>
                    <textarea
                      rows={2}
                      value={directOfferInput}
                      onChange={(e) => setDirectOfferInput(e.target.value)}
                      placeholder='Paste Monitor Direct Offer {"k":"cc_direct_offer",...}'
                      className="w-full px-3 py-2 rounded-xl sc-well text-[11px] sc-mono text-slate-200"
                    />
                    <button
                      type="button"
                      disabled={!isCameraActive || !directOfferInput.trim()}
                      onClick={async () => {
                        setDirectErr('');
                        const res = await onAcceptDirectQrOffer(directOfferInput);
                        if (!res.ok || !res.answerPayload) {
                          setDirectErr(res.error || 'Offer failed');
                          return;
                        }
                        setDirectAnswerOut(res.answerPayload);
                        QRCode.toDataURL(res.answerPayload, {
                          width: 220,
                          margin: 1,
                          color: {dark: '#e2e8f0', light: '#0b111b'},
                        })
                          .then(setDirectAnswerQr)
                          .catch(() => {});
                      }}
                      className="w-full py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/45 text-emerald-300 text-xs font-bold disabled:opacity-45"
                    >
                      {isCameraActive
                        ? 'Generate Direct Answer QR'
                        : 'Turn On Camera Unit First'}
                    </button>
                    {directErr && <div className="text-[11px] text-rose-400">{directErr}</div>}
                    {directAnswerOut && (
                      <div className="flex items-center gap-3 p-2.5 rounded-xl sc-well">
                        {directAnswerQr && (
                          <img src={directAnswerQr} alt="Answer QR" className="w-24 h-24 rounded-lg" />
                        )}
                        <button
                          type="button"
                          onClick={() => void navigator.clipboard?.writeText(directAnswerOut)}
                          className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold"
                        >
                          Copy Answer Payload
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'controls' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl sc-panel space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-sky-400">
                    Quick Diagnostics &amp; Zones
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowZones(true)}
                      className="py-3 px-3 rounded-xl sc-card hover:border-sky-400/45 text-xs font-semibold text-slate-100 flex items-center justify-center gap-2"
                    >
                      <Scan className="w-4 h-4 text-sky-400" />
                      Zones ({policy.motionZones.length}) &amp; Masks ({policy.privacyMasks.length})
                    </button>
                    <button
                      type="button"
                      disabled={!isCameraActive}
                      onClick={onTriggerMotionTest}
                      className={`py-3 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 ${
                        !isCameraActive
                          ? 'sc-btn-shadow-off'
                          : 'sc-card hover:border-amber-400/45 text-amber-300'
                      }`}
                    >
                      <Activity className="w-4 h-4" /> Test Motion Trigger
                    </button>
                  </div>
                </div>
                <PolicyForm
                  policy={policy}
                  onPatch={onUpdatePolicy}
                  onOpenZones={() => setShowZones(true)}
                />
              </div>
            )}

            {activeTab === 'policy' && (
              <PolicyForm
                policy={policy}
                onPatch={onUpdatePolicy}
                onOpenZones={() => setShowZones(true)}
              />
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
