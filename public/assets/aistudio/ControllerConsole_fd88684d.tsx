import React, { useState, useEffect, useRef } from 'react';
import { CameraFacing, DeviceTelemetry, RemoteResponse, SavedRecording, StreamQuality } from '../types';
import { WebRTCManager } from '../services/webrtc';
import { StreamRecorder, downloadRecording } from '../services/recorder';
import { saveRecording } from '../services/storage';
import { playShutterSound } from '../services/sound';
import {
  Monitor,
  Camera,
  RefreshCw,
  Flashlight,
  Video,
  Square,
  Download,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  ShieldCheck,
  ArrowLeft,
  HardDrive,
  Film,
  X,
  Lock,
  Sliders,
  Sparkles,
} from 'lucide-react';

interface ControllerConsoleProps {
  initialRoomId?: string;
  onBackToHub: () => void;
  onLockToClock: () => void;
}

export const ControllerConsole: React.FC<ControllerConsoleProps> = ({
  initialRoomId = '',
  onBackToHub,
  onLockToClock,
}) => {
  const [roomId, setRoomId] = useState(initialRoomId || '');
  const [isConnected, setIsConnected] = useState(false);
  const [connectionState, setConnectionState] = useState<string>('idle');
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isFlippingLens, setIsFlippingLens] = useState(false);

  // Telemetry from camera device
  const [telemetry, setTelemetry] = useState<DeviceTelemetry>({
    batteryLevel: null,
    isCharging: null,
    isRecordingLocally: false,
    recordingDurationSec: 0,
    cameraFacing: 'environment',
    hasTorch: false,
    isTorchOn: false,
    quality: '360p',
    fps: 15,
    motionDetected: false,
    timestamp: 0,
  });

  const [isNightVisionActive, setIsNightVisionActive] = useState(false);
  const [selectedQuality, setSelectedQuality] = useState<StreamQuality>('360p');

  // Local controller recording of incoming stream
  const [isRecordingOnController, setIsRecordingOnController] = useState(false);
  const [controllerRecDuration, setControllerRecDuration] = useState(0);

  // Audio & Fullscreen
  const [isAudioMuted, setIsAudioMuted] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Recent snapshots & captures
  const [capturedSnapshot, setCapturedSnapshot] = useState<string | null>(null);
  const [recentRecordings, setRecentRecordings] = useState<SavedRecording[]>([]);

  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);
  const webrtcRef = useRef<WebRTCManager | null>(null);
  const controllerRecorderRef = useRef<StreamRecorder | null>(null);

  // Auto-connect if initialRoomId is provided
  useEffect(() => {
    if (initialRoomId && initialRoomId.length >= 6) {
      connectToRoom(initialRoomId);
    }

    return () => {
      webrtcRef.current?.destroy();
      controllerRecorderRef.current?.stop();
    };
  }, [initialRoomId]);

  const connectToRoom = (code: string) => {
    const cleanRoom = code.trim().replace(/\D/g, '');
    if (cleanRoom.length < 4) {
      alert('Please enter a valid room code');
      return;
    }

    setRoomId(cleanRoom);
    setConnectionState('connecting');

    if (webrtcRef.current) {
      webrtcRef.current.destroy();
    }

    const rtc = new WebRTCManager({
      roomId: cleanRoom,
      role: 'controller',
      onRemoteStream: (stream) => {
        setRemoteStream(stream);
        setIsConnected(true);
        setConnectionState('connected');
        if (videoElementRef.current) {
          videoElementRef.current.srcObject = stream;
        }
      },
      onResponse: (resp: RemoteResponse) => {
        if (resp.type === 'STATUS_UPDATE') {
          setTelemetry(resp.telemetry);
          setSelectedQuality(resp.telemetry.quality || '360p');
          setIsFlippingLens(false);
        } else if (resp.type === 'SNAPSHOT_RESULT') {
          playShutterSound();
          setCapturedSnapshot(resp.dataUrl);

          const item: SavedRecording = {
            id: `snap_ctrl_${Date.now()}`,
            timestamp: Date.now(),
            type: 'snapshot',
            dataUrl: resp.dataUrl,
            sizeBytes: Math.round(resp.dataUrl.length * 0.75),
            source: 'controller_remote',
            filename: `snapshot_${Date.now()}.jpg`,
            quality: selectedQuality,
          };
          saveRecording(item);
          setRecentRecordings((prev) => [item, ...prev]);
        } else if (resp.type === 'RECORDING_STATE_CHANGED') {
          setTelemetry((prev) => ({
            ...prev,
            isRecordingLocally: resp.isRecording,
            recordingDurationSec: resp.durationSec,
          }));
        } else if (resp.type === 'QUALITY_CHANGED') {
          setSelectedQuality(resp.quality);
        }
      },
      onConnectionStateChange: (state) => {
        setConnectionState(state);
        if (state === 'connected') {
          setIsConnected(true);
        } else if (state === 'disconnected' || state === 'failed') {
          setIsConnected(false);
        }
      },
      onPeerPresenceChange: (present) => {
        if (!present) {
          setIsConnected(false);
        }
      },
    });

    rtc.init();
    webrtcRef.current = rtc;
  };

  // Remote Commands
  const handleToggleCameraRecording = () => {
    if (!webrtcRef.current) return;
    if (telemetry.isRecordingLocally) {
      webrtcRef.current.sendCommand({ type: 'STOP_LOCAL_RECORDING' });
      setTelemetry((prev) => ({ ...prev, isRecordingLocally: false }));
    } else {
      webrtcRef.current.sendCommand({ type: 'START_LOCAL_RECORDING' });
      setTelemetry((prev) => ({ ...prev, isRecordingLocally: true, recordingDurationSec: 0 }));
    }
  };

  const handleToggleControllerRecording = async () => {
    if (isRecordingOnController) {
      if (controllerRecorderRef.current) {
        const item = await controllerRecorderRef.current.stop();
        setIsRecordingOnController(false);
        setControllerRecDuration(0);
        if (item) {
          setRecentRecordings((prev) => [item, ...prev]);
        }
      }
    } else {
      if (remoteStream) {
        controllerRecorderRef.current = new StreamRecorder('controller_remote', (sec) => {
          setControllerRecDuration(sec);
        });
        const ok = controllerRecorderRef.current.start(remoteStream, selectedQuality);
        if (ok) {
          setIsRecordingOnController(true);
        }
      } else {
        alert('Cannot record: Live stream is not currently streaming frames.');
      }
    }
  };

  const handleCaptureSnapshot = () => {
    if (!webrtcRef.current) return;
    webrtcRef.current.sendCommand({ type: 'CAPTURE_SNAPSHOT' });
  };

  const handleSwitchCamera = () => {
    if (!webrtcRef.current || isFlippingLens) return;
    setIsFlippingLens(true);
    const nextFacing: CameraFacing = telemetry.cameraFacing === 'user' ? 'environment' : 'user';
    webrtcRef.current.sendCommand({ type: 'SWITCH_CAMERA', facingMode: nextFacing });

    // Safety timeout in case response takes moment
    setTimeout(() => setIsFlippingLens(false), 2500);
  };

  const handleToggleTorch = () => {
    if (!webrtcRef.current) return;
    webrtcRef.current.sendCommand({ type: 'TOGGLE_TORCH', enabled: !telemetry.isTorchOn });
  };

  const handleSelectQuality = (quality: StreamQuality) => {
    setSelectedQuality(quality);
    if (webrtcRef.current) {
      webrtcRef.current.sendCommand({ type: 'SET_STREAM_QUALITY', quality });
    }
  };

  const toggleFullscreen = () => {
    if (!videoContainerRef.current) return;
    if (!document.fullscreenElement) {
      videoContainerRef.current.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-black text-zinc-100 flex flex-col justify-between p-4 md:p-6 max-w-6xl mx-auto">
      {/* Top Bar */}
      <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80 mb-4">
        <div className="flex items-center gap-3">
          <button
            onClick={onBackToHub}
            className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white transition"
            title="Back to Hub"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-base font-semibold text-white flex items-center gap-2">
              <Monitor className="w-4 h-4 text-cyan-400" />
              Remote Surveillance Controller
            </h1>
            <p className="text-xs text-zinc-400">
              {isConnected ? (
                <span className="text-emerald-400 font-medium flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  E2E Encrypted Live Feed (Room {roomId})
                </span>
              ) : (
                <span className="text-zinc-500">Pairing with camera phone...</span>
              )}
            </p>
          </div>
        </div>

        <button
          onClick={onLockToClock}
          className="flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
        >
          <Lock className="w-3.5 h-3.5 text-amber-400" />
          Lock to Clock
        </button>
      </div>

      {/* Connection Entry Bar (if not yet paired) */}
      {!isConnected && (
        <div className="p-6 rounded-2xl bg-zinc-950 border border-zinc-800 mb-6 text-center max-w-md mx-auto">
          <h2 className="text-base font-semibold text-white mb-2">Connect to Camera Phone</h2>
          <p className="text-xs text-zinc-400 mb-4">
            Enter the 6-digit room code shown on your camera phone:
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="e.g. 849201"
              maxLength={6}
              value={roomId}
              onChange={(e) => setRoomId(e.target.value.replace(/\D/g, ''))}
              className="flex-1 bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-2.5 font-mono text-center text-lg text-white tracking-widest focus:outline-none focus:border-cyan-500"
            />
            <button
              onClick={() => connectToRoom(roomId)}
              disabled={roomId.length < 4}
              className="px-6 py-2.5 rounded-xl bg-cyan-500 text-black font-semibold text-xs hover:bg-cyan-400 disabled:opacity-50 transition"
            >
              {connectionState === 'connecting' ? 'Connecting...' : 'Connect'}
            </button>
          </div>
        </div>
      )}

      {/* Main Surveillance Viewport */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="lg:col-span-3 space-y-4">
          <div
            ref={videoContainerRef}
            className="relative aspect-video rounded-2xl bg-zinc-950 border border-zinc-800 overflow-hidden flex items-center justify-center shadow-2xl"
          >
            <video
              ref={videoElementRef}
              autoPlay
              playsInline
              muted={isAudioMuted}
              style={
                isNightVisionActive
                  ? { filter: 'brightness(1.5) contrast(1.3) grayscale(0.85) sepia(0.3)' }
                  : undefined
              }
              className={`w-full h-full object-contain ${!remoteStream ? 'hidden' : 'block'}`}
            />

            {!remoteStream && (
              <div className="text-center p-8">
                <Monitor className="w-12 h-12 text-zinc-700 mx-auto mb-3 animate-pulse" />
                <h3 className="text-sm font-medium text-zinc-400">Waiting for Camera Stream</h3>
                <p className="text-xs text-zinc-600 max-w-xs mt-1">
                  Ensure the camera phone is running in Camera mode with room code{' '}
                  <span className="font-mono text-amber-400">{roomId || '---'}</span>.
                </p>
              </div>
            )}

            {/* In-Video Status Overlays */}
            {remoteStream && (
              <div className="absolute top-3 left-3 flex flex-wrap gap-2 pointer-events-none">
                <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/75 backdrop-blur-md border border-zinc-800 text-[11px] font-mono text-emerald-400">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  LIVE {selectedQuality}
                </span>

                {isNightVisionActive && (
                  <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-950/80 backdrop-blur-md border border-emerald-800 text-[11px] font-mono text-emerald-400">
                    <Sparkles className="w-3 h-3" />
                    NIGHT VISION
                  </span>
                )}

                {telemetry.isRecordingLocally && (
                  <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-950/80 backdrop-blur-md border border-red-800 text-[11px] font-mono text-red-400">
                    <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                    CAMERA REC: {Math.floor(telemetry.recordingDurationSec / 60)}:
                    {String(telemetry.recordingDurationSec % 60).padStart(2, '0')}
                  </span>
                )}

                {isRecordingOnController && (
                  <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-950/80 backdrop-blur-md border border-blue-800 text-[11px] font-mono text-blue-400">
                    <span className="w-2 h-2 rounded-full bg-blue-500 animate-ping" />
                    SAVING HERE: {Math.floor(controllerRecDuration / 60)}:
                    {String(controllerRecDuration % 60).padStart(2, '0')}
                  </span>
                )}
              </div>
            )}

            {/* In-video controls (audio, night vision & fullscreen) */}
            {remoteStream && (
              <div className="absolute top-3 right-3 flex items-center gap-2">
                <button
                  onClick={() => setIsNightVisionActive(!isNightVisionActive)}
                  className={`p-2 rounded-lg backdrop-blur-md border transition ${
                    isNightVisionActive
                      ? 'bg-emerald-950/80 border-emerald-500 text-emerald-400'
                      : 'bg-black/70 border-zinc-800 text-zinc-300 hover:text-white'
                  }`}
                  title={isNightVisionActive ? 'Disable Night Vision' : 'Enable Night Vision Boost'}
                >
                  <Sparkles className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setIsAudioMuted(!isAudioMuted)}
                  className="p-2 rounded-lg bg-black/70 backdrop-blur-md border border-zinc-800 text-zinc-300 hover:text-white transition"
                  title={isAudioMuted ? 'Unmute Audio' : 'Mute Audio'}
                >
                  {isAudioMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  onClick={toggleFullscreen}
                  className="p-2 rounded-lg bg-black/70 backdrop-blur-md border border-zinc-800 text-zinc-300 hover:text-white transition"
                  title="Toggle Fullscreen"
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>
            )}
          </div>

          {/* Primary Remote Controls Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {/* Control 1: Record On Camera Phone */}
            <button
              onClick={handleToggleCameraRecording}
              disabled={!isConnected}
              className={`p-3.5 rounded-xl border flex flex-col items-center justify-center gap-1.5 transition text-xs font-medium disabled:opacity-40 ${
                telemetry.isRecordingLocally
                  ? 'bg-red-950/80 border-red-600 text-red-200'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-200 hover:border-zinc-700'
              }`}
            >
              {telemetry.isRecordingLocally ? (
                <>
                  <Square className="w-5 h-5 text-red-500 fill-current" />
                  <span>Stop Phone Recording</span>
                </>
              ) : (
                <>
                  <Video className="w-5 h-5 text-red-500" />
                  <span>Record On Camera Phone</span>
                </>
              )}
            </button>

            {/* Control 2: Record To This Device */}
            <button
              onClick={handleToggleControllerRecording}
              disabled={!remoteStream}
              className={`p-3.5 rounded-xl border flex flex-col items-center justify-center gap-1.5 transition text-xs font-medium disabled:opacity-40 ${
                isRecordingOnController
                  ? 'bg-blue-950/80 border-blue-600 text-blue-200'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-200 hover:border-zinc-700'
              }`}
            >
              {isRecordingOnController ? (
                <>
                  <Square className="w-5 h-5 text-blue-400 fill-current" />
                  <span>Stop Saving to Device 2</span>
                </>
              ) : (
                <>
                  <HardDrive className="w-5 h-5 text-blue-400" />
                  <span>Record To This Device</span>
                </>
              )}
            </button>

            {/* Control 3: Capture Snapshot */}
            <button
              onClick={handleCaptureSnapshot}
              disabled={!isConnected}
              className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-200 hover:border-zinc-700 disabled:opacity-40 flex flex-col items-center justify-center gap-1.5 transition text-xs font-medium"
            >
              <Camera className="w-5 h-5 text-amber-400" />
              <span>Click Snapshot</span>
            </button>

            {/* Control 4: Flip Camera Lens */}
            <button
              onClick={handleSwitchCamera}
              disabled={!isConnected || isFlippingLens}
              className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-200 hover:border-zinc-700 disabled:opacity-40 flex flex-col items-center justify-center gap-1.5 transition text-xs font-medium"
            >
              <RefreshCw
                className={`w-5 h-5 text-emerald-400 ${isFlippingLens ? 'animate-spin' : ''}`}
              />
              <span>
                {isFlippingLens ? 'Flipping...' : `Flip Lens (${telemetry.cameraFacing === 'user' ? 'Front' : 'Rear'})`}
              </span>
            </button>
          </div>
        </div>

        {/* Right Column: Quality Controls, Telemetry & Captures Gallery */}
        <div className="space-y-4">
          {/* QUALITY SELECTION CARD */}
          <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
                Recording Quality
              </h3>
              <span className="text-[10px] font-mono text-zinc-500 uppercase">
                {selectedQuality} Active
              </span>
            </div>

            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Lower quality uses significantly less storage and stops thermal lag on older phones:
            </p>

            <div className="space-y-2">
              {[
                {
                  id: '360p',
                  name: 'Low / Battery Saver',
                  res: '360p @ 15fps',
                  storage: '~200 MB/hr · Zero Lag',
                },
                {
                  id: '480p',
                  name: 'Medium / Balanced',
                  res: '480p @ 20fps',
                  storage: '~450 MB/hr',
                },
                {
                  id: '720p',
                  name: 'High / HD Detail',
                  res: '720p @ 24fps',
                  storage: '~1.1 GB/hr',
                },
              ].map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => handleSelectQuality(opt.id as StreamQuality)}
                  className={`w-full p-2.5 rounded-xl border text-left transition flex items-center justify-between ${
                    selectedQuality === opt.id
                      ? 'border-amber-500 bg-amber-500/10 text-white'
                      : 'border-zinc-800 bg-zinc-900/40 text-zinc-400 hover:text-white'
                  }`}
                >
                  <div>
                    <div className="text-xs font-medium">{opt.name}</div>
                    <div className="text-[10px] text-zinc-500">{opt.storage}</div>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800">
                    {opt.res}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Telemetry Card */}
          <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
              <span>Camera Phone Diagnostics</span>
              {telemetry.hasTorch && (
                <button
                  onClick={handleToggleTorch}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium border ${
                    telemetry.isTorchOn
                      ? 'bg-amber-500/20 border-amber-500 text-amber-400'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                  }`}
                >
                  Torch {telemetry.isTorchOn ? 'ON' : 'OFF'}
                </button>
              )}
            </h3>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80">
                <span className="text-[10px] text-zinc-500 block">Battery Level</span>
                <span className="font-mono font-medium text-zinc-200">
                  {telemetry.batteryLevel !== null ? `${telemetry.batteryLevel}%` : 'Unknown'}
                  {telemetry.isCharging && ' ⚡'}
                </span>
              </div>

              <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80">
                <span className="text-[10px] text-zinc-500 block">Active Lens</span>
                <span className="font-mono font-medium text-zinc-200 capitalize">
                  {telemetry.cameraFacing}
                </span>
              </div>

              <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80">
                <span className="text-[10px] text-zinc-500 block">On-Phone Rec</span>
                <span className="font-mono font-medium text-zinc-200">
                  {telemetry.isRecordingLocally ? 'Active' : 'Standby'}
                </span>
              </div>

              <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80">
                <span className="text-[10px] text-zinc-500 block">Connection</span>
                <span className="font-mono font-medium text-emerald-400 capitalize">
                  {connectionState}
                </span>
              </div>
            </div>

            <div className="text-[11px] text-zinc-500 pt-1 leading-relaxed">
              💡 <strong>On-Device Recording:</strong> The phone records locally into its secure vault. You can close this monitor anytime and recording will continue uninterrupted.
            </div>
          </div>

          {/* Recent Captures */}
          <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-3 flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5 text-cyan-400" />
              Session Captures ({recentRecordings.length})
            </h3>

            <div className="space-y-2 max-h-56 overflow-y-auto">
              {recentRecordings.map((rec) => (
                <div
                  key={rec.id}
                  className="flex items-center justify-between p-2 rounded-xl bg-zinc-900/60 border border-zinc-800 text-xs"
                >
                  <div className="truncate pr-2">
                    <span className="font-medium text-zinc-200 block truncate">
                      {rec.type === 'video' ? 'Video Recording' : 'Photo Snapshot'}
                    </span>
                    <span className="text-[10px] text-zinc-500 font-mono">
                      {new Date(rec.timestamp).toLocaleTimeString()} · {Math.round(rec.sizeBytes / 1024)} KB
                    </span>
                  </div>
                  <button
                    onClick={() => downloadRecording(rec)}
                    className="p-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:text-white"
                    title="Download"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              {recentRecordings.length === 0 && (
                <p className="text-center text-xs text-zinc-600 py-4">No captures yet this session</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Captured Snapshot Modal Preview */}
      {capturedSnapshot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4 animate-in fade-in">
          <div className="w-full max-w-lg rounded-2xl bg-zinc-950 border border-zinc-800 p-5 shadow-2xl">
            <div className="flex justify-between items-center mb-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-amber-400" />
                Snapshot Captured
              </h3>
              <button
                onClick={() => setCapturedSnapshot(null)}
                className="text-zinc-500 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={capturedSnapshot}
              alt="Snapshot"
              className="w-full aspect-video object-cover rounded-xl border border-zinc-800 mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setCapturedSnapshot(null)}
                className="px-4 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-300 hover:text-white"
              >
                Close
              </button>
              <a
                href={capturedSnapshot}
                download={`snapshot_${Date.now()}.jpg`}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-black font-semibold text-xs hover:bg-amber-400"
              >
                <Download className="w-3.5 h-3.5" />
                Download Snapshot
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
