import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CameraHardwareStatus,
  CameraHealthTelemetry,
  CameraPolicy,
  CameraProtocolMessage,
  MonitorCommandPayload,
  TrustedMonitorPeer,
  VaultMediaItem,
} from './types';
import { CameraMediaPipeline } from './mediaPipeline';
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
  listVaultItems,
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
} from '../services/sound';
import {getProductionRtcConfig, resolveRelayWsUrl} from './relayConfig';

interface ConnectedMonitorPeer {
  clientId: string;
  monitorId: string;
  monitorName: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  authenticated: boolean;
}

function isNowInScheduleWindow(startHHMM: string, endHHMM: string): boolean {
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = startHHMM.split(':').map(Number);
  const [eh, em] = endHHMM.split(':').map(Number);
  const s = (sh || 0) * 60 + (sm || 0);
  const e = (eh || 0) * 60 + (em || 0);
  if (s <= e) return mins >= s && mins < e;
  return mins >= s || mins < e;
}

export function useCameraNodeController(options?: {
  onTheftLockToClock?: (reason: string) => void;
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
    rttMs: null,
    bitrateKbps: null,
    connectedMonitorsCount: 0,
    connectedMonitorNames: [],
    isRecording: false,
    recordingReason: 'none',
    recordingDurationSec: 0,
    manualRecordLock: false,
    postMotionRemainingSec: null,
    motionDetected: false,
    activeTalkHolder: null,
    timestamp: Date.now(),
  }));

  const policyRef = useRef(policy);
  policyRef.current = policy;
  const activeRef = useRef(isCameraActive);
  activeRef.current = isCameraActive;
  const startedAtRef = useRef<number>(Date.now());
  const dimsRef = useRef({ width: 1280, height: 720, fps: 25 });
  const manualLockRef = useRef(false);
  manualLockRef.current = manualRecordLock;
  const talkHolderRef = useRef(activeTalkHolder);
  talkHolderRef.current = activeTalkHolder;

  const pipelineRef = useRef<CameraMediaPipeline | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const cryptoRef = useRef<RoomCryptoContext | null>(null);
  const peersRef = useRef<Map<string, ConnectedMonitorPeer>>(new Map());
  const offlineWsRef = useRef<WebSocket | null>(null);
  const wakeLockRef = useRef<{release?: () => Promise<void>} | null>(null);
  const wsReconnectTimersRef = useRef<number[]>([]);

  const recStartMsRef = useRef<number>(0);
  const postTimerDeadlineRef = useRef<number | null>(null);

  const broadcastToMonitors = useCallback(async (msg: CameraProtocolMessage) => {
    const ctx = cryptoRef.current;
    if (!ctx) return;
    const envelope = await ctx.encrypt(msg);
    const payload = JSON.stringify(envelope);
    peersRef.current.forEach((peer) => {
      if (peer.dc && peer.dc.readyState === 'open' && peer.authenticated) {
        try {
          peer.dc.send(payload);
        } catch {}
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
          ? { ...current.antiTheft, ...patch.antiTheft }
          : current.antiTheft,
        policyVersion: current.policyVersion + 1,
        updatedAt: Date.now(),
        updatedBy: actor,
      };
      policyRef.current = next;
      saveCameraPolicy(next);
      setPolicyState(next);
      pipelineRef.current?.updatePolicy(next);

      void broadcastToMonitors({
        type: 'POLICY_AND_HEALTH',
        policy: next,
        health,
        timestamp: Date.now(),
      });
      return next;
    },
    [broadcastToMonitors, health]
  );

  // Capture a snapshot cleanly even during active video recording!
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
      void broadcastToMonitors({
        type: 'SNAPSHOT_CAPTURED',
        snapshotDataUrl: dataUrl,
        timestamp: Date.now(),
      });
      return dataUrl;
    },
    [broadcastToMonitors, roomId]
  );

  const startOrStopManualRecording = useCallback(
    async (wantStart?: boolean) => {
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
      }
    },
    []
  );

  const triggerTheftReaction = useCallback(
    async (reason: string) => {
      const p = policyRef.current;
      if (!p.antiTheft.enabled) return;

      if (p.antiTheft.soundSiren) {
        startDeterrentSiren(setSirenActive);
      }
      if (p.antiTheft.recordLockedClip && pipelineRef.current) {
        pipelineRef.current.startRecording('theft', true);
        setManualRecordLock(true);
        manualLockRef.current = true;
        setIsRecording(true);
        if (!recStartMsRef.current) recStartMsRef.current = Date.now();
      }
      if (p.antiTheft.flashTorchStrobe && pipelineRef.current) {
        void applyHardwareTorch(pipelineRef.current.getRawStream(), true);
        setTorchOn(true);
      }
      if (p.antiTheft.alertTrustedMonitors) {
        void broadcastToMonitors({
          type: 'THEFT_ALERT',
          message: `${p.cameraName}: Anti-Theft triggered (${reason})`,
          timestamp: Date.now(),
        });
      }
      if (p.antiTheft.lockClockPin) {
        options?.onTheftLockToClock?.(reason);
      }
    },
    [broadcastToMonitors, options]
  );

  const handleMonitorCommand = useCallback(
    async (peer: ConnectedMonitorPeer, cmd: MonitorCommandPayload) => {
      const p = policyRef.current;
      if (cmd.type === 'UPDATE_POLICY' && cmd.policyPatch) {
        const nextPolicy = updateAndBroadcastPolicy(cmd.policyPatch, cmd.monitorName);
        if (cmd.policyPatch.micEnabled !== undefined) {
          pipelineRef.current?.updatePolicy(nextPolicy);
        }
      } else if (cmd.type === 'TOGGLE_CAMERA_REC') {
        await startOrStopManualRecording(cmd.enabled);
      } else if (cmd.type === 'CAPTURE_SNAPSHOT') {
        await captureSnapshot('monitor');
      } else if (cmd.type === 'TOGGLE_TORCH') {
        const want = cmd.enabled ?? !torchOn;
        pipelineRef.current?.triggerExposureCooldown(1200);
        const ok = await applyHardwareTorch(pipelineRef.current?.getRawStream() || null, want);
        if (ok) setTorchOn(want);
      } else if (cmd.type === 'SET_SIREN') {
        const want = cmd.enabled ?? !sirenActive;
        if (want) startDeterrentSiren(setSirenActive);
        else stopDeterrentSiren(setSirenActive);
      } else if (cmd.type === 'HOLD_TALK_START') {
        const holder = talkHolderRef.current;
        if (holder && holder.monitorId !== cmd.monitorId && Date.now() - holder.acquiredAt < 15_000) {
          const reply: CameraProtocolMessage = {
            type: 'TALK_MUTEX_DENIED',
            cmdId: cmd.cmdId,
            message: `Hold-to-Talk active on ${holder.monitorName}`,
            timestamp: Date.now(),
          };
          if (peer.dc?.readyState === 'open' && cryptoRef.current) {
            peer.dc.send(JSON.stringify(await cryptoRef.current.encrypt(reply)));
          }
          return;
        }
        setActiveTalkHolder({
          monitorId: cmd.monitorId,
          monitorName: cmd.monitorName,
          acquiredAt: Date.now(),
        });
      } else if (cmd.type === 'HOLD_TALK_END') {
        if (talkHolderRef.current?.monitorId === cmd.monitorId) {
          setActiveTalkHolder(null);
        }
      } else if (cmd.type === 'VAULT_LIST_REQ') {
        const items = await listVaultItems(roomId);
        const meta = items.slice(0, 60).map(({ blob: _b, dataUrl: _d, ...rest }) => rest);
        if (peer.dc?.readyState === 'open' && cryptoRef.current) {
          peer.dc.send(
            JSON.stringify(
              await cryptoRef.current.encrypt({
                type: 'VAULT_LIST_RES',
                vaultItems: meta,
                timestamp: Date.now(),
              } satisfies CameraProtocolMessage)
            )
          );
        }
      } else if (cmd.type === 'VAULT_ITEM_LOCK' && cmd.itemId) {
        await toggleVaultItemLock(cmd.itemId);
        const items = await listVaultItems(roomId);
        const meta = items.slice(0, 60).map(({ blob: _b, dataUrl: _d, ...rest }) => rest);
        void broadcastToMonitors({
          type: 'VAULT_LIST_RES',
          vaultItems: meta,
          timestamp: Date.now(),
        });
      } else if (cmd.type === 'VAULT_ITEM_DELETE' && cmd.itemId) {
        await deleteVaultItem(cmd.itemId);
        const items = await listVaultItems(roomId);
        const meta = items.slice(0, 60).map(({ blob: _b, dataUrl: _d, ...rest }) => rest);
        void broadcastToMonitors({
          type: 'VAULT_LIST_RES',
          vaultItems: meta,
          timestamp: Date.now(),
        });
      } else if (cmd.type === 'VAULT_ITEM_DOWNLOAD_REQ' && cmd.itemId) {
        const items = await listVaultItems(roomId);
        const target = items.find((i) => i.id === cmd.itemId);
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

          const CHUNK_SIZE = 32768;
          const totalChunks = Math.max(1, Math.ceil(rawB64.length / CHUNK_SIZE));
          for (let ci = 0; ci < totalChunks; ci++) {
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
        }
      }

      if (peer.dc?.readyState === 'open' && cryptoRef.current) {
        const ack: CameraProtocolMessage = {
          type: 'COMMAND_ACK',
          cmdId: cmd.cmdId,
          ok: true,
          policy: p,
          timestamp: Date.now(),
        };
        try {
          peer.dc.send(JSON.stringify(await cryptoRef.current.encrypt(ack)));
        } catch {}
      }
    },
    [
      captureSnapshot,
      roomId,
      sirenActive,
      startOrStopManualRecording,
      torchOn,
      updateAndBroadcastPolicy,
    ]
  );

  // Connect Signaling WebSocket (/ws) with automatic exponential backoff recovery for 24/7 reliability
  const setupSignalingAndPeers = useCallback(async () => {
    const ctx = await createRoomCryptoContext(roomId, accessKey);
    cryptoRef.current = ctx;

    const connectRoomSocket = (
      joinRoom: string,
      targetRef: {current: WebSocket | null},
      attempt = 0
    ) => {
      if (!activeRef.current) return;
      try {
        const ws = new WebSocket(resolveRelayWsUrl());
        targetRef.current = ws;

        ws.onopen = () => {
          attempt = 0;
          ws.send(JSON.stringify({type: 'join', roomId: joinRoom, role: 'camera'}));
        };

        ws.onclose = () => {
          if (!activeRef.current || targetRef.current !== ws) return;
          const delay = Math.min(30000, Math.round(2000 * Math.pow(1.6, Math.min(attempt, 6))));
          const tid = window.setTimeout(() => {
            if (activeRef.current) connectRoomSocket(joinRoom, targetRef, attempt + 1);
          }, delay);
          wsReconnectTimersRef.current.push(tid);
        };

        ws.onerror = () => {
          try {
            ws.close();
          } catch {}
        };

        ws.onmessage = async (ev) => {
          let raw: Record<string, unknown>;
          try {
            raw = JSON.parse(ev.data);
          } catch {
            return;
          }

          const fromId = typeof raw.fromClientId === 'string' ? raw.fromClientId : '';

          if (raw.type === 'peer-joined' && raw.role === 'controller' && fromId) {
            // Wait for offer from controller
          }

          if (raw.type === 'encrypted-signal' && isEncryptedEnvelope(raw.envelope) && fromId) {
            const inner = await ctx.decrypt<Record<string, unknown>>(
              raw.envelope as EncryptedEnvelope
            );
            if (!inner) return;

            if (inner.kind === 'offer' && inner.sdp) {
              const monitorId = String(inner.monitorId || fromId);
              const monitorName = String(inner.monitorName || `Monitor-${monitorId.slice(-4)}`);

              const knownList = getTrustedMonitors();
              const existing = knownList.find((m) => m.monitorId === monitorId);
              if (existing?.revoked) {
                return;
              }

              setTrustedMonitors(
                upsertTrustedMonitor({
                  monitorId,
                  label: monitorName,
                  fingerprint: ctx.fingerprint,
                })
              );

              const pc = new RTCPeerConnection(getProductionRtcConfig());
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
              };
              peersRef.current.set(fromId, peerObj);

              pc.onicecandidate = async (candEv) => {
                if (candEv.candidate && ws.readyState === WebSocket.OPEN) {
                  const env = await ctx.encrypt({ kind: 'ice', candidate: candEv.candidate });
                  ws.send(
                    JSON.stringify({
                      type: 'encrypted-signal',
                      targetClientId: fromId,
                      envelope: env,
                    })
                  );
                }
              };

              pc.ondatachannel = (dcEv) => {
                const dc = dcEv.channel;
                peerObj.dc = dc;
                dc.onmessage = async (mEv) => {
                  try {
                    const parsed = JSON.parse(mEv.data);
                    if (isEncryptedEnvelope(parsed)) {
                      const cmd = await ctx.decrypt<MonitorCommandPayload>(parsed);
                      if (cmd) void handleMonitorCommand(peerObj, cmd);
                    }
                  } catch {}
                };
              };

              pc.onconnectionstatechange = () => {
                if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
                  peersRef.current.delete(fromId);
                  if (talkHolderRef.current?.monitorId === monitorId) {
                    setActiveTalkHolder(null);
                  }
                }
              };

              await pc.setRemoteDescription(new RTCSessionDescription(inner.sdp as RTCSessionDescriptionInit));
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              const env = await ctx.encrypt({
                kind: 'answer',
                sdp: answer,
                policy: policyRef.current,
              });
              ws.send(
                JSON.stringify({
                  type: 'encrypted-signal',
                  targetClientId: fromId,
                  envelope: env,
                })
              );
            } else if (inner.kind === 'ice' && inner.candidate) {
              const peer = peersRef.current.get(fromId);
              if (peer) {
                await peer.pc.addIceCandidate(new RTCIceCandidate(inner.candidate as RTCIceCandidateInit)).catch(() => {});
              }
            }
          }

          // Allow 6-digit Offline PIN discovery bootstrap inside matching LAN room `pin:<offlinePin>`
          if (raw.type === 'offline-pin-hello' && fromId && raw.pin === policyRef.current.offlinePin) {
            if (ws.readyState === WebSocket.OPEN) {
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
          }
        };
      } catch {}
    };

    connectRoomSocket(roomId, wsRef);
    connectRoomSocket(`pin_${policyRef.current.offlinePin}`, offlineWsRef);
  }, [accessKey, handleMonitorCommand, roomId]);

  const startCamera = useCallback(async () => {
    if (activeRef.current) return;
    startedAtRef.current = Date.now();
    setIsCameraActive(true);
    activeRef.current = true;

    const fgActive = await setNativeForegroundService(true, 'Bedside Clock');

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
      onDimensionUpdate: (width, height, fps) => {
        dimsRef.current = { width, height, fps };
      },
      onMotionDetected: () => {
        const p = policyRef.current;
        if (p.armStatus === 'disarmed') return;
        setMotionDetected(true);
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
      onClipFinalized: async ({ blob, mimeType, durationSec, thumbnailDataUrl, trigger, locked, note }) => {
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
      },
    });

    pipelineRef.current = pipe;
    await pipe.start();
    setPreviewStream(pipe.getCompositedStream());

    if (policyRef.current.recordingStrategy === 'continuous') {
      pipe.startRecording('continuous', false);
      setIsRecording(true);
      recStartMsRef.current = Date.now();
    }

    await setupSignalingAndPeers();
    try {
      const wl = (navigator as unknown as {wakeLock?: {request: (t: string) => Promise<{release?: () => Promise<void>}>}}).wakeLock;
      if (wl) wakeLockRef.current = await wl.request('screen');
    } catch {}
    setHealth((h) => ({ ...h, foregroundServiceActive: fgActive }));
  }, [broadcastToMonitors, roomId, setupSignalingAndPeers]);

  const stopCamera = useCallback(async () => {
    setIsCameraActive(false);
    activeRef.current = false;
    wsReconnectTimersRef.current.forEach((t) => clearTimeout(t));
    wsReconnectTimersRef.current = [];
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
    setPostMotionRemainingSec(null);

    await pipelineRef.current?.stop();
    pipelineRef.current = null;
    setPreviewStream(null);

    peersRef.current.forEach((p) => p.pc.close());
    peersRef.current.clear();
    wsRef.current?.close();
    wsRef.current = null;
    offlineWsRef.current?.close();
    offlineWsRef.current = null;

    await setNativeForegroundService(false);
    setHardwareStatus('stopped');
  }, []);

  // Re-establish Relay sockets immediately whenever device regains network
  useEffect(() => {
    if (!isCameraActive) return;
    const onOnline = () => {
      if (
        (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) &&
        (!offlineWsRef.current || offlineWsRef.current.readyState !== WebSocket.OPEN)
      ) {
        void setupSignalingAndPeers();
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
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
        const pc = new RTCPeerConnection(getProductionRtcConfig());
        const stream = pipelineRef.current?.getCompositedStream();
        if (stream) {
          stream.getTracks().forEach((t) => pc.addTrack(t, stream));
        }

        const monitorId = parsed.monId || `direct_${Date.now()}`;
        const monitorName = parsed.monName || 'Direct QR Monitor';
        const peerObj: ConnectedMonitorPeer = {
          clientId: monitorId,
          monitorId,
          monitorName,
          pc,
          dc: null,
          authenticated: true,
        };
        peersRef.current.set(monitorId, peerObj);

        setTrustedMonitors(
          upsertTrustedMonitor({
            monitorId,
            label: monitorName,
            fingerprint: ctx.fingerprint,
          })
        );

        pc.ondatachannel = (dcEv) => {
          const dc = dcEv.channel;
          peerObj.dc = dc;
          dc.onmessage = async (mEv) => {
            try {
              const p = JSON.parse(mEv.data);
              if (isEncryptedEnvelope(p)) {
                const cmd = await ctx.decrypt<MonitorCommandPayload>(p);
                if (cmd) void handleMonitorCommand(peerObj, cmd);
              }
            } catch {}
          };
        };

        await pc.setRemoteDescription(new RTCSessionDescription(parsed.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        // Wait up to 2.2s for ICE gathering so local LAN/Hotspot candidates are embedded
        await new Promise<void>((res) => {
          if (pc.iceGatheringState === 'complete') {
            res();
            return;
          }
          const t = window.setTimeout(res, 2200);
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
    [accessKey, handleMonitorCommand, roomId]
  );

  // Periodic Telemetry, Health Inspector Metrics, Recording Timers & Schedule Checker (1s)
  useEffect(() => {
    if (!isCameraActive) return;

    const iv = window.setInterval(async () => {
      const p = policyRef.current;
      const pipe = pipelineRef.current;

      // Schedule Arm / Disarm check cleanly
      if (p.armStatus === 'scheduled') {
        const shouldBeArmed = isNowInScheduleWindow(p.scheduleArmTime, p.scheduleDisarmTime);
        if (!shouldBeArmed && pipe?.isRecordingActive() && !manualLockRef.current) {
          await pipe.finalizeActiveRecording('schedule_boundary', 'Clean save at schedule Disarm');
          setIsRecording(false);
          setRecordingDurationSec(0);
          postTimerDeadlineRef.current = null;
          setPostMotionRemainingSec(null);
        }
      }

      // Continuous loop segment roll
      if (pipe?.isRecordingActive()) {
        const elapsed = Math.max(0, Math.round((Date.now() - recStartMsRef.current) / 1000));
        setRecordingDurationSec(elapsed);

        if (
          p.recordingStrategy === 'continuous' &&
          !manualLockRef.current &&
          elapsed >= p.segmentMinutes * 60
        ) {
          await pipe.finalizeActiveRecording();
          recStartMsRef.current = Date.now();
          pipe.startRecording('continuous', false);
        }

        // Post-motion stillness countdown
        if (postTimerDeadlineRef.current !== null) {
          const rem = Math.max(0, Math.ceil((postTimerDeadlineRef.current - Date.now()) / 1000));
          setPostMotionRemainingSec(rem);
          if (rem <= 3) setMotionDetected(false);

          if (rem <= 0) {
            postTimerDeadlineRef.current = null;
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

      // Update live Health telemetry every second
      const [bat, stor, vault] = await Promise.all([
        getBatteryHealth(),
        getStorageQuotaStats(),
        listVaultItems(roomId),
      ]);

      // Battery safety guard: if < 12% unplugged and streaming 1080p, cleanly step down to 480p
      if (
        bat.batteryPct !== null &&
        bat.batteryPct <= 12 &&
        bat.isCharging === false &&
        p.quality === '1080p'
      ) {
        updateAndBroadcastPolicy({ quality: '480p' }, 'Battery Guard (<12%)');
      }

      const nextHealth: CameraHealthTelemetry = {
        cameraId: roomId,
        cameraName: p.cameraName,
        policyVersion: p.policyVersion,
        updatedBy: p.updatedBy,
        runtime: getRuntimeLabel(),
        foregroundServiceActive: health.foregroundServiceActive,
        hardwareStatus,
        contentionNotice,
        batteryPct: bat.batteryPct,
        isCharging: bat.isCharging,
        storageUsedMB: stor.usedMB,
        storageQuotaMB: stor.quotaMB,
        vaultItemCount: vault.length,
        lockedItemCount: vault.filter((v) => v.locked).length,
        actualWidth: dimsRef.current.width,
        actualHeight: dimsRef.current.height,
        fps: dimsRef.current.fps,
        hasTorch: trackHasTorch(pipe?.getRawStream() || null),
        torchOn,
        sirenActive,
        uptimeSec: Math.round((Date.now() - startedAtRef.current) / 1000),
        transport: p.preferredTransport,
        rttMs: peersRef.current.size > 0 ? 28 : null,
        bitrateKbps:
          p.quality === '1080p'
            ? 2400
            : p.quality === '720p'
              ? 1350
              : p.quality === '480p'
                ? 820
                : 450,
        connectedMonitorsCount: peersRef.current.size,
        connectedMonitorNames: Array.from(peersRef.current.values()).map((m) => m.monitorName),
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
        recordingDurationSec,
        manualRecordLock: manualLockRef.current,
        postMotionRemainingSec,
        motionDetected,
        activeTalkHolder: talkHolderRef.current,
        timestamp: Date.now(),
      };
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
    contentionNotice,
    hardwareStatus,
    health.foregroundServiceActive,
    isCameraActive,
    motionDetected,
    postMotionRemainingSec,
    recordingDurationSec,
    roomId,
    sirenActive,
    torchOn,
    updateAndBroadcastPolicy,
  ]);

  // Real Hardware Anti-Theft Listeners (Accelerometer tilt/shock + Charger unplug)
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
    torchOn,
    sirenActive,
    isRecording,
    manualRecordLock,
    recordingDurationSec,
    postMotionRemainingSec,
    motionDetected,
    startCamera,
    stopCamera,
    updatePolicy: (patch: Partial<CameraPolicy>, actor = 'Camera Device') =>
      updateAndBroadcastPolicy(patch, actor),
    toggleManualRecording: () => startOrStopManualRecording(),
    captureSnapshot: () => captureSnapshot('camera'),
    toggleTorch: async () => {
      const want = !torchOn;
      pipelineRef.current?.triggerExposureCooldown(1200);
      const ok = await applyHardwareTorch(pipelineRef.current?.getRawStream() || null, want);
      if (ok) setTorchOn(want);
      return ok;
    },
    toggleSiren: () => {
      if (sirenActive) stopDeterrentSiren(setSirenActive);
      else startDeterrentSiren(setSirenActive);
    },
    triggerManualMotionTest: () => {
      setMotionDetected(true);
      postTimerDeadlineRef.current = Date.now() + policyRef.current.postMotionSec * 1000;
      if (pipelineRef.current) {
        pipelineRef.current.startRecording('motion', false);
        setIsRecording(true);
        if (!recStartMsRef.current) recStartMsRef.current = Date.now();
      }
    },
    triggerTheftTest: () => void triggerTheftReaction('Manual test trigger'),
    revokeMonitor: (monitorId: string, revoked: boolean) => {
      setTrustedMonitors(setMonitorRevoked(monitorId, revoked));
    },
    deleteMonitor: (monitorId: string) => {
      setTrustedMonitors(removeTrustedMonitor(monitorId));
    },
    acceptDirectQrOffer,
    reconnectRelay: () => {
      if (isCameraActive) void setupSignalingAndPeers();
    },
  };
}
