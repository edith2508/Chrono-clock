import React, {useState} from 'react';
import {AlarmItem, ClockSoundId, CustomSoundItem} from '../types';
import {CLOCK_SOUND_PRESETS, previewClockSound, stopAlertSound} from '../services/sound';
import {Bell, Plus, Trash2, Volume2, Music} from 'lucide-react';

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

interface AlarmManagerProps {
  themeColor: string;
  alarms: AlarmItem[];
  snoozeUntil: number | null;
  defaultSoundId: ClockSoundId;
  soundVolume: number;
  customSounds: CustomSoundItem[];
  onToggleAlarm: (id: string) => void;
  onDeleteAlarm: (id: string) => void;
  onAddAlarm: (time: string, label: string, days: number[], soundId?: ClockSoundId) => void;
  onDismissAlarm: () => void;
}

export const AlarmManager: React.FC<AlarmManagerProps> = ({
  alarms,
  snoozeUntil,
  defaultSoundId,
  soundVolume,
  customSounds,
  onToggleAlarm,
  onDeleteAlarm,
  onAddAlarm,
  onDismissAlarm,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [newTime, setNewTime] = useState('07:30');
  const [newLabel, setNewLabel] = useState('Morning Alarm');
  const [newDays, setNewDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [newSoundId, setNewSoundId] = useState<ClockSoundId>(defaultSoundId || 'chime');

  const toggleDaySelection = (dayIdx: number) => {
    setNewDays((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx].sort()
    );
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    stopAlertSound();
    onAddAlarm(newTime, newLabel, newDays, newSoundId);
    setIsAdding(false);
  };

  const formatDays = (days: number[]) => {
    if (days.length === 7 || days.length === 0) return 'Every day';
    if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) return 'Weekdays';
    if (days.length === 2 && days.includes(0) && days.includes(6)) return 'Weekends';
    return days.map((d) => DAY_LABELS[d]).join(' ');
  };

  const getSoundLabel = (soundId?: ClockSoundId) => {
    const target = soundId || defaultSoundId;
    if (target.startsWith('custom:')) {
      const custom = customSounds.find((s) => `custom:${s.id}` === target);
      return custom ? `Custom: ${custom.name}` : 'Custom audio';
    }
    return CLOCK_SOUND_PRESETS.find((p) => p.id === target)?.label || 'Warm Chime';
  };

  return (
    <div className="w-full max-w-md mx-auto p-4">
      <div className="flex justify-between items-center mb-2">
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-500" />
            Alarms
          </h3>
          <p className="text-[11px] text-zinc-500">
            Alarms stay active even if you switch to Stopwatch, Timer, or World Clock tabs.
          </p>
        </div>
        <button
          onClick={() => setIsAdding(!isAdding)}
          className="flex items-center gap-1 px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Alarm
        </button>
      </div>

      {snoozeUntil && (
        <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center justify-between">
          <span>
            Snoozed until{' '}
            {new Date(snoozeUntil).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
          </span>
          <button onClick={onDismissAlarm} className="text-amber-400 underline text-[11px]">
            Cancel
          </button>
        </div>
      )}

      {isAdding && (
        <form
          onSubmit={handleAdd}
          className="mb-4 p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-3"
        >
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Alarm Time</label>
            <input
              type="time"
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              required
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white font-mono text-lg focus:outline-none focus:border-amber-500"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Label</label>
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="e.g. Work, Wake up"
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-amber-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-zinc-400 flex items-center gap-1">
                <Music className="w-3 h-3 text-amber-400" />
                Ringtone Sound
              </label>
              <button
                type="button"
                onClick={() => void previewClockSound(newSoundId, soundVolume)}
                className="text-[11px] text-amber-400 hover:text-amber-300 flex items-center gap-1"
              >
                <Volume2 className="w-3 h-3" /> Test
              </button>
            </div>
            <select
              value={newSoundId}
              onChange={(e) => setNewSoundId(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
            >
              <optgroup label="Built-in Ringtones">
                {CLOCK_SOUND_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} — {p.description}
                  </option>
                ))}
              </optgroup>
              {customSounds.length > 0 && (
                <optgroup label="Your Uploaded Sounds">
                  {customSounds.map((cs) => (
                    <option key={cs.id} value={`custom:${cs.id}`}>
                      {cs.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">Repeat Days</label>
            <div className="flex justify-between gap-1">
              {DAY_LABELS.map((label, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => toggleDaySelection(idx)}
                  className={`w-9 h-9 rounded-lg text-xs font-mono font-semibold transition ${
                    newDays.includes(idx)
                      ? 'bg-amber-500 text-black'
                      : 'bg-zinc-950 border border-zinc-800 text-zinc-500'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2 justify-end pt-1">
            <button
              type="button"
              onClick={() => {
                stopAlertSound();
                setIsAdding(false);
              }}
              className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-amber-500 text-black font-medium text-xs hover:bg-amber-400 transition"
            >
              Save Alarm
            </button>
          </div>
        </form>
      )}

      <div className="space-y-2 max-h-[55vh] overflow-y-auto">
        {alarms.map((alarm) => (
          <div
            key={alarm.id}
            className="flex items-center justify-between p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80 hover:border-zinc-700 transition"
          >
            <div>
              <span
                className={`text-2xl font-mono font-medium tracking-tight tabular-nums ${
                  alarm.enabled ? 'text-zinc-100' : 'text-zinc-600'
                }`}
              >
                {alarm.time}
              </span>
              <div className="text-xs text-zinc-400 mt-0.5">
                {alarm.label} · <span className="text-zinc-500">{formatDays(alarm.days)}</span>
              </div>
              <div className="text-[10px] text-amber-500/80 mt-0.5">
                {getSoundLabel(alarm.soundId)}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => onToggleAlarm(alarm.id)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  alarm.enabled ? 'bg-amber-500' : 'bg-zinc-800'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-black transition-transform ${
                    alarm.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
              <button
                onClick={() => onDeleteAlarm(alarm.id)}
                className="text-zinc-600 hover:text-red-400 p-1.5 transition-colors"
                title="Delete alarm"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}

        {alarms.length === 0 && (
          <p className="text-center text-xs text-zinc-600 py-6">No alarms configured</p>
        )}
      </div>
    </div>
  );
};
