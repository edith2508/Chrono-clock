import React, {useEffect, useRef, useState} from 'react';
import QRCode from 'qrcode';
import {Camera, Copy, Hash, Link2, QrCode, Server, ShieldCheck, Wifi} from 'lucide-react';
import {ConnectionTransport} from '../core/types';
import {RelaySettingsModal} from './RelaySettingsModal';

interface PairingDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onPairCredentials: (params: {
    roomId: string;
    accessKey: string;
    label?: string;
    offlinePin?: string;
    transport: ConnectionTransport;
    autoReconnect?: boolean;
  }) => Promise<void>;
  onPairOfflinePin: (
    sixDigitPin: string,
    customLabel?: string
  ) => Promise<{ok: boolean; error?: string}>;
  onCreateDirectOffer?: (label?: string) => Promise<string>;
  onAcceptDirectAnswer?: (answerStr: string) => Promise<{ok: boolean; error?: string}>;
}

export const PairingDialog: React.FC<PairingDialogProps> = ({
  isOpen,
  onClose,
  onPairCredentials,
  onPairOfflinePin,
  onCreateDirectOffer,
  onAcceptDirectAnswer,
}) => {
  const [tab, setTab] = useState<'pin' | 'qr' | 'relay' | 'hotspot'>('pin');
  const [offlinePin, setOfflinePin] = useState('');
  const [roomId, setRoomId] = useState('');
  const [accessKey, setAccessKey] = useState('');
  const [qrRaw, setQrRaw] = useState('');
  const [label, setLabel] = useState('');
  const [trustAlways, setTrustAlways] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scannerOn, setScannerOn] = useState(false);
  const [relayModalOpen, setRelayModalOpen] = useState(false);

  // Zero-Server Direct Hotspot states
  const [directOfferCode, setDirectOfferCode] = useState('');
  const [directOfferQr, setDirectOfferQr] = useState('');
  const [directAnswerInput, setDirectAnswerInput] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanStreamRef = useRef<MediaStream | null>(null);

  const stopScanner = () => {
    if (scanStreamRef.current) {
      scanStreamRef.current.getTracks().forEach((t) => t.stop());
      scanStreamRef.current = null;
    }
    setScannerOn(false);
  };

  useEffect(() => {
    if (!isOpen) stopScanner();
    return () => stopScanner();
  }, [isOpen]);

  const parseQrStringAndConnect = async (rawText: string) => {
    setError('');
    const trimmed = rawText.trim();
    if (!trimmed) {
      setError('Paste or scan the Camera QR pairing payload.');
      return;
    }
    try {
      let parsedRoom = '';
      let parsedKey = '';
      let parsedPin = '';
      let parsedLabel = label.trim();

      if (trimmed.startsWith('{')) {
        const obj = JSON.parse(trimmed) as Record<string, string>;
        if (obj.k === 'cc_direct_answer' && onAcceptDirectAnswer) {
          setBusy(true);
          const res = await onAcceptDirectAnswer(trimmed);
          setBusy(false);
          if (!res.ok) {
            setError(res.error || 'Direct handshake failed.');
            return;
          }
          stopScanner();
          onClose();
          return;
        }
        parsedRoom = obj.roomId || obj.room || '';
        parsedKey = obj.accessKey || obj.key || obj.k || '';
        parsedPin = obj.pin || obj.offlinePin || '';
        parsedLabel = parsedLabel || obj.name || obj.label || '';
      } else {
        const qIndex = trimmed.indexOf('?');
        const params = new URLSearchParams(qIndex >= 0 ? trimmed.slice(qIndex + 1) : trimmed);
        parsedRoom = params.get('room') || '';
        parsedKey = params.get('k') || params.get('key') || '';
        parsedPin = params.get('pin') || '';
        parsedLabel = parsedLabel || params.get('name') || '';
      }

      if (parsedRoom && parsedKey) {
        setBusy(true);
        await onPairCredentials({
          roomId: parsedRoom,
          accessKey: parsedKey,
          offlinePin: parsedPin || undefined,
          label: parsedLabel || undefined,
          transport: 'offline_qr',
          autoReconnect: trustAlways,
        });
        setBusy(false);
        stopScanner();
        onClose();
        return;
      }

      if (/^\d{6}$/.test(parsedPin)) {
        setBusy(true);
        const res = await onPairOfflinePin(parsedPin, parsedLabel);
        setBusy(false);
        if (!res.ok) {
          setError(res.error || 'Offline PIN discovery failed.');
          return;
        }
        stopScanner();
        onClose();
        return;
      }

      setError('Unrecognized QR payload format.');
    } catch {
      setError('Could not read QR code payload.');
    }
  };

  const startCameraQrScanner = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: {ideal: 'environment'}},
      });
      scanStreamRef.current = stream;
      setScannerOn(true);

      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);

      const Detector = (window as unknown as {
        BarcodeDetector?: new (opts: {formats: string[]}) => {
          detect: (src: CanvasImageSource) => Promise<Array<{rawValue?: string}>>;
        };
      }).BarcodeDetector;

      if (Detector) {
        const detector = new Detector({formats: ['qr_code']});
        const tick = async () => {
          if (!scanStreamRef.current || !videoRef.current) return;
          try {
            const found = await detector.detect(videoRef.current);
            if (found?.[0]?.rawValue) {
              await parseQrStringAndConnect(found[0].rawValue);
              return;
            }
          } catch {}
          if (scanStreamRef.current) window.setTimeout(tick, 450);
        };
        window.setTimeout(tick, 500);
      }
    } catch {
      setError('Camera permission denied for QR scanner. Paste QR code string below instead.');
    }
  };

  const handleGenerateDirectOffer = async () => {
    if (!onCreateDirectOffer) return;
    setError('');
    setBusy(true);
    try {
      const offer = await onCreateDirectOffer(label);
      setDirectOfferCode(offer);
      const url = await QRCode.toDataURL(offer, {
        width: 240,
        margin: 1,
        color: {dark: '#f4f4f5', light: '#0a0c10'},
      });
      setDirectOfferQr(url);
    } catch {
      setError('Failed generating zero-server Direct QR Offer.');
    }
    setBusy(false);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 sec-cmd bg-black/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl sc-card p-5 my-auto space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-zinc-100">Pair Security Camera</h3>
            <p className="text-xs text-zinc-400">
              PIN, QR Code, Fast Relay, or Server-Free Hotspot P2P.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRelayModalOpen(true)}
            className="p-2 rounded-lg sc-well text-amber-400 hover:text-amber-300 shrink-0"
            title="Relay Server Settings"
          >
            <Server className="w-4 h-4" />
          </button>
        </div>

        {/* Transport Selector Tabs */}
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl sc-well">
          <button
            type="button"
            onClick={() => {
              stopScanner();
              setTab('pin');
              setError('');
            }}
            className={`py-2 px-1 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
              tab === 'pin' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Hash className="w-3 h-3" /> PIN
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('qr');
              setError('');
            }}
            className={`py-2 px-1 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
              tab === 'qr' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <QrCode className="w-3 h-3" /> QR
          </button>
          <button
            type="button"
            onClick={() => {
              stopScanner();
              setTab('relay');
              setError('');
            }}
            className={`py-2 px-1 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
              tab === 'relay'
                ? 'bg-amber-500 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Link2 className="w-3 h-3" /> Relay
          </button>
          <button
            type="button"
            onClick={() => {
              stopScanner();
              setTab('hotspot');
              setError('');
            }}
            className={`py-2 px-1 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
              tab === 'hotspot'
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Wifi className="w-3 h-3" /> Direct
          </button>
        </div>

        {/* Camera Custom Label */}
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
            Camera Label (Optional)
          </label>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g., Front Door, Baby Room, Garage"
            className="w-full px-3.5 py-2 rounded-xl sc-well text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
          />
        </div>

        {tab === 'pin' && (
          <div className="space-y-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
              <strong>Best for Quick Setup:</strong> Fast 1-step pairing when Camera &amp; Monitor share a Relay (same Wi-Fi or internet). Stream switches automatically to local Wi-Fi when on the same router.
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                6-Digit Offline PIN Shown on Camera
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={offlinePin}
                onChange={(e) => setOfflinePin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="482910"
                className="w-full px-4 py-3 rounded-xl sc-well text-center text-2xl font-bold tracking-[0.35em] sc-mono text-amber-300 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>
        )}

        {tab === 'qr' && (
          <div className="space-y-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
              <strong>Best for Instant E2EE Pairing:</strong> Scan QR or paste pairing code to exchange the Camera ID and AES-256 key directly with zero typing.
            </div>
            {scannerOn ? (
              <div className="relative rounded-xl overflow-hidden aspect-video bg-black border border-amber-500/40">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  autoPlay
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 border-2 border-dashed border-amber-400/60 m-6 rounded-xl pointer-events-none" />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void startCameraQrScanner()}
                className="w-full py-3 rounded-xl sc-panel border border-amber-500/35 text-xs font-semibold text-amber-300 flex items-center justify-center gap-2 hover:bg-amber-500/10"
              >
                <Camera className="w-4 h-4" /> Open Live QR Camera Scanner
              </button>
            )}
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                Or Paste Copied Camera Pairing Code / Link
              </label>
              <textarea
                rows={2}
                value={qrRaw}
                onChange={(e) => setQrRaw(e.target.value)}
                placeholder='{"roomId":"...","accessKey":"..."} or https://...'
                className="w-full px-3 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-200 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>
        )}

        {tab === 'relay' && (
          <div className="space-y-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
              <strong>Best for Remote 4G/5G Anywhere:</strong> Pair across cities or cellular networks using the permanent 6-digit Camera ID + 12-char Encryption Key.
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                Camera ID (6 Digits)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="104829"
                className="w-full px-3.5 py-2.5 rounded-xl sc-well text-sm sc-mono text-zinc-100 focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                Encryption Access Key
              </label>
              <input
                type="text"
                value={accessKey}
                onChange={(e) => setAccessKey(e.target.value.toUpperCase())}
                placeholder="12-CHAR KEY"
                className="w-full px-3.5 py-2.5 rounded-xl sc-well text-sm sc-mono text-zinc-100 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>
        )}

        {tab === 'hotspot' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/35 text-[11px] text-emerald-200">
              <strong>Zero-Server Hotspot Mode (No Internet):</strong> Turn on Personal Hotspot on one phone (or join same offline Wi-Fi router) and exchange Offer &rarr; Answer QR to stream completely offline.
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGenerateDirectOffer()}
              className="w-full py-2.5 rounded-xl sc-panel border border-emerald-400/40 text-xs font-bold text-emerald-300"
            >
              1. Generate Direct Offer QR
            </button>
            {directOfferQr && (
              <div className="flex items-center gap-3 p-2.5 rounded-xl sc-well">
                <img src={directOfferQr} alt="Direct Offer QR" className="w-24 h-24 rounded-lg" />
                <div className="space-y-1.5 text-[11px] text-zinc-300">
                  <div>Scan or copy this Offer on Camera → PIN &amp; Pairing → Direct Answer.</div>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard?.writeText(directOfferCode)}
                    className="px-2.5 py-1 rounded bg-zinc-800 text-amber-300 font-semibold inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> Copy Offer
                  </button>
                </div>
              </div>
            )}
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                2. Paste Camera&apos;s Answer Payload
              </label>
              <textarea
                rows={2}
                value={directAnswerInput}
                onChange={(e) => setDirectAnswerInput(e.target.value)}
                placeholder='{"k":"cc_direct_answer",...}'
                className="w-full px-3 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-200"
              />
            </div>
          </div>
        )}

        {/* Long-Term Trust Toggle */}
        <label className="flex items-center justify-between p-3 rounded-xl sc-panel cursor-pointer">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-zinc-100">Save as Trusted Device</div>
              <div className="text-[11px] text-zinc-400">
                Auto-reconnect even months later without re-pairing
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={trustAlways}
            onChange={(e) => setTrustAlways(e.target.checked)}
            className="w-4 h-4 accent-amber-500"
          />
        </label>

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-300">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={() => {
              stopScanner();
              onClose();
            }}
            className="px-4 py-2.5 rounded-xl sc-well text-xs font-semibold text-zinc-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setError('');
              if (tab === 'pin') {
                setBusy(true);
                const res = await onPairOfflinePin(offlinePin, label);
                setBusy(false);
                if (!res.ok) {
                  setError(res.error || 'Could not pair using this 6-digit PIN.');
                  return;
                }
                onClose();
              } else if (tab === 'qr') {
                await parseQrStringAndConnect(qrRaw);
              } else if (tab === 'hotspot') {
                if (!onAcceptDirectAnswer || !directAnswerInput.trim()) {
                  setError('Paste the Answer generated on the Camera device.');
                  return;
                }
                setBusy(true);
                const res = await onAcceptDirectAnswer(directAnswerInput);
                setBusy(false);
                if (!res.ok) {
                  setError(res.error || 'Direct hotspot link failed.');
                  return;
                }
                onClose();
              } else {
                if (roomId.trim().length < 4 || accessKey.trim().length < 6) {
                  setError('Enter both Camera ID and Access Key.');
                  return;
                }
                setBusy(true);
                await onPairCredentials({
                  roomId: roomId.trim(),
                  accessKey: accessKey.trim(),
                  label: label || undefined,
                  transport: 'relay',
                  autoReconnect: trustAlways,
                });
                setBusy(false);
                onClose();
              }
            }}
            className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 text-xs font-bold"
          >
            {busy ? 'Connecting...' : 'Pair & Connect'}
          </button>
        </div>
      </div>

      <RelaySettingsModal isOpen={relayModalOpen} onClose={() => setRelayModalOpen(false)} />
    </div>
  );
};
