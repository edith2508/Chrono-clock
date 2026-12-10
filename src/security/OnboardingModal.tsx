import React, {useEffect, useState} from 'react';
import {
  Activity,
  BatteryCharging,
  Bell,
  Camera,
  CheckCircle2,
  ChevronRight,
  Lock,
  Mic,
  Shield,
  Smartphone,
} from 'lucide-react';
import {PermissionMatrix} from '../core/types';
import {
  checkNativeBatteryUnrestricted,
  getPlatformCapabilities,
  requestNativeBatteryExemption,
  requestSinglePermission,
} from '../core/platform';
import {
  getSavedPermissions,
  markOnboardingCompleted,
  savePermissionsMatrix,
} from '../core/vaultDb';

interface OnboardingModalProps {
  onFinish: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({onFinish}) => {
  const [perms, setPerms] = useState<PermissionMatrix>(() => getSavedPermissions());
  const [busyKey, setBusyKey] = useState<keyof PermissionMatrix | 'battery' | null>(null);
  const [batteryUnrestricted, setBatteryUnrestricted] = useState<boolean | null>(null);
  const caps = getPlatformCapabilities();

  useEffect(() => {
    if (!caps.supportsBatteryExemption) return;
    void checkNativeBatteryUnrestricted().then(setBatteryUnrestricted);
  }, [caps.supportsBatteryExemption]);

  const grantOne = async (key: keyof PermissionMatrix) => {
    setBusyKey(key);
    const ok = await requestSinglePermission(key);
    const next = {...perms, [key]: ok || perms[key]};
    setPerms(next);
    savePermissionsMatrix(next);
    setBusyKey(null);
  };

  const handleRequestBatteryExemption = async () => {
    if (!caps.supportsBatteryExemption) return;
    setBusyKey('battery');
    await requestNativeBatteryExemption();
    window.setTimeout(async () => {
      const updated = await checkNativeBatteryUnrestricted();
      setBatteryUnrestricted(updated);
      setBusyKey(null);
    }, 1000);
  };

  const grantAll = async () => {
    for (const key of ['camera', 'microphone', 'notifications', 'sensorsAndStorage'] as const) {
      if (!perms[key]) {
        await grantOne(key);
      }
    }
    if (caps.supportsBatteryExemption && batteryUnrestricted !== true) {
      await handleRequestBatteryExemption();
    }
  };

  const complete = () => {
    markOnboardingCompleted();
    onFinish();
  };

  const rows: Array<{
    key: keyof PermissionMatrix;
    title: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'camera',
      title: 'Camera Optics Access',
      desc: 'Required if this device acts as an autonomous security camera.',
      icon: <Camera className="w-4 h-4 text-amber-400" />,
    },
    {
      key: 'microphone',
      title: 'Audio & Two-Way Talk',
      desc: 'Used for Monitor Hold-to-Talk voice Intercom and ambient sound listening.',
      icon: <Mic className="w-4 h-4 text-emerald-400" />,
    },
    {
      key: 'notifications',
      title: 'Motion & Anti-Theft Alerts',
      desc:
        caps.runtime === 'apk'
          ? 'Keeps foreground camera service active & fires urgent notifications.'
          : 'Shows live alerts when motion or tamper events occur while tab is open.',
      icon: <Bell className="w-4 h-4 text-amber-400" />,
    },
    {
      key: 'sensorsAndStorage',
      title: 'Motion Sensors & Local Vault',
      desc: 'Powers accelerometer anti-theft pickup detection & persistent Evidence Vault storage.',
      icon: <Activity className="w-4 h-4 text-zinc-300" />,
    },
  ];

  const allDone = Object.values(perms).every(Boolean);

  return (
    <div className="fixed inset-0 z-50 sec-cmd flex items-center justify-center p-3 sm:p-4 bg-black/90 backdrop-blur-md">
      <div className="w-full max-w-lg max-h-[92dvh] flex flex-col rounded-2xl sc-card overflow-hidden">
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4 mb-5">
            <div>
              <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-wider font-semibold text-amber-400 mb-1.5">
                <Smartphone className="w-3.5 h-3.5" />
                One-Time Hardware Calibration · {caps.runtime === 'apk' ? 'Android APK' : 'Web Browser'}
              </div>
              <h2 className="text-xl font-bold text-zinc-100 tracking-tight">
                Device Permissions Setup
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                Grant only what this device needs. Monitor-only devices can skip camera permissions safely.
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-500/12 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5 text-amber-400" />
            </div>
          </div>

          <div className="space-y-2.5">
            {rows.map((row) => {
              const granted = perms[row.key];
              const isBusy = busyKey === row.key;
              return (
                <div
                  key={row.key}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl sc-panel"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-lg sc-well flex items-center justify-center shrink-0 mt-0.5">
                      {row.icon}
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-zinc-100">{row.title}</div>
                      <div className="text-xs text-zinc-400 leading-relaxed">{row.desc}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={granted || isBusy}
                    onClick={() => void grantOne(row.key)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold shrink-0 transition-all ${
                      granted
                        ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 flex items-center gap-1.5'
                        : 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                    }`}
                  >
                    {granted ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Allowed
                      </>
                    ) : isBusy ? (
                      'Checking...'
                    ) : (
                      'Allow'
                    )}
                  </button>
                </div>
              );
            })}

            {/* Background Screen-Off Power Permission (APK Only vs Browser Restriction) */}
            <div
              className={`flex items-center justify-between gap-3 p-3.5 rounded-xl sc-panel ${
                !caps.supportsBatteryExemption ? 'opacity-70' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg sc-well flex items-center justify-center shrink-0 mt-0.5">
                  <BatteryCharging
                    className={`w-4 h-4 ${
                      caps.supportsBatteryExemption ? 'text-emerald-400' : 'text-zinc-500'
                    }`}
                  />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-100">
                      Background Screen-Off Power
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                        caps.supportsBatteryExemption
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                          : 'bg-zinc-800 text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      {caps.supportsBatteryExemption ? 'APK Native' : 'APK Only'}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-400 leading-relaxed mt-0.5">
                    {caps.supportsBatteryExemption
                      ? 'Exempts ChronoCam from Android battery sleep so side-button screen-off capture continues uninterrupted.'
                      : 'Browser tabs pause camera access when locked by the hardware power button. Use OLED Stealth Blackout in Browser, or install the APK.'}
                  </div>
                </div>
              </div>

              {caps.supportsBatteryExemption ? (
                <button
                  type="button"
                  disabled={batteryUnrestricted === true || busyKey === 'battery'}
                  onClick={() => void handleRequestBatteryExemption()}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold shrink-0 transition-all ${
                    batteryUnrestricted === true
                      ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 flex items-center gap-1.5'
                      : 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                  }`}
                >
                  {batteryUnrestricted === true ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Unrestricted
                    </>
                  ) : busyKey === 'battery' ? (
                    'Opening...'
                  ) : (
                    'Allow'
                  )}
                </button>
              ) : (
                <span className="px-2.5 py-2 rounded-lg sc-btn-shadow-off text-[11px] font-semibold shrink-0 flex items-center gap-1">
                  <Lock className="w-3 h-3" /> APK Only
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="shrink-0 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 px-5 py-3.5 border-t border-white/10 bg-[#06080b] safe-pb">
          {!allDone && (
            <button
              type="button"
              onClick={() => void grantAll()}
              className="px-4 py-2.5 rounded-xl border border-amber-500/40 bg-amber-500/12 hover:bg-amber-500/20 text-xs font-semibold text-amber-300 transition-colors"
            >
              Grant All Permissions
            </button>
          )}
          <button
            type="button"
            onClick={complete}
            className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-lg shadow-amber-500/15"
          >
            {allDone ? 'Continue to Security Area' : 'Skip Setup & Continue'}
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
