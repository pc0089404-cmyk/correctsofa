import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getAlternateCdnUrl,
  getCachedClientLogo,
  markLogoProxyUnavailable,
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
  | 'resolved_proxy'
  | 'resolved_direct'
  | 'resolved_alt'
  | 'failed';

function getInitialStage(url: string, resolved: boolean): Stage {
  if (!url) return 'failed';
  if (shouldUseLogoProxy()) {
    return resolved ? 'resolved_proxy' : 'proxy';
  }
  return resolved ? 'resolved_direct' : 'direct';
}

export function TeamCrest({ src, name, abbreviation, color = '#2563EB', size = 'md' }: TeamCrestProps) {
  const safeSrc = upgradeToHttpsUrl(src);

  // On standard web browsers, proxy-first prevents adblock/hotlink failures.
  // On phone APKs / local WebViews (or once proxy fails), bypasses /api/logo-proxy immediately
  // and loads HTTPS direct -> CDN combiner -> direct TheSportsDB/ESPN badge lookup.
  const [resolvedUrl, setResolvedUrl] = useState<string>('');
  const [stage, setStage] = useState<Stage>(() => getInitialStage(safeSrc, false));
  const loadedRef = useRef(false);

  useEffect(() => {
    let active = true;
    loadedRef.current = false;

    if (safeSrc) {
      setResolvedUrl('');
      setStage(getInitialStage(safeSrc, false));
      return () => {
        active = false;
      };
    }

    const cached = getCachedClientLogo(name);
    if (cached.hit && cached.url) {
      setResolvedUrl(cached.url);
      setStage(getInitialStage(cached.url, true));
      return () => {
        active = false;
      };
    }

    setStage('failed');
    if (!cached.hit) {
      resolveClientTeamLogo(name).then((found) => {
        if (!active || !found) return;
        setResolvedUrl(found);
        setStage(getInitialStage(found, true));
      });
    }

    return () => {
      active = false;
    };
  }, [safeSrc, name]);

  const advanceStage = useCallback(() => {
    if (stage === 'proxy' && safeSrc) {
      markLogoProxyUnavailable();
      setStage('direct');
      return;
    }

    if (stage === 'direct' && safeSrc) {
      const alt = getAlternateCdnUrl(safeSrc);
      if (alt && alt !== safeSrc) {
        setStage('alt_cdn');
        return;
      }
      const cached = getCachedClientLogo(name);
      if (cached.hit && cached.url && cached.url !== safeSrc) {
        setResolvedUrl(cached.url);
        setStage(getInitialStage(cached.url, true));
        return;
      }
      if (!cached.hit) {
        setStage('failed');
        resolveClientTeamLogo(name).then((found) => {
          if (found && found !== safeSrc) {
            setResolvedUrl(found);
            setStage(getInitialStage(found, true));
          }
        });
        return;
      }
      setStage('failed');
      return;
    }

    if (stage === 'alt_cdn') {
      const cached = getCachedClientLogo(name);
      if (cached.hit && cached.url && cached.url !== safeSrc) {
        setResolvedUrl(cached.url);
        setStage(getInitialStage(cached.url, true));
        return;
      }
      if (!cached.hit) {
        setStage('failed');
        resolveClientTeamLogo(name).then((found) => {
          if (found && found !== safeSrc) {
            setResolvedUrl(found);
            setStage(getInitialStage(found, true));
          }
        });
        return;
      }
      setStage('failed');
      return;
    }

    if (stage === 'resolved_proxy' && resolvedUrl) {
      markLogoProxyUnavailable();
      setStage('resolved_direct');
      return;
    }

    if (stage === 'resolved_direct' && resolvedUrl) {
      const alt = getAlternateCdnUrl(resolvedUrl);
      if (alt && alt !== resolvedUrl) {
        setStage('resolved_alt');
        return;
      }
      setStage('failed');
      return;
    }

    setStage('failed');
  }, [stage, safeSrc, name, resolvedUrl]);

  // If a phone's WebView stalls on an image host without firing onError, advance automatically.
  // Also immediately escape 'proxy' stage for all mounted crests the instant any crest detects proxy failure.
  useEffect(() => {
    if (stage === 'failed' || loadedRef.current) return;
    const unsubscribe =
      stage === 'proxy' || stage === 'resolved_proxy'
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
    const timer = window.setTimeout(() => {
      if (!loadedRef.current) {
        advanceStage();
      }
    }, 3500);
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [stage, safeSrc, resolvedUrl, advanceStage]);

  let displaySrc = '';
  if (stage === 'proxy' && safeSrc) displaySrc = toLogoProxyUrl(safeSrc);
  else if (stage === 'direct' && safeSrc) displaySrc = safeSrc;
  else if (stage === 'alt_cdn' && safeSrc) displaySrc = getAlternateCdnUrl(safeSrc);
  else if (stage === 'resolved_proxy' && resolvedUrl) displaySrc = toLogoProxyUrl(resolvedUrl);
  else if (stage === 'resolved_direct' && resolvedUrl) displaySrc = resolvedUrl;
  else if (stage === 'resolved_alt' && resolvedUrl) displaySrc = getAlternateCdnUrl(resolvedUrl);

  if (!displaySrc || stage === 'failed') {
    const cleanAbbr = (abbreviation || name || 'FC').replace(/[^A-Za-z0-9]/g, '');
    const label = (cleanAbbr || 'FC').slice(0, size === 'lg' || size === 'xl' ? 3 : 2).toUpperCase();
    const baseColor = color && /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#3B82F6';
    return (
      <span
        className={`${SIZE_CLASSES[size]} inline-flex items-center justify-center rounded-full font-display font-extrabold text-white shrink-0 select-none border border-white/25 shadow-sm`}
        style={{
          background: `linear-gradient(135deg, ${baseColor}, #1E293B)`,
        }}
        aria-hidden="true"
      >
        {label}
      </span>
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
      }}
      onError={advanceStage}
      className={`${SIZE_CLASSES[size]} block object-contain shrink-0 select-none`}
      loading="eager"
      decoding="async"
    />
  );
}
