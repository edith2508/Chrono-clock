import React, { useState, useEffect } from 'react';
import { SavedRecording } from '../types';
import { getAllRecordings, deleteRecording, clearAllRecordings } from '../services/storage';
import { downloadRecording } from '../services/recorder';
import {
  Film,
  Camera,
  Download,
  Trash2,
  ArrowLeft,
  Lock,
  Play,
  X,
  HardDrive,
  Calendar,
} from 'lucide-react';

interface RecordingsVaultProps {
  onBackToHub: () => void;
  onLockToClock: () => void;
}

export const RecordingsVault: React.FC<RecordingsVaultProps> = ({
  onBackToHub,
  onLockToClock,
}) => {
  const [recordings, setRecordings] = useState<SavedRecording[]>([]);
  const [filter, setFilter] = useState<'all' | 'video' | 'snapshot'>('all');
  const [activeMedia, setActiveMedia] = useState<SavedRecording | null>(null);
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);

  useEffect(() => {
    loadRecordings();
  }, []);

  const loadRecordings = async () => {
    const list = await getAllRecordings();
    setRecordings(list);
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('Delete this recording?')) {
      await deleteRecording(id);
      loadRecordings();
      if (activeMedia?.id === id) {
        closeMediaModal();
      }
    }
  };

  const handleClearAll = async () => {
    if (confirm('Clear all recordings from this device?')) {
      await clearAllRecordings();
      loadRecordings();
      closeMediaModal();
    }
  };

  const openMediaModal = (item: SavedRecording) => {
    setActiveMedia(item);
    if (item.type === 'video' && item.blob) {
      const url = URL.createObjectURL(item.blob);
      setActiveVideoUrl(url);
    }
  };

  const closeMediaModal = () => {
    if (activeVideoUrl) {
      URL.revokeObjectURL(activeVideoUrl);
      setActiveVideoUrl(null);
    }
    setActiveMedia(null);
  };

  const filtered = recordings.filter((r) => {
    if (filter === 'video') return r.type === 'video';
    if (filter === 'snapshot') return r.type === 'snapshot';
    return true;
  });

  const totalBytes = recordings.reduce((acc, curr) => acc + (curr.sizeBytes || 0), 0);
  const totalMB = (totalBytes / (1024 * 1024)).toFixed(2);

  return (
    <div className="min-h-screen w-full bg-black text-zinc-100 flex flex-col p-4 md:p-8 max-w-5xl mx-auto">
      {/* Top Header */}
      <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80 mb-6">
        <div className="flex items-center gap-3">
          <button
            onClick={onBackToHub}
            className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white transition"
            title="Back to Operations Hub"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-base font-semibold text-white flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-amber-500" />
              On-Device Security Vault
            </h1>
            <p className="text-xs text-zinc-400">
              {recordings.length} items ({totalMB} MB stored locally)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {recordings.length > 0 && (
            <button
              onClick={handleClearAll}
              className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-medium text-red-400 hover:bg-red-950/40 hover:border-red-800 transition"
            >
              Clear Vault
            </button>
          )}
          <button
            onClick={onLockToClock}
            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
          >
            <Lock className="w-3.5 h-3.5 text-amber-400" />
            Lock to Clock
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 mb-6">
        <button
          onClick={() => setFilter('all')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
            filter === 'all'
              ? 'bg-amber-500 text-black'
              : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
          }`}
        >
          All Items ({recordings.length})
        </button>
        <button
          onClick={() => setFilter('video')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
            filter === 'video'
              ? 'bg-amber-500 text-black'
              : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
          }`}
        >
          Videos ({recordings.filter((r) => r.type === 'video').length})
        </button>
        <button
          onClick={() => setFilter('snapshot')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
            filter === 'snapshot'
              ? 'bg-amber-500 text-black'
              : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
          }`}
        >
          Snapshots ({recordings.filter((r) => r.type === 'snapshot').length})
        </button>
      </div>

      {/* Grid of Recordings */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        {filtered.map((item) => (
          <div
            key={item.id}
            onClick={() => openMediaModal(item)}
            className="group cursor-pointer rounded-2xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 p-3.5 flex flex-col justify-between transition-all hover:bg-zinc-900/50 shadow-md"
          >
            <div className="aspect-video rounded-xl bg-zinc-900 border border-zinc-800 overflow-hidden mb-3 relative flex items-center justify-center">
              {item.type === 'snapshot' && item.dataUrl ? (
                <img
                  src={item.dataUrl}
                  alt="Snapshot"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-zinc-600">
                  <Film className="w-8 h-8 mb-1 text-zinc-500" />
                  <span className="text-[10px] font-mono text-zinc-400">
                    {item.durationSec !== undefined
                      ? `${Math.floor(item.durationSec / 60)}:${String(item.durationSec % 60).padStart(2, '0')}`
                      : 'Video'}
                  </span>
                  <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <Play className="w-8 h-8 text-amber-400 fill-current" />
                  </div>
                </div>
              )}

              <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 backdrop-blur-md text-[10px] font-mono uppercase text-zinc-300">
                {item.type}
              </span>
            </div>

            <div>
              <div className="text-xs font-medium text-zinc-200 truncate mb-1">
                {item.filename}
              </div>
              <div className="flex items-center justify-between text-[11px] text-zinc-500 font-mono">
                <span className="flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  {new Date(item.timestamp).toLocaleDateString()} {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
                <span>{(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB</span>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 mt-3 border-t border-zinc-900">
              <span className="text-[10px] text-zinc-600 capitalize">
                Source: {item.source === 'camera_local' ? 'On-Phone' : 'Remote'}
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    downloadRecording(item);
                  }}
                  className="p-1.5 rounded-lg bg-zinc-900 text-zinc-300 hover:text-white hover:bg-zinc-800 transition"
                  title="Download File"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={(e) => handleDelete(item.id, e)}
                  className="p-1.5 rounded-lg bg-zinc-900 text-zinc-500 hover:text-red-400 hover:bg-red-950/40 transition"
                  title="Delete Recording"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="col-span-full text-center py-16 text-zinc-600 text-xs">
            No recordings found in vault.
          </div>
        )}
      </div>

      {/* Media Playback / Preview Modal */}
      {activeMedia && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4 animate-in fade-in">
          <div className="w-full max-w-2xl rounded-2xl bg-zinc-950 border border-zinc-800 p-5 shadow-2xl">
            <div className="flex justify-between items-center mb-3">
              <h3 className="text-sm font-semibold text-white truncate max-w-md">
                {activeMedia.filename}
              </h3>
              <button onClick={closeMediaModal} className="text-zinc-500 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="aspect-video rounded-xl bg-black border border-zinc-800 overflow-hidden mb-4 flex items-center justify-center">
              {activeMedia.type === 'video' && activeVideoUrl ? (
                <video
                  src={activeVideoUrl}
                  controls
                  autoPlay
                  className="w-full h-full object-contain"
                />
              ) : activeMedia.dataUrl ? (
                <img
                  src={activeMedia.dataUrl}
                  alt="Snapshot"
                  className="w-full h-full object-contain"
                />
              ) : null}
            </div>

            <div className="flex justify-between items-center text-xs text-zinc-400">
              <span>
                Recorded {new Date(activeMedia.timestamp).toLocaleString()} ({(activeMedia.sizeBytes / (1024 * 1024)).toFixed(2)} MB)
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => downloadRecording(activeMedia)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-black font-semibold text-xs hover:bg-amber-400"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download File
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
