import {isAndroidApk} from './platform';
import {VaultMediaItem} from './types';
import {listVaultItems, saveVaultItem} from './vaultDb';

const RELAY_CFG_KEY = 'chronocam_v2_relay_config';
const DEFAULT_CLOUD_RELAY_HTTP =
  'https://ais-pre-2ijynkvb2yh2vqkkn5ryrf-393712852060.asia-east1.run.app';

export interface RelaySettings {
  customRelayUrl: string; // e.g. https://my-chronocam.onrender.com (blank = auto-detect on web, cloud default on APK)
  turnUrl: string; // e.g. turn:openrelay.metered.ca:80
  turnUsername: string;
  turnCredential: string;
}

const DEFAULT_RELAY_SETTINGS: RelaySettings = {
  customRelayUrl: '',
  turnUrl: '',
  turnUsername: '',
  turnCredential: '',
};

export function getRelaySettings(): RelaySettings {
  try {
    const raw = localStorage.getItem(RELAY_CFG_KEY);
    if (raw) return {...DEFAULT_RELAY_SETTINGS, ...JSON.parse(raw)};
  } catch {}
  return {...DEFAULT_RELAY_SETTINGS};
}

export function saveRelaySettings(next: Partial<RelaySettings>): RelaySettings {
  const merged = {...getRelaySettings(), ...next};
  try {
    localStorage.setItem(RELAY_CFG_KEY, JSON.stringify(merged));
  } catch {}
  return merged;
}

/**
 * Resolves the active HTTP base origin for health checks and WebSocket URLs.
 * - On hosted Website (web browser): auto-uses window.location.origin (zero setup required).
 * - Inside Capacitor Android APK (where window.location.host is "localhost"): uses customRelayUrl
 *   if configured, or falls back to the published Cloud Relay host.
 */
export function resolveRelayHttpBase(): string {
  const cfg = getRelaySettings();
  const custom = cfg.customRelayUrl.trim().replace(/\/+$/, '');
  if (custom) {
    if (custom.startsWith('http://') || custom.startsWith('https://')) {
      return custom;
    }
    if (custom.startsWith('ws://') || custom.startsWith('wss://')) {
      return custom.replace(/^ws/, 'http');
    }
    return `https://${custom}`;
  }

  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    const isApkLocalhost =
      isAndroidApk() || host === 'localhost' || host === '127.0.0.1';
    if (!isApkLocalhost && window.location.origin) {
      return window.location.origin;
    }
    // In local dev browser on localhost:3000, use same origin when port is 3000;
    // in Android APK localhost (no port), use default cloud relay.
    if (!isAndroidApk() && window.location.port === '3000') {
      return window.location.origin;
    }
  }

  return DEFAULT_CLOUD_RELAY_HTTP;
}

export function resolveRelayWsUrl(): string {
  const httpBase = resolveRelayHttpBase();
  const wsBase = httpBase.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
  return `${wsBase}/ws`;
}

export function isUsingSameOriginAutoRelay(): boolean {
  if (typeof window === 'undefined') return false;
  const httpBase = resolveRelayHttpBase();
  return httpBase === window.location.origin && !isAndroidApk();
}

export function getProductionRtcConfig(): RTCConfiguration {
  const cfg = getRelaySettings();
  const iceServers: RTCIceServer[] = [
    {urls: 'stun:stun.l.google.com:19302'},
    {urls: 'stun:stun1.l.google.com:19302'},
    {urls: 'stun:stun2.l.google.com:19302'},
  ];

  if (cfg.turnUrl.trim()) {
    iceServers.push({
      urls: cfg.turnUrl.trim(),
      username: cfg.turnUsername.trim() || undefined,
      credential: cfg.turnCredential.trim() || undefined,
    });
  }

  return {
    iceServers,
    iceCandidatePoolSize: 4,
  };
}

export async function testRelayServerHealth(overrideUrl?: string): Promise<{
  ok: boolean;
  httpOk: boolean;
  wsOk: boolean;
  turnConfigured: boolean;
  latencyMs: number | null;
  url: string;
  error?: string;
}> {
  const cleanOverride = overrideUrl?.trim().replace(/\/+$/, '');
  const base = cleanOverride
    ? cleanOverride.startsWith('http://') || cleanOverride.startsWith('https://')
      ? cleanOverride
      : `https://${cleanOverride}`
    : resolveRelayHttpBase();
  const endpoint = `${base}/api/health`;
  const start = performance.now();

  let httpOk = false;
  let turnConfigured = false;
  let httpError: string | undefined;
  let latencyMs: number | null = null;

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
    });
    latencyMs = Math.round(performance.now() - start);
    if (res.ok) {
      httpOk = true;
      try {
        const json = (await res.json()) as {turnConfigured?: boolean};
        turnConfigured = Boolean(json.turnConfigured);
      } catch {}
    } else {
      httpError = `HTTP ${res.status}`;
    }
  } catch (err) {
    httpError = err instanceof Error ? err.message : 'Server unreachable';
  }

  // Always verify real WebSocket /ws signaling handshake (not just HTTP!)
  const wsUrl = `${base.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:')}/ws`;
  const wsResult = await new Promise<{wsOk: boolean; wsError?: string}>((resolve) => {
    let settled = false;
    let ws: WebSocket | null = null;
    const finish = (wsOk: boolean, wsError?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws?.close();
      } catch {}
      resolve({wsOk, wsError});
    };
    const timer = window.setTimeout(() => {
      finish(false, 'WebSocket upgrade timed out');
    }, 5000);

    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        ws?.send(JSON.stringify({type: 'ping'}));
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as {type?: string};
          if (msg.type === 'pong') finish(true);
        } catch {}
      };
      ws.onerror = () => {
        finish(false, 'WebSocket connection blocked or unreachable');
      };
      ws.onclose = () => {
        finish(false, 'WebSocket closed before pong response');
      };
    } catch {
      finish(false, 'Invalid WebSocket URL');
    }
  });

  return {
    ok: httpOk && wsResult.wsOk,
    httpOk,
    wsOk: wsResult.wsOk,
    turnConfigured,
    latencyMs,
    url: base,
    error: !httpOk ? httpError : !wsResult.wsOk ? wsResult.wsError : undefined,
  };
}

let cachedRemoteIce: {fetchedAt: number; url: string; servers: RTCIceServer[]} | null = null;

export async function fetchRelayIceConfig(force = false): Promise<RTCIceServer[]> {
  const base = resolveRelayHttpBase();
  if (
    !force &&
    cachedRemoteIce &&
    cachedRemoteIce.url === base &&
    Date.now() - cachedRemoteIce.fetchedAt < 5 * 60_000
  ) {
    return cachedRemoteIce.servers;
  }
  try {
    const res = await fetch(`${base}/api/ice-config`, {
      method: 'GET',
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const json = (await res.json()) as {iceServers?: RTCIceServer[]};
      if (Array.isArray(json.iceServers) && json.iceServers.length > 0) {
        cachedRemoteIce = {fetchedAt: Date.now(), url: base, servers: json.iceServers};
        return json.iceServers;
      }
    }
  } catch {}
  return [];
}

export async function getAsyncProductionRtcConfig(): Promise<RTCConfiguration> {
  const remoteServers = await fetchRelayIceConfig().catch(() => []);
  const cfg = getRelaySettings();
  const base = getProductionRtcConfig();
  const merged: RTCIceServer[] = [...(base.iceServers || [])];

  for (const s of remoteServers) {
    const key = Array.isArray(s.urls) ? s.urls.join(',') : s.urls;
    const exists = merged.some(
      (m) => (Array.isArray(m.urls) ? m.urls.join(',') : m.urls) === key
    );
    if (!exists) merged.push(s);
  }

  // Ensure user's manual TURN is also present if set
  if (cfg.turnUrl.trim()) {
    const exists = merged.some((m) => m.urls === cfg.turnUrl.trim());
    if (!exists) {
      merged.push({
        urls: cfg.turnUrl.trim(),
        username: cfg.turnUsername.trim() || undefined,
        credential: cfg.turnCredential.trim() || undefined,
      });
    }
  }

  return {
    iceServers: merged,
    iceCandidatePoolSize: 6,
  };
}

interface SerializedVaultItem extends Omit<VaultMediaItem, 'blob'> {
  blobBase64?: string;
}

const BACKUP_LS_EXACT_KEYS = new Set([
  'chronocam_settings_v1',
  'chronocam_alarms_v1',
  'chronocam_world_cities_v1',
]);

function isAllowedBackupKey(k: string): boolean {
  return k.startsWith('chronocam_v2_') || BACKUP_LS_EXACT_KEYS.has(k);
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const chunkSize = 24576; // multiple of 3 so chunks concatenate cleanly without '=' padding
  let b64 = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let bin = '';
    for (let j = 0; j < slice.length; j++) {
      bin += String.fromCharCode(slice[j]);
    }
    b64 += btoa(bin);
  }
  return b64;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], {type: mimeType || 'application/octet-stream'});
}

export async function exportFullDeviceBackupJson(options?: {
  includeVaultMedia?: boolean;
}): Promise<{
  json: string;
  stats: {keysCount: number; vaultItemsCount: number; totalBytes: number};
}> {
  const includeVault = options?.includeVaultMedia !== false;
  const bundle: Record<string, string | null> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && isAllowedBackupKey(k)) {
      bundle[k] = localStorage.getItem(k);
    }
  }

  const serializedVault: SerializedVaultItem[] = [];
  let totalBytes = 0;
  if (includeVault) {
    const items = await listVaultItems();
    for (const item of items) {
      const {blob, ...rest} = item;
      const entry: SerializedVaultItem = {...rest};
      if (blob && blob.size > 0) {
        entry.blobBase64 = await blobToBase64(blob);
        totalBytes += blob.size;
      } else if (item.sizeBytes) {
        totalBytes += item.sizeBytes;
      }
      serializedVault.push(entry);
    }
  }

  const payload = {
    format: 'chronocam-full-backup-v3',
    exportedAt: new Date().toISOString(),
    data: bundle,
    vaultItems: serializedVault,
  };

  return {
    json: JSON.stringify(payload),
    stats: {
      keysCount: Object.keys(bundle).length,
      vaultItemsCount: serializedVault.length,
      totalBytes,
    },
  };
}

export async function importFullDeviceBackupJson(raw: string): Promise<{
  ok: boolean;
  restoredKeys: number;
  restoredVaultItems: number;
  error?: string;
}> {
  try {
    const parsed = JSON.parse(raw) as {
      format?: string;
      data?: Record<string, string | null>;
      vaultItems?: SerializedVaultItem[];
    };

    const isV3 = parsed.format === 'chronocam-full-backup-v3';
    const isV2 = parsed.format === 'chronocam-keyring-v2';

    if ((!isV3 && !isV2) || !parsed.data) {
      return {
        ok: false,
        restoredKeys: 0,
        restoredVaultItems: 0,
        error: 'Unrecognized backup file format.',
      };
    }

    let restoredKeys = 0;
    for (const [k, v] of Object.entries(parsed.data)) {
      if (isAllowedBackupKey(k) && typeof v === 'string') {
        localStorage.setItem(k, v);
        restoredKeys += 1;
      }
    }

    let restoredVaultItems = 0;
    if (isV3 && Array.isArray(parsed.vaultItems)) {
      for (const entry of parsed.vaultItems) {
        if (!entry || !entry.id || !entry.kind) continue;
        const {blobBase64, ...rest} = entry;
        const reconstructed: VaultMediaItem = {...rest};
        if (blobBase64) {
          reconstructed.blob = base64ToBlob(blobBase64, entry.mimeType || 'video/mp4');
        }
        await saveVaultItem(reconstructed, 0);
        restoredVaultItems += 1;
      }
    }

    return {ok: true, restoredKeys, restoredVaultItems};
  } catch {
    return {
      ok: false,
      restoredKeys: 0,
      restoredVaultItems: 0,
      error: 'Could not read backup file. Make sure it is a valid ChronoCam backup JSON.',
    };
  }
}

export function exportTrustedKeyringJson(): string {
  const keysToSave = [
    'chronocam_v2_room_id',
    'chronocam_v2_access_key',
    'chronocam_v2_device_identity',
    'chronocam_v2_paired_cameras',
    'chronocam_v2_trusted_monitors',
    'chronocam_v2_camera_policy',
    RELAY_CFG_KEY,
  ];
  const bundle: Record<string, string | null> = {};
  for (const k of keysToSave) {
    bundle[k] = localStorage.getItem(k);
  }
  return JSON.stringify(
    {
      format: 'chronocam-keyring-v2',
      exportedAt: new Date().toISOString(),
      data: bundle,
    },
    null,
    2
  );
}

export function importTrustedKeyringJson(raw: string): {ok: boolean; error?: string} {
  try {
    const parsed = JSON.parse(raw) as {format?: string; data?: Record<string, string | null>};
    if (parsed.format !== 'chronocam-keyring-v2' || !parsed.data) {
      return {ok: false, error: 'Invalid backup keyring format.'};
    }
    for (const [k, v] of Object.entries(parsed.data)) {
      if (isAllowedBackupKey(k) && typeof v === 'string') {
        localStorage.setItem(k, v);
      }
    }
    return {ok: true};
  } catch {
    return {ok: false, error: 'Could not parse JSON backup file.'};
  }
}
