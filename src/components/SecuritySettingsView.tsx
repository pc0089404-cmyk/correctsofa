import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronRight,
  Fingerprint,
  KeyRound,
  Lock,
  ScanFace,
  Trash2,
} from 'lucide-react';
import {
  captureLocalFaceTemplate,
  detectDeviceBiometrics,
  DeviceBiometricSupport,
  enrollDeviceWebAuthn,
  hashSecret,
  loadSecurityConfig,
  saveSecurityConfig,
  SecurityLockConfig,
  triggerSuccessVibration,
} from '../lib/securityLock';

type SetupFlow =
  | null
  | { type: 'pin' }
  | { type: 'password' }
  | { type: 'fingerprint-unavailable' }
  | { type: 'confirm-inapp-face' }
  | { type: 'enroll-inapp-face' };

interface SecuritySettingsViewProps {
  onBack: () => void;
  onConfigChange?: (cfg: SecurityLockConfig) => void;
}

export function SecuritySettingsView({ onBack, onConfigChange }: SecuritySettingsViewProps) {
  const [config, setConfig] = useState<SecurityLockConfig>(() => loadSecurityConfig());
  const [support, setSupport] = useState<DeviceBiometricSupport | null>(null);
  const [flow, setFlow] = useState<SetupFlow>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // PIN / Password form state
  const [secretInput, setSecretInput] = useState('');
  const [confirmInput, setConfirmInput] = useState('');

  // In-app camera face enrollment
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camReady, setCamReady] = useState(false);
  const [capturingFace, setCapturingFace] = useState(false);

  useEffect(() => {
    detectDeviceBiometrics().then(setSupport).catch(() => {});
    return () => {
      stopCamera();
    };
  }, []);

  const updateConfig = (next: SecurityLockConfig) => {
    setConfig(next);
    saveSecurityConfig(next);
    onConfigChange?.(next);
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamReady(false);
  };

  useEffect(() => {
    if (flow?.type !== 'enroll-inapp-face') {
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
          setCamReady(true);
        }
      } catch {
        setErrorMsg('Camera permission is required for in-app Face ID.');
      }
    })();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [flow]);

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!/^\d{4}$/.test(secretInput)) {
      setErrorMsg('Enter a 4-digit PIN.');
      return;
    }
    if (secretInput !== confirmInput) {
      setErrorMsg('PIN numbers do not match.');
      return;
    }
    const { hash, salt } = await hashSecret(secretInput);
    updateConfig({ ...config, pinHash: hash, pinSalt: salt });
    setSecretInput('');
    setConfirmInput('');
    setFlow(null);
    setStatusMsg('4-digit PIN lock saved.');
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (secretInput.length < 4) {
      setErrorMsg('Password must be at least 4 characters.');
      return;
    }
    if (secretInput !== confirmInput) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    const { hash, salt } = await hashSecret(secretInput);
    updateConfig({ ...config, passwordHash: hash, passwordSalt: salt });
    setSecretInput('');
    setConfirmInput('');
    setFlow(null);
    setStatusMsg('Password lock saved.');
  };

  const handleFingerprintTap = async () => {
    setErrorMsg('');
    setStatusMsg('');
    const hw = support || (await detectDeviceBiometrics());
    setSupport(hw);
    if (hw.platformAuthenticatorAvailable && hw.isLikelyFingerprintDevice) {
      try {
        const credId = await enrollDeviceWebAuthn('Fingerprint');
        updateConfig({
          ...config,
          fingerprintMode: 'device',
          fingerprintCredentialId: credId,
          fingerprintHoldTargetMs: undefined,
        });
        triggerSuccessVibration();
        setStatusMsg('Phone Fingerprint enabled!');
        return;
      } catch {
        // Real hardware enrollment cancelled or blocked (e.g. iframe)
      }
    }
    // Never fake a touchscreen fingerprint scan — explain honestly instead
    setFlow({ type: 'fingerprint-unavailable' });
  };

  const handleFaceTap = async () => {
    setErrorMsg('');
    setStatusMsg('');
    const hw = support || (await detectDeviceBiometrics());
    setSupport(hw);
    if (hw.platformAuthenticatorAvailable && hw.isLikelyFaceDevice) {
      try {
        const credId = await enrollDeviceWebAuthn('Face ID');
        updateConfig({ ...config, faceMode: 'device', faceCredentialId: credId });
        triggerSuccessVibration();
        setStatusMsg('Phone Face ID enabled!');
        return;
      } catch {
        // Fallback to asking if user wants in-app camera Face ID
      }
    }
    setFlow({ type: 'confirm-inapp-face' });
  };

  const handleCaptureFace = () => {
    if (!videoRef.current || !camReady) return;
    setCapturingFace(true);
    setErrorMsg('');
    window.setTimeout(() => {
      if (!videoRef.current) {
        setCapturingFace(false);
        return;
      }
      const tpl = captureLocalFaceTemplate(videoRef.current);
      setCapturingFace(false);
      if (!tpl) {
        setErrorMsg('Could not scan face. Move into brighter light and look at the camera.');
        return;
      }
      stopCamera();
      triggerSuccessVibration();
      updateConfig({ ...config, faceMode: 'inapp', faceTemplate: tpl });
      setFlow(null);
      setStatusMsg('In-app Face ID saved on this device!');
    }, 1100);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => (flow ? setFlow(null) : onBack())}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] text-[14px] font-bold text-slate-900 dark:text-white hover:border-blue-500 cursor-pointer"
        >
          <ArrowLeft className="w-4.5 h-4.5" />
          <span>Back</span>
        </button>
        <div>
          <h2 className="text-[20px] font-display font-bold text-slate-900 dark:text-white">
            Security &amp; App Lock
          </h2>
          <p className="text-[12.5px] text-slate-600 dark:text-[#8E94A0]">
            PIN, Password, Fingerprint &amp; Face ID (5 wrong tries = 5 min lock)
          </p>
        </div>
      </div>

      {support && !flow && (
        <div
          className={`p-3.5 rounded-2xl border text-[12.5px] font-medium leading-snug ${
            support.platformAuthenticatorAvailable && !support.inIframe
              ? 'bg-blue-50 dark:bg-[#5C7CFA]/12 border-blue-200 dark:border-[#5C7CFA]/30 text-blue-800 dark:text-[#C5D2FF]'
              : 'bg-amber-50 dark:bg-[#FDB022]/12 border-amber-200 dark:border-[#FDB022]/30 text-amber-800 dark:text-[#FDE68A]'
          }`}
        >
          {support.hint}
        </div>
      )}

      {statusMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-[#32D583]/15 border border-emerald-200 dark:border-[#32D583]/35 text-emerald-700 dark:text-[#32D583] text-[13px] font-bold flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-[#F04438]/15 border border-red-200 dark:border-[#F04438]/35 text-red-700 dark:text-[#FF8A80] text-[13px] font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Honest Notice: Real Fingerprint Needs Hardware Sensor */}
      {flow?.type === 'fingerprint-unavailable' && (
        <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-3xl p-6 space-y-5 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-[#FDB022]/15 text-amber-600 dark:text-[#FDB022] mx-auto flex items-center justify-center">
            <Fingerprint className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h3 className="text-[18px] font-display font-bold text-slate-900 dark:text-white">
              {support?.inIframe
                ? 'Phone Fingerprint is blocked in preview'
                : 'Real Fingerprint needs a phone sensor'}
            </h3>
            <p className="text-[13.5px] text-slate-600 dark:text-[#8E94A0] leading-relaxed">
              {support?.inIframe
                ? 'A normal screen cannot tell one finger from another — only your phone’s built-in sensor can. Open this app directly in Chrome or Safari to use your real sensor, or set a PIN or Password below.'
                : 'A normal phone screen in a web app cannot read fingerprint lines, so any finger could unlock an on-screen scanner. For real protection that nobody else can bypass, set a 4-digit PIN, Password, or Face ID instead.'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSecretInput('');
                setConfirmInput('');
                setErrorMsg('');
                setFlow({ type: 'pin' });
              }}
              className="h-12 rounded-xl bg-blue-600 dark:bg-[#5C7CFA] text-white font-bold text-[13.5px] cursor-pointer"
            >
              Set 4-Digit PIN
            </button>
            <button
              type="button"
              onClick={() => {
                setSecretInput('');
                setConfirmInput('');
                setErrorMsg('');
                setFlow({ type: 'password' });
              }}
              className="h-12 rounded-xl bg-blue-50 dark:bg-white/[0.08] border border-blue-200 dark:border-white/[0.12] text-blue-700 dark:text-white font-bold text-[13.5px] cursor-pointer"
            >
              Set Password
            </button>
          </div>
          <button
            type="button"
            onClick={() => setFlow(null)}
            className="w-full h-11 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-[#C4CBD6] font-semibold text-[13.5px] cursor-pointer"
          >
            Go Back
          </button>
        </div>
      )}

      {/* Confirm In-App Camera Face ID Fallback */}
      {flow?.type === 'confirm-inapp-face' && (
        <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-3xl p-6 space-y-5 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-[#FDB022]/15 text-amber-600 dark:text-[#FDB022] mx-auto flex items-center justify-center">
            <ScanFace className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-[18px] font-display font-bold text-slate-900 dark:text-white">
              {support?.inIframe
                ? 'Phone Face ID is blocked in preview'
                : 'Phone Face ID not available here'}
            </h3>
            <p className="text-[13.5px] text-slate-600 dark:text-[#8E94A0]">
              {support?.inIframe
                ? 'Open this app directly in Chrome or Safari to use your phone’s real Face ID — or try our basic camera Face ID scanner below. (For strongest lock, also set a PIN or Password.)'
                : 'Do you wish to set up an in-app camera Face ID scanner? Note: PIN or Password gives stronger protection than browser camera matching.'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setFlow(null)}
              className="h-12 rounded-xl bg-slate-100 dark:bg-white/[0.08] text-slate-800 dark:text-white font-bold text-[14px] cursor-pointer"
            >
              No
            </button>
            <button
              type="button"
              onClick={() => setFlow({ type: 'enroll-inapp-face' })}
              className="h-12 rounded-xl bg-blue-600 dark:bg-[#5C7CFA] text-white font-bold text-[14px] cursor-pointer"
            >
              Yes, Set Up
            </button>
          </div>
        </div>
      )}

      {/* In-App Face ID Enrollment Page */}
      {flow?.type === 'enroll-inapp-face' && (
        <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-3xl p-6 text-center space-y-5">
          <div>
            <h3 className="text-[18px] font-display font-bold text-slate-900 dark:text-white">
              Register In-App Face ID
            </h3>
            <p className="text-[13px] text-slate-600 dark:text-[#8E94A0] mt-1">
              Center your face inside the circle. Your face data stays strictly on this phone.
            </p>
          </div>

          <div className={`relative w-48 h-48 mx-auto rounded-full overflow-hidden border-4 bg-slate-900 ${capturingFace ? 'border-emerald-400' : 'border-blue-500'}`}>
            <video ref={videoRef} playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
            {capturingFace && (
              <div className="absolute left-0 right-0 h-1 bg-emerald-400 shadow-[0_0_16px_#10b981] animate-scan-sweep" />
            )}
            {!camReady && (
              <div className="absolute inset-0 flex items-center justify-center text-white/70">
                <Camera className="w-9 h-9" />
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!camReady || capturingFace}
            onClick={handleCaptureFace}
            className="w-full h-12 rounded-xl bg-blue-600 dark:bg-[#5C7CFA] text-white font-bold text-[14.5px] disabled:opacity-60 cursor-pointer"
          >
            {capturingFace ? 'Scanning Face...' : 'Scan & Save My Face'}
          </button>
        </div>
      )}

      {/* PIN Setup Form */}
      {flow?.type === 'pin' && (
        <form onSubmit={handleSavePin} className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-3xl p-5 space-y-4">
          <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">Set 4-Digit PIN</h3>
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={secretInput}
            onChange={(e) => setSecretInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="Enter 4-digit PIN"
            className="w-full h-12 px-4 rounded-xl bg-blue-50 dark:bg-[#0B0C0E] border border-blue-200 dark:border-white/[0.1] font-mono-num text-[16px] text-center tracking-[0.5em]"
          />
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={confirmInput}
            onChange={(e) => setConfirmInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="Confirm 4-digit PIN"
            className="w-full h-12 px-4 rounded-xl bg-blue-50 dark:bg-[#0B0C0E] border border-blue-200 dark:border-white/[0.1] font-mono-num text-[16px] text-center tracking-[0.5em]"
          />
          <button type="submit" className="w-full h-12 rounded-xl bg-blue-600 dark:bg-[#5C7CFA] text-white font-bold cursor-pointer">
            Save PIN
          </button>
        </form>
      )}

      {/* Password Setup Form */}
      {flow?.type === 'password' && (
        <form onSubmit={handleSavePassword} className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-3xl p-5 space-y-4">
          <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">Set App Password</h3>
          <input
            type="password"
            value={secretInput}
            onChange={(e) => setSecretInput(e.target.value)}
            placeholder="Enter password (min 4 chars)"
            className="w-full h-12 px-4 rounded-xl bg-blue-50 dark:bg-[#0B0C0E] border border-blue-200 dark:border-white/[0.1] text-[14.5px]"
          />
          <input
            type="password"
            value={confirmInput}
            onChange={(e) => setConfirmInput(e.target.value)}
            placeholder="Confirm password"
            className="w-full h-12 px-4 rounded-xl bg-blue-50 dark:bg-[#0B0C0E] border border-blue-200 dark:border-white/[0.1] text-[14.5px]"
          />
          <button type="submit" className="w-full h-12 rounded-xl bg-blue-600 dark:bg-[#5C7CFA] text-white font-bold cursor-pointer">
            Save Password
          </button>
        </form>
      )}

      {/* Main Security Options List */}
      {!flow && (
        <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-3xl divide-y divide-blue-100 dark:divide-white/[0.06] overflow-hidden shadow-sm dark:shadow-none">
          {/* PIN */}
          <div className="p-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setSecretInput('');
                setConfirmInput('');
                setErrorMsg('');
                setFlow({ type: 'pin' });
              }}
              className="flex items-center gap-3.5 text-left flex-1 min-w-0 cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-[#5C7CFA]/15 text-blue-600 dark:text-[#8DA2FF] flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-slate-900 dark:text-white">PIN Lock</p>
                <p className="text-[12px] text-slate-500 dark:text-[#8E94A0]">
                  {config.pinHash ? 'Active · Tap to change' : 'Not set · 4-digit PIN'}
                </p>
              </div>
            </button>
            {config.pinHash ? (
              <button
                type="button"
                aria-label="Remove PIN"
                onClick={() => updateConfig({ ...config, pinHash: undefined, pinSalt: undefined })}
                className="p-2.5 rounded-xl bg-red-50 dark:bg-[#F04438]/15 text-red-600 dark:text-[#F97066] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ) : (
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            )}
          </div>

          {/* Password */}
          <div className="p-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setSecretInput('');
                setConfirmInput('');
                setErrorMsg('');
                setFlow({ type: 'password' });
              }}
              className="flex items-center gap-3.5 text-left flex-1 min-w-0 cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-[#5C7CFA]/15 text-blue-600 dark:text-[#8DA2FF] flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-slate-900 dark:text-white">Password Lock</p>
                <p className="text-[12px] text-slate-500 dark:text-[#8E94A0]">
                  {config.passwordHash ? 'Active · Tap to change' : 'Not set · Custom password'}
                </p>
              </div>
            </button>
            {config.passwordHash ? (
              <button
                type="button"
                aria-label="Remove Password"
                onClick={() => updateConfig({ ...config, passwordHash: undefined, passwordSalt: undefined })}
                className="p-2.5 rounded-xl bg-red-50 dark:bg-[#F04438]/15 text-red-600 dark:text-[#F97066] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ) : (
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            )}
          </div>

          {/* Fingerprint */}
          <div className="p-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleFingerprintTap}
              className="flex items-center gap-3.5 text-left flex-1 min-w-0 cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-[#32D583]/15 text-emerald-600 dark:text-[#32D583] flex items-center justify-center shrink-0">
                <Fingerprint className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-slate-900 dark:text-white">Fingerprint Unlock</p>
                <p
                  className={`text-[12px] ${
                    config.fingerprintMode === 'inapp'
                      ? 'text-amber-600 dark:text-[#FDB022] font-semibold'
                      : 'text-slate-500 dark:text-[#8E94A0]'
                  }`}
                >
                  {config.fingerprintMode === 'device'
                    ? 'Active · Real Phone Sensor'
                    : config.fingerprintMode === 'inapp'
                      ? 'Disabled · Screen cannot verify real fingers (tap trash to remove)'
                      : support?.isLikelyFingerprintDevice
                        ? 'Real phone sensor detected'
                        : 'Requires built-in phone sensor (use PIN/Password if none)'}
                </p>
              </div>
            </button>
            {config.fingerprintMode ? (
              <button
                type="button"
                aria-label="Remove Fingerprint"
                onClick={() =>
                  updateConfig({
                    ...config,
                    fingerprintMode: undefined,
                    fingerprintCredentialId: undefined,
                    fingerprintHoldTargetMs: undefined,
                  })
                }
                className="p-2.5 rounded-xl bg-red-50 dark:bg-[#F04438]/15 text-red-600 dark:text-[#F97066] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ) : (
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            )}
          </div>

          {/* Face ID */}
          <div className="p-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleFaceTap}
              className="flex items-center gap-3.5 text-left flex-1 min-w-0 cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-[#5C7CFA]/15 text-blue-600 dark:text-[#8DA2FF] flex items-center justify-center shrink-0">
                <ScanFace className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-slate-900 dark:text-white">Face ID Unlock</p>
                <p className="text-[12px] text-slate-500 dark:text-[#8E94A0]">
                  {config.faceMode
                    ? `Active (${config.faceMode === 'device' ? 'Phone Face ID' : 'In-App Camera Face ID'})`
                    : support?.isLikelyFaceDevice
                      ? 'Phone Face ID detected'
                      : 'Tap to scan device / set in-app'}
                </p>
              </div>
            </button>
            {config.faceMode ? (
              <button
                type="button"
                aria-label="Remove Face ID"
                onClick={() =>
                  updateConfig({ ...config, faceMode: undefined, faceCredentialId: undefined, faceTemplate: undefined })
                }
                className="p-2.5 rounded-xl bg-red-50 dark:bg-[#F04438]/15 text-red-600 dark:text-[#F97066] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ) : (
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
