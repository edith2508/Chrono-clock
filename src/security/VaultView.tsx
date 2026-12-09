import React, {useEffect, useMemo, useState} from 'react';
import {
  ArrowLeft,
  CloudDownload,
  Download,
  Film,
  HardDrive,
  Image as ImageIcon,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {VaultMediaItem} from '../core/types';
import {deleteVaultItem, listVaultItems, toggleVaultItemLock} from '../core/vaultDb';

interface VaultViewProps {
  embedded?: boolean;
  onBack?: () => void;
  // Optional Remote Camera Vault controls when accessed from Monitor!
  remoteCamera?: {
    roomId: string;
    cameraLabel: string;
    items: Array<Omit<VaultMediaItem, 'blob'>>;
    transfers: Record<string, {progress: number; loading: boolean}>;
    onRefresh: () => void;
    onToggleRemoteLock: (itemId: string) => void;
    onDeleteRemote: (itemId: string) => void;
    onPullRemote: (itemId: string) => Promise<VaultMediaItem | null>;
  };
  refreshToken?: number;
}

function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export const VaultView: React.FC<VaultViewProps> = ({
  embedded = false,
  onBack,
  remoteCamera,
  refreshToken = 0,
}) => {
  const [scope, setScope] = useState<'local' | 'remote'>(remoteCamera ? 'remote' : 'local');
  const [localItems, setLocalItems] = useState<VaultMediaItem[]>([]);
  const [filterKind, setFilterKind] = useState<'all' | 'clip' | 'snapshot' | 'theft_evidence'>('all');
  const [previewItem, setPreviewItem] = useState<VaultMediaItem | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const loadLocal = async () => {
    const items = await listVaultItems();
    setLocalItems(items);
  };

  useEffect(() => {
    void loadLocal();
  }, [refreshToken]);

  useEffect(() => {
    if (!remoteCamera && scope === 'remote') setScope('local');
  }, [remoteCamera, scope]);

  useEffect(() => {
    if (!previewItem) {
      setPreviewUrl(null);
      return;
    }
    if (previewItem.blob) {
      const url = URL.createObjectURL(previewItem.blob);
      setPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    if (previewItem.dataUrl) {
      setPreviewUrl(previewItem.dataUrl);
    }
    return undefined;
  }, [previewItem]);

  const activeItems = useMemo(() => {
    const src = scope === 'remote' && remoteCamera ? remoteCamera.items : localItems;
    return filterKind === 'all' ? src : src.filter((i) => i.kind === filterKind);
  }, [filterKind, localItems, remoteCamera, scope]);

  const triggerDownload = (item: VaultMediaItem) => {
    const url = item.blob ? URL.createObjectURL(item.blob) : item.dataUrl;
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    const ext = item.mimeType.includes('image') ? 'jpg' : 'webm';
    a.download = `ChronoCam_${item.kind}_${new Date(item.timestamp).toISOString().replace(/[:.]/g, '-')}.${ext}`;
    a.click();
    if (item.blob) window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  return (
    <div className={embedded ? 'space-y-4' : 'sec-cmd min-h-dvh p-4 sm:p-6 max-w-6xl mx-auto space-y-5'}>
      {!embedded && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="p-2.5 rounded-xl sc-card text-slate-300 hover:text-white"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h1 className="text-lg font-bold text-slate-100">Evidence Vault</h1>
              <p className="text-xs text-slate-400">
                Recorded clips, mid-recording snapshots, and locked anti-theft evidence.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadLocal()}
            className="px-3.5 py-2 rounded-xl sc-card text-xs font-semibold text-sky-300 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh Vault
          </button>
        </div>
      )}

      {/* Source Switcher when accessed inside Monitor Controller */}
      {remoteCamera && (
        <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl sc-panel">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setScope('remote');
                remoteCamera.onRefresh();
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                scope === 'remote'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <CloudDownload className="w-3.5 h-3.5" /> Camera Vault ({remoteCamera.cameraLabel})
            </button>
            <button
              type="button"
              onClick={() => {
                setScope('local');
                void loadLocal();
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                scope === 'local'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" /> Monitor Local Vault ({localItems.length})
            </button>
          </div>
          {scope === 'remote' && (
            <button
              type="button"
              onClick={remoteCamera.onRefresh}
              className="px-2.5 py-1.5 rounded-lg sc-well text-[11px] font-semibold text-sky-300 flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> Sync Camera Files
            </button>
          )}
        </div>
      )}

      {/* Kind Filters */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            {id: 'all', label: 'All Media'},
            {id: 'clip', label: 'Video Clips'},
            {id: 'snapshot', label: 'Snapshots'},
            {id: 'theft_evidence', label: 'Anti-Theft Locked'},
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilterKind(f.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              filterKind === f.id
                ? 'bg-sky-500/20 border border-sky-400/50 text-sky-300'
                : 'sc-well text-slate-400 hover:text-slate-200'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Vault Grid */}
      {activeItems.length === 0 ? (
        <div className="p-10 rounded-2xl sc-panel text-center space-y-2">
          <div className="text-sm font-semibold text-slate-300">
            {scope === 'remote' ? 'No recordings on this Camera yet' : 'Your Evidence Vault is empty'}
          </div>
          <p className="text-xs text-slate-500">
            {scope === 'remote'
              ? 'Motion triggers, snapshots, or remote recordings on Camera will appear here for remote management.'
              : 'Snapshots and recordings saved on this device appear here automatically.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {activeItems.map((item) => {
            const transfer = scope === 'remote' ? remoteCamera?.transfers[item.id] : undefined;
            const thumb = item.thumbnailDataUrl || (item as VaultMediaItem).dataUrl;
            const isTheft = item.kind === 'theft_evidence';
            return (
              <div
                key={item.id}
                className="rounded-xl sc-card overflow-hidden flex flex-col justify-between"
              >
                <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={item.kind}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-slate-600 flex flex-col items-center gap-1">
                      {item.kind === 'snapshot' ? (
                        <ImageIcon className="w-6 h-6" />
                      ) : (
                        <Film className="w-6 h-6" />
                      )}
                      <span className="text-[10px]">No Preview Frame</span>
                    </div>
                  )}

                  <div className="absolute top-2 left-2 flex items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                        isTheft
                          ? 'bg-rose-600/90 text-white'
                          : item.kind === 'snapshot'
                            ? 'bg-sky-500/85 text-slate-950'
                            : 'bg-slate-900/85 text-slate-200 border border-slate-700'
                      }`}
                    >
                      {isTheft ? 'Theft Locked' : item.trigger}
                    </span>
                    {item.locked && (
                      <span className="p-1 rounded-md bg-amber-500/90 text-slate-950">
                        <Lock className="w-3 h-3" />
                      </span>
                    )}
                  </div>

                  {item.durationSec !== undefined && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[10px] sc-mono text-slate-200">
                      {item.durationSec}s
                    </span>
                  )}

                  {transfer?.loading && (
                    <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center p-4">
                      <div className="text-xs font-bold text-sky-300 sc-mono mb-1.5">
                        Pulling {transfer.progress}%
                      </div>
                      <div className="w-full max-w-[140px] h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-sky-400 transition-all"
                          style={{width: `${transfer.progress}%`}}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="p-3 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {item.cameraLabel}
                      </div>
                      <div className="text-[11px] text-slate-400 sc-mono">
                        {new Date(item.timestamp).toLocaleString()} · {formatBytes(item.sizeBytes)}
                      </div>
                    </div>
                  </div>
                  {item.note && (
                    <div className="text-[11px] text-slate-400 line-clamp-1">{item.note}</div>
                  )}

                  {/* Actions Bar (Remote Camera Control vs Local Control) */}
                  <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800/80">
                    {scope === 'remote' && remoteCamera ? (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            const fetched = await remoteCamera.onPullRemote(item.id);
                            if (fetched) {
                              setPreviewItem(fetched);
                              void loadLocal();
                            }
                          }}
                          className="flex-1 py-1.5 px-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-300 text-[11px] font-semibold flex items-center justify-center gap-1"
                        >
                          <CloudDownload className="w-3.5 h-3.5" /> Pull &amp; Play
                        </button>
                        <button
                          type="button"
                          onClick={() => remoteCamera.onToggleRemoteLock(item.id)}
                          title={item.locked ? 'Unlock file on Camera' : 'Protect file on Camera'}
                          className={`p-1.5 rounded-lg border text-xs ${
                            item.locked
                              ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                              : 'sc-well text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {item.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => remoteCamera.onDeleteRemote(item.id)}
                          title="Delete file from Camera storage"
                          className="p-1.5 rounded-lg sc-well text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item as VaultMediaItem)}
                          className="flex-1 py-1.5 px-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-300 text-[11px] font-semibold flex items-center justify-center gap-1"
                        >
                          <Play className="w-3.5 h-3.5" /> Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerDownload(item as VaultMediaItem)}
                          title="Export to device"
                          className="p-1.5 rounded-lg sc-well text-slate-300 hover:text-white"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await toggleVaultItemLock(item.id);
                            await loadLocal();
                          }}
                          title={item.locked ? 'Unlock' : 'Lock against auto-prune'}
                          className={`p-1.5 rounded-lg border ${
                            item.locked
                              ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                              : 'sc-well text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {item.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteVaultItem(item.id);
                            await loadLocal();
                          }}
                          className="p-1.5 rounded-lg sc-well text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Playback / Lightbox Modal */}
      {previewItem && previewUrl && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded-2xl sc-card overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                {previewItem.kind === 'theft_evidence' && (
                  <ShieldAlert className="w-4 h-4 text-rose-400" />
                )}
                <span className="text-sm font-bold text-slate-100">
                  {previewItem.cameraLabel} · {new Date(previewItem.timestamp).toLocaleString()}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg sc-well text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[70vh]">
              {previewItem.mimeType.startsWith('image/') ? (
                <img src={previewUrl} alt="Captured evidence" className="max-h-[70vh] object-contain" />
              ) : (
                <video src={previewUrl} controls autoPlay className="w-full max-h-[70vh]" />
              )}
            </div>
            <div className="flex items-center justify-between px-4 py-3 bg-slate-950/60">
              <span className="text-xs text-slate-400">{previewItem.note}</span>
              <button
                type="button"
                onClick={() => triggerDownload(previewItem)}
                className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Save Copy
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
