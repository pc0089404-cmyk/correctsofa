import { useCallback, useEffect, useRef, useState } from 'react';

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

type Stage = 'proxy' | 'direct' | 'resolved_proxy' | 'resolved_direct' | 'failed';

interface CachedLogoEntry {
  url: string;
  expiresAt: number;
}

const clientLogoLookupCache = new Map<string, CachedLogoEntry>();
const clientLogoInFlight = new Map<string, Promise<string>>();

function upgradeToHttps(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://')) {
    return `https://${trimmed.slice(7)}`;
  }
  return trimmed;
}

function isProxyEligible(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://');
}

function toProxyUrl(url: string): string {
  return `/api/logo-proxy?url=${encodeURIComponent(upgradeToHttps(url))}`;
}

function getCachedLogo(name: string): CachedLogoEntry | null {
  const key = (name || '').trim().toLowerCase();
  if (!key) return null;
  const entry = clientLogoLookupCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    clientLogoLookupCache.delete(key);
    return null;
  }
  return entry;
}

async function lookupTeamLogo(name: string): Promise<string> {
  const key = (name || '').trim().toLowerCase();
  if (!key || key === 'tbd' || key.length < 2) return '';
  const cached = getCachedLogo(key);
  if (cached) return cached.url;
  const pending = clientLogoInFlight.get(key);
  if (pending) return pending;

  const job = fetch(`/api/team-logo?name=${encodeURIComponent(name)}`, { cache: 'default' })
    .then(async (r) => {
      if (!r.ok) return { ok: false, logo: '' };
      const text = await r.text();
      try {
        const j = JSON.parse(text) as { logo?: string };
        return { ok: true, logo: upgradeToHttps(typeof j?.logo === 'string' ? j.logo : '') };
      } catch {
        return { ok: false, logo: '' };
      }
    })
    .then(({ ok, logo }) => {
      if (logo) {
        clientLogoLookupCache.set(key, { url: logo, expiresAt: Date.now() + 24 * 60 * 60_000 });
      } else if (ok) {
        // Short negative cache so temporary rate limits heal automatically
        clientLogoLookupCache.set(key, { url: '', expiresAt: Date.now() + 60_000 });
      } else {
        // Do not poison cache on network errors or non-JSON responses
        clientLogoLookupCache.set(key, { url: '', expiresAt: Date.now() + 15_000 });
      }
      return logo;
    })
    .catch(() => {
      // Very brief cooldown only; allow retry shortly
      clientLogoLookupCache.set(key, { url: '', expiresAt: Date.now() + 15_000 });
      return '';
    })
    .finally(() => {
      clientLogoInFlight.delete(key);
    });

  clientLogoInFlight.set(key, job);
  return job;
}

export function TeamCrest({ src, name, abbreviation, color = '#2563EB', size = 'md' }: TeamCrestProps) {
  const safeSrc = upgradeToHttps(src);

  // Proxy-first strategy: loads logos from the app's own HTTPS origin so carrier DNS,
  // Private DNS, ad-blockers, hotlink blocks, and regional CDN filtering cannot hide
  // team crests on a friend's phone. Falls back to direct CDN if proxy is unreachable.
  const [resolvedUrl, setResolvedUrl] = useState<string>('');
  const [stage, setStage] = useState<Stage>(() => {
    if (!safeSrc) return 'failed';
    return isProxyEligible(safeSrc) ? 'proxy' : 'direct';
  });
  const loadedRef = useRef(false);

  useEffect(() => {
    let active = true;
    loadedRef.current = false;

    if (safeSrc) {
      setResolvedUrl('');
      setStage(isProxyEligible(safeSrc) ? 'proxy' : 'direct');
      return () => {
        active = false;
      };
    }

    const cached = getCachedLogo(name);
    if (cached && cached.url) {
      setResolvedUrl(cached.url);
      setStage(isProxyEligible(cached.url) ? 'resolved_proxy' : 'resolved_direct');
      return () => {
        active = false;
      };
    }

    setStage('failed');
    if (!cached) {
      lookupTeamLogo(name).then((found) => {
        if (!active || !found) return;
        setResolvedUrl(found);
        setStage(isProxyEligible(found) ? 'resolved_proxy' : 'resolved_direct');
      });
    }

    return () => {
      active = false;
    };
  }, [safeSrc, name]);

  const advanceStage = useCallback(() => {
    if (stage === 'proxy' && safeSrc) {
      setStage('direct');
      return;
    }
    if (stage === 'direct') {
      const cached = getCachedLogo(name);
      if (cached && cached.url && cached.url !== safeSrc) {
        setResolvedUrl(cached.url);
        setStage(isProxyEligible(cached.url) ? 'resolved_proxy' : 'resolved_direct');
        return;
      }
      if (!cached) {
        setStage('failed');
        lookupTeamLogo(name).then((found) => {
          if (found && found !== safeSrc) {
            setResolvedUrl(found);
            setStage(isProxyEligible(found) ? 'resolved_proxy' : 'resolved_direct');
          }
        });
        return;
      }
      setStage('failed');
      return;
    }
    if (stage === 'resolved_proxy' && resolvedUrl) {
      setStage('resolved_direct');
      return;
    }
    setStage('failed');
  }, [stage, safeSrc, name, resolvedUrl]);

  // If a phone's network stalls on an image host without firing onError, advance automatically
  useEffect(() => {
    if (stage === 'failed' || loadedRef.current) return;
    const timer = window.setTimeout(() => {
      if (!loadedRef.current) {
        advanceStage();
      }
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [stage, safeSrc, resolvedUrl, advanceStage]);

  let displaySrc = '';
  if (stage === 'proxy' && safeSrc) displaySrc = toProxyUrl(safeSrc);
  else if (stage === 'direct' && safeSrc) displaySrc = safeSrc;
  else if (stage === 'resolved_proxy' && resolvedUrl) displaySrc = toProxyUrl(resolvedUrl);
  else if (stage === 'resolved_direct' && resolvedUrl) displaySrc = resolvedUrl;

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
      onLoad={() => {
        loadedRef.current = true;
      }}
      onError={advanceStage}
      className={`${SIZE_CLASSES[size]} object-contain shrink-0 select-none`}
      loading="eager"
      decoding="async"
    />
  );
}
