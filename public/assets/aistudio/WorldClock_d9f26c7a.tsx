import React, { useState, useEffect } from 'react';
import { WorldClockCity } from '../types';
import { Globe, Plus, Trash2 } from 'lucide-react';

const POPULAR_CITIES: WorldClockCity[] = [
  { id: 'nyc', name: 'New York, USA', timeZone: 'America/New_York' },
  { id: 'lon', name: 'London, UK', timeZone: 'Europe/London' },
  { id: 'tok', name: 'Tokyo, Japan', timeZone: 'Asia/Tokyo' },
  { id: 'syd', name: 'Sydney, Australia', timeZone: 'Australia/Sydney' },
  { id: 'dxb', name: 'Dubai, UAE', timeZone: 'Asia/Dubai' },
  { id: 'par', name: 'Paris, France', timeZone: 'Europe/Paris' },
  { id: 'del', name: 'New Delhi, India', timeZone: 'Asia/Kolkata' },
];

interface WorldClockProps {
  is24Hour: boolean;
  themeColor: string;
}

export const WorldClock: React.FC<WorldClockProps> = ({ is24Hour, themeColor }) => {
  const [selectedCities, setSelectedCities] = useState<WorldClockCity[]>([
    POPULAR_CITIES[0],
    POPULAR_CITIES[1],
    POPULAR_CITIES[2],
  ]);
  const [isAdding, setIsAdding] = useState(false);
  const [time, setTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const formatCityTime = (timeZone: string) => {
    try {
      const options: Intl.DateTimeFormatOptions = {
        timeZone,
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        hour12: !is24Hour,
      };
      return new Intl.DateTimeFormat([], options).format(time);
    } catch {
      return '--:--';
    }
  };

  const getDayOffset = (timeZone: string) => {
    try {
      const cityDate = new Intl.DateTimeFormat([], { timeZone, day: 'numeric' }).format(time);
      const localDate = new Intl.DateTimeFormat([], { day: 'numeric' }).format(time);
      const diff = parseInt(cityDate) - parseInt(localDate);
      if (diff > 0) return '+1 day';
      if (diff < 0) return '-1 day';
      return 'Today';
    } catch {
      return 'Today';
    }
  };

  const removeCity = (id: string) => {
    setSelectedCities((prev) => prev.filter((c) => c.id !== id));
  };

  const addCity = (city: WorldClockCity) => {
    if (!selectedCities.some((c) => c.id === city.id)) {
      setSelectedCities((prev) => [...prev, city]);
    }
    setIsAdding(false);
  };

  return (
    <div className="w-full max-w-md mx-auto p-4">
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-2">
          <Globe className="w-4 h-4 text-amber-500" />
          World Clock
        </h3>
        <button
          onClick={() => setIsAdding(!isAdding)}
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
        >
          <Plus className="w-3.5 h-3.5" />
          Add City
        </button>
      </div>

      {isAdding && (
        <div className="mb-4 p-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-1.5">
          <span className="text-xs text-zinc-400 block mb-2 font-medium">Select a City:</span>
          <div className="grid grid-cols-1 gap-1 max-h-48 overflow-y-auto">
            {POPULAR_CITIES.filter((c) => !selectedCities.some((s) => s.id === c.id)).map((city) => (
              <button
                key={city.id}
                onClick={() => addCity(city)}
                className="w-full text-left px-3 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-xs text-zinc-200 transition"
              >
                {city.name}
              </button>
            ))}
          </div>
          <button
            onClick={() => setIsAdding(false)}
            className="w-full mt-2 py-1.5 text-xs text-zinc-500 hover:text-zinc-300"
          >
            Cancel
          </button>
        </div>
      )}

      <div className="space-y-2.5">
        {selectedCities.map((city) => (
          <div
            key={city.id}
            className="flex items-center justify-between p-4 rounded-xl bg-zinc-950 border border-zinc-800/80 hover:border-zinc-700 transition"
          >
            <div>
              <div className="text-sm font-medium text-zinc-200">{city.name}</div>
              <div className="text-[11px] text-zinc-500 font-mono mt-0.5">
                {getDayOffset(city.timeZone)}
              </div>
            </div>

            <div className="flex items-center gap-4">
              <span className={`text-2xl font-mono font-medium tabular-nums ${themeColor}`}>
                {formatCityTime(city.timeZone)}
              </span>
              <button
                onClick={() => removeCity(city.id)}
                className="text-zinc-600 hover:text-red-400 p-1 transition"
                title="Remove city"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
