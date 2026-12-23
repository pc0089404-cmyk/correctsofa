import { useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  KeyRound,
  Lock,
  Trash2,
} from 'lucide-react';
import {
  hashSecret,
  loadSecurityConfig,
  saveSecurityConfig,
  SecurityLockConfig,
  triggerSuccessVibration,
} from '../lib/securityLock';

type SetupFlow = null | { type: 'pin' } | { type: 'password' };

interface SecuritySettingsViewProps {
  onBack: () => void;
  onConfigChange?: (cfg: SecurityLockConfig) => void;
}

export function SecuritySettingsView({ onBack, onConfigChange }: SecuritySettingsViewProps) {
  const [config, setConfig] = useState<SecurityLockConfig>(() => loadSecurityConfig());
  const [flow, setFlow] = useState<SetupFlow>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [secretInput, setSecretInput] = useState('');
  const [confirmInput, setConfirmInput] = useState('');

  const updateConfig = (next: SecurityLockConfig) => {
    setConfig(next);
    saveSecurityConfig(next);
    onConfigChange?.(next);
  };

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
    triggerSuccessVibration();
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
    triggerSuccessVibration();
    setSecretInput('');
    setConfirmInput('');
    setFlow(null);
    setStatusMsg('Password lock saved.');
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => (flow ? setFlow(null) : onBack())}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-[#0B0E14] border border-[#5C7CFA]/25 text-[14px] font-bold text-white hover:border-[#5C7CFA] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4.5 h-4.5 text-[#8DA2FF]" />
          <span>Back</span>
        </button>
        <div>
          <h2 className="text-[20px] font-display font-bold text-white">
            Security &amp; App Lock
          </h2>
          <p className="text-[12.5px] text-[#8E94A0]">
            PIN &amp; Password (5 wrong tries = 5 min lock)
          </p>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3.5 rounded-2xl bg-[#5C7CFA]/15 border border-[#5C7CFA]/35 text-[#C5D2FF] text-[13px] font-bold flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0 text-[#8DA2FF]" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-[#F04438]/15 border border-[#F04438]/35 text-[#FF8A80] text-[13px] font-semibold">
          {errorMsg}
        </div>
      )}

      {/* PIN Setup Form */}
      {flow?.type === 'pin' && (
        <form onSubmit={handleSavePin} className="bg-[#0B0E14] border border-[#5C7CFA]/25 rounded-3xl p-5 space-y-4">
          <h3 className="text-[16px] font-bold text-white">Set 4-Digit PIN</h3>
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={secretInput}
            onChange={(e) => setSecretInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="Enter 4-digit PIN"
            className="w-full h-12 px-4 rounded-xl bg-[#06080C] border border-[#5C7CFA]/25 text-white placeholder:text-[#5C626E] font-mono-num text-[16px] text-center tracking-[0.5em] focus:outline-none focus:border-[#5C7CFA]"
          />
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={confirmInput}
            onChange={(e) => setConfirmInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="Confirm 4-digit PIN"
            className="w-full h-12 px-4 rounded-xl bg-[#06080C] border border-[#5C7CFA]/25 text-white placeholder:text-[#5C626E] font-mono-num text-[16px] text-center tracking-[0.5em] focus:outline-none focus:border-[#5C7CFA]"
          />
          <button type="submit" className="w-full h-12 rounded-xl bg-[#5C7CFA] hover:bg-[#4C6EF5] text-white font-bold cursor-pointer">
            Save PIN
          </button>
        </form>
      )}

      {/* Password Setup Form */}
      {flow?.type === 'password' && (
        <form onSubmit={handleSavePassword} className="bg-[#0B0E14] border border-[#5C7CFA]/25 rounded-3xl p-5 space-y-4">
          <h3 className="text-[16px] font-bold text-white">Set App Password</h3>
          <input
            type="password"
            value={secretInput}
            onChange={(e) => setSecretInput(e.target.value)}
            placeholder="Enter password (min 4 chars)"
            className="w-full h-12 px-4 rounded-xl bg-[#06080C] border border-[#5C7CFA]/25 text-white placeholder:text-[#5C626E] text-[14.5px] focus:outline-none focus:border-[#5C7CFA]"
          />
          <input
            type="password"
            value={confirmInput}
            onChange={(e) => setConfirmInput(e.target.value)}
            placeholder="Confirm password"
            className="w-full h-12 px-4 rounded-xl bg-[#06080C] border border-[#5C7CFA]/25 text-white placeholder:text-[#5C626E] text-[14.5px] focus:outline-none focus:border-[#5C7CFA]"
          />
          <button type="submit" className="w-full h-12 rounded-xl bg-[#5C7CFA] hover:bg-[#4C6EF5] text-white font-bold cursor-pointer">
            Save Password
          </button>
        </form>
      )}

      {/* Main Security Options List (PIN & Password Only) */}
      {!flow && (
        <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl divide-y divide-[#5C7CFA]/15 overflow-hidden">
          {/* PIN */}
          <div className="p-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setSecretInput('');
                setConfirmInput('');
                setErrorMsg('');
                setStatusMsg('');
                setFlow({ type: 'pin' });
              }}
              className="flex items-center gap-3.5 text-left flex-1 min-w-0 cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-[#5C7CFA]/15 border border-[#5C7CFA]/25 text-[#8DA2FF] flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-white">PIN Lock</p>
                <p className="text-[12px] text-[#8E94A0]">
                  {config.pinHash ? 'Active · Tap to change' : 'Not set · 4-digit PIN'}
                </p>
              </div>
            </button>
            {config.pinHash ? (
              <button
                type="button"
                aria-label="Remove PIN"
                onClick={() => {
                  updateConfig({ ...config, pinHash: undefined, pinSalt: undefined });
                  setStatusMsg('PIN lock removed.');
                }}
                className="p-2.5 rounded-xl bg-[#F04438]/15 text-[#F97066] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ) : (
              <ChevronRight className="w-5 h-5 text-[#6E7480] shrink-0" />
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
                setStatusMsg('');
                setFlow({ type: 'password' });
              }}
              className="flex items-center gap-3.5 text-left flex-1 min-w-0 cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-[#5C7CFA]/15 border border-[#5C7CFA]/25 text-[#8DA2FF] flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-white">Password Lock</p>
                <p className="text-[12px] text-[#8E94A0]">
                  {config.passwordHash ? 'Active · Tap to change' : 'Not set · Custom password'}
                </p>
              </div>
            </button>
            {config.passwordHash ? (
              <button
                type="button"
                aria-label="Remove Password"
                onClick={() => {
                  updateConfig({ ...config, passwordHash: undefined, passwordSalt: undefined });
                  setStatusMsg('Password lock removed.');
                }}
                className="p-2.5 rounded-xl bg-[#F04438]/15 text-[#F97066] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ) : (
              <ChevronRight className="w-5 h-5 text-[#6E7480] shrink-0" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
