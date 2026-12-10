/**
 * Compact QR & Pairing Payload Codec
 * - Supports human-friendly CC1 quick-pair strings, URLs, JSON, and
 *   deflate-compressed Direct WebRTC Offer/Answer tokens (CC2O: / CC2A:)
 *   so camera QR scanners read direct SDP codes reliably from phone screens.
 */

export interface QuickPairPayload {
  kind: 'quick';
  roomId: string;
  accessKey: string;
  pin?: string;
  name?: string;
}

export interface DirectOfferPayload {
  kind: 'direct_offer';
  monId: string;
  monName: string;
  sdp: RTCSessionDescriptionInit;
}

export interface DirectAnswerPayload {
  kind: 'direct_answer';
  roomId: string;
  accessKey: string;
  name?: string;
  sdp: RTCSessionDescriptionInit;
}

export type DecodedPairingToken = QuickPairPayload | DirectOfferPayload | DirectAnswerPayload;

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function compressString(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(raw);
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      await writer.write(bytes);
      await writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return 'Z:' + toBase64Url(new Uint8Array(buf));
    } catch {}
  }
  return 'P:' + toBase64Url(bytes);
}

async function decompressString(encoded: string): Promise<string> {
  if (encoded.startsWith('Z:') && typeof DecompressionStream !== 'undefined') {
    const bytes = fromBase64Url(encoded.slice(2));
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    await writer.write(bytes as BufferSource);
    await writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new TextDecoder().decode(buf);
  }
  if (encoded.startsWith('P:')) {
    return new TextDecoder().decode(fromBase64Url(encoded.slice(2)));
  }
  return encoded;
}

export function encodeQuickPairToken(params: {
  roomId: string;
  accessKey: string;
  pin?: string;
  name?: string;
}): string {
  return JSON.stringify({
    v: 3,
    roomId: params.roomId,
    accessKey: params.accessKey,
    pin: params.pin || undefined,
    name: params.name || undefined,
  });
}

export async function encodeDirectOfferToken(payload: {
  monId: string;
  monName: string;
  sdp: RTCSessionDescriptionInit;
}): Promise<string> {
  const packed = await compressString(
    JSON.stringify({
      k: 'cc_direct_offer',
      monId: payload.monId,
      monName: payload.monName,
      sdp: payload.sdp,
    })
  );
  return `CC2O:${packed}`;
}

export async function encodeDirectAnswerToken(payload: {
  roomId: string;
  accessKey: string;
  name?: string;
  sdp: RTCSessionDescriptionInit;
}): Promise<string> {
  const packed = await compressString(
    JSON.stringify({
      k: 'cc_direct_answer',
      roomId: payload.roomId,
      accessKey: payload.accessKey,
      name: payload.name,
      sdp: payload.sdp,
    })
  );
  return `CC2A:${packed}`;
}

export async function decodePairingToken(rawText: string): Promise<DecodedPairingToken | null> {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  try {
    if (trimmed.startsWith('CC2O:') || trimmed.startsWith('CC2A:')) {
      const jsonStr = await decompressString(trimmed.slice(5));
      const obj = JSON.parse(jsonStr) as Record<string, unknown>;
      if (obj.k === 'cc_direct_offer' && obj.sdp) {
        return {
          kind: 'direct_offer',
          monId: String(obj.monId || ''),
          monName: String(obj.monName || 'Monitor'),
          sdp: obj.sdp as RTCSessionDescriptionInit,
        };
      }
      if (obj.k === 'cc_direct_answer' && obj.sdp && obj.roomId && obj.accessKey) {
        return {
          kind: 'direct_answer',
          roomId: String(obj.roomId),
          accessKey: String(obj.accessKey),
          name: obj.name ? String(obj.name) : undefined,
          sdp: obj.sdp as RTCSessionDescriptionInit,
        };
      }
    }

    if (trimmed.startsWith('{')) {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      if (obj.k === 'cc_direct_offer' && obj.sdp) {
        return {
          kind: 'direct_offer',
          monId: String(obj.monId || ''),
          monName: String(obj.monName || 'Monitor'),
          sdp: obj.sdp as RTCSessionDescriptionInit,
        };
      }
      if (obj.k === 'cc_direct_answer' && obj.sdp && obj.roomId && obj.accessKey) {
        return {
          kind: 'direct_answer',
          roomId: String(obj.roomId),
          accessKey: String(obj.accessKey),
          name: obj.name ? String(obj.name) : undefined,
          sdp: obj.sdp as RTCSessionDescriptionInit,
        };
      }
      const roomId = String(obj.roomId || obj.room || '');
      const accessKey = String(obj.accessKey || obj.key || obj.k || '');
      if (roomId && accessKey) {
        return {
          kind: 'quick',
          roomId,
          accessKey,
          pin: obj.pin ? String(obj.pin) : undefined,
          name: obj.name ? String(obj.name) : obj.label ? String(obj.label) : undefined,
        };
      }
    }

    const qIndex = trimmed.indexOf('?');
    const params = new URLSearchParams(qIndex >= 0 ? trimmed.slice(qIndex + 1) : trimmed);
    const roomId = params.get('room') || '';
    const accessKey = params.get('k') || params.get('key') || '';
    if (roomId && accessKey) {
      return {
        kind: 'quick',
        roomId,
        accessKey,
        pin: params.get('pin') || undefined,
        name: params.get('name') || undefined,
      };
    }
  } catch {
    return null;
  }

  return null;
}
