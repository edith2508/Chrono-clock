import React, {useCallback, useEffect, useState} from 'react';
import {Delete, Lock, ShieldCheck} from 'lucide-react';
import {configureSecurityPin, isPinConfigured, verifySecurityPin} from '../core/vaultDb';

interface PinSecurityModalProps {
  isOpen: boolean;
  mode: 'unlock' | 'change';
  onSuccess: () => void;
  onClose: () => void;
}

const MAX_PIN_ATTEMPTS = 5;
const COOLDOWN_SEC = 15;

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
  const [failedCount, setFailedCount] = useState(0);
  const [lockoutSec, setLockoutSec] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    const isCfg = isPinConfigured();
    setConfigured(isCfg);
    setPin('');
    setDraftPin('');
    setError('');
    setStep(!isCfg ? 'new' : 'enter');
  }, [isOpen, mode]);

  useEffect(() => {
    if (lockoutSec <= 0) return;
    const t = window.setTimeout(() => setLockoutSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [lockoutSec]);

  const triggerShake = (msg: string) => {
    setError(msg);
    setPin('');
    setShake(true);
    window.setTimeout(() => setShake(false), 380);
  };

  const handleComplete = useCallback(
    async (digits: string) => {
      if (step === 'enter') {
        const ok = await verifySecurityPin(digits);
        if (!ok) {
          const nextFails = failedCount + 1;
          setFailedCount(nextFails);
          if (nextFails >= MAX_PIN_ATTEMPTS) {
            setLockoutSec(COOLDOWN_SEC);
            setFailedCount(0);
            triggerShake(`Too many attempts. Wait ${COOLDOWN_SEC}s before retrying.`);
          } else {
            triggerShake('Incorrect PIN. Try again.');
          }
          return;
        }
        setFailedCount(0);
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
        setFailedCount(0);
        onSuccess();
      }
    },
    [draftPin, failedCount, mode, onSuccess, step]
  );

  const pushDigit = useCallback(
    (d: string) => {
      if (lockoutSec > 0 || pin.length >= 4) return;
      const next = pin + d;
      setPin(next);
      setError('');
      if (next.length === 4) {
        void handleComplete(next);
      }
    },
    [handleComplete, lockoutSec, pin]
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        setPin((p) => p.slice(0, -1));
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        pushDigit(e.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, pushDigit]);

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
    <div
      className="fixed inset-0 z-50 sec-cmd flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full max-w-sm rounded-2xl sc-card p-6 relative ${shake ? 'animate-pin-shake' : ''}`}
      >
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/12 border border-amber-500/35 flex items-center justify-center text-amber-400 mb-3 shadow-inner">
            {configured ? <Lock className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
          </div>
          <h2 className="text-lg font-semibold text-zinc-100 tracking-tight">{title}</h2>
          <p className="text-xs text-zinc-400 mt-1">{subtitle}</p>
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
                    ? 'bg-amber-400 border-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.55)] scale-110'
                    : 'bg-[#06080b] border-zinc-700'
                }`}
              />
            );
          })}
        </div>

        <div className="min-h-5 text-center mb-4">
          {lockoutSec > 0 ? (
            <span className="text-xs font-semibold text-rose-400 tabular-nums">
              Cooldown active: retry in {lockoutSec}s
            </span>
          ) : (
            error && <span className="text-xs font-medium text-rose-400">{error}</span>
          )}
        </div>

        {/* Numeric Pad */}
        <div className="grid grid-cols-3 gap-2.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={lockoutSec > 0}
              onClick={() => pushDigit(digit)}
              className="h-14 rounded-xl sc-panel hover:border-amber-500/45 active:scale-95 disabled:opacity-45 text-xl font-semibold text-zinc-100 sc-mono transition-all"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={onClose}
            className="h-14 rounded-xl sc-well text-xs font-medium text-zinc-400 hover:text-zinc-200 transition-colors whitespace-nowrap"
          >
            Back
          </button>
          <button
            type="button"
            disabled={lockoutSec > 0}
            onClick={() => pushDigit('0')}
            className="h-14 rounded-xl sc-panel hover:border-amber-500/45 active:scale-95 disabled:opacity-45 text-xl font-semibold text-zinc-100 sc-mono transition-all"
          >
            0
          </button>
          <button
            type="button"
            disabled={lockoutSec > 0}
            onClick={() => setPin((p) => p.slice(0, -1))}
            className="h-14 rounded-xl sc-well flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 disabled:opacity-45 transition-all"
            aria-label="Backspace"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
