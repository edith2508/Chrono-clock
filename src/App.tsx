import {useCallback, useEffect, useRef, useState} from 'react';
import {AppScreenMode} from './core/types';
import {useCameraNodeController} from './core/useCameraNodeController';
import {useMonitorFleet} from './core/useMonitorFleet';
import {isOnboardingCompleted} from './core/vaultDb';
import {ClockDisguise} from './components/ClockDisguise';
import {useFullscreen} from './hooks/useFullscreen';
import {PinSecurityModal} from './security/PinSecurityModal';
import {OnboardingModal} from './security/OnboardingModal';
import {ProfileHubScreen} from './security/ProfileHubScreen';
import {CameraDeviceView} from './security/CameraDeviceView';
import {MonitorConsoleView} from './security/MonitorConsoleView';
import {VaultView} from './security/VaultView';

export default function App() {
  const [currentMode, setCurrentMode] = useState<AppScreenMode>('disguise');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinModalMode, setPinModalMode] = useState<'unlock' | 'change'>('unlock');
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [pendingBlackout, setPendingBlackout] = useState(false);
  const [vaultRefreshToken, setVaultRefreshToken] = useState(0);

  // Camera Auto-Disguise Engine state
  const [autoDisguiseCountdownSec, setAutoDisguiseCountdownSec] = useState<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());

  const {isFullscreen, enterFullscreen, toggleFullscreen} = useFullscreen();

  const camera = useCameraNodeController({
    isCameraPreviewVisible: currentMode === 'camera',
    onTheftLockToClock: () => {
      setCurrentMode('disguise');
    },
  });

  const monitor = useMonitorFleet({
    enabled: currentMode === 'monitor',
    onVaultSaved: () => setVaultRefreshToken((t) => t + 1),
  });

  // Deep-link pairing URL support (?room=...&k=...)
  useEffect(() => {
    const hash = window.location.hash;
    const search = window.location.search;
    const queryStr = hash.includes('?')
      ? hash.split('?')[1]
      : search.startsWith('?')
        ? search.slice(1)
        : '';
    const params = new URLSearchParams(queryStr);
    const urlRoom = params.get('room')?.replace(/\D/g, '') || '';
    const urlKey = params.get('k') || params.get('key') || '';
    if (urlRoom && urlKey) {
      setCurrentMode('monitor');
      void monitor.pairAndConnectCamera({
        roomId: urlRoom,
        accessKey: urlKey,
        label: params.get('name') || undefined,
        transport: 'relay',
        autoReconnect: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Block mobile touch context-menus except on text inputs
  useEffect(() => {
    const preventMenu = (e: Event) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
    };
    document.addEventListener('contextmenu', preventMenu, {capture: true});
    return () => document.removeEventListener('contextmenu', preventMenu, {capture: true});
  }, []);

  // Reset Camera Auto-Disguise idle timer on user interaction while inside Camera View
  const resetActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
    setAutoDisguiseCountdownSec(null);
  }, []);

  useEffect(() => {
    if (!camera.isCameraActive || currentMode !== 'camera' || camera.policy.autoDisguiseDelaySec <= 0) {
      setAutoDisguiseCountdownSec(null);
      return;
    }

    lastActivityRef.current = Date.now();
    const delayMs = camera.policy.autoDisguiseDelaySec * 1000;

    const iv = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = Math.ceil((delayMs - elapsed) / 1000);
      if (remaining <= 0) {
        setAutoDisguiseCountdownSec(null);
        if (camera.policy.autoBlackoutAfterDisguise) {
          setPendingBlackout(true);
        }
        setCurrentMode('disguise');
      } else if (remaining <= 8) {
        setAutoDisguiseCountdownSec(remaining);
      } else {
        setAutoDisguiseCountdownSec(null);
      }
    }, 500);

    return () => window.clearInterval(iv);
  }, [
    camera.isCameraActive,
    camera.policy.autoBlackoutAfterDisguise,
    camera.policy.autoDisguiseDelaySec,
    currentMode,
  ]);

  const handlePinUnlocked = () => {
    setPinModalOpen(false);
    if (pinModalMode === 'change') return;

    if (!isOnboardingCompleted()) {
      setShowOnboarding(true);
      return;
    }
    if (camera.isCameraActive) {
      setCurrentMode('camera');
    } else {
      setCurrentMode('hub');
    }
  };

  const handleLockToClock = () => {
    setCurrentMode('disguise');
  };

  const handleStealthBlackout = () => {
    void enterFullscreen();
    setPendingBlackout(true);
    setCurrentMode('disguise');
  };

  return (
    <main
      onPointerDown={currentMode === 'camera' ? resetActivity : undefined}
      onKeyDown={currentMode === 'camera' ? resetActivity : undefined}
      className="h-dvh w-screen bg-black text-zinc-100 select-none overflow-y-auto overflow-x-hidden"
    >
      {currentMode === 'disguise' && (
        <ClockDisguise
          onTriggerSecretUnlock={() => {
            setPinModalMode('unlock');
            setPinModalOpen(true);
          }}
          isBackgroundActive={camera.isCameraActive}
          backgroundRecordingState={{
            isRecording: camera.isRecording,
            durationSec: camera.recordingDurationSec,
          }}
          liveCameraStream={camera.previewStream}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          forceBlackoutSignal={pendingBlackout}
          onClearBlackoutSignal={() => setPendingBlackout(false)}
          onQuickStealthBlackout={handleStealthBlackout}
        />
      )}

      {currentMode === 'hub' && (
        <ProfileHubScreen
          isCameraActive={camera.isCameraActive}
          isCameraRecording={camera.isRecording}
          pairedCamerasCount={monitor.slots.length}
          connectedCamerasCount={monitor.slots.filter((s) => s.status === 'connected').length}
          cameraRoomId={camera.roomId}
          onSelectProfile={(m) => setCurrentMode(m)}
          onLockToClock={handleLockToClock}
          onChangePin={() => {
            setPinModalMode('change');
            setPinModalOpen(true);
          }}
          onRelayConfigUpdated={() => {
            camera.reconnectRelay();
            monitor.reconnectAll();
          }}
        />
      )}

      {currentMode === 'camera' && (
        <CameraDeviceView
          roomId={camera.roomId}
          accessKey={camera.accessKey}
          policy={camera.policy}
          health={camera.health}
          trustedMonitors={camera.trustedMonitors}
          isCameraActive={camera.isCameraActive}
          hardwareStatus={camera.hardwareStatus}
          contentionNotice={camera.contentionNotice}
          previewStream={camera.previewStream}
          relayConnected={camera.relayConnected}
          linkPhase={camera.linkPhase}
          torchOn={camera.torchOn}
          sirenActive={camera.sirenActive}
          isRecording={camera.isRecording}
          recordingDurationSec={camera.recordingDurationSec}
          postMotionRemainingSec={camera.postMotionRemainingSec}
          motionDetected={camera.motionDetected}
          soundDetected={camera.soundDetected}
          tamperDetected={camera.tamperDetected}
          securityEvents={camera.securityEvents}
          activeTalkHolder={camera.activeTalkHolder}
          autoDisguiseCountdownSec={autoDisguiseCountdownSec}
          batteryUnrestricted={camera.batteryUnrestricted}
          onRequestBatteryExemption={camera.requestBatteryExemption}
          onCancelAutoDisguise={resetActivity}
          onStartCamera={camera.startCamera}
          onStopCamera={camera.stopCamera}
          onUpdatePolicy={(patch) => camera.updatePolicy(patch, 'Camera Device')}
          onToggleManualRec={camera.toggleManualRecording}
          onCaptureSnapshot={camera.captureSnapshot}
          onToggleTorch={camera.toggleTorch}
          onToggleSiren={camera.toggleSiren}
          onTriggerMotionTest={camera.triggerManualMotionTest}
          onTriggerTheftTest={camera.triggerTheftTest}
          onRevokeMonitor={camera.revokeMonitor}
          onDeleteMonitor={camera.deleteMonitor}
          onAcceptDirectQrOffer={camera.acceptDirectQrOffer}
          onForceRecoverHardware={camera.forceRecoverHardware}
          onUnlockAudio={camera.unlockSpeakerAudio}
          onReconnectRelay={camera.reconnectRelay}
          onOpenVault={() => setCurrentMode('vault')}
          onBackToHub={() => setCurrentMode('hub')}
          onLockToClock={handleLockToClock}
          onStealthBlackout={handleStealthBlackout}
        />
      )}

      {currentMode === 'monitor' && (
        <MonitorConsoleView
          deviceInfo={monitor.deviceInfo}
          slots={monitor.slots}
          focusedRoomId={monitor.focusedRoomId}
          onSelectFocus={(id) => monitor.setFocusedRoomId(id)}
          alerts={monitor.alerts}
          onDismissAlert={monitor.dismissAlert}
          onDismissAllAlerts={monitor.dismissAllAlerts}
          onPairCredentials={monitor.pairAndConnectCamera}
          onPairOfflinePin={monitor.pairViaOfflinePin}
          onCreateDirectOffer={monitor.createDirectQrOffer}
          onAcceptDirectAnswer={monitor.acceptDirectQrAnswer}
          onReconnect={monitor.reconnectCamera}
          onRemoveCamera={monitor.removeCamera}
          onUpdateRemotePolicy={monitor.updateRemotePolicy}
          onToggleCamRec={monitor.toggleRemoteCameraRec}
          onToggleMonitorRec={monitor.toggleMonitorRecording}
          onCaptureSnapshot={monitor.captureMonitorSnapshot}
          onToggleTorch={monitor.toggleRemoteTorch}
          onSetSiren={monitor.setRemoteSiren}
          onRestartRemoteStream={monitor.restartRemoteStream}
          onTriggerRemoteMotionTest={monitor.triggerRemoteMotionTest}
          onStartHoldTalk={monitor.startHoldToTalk}
          onStopHoldTalk={monitor.stopHoldToTalk}
          onToggleLockTalk={monitor.toggleLockToTalk}
          onSendSpeakPreset={monitor.sendSpeakPreset}
          onToggleSpeakerMute={monitor.toggleSlotSpeakerMute}
          onFocusNext={monitor.focusNextCamera}
          onFocusPrev={monitor.focusPrevCamera}
          onFleetArm={monitor.setFleetArmStatus}
          onSilenceAllSirens={monitor.silenceFleetSirens}
          onRefreshRemoteVault={monitor.requestRemoteVaultList}
          onToggleRemoteVaultLock={monitor.toggleRemoteVaultItemLock}
          onDeleteRemoteVault={monitor.deleteRemoteVaultItem}
          onPullRemoteVault={monitor.pullRemoteVaultItem}
          onCancelPullRemoteVault={monitor.cancelRemoteVaultPull}
          autoSyncProtected={monitor.autoSyncProtected}
          onToggleAutoSyncProtected={monitor.setAutoSyncProtected}
          vaultRefreshToken={vaultRefreshToken}
          onBackToHub={() => setCurrentMode('hub')}
          onLockToClock={handleLockToClock}
        />
      )}

      {currentMode === 'vault' && (
        <VaultView
          refreshToken={vaultRefreshToken}
          onBack={() => setCurrentMode('hub')}
        />
      )}

      <PinSecurityModal
        isOpen={pinModalOpen}
        mode={pinModalMode}
        onSuccess={handlePinUnlocked}
        onClose={() => setPinModalOpen(false)}
      />

      {showOnboarding && (
        <OnboardingModal
          onFinish={() => {
            setShowOnboarding(false);
            setCurrentMode('hub');
          }}
        />
      )}
    </main>
  );
}
