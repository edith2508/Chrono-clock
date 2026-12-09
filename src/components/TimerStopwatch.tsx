import React from 'react';
import {ClockSoundId, CustomSoundItem} from '../types';
import {CLOCK_SOUND_PRESETS, previewClockSound} from '../services/sound';
import {Play, Pause, RotateCcw, Flag, Volume2, Repeat} from 'lucide-react';

interface TimerStopwatchProps {
  mode: 'timer' | 'stopwatch';
  // Timer
  timerMinutes: number;
  timerSeconds: number;
  timerRemainingSec: number;
  isTimerRunning: boolean;
  timerDoneBanner: string | null;
  timerAutoRepeat: boolean;
  timerSoundId: ClockSoundId;
  soundVolume: number;
  customSounds: CustomSoundItem[];
  onStartTimer: () => void;
  onPauseTimer: () => void;
  onResetTimer: () => void;
  onSetTimerDuration: (mins: number, secs: number) => void;
  onDismissTimerBanner: () => void;
  onChangeTimerSound: (soundId: ClockSoundId) => void;
  onToggleTimerAutoRepeat: (repeat: boolean) => void;
  // Stopwatch
  swDisplayMs: number;
  isSwRunning: boolean;
  swLaps: number[];
  onStartStopwatch: () => void;
  onPauseStopwatch: () => void;
  onResetStopwatch: () => void;
  onLapStopwatch: () => void;
}

const TIMER_PRESETS = [1, 5, 10, 15, 30];

export const TimerStopwatch: React.FC<TimerStopwatchProps> = ({
  mode,
  timerMinutes,
  timerSeconds,
  timerRemainingSec,
  isTimerRunning,
  timerDoneBanner,
  timerAutoRepeat,
  timerSoundId,
  soundVolume,
  customSounds,
  onStartTimer,
  onPauseTimer,
  onResetTimer,
  onSetTimerDuration,
  onDismissTimerBanner,
  onChangeTimerSound,
  onToggleTimerAutoRepeat,
  swDisplayMs,
  isSwRunning,
  swLaps,
  onStartStopwatch,
  onPauseStopwatch,
  onResetStopwatch,
  onLapStopwatch,
}) => {
  const formatTimerDisplay = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const formatStopwatchDisplay = (ms: number) => {
    const totalSec = Math.floor(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    const centi = Math.floor((ms % 1000) / 10);
    return {
      main: `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`,
      sub: `.${String(centi).padStart(2, '0')}`,
    };
  };

  if (mode === 'timer') {
    const isInitialZeroed = timerRemainingSec === timerMinutes * 60 + timerSeconds;
    return (
      <div className="w-full max-w-sm mx-auto p-4 text-center">
        <p className="text-[11px] text-zinc-500 mb-3">
          Keeps counting down accurately even when you switch to Clock, Alarms, or Stopwatch.
        </p>

        {timerDoneBanner && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-200 flex items-center justify-between">
            <span>{timerDoneBanner}</span>
            <button onClick={onDismissTimerBanner} className="text-amber-400 underline text-[11px]">
              OK
            </button>
          </div>
        )}

        {!isTimerRunning && (
          <div className="flex justify-center gap-1.5 mb-4">
            {TIMER_PRESETS.map((m) => (
              <button
                key={m}
                onClick={() => onSetTimerDuration(m, 0)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono border transition ${
                  timerMinutes === m && timerSeconds === 0
                    ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                }`}
              >
                {m}m
              </button>
            ))}
          </div>
        )}

        {!isTimerRunning && isInitialZeroed && (
          <div className="flex justify-center gap-4 mb-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Minutes</label>
              <input
                type="number"
                min="0"
                max="999"
                value={timerMinutes}
                onChange={(e) =>
                  onSetTimerDuration(Math.max(0, parseInt(e.target.value) || 0), timerSeconds)
                }
                className="w-20 bg-zinc-900 border border-zinc-700 text-center text-xl font-mono py-2 rounded-lg text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Seconds</label>
              <input
                type="number"
                min="0"
                max="59"
                value={timerSeconds}
                onChange={(e) =>
                  onSetTimerDuration(
                    timerMinutes,
                    Math.max(0, Math.min(59, parseInt(e.target.value) || 0))
                  )
                }
                className="w-20 bg-zinc-900 border border-zinc-700 text-center text-xl font-mono py-2 rounded-lg text-white"
              />
            </div>
          </div>
        )}

        <div className="text-6xl font-mono font-medium text-amber-400 my-5 tabular-nums tracking-wider">
          {formatTimerDisplay(timerRemainingSec)}
        </div>

        <div className="flex justify-center gap-3 mb-4">
          {!isTimerRunning ? (
            <button
              onClick={onStartTimer}
              className="flex items-center gap-2 px-6 py-3 rounded-xl bg-amber-500 text-black font-semibold hover:bg-amber-400 active:scale-95 transition"
            >
              <Play className="w-4 h-4 fill-current" />
              Start
            </button>
          ) : (
            <button
              onClick={onPauseTimer}
              className="flex items-center gap-2 px-6 py-3 rounded-xl bg-zinc-800 text-white font-medium hover:bg-zinc-700 active:scale-95 transition"
            >
              <Pause className="w-4 h-4 fill-current" />
              Pause
            </button>
          )}

          <button
            onClick={onResetTimer}
            className="flex items-center gap-2 px-5 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800 active:scale-95 transition"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
        </div>

        <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-left space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-400">Alert Sound</span>
            <div className="flex items-center gap-1.5">
              <select
                value={timerSoundId}
                onChange={(e) => onChangeTimerSound(e.target.value)}
                className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-[11px] text-zinc-200 focus:outline-none focus:border-amber-500"
              >
                {CLOCK_SOUND_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
                {customSounds.map((cs) => (
                  <option key={cs.id} value={`custom:${cs.id}`}>
                    Custom: {cs.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void previewClockSound(timerSoundId, soundVolume)}
                className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-amber-400 hover:bg-zinc-800"
                title="Test Timer Sound"
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <label className="flex items-center justify-between text-[11px] text-zinc-300 cursor-pointer">
            <span className="flex items-center gap-1.5">
              <Repeat className="w-3.5 h-3.5 text-amber-400" />
              Auto-Repeat Countdown
            </span>
            <input
              type="checkbox"
              checked={timerAutoRepeat}
              onChange={(e) => onToggleTimerAutoRepeat(e.target.checked)}
              className="accent-amber-500 w-4 h-4"
            />
          </label>
        </div>
      </div>
    );
  }

  const swFormatted = formatStopwatchDisplay(swDisplayMs);

  return (
    <div className="w-full max-w-sm mx-auto p-4 text-center">
      <p className="text-[11px] text-zinc-500 mb-2">
        Keeps timing in the background even when switching to other Clock tabs.
      </p>

      <div className="text-6xl font-mono font-medium text-amber-400 my-6 tabular-nums tracking-wider">
        {swFormatted.main}
        <span className="text-2xl text-amber-500/70">{swFormatted.sub}</span>
      </div>

      <div className="flex justify-center gap-3 mb-5">
        {!isSwRunning ? (
          <button
            onClick={onStartStopwatch}
            className="flex items-center gap-2 px-6 py-3 rounded-xl bg-amber-500 text-black font-semibold hover:bg-amber-400 active:scale-95 transition"
          >
            <Play className="w-4 h-4 fill-current" />
            {swDisplayMs > 0 ? 'Resume' : 'Start'}
          </button>
        ) : (
          <>
            <button
              onClick={onPauseStopwatch}
              className="flex items-center gap-2 px-5 py-3 rounded-xl bg-zinc-800 text-white font-medium hover:bg-zinc-700 active:scale-95 transition"
            >
              <Pause className="w-4 h-4 fill-current" />
              Pause
            </button>
            <button
              onClick={onLapStopwatch}
              className="flex items-center gap-2 px-5 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:bg-zinc-800 active:scale-95 transition"
            >
              <Flag className="w-4 h-4" />
              Lap
            </button>
          </>
        )}

        <button
          onClick={onResetStopwatch}
          className="flex items-center gap-2 px-4 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800 active:scale-95 transition"
        >
          <RotateCcw className="w-4 h-4" />
          Reset
        </button>
      </div>

      {swLaps.length > 0 && (
        <div className="max-h-48 overflow-y-auto space-y-1.5 text-left text-xs font-mono border-t border-zinc-800/80 pt-3">
          {swLaps.map((lapMs, idx) => {
            const prevLapMs = idx < swLaps.length - 1 ? swLaps[idx + 1] : 0;
            const deltaFormatted = formatStopwatchDisplay(Math.max(0, lapMs - prevLapMs));
            const formatted = formatStopwatchDisplay(lapMs);
            return (
              <div key={idx} className="flex justify-between py-1.5 px-3 rounded bg-zinc-900/50 text-zinc-400">
                <span>Lap {swLaps.length - idx}</span>
                <span className="text-zinc-500">
                  +{deltaFormatted.main}
                  {deltaFormatted.sub}
                </span>
                <span className="text-zinc-200 tabular-nums">
                  {formatted.main}
                  {formatted.sub}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
