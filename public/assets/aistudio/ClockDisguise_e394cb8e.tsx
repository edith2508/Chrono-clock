import React, { useState, useEffect, useRef } from 'react';
import { DisguiseSettings } from '../types';
import { getSettings, saveSettings } from '../services/storage';
import { playTickSound } from '../services/sound';
import { AlarmManager } from './AlarmManager';
import { TimerStopwatch } from './TimerStopwatch';
import { WorldClock } from './WorldClock';
import {
  Clock,
  Globe,
  Bell,
  Timer,
  Watch,
  Moon,
  Volume2,
  VolumeX,
  LayoutTemplate,
} from 'lucide-react';

interface ClockDisguiseProps {
  onTriggerSecretUnlock: () => void;
  isBackgroundActive?: boolean;
  backgroundRecordingState?: { isRecording: boolean; durationSec: number };
  liveCameraStream?: MediaStream | null;
}

export const ClockDisguise: React.FC<ClockDisguiseProps> = ({
  onTriggerSecretUnlock,
  isBackgroundActive = false,
  backgroundRecordingState,
  liveCameraStream,
}) => {
  const [activeTab, setActiveTab] = useState<'clock' | 'world' | 'alarms' | 'timer' | 'stopwatch' | 'display'>('clock');
  const [time, setTime] = useState(new Date());
  const [settings, setSettings] = useState<DisguiseSettings>({
    pinHash: '',
    oledBrightness: 0.7,
    colorTheme: 'amber',
    dockStyle: 'apple_standby',
    is24Hour: false, // Default 12H with AM/PM
    showSeconds: true,
    showDate: true,
    powerSaverAutoDim: false,
    motionDetectionEnabled: false,
    nightVisionBoost: false,
  });

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [isBlackoutMode, setIsBlackoutMode] = useState(false);

  const longPressTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<any>(null);

  useEffect(() => {
    getSettings().then(setSettings);
  }, []);

  // Update clock every second
  useEffect(() => {
    const interval = setInterval(() => {
      const now = new Date();
      setTime(now);
      if (soundEnabled && activeTab === 'clock' && !isBlackoutMode) {
        playTickSound();
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [soundEnabled, activeTab, isBlackoutMode]);

  // Request WakeLock to prevent phone screen from sleeping
  useEffect(() => {
    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator) {
          wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
        }
      } catch (err) {
        console.log('WakeLock not supported or denied:', err);
      }
    };
    requestWakeLock();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeLockRef.current) {
        try {
          wakeLockRef.current.release();
        } catch {}
      }
    };
  }, []);

  // Secret gesture: Silent long-press for 1.3s on clock digits with ZERO visual hints
  const handleTouchStart = () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      if ('vibrate' in navigator) {
        navigator.vibrate(50);
      }
      onTriggerSecretUnlock();
    }, 1300);
  };

  const handleTouchEnd = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const toggle12_24Hour = async () => {
    const nextVal = !settings.is24Hour;
    setSettings((prev) => ({ ...prev, is24Hour: nextVal }));
    await saveSettings({ is24Hour: nextVal });
  };

  // Color theme class mappings
  const themeColors = {
    amber: {
      text: 'text-amber-400',
      dimText: 'text-amber-500/70',
      activeTab: 'text-amber-400 border-amber-400',
      glow: 'shadow-[0_0_40px_rgba(245,158,11,0.12)]',
      cardBg: 'bg-zinc-950/90 border-zinc-800',
    },
    emerald: {
      text: 'text-emerald-400',
      dimText: 'text-emerald-500/70',
      activeTab: 'text-emerald-400 border-emerald-400',
      glow: 'shadow-[0_0_40px_rgba(16,185,129,0.12)]',
      cardBg: 'bg-zinc-950/90 border-zinc-800',
    },
    cyan: {
      text: 'text-cyan-400',
      dimText: 'text-cyan-500/70',
      activeTab: 'text-cyan-400 border-cyan-400',
      glow: 'shadow-[0_0_40px_rgba(6,182,212,0.12)]',
      cardBg: 'bg-zinc-950/90 border-zinc-800',
    },
    red: {
      text: 'text-red-500',
      dimText: 'text-red-500/70',
      activeTab: 'text-red-500 border-red-500',
      glow: 'shadow-[0_0_40px_rgba(239,68,68,0.15)]',
      cardBg: 'bg-zinc-950/90 border-red-950/40',
    },
    mono: {
      text: 'text-zinc-100',
      dimText: 'text-zinc-400',
      activeTab: 'text-white border-white',
      glow: 'shadow-[0_0_40px_rgba(255,255,255,0.08)]',
      cardBg: 'bg-zinc-950/90 border-zinc-800',
    },
  }[settings.colorTheme] || {
    text: 'text-amber-400',
    dimText: 'text-amber-500/70',
    activeTab: 'text-amber-400 border-amber-400',
    glow: 'shadow-[0_0_40px_rgba(245,158,11,0.12)]',
    cardBg: 'bg-zinc-950/90 border-zinc-800',
  };

  const hours = settings.is24Hour
    ? String(time.getHours()).padStart(2, '0')
    : String(time.getHours() % 12 || 12).padStart(2, '0');
  const minutes = String(time.getMinutes()).padStart(2, '0');
  const seconds = String(time.getSeconds()).padStart(2, '0');
  const ampm = time.getHours() >= 12 ? 'PM' : 'AM';

  const dateString = time.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  const displayBrightness = isBlackoutMode ? 0.02 : settings.oledBrightness;

  // Double tap to wake from blackout
  const lastTapRef = useRef<number>(0);
  const handleBlackoutScreenClick = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 350) {
      setIsBlackoutMode(false);
    }
    lastTapRef.current = now;
  };

  return (
    <div
      className="relative min-h-screen w-full bg-black text-zinc-100 select-none flex flex-col justify-between overflow-hidden"
      style={{ backgroundColor: '#000000' }}
      onClick={isBlackoutMode ? handleBlackoutScreenClick : undefined}
    >
      {/* 100% PITCH BLACKOUT SCREEN-OFF OVERLAY */}
      {isBlackoutMode && (
        <div className="fixed inset-0 z-40 bg-black flex flex-col items-center justify-center cursor-pointer">
          <div
            className="p-8 select-none"
            onMouseDown={handleTouchStart}
            onMouseUp={handleTouchEnd}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <div className="opacity-[0.03] font-mono text-5xl text-zinc-600">
              {hours}:{minutes}
            </div>
          </div>
        </div>
      )}

      {/* Top Discreet Bar */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-900/60 z-10">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold tracking-tight text-zinc-300">Clock</span>
          {/* 12H / 24H Quick Toggle */}
          <button
            onClick={toggle12_24Hour}
            className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-[11px] font-mono font-medium text-zinc-400 hover:text-white transition"
          >
            {settings.is24Hour ? '24H' : '12H'}
          </button>
        </div>

        {/* Quick controls: Blackout & Sound */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsBlackoutMode(true)}
            className="p-2 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-500 hover:text-amber-400 transition-colors"
            title="Nightstand Dim"
          >
            <Moon className="w-4 h-4" />
          </button>

          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-2 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-500 hover:text-zinc-300 transition-colors"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Main Face Area */}
      <div
        className="flex-1 flex flex-col items-center justify-center p-4 transition-opacity duration-300"
        style={{ opacity: displayBrightness }}
      >
        {activeTab === 'clock' && (
          <div className="w-full max-w-4xl flex flex-col items-center">
            {/* APPLE STANDBY DOCK MODE */}
            {settings.dockStyle === 'apple_standby' ? (
              <div
                className="relative cursor-pointer select-none py-6 px-4 flex flex-col items-center"
                onMouseDown={handleTouchStart}
                onMouseUp={handleTouchEnd}
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
              >
                {/* Date Header */}
                <div className="text-sm sm:text-base font-semibold tracking-wider text-zinc-500 uppercase mb-4 flex items-center gap-3">
                  <span>{dateString}</span>
                  {!settings.is24Hour && (
                    <span className="font-mono text-xs text-amber-500/80 font-bold">
                      {ampm}
                    </span>
                  )}
                  {settings.showSeconds && (
                    <span className="font-mono text-xs text-zinc-600">
                      SEC {seconds}
                    </span>
                  )}
                </div>

                {/* Apple StandBy Dual Tile Block Digits */}
                <div className="flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-6 my-2">
                  {/* Hours Block Card */}
                  <div className={`w-44 h-40 sm:w-56 sm:h-52 md:w-64 md:h-60 rounded-3xl ${themeColors.cardBg} border flex flex-col items-center justify-center shadow-2xl relative overflow-hidden`}>
                    <span className={`text-7xl sm:text-8xl md:text-9xl font-bold font-mono tracking-tight tabular-nums ${themeColors.text}`}>
                      {hours}
                    </span>
                    <span className="absolute bottom-3 text-[10px] font-semibold text-zinc-600 uppercase tracking-widest">
                      HOURS
                    </span>
                  </div>

                  {/* Minutes Block Card */}
                  <div className={`w-44 h-40 sm:w-56 sm:h-52 md:w-64 md:h-60 rounded-3xl ${themeColors.cardBg} border flex flex-col items-center justify-center shadow-2xl relative overflow-hidden`}>
                    <span className={`text-7xl sm:text-8xl md:text-9xl font-bold font-mono tracking-tight tabular-nums ${themeColors.text}`}>
                      {minutes}
                    </span>
                    <span className="absolute bottom-3 text-[10px] font-semibold text-zinc-600 uppercase tracking-widest">
                      MINUTES
                    </span>
                  </div>
                </div>

                <div className="mt-4 text-[11px] text-zinc-600 font-mono tracking-wide">
                  StandBy Dock
                </div>
              </div>
            ) : (
              /* CLASSIC MINIMAL CLOCK */
              <div
                className="relative inline-block cursor-pointer select-none rounded-2xl p-6 text-center"
                onMouseDown={handleTouchStart}
                onMouseUp={handleTouchEnd}
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
              >
                <div className="text-sm font-medium tracking-widest text-zinc-500 uppercase mb-4 flex items-center justify-center gap-2">
                  <span>{dateString}</span>
                  {!settings.is24Hour && (
                    <span className="text-amber-500 font-mono text-xs font-semibold">{ampm}</span>
                  )}
                </div>

                <div className="flex items-baseline justify-center">
                  <span className={`text-6xl sm:text-7xl md:text-8xl font-mono font-medium tracking-tighter tabular-nums ${themeColors.text}`}>
                    {hours}
                  </span>
                  <span className={`text-6xl sm:text-7xl md:text-8xl font-mono font-medium animate-clock-colon mx-1 ${themeColors.text}`}>
                    :
                  </span>
                  <span className={`text-6xl sm:text-7xl md:text-8xl font-mono font-medium tracking-tighter tabular-nums ${themeColors.text}`}>
                    {minutes}
                  </span>
                  {settings.showSeconds && (
                    <span className={`text-2xl sm:text-3xl md:text-4xl font-mono font-medium ml-2 tabular-nums ${themeColors.dimText}`}>
                      {seconds}
                    </span>
                  )}
                </div>

                <div className="mt-6 text-[11px] text-zinc-600 font-mono">
                  Bedside Clock
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'world' && <WorldClock is24Hour={settings.is24Hour} themeColor={themeColors.text} />}
        {activeTab === 'alarms' && <AlarmManager themeColor={themeColors.text} />}
        {activeTab === 'timer' && <TimerStopwatch mode="timer" />}
        {activeTab === 'stopwatch' && <TimerStopwatch mode="stopwatch" />}

        {activeTab === 'display' && (
          <div className="w-full max-w-sm rounded-2xl bg-zinc-950 border border-zinc-800 p-6 space-y-6 text-left">
            <h4 className="text-sm font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
              <LayoutTemplate className="w-4 h-4 text-amber-500" />
              Clock Settings & Display
            </h4>

            {/* Time Format */}
            <div>
              <span className="block text-xs text-zinc-400 mb-2">Time Format</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={async () => {
                    setSettings({ ...settings, is24Hour: false });
                    await saveSettings({ is24Hour: false });
                  }}
                  className={`py-2 px-3 rounded-xl border text-xs font-medium transition ${
                    !settings.is24Hour
                      ? 'border-amber-500 bg-amber-500/10 text-white'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white'
                  }`}
                >
                  12-Hour (AM/PM)
                </button>

                <button
                  onClick={async () => {
                    setSettings({ ...settings, is24Hour: true });
                    await saveSettings({ is24Hour: true });
                  }}
                  className={`py-2 px-3 rounded-xl border text-xs font-medium transition ${
                    settings.is24Hour
                      ? 'border-amber-500 bg-amber-500/10 text-white'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white'
                  }`}
                >
                  24-Hour (Military)
                </button>
              </div>
            </div>

            {/* Dock Clock Style */}
            <div>
              <span className="block text-xs text-zinc-400 mb-2">Face Layout</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={async () => {
                    setSettings({ ...settings, dockStyle: 'apple_standby' });
                    await saveSettings({ dockStyle: 'apple_standby' });
                  }}
                  className={`p-3 rounded-xl border text-left transition ${
                    settings.dockStyle === 'apple_standby'
                      ? 'border-amber-500 bg-amber-500/10 text-white'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white'
                  }`}
                >
                  <div className="text-xs font-semibold">StandBy Cards</div>
                  <div className="text-[10px] text-zinc-500 mt-0.5">Dual-tile blocks</div>
                </button>

                <button
                  onClick={async () => {
                    setSettings({ ...settings, dockStyle: 'minimal_oled' });
                    await saveSettings({ dockStyle: 'minimal_oled' });
                  }}
                  className={`p-3 rounded-xl border text-left transition ${
                    settings.dockStyle === 'minimal_oled'
                      ? 'border-amber-500 bg-amber-500/10 text-white'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white'
                  }`}
                >
                  <div className="text-xs font-semibold">Inline Digits</div>
                  <div className="text-[10px] text-zinc-500 mt-0.5">Classic digital face</div>
                </button>
              </div>
            </div>

            {/* Brightness Slider */}
            <div>
              <div className="flex justify-between text-xs text-zinc-400 mb-2">
                <span>Display Brightness</span>
                <span className="font-mono">{Math.round(settings.oledBrightness * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.05"
                max="1.0"
                step="0.05"
                value={settings.oledBrightness}
                onChange={async (e) => {
                  const val = parseFloat(e.target.value);
                  setSettings({ ...settings, oledBrightness: val });
                  await saveSettings({ oledBrightness: val });
                }}
                className="w-full accent-amber-500 bg-zinc-800 h-2 rounded-lg cursor-pointer"
              />
            </div>

            {/* Color Theme */}
            <div>
              <span className="block text-xs text-zinc-400 mb-2">Digit Color</span>
              <div className="grid grid-cols-5 gap-2">
                {(['amber', 'emerald', 'cyan', 'red', 'mono'] as const).map((color) => (
                  <button
                    key={color}
                    onClick={async () => {
                      setSettings({ ...settings, colorTheme: color });
                      await saveSettings({ colorTheme: color });
                    }}
                    className={`h-9 rounded-lg border text-xs capitalize font-medium flex items-center justify-center transition ${
                      settings.colorTheme === color
                        ? 'border-amber-400 bg-zinc-800 text-white'
                        : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {color}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Disguise Navigation Bar */}
      <div className="px-4 py-3 bg-zinc-950/90 border-t border-zinc-900 flex justify-around items-center z-10">
        <button
          onClick={() => setActiveTab('clock')}
          className={`flex flex-col items-center gap-1 min-w-[50px] py-1 transition-colors ${
            activeTab === 'clock' ? themeColors.text : 'text-zinc-600 hover:text-zinc-400'
          }`}
        >
          <Clock className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight">Clock</span>
        </button>

        <button
          onClick={() => setActiveTab('world')}
          className={`flex flex-col items-center gap-1 min-w-[50px] py-1 transition-colors ${
            activeTab === 'world' ? themeColors.text : 'text-zinc-600 hover:text-zinc-400'
          }`}
        >
          <Globe className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight">World</span>
        </button>

        <button
          onClick={() => setActiveTab('alarms')}
          className={`flex flex-col items-center gap-1 min-w-[50px] py-1 transition-colors ${
            activeTab === 'alarms' ? themeColors.text : 'text-zinc-600 hover:text-zinc-400'
          }`}
        >
          <Bell className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight">Alarms</span>
        </button>

        <button
          onClick={() => setActiveTab('timer')}
          className={`flex flex-col items-center gap-1 min-w-[50px] py-1 transition-colors ${
            activeTab === 'timer' ? themeColors.text : 'text-zinc-600 hover:text-zinc-400'
          }`}
        >
          <Timer className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight">Timer</span>
        </button>

        <button
          onClick={() => setActiveTab('stopwatch')}
          className={`flex flex-col items-center gap-1 min-w-[50px] py-1 transition-colors ${
            activeTab === 'stopwatch' ? themeColors.text : 'text-zinc-600 hover:text-zinc-400'
          }`}
        >
          <Watch className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight">Stopwatch</span>
        </button>

        <button
          onClick={() => setActiveTab('display')}
          className={`flex flex-col items-center gap-1 min-w-[50px] py-1 transition-colors ${
            activeTab === 'display' ? themeColors.text : 'text-zinc-600 hover:text-zinc-400'
          }`}
        >
          <Moon className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight">Display</span>
        </button>
      </div>
    </div>
  );
};
