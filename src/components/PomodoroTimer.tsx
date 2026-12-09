import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ClockSoundId} from '../types';
import {playTimerCompletionSound} from '../services/sound';
import {CheckCircle2, Coffee, Flame, Pause, Play, RotateCcw, Settings2, SkipForward} from 'lucide-react';

type PomodoroPhase = 'focus' | 'short_break' | 'long_break';

interface PomodoroConfig {
  focusMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  dailyGoal: number;
  autoStartNext: boolean;
  taskLabel: string;
}

interface PomodoroPersistedState {
  phase: PomodoroPhase;
  completedToday: number;
  completedDate: string;
  cycleCount: number; // 0..3 within 4-focus block
  remainingSec: number;
  targetEndAt: number | null;
  isRunning: boolean;
  config: PomodoroConfig;
}

const POMO_KEY = 'chronocam_clock_pomodoro_v1';

const DEFAULT_CONFIG: PomodoroConfig = {
  focusMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  dailyGoal: 8,
  autoStartNext: false,
  taskLabel: 'Deep Focus Session',
};

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getPhaseDurationSec(phase: PomodoroPhase, cfg: PomodoroConfig): number {
  if (phase === 'focus') return cfg.focusMin * 60;
  if (phase === 'short_break') return cfg.shortBreakMin * 60;
  return cfg.longBreakMin * 60;
}

function readPomodoroStorage(): PomodoroPersistedState {
  const today = todayKey();
  try {
    const raw = localStorage.getItem(POMO_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PomodoroPersistedState>;
      const config = {...DEFAULT_CONFIG, ...(parsed.config || {})};
      const sameDay = parsed.completedDate === today;
      const phase: PomodoroPhase =
        parsed.phase === 'short_break' || parsed.phase === 'long_break' ? parsed.phase : 'focus';
      let remaining =
        typeof parsed.remainingSec === 'number'
          ? parsed.remainingSec
          : getPhaseDurationSec(phase, config);
      if (parsed.isRunning && parsed.targetEndAt) {
        remaining = Math.max(0, Math.ceil((parsed.targetEndAt - Date.now()) / 1000));
      }
      return {
        phase,
        completedToday: sameDay && typeof parsed.completedToday === 'number' ? parsed.completedToday : 0,
        completedDate: today,
        cycleCount: typeof parsed.cycleCount === 'number' ? parsed.cycleCount % 4 : 0,
        remainingSec: remaining,
        targetEndAt: parsed.isRunning ? parsed.targetEndAt ?? null : null,
        isRunning: Boolean(parsed.isRunning && remaining > 0),
        config,
      };
    }
  } catch {}
  return {
    phase: 'focus',
    completedToday: 0,
    completedDate: today,
    cycleCount: 0,
    remainingSec: DEFAULT_CONFIG.focusMin * 60,
    targetEndAt: null,
    isRunning: false,
    config: DEFAULT_CONFIG,
  };
}

interface PomodoroTimerProps {
  soundId: ClockSoundId;
  soundVolume: number;
  vibrateOnAlert: boolean;
  isSilentRecording?: boolean;
  themeAccentText?: string;
  themeAccentStroke?: string;
}

export const PomodoroTimer: React.FC<PomodoroTimerProps> = ({
  soundId,
  soundVolume,
  vibrateOnAlert,
  isSilentRecording = false,
  themeAccentText = 'text-amber-400',
  themeAccentStroke = '#f59e0b',
}) => {
  const [state, setState] = useState<PomodoroPersistedState>(() => readPomodoroStorage());
  const [showSettings, setShowSettings] = useState(false);
  const [completionNote, setCompletionNote] = useState<string | null>(null);
  const soundRef = useRef({soundId, soundVolume, vibrateOnAlert, isSilentRecording});
  soundRef.current = {soundId, soundVolume, vibrateOnAlert, isSilentRecording};

  const persist = (updater: (prev: PomodoroPersistedState) => PomodoroPersistedState) => {
    setState((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem(POMO_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    if (!state.isRunning || !state.targetEndAt) return;
    const iv = window.setInterval(() => {
      setState((prev) => {
        if (!prev.isRunning || !prev.targetEndAt) return prev;
        const rem = Math.max(0, Math.ceil((prev.targetEndAt - Date.now()) / 1000));
        if (rem > 0) {
          return rem === prev.remainingSec ? prev : {...prev, remainingSec: rem};
        }

        // Phase finished!
        const s = soundRef.current;
        playTimerCompletionSound(s.soundId, s.soundVolume);
        if (s.vibrateOnAlert && 'vibrate' in navigator && !s.isSilentRecording) {
          navigator.vibrate([220, 110, 220]);
        }

        const today = todayKey();
        const baseCompleted = prev.completedDate === today ? prev.completedToday : 0;
        let nextPhase: PomodoroPhase = 'focus';
        let nextCycle = prev.cycleCount;
        let nextCompleted = baseCompleted;

        if (prev.phase === 'focus') {
          nextCompleted += 1;
          nextCycle = (prev.cycleCount + 1) % 4;
          nextPhase = nextCycle === 0 ? 'long_break' : 'short_break';
          setCompletionNote(
            nextPhase === 'long_break'
              ? '4 Focus blocks complete — enjoy your Long Break.'
              : 'Focus complete — take a Short Break.'
          );
        } else {
          nextPhase = 'focus';
          setCompletionNote('Break complete — ready for next Focus block.');
        }

        const nextDuration = getPhaseDurationSec(nextPhase, prev.config);
        const autoRun = prev.config.autoStartNext;
        const nextState: PomodoroPersistedState = {
          ...prev,
          phase: nextPhase,
          completedToday: nextCompleted,
          completedDate: today,
          cycleCount: nextCycle,
          remainingSec: nextDuration,
          isRunning: autoRun,
          targetEndAt: autoRun ? Date.now() + nextDuration * 1000 : null,
        };
        try {
          localStorage.setItem(POMO_KEY, JSON.stringify(nextState));
        } catch {}
        return nextState;
      });
    }, 300);
    return () => window.clearInterval(iv);
  }, [state.isRunning, state.targetEndAt]);

  const totalSec = useMemo(
    () => Math.max(1, getPhaseDurationSec(state.phase, state.config)),
    [state.phase, state.config]
  );
  const progressPct = Math.min(100, Math.max(0, ((totalSec - state.remainingSec) / totalSec) * 100));
  const mm = String(Math.floor(state.remainingSec / 60)).padStart(2, '0');
  const ss = String(state.remainingSec % 60).padStart(2, '0');

  const switchPhase = (target: PomodoroPhase) => {
    setCompletionNote(null);
    const dur = getPhaseDurationSec(target, state.config);
    persist((prev) => ({
      ...prev,
      phase: target,
      remainingSec: dur,
      isRunning: false,
      targetEndAt: null,
    }));
  };

  const toggleRun = () => {
    setCompletionNote(null);
    persist((prev) => {
      if (prev.isRunning) {
        const rem = prev.targetEndAt
          ? Math.max(0, Math.ceil((prev.targetEndAt - Date.now()) / 1000))
          : prev.remainingSec;
        return {...prev, isRunning: false, targetEndAt: null, remainingSec: rem};
      }
      const rem = prev.remainingSec > 0 ? prev.remainingSec : getPhaseDurationSec(prev.phase, prev.config);
      return {
        ...prev,
        remainingSec: rem,
        isRunning: true,
        targetEndAt: Date.now() + rem * 1000,
      };
    });
  };

  const resetPhase = () => {
    setCompletionNote(null);
    const dur = getPhaseDurationSec(state.phase, state.config);
    persist((prev) => ({
      ...prev,
      remainingSec: dur,
      isRunning: false,
      targetEndAt: null,
    }));
  };

  const skipPhase = () => {
    setCompletionNote(null);
    const nextPhase: PomodoroPhase =
      state.phase === 'focus'
        ? (state.cycleCount + 1) % 4 === 0
          ? 'long_break'
          : 'short_break'
        : 'focus';
    switchPhase(nextPhase);
  };

  const updateConfig = <K extends keyof PomodoroConfig>(key: K, val: PomodoroConfig[K]) => {
    persist((prev) => {
      const nextCfg = {...prev.config, [key]: val};
      const dur = prev.isRunning ? prev.remainingSec : getPhaseDurationSec(prev.phase, nextCfg);
      return {...prev, config: nextCfg, remainingSec: dur};
    });
  };

  return (
    <div className="w-full max-w-md mx-auto space-y-4 text-center">
      {/* Phase selector */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-zinc-950 border border-zinc-800 p-1.5">
        {(
          [
            ['focus', 'Focus'],
            ['short_break', 'Short Break'],
            ['long_break', 'Long Break'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => switchPhase(id)}
            className={`py-2 px-2 rounded-xl text-xs font-semibold transition ${
              state.phase === id
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {completionNote && (
        <div className="px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-amber-500/40 text-xs text-zinc-200 flex items-center justify-between gap-2">
          <span>{completionNote}</span>
          <button
            type="button"
            onClick={() => setCompletionNote(null)}
            className="text-zinc-400 hover:text-white text-[11px] font-semibold"
          >
            OK
          </button>
        </div>
      )}

      {/* Main Circular Display */}
      <div className="rounded-3xl bg-zinc-950 border border-zinc-800 p-6 flex flex-col items-center gap-4">
        <input
          type="text"
          value={state.config.taskLabel}
          maxLength={40}
          onChange={(e) => updateConfig('taskLabel', e.target.value)}
          placeholder="What are you focusing on?"
          className="w-full max-w-xs text-center bg-transparent border-b border-zinc-800 pb-1 text-xs font-medium text-zinc-300 focus:outline-none focus:border-amber-500"
        />

        <div className="relative w-44 h-44 flex items-center justify-center">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 160 160">
            <circle cx="80" cy="80" r="70" fill="none" stroke="#18181b" strokeWidth="7" />
            <circle
              cx="80"
              cy="80"
              r="70"
              fill="none"
              stroke={state.phase === 'focus' ? themeAccentStroke : '#10b981'}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={2 * Math.PI * 70}
              strokeDashoffset={2 * Math.PI * 70 * (1 - progressPct / 100)}
              className="transition-all duration-300"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <div className="flex items-center gap-1 text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
              {state.phase === 'focus' ? (
                <Flame className={`w-3.5 h-3.5 ${themeAccentText}`} />
              ) : (
                <Coffee className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>
                {state.phase === 'focus'
                  ? 'Focus'
                  : state.phase === 'short_break'
                    ? 'Short Break'
                    : 'Long Break'}
              </span>
            </div>
            <div className={`font-mono text-4xl font-bold tabular-nums mt-1 ${themeAccentText}`}>
              {mm}:{ss}
            </div>
            <div className="text-[11px] text-zinc-500 mt-1 font-mono">
              Block {state.cycleCount + 1}/4
            </div>
          </div>
        </div>

        {/* Cycle Dots + Daily Goal */}
        <div className="flex items-center justify-center gap-4 text-xs text-zinc-400">
          <div className="flex items-center gap-1.5" title="Pomodoro Cycle (Long break after 4)">
            {[0, 1, 2, 3].map((idx) => (
              <span
                key={idx}
                className={`w-2.5 h-2.5 rounded-full transition-colors ${
                  idx < state.cycleCount
                    ? 'bg-emerald-400'
                    : idx === state.cycleCount && state.phase === 'focus'
                      ? 'bg-amber-400'
                      : 'bg-zinc-800'
                }`}
              />
            ))}
          </div>
          <span className="text-zinc-600">·</span>
          <span className="flex items-center gap-1 font-mono text-[11px]">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            {state.completedToday}/{state.config.dailyGoal} today
          </span>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-center gap-2.5 w-full">
          <button
            type="button"
            onClick={resetPhase}
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center"
            title="Reset session"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={toggleRun}
            className="flex-1 min-h-[44px] px-5 rounded-xl bg-amber-500 text-black font-semibold text-sm hover:bg-amber-400 flex items-center justify-center gap-2 transition"
          >
            {state.isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{state.isRunning ? 'Pause' : 'Start Focus'}</span>
          </button>

          <button
            type="button"
            onClick={skipPhase}
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center"
            title="Skip to next phase"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowSettings((s) => !s)}
            className={`min-h-[44px] min-w-[44px] px-3 rounded-xl border flex items-center justify-center ${
              showSettings
                ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
            }`}
            title="Pomodoro Settings"
          >
            <Settings2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Expandable Pomodoro Preferences */}
      {showSettings && (
        <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-4 space-y-3 text-left text-xs">
          <div className="font-semibold text-zinc-200">Pomodoro Technique Settings</div>
          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1 text-zinc-400">
              <span>Focus (m)</span>
              <input
                type="number"
                min={5}
                max={90}
                value={state.config.focusMin}
                onChange={(e) =>
                  updateConfig('focusMin', Math.max(5, Math.min(90, Number(e.target.value) || 25)))
                }
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-100 font-mono"
              />
            </label>
            <label className="space-y-1 text-zinc-400">
              <span>Short (m)</span>
              <input
                type="number"
                min={1}
                max={30}
                value={state.config.shortBreakMin}
                onChange={(e) =>
                  updateConfig(
                    'shortBreakMin',
                    Math.max(1, Math.min(30, Number(e.target.value) || 5))
                  )
                }
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-100 font-mono"
              />
            </label>
            <label className="space-y-1 text-zinc-400">
              <span>Long (m)</span>
              <input
                type="number"
                min={5}
                max={45}
                value={state.config.longBreakMin}
                onChange={(e) =>
                  updateConfig(
                    'longBreakMin',
                    Math.max(5, Math.min(45, Number(e.target.value) || 15))
                  )
                }
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-100 font-mono"
              />
            </label>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-zinc-300">Auto-start breaks & next focus</span>
            <input
              type="checkbox"
              checked={state.config.autoStartNext}
              onChange={(e) => updateConfig('autoStartNext', e.target.checked)}
              className="accent-amber-500 w-4 h-4"
            />
          </div>

          <div className="flex items-center justify-between">
            <span className="text-zinc-300">Daily focus target</span>
            <input
              type="number"
              min={1}
              max={20}
              value={state.config.dailyGoal}
              onChange={(e) =>
                updateConfig('dailyGoal', Math.max(1, Math.min(20, Number(e.target.value) || 8)))
              }
              className="w-16 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-zinc-100 font-mono text-center"
            />
          </div>
        </div>
      )}
    </div>
  );
};
