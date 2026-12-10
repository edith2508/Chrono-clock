import {useState, useEffect, useRef, useCallback} from 'react';
import {AlarmItem, ClockSoundId, CustomSoundItem, DisguiseSettings} from '../types';
import {
  deleteCustomSound,
  getAlarms,
  getCustomSounds,
  saveAlarms,
  saveCustomSound,
} from '../services/storage';
import {
  playHourlyChime,
  playTimerCompletionSound,
  startAlarmChime,
  stopAlarmChime,
} from '../services/sound';

const TIMER_KEY = 'chronocam_clock_timer_v1';
const SW_KEY = 'chronocam_clock_sw_v1';

interface PersistedTimerState {
  timerMinutes: number;
  timerSeconds: number;
  pausedRemainingSec: number;
  targetEndAt: number | null;
  isRunning: boolean;
}

interface PersistedSwState {
  accumMs: number;
  startedAt: number | null;
  isRunning: boolean;
  laps: number[];
}

function readTimerStorage(): PersistedTimerState {
  try {
    const raw = localStorage.getItem(TIMER_KEY);
    if (raw) {
      const p = JSON.parse(raw) as PersistedTimerState;
      return {
        timerMinutes: typeof p.timerMinutes === 'number' ? p.timerMinutes : 5,
        timerSeconds: typeof p.timerSeconds === 'number' ? p.timerSeconds : 0,
        pausedRemainingSec: typeof p.pausedRemainingSec === 'number' ? p.pausedRemainingSec : 300,
        targetEndAt: p.targetEndAt ?? null,
        isRunning: !!p.isRunning,
      };
    }
  } catch {}
  return {
    timerMinutes: 5,
    timerSeconds: 0,
    pausedRemainingSec: 300,
    targetEndAt: null,
    isRunning: false,
  };
}

function readSwStorage(): PersistedSwState {
  try {
    const raw = localStorage.getItem(SW_KEY);
    if (raw) {
      const p = JSON.parse(raw) as PersistedSwState;
      return {
        accumMs: typeof p.accumMs === 'number' ? p.accumMs : 0,
        startedAt: p.startedAt ?? null,
        isRunning: !!p.isRunning,
        laps: Array.isArray(p.laps) ? p.laps : [],
      };
    }
  } catch {}
  return {accumMs: 0, startedAt: null, isRunning: false, laps: []};
}

export function useClockEngine(
  settings: DisguiseSettings | null,
  activeTab: string,
  isSilentRecording = false
) {
  // Alarms
  const [alarms, setAlarms] = useState<AlarmItem[]>([]);
  const [ringingAlarm, setRingingAlarm] = useState<AlarmItem | null>(null);
  const [snoozeUntil, setSnoozeUntil] = useState<number | null>(null);
  const snoozedAlarmRef = useRef<AlarmItem | null>(null);
  const lastTriggeredMinuteRef = useRef<string>('');

  // Custom Sounds
  const [customSounds, setCustomSounds] = useState<CustomSoundItem[]>([]);

  // Timer (wall-clock persisted)
  const [timerState, setTimerState] = useState<PersistedTimerState>(() => readTimerStorage());
  const [timerRemainingSec, setTimerRemainingSec] = useState<number>(() => {
    const s = readTimerStorage();
    if (s.isRunning && s.targetEndAt) {
      return Math.max(0, Math.ceil((s.targetEndAt - Date.now()) / 1000));
    }
    return s.pausedRemainingSec;
  });
  const [timerDoneBanner, setTimerDoneBanner] = useState<string | null>(null);

  // Stopwatch (wall-clock persisted)
  const [swState, setSwState] = useState<PersistedSwState>(() => readSwStorage());
  const [swDisplayMs, setSwDisplayMs] = useState<number>(() => {
    const s = readSwStorage();
    return s.isRunning && s.startedAt ? s.accumMs + (Date.now() - s.startedAt) : s.accumMs;
  });

  const lastHourlyChimeKeyRef = useRef<string>('');

  const persistTimer = useCallback((next: PersistedTimerState) => {
    setTimerState(next);
    try {
      localStorage.setItem(TIMER_KEY, JSON.stringify(next));
    } catch {}
  }, []);

  const persistSw = useCallback((next: PersistedSwState) => {
    setSwState(next);
    try {
      localStorage.setItem(SW_KEY, JSON.stringify(next));
    } catch {}
  }, []);

  useEffect(() => {
    getAlarms().then(setAlarms);
    getCustomSounds().then(setCustomSounds);
  }, []);

  // Always-on 250ms background scheduler for Timer + Alarms + Hourly Chime (independent of activeTab)
  useEffect(() => {
    const tick = () => {
      const nowMs = Date.now();
      const now = new Date(nowMs);

      // 1. Timer countdown check
      if (timerState.isRunning && timerState.targetEndAt) {
        const rem = Math.max(0, Math.ceil((timerState.targetEndAt - nowMs) / 1000));
        setTimerRemainingSec((prev) => (prev === rem ? prev : rem));
        if (rem <= 0) {
          const soundId = settings?.timerSoundId || 'bell';
          const vol = settings?.soundVolume ?? 0.8;
          playTimerCompletionSound(soundId, vol);
          if (settings?.vibrateOnAlert && 'vibrate' in navigator && !isSilentRecording) {
            navigator.vibrate([220, 120, 220]);
          }
          const durationSec = timerState.timerMinutes * 60 + timerState.timerSeconds;
          setTimerDoneBanner(`Timer completed (${timerState.timerMinutes}m ${timerState.timerSeconds}s)`);

          if (settings?.timerAutoRepeat && durationSec > 0) {
            persistTimer({
              ...timerState,
              pausedRemainingSec: durationSec,
              targetEndAt: nowMs + durationSec * 1000,
              isRunning: true,
            });
          } else {
            persistTimer({
              ...timerState,
              pausedRemainingSec: 0,
              targetEndAt: null,
              isRunning: false,
            });
          }
        }
      }

      // 2. Snooze check
      if (snoozeUntil && nowMs >= snoozeUntil && snoozedAlarmRef.current && !ringingAlarm) {
        const alarm = snoozedAlarmRef.current;
        setSnoozeUntil(null);
        snoozedAlarmRef.current = null;
        setRingingAlarm(alarm);
        startAlarmChime(alarm.soundId || settings?.alarmSoundId || 'chime', settings?.soundVolume ?? 0.85);
        if (settings?.vibrateOnAlert && 'vibrate' in navigator && !isSilentRecording) {
          navigator.vibrate([300, 150, 300]);
        }
      }

      // 3. Scheduled alarms check (works regardless of which Clock tab is open!)
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const hhmm = `${hh}:${mm}`;
      const day = now.getDay();
      const minuteKey = `${now.toDateString()}_${hhmm}`;

      if (lastTriggeredMinuteRef.current !== minuteKey && !ringingAlarm) {
        for (const alarm of alarms) {
          if (
            alarm.enabled &&
            alarm.time === hhmm &&
            (alarm.days.length === 0 || alarm.days.includes(day))
          ) {
            lastTriggeredMinuteRef.current = minuteKey;
            setRingingAlarm(alarm);
            startAlarmChime(
              alarm.soundId || settings?.alarmSoundId || 'chime',
              settings?.soundVolume ?? 0.85
            );
            if (settings?.vibrateOnAlert && 'vibrate' in navigator && !isSilentRecording) {
              navigator.vibrate([300, 150, 300, 150, 300]);
            }
            break;
          }
        }
      }

      // 4. Optional Hourly Chime
      if (settings?.hourlyChime && now.getMinutes() === 0 && now.getSeconds() <= 1 && !isSilentRecording) {
        const hourKey = `${now.toDateString()}_${now.getHours()}`;
        if (lastHourlyChimeKeyRef.current !== hourKey) {
          lastHourlyChimeKeyRef.current = hourKey;
          playHourlyChime(settings?.soundVolume ?? 0.7);
        }
      }
    };

    const schedulerMs = timerState.isRunning || snoozeUntil !== null ? 350 : 1000;
    const interval = window.setInterval(tick, schedulerMs);
    return () => clearInterval(interval);
  }, [
    alarms,
    isSilentRecording,
    persistTimer,
    ringingAlarm,
    settings,
    snoozeUntil,
    timerState,
  ]);

  // Smooth stopwatch display updater (60fps when visible on stopwatch tab, paused cleanly when backgrounded)
  useEffect(() => {
    if (!swState.isRunning || !swState.startedAt) {
      setSwDisplayMs(swState.accumMs);
      return;
    }

    if (activeTab === 'stopwatch') {
      let raf = 0;
      const loop = () => {
        if (document.visibilityState === 'visible') {
          setSwDisplayMs(swState.accumMs + (Date.now() - (swState.startedAt || Date.now())));
          raf = requestAnimationFrame(loop);
        }
      };
      const onVis = () => {
        if (document.visibilityState === 'visible') {
          cancelAnimationFrame(raf);
          raf = requestAnimationFrame(loop);
        } else {
          cancelAnimationFrame(raf);
        }
      };
      if (document.visibilityState === 'visible') {
        raf = requestAnimationFrame(loop);
      }
      document.addEventListener('visibilitychange', onVis);
      return () => {
        cancelAnimationFrame(raf);
        document.removeEventListener('visibilitychange', onVis);
      };
    }

    const iv = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setSwDisplayMs(swState.accumMs + (Date.now() - (swState.startedAt || Date.now())));
      }
    }, 1000);
    return () => clearInterval(iv);
  }, [activeTab, swState.accumMs, swState.isRunning, swState.startedAt]);

  // Timer controls
  const startTimer = useCallback(() => {
    setTimerDoneBanner(null);
    const baseSec =
      timerRemainingSec > 0
        ? timerRemainingSec
        : timerState.timerMinutes * 60 + timerState.timerSeconds;
    if (baseSec <= 0) return;
    setTimerRemainingSec(baseSec);
    persistTimer({
      ...timerState,
      pausedRemainingSec: baseSec,
      targetEndAt: Date.now() + baseSec * 1000,
      isRunning: true,
    });
  }, [persistTimer, timerRemainingSec, timerState]);

  const pauseTimer = useCallback(() => {
    const rem =
      timerState.isRunning && timerState.targetEndAt
        ? Math.max(0, Math.ceil((timerState.targetEndAt - Date.now()) / 1000))
        : timerRemainingSec;
    setTimerRemainingSec(rem);
    persistTimer({
      ...timerState,
      pausedRemainingSec: rem,
      targetEndAt: null,
      isRunning: false,
    });
  }, [persistTimer, timerRemainingSec, timerState]);

  const resetTimer = useCallback(() => {
    setTimerDoneBanner(null);
    const fullSec = timerState.timerMinutes * 60 + timerState.timerSeconds;
    setTimerRemainingSec(fullSec);
    persistTimer({
      ...timerState,
      pausedRemainingSec: fullSec,
      targetEndAt: null,
      isRunning: false,
    });
  }, [persistTimer, timerState]);

  const setTimerDuration = useCallback(
    (minutes: number, seconds: number) => {
      setTimerDoneBanner(null);
      const m = Math.max(0, Math.min(999, minutes));
      const s = Math.max(0, Math.min(59, seconds));
      const total = m * 60 + s;
      setTimerRemainingSec(total);
      persistTimer({
        timerMinutes: m,
        timerSeconds: s,
        pausedRemainingSec: total,
        targetEndAt: null,
        isRunning: false,
      });
    },
    [persistTimer]
  );

  // Stopwatch controls
  const startStopwatch = useCallback(() => {
    if (swState.isRunning) return;
    persistSw({
      ...swState,
      startedAt: Date.now(),
      isRunning: true,
    });
  }, [persistSw, swState]);

  const pauseStopwatch = useCallback(() => {
    if (!swState.isRunning || !swState.startedAt) return;
    const total = swState.accumMs + (Date.now() - swState.startedAt);
    setSwDisplayMs(total);
    persistSw({
      ...swState,
      accumMs: total,
      startedAt: null,
      isRunning: false,
    });
  }, [persistSw, swState]);

  const resetStopwatch = useCallback(() => {
    setSwDisplayMs(0);
    persistSw({accumMs: 0, startedAt: null, isRunning: false, laps: []});
  }, [persistSw]);

  const lapStopwatch = useCallback(() => {
    const current =
      swState.isRunning && swState.startedAt
        ? swState.accumMs + (Date.now() - swState.startedAt)
        : swState.accumMs;
    persistSw({...swState, laps: [current, ...swState.laps]});
  }, [persistSw, swState]);

  // Alarm controls
  const toggleAlarm = useCallback(
    async (id: string) => {
      const updated = alarms.map((a) => (a.id === id ? {...a, enabled: !a.enabled} : a));
      setAlarms(updated);
      await saveAlarms(updated);
    },
    [alarms]
  );

  const deleteAlarm = useCallback(
    async (id: string) => {
      const updated = alarms.filter((a) => a.id !== id);
      setAlarms(updated);
      await saveAlarms(updated);
    },
    [alarms]
  );

  const addAlarm = useCallback(
    async (time: string, label: string, days: number[], soundId?: ClockSoundId) => {
      const newAlarm: AlarmItem = {
        id: `alarm_${Date.now()}`,
        time,
        label: label || 'Alarm',
        enabled: true,
        days: days.length > 0 ? days : [0, 1, 2, 3, 4, 5, 6],
        soundId,
      };
      const updated = [...alarms, newAlarm];
      setAlarms(updated);
      await saveAlarms(updated);
    },
    [alarms]
  );

  const dismissAlarm = useCallback(() => {
    stopAlarmChime();
    setRingingAlarm(null);
    setSnoozeUntil(null);
    snoozedAlarmRef.current = null;
  }, []);

  const snoozeAlarm = useCallback(() => {
    const current = ringingAlarm;
    stopAlarmChime();
    setRingingAlarm(null);
    if (!current) return;
    const mins = settings?.snoozeMinutes || 5;
    snoozedAlarmRef.current = current;
    setSnoozeUntil(Date.now() + mins * 60_000);
  }, [ringingAlarm, settings?.snoozeMinutes]);

  // Custom sound upload/delete
  const uploadCustomSound = useCallback(async (file: File): Promise<{ok: boolean; error?: string; id?: ClockSoundId}> => {
    if (!file.type.startsWith('audio/')) {
      return {ok: false, error: 'Please select a valid audio file (.mp3, .wav, .ogg, .m4a).'};
    }
    if (file.size > 3 * 1024 * 1024) {
      return {ok: false, error: 'Audio file must be under 3 MB for instant offline playback.'};
    }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const id = `snd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const item: CustomSoundItem = {
        id,
        name: file.name.replace(/\.[^.]+$/, '').slice(0, 32),
        dataUrl,
        mimeType: file.type,
        createdAt: Date.now(),
      };
      await saveCustomSound(item);
      setCustomSounds(await getCustomSounds());
      return {ok: true, id: `custom:${id}`};
    } catch {
      return {ok: false, error: 'Failed to store custom audio file.'};
    }
  }, []);

  const removeCustomSound = useCallback(async (id: string) => {
    const rawId = id.startsWith('custom:') ? id.slice(7) : id;
    await deleteCustomSound(rawId);
    setCustomSounds(await getCustomSounds());
  }, []);

  return {
    // Alarms
    alarms,
    nextAlarm: alarms.find((a) => a.enabled) || null,
    ringingAlarm,
    snoozeUntil,
    snoozeMinutes: settings?.snoozeMinutes || 5,
    toggleAlarm,
    deleteAlarm,
    addAlarm,
    dismissAlarm,
    snoozeAlarm,
    // Timer
    timerMinutes: timerState.timerMinutes,
    timerSeconds: timerState.timerSeconds,
    timerRemainingSec,
    isTimerRunning: timerState.isRunning,
    timerDoneBanner,
    dismissTimerBanner: () => setTimerDoneBanner(null),
    startTimer,
    pauseTimer,
    resetTimer,
    setTimerDuration,
    // Stopwatch
    swDisplayMs,
    isSwRunning: swState.isRunning,
    swLaps: swState.laps,
    startStopwatch,
    pauseStopwatch,
    resetStopwatch,
    lapStopwatch,
    // Sounds
    customSounds,
    uploadCustomSound,
    removeCustomSound,
  };
}
