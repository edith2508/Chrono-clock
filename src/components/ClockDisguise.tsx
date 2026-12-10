import React, {useState, useEffect, useRef} from 'react';
import {
  ClockFontStyle,
  ClockOrientation,
  ClockTickStyle,
  DisguiseSettings,
} from '../types';
import {getSettings, saveSettings} from '../services/storage';
import {
  AmbientSoundType,
  CLOCK_SOUND_PRESETS,
  playTickSound,
  previewClockSound,
  startAmbientSoundscape,
  stopAlertSound,
  stopAmbientSoundscape,
} from '../services/sound';
import {useClockEngine} from '../hooks/useClockEngine';
import {AlarmManager} from './AlarmManager';
import {TimerStopwatch} from './TimerStopwatch';
import {WorldClock} from './WorldClock';
import {PWAInstallButton} from './PWAInstallButton';
import {ClockLogo} from './ClockLogo';
import {PomodoroTimer} from './PomodoroTimer';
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
  Maximize2,
  Minimize2,
  RotateCw,
  BellRing,
  Upload,
  Trash2,
  EyeOff,
  Flame,
  BatteryCharging,
  CloudRain,
} from 'lucide-react';

interface ClockDisguiseProps {
  onTriggerSecretUnlock: () => void;
  isBackgroundActive?: boolean;
  backgroundRecordingState?: {isRecording: boolean; durationSec: number};
  liveCameraStream?: MediaStream | null;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  forceBlackoutSignal?: boolean;
  onClearBlackoutSignal?: () => void;
  onQuickStealthBlackout?: () => void;
}

export const ClockDisguise: React.FC<ClockDisguiseProps> = ({
  onTriggerSecretUnlock,
  backgroundRecordingState,
  isFullscreen = false,
  onToggleFullscreen,
  forceBlackoutSignal = false,
  onClearBlackoutSignal,
  onQuickStealthBlackout,
}) => {
  const [activeTab, setActiveTab] = useState<
    'clock' | 'world' | 'alarms' | 'pomodoro' | 'timer' | 'stopwatch' | 'display'
  >('clock');
  const [time, setTime] = useState(new Date());
  const [settings, setSettings] = useState<DisguiseSettings | null>(null);

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [isBlackoutMode, setIsBlackoutMode] = useState(false);
  const [manualDimMode, setManualDimMode] = useState(false);

  useEffect(() => {
    if (forceBlackoutSignal) {
      setIsBlackoutMode(true);
      onClearBlackoutSignal?.();
    }
  }, [forceBlackoutSignal, onClearBlackoutSignal]);
  const [isAutoDimmed, setIsAutoDimmed] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [ambientType, setAmbientType] = useState<AmbientSoundType>('off');
  const [batteryStatus, setBatteryStatus] = useState<{pct: number; charging: boolean} | null>(null);
  const [nightScheduleDim, setNightScheduleDim] = useState<boolean>(() => {
    try {
      return localStorage.getItem('chronocam_clock_night_sched') === 'true';
    } catch {
      return false;
    }
  });
  const [isViewportPortrait, setIsViewportPortrait] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : true
  );

  const longPressTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<any>(null);
  const soundFileInputRef = useRef<HTMLInputElement | null>(null);

  const isSilentRecording = !!backgroundRecordingState?.isRecording;

  useEffect(() => {
    let mounted = true;
    let batRef: {
      level: number;
      charging: boolean;
      addEventListener?: (t: string, cb: () => void) => void;
      removeEventListener?: (t: string, cb: () => void) => void;
    } | null = null;
    let updateBatCb: (() => void) | null = null;

    getSettings().then((s) => {
      if (mounted) setSettings(s);
    });
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener?: (t: string, cb: () => void) => void;
        removeEventListener?: (t: string, cb: () => void) => void;
      }>;
    };
    nav.getBattery?.().then((b) => {
      if (!mounted) return;
      batRef = b;
      const updateBat = () => {
        if (mounted) {
          setBatteryStatus({pct: Math.round(b.level * 100), charging: Boolean(b.charging)});
        }
      };
      updateBatCb = updateBat;
      updateBat();
      b.addEventListener?.('levelchange', updateBat);
      b.addEventListener?.('chargingchange', updateBat);
    }).catch(() => {});

    return () => {
      mounted = false;
      if (batRef && updateBatCb) {
        batRef.removeEventListener?.('levelchange', updateBatCb);
        batRef.removeEventListener?.('chargingchange', updateBatCb);
      }
      stopAmbientSoundscape();
    };
  }, []);

  const clockEngine = useClockEngine(settings, activeTab, isSilentRecording);

  useEffect(() => {
    const handleResize = () => {
      setIsViewportPortrait(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Clock tick & display refresh (paused while screen/tab hidden; instant sync on resume)
  const showSeconds = settings?.showSeconds ?? true;
  const tickStyle: ClockTickStyle = settings?.tickStyle ?? 'classic';
  const soundVolume = settings?.soundVolume ?? 0.8;

  useEffect(() => {
    const intervalMs = isBlackoutMode ? 30_000 : showSeconds ? 1000 : 15_000;
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        setTime(new Date());
      }
    };
    document.addEventListener('visibilitychange', onVis);

    const interval = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const now = new Date();
      setTime(now);
      if (
        soundEnabled &&
        tickStyle !== 'off' &&
        activeTab === 'clock' &&
        !isBlackoutMode &&
        !isAutoDimmed &&
        !isSilentRecording
      ) {
        playTickSound(tickStyle, soundVolume);
      }
    }, intervalMs);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    soundEnabled,
    tickStyle,
    soundVolume,
    activeTab,
    isBlackoutMode,
    isAutoDimmed,
    showSeconds,
    isSilentRecording,
  ]);

  // Power-saver auto-dim on idle
  const powerSaverAutoDim = settings?.powerSaverAutoDim ?? false;
  const autoDimSeconds = settings?.autoDimSeconds ?? 30;
  useEffect(() => {
    if (!powerSaverAutoDim || activeTab !== 'clock' || isBlackoutMode) {
      setIsAutoDimmed(false);
      return;
    }

    const resetIdle = () => {
      setIsAutoDimmed(false);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        setIsAutoDimmed(true);
      }, (autoDimSeconds || 30) * 1000);
    };

    resetIdle();
    window.addEventListener('pointerdown', resetIdle);
    window.addEventListener('keydown', resetIdle);

    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      window.removeEventListener('pointerdown', resetIdle);
      window.removeEventListener('keydown', resetIdle);
    };
  }, [powerSaverAutoDim, autoDimSeconds, activeTab, isBlackoutMode]);

  useEffect(() => {
    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator) {
          wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
        }
      } catch {}
    };
    void requestWakeLock();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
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

  const handleTouchStart = () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      if ('vibrate' in navigator && !isSilentRecording) {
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

  const updateSetting = async <K extends keyof DisguiseSettings>(
    key: K,
    value: DisguiseSettings[K]
  ) => {
    setSettings((prev) => (prev ? {...prev, [key]: value} : prev));
    const saved = await saveSettings({[key]: value});
    setSettings(saved);
  };

  const applyOrientation = async (next: ClockOrientation) => {
    await updateSetting('clockOrientation', next);
    try {
      const orientationApi = screen.orientation as unknown as {
        lock?: (o: string) => Promise<void>;
        unlock?: () => void;
      };
      if (next === 'auto') {
        orientationApi?.unlock?.();
      } else if (next === 'landscape') {
        await orientationApi?.lock?.('landscape');
      } else if (next === 'vertical') {
        await orientationApi?.lock?.('portrait');
      }
    } catch {}
  };

  const cycleOrientation = async () => {
    const current = settings?.clockOrientation || 'auto';
    let next: ClockOrientation;
    if (current === 'auto') {
      next = isViewportPortrait ? 'landscape' : 'vertical';
    } else if (current === 'landscape') {
      next = 'vertical';
    } else {
      next = 'landscape';
    }
    await applyOrientation(next);
  };

  const handleCustomAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await clockEngine.uploadCustomSound(file);
    if (res.ok && res.id) {
      setUploadStatus(`Added "${file.name}"`);
      await updateSetting('alarmSoundId', res.id);
    } else {
      setUploadStatus(res.error || 'Upload failed');
    }
    e.target.value = '';
    setTimeout(() => setUploadStatus(null), 3500);
  };

  const is24Hour = settings?.is24Hour ?? false;
  const dockStyle = settings?.dockStyle ?? 'apple_standby';
  const showDate = settings?.showDate ?? true;
  const oledBrightness = settings?.oledBrightness ?? 0.7;
  const colorTheme = settings?.colorTheme ?? 'amber';
  const clockOrientation: ClockOrientation = settings?.clockOrientation ?? 'auto';
  const manualRotation = settings?.clockRotation ?? 0;
  const clockFont: ClockFontStyle = settings?.clockFont ?? 'mono';
  const showAnalogDial = settings?.showAnalogDial ?? false;
  const hourlyChime = settings?.hourlyChime ?? false;
  const alarmSoundId = settings?.alarmSoundId ?? 'chime';
  const timerSoundId = settings?.timerSoundId ?? 'bell';
  const snoozeMinutes = settings?.snoozeMinutes ?? 5;
  const vibrateOnAlert = settings?.vibrateOnAlert ?? true;
  const timerAutoRepeat = settings?.timerAutoRepeat ?? false;

  const fontClass =
    clockFont === 'serif'
      ? 'font-serif'
      : clockFont === 'rounded'
        ? 'font-sans'
        : 'font-mono';

  const resolvedLayout: 'landscape' | 'vertical' =
    clockOrientation === 'auto' ? (isViewportPortrait ? 'vertical' : 'landscape') : clockOrientation;

  const effectiveRotation: 0 | 90 | 180 | 270 =
    manualRotation !== 0
      ? manualRotation
      : clockOrientation === 'landscape' && isViewportPortrait
        ? 90
        : 0;

  const isSidewaysRotated = effectiveRotation === 90 || effectiveRotation === 270;

  const themeColors = {
    amber: {
      text: 'text-amber-400',
      stroke: '#f59e0b',
      dimText: 'text-amber-500/70',
      activeTab: 'text-amber-400 border-amber-400',
      cardBg: 'bg-zinc-950/90 border-zinc-800',
    },
    emerald: {
      text: 'text-emerald-400',
      stroke: '#34d399',
      dimText: 'text-emerald-500/70',
      activeTab: 'text-emerald-400 border-emerald-400',
      cardBg: 'bg-zinc-950/90 border-zinc-800',
    },
    cyan: {
      text: 'text-cyan-400',
      stroke: '#22d3ee',
      dimText: 'text-cyan-500/70',
      activeTab: 'text-cyan-400 border-cyan-400',
      cardBg: 'bg-zinc-950/90 border-zinc-800',
    },
    red: {
      text: 'text-red-500',
      stroke: '#ef4444',
      dimText: 'text-red-500/70',
      activeTab: 'text-red-500 border-red-500',
      cardBg: 'bg-zinc-950/90 border-red-950/40',
    },
    mono: {
      text: 'text-zinc-100',
      stroke: '#f4f4f5',
      dimText: 'text-zinc-400',
      activeTab: 'text-white border-white',
      cardBg: 'bg-zinc-950/90 border-zinc-800',
    },
  }[colorTheme] || {
    text: 'text-amber-400',
    stroke: '#f59e0b',
    dimText: 'text-amber-500/70',
    activeTab: 'text-amber-400 border-amber-400',
    cardBg: 'bg-zinc-950/90 border-zinc-800',
  };

  const hours = is24Hour
    ? String(time.getHours()).padStart(2, '0')
    : String(time.getHours() % 12 || 12).padStart(2, '0');
  const minutes = String(time.getMinutes()).padStart(2, '0');
  const seconds = String(time.getSeconds()).padStart(2, '0');
  const ampm = time.getHours() >= 12 ? 'PM' : 'AM';

  // Analog hand angles
  const secAngle = time.getSeconds() * 6;
  const minAngle = time.getMinutes() * 6 + time.getSeconds() * 0.1;
  const hourAngle = ((time.getHours() % 12) + time.getMinutes() / 60) * 30;

  // Subtle OLED burn-in protection shift (1-2px per minute)
  const shiftX = (time.getMinutes() % 3) - 1;
  const shiftY = (Math.floor(time.getMinutes() / 3) % 3) - 1;

  const dateString = time.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  const inBedtimeWindow =
    nightScheduleDim && (time.getHours() >= 23 || time.getHours() < 6);

  const displayBrightness = isBlackoutMode
    ? 0.02
    : manualDimMode || isAutoDimmed || inBedtimeWindow
      ? Math.min(0.14, oledBrightness)
      : oledBrightness;

  const lastTapRef = useRef<number>(0);
  const handleBlackoutScreenClick = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 350) {
      handleTouchEnd();
      setIsBlackoutMode(false);
    }
    lastTapRef.current = now;
  };

  return (
    <div
      className="fixed inset-0 bg-black flex items-center justify-center overflow-hidden select-none"
      onClick={() => {
        if (isBlackoutMode) handleBlackoutScreenClick();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Global Ringing Alarm Overlay */}
      {clockEngine.ringingAlarm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4">
          <div className="w-full max-w-xs rounded-2xl bg-zinc-950 border border-amber-500/50 p-6 text-center shadow-2xl">
            <BellRing className="w-12 h-12 text-amber-400 mx-auto mb-3 animate-bounce" />
            <h2 className="text-3xl font-mono font-bold text-white mb-1 tabular-nums">
              {clockEngine.ringingAlarm.time}
            </h2>
            <p className="text-sm text-zinc-400 mb-6">{clockEngine.ringingAlarm.label}</p>
            <div className="space-y-3">
              <button
                onClick={clockEngine.dismissAlarm}
                className="w-full py-3 rounded-xl bg-amber-500 text-black font-semibold hover:bg-amber-400 transition"
              >
                Dismiss Alarm
              </button>
              <button
                onClick={clockEngine.snoozeAlarm}
                className="w-full py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 text-sm hover:bg-zinc-800 transition"
              >
                Snooze ({snoozeMinutes} min)
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        className="bg-black text-zinc-100 select-none flex flex-col justify-between overflow-hidden shrink-0 transition-transform duration-300"
        style={{
          width: isSidewaysRotated ? '100dvh' : '100vw',
          height: isSidewaysRotated ? '100vw' : '100dvh',
          transform: effectiveRotation ? `rotate(${effectiveRotation}deg)` : undefined,
        }}
      >
        {isBlackoutMode && (
          <div className="fixed inset-0 z-40 bg-black flex flex-col items-center justify-center cursor-pointer">
            <div
              className="p-8 select-none"
              onPointerDown={handleTouchStart}
              onPointerUp={handleTouchEnd}
              onPointerCancel={handleTouchEnd}
              onPointerLeave={handleTouchEnd}
              onContextMenu={(e) => e.preventDefault()}
            >
              <div className="opacity-[0.03] font-mono text-5xl text-zinc-600">
                {hours}:{minutes}
              </div>
            </div>
          </div>
        )}

        {/* Top Bar */}
        <div className="flex items-center justify-between px-3.5 sm:px-5 py-3.5 border-b border-zinc-900/60 z-10 gap-2">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <ClockLogo className="w-6 h-6 shrink-0" />
            <span className="text-sm font-semibold tracking-tight text-zinc-100 whitespace-nowrap shrink-0">
              Clock
            </span>
            <button
              onClick={() => updateSetting('is24Hour', !is24Hour)}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] font-mono font-medium text-zinc-400 hover:text-white transition whitespace-nowrap"
            >
              {is24Hour ? '24H' : '12H'}
            </button>
            <button
              onClick={cycleOrientation}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition whitespace-nowrap ${
                clockOrientation !== 'auto'
                  ? 'bg-zinc-900 border-amber-500/40 text-amber-300'
                  : 'bg-black border-zinc-900 text-zinc-500 hover:text-white'
              }`}
              title="Rotate between Landscape and Vertical clock"
            >
              <RotateCw className={`w-3 h-3 ${clockOrientation !== 'auto' ? 'text-amber-400' : ''}`} />
              <span>{resolvedLayout === 'landscape' ? 'Landscape' : 'Vertical'}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {(clockEngine.isTimerRunning || clockEngine.isSwRunning) &&
              activeTab !== 'timer' &&
              activeTab !== 'stopwatch' && (
                <button
                  onClick={() => setActiveTab(clockEngine.isTimerRunning ? 'timer' : 'stopwatch')}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11px] font-mono text-amber-300 tabular-nums"
                  title="Jump to active Timer / Stopwatch"
                >
                  {clockEngine.isTimerRunning
                    ? `T ${Math.floor(clockEngine.timerRemainingSec / 60)}:${String(clockEngine.timerRemainingSec % 60).padStart(2, '0')}`
                    : `SW ${Math.floor(clockEngine.swDisplayMs / 60000)}:${String(Math.floor((clockEngine.swDisplayMs / 1000) % 60)).padStart(2, '0')}`}
                </button>
              )}

            {onToggleFullscreen && (
              <button
                data-fullscreen-toggle="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFullscreen();
                }}
                className={`p-2 rounded-lg border transition-colors ${
                  isFullscreen
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-400'
                    : 'bg-black border-zinc-900 text-zinc-600 hover:text-zinc-200'
                }`}
                title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}

            <button
              onClick={(e) => {
                e.stopPropagation();
                if (onQuickStealthBlackout) {
                  onQuickStealthBlackout();
                } else {
                  setIsBlackoutMode(true);
                }
              }}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg border bg-black border-zinc-900 text-zinc-500 hover:border-amber-500/50 hover:text-amber-300 text-xs font-medium transition-colors whitespace-nowrap"
              title="1-Tap Fullscreen + Black Screen Stealth Blackout (Double-tap screen to wake)"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Blackout</span>
            </button>

            <button
              onClick={() => setManualDimMode((d) => !d)}
              className={`p-2 rounded-lg border transition-colors ${
                manualDimMode
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-black border-zinc-900 text-zinc-600 hover:text-amber-400'
              }`}
              title={manualDimMode ? 'Restore Clock Brightness' : 'Nightstand Soft Dim (Battery Saver)'}
            >
              <Moon className="w-4 h-4" />
            </button>

            <button
              onClick={() => {
                const order: AmbientSoundType[] = ['off', 'rain', 'brown', 'fan'];
                const next = order[(order.indexOf(ambientType) + 1) % order.length];
                setAmbientType(next);
                if (next === 'off') stopAmbientSoundscape();
                else startAmbientSoundscape(next, soundVolume);
              }}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                ambientType !== 'off'
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-black border-zinc-900 text-zinc-600 hover:text-zinc-300'
              }`}
              title="Bedside ambient sleep soundscape (Rain / Brown Noise / Fan)"
            >
              <CloudRain className="w-3.5 h-3.5" />
              <span className="hidden md:inline capitalize">
                {ambientType === 'off' ? 'Ambient' : ambientType}
              </span>
            </button>

            <button
              onClick={() => setSoundEnabled(!soundEnabled)}
              className={`p-2 rounded-lg border transition-colors ${
                soundEnabled
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-black border-zinc-900 text-zinc-600 hover:text-zinc-300'
              }`}
              title="Toggle Tick Sound"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Main Face Area */}
        <div
          className="flex-1 flex flex-col items-center justify-center p-4 overflow-y-auto transition-opacity duration-500"
          style={{opacity: displayBrightness}}
        >
          {activeTab === 'clock' && (
            <div
              className="w-full max-w-4xl flex flex-col items-center transition-transform duration-1000"
              style={{transform: `translate(${shiftX}px, ${shiftY}px)`}}
            >
              {showAnalogDial && (
                <div className="mb-3">
                  <svg viewBox="0 0 120 120" className="w-28 h-28 sm:w-32 sm:h-32">
                    <circle
                      cx="60"
                      cy="60"
                      r="54"
                      fill="rgba(9,9,11,0.9)"
                      stroke="#27272a"
                      strokeWidth="2.5"
                    />
                    {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
                      <line
                        key={deg}
                        x1="60"
                        y1="10"
                        x2="60"
                        y2="16"
                        stroke="#52525b"
                        strokeWidth={deg % 90 === 0 ? '2.5' : '1.4'}
                        transform={`rotate(${deg} 60 60)`}
                      />
                    ))}
                    <line
                      x1="60"
                      y1="60"
                      x2="60"
                      y2="30"
                      stroke={themeColors.stroke}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      transform={`rotate(${hourAngle} 60 60)`}
                    />
                    <line
                      x1="60"
                      y1="60"
                      x2="60"
                      y2="20"
                      stroke="#e4e4e7"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      transform={`rotate(${minAngle} 60 60)`}
                    />
                    {showSeconds && (
                      <line
                        x1="60"
                        y1="66"
                        x2="60"
                        y2="16"
                        stroke={themeColors.stroke}
                        strokeWidth="1.2"
                        strokeLinecap="round"
                        transform={`rotate(${secAngle} 60 60)`}
                      />
                    )}
                    <circle cx="60" cy="60" r="3" fill={themeColors.stroke} />
                  </svg>
                </div>
              )}

              {dockStyle === 'apple_standby' ? (
                <div
                  className="relative cursor-pointer select-none py-4 px-4 flex flex-col items-center"
                  onPointerDown={handleTouchStart}
                  onPointerUp={handleTouchEnd}
                  onPointerLeave={handleTouchEnd}
                  onPointerCancel={handleTouchEnd}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  {showDate && (
                    <div className="text-sm sm:text-base font-semibold tracking-wider text-zinc-500 uppercase mb-4 flex items-center gap-3">
                      <span>{dateString}</span>
                      {!is24Hour && (
                        <span className="font-mono text-xs text-amber-500/80 font-bold">{ampm}</span>
                      )}
                      {showSeconds && (
                        <span className="font-mono text-xs text-zinc-600">SEC {seconds}</span>
                      )}
                    </div>
                  )}

                  <div
                    className={`flex items-center justify-center gap-4 sm:gap-6 my-2 ${
                      resolvedLayout === 'landscape' ? 'flex-row' : 'flex-col'
                    }`}
                  >
                    <div
                      className={`${
                        resolvedLayout === 'landscape'
                          ? 'w-40 h-36 sm:w-56 sm:h-52 md:w-64 md:h-60'
                          : 'w-48 h-36 sm:w-52 sm:h-40'
                      } rounded-3xl ${themeColors.cardBg} border flex flex-col items-center justify-center shadow-2xl relative overflow-hidden`}
                    >
                      <span
                        className={`text-7xl sm:text-8xl md:text-9xl font-bold ${fontClass} tracking-tight tabular-nums ${themeColors.text}`}
                      >
                        {hours}
                      </span>
                      <span className="absolute bottom-3 text-[10px] font-semibold text-zinc-600 uppercase tracking-widest">
                        HOURS
                      </span>
                    </div>

                    <div
                      className={`${
                        resolvedLayout === 'landscape'
                          ? 'w-40 h-36 sm:w-56 sm:h-52 md:w-64 md:h-60'
                          : 'w-48 h-36 sm:w-52 sm:h-40'
                      } rounded-3xl ${themeColors.cardBg} border flex flex-col items-center justify-center shadow-2xl relative overflow-hidden`}
                    >
                      <span
                        className={`text-7xl sm:text-8xl md:text-9xl font-bold ${fontClass} tracking-tight tabular-nums ${themeColors.text}`}
                      >
                        {minutes}
                      </span>
                      <span className="absolute bottom-3 text-[10px] font-semibold text-zinc-600 uppercase tracking-widest">
                        MINUTES
                      </span>
                    </div>
                  </div>

                  {!isSilentRecording && (
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-4 text-[11px] text-zinc-600 font-mono tracking-wide">
                      <span>StandBy Dock</span>
                      {batteryStatus && (
                        <span className="flex items-center gap-1 text-zinc-500">
                          <BatteryCharging
                            className={`w-3.5 h-3.5 ${batteryStatus.charging ? 'text-emerald-400' : 'text-zinc-500'}`}
                          />
                          {batteryStatus.pct}%
                        </span>
                      )}
                      {clockEngine.nextAlarm && (
                        <span className="flex items-center gap-1 text-zinc-500">
                          <Bell className="w-3 h-3 text-amber-500/70" />
                          {clockEngine.nextAlarm.time}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div
                  className="relative inline-block cursor-pointer select-none rounded-2xl p-6 text-center"
                  onPointerDown={handleTouchStart}
                  onPointerUp={handleTouchEnd}
                  onPointerLeave={handleTouchEnd}
                  onPointerCancel={handleTouchEnd}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  {showDate && (
                    <div className="text-sm font-medium tracking-widest text-zinc-500 uppercase mb-4 flex items-center justify-center gap-2">
                      <span>{dateString}</span>
                      {!is24Hour && (
                        <span className="text-amber-500 font-mono text-xs font-semibold">
                          {ampm}
                        </span>
                      )}
                    </div>
                  )}

                  <div
                    className={`flex items-center justify-center ${
                      resolvedLayout === 'vertical' ? 'flex-col leading-none gap-1' : 'flex-row items-baseline'
                    }`}
                  >
                    <span
                      className={`text-6xl sm:text-7xl md:text-8xl ${fontClass} font-medium tracking-tighter tabular-nums ${themeColors.text}`}
                    >
                      {hours}
                    </span>
                    {resolvedLayout === 'landscape' && (
                      <span
                        className={`text-6xl sm:text-7xl md:text-8xl ${fontClass} font-medium animate-clock-colon mx-1 ${themeColors.text}`}
                      >
                        :
                      </span>
                    )}
                    <span
                      className={`text-6xl sm:text-7xl md:text-8xl ${fontClass} font-medium tracking-tighter tabular-nums ${themeColors.text}`}
                    >
                      {minutes}
                    </span>
                    {showSeconds && (
                      <span
                        className={`text-2xl sm:text-3xl md:text-4xl ${fontClass} font-medium ${
                          resolvedLayout === 'landscape' ? 'ml-2' : 'mt-2'
                        } tabular-nums ${themeColors.dimText}`}
                      >
                        {seconds}
                      </span>
                    )}
                  </div>

                  {!isSilentRecording && (
                    <div className="mt-6 flex items-center justify-center gap-4 text-[11px] text-zinc-600 font-mono">
                      <span>Bedside Clock</span>
                      {clockEngine.nextAlarm && (
                        <span className="flex items-center gap-1 text-zinc-500">
                          <Bell className="w-3 h-3 text-amber-500/70" />
                          {clockEngine.nextAlarm.time}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'world' && <WorldClock is24Hour={is24Hour} themeColor={themeColors.text} />}

          {activeTab === 'alarms' && (
            <AlarmManager
              themeColor={themeColors.text}
              alarms={clockEngine.alarms}
              snoozeUntil={clockEngine.snoozeUntil}
              defaultSoundId={alarmSoundId}
              soundVolume={soundVolume}
              customSounds={clockEngine.customSounds}
              onToggleAlarm={clockEngine.toggleAlarm}
              onDeleteAlarm={clockEngine.deleteAlarm}
              onAddAlarm={clockEngine.addAlarm}
              onDismissAlarm={clockEngine.dismissAlarm}
            />
          )}

          {activeTab === 'pomodoro' && (
            <PomodoroTimer
              soundId={timerSoundId}
              soundVolume={soundVolume}
              vibrateOnAlert={vibrateOnAlert}
              isSilentRecording={isSilentRecording}
              themeAccentText={themeColors.text}
              themeAccentStroke={themeColors.stroke}
            />
          )}

          {activeTab === 'timer' && (
            <TimerStopwatch
              mode="timer"
              timerMinutes={clockEngine.timerMinutes}
              timerSeconds={clockEngine.timerSeconds}
              timerRemainingSec={clockEngine.timerRemainingSec}
              isTimerRunning={clockEngine.isTimerRunning}
              timerDoneBanner={clockEngine.timerDoneBanner}
              timerAutoRepeat={timerAutoRepeat}
              timerSoundId={timerSoundId}
              soundVolume={soundVolume}
              customSounds={clockEngine.customSounds}
              onStartTimer={clockEngine.startTimer}
              onPauseTimer={clockEngine.pauseTimer}
              onResetTimer={clockEngine.resetTimer}
              onSetTimerDuration={clockEngine.setTimerDuration}
              onDismissTimerBanner={clockEngine.dismissTimerBanner}
              onChangeTimerSound={(sid) => void updateSetting('timerSoundId', sid)}
              onToggleTimerAutoRepeat={(rep) => void updateSetting('timerAutoRepeat', rep)}
              swDisplayMs={clockEngine.swDisplayMs}
              isSwRunning={clockEngine.isSwRunning}
              swLaps={clockEngine.swLaps}
              onStartStopwatch={clockEngine.startStopwatch}
              onPauseStopwatch={clockEngine.pauseStopwatch}
              onResetStopwatch={clockEngine.resetStopwatch}
              onLapStopwatch={clockEngine.lapStopwatch}
            />
          )}

          {activeTab === 'stopwatch' && (
            <TimerStopwatch
              mode="stopwatch"
              timerMinutes={clockEngine.timerMinutes}
              timerSeconds={clockEngine.timerSeconds}
              timerRemainingSec={clockEngine.timerRemainingSec}
              isTimerRunning={clockEngine.isTimerRunning}
              timerDoneBanner={clockEngine.timerDoneBanner}
              timerAutoRepeat={timerAutoRepeat}
              timerSoundId={timerSoundId}
              soundVolume={soundVolume}
              customSounds={clockEngine.customSounds}
              onStartTimer={clockEngine.startTimer}
              onPauseTimer={clockEngine.pauseTimer}
              onResetTimer={clockEngine.resetTimer}
              onSetTimerDuration={clockEngine.setTimerDuration}
              onDismissTimerBanner={clockEngine.dismissTimerBanner}
              onChangeTimerSound={(sid) => void updateSetting('timerSoundId', sid)}
              onToggleTimerAutoRepeat={(rep) => void updateSetting('timerAutoRepeat', rep)}
              swDisplayMs={clockEngine.swDisplayMs}
              isSwRunning={clockEngine.isSwRunning}
              swLaps={clockEngine.swLaps}
              onStartStopwatch={clockEngine.startStopwatch}
              onPauseStopwatch={clockEngine.pauseStopwatch}
              onResetStopwatch={clockEngine.resetStopwatch}
              onLapStopwatch={clockEngine.lapStopwatch}
            />
          )}

          {activeTab === 'display' && (
            <div className="w-full max-w-md rounded-2xl bg-zinc-950 border border-zinc-800 p-5 space-y-4 text-left max-h-full overflow-y-auto">
              <div>
                <h4 className="text-sm font-semibold uppercase tracking-wider text-zinc-200 flex items-center gap-2">
                  <LayoutTemplate className="w-4 h-4 text-amber-500" />
                  Clock Settings & Sounds
                </h4>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Customize clock look, bedside brightness, alarm & timer ringtones, and upload custom sounds.
                </p>
              </div>

              {/* Orientation & Screen Rotation */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="block text-xs text-zinc-400 mb-1.5">Screen Orientation</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['auto', 'vertical', 'landscape'] as ClockOrientation[]).map((ori) => (
                      <button
                        key={ori}
                        onClick={() => applyOrientation(ori)}
                        className={`py-2 px-1.5 rounded-xl border text-[11px] capitalize font-medium transition ${
                          clockOrientation === ori
                            ? 'border-amber-500 bg-amber-500/10 text-white'
                            : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {ori}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs text-zinc-400 mb-1.5">Manual Angle</span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {([0, 90, 180, 270] as const).map((deg) => (
                      <button
                        key={deg}
                        onClick={() => updateSetting('clockRotation', deg)}
                        className={`py-2 rounded-lg border text-[11px] font-mono transition ${
                          manualRotation === deg
                            ? 'border-amber-500 bg-amber-500/10 text-white'
                            : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Typography & Face Layout */}
              <div>
                <span className="block text-xs text-zinc-400 mb-1.5">Clock Font Style</span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {id: 'mono', label: 'Digital Mono'},
                      {id: 'rounded', label: 'Clean Sans'},
                      {id: 'serif', label: 'Classic Serif'},
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      onClick={() => updateSetting('clockFont', f.id)}
                      className={`py-2 px-2 rounded-xl border text-xs font-medium transition ${
                        clockFont === f.id
                          ? 'border-amber-500 bg-amber-500/10 text-white'
                          : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => updateSetting('dockStyle', 'apple_standby')}
                  className={`p-3 rounded-xl border text-left transition ${
                    dockStyle === 'apple_standby'
                      ? 'border-amber-500 bg-amber-500/10 text-white'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white'
                  }`}
                >
                  <div className="text-xs font-semibold">StandBy Cards</div>
                  <div className="text-[10px] text-zinc-500 mt-0.5">Dual bedside blocks</div>
                </button>

                <button
                  onClick={() => updateSetting('dockStyle', 'minimal_oled')}
                  className={`p-3 rounded-xl border text-left transition ${
                    dockStyle === 'minimal_oled'
                      ? 'border-amber-500 bg-amber-500/10 text-white'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white'
                  }`}
                >
                  <div className="text-xs font-semibold">Inline Digits</div>
                  <div className="text-[10px] text-zinc-500 mt-0.5">Classic digital face</div>
                </button>
              </div>

              {/* Colors & Brightness */}
              <div>
                <div className="flex justify-between text-xs text-zinc-400 mb-1.5">
                  <span>Display Brightness</span>
                  <span className="font-mono">{Math.round(oledBrightness * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0.05"
                  max="1.0"
                  step="0.05"
                  value={oledBrightness}
                  onChange={(e) => updateSetting('oledBrightness', parseFloat(e.target.value))}
                  className="w-full accent-amber-500 bg-zinc-800 h-2 rounded-lg cursor-pointer"
                />
              </div>

              <div>
                <span className="block text-xs text-zinc-400 mb-1.5">Digit Color</span>
                <div className="grid grid-cols-5 gap-2">
                  {(['amber', 'emerald', 'cyan', 'red', 'mono'] as const).map((color) => (
                    <button
                      key={color}
                      onClick={() => updateSetting('colorTheme', color)}
                      className={`h-9 rounded-lg border text-xs capitalize font-medium flex items-center justify-center transition ${
                        colorTheme === color
                          ? 'border-amber-400 bg-zinc-800 text-white'
                          : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {color}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sounds & Custom Audio Section */}
              <div className="pt-2 border-t border-zinc-900 space-y-3">
                <div className="text-xs font-semibold text-zinc-300">Sounds & Ringtones</div>

                <div>
                  <div className="flex justify-between text-xs text-zinc-400 mb-1">
                    <span>Alert Volume</span>
                    <span className="font-mono">{Math.round(soundVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.1"
                    max="1.0"
                    step="0.05"
                    value={soundVolume}
                    onChange={(e) => updateSetting('soundVolume', parseFloat(e.target.value))}
                    className="w-full accent-amber-500 bg-zinc-800 h-2 rounded-lg cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Default Alarm Sound
                    </label>
                    <div className="flex gap-1.5">
                      <select
                        value={alarmSoundId}
                        onChange={(e) => updateSetting('alarmSoundId', e.target.value)}
                        className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-zinc-200"
                      >
                        {CLOCK_SOUND_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                        {clockEngine.customSounds.map((cs) => (
                          <option key={cs.id} value={`custom:${cs.id}`}>
                            Custom: {cs.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void previewClockSound(alarmSoundId, soundVolume)}
                        className="px-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-amber-400 hover:bg-zinc-800"
                        title="Test sound"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Default Timer Sound
                    </label>
                    <div className="flex gap-1.5">
                      <select
                        value={timerSoundId}
                        onChange={(e) => updateSetting('timerSoundId', e.target.value)}
                        className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-zinc-200"
                      >
                        {CLOCK_SOUND_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                        {clockEngine.customSounds.map((cs) => (
                          <option key={cs.id} value={`custom:${cs.id}`}>
                            Custom: {cs.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void previewClockSound(timerSoundId, soundVolume)}
                        className="px-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-amber-400 hover:bg-zinc-800"
                        title="Test sound"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Upload Custom Audio */}
                <div>
                  <input
                    ref={soundFileInputRef}
                    type="file"
                    accept="audio/*"
                    onChange={handleCustomAudioUpload}
                    className="hidden"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => soundFileInputRef.current?.click()}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 hover:bg-zinc-800 transition"
                    >
                      <Upload className="w-3.5 h-3.5 text-amber-400" />
                      Upload Custom Alarm/Timer Audio
                    </button>
                    <button
                      type="button"
                      onClick={stopAlertSound}
                      className="text-[11px] text-zinc-500 hover:text-zinc-300"
                    >
                      Stop Preview
                    </button>
                  </div>
                  {uploadStatus && (
                    <p className="text-[11px] text-amber-400 mt-1">{uploadStatus}</p>
                  )}
                  {clockEngine.customSounds.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {clockEngine.customSounds.map((cs) => (
                        <div
                          key={cs.id}
                          className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-900/70 border border-zinc-800/70 text-[11px]"
                        >
                          <span className="truncate text-zinc-300">{cs.name}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => void previewClockSound(`custom:${cs.id}`, soundVolume)}
                              className="text-amber-400 hover:text-amber-300"
                            >
                              Play
                            </button>
                            <button
                              type="button"
                              onClick={() => void clockEngine.removeCustomSound(cs.id)}
                              className="text-zinc-500 hover:text-red-400"
                              title="Remove custom audio"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Tick Style & Snooze Duration */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Tick Sound Style</label>
                    <select
                      value={tickStyle}
                      onChange={(e) => updateSetting('tickStyle', e.target.value as ClockTickStyle)}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-zinc-200"
                    >
                      <option value="classic">Classic Quartz</option>
                      <option value="soft">Soft Bedside</option>
                      <option value="wood">Wood Block</option>
                      <option value="off">Silent</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Snooze Length</label>
                    <select
                      value={snoozeMinutes}
                      onChange={(e) =>
                        updateSetting(
                          'snoozeMinutes',
                          parseInt(e.target.value, 10) as 1 | 5 | 10 | 15
                        )
                      }
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-zinc-200"
                    >
                      <option value={1}>1 min</option>
                      <option value={5}>5 min</option>
                      <option value={10}>10 min</option>
                      <option value={15}>15 min</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Toggles */}
              <div className="space-y-2.5 pt-2 border-t border-zinc-900">
                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>Show Seconds (Off saves battery)</span>
                  <input
                    type="checkbox"
                    checked={showSeconds}
                    onChange={(e) => updateSetting('showSeconds', e.target.checked)}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>

                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>Show Date</span>
                  <input
                    type="checkbox"
                    checked={showDate}
                    onChange={(e) => updateSetting('showDate', e.target.checked)}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>

                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>Show Analog Dial Above Digits</span>
                  <input
                    type="checkbox"
                    checked={showAnalogDial}
                    onChange={(e) => updateSetting('showAnalogDial', e.target.checked)}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>

                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>Hourly Chime (gentle chime on the hour)</span>
                  <input
                    type="checkbox"
                    checked={hourlyChime}
                    onChange={(e) => updateSetting('hourlyChime', e.target.checked)}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>

                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>Vibrate on Alarm & Timer Completion</span>
                  <input
                    type="checkbox"
                    checked={vibrateOnAlert}
                    onChange={(e) => updateSetting('vibrateOnAlert', e.target.checked)}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>

                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>Auto-Dim on Idle (Battery Saver)</span>
                  <input
                    type="checkbox"
                    checked={powerSaverAutoDim}
                    onChange={(e) => updateSetting('powerSaverAutoDim', e.target.checked)}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>

                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>Bedtime Night Schedule Dim (23:00–06:00)</span>
                  <input
                    type="checkbox"
                    checked={nightScheduleDim}
                    onChange={(e) => {
                      const v = e.target.checked;
                      setNightScheduleDim(v);
                      try {
                        localStorage.setItem('chronocam_clock_night_sched', String(v));
                      } catch {}
                    }}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>

                {powerSaverAutoDim && (
                  <div className="flex items-center justify-between text-xs text-zinc-400 pl-2">
                    <span>Auto-Dim Delay</span>
                    <div className="flex gap-1">
                      {[15, 30, 60, 120].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => updateSetting('autoDimSeconds', sec)}
                          className={`px-2 py-1 rounded-md border font-mono text-[11px] ${
                            autoDimSeconds === sec
                              ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 space-y-2 border-t border-zinc-900">
                {onToggleFullscreen && (
                  <button
                    data-fullscreen-toggle="true"
                    onClick={onToggleFullscreen}
                    className="w-full flex items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition"
                  >
                    {isFullscreen ? (
                      <>
                        <Minimize2 className="w-4 h-4 text-amber-400" />
                        Exit Fullscreen Mode
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-4 h-4 text-amber-400" />
                        Enter Fullscreen Mode
                      </>
                    )}
                  </button>
                )}
                <PWAInstallButton />
              </div>
            </div>
          )}
        </div>

        {/* Bottom Navigation Bar */}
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
            className={`flex flex-col items-center gap-1 min-w-[44px] py-1 transition-colors relative ${
              activeTab === 'alarms' ? themeColors.text : 'text-zinc-600 hover:text-zinc-400'
            }`}
          >
            <Bell className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight">Alarms</span>
          </button>

          <button
            onClick={() => setActiveTab('pomodoro')}
            className={`flex flex-col items-center gap-1 min-w-[44px] py-1 transition-colors relative ${
              activeTab === 'pomodoro' ? themeColors.text : 'text-zinc-600 hover:text-zinc-400'
            }`}
          >
            <Flame className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight">Focus</span>
          </button>

          <button
            onClick={() => setActiveTab('timer')}
            className={`flex flex-col items-center gap-1 min-w-[50px] py-1 transition-colors relative ${
              activeTab === 'timer' ? themeColors.text : 'text-zinc-600 hover:text-zinc-400'
            }`}
          >
            <Timer className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight">Timer</span>
            {clockEngine.isTimerRunning && (
              <span className="absolute top-1 right-2.5 w-1.5 h-1.5 rounded-full bg-amber-400" />
            )}
          </button>

          <button
            onClick={() => setActiveTab('stopwatch')}
            className={`flex flex-col items-center gap-1 min-w-[50px] py-1 transition-colors relative ${
              activeTab === 'stopwatch' ? themeColors.text : 'text-zinc-600 hover:text-zinc-400'
            }`}
          >
            <Watch className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight">Stopwatch</span>
            {clockEngine.isSwRunning && (
              <span className="absolute top-1 right-2.5 w-1.5 h-1.5 rounded-full bg-emerald-400" />
            )}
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
    </div>
  );
};
