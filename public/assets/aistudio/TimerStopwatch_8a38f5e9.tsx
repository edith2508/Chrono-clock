import React, { useState, useEffect, useRef } from 'react';
import { playTimerCompletionSound, playTickSound } from '../services/sound';
import { Play, Pause, RotateCcw, Flag } from 'lucide-react';

interface TimerStopwatchProps {
  mode: 'timer' | 'stopwatch';
}

export const TimerStopwatch: React.FC<TimerStopwatchProps> = ({ mode }) => {
  // Timer State
  const [timerMinutes, setTimerMinutes] = useState(5);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [totalTimerRemainingSec, setTotalTimerRemainingSec] = useState(300);
  const [isTimerRunning, setIsTimerRunning] = useState(false);

  // Stopwatch State
  const [swTimeMs, setSwTimeMs] = useState(0);
  const [isSwRunning, setIsSwRunning] = useState(false);
  const [laps, setLaps] = useState<number[]>([]);
  const swStartTimeRef = useRef<number>(0);
  const swSavedOffsetRef = useRef<number>(0);

  // Timer Effect
  useEffect(() => {
    let interval: number | null = null;
    if (isTimerRunning && totalTimerRemainingSec > 0) {
      interval = window.setInterval(() => {
        setTotalTimerRemainingSec((prev) => {
          if (prev <= 1) {
            playTimerCompletionSound();
            setIsTimerRunning(false);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isTimerRunning, totalTimerRemainingSec]);

  // Stopwatch Effect
  useEffect(() => {
    let animFrame: number;
    if (isSwRunning) {
      swStartTimeRef.current = performance.now() - swSavedOffsetRef.current;
      const update = () => {
        const now = performance.now();
        setSwTimeMs(now - swStartTimeRef.current);
        animFrame = requestAnimationFrame(update);
      };
      animFrame = requestAnimationFrame(update);
    }
    return () => cancelAnimationFrame(animFrame);
  }, [isSwRunning]);

  // Timer handlers
  const handleStartTimer = () => {
    if (totalTimerRemainingSec === 0) {
      setTotalTimerRemainingSec(timerMinutes * 60 + timerSeconds);
    }
    setIsTimerRunning(true);
  };

  const handlePauseTimer = () => setIsTimerRunning(false);
  const handleResetTimer = () => {
    setIsTimerRunning(false);
    setTotalTimerRemainingSec(timerMinutes * 60 + timerSeconds);
  };

  // Stopwatch handlers
  const handleStartStopwatch = () => {
    setIsSwRunning(true);
  };

  const handlePauseStopwatch = () => {
    setIsSwRunning(false);
    swSavedOffsetRef.current = swTimeMs;
  };

  const handleResetStopwatch = () => {
    setIsSwRunning(false);
    setSwTimeMs(0);
    swSavedOffsetRef.current = 0;
    setLaps([]);
  };

  const handleLap = () => {
    setLaps((prev) => [swTimeMs, ...prev]);
  };

  const formatTimerDisplay = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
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
    return (
      <div className="w-full max-w-sm mx-auto p-4 text-center">
        {!isTimerRunning && totalTimerRemainingSec === timerMinutes * 60 + timerSeconds && (
          <div className="flex justify-center gap-4 mb-6">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Minutes</label>
              <input
                type="number"
                min="0"
                max="99"
                value={timerMinutes}
                onChange={(e) => {
                  const val = Math.max(0, parseInt(e.target.value) || 0);
                  setTimerMinutes(val);
                  setTotalTimerRemainingSec(val * 60 + timerSeconds);
                }}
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
                onChange={(e) => {
                  const val = Math.max(0, Math.min(59, parseInt(e.target.value) || 0));
                  setTimerSeconds(val);
                  setTotalTimerRemainingSec(timerMinutes * 60 + val);
                }}
                className="w-20 bg-zinc-900 border border-zinc-700 text-center text-xl font-mono py-2 rounded-lg text-white"
              />
            </div>
          </div>
        )}

        <div className="text-6xl font-mono font-medium text-amber-400 my-8 tabular-nums tracking-wider">
          {formatTimerDisplay(totalTimerRemainingSec)}
        </div>

        <div className="flex justify-center gap-4">
          {!isTimerRunning ? (
            <button
              onClick={handleStartTimer}
              className="flex items-center gap-2 px-6 py-3 rounded-xl bg-amber-500 text-black font-semibold hover:bg-amber-400 active:scale-95 transition"
            >
              <Play className="w-4 h-4 fill-current" />
              Start
            </button>
          ) : (
            <button
              onClick={handlePauseTimer}
              className="flex items-center gap-2 px-6 py-3 rounded-xl bg-zinc-800 text-white font-medium hover:bg-zinc-700 active:scale-95 transition"
            >
              <Pause className="w-4 h-4 fill-current" />
              Pause
            </button>
          )}

          <button
            onClick={handleResetTimer}
            className="flex items-center gap-2 px-5 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800 active:scale-95 transition"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
        </div>
      </div>
    );
  }

  const swFormatted = formatStopwatchDisplay(swTimeMs);

  return (
    <div className="w-full max-w-sm mx-auto p-4 text-center">
      <div className="text-6xl font-mono font-medium text-amber-400 my-8 tabular-nums tracking-wider">
        {swFormatted.main}
        <span className="text-2xl text-amber-500/70">{swFormatted.sub}</span>
      </div>

      <div className="flex justify-center gap-3 mb-6">
        {!isSwRunning ? (
          <button
            onClick={handleStartStopwatch}
            className="flex items-center gap-2 px-6 py-3 rounded-xl bg-amber-500 text-black font-semibold hover:bg-amber-400 active:scale-95 transition"
          >
            <Play className="w-4 h-4 fill-current" />
            Start
          </button>
        ) : (
          <>
            <button
              onClick={handlePauseStopwatch}
              className="flex items-center gap-2 px-5 py-3 rounded-xl bg-zinc-800 text-white font-medium hover:bg-zinc-700 active:scale-95 transition"
            >
              <Pause className="w-4 h-4 fill-current" />
              Pause
            </button>
            <button
              onClick={handleLap}
              className="flex items-center gap-2 px-5 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:bg-zinc-800 active:scale-95 transition"
            >
              <Flag className="w-4 h-4" />
              Lap
            </button>
          </>
        )}

        <button
          onClick={handleResetStopwatch}
          className="flex items-center gap-2 px-4 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800 active:scale-95 transition"
        >
          <RotateCcw className="w-4 h-4" />
          Reset
        </button>
      </div>

      {laps.length > 0 && (
        <div className="max-h-48 overflow-y-auto space-y-1.5 text-left text-xs font-mono border-t border-zinc-800/80 pt-3">
          {laps.map((lapMs, idx) => {
            const formatted = formatStopwatchDisplay(lapMs);
            return (
              <div key={idx} className="flex justify-between py-1 px-3 rounded bg-zinc-900/50 text-zinc-400">
                <span>Lap {laps.length - idx}</span>
                <span className="text-zinc-200">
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
