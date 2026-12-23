import { useEffect } from 'react';
import { ArrowRight } from 'lucide-react';

interface WelcomeSuccessOverlayProps {
  username: string;
  onContinue: () => void;
}

export function WelcomeSuccessOverlay({ username, onContinue }: WelcomeSuccessOverlayProps) {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      onContinue();
    }, 1900);
    return () => window.clearTimeout(timer);
  }, [onContinue]);

  return (
    <div className="fixed inset-0 z-50 bg-[#000000] text-white flex flex-col items-center justify-center px-6 text-center">
      <div className="relative flex items-center justify-center mb-7">
        <span className="absolute w-28 h-28 rounded-full border-2 border-[#5C7CFA]/45 animate-pulse-ring" />
        <div className="w-24 h-24 rounded-full bg-[#5C7CFA]/20 border-2 border-[#5C7CFA] flex items-center justify-center shadow-[0_0_40px_rgba(92,124,250,0.4)] animate-check-pop">
          <svg
            viewBox="0 0 40 40"
            className="w-12 h-12 text-[#8DA2FF]"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M9 20.5L16.5 28L31 12.5"
              stroke="currentColor"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-check-stroke"
            />
          </svg>
        </div>
      </div>

      <h1 className="text-[26px] sm:text-[30px] font-display font-extrabold tracking-tight text-white">
        Welcome to Correct<span className="text-[#8DA2FF]">Sofa</span>
      </h1>
      <p className="text-[14.5px] text-[#B8BDC7] mt-2 font-medium">
        Account created for <span className="text-white font-bold">@{username}</span>
      </p>
      <p className="text-[12.5px] text-[#6B7280] mt-1">
        Opening live matches &amp; predictions…
      </p>

      <button
        type="button"
        onClick={onContinue}
        className="mt-7 h-11 px-6 rounded-full bg-[#5C7CFA] hover:bg-[#4C6EF5] text-white text-[13.5px] font-bold inline-flex items-center gap-2 shadow-[0_8px_24px_rgba(92,124,250,0.3)] transition-colors cursor-pointer active:scale-[0.98]"
      >
        <span>Enter Home</span>
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  );
}
