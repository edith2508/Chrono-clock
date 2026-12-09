import React, {useRef, useState} from 'react';
import {
  Camera,
  ChevronRight,
  Clock,
  Download,
  FolderLock,
  KeyRound,
  Monitor,
  Radio,
  Server,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import {AppScreenMode} from '../core/types';
import {getRuntimeLabel} from '../core/platform';
import {exportTrustedKeyringJson, importTrustedKeyringJson, resolveRelayHttpBase} from '../core/relayConfig';
import {PWAInstallButton} from '../components/PWAInstallButton';
import {RelaySettingsModal} from './RelaySettingsModal';

interface ProfileHubScreenProps {
  isCameraActive: boolean;
  isCameraRecording: boolean;
  pairedCamerasCount: number;
  connectedCamerasCount: number;
  cameraRoomId: string;
  onSelectProfile: (mode: AppScreenMode) => void;
  onLockToClock: () => void;
  onChangePin: () => void;
  onRelayConfigUpdated?: () => void;
}

export const ProfileHubScreen: React.FC<ProfileHubScreenProps> = ({
  isCameraActive,
  isCameraRecording,
  pairedCamerasCount,
  connectedCamerasCount,
  cameraRoomId,
  onSelectProfile,
  onLockToClock,
  onChangePin,
  onRelayConfigUpdated,
}) => {
  const runtime = getRuntimeLabel();
  const [relayModalOpen, setRelayModalOpen] = useState(false);
  const [keyringMsg, setKeyringMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const downloadBackup = () => {
    const json = exportTrustedKeyringJson();
    const blob = new Blob([json], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chronocam-trusted-keyring-${cameraRoomId}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
    setKeyringMsg('Trusted keyring exported.');
    window.setTimeout(() => setKeyringMsg(null), 3000);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = importTrustedKeyringJson(text);
    setKeyringMsg(
      res.ok ? 'Keyring imported. Reloading trusted devices...' : res.error || 'Import failed'
    );
    e.target.value = '';
    if (res.ok) {
      window.setTimeout(() => window.location.reload(), 900);
    }
  };

  return (
    <div className="sec-cmd min-h-dvh w-full flex flex-col justify-between p-4 sm:p-6 lg:p-10">
      <div className="max-w-5xl w-full mx-auto space-y-6">
        {/* Top Security Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-400/20 to-slate-900 border border-sky-400/40 flex items-center justify-center text-sky-400 shadow-lg">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-100">
                Security Control Area
              </h1>
              <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                <Smartphone className="w-3.5 h-3.5 text-sky-400" />
                <span>{runtime === 'apk' ? 'Native Android APK' : 'Protected Web Console'}</span>
                <span className="text-slate-600">·</span>
                <span className="sc-mono text-slate-300">Unit #{cameraRoomId}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRelayModalOpen(true)}
              className="px-3.5 py-2 rounded-xl sc-card hover:border-sky-400/45 text-xs font-semibold text-sky-300 flex items-center gap-1.5"
            >
              <Server className="w-3.5 h-3.5" /> Relay &amp; Network
            </button>
            <button
              type="button"
              onClick={onChangePin}
              className="px-3.5 py-2 rounded-xl sc-card hover:border-slate-600 text-xs font-semibold text-slate-200 flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5 text-amber-400" /> Change PIN
            </button>
            <button
              type="button"
              onClick={onLockToClock}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-100 flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5 text-sky-400" /> Return to Clock
            </button>
          </div>
        </header>

        {/* Primary Two Device Role Profiles */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => onSelectProfile('camera')}
            className="text-left rounded-2xl sc-card hover:border-sky-400/60 p-6 transition-all group flex flex-col justify-between gap-6 relative overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-400">
                <Camera className="w-6 h-6" />
              </div>
              {isCameraActive ? (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 animate-pulse" />
                  {isCameraRecording ? 'ACTIVE · REC' : 'ACTIVE STANDBY'}
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-lg sc-well text-slate-400 text-[11px] font-semibold">
                  Standalone + Paired
                </span>
              )}
            </div>

            <div>
              <h2 className="text-lg font-bold text-slate-100 group-hover:text-sky-300 transition-colors flex items-center justify-between">
                <span>Camera Device Profile</span>
                <ChevronRight className="w-5 h-5 text-slate-500 group-hover:text-sky-400 group-hover:translate-x-0.5 transition-all" />
              </h2>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Turn this device into an autonomous security camera. Runs independently on schedule, handles motion recording &amp; anti-theft, auto-locks back into the Bedside Clock, and syncs live with trusted Monitors.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelectProfile('monitor')}
            className="text-left rounded-2xl sc-card hover:border-emerald-400/60 p-6 transition-all group flex flex-col justify-between gap-6 relative overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-400">
                <Monitor className="w-6 h-6" />
              </div>
              <span className="px-2.5 py-1 rounded-lg sc-well text-slate-300 text-[11px] font-semibold sc-mono">
                {connectedCamerasCount}/{pairedCamerasCount} Online
              </span>
            </div>

            <div>
              <h2 className="text-lg font-bold text-slate-100 group-hover:text-emerald-300 transition-colors flex items-center justify-between">
                <span>Monitor Controller Profile</span>
                <ChevronRight className="w-5 h-5 text-slate-500 group-hover:text-emerald-400 group-hover:translate-x-0.5 transition-all" />
              </h2>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Always-on-screen multi-camera live grid, instant remote hardware controls, persistent camera policy updates, live Device Health inspection, and remote Camera Vault control.
              </p>
            </div>
          </button>
        </section>

        {/* Secondary Actions: Vault, Backup Keyring, Relay Info, Install */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onSelectProfile('vault')}
            className="p-4 rounded-2xl sc-panel hover:border-amber-400/45 flex items-center justify-between transition-all"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400">
                <FolderLock className="w-5 h-5" />
              </div>
              <div className="text-left">
                <div className="text-sm font-bold text-slate-100">Evidence Vault</div>
                <div className="text-xs text-slate-400">
                  Play clips, snapshots &amp; locked evidence
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-500" />
          </button>

          <div className="p-4 rounded-2xl sc-panel flex flex-col justify-between gap-2.5">
            <div>
              <div className="text-sm font-bold text-slate-100">Trusted Keys Backup</div>
              <div className="text-xs text-slate-400">
                Preserve paired cameras &amp; keys across APK updates
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={downloadBackup}
                className="flex-1 py-1.5 px-2.5 rounded-lg sc-card text-[11px] font-semibold text-sky-300 flex items-center justify-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> Export
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 py-1.5 px-2.5 rounded-lg sc-card text-[11px] font-semibold text-emerald-300 flex items-center justify-center gap-1"
              >
                <Upload className="w-3.5 h-3.5" /> Restore
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportFile(e)}
                className="hidden"
              />
            </div>
            {keyringMsg && <div className="text-[11px] text-amber-300">{keyringMsg}</div>}
          </div>

          <div className="p-4 rounded-2xl sc-panel flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-100">
                {runtime === 'apk' ? 'Relay Endpoint' : 'Install App'}
              </div>
              <div className="text-xs text-slate-400 truncate sc-mono">
                {runtime === 'apk'
                  ? resolveRelayHttpBase()
                  : 'Install fullscreen stealth clock'}
              </div>
            </div>
            {runtime === 'apk' ? (
              <button
                type="button"
                onClick={() => setRelayModalOpen(true)}
                className="px-3 py-2 rounded-xl sc-card text-xs font-semibold text-sky-300 shrink-0"
              >
                Configure
              </button>
            ) : (
              <PWAInstallButton />
            )}
          </div>
        </section>
      </div>

      <RelaySettingsModal
        isOpen={relayModalOpen}
        onClose={() => setRelayModalOpen(false)}
        onSaved={onRelayConfigUpdated}
      />
    </div>
  );
};
