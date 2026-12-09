import React, {useState} from 'react';
import {Download} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        onClick={install}
        className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-2xl bg-amber-500 px-4 py-2.5 text-xs font-semibold text-black hover:bg-amber-400 transition sec-focus"
      >
        <Download className="w-4 h-4" />
        Install Fullscreen Clock App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-2xl border border-white/[0.08] bg-[#0A0C10] px-4 py-2.5 text-xs font-medium text-zinc-200 hover:border-white/[0.18] transition sec-focus"
        >
          <Download className="w-4 h-4 text-amber-400" />
          Install Fullscreen on iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-3xl bg-[#0A0C10] border border-white/[0.09] p-6 shadow-2xl">
              <h3 className="text-base font-semibold text-white">Install on iPhone / iPad</h3>
              <p className="mt-2 text-xs text-zinc-400 leading-relaxed">
                1. Tap the <strong>Share</strong> button in the Safari toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong> to launch in fullscreen mode.
              </p>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full min-h-[44px] rounded-xl bg-[#11151C] border border-white/[0.08] py-2 text-xs font-medium text-zinc-200 hover:text-white sec-focus"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
