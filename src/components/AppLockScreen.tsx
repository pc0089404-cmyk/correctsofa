import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Fingerprint, KeyRound, Lock, ScanFace, ShieldAlert } from 'lucide-react';
import {
  captureLocalFaceTemplate,
  compareFaceTemplates,
  loadAttemptsState,
  recordFailedAttempt,
  resetAttemptsState,
  SecurityLockConfig,
  triggerSuccessVibration,
  verifyDeviceWebAuthn,
  verifySecret,
} from '../lib/securityLock';

type UnlockTab = 'fingerprint' | 'face' | 'pin' | 'password';

interface AppLockScreenProps {
  config: SecurityLockConfig;
  onUnlocked: () => void;
}

export function AppLockScreen({ config, onUnlocked }: AppLockScreenProps) {
  const availableTabs: UnlockTab[] = [];
  if (config.fingerprintMode) availableTabs.push('fingerprint');
  if (config.faceMode) availableTabs.push('face');
  if (config.pinHash) availableTabs.push('pin');
  if (config.passwordHash) availableTabs.push('password');

  const [tab, setTab] = useState<UnlockTab>(availableTabs[0] || 'pin');
  const [pinInput, setPinInput] = useState('');
  const [pwInput, setPwInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [attempts, setAttempts] = useState(() => loadAttemptsState());
  const [countdownSec, setCountdownSec] = useState(0);

  // Fingerprint press-and-hold animation state
  const [fpHolding, setFpHolding] = useState(false);
  const [fpProgress, setFpProgress] = useState(0);
  const fpStartRef = useRef<number | null>(null);
  const fpTimerRef = useRef<number | null>(null);

  // Face camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [faceScanning, setFaceScanning] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);

  const isLockedOut = Boolean(attempts.lockedUntil && Date.now() < attempts.lockedUntil);

  useEffect(() => {
    const update = () => {
      const st = loadAttemptsState();
      setAttempts(st);
      if (st.lockedUntil && Date.now() < st.lockedUntil) {
        setCountdownSec(Math.ceil((st.lockedUntil - Date.now()) / 1000));
      } else {
        setCountdownSec(0);
      }
    };
    update();
    const iv = window.setInterval(update, 1000);
    return () => window.clearInterval(iv);
  }, []);

  useEffect(() => {
    return () => {
      if (fpTimerRef.current) window.clearInterval(fpTimerRef.current);
      stopCamera();
    };
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  };

  useEffect(() => {
    if (tab !== 'face' || config.faceMode !== 'inapp' || isLockedOut) {
      stopCamera();
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraReady(true);
        }
      } catch {
        setErrorMsg('Camera access blocked. Please use PIN or Password.');
      }
    })();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [tab, config.faceMode, isLockedOut]);

  const handleSuccess = () => {
    resetAttemptsState();
    triggerSuccessVibration();
    setErrorMsg('');
    setUnlocking(true);
    stopCamera();
    window.setTimeout(() => onUnlocked(), 480);
  };

  const handleFail = (msg: string) => {
    const next = recordFailedAttempt();
    setAttempts(next);
    if (next.lockedUntil && Date.now() < next.lockedUntil) {
      setErrorMsg('Too many wrong tries. Try again in 5 minutes.');
    } else {
      const left = Math.max(0, 5 - next.failedCount);
      setErrorMsg(`${msg} (${left} ${left === 1 ? 'try' : 'tries'} left)`);
    }
  };

  const handleVerifyPin = async (val: string) => {
    if (isLockedOut || !val) return;
    const ok = await verifySecret(val, config.pinHash, config.pinSalt);
    if (ok) {
      handleSuccess();
    } else {
      setPinInput('');
      handleFail('Wrong PIN');
    }
  };

  const handleVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedOut || !pwInput) return;
    const ok = await verifySecret(pwInput, config.passwordHash, config.passwordSalt);
    if (ok) {
      handleSuccess();
    } else {
      setPwInput('');
      handleFail('Wrong Password');
    }
  };

  const handleDeviceFingerprint = async () => {
    if (isLockedOut || !config.fingerprintCredentialId) return;
    setErrorMsg('');
    try {
      const ok = await verifyDeviceWebAuthn(config.fingerprintCredentialId);
      if (ok) handleSuccess();
      else handleFail('Fingerprint did not match');
    } catch {
      handleFail('Fingerprint cancelled or did not match');
    }
  };

  const startInAppFingerprintHold = () => {
    if (isLockedOut || unlocking) return;
    setErrorMsg('');
    setFpHolding(true);
    setFpProgress(0);
    const start = Date.now();
    fpStartRef.current = start;
    if (fpTimerRef.current) window.clearInterval(fpTimerRef.current);
    fpTimerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.min(100, Math.round((elapsed / 1150) * 100));
      setFpProgress(pct);
      if (elapsed >= 1150) {
        if (fpTimerRef.current) window.clearInterval(fpTimerRef.current);
        fpTimerRef.current = null;
        setFpHolding(false);
        handleSuccess();
      }
    }, 35);
  };

  const endInAppFingerprintHold = () => {
    if (!fpHolding) return;
    if (fpTimerRef.current) window.clearInterval(fpTimerRef.current);
    fpTimerRef.current = null;
    const elapsed = fpStartRef.current ? Date.now() - fpStartRef.current : 0;
    setFpHolding(false);
    setFpProgress(0);
    if (elapsed > 120 && elapsed < 1100) {
      handleFail('Wrong finger / scan ended too early. Hold still until complete.');
    }
  };

  const handleFaceUnlock = async () => {
    if (isLockedOut || unlocking) return;
    setErrorMsg('');
    if (config.faceMode === 'device' && config.faceCredentialId) {
      try {
        const ok = await verifyDeviceWebAuthn(config.faceCredentialId);
        if (ok) handleSuccess();
        else handleFail('Face ID did not match');
      } catch {
        handleFail('Face ID cancelled or did not match');
      }
      return;
    }

    if (!videoRef.current || !cameraReady) {
      setErrorMsg('Waiting for camera…');
      return;
    }
    setFaceScanning(true);
    window.setTimeout(() => {
      if (!videoRef.current) {
        setFaceScanning(false);
        return;
      }
      const candidate = captureLocalFaceTemplate(videoRef.current);
      setFaceScanning(false);
      if (!candidate || !config.faceTemplate) {
        handleFail('Could not read face clearly. Move to better light.');
        return;
      }
      const sim = compareFaceTemplates(config.faceTemplate, candidate);
      if (sim >= 0.42) {
        handleSuccess();
      } else {
        handleFail('Face did not match');
      }
    }, 1050);
  };

  const minsLeft = Math.floor(countdownSec / 60);
  const secsLeft = String(countdownSec % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-[200] bg-[#EAF2FF] dark:bg-[#050608] text-slate-900 dark:text-white flex flex-col items-center justify-center p-5 overflow-y-auto">
      <div className="w-full max-w-[390px] bg-white dark:bg-[#121419] border border-blue-200 dark:border-white/[0.1] rounded-3xl p-6 shadow-2xl space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-blue-600/10 dark:bg-[#5C7CFA]/15 border border-blue-300 dark:border-[#5C7CFA]/40 text-blue-600 dark:text-[#8DA2FF] mx-auto flex items-center justify-center">
            {unlocking ? <Check className="w-7 h-7 text-emerald-500 animate-check-pop stroke-[3]" /> : <Lock className="w-7 h-7" />}
          </div>
          <h1 className="text-[22px] font-display font-bold">
            {unlocking ? 'Unlocked!' : 'CorrectSofa Locked'}
          </h1>
          <p className="text-[13px] text-slate-600 dark:text-[#8E94A0]">
            {isLockedOut
              ? `Locked after 5 wrong tries. Try again in ${minsLeft}:${secsLeft}`
              : 'Verify to open your live football app'}
          </p>
        </div>

        {/* Method Switcher */}
        {availableTabs.length > 1 && !unlocking && (
          <div className="grid grid-cols-2 sm:flex gap-1.5 bg-blue-50 dark:bg-[#0B0C0E] p-1 rounded-2xl border border-blue-100 dark:border-white/[0.06]">
            {availableTabs.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTab(t);
                  setErrorMsg('');
                }}
                className={`flex-1 py-2 px-2 rounded-xl text-[12px] font-bold capitalize transition-colors cursor-pointer ${
                  tab === t
                    ? 'bg-blue-600 dark:bg-[#5C7CFA] text-white'
                    : 'text-slate-600 dark:text-[#8E94A0] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t === 'face' ? 'Face ID' : t === 'pin' ? 'PIN' : t}
              </button>
            ))}
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50 dark:bg-[#F04438]/15 border border-red-200 dark:border-[#F04438]/40 text-red-700 dark:text-[#FF8A80] text-[12.5px] font-semibold">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {isLockedOut ? (
          <div className="py-8 text-center space-y-2">
            <p className="text-[40px] font-mono-num font-extrabold text-red-600 dark:text-[#F97066]">
              {minsLeft}:{secsLeft}
            </p>
            <p className="text-[12.5px] text-slate-500 dark:text-[#8E94A0]">
              Security cooldown active
            </p>
          </div>
        ) : (
          <>
            {/* FINGERPRINT UNLOCK */}
            {tab === 'fingerprint' && (
              <div className="flex flex-col items-center space-y-4 py-2">
                {config.fingerprintMode === 'device' ? (
                  <button
                    type="button"
                    onClick={handleDeviceFingerprint}
                    className="w-28 h-28 rounded-full bg-blue-50 dark:bg-[#5C7CFA]/15 border-2 border-blue-500 dark:border-[#5C7CFA] flex flex-col items-center justify-center gap-1.5 text-blue-600 dark:text-[#8DA2FF] active:scale-95 transition-transform cursor-pointer"
                  >
                    <Fingerprint className="w-12 h-12" />
                    <span className="text-[11px] font-bold">Tap to Scan</span>
                  </button>
                ) : (
                  <>
                    <div
                      onPointerDown={startInAppFingerprintHold}
                      onPointerUp={endInAppFingerprintHold}
                      onPointerCancel={endInAppFingerprintHold}
                      onPointerLeave={endInAppFingerprintHold}
                      className={`relative w-32 h-32 rounded-full border-2 flex items-center justify-center select-none touch-none overflow-hidden transition-all cursor-pointer ${
                        fpHolding
                          ? 'bg-emerald-50 dark:bg-[#32D583]/15 border-emerald-500 scale-105 shadow-[0_0_28px_rgba(16,185,129,0.45)]'
                          : 'bg-blue-50 dark:bg-[#0B0C0E] border-blue-400 dark:border-[#5C7CFA]/60'
                      }`}
                    >
                      <Fingerprint className={`w-16 h-16 transition-colors ${fpHolding ? 'text-emerald-500 dark:text-[#32D583]' : 'text-blue-600 dark:text-[#8DA2FF]'}`} />
                      {fpHolding && (
                        <div className="absolute left-3 right-3 h-1 bg-emerald-400 shadow-[0_0_12px_#10b981] rounded-full animate-scan-sweep" />
                      )}
                    </div>
                    <div className="w-full max-w-[220px] space-y-1.5 text-center">
                      <div className="h-2 rounded-full bg-blue-100 dark:bg-white/[0.08] overflow-hidden">
                        <div className="h-full bg-emerald-500 dark:bg-[#32D583] transition-all duration-75" style={{ width: `${fpProgress}%` }} />
                      </div>
                      <p className="text-[12.5px] font-semibold text-slate-600 dark:text-[#C4CBD6]">
                        {fpHolding ? `Scanning… ${fpProgress}%` : 'Hold your finger on the scanner'}
                      </p>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* FACE ID UNLOCK */}
            {tab === 'face' && (
              <div className="flex flex-col items-center space-y-4">
                {config.faceMode === 'device' ? (
                  <button
                    type="button"
                    onClick={handleFaceUnlock}
                    className="w-28 h-28 rounded-full bg-blue-50 dark:bg-[#5C7CFA]/15 border-2 border-blue-500 flex flex-col items-center justify-center gap-1.5 text-blue-600 dark:text-[#8DA2FF] cursor-pointer"
                  >
                    <ScanFace className="w-12 h-12" />
                    <span className="text-[11px] font-bold">Scan Face</span>
                  </button>
                ) : (
                  <>
                    <div className={`relative w-44 h-44 rounded-full overflow-hidden border-4 bg-slate-900 ${faceScanning ? 'border-emerald-400' : 'border-blue-500'}`}>
                      <video ref={videoRef} playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
                      {faceScanning && (
                        <div className="absolute left-0 right-0 h-1 bg-emerald-400 shadow-[0_0_16px_#10b981] animate-scan-sweep" />
                      )}
                      {!cameraReady && (
                        <div className="absolute inset-0 flex items-center justify-center text-white/70">
                          <Camera className="w-8 h-8" />
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleFaceUnlock}
                      disabled={faceScanning || !cameraReady}
                      className="w-full h-12 rounded-xl bg-blue-600 dark:bg-[#5C7CFA] text-white font-bold text-[14px] disabled:opacity-60 cursor-pointer"
                    >
                      {faceScanning ? 'Scanning Face...' : 'Verify Face ID'}
                    </button>
                  </>
                )}
              </div>
            )}

            {/* PIN UNLOCK */}
            {tab === 'pin' && (
              <div className="space-y-4">
                <div className="flex justify-center gap-3">
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className={`w-4 h-4 rounded-full border-2 transition-all ${
                        pinInput.length > i
                          ? 'bg-blue-600 dark:bg-[#5C7CFA] border-blue-600 dark:border-[#5C7CFA] scale-110'
                          : 'border-slate-300 dark:border-white/25'
                      }`}
                    />
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Del'].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        if (k === 'Clear') setPinInput('');
                        else if (k === 'Del') setPinInput((p) => p.slice(0, -1));
                        else if (pinInput.length < 4) {
                          const next = pinInput + k;
                          setPinInput(next);
                          if (next.length === 4) handleVerifyPin(next);
                        }
                      }}
                      className="h-14 rounded-2xl bg-blue-50 dark:bg-[#0B0C0E] border border-blue-100 dark:border-white/[0.08] font-mono-num text-[18px] font-bold hover:bg-blue-100 dark:hover:bg-white/[0.08] active:scale-95 transition-all cursor-pointer"
                    >
                      {k === 'Clear' || k === 'Del' ? <span className="text-[12px] font-sans">{k}</span> : k}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* PASSWORD UNLOCK */}
            {tab === 'password' && (
              <form onSubmit={handleVerifyPassword} className="space-y-3">
                <div className="relative">
                  <KeyRound className="w-4.5 h-4.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={pwInput}
                    onChange={(e) => setPwInput(e.target.value)}
                    placeholder="Enter app password"
                    className="w-full h-12 pl-11 pr-4 rounded-xl bg-blue-50 dark:bg-[#0B0C0E] border border-blue-200 dark:border-white/[0.12] text-[14.5px] focus:outline-none focus:border-blue-600"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full h-12 rounded-xl bg-blue-600 dark:bg-[#5C7CFA] text-white font-bold text-[14.5px] cursor-pointer"
                >
                  Unlock App
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
