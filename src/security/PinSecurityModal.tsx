import React, {useEffect, useState} from 'react';
import {Delete, Lock, ShieldCheck, X} from 'lucide-react';
import {configureSecurityPin, isPinConfigured, verifySecurityPin} from '../core/vaultDb';

interface PinSecurityModalProps {
  isOpen: boolean;
  mode: 'unlock' | 'change';
  onSuccess: () => void;
  onClose: () => void;
}

export const PinSecurityModal: React.FC<PinSecurityModalProps> = ({
  isOpen,
  mode,
  onSuccess,
  onClose,
}) => {
  const [configured, setConfigured] = useState<boolean>(() => isPinConfigured());
  const [step, setStep] = useState<'enter' | 'new' | 'confirm'>('enter');
  const [pin, setPin] = useState('');
  const [draftPin, setDraftPin] = useState('');
  const [error, setError] = useState('');
  const [shake, setShake] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const isCfg = isPinConfigured();
    setConfigured(isCfg);
    setPin('');
    setDraftPin('');
    setError('');
    if (!isCfg) {
      setStep('new');
    } else if (mode === 'change') {
      setStep('enter');
    } else {
      setStep('enter');
    }
  }, [isOpen, mode]);

  const triggerShake = (msg: string) => {
    setError(msg);
    setPin('');
    setShake(true);
    window.setTimeout(() => setShake(false), 380);
  };

  const handleComplete = async (digits: string) => {
    if (step === 'enter') {
      const ok = await verifySecurityPin(digits);
      if (!ok) {
        triggerShake('Incorrect PIN. Try again.');
        return;
      }
      if (mode === 'change') {
        setPin('');
        setStep('new');
        setError('');
        return;
      }
      onSuccess();
      return;
    }

    if (step === 'new') {
      setDraftPin(digits);
      setPin('');
      setStep('confirm');
      setError('');
      return;
    }

    if (step === 'confirm') {
      if (digits !== draftPin) {
        triggerShake('PINs did not match. Enter new PIN again.');
        setStep('new');
        setDraftPin('');
        return;
      }
      await configureSecurityPin(digits);
      setConfigured(true);
      onSuccess();
    }
  };

  const pushDigit = (d: string) => {
    if (pin.length >= 6) return;
    const next = pin + d;
    setPin(next);
    setError('');
    if (next.length === 4 && (step === 'enter' || !configured || mode === 'change')) {
      // Allow 4-digit quick unlock OR click Confirm for 6 digits; wait: standardize 4-digit fast PIN or 4-6 digit
      // Let's auto-submit on 4 digits to feel instant & reliable!
      void handleComplete(next);
    }
  };

  if (!isOpen) return null;

  const title = !configured
    ? step === 'confirm'
      ? 'Confirm Security PIN'
      : 'Create 4-Digit Security PIN'
    : mode === 'change'
      ? step === 'enter'
        ? 'Verify Current PIN'
        : step === 'new'
          ? 'Enter New 4-Digit PIN'
          : 'Confirm New PIN'
      : 'Security Area Unlock';

  const subtitle = !configured
    ? 'Protects access behind the Bedside Clock disguise.'
    : mode === 'change' && step === 'enter'
      ? 'Enter your existing PIN before changing.'
      : 'Enter PIN to access Camera & Monitor controls.';

  return (
    <div className="fixed inset-0 z-50 sec-cmd flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
      <div
        className={`w-full max-w-sm rounded-2xl sc-card p-6 relative ${shake ? 'animate-pin-shake' : ''}`}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors"
          aria-label="Cancel unlock"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-sky-500/10 border border-sky-400/30 flex items-center justify-center text-sky-400 mb-3 shadow-inner">
            {configured ? <Lock className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
          </div>
          <h2 className="text-lg font-semibold text-slate-100 tracking-tight">{title}</h2>
          <p className="text-xs text-slate-400 mt-1">{subtitle}</p>
        </div>

        {/* 4 PIN Indicators */}
        <div className="flex items-center justify-center gap-4 mb-5">
          {[0, 1, 2, 3].map((i) => {
            const filled = i < pin.length;
            return (
              <div
                key={i}
                className={`w-4 h-4 rounded-full transition-all duration-150 border ${
                  filled
                    ? 'bg-sky-400 border-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.6)] scale-110'
                    : 'bg-slate-900 border-slate-700'
                }`}
              />
            );
          })}
        </div>

        <div className="min-h-5 text-center mb-4">
          {error && <span className="text-xs font-medium text-rose-400">{error}</span>}
        </div>

        {/* Numeric Pad */}
        <div className="grid grid-cols-3 gap-2.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => pushDigit(digit)}
              className="h-14 rounded-xl sc-panel hover:border-sky-400/45 active:scale-95 text-xl font-semibold text-slate-100 sc-mono transition-all"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={onClose}
            className="h-14 rounded-xl sc-well text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
          >
            Clock
          </button>
          <button
            type="button"
            onClick={() => pushDigit('0')}
            className="h-14 rounded-xl sc-panel hover:border-sky-400/45 active:scale-95 text-xl font-semibold text-slate-100 sc-mono transition-all"
          >
            0
          </button>
          <button
            type="button"
            onClick={() => setPin((p) => p.slice(0, -1))}
            className="h-14 rounded-xl sc-well flex items-center justify-center text-slate-300 hover:text-white active:scale-95 transition-all"
            aria-label="Backspace"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
