import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import { CameraFacing, DeviceTelemetry, RemoteCommand, SavedRecording, StreamQuality } from '../types';
import {
  WebRTCManager,
  getCameraMediaStream,
  switchCameraTrackSafely,
  toggleTorch,
  captureFrameFromStream,
} from '../services/webrtc';
import { StreamRecorder } from '../services/recorder';
import { saveRecording } from '../services/storage';
import {
  startBackgroundCpuKeepAlive,
  attachCameraAutoRecovery,
} from '../services/backgroundService';
import {
  Camera,
  RefreshCw,
  Flashlight,
  Video,
  Square,
  Shield,
  EyeOff,
  Eye,
  ArrowLeft,
  QrCode,
  Copy,
  Check,
  Clock,
  Gauge,
} from 'lucide-react';

interface CameraNodeProps {
  roomId: string;
  onSetRoomId: (id: string) => void;
  onReturnToDisguise: () => void;
  onBackToHub: () => void;
  streamRecorderRef: React.MutableRefObject<StreamRecorder | null>;
  webrtcManagerRef: React.MutableRefObject<WebRTCManager | null>;
  localStreamRef: React.MutableRefObject<MediaStream | null>;
  onRecordingStateChange?: (state: { isRecording: boolean; durationSec: number }) => void;
}

export const CameraNode: React.FC<CameraNodeProps> = ({
  roomId,
  onSetRoomId,
  onReturnToDisguise,
  onBackToHub,
  streamRecorderRef,
  webrtcManagerRef,
  localStreamRef,
  onRecordingStateChange,
}) => {
  const [facingMode, setFacingMode] = useState<CameraFacing>('environment');
  const [currentQuality, setCurrentQuality] = useState<StreamQuality>('360p'); // 360p for low power on Android 7
  const [isTorchOn, setIsTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [isPeerConnected, setIsPeerConnected] = useState(false);
  const [hideLocalPreview, setHideLocalPreview] = useState(false); // Visible by default so user can verify framing
  const [copiedCode, setCopiedCode] = useState(false);
  const [isFlipping, setIsFlipping] = useState(false);

  // Recording state
  const [isRecordingLocally, setIsRecordingLocally] = useState(false);
  const [recordingDurationSec, setRecordingDurationSec] = useState(0);
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [isCharging, setIsCharging] = useState<boolean | null>(null);

  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);

  // Initialize Camera stream if not already active
  useEffect(() => {
    let isMounted = true;

    const startCamera = async () => {
      try {
        if (!localStreamRef.current) {
          const stream = await getCameraMediaStream(facingMode, currentQuality);
          if (!isMounted) return;
          localStreamRef.current = stream;
        }

        if (videoPreviewRef.current && localStreamRef.current) {
          videoPreviewRef.current.srcObject = localStreamRef.current;
        }

        // Check torch capability
        const track = localStreamRef.current?.getVideoTracks()[0];
        const caps = (track?.getCapabilities?.() as { torch?: boolean }) || {};
        setHasTorch(!!caps.torch);

        // Init recorder if not yet instantiated
        if (!streamRecorderRef.current) {
          streamRecorderRef.current = new StreamRecorder('camera_local', (sec) => {
            setRecordingDurationSec(sec);
            onRecordingStateChange?.({ isRecording: true, durationSec: sec });
          });
        }

        // Init WebRTC Manager if not already connected
        if (!webrtcManagerRef.current) {
          const rtc = new WebRTCManager({
            roomId,
            role: 'camera',
            onPeerPresenceChange: (present) => {
              setIsPeerConnected(present);
              if (present) sendTelemetryUpdate();
            },
            onCommand: handleRemoteCommand,
          });

          await rtc.init(localStreamRef.current);
          webrtcManagerRef.current = rtc;
        }

        // Activate background CPU keepalive for Android 7 & 8
        startBackgroundCpuKeepAlive();

        // Attach watchdog for screen-off / lock-screen recovery
        if (localStreamRef.current) {
          attachCameraAutoRecovery(localStreamRef.current, async (newTrack) => {
            if (videoPreviewRef.current) {
              videoPreviewRef.current.srcObject = localStreamRef.current;
            }
            await webrtcManagerRef.current?.replaceVideoTrack(newTrack);
            sendTelemetryUpdate();
          });
        }
      } catch (err) {
        console.error('Camera initialization failed:', err);
      }
    };

    startCamera();

    // Generate QR Code URL with direct controller pairing link
    const controllerUrl = `${window.location.origin}/#controller?room=${roomId}`;
    QRCode.toDataURL(controllerUrl, {
      margin: 1,
      width: 256,
      color: { dark: '#000000', light: '#ffffff' },
    }).then(setQrCodeDataUrl);

    // Battery monitoring
    if ('getBattery' in navigator) {
      (navigator as any).getBattery?.().then((bat: any) => {
        setBatteryLevel(Math.round(bat.level * 100));
        setIsCharging(bat.charging);
      });
    }

    return () => {
      isMounted = false;
    };
  }, [roomId]);

  // Periodic telemetry broadcast every 4s
  useEffect(() => {
    const interval = setInterval(() => {
      if (isPeerConnected && webrtcManagerRef.current) {
        sendTelemetryUpdate();
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [
    isPeerConnected,
    isRecordingLocally,
    recordingDurationSec,
    facingMode,
    isTorchOn,
    currentQuality,
    batteryLevel,
    isCharging,
  ]);

  const sendTelemetryUpdate = () => {
    if (!webrtcManagerRef.current) return;
    const telemetry: DeviceTelemetry = {
      batteryLevel,
      isCharging,
      isRecordingLocally: streamRecorderRef.current?.isRecording() || false,
      recordingDurationSec: streamRecorderRef.current?.getDuration() || 0,
      cameraFacing: facingMode,
      hasTorch,
      isTorchOn,
      quality: currentQuality,
      fps: currentQuality === '360p' ? 15 : currentQuality === '480p' ? 20 : 24,
      motionDetected: false,
      timestamp: Date.now(),
    };
    webrtcManagerRef.current.sendResponse({
      type: 'STATUS_UPDATE',
      telemetry,
    });
  };

  // Remote command handler
  const handleRemoteCommand = async (cmd: RemoteCommand) => {
    if (cmd.type === 'START_LOCAL_RECORDING') {
      if (localStreamRef.current && streamRecorderRef.current) {
        const success = streamRecorderRef.current.start(localStreamRef.current, currentQuality);
        if (success) {
          setIsRecordingLocally(true);
          onRecordingStateChange?.({ isRecording: true, durationSec: 0 });
          sendTelemetryUpdate();
        }
      }
    } else if (cmd.type === 'STOP_LOCAL_RECORDING') {
      if (streamRecorderRef.current) {
        await streamRecorderRef.current.stop();
        setIsRecordingLocally(false);
        setRecordingDurationSec(0);
        onRecordingStateChange?.({ isRecording: false, durationSec: 0 });
        sendTelemetryUpdate();
      }
    } else if (cmd.type === 'CAPTURE_SNAPSHOT') {
      if (localStreamRef.current) {
        const dataUrl = captureFrameFromStream(localStreamRef.current);
        if (dataUrl) {
          const snapshotItem: SavedRecording = {
            id: `snap_${Date.now()}`,
            timestamp: Date.now(),
            type: 'snapshot',
            dataUrl,
            sizeBytes: Math.round(dataUrl.length * 0.75),
            source: 'camera_local',
            filename: `snapshot_${Date.now()}.jpg`,
            quality: currentQuality,
          };
          await saveRecording(snapshotItem);

          webrtcManagerRef.current?.sendResponse({
            type: 'SNAPSHOT_RESULT',
            dataUrl,
            timestamp: Date.now(),
          });
        }
      }
    } else if (cmd.type === 'SWITCH_CAMERA') {
      await switchCamera(cmd.facingMode);
    } else if (cmd.type === 'SET_STREAM_QUALITY') {
      await changeQuality(cmd.quality);
    } else if (cmd.type === 'TOGGLE_TORCH') {
      if (localStreamRef.current) {
        const ok = await toggleTorch(localStreamRef.current, cmd.enabled);
        if (ok) {
          setIsTorchOn(cmd.enabled);
          sendTelemetryUpdate();
        }
      }
    } else if (cmd.type === 'REQUEST_STATUS') {
      sendTelemetryUpdate();
    }
  };

  // Safe camera flip that prevents WebRTC disconnect and releases hardware smoothly
  const switchCamera = async (targetFacing?: CameraFacing) => {
    if (isFlipping || !localStreamRef.current) return;
    setIsFlipping(true);

    const nextFacing = targetFacing || (facingMode === 'user' ? 'environment' : 'user');

    try {
      const newVideoTrack = await switchCameraTrackSafely(
        localStreamRef.current,
        nextFacing,
        currentQuality
      );

      if (newVideoTrack) {
        setFacingMode(nextFacing);

        // Reconnect preview element
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = localStreamRef.current;
        }

        // Seamlessly replace video track inside the WebRTC PeerConnection
        await webrtcManagerRef.current?.replaceVideoTrack(newVideoTrack);

        // Check torch capabilities on the new track
        const caps = (newVideoTrack.getCapabilities?.() as { torch?: boolean }) || {};
        setHasTorch(!!caps.torch);
        setIsTorchOn(false);

        sendTelemetryUpdate();
      }
    } catch (err) {
      console.error('Error during safe camera flip:', err);
    } finally {
      setIsFlipping(false);
    }
  };

  // Adjust quality & resolution to save storage and prevent Android 7 lag
  const changeQuality = async (newQuality: StreamQuality) => {
    setCurrentQuality(newQuality);
    if (!localStreamRef.current) return;

    const videoTrack = localStreamRef.current.getVideoTracks()[0];
    if (videoTrack) {
      try {
        const width = newQuality === '360p' ? 640 : newQuality === '480p' ? 854 : 1280;
        const height = newQuality === '360p' ? 360 : newQuality === '480p' ? 480 : 720;
        const fps = newQuality === '360p' ? 15 : newQuality === '480p' ? 20 : 24;

        await videoTrack.applyConstraints({
          width: { ideal: width, max: width },
          height: { ideal: height, max: height },
          frameRate: { ideal: fps, max: fps },
        });
      } catch (e) {
        console.warn('Track constraint adjustment failed, falling back:', e);
      }
    }

    sendTelemetryUpdate();
  };

  const toggleLocalRecording = async () => {
    if (isRecordingLocally) {
      if (streamRecorderRef.current) {
        await streamRecorderRef.current.stop();
        setIsRecordingLocally(false);
        setRecordingDurationSec(0);
        onRecordingStateChange?.({ isRecording: false, durationSec: 0 });
        sendTelemetryUpdate();
      }
    } else {
      if (localStreamRef.current && streamRecorderRef.current) {
        const ok = streamRecorderRef.current.start(localStreamRef.current, currentQuality);
        if (ok) {
          setIsRecordingLocally(true);
          onRecordingStateChange?.({ isRecording: true, durationSec: 0 });
          sendTelemetryUpdate();
        }
      }
    }
  };

  const handleCaptureSnapshotLocally = async () => {
    if (localStreamRef.current) {
      const dataUrl = captureFrameFromStream(localStreamRef.current);
      if (dataUrl) {
        const item: SavedRecording = {
          id: `snap_${Date.now()}`,
          timestamp: Date.now(),
          type: 'snapshot',
          dataUrl,
          sizeBytes: Math.round(dataUrl.length * 0.75),
          source: 'camera_local',
          filename: `snapshot_${Date.now()}.jpg`,
          quality: currentQuality,
        };
        await saveRecording(item);
        alert('Snapshot saved to Vault!');
      }
    }
  };

  const copyRoomCode = () => {
    navigator.clipboard.writeText(roomId);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  return (
    <div className="min-h-screen w-full bg-black text-zinc-100 flex flex-col justify-between p-4 md:p-6 max-w-4xl mx-auto">
      {/* Top Header */}
      <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80">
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
              <Camera className="w-4 h-4 text-amber-500" />
              Camera Node Active
            </h1>
            <p className="text-xs text-zinc-400">
              {isPeerConnected ? (
                <span className="text-emerald-400 font-medium">Remote Controller Connected</span>
              ) : (
                <span className="text-zinc-500">Waiting for Controller...</span>
              )}
            </p>
          </div>
        </div>

        {/* Primary stealth action */}
        <button
          onClick={onReturnToDisguise}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 text-black font-semibold text-xs hover:bg-amber-400 active:scale-95 transition shadow-lg shadow-amber-500/20"
        >
          <Clock className="w-4 h-4" />
          Disguise as Dock Clock
        </button>
      </div>

      {/* Main Body Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 my-6">
        {/* Left Column: Video Preview & Power Saver */}
        <div className="md:col-span-2 space-y-4">
          <div className="relative aspect-video rounded-2xl bg-zinc-950 border border-zinc-800 overflow-hidden flex items-center justify-center">
            <video
              ref={videoPreviewRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover transition-opacity ${hideLocalPreview ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
            />

            {hideLocalPreview && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black">
                <EyeOff className="w-10 h-10 text-zinc-700 mb-2" />
                <h3 className="text-sm font-medium text-zinc-300">Screen Blanked (Zero GPU Power)</h3>
                <p className="text-xs text-zinc-500 max-w-xs mt-1">
                  Video preview rendering is stopped to eliminate lag and prevent overheating on Android 7. Camera is streaming normally.
                </p>
                <button
                  onClick={() => setHideLocalPreview(false)}
                  className="mt-4 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-300 hover:text-white transition"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Show Preview
                </button>
              </div>
            )}

            {!hideLocalPreview && (
              <div className="absolute top-3 right-3 flex items-center gap-2">
                <button
                  onClick={() => setHideLocalPreview(true)}
                  className="px-2.5 py-1 rounded-md bg-black/75 backdrop-blur-md border border-zinc-700 text-[11px] text-zinc-300 flex items-center gap-1"
                >
                  <EyeOff className="w-3 h-3" />
                  Blank Screen
                </button>
              </div>
            )}

            {isRecordingLocally && (
              <div className="absolute top-3 left-3 flex items-center gap-2 px-3 py-1 rounded-full bg-red-950/80 border border-red-800 text-red-400 text-xs font-mono">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                REC ON DEVICE: {Math.floor(recordingDurationSec / 60)}:
                {String(recordingDurationSec % 60).padStart(2, '0')}
              </div>
            )}
          </div>

          {/* Local Controls Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-zinc-950 border border-zinc-800">
            <div className="flex items-center gap-2">
              <button
                onClick={() => switchCamera()}
                disabled={isFlipping}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-300 hover:text-white transition disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isFlipping ? 'animate-spin text-amber-400' : ''}`} />
                Flip Lens ({facingMode === 'environment' ? 'Rear' : 'Front'})
              </button>

              {hasTorch && (
                <button
                  onClick={async () => {
                    if (localStreamRef.current) {
                      const next = !isTorchOn;
                      const ok = await toggleTorch(localStreamRef.current, next);
                      if (ok) setIsTorchOn(next);
                    }
                  }}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition ${
                    isTorchOn
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-400'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                  }`}
                >
                  <Flashlight className="w-3.5 h-3.5" />
                  {isTorchOn ? 'Torch On' : 'Torch'}
                </button>
              )}

              <button
                onClick={handleCaptureSnapshotLocally}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-300 hover:text-white transition"
              >
                <Camera className="w-3.5 h-3.5" />
                Snap Photo
              </button>
            </div>

            <div className="flex items-center gap-2">
              {/* Quality selector */}
              <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5 text-[11px]">
                {(['360p', '480p', '720p'] as StreamQuality[]).map((q) => (
                  <button
                    key={q}
                    onClick={() => changeQuality(q)}
                    className={`px-2 py-1 rounded font-mono transition ${
                      currentQuality === q
                        ? 'bg-amber-500 text-black font-semibold'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>

              <button
                onClick={toggleLocalRecording}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg font-medium text-xs transition ${
                  isRecordingLocally
                    ? 'bg-red-600 text-white hover:bg-red-500'
                    : 'bg-zinc-900 border border-zinc-700 text-zinc-200 hover:bg-zinc-800'
                }`}
              >
                {isRecordingLocally ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    Stop
                  </>
                ) : (
                  <>
                    <Video className="w-3.5 h-3.5 text-red-500" />
                    Record
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Right Column: 6-Digit Pairing & QR Code Card */}
        <div className="space-y-4">
          <div className="p-5 rounded-2xl bg-zinc-950 border border-zinc-800 text-center">
            <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block mb-1">
              Pairing Room Code
            </span>
            <div className="flex items-center justify-center gap-2 my-2">
              <span className="text-3xl font-mono font-bold tracking-widest text-amber-400">
                {roomId}
              </span>
              <button
                onClick={copyRoomCode}
                className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white"
                title="Copy Room Code"
              >
                {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 mb-4">
              Enter this 6-digit code on Device 2 (or scan the QR code) to establish encrypted P2P control.
            </p>

            {/* QR Code Container */}
            {qrCodeDataUrl ? (
              <div className="bg-white p-3 rounded-xl inline-block shadow-md">
                <img
                  src={qrCodeDataUrl}
                  alt="Pairing QR Code"
                  className="w-36 h-36 mx-auto object-contain"
                />
              </div>
            ) : (
              <div className="w-36 h-36 bg-zinc-900 rounded-xl mx-auto flex items-center justify-center text-zinc-600">
                <QrCode className="w-8 h-8" />
              </div>
            )}

            <div className="mt-4 text-[11px] text-zinc-500">
              {isPeerConnected ? (
                <span className="text-emerald-400 flex items-center justify-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Controller Online
                </span>
              ) : (
                <span className="flex items-center justify-center gap-1.5 text-zinc-500">
                  <span className="w-2 h-2 rounded-full bg-zinc-700" />
                  Waiting for Connection
                </span>
              )}
            </div>
          </div>

          {/* Quick Notice Card */}
          <div className="p-4 rounded-xl bg-zinc-950/80 border border-zinc-900 text-xs text-zinc-400 space-y-1.5">
            <div className="font-medium text-zinc-200 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-amber-500" />
              Discreet Background Operation
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-500">
              When you tap <strong>"Disguise as Dock Clock"</strong>, the phone displays a realistic bedside clock or simulated blackout screen. The camera and WebRTC feed keep running silently without visual recording clues.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
