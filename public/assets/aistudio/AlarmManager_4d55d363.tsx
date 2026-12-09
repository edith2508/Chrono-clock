import React, { useState, useEffect } from 'react';
import { AlarmItem } from '../types';
import { getAlarms, saveAlarms } from '../services/storage';
import { startAlarmChime, stopAlarmChime } from '../services/sound';
import { Bell, Plus, Trash2, Check, BellRing } from 'lucide-react';

interface AlarmManagerProps {
  themeColor: string;
}

export const AlarmManager: React.FC<AlarmManagerProps> = ({ themeColor }) => {
  const [alarms, setAlarms] = useState<AlarmItem[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [newTime, setNewTime] = useState('07:30');
  const [newLabel, setNewLabel] = useState('Morning Alarm');
  const [ringingAlarm, setRingingAlarm] = useState<AlarmItem | null>(null);

  useEffect(() => {
    getAlarms().then(setAlarms);
  }, []);

  // Check alarms every 10 seconds against current time
  useEffect(() => {
    const checkInterval = setInterval(() => {
      const now = new Date();
      const currentHours = String(now.getHours()).padStart(2, '0');
      const currentMinutes = String(now.getMinutes()).padStart(2, '0');
      const currentTimeStr = `${currentHours}:${currentMinutes}`;
      const currentDay = now.getDay(); // 0 is Sunday

      alarms.forEach((alarm) => {
        if (
          alarm.enabled &&
          alarm.time === currentTimeStr &&
          (alarm.days.length === 0 || alarm.days.includes(currentDay))
        ) {
          if (!ringingAlarm) {
            setRingingAlarm(alarm);
            startAlarmChime();
          }
        }
      });
    }, 5000);

    return () => clearInterval(checkInterval);
  }, [alarms, ringingAlarm]);

  const handleToggle = async (id: string) => {
    const updated = alarms.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a));
    setAlarms(updated);
    await saveAlarms(updated);
  };

  const handleDelete = async (id: string) => {
    const updated = alarms.filter((a) => a.id !== id);
    setAlarms(updated);
    await saveAlarms(updated);
  };

  const handleAddAlarm = async (e: React.FormEvent) => {
    e.preventDefault();
    const newAlarm: AlarmItem = {
      id: `alarm_${Date.now()}`,
      time: newTime,
      label: newLabel || 'Alarm',
      enabled: true,
      days: [0, 1, 2, 3, 4, 5, 6],
    };
    const updated = [...alarms, newAlarm];
    setAlarms(updated);
    await saveAlarms(updated);
    setIsAdding(false);
  };

  const dismissAlarm = () => {
    stopAlarmChime();
    setRingingAlarm(null);
  };

  return (
    <div className="w-full max-w-md mx-auto p-4">
      {/* Ringing Modal */}
      {ringingAlarm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4 animate-pulse">
          <div className="w-full max-w-xs rounded-2xl bg-zinc-950 border border-amber-500/50 p-6 text-center shadow-2xl">
            <BellRing className="w-12 h-12 text-amber-400 mx-auto mb-3 animate-bounce" />
            <h2 className="text-3xl font-mono font-bold text-white mb-1">{ringingAlarm.time}</h2>
            <p className="text-sm text-zinc-400 mb-6">{ringingAlarm.label}</p>
            <div className="space-y-3">
              <button
                onClick={dismissAlarm}
                className="w-full py-3 rounded-xl bg-amber-500 text-black font-semibold hover:bg-amber-400 transition"
              >
                Dismiss Alarm
              </button>
              <button
                onClick={() => {
                  stopAlarmChime();
                  setRingingAlarm(null);
                }}
                className="w-full py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 text-sm hover:bg-zinc-800 transition"
              >
                Snooze (5 min)
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex justify-between items-center mb-4">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-2">
          <Bell className="w-4 h-4 text-amber-500" />
          Active Alarms
        </h3>
        <button
          onClick={() => setIsAdding(!isAdding)}
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Alarm
        </button>
      </div>

      {isAdding && (
        <form
          onSubmit={handleAddAlarm}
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
          <div className="flex gap-2 justify-end pt-1">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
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

      <div className="space-y-2">
        {alarms.map((alarm) => (
          <div
            key={alarm.id}
            className="flex items-center justify-between p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80 hover:border-zinc-700 transition"
          >
            <div>
              <span className={`text-2xl font-mono font-medium tracking-tight ${alarm.enabled ? 'text-zinc-100' : 'text-zinc-600'}`}>
                {alarm.time}
              </span>
              <div className="text-xs text-zinc-500 mt-0.5">{alarm.label}</div>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => handleToggle(alarm.id)}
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
                onClick={() => handleDelete(alarm.id)}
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
