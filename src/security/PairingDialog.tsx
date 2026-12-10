import React, {useEffect, useState} from 'react';
import QRCode from 'qrcode';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Hash,
  QrCode,
  Server,
  ShieldCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {ConnectionTransport} from '../core/types';
import {copyTextSafely} from '../core/platform';
import {decodePairingToken} from '../core/pairingCodec';
import {RelaySettingsModal} from './RelaySettingsModal';
import {QrCameraScanner} from './QrCameraScanner';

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
  const [mode, setMode] = useState<'quick' | 'offline_direct'>('quick');
  const [quickPin, setQuickPin] = useState('');
  const [qrRaw, setQrRaw] = useState('');
  const [showManualIds, setShowManualIds] = useState(false);
  const [roomId, setRoomId] = useState('');
  const [accessKey, setAccessKey] = useState('');
  const [label, setLabel] = useState('');
  const [trustAlways, setTrustAlways] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [relayModalOpen, setRelayModalOpen] = useState(false);

  // Zero-Server Direct Hotspot / Offline LAN states
  const [directOfferCode, setDirectOfferCode] = useState('');
  const [directOfferQr, setDirectOfferQr] = useState('');
  const [directAnswerInput, setDirectAnswerInput] = useState('');

  useEffect(() => {
    if (!isOpen || relayModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, relayModalOpen]);

  if (!isOpen) return null;

  const connectFromScannedToken = async (rawText: string) => {
    setError('');
    const decoded = await decodePairingToken(rawText);
    if (!decoded) {
      if (/^\d{6}$/.test(rawText.trim())) {
        setBusy(true);
        const res = await onPairOfflinePin(rawText.trim(), label);
        setBusy(false);
        if (!res.ok) {
          setError(res.error || 'Camera did not respond to that 6-digit PIN.');
          return;
        }
        onClose();
        return;
      }
      setError('Unrecognized pairing QR or code format.');
      return;
    }

    if (decoded.kind === 'direct_answer') {
      if (!onAcceptDirectAnswer) return;
      setBusy(true);
      const res = await onAcceptDirectAnswer(rawText);
      setBusy(false);
      if (!res.ok) {
        setError(res.error || 'Direct offline handshake failed.');
        return;
      }
      onClose();
      return;
    }

    if (decoded.kind === 'quick') {
      setBusy(true);
      await onPairCredentials({
        roomId: decoded.roomId,
        accessKey: decoded.accessKey,
        offlinePin: decoded.pin,
        label: label.trim() || decoded.name,
        transport: 'relay',
        autoReconnect: trustAlways,
      });
      setBusy(false);
      onClose();
      return;
    }

    setError('That appears to be a Monitor Offer QR. Scan the Camera Pairing QR instead.');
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
      setError('Failed creating Direct Offline Offer.');
    }
    setBusy(false);
  };

  const handlePrimarySubmit = async () => {
    setError('');
    if (mode === 'quick') {
      if (qrRaw.trim()) {
        await connectFromScannedToken(qrRaw);
        return;
      }
      if (quickPin.trim().length === 6) {
        setBusy(true);
        const res = await onPairOfflinePin(quickPin.trim(), label);
        setBusy(false);
        if (!res.ok) {
          setError(res.error || 'No Camera responded to that 6-digit PIN.');
          return;
        }
        onClose();
        return;
      }
      if (roomId.trim().length >= 4 && accessKey.trim().length >= 6) {
        setBusy(true);
        await onPairCredentials({
          roomId: roomId.trim(),
          accessKey: accessKey.trim(),
          label: label.trim() || undefined,
          transport: 'relay',
          autoReconnect: trustAlways,
        });
        setBusy(false);
        onClose();
        return;
      }
      setError('Scan a QR code, enter the 6-digit Connect PIN, or enter Camera ID & Key.');
      return;
    }

    // Offline Direct
    if (!onAcceptDirectAnswer || !directAnswerInput.trim()) {
      setError('Scan or paste the Camera Answer QR/code to complete Direct Offline connection.');
      return;
    }
    setBusy(true);
    const res = await onAcceptDirectAnswer(directAnswerInput);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Direct offline connection failed.');
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 sec-cmd bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl sc-card overflow-hidden">
        {/* Modal Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-5 pt-4 pb-3 border-b border-white/10">
          <div>
            <h3 className="text-base font-bold text-zinc-100">Add Security Camera</h3>
            <p className="text-[11px] text-zinc-400">
              Same Wi-Fi, 4G/5G Relay, or Internet-Free Direct Hotspot.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setRelayModalOpen(true)}
              className="p-2 rounded-lg sc-well text-amber-400 hover:text-amber-300"
              title="Relay & Network Settings"
            >
              <Server className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg sc-well text-zinc-400 hover:text-white"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Two Clear Connection Modes */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl sc-well">
            <button
              type="button"
              onClick={() => {
                setMode('quick');
                setError('');
              }}
              className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'quick'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Wifi className="w-3.5 h-3.5" /> Quick Connect
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('offline_direct');
                setError('');
              }}
              className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'offline_direct'
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" /> Offline Direct
            </button>
          </div>

          {/* Optional Custom Name */}
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
              Camera Name (Optional)
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g., Front Door, Baby Room, Garage"
              className="w-full px-3.5 py-2 rounded-xl sc-well text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          {mode === 'quick' ? (
            <div className="space-y-3.5">
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200 leading-relaxed">
                <strong>Wi-Fi or Mobile Data:</strong> Uses local Wi-Fi P2P automatically when both phones share a router, or encrypted Relay from anywhere.
              </div>

              {/* 1-Tap QR Scan */}
              <div className="p-3 rounded-xl sc-panel space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5" /> Option A · Scan Camera QR Code
                </div>
                <QrCameraScanner
                  buttonLabel="Scan QR Shown on Camera"
                  onScan={connectFromScannedToken}
                />
                <input
                  type="text"
                  value={qrRaw}
                  onChange={(e) => setQrRaw(e.target.value)}
                  placeholder="Or paste copied Pairing Code / Share Link"
                  className="w-full px-3 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-200 placeholder:text-zinc-500"
                />
              </div>

              {/* 6-Digit Connect PIN */}
              <div className="p-3 rounded-xl sc-panel space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-amber-400" /> Option B · Enter 6-Digit PIN
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={quickPin}
                  onChange={(e) => setQuickPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="482910"
                  className="w-full px-4 py-2.5 rounded-xl sc-well text-center text-xl font-bold tracking-[0.35em] sc-mono text-amber-300 focus:outline-none focus:border-amber-500"
                />
              </div>

              {/* Collapsible Manual Camera ID + Key */}
              <div className="rounded-xl sc-panel overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowManualIds((v) => !v)}
                  className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-semibold text-zinc-300 hover:text-white"
                >
                  <span>Option C · Manual Camera ID &amp; Encryption Key</span>
                  {showManualIds ? (
                    <ChevronUp className="w-4 h-4 text-zinc-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-zinc-400" />
                  )}
                </button>
                {showManualIds && (
                  <div className="px-3 pb-3 space-y-2 border-t border-white/10 pt-2.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={roomId}
                      onChange={(e) => setRoomId(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="6-Digit Camera ID (e.g., 104829)"
                      className="w-full px-3 py-2 rounded-lg sc-well text-xs sc-mono text-zinc-100"
                    />
                    <input
                      type="text"
                      value={accessKey}
                      onChange={(e) => setAccessKey(e.target.value.toUpperCase())}
                      placeholder="12-Character Encryption Key"
                      className="w-full px-3 py-2 rounded-lg sc-well text-xs sc-mono text-zinc-100"
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/35 text-[11px] text-emerald-200 leading-relaxed">
                <strong>Zero-Internet Hotspot / Offline Wi-Fi:</strong> Connect one phone to the other&apos;s Personal Hotspot (or an offline router), then follow the 2-scan QR handshake below.
              </div>

              <div className="p-3 rounded-xl sc-panel space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  Step 1 · Create Offer QR on Monitor
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGenerateDirectOffer()}
                  className="w-full py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/45 text-xs font-bold text-emerald-300"
                >
                  {directOfferQr ? 'Regenerate Offer QR' : 'Generate Offer QR'}
                </button>
                {directOfferQr && (
                  <div className="flex flex-col sm:flex-row items-center gap-3 p-2.5 rounded-xl sc-well">
                    <img
                      src={directOfferQr}
                      alt="Direct Offer QR"
                      className="w-36 h-36 rounded-lg shrink-0"
                    />
                    <div className="space-y-2 text-[11px] text-zinc-300 text-center sm:text-left">
                      <div>
                        On the Camera phone open <strong>Pair Monitor &rarr; Direct Offline</strong> and scan this QR.
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyTextSafely(directOfferCode)}
                        className="px-3 py-1.5 rounded-lg bg-zinc-800 text-amber-300 font-semibold inline-flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" /> Copy Offer Text
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl sc-panel space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                  Step 2 · Scan Camera&apos;s Answer QR
                </div>
                <QrCameraScanner
                  buttonLabel="Scan Answer QR from Camera"
                  onScan={connectFromScannedToken}
                />
                <textarea
                  rows={2}
                  value={directAnswerInput}
                  onChange={(e) => setDirectAnswerInput(e.target.value)}
                  placeholder="Or paste Camera Answer code (CC2A:...)"
                  className="w-full px-3 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-200 placeholder:text-zinc-500"
                />
              </div>
            </div>
          )}

          {/* Persistent Auto-Reconnect Toggle */}
          <label className="flex items-center justify-between p-3 rounded-xl sc-panel cursor-pointer">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-zinc-100">Save as Trusted Camera</div>
                <div className="text-[11px] text-zinc-400">
                  Auto-reconnect whenever Monitor Console opens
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
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-white/10 bg-[#06080b] safe-pb">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl sc-well text-xs font-semibold text-zinc-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePrimarySubmit()}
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
