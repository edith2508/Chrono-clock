import {ClockSoundId, ClockTickStyle} from '../types';
import {getCustomSounds} from './storage';

let audioCtx: AudioContext | null = null;
let alarmIntervalId: number | null = null;
let customAudioEl: HTMLAudioElement | null = null;
let previewTimeoutId: number | null = null;

export interface SoundPresetMeta {
  id: ClockSoundId;
  label: string;
  description: string;
}

export const CLOCK_SOUND_PRESETS: SoundPresetMeta[] = [
  {id: 'chime', label: 'Warm Chime', description: 'Soft harmonic two-note bedside chime'},
  {id: 'digital', label: 'Classic Digital', description: 'Crisp quartz alarm clock beeps'},
  {id: 'radar', label: 'Radar Pulse', description: 'Clear sonar sweep alert'},
  {id: 'harp', label: 'Soft Harp', description: 'Ascending warm acoustic arpeggio'},
  {id: 'bell', label: 'Urgent Bell', description: 'Bright metallic ring for timers'},
  {id: 'sunrise', label: 'Gentle Sunrise', description: 'Slowly rising peaceful chord'},
];

function getAudioContext(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(
  freq: number,
  durationSec: number,
  gainValue = 0.12,
  type: OscillatorType = 'sine',
  delaySec = 0
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainValue), now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.03);
  } catch {
    // Ignore autoplay restrictions before gesture
  }
}

export function playTickSound(style: ClockTickStyle = 'classic', volume = 0.6): void {
  if (style === 'off') return;
  const volScale = Math.max(0.1, Math.min(1, volume));
  if (style === 'soft') {
    playTone(620, 0.018, 0.015 * volScale, 'sine');
  } else if (style === 'wood') {
    playTone(440, 0.025, 0.03 * volScale, 'triangle');
    playTone(210, 0.02, 0.02 * volScale, 'sine', 0.004);
  } else {
    playTone(920, 0.02, 0.022 * volScale, 'triangle');
  }
}

export function playHourlyChime(volume = 0.7): void {
  const g = 0.14 * Math.max(0.1, Math.min(1, volume));
  playTone(659.25, 0.25, g, 'sine', 0);
  playTone(523.25, 0.4, g, 'sine', 0.22);
}

export function playShutterSound(): void {
  playTone(1200, 0.04, 0.08, 'square');
  setTimeout(() => playTone(750, 0.05, 0.06, 'triangle'), 45);
}

export function playMotionBeep(): void {
  playTone(1480, 0.08, 0.08, 'sine');
}

export function playPttCue(active: boolean): void {
  if (active) {
    playTone(980, 0.055, 0.075, 'sine', 0);
    playTone(1320, 0.06, 0.075, 'sine', 0.055);
  } else {
    playTone(1180, 0.05, 0.06, 'sine', 0);
    playTone(790, 0.065, 0.055, 'sine', 0.045);
  }
}

let sirenIntervalId: number | null = null;
let sirenRunning = false;

export function isDeterrentSirenActive(): boolean {
  return sirenRunning;
}

export function startDeterrentSiren(onStateChange?: (active: boolean) => void): void {
  stopDeterrentSiren();
  sirenRunning = true;
  onStateChange?.(true);

  const playBurst = () => {
    const sequence = [1480, 920, 1480, 920, 1650];
    sequence.forEach((freq, idx) => {
      setTimeout(() => {
        if (sirenRunning) playTone(freq, 0.16, 0.28, 'sawtooth');
      }, idx * 170);
    });
  };

  playBurst();
  sirenIntervalId = window.setInterval(playBurst, 1050);
}

export function stopDeterrentSiren(onStateChange?: (active: boolean) => void): void {
  sirenRunning = false;
  if (sirenIntervalId !== null) {
    clearInterval(sirenIntervalId);
    sirenIntervalId = null;
  }
  onStateChange?.(false);
}

export function playDeterrentAlert(): void {
  const sequence = [1400, 950, 1400, 950, 1600];
  sequence.forEach((freq, idx) => {
    setTimeout(() => playTone(freq, 0.16, 0.25, 'sawtooth'), idx * 170);
  });
}

function triggerBuiltInPattern(soundId: ClockSoundId, volume = 0.8): void {
  const v = Math.max(0.1, Math.min(1, volume));
  const g = 0.22 * v;
  switch (soundId) {
    case 'digital':
      playTone(2048, 0.08, g, 'square', 0);
      playTone(2048, 0.08, g, 'square', 0.13);
      playTone(2048, 0.08, g, 'square', 0.26);
      playTone(2048, 0.08, g, 'square', 0.39);
      break;
    case 'radar':
      playTone(1320, 0.12, g * 0.9, 'sine', 0);
      playTone(1760, 0.22, g, 'sine', 0.14);
      break;
    case 'harp':
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        playTone(freq, 0.32, g * 0.85, 'triangle', i * 0.12);
      });
      break;
    case 'bell':
      playTone(1567.98, 0.18, g, 'triangle', 0);
      playTone(1567.98, 0.26, g, 'sine', 0.19);
      playTone(2093.0, 0.32, g * 0.85, 'sine', 0.38);
      break;
    case 'sunrise':
      playTone(440, 0.45, g * 0.6, 'sine', 0);
      playTone(554.37, 0.45, g * 0.7, 'sine', 0.15);
      playTone(659.25, 0.55, g * 0.8, 'sine', 0.3);
      break;
    case 'chime':
    default:
      playTone(880, 0.22, g, 'sine', 0);
      playTone(1174.66, 0.28, g, 'sine', 0.21);
      break;
  }
}

export async function startAlertSound(
  soundId: ClockSoundId = 'chime',
  loop = true,
  volume = 0.8
): Promise<void> {
  stopAlertSound();

  if (soundId.startsWith('custom:')) {
    const customId = soundId.slice(7);
    try {
      const list = await getCustomSounds();
      const found = list.find((s) => s.id === customId);
      if (found) {
        const audio = new Audio(found.dataUrl);
        audio.loop = loop;
        audio.volume = Math.max(0.05, Math.min(1, volume));
        customAudioEl = audio;
        await audio.play();
        return;
      }
    } catch {
      // Fallback to built-in chime below
    }
  }

  triggerBuiltInPattern(soundId, volume);
  if (loop) {
    alarmIntervalId = window.setInterval(() => {
      triggerBuiltInPattern(soundId, volume);
    }, 1350);
  }
}

export function stopAlertSound(): void {
  if (alarmIntervalId !== null) {
    clearInterval(alarmIntervalId);
    alarmIntervalId = null;
  }
  if (previewTimeoutId !== null) {
    clearTimeout(previewTimeoutId);
    previewTimeoutId = null;
  }
  if (customAudioEl) {
    try {
      customAudioEl.pause();
      customAudioEl.currentTime = 0;
    } catch {}
    customAudioEl = null;
  }
}

export async function previewClockSound(soundId: ClockSoundId, volume = 0.8): Promise<void> {
  await startAlertSound(soundId, false, volume);
  if (soundId.startsWith('custom:')) {
    previewTimeoutId = window.setTimeout(() => {
      stopAlertSound();
    }, 3500);
  }
}

export function playTimerCompletionSound(soundId: ClockSoundId = 'bell', volume = 0.8): void {
  void startAlertSound(soundId, false, volume);
}

export function startAlarmChime(soundId: ClockSoundId = 'chime', volume = 0.85): void {
  void startAlertSound(soundId, true, volume);
}

export function stopAlarmChime(): void {
  stopAlertSound();
}

export async function unlockAudioPlayback(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

export async function playVoiceReplyOnSpeaker(opts: {
  dataUrl?: string;
  spokenText?: string;
  volume?: number;
}): Promise<{ok: boolean; message: string}> {
  await unlockAudioPlayback();
  const vol = Math.max(0.1, Math.min(1, opts.volume ?? 0.95));

  if (opts.dataUrl) {
    try {
      const audio = new Audio(opts.dataUrl);
      audio.volume = vol;
      await audio.play();
      return {ok: true, message: 'Playing recorded voice clip on speaker.'};
    } catch {
      // Fallback to WebAudio buffer decode if direct Audio.play() is restricted
      try {
        const ctx = getAudioContext();
        if (ctx) {
          const resp = await fetch(opts.dataUrl);
          const buf = await resp.arrayBuffer();
          const decoded = await ctx.decodeAudioData(buf);
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          gain.gain.value = vol;
          src.buffer = decoded;
          src.connect(gain);
          gain.connect(ctx.destination);
          src.start();
          return {ok: true, message: 'Playing recorded voice clip via AudioContext.'};
        }
      } catch {}
    }
  }

  if (opts.spokenText && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(opts.spokenText);
      utter.volume = vol;
      utter.rate = 0.96;
      window.speechSynthesis.speak(utter);
      return {ok: true, message: 'Speaking quick-reply on camera speaker.'};
    } catch {}
  }

  return {
    ok: false,
    message: 'Speaker playback blocked by browser autoplay — tap "Unlock Audio" on Camera.',
  };
}

// ============================================================
// Bedside & Pomodoro Ambient Sleep / Focus Soundscapes
// ============================================================
export type AmbientSoundType = 'off' | 'brown' | 'rain' | 'fan';

let ambientNodes: {
  src: AudioBufferSourceNode;
  gain: GainNode;
  filter: BiquadFilterNode;
} | null = null;

export function stopAmbientSoundscape(): void {
  if (ambientNodes) {
    try {
      ambientNodes.src.stop();
      ambientNodes.src.disconnect();
      ambientNodes.filter.disconnect();
      ambientNodes.gain.disconnect();
    } catch {}
    ambientNodes = null;
  }
}

export function startAmbientSoundscape(type: AmbientSoundType, volume = 0.35): void {
  stopAmbientSoundscape();
  if (type === 'off') return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const sampleRate = ctx.sampleRate || 44100;
    const bufferSize = sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);

    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      if (type === 'brown') {
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 3.2;
      } else if (type === 'fan') {
        lastOut = (lastOut + 0.06 * white) / 1.06;
        const hum = Math.sin((2 * Math.PI * 62 * i) / sampleRate) * 0.08;
        data[i] = lastOut * 2.1 + hum;
      } else {
        lastOut = (lastOut + 0.14 * white) / 1.14;
        data[i] = lastOut * 1.45 + white * 0.14;
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = type === 'rain' ? 'bandpass' : 'lowpass';
    filter.frequency.value = type === 'brown' ? 320 : type === 'fan' ? 460 : 1250;
    if (type === 'rain') filter.Q.value = 0.65;

    const gain = ctx.createGain();
    gain.gain.value = Math.max(0.02, Math.min(0.65, volume * 0.32));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    ambientNodes = {src, filter, gain};
  } catch {}
}


