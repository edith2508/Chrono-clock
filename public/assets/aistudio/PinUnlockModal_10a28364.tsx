import React, { useState } from 'react';
import { verifyPin, setCustomPin } from '../services/storage';
import { Lock, Delete, KeyRound, X } from 'lucide-react';

interface PinUnlockModalProps {
  isOpen: boolean;
  onSuccess: () => void;
  onClose: () => void;
}

export const PinUnlockModal: React.FC<PinUnlockModalProps> = ({ isOpen, onSuccess, onClose }) => {
  const [pin, setPin] = useState('');
  const [errorShake, setErrorShake] = useState(false);
  const [isChangingPin, setIsChangingPin] = useState(false);
  const [newPinStep, setNewPinStep] = useState<'current' | 'new'>('current');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleKeyPress = async (digit: string) => {
    if (pin.length >= 4) return;
    const nextPin = pin + digit;
    setPin(nextPin);

    if (nextPin.length === 4) {
      if (isChangingPin) {
        if (newPinStep === 'current') {
          const isValid = await verifyPin(nextPin);
          if (isValid) {
            setNewPinStep('new');
            setPin('');
            setStatusMessage('Enter new 4-digit code');
          } else {
            triggerError('Incorrect code');
          }
        } else {
          await setCustomPin(nextPin);
          setStatusMessage('Passcode updated');
          setTimeout(() => {
            setIsChangingPin(false);
            setNewPinStep('current');
            setPin('');
            setStatusMessage(null);
            onSuccess();
          }, 800);
        }
      } else {
        const isValid = await verifyPin(nextPin);
        if (isValid) {
          setPin('');
          onSuccess();
        } else {
          triggerError('Incorrect code');
        }
      }
    }
  };

  const triggerError = (msg: string) => {
    setErrorShake(true);
    setStatusMessage(msg);
    if ('vibrate' in navigator) {
      navigator.vibrate([80, 50, 80]);
    }
    setTimeout(() => {
      setPin('');
      setErrorShake(false);
      setTimeout(() => setStatusMessage(null), 1200);
    }, 400);
  };

  const handleDelete = () => {
    if (pin.length > 0) {
      setPin(pin.slice(0, -1));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div
        className={`w-full max-w-xs rounded-2xl bg-zinc-950 border border-zinc-800 p-6 shadow-2xl text-center ${
          errorShake ? 'animate-bounce text-red-400' : ''
        }`}
      >
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center gap-2 text-zinc-400 text-xs font-medium">
            <Lock className="w-3.5 h-3.5 text-zinc-400" />
            <span>Security Verification</span>
          </div>
          <button
            onClick={onClose}
            className="text-zinc-500 hover:text-zinc-300 p-1 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <h3 className="text-base font-medium text-zinc-200 mb-1">
          {isChangingPin
            ? newPinStep === 'current'
              ? 'Verify Current Code'
              : 'Enter New 4-Digit Code'
            : 'Enter Passcode'}
        </h3>
        <p className="text-xs text-zinc-500 mb-6">
          {statusMessage || 'Enter your 4-digit code'}
        </p>

        {/* 4 Digit Indicators */}
        <div className="flex justify-center items-center gap-3 mb-8">
          {[0, 1, 2, 3].map((idx) => {
            const isFilled = pin.length > idx;
            return (
              <div
                key={idx}
                className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                  isFilled
                    ? 'bg-amber-400 scale-110 shadow-[0_0_8px_rgba(251,191,36,0.5)]'
                    : 'bg-zinc-800 border border-zinc-700'
                }`}
              />
            );
          })}
        </div>

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-3 mb-6">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              onClick={() => handleKeyPress(digit)}
              className="h-14 rounded-xl bg-zinc-900 border border-zinc-800 text-xl font-mono text-zinc-200 hover:bg-zinc-800 active:scale-95 transition-all flex items-center justify-center font-medium"
            >
              {digit}
            </button>
          ))}
          <button
            onClick={() => {
              setIsChangingPin(!isChangingPin);
              setPin('');
              setNewPinStep('current');
              setStatusMessage(null);
            }}
            className="h-14 rounded-xl bg-zinc-900/60 border border-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 active:scale-95 transition-all flex items-center justify-center"
            title="Change Passcode"
          >
            <KeyRound className="w-5 h-5" />
          </button>
          <button
            onClick={() => handleKeyPress('0')}
            className="h-14 rounded-xl bg-zinc-900 border border-zinc-800 text-xl font-mono text-zinc-200 hover:bg-zinc-800 active:scale-95 transition-all flex items-center justify-center font-medium"
          >
            0
          </button>
          <button
            onClick={handleDelete}
            className="h-14 rounded-xl bg-zinc-900/60 border border-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 active:scale-95 transition-all flex items-center justify-center"
            title="Delete"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        <button
          onClick={onClose}
          className="w-full py-2.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-zinc-200 bg-zinc-900/50 hover:bg-zinc-800 border border-zinc-800/80 transition-colors"
        >
          Cancel
        </button>
      </div>
    </div>
  );
};
