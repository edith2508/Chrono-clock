import { useState, useEffect, useRef } from 'react';
import { AppMode } from './types';
import { ClockDisguise } from './components/ClockDisguise';
import { PinUnlockModal } from './components/PinUnlockModal';
import { StealthHub } from './components/StealthHub';
import { CameraNode } from './components/CameraNode';
import { ControllerConsole } from './components/ControllerConsole';
import { RecordingsVault } from './components/RecordingsVault';
import { WebRTCManager } from './services/webrtc';
import { StreamRecorder } from './services/recorder';

export default function App() {
  const [currentMode, setCurrentMode] = useState<AppMode | 'hub'>('disguise');
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [roomId, setRoomId] = useState<string>('');
  const [controllerInitialRoom, setControllerInitialRoom] = useState<string>('');

  // Background camera & recording state references
  const localStreamRef = useRef<MediaStream | null>(null);
  const webrtcManagerRef = useRef<WebRTCManager | null>(null);
  const streamRecorderRef = useRef<StreamRecorder | null>(null);

  const [isCameraActiveInBackground, setIsCameraActiveInBackground] = useState(false);
  const [backgroundRecordingState, setBackgroundRecordingState] = useState<{
    isRecording: boolean;
    durationSec: number;
  }>({ isRecording: false, durationSec: 0 });

  // Generate 6-digit room code on first load or inspect URL hash/search
  useEffect(() => {
    // Generate random 6-digit room code
    const generated = String(Math.floor(100000 + Math.random() * 900000));
    setRoomId(generated);

    // Check URL parameters for direct controller room pairing
    const hash = window.location.hash;
    const search = window.location.search;
    let urlRoom = '';

    if (hash.includes('room=')) {
      const match = hash.match(/room=([0-9a-zA-Z]+)/);
      if (match && match[1]) urlRoom = match[1];
    } else if (search.includes('room=')) {
      const match = search.match(/room=([0-9a-zA-Z]+)/);
      if (match && match[1]) urlRoom = match[1];
    }

    if (urlRoom) {
      setControllerInitialRoom(urlRoom);
      // If controller param present in URL, open controller mode directly
      setCurrentMode('controller');
    }
  }, []);

  // Update background state flags
  const handleRecordingStateChange = (state: { isRecording: boolean; durationSec: number }) => {
    setBackgroundRecordingState(state);
  };

  const handleSecretUnlock = () => {
    setIsPinModalOpen(true);
  };

  const handlePinSuccess = () => {
    setIsPinModalOpen(false);
    if (isCameraActiveInBackground) {
      setCurrentMode('camera_node');
    } else {
      setCurrentMode('hub');
    }
  };

  const handleReturnToDisguise = () => {
    if (localStreamRef.current) {
      setIsCameraActiveInBackground(true);
    }
    setCurrentMode('disguise');
  };

  const handleLockToClock = () => {
    setCurrentMode('disguise');
  };

  return (
    <main className="min-h-screen bg-black text-slate-100 select-none font-sans overflow-x-hidden">
      {/* 1. DISGUISE CLOCK VIEW (DEFAULT) */}
      {currentMode === 'disguise' && (
        <ClockDisguise
          onTriggerSecretUnlock={handleSecretUnlock}
          isBackgroundActive={isCameraActiveInBackground}
          backgroundRecordingState={backgroundRecordingState}
          liveCameraStream={localStreamRef.current}
        />
      )}

      {/* 2. STEALTH OPERATIONS HUB */}
      {currentMode === 'hub' && (
        <StealthHub
          onSelectMode={(mode) => {
            if (mode === 'camera_node') {
              setIsCameraActiveInBackground(true);
            }
            setCurrentMode(mode);
          }}
          onLockToClock={handleLockToClock}
          onChangePin={() => setIsPinModalOpen(true)}
          isCameraActive={isCameraActiveInBackground}
          currentRoomId={roomId}
        />
      )}

      {/* 3. CAMERA PHONE NODE MODE */}
      {currentMode === 'camera_node' && (
        <CameraNode
          roomId={roomId}
          onSetRoomId={setRoomId}
          onReturnToDisguise={handleReturnToDisguise}
          onBackToHub={() => setCurrentMode('hub')}
          streamRecorderRef={streamRecorderRef}
          webrtcManagerRef={webrtcManagerRef}
          localStreamRef={localStreamRef}
          onRecordingStateChange={handleRecordingStateChange}
        />
      )}

      {/* 4. REMOTE SURVEILLANCE CONTROLLER */}
      {currentMode === 'controller' && (
        <ControllerConsole
          initialRoomId={controllerInitialRoom || roomId}
          onBackToHub={() => setCurrentMode('hub')}
          onLockToClock={handleLockToClock}
        />
      )}

      {/* 5. ON-DEVICE RECORDINGS VAULT */}
      {currentMode === 'vault' && (
        <RecordingsVault
          onBackToHub={() => setCurrentMode('hub')}
          onLockToClock={handleLockToClock}
        />
      )}

      {/* SECRET PIN MODAL */}
      <PinUnlockModal
        isOpen={isPinModalOpen}
        onSuccess={handlePinSuccess}
        onClose={() => setIsPinModalOpen(false)}
      />
    </main>
  );
}
