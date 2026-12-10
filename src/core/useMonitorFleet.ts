import {useCallback, useEffect, useRef, useState} from 'react';
import {
  CameraHealthTelemetry,
  CameraPolicy,
  CameraProtocolMessage,
  ConnectionLinkPhase,
  ConnectionTransport,
  MonitorCommandPayload,
  PairedCameraPeer,
  SecurityEventEntry,
  VaultMediaItem,
} from './types';
import {
  createCompatMediaRecorder,
  pickSupportedVideoMimeType,
} from './mediaPipeline';
import {
  getOrCreateDeviceInfo,
  getPairedCameras,
  listVaultItems,
  removePairedCamera,
  saveVaultItem,
  upsertPairedCamera,
} from './vaultDb';
import {
  createRoomCryptoContext,
  EncryptedEnvelope,
  isEncryptedEnvelope,
  RoomCryptoContext,
} from '../services/cryptoTrust';
import {captureThumbnailFromStream} from '../services/rectTransform';
import {playDeterrentAlert, playMotionBeep, playPttCue, playShutterSound} from '../services/sound';
import {sendSystemNotification} from './platform';
import {getAsyncProductionRtcConfig, getProductionRtcConfig, resolveRelayWsUrl} from './relayConfig';
import {decodePairingToken, encodeDirectOfferToken} from './pairingCodec';

export interface MonitorCameraSlot {
  roomId: string;
  label: string;
  accessKey: string;
  offlinePin?: string;
  transport: ConnectionTransport;
  autoReconnect: boolean;
  status: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  linkPhase: ConnectionLinkPhase;
  networkPath: 'lan' | 'p2p' | 'turn' | 'unknown';
  errorMessage: string | null;
  lastAckMessage: {text: string; ok: boolean; at: number} | null;
  remoteStream: MediaStream | null;
  policy: CameraPolicy | null;
  health: CameraHealthTelemetry | null;
  measuredRttMs: number | null;
  measuredBitrateKbps: number | null;
  isMuted: boolean;
  isMonitorRecording: boolean;
  monitorRecDurationSec: number;
  isTalking: boolean;
  talkLocked: boolean;
  localTalkLevel: number;
  talkDeniedReason: string | null;
  lastMotionAt: number | null;
  lastTheftAt: number | null;
  lastSnapshotDataUrl: string | null;
  remoteVaultItems: Array<Omit<VaultMediaItem, 'blob'>>;
  remoteTransfers: Record<string, {progress: number; loading: boolean}>;
  eventLog: SecurityEventEntry[];
  lastUpdatedAt: number;
}

interface InternalSlotConn {
  disposed: boolean;
  ws: WebSocket | null;
  pc: RTCPeerConnection | null;
  dc: RTCDataChannel | null;
  crypto: RoomCryptoContext | null;
  cameraClientId: string | null;
  remoteDescSet: boolean;
  pendingIce: RTCIceCandidateInit[];
  monitorRec: MediaRecorder | null;
  monitorRecChunks: Blob[];
  monitorRecStartedAt: number;
  talkStream: MediaStream | null;
  talkSender: RTCRtpSender | null;
  talkPendingAbort: boolean;
  talkKeepaliveTimer: number | null;
  talkMeterCtx: AudioContext | null;
  talkMeterTimer: number | null;
  reconnectTimer: number | null;
  wsReconnectTimer: number | null;
  heartbeatTimer: number | null;
  offerWatchdogTimer: number | null;
  iceRecoveryTimer: number | null;
  lastPongAt: number;
  lastBytesReceived: number;
  lastBytesAt: number;
  slotState: MonitorCameraSlot;
}

export interface FleetAlertBanner {
  id: string;
  roomId: string;
  cameraName: string;
  kind: 'motion' | 'sound' | 'tamper' | 'theft' | 'contention';
  message: string;
  timestamp: number;
}

function makeInitialSlot(peer: PairedCameraPeer): MonitorCameraSlot {
  return {
    roomId: peer.roomId,
    label: peer.label || `Camera #${peer.roomId}`,
    accessKey: peer.accessKey,
    offlinePin: peer.offlinePin,
    transport: peer.transport,
    autoReconnect: peer.autoReconnect,
    status: 'idle',
    linkPhase: 'idle',
    networkPath: 'unknown',
    errorMessage: null,
    lastAckMessage: null,
    remoteStream: null,
    policy: null,
    health: null,
    measuredRttMs: null,
    measuredBitrateKbps: null,
    isMuted: true,
    isMonitorRecording: false,
    monitorRecDurationSec: 0,
    isTalking: false,
    talkLocked: false,
    localTalkLevel: 0,
    talkDeniedReason: null,
    lastMotionAt: null,
    lastTheftAt: null,
    lastSnapshotDataUrl: null,
    remoteVaultItems: [],
    remoteTransfers: {},
    eventLog: [],
    lastUpdatedAt: Date.now(),
  };
}

export function useMonitorFleet(options?: {enabled?: boolean; onVaultSaved?: () => void}) {
  const enabled = options?.enabled ?? true;
  const [deviceInfo] = useState(() => getOrCreateDeviceInfo());
  const [pairedList, setPairedList] = useState<PairedCameraPeer[]>(() => getPairedCameras());
  const [slotsMap, setSlotsMap] = useState<Record<string, MonitorCameraSlot>>(() => {
    const init: Record<string, MonitorCameraSlot> = {};
    for (const p of getPairedCameras()) {
      init[p.roomId] = makeInitialSlot(p);
    }
    return init;
  });
  const [focusedRoomId, setFocusedRoomId] = useState<string | null>(() => {
    const saved = getPairedCameras();
    return saved[0]?.roomId ?? null;
  });
  const [alerts, setAlerts] = useState<FleetAlertBanner[]>([]);

  const connsRef = useRef<Map<string, InternalSlotConn>>(new Map());
  const transferBufRef = useRef<
    Map<
      string,
      {
        roomId: string;
        byteChunks: Array<Uint8Array<ArrayBuffer> | null>;
        received: number;
        totalChunks: number;
        cancelled: boolean;
        inactivityTimer: number | null;
        meta: NonNullable<CameraProtocolMessage['vaultTransfer']>;
        resolve?: (item: VaultMediaItem | null) => void;
      }
    >
  >(new Map());
  const autoSyncQueueRef = useRef<Set<string>>(new Set());
  const [autoSyncProtected, setAutoSyncProtectedState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('chronocam_v2_auto_sync_protected') !== 'false';
    } catch {
      return true;
    }
  });
  const autoSyncProtectedRef = useRef(autoSyncProtected);
  autoSyncProtectedRef.current = autoSyncProtected;
  const setAutoSyncProtected = useCallback((next: boolean) => {
    setAutoSyncProtectedState(next);
    autoSyncProtectedRef.current = next;
    try {
      localStorage.setItem('chronocam_v2_auto_sync_protected', next ? 'true' : 'false');
    } catch {}
  }, []);
  const slotsRef = useRef(slotsMap);
  slotsRef.current = slotsMap;
  const onVaultSavedRef = useRef(options?.onVaultSaved);
  onVaultSavedRef.current = options?.onVaultSaved;

  const patchSlot = useCallback(
    (roomId: string, updater: (prev: MonitorCameraSlot) => MonitorCameraSlot) => {
      setSlotsMap((prev) => {
        const existing = prev[roomId];
        if (!existing) return prev;
        const updated = updater(existing);
        const conn = connsRef.current.get(roomId);
        if (conn) conn.slotState = updated;
        return {...prev, [roomId]: updated};
      });
    },
    []
  );

  const pushAlert = useCallback(
    (
      roomId: string,
      cameraName: string,
      kind: 'motion' | 'sound' | 'tamper' | 'theft' | 'contention',
      message: string
    ) => {
      const banner: FleetAlertBanner = {
        id: `al_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        roomId,
        cameraName,
        kind,
        message,
        timestamp: Date.now(),
      };
      setAlerts((prev) => [banner, ...prev].slice(0, 12));
      if (kind === 'theft' || kind === 'tamper') {
        playDeterrentAlert();
      } else if (kind === 'motion' || kind === 'sound') {
        playMotionBeep();
      }
      if (document.visibilityState !== 'visible') {
        sendSystemNotification(`${cameraName} · ${kind.toUpperCase()}`, message);
      }
    },
    []
  );

  const dismissAlert = useCallback((id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const dismissAllAlerts = useCallback(() => {
    setAlerts([]);
  }, []);

  const cleanupTalkResources = useCallback((conn: InternalSlotConn) => {
    if (conn.talkKeepaliveTimer !== null) {
      window.clearInterval(conn.talkKeepaliveTimer);
      conn.talkKeepaliveTimer = null;
    }
    if (conn.talkMeterTimer !== null) {
      window.clearInterval(conn.talkMeterTimer);
      conn.talkMeterTimer = null;
    }
    if (conn.talkMeterCtx) {
      try {
        void conn.talkMeterCtx.close();
      } catch {}
      conn.talkMeterCtx = null;
    }
    if (conn.talkSender) {
      void conn.talkSender.replaceTrack(null).catch(() => {});
    }
    if (conn.talkStream) {
      conn.talkStream.getTracks().forEach((t) => t.stop());
      conn.talkStream = null;
    }
  }, []);

  const teardownConnection = useCallback(
    (roomId: string) => {
      const conn = connsRef.current.get(roomId);
      if (!conn) return;
      conn.disposed = true;
      conn.talkPendingAbort = true;
      const clearT = (id: number | null) => {
        if (id !== null) window.clearTimeout(id);
      };
      clearT(conn.reconnectTimer);
      clearT(conn.wsReconnectTimer);
      clearT(conn.offerWatchdogTimer);
      clearT(conn.iceRecoveryTimer);
      if (conn.heartbeatTimer !== null) window.clearInterval(conn.heartbeatTimer);
      conn.reconnectTimer = null;
      conn.wsReconnectTimer = null;
      conn.offerWatchdogTimer = null;
      conn.iceRecoveryTimer = null;
      conn.heartbeatTimer = null;

      if (conn.monitorRec && conn.monitorRec.state !== 'inactive') {
        try {
          conn.monitorRec.stop();
        } catch {}
      }
      cleanupTalkResources(conn);
      conn.talkSender = null;
      if (conn.dc) {
        try {
          conn.dc.close();
        } catch {}
        conn.dc = null;
      }
      if (conn.pc) {
        try {
          conn.pc.close();
        } catch {}
        conn.pc = null;
      }
      if (conn.ws) {
        try {
          if (conn.ws.readyState === WebSocket.OPEN) {
            conn.ws.send(JSON.stringify({type: 'leave'}));
          }
          conn.ws.close();
        } catch {}
        conn.ws = null;
      }
      for (const [itemId, entry] of transferBufRef.current.entries()) {
        if (entry.roomId === roomId) {
          if (entry.inactivityTimer !== null) {
            window.clearTimeout(entry.inactivityTimer);
          }
          entry.cancelled = true;
          entry.resolve?.(null);
          transferBufRef.current.delete(itemId);
        }
      }
    },
    [cleanupTalkResources]
  );

  const sendCommand = useCallback(
    async (
      roomId: string,
      type: MonitorCommandPayload['type'],
      extra?: {
        policyPatch?: Partial<CameraPolicy>;
        enabled?: boolean;
        itemId?: string;
        spokenText?: string;
      }
    ): Promise<boolean> => {
      const conn = connsRef.current.get(roomId);
      if (!conn || !conn.dc || conn.dc.readyState !== 'open' || !conn.crypto) {
        return false;
      }
      const cmd: MonitorCommandPayload = {
        cmdId: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        monitorId: deviceInfo.deviceId,
        monitorName: deviceInfo.deviceName,
        baseVersion: conn.slotState.policy?.policyVersion,
        type,
        policyPatch: extra?.policyPatch,
        enabled: extra?.enabled,
        itemId: extra?.itemId,
        spokenText: extra?.spokenText,
      };
      try {
        const env = await conn.crypto.encrypt(cmd);
        conn.dc.send(JSON.stringify(env));
        return true;
      } catch {
        return false;
      }
    },
    [deviceInfo.deviceId, deviceInfo.deviceName]
  );

  const pullItemViaConn = useCallback(
    async (roomId: string, itemId: string): Promise<VaultMediaItem | null> => {
      const conn = connsRef.current.get(roomId);
      if (!conn || !conn.dc || conn.dc.readyState !== 'open' || !conn.crypto) return null;
      return new Promise(async (resolve) => {
        const makeTimeout = () =>
          window.setTimeout(() => {
            transferBufRef.current.delete(itemId);
            patchSlot(roomId, (prev) => ({
              ...prev,
              remoteTransfers: {...prev.remoteTransfers, [itemId]: {progress: 0, loading: false}},
            }));
            resolve(null);
          }, 15_000);

        const existing = transferBufRef.current.get(itemId);
        if (existing) {
          existing.cancelled = false;
          if (existing.inactivityTimer !== null) window.clearTimeout(existing.inactivityTimer);
          existing.inactivityTimer = makeTimeout();
          existing.resolve = (it) => resolve(it);
        } else {
          transferBufRef.current.set(itemId, {
            roomId,
            byteChunks: [],
            received: 0,
            totalChunks: 1,
            cancelled: false,
            inactivityTimer: makeTimeout(),
            meta: {
              itemId,
              chunkIndex: 0,
              totalChunks: 1,
              mimeType: 'video/webm',
              kind: 'clip',
              trigger: 'manual',
              timestamp: Date.now(),
              cameraLabel: '',
              dataB64Chunk: '',
            },
            resolve: (it) => resolve(it),
          });
        }
        patchSlot(roomId, (prev) => ({
          ...prev,
          remoteTransfers: {...prev.remoteTransfers, [itemId]: {progress: 4, loading: true}},
        }));
        const ok = await sendCommand(roomId, 'VAULT_ITEM_DOWNLOAD_REQ', {itemId});
        if (!ok) {
          const cur = transferBufRef.current.get(itemId);
          if (cur?.inactivityTimer !== null && cur?.inactivityTimer !== undefined) {
            window.clearTimeout(cur.inactivityTimer);
          }
          transferBufRef.current.delete(itemId);
          patchSlot(roomId, (prev) => ({
            ...prev,
            remoteTransfers: {...prev.remoteTransfers, [itemId]: {progress: 0, loading: false}},
          }));
          resolve(null);
        }
      });
    },
    [patchSlot, sendCommand]
  );

  const attachDataChannelHandlers = useCallback(
    (
      roomId: string,
      peer: PairedCameraPeer,
      conn: InternalSlotConn,
      ctx: RoomCryptoContext,
      dc: RTCDataChannel
    ) => {
      dc.onopen = async () => {
        if (conn.disposed) return;
        if (conn.offerWatchdogTimer !== null) {
          clearTimeout(conn.offerWatchdogTimer);
          conn.offerWatchdogTimer = null;
        }
        patchSlot(roomId, (prev) => ({
          ...prev,
          status: 'connected',
          linkPhase: 'connected',
          errorMessage: null,
          lastUpdatedAt: Date.now(),
        }));
        upsertPairedCamera({...peer, lastConnectedAt: Date.now()});
        setPairedList(getPairedCameras());
        void sendCommand(roomId, 'REQUEST_HEALTH');
        void sendCommand(roomId, 'VAULT_LIST_REQ');
      };

      dc.onclose = () => {
        if (conn.disposed) return;
        conn.talkPendingAbort = true;
        cleanupTalkResources(conn);
        patchSlot(roomId, (prev) => ({
          ...prev,
          isTalking: false,
          talkLocked: false,
          localTalkLevel: 0,
          linkPhase: prev.status === 'connected' ? 'recovering' : prev.linkPhase,
        }));
      };

      dc.onmessage = async (mEv) => {
        if (conn.disposed) return;
        try {
          const parsed = JSON.parse(mEv.data);
          if (!isEncryptedEnvelope(parsed)) return;
          const msg = await ctx.decrypt<CameraProtocolMessage>(parsed);
          if (!msg) return;

          if (msg.type === 'POLICY_AND_HEALTH') {
            patchSlot(roomId, (prev) => {
              const nextPolicy =
                msg.policy &&
                (!prev.policy || msg.policy.policyVersion >= prev.policy.policyVersion)
                  ? msg.policy
                  : prev.policy;
              return {
                ...prev,
                policy: nextPolicy,
                health: msg.health || prev.health,
                label: nextPolicy?.cameraName || msg.health?.cameraName || prev.label,
                status: 'connected',
                linkPhase: 'connected',
                lastUpdatedAt: Date.now(),
              };
            });
          } else if (msg.type === 'COMMAND_ACK') {
            const text = msg.message || (msg.ok ? 'Command applied' : 'Command failed');
            patchSlot(roomId, (prev) => ({
              ...prev,
              policy: msg.policy || prev.policy,
              lastAckMessage: {text, ok: msg.ok !== false, at: Date.now()},
            }));
          } else if (msg.type === 'MOTION_ALERT') {
            const name = slotsRef.current[roomId]?.label || peer.label;
            patchSlot(roomId, (prev) => ({...prev, lastMotionAt: msg.timestamp}));
            pushAlert(roomId, name, 'motion', msg.message || 'Motion detected');
          } else if (msg.type === 'SOUND_ALERT') {
            const name = slotsRef.current[roomId]?.label || peer.label;
            pushAlert(roomId, name, 'sound', msg.message || 'Loud sound detected');
          } else if (msg.type === 'TAMPER_ALERT') {
            const name = slotsRef.current[roomId]?.label || peer.label;
            pushAlert(roomId, name, 'tamper', msg.message || 'Lens obstruction detected');
          } else if (msg.type === 'THEFT_ALERT') {
            const name = slotsRef.current[roomId]?.label || peer.label;
            patchSlot(roomId, (prev) => ({...prev, lastTheftAt: msg.timestamp}));
            pushAlert(roomId, name, 'theft', msg.message || 'Anti-theft triggered!');
          } else if (msg.type === 'CONTENTION_ALERT') {
            const name = slotsRef.current[roomId]?.label || peer.label;
            pushAlert(roomId, name, 'contention', msg.message || 'Camera paused by OS app');
          } else if (msg.type === 'EVENT_LOG_RES' && msg.events) {
            patchSlot(roomId, (prev) => ({
              ...prev,
              eventLog: msg.events || [],
            }));
          } else if (msg.type === 'SNAPSHOT_CAPTURED' && msg.snapshotDataUrl) {
            patchSlot(roomId, (prev) => ({
              ...prev,
              lastSnapshotDataUrl: msg.snapshotDataUrl || prev.lastSnapshotDataUrl,
            }));
          } else if (msg.type === 'VAULT_LIST_RES' && msg.vaultItems) {
            const incomingItems = msg.vaultItems || [];
            patchSlot(roomId, (prev) => ({
              ...prev,
              remoteVaultItems: incomingItems,
            }));
            if (autoSyncProtectedRef.current && incomingItems.length > 0) {
              void (async () => {
                try {
                  const local = await listVaultItems();
                  const localOriginSet = new Set(
                    local.map((x) => x.originItemId).filter((x): x is string => Boolean(x))
                  );
                  const priority = incomingItems.filter(
                    (it) =>
                      (it.locked || it.kind === 'theft_evidence') &&
                      !localOriginSet.has(it.id) &&
                      !autoSyncQueueRef.current.has(it.id) &&
                      !transferBufRef.current.has(it.id)
                  );
                  for (const item of priority.slice(0, 3)) {
                    if (conn.disposed || conn.dc?.readyState !== 'open') break;
                    autoSyncQueueRef.current.add(item.id);
                    await pullItemViaConn(roomId, item.id);
                    autoSyncQueueRef.current.delete(item.id);
                  }
                } catch {}
              })();
            }
          } else if (msg.type === 'VAULT_ITEM_CHUNK' && msg.vaultTransfer) {
            const tr = msg.vaultTransfer;
            let existing = transferBufRef.current.get(tr.itemId);
            if (!existing) {
              existing = {
                roomId,
                byteChunks: new Array<Uint8Array<ArrayBuffer> | null>(tr.totalChunks).fill(null),
                received: 0,
                totalChunks: tr.totalChunks,
                cancelled: false,
                inactivityTimer: null,
                meta: tr,
              };
              transferBufRef.current.set(tr.itemId, existing);
            }
            if (existing.cancelled) {
              return;
            }

            if (existing.inactivityTimer !== null) {
              window.clearTimeout(existing.inactivityTimer);
            }
            existing.inactivityTimer = window.setTimeout(() => {
              const cur = transferBufRef.current.get(tr.itemId);
              if (!cur) return;
              transferBufRef.current.delete(tr.itemId);
              patchSlot(roomId, (prev) => ({
                ...prev,
                remoteTransfers: {
                  ...prev.remoteTransfers,
                  [tr.itemId]: {progress: 0, loading: false},
                },
              }));
              cur.resolve?.(null);
            }, 15_000);

            if (!existing.byteChunks[tr.chunkIndex]) {
              const bin = atob(tr.dataB64Chunk);
              const bytes = new Uint8Array(new ArrayBuffer(bin.length));
              for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
              existing.byteChunks[tr.chunkIndex] = bytes;
              existing.received += 1;
            }
            if (tr.thumbnailDataUrl && !existing.meta.thumbnailDataUrl) {
              existing.meta.thumbnailDataUrl = tr.thumbnailDataUrl;
            }
            if (tr.locked !== undefined) existing.meta.locked = tr.locked;
            if (tr.note && !existing.meta.note) existing.meta.note = tr.note;

            const pct = Math.min(100, Math.round((existing.received / tr.totalChunks) * 100));
            const done = existing.received >= tr.totalChunks;
            patchSlot(roomId, (prev) => ({
              ...prev,
              remoteTransfers: {
                ...prev.remoteTransfers,
                [tr.itemId]: {progress: pct, loading: !done},
              },
            }));

            if (done) {
              if (existing.inactivityTimer !== null) {
                window.clearTimeout(existing.inactivityTimer);
                existing.inactivityTimer = null;
              }
              const orderedParts = existing.byteChunks.filter(
                (p): p is Uint8Array<ArrayBuffer> => Boolean(p)
              );
              const blob = new Blob(orderedParts, {type: tr.mimeType});
              const isImg = tr.mimeType.startsWith('image/');
              const imgDataUrl = isImg
                ? await new Promise<string | undefined>((res) => {
                    const reader = new FileReader();
                    reader.onload = () =>
                      res(typeof reader.result === 'string' ? reader.result : undefined);
                    reader.onerror = () => res(undefined);
                    reader.readAsDataURL(blob);
                  })
                : undefined;

              const fullItem: VaultMediaItem = {
                id: `remote_${tr.itemId}`,
                originItemId: tr.itemId,
                cameraRoomId: roomId,
                cameraLabel: tr.cameraLabel || peer.label,
                kind: tr.kind,
                trigger: tr.trigger,
                timestamp: tr.timestamp,
                durationSec: tr.durationSec,
                sizeBytes: blob.size,
                mimeType: tr.mimeType,
                locked: Boolean(existing.meta.locked ?? tr.kind === 'theft_evidence'),
                thumbnailDataUrl: existing.meta.thumbnailDataUrl || imgDataUrl,
                dataUrl: imgDataUrl,
                blob: isImg ? undefined : blob,
                note: existing.meta.note || 'Synced wirelessly from Camera Vault',
                source: 'monitor',
              };
              await saveVaultItem(fullItem);
              onVaultSavedRef.current?.();
              existing.resolve?.(fullItem);
              transferBufRef.current.delete(tr.itemId);
            }
          } else if (msg.type === 'TALK_MUTEX_GRANTED') {
            patchSlot(roomId, (prev) => ({
              ...prev,
              talkDeniedReason: null,
            }));
          } else if (msg.type === 'TALK_MUTEX_DENIED') {
            conn.talkPendingAbort = true;
            cleanupTalkResources(conn);
            patchSlot(roomId, (prev) => ({
              ...prev,
              isTalking: false,
              talkLocked: false,
              localTalkLevel: 0,
              talkDeniedReason: msg.message || 'Another Monitor is talking',
            }));
            window.setTimeout(() => {
              patchSlot(roomId, (prev) => ({...prev, talkDeniedReason: null}));
            }, 3000);
          }
        } catch {}
      };
    },
    [cleanupTalkResources, patchSlot, pullItemViaConn, pushAlert, sendCommand]
  );

  const connectCameraSlot = useCallback(
    async (peer: PairedCameraPeer) => {
      teardownConnection(peer.roomId);

      const initial = slotsRef.current[peer.roomId] || makeInitialSlot(peer);
      const conn: InternalSlotConn = {
        disposed: false,
        ws: null,
        pc: null,
        dc: null,
        crypto: null,
        cameraClientId: null,
        remoteDescSet: false,
        pendingIce: [],
        monitorRec: null,
        monitorRecChunks: [],
        monitorRecStartedAt: 0,
        talkStream: null,
        talkSender: null,
        talkPendingAbort: false,
        talkKeepaliveTimer: null,
        talkMeterCtx: null,
        talkMeterTimer: null,
        reconnectTimer: null,
        wsReconnectTimer: null,
        heartbeatTimer: null,
        offerWatchdogTimer: null,
        iceRecoveryTimer: null,
        lastPongAt: Date.now(),
        lastBytesReceived: 0,
        lastBytesAt: 0,
        slotState: {
          ...initial,
          status: 'connecting',
          linkPhase: 'relay_connecting',
          errorMessage: null,
        },
      };
      connsRef.current.set(peer.roomId, conn);
      patchSlot(peer.roomId, (prev) => ({
        ...prev,
        status: 'connecting',
        linkPhase: 'relay_connecting',
        errorMessage: null,
      }));

      const ctx = await createRoomCryptoContext(peer.roomId, peer.accessKey);
      if (conn.disposed) return;
      conn.crypto = ctx;

      let retryAttempt = 0;

      const scheduleFullRetry = (reason?: string) => {
        if (conn.disposed || !connsRef.current.has(peer.roomId)) return;
        const currentSlot = slotsRef.current[peer.roomId];
        if (!currentSlot?.autoReconnect) return;
        if (conn.reconnectTimer !== null) return;
        const delay = Math.min(20000, Math.round(1800 * Math.pow(1.45, Math.min(retryAttempt, 5))));
        retryAttempt += 1;
        patchSlot(peer.roomId, (prev) => ({
          ...prev,
          status: 'reconnecting',
          linkPhase: 'recovering',
          errorMessage: reason || prev.errorMessage || 'Reconnecting automatically...',
        }));
        conn.reconnectTimer = window.setTimeout(() => {
          conn.reconnectTimer = null;
          if (conn.disposed) return;
          const latestPeer = getPairedCameras().find((p) => p.roomId === peer.roomId);
          if (latestPeer) void connectCameraSlot(latestPeer);
        }, delay);
      };

      const startPeerOffer = async (targetCameraId: string, useIceRestart = false) => {
        if (conn.disposed) return;
        conn.cameraClientId = targetCameraId;

        if (!useIceRestart || !conn.pc || conn.pc.signalingState === 'closed') {
          if (conn.pc) {
            try {
              conn.pc.close();
            } catch {}
          }
          conn.remoteDescSet = false;
          conn.pendingIce = [];

          const rtcCfg = await getAsyncProductionRtcConfig();
          if (conn.disposed) return;
          const pc = new RTCPeerConnection(rtcCfg);
          conn.pc = pc;

          pc.addTransceiver('video', {direction: 'recvonly'});
          pc.addTransceiver('audio', {direction: 'sendrecv'});

          const remoteMedia = new MediaStream();
          pc.ontrack = (ev) => {
            if (conn.disposed) return;
            ev.streams[0]?.getTracks().forEach((t) => {
              if (!remoteMedia.getTracks().some((e) => e.id === t.id)) {
                remoteMedia.addTrack(t);
              }
            });
            if (ev.track && !remoteMedia.getTracks().some((e) => e.id === ev.track.id)) {
              remoteMedia.addTrack(ev.track);
            }
            patchSlot(peer.roomId, (prev) => ({
              ...prev,
              remoteStream: new MediaStream(remoteMedia.getTracks()),
              status: 'connected',
              linkPhase: 'connected',
              errorMessage: null,
            }));
          };

          const dc = pc.createDataChannel('chronocam-ctrl', {ordered: true});
          conn.dc = dc;
          attachDataChannelHandlers(peer.roomId, peer, conn, ctx, dc);

          pc.onicecandidate = async (candEv) => {
            if (
              !conn.disposed &&
              candEv.candidate &&
              conn.ws?.readyState === WebSocket.OPEN &&
              conn.cameraClientId
            ) {
              const env = await ctx.encrypt({kind: 'ice', candidate: candEv.candidate});
              conn.ws.send(
                JSON.stringify({
                  type: 'encrypted-signal',
                  targetClientId: conn.cameraClientId,
                  envelope: env,
                })
              );
            }
          };

          pc.oniceconnectionstatechange = () => {
            if (conn.disposed) return;
            if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
              if (conn.iceRecoveryTimer !== null) {
                clearTimeout(conn.iceRecoveryTimer);
                conn.iceRecoveryTimer = null;
              }
              retryAttempt = 0;
              patchSlot(peer.roomId, (prev) => ({
                ...prev,
                status: 'connected',
                linkPhase: 'connected',
                errorMessage: null,
              }));
            } else if (pc.iceConnectionState === 'disconnected') {
              patchSlot(peer.roomId, (prev) => ({
                ...prev,
                linkPhase: 'recovering',
                errorMessage: 'Network hiccup — attempting fast ICE recovery...',
              }));
              if (conn.iceRecoveryTimer === null) {
                conn.iceRecoveryTimer = window.setTimeout(() => {
                  conn.iceRecoveryTimer = null;
                  if (conn.disposed) return;
                  if (pc.iceConnectionState === 'disconnected' && conn.cameraClientId && conn.ws?.readyState === WebSocket.OPEN) {
                    void startPeerOffer(conn.cameraClientId, true);
                  } else if (pc.iceConnectionState !== 'connected' && pc.iceConnectionState !== 'completed') {
                    scheduleFullRetry('Signal interrupted — reconnecting automatically...');
                  }
                }, 3200);
              }
            } else if (pc.iceConnectionState === 'failed') {
              scheduleFullRetry('ICE negotiation failed — switching path & retrying...');
            }
          };

          pc.onconnectionstatechange = () => {
            if (conn.disposed) return;
            if (pc.connectionState === 'connected') {
              retryAttempt = 0;
              patchSlot(peer.roomId, (prev) => ({
                ...prev,
                status: 'connected',
                linkPhase: 'connected',
                errorMessage: null,
              }));
            } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
              scheduleFullRetry('Peer connection closed — reconnecting...');
            }
          };
        }

        const activePc = conn.pc;
        if (!activePc) return;

        patchSlot(peer.roomId, (prev) => ({
          ...prev,
          status: prev.status === 'connected' ? 'connected' : 'connecting',
          linkPhase: 'negotiating',
          errorMessage: useIceRestart ? 'Refreshing P2P path...' : null,
        }));

        if (conn.offerWatchdogTimer !== null) {
          clearTimeout(conn.offerWatchdogTimer);
        }
        conn.offerWatchdogTimer = window.setTimeout(() => {
          conn.offerWatchdogTimer = null;
          if (conn.disposed) return;
          if (slotsRef.current[peer.roomId]?.status !== 'connected') {
            scheduleFullRetry('Handshake timed out — retrying connection...');
          }
        }, 12_000);

        try {
          const offer = await activePc.createOffer(useIceRestart ? {iceRestart: true} : undefined);
          await activePc.setLocalDescription(offer);
          const env = await ctx.encrypt({
            kind: 'offer',
            sdp: offer,
            monitorId: deviceInfo.deviceId,
            monitorName: deviceInfo.deviceName,
          });
          if (conn.ws?.readyState === WebSocket.OPEN) {
            conn.ws.send(
              JSON.stringify({
                type: 'encrypted-signal',
                targetClientId: targetCameraId,
                envelope: env,
              })
            );
          }
        } catch {
          scheduleFullRetry('Failed creating connection offer — retrying...');
        }
      };

      const openRelayWebSocket = () => {
        if (conn.disposed) return;
        const ws = new WebSocket(resolveRelayWsUrl());
        conn.ws = ws;
        conn.lastPongAt = Date.now();

        ws.onopen = () => {
          if (conn.disposed || conn.ws !== ws) return;
          conn.lastPongAt = Date.now();
          patchSlot(peer.roomId, (prev) => ({
            ...prev,
            linkPhase: prev.status === 'connected' ? 'connected' : 'waiting_peer',
            errorMessage:
              prev.status === 'connected' ? null : 'Relay linked — waiting for Camera unit...',
          }));
          ws.send(JSON.stringify({type: 'join', roomId: peer.roomId, role: 'controller'}));
        };

        ws.onmessage = async (ev) => {
          if (conn.disposed) return;
          conn.lastPongAt = Date.now();
          let raw: Record<string, unknown>;
          try {
            raw = JSON.parse(ev.data);
          } catch {
            return;
          }
          if (raw.type === 'pong') return;

          const fromId = typeof raw.fromClientId === 'string' ? raw.fromClientId : '';

          if (raw.type === 'peer-joined' && raw.role === 'camera' && typeof raw.clientId === 'string') {
            await startPeerOffer(raw.clientId, false);
          } else if (raw.type === 'peer-left' && raw.role === 'camera') {
            patchSlot(peer.roomId, (prev) => ({
              ...prev,
              status: 'reconnecting',
              linkPhase: 'waiting_peer',
              remoteStream: null,
              errorMessage: 'Camera offline or asleep — waiting for reconnection...',
            }));
          } else if (raw.type === 'encrypted-signal' && isEncryptedEnvelope(raw.envelope) && fromId) {
            const inner = await ctx.decrypt<Record<string, unknown>>(
              raw.envelope as EncryptedEnvelope
            );
            if (!inner || !conn.pc) return;
            if (inner.kind === 'answer' && inner.sdp) {
              try {
                await conn.pc.setRemoteDescription(
                  new RTCSessionDescription(inner.sdp as RTCSessionDescriptionInit)
                );
                conn.remoteDescSet = true;
                for (const queued of conn.pendingIce) {
                  await conn.pc.addIceCandidate(new RTCIceCandidate(queued)).catch(() => {});
                }
                conn.pendingIce = [];
                if (inner.policy) {
                  patchSlot(peer.roomId, (prev) => ({
                    ...prev,
                    policy: inner.policy as CameraPolicy,
                    label: (inner.policy as CameraPolicy).cameraName || prev.label,
                  }));
                }
              } catch {}
            } else if (inner.kind === 'ice' && inner.candidate) {
              const cand = inner.candidate as RTCIceCandidateInit;
              if (conn.remoteDescSet) {
                await conn.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
              } else {
                conn.pendingIce.push(cand);
              }
            }
          }
        };

        ws.onerror = () => {
          if (conn.disposed) return;
          patchSlot(peer.roomId, (prev) => ({
            ...prev,
            status: prev.status === 'connected' ? 'connected' : 'reconnecting',
            linkPhase: prev.status === 'connected' ? 'connected' : 'recovering',
            errorMessage:
              prev.status === 'connected' ? prev.errorMessage : 'Relay unreachable — retrying...',
          }));
        };

        ws.onclose = () => {
          if (conn.disposed || conn.ws !== ws) return;
          const slot = slotsRef.current[peer.roomId];
          // Even if P2P stream is active, quietly keep signaling WS alive in background!
          if (slot?.status === 'connected') {
            conn.wsReconnectTimer = window.setTimeout(() => {
              conn.wsReconnectTimer = null;
              if (!conn.disposed) openRelayWebSocket();
            }, 3000);
          } else {
            scheduleFullRetry('Relay disconnected — reconnecting automatically...');
          }
        };
      };

      openRelayWebSocket();

      // Application-level 15s heartbeat detects dead mobile/proxy sockets promptly
      conn.heartbeatTimer = window.setInterval(() => {
        if (conn.disposed) return;
        const now = Date.now();
        if (conn.ws?.readyState === WebSocket.OPEN) {
          if (now - conn.lastPongAt > 38_000) {
            try {
              conn.ws.close();
            } catch {}
          } else {
            try {
              conn.ws.send(JSON.stringify({type: 'ping'}));
            } catch {}
          }
        }
      }, 15_000);
    },
    [attachDataChannelHandlers, deviceInfo.deviceId, deviceInfo.deviceName, patchSlot, teardownConnection]
  );

  // Auto-connect trusted cameras when enabled, and cleanly tear down when Monitor Console closes
  useEffect(() => {
    if (!enabled) {
      for (const id of Array.from(connsRef.current.keys())) {
        teardownConnection(id);
        connsRef.current.delete(id);
        patchSlot(id, (prev) => ({
          ...prev,
          status: 'idle',
          linkPhase: 'idle',
          remoteStream: null,
          isTalking: false,
          isMonitorRecording: false,
          errorMessage: null,
        }));
      }
      return;
    }
    const saved = getPairedCameras();
    for (const p of saved) {
      if (p.autoReconnect && !connsRef.current.has(p.roomId)) {
        void connectCameraSlot(p);
      }
    }
  }, [connectCameraSlot, enabled, patchSlot, teardownConnection]);

  // Real WebRTC Telemetry (RTT Latency + Bitrate) & Monitor Rec Duration Ticker (1.5s, paused when hidden)
  useEffect(() => {
    if (!enabled) return;
    const iv = window.setInterval(async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      for (const [roomId, conn] of connsRef.current.entries()) {
        if (conn.disposed) continue;
        if (conn.monitorRec && conn.monitorRec.state === 'recording') {
          const sec = Math.max(0, Math.round((Date.now() - conn.monitorRecStartedAt) / 1000));
          patchSlot(roomId, (prev) => ({...prev, monitorRecDurationSec: sec}));
        }

        if (!conn.pc || conn.pc.connectionState !== 'connected') continue;
        try {
          const stats = await conn.pc.getStats();
          let rttMs: number | null = null;
          let bitrateKbps: number | null = null;
          let activeLocalId: string | null = null;
          let candidateType: string | null = null;
          stats.forEach((report) => {
            if (report.type === 'candidate-pair' && report.state === 'succeeded') {
              if (typeof report.currentRoundTripTime === 'number') {
                rttMs = Math.round(report.currentRoundTripTime * 1000);
              }
              if (typeof report.localCandidateId === 'string') {
                activeLocalId = report.localCandidateId;
              }
            }
            if (report.type === 'inbound-rtp' && report.kind === 'video') {
              const now = Date.now();
              const bytes = Number(report.bytesReceived || 0);
              if (conn.lastBytesAt > 0 && now > conn.lastBytesAt && bytes >= conn.lastBytesReceived) {
                const dt = (now - conn.lastBytesAt) / 1000;
                bitrateKbps = Math.round(((bytes - conn.lastBytesReceived) * 8) / dt / 1000);
              }
              conn.lastBytesReceived = bytes;
              conn.lastBytesAt = now;
            }
          });
          if (activeLocalId) {
            const candReport = stats.get(activeLocalId) as {candidateType?: string} | undefined;
            if (candReport?.candidateType) candidateType = candReport.candidateType;
          }
          const resolvedPath: MonitorCameraSlot['networkPath'] =
            candidateType === 'relay'
              ? 'turn'
              : candidateType === 'srflx' || candidateType === 'prflx'
                ? 'p2p'
                : candidateType === 'host'
                  ? 'lan'
                  : 'unknown';

          if (rttMs !== null || bitrateKbps !== null || resolvedPath !== 'unknown') {
            patchSlot(roomId, (prev) => ({
              ...prev,
              measuredRttMs: rttMs ?? prev.measuredRttMs,
              measuredBitrateKbps: bitrateKbps ?? prev.measuredBitrateKbps,
              networkPath: resolvedPath !== 'unknown' ? resolvedPath : prev.networkPath,
            }));
          }
        } catch {}
      }
    }, 1500);
    return () => window.clearInterval(iv);
  }, [enabled, patchSlot]);

  // Pair directly via Relay Credentials or QR payload
  const pairAndConnectCamera = useCallback(
    async (params: {
      roomId: string;
      accessKey: string;
      label?: string;
      offlinePin?: string;
      transport: ConnectionTransport;
      autoReconnect?: boolean;
    }): Promise<void> => {
      const cleanRoom = params.roomId.trim();
      const peer: PairedCameraPeer = {
        roomId: cleanRoom,
        accessKey: params.accessKey.trim(),
        offlinePin: params.offlinePin,
        label: params.label?.trim() || `Camera #${cleanRoom}`,
        fingerprint: cleanRoom,
        transport: params.transport,
        pairedAt: Date.now(),
        lastConnectedAt: null,
        autoReconnect: params.autoReconnect ?? true,
      };
      const updated = upsertPairedCamera(peer);
      setPairedList(updated);
      setSlotsMap((prev) => ({
        ...prev,
        [cleanRoom]: prev[cleanRoom] || makeInitialSlot(peer),
      }));
      setFocusedRoomId(cleanRoom);
      await connectCameraSlot(peer);
    },
    [connectCameraSlot]
  );

  // Pair cleanly using the Camera's 6-Digit Offline PIN with periodic hello retries
  const pairViaOfflinePin = useCallback(
    async (sixDigitPin: string, customLabel?: string): Promise<{ok: boolean; error?: string}> => {
      const cleanPin = sixDigitPin.replace(/\D/g, '').slice(0, 6);
      if (cleanPin.length !== 6) {
        return {ok: false, error: 'Enter the full 6-digit Offline PIN shown on Camera.'};
      }

      return new Promise((resolve) => {
        const ws = new WebSocket(resolveRelayWsUrl());
        let settled = false;
        let retryInterval: number | null = null;

        const done = (res: {ok: boolean; error?: string}) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          if (retryInterval !== null) clearInterval(retryInterval);
          try {
            ws.close();
          } catch {}
          resolve(res);
        };

        const timeout = window.setTimeout(() => {
          done({
            ok: false,
            error:
              'No Camera responded to that 6-digit PIN. Verify Camera Unit is turned On and connected to the same Relay/Wi-Fi.',
          });
        }, 9000);

        ws.onopen = () => {
          ws.send(JSON.stringify({type: 'join', roomId: `pin_${cleanPin}`, role: 'controller'}));
          const sendHello = () => {
            if (!settled && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({type: 'offline-pin-hello', pin: cleanPin}));
            }
          };
          window.setTimeout(sendHello, 150);
          retryInterval = window.setInterval(sendHello, 1200);
        };

        ws.onmessage = async (ev) => {
          try {
            const msg = JSON.parse(ev.data) as Record<string, unknown>;
            if (
              msg.type === 'offline-pin-credentials' &&
              typeof msg.roomId === 'string' &&
              typeof msg.accessKey === 'string'
            ) {
              await pairAndConnectCamera({
                roomId: msg.roomId,
                accessKey: msg.accessKey,
                offlinePin: cleanPin,
                label:
                  customLabel?.trim() ||
                  (typeof msg.cameraName === 'string' ? msg.cameraName : `Camera PIN ${cleanPin}`),
                transport: 'relay',
                autoReconnect: true,
              });
              done({ok: true});
            }
          } catch {}
        };

        ws.onerror = () => {
          done({ok: false, error: 'Unable to reach discovery Relay. Check Relay URL or try Direct QR mode.'});
        };
      });
    },
    [pairAndConnectCamera]
  );

  // Remove paired camera completely
  const removeCamera = useCallback(
    (roomId: string) => {
      teardownConnection(roomId);
      connsRef.current.delete(roomId);
      const nextList = removePairedCamera(roomId);
      setPairedList(nextList);
      setSlotsMap((prev) => {
        const copy = {...prev};
        delete copy[roomId];
        return copy;
      });
      setFocusedRoomId((cur) => (cur === roomId ? nextList[0]?.roomId ?? null : cur));
    },
    [teardownConnection]
  );

  // Monitor-side Local Recording of remote feed (saved to Monitor IndexedDB Vault!)
  const toggleMonitorRecording = useCallback(
    async (roomId: string) => {
      const conn = connsRef.current.get(roomId);
      const slot = slotsRef.current[roomId];
      if (!conn || !slot) return;

      if (conn.monitorRec && conn.monitorRec.state !== 'inactive') {
        const rec = conn.monitorRec;
        conn.monitorRec = null;
        const durationSec = Math.max(1, Math.round((Date.now() - conn.monitorRecStartedAt) / 1000));
        await new Promise<void>((res) => {
          rec.onstop = () => res();
          try {
            rec.stop();
          } catch {
            res();
          }
        });
        if (conn.monitorRecChunks.length > 0) {
          const mime = pickSupportedVideoMimeType();
          const blob = new Blob(conn.monitorRecChunks, {type: mime});
          const thumb = (await captureThumbnailFromStream(slot.remoteStream)) || undefined;
          await saveVaultItem({
            id: `monrec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            cameraRoomId: roomId,
            cameraLabel: slot.label,
            kind: 'clip',
            trigger: 'manual',
            timestamp: Date.now(),
            durationSec,
            sizeBytes: blob.size,
            mimeType: mime,
            locked: false,
            thumbnailDataUrl: thumb,
            blob,
            note: 'Recorded locally on Monitor Device',
            source: 'monitor',
          });
          onVaultSavedRef.current?.();
        }
        conn.monitorRecChunks = [];
        patchSlot(roomId, (prev) => ({
          ...prev,
          isMonitorRecording: false,
          monitorRecDurationSec: 0,
        }));
        return;
      }

      if (!slot.remoteStream) return;
      try {
        const mime = pickSupportedVideoMimeType();
        const {recorder: rec} = createCompatMediaRecorder(slot.remoteStream, mime);
        conn.monitorRecChunks = [];
        conn.monitorRecStartedAt = Date.now();
        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) conn.monitorRecChunks.push(ev.data);
        };
        rec.start(1000);
        conn.monitorRec = rec;
        patchSlot(roomId, (prev) => ({
          ...prev,
          isMonitorRecording: true,
          monitorRecDurationSec: 0,
        }));
      } catch {}
    },
    [patchSlot]
  );

  // Monitor-side instant Snapshot (works even during both Camera & Monitor recordings)
  const captureMonitorSnapshot = useCallback(
    async (roomId: string) => {
      const slot = slotsRef.current[roomId];
      if (!slot) return;
      playShutterSound();
      const snapUrl = await captureThumbnailFromStream(slot.remoteStream);
      if (snapUrl) {
        await saveVaultItem({
          id: `monsnap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          cameraRoomId: roomId,
          cameraLabel: slot.label,
          kind: 'snapshot',
          trigger: 'manual',
          timestamp: Date.now(),
          sizeBytes: Math.round(snapUrl.length * 0.75),
          mimeType: 'image/jpeg',
          locked: false,
          thumbnailDataUrl: snapUrl,
          dataUrl: snapUrl,
          note:
            slot.isMonitorRecording || slot.health?.isRecording
              ? 'Mid-recording snapshot'
              : 'Live Monitor snapshot',
          source: 'monitor',
        });
        patchSlot(roomId, (prev) => ({...prev, lastSnapshotDataUrl: snapUrl}));
        onVaultSavedRef.current?.();
      }
      await sendCommand(roomId, 'CAPTURE_SNAPSHOT');
    },
    [patchSlot, sendCommand]
  );

  // Hold-to-Talk & Hands-Free Intercom with Hardware Mutex Lock, Keepalive, & Mic VU Meter
  const startHoldToTalk = useCallback(
    async (roomId: string, lockedMode = false) => {
      const conn = connsRef.current.get(roomId);
      if (!conn || !conn.pc || conn.disposed) return;
      if (conn.slotState.isTalking) {
        if (lockedMode && !conn.slotState.talkLocked) {
          patchSlot(roomId, (prev) => ({...prev, talkLocked: true}));
        }
        return;
      }

      conn.talkPendingAbort = false;
      const ok = await sendCommand(roomId, 'HOLD_TALK_START');
      if (!ok || conn.talkPendingAbort || conn.disposed) return;

      try {
        const mic = await navigator.mediaDevices.getUserMedia({
          audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true},
        });
        const track = mic.getAudioTracks()[0];
        if (!track || conn.talkPendingAbort || conn.disposed) {
          mic.getTracks().forEach((t) => t.stop());
          if (!conn.disposed) await sendCommand(roomId, 'HOLD_TALK_END');
          return;
        }

        cleanupTalkResources(conn);
        conn.talkStream = mic;

        const sender = conn.pc
          .getSenders()
          .find((s) => s.track?.kind === 'audio' || (!s.track && s.dtmf !== undefined));
        if (sender) {
          await sender.replaceTrack(track);
          conn.talkSender = sender;
        } else {
          conn.talkSender = conn.pc.addTrack(track, mic);
        }

        // Mic VU Meter sampling
        try {
          const Ctx =
            window.AudioContext ||
            (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
          if (Ctx) {
            const actx = new Ctx();
            const src = actx.createMediaStreamSource(mic);
            const analyser = actx.createAnalyser();
            analyser.fftSize = 128;
            src.connect(analyser);
            const buf = new Uint8Array(analyser.frequencyBinCount);
            conn.talkMeterCtx = actx;
            conn.talkMeterTimer = window.setInterval(() => {
              if (conn.disposed || conn.talkPendingAbort) return;
              analyser.getByteFrequencyData(buf);
              let sum = 0;
              for (let i = 0; i < buf.length; i++) sum += buf[i];
              const pct = Math.min(100, Math.round(((sum / buf.length) / 95) * 100));
              patchSlot(roomId, (prev) =>
                prev.isTalking ? {...prev, localTalkLevel: pct} : prev
              );
            }, 110);
          }
        } catch {}

        conn.talkKeepaliveTimer = window.setInterval(() => {
          if (!conn.disposed && !conn.talkPendingAbort) {
            void sendCommand(roomId, 'HOLD_TALK_PING');
          }
        }, 5000);

        playPttCue(true);
        patchSlot(roomId, (prev) => ({
          ...prev,
          isTalking: true,
          talkLocked: lockedMode,
          localTalkLevel: 12,
          talkDeniedReason: null,
        }));
      } catch {
        cleanupTalkResources(conn);
        await sendCommand(roomId, 'HOLD_TALK_END');
        patchSlot(roomId, (prev) => ({
          ...prev,
          isTalking: false,
          talkLocked: false,
          localTalkLevel: 0,
          talkDeniedReason: 'Microphone access denied — allow mic for Intercom.',
        }));
        window.setTimeout(() => {
          patchSlot(roomId, (prev) => ({...prev, talkDeniedReason: null}));
        }, 3500);
      }
    },
    [cleanupTalkResources, patchSlot, sendCommand]
  );

  const stopHoldToTalk = useCallback(
    async (roomId: string) => {
      const conn = connsRef.current.get(roomId);
      const wasTalking = Boolean(conn?.slotState.isTalking);
      if (conn) {
        conn.talkPendingAbort = true;
        cleanupTalkResources(conn);
      }
      if (wasTalking) playPttCue(false);
      patchSlot(roomId, (prev) => ({
        ...prev,
        isTalking: false,
        talkLocked: false,
        localTalkLevel: 0,
      }));
      await sendCommand(roomId, 'HOLD_TALK_END');
    },
    [cleanupTalkResources, patchSlot, sendCommand]
  );

  const toggleLockToTalk = useCallback(
    async (roomId: string) => {
      const slot = slotsRef.current[roomId];
      if (!slot) return;
      if (slot.isTalking && slot.talkLocked) {
        await stopHoldToTalk(roomId);
      } else {
        await startHoldToTalk(roomId, true);
      }
    },
    [startHoldToTalk, stopHoldToTalk]
  );

  const sendSpeakPreset = useCallback(
    (roomId: string, spokenText: string) =>
      sendCommand(roomId, 'SPEAK_PRESET', {spokenText}),
    [sendCommand]
  );

  const toggleSlotSpeakerMute = useCallback(
    (roomId: string) => {
      patchSlot(roomId, (prev) => ({...prev, isMuted: !prev.isMuted}));
    },
    [patchSlot]
  );

  const slots = pairedList
    .map((p) => slotsMap[p.roomId])
    .filter((s): s is MonitorCameraSlot => Boolean(s));

  const focusNextCamera = useCallback(() => {
    if (slots.length <= 1) return;
    const idx = slots.findIndex((s) => s.roomId === focusedRoomId);
    const next = slots[(idx + 1) % slots.length];
    if (next) setFocusedRoomId(next.roomId);
  }, [focusedRoomId, slots]);

  const focusPrevCamera = useCallback(() => {
    if (slots.length <= 1) return;
    const idx = slots.findIndex((s) => s.roomId === focusedRoomId);
    const prev = slots[(idx - 1 + slots.length) % slots.length];
    if (prev) setFocusedRoomId(prev.roomId);
  }, [focusedRoomId, slots]);

  const setFleetArmStatus = useCallback(
    async (status: 'armed' | 'scheduled' | 'disarmed') => {
      await Promise.all(
        slots
          .filter((s) => s.status === 'connected')
          .map((s) => sendCommand(s.roomId, 'UPDATE_POLICY', {policyPatch: {armStatus: status}}))
      );
    },
    [sendCommand, slots]
  );

  const silenceFleetSirens = useCallback(async () => {
    await Promise.all(
      slots
        .filter((s) => s.status === 'connected')
        .map((s) => sendCommand(s.roomId, 'SET_SIREN', {enabled: false}))
    );
  }, [sendCommand, slots]);

  const reconnectAll = useCallback(() => {
    for (const peer of getPairedCameras()) {
      void connectCameraSlot(peer);
    }
  }, [connectCameraSlot]);

  // Instant retry when device regains internet / Wi-Fi
  useEffect(() => {
    if (!enabled) return;
    const onOnline = () => {
      for (const peer of getPairedCameras()) {
        if (!peer.autoReconnect) continue;
        const slot = slotsRef.current[peer.roomId];
        if (slot && slot.status !== 'connected') {
          void connectCameraSlot(peer);
        }
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [connectCameraSlot, enabled]);

  // Zero-Server Direct QR P2P Offer / Answer Exchange (Hotspot/LAN without Relay)
  const pendingDirectRef = useRef<{
    pc: RTCPeerConnection;
    dc: RTCDataChannel;
    remoteMedia: MediaStream;
    label: string;
  } | null>(null);

  const createDirectQrOffer = useCallback(
    async (customLabel?: string): Promise<string> => {
      if (pendingDirectRef.current) {
        try {
          pendingDirectRef.current.pc.close();
        } catch {}
      }
      const pc = new RTCPeerConnection(getProductionRtcConfig());
      pc.addTransceiver('video', {direction: 'recvonly'});
      pc.addTransceiver('audio', {direction: 'sendrecv'});
      const remoteMedia = new MediaStream();
      const dc = pc.createDataChannel('chronocam-ctrl', {ordered: true});

      pendingDirectRef.current = {
        pc,
        dc,
        remoteMedia,
        label: customLabel?.trim() || 'Direct Hotspot Camera',
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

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

      return encodeDirectOfferToken({
        monId: deviceInfo.deviceId,
        monName: deviceInfo.deviceName,
        sdp: pc.localDescription || offer,
      });
    },
    [deviceInfo.deviceId, deviceInfo.deviceName]
  );

  const acceptDirectQrAnswer = useCallback(
    async (answerStr: string): Promise<{ok: boolean; error?: string}> => {
      const pending = pendingDirectRef.current;
      if (!pending) {
        return {ok: false, error: 'Generate a Direct Offer QR first.'};
      }
      try {
        const decoded = await decodePairingToken(answerStr);
        if (!decoded || decoded.kind !== 'direct_answer' || !decoded.sdp) {
          return {ok: false, error: 'Invalid Direct Offline Answer QR code.'};
        }

        const roomId = decoded.roomId;
        const accessKey = decoded.accessKey;
        const camLabel = decoded.name || pending.label;
        const ctx = await createRoomCryptoContext(roomId, accessKey);

        const peer: PairedCameraPeer = {
          roomId,
          accessKey,
          label: camLabel,
          fingerprint: roomId,
          transport: 'offline_direct',
          pairedAt: Date.now(),
          lastConnectedAt: Date.now(),
          autoReconnect: true,
        };
        setPairedList(upsertPairedCamera(peer));

        const slotInit: MonitorCameraSlot = {
          ...makeInitialSlot(peer),
          status: 'connecting',
          linkPhase: 'negotiating',
        };
        const conn: InternalSlotConn = {
          disposed: false,
          ws: null,
          pc: pending.pc,
          dc: pending.dc,
          crypto: ctx,
          cameraClientId: 'direct',
          remoteDescSet: true,
          pendingIce: [],
          monitorRec: null,
          monitorRecChunks: [],
          monitorRecStartedAt: 0,
          talkStream: null,
          talkSender: null,
          talkPendingAbort: false,
          talkKeepaliveTimer: null,
          talkMeterCtx: null,
          talkMeterTimer: null,
          reconnectTimer: null,
          wsReconnectTimer: null,
          heartbeatTimer: null,
          offerWatchdogTimer: null,
          iceRecoveryTimer: null,
          lastPongAt: Date.now(),
          lastBytesReceived: 0,
          lastBytesAt: 0,
          slotState: slotInit,
        };
        connsRef.current.set(roomId, conn);
        setSlotsMap((prev) => ({...prev, [roomId]: slotInit}));
        setFocusedRoomId(roomId);

        pending.pc.ontrack = (ev) => {
          if (conn.disposed) return;
          ev.streams[0]?.getTracks().forEach((t) => {
            if (!pending.remoteMedia.getTracks().some((e) => e.id === t.id)) {
              pending.remoteMedia.addTrack(t);
            }
          });
          if (ev.track && !pending.remoteMedia.getTracks().some((e) => e.id === ev.track.id)) {
            pending.remoteMedia.addTrack(ev.track);
          }
          patchSlot(roomId, (prev) => ({
            ...prev,
            remoteStream: new MediaStream(pending.remoteMedia.getTracks()),
            status: 'connected',
            linkPhase: 'connected',
            errorMessage: null,
          }));
        };

        pending.pc.onconnectionstatechange = () => {
          if (conn.disposed) return;
          if (pending.pc.connectionState === 'failed' || pending.pc.connectionState === 'closed') {
            patchSlot(roomId, (prev) => ({
              ...prev,
              status: 'reconnecting',
              linkPhase: 'recovering',
              errorMessage: 'Direct hotspot session ended — retry via Relay or re-scan Direct QR.',
            }));
          }
        };

        // Full shared protocol handlers (includes Vault chunks, Snapshot, ACK, Contention!)
        attachDataChannelHandlers(roomId, peer, conn, ctx, pending.dc);

        await pending.pc.setRemoteDescription(new RTCSessionDescription(decoded.sdp));
        pendingDirectRef.current = null;
        return {ok: true};
      } catch (err) {
        return {ok: false, error: err instanceof Error ? err.message : 'Answer failed'};
      }
    },
    [attachDataChannelHandlers, patchSlot]
  );

  return {
    deviceInfo,
    slots,
    focusedRoomId,
    setFocusedRoomId,
    alerts,
    dismissAlert,
    dismissAllAlerts,
    pairAndConnectCamera,
    pairViaOfflinePin,
    createDirectQrOffer,
    acceptDirectQrAnswer,
    reconnectCamera: (roomId: string) => {
      const peer = getPairedCameras().find((p) => p.roomId === roomId);
      if (peer) void connectCameraSlot(peer);
    },
    reconnectAll,
    removeCamera,
    updateRemotePolicy: (roomId: string, patch: Partial<CameraPolicy>) =>
      sendCommand(roomId, 'UPDATE_POLICY', {policyPatch: patch}),
    toggleRemoteCameraRec: (roomId: string, enabled?: boolean) =>
      sendCommand(roomId, 'TOGGLE_CAMERA_REC', {enabled}),
    toggleRemoteTorch: (roomId: string, enabled?: boolean) =>
      sendCommand(roomId, 'TOGGLE_TORCH', {enabled}),
    setRemoteSiren: (roomId: string, enabled: boolean) =>
      sendCommand(roomId, 'SET_SIREN', {enabled}),
    restartRemoteStream: (roomId: string) => sendCommand(roomId, 'RESTART_STREAM'),
    triggerRemoteMotionTest: (roomId: string) => sendCommand(roomId, 'TEST_MOTION'),
    requestRemoteVaultList: (roomId: string) => sendCommand(roomId, 'VAULT_LIST_REQ'),
    toggleRemoteVaultItemLock: (roomId: string, itemId: string) =>
      sendCommand(roomId, 'VAULT_ITEM_LOCK', {itemId}),
    deleteRemoteVaultItem: (roomId: string, itemId: string) =>
      sendCommand(roomId, 'VAULT_ITEM_DELETE', {itemId}),
    pullRemoteVaultItem: (roomId: string, itemId: string) => pullItemViaConn(roomId, itemId),
    cancelRemoteVaultPull: async (roomId: string, itemId: string) => {
      const entry = transferBufRef.current.get(itemId);
      if (entry) {
        entry.cancelled = true;
        if (entry.inactivityTimer !== null) {
          window.clearTimeout(entry.inactivityTimer);
          entry.inactivityTimer = null;
        }
        entry.resolve?.(null);
        transferBufRef.current.delete(itemId);
      }
      patchSlot(roomId, (prev) => ({
        ...prev,
        remoteTransfers: {...prev.remoteTransfers, [itemId]: {progress: 0, loading: false}},
      }));
      await sendCommand(roomId, 'VAULT_ITEM_CANCEL_REQ', {itemId});
    },
    autoSyncProtected,
    setAutoSyncProtected,
    toggleMonitorRecording,
    captureMonitorSnapshot,
    startHoldToTalk,
    stopHoldToTalk,
    toggleLockToTalk,
    sendSpeakPreset,
    toggleSlotSpeakerMute,
    focusNextCamera,
    focusPrevCamera,
    setFleetArmStatus,
    silenceFleetSirens,
  };
}
