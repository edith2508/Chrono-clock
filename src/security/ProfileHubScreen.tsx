import React, {useEffect, useRef, useState} from 'react';
import {
  Camera,
  Check,
  ChevronRight,
  Clock,
  Copy,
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
import {
  copyTextSafely,
  getNativeCapabilitiesSnapshot,
  getRuntimeLabel,
  NativeCapabilitiesSnapshot,
  saveBackupFilePortable,
} from '../core/platform';
import {
  exportFullDeviceBackupJson,
  exportTrustedKeyringJson,
  importFullDeviceBackupJson,
  resolveRelayHttpBase,
} from '../core/relayConfig';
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
  const [backupBusy, setBackupBusy] = useState(false);
  const [includeVaultMedia, setIncludeVaultMedia] = useState(true);
  const [keysCopied, setKeysCopied] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [nativeCaps, setNativeCaps] = useState<NativeCapabilitiesSnapshot | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (runtime !== 'apk') return;
    let active = true;
    void getNativeCapabilitiesSnapshot().then((caps) => {
      if (active && caps) setNativeCaps(caps);
    });
    return () => {
      active = false;
    };
  }, [runtime]);

  const downloadBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      const {json, stats} = await exportFullDeviceBackupJson({
        includeVaultMedia,
      });
      const stamp = new Date().toISOString().slice(0, 10);
      const fileName = `chronocam-backup-${cameraRoomId}-${stamp}.json`;
      const saved = await saveBackupFilePortable(fileName, json);
      if (saved.ok) {
        setKeyringMsg(
          `Saved ${stats.keysCount} settings${
            includeVaultMedia ? ` + ${stats.vaultItemsCount} Vault items` : ''
          }${saved.location ? ` (${saved.location})` : ''}.`
        );
      } else {
        setKeyringMsg('File save blocked — tap Copy Keys to save keys as text.');
      }
      window.setTimeout(() => setKeyringMsg(null), 5500);
    } catch {
      setKeyringMsg('Could not create full backup. Try disabling Vault media or Copy Keys.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleCopyKeys = async () => {
    const ok = await copyTextSafely(exportTrustedKeyringJson());
    if (ok) {
      setKeysCopied(true);
      setKeyringMsg('Trusted keys & pairing settings copied to clipboard.');
      window.setTimeout(() => {
        setKeysCopied(false);
        setKeyringMsg(null);
      }, 3000);
    } else {
      setKeyringMsg('Clipboard unavailable on this browser.');
    }
  };

  const applyImportedText = async (text: string) => {
    setBackupBusy(true);
    try {
      const res = await importFullDeviceBackupJson(text);
      if (res.ok) {
        setKeyringMsg(
          `Restored ${res.restoredKeys} settings${
            res.restoredVaultItems > 0 ? ` & ${res.restoredVaultItems} Vault items` : ''
          }. Reloading...`
        );
        window.setTimeout(() => window.location.reload(), 1000);
      } else {
        setKeyringMsg(res.error || 'Import failed');
      }
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    e.target.value = '';
    await applyImportedText(text);
  };

  return (
    <div className="sec-cmd min-h-dvh w-full flex flex-col justify-between p-4 sm:p-6 lg:p-10">
      <div className="max-w-5xl w-full mx-auto space-y-6">
        {/* Top Security Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400 shadow-lg">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-100">
                Security Control Area
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 mt-0.5">
                <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                <span>{runtime === 'apk' ? 'Native Android APK' : 'Protected Web Console'}</span>
                <span className="text-zinc-600">·</span>
                <span className="sc-mono text-zinc-300">Unit #{cameraRoomId}</span>
                {nativeCaps?.appVersionName && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="sc-mono text-emerald-300">
                      v{nativeCaps.appVersionName}
                      {nativeCaps.appVersionCode ? ` (${nativeCaps.appVersionCode})` : ''}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRelayModalOpen(true)}
              className="px-3.5 py-2 rounded-xl sc-card hover:border-amber-500/45 text-xs font-semibold text-amber-300 flex items-center gap-1.5"
            >
              <Server className="w-3.5 h-3.5" /> Relay &amp; Network
            </button>
            <button
              type="button"
              onClick={onChangePin}
              className="px-3.5 py-2 rounded-xl sc-card hover:border-white/25 text-xs font-semibold text-zinc-200 flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5 text-amber-400" /> Change PIN
            </button>
            <button
              type="button"
              onClick={onLockToClock}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-xs font-bold text-zinc-950 flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5" /> Return to Clock
            </button>
          </div>
        </header>

        {/* Primary Two Device Role Profiles */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => onSelectProfile('camera')}
            className="text-left rounded-2xl sc-card hover:border-amber-500/60 p-6 transition-all group flex flex-col justify-between gap-6 relative overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400">
                <Camera className="w-6 h-6" />
              </div>
              {isCameraActive ? (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 animate-pulse" />
                  {isCameraRecording ? 'ACTIVE · REC' : 'ACTIVE STANDBY'}
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-lg sc-well text-zinc-400 text-[11px] font-semibold">
                  Standalone + Paired
                </span>
              )}
            </div>

            <div>
              <h2 className="text-lg font-bold text-zinc-100 group-hover:text-amber-300 transition-colors flex items-center justify-between">
                <span>Camera Device Profile</span>
                <ChevronRight className="w-5 h-5 text-zinc-500 group-hover:text-amber-400 group-hover:translate-x-0.5 transition-all" />
              </h2>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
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
              <span className="px-2.5 py-1 rounded-lg sc-well text-zinc-300 text-[11px] font-semibold sc-mono">
                {connectedCamerasCount}/{pairedCamerasCount} Online
              </span>
            </div>

            <div>
              <h2 className="text-lg font-bold text-zinc-100 group-hover:text-emerald-300 transition-colors flex items-center justify-between">
                <span>Monitor Controller Profile</span>
                <ChevronRight className="w-5 h-5 text-zinc-500 group-hover:text-emerald-400 group-hover:translate-x-0.5 transition-all" />
              </h2>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                Always-on-screen multi-camera live grid, instant remote hardware controls, persistent camera policy updates, live Device Health inspection, and remote Camera Vault control.
              </p>
            </div>
          </button>
        </section>

        {/* Secondary Actions: Vault, Backup Keyring, Relay Status / Install */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onSelectProfile('vault')}
            className="p-4 rounded-2xl sc-panel hover:border-amber-500/45 flex items-center justify-between transition-all"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <FolderLock className="w-5 h-5" />
              </div>
              <div className="text-left">
                <div className="text-sm font-bold text-zinc-100">Evidence Vault</div>
                <div className="text-xs text-zinc-400">
                  Play clips, snapshots &amp; locked evidence
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-500" />
          </button>

          <div className="p-4 rounded-2xl sc-panel flex flex-col justify-between gap-2.5">
            <div>
              <div className="text-sm font-bold text-zinc-100">Full App Backup &amp; Restore</div>
              <div className="text-[11px] text-zinc-400 leading-snug mt-0.5">
                Saves paired devices, PIN, settings &amp; Vault media. Future signed APKs update
                in-place without uninstalling.
              </div>
              <label className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeVaultMedia}
                  onChange={(e) => setIncludeVaultMedia(e.target.checked)}
                  className="accent-amber-500 rounded"
                />
                <span>Include Vault clips &amp; snapshots</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void downloadBackup()}
                className="flex-1 py-1.5 px-2.5 rounded-lg sc-card text-[11px] font-semibold text-amber-300 flex items-center justify-center gap-1 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" /> {backupBusy ? 'Working...' : 'Export'}
              </button>
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 py-1.5 px-2.5 rounded-lg sc-card text-[11px] font-semibold text-emerald-300 flex items-center justify-center gap-1 disabled:opacity-50"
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

            <div className="flex items-center justify-between gap-2 text-[10px]">
              <button
                type="button"
                onClick={() => void handleCopyKeys()}
                className="text-zinc-400 hover:text-amber-300 inline-flex items-center gap-1"
              >
                {keysCopied ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{keysCopied ? 'Keys Copied' : 'Copy Keys Text'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPasteMode((v) => !v)}
                className="text-zinc-400 hover:text-emerald-300"
              >
                {pasteMode ? 'Hide Paste Box' : 'Paste Backup JSON'}
              </button>
            </div>

            {pasteMode && (
              <div className="space-y-1.5 pt-1">
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={2}
                  placeholder="Paste exported JSON backup text here..."
                  className="w-full rounded-lg sc-well px-2.5 py-1.5 text-[11px] text-zinc-200 sc-mono"
                />
                <button
                  type="button"
                  disabled={!pasteText.trim() || backupBusy}
                  onClick={() => void applyImportedText(pasteText)}
                  className="w-full py-1.5 rounded-lg bg-emerald-500 text-zinc-950 text-[11px] font-bold disabled:opacity-45"
                >
                  Apply Pasted Backup
                </button>
              </div>
            )}

            {keyringMsg && <div className="text-[11px] text-amber-300 leading-snug">{keyringMsg}</div>}
          </div>

          <div className="p-4 rounded-2xl sc-panel flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-bold text-zinc-100">
                {runtime === 'apk' ? 'Active Relay Endpoint' : 'Install App'}
              </div>
              <div className="text-xs text-zinc-400 truncate sc-mono">
                {runtime === 'apk'
                  ? resolveRelayHttpBase()
                  : 'Install fullscreen stealth clock'}
              </div>
            </div>
            {runtime !== 'apk' && <PWAInstallButton />}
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
