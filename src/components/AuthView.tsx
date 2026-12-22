import { useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { AppUser } from '../types';
import { CorrectSofaLogo } from './CorrectSofaLogo';

interface AuthViewProps {
  needsGoogleProfileLink?: boolean;
  googleEmail?: string;
  onSportySignup: (username: string, sportyBetNumber: string, password: string) => Promise<void>;
  onSportyLogin: (identifier: string, password: string) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  onCompleteGoogleProfile: (username: string, sportyBetNumber: string) => Promise<void>;
  onCancel: () => void;
  currentUser: AppUser | null;
  isFirstScreen?: boolean;
}

export function AuthView({
  needsGoogleProfileLink,
  googleEmail,
  onSportySignup,
  onSportyLogin,
  onGoogleSignIn,
  onCompleteGoogleProfile,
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

    if (needsGoogleProfileLink) {
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(username.trim())) {
        setError('Username: 3–24 letters, numbers, or underscores.');
        return;
      }
      if (!/^\+?\d{7,15}$/.test(sportyBetNumber.replace(/[\s\-()]/g, ''))) {
        setError('Enter a valid SportyBet number (7–15 digits).');
        return;
      }
      setLoading(true);
      try {
        await onCompleteGoogleProfile(username.trim(), sportyBetNumber.trim());
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save profile.');
      } finally {
        setLoading(false);
      }
      return;
    }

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

  const handleGoogle = async () => {
    setError('');
    setLoading(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-70px)] flex flex-col items-center justify-center px-4 py-6 pb-28">
      <div className="w-full max-w-[420px] mb-4">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-[#15171A] border border-white/[0.08] text-[14px] font-bold text-white hover:border-[#758EFF] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4.5 h-4.5" />
          <span>Back</span>
        </button>
      </div>
      <div className="w-full max-w-[420px] bg-[#15171A] border border-white/[0.08] rounded-3xl overflow-hidden shadow-2xl">
        {/* Clean Brand Header */}
        <div className="bg-[#0F1115] border-b border-white/[0.06] px-6 py-5 text-white">
          <div className="flex items-center justify-between gap-2">
            <CorrectSofaLogo size={34} showWordmark />
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#8DA2FF]">
              <ShieldCheck className="w-4 h-4" />
              Live 1H/2H
            </span>
          </div>
          <p className="text-[13px] text-[#8E94A0] mt-2 leading-relaxed">
            {needsGoogleProfileLink
              ? `Link your SportyBet number to ${googleEmail || 'your account'}.`
              : 'Save prediction slips & sync favorite matches across devices.'}
          </p>
        </div>

        {/* Form Body */}
        <div className="p-5 sm:p-6">
          {!needsGoogleProfileLink && (
            <div className="grid grid-cols-2 p-1 bg-[#0B0C0E] border border-white/[0.06] rounded-full mb-4">
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                }}
                className={`h-11 text-[13.5px] font-bold rounded-full transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-white text-black shadow-sm'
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
                    ? 'bg-white text-black shadow-sm'
                    : 'text-[#8E94A0] hover:text-white'
                }`}
              >
                Log In
              </button>
            </div>
          )}

          {error && (
            <div className="mb-4 px-4 py-3 rounded-2xl bg-[#F04438]/14 border border-[#F04438]/35 text-[13px] font-medium text-[#FEE4E2]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {(needsGoogleProfileLink || mode === 'signup') && (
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
                    className="w-full h-12 px-4 text-[14.5px] font-mono-num rounded-2xl bg-[#0B0C0E] border border-[#2C2F36] text-white placeholder:text-[#5C626E] focus:outline-none focus:border-[#758EFF]"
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
                    className="w-full h-12 px-4 text-[14.5px] rounded-2xl bg-[#0B0C0E] border border-[#2C2F36] text-white placeholder:text-[#5C626E] focus:outline-none focus:border-[#758EFF]"
                  />
                </div>
              </>
            )}

            {!needsGoogleProfileLink && mode === 'login' && (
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
                  className="w-full h-12 px-4 text-[14.5px] rounded-2xl bg-[#0B0C0E] border border-[#2C2F36] text-white placeholder:text-[#5C626E] focus:outline-none focus:border-[#758EFF]"
                />
              </div>
            )}

            {!needsGoogleProfileLink && (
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
                    className="w-full h-12 px-4 pr-11 text-[14.5px] rounded-2xl bg-[#0B0C0E] border border-[#2C2F36] text-white placeholder:text-[#5C626E] focus:outline-none focus:border-[#758EFF]"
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
            )}

            {!needsGoogleProfileLink && mode === 'signup' && (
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
                  className="w-full h-12 px-4 text-[14.5px] rounded-2xl bg-[#0B0C0E] border border-[#2C2F36] text-white placeholder:text-[#5C626E] focus:outline-none focus:border-[#758EFF]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 mt-1 px-4 text-[14.5px] font-extrabold text-white bg-[#5C7CFA] hover:bg-[#4C6EF5] disabled:opacity-60 rounded-full transition-colors cursor-pointer"
            >
              {loading
                ? 'Please wait…'
                : needsGoogleProfileLink
                  ? 'Save & Continue'
                  : mode === 'signup'
                    ? 'Create Account'
                    : 'Log In'}
            </button>
          </form>

          {!needsGoogleProfileLink && (
            <>
              <div className="flex items-center gap-3 my-4">
                <div className="flex-1 h-px bg-white/[0.08]" />
                <span className="text-[12px] font-medium text-[#8E94A0]">or</span>
                <div className="flex-1 h-px bg-white/[0.08]" />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogle}
                className="w-full h-12 px-4 text-[14px] font-bold text-black bg-white hover:bg-[#EAECEF] rounded-full transition-colors inline-flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                Continue with Google
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onCancel}
            className="w-full mt-4 py-2 text-[13.5px] font-semibold text-[#8E94A0] hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {isFirstScreen ? 'Skip & Browse Live Scores' : 'Back to Live Scores'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
