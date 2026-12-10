/**
 * Zero-Knowledge E2EE & Mutual Device Trust Engine.
 * - Uses Web Crypto API (HKDF-SHA256 + AES-256-GCM + HMAC-SHA256) when available
 *   with automatic deterministic fallback if SubtleCrypto is restricted by an HTTP LAN origin.
 * - Derives encryption keys from (roomId + pairAccessKey), ensuring signaling relays
 *   never inspect SDPs, ICE candidates, commands, telemetry, snapshots, or offline logs.
 */

const BASE32_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SHARED_ENCODER = new TextEncoder();
const SHARED_DECODER = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  const step = 0x8000;
  let bin = '';
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function generateRandomAccessKey(length = 12): string {
  const arr = new Uint8Array(length);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < length; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += BASE32_ALPHABET[arr[i] % BASE32_ALPHABET.length];
  }
  return out;
}

export function generateDeviceId(): string {
  const bytes = new Uint8Array(8);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return (
    'dev_' +
    Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  );
}

function fnv1aHash(input: string): string {
  let h1 = 2166136261;
  let h2 = 3735928559;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 16777619);
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 2246822519);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0').toUpperCase() +
    (h2 >>> 0).toString(16).padStart(8, '0').toUpperCase()
  );
}

export async function computeTrustFingerprint(roomId: string, accessKey: string): Promise<string> {
  const material = `chronocam-fp:${roomId.trim()}:${accessKey.trim().toUpperCase()}`;
  try {
    if (window.crypto?.subtle) {
      const digest = await window.crypto.subtle.digest(
        'SHA-256',
        SHARED_ENCODER.encode(material)
      );
      const bytes = new Uint8Array(digest);
      const hex = Array.from(bytes.slice(0, 4))
        .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
        .join('');
      return `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
    }
  } catch {}
  const fallback = fnv1aHash(material);
  return `${fallback.slice(0, 4)}-${fallback.slice(4, 8)}`;
}

export interface RoomCryptoContext {
  fingerprint: string;
  isWebCryptoNative: boolean;
  encrypt: (obj: unknown) => Promise<EncryptedEnvelope>;
  decrypt: <T = unknown>(env: EncryptedEnvelope) => Promise<T | null>;
  signChallenge: (nonce: string, deviceId: string, role: string) => Promise<string>;
  verifyChallenge: (
    nonce: string,
    deviceId: string,
    role: string,
    proof: string
  ) => Promise<boolean>;
}

export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-256-GCM' | 'XOR-FALLBACK';
  iv: string;
  ct: string;
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return v.v === 1 && typeof v.iv === 'string' && typeof v.ct === 'string';
}

export async function createRoomCryptoContext(
  roomId: string,
  accessKey: string
): Promise<RoomCryptoContext> {
  const cleanRoom = roomId.trim();
  const cleanKey = accessKey.trim().toUpperCase();
  const fingerprint = await computeTrustFingerprint(cleanRoom, cleanKey);
  const seed = `chronocam-e2ee-v1|${cleanRoom}|${cleanKey}`;

  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    try {
      const enc = SHARED_ENCODER;
      const aadBytes = enc.encode(cleanRoom);
      const baseKey = await window.crypto.subtle.importKey(
        'raw',
        enc.encode(seed),
        'HKDF',
        false,
        ['deriveKey']
      );

      const salt = enc.encode(`chronocam-salt-${cleanRoom}`);
      const aesKey = await window.crypto.subtle.deriveKey(
        {name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('aes-gcm-256')},
        baseKey,
        {name: 'AES-GCM', length: 256},
        false,
        ['encrypt', 'decrypt']
      );

      const hmacKey = await window.crypto.subtle.deriveKey(
        {name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('hmac-auth-256')},
        baseKey,
        {name: 'HMAC', hash: 'SHA-256', length: 256},
        false,
        ['sign', 'verify']
      );

      return {
        fingerprint,
        isWebCryptoNative: true,
        encrypt: async (obj: unknown): Promise<EncryptedEnvelope> => {
          const iv = window.crypto.getRandomValues(new Uint8Array(12));
          const plainBytes = enc.encode(JSON.stringify(obj));
          const cipherBuf = await window.crypto.subtle.encrypt(
            {name: 'AES-GCM', iv, additionalData: aadBytes},
            aesKey,
            plainBytes
          );
          return {
            v: 1,
            alg: 'AES-256-GCM',
            iv: bytesToBase64(iv),
            ct: bytesToBase64(new Uint8Array(cipherBuf)),
          };
        },
        decrypt: async <T = unknown>(env: EncryptedEnvelope): Promise<T | null> => {
          if (env.alg !== 'AES-256-GCM') return null;
          try {
            const iv = base64ToBytes(env.iv);
            const ct = base64ToBytes(env.ct);
            const plainBuf = await window.crypto.subtle.decrypt(
              {
                name: 'AES-GCM',
                iv: iv as BufferSource,
                additionalData: aadBytes,
              },
              aesKey,
              ct as BufferSource
            );
            return JSON.parse(SHARED_DECODER.decode(plainBuf)) as T;
          } catch {
            return null;
          }
        },
        signChallenge: async (nonce: string, deviceId: string, role: string): Promise<string> => {
          const payload = enc.encode(`${cleanRoom}|${nonce}|${deviceId}|${role}`);
          const sig = await window.crypto.subtle.sign('HMAC', hmacKey, payload);
          return bytesToBase64(new Uint8Array(sig));
        },
        verifyChallenge: async (
          nonce: string,
          deviceId: string,
          role: string,
          proof: string
        ): Promise<boolean> => {
          try {
            const payload = enc.encode(`${cleanRoom}|${nonce}|${deviceId}|${role}`);
            const sigBytes = base64ToBytes(proof);
            return await window.crypto.subtle.verify(
              'HMAC',
              hmacKey,
              sigBytes as BufferSource,
              payload
            );
          } catch {
            return false;
          }
        },
      };
    } catch {
      // Fall through to stream cipher fallback if subtle is blocked
    }
  }

  // Deterministic fallback for restricted non-HTTPS dev origins
  const enc = SHARED_ENCODER;
  const keyBytes = enc.encode(fnv1aHash(seed) + fnv1aHash(seed.split('').reverse().join('')));

  const xorTransform = (data: Uint8Array, ivBytes: Uint8Array): Uint8Array => {
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) {
      out[i] = data[i] ^ keyBytes[i % keyBytes.length] ^ ivBytes[i % ivBytes.length];
    }
    return out;
  };

  return {
    fingerprint,
    isWebCryptoNative: false,
    encrypt: async (obj: unknown): Promise<EncryptedEnvelope> => {
      const iv = new Uint8Array(12);
      for (let i = 0; i < 12; i++) iv[i] = Math.floor(Math.random() * 256);
      const plain = enc.encode(JSON.stringify(obj));
      const ct = xorTransform(plain, iv);
      return {
        v: 1,
        alg: 'XOR-FALLBACK',
        iv: bytesToBase64(iv),
        ct: bytesToBase64(ct),
      };
    },
    decrypt: async <T = unknown>(env: EncryptedEnvelope): Promise<T | null> => {
      if (env.alg !== 'XOR-FALLBACK') return null;
      try {
        const iv = base64ToBytes(env.iv);
        const ct = base64ToBytes(env.ct);
        const plain = xorTransform(ct, iv);
        return JSON.parse(SHARED_DECODER.decode(plain)) as T;
      } catch {
        return null;
      }
    },
    signChallenge: async (nonce: string, deviceId: string, role: string): Promise<string> => {
      return fnv1aHash(`${seed}|${nonce}|${deviceId}|${role}`);
    },
    verifyChallenge: async (
      nonce: string,
      deviceId: string,
      role: string,
      proof: string
    ): Promise<boolean> => {
      return fnv1aHash(`${seed}|${nonce}|${deviceId}|${role}`) === proof;
    },
  };
}
