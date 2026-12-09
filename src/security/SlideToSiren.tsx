import React, {useRef, useState} from 'react';
import {ChevronsRight, Siren, VolumeX} from 'lucide-react';

interface SlideToSirenProps {
  active: boolean;
  disabled?: boolean;
  onActivate: () => void;
  onSilence: () => void;
}

export const SlideToSiren: React.FC<SlideToSirenProps> = ({
  active,
  disabled = false,
  onActivate,
  onSilence,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);

  if (active) {
    return (
      <button
        type="button"
        onClick={onSilence}
        className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-500 border border-rose-400/70 text-white text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(239,68,68,0.45)] transition-colors"
      >
        <VolumeX className="w-4 h-4 animate-pulse" /> Siren Sounding · Tap to Silence
      </button>
    );
  }

  if (disabled) {
    return (
      <div className="w-full h-11 rounded-xl sc-btn-shadow-off flex items-center justify-center gap-2 text-xs font-semibold">
        <Siren className="w-4 h-4" /> Intruder Siren Offline
      </div>
    );
  }

  const updateDrag = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const usable = Math.max(1, rect.width - 44);
    const pct = Math.max(0, Math.min(1, (clientX - rect.left - 22) / usable));
    setProgress(pct);
    if (pct >= 0.88) {
      setDragging(false);
      setProgress(0);
      onActivate();
    }
  };

  return (
    <div
      ref={trackRef}
      onPointerDown={(e) => {
        setDragging(true);
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        updateDrag(e.clientX);
      }}
      onPointerMove={(e) => {
        if (dragging) updateDrag(e.clientX);
      }}
      onPointerUp={() => {
        setDragging(false);
        setProgress(0);
      }}
      onPointerCancel={() => {
        setDragging(false);
        setProgress(0);
      }}
      className="relative w-full h-11 rounded-xl sc-well border border-rose-500/25 overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing flex items-center justify-center"
    >
      <div
        className="absolute inset-y-0 left-0 bg-gradient-to-r from-rose-600/35 to-rose-500/60 transition-none"
        style={{width: `${Math.round(progress * 100)}%`}}
      />
      <div
        className="absolute left-1 top-1 bottom-1 w-9 rounded-lg bg-gradient-to-br from-rose-500 to-rose-600 border border-rose-300/40 flex items-center justify-center text-white shadow-md transition-transform"
        style={{
          transform: `translateX(${progress * ((trackRef.current?.clientWidth || 220) - 46)}px)`,
        }}
      >
        <ChevronsRight className="w-4 h-4" />
      </div>
      <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-300/90 pl-7 pointer-events-none">
        Slide to Confirm Siren
      </span>
    </div>
  );
};
