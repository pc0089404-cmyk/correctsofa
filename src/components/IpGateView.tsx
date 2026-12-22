import React, { useState } from 'react';
import { Lock, ArrowRight, AlertCircle, Send, ShieldCheck, Loader2 } from 'lucide-react';
import { CorrectSofaLogo } from './CorrectSofaLogo';
import { primeAudioContext } from '../lib/notifications';

interface IpGateViewProps {
  onVerified: (token: string) => void;
}

const TELEGRAM_HANDLE = '@life682728';
const TELEGRAM_MESSAGE = encodeURIComponent(
  'Hello Admin, I need my iPhone code for CorrectSofa (2,500).'
);
const TELEGRAM_URL = `https://t.me/life682728?text=${TELEGRAM_MESSAGE}`;

export function IpGateView({ onVerified }: IpGateViewProps) {
  const [ipCode, setIpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isWrongCodeError, setIsWrongCodeError] = useState(false);
  const [shake, setShake] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = ipCode
      .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/[٠-٩]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x0660 + 48))
      .replace(/[۰-۹]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x06f0 + 48))
      .replace(/[^\d]/g, '')
      .trim();
    if (!cleaned) {
      setIsWrongCodeError(false);
      setErrorMsg('Please enter your IP number to continue.');
      return;
    }

    // Prime Web Audio on user interaction so live match sounds can play immediately later
    primeAudioContext();
    setSubmitting(true);
    setErrorMsg(null);
    setIsWrongCodeError(false);

    try {
      const res = await fetch('/api/access/verify', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ipCode: cleaned }),
      });
      const rawText = await res.text();
      let data: { ok?: boolean; accessToken?: string; error?: string; wrongCode?: boolean } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }

      if (!res.ok || !data?.ok || !data?.accessToken) {
        const wrongCode = res.status === 401 || Boolean(data?.wrongCode);
        setIsWrongCodeError(wrongCode);
        setErrorMsg(
          data?.error ||
            (wrongCode
              ? 'Wrong IP number. Contact the admin to get your iPhone code for 2,500.'
              : 'Could not reach verification server. Check your internet or reopen the app link and try again.')
        );
        setShake(true);
        setTimeout(() => setShake(false), 450);
        return;
      }

      onVerified(data.accessToken);
    } catch {
      setIsWrongCodeError(false);
      setErrorMsg('Connection error. Please check your internet and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#000000] text-white flex flex-col items-center justify-center px-4 py-8 relative overflow-hidden">
      {/* Subtle radial glow behind card */}
      <div
        className="pointer-events-none absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[420px] h-[420px] rounded-full opacity-20 blur-3xl"
        style={{ background: 'radial-gradient(circle, #5C7CFA 0%, transparent 70%)' }}
      />

      <div className="w-full max-w-[410px] relative z-10">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center mb-7">
          <CorrectSofaLogo size={72} showWordmark={false} className="mb-4 drop-shadow-[0_10px_30px_rgba(92,124,250,0.35)]" />
          <h1 className="text-[30px] font-extrabold tracking-tight leading-none text-white">
            Correct<span className="text-[#758EFF]">Sofa</span>
          </h1>
          <p className="text-[14px] text-[#8E94A0] mt-2 font-medium">
            Live Football Scores &amp; Consensus Predictions
          </p>
        </div>

        {/* Access Gate Card */}
        <div
          className={`bg-[#15171A] border border-white/[0.08] rounded-3xl p-6 shadow-2xl transition-transform ${
            shake ? 'animate-[shake_0.35s_ease-in-out]' : ''
          }`}
        >
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-full bg-[#5C7CFA]/15 border border-[#5C7CFA]/30 flex items-center justify-center text-[#758EFF]">
              <Lock className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-[17px] font-bold text-white leading-tight">
                Enter IP Number to Access
              </h2>
              <p className="text-[12.5px] text-[#8E94A0]">
                Verify once and stay logged in automatically
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="ip-access-input"
                className="block text-[12px] font-semibold uppercase tracking-wider text-[#8E94A0] mb-1.5"
              >
                IP Number
              </label>
              <input
                id="ip-access-input"
                name="access-ip-code"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Enter your IP number"
                value={ipCode}
                onChange={(e) => {
                  setIpCode(e.target.value);
                  if (errorMsg) {
                    setErrorMsg(null);
                    setIsWrongCodeError(false);
                  }
                }}
                className="w-full h-13 px-4 rounded-2xl bg-[#0B0C0E] border border-[#2C2F36] text-white placeholder-[#5C626E] text-[16px] font-semibold font-mono-num tracking-wider focus:outline-none focus:border-[#758EFF] transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-full bg-white text-black font-bold text-[14.5px] flex items-center justify-center gap-2 hover:bg-[#EAECEF] active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying...</span>
                </>
              ) : (
                <>
                  <span>Access CorrectSofa</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Wrong IP or Connection Alert + Telegram Admin Contact */}
          {errorMsg && (
            <div className="mt-4 rounded-2xl bg-[#F04438]/12 border border-[#F04438]/35 p-3.5 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-[#F97066] shrink-0 mt-0.5" />
                <div className="text-[12.5px] leading-snug text-[#FEE4E2] font-medium">
                  <p className="font-bold text-[#F97066] mb-0.5">
                    {isWrongCodeError ? 'Wrong IP Number' : 'Verification Error'}
                  </p>
                  {isWrongCodeError ? (
                    <p>
                      Contact the admin to get your iPhone code for{' '}
                      <span className="font-bold text-white">2,500</span>.
                    </p>
                  ) : (
                    <p>{errorMsg}</p>
                  )}
                </div>
              </div>

              {isWrongCodeError && (
                <a
                  href={TELEGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-10 rounded-full bg-[#229ED9] hover:bg-[#1E8FC4] text-white font-bold text-[13px] flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Message Admin ({TELEGRAM_HANDLE})</span>
                </a>
              )}
            </div>
          )}

          {/* Persistent Admin Telegram Helper */}
          {!errorMsg && (
            <div className="mt-4 pt-3.5 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[12px]">
              <span className="text-[#8E94A0]">Need an iPhone code (2,500)?</span>
              <a
                href={TELEGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold text-[#758EFF] hover:text-[#98ACFF] transition-colors shrink-0"
              >
                <Send className="w-3 h-3" />
                <span>{TELEGRAM_HANDLE}</span>
              </a>
            </div>
          )}
        </div>

        {/* Footer note */}
        <div className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-[#5C626E]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#5C7CFA]" />
          <span>Protected CorrectSofa Access</span>
        </div>
      </div>
    </div>
  );
}
