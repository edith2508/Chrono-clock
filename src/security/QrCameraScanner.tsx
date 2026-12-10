import React, {useEffect, useRef, useState} from 'react';
import jsQR from 'jsqr';
import {Camera, X} from 'lucide-react';

interface QrCameraScannerProps {
  buttonLabel?: string;
  onScan: (rawValue: string) => void | Promise<void>;
}

export const QrCameraScanner: React.FC<QrCameraScannerProps> = ({
  buttonLabel = 'Open Camera QR Scanner',
  onScan,
}) => {
  const [active, setActive] = useState(false);
  const [scanError, setScanError] = useState('');
  const [engineLabel, setEngineLabel] = useState<'native' | 'jsqr'>('native');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const stop = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setActive(false);
  };

  useEffect(() => {
    return () => stop();
  }, []);

  const decodeViaCanvas = (video: HTMLVideoElement): string | null => {
    const vw = video.videoWidth || 0;
    const vh = video.videoHeight || 0;
    if (vw < 32 || vh < 32) return null;

    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    const dw = Math.max(120, Math.round(vw * scale));
    const dh = Math.max(120, Math.round(vh * scale));

    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }
    const canvas = canvasRef.current;
    if (canvas.width !== dw) canvas.width = dw;
    if (canvas.height !== dh) canvas.height = dh;

    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, dw, dh);
    const imageData = ctx.getImageData(0, 0, dw, dh);
    const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: 'attemptBoth',
    });
    return decoded?.data || null;
  };

  const start = async () => {
    setScanError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError(
        'Camera API blocked or unsupported in this browser context (HTTPS required). Paste the pairing code below.'
      );
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: {ideal: 'environment'}},
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({video: true});
      }
      streamRef.current = stream;
      setActive(true);

      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);

      const Detector = (
        window as unknown as {
          BarcodeDetector?: new (opts: {formats: string[]}) => {
            detect: (src: CanvasImageSource) => Promise<Array<{rawValue?: string}>>;
          };
        }
      ).BarcodeDetector;

      let detector: {detect: (src: CanvasImageSource) => Promise<Array<{rawValue?: string}>>} | null =
        null;
      if (Detector) {
        try {
          detector = new Detector({formats: ['qr_code']});
          setEngineLabel('native');
        } catch {
          detector = null;
          setEngineLabel('jsqr');
        }
      } else {
        setEngineLabel('jsqr');
      }

      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        let raw: string | null = null;
        try {
          if (videoRef.current.readyState >= 2) {
            if (detector) {
              try {
                const found = await detector.detect(videoRef.current);
                raw = found?.[0]?.rawValue || null;
              } catch {
                // Fallback to jsQR if native BarcodeDetector fails on a browser/OS build
                detector = null;
                setEngineLabel('jsqr');
              }
            }
            if (!raw) {
              raw = decodeViaCanvas(videoRef.current);
            }
            if (raw) {
              stop();
              await onScanRef.current(raw);
              return;
            }
          }
        } catch {}
        if (streamRef.current) {
          timerRef.current = window.setTimeout(tick, detector ? 340 : 280);
        }
      };
      timerRef.current = window.setTimeout(tick, 420);
    } catch {
      setScanError('Camera access denied or unavailable. Paste the code below instead.');
      stop();
    }
  };

  if (!active) {
    return (
      <div className="space-y-1.5">
        <button
          type="button"
          onClick={() => void start()}
          className="w-full py-2.5 px-3 rounded-xl sc-panel border border-amber-500/35 text-xs font-semibold text-amber-300 flex items-center justify-center gap-2 hover:bg-amber-500/10"
        >
          <Camera className="w-4 h-4 shrink-0" /> {buttonLabel}
        </button>
        {scanError && <div className="text-[11px] text-rose-400">{scanError}</div>}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative rounded-xl overflow-hidden aspect-video bg-black border border-amber-500/45">
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 border-2 border-dashed border-amber-400/65 m-6 rounded-xl pointer-events-none" />
        <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/75 text-[10px] sc-mono text-amber-300 pointer-events-none">
          {engineLabel === 'native' ? 'Scanner: Native' : 'Scanner: Universal JS'}
        </div>
        <button
          type="button"
          onClick={stop}
          className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/80 border border-white/20 text-zinc-200 hover:text-white"
          title="Close Scanner"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
