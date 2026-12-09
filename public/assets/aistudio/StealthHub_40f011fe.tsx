import React, { useState, useEffect } from 'react';
import { AppMode, DisguiseSettings } from '../types';
import { Camera, Monitor, Film, Lock, Shield, Smartphone, HardDrive, Battery, QrCode, Activity, Eye, Sliders } from 'lucide-react';
import { getAllRecordings, getSettings, saveSettings } from '../services/storage';

interface StealthHubProps {
  onSelectMode: (mode: AppMode) => void;
  onLockToClock: () => void;
  onChangePin: () => void;
  isCameraActive: boolean;
  currentRoomId?: string;
}

export const StealthHub: React.FC<StealthHubProps> = ({
  onSelectMode,
  onLockToClock,
  onChangePin,
  isCameraActive,
  currentRoomId,
}) => {
  const [recordingsCount, setRecordingsCount] = useState(0);
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [isCharging, setIsCharging] = useState<boolean | null>(null);
  const [settings, setSettings] = useState<DisguiseSettings | null>(null);

  useEffect(() => {
    getAllRecordings().then((recs) => setRecordingsCount(recs.length));
    getSettings().then(setSettings);

    if ('getBattery' in navigator) {
      (navigator as any).getBattery?.().then((bat: any) => {
        setBatteryLevel(Math.round(bat.level * 100));
        setIsCharging(bat.charging);
      });
    }
  }, []);

  const toggleMotionDetection = async () => {
    if (!settings) return;
    const nextVal = !settings.motionDetectionEnabled;
    const updated = { ...settings, motionDetectionEnabled: nextVal };
    setSettings(updated);
    await saveSettings({ motionDetectionEnabled: nextVal });
  };

  const toggleNightVision = async () => {
    if (!settings) return;
    const nextVal = !settings.nightVisionBoost;
    const updated = { ...settings, nightVisionBoost: nextVal };
    setSettings(updated);
    await saveSettings({ nightVisionBoost: nextVal });
  };

  return (
    <div className="min-h-screen w-full bg-black text-slate-100 flex flex-col p-4 md:p-8 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between pb-6 border-b border-zinc-800/80 mb-6">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">Security Control Center</h1>
            <p className="text-xs text-zinc-400">Encrypted Remote Node Management & Vault</p>
          </div>
        </div>

        <button
          onClick={onLockToClock}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 transition"
        >
          <Lock className="w-3.5 h-3.5 text-amber-400" />
          Lock to Clock
        </button>
      </div>

      {/* Diagnostics Banner */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800">
          <div className="text-[11px] text-zinc-500 uppercase tracking-wider mb-1 flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5" />
            Node Status
          </div>
          <div className="text-sm font-mono font-medium text-zinc-200">
            {isCameraActive ? (
              <span className="text-emerald-400">Online</span>
            ) : (
              <span className="text-zinc-500">Standby</span>
            )}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800">
          <div className="text-[11px] text-zinc-500 uppercase tracking-wider mb-1 flex items-center gap-1.5">
            <Battery className="w-3.5 h-3.5" />
            Device Battery
          </div>
          <div className="text-sm font-mono font-medium text-zinc-200">
            {batteryLevel !== null ? `${batteryLevel}%` : 'Unknown'}
            {isCharging && <span className="text-amber-400 ml-1 text-xs">⚡</span>}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800">
          <div className="text-[11px] text-zinc-500 uppercase tracking-wider mb-1 flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5" />
            Stored Media
          </div>
          <div className="text-sm font-mono font-medium text-zinc-200">
            {recordingsCount} Files
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800">
          <div className="text-[11px] text-zinc-500 uppercase tracking-wider mb-1 flex items-center gap-1.5">
            <QrCode className="w-3.5 h-3.5" />
            Room Code
          </div>
          <div className="text-sm font-mono font-medium text-amber-400">
            {currentRoomId || '---'}
          </div>
        </div>
      </div>

      {/* Main Mode Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        {/* Card 1: Camera Node */}
        <div
          onClick={() => onSelectMode('camera_node')}
          className="group relative cursor-pointer p-6 rounded-2xl bg-zinc-950 border border-zinc-800 hover:border-amber-500/50 hover:bg-zinc-900/40 transition-all shadow-lg"
        >
          <div className="flex items-start justify-between mb-4">
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 group-hover:scale-105 transition-transform">
              <Camera className="w-7 h-7" />
            </div>
            {isCameraActive && (
              <span className="text-[10px] font-mono uppercase bg-emerald-950/80 text-emerald-400 border border-emerald-800 px-2.5 py-1 rounded-full">
                Active in Background
              </span>
            )}
          </div>
          <h2 className="text-lg font-semibold text-white mb-1.5">Camera Phone Node (Device 1)</h2>
          <p className="text-xs text-zinc-400 leading-relaxed mb-4">
            Operate this device as a home security camera. Emits 6-digit room code, streams encrypted video to trusted controller devices, and saves recordings locally in clock disguise.
          </p>
          <div className="text-xs font-semibold text-amber-400 group-hover:underline">
            Open Camera Node →
          </div>
        </div>

        {/* Card 2: Controller & Monitor */}
        <div
          onClick={() => onSelectMode('controller')}
          className="group relative cursor-pointer p-6 rounded-2xl bg-zinc-950 border border-zinc-800 hover:border-cyan-500/50 hover:bg-zinc-900/40 transition-all shadow-lg"
        >
          <div className="flex items-start justify-between mb-4">
            <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 group-hover:scale-105 transition-transform">
              <Monitor className="w-7 h-7" />
            </div>
          </div>
          <h2 className="text-lg font-semibold text-white mb-1.5">Remote Controller (Device 2)</h2>
          <p className="text-xs text-zinc-400 leading-relaxed mb-4">
            Monitor the camera live from your second phone, tablet, or desktop. Record locally or remotely, select video quality, flip lenses, and capture photos.
          </p>
          <div className="text-xs font-semibold text-cyan-400 group-hover:underline">
            Open Controller Console →
          </div>
        </div>
      </div>

      {/* Expanded Feature Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        {/* Motion Trigger Option */}
        <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-zinc-900 text-zinc-300">
              <Activity className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h3 className="text-sm font-medium text-zinc-200">Motion Detection Alert</h3>
              <p className="text-xs text-zinc-500">Alerts when movement is detected</p>
            </div>
          </div>
          <button
            onClick={toggleMotionDetection}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              settings?.motionDetectionEnabled ? 'bg-amber-500' : 'bg-zinc-800'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-black transition-transform ${
                settings?.motionDetectionEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Night Vision Low-Light Boost */}
        <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-zinc-900 text-zinc-300">
              <Eye className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h3 className="text-sm font-medium text-zinc-200">Night Vision Boost</h3>
              <p className="text-xs text-zinc-500">Low-light sensor gain enhancement</p>
            </div>
          </div>
          <button
            onClick={toggleNightVision}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              settings?.nightVisionBoost ? 'bg-cyan-500' : 'bg-zinc-800'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-black transition-transform ${
                settings?.nightVisionBoost ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Secondary Actions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Vault Card */}
        <div
          onClick={() => onSelectMode('vault')}
          className="cursor-pointer p-4 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between transition"
        >
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-zinc-900 text-zinc-300">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-medium text-zinc-200">Encrypted Recordings Vault</h3>
              <p className="text-xs text-zinc-500">{recordingsCount} videos and snapshots saved locally</p>
            </div>
          </div>
          <span className="text-xs text-zinc-400">View Vault →</span>
        </div>

        {/* PIN Settings Card */}
        <div
          onClick={onChangePin}
          className="cursor-pointer p-4 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between transition"
        >
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-zinc-900 text-zinc-300">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-medium text-zinc-200">Passcode Settings</h3>
              <p className="text-xs text-zinc-500">Change unlock code</p>
            </div>
          </div>
          <span className="text-xs text-zinc-400">Configure →</span>
        </div>
      </div>
    </div>
  );
};
