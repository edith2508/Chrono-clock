import React, {useEffect, useRef, useState} from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BatteryCharging,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Flashlight,
  FolderLock,
  Grid2x2,
  HardDrive,
  Maximize2,
  Mic,
  MicOff,
  MoonStar,
  Plus,
  Radio,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  SwitchCamera,
  Trash2,
  Users,
  Video,
  Volume2,
  VolumeX,
  Wifi,
  ZoomIn,
} from 'lucide-react';
import {FleetAlertBanner, MonitorCameraSlot} from '../core/useMonitorFleet';
import {CameraPolicy, ConnectionLinkPhase, ConnectionTransport, VaultMediaItem} from '../core/types';
import {unlockAudioPlayback} from '../services/sound';
import {SlideToSiren} from './SlideToSiren';
import {PolicyForm} from './PolicyForm';
import {PairingDialog} from './PairingDialog';
import {ZoneMaskEditor} from './ZoneMaskEditor';
import {VaultView} from './VaultView';

interface MonitorConsoleViewProps {
  deviceInfo: {deviceId: string; deviceName: string};
  slots: MonitorCameraSlot[];
  focusedRoomId: string | null;
  onSelectFocus: (roomId: string) => void;
  alerts: FleetAlertBanner[];
  onDismissAlert: (id: string) => void;
  onPairCredentials: (params: {
    roomId: string;
    accessKey: string;
    label?: string;
    offlinePin?: string;
    transport: ConnectionTransport;
    autoReconnect?: boolean;
  }) => Promise<void>;
  onPairOfflinePin: (
    pin: string,
    label?: string
  ) => Promise<{ok: boolean; error?: string}>;
  onCreateDirectOffer?: (label?: string) => Promise<string>;
  onAcceptDirectAnswer?: (answerStr: string) => Promise<{ok: boolean; error?: string}>;
  onReconnect: (roomId: string) => void;
  onRemoveCamera: (roomId: string) => void;
  onUpdateRemotePolicy: (roomId: string, patch: Partial<CameraPolicy>) => Promise<boolean>;
  onToggleCamRec: (roomId: string, enabled?: boolean) => Promise<boolean>;
  onToggleMonitorRec: (roomId: string) => Promise<void>;
  onCaptureSnapshot: (roomId: string) => Promise<void>;
  onToggleTorch: (roomId: string, enabled?: boolean) => Promise<boolean>;
  onSetSiren: (roomId: string, enabled: boolean) => Promise<boolean>;
  onRestartRemoteStream: (roomId: string) => Promise<boolean>;
  onTriggerRemoteMotionTest: (roomId: string) => Promise<boolean>;
  onStartHoldTalk: (roomId: string) => Promise<void>;
  onStopHoldTalk: (roomId: string) => Promise<void>;
  onToggleSpeakerMute: (roomId: string) => void;
  onFocusNext: () => void;
  onFocusPrev: () => void;
  onFleetArm: (status: 'armed' | 'scheduled' | 'disarmed') => Promise<void>;
  onSilenceAllSirens: () => Promise<void>;
  onRefreshRemoteVault: (roomId: string) => Promise<boolean>;
  onToggleRemoteVaultLock: (roomId: string, itemId: string) => Promise<boolean>;
  onDeleteRemoteVault: (roomId: string, itemId: string) => Promise<boolean>;
  onPullRemoteVault: (roomId: string, itemId: string) => Promise<VaultMediaItem | null>;
  vaultRefreshToken: number;
  onBackToHub: () => void;
  onLockToClock: () => void;
}

const LINK_PHASE_BADGE: Record<ConnectionLinkPhase, string> = {
  idle: 'Standby',
  relay_connecting: 'Relay Connecting',
  waiting_peer: 'Waiting Camera',
  negotiating: 'ICE Negotiating',
  connected: 'E2EE Live',
  recovering: 'Recovering Signal',
  error: 'Signal Error',
};

const LiveVideoElement: React.FC<{
  stream: MediaStream | null;
  muted: boolean;
  className?: string;
}> = ({stream, muted, className}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (stream && el.paused) void el.play().catch(() => {});
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted={muted}
      className={className}
    />
  );
};

export const MonitorConsoleView: React.FC<MonitorConsoleViewProps> = ({
  deviceInfo,
  slots,
  focusedRoomId,
  onSelectFocus,
  alerts,
  onDismissAlert,
  onPairCredentials,
  onPairOfflinePin,
  onCreateDirectOffer,
  onAcceptDirectAnswer,
  onReconnect,
  onRemoveCamera,
  onUpdateRemotePolicy,
  onToggleCamRec,
  onToggleMonitorRec,
  onCaptureSnapshot,
  onToggleTorch,
  onSetSiren,
  onRestartRemoteStream,
  onTriggerRemoteMotionTest,
  onStartHoldTalk,
  onStopHoldTalk,
  onToggleSpeakerMute,
  onFocusNext,
  onFocusPrev,
  onFleetArm,
  onSilenceAllSirens,
  onRefreshRemoteVault,
  onToggleRemoteVaultLock,
  onDeleteRemoteVault,
  onPullRemoteVault,
  vaultRefreshToken,
  onBackToHub,
  onLockToClock,
}) => {
  const [viewLayout, setViewLayout] = useState<'hero' | 'grid'>('hero');
  const [inspectorTab, setInspectorTab] = useState<'health' | 'policy' | 'vault'>('health');
  const [pairingOpen, setPairingOpen] = useState(false);
  const [zonesOpen, setZonesOpen] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<1 | 2 | 3>(1);

  const swipeStartXRef = useRef<number | null>(null);
  const viewfinderRef = useRef<HTMLDivElement | null>(null);

  const toggleViewfinderFullscreen = () => {
    const el = viewfinderRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  };

  const focusedSlot =
    slots.find((s) => s.roomId === focusedRoomId) || slots[0] || null;
  const isConnected = focusedSlot?.status === 'connected';
  const health = focusedSlot?.health;
  const policy = focusedSlot?.policy;
  const recentAck =
    focusedSlot?.lastAckMessage && Date.now() - focusedSlot.lastAckMessage.at < 12000
      ? focusedSlot.lastAckMessage
      : null;

  const talkHeldByOther =
    Boolean(health?.activeTalkHolder) &&
    health?.activeTalkHolder?.monitorId !== deviceInfo.deviceId;

  const gridColsClass =
    slots.length <= 1
      ? 'grid-cols-1'
      : slots.length <= 4
        ? 'grid-cols-1 sm:grid-cols-2'
        : 'grid-cols-2 lg:grid-cols-3';

  return (
    <div className="sec-cmd min-h-dvh lg:h-dvh flex flex-col lg:overflow-hidden">
      {/* Top Fleet Command Header */}
      <header className="sticky top-0 z-30 shrink-0 bg-[#050608]/95 backdrop-blur-md border-b border-white/10 px-3 sm:px-5 py-2.5">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onBackToHub}
              className="p-2 rounded-xl sc-card text-zinc-300 hover:text-white"
              title="Back to Security Hub"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold text-zinc-100 tracking-tight">
                  Monitor Command
                </h1>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[10px] font-bold sc-mono">
                  {slots.filter((s) => s.status === 'connected').length}/{slots.length} ONLINE
                </span>
              </div>
              <div className="text-[11px] text-zinc-400 sc-mono hidden sm:block">
                {deviceInfo.deviceName} · E2EE Live Control
              </div>
            </div>
          </div>

          {/* Fleet Actions + Layout Switch */}
          <div className="flex flex-wrap items-center gap-1.5">
            {slots.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void onFleetArm('armed')}
                  className="px-2.5 py-1.5 rounded-xl sc-card hover:border-emerald-400/50 text-[11px] font-semibold text-emerald-300 flex items-center gap-1"
                >
                  <ShieldCheck className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Arm All</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onFleetArm('disarmed')}
                  className="px-2.5 py-1.5 rounded-xl sc-card hover:border-white/25 text-[11px] font-semibold text-zinc-300 flex items-center gap-1"
                >
                  <ShieldOff className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Disarm All</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onSilenceAllSirens()}
                  className="px-2.5 py-1.5 rounded-xl sc-card hover:border-rose-400/50 text-[11px] font-semibold text-rose-300 hidden md:flex items-center gap-1"
                >
                  Silence Sirens
                </button>
              </>
            )}

            {slots.length > 1 && (
              <button
                type="button"
                onClick={() => setViewLayout((v) => (v === 'hero' ? 'grid' : 'hero'))}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border ${
                  viewLayout === 'grid'
                    ? 'bg-amber-500 text-zinc-950 border-amber-400'
                    : 'sc-card text-zinc-200'
                }`}
              >
                {viewLayout === 'grid' ? (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" /> Single Focus
                  </>
                ) : (
                  <>
                    <Grid2x2 className="w-3.5 h-3.5" /> Multi-Grid ({slots.length})
                  </>
                )}
              </button>
            )}

            {slots.length > 0 && (
              <button
                type="button"
                onClick={() => setPairingOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Pair Camera
              </button>
            )}

            <button
              type="button"
              onClick={onLockToClock}
              className="px-2.5 py-1.5 rounded-xl sc-well hover:text-white text-xs font-semibold text-zinc-300 flex items-center gap-1"
              title="Lock to Bedside Clock"
            >
              <Clock className="w-3.5 h-3.5 text-amber-400" />
            </button>
          </div>
        </div>
      </header>

      {/* Motion / Theft / Contention Alert Banners */}
      {alerts.length > 0 && (
        <div className="shrink-0 px-3 sm:px-5 pt-2 max-w-[1600px] w-full mx-auto space-y-1.5">
          {alerts.slice(0, 2).map((al) => (
            <div
              key={al.id}
              className={`px-3.5 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                al.kind === 'theft'
                  ? 'bg-rose-600/20 border-rose-500/60 text-rose-200'
                  : 'bg-amber-500/20 border-amber-500/50 text-amber-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold truncate">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span className="truncate">{al.message}</span>
                <span className="sc-mono text-[10px] opacity-75 shrink-0">
                  {new Date(al.timestamp).toLocaleTimeString()}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onDismissAlert(al.id)}
                className="text-[11px] font-bold underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Main Layout: Mobile Sticky Video Top | Tablet/Desktop Split Command Deck */}
      {slots.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl sc-card p-8 text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-2xl sc-well flex items-center justify-center text-amber-400">
              <Camera className="w-8 h-8" />
            </div>
            <h2 className="text-lg font-bold text-zinc-100">No Security Cameras Paired</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Pair any Camera device using its 6-digit Offline PIN, QR Code, or Fast Relay credentials. Trusted cameras stay connected permanently for instant viewing anytime.
            </p>
            <button
              type="button"
              onClick={() => setPairingOpen(true)}
              className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" /> Pair First Camera
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 max-w-[1600px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4 p-3 sm:p-4 lg:overflow-hidden">
          {/* LEFT / TOP STAGE — ALWAYS VISIBLE ON SCREEN */}
          <section className="lg:col-span-7 flex flex-col gap-3 sticky top-[54px] lg:static z-20 bg-[#050608]/95 lg:bg-transparent pb-2 lg:pb-0">
            {/* MULTI-CAMERA AUTO-GRID MODE */}
            {viewLayout === 'grid' ? (
              <div className={`grid ${gridColsClass} gap-2.5`}>
                {slots.map((slot) => {
                  const active = slot.roomId === focusedSlot?.roomId;
                  return (
                    <div
                      key={slot.roomId}
                      onClick={() => {
                        onSelectFocus(slot.roomId);
                        setViewLayout('hero');
                      }}
                      className={`relative aspect-video rounded-2xl overflow-hidden cursor-pointer border-2 transition-all bg-[#040507] ${
                        active
                          ? 'border-amber-400 shadow-[0_0_18px_rgba(245,158,11,0.2)]'
                          : 'border-zinc-800 hover:border-zinc-600'
                      }`}
                    >
                      {slot.remoteStream && slot.status === 'connected' ? (
                        <LiveVideoElement
                          stream={slot.remoteStream}
                          muted={slot.isMuted}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-xs text-zinc-500 p-3 text-center">
                          <Wifi className="w-5 h-5 mb-1 opacity-60" />
                          <div className="font-semibold text-zinc-300">{slot.label}</div>
                          <div className="text-[10px]">{slot.errorMessage || slot.status}</div>
                        </div>
                      )}

                      <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
                        <span className="px-2 py-0.5 rounded-md bg-black/80 text-[11px] font-bold text-zinc-100 truncate">
                          {slot.label}
                        </span>
                        <div className="flex items-center gap-1">
                          {slot.health?.isRecording && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-[10px] font-bold text-white">
                              REC
                            </span>
                          )}
                          {slot.health?.batteryPct !== null &&
                            slot.health?.batteryPct !== undefined && (
                              <span className="px-1.5 py-0.5 rounded bg-black/80 text-[10px] sc-mono text-emerald-300">
                                {slot.health.batteryPct}%
                              </span>
                            )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* FOCUSED HERO LIVE VIEWFINDER WITH SWIPE & CAMERA STRIP */
              focusedSlot && (
                <div className="rounded-2xl sc-card overflow-hidden">
                  {/* Swipeable Video Container */}
                  <div
                    ref={viewfinderRef}
                    onTouchStart={(e) => {
                      swipeStartXRef.current = e.touches[0].clientX;
                    }}
                    onTouchEnd={(e) => {
                      if (swipeStartXRef.current === null) return;
                      const dx = e.changedTouches[0].clientX - swipeStartXRef.current;
                      swipeStartXRef.current = null;
                      if (Math.abs(dx) > 48) {
                        if (dx < 0) onFocusNext();
                        else onFocusPrev();
                      }
                    }}
                    className="relative aspect-video bg-[#040507] flex items-center justify-center overflow-hidden"
                  >
                    {focusedSlot.remoteStream && isConnected ? (
                      <LiveVideoElement
                        stream={focusedSlot.remoteStream}
                        muted={focusedSlot.isMuted}
                        className={`w-full h-full object-contain transition-transform duration-200 ${
                          zoomLevel === 3
                            ? 'scale-[2.2]'
                            : zoomLevel === 2
                              ? 'scale-150'
                              : 'scale-100'
                        }`}
                      />
                    ) : (
                      <div className="text-center p-6 space-y-2.5">
                        <RefreshCw
                          className={`w-7 h-7 mx-auto text-amber-400 ${
                            focusedSlot.status === 'connecting' ||
                            focusedSlot.status === 'reconnecting'
                              ? 'animate-spin'
                              : ''
                          }`}
                        />
                        <div className="text-sm font-bold text-zinc-200">
                          {focusedSlot.label} · {LINK_PHASE_BADGE[focusedSlot.linkPhase]}
                        </div>
                        <div className="text-xs text-zinc-400 max-w-sm">
                          {focusedSlot.errorMessage || 'Waiting for trusted Camera unit...'}
                        </div>
                        <button
                          type="button"
                          onClick={() => onReconnect(focusedSlot.roomId)}
                          className="px-3.5 py-1.5 rounded-lg sc-panel text-xs font-semibold text-amber-300"
                        >
                          Retry Signal Now
                        </button>
                      </div>
                    )}

                    {/* Top Telemetry Overlay */}
                    <div className="absolute top-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 backdrop-blur-md ${
                            isConnected
                              ? health?.hardwareStatus === 'paused_contention'
                                ? 'bg-amber-500/85 text-zinc-950'
                                : 'bg-black/75 border border-emerald-400/40 text-emerald-300'
                              : 'bg-black/80 border border-zinc-700 text-zinc-300'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              isConnected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                            }`}
                          />
                          {focusedSlot.label}
                          {isConnected && health
                            ? ` · ${health.actualWidth}×${health.actualHeight} ${health.fps}fps`
                            : ` · ${LINK_PHASE_BADGE[focusedSlot.linkPhase]}`}
                        </span>

                        {health?.motionDetected && (
                          <span className="px-2 py-1 rounded-lg bg-amber-500 text-zinc-950 text-[10px] font-extrabold uppercase">
                            Motion Active
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 pointer-events-auto">
                        {health?.isRecording && (
                          <span className="px-2.5 py-1 rounded-lg bg-rose-600/95 text-white text-[11px] font-bold sc-mono flex items-center gap-1">
                            CAM REC {health.recordingDurationSec}s
                          </span>
                        )}
                        {focusedSlot.isMonitorRecording && (
                          <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-zinc-950 text-[11px] font-bold sc-mono">
                            MON REC {focusedSlot.monitorRecDurationSec}s
                          </span>
                        )}
                        {isConnected && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setZoomLevel((z) => (z === 1 ? 2 : z === 2 ? 3 : 1))
                              }
                              className="px-2 py-1 rounded-lg bg-black/75 border border-white/15 text-[11px] font-bold sc-mono text-zinc-200 hover:border-amber-500/50 flex items-center gap-1"
                              title="Cycle Digital Zoom"
                            >
                              <ZoomIn className="w-3 h-3 text-amber-400" />
                              {zoomLevel}x
                            </button>
                            <button
                              type="button"
                              onClick={toggleViewfinderFullscreen}
                              className="p-1.5 rounded-lg bg-black/75 border border-white/15 text-zinc-200 hover:border-amber-500/50"
                              title="Fullscreen Viewfinder"
                            >
                              <Maximize2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Camera Switcher Strip when >= 2 paired cameras */}
                  {slots.length > 1 && (
                    <div className="flex items-center gap-1.5 px-3 py-2 bg-[#06080b] border-t border-white/10 overflow-x-auto">
                      {slots.map((s) => (
                        <button
                          key={s.roomId}
                          type="button"
                          onClick={() => onSelectFocus(s.roomId)}
                          className={`px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap flex items-center gap-1.5 ${
                            s.roomId === focusedSlot.roomId
                              ? 'bg-amber-500 text-zinc-950'
                              : 'sc-well text-zinc-300 hover:text-white'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              s.status === 'connected' ? 'bg-emerald-400' : 'bg-zinc-500'
                            }`}
                          />
                          {s.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* QUICK TRADITIONAL BUTTONS DIRECTLY BELOW LIVE FEED */}
                  <div className="p-3 bg-[#0a0c10] border-t border-white/10 space-y-2.5">
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {/* 1. Record in Camera Device */}
                      <button
                        type="button"
                        disabled={!isConnected}
                        onClick={() => void onToggleCamRec(focusedSlot.roomId)}
                        className={`h-11 rounded-xl px-2 text-[11px] font-bold flex flex-col items-center justify-center gap-0.5 transition-colors ${
                          !isConnected
                            ? 'sc-btn-shadow-off'
                            : health?.isRecording
                              ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/25'
                              : 'sc-panel hover:border-amber-500/45 text-zinc-100'
                        }`}
                      >
                        <Radio className="w-3.5 h-3.5" />
                        <span>{health?.isRecording ? 'Stop Cam Rec' : 'Cam Rec'}</span>
                      </button>

                      {/* 2. Record in Monitor Device */}
                      <button
                        type="button"
                        disabled={!isConnected || !focusedSlot.remoteStream}
                        onClick={() => void onToggleMonitorRec(focusedSlot.roomId)}
                        className={`h-11 rounded-xl px-2 text-[11px] font-bold flex flex-col items-center justify-center gap-0.5 transition-colors ${
                          !isConnected || !focusedSlot.remoteStream
                            ? 'sc-btn-shadow-off'
                            : focusedSlot.isMonitorRecording
                              ? 'bg-amber-500 text-zinc-950 font-extrabold'
                              : 'sc-panel hover:border-amber-500/45 text-zinc-100'
                        }`}
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>
                          {focusedSlot.isMonitorRecording ? 'Stop Mon Rec' : 'Mon Rec'}
                        </span>
                      </button>

                      {/* 3. Snapshot (works mid-recording!) */}
                      <button
                        type="button"
                        disabled={!isConnected}
                        onClick={() => void onCaptureSnapshot(focusedSlot.roomId)}
                        className={`h-11 rounded-xl px-2 text-[11px] font-bold flex flex-col items-center justify-center gap-0.5 ${
                          !isConnected
                            ? 'sc-btn-shadow-off'
                            : 'sc-panel hover:border-amber-500/45 text-zinc-100'
                        }`}
                      >
                        <Camera className="w-3.5 h-3.5 text-amber-400" />
                        <span>Snapshot</span>
                      </button>

                      {/* 4. Camera Lens Switch */}
                      <button
                        type="button"
                        disabled={!isConnected || !policy}
                        onClick={() => {
                          if (!policy) return;
                          void onUpdateRemotePolicy(focusedSlot.roomId, {
                            lens: policy.lens === 'environment' ? 'user' : 'environment',
                          });
                        }}
                        className={`h-11 rounded-xl px-2 text-[11px] font-bold flex flex-col items-center justify-center gap-0.5 ${
                          !isConnected
                            ? 'sc-btn-shadow-off'
                            : 'sc-panel hover:border-amber-500/45 text-zinc-100'
                        }`}
                      >
                        <SwitchCamera className="w-3.5 h-3.5 text-amber-400" />
                        <span>{policy?.lens === 'user' ? 'Front Cam' : 'Rear Cam'}</span>
                      </button>

                      {/* 5. Torch */}
                      <button
                        type="button"
                        disabled={!isConnected || !health?.hasTorch}
                        onClick={() => void onToggleTorch(focusedSlot.roomId)}
                        className={`h-11 rounded-xl px-2 text-[11px] font-bold flex flex-col items-center justify-center gap-0.5 ${
                          !isConnected || !health?.hasTorch
                            ? 'sc-btn-shadow-off'
                            : health?.torchOn
                              ? 'bg-amber-500 text-zinc-950'
                              : 'sc-panel hover:border-amber-400/45 text-zinc-100'
                        }`}
                      >
                        <Flashlight className="w-3.5 h-3.5" />
                        <span>Torch {health?.torchOn ? 'On' : 'Off'}</span>
                      </button>

                      {/* 6. Speaker Hear Voice */}
                      <button
                        type="button"
                        disabled={!isConnected}
                        onClick={() => {
                          void unlockAudioPlayback();
                          onToggleSpeakerMute(focusedSlot.roomId);
                        }}
                        className={`h-11 rounded-xl px-2 text-[11px] font-bold flex flex-col items-center justify-center gap-0.5 ${
                          !isConnected
                            ? 'sc-btn-shadow-off'
                            : !focusedSlot.isMuted
                              ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
                              : 'sc-btn-shadow-off'
                        }`}
                      >
                        {focusedSlot.isMuted ? (
                          <VolumeX className="w-3.5 h-3.5" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                        <span>{focusedSlot.isMuted ? 'Audio Muted' : 'Audio Live'}</span>
                      </button>
                    </div>

                    {/* Row 2: Camera Mic + Low-Light + Hold-to-Talk */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <button
                        type="button"
                        disabled={!isConnected || !policy}
                        onClick={() => {
                          if (!policy) return;
                          void onUpdateRemotePolicy(focusedSlot.roomId, {
                            micEnabled: !policy.micEnabled,
                          });
                        }}
                        className={`sm:col-span-3 h-11 rounded-xl px-3 text-xs font-semibold flex items-center justify-center gap-1.5 ${
                          !isConnected
                            ? 'sc-btn-shadow-off'
                            : policy?.micEnabled
                              ? 'bg-emerald-500/15 border border-emerald-400/45 text-emerald-300'
                              : 'sc-btn-shadow-off'
                        }`}
                      >
                        {policy?.micEnabled ? (
                          <Mic className="w-3.5 h-3.5" />
                        ) : (
                          <MicOff className="w-3.5 h-3.5" />
                        )}
                        Cam Mic {policy?.micEnabled ? 'On' : 'Off'}
                      </button>

                      <button
                        type="button"
                        disabled={!isConnected || !policy}
                        onClick={() => {
                          if (!policy) return;
                          void onUpdateRemotePolicy(focusedSlot.roomId, {
                            nightBoost: policy.nightBoost === 'auto' ? 'off' : 'auto',
                          });
                        }}
                        className={`sm:col-span-3 h-11 rounded-xl px-3 text-xs font-semibold flex items-center justify-center gap-1.5 ${
                          !isConnected
                            ? 'sc-btn-shadow-off'
                            : policy?.nightBoost === 'auto'
                              ? 'bg-amber-500/20 border border-amber-500/50 text-amber-300'
                              : 'sc-btn-shadow-off'
                        }`}
                      >
                        <MoonStar className="w-3.5 h-3.5" />
                        Low-Light {policy?.nightBoost === 'auto' ? 'Auto' : 'Off'}
                      </button>

                      <button
                        type="button"
                        disabled={!isConnected || talkHeldByOther}
                        onPointerDown={() => {
                          if (isConnected && !talkHeldByOther) {
                            void onStartHoldTalk(focusedSlot.roomId);
                          }
                        }}
                        onPointerUp={() => void onStopHoldTalk(focusedSlot.roomId)}
                        onPointerCancel={() => void onStopHoldTalk(focusedSlot.roomId)}
                        onPointerLeave={() => {
                          if (focusedSlot.isTalking) void onStopHoldTalk(focusedSlot.roomId);
                        }}
                        className={`sm:col-span-6 h-11 rounded-xl px-4 text-xs font-bold flex items-center justify-center gap-2 select-none touch-none ${
                          !isConnected || talkHeldByOther
                            ? 'sc-btn-shadow-off'
                            : focusedSlot.isTalking
                              ? 'bg-amber-500 text-zinc-950 shadow-lg shadow-amber-500/30'
                              : 'bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/45 text-amber-300'
                        }`}
                      >
                        <Mic className="w-4 h-4" />
                        {talkHeldByOther
                          ? `Busy (${health?.activeTalkHolder?.monitorName})`
                          : focusedSlot.isTalking
                            ? 'Speaking Now · Release to End'
                            : 'Hold to Talk (Intercom)'}
                      </button>
                    </div>

                    {focusedSlot.talkDeniedReason && (
                      <div className="text-[11px] text-amber-300 font-semibold text-center">
                        {focusedSlot.talkDeniedReason}
                      </div>
                    )}

                    <SlideToSiren
                      active={Boolean(health?.sirenActive)}
                      disabled={!isConnected}
                      onActivate={() => void onSetSiren(focusedSlot.roomId, true)}
                      onSilence={() => void onSetSiren(focusedSlot.roomId, false)}
                    />

                    {recentAck && (
                      <div className="flex items-center justify-center gap-1.5 text-[11px] sc-mono text-emerald-300 pt-0.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{recentAck.text}</span>
                      </div>
                    )}
                  </div>
                </div>
              )
            )}
          </section>

          {/* RIGHT / LOWER DOCKED INSPECTOR — DEVICE HEALTH, POLICY & SCHEDULE, REMOTE CAMERA VAULT */}
          <aside className="lg:col-span-5 flex flex-col min-h-0 lg:overflow-hidden rounded-2xl sc-panel">
            {/* Inspector Tabs */}
            <div className="shrink-0 grid grid-cols-3 gap-1 p-1.5 border-b border-white/10 bg-[#06080b]">
              <button
                type="button"
                onClick={() => setInspectorTab('health')}
                className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  inspectorTab === 'health'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Activity className="w-3.5 h-3.5" /> Health
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('policy')}
                className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  inspectorTab === 'policy'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Shield className="w-3.5 h-3.5" /> Policy
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectorTab('vault');
                  if (focusedSlot && isConnected) {
                    void onRefreshRemoteVault(focusedSlot.roomId);
                  }
                }}
                className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  inspectorTab === 'vault'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <FolderLock className="w-3.5 h-3.5" /> Vault
              </button>
            </div>

            {/* Independently Scrollable Inspector Pane */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {!focusedSlot ? null : inspectorTab === 'health' ? (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                        Camera Device Health Inspector
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Live hardware telemetry from {focusedSlot.label}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveCamera(focusedSlot.roomId)}
                      className="p-2 rounded-xl sc-well text-zinc-400 hover:text-rose-400"
                      title="Unpair Camera"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {health?.hardwareStatus === 'paused_contention' && (
                    <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/45 flex items-start gap-2.5 text-xs text-amber-200">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold">OS Hardware Interruption</div>
                        <div className="opacity-90 mt-0.5">{health.contentionNotice}</div>
                      </div>
                    </div>
                  )}

                  {/* Health Telemetry Grid */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="p-3 rounded-xl sc-card">
                      <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                        <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" /> Battery
                      </div>
                      <div className="text-base font-bold sc-mono text-zinc-100 mt-1">
                        {health?.batteryPct !== null && health?.batteryPct !== undefined
                          ? `${health.batteryPct}%`
                          : 'AC / N/A'}{' '}
                        <span className="text-xs text-emerald-400">
                          {health?.isCharging ? 'Charging' : ''}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl sc-card">
                      <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                        <HardDrive className="w-3.5 h-3.5 text-amber-400" /> Camera Storage
                      </div>
                      <div className="text-base font-bold sc-mono text-zinc-100 mt-1">
                        {health ? `${health.storageUsedMB} / ${health.storageQuotaMB} MB` : '—'}
                      </div>
                      <div className="text-[10px] text-zinc-400 sc-mono mt-0.5">
                        {health
                          ? `${health.vaultItemCount} clips · ${health.lockedItemCount} locked`
                          : 'Waiting telemetry'}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl sc-card">
                      <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                        <Wifi className="w-3.5 h-3.5 text-amber-400" /> Signal &amp; Path
                      </div>
                      <div className="text-base font-bold sc-mono text-zinc-100 mt-1">
                        {focusedSlot.measuredRttMs !== null
                          ? `${focusedSlot.measuredRttMs}ms`
                          : health?.rttMs
                            ? `${health.rttMs}ms`
                            : '—'}{' '}
                        RTT
                      </div>
                      <div className="text-[10px] text-zinc-400 sc-mono mt-0.5">
                        {focusedSlot.measuredBitrateKbps ?? health?.bitrateKbps ?? 0} kbps ·{' '}
                        {focusedSlot.networkPath === 'lan'
                          ? 'LAN Direct'
                          : focusedSlot.networkPath === 'p2p'
                            ? 'WAN P2P'
                            : focusedSlot.networkPath === 'turn'
                              ? 'TURN Relay'
                              : focusedSlot.transport.toUpperCase()}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl sc-card">
                      <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                        <Cpu className="w-3.5 h-3.5 text-amber-400" /> Runtime &amp; Guard
                      </div>
                      <div className="text-base font-bold sc-mono text-zinc-100 mt-1">
                        {health?.scheduleArmedNow ? 'Armed Now' : 'Standby'} ·{' '}
                        {health?.motionScore ?? 0}%
                      </div>
                      <div className="text-[10px] text-zinc-400 sc-mono mt-0.5">
                        {health
                          ? `${health.runtime === 'apk' ? 'APK' : 'Web'} · ${Math.floor(health.uptimeSec / 60)}m ${health.uptimeSec % 60}s`
                          : 'Offline'}
                      </div>
                    </div>
                  </div>

                  {/* Active Monitors Connected to This Camera */}
                  <div className="p-3.5 rounded-xl sc-card space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      Active Monitors Watching ({health?.connectedMonitorsCount || 0})
                    </div>
                    {health?.connectedMonitorNames?.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {health.connectedMonitorNames.map((n, idx) => (
                          <span
                            key={`${n}_${idx}`}
                            className="px-2.5 py-1 rounded-lg sc-well text-[11px] font-semibold text-zinc-200"
                          >
                            {n}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-zinc-500">No telemetry list received yet.</div>
                    )}
                  </div>

                  {/* Remote Diagnostic & Recovery Actions */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!isConnected}
                      onClick={() => void onRestartRemoteStream(focusedSlot.roomId)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        !isConnected
                          ? 'sc-btn-shadow-off'
                          : 'sc-card hover:border-amber-500/45 text-zinc-200'
                      }`}
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-amber-400" /> Restart Cam Feed
                    </button>
                    <button
                      type="button"
                      disabled={!isConnected}
                      onClick={() => void onTriggerRemoteMotionTest(focusedSlot.roomId)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        !isConnected
                          ? 'sc-btn-shadow-off'
                          : 'sc-card hover:border-amber-500/45 text-amber-300'
                      }`}
                    >
                      <Activity className="w-3.5 h-3.5" /> Test Motion Alert
                    </button>
                  </div>

                  {/* Quick Snap Preview if taken */}
                  {focusedSlot.lastSnapshotDataUrl && (
                    <div className="p-3 rounded-xl sc-card space-y-2">
                      <div className="text-[11px] font-semibold text-zinc-400">
                        Latest Snapshot Saved to Vault
                      </div>
                      <img
                        src={focusedSlot.lastSnapshotDataUrl}
                        alt="Latest Snapshot"
                        className="w-full rounded-lg border border-white/10 max-h-40 object-cover"
                      />
                    </div>
                  )}
                </div>
              ) : inspectorTab === 'policy' ? (
                policy ? (
                  <div className="space-y-3">
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
                      Changes saved here update the Camera&apos;s permanent standalone policy automatically.
                    </div>
                    <PolicyForm
                      policy={policy}
                      disabled={!isConnected}
                      onPatch={(patch) => void onUpdateRemotePolicy(focusedSlot.roomId, patch)}
                      onOpenZones={() => setZonesOpen(true)}
                    />
                  </div>
                ) : (
                  <div className="p-6 text-center text-xs text-zinc-400">
                    Connect to Camera to edit its standalone operating policy remotely.
                  </div>
                )
              ) : (
                /* REMOTE CAMERA VAULT + MONITOR LOCAL VAULT */
                <VaultView
                  embedded
                  refreshToken={vaultRefreshToken}
                  remoteCamera={
                    isConnected
                      ? {
                          roomId: focusedSlot.roomId,
                          cameraLabel: focusedSlot.label,
                          items: focusedSlot.remoteVaultItems,
                          transfers: focusedSlot.remoteTransfers,
                          onRefresh: () => void onRefreshRemoteVault(focusedSlot.roomId),
                          onToggleRemoteLock: (id) =>
                            void onToggleRemoteVaultLock(focusedSlot.roomId, id),
                          onDeleteRemote: (id) =>
                            void onDeleteRemoteVault(focusedSlot.roomId, id),
                          onPullRemote: (id) => onPullRemoteVault(focusedSlot.roomId, id),
                        }
                      : undefined
                  }
                />
              )}
            </div>
          </aside>
        </div>
      )}

      <PairingDialog
        isOpen={pairingOpen}
        onClose={() => setPairingOpen(false)}
        onPairCredentials={onPairCredentials}
        onPairOfflinePin={onPairOfflinePin}
        onCreateDirectOffer={onCreateDirectOffer}
        onAcceptDirectAnswer={onAcceptDirectAnswer}
      />

      {zonesOpen && focusedSlot && policy && (
        <ZoneMaskEditor
          motionZones={policy.motionZones}
          privacyMasks={policy.privacyMasks}
          stream={focusedSlot.remoteStream}
          onSave={(motionZones, privacyMasks) =>
            void onUpdateRemotePolicy(focusedSlot.roomId, {motionZones, privacyMasks})
          }
          onClose={() => setZonesOpen(false)}
        />
      )}
    </div>
  );
};
