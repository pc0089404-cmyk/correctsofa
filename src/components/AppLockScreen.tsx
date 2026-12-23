import { useEffect, useState } from 'react';
import { Check, KeyRound, Lock, ShieldAlert } from 'lucide-react';
import {
  loadAttemptsState,
  recordFailedAttempt,
  resetAttemptsState,
  saveSecurityConfig,
  SecurityLockConfig,
  triggerSuccessVibration,
  verifySecret,
} from '../lib/securityLock';

type UnlockTab = 'pin' | 'password';

interface AppLockScreenProps {
  config: SecurityLockConfig;
  onUnlocked: () => void;
}

export function AppLockScreen({ config, onUnlocked }: AppLockScreenProps) {
  const availableTabs: UnlockTab[] = [];
  if (config.pinHash) availableTabs.push('pin');
  if (config.passwordHash) availableTabs.push('password');

  const [tab, setTab] = useState<UnlockTab>(availableTabs[0] || 'pin');
  const [pinInput, setPinInput] = useState('');
  const [pwInput, setPwInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [attempts, setAttempts] = useState(() => loadAttemptsState());
  const [countdownSec, setCountdownSec] = useState(0);

  const isLockedOut = Boolean(attempts.lockedUntil && Date.now() < attempts.lockedUntil);
  const activeTab: UnlockTab = availableTabs.includes(tab) ? tab : availableTabs[0] || 'pin';

  useEffect(() => {
    if (availableTabs.length === 0) {
      saveSecurityConfig({});
      onUnlocked();
    }
  }, [availableTabs.length, onUnlocked]);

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

  const handleSuccess = () => {
    resetAttemptsState();
    triggerSuccessVibration();
    setErrorMsg('');
    setUnlocking(true);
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

  const minsLeft = Math.floor(countdownSec / 60);
  const secsLeft = String(countdownSec % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-[200] bg-[#000000] text-white flex flex-col items-center justify-center p-5 overflow-y-auto">
      <div className="w-full max-w-[390px] bg-[#0B0E14] border border-[#5C7CFA]/25 rounded-3xl p-6 shadow-2xl space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-[#121A2E] border border-[#5C7CFA]/35 text-[#8DA2FF] mx-auto flex items-center justify-center">
            {unlocking ? <Check className="w-7 h-7 text-[#8DA2FF] animate-check-pop stroke-[3]" /> : <Lock className="w-7 h-7" />}
          </div>
          <h1 className="text-[22px] font-display font-bold text-white">
            {unlocking ? 'Unlocked!' : 'CorrectSofa Locked'}
          </h1>
          <p className="text-[13px] text-[#8E94A0]">
            {isLockedOut
              ? `Locked after 5 wrong tries. Try again in ${minsLeft}:${secsLeft}`
              : 'Verify with your PIN or Password'}
          </p>
        </div>

        {/* Method Switcher (PIN / Password) */}
        {availableTabs.length > 1 && !unlocking && (
          <div className="grid grid-cols-2 gap-1.5 bg-[#06080C] p-1 rounded-2xl border border-[#5C7CFA]/20">
            {availableTabs.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTab(t);
                  setErrorMsg('');
                }}
                className={`py-2 px-2 rounded-xl text-[12px] font-bold capitalize transition-colors cursor-pointer ${
                  activeTab === t
                    ? 'bg-[#5C7CFA] text-white'
                    : 'text-[#8E94A0] hover:text-white'
                }`}
              >
                {t === 'pin' ? 'PIN' : 'Password'}
              </button>
            ))}
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-[#F04438]/15 border border-[#F04438]/40 text-[#FF8A80] text-[12.5px] font-semibold">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {isLockedOut ? (
          <div className="py-8 text-center space-y-2">
            <p className="text-[40px] font-mono-num font-extrabold text-[#F97066]">
              {minsLeft}:{secsLeft}
            </p>
            <p className="text-[12.5px] text-[#8E94A0]">
              Security cooldown active
            </p>
          </div>
        ) : (
          <>
            {/* PIN UNLOCK */}
            {activeTab === 'pin' && config.pinHash && (
              <div className="space-y-4">
                <div className="flex justify-center gap-3">
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className={`w-4 h-4 rounded-full border-2 transition-all ${
                        pinInput.length > i
                          ? 'bg-[#5C7CFA] border-[#5C7CFA] scale-110'
                          : 'border-[#5C7CFA]/35'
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
                      className="h-14 rounded-2xl bg-[#06080C] border border-[#5C7CFA]/20 text-white font-mono-num text-[18px] font-bold hover:bg-[#111829] hover:border-[#5C7CFA]/45 active:scale-95 transition-all cursor-pointer"
                    >
                      {k === 'Clear' || k === 'Del' ? <span className="text-[12px] font-sans text-[#8DA2FF]">{k}</span> : k}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* PASSWORD UNLOCK */}
            {activeTab === 'password' && config.passwordHash && (
              <form onSubmit={handleVerifyPassword} className="space-y-3">
                <div className="relative">
                  <KeyRound className="w-4.5 h-4.5 text-[#8DA2FF] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={pwInput}
                    onChange={(e) => setPwInput(e.target.value)}
                    placeholder="Enter app password"
                    className="w-full h-12 pl-11 pr-4 rounded-xl bg-[#06080C] border border-[#5C7CFA]/25 text-white placeholder:text-[#6B7280] text-[14.5px] focus:outline-none focus:border-[#5C7CFA]"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full h-12 rounded-xl bg-[#5C7CFA] hover:bg-[#4C6EF5] text-white font-bold text-[14.5px] cursor-pointer"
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
