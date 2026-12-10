import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CloudDownload,
  Download,
  Film,
  HardDrive,
  Image as ImageIcon,
  Lock,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {VaultMediaItem} from '../core/types';
import {canBrowserPlayVideoMime} from '../core/mediaPipeline';
import {deleteVaultItem, listVaultItems, toggleVaultItemLock} from '../core/vaultDb';

interface VaultViewProps {
  embedded?: boolean;
  onBack?: () => void;
  remoteCamera?: {
    roomId: string;
    cameraLabel: string;
    items: Array<Omit<VaultMediaItem, 'blob'>>;
    transfers: Record<string, {progress: number; loading: boolean}>;
    autoSyncProtected?: boolean;
    onToggleAutoSyncProtected?: (next: boolean) => void;
    onRefresh: () => void;
    onToggleRemoteLock: (itemId: string) => void;
    onDeleteRemote: (itemId: string) => void;
    onPullRemote: (itemId: string) => Promise<VaultMediaItem | null>;
    onCancelPull?: (itemId: string) => void;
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
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<VaultMediaItem | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [videoPlaybackError, setVideoPlaybackError] = useState(false);
  const [batchSync, setBatchSync] = useState<{
    active: boolean;
    done: number;
    total: number;
    currentItemId: string | null;
  }>({active: false, done: 0, total: 0, currentItemId: null});
  const batchCancelRef = useRef(false);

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
    setVideoPlaybackError(false);
  }, [previewItem?.id]);

  useEffect(() => {
    if (!previewItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewItem(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewItem]);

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

  const syncedByOriginId = useMemo(() => {
    const map = new Map<string, VaultMediaItem>();
    for (const item of localItems) {
      if (item.originItemId) {
        map.set(item.originItemId, item);
      } else if (item.id.startsWith('remote_')) {
        map.set(item.id.slice(7), item);
      }
    }
    return map;
  }, [localItems]);

  const unsyncedRemoteItems = useMemo(() => {
    if (!remoteCamera) return [];
    return remoteCamera.items.filter((it) => !syncedByOriginId.has(it.id));
  }, [remoteCamera, syncedByOriginId]);

  const scopedSource = useMemo(() => {
    return scope === 'remote' && remoteCamera ? remoteCamera.items : localItems;
  }, [localItems, remoteCamera, scope]);

  const totalScopeBytes = useMemo(
    () => scopedSource.reduce((acc, item) => acc + (item.sizeBytes || 0), 0),
    [scopedSource]
  );

  const activeItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedSource.filter((i) => {
      if (filterKind !== 'all' && i.kind !== filterKind) return false;
      if (!q) return true;
      return (
        i.cameraLabel.toLowerCase().includes(q) ||
        (i.note && i.note.toLowerCase().includes(q)) ||
        i.trigger.toLowerCase().includes(q) ||
        i.kind.toLowerCase().includes(q)
      );
    });
  }, [filterKind, scopedSource, searchQuery]);

  const startBatchSync = async () => {
    if (!remoteCamera || batchSync.active || unsyncedRemoteItems.length === 0) return;
    batchCancelRef.current = false;
    const queue = [...unsyncedRemoteItems];
    setBatchSync({active: true, done: 0, total: queue.length, currentItemId: queue[0]?.id ?? null});
    let completed = 0;
    for (const item of queue) {
      if (batchCancelRef.current) break;
      setBatchSync({active: true, done: completed, total: queue.length, currentItemId: item.id});
      await remoteCamera.onPullRemote(item.id);
      if (batchCancelRef.current) break;
      completed += 1;
      await loadLocal();
    }
    setBatchSync({active: false, done: 0, total: 0, currentItemId: null});
  };

  const stopBatchSync = () => {
    batchCancelRef.current = true;
    if (batchSync.currentItemId && remoteCamera?.onCancelPull) {
      remoteCamera.onCancelPull(batchSync.currentItemId);
    }
    setBatchSync({active: false, done: 0, total: 0, currentItemId: null});
  };

  const triggerDownload = (item: VaultMediaItem) => {
    const url = item.blob ? URL.createObjectURL(item.blob) : item.dataUrl;
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    const ext = item.mimeType.includes('image')
      ? 'jpg'
      : item.mimeType.includes('mp4')
        ? 'mp4'
        : 'webm';
    a.download = `ChronoCam_${item.kind}_${new Date(item.timestamp).toISOString().replace(/[:.]/g, '-')}.${ext}`;
    a.click();
    if (item.blob) window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const previewPlayable = previewItem ? canBrowserPlayVideoMime(previewItem.mimeType) : true;

  return (
    <div className={embedded ? 'space-y-4' : 'sec-cmd min-h-dvh p-4 sm:p-6 max-w-6xl mx-auto space-y-5'}>
      {!embedded && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="p-2.5 rounded-xl sc-card text-zinc-300 hover:text-white"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h1 className="text-lg font-bold text-zinc-100">Evidence Vault</h1>
              <p className="text-xs text-zinc-400">
                Recorded clips, mid-recording snapshots, and locked anti-theft evidence.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadLocal()}
            className="px-3.5 py-2 rounded-xl sc-card text-xs font-semibold text-amber-300 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh Vault
          </button>
        </div>
      )}

      {remoteCamera && (
        <div className="p-2.5 rounded-xl sc-panel space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setScope('remote');
                  setConfirmDeleteId(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  scope === 'remote'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <CloudDownload className="w-3.5 h-3.5" /> Camera ({remoteCamera.items.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setScope('local');
                  setConfirmDeleteId(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  scope === 'local'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <HardDrive className="w-3.5 h-3.5" /> Monitor ({localItems.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {scope === 'remote' && (
                <>
                  {batchSync.active ? (
                    <button
                      type="button"
                      onClick={stopBatchSync}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600/90 text-white text-[11px] font-bold flex items-center gap-1.5"
                    >
                      <X className="w-3 h-3" /> Stop Sync ({batchSync.done}/{batchSync.total})
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={unsyncedRemoteItems.length === 0}
                      onClick={() => void startBatchSync()}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
                        unsyncedRemoteItems.length === 0
                          ? 'sc-well text-emerald-300 opacity-85 cursor-default'
                          : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
                      }`}
                    >
                      {unsyncedRemoteItems.length === 0 ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" /> All Synced
                        </>
                      ) : (
                        <>
                          <CloudDownload className="w-3 h-3" /> Sync All ({unsyncedRemoteItems.length})
                        </>
                      )}
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  if (scope === 'remote') remoteCamera.onRefresh();
                  else void loadLocal();
                }}
                className="px-2.5 py-1.5 rounded-lg sc-well text-[11px] font-semibold text-amber-300 flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>
          </div>

          {scope === 'remote' && remoteCamera.onToggleAutoSyncProtected && (
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10 text-[11px]">
              <span className="text-zinc-400 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                Auto-Sync Anti-Theft &amp; Locked files wirelessly when linked
              </span>
              <button
                type="button"
                onClick={() =>
                  remoteCamera.onToggleAutoSyncProtected?.(!remoteCamera.autoSyncProtected)
                }
                className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                  remoteCamera.autoSyncProtected
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'sc-well text-zinc-400'
                }`}
              >
                {remoteCamera.autoSyncProtected ? 'Auto-Sync ON' : 'Auto-Sync OFF'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Search, Filter & Storage Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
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
                  ? 'bg-amber-500/20 border border-amber-500/50 text-amber-300'
                  : 'sc-well text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-52">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter clips, label, notes..."
              className="w-full pl-8 pr-7 py-1.5 rounded-lg sc-well text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                aria-label="Clear filter"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span className="text-[11px] sc-mono text-zinc-400 whitespace-nowrap shrink-0 tabular-nums">
            {scopedSource.length} · {formatBytes(totalScopeBytes)}
          </span>
        </div>
      </div>

      {activeItems.length === 0 ? (
        <div className="p-10 rounded-2xl sc-panel text-center space-y-2">
          <div className="text-sm font-semibold text-zinc-300">
            {searchQuery
              ? 'No matching vault entries'
              : scope === 'remote'
                ? 'No recordings on this Camera yet'
                : 'Your Evidence Vault is empty'}
          </div>
          <p className="text-xs text-zinc-500">
            {searchQuery
              ? 'Try clearing your filter query or changing media type.'
              : scope === 'remote'
                ? 'Motion triggers, snapshots, or recordings on Camera appear here for remote sync.'
                : 'Snapshots and recordings saved on this device appear here automatically.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {activeItems.map((item) => {
            const transfer = scope === 'remote' ? remoteCamera?.transfers[item.id] : undefined;
            const localSyncedCopy = scope === 'remote' ? syncedByOriginId.get(item.id) : undefined;
            const thumb = item.thumbnailDataUrl || (item as VaultMediaItem).dataUrl;
            const isTheft = item.kind === 'theft_evidence';
            const confirmingDel = confirmDeleteId === item.id;
            return (
              <div
                key={item.id}
                className="rounded-xl sc-card overflow-hidden flex flex-col justify-between"
              >
                <div className="relative aspect-video bg-[#06080b] flex items-center justify-center overflow-hidden">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={item.kind}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-zinc-600 flex flex-col items-center gap-1">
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
                            ? 'bg-amber-500/90 text-zinc-950'
                            : 'bg-zinc-900/90 text-zinc-200 border border-zinc-700'
                      }`}
                    >
                      {isTheft ? 'Theft Locked' : item.trigger}
                    </span>
                    {item.locked && (
                      <span className="p-1 rounded-md bg-amber-500/90 text-zinc-950">
                        <Lock className="w-3 h-3" />
                      </span>
                    )}
                    {localSyncedCopy && (
                      <span className="px-1.5 py-0.5 rounded-md bg-emerald-600/90 text-white text-[10px] font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-2.5 h-2.5" /> Synced
                      </span>
                    )}
                  </div>

                  {item.durationSec !== undefined && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[10px] sc-mono text-zinc-200 tabular-nums">
                      {item.durationSec}s
                    </span>
                  )}

                  {transfer?.loading && (
                    <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center p-4 gap-2">
                      <div className="text-xs font-bold text-amber-300 sc-mono">
                        Syncing {transfer.progress}%
                      </div>
                      <div className="w-full max-w-[150px] h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                        <div
                          className="h-full bg-amber-400 transition-all"
                          style={{width: `${transfer.progress}%`}}
                        />
                      </div>
                      {remoteCamera?.onCancelPull && (
                        <button
                          type="button"
                          onClick={() => remoteCamera.onCancelPull?.(item.id)}
                          className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-white/15 text-[10px] font-semibold text-zinc-300 hover:text-white"
                        >
                          Cancel Sync
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="p-3 space-y-2.5">
                  <div>
                    <div className="text-xs font-semibold text-zinc-100 truncate">
                      {item.cameraLabel}
                    </div>
                    <div className="text-[11px] text-zinc-400 sc-mono tabular-nums">
                      {new Date(item.timestamp).toLocaleString()} · {formatBytes(item.sizeBytes)}
                    </div>
                  </div>
                  {item.note && (
                    <div className="text-[11px] text-zinc-400 line-clamp-1">{item.note}</div>
                  )}

                  <div className="flex items-center gap-1.5 pt-1 border-t border-white/10">
                    {scope === 'remote' && remoteCamera ? (
                      confirmingDel ? (
                        <div className="flex-1 flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              remoteCamera.onDeleteRemote(item.id);
                            }}
                            className="flex-1 py-2 rounded-lg bg-rose-600 text-white text-[11px] font-bold"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-3 py-2 rounded-lg sc-well text-[11px] text-zinc-300"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          {localSyncedCopy ? (
                            <button
                              type="button"
                              onClick={() => setPreviewItem(localSyncedCopy)}
                              className="flex-1 py-2 px-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[11px] font-semibold flex items-center justify-center gap-1"
                            >
                              <Play className="w-3.5 h-3.5" /> Play Synced
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(transfer?.loading)}
                              onClick={async () => {
                                const fetched = await remoteCamera.onPullRemote(item.id);
                                if (fetched) {
                                  setPreviewItem(fetched);
                                  void loadLocal();
                                }
                              }}
                              className="flex-1 py-2 px-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 disabled:opacity-50 text-amber-300 text-[11px] font-semibold flex items-center justify-center gap-1"
                            >
                              <CloudDownload className="w-3.5 h-3.5" /> Sync &amp; Play
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => remoteCamera.onToggleRemoteLock(item.id)}
                            title={item.locked ? 'Unlock file on Camera' : 'Protect file on Camera'}
                            className={`p-2 rounded-lg border text-xs ${
                              item.locked
                                ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                                : 'sc-well text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {item.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            title="Delete file from Camera storage"
                            className="p-2 rounded-lg sc-well text-zinc-400 hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )
                    ) : confirmingDel ? (
                      <div className="flex-1 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            setConfirmDeleteId(null);
                            await deleteVaultItem(item.id);
                            await loadLocal();
                          }}
                          className="flex-1 py-2 rounded-lg bg-rose-600 text-white text-[11px] font-bold"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-3 py-2 rounded-lg sc-well text-[11px] text-zinc-300"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item as VaultMediaItem)}
                          className="flex-1 py-2 px-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-[11px] font-semibold flex items-center justify-center gap-1"
                        >
                          <Play className="w-3.5 h-3.5" /> Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerDownload(item as VaultMediaItem)}
                          title="Export to device"
                          className="p-2 rounded-lg sc-well text-zinc-300 hover:text-white"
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
                          className={`p-2 rounded-lg border ${
                            item.locked
                              ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                              : 'sc-well text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {item.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          title="Delete permanently"
                          className="p-2 rounded-lg sc-well text-zinc-400 hover:text-rose-400"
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

      {previewItem && previewUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewItem(null);
          }}
        >
          <div className="w-full max-w-3xl rounded-2xl sc-card overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <div className="flex items-center gap-2 min-w-0">
                {previewItem.kind === 'theft_evidence' && (
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span className="text-sm font-bold text-zinc-100 truncate">
                  {previewItem.cameraLabel} · {new Date(previewItem.timestamp).toLocaleString()}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-2 rounded-lg sc-well text-zinc-400 hover:text-white shrink-0"
                aria-label="Close Preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex flex-col items-center justify-center max-h-[70vh] overflow-y-auto p-2">
              {previewItem.mimeType.startsWith('image/') ? (
                <img src={previewUrl} alt="Captured evidence" className="max-h-[58vh] object-contain" />
              ) : !previewPlayable || videoPlaybackError ? (
                <div className="p-6 text-center space-y-2.5 max-w-md">
                  <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
                  <div className="text-sm font-bold text-zinc-100">
                    Video Codec Unsupported in This Browser ({previewItem.mimeType})
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Apple Safari/iOS cannot play WebM recordings directly inside the browser. Tap{' '}
                    <strong className="text-amber-300">Save Copy</strong> below to download and view in VLC or a Chromium/Firefox browser.
                  </p>
                </div>
              ) : (
                <video
                  src={previewUrl}
                  controls
                  autoPlay
                  playsInline
                  onError={() => setVideoPlaybackError(true)}
                  className="w-full max-h-[58vh]"
                />
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#06080b]">
              <span className="text-xs text-zinc-400 truncate max-w-md">{previewItem.note}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await toggleVaultItemLock(previewItem.id);
                    setPreviewItem((cur) => (cur ? {...cur, locked: !cur.locked} : cur));
                    await loadLocal();
                  }}
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${
                    previewItem.locked
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                      : 'sc-well text-zinc-300 hover:text-white'
                  }`}
                >
                  {previewItem.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  {previewItem.locked ? 'Locked' : 'Protect'}
                </button>
                <button
                  type="button"
                  onClick={() => triggerDownload(previewItem)}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Save Copy
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
