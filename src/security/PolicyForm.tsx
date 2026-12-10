import React, {useEffect, useRef, useState} from 'react';
import {
  AutoDisguiseDelaySec,
  CameraPolicy,
  OrientationAngle,
  PostMotionStopWindow,
  PreMotionWindow,
  SecurityQuality,
  SensitivityLevel,
} from '../core/types';
import {getPlatformCapabilities} from '../core/platform';
import {transformNormalizedRects} from '../services/rectTransform';
import {NormalizedRect, StreamRotation} from '../types';

interface PolicyFormProps {
  policy: CameraPolicy;
  disabled?: boolean;
  targetRuntime?: 'apk' | 'browser';
  onPatch: (patch: Partial<CameraPolicy>) => void;
  onOpenZones?: () => void;
}

const WEEKDAYS = [
  {day: 0, label: 'Su'},
  {day: 1, label: 'Mo'},
  {day: 2, label: 'Tu'},
  {day: 3, label: 'We'},
  {day: 4, label: 'Th'},
  {day: 5, label: 'Fr'},
  {day: 6, label: 'Sa'},
] as const;

function remapZonesAndMasks(
  policy: CameraPolicy,
  nextOrientation: OrientationAngle,
  nextMirrorX: boolean,
  nextFlipY: boolean
) {
  const from = {
    mirrorX: policy.mirrorX,
    flipY: policy.flipY,
    streamRotation: policy.orientation as StreamRotation,
  };
  const to = {
    mirrorX: nextMirrorX,
    flipY: nextFlipY,
    streamRotation: nextOrientation as StreamRotation,
  };
  return {
    motionZones: transformNormalizedRects(
      policy.motionZones as unknown as NormalizedRect[],
      from,
      to
    ) as unknown as CameraPolicy['motionZones'],
    privacyMasks: transformNormalizedRects(
      policy.privacyMasks as unknown as NormalizedRect[],
      from,
      to
    ) as unknown as CameraPolicy['privacyMasks'],
  };
}

export const PolicyForm: React.FC<PolicyFormProps> = ({
  policy,
  disabled = false,
  targetRuntime,
  onPatch,
  onOpenZones,
}) => {
  const localCaps = getPlatformCapabilities();
  const isTargetApk = targetRuntime ? targetRuntime === 'apk' : localCaps.supportsScreenOffCamera;
  const [nameDraft, setNameDraft] = useState(policy.cameraName);
  const nameDebounceRef = useRef<number | null>(null);

  useEffect(() => {
    setNameDraft(policy.cameraName);
  }, [policy.cameraName]);

  useEffect(() => {
    return () => {
      if (nameDebounceRef.current) clearTimeout(nameDebounceRef.current);
    };
  }, []);

  const commitName = (val: string) => {
    if (nameDebounceRef.current) {
      clearTimeout(nameDebounceRef.current);
      nameDebounceRef.current = null;
    }
    const clean = val.trim() || 'Living Room';
    if (clean !== policy.cameraName) {
      onPatch({cameraName: clean});
    }
  };

  const activeDays =
    Array.isArray(policy.scheduleDays) && policy.scheduleDays.length > 0
      ? policy.scheduleDays
      : [0, 1, 2, 3, 4, 5, 6];

  const toggleDay = (d: number) => {
    const exists = activeDays.includes(d);
    const next = exists
      ? activeDays.length > 1
        ? activeDays.filter((x) => x !== d)
        : activeDays
      : [...activeDays, d].sort((a, b) => a - b);
    onPatch({scheduleDays: next});
  };

  return (
    <div className={`space-y-4 ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
      {/* Identity & Arming Mode */}
      <div className="p-4 rounded-2xl sc-panel space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
            Operating Policy · v{policy.policyVersion}
          </span>
          <span className="text-[11px] text-zinc-400 truncate">By {policy.updatedBy}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Camera Name</label>
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => {
                const v = e.target.value;
                setNameDraft(v);
                if (nameDebounceRef.current) clearTimeout(nameDebounceRef.current);
                nameDebounceRef.current = window.setTimeout(() => commitName(v), 650);
              }}
              onBlur={() => commitName(nameDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitName(nameDraft);
                  (e.target as HTMLInputElement).blur();
                }
              }}
              className="w-full px-3 py-2 rounded-xl sc-well text-xs font-semibold text-zinc-100 focus:outline-none focus:border-amber-500"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Arming Mode</label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl sc-well">
              {(['armed', 'scheduled', 'disarmed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => onPatch({armStatus: st})}
                  className={`py-1.5 rounded-lg text-[11px] font-bold capitalize transition-colors ${
                    policy.armStatus === st
                      ? st === 'armed'
                        ? 'bg-emerald-500 text-zinc-950'
                        : st === 'scheduled'
                          ? 'bg-amber-500 text-zinc-950'
                          : 'bg-zinc-600 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        {policy.armStatus === 'scheduled' && (
          <div className="space-y-2.5 pt-1">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Auto-Arm Time</label>
                <input
                  type="time"
                  value={policy.scheduleArmTime}
                  onChange={(e) => onPatch({scheduleArmTime: e.target.value})}
                  className="w-full px-3 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Auto-Disarm Time</label>
                <input
                  type="time"
                  value={policy.scheduleDisarmTime}
                  onChange={(e) => onPatch({scheduleDisarmTime: e.target.value})}
                  className="w-full px-3 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Active Schedule Days</label>
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAYS.map((wd) => {
                  const selected = activeDays.includes(wd.day);
                  return (
                    <button
                      key={wd.day}
                      type="button"
                      onClick={() => toggleDay(wd.day)}
                      className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors border ${
                        selected
                          ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                          : 'sc-well text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      {wd.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Motion & Recording Strategy */}
      <div className="p-4 rounded-2xl sc-panel space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
            Recording &amp; Motion Engine
          </span>
          {onOpenZones && (
            <button
              type="button"
              onClick={onOpenZones}
              className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-[11px] font-semibold text-amber-300"
            >
              Edit Zones &amp; Masks
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl sc-well">
          <button
            type="button"
            onClick={() => onPatch({recordingStrategy: 'event'})}
            className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
              policy.recordingStrategy === 'event'
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Event-Based (Default)
          </button>
          <button
            type="button"
            onClick={() => onPatch({recordingStrategy: 'continuous'})}
            className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
              policy.recordingStrategy === 'continuous'
                ? 'bg-amber-500 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Continuous Loop
          </button>
        </div>

        {policy.recordingStrategy === 'continuous' && (
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Loop Clip Length</label>
              <select
                value={policy.segmentMinutes}
                onChange={(e) =>
                  onPatch({segmentMinutes: Number(e.target.value) as 5 | 10 | 30})
                }
                className="w-full px-2.5 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-100"
              >
                <option value={5}>5 min segments</option>
                <option value={10}>10 min segments</option>
                <option value={30}>30 min segments</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Max Vault Retention</label>
              <select
                value={policy.maxVaultMB}
                onChange={(e) => onPatch({maxVaultMB: Number(e.target.value)})}
                className="w-full px-2.5 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-100"
              >
                <option value={150}>150 MB</option>
                <option value={300}>300 MB (Default)</option>
                <option value={500}>500 MB</option>
                <option value={1024}>1024 MB</option>
              </select>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="flex items-center justify-between p-2.5 rounded-xl sc-well cursor-pointer">
            <span className="text-xs text-zinc-200 font-medium">Motion Detection Recording</span>
            <input
              type="checkbox"
              checked={policy.eventMotionEnabled}
              onChange={(e) => onPatch({eventMotionEnabled: e.target.checked})}
              className="w-4 h-4 accent-amber-500"
            />
          </label>
          <label className="flex items-center justify-between p-2.5 rounded-xl sc-well cursor-pointer">
            <span className="text-xs text-zinc-200 font-medium">Notify Monitor on Alerts</span>
            <input
              type="checkbox"
              checked={policy.notifyMonitorOnMotion}
              onChange={(e) => onPatch({notifyMonitorOnMotion: e.target.checked})}
              className="w-4 h-4 accent-amber-500"
            />
          </label>
          <label className="flex items-center justify-between p-2.5 rounded-xl sc-well cursor-pointer">
            <div>
              <div className="text-xs text-zinc-200 font-medium">Sound Spike Detection</div>
              <div className="text-[10px] text-zinc-400">
                {policy.micEnabled
                  ? 'Triggers on loud noise peaks'
                  : 'Requires Camera Mic On (auto-enables)'}
              </div>
            </div>
            <input
              type="checkbox"
              checked={policy.audioDetectionEnabled}
              onChange={(e) =>
                onPatch(
                  e.target.checked
                    ? {audioDetectionEnabled: true, micEnabled: true}
                    : {audioDetectionEnabled: false}
                )
              }
              className="w-4 h-4 accent-amber-500 shrink-0"
            />
          </label>
          <label className="flex items-center justify-between p-2.5 rounded-xl sc-well cursor-pointer">
            <div>
              <div className="text-xs text-zinc-200 font-medium">Lens-Cover Tamper Alert</div>
              <div className="text-[10px] text-zinc-400">Detects covered / blinded lens</div>
            </div>
            <input
              type="checkbox"
              checked={policy.tamperDetectEnabled}
              onChange={(e) => onPatch({tamperDetectEnabled: e.target.checked})}
              className="w-4 h-4 accent-amber-500 shrink-0"
            />
          </label>
        </div>

        <label className="flex items-center justify-between p-3 rounded-xl sc-well border border-white/10 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-zinc-100">Privacy Shutter Mode</div>
            <div className="text-[11px] text-zinc-400">
              Blacks out video &amp; pauses mic/detection while keeping link ready
            </div>
          </div>
          <input
            type="checkbox"
            checked={policy.privacyMode}
            onChange={(e) => onPatch({privacyMode: e.target.checked})}
            className="w-4 h-4 accent-amber-500 shrink-0"
          />
        </label>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Pre-Motion</label>
            <select
              value={policy.preMotionSec}
              onChange={(e) => onPatch({preMotionSec: Number(e.target.value) as PreMotionWindow})}
              className="w-full px-2.5 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-100"
            >
              <option value={0}>Off</option>
              <option value={3}>3s</option>
              <option value={5}>5s</option>
              <option value={10}>10s</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Post-Motion Stop</label>
            <select
              value={policy.postMotionSec}
              onChange={(e) =>
                onPatch({postMotionSec: Number(e.target.value) as PostMotionStopWindow})
              }
              className="w-full px-2.5 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-100"
            >
              <option value={15}>15s</option>
              <option value={30}>30s</option>
              <option value={60}>60s</option>
              <option value={120}>120s</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Sensitivity</label>
            <select
              value={policy.motionSensitivity}
              onChange={(e) =>
                onPatch({motionSensitivity: e.target.value as SensitivityLevel})
              }
              className="w-full px-2.5 py-2 rounded-xl sc-well text-xs text-zinc-100"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>
        </div>
      </div>

      {/* Optics, Quality & Orientation */}
      <div className="p-4 rounded-2xl sc-panel space-y-3">
        <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
          Optics &amp; Orientation Control
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Stream Quality</label>
            <select
              value={policy.quality}
              onChange={(e) => onPatch({quality: e.target.value as SecurityQuality})}
              className="w-full px-2.5 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-100"
            >
              <option value="240p">240p</option>
              <option value="360p">360p</option>
              <option value="480p">480p</option>
              <option value="720p">720p (HD)</option>
              <option value="1080p">1080p (FHD)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Rotation</label>
            <select
              value={policy.orientation}
              onChange={(e) => {
                const nextRot = Number(e.target.value) as OrientationAngle;
                const remapped = remapZonesAndMasks(
                  policy,
                  nextRot,
                  policy.mirrorX,
                  policy.flipY
                );
                onPatch({orientation: nextRot, ...remapped});
              }}
              className="w-full px-2.5 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-100"
            >
              <option value={0}>0° Normal</option>
              <option value={90}>90° Right</option>
              <option value={180}>180° Upside</option>
              <option value={270}>270° Left</option>
            </select>
          </div>
          <div className="col-span-2 sm:col-span-1 flex items-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                const nextMirror = !policy.mirrorX;
                const remapped = remapZonesAndMasks(
                  policy,
                  policy.orientation,
                  nextMirror,
                  policy.flipY
                );
                onPatch({mirrorX: nextMirror, ...remapped});
              }}
              className={`flex-1 py-2 rounded-xl text-xs font-semibold border ${
                policy.mirrorX
                  ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                  : 'sc-well text-zinc-400'
              }`}
            >
              Mirror X
            </button>
            <button
              type="button"
              onClick={() => {
                const nextFlip = !policy.flipY;
                const remapped = remapZonesAndMasks(
                  policy,
                  policy.orientation,
                  policy.mirrorX,
                  nextFlip
                );
                onPatch({flipY: nextFlip, ...remapped});
              }}
              className={`flex-1 py-2 rounded-xl text-xs font-semibold border ${
                policy.flipY
                  ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                  : 'sc-well text-zinc-400'
              }`}
            >
              Flip Y
            </button>
          </div>
        </div>
      </div>

      {/* Auto-Disguise Policy */}
      <div className="p-4 rounded-2xl sc-panel space-y-3">
        <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
          Camera Auto-Disguise Lock Policy
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Auto-Lock Back to Clock</label>
            <select
              value={policy.autoDisguiseDelaySec}
              onChange={(e) =>
                onPatch({
                  autoDisguiseDelaySec: Number(e.target.value) as AutoDisguiseDelaySec,
                })
              }
              className="w-full px-3 py-2 rounded-xl sc-well text-xs sc-mono text-zinc-100"
            >
              <option value={0}>Off (Stay Unlocked)</option>
              <option value={15}>After 15 seconds</option>
              <option value={30}>After 30 seconds (Recommended)</option>
              <option value={60}>After 60 seconds</option>
              <option value={120}>After 2 minutes</option>
            </select>
          </div>
          <label className="flex items-center justify-between p-2.5 rounded-xl sc-well cursor-pointer self-end">
            <span className="text-xs text-zinc-200">OLED Blackout on Auto-Lock</span>
            <input
              type="checkbox"
              checked={policy.autoBlackoutAfterDisguise}
              onChange={(e) => onPatch({autoBlackoutAfterDisguise: e.target.checked})}
              className="w-4 h-4 accent-amber-500"
            />
          </label>
        </div>

        {/* Screen-Off Hardware Capture & Pairing Controls */}
        <div className="pt-2 border-t border-white/10 space-y-2.5">
          <div
            className={`p-3 rounded-xl sc-well space-y-1.5 ${
              !isTargetApk ? 'opacity-65' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-zinc-100">
                  Screen-Off Side-Button Capture
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                    isTargetApk
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                      : 'bg-zinc-800 text-amber-300 border border-amber-500/30'
                  }`}
                >
                  {isTargetApk ? 'APK Native' : 'APK Only'}
                </span>
              </div>
              <input
                type="checkbox"
                disabled={!isTargetApk}
                checked={isTargetApk ? policy.allowScreenOffNativeCapture : false}
                onChange={(e) =>
                  onPatch({allowScreenOffNativeCapture: e.target.checked})
                }
                className="w-4 h-4 accent-amber-500 disabled:cursor-not-allowed"
              />
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              {isTargetApk
                ? 'Automatically switches to the native Android background Camera Service when you lock the screen with the side power button, then imports MP4 clips into Vault on unlock.'
                : 'Disabled in Browser: browsers pause camera tracks when locked via the side power button. Use Stealth OLED Blackout in Browser, or run the Android APK for true screen-off capture.'}
            </p>
          </div>

          <label className="flex items-center justify-between p-2.5 rounded-xl sc-well cursor-pointer">
            <div>
              <div className="text-xs font-medium text-zinc-200">
                Allow 6-Digit Quick Connect PIN
              </div>
              <div className="text-[11px] text-zinc-400">
                Lets trusted Monitors pair using the 6-digit PIN when connected to Relay
              </div>
            </div>
            <input
              type="checkbox"
              checked={policy.allowQuickPinPairing}
              onChange={(e) => onPatch({allowQuickPinPairing: e.target.checked})}
              className="w-4 h-4 accent-amber-500 shrink-0"
            />
          </label>
        </div>
      </div>

      {/* Hardware Anti-Theft Reactions */}
      <div className="p-4 rounded-2xl sc-panel space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-rose-400">
            Hardware Anti-Theft Guard
          </span>
          <label className="flex items-center gap-2 cursor-pointer">
            <span className="text-xs font-semibold text-zinc-200">Enable Guard</span>
            <input
              type="checkbox"
              checked={policy.antiTheft.enabled}
              onChange={(e) =>
                onPatch({antiTheft: {...policy.antiTheft, enabled: e.target.checked}})
              }
              className="w-4 h-4 accent-rose-500"
            />
          </label>
        </div>

        {policy.antiTheft.enabled && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {(
              [
                {key: 'lockClockPin', label: 'Lock to Clock + PIN'},
                {key: 'soundSiren', label: 'Trigger Deterrent Siren'},
                {key: 'recordLockedClip', label: 'Record Locked Evidence Clip'},
                {key: 'flashTorchStrobe', label: 'Flash Camera Torch'},
                {key: 'alertTrustedMonitors', label: 'Alert Trusted Monitors'},
              ] as const
            ).map((rule) => (
              <label
                key={rule.key}
                className="flex items-center justify-between p-2.5 rounded-xl sc-well cursor-pointer"
              >
                <span className="text-xs text-zinc-200">{rule.label}</span>
                <input
                  type="checkbox"
                  checked={policy.antiTheft[rule.key]}
                  onChange={(e) =>
                    onPatch({
                      antiTheft: {...policy.antiTheft, [rule.key]: e.target.checked},
                    })
                  }
                  className="w-4 h-4 accent-rose-500"
                />
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
