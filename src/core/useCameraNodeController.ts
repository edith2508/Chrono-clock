import {useCallback, useEffect, useRef, useState} from 'react';
import {
  CameraHardwareStatus,
  CameraHealthTelemetry,
  CameraPolicy,
  CameraProtocolMessage,
  ConnectionLinkPhase,
  MonitorCommandPayload,
  TrustedMonitorPeer,
  VaultMediaItem,
} from './types';
import {CameraMediaPipeline, isScheduleWindowActive} from './mediaPipeline';
import {
  applyHardwareTorch,
  getBatteryHealth,
  getRuntimeLabel,
  getStorageQuotaStats,
  setNativeForegroundService,
  trackHasTorch,
} from './platform';
import {
  deleteVaultItem,
  getCameraPolicy,
  getOrCreateCameraAccessKey,
  getOrCreateCameraRoomId,
  getTrustedMonitors,
  getVaultItemById,
  getVaultSummary,
  listVaultMetadata,
  removeTrustedMonitor,
  saveCameraPolicy,
  saveVaultItem,
  setMonitorRevoked,
  toggleVaultItemLock,
  upsertTrustedMonitor,
} from './vaultDb';
import {
  createRoomCryptoContext,
  EncryptedEnvelope,
  isEncryptedEnvelope,
  RoomCryptoContext,
} from '../services/cryptoTrust';
import {
  playShutterSound,
  startDeterrentSiren,
  stopDeterrentSiren,
  unlockAudioPlayback,
} from '../services/sound';
import {getAsyncProductionRtcConfig, getProductionRtcConfig, resolveRelayWsUrl} from './relayConfig';

interface ConnectedMonitorPeer {
  clientId: string;
  monitorId: string;
  monitorName: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  authenticated: boolean;
  remoteDescSet: boolean;
  pendingIce: RTCIceCandidateInit[];
  talkAudioEl: HTMLAudioElement | null;
}

export {isScheduleWindowActive};

export function useCameraNodeController(options?: {
  onTheftLockToClock?: (reason: string) => void;
  isCameraPreviewVisible?: boolean;
}) {
  const [roomId] = useState(() => getOrCreateCameraRoomId());
  const [accessKey] = useState(() => getOrCreateCameraAccessKey());
  const [policy, setPolicyState] = useState<CameraPolicy>(() => getCameraPolicy());
  const [trustedMonitors, setTrustedMonitors] = useState<TrustedMonitorPeer[]>(() =>
    getTrustedMonitors()
  );
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [hardwareStatus, setHardwareStatus] = useState<CameraHardwareStatus>('stopped');
  const [contentionNotice, setContentionNotice] = useState<string | null>(null);
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const [relayConnected, setRelayConnected] = useState(false);
  const [linkPhase, setLinkPhase] = useState<ConnectionLinkPhase>('idle');
  const [torchOn, setTorchOn] = useState(false);
  const [sirenActive, setSirenActive] = useState(false);
  const [motionDetected, setMotionDetected] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [manualRecordLock, setManualRecordLock] = useState(false);
  const [recordingDurationSec, setRecordingDurationSec] = useState(0);
  const [postMotionRemainingSec, setPostMotionRemainingSec] = useState<number | null>(null);
  const [activeTalkHolder, setActiveTalkHolder] = useState<{
    monitorId: string;
    monitorName: string;
    acquiredAt: number;
  } | null>(null);
  const [health, setHealth] = useState<CameraHealthTelemetry>(() => ({
    cameraId: roomId,
    cameraName: policy.cameraName,
    policyVersion: policy.policyVersion,
    updatedBy: policy.updatedBy,
    runtime: getRuntimeLabel(),
    foregroundServiceActive: false,
    hardwareStatus: 'stopped',
    contentionNotice: null,
    batteryPct: null,
    isCharging: null,
    storageUsedMB: 0,
    storageQuotaMB: 512,
    vaultItemCount: 0,
    lockedItemCount: 0,
    actualWidth: 1280,
    actualHeight: 720,
    fps: 25,
    hasTorch: false,
    torchOn: false,
    sirenActive: false,
    uptimeSec: 0,
    transport: policy.preferredTransport,
    relayConnected: false,
    linkPhase: 'idle',
    rttMs: null,
    bitrateKbps: null,
    connectedMonitorsCount: 0,
    connectedMonitorNames: [],
    scheduleArmedNow: isScheduleWindowActive(policy),
    isRecording: false,
    recordingReason: 'none',
    recordingDurationSec: 0,
    manualRecordLock: false,
    postMotionRemainingSec: null,
    motionDetected: false,
    motionScore: 0,
    activeTalkHolder: null,
    timestamp: Date.now(),
  }));

  const policyRef = useRef(policy);
  policyRef.current = policy;
  const healthRef = useRef(health);
  healthRef.current = health;
  const activeRef = useRef(isCameraActive);
  activeRef.current = isCameraActive;
  const startedAtRef = useRef<number>(Date.now());
  const dimsRef = useRef({width: 1280, height: 720, fps: 25});
  const motionScoreRef = useRef(0);
  const manualLockRef = useRef(false);
  manualLockRef.current = manualRecordLock;
  const talkHolderRef = useRef(activeTalkHolder);
  talkHolderRef.current = activeTalkHolder;
  const torchOnRef = useRef(torchOn);
  torchOnRef.current = torchOn;
  const sirenActiveRef = useRef(sirenActive);
  sirenActiveRef.current = sirenActive;
  const relayConnectedRef = useRef(relayConnected);
  relayConnectedRef.current = relayConnected;
  const linkPhaseRef = useRef(linkPhase);
  linkPhaseRef.current = linkPhase;
  const hardwareStatusRef = useRef(hardwareStatus);
  hardwareStatusRef.current = hardwareStatus;
  const contentionNoticeRef = useRef(contentionNotice);
  contentionNoticeRef.current = contentionNotice;
  const motionDetectedRef = useRef(motionDetected);
  motionDetectedRef.current = motionDetected;
  const previewVisibleRef = useRef(Boolean(options?.isCameraPreviewVisible ?? true));
  previewVisibleRef.current = Boolean(options?.isCameraPreviewVisible ?? true);
  const fgActiveRef = useRef(false);

  const pipelineRef = useRef<CameraMediaPipeline | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const offlineWsRef = useRef<WebSocket | null>(null);
  const cryptoRef = useRef<RoomCryptoContext | null>(null);
  const peersRef = useRef<Map<string, ConnectedMonitorPeer>>(new Map());
  const wakeLockRef = useRef<{release?: () => Promise<void>} | null>(null);
  const wsReconnectTimerRef = useRef<number | null>(null);
  const offlineWsReconnectTimerRef = useRef<number | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const strobeTimerRef = useRef<number | null>(null);
  const strobeStateRef = useRef(false);
  const wasChargingRef = useRef<boolean | null>(null);
  const lastTheftTriggeredRef = useRef<number>(0);

  const recStartMsRef = useRef<number>(0);
  const postTimerDeadlineRef = useRef<number | null>(null);
  const motionClearTimerRef = useRef<number | null>(null);
  const vaultSummaryRef = useRef({
    count: 0,
    lockedCount: 0,
    usedMB: 0,
    quotaMB: 512,
    lastSyncedAt: 0,
  });

  const refreshVaultSummary = useCallback(async () => {
    const [sum, stor] = await Promise.all([getVaultSummary(roomId), getStorageQuotaStats()]);
    vaultSummaryRef.current = {
      count: sum.count,
      lockedCount: sum.lockedCount,
      usedMB: stor.usedMB,
      quotaMB: stor.quotaMB,
      lastSyncedAt: Date.now(),
    };
  }, [roomId]);

  const stopTorchStrobe = useCallback(() => {
    if (strobeTimerRef.current !== null) {
      clearInterval(strobeTimerRef.current);
      strobeTimerRef.current = null;
    }
    strobeStateRef.current = false;
  }, []);

  const syncTalkAudioElements = useCallback((holderMonitorId: string | null) => {
    peersRef.current.forEach((peer) => {
      if (!peer.talkAudioEl) return;
      const isHolder = Boolean(holderMonitorId && peer.monitorId === holderMonitorId);
      peer.talkAudioEl.muted = !isHolder;
      peer.talkAudioEl.volume = isHolder ? 1.0 : 0.0;
      if (isHolder) {
        void unlockAudioPlayback();
        void peer.talkAudioEl.play().catch(() => {});
      }
    });
  }, []);

  const cleanupPeer = useCallback(
    (peerKey: string) => {
      const peer = peersRef.current.get(peerKey);
      if (!peer) return;
      peersRef.current.delete(peerKey);
      if (peer.talkAudioEl) {
        try {
          peer.talkAudioEl.pause();
          peer.talkAudioEl.srcObject = null;
        } catch {}
        peer.talkAudioEl = null;
      }
      if (peer.dc) {
        try {
          peer.dc.close();
        } catch {}
      }
      try {
        peer.pc.close();
      } catch {}

      if (talkHolderRef.current?.monitorId === peer.monitorId) {
        setActiveTalkHolder(null);
        talkHolderRef.current = null;
      }
      if (peersRef.current.size === 0 && activeRef.current) {
        setLinkPhase(relayConnectedRef.current ? 'waiting_peer' : 'recovering');
      }
      pipelineRef.current?.setPowerContext({
        monitorsConnected: peersRef.current.size,
      });
    },
    []
  );

  const sendToPeer = useCallback(
    async (peer: ConnectedMonitorPeer, msg: CameraProtocolMessage) => {
      const ctx = cryptoRef.current;
      if (!ctx || !peer.dc || peer.dc.readyState !== 'open') return;
      try {
        const envelope = await ctx.encrypt(msg);
        peer.dc.send(JSON.stringify(envelope));
      } catch {}
    },
    []
  );

  const broadcastToMonitors = useCallback(async (msg: CameraProtocolMessage) => {
    const ctx = cryptoRef.current;
    if (!ctx || peersRef.current.size === 0) return;
    let hasOpenPeer = false;
    peersRef.current.forEach((peer) => {
      if (peer.dc && peer.dc.readyState === 'open' && peer.authenticated) {
        hasOpenPeer = true;
      }
    });
    if (!hasOpenPeer) return;

    let payload: string;
    try {
      const envelope = await ctx.encrypt(msg);
      payload = JSON.stringify(envelope);
    } catch {
      return;
    }
    peersRef.current.forEach((peer) => {
      if (peer.dc && peer.dc.readyState === 'open' && peer.authenticated) {
        try {
          peer.dc.send(payload);
        } catch {}
      }
    });
  }, []);

  const replacePeerTracks = useCallback((stream: MediaStream) => {
    const newVideo = stream.getVideoTracks()[0] || null;
    const newAudio = stream.getAudioTracks()[0] || null;
    peersRef.current.forEach((peer) => {
      const senders = peer.pc.getSenders();
      for (const sender of senders) {
        if (sender.track?.kind === 'video' && newVideo) {
          void sender.replaceTrack(newVideo).catch(() => {});
        } else if (sender.track?.kind === 'audio' && newAudio) {
          void sender.replaceTrack(newAudio).catch(() => {});
        }
      }
    });
  }, []);

  const updateAndBroadcastPolicy = useCallback(
    (patch: Partial<CameraPolicy>, actor: string) => {
      const current = policyRef.current;
      const next: CameraPolicy = {
        ...current,
        ...patch,
        antiTheft: patch.antiTheft
          ? {...current.antiTheft, ...patch.antiTheft}
          : current.antiTheft,
        policyVersion: current.policyVersion + 1,
        updatedAt: Date.now(),
        updatedBy: actor,
      };
      policyRef.current = next;
      saveCameraPolicy(next);
      setPolicyState(next);
      pipelineRef.current?.updatePolicy(next);

      const armedNow = isScheduleWindowActive(next);
      const pipe = pipelineRef.current;
      if (pipe) {
        if (!armedNow) {
          setMotionDetected(false);
          motionScoreRef.current = 0;
          if (pipe.isRecordingActive() && !manualLockRef.current) {
            void pipe.finalizeActiveRecording('schedule_boundary', 'Saved cleanly on Disarm');
            setIsRecording(false);
            setRecordingDurationSec(0);
            postTimerDeadlineRef.current = null;
            setPostMotionRemainingSec(null);
          }
        } else if (activeRef.current) {
          if (
            next.recordingStrategy === 'continuous' &&
            !pipe.isRecordingActive()
          ) {
            if (pipe.startRecording('continuous', false)) {
              setIsRecording(true);
              recStartMsRef.current = Date.now();
            }
          } else if (
            next.recordingStrategy === 'event' &&
            pipe.getActiveRecordingTrigger() === 'continuous' &&
            !manualLockRef.current
          ) {
            void pipe.finalizeActiveRecording('schedule_boundary', 'Switched to Event-Based detection');
            setIsRecording(false);
            setRecordingDurationSec(0);
          }
        }
      }

      const snapshotHealth: CameraHealthTelemetry = {
        ...healthRef.current,
        cameraName: next.cameraName,
        policyVersion: next.policyVersion,
        updatedBy: actor,
        scheduleArmedNow: armedNow,
        motionDetected: armedNow ? healthRef.current.motionDetected : false,
        motionScore: armedNow ? motionScoreRef.current : 0,
        timestamp: Date.now(),
      };
      healthRef.current = snapshotHealth;
      setHealth(snapshotHealth);

      void broadcastToMonitors({
        type: 'POLICY_AND_HEALTH',
        policy: next,
        health: snapshotHealth,
        timestamp: Date.now(),
      });
      return next;
    },
    [broadcastToMonitors]
  );

  const captureSnapshot = useCallback(
    async (source: 'camera' | 'monitor' = 'camera'): Promise<string | undefined> => {
      const pipe = pipelineRef.current;
      if (!pipe) return undefined;
      const dataUrl = pipe.captureSnapshotDataUrl();
      if (!dataUrl) return undefined;
      playShutterSound();

      const item: VaultMediaItem = {
        id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        cameraRoomId: roomId,
        cameraLabel: policyRef.current.cameraName,
        kind: 'snapshot',
        trigger: 'manual',
        timestamp: Date.now(),
        sizeBytes: Math.round(dataUrl.length * 0.75),
        mimeType: 'image/jpeg',
        locked: false,
        thumbnailDataUrl: dataUrl,
        dataUrl,
        note: pipe.isRecordingActive() ? 'Captured mid-recording safely' : 'Live snapshot',
        source,
      };
      await saveVaultItem(item, policyRef.current.maxVaultMB);
      void refreshVaultSummary();
      if (peersRef.current.size > 0) {
        void broadcastToMonitors({
          type: 'SNAPSHOT_CAPTURED',
          snapshotDataUrl: dataUrl,
          timestamp: Date.now(),
        });
        const meta = await listVaultMetadata(roomId, 60);
        void broadcastToMonitors({
          type: 'VAULT_LIST_RES',
          vaultItems: meta,
          timestamp: Date.now(),
        });
      }
      return dataUrl;
    },
    [broadcastToMonitors, refreshVaultSummary, roomId]
  );

  const startOrStopManualRecording = useCallback(async (wantStart?: boolean) => {
    const pipe = pipelineRef.current;
    if (!pipe) return;
    const currentlyManual = manualLockRef.current || pipe.isRecordingActive();
    const shouldStart = wantStart !== undefined ? wantStart : !currentlyManual;

    if (shouldStart) {
      const ok = pipe.startRecording('manual', false);
      if (ok) {
        setManualRecordLock(true);
        manualLockRef.current = true;
        setIsRecording(true);
        if (!recStartMsRef.current) recStartMsRef.current = Date.now();
      }
    } else {
      setManualRecordLock(false);
      manualLockRef.current = false;
      postTimerDeadlineRef.current = null;
      setPostMotionRemainingSec(null);
      await pipe.finalizeActiveRecording();
      setIsRecording(false);
      setRecordingDurationSec(0);
      recStartMsRef.current = 0;
    }
  }, []);

  const triggerTheftReaction = useCallback(
    async (reason: string, forceTest = false) => {
      const p = policyRef.current;
      if (!forceTest && (!p.antiTheft.enabled || !isScheduleWindowActive(p))) return;
      const now = Date.now();
      if (!forceTest && now - lastTheftTriggeredRef.current < 6000) return;
      lastTheftTriggeredRef.current = now;

      if (p.antiTheft.soundSiren || forceTest) {
        startDeterrentSiren(setSirenActive);
      }
      if ((p.antiTheft.recordLockedClip || forceTest) && pipelineRef.current) {
        pipelineRef.current.startRecording('theft', true);
        setManualRecordLock(true);
        manualLockRef.current = true;
        setIsRecording(true);
        if (!recStartMsRef.current) recStartMsRef.current = Date.now();
      }
      if (p.antiTheft.flashTorchStrobe && pipelineRef.current && strobeTimerRef.current === null) {
        const pulse = async () => {
          strobeStateRef.current = !strobeStateRef.current;
          pipelineRef.current?.triggerExposureCooldown(800);
          const ok = await applyHardwareTorch(
            pipelineRef.current?.getRawStream() || null,
            strobeStateRef.current
          );
          if (ok) setTorchOn(strobeStateRef.current);
        };
        void pulse();
        strobeTimerRef.current = window.setInterval(() => {
          void pulse();
        }, 550);
      }
      if (p.antiTheft.alertTrustedMonitors || forceTest) {
        void broadcastToMonitors({
          type: 'THEFT_ALERT',
          message: `${p.cameraName}: Anti-Theft triggered (${reason})`,
          timestamp: Date.now(),
        });
      }
      if (p.antiTheft.lockClockPin && !forceTest) {
        options?.onTheftLockToClock?.(reason);
      }
    },
    [broadcastToMonitors, options]
  );

  const handleMonitorCommand = useCallback(
    async (peer: ConnectedMonitorPeer, cmd: MonitorCommandPayload) => {
      let ackOk = true;
      let ackMsg = 'Applied cleanly';

      if (cmd.type === 'UPDATE_POLICY' && cmd.policyPatch) {
        updateAndBroadcastPolicy(cmd.policyPatch, cmd.monitorName);
        ackMsg = 'Camera policy updated';
      } else if (cmd.type === 'TOGGLE_CAMERA_REC') {
        await startOrStopManualRecording(cmd.enabled);
        ackMsg = cmd.enabled === false ? 'Camera recording saved' : 'Camera recording updated';
      } else if (cmd.type === 'CAPTURE_SNAPSHOT') {
        const snap = await captureSnapshot('monitor');
        ackOk = Boolean(snap);
        ackMsg = snap ? 'Snapshot captured & vaulted' : 'Camera standby — snapshot unavailable';
      } else if (cmd.type === 'TOGGLE_TORCH') {
        const want = cmd.enabled ?? !torchOnRef.current;
        if (!want) stopTorchStrobe();
        pipelineRef.current?.triggerExposureCooldown(1200);
        const ok = await applyHardwareTorch(pipelineRef.current?.getRawStream() || null, want);
        if (ok) {
          setTorchOn(want);
          ackMsg = `Torch ${want ? 'ON' : 'OFF'}`;
        } else {
          ackOk = false;
          ackMsg = 'Torch hardware unavailable on current lens';
        }
      } else if (cmd.type === 'SET_SIREN') {
        const want = cmd.enabled ?? !sirenActiveRef.current;
        if (want) {
          startDeterrentSiren(setSirenActive);
          ackMsg = 'Siren activated';
        } else {
          stopDeterrentSiren(setSirenActive);
          stopTorchStrobe();
          if (torchOnRef.current) {
            void applyHardwareTorch(pipelineRef.current?.getRawStream() || null, false);
            setTorchOn(false);
          }
          ackMsg = 'Siren silenced';
        }
      } else if (cmd.type === 'HOLD_TALK_START') {
        const holder = talkHolderRef.current;
        if (holder && holder.monitorId !== cmd.monitorId && Date.now() - holder.acquiredAt < 15_000) {
          await sendToPeer(peer, {
            type: 'TALK_MUTEX_DENIED',
            cmdId: cmd.cmdId,
            message: `Hold-to-Talk active on ${holder.monitorName}`,
            timestamp: Date.now(),
          });
          return;
        }
        const nextHolder = {
          monitorId: cmd.monitorId,
          monitorName: cmd.monitorName,
          acquiredAt: Date.now(),
        };
        setActiveTalkHolder(nextHolder);
        talkHolderRef.current = nextHolder;
        syncTalkAudioElements(cmd.monitorId);
        ackMsg = 'Intercom audio active';
      } else if (cmd.type === 'HOLD_TALK_END') {
        if (talkHolderRef.current?.monitorId === cmd.monitorId) {
          setActiveTalkHolder(null);
          talkHolderRef.current = null;
          syncTalkAudioElements(null);
        }
        ackMsg = 'Intercom released';
      } else if (cmd.type === 'REQUEST_HEALTH') {
        await sendToPeer(peer, {
          type: 'POLICY_AND_HEALTH',
          policy: policyRef.current,
          health: healthRef.current,
          timestamp: Date.now(),
        });
        ackMsg = 'Telemetry refreshed';
      } else if (cmd.type === 'RESTART_STREAM') {
        ackMsg = 'Re-initializing camera hardware pipeline';
        void pipelineRef.current?.forceRecover();
      } else if (cmd.type === 'TEST_MOTION') {
        setMotionDetected(true);
        if (motionClearTimerRef.current !== null) clearTimeout(motionClearTimerRef.current);
        motionClearTimerRef.current = window.setTimeout(() => setMotionDetected(false), 4000);
        postTimerDeadlineRef.current = Date.now() + policyRef.current.postMotionSec * 1000;
        if (pipelineRef.current) {
          pipelineRef.current.startRecording('motion', false);
          setIsRecording(true);
          if (!recStartMsRef.current) recStartMsRef.current = Date.now();
        }
        void broadcastToMonitors({
          type: 'MOTION_ALERT',
          message: `${policyRef.current.cameraName}: Remote motion test triggered`,
          timestamp: Date.now(),
        });
        ackMsg = 'Motion test alert & clip triggered';
      } else if (cmd.type === 'VAULT_LIST_REQ') {
        const meta = await listVaultMetadata(roomId, 60);
        await sendToPeer(peer, {
          type: 'VAULT_LIST_RES',
          vaultItems: meta,
          timestamp: Date.now(),
        });
      } else if (cmd.type === 'VAULT_ITEM_LOCK' && cmd.itemId) {
        await toggleVaultItemLock(cmd.itemId);
        void refreshVaultSummary();
        const meta = await listVaultMetadata(roomId, 60);
        void broadcastToMonitors({
          type: 'VAULT_LIST_RES',
          vaultItems: meta,
          timestamp: Date.now(),
        });
        ackMsg = 'Vault file protection updated';
      } else if (cmd.type === 'VAULT_ITEM_DELETE' && cmd.itemId) {
        await deleteVaultItem(cmd.itemId);
        void refreshVaultSummary();
        const meta = await listVaultMetadata(roomId, 60);
        void broadcastToMonitors({
          type: 'VAULT_LIST_RES',
          vaultItems: meta,
          timestamp: Date.now(),
        });
        ackMsg = 'Deleted file from Camera vault';
      } else if (cmd.type === 'VAULT_ITEM_DOWNLOAD_REQ' && cmd.itemId) {
        const target = await getVaultItemById(cmd.itemId);
        if (target && peer.dc?.readyState === 'open' && cryptoRef.current) {
          let rawB64 = '';
          if (target.blob) {
            const buf = await target.blob.arrayBuffer();
            const bytes = new Uint8Array(buf);
            let bin = '';
            const step = 0x8000;
            for (let off = 0; off < bytes.length; off += step) {
              bin += String.fromCharCode(...bytes.subarray(off, off + step));
            }
            rawB64 = btoa(bin);
          } else if (target.dataUrl) {
            const commaIdx = target.dataUrl.indexOf(',');
            rawB64 = commaIdx >= 0 ? target.dataUrl.slice(commaIdx + 1) : target.dataUrl;
          }

          const CHUNK_SIZE = 28672;
          const totalChunks = Math.max(1, Math.ceil(rawB64.length / CHUNK_SIZE));
          for (let ci = 0; ci < totalChunks; ci++) {
            if (peer.dc?.readyState !== 'open') break;
            if (peer.dc.bufferedAmount > 512 * 1024) {
              await new Promise((r) => setTimeout(r, 40));
            }
            const slice = rawB64.slice(ci * CHUNK_SIZE, (ci + 1) * CHUNK_SIZE);
            const msg: CameraProtocolMessage = {
              type: 'VAULT_ITEM_CHUNK',
              vaultTransfer: {
                itemId: target.id,
                chunkIndex: ci,
                totalChunks,
                mimeType: target.mimeType,
                kind: target.kind,
                trigger: target.trigger,
                timestamp: target.timestamp,
                durationSec: target.durationSec,
                cameraLabel: target.cameraLabel,
                thumbnailDataUrl: ci === 0 ? target.thumbnailDataUrl : undefined,
                dataB64Chunk: slice,
              },
              timestamp: Date.now(),
            };
            peer.dc.send(JSON.stringify(await cryptoRef.current.encrypt(msg)));
          }
          ackMsg = 'File transfer sent';
        } else {
          ackOk = false;
          ackMsg = 'Requested Vault item not found';
        }
      }

      await sendToPeer(peer, {
        type: 'COMMAND_ACK',
        cmdId: cmd.cmdId,
        ok: ackOk,
        message: ackMsg,
        policy: policyRef.current,
        timestamp: Date.now(),
      });
    },
    [
      broadcastToMonitors,
      captureSnapshot,
      refreshVaultSummary,
      roomId,
      sendToPeer,
      startOrStopManualRecording,
      stopTorchStrobe,
      syncTalkAudioElements,
      updateAndBroadcastPolicy,
    ]
  );

  const attachPeerHandlers = useCallback(
    (peerKey: string, peerObj: ConnectedMonitorPeer, pc: RTCPeerConnection) => {
      pc.ontrack = (ev) => {
        if (ev.track.kind === 'audio') {
          const remoteStream = ev.streams[0] || new MediaStream([ev.track]);
          const audioEl = document.createElement('audio');
          audioEl.autoplay = true;
          (audioEl as HTMLAudioElement & {playsInline?: boolean}).playsInline = true;
          audioEl.srcObject = remoteStream;
          const isHolder = talkHolderRef.current?.monitorId === peerObj.monitorId;
          audioEl.muted = !isHolder;
          audioEl.volume = isHolder ? 1.0 : 0.0;
          peerObj.talkAudioEl = audioEl;
          void audioEl.play().catch(() => {});
        }
      };

      pc.ondatachannel = (dcEv) => {
        const dc = dcEv.channel;
        peerObj.dc = dc;

        dc.onopen = async () => {
          setLinkPhase('connected');
          pipelineRef.current?.setPowerContext({
            monitorsConnected: peersRef.current.size,
          });
          // Proactively push current Policy, Health, and Vault file index to Monitor on connect!
          await sendToPeer(peerObj, {
            type: 'POLICY_AND_HEALTH',
            policy: policyRef.current,
            health: {
              ...healthRef.current,
              linkPhase: 'connected',
              relayConnected: relayConnectedRef.current,
              connectedMonitorsCount: peersRef.current.size,
              connectedMonitorNames: Array.from(peersRef.current.values()).map((m) => m.monitorName),
            },
            timestamp: Date.now(),
          });
          const meta = await listVaultMetadata(roomId, 60);
          await sendToPeer(peerObj, {
            type: 'VAULT_LIST_RES',
            vaultItems: meta,
            timestamp: Date.now(),
          });
        };

        dc.onmessage = async (mEv) => {
          const ctx = cryptoRef.current;
          if (!ctx) return;
          try {
            const parsed = JSON.parse(mEv.data);
            if (isEncryptedEnvelope(parsed)) {
              const cmd = await ctx.decrypt<MonitorCommandPayload>(parsed);
              if (cmd) void handleMonitorCommand(peerObj, cmd);
            }
          } catch {}
        };
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          setLinkPhase('connected');
        } else if (pc.iceConnectionState === 'disconnected') {
          setLinkPhase('recovering');
        } else if (pc.iceConnectionState === 'failed') {
          cleanupPeer(peerKey);
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setLinkPhase('connected');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupPeer(peerKey);
        }
      };
    },
    [cleanupPeer, handleMonitorCommand, roomId, sendToPeer]
  );

  const connectPinDiscoverySocket = useCallback(async (pin: string) => {
    if (!activeRef.current) return;
    if (offlineWsReconnectTimerRef.current !== null) {
      clearTimeout(offlineWsReconnectTimerRef.current);
      offlineWsReconnectTimerRef.current = null;
    }
    if (offlineWsRef.current) {
      const old = offlineWsRef.current;
      offlineWsRef.current = null;
      try {
        old.close();
      } catch {}
    }

    const connectAttempt = (attempt = 0) => {
      if (!activeRef.current) return;
      try {
        const ws = new WebSocket(resolveRelayWsUrl());
        offlineWsRef.current = ws;

        ws.onopen = () => {
          attempt = 0;
          ws.send(JSON.stringify({type: 'join', roomId: `pin_${pin}`, role: 'camera'}));
        };

        ws.onclose = () => {
          if (!activeRef.current || offlineWsRef.current !== ws) return;
          const delay = Math.min(25000, Math.round(2000 * Math.pow(1.5, Math.min(attempt, 5))));
          offlineWsReconnectTimerRef.current = window.setTimeout(() => {
            offlineWsReconnectTimerRef.current = null;
            if (activeRef.current && policyRef.current.offlinePin === pin) {
              connectAttempt(attempt + 1);
            }
          }, delay);
        };

        ws.onerror = () => {
          try {
            ws.close();
          } catch {}
        };

        ws.onmessage = (ev) => {
          let raw: Record<string, unknown>;
          try {
            raw = JSON.parse(ev.data);
          } catch {
            return;
          }
          const fromId =
            typeof raw.fromClientId === 'string'
              ? raw.fromClientId
              : typeof raw.clientId === 'string'
                ? raw.clientId
                : '';

          // Send PIN credentials on explicit hello OR proactively whenever a controller joins `pin_<pin>`
          const isPinHello =
            raw.type === 'offline-pin-hello' &&
            fromId &&
            raw.pin === policyRef.current.offlinePin;
          const isPinControllerJoin =
            raw.type === 'peer-joined' && raw.role === 'controller' && fromId;

          if ((isPinHello || isPinControllerJoin) && ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'offline-pin-credentials',
                targetClientId: fromId,
                roomId,
                accessKey,
                cameraName: policyRef.current.cameraName,
              })
            );
          }
        };
      } catch {}
    };

    connectAttempt(0);
  }, [accessKey, roomId]);

  const setupSignalingAndPeers = useCallback(async () => {
    if (!activeRef.current) return;
    const ctx = await createRoomCryptoContext(roomId, accessKey);
    cryptoRef.current = ctx;

    if (wsReconnectTimerRef.current !== null) {
      clearTimeout(wsReconnectTimerRef.current);
      wsReconnectTimerRef.current = null;
    }
    if (heartbeatTimerRef.current !== null) {
      clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (wsRef.current) {
      const old = wsRef.current;
      wsRef.current = null;
      try {
        old.close();
      } catch {}
    }

    let lastPongAt = Date.now();

    const connectMain = (attempt = 0) => {
      if (!activeRef.current) return;
      setRelayConnected(false);
      if (peersRef.current.size === 0) {
        setLinkPhase(attempt === 0 ? 'relay_connecting' : 'recovering');
      }

      try {
        const ws = new WebSocket(resolveRelayWsUrl());
        wsRef.current = ws;

        ws.onopen = () => {
          attempt = 0;
          lastPongAt = Date.now();
          setRelayConnected(true);
          if (peersRef.current.size === 0) setLinkPhase('waiting_peer');
          ws.send(JSON.stringify({type: 'join', roomId, role: 'camera'}));
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            setRelayConnected(false);
            if (peersRef.current.size === 0 && activeRef.current) {
              setLinkPhase('recovering');
            }
          }
          if (!activeRef.current || wsRef.current !== ws) return;
          const delay = Math.min(25000, Math.round(1800 * Math.pow(1.5, Math.min(attempt, 6))));
          wsReconnectTimerRef.current = window.setTimeout(() => {
            wsReconnectTimerRef.current = null;
            if (activeRef.current) connectMain(attempt + 1);
          }, delay);
        };

        ws.onerror = () => {
          try {
            ws.close();
          } catch {}
        };

        ws.onmessage = async (ev) => {
          lastPongAt = Date.now();
          let raw: Record<string, unknown>;
          try {
            raw = JSON.parse(ev.data);
          } catch {
            return;
          }

          if (raw.type === 'pong') return;
          if (raw.type === 'replaced') {
            wsRef.current = null;
            setRelayConnected(false);
            return;
          }

          const fromId = typeof raw.fromClientId === 'string' ? raw.fromClientId : '';

          if (raw.type === 'encrypted-signal' && isEncryptedEnvelope(raw.envelope) && fromId) {
            const inner = await ctx.decrypt<Record<string, unknown>>(
              raw.envelope as EncryptedEnvelope
            );
            if (!inner) return;

            if (inner.kind === 'offer' && inner.sdp) {
              const monitorId = String(inner.monitorId || fromId);
              const monitorName = String(inner.monitorName || `Monitor-${monitorId.slice(-4)}`);

              const knownList = getTrustedMonitors();
              const existingTrust = knownList.find((m) => m.monitorId === monitorId);
              if (existingTrust?.revoked) {
                return;
              }

              setTrustedMonitors(
                upsertTrustedMonitor({
                  monitorId,
                  label: monitorName,
                  fingerprint: ctx.fingerprint,
                })
              );

              // Clean up any stale RTCPeerConnection for the same clientId or monitorId before creating fresh one!
              for (const [k, existingPeer] of peersRef.current.entries()) {
                if (k === fromId || existingPeer.monitorId === monitorId) {
                  cleanupPeer(k);
                }
              }

              setLinkPhase('negotiating');
              const rtcCfg = await getAsyncProductionRtcConfig();
              const pc = new RTCPeerConnection(rtcCfg);
              const stream = pipelineRef.current?.getCompositedStream();
              if (stream) {
                stream.getTracks().forEach((t) => pc.addTrack(t, stream));
              }

              const peerObj: ConnectedMonitorPeer = {
                clientId: fromId,
                monitorId,
                monitorName,
                pc,
                dc: null,
                authenticated: true,
                remoteDescSet: false,
                pendingIce: [],
                talkAudioEl: null,
              };
              peersRef.current.set(fromId, peerObj);
              attachPeerHandlers(fromId, peerObj, pc);

              pc.onicecandidate = async (candEv) => {
                if (candEv.candidate && ws.readyState === WebSocket.OPEN) {
                  const env = await ctx.encrypt({kind: 'ice', candidate: candEv.candidate});
                  ws.send(
                    JSON.stringify({
                      type: 'encrypted-signal',
                      targetClientId: fromId,
                      envelope: env,
                    })
                  );
                }
              };

              try {
                await pc.setRemoteDescription(
                  new RTCSessionDescription(inner.sdp as RTCSessionDescriptionInit)
                );
                peerObj.remoteDescSet = true;

                // Flush buffered ICE candidates queued before remoteDescription settled
                for (const queued of peerObj.pendingIce) {
                  await pc.addIceCandidate(new RTCIceCandidate(queued)).catch(() => {});
                }
                peerObj.pendingIce = [];

                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                const env = await ctx.encrypt({
                  kind: 'answer',
                  sdp: answer,
                  policy: policyRef.current,
                });
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(
                    JSON.stringify({
                      type: 'encrypted-signal',
                      targetClientId: fromId,
                      envelope: env,
                    })
                  );
                }
              } catch {
                cleanupPeer(fromId);
              }
            } else if (inner.kind === 'ice' && inner.candidate) {
              const peer = peersRef.current.get(fromId);
              if (peer) {
                const candInit = inner.candidate as RTCIceCandidateInit;
                if (peer.remoteDescSet) {
                  await peer.pc.addIceCandidate(new RTCIceCandidate(candInit)).catch(() => {});
                } else {
                  peer.pendingIce.push(candInit);
                }
              }
            }
          }
        };
      } catch {}
    };

    connectMain(0);
    void connectPinDiscoverySocket(policyRef.current.offlinePin);

    // Application-level WS Keepalive (every 15s) prevents silent mobile/NAT socket drops
    heartbeatTimerRef.current = window.setInterval(() => {
      if (!activeRef.current) return;
      const now = Date.now();
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        if (now - lastPongAt > 38_000) {
          try {
            wsRef.current.close();
          } catch {}
        } else {
          try {
            wsRef.current.send(JSON.stringify({type: 'ping'}));
          } catch {}
        }
      }
      if (offlineWsRef.current?.readyState === WebSocket.OPEN) {
        try {
          offlineWsRef.current.send(JSON.stringify({type: 'ping'}));
        } catch {}
      }
    }, 15_000);
  }, [accessKey, attachPeerHandlers, cleanupPeer, connectPinDiscoverySocket, roomId]);

  // Dynamically re-bind PIN discovery room whenever user clicks "New PIN" while Camera is active
  useEffect(() => {
    if (!isCameraActive) return;
    void connectPinDiscoverySocket(policy.offlinePin);
  }, [connectPinDiscoverySocket, isCameraActive, policy.offlinePin]);

  const startCamera = useCallback(async () => {
    if (activeRef.current) return;
    startedAtRef.current = Date.now();
    setIsCameraActive(true);
    activeRef.current = true;
    setLinkPhase('relay_connecting');
    void unlockAudioPlayback();

    const fgActive = await setNativeForegroundService(true, 'Bedside Clock');
    fgActiveRef.current = fgActive;

    const pipe = new CameraMediaPipeline(policyRef.current, {
      onStatusChange: (status, notice) => {
        setHardwareStatus(status);
        setContentionNotice(notice);
        if (status === 'paused_contention') {
          void broadcastToMonitors({
            type: 'CONTENTION_ALERT',
            message: notice || 'Camera hardware paused by OS interruption.',
            timestamp: Date.now(),
          });
        }
      },
      onStreamUpdated: (stream) => {
        setPreviewStream(stream);
        replacePeerTracks(stream);
        const hasT = trackHasTorch(pipelineRef.current?.getRawStream() || null);
        setHealth((h) => ({...h, hasTorch: hasT}));
      },
      onRecordingStateChange: (recording) => {
        setIsRecording(recording);
        if (!recording) {
          setManualRecordLock(false);
          manualLockRef.current = false;
          setRecordingDurationSec(0);
          recStartMsRef.current = 0;
        }
      },
      onDimensionUpdate: (width, height, fps) => {
        dimsRef.current = {width, height, fps};
      },
      onMotionLevel: (scorePct) => {
        motionScoreRef.current = scorePct;
      },
      onMotionDetected: () => {
        const p = policyRef.current;
        if (!isScheduleWindowActive(p)) return;
        setMotionDetected(true);
        if (motionClearTimerRef.current !== null) {
          clearTimeout(motionClearTimerRef.current);
        }
        motionClearTimerRef.current = window.setTimeout(() => {
          setMotionDetected(false);
        }, 4000);

        postTimerDeadlineRef.current = Date.now() + p.postMotionSec * 1000;

        if (p.eventMotionEnabled && p.recordingStrategy === 'event' && pipelineRef.current) {
          const started = pipelineRef.current.startRecording('motion', false);
          if (started) {
            setIsRecording(true);
            if (!recStartMsRef.current) recStartMsRef.current = Date.now();
          }
        }
        if (p.notifyMonitorOnMotion) {
          void broadcastToMonitors({
            type: 'MOTION_ALERT',
            message: `${p.cameraName}: Motion detected`,
            timestamp: Date.now(),
          });
        }
      },
      onClipFinalized: async ({
        blob,
        mimeType,
        durationSec,
        thumbnailDataUrl,
        trigger,
        locked,
        note,
      }) => {
        const item: VaultMediaItem = {
          id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          cameraRoomId: roomId,
          cameraLabel: policyRef.current.cameraName,
          kind: trigger === 'theft' ? 'theft_evidence' : 'clip',
          trigger,
          timestamp: Date.now(),
          durationSec,
          sizeBytes: blob.size,
          mimeType,
          locked,
          thumbnailDataUrl,
          blob,
          note,
          source: 'camera',
        };
        await saveVaultItem(item, policyRef.current.maxVaultMB);
        await refreshVaultSummary();
        if (peersRef.current.size > 0) {
          const meta = await listVaultMetadata(roomId, 60);
          void broadcastToMonitors({
            type: 'VAULT_LIST_RES',
            vaultItems: meta,
            timestamp: Date.now(),
          });
        }
      },
    });

    pipe.setPowerContext({
      monitorsConnected: peersRef.current.size,
      uiPreviewVisible: previewVisibleRef.current,
    });
    pipelineRef.current = pipe;
    await pipe.start();
    await refreshVaultSummary();
    setPreviewStream(pipe.getCompositedStream());

    if (policyRef.current.recordingStrategy === 'continuous' && isScheduleWindowActive(policyRef.current)) {
      pipe.startRecording('continuous', false);
      setIsRecording(true);
      recStartMsRef.current = Date.now();
    }

    await setupSignalingAndPeers();
    try {
      const wl = (
        navigator as unknown as {
          wakeLock?: {request: (t: string) => Promise<{release?: () => Promise<void>}>};
        }
      ).wakeLock;
      if (wl) wakeLockRef.current = await wl.request('screen');
    } catch {}
    setHealth((h) => ({...h, foregroundServiceActive: fgActive}));
  }, [broadcastToMonitors, refreshVaultSummary, replacePeerTracks, roomId, setupSignalingAndPeers]);

  const stopCamera = useCallback(async () => {
    setIsCameraActive(false);
    activeRef.current = false;
    setRelayConnected(false);
    setLinkPhase('idle');
    stopTorchStrobe();

    if (wsReconnectTimerRef.current !== null) {
      clearTimeout(wsReconnectTimerRef.current);
      wsReconnectTimerRef.current = null;
    }
    if (offlineWsReconnectTimerRef.current !== null) {
      clearTimeout(offlineWsReconnectTimerRef.current);
      offlineWsReconnectTimerRef.current = null;
    }
    if (heartbeatTimerRef.current !== null) {
      clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (motionClearTimerRef.current !== null) {
      clearTimeout(motionClearTimerRef.current);
      motionClearTimerRef.current = null;
    }
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release?.();
      } catch {}
      wakeLockRef.current = null;
    }
    stopDeterrentSiren(setSirenActive);
    setTorchOn(false);
    setIsRecording(false);
    setManualRecordLock(false);
    setMotionDetected(false);
    setPostMotionRemainingSec(null);
    postTimerDeadlineRef.current = null;

    await pipelineRef.current?.stop();
    pipelineRef.current = null;
    setPreviewStream(null);

    Array.from(peersRef.current.keys()).forEach((k) => cleanupPeer(k));
    wsRef.current?.close();
    wsRef.current = null;
    offlineWsRef.current?.close();
    offlineWsRef.current = null;

    await setNativeForegroundService(false);
    fgActiveRef.current = false;
    setHardwareStatus('stopped');
  }, [cleanupPeer, stopTorchStrobe]);

  // Sync Camera preview visibility to adaptive FPS power manager
  useEffect(() => {
    pipelineRef.current?.setPowerContext({
      uiPreviewVisible: Boolean(options?.isCameraPreviewVisible ?? true),
    });
  }, [options?.isCameraPreviewVisible]);

  // Re-establish Relay sockets on network online & re-acquire WakeLock on screen resume
  useEffect(() => {
    if (!isCameraActive) return;
    const onOnline = () => {
      if (
        !wsRef.current ||
        wsRef.current.readyState !== WebSocket.OPEN ||
        !offlineWsRef.current ||
        offlineWsRef.current.readyState !== WebSocket.OPEN
      ) {
        void setupSignalingAndPeers();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && activeRef.current) {
        const wl = (
          navigator as unknown as {
            wakeLock?: {request: (t: string) => Promise<{release?: () => Promise<void>}>};
          }
        ).wakeLock;
        if (wl) {
          void wl.request('screen').then((lock) => {
            wakeLockRef.current = lock;
          }).catch(() => {});
        }
      }
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isCameraActive, setupSignalingAndPeers]);

  // Zero-Server Offline QR Handshake: Camera accepts an Offer QR from Monitor and outputs an Answer QR
  const acceptDirectQrOffer = useCallback(
    async (offerStr: string): Promise<{ok: boolean; answerPayload?: string; error?: string}> => {
      try {
        const parsed = JSON.parse(offerStr.trim()) as {
          k?: string;
          id?: string;
          monId?: string;
          monName?: string;
          sdp?: RTCSessionDescriptionInit;
        };
        if (parsed.k !== 'cc_direct_offer' || !parsed.sdp) {
          return {ok: false, error: 'Invalid Direct QR Offer code.'};
        }

        const ctx = cryptoRef.current || (await createRoomCryptoContext(roomId, accessKey));
        cryptoRef.current = ctx;

        const monitorId = parsed.monId || `direct_${Date.now()}`;
        const monitorName = parsed.monName || 'Direct QR Monitor';
        cleanupPeer(monitorId);

        setLinkPhase('negotiating');
        const pc = new RTCPeerConnection(getProductionRtcConfig());
        const stream = pipelineRef.current?.getCompositedStream();
        if (stream) {
          stream.getTracks().forEach((t) => pc.addTrack(t, stream));
        }

        const peerObj: ConnectedMonitorPeer = {
          clientId: monitorId,
          monitorId,
          monitorName,
          pc,
          dc: null,
          authenticated: true,
          remoteDescSet: true,
          pendingIce: [],
          talkAudioEl: null,
        };
        peersRef.current.set(monitorId, peerObj);
        attachPeerHandlers(monitorId, peerObj, pc);

        setTrustedMonitors(
          upsertTrustedMonitor({
            monitorId,
            label: monitorName,
            fingerprint: ctx.fingerprint,
          })
        );

        await pc.setRemoteDescription(new RTCSessionDescription(parsed.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        // Wait up to 3.4s for ICE gathering so local LAN/Hotspot candidates are embedded
        await new Promise<void>((res) => {
          if (pc.iceGatheringState === 'complete') {
            res();
            return;
          }
          const t = window.setTimeout(res, 3400);
          pc.onicegatheringstatechange = () => {
            if (pc.iceGatheringState === 'complete') {
              clearTimeout(t);
              res();
            }
          };
        });

        const answerPayload = JSON.stringify({
          k: 'cc_direct_answer',
          roomId,
          accessKey,
          name: policyRef.current.cameraName,
          sdp: pc.localDescription,
        });
        return {ok: true, answerPayload};
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Direct handshake failed.',
        };
      }
    },
    [accessKey, attachPeerHandlers, cleanupPeer, roomId]
  );

  // Periodic Telemetry, Health Inspector Metrics, Recording Timers & Schedule Checker (1s stable loop)
  useEffect(() => {
    if (!isCameraActive) return;

    let wasArmedLastTick = isScheduleWindowActive(policyRef.current);

    const iv = window.setInterval(async () => {
      const p = policyRef.current;
      const pipe = pipelineRef.current;
      const curHw = hardwareStatusRef.current;
      const curNotice = contentionNoticeRef.current;
      const curMotion = motionDetectedRef.current;
      const armedNow = isScheduleWindowActive(p);

      if (armedNow !== wasArmedLastTick) {
        wasArmedLastTick = armedNow;
        pipe?.syncPreRingState();
      }

      // Schedule Arm / Disarm check cleanly
      if (!armedNow) {
        if (pipe?.isRecordingActive() && !manualLockRef.current) {
          await pipe.finalizeActiveRecording('schedule_boundary', 'Clean save at schedule Disarm');
          setIsRecording(false);
          setRecordingDurationSec(0);
          postTimerDeadlineRef.current = null;
          setPostMotionRemainingSec(null);
        }
      } else if (
        p.recordingStrategy === 'continuous' &&
        curHw === 'streaming' &&
        pipe &&
        !pipe.isRecordingActive()
      ) {
        if (pipe.startRecording('continuous', false)) {
          setIsRecording(true);
          recStartMsRef.current = Date.now();
        }
      }

      let curRecDuration = 0;
      let curPostRemaining: number | null = null;

      if (pipe?.isRecordingActive()) {
        curRecDuration = Math.max(0, Math.round((Date.now() - recStartMsRef.current) / 1000));
        setRecordingDurationSec(curRecDuration);

        if (
          p.recordingStrategy === 'continuous' &&
          !manualLockRef.current &&
          curRecDuration >= p.segmentMinutes * 60
        ) {
          await pipe.finalizeActiveRecording();
          recStartMsRef.current = Date.now();
          pipe.startRecording('continuous', false);
        }

        if (postTimerDeadlineRef.current !== null) {
          const rem = Math.max(0, Math.ceil((postTimerDeadlineRef.current - Date.now()) / 1000));
          curPostRemaining = rem;
          setPostMotionRemainingSec(rem);
          if (rem <= 3) setMotionDetected(false);

          if (rem <= 0) {
            postTimerDeadlineRef.current = null;
            curPostRemaining = null;
            setPostMotionRemainingSec(null);
            if (!manualLockRef.current && pipe.getActiveRecordingTrigger() === 'motion') {
              await pipe.finalizeActiveRecording();
              setIsRecording(false);
              setRecordingDurationSec(0);
              recStartMsRef.current = 0;
            }
          }
        }
      } else {
        setRecordingDurationSec(0);
      }

      const bat = await getBatteryHealth();
      // Refresh storage & vault count via fast cursor only every 30s (immediate updates happen on write/delete)
      if (Date.now() - vaultSummaryRef.current.lastSyncedAt >= 30_000) {
        void refreshVaultSummary();
      }
      const vaultSnap = vaultSummaryRef.current;

      // Charger-unplug Anti-Theft transition check
      if (
        wasChargingRef.current === true &&
        bat.isCharging === false &&
        p.antiTheft.enabled &&
        armedNow
      ) {
        void triggerTheftReaction('Power cable / charger unplugged');
      }
      if (bat.isCharging !== null) {
        wasChargingRef.current = bat.isCharging;
      }

      // Two-stage battery endurance guard when unplugged
      if (bat.batteryPct !== null && bat.isCharging === false) {
        if (bat.batteryPct <= 12 && (p.quality === '1080p' || p.quality === '720p')) {
          updateAndBroadcastPolicy({quality: '480p'}, 'Battery Guard (<=12%)');
        } else if (bat.batteryPct <= 20 && p.quality === '1080p') {
          updateAndBroadcastPolicy({quality: '720p'}, 'Battery Guard (<=20%)');
        }
      }

      const activeMonitors = Array.from(peersRef.current.values());
      const resolvedLinkPhase: ConnectionLinkPhase =
        activeMonitors.length > 0
          ? 'connected'
          : relayConnectedRef.current
            ? 'waiting_peer'
            : linkPhaseRef.current;

      const nextHealth: CameraHealthTelemetry = {
        cameraId: roomId,
        cameraName: p.cameraName,
        policyVersion: p.policyVersion,
        updatedBy: p.updatedBy,
        runtime: getRuntimeLabel(),
        foregroundServiceActive: fgActiveRef.current,
        hardwareStatus: curHw,
        contentionNotice: curNotice,
        batteryPct: bat.batteryPct,
        isCharging: bat.isCharging,
        storageUsedMB: vaultSnap.usedMB,
        storageQuotaMB: vaultSnap.quotaMB,
        vaultItemCount: vaultSnap.count,
        lockedItemCount: vaultSnap.lockedCount,
        actualWidth: dimsRef.current.width,
        actualHeight: dimsRef.current.height,
        fps: dimsRef.current.fps,
        hasTorch: trackHasTorch(pipe?.getRawStream() || null),
        torchOn: torchOnRef.current,
        sirenActive: sirenActiveRef.current,
        uptimeSec: Math.round((Date.now() - startedAtRef.current) / 1000),
        transport: p.preferredTransport,
        relayConnected: relayConnectedRef.current,
        linkPhase: resolvedLinkPhase,
        rttMs: activeMonitors.length > 0 ? 28 : null,
        bitrateKbps:
          p.quality === '1080p'
            ? 2400
            : p.quality === '720p'
              ? 1350
              : p.quality === '480p'
                ? 820
                : 450,
        connectedMonitorsCount: activeMonitors.length,
        connectedMonitorNames: activeMonitors.map((m) => m.monitorName),
        scheduleArmedNow: armedNow,
        isRecording: pipe?.isRecordingActive() || false,
        recordingReason:
          pipe?.getActiveRecordingTrigger() === 'motion'
            ? 'motion'
            : pipe?.getActiveRecordingTrigger() === 'manual'
              ? 'manual'
              : pipe?.getActiveRecordingTrigger() === 'theft'
                ? 'theft'
                : pipe?.getActiveRecordingTrigger() === 'continuous'
                  ? 'continuous'
                  : 'none',
        recordingDurationSec: curRecDuration,
        manualRecordLock: manualLockRef.current,
        postMotionRemainingSec: curPostRemaining,
        motionDetected: curMotion,
        motionScore: armedNow ? motionScoreRef.current : 0,
        activeTalkHolder: talkHolderRef.current,
        timestamp: Date.now(),
      };
      healthRef.current = nextHealth;
      setHealth(nextHealth);
      void broadcastToMonitors({
        type: 'POLICY_AND_HEALTH',
        policy: p,
        health: nextHealth,
        timestamp: Date.now(),
      });
    }, 1000);

    return () => window.clearInterval(iv);
  }, [
    broadcastToMonitors,
    isCameraActive,
    refreshVaultSummary,
    roomId,
    triggerTheftReaction,
    updateAndBroadcastPolicy,
  ]);

  // Hardware Accelerometer Shock / Pickup Anti-Theft Listener
  useEffect(() => {
    if (!isCameraActive || !policy.antiTheft.enabled) return;

    const threshold =
      policy.antiTheft.sensitivity === 'high'
        ? 4.2
        : policy.antiTheft.sensitivity === 'low'
          ? 9.5
          : 6.4;

    const onDeviceMotion = (ev: DeviceMotionEvent) => {
      const a = ev.acceleration;
      if (!a) return;
      const mag = Math.sqrt((a.x || 0) ** 2 + (a.y || 0) ** 2 + (a.z || 0) ** 2);
      if (mag > threshold) {
        void triggerTheftReaction('Sudden movement / pickup detected');
      }
    };

    window.addEventListener('devicemotion', onDeviceMotion);
    return () => window.removeEventListener('devicemotion', onDeviceMotion);
  }, [
    isCameraActive,
    policy.antiTheft.enabled,
    policy.antiTheft.sensitivity,
    triggerTheftReaction,
  ]);

  return {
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
    manualRecordLock,
    recordingDurationSec,
    postMotionRemainingSec,
    motionDetected,
    activeTalkHolder,
    startCamera,
    stopCamera,
    updatePolicy: (patch: Partial<CameraPolicy>, actor = 'Camera Device') =>
      updateAndBroadcastPolicy(patch, actor),
    toggleManualRecording: () => startOrStopManualRecording(),
    captureSnapshot: () => captureSnapshot('camera'),
    toggleTorch: async () => {
      const want = !torchOnRef.current;
      if (!want) stopTorchStrobe();
      pipelineRef.current?.triggerExposureCooldown(1200);
      const ok = await applyHardwareTorch(pipelineRef.current?.getRawStream() || null, want);
      if (ok) setTorchOn(want);
      return ok;
    },
    toggleSiren: () => {
      if (sirenActiveRef.current) {
        stopDeterrentSiren(setSirenActive);
        stopTorchStrobe();
      } else {
        startDeterrentSiren(setSirenActive);
      }
    },
    triggerManualMotionTest: () => {
      setMotionDetected(true);
      if (motionClearTimerRef.current !== null) clearTimeout(motionClearTimerRef.current);
      motionClearTimerRef.current = window.setTimeout(() => setMotionDetected(false), 4000);
      postTimerDeadlineRef.current = Date.now() + policyRef.current.postMotionSec * 1000;
      if (pipelineRef.current) {
        pipelineRef.current.startRecording('motion', false);
        setIsRecording(true);
        if (!recStartMsRef.current) recStartMsRef.current = Date.now();
      }
      void broadcastToMonitors({
        type: 'MOTION_ALERT',
        message: `${policyRef.current.cameraName}: Motion test triggered`,
        timestamp: Date.now(),
      });
    },
    triggerTheftTest: () => void triggerTheftReaction('Manual test trigger', true),
    revokeMonitor: (monitorId: string, revoked: boolean) => {
      setTrustedMonitors(setMonitorRevoked(monitorId, revoked));
      if (revoked) {
        for (const [k, peer] of peersRef.current.entries()) {
          if (peer.monitorId === monitorId) cleanupPeer(k);
        }
      }
    },
    deleteMonitor: (monitorId: string) => {
      setTrustedMonitors(removeTrustedMonitor(monitorId));
      for (const [k, peer] of peersRef.current.entries()) {
        if (peer.monitorId === monitorId) cleanupPeer(k);
      }
    },
    acceptDirectQrOffer,
    forceRecoverHardware: () => pipelineRef.current?.forceRecover(),
    unlockSpeakerAudio: () => {
      void unlockAudioPlayback();
      syncTalkAudioElements(talkHolderRef.current?.monitorId || null);
    },
    reconnectRelay: () => {
      if (activeRef.current) void setupSignalingAndPeers();
    },
  };
}
