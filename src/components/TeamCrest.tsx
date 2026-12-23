import { useEffect, useState } from 'react';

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

const clientLogoLookupCache = new Map<string, string>();
const clientLogoInFlight = new Map<string, Promise<string>>();

async function lookupTeamLogo(name: string): Promise<string> {
  const key = (name || '').trim().toLowerCase();
  if (!key || key === 'tbd' || key.length < 2) return '';
  if (clientLogoLookupCache.has(key)) return clientLogoLookupCache.get(key) || '';
  const pending = clientLogoInFlight.get(key);
  if (pending) return pending;

  const job = fetch(`/api/team-logo?name=${encodeURIComponent(name)}`)
    .then((r) => (r.ok ? r.json() : { logo: '' }))
    .then((j: { logo?: string }) => {
      const url = typeof j?.logo === 'string' ? j.logo : '';
      clientLogoLookupCache.set(key, url);
      return url;
    })
    .catch(() => {
      clientLogoLookupCache.set(key, '');
      return '';
    })
    .finally(() => {
      clientLogoInFlight.delete(key);
    });

  clientLogoInFlight.set(key, job);
  return job;
}

function toProxyUrl(url: string): string {
  return `/api/logo-proxy?url=${encodeURIComponent(url)}`;
}

export function TeamCrest({ src, name, abbreviation, color = '#2563EB', size = 'md' }: TeamCrestProps) {
  // Stage progression:
  // 'direct' -> 'proxy' -> 'resolved_direct' -> 'resolved_proxy' -> 'failed'
  const [resolvedUrl, setResolvedUrl] = useState<string>('');
  const [stage, setStage] = useState<'direct' | 'proxy' | 'resolved_direct' | 'resolved_proxy' | 'failed'>(
    src ? 'direct' : 'resolved_direct'
  );

  useEffect(() => {
    let active = true;
    if (src) {
      setResolvedUrl('');
      setStage('direct');
      return () => {
        active = false;
      };
    }

    const cached = clientLogoLookupCache.get((name || '').trim().toLowerCase());
    if (cached !== undefined) {
      if (cached) {
        setResolvedUrl(cached);
        setStage('resolved_direct');
      } else {
        setStage('failed');
      }
      return () => {
        active = false;
      };
    }

    setStage('failed');
    lookupTeamLogo(name).then((found) => {
      if (!active) return;
      if (found) {
        setResolvedUrl(found);
        setStage('resolved_direct');
      }
    });

    return () => {
      active = false;
    };
  }, [src, name]);

  const handleImgError = () => {
    if (stage === 'direct' && src) {
      setStage('proxy');
      return;
    }
    if (stage === 'proxy') {
      const cached = clientLogoLookupCache.get((name || '').trim().toLowerCase());
      if (cached && cached !== src) {
        setResolvedUrl(cached);
        setStage('resolved_direct');
        return;
      }
      if (cached === undefined) {
        setStage('failed');
        lookupTeamLogo(name).then((found) => {
          if (found && found !== src) {
            setResolvedUrl(found);
            setStage('resolved_direct');
          }
        });
        return;
      }
      setStage('failed');
      return;
    }
    if (stage === 'resolved_direct' && resolvedUrl) {
      setStage('resolved_proxy');
      return;
    }
    setStage('failed');
  };

  let displaySrc = '';
  if (stage === 'direct' && src) displaySrc = src;
  else if (stage === 'proxy' && src) displaySrc = toProxyUrl(src);
  else if (stage === 'resolved_direct' && resolvedUrl) displaySrc = resolvedUrl;
  else if (stage === 'resolved_proxy' && resolvedUrl) displaySrc = toProxyUrl(resolvedUrl);

  if (!displaySrc || stage === 'failed') {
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
      src={displaySrc}
      alt={name}
      referrerPolicy="no-referrer"
      onError={handleImgError}
      className={`${SIZE_CLASSES[size]} object-contain shrink-0 select-none`}
      loading="eager"
      decoding="async"
    />
  );
}
