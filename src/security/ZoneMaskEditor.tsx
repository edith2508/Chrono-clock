import React, {useEffect, useRef, useState} from 'react';
import {EyeOff, Plus, Scan, Trash2, X} from 'lucide-react';
import {NormalizedBox} from '../core/types';

interface ZoneMaskEditorProps {
  motionZones: NormalizedBox[];
  privacyMasks: NormalizedBox[];
  stream: MediaStream | null;
  onSave: (zones: NormalizedBox[], masks: NormalizedBox[]) => void;
  onClose: () => void;
}

export const ZoneMaskEditor: React.FC<ZoneMaskEditorProps> = ({
  motionZones,
  privacyMasks,
  stream,
  onSave,
  onClose,
}) => {
  const [zones, setZones] = useState<NormalizedBox[]>(() => [...motionZones]);
  const [masks, setMasks] = useState<NormalizedBox[]>(() => [...privacyMasks]);
  const [drawKind, setDrawKind] = useState<'zone' | 'mask'>('zone');
  const [draft, setDraft] = useState<{x: number; y: number; w: number; h: number} | null>(null);
  const startPtRef = useRef<{x: number; y: number} | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const getRel = (clientX: number, clientY: number) => {
    const el = canvasBoxRef.current;
    if (!el) return {x: 0, y: 0};
    const r = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - r.left) / r.width)),
      y: Math.max(0, Math.min(1, (clientY - r.top) / r.height)),
    };
  };

  const commitDraft = () => {
    if (!draft || draft.w < 0.05 || draft.h < 0.05) {
      setDraft(null);
      startPtRef.current = null;
      return;
    }
    if (drawKind === 'zone') {
      setZones((prev) => [
        ...prev,
        {
          id: `zn_${Date.now()}`,
          label: `Zone ${prev.length + 1}`,
          x: Number(draft.x.toFixed(3)),
          y: Number(draft.y.toFixed(3)),
          w: Number(draft.w.toFixed(3)),
          h: Number(draft.h.toFixed(3)),
          enabled: true,
        },
      ]);
    } else {
      setMasks((prev) => [
        ...prev,
        {
          id: `msk_${Date.now()}`,
          label: `Mask ${prev.length + 1}`,
          x: Number(draft.x.toFixed(3)),
          y: Number(draft.y.toFixed(3)),
          w: Number(draft.w.toFixed(3)),
          h: Number(draft.h.toFixed(3)),
          enabled: true,
        },
      ]);
    }
    setDraft(null);
    startPtRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-50 sec-cmd bg-black/88 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl rounded-2xl sc-card p-5 my-auto space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-zinc-100">
              Motion Detection Zones &amp; Privacy Masks
            </h3>
            <p className="text-xs text-zinc-400">
              Drag directly across the preview frame to draw zones or blackout privacy masks. Transforms auto-sync when camera rotates.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg sc-well text-zinc-400 hover:text-white shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tool Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDrawKind('zone')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
              drawKind === 'zone'
                ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300'
                : 'sc-well text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Scan className="w-3.5 h-3.5" /> Draw Motion Zone
          </button>
          <button
            type="button"
            onClick={() => setDrawKind('mask')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
              drawKind === 'mask'
                ? 'bg-amber-500/15 border-amber-400 text-amber-300'
                : 'sc-well text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" /> Draw Privacy Mask
          </button>
          <button
            type="button"
            onClick={() =>
              setZones([
                {id: 'full', label: 'Primary Frame', x: 0.08, y: 0.08, w: 0.84, h: 0.84, enabled: true},
              ])
            }
            className="ml-auto px-3 py-2 rounded-xl sc-well text-xs text-zinc-300 hover:text-white flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Reset Full Zone
          </button>
        </div>

        {/* Interactive Overlay Stage */}
        <div
          ref={canvasBoxRef}
          onPointerDown={(e) => {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {}
            const pt = getRel(e.clientX, e.clientY);
            startPtRef.current = pt;
            setDraft({x: pt.x, y: pt.y, w: 0, h: 0});
          }}
          onPointerMove={(e) => {
            if (!startPtRef.current) return;
            const cur = getRel(e.clientX, e.clientY);
            const sx = startPtRef.current.x;
            const sy = startPtRef.current.y;
            setDraft({
              x: Math.min(sx, cur.x),
              y: Math.min(sy, cur.y),
              w: Math.abs(cur.x - sx),
              h: Math.abs(cur.y - sy),
            });
          }}
          onPointerUp={(e) => {
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {}
            commitDraft();
          }}
          onPointerCancel={() => {
            setDraft(null);
            startPtRef.current = null;
          }}
          className="relative w-full aspect-video rounded-xl overflow-hidden bg-[#050608] border border-white/10 touch-none cursor-crosshair"
        >
          {stream ? (
            <video
              autoPlay
              muted
              playsInline
              ref={(el) => {
                if (el && el.srcObject !== stream) el.srcObject = stream;
              }}
              className="w-full h-full object-cover pointer-events-none"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-zinc-500">
              Preview Frame Grid (Coordinates synced 1:1)
            </div>
          )}

          {zones
            .filter((z) => z.enabled !== false)
            .map((z) => (
              <div
                key={z.id}
                style={{
                  left: `${z.x * 100}%`,
                  top: `${z.y * 100}%`,
                  width: `${z.w * 100}%`,
                  height: `${z.h * 100}%`,
                }}
                className="absolute border-2 border-emerald-400 bg-emerald-400/15 pointer-events-none flex items-start justify-between p-1"
              >
                <span className="px-1.5 py-0.5 rounded bg-black/85 text-[10px] font-semibold text-emerald-300">
                  {z.label}
                </span>
              </div>
            ))}

          {masks
            .filter((m) => m.enabled !== false)
            .map((m) => (
              <div
                key={m.id}
                style={{
                  left: `${m.x * 100}%`,
                  top: `${m.y * 100}%`,
                  width: `${m.w * 100}%`,
                  height: `${m.h * 100}%`,
                }}
                className="absolute border-2 border-amber-400 bg-black/85 pointer-events-none p-1"
              >
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-[10px] font-semibold text-amber-300">
                  {m.label} (Masked)
                </span>
              </div>
            ))}

          {draft && (
            <div
              style={{
                left: `${draft.x * 100}%`,
                top: `${draft.y * 100}%`,
                width: `${draft.w * 100}%`,
                height: `${draft.h * 100}%`,
              }}
              className={`absolute border-2 border-dashed pointer-events-none ${
                drawKind === 'zone'
                  ? 'border-emerald-300 bg-emerald-400/20'
                  : 'border-amber-300 bg-black/70'
              }`}
            />
          )}
        </div>

        {/* Active Items List */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-40 overflow-y-auto">
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
              Motion Zones ({zones.length})
            </div>
            {zones.map((z) => (
              <div
                key={z.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg sc-panel text-xs"
              >
                <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={z.enabled !== false}
                    onChange={(e) =>
                      setZones((prev) =>
                        prev.map((i) => (i.id === z.id ? {...i, enabled: e.target.checked} : i))
                      )
                    }
                    className="w-3.5 h-3.5 accent-emerald-500 shrink-0"
                  />
                  <span
                    className={`truncate ${
                      z.enabled !== false ? 'text-zinc-200' : 'text-zinc-500 line-through'
                    }`}
                  >
                    {z.label}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => setZones((prev) => prev.filter((i) => i.id !== z.id))}
                  className="p-1 text-zinc-400 hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
              Privacy Masks ({masks.length})
            </div>
            {masks.length === 0 && (
              <div className="text-xs text-zinc-500 py-2">No blackout masks added.</div>
            )}
            {masks.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg sc-panel text-xs"
              >
                <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={m.enabled !== false}
                    onChange={(e) =>
                      setMasks((prev) =>
                        prev.map((i) => (i.id === m.id ? {...i, enabled: e.target.checked} : i))
                      )
                    }
                    className="w-3.5 h-3.5 accent-amber-500 shrink-0"
                  />
                  <span
                    className={`truncate ${
                      m.enabled !== false ? 'text-zinc-200' : 'text-zinc-500 line-through'
                    }`}
                  >
                    {m.label}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => setMasks((prev) => prev.filter((i) => i.id !== m.id))}
                  className="p-1 text-zinc-400 hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl sc-well text-xs font-semibold text-zinc-300"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(zones, masks);
              onClose();
            }}
            className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold"
          >
            Apply &amp; Sync Zones
          </button>
        </div>
      </div>
    </div>
  );
};
