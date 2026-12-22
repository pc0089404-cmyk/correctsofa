interface CorrectSofaLogoProps {
  size?: number;
  showWordmark?: boolean;
  responsiveWordmark?: boolean;
  className?: string;
}

/**
 * Single crisp CorrectSofa emblem: sculpted dark-cobalt rounded shield
 * with a clean geometric soccer check-curve and subtle live pulse ring.
 */
export function CorrectSofaLogo({
  size = 34,
  showWordmark = true,
  responsiveWordmark = false,
  className = '',
}: CorrectSofaLogoProps) {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="CorrectSofa"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="cs-bg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop stopColor="#6D8BFF" />
            <stop offset="0.52" stopColor="#3B5BFF" />
            <stop offset="1" stopColor="#1D33B8" />
          </linearGradient>
          <radialGradient id="cs-glow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(20 14) rotate(50) scale(48)">
            <stop stopColor="#FFFFFF" stopOpacity="0.34" />
            <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Rounded squircle badge */}
        <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#cs-bg)" />
        <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#cs-glow)" />
        <rect x="3" y="3" width="58" height="58" rx="17" stroke="white" strokeOpacity="0.22" strokeWidth="1.5" />

        {/* Subtle minimalist football pitch arc */}
        <circle cx="32" cy="32" r="18.5" stroke="white" strokeOpacity="0.22" strokeWidth="2.2" />

        {/* Bold iconic 'C' check arc representing Correct Score */}
        <path
          d="M42.8 22.8L28.6 38.6L21.2 31.2"
          stroke="#FFFFFF"
          strokeWidth="5.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Crisp corner indicator dot (match live signal) */}
        <circle cx="48" cy="16" r="4.8" fill="#32D583" stroke="#1E31A8" strokeWidth="2" />
      </svg>

      {showWordmark && (
        <span
          className={`font-display font-extrabold tracking-tight text-white leading-none text-[18px] ${
            responsiveWordmark ? 'hidden sm:inline' : 'inline'
          }`}
        >
          Correct<span className="text-[#8DA2FF]">Sofa</span>
        </span>
      )}
    </div>
  );
}
