import { useState } from 'react';

interface TeamCrestProps {
  src: string;
  name: string;
  abbreviation: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

const SIZE_CLASSES: Record<NonNullable<TeamCrestProps['size']>, string> = {
  xs: 'w-4 h-4 text-[9px]',
  sm: 'w-5 h-5 text-[10px]',
  md: 'w-7 h-7 text-[11px]',
  lg: 'w-12 h-12 text-sm',
  xl: 'w-14 h-14 sm:w-16 sm:h-16 text-base',
};

export function TeamCrest({ src, name, abbreviation, color = '#2563EB', size = 'md' }: TeamCrestProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    const label = (abbreviation || name || 'FC').slice(0, size === 'lg' || size === 'xl' ? 3 : 2).toUpperCase();
    return (
      <span
        className={`${SIZE_CLASSES[size]} inline-flex items-center justify-center rounded-full font-display font-bold text-white shrink-0 select-none`}
        style={{ backgroundColor: color || '#2563EB' }}
        aria-hidden="true"
      >
        {label}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${SIZE_CLASSES[size]} object-contain shrink-0 select-none`}
      loading="lazy"
    />
  );
}
