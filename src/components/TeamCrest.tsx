import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  getAlternateCdnUrl,
  getCachedClientLogo,
  isLogoUrlFailed,
  markLogoProxySuccess,
  markLogoProxyUnavailable,
  markLogoUrlFailed,
  resolveClientTeamLogo,
  shouldUseLogoProxy,
  subscribeLogoProxyUnavailable,
  toLogoProxyUrl,
  upgradeToHttpsUrl,
} from '../lib/logoResolver';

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

const SIZE_PX: Record<NonNullable<TeamCrestProps['size']>, number> = {
  xs: 16,
  sm: 20,
  md: 28,
  lg: 48,
  xl: 64,
};

type Stage =
  | 'proxy'
  | 'direct'
  | 'alt_cdn'
  | 'proxy_backup'
  | 'resolved_proxy'
  | 'resolved_direct'
  | 'resolved_alt'
  | 'resolved_proxy_backup'
  | 'failed';

function getInitialStage(url: string, resolved: boolean): Stage {
  if (!url || isLogoUrlFailed(url)) return 'failed';
  if (shouldUseLogoProxy(url)) {
    return resolved ? 'resolved_proxy' : 'proxy';
  }
  return resolved ? 'resolved_direct' : 'direct';
}

export function TeamCrest({ src, name, abbreviation, color = '#2563EB', size = 'md' }: TeamCrestProps) {
  const safeSrc = upgradeToHttpsUrl(src);
  const gradId = `crest-${useId().replace(/:/g, '')}`;

  const [resolvedUrl, setResolvedUrl] = useState<string>('');
  const [stage, setStage] = useState<Stage>(() => getInitialStage(safeSrc, false));
  const loadedRef = useRef(false);
  const backupTriedRef = useRef(false);

  useEffect(() => {
    let active = true;
    loadedRef.current = false;
    backupTriedRef.current = false;

    if (safeSrc && !isLogoUrlFailed(safeSrc)) {
      setResolvedUrl('');
      setStage(getInitialStage(safeSrc, false));
      return () => {
        active = false;
      };
    }

    const cached = getCachedClientLogo(name, safeSrc);
    if (cached.hit && cached.url) {
      setResolvedUrl(cached.url);
      setStage(getInitialStage(cached.url, true));
      return () => {
        active = false;
      };
    }

    setStage('failed');
    if (name && name.trim().toLowerCase() !== 'tbd') {
      backupTriedRef.current = true;
      resolveClientTeamLogo(name, safeSrc).then((found) => {
        if (!active || !found) return;
        setResolvedUrl(found);
        setStage(getInitialStage(found, true));
      });
    }

    return () => {
      active = false;
    };
  }, [safeSrc, name]);

  const tryBackupLookup = useCallback(() => {
    if (backupTriedRef.current || !name || name.trim().toLowerCase() === 'tbd') {
      setStage('failed');
      return;
    }
    backupTriedRef.current = true;
    setStage('failed');
    resolveClientTeamLogo(name, safeSrc).then((found) => {
      if (found && found !== safeSrc && !isLogoUrlFailed(found)) {
        setResolvedUrl(found);
        setStage(getInitialStage(found, true));
      }
    });
  }, [name, safeSrc]);

  const advanceStage = useCallback(() => {
    if (stage === 'proxy' && safeSrc) {
      markLogoProxyUnavailable(safeSrc);
      setStage('direct');
      return;
    }

    if (stage === 'direct' && safeSrc) {
      const alt = getAlternateCdnUrl(safeSrc);
      if (alt && alt !== safeSrc && !isLogoUrlFailed(alt)) {
        setStage('alt_cdn');
        return;
      }
      if (shouldUseLogoProxy()) {
        setStage('proxy_backup');
        return;
      }
      markLogoUrlFailed(safeSrc);
      const cached = getCachedClientLogo(name, safeSrc);
      if (cached.hit && cached.url && cached.url !== safeSrc) {
        setResolvedUrl(cached.url);
        setStage(getInitialStage(cached.url, true));
        return;
      }
      tryBackupLookup();
      return;
    }

    if (stage === 'alt_cdn' && safeSrc) {
      if (shouldUseLogoProxy()) {
        setStage('proxy_backup');
        return;
      }
      markLogoUrlFailed(safeSrc);
      const cached = getCachedClientLogo(name, safeSrc);
      if (cached.hit && cached.url && cached.url !== safeSrc) {
        setResolvedUrl(cached.url);
        setStage(getInitialStage(cached.url, true));
        return;
      }
      tryBackupLookup();
      return;
    }

    if (stage === 'proxy_backup') {
      markLogoProxyUnavailable(safeSrc);
      markLogoUrlFailed(safeSrc);
      const cached = getCachedClientLogo(name, safeSrc);
      if (cached.hit && cached.url && cached.url !== safeSrc) {
        setResolvedUrl(cached.url);
        setStage(getInitialStage(cached.url, true));
        return;
      }
      tryBackupLookup();
      return;
    }

    if (stage === 'resolved_proxy' && resolvedUrl) {
      markLogoProxyUnavailable(resolvedUrl);
      setStage('resolved_direct');
      return;
    }

    if (stage === 'resolved_direct' && resolvedUrl) {
      const alt = getAlternateCdnUrl(resolvedUrl);
      if (alt && alt !== resolvedUrl && !isLogoUrlFailed(alt)) {
        setStage('resolved_alt');
        return;
      }
      if (shouldUseLogoProxy()) {
        setStage('resolved_proxy_backup');
        return;
      }
      markLogoUrlFailed(resolvedUrl);
      setStage('failed');
      return;
    }

    if (stage === 'resolved_alt' && resolvedUrl) {
      if (shouldUseLogoProxy()) {
        setStage('resolved_proxy_backup');
        return;
      }
      markLogoUrlFailed(resolvedUrl);
      setStage('failed');
      return;
    }

    if (stage === 'resolved_proxy_backup' && resolvedUrl) {
      markLogoProxyUnavailable(resolvedUrl);
      markLogoUrlFailed(resolvedUrl);
    }
    setStage('failed');
  }, [stage, safeSrc, name, resolvedUrl, tryBackupLookup]);

  // Fast 1.8s stall auto-advance so team logos never hang loading
  useEffect(() => {
    if (stage === 'failed' || loadedRef.current) return;
    const unsubscribe =
      stage === 'proxy' || stage === 'resolved_proxy' || stage === 'proxy_backup' || stage === 'resolved_proxy_backup'
        ? subscribeLogoProxyUnavailable(() => {
            if (!loadedRef.current) {
              setStage((prev) => {
                if (prev === 'proxy' && safeSrc) return 'direct';
                if (prev === 'resolved_proxy' && resolvedUrl) return 'resolved_direct';
                return prev;
              });
            }
          })
        : () => {};
    const timeoutMs = 1800;
    const timer = window.setTimeout(() => {
      if (!loadedRef.current) {
        advanceStage();
      }
    }, timeoutMs);
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [stage, safeSrc, resolvedUrl, advanceStage]);

  let displaySrc = '';
  if ((stage === 'proxy' || stage === 'proxy_backup') && safeSrc) displaySrc = toLogoProxyUrl(safeSrc);
  else if (stage === 'direct' && safeSrc) displaySrc = safeSrc;
  else if (stage === 'alt_cdn' && safeSrc) displaySrc = getAlternateCdnUrl(safeSrc);
  else if ((stage === 'resolved_proxy' || stage === 'resolved_proxy_backup') && resolvedUrl) {
    displaySrc = toLogoProxyUrl(resolvedUrl);
  } else if (stage === 'resolved_direct' && resolvedUrl) displaySrc = resolvedUrl;
  else if (stage === 'resolved_alt' && resolvedUrl) displaySrc = getAlternateCdnUrl(resolvedUrl);

  if (!displaySrc || stage === 'failed') {
    const cleanName = (name || abbreviation || 'FC').trim();
    const initials = (abbreviation || cleanName.slice(0, 3)).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'FC';
    const hash = cleanName.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const primaryGradients = [
      ['#1E3A8A', '#3B82F6'],
      ['#065F46', '#10B981'],
      ['#831843', '#EC4899'],
      ['#78350F', '#F59E0B'],
      ['#4C1D95', '#8B5CF6'],
      ['#1E293B', '#475569'],
      ['#991B1B', '#EF4444'],
      ['#134E4A', '#14B8A6'],
    ];
    const [gradFrom, gradTo] = primaryGradients[hash % primaryGradients.length];
    const px = SIZE_PX[size];

    return (
      <div
        className={`${SIZE_CLASSES[size]} shrink-0 select-none inline-flex items-center justify-center`}
        title={cleanName}
        style={{ width: px, height: px }}
      >
        <svg viewBox="0 0 64 64" className="w-full h-full drop-shadow-sm" fill="none">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color && color.startsWith('#') ? color : gradFrom} />
              <stop offset="100%" stopColor={gradTo} />
            </linearGradient>
          </defs>
          <path
            d="M 12 6 C 24 6, 32 4, 32 4 C 32 4, 40 6, 52 6 C 54 22, 52 44, 32 60 C 12 44, 10 22, 12 6 Z"
            fill={`url(#${gradId})`}
            stroke="#94A3B8"
            strokeWidth="1.5"
          />
          <path
            d="M 15 9 C 25 9, 32 7.5, 32 7.5 C 32 7.5, 39 9, 49 9 C 50.5 22, 48.5 40, 32 54 C 15.5 40, 13.5 22, 15 9 Z"
            fill="none"
            stroke="rgba(255,255,255,0.25)"
            strokeWidth="1"
          />
          <text
            x="32"
            y={initials.length > 2 ? '37' : '39'}
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize={initials.length > 2 ? '17' : '21'}
            fontWeight="800"
            fontFamily="system-ui, -apple-system, sans-serif"
            letterSpacing="-0.5px"
          >
            {initials}
          </text>
        </svg>
      </div>
    );
  }

  const px = SIZE_PX[size];

  return (
    <img
      src={displaySrc}
      alt={name}
      width={px}
      height={px}
      referrerPolicy="no-referrer"
      onLoad={() => {
        loadedRef.current = true;
        if (stage === 'proxy' || stage === 'resolved_proxy') {
          markLogoProxySuccess();
        }
      }}
      onError={advanceStage}
      className={`${SIZE_CLASSES[size]} block object-contain shrink-0 select-none`}
      loading="eager"
      decoding="async"
    />
  );
}
