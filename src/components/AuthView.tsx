import { useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { AppUser } from '../types';
import { CorrectSofaLogo } from './CorrectSofaLogo';

interface AuthViewProps {
  onSportySignup: (username: string, sportyBetNumber: string, password: string) => Promise<void>;
  onSportyLogin: (identifier: string, password: string) => Promise<void>;
  onCancel: () => void;
  currentUser: AppUser | null;
  isFirstScreen?: boolean;
}

export function AuthView({
  onSportySignup,
  onSportyLogin,
  onCancel,
  isFirstScreen = false,
}: AuthViewProps) {
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [username, setUsername] = useState('');
  const [sportyBetNumber, setSportyBetNumber] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode === 'signup') {
      const cleanedPhone = sportyBetNumber.replace(/[\s\-()]/g, '');
      if (!/^\+?\d{7,15}$/.test(cleanedPhone)) {
        setError('Enter a valid SportyBet number (7–15 digits).');
        return;
      }
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(username.trim())) {
        setError('Username: 3–24 letters, numbers, or underscores.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setLoading(true);
      try {
        await onSportySignup(username.trim(), cleanedPhone, password);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Sign up failed.');
      } finally {
        setLoading(false);
      }
    } else {
      if (!identifier.trim() || !password) {
        setError('Enter your username or SportyBet number and password.');
        return;
      }
      setLoading(true);
      try {
        await onSportyLogin(identifier.trim(), password);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Log in failed.');
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <div className="min-h-screen bg-[#000000] text-white flex flex-col items-center justify-center px-4 py-6 pb-20">
      {!isFirstScreen && (
        <div className="w-full max-w-[420px] mb-4">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-[#0B0E14] border border-[#5C7CFA]/25 text-[14px] font-bold text-white hover:border-[#5C7CFA] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4.5 h-4.5 text-[#8DA2FF]" />
            <span>Back</span>
          </button>
        </div>
      )}
      <div className="w-full max-w-[420px] bg-[#0B0E14] border border-[#5C7CFA]/25 rounded-3xl overflow-hidden shadow-2xl">
        {/* Clean Brand Header */}
        <div className="bg-[#07090E] border-b border-[#5C7CFA]/15 px-6 py-5 text-white">
          <div className="flex items-center justify-between gap-2">
            <CorrectSofaLogo size={34} showWordmark />
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#8DA2FF]">
              <ShieldCheck className="w-4 h-4" />
              Live 1H/2H
            </span>
          </div>
          <p className="text-[13px] text-[#8E94A0] mt-2 leading-relaxed">
            {isFirstScreen
              ? 'Create your CorrectSofa account to save slips, pin matches, and enter Home.'
              : 'Save prediction slips & keep favorite matches synced.'}
          </p>
        </div>

        {/* Form Body */}
        <div className="p-5 sm:p-6">
          <div className="grid grid-cols-2 p-1 bg-[#06080C] border border-[#5C7CFA]/20 rounded-full mb-4">
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError('');
              }}
              className={`h-11 text-[13.5px] font-bold rounded-full transition-colors cursor-pointer ${
                mode === 'signup'
                  ? 'bg-[#5C7CFA] text-white shadow-sm'
                  : 'text-[#8E94A0] hover:text-white'
              }`}
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`h-11 text-[13.5px] font-bold rounded-full transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-[#5C7CFA] text-white shadow-sm'
                  : 'text-[#8E94A0] hover:text-white'
              }`}
            >
              Log In
            </button>
          </div>

          {error && (
            <div className="mb-4 px-4 py-3 rounded-2xl bg-[#F04438]/14 border border-[#F04438]/35 text-[13px] font-medium text-[#FEE4E2]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'signup' && (
              <>
                <div>
                  <label htmlFor="sportybet-number" className="block text-[12px] font-semibold text-[#B8BDC7] mb-1.5">
                    SportyBet Number
                  </label>
                  <input
                    id="sportybet-number"
                    type="tel"
                    required
                    value={sportyBetNumber}
                    onChange={(e) => setSportyBetNumber(e.target.value)}
                    placeholder="e.g. 08012345678"
                    className="w-full h-12 px-4 text-[14.5px] font-mono-num rounded-2xl bg-[#06080C] border border-[#5C7CFA]/25 text-white placeholder:text-[#5C626E] focus:outline-none focus:border-[#5C7CFA]"
                  />
                </div>
                <div>
                  <label htmlFor="username" className="block text-[12px] font-semibold text-[#B8BDC7] mb-1.5">
                    Username
                  </label>
                  <input
                    id="username"
                    type="text"
                    required
                    minLength={3}
                    maxLength={24}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. goal_hunter"
                    className="w-full h-12 px-4 text-[14.5px] rounded-2xl bg-[#06080C] border border-[#5C7CFA]/25 text-white placeholder:text-[#5C626E] focus:outline-none focus:border-[#5C7CFA]"
                  />
                </div>
              </>
            )}

            {mode === 'login' && (
              <div>
                <label htmlFor="identifier" className="block text-[12px] font-semibold text-[#B8BDC7] mb-1.5">
                  Username or SportyBet Number
                </label>
                <input
                  id="identifier"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter username or SportyBet number"
                  className="w-full h-12 px-4 text-[14.5px] rounded-2xl bg-[#06080C] border border-[#5C7CFA]/25 text-white placeholder:text-[#5C626E] focus:outline-none focus:border-[#5C7CFA]"
                />
              </div>
            )}

            <div>
              <label htmlFor="password" className="block text-[12px] font-semibold text-[#B8BDC7] mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'Min 6 characters' : 'Your password'}
                  className="w-full h-12 px-4 pr-11 text-[14.5px] rounded-2xl bg-[#06080C] border border-[#5C7CFA]/25 text-white placeholder:text-[#5C626E] focus:outline-none focus:border-[#5C7CFA]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center text-[#8E94A0] hover:text-white cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4.5 h-4.5" /> : <Eye className="w-4.5 h-4.5" />}
                </button>
              </div>
            </div>

            {mode === 'signup' && (
              <div>
                <label htmlFor="confirm-password" className="block text-[12px] font-semibold text-[#B8BDC7] mb-1.5">
                  Confirm Password
                </label>
                <input
                  id="confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full h-12 px-4 text-[14.5px] rounded-2xl bg-[#06080C] border border-[#5C7CFA]/25 text-white placeholder:text-[#5C626E] focus:outline-none focus:border-[#5C7CFA]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 mt-1 px-4 text-[14.5px] font-extrabold text-white bg-[#5C7CFA] hover:bg-[#4C6EF5] disabled:opacity-60 rounded-full shadow-[0_8px_24px_rgba(92,124,250,0.3)] transition-colors cursor-pointer"
            >
              {loading
                ? 'Please wait…'
                : mode === 'signup'
                  ? 'Create Account'
                  : 'Log In'}
            </button>
          </form>

          <button
            type="button"
            onClick={onCancel}
            className="w-full mt-4 py-2 text-[13.5px] font-semibold text-[#8DA2FF] hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {isFirstScreen ? 'Skip & Browse Live Scores' : 'Back to Live Scores'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
