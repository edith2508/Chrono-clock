import React, {useEffect, useState} from 'react';
import {Activity, CheckCircle2, Globe, Server, ShieldCheck, X, XCircle} from 'lucide-react';
import {
  getRelaySettings,
  isUsingSameOriginAutoRelay,
  resolveRelayHttpBase,
  saveRelaySettings,
  testRelayServerHealth,
} from '../core/relayConfig';
import {getRuntimeLabel} from '../core/platform';

interface RelaySettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export const RelaySettingsModal: React.FC<RelaySettingsModalProps> = ({
  isOpen,
  onClose,
  onSaved,
}) => {
  const [customRelayUrl, setCustomRelayUrl] = useState('');
  const [turnUrl, setTurnUrl] = useState('');
  const [turnUsername, setTurnUsername] = useState('');
  const [turnCredential, setTurnCredential] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs: number | null;
    url: string;
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const cfg = getRelaySettings();
    setCustomRelayUrl(cfg.customRelayUrl);
    setTurnUrl(cfg.turnUrl);
    setTurnUsername(cfg.turnUsername);
    setTurnCredential(cfg.turnCredential);
    setTestResult(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const runtime = getRuntimeLabel();
  const autoSameOrigin = isUsingSameOriginAutoRelay();
  const activeUrl = customRelayUrl.trim() || resolveRelayHttpBase();

  const runTest = async () => {
    setTesting(true);
    const res = await testRelayServerHealth(customRelayUrl.trim() || undefined);
    setTestResult(res);
    setTesting(false);
  };

  const handleSave = () => {
    saveRelaySettings({
      customRelayUrl: customRelayUrl.trim(),
      turnUrl: turnUrl.trim(),
      turnUsername: turnUsername.trim(),
      turnCredential: turnCredential.trim(),
    });
    onSaved?.();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 sec-cmd bg-black/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-2xl sc-card p-5 my-auto space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-400">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">
                Relay &amp; Cellular Network Config
              </h3>
              <p className="text-xs text-slate-400">
                {runtime === 'apk'
                  ? 'Android APK connects to your cloud/self-hosted Relay endpoint.'
                  : autoSameOrigin
                    ? 'Web Console auto-uses this site’s built-in Relay automatically.'
                    : 'Configure custom Relay / TURN servers for strict cellular networks.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg sc-well text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Active Resolved Mode */}
        <div className="p-3 rounded-xl sc-panel flex items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Globe className="w-3 h-3 text-sky-400" /> Active Signaling Server
            </div>
            <div className="sc-mono text-slate-200 font-semibold truncate mt-0.5">
              {activeUrl}
            </div>
          </div>
          <button
            type="button"
            disabled={testing}
            onClick={() => void runTest()}
            className="px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-400/40 text-sky-300 font-semibold shrink-0 flex items-center gap-1.5"
          >
            <Activity className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
            {testing ? 'Pinging...' : 'Test Relay'}
          </button>
        </div>

        {testResult && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
              testResult.ok
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
            }`}
          >
            {testResult.ok ? (
              <>
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Relay Online · Latency <strong className="sc-mono">{testResult.latencyMs}ms</strong>
                </span>
              </>
            ) : (
              <>
                <XCircle className="w-4 h-4 shrink-0" />
                <span>Relay Offline: {testResult.error}</span>
              </>
            )}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Custom Relay URL (Optional · Leave blank for auto)
            </label>
            <input
              type="url"
              value={customRelayUrl}
              onChange={(e) => setCustomRelayUrl(e.target.value)}
              placeholder="https://your-chronocam-relay.onrender.com"
              className="w-full px-3.5 py-2.5 rounded-xl sc-well text-xs sc-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <div className="p-3.5 rounded-xl sc-panel space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              <ShieldCheck className="w-3.5 h-3.5" /> Optional TURN Server (4G/5G Strict Firewall)
            </div>
            <input
              type="text"
              value={turnUrl}
              onChange={(e) => setTurnUrl(e.target.value)}
              placeholder="turn:global.relay.metered.ca:80"
              className="w-full px-3 py-2 rounded-lg sc-well text-xs sc-mono text-slate-100 placeholder:text-slate-500"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={turnUsername}
                onChange={(e) => setTurnUsername(e.target.value)}
                placeholder="TURN Username"
                className="w-full px-3 py-2 rounded-lg sc-well text-xs sc-mono text-slate-100 placeholder:text-slate-500"
              />
              <input
                type="password"
                value={turnCredential}
                onChange={(e) => setTurnCredential(e.target.value)}
                placeholder="TURN Credential"
                className="w-full px-3 py-2 rounded-lg sc-well text-xs sc-mono text-slate-100 placeholder:text-slate-500"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl sc-well text-xs font-semibold text-slate-300"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold"
          >
            Save Configuration
          </button>
        </div>
      </div>
    </div>
  );
};
