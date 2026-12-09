import {isAndroidApk} from './platform';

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
  latencyMs: number | null;
  url: string;
  error?: string;
}> {
  const base = overrideUrl
    ? overrideUrl.trim().replace(/\/+$/, '')
    : resolveRelayHttpBase();
  const endpoint = `${base}/api/health`;
  const start = performance.now();
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
    });
    const latencyMs = Math.round(performance.now() - start);
    if (!res.ok) {
      return {ok: false, latencyMs, url: base, error: `HTTP ${res.status}`};
    }
    return {ok: true, latencyMs, url: base};
  } catch (err) {
    return {
      ok: false,
      latencyMs: null,
      url: base,
      error: err instanceof Error ? err.message : 'Server unreachable',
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
      if (k.startsWith('chronocam_v2_') && typeof v === 'string') {
        localStorage.setItem(k, v);
      }
    }
    return {ok: true};
  } catch {
    return {ok: false, error: 'Could not parse JSON backup file.'};
  }
}
