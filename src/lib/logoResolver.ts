import { simpleCorsJsonGet } from './localAuth';

const LOGO_STORAGE_KEY = 'correctsofa-logo-cache-v1';
const CACHE_TTL_MS = 24 * 60 * 60_000;
const MAX_PERSISTED_ENTRIES = 260;

interface CachedLogoEntry {
  url: string;
  expiresAt: number;
}

const memoryCache = new Map<string, CachedLogoEntry>();
const inFlightLookups = new Map<string, Promise<string>>();

let storageHydrated = false;
let proxyFailedUntil = 0;
let apiLogoLookupFailedUntil = 0;
const proxyUnavailableListeners = new Set<() => void>();

export function subscribeLogoProxyUnavailable(cb: () => void): () => void {
  proxyUnavailableListeners.add(cb);
  return () => {
    proxyUnavailableListeners.delete(cb);
  };
}

export function upgradeToHttpsUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://')) {
    return `https://${trimmed.slice(7)}`;
  }
  return trimmed.startsWith('https://') ? trimmed : '';
}

/**
 * Detect standalone APK / WebView local origins (Capacitor, Cordova, Android AppAssets,
 * file://, or localhost without the port 3000 dev/prod Express backend).
 */
export function isApkOrLocalOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const proto = (window.location?.protocol || '').toLowerCase();
    const host = (window.location?.hostname || '').toLowerCase();
    const port = window.location?.port || '';
    if (
      proto === 'file:' ||
      proto === 'capacitor:' ||
      proto === 'ionic:' ||
      proto === 'app:' ||
      proto === 'content:'
    ) {
      return true;
    }
    if (host.endsWith('appassets.androidplatform.net') || host === 'androidplatform.net') {
      return true;
    }
    if ((host === 'localhost' || host === '127.0.0.1') && port !== '3000') {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function shouldUseLogoProxy(): boolean {
  if (isApkOrLocalOrigin()) return false;
  if (Date.now() < proxyFailedUntil) return false;
  return true;
}

export function markLogoProxyUnavailable(): void {
  // Pause proxy attempts across all crests for 5 minutes once a proxy failure occurs
  const wasAvailable = Date.now() >= proxyFailedUntil;
  proxyFailedUntil = Date.now() + 5 * 60_000;
  if (wasAvailable) {
    for (const cb of Array.from(proxyUnavailableListeners)) {
      try {
        cb();
      } catch {
        // ignore
      }
    }
  }
}

export function toLogoProxyUrl(url: string): string {
  const httpsUrl = upgradeToHttpsUrl(url);
  if (!httpsUrl) return '';
  return `/api/logo-proxy?url=${encodeURIComponent(httpsUrl)}`;
}

export function getAlternateCdnUrl(url: string): string {
  const httpsUrl = upgradeToHttpsUrl(url);
  if (!httpsUrl) return '';
  try {
    const u = new URL(httpsUrl);
    if (
      (u.hostname === 'a.espncdn.com' || u.hostname === 'a1.espncdn.com' || u.hostname === 's.espncdn.com') &&
      u.pathname.startsWith('/i/')
    ) {
      return `https://a.espncdn.com/combiner/i?img=${encodeURIComponent(u.pathname)}&w=96&h=96`;
    }
  } catch {
    // ignore
  }
  return '';
}

function hydrateStorageOnce(): void {
  if (storageHydrated || typeof window === 'undefined') return;
  storageHydrated = true;
  try {
    const raw = window.localStorage.getItem(LOGO_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedLogoEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.url === 'string' && v.url && typeof v.expiresAt === 'number' && v.expiresAt > now) {
        memoryCache.set(k, v);
      }
    }
  } catch {
    // ignore storage read error
  }
}

function persistStorageCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const out: Record<string, CachedLogoEntry> = {};
    const valid: Array<[string, CachedLogoEntry]> = [];
    for (const [k, v] of memoryCache.entries()) {
      if (v.url && v.expiresAt > now) {
        valid.push([k, v]);
      }
    }
    const sliced = valid.slice(-MAX_PERSISTED_ENTRIES);
    for (const [k, v] of sliced) {
      out[k] = v;
    }
    window.localStorage.setItem(LOGO_STORAGE_KEY, JSON.stringify(out));
  } catch {
    // ignore quota error
  }
}

export function getCachedClientLogo(name: string): { hit: boolean; url: string } {
  hydrateStorageOnce();
  const key = (name || '').trim().toLowerCase();
  if (!key) return { hit: false, url: '' };
  const entry = memoryCache.get(key);
  if (!entry) return { hit: false, url: '' };
  if (entry.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return { hit: false, url: '' };
  }
  return { hit: true, url: entry.url };
}

function normalizeClubSearchKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fc|ec|sc|ac|cf|afc|club|do sul|de|la|women|wfc|ladies)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function resolveClientTeamLogo(name: string): Promise<string> {
  hydrateStorageOnce();
  const rawTrimmed = (name || '').trim();
  const key = rawTrimmed.toLowerCase();
  if (!key || key === 'tbd' || key.length < 2) return '';

  const cached = getCachedClientLogo(key);
  if (cached.hit) return cached.url;

  const existingJob = inFlightLookups.get(key);
  if (existingJob) return existingJob;

  const job = (async (): Promise<string> => {
    let foundUrl = '';
    let hadCleanApiResponse = false;

    // 1) Try same-origin /api/team-logo only when NOT in an APK and API route hasn't failed
    if (!isApkOrLocalOrigin() && Date.now() >= apiLogoLookupFailedUntil) {
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? window.setTimeout(() => controller.abort(), 3000) : 0;
        try {
          const r = await fetch(`/api/team-logo?name=${encodeURIComponent(rawTrimmed)}`, {
            cache: 'default',
            signal: controller ? controller.signal : undefined,
          });
          const text = await r.text();
          if (r.ok) {
            try {
              const j = JSON.parse(text) as { logo?: string };
              hadCleanApiResponse = true;
              foundUrl = upgradeToHttpsUrl(typeof j?.logo === 'string' ? j.logo : '');
            } catch {
              // Non-JSON HTML (e.g. APK wrapper / cookie interstitial) -> skip /api/team-logo
              apiLogoLookupFailedUntil = Date.now() + 5 * 60_000;
            }
          } else if (r.status === 404 || r.status === 403 || r.status === 401) {
            apiLogoLookupFailedUntil = Date.now() + 5 * 60_000;
          }
        } finally {
          if (timer) window.clearTimeout(timer);
        }
      } catch {
        apiLogoLookupFailedUntil = Date.now() + 60_000;
      }
    }

    // 2) Direct zero-preflight CORS resolution via TheSportsDB (works natively in APKs)
    const stripped = rawTrimmed.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const compact = normalizeClubSearchKey(rawTrimmed);
    const queries = Array.from(new Set([stripped, compact].filter((q) => q.length >= 2)));

    if (!foundUrl) {
      for (const q of queries) {
        const res = await simpleCorsJsonGet<{ teams?: Array<Record<string, any>> | null }>(
          `https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=${encodeURIComponent(q)}`,
          4000
        );
        if (res.ok && res.data) {
          hadCleanApiResponse = true;
          const teams = Array.isArray(res.data.teams) ? res.data.teams : [];
          const soccerTeam = teams.find((t) => /soccer|football/i.test(String(t?.strSport || ''))) || teams[0];
          const badge = upgradeToHttpsUrl(String(soccerTeam?.strBadge || soccerTeam?.strLogo || ''));
          if (badge) {
            foundUrl = badge;
            break;
          }
        }
      }
    }

    // 3) Secondary direct CORS resolution via ESPN club search
    if (!foundUrl && queries[0]) {
      const espnRes = await simpleCorsJsonGet<{ items?: Array<Record<string, any>> }>(
        `https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(queries[0])}&limit=4&type=team&sport=soccer`,
        4000
      );
      if (espnRes.ok && espnRes.data) {
        hadCleanApiResponse = true;
        const items = Array.isArray(espnRes.data.items) ? espnRes.data.items : [];
        for (const item of items) {
          const candidate = upgradeToHttpsUrl(
            String(item?.image?.default || item?.logos?.[0]?.href || item?.logo || '')
          );
          if (candidate) {
            foundUrl = candidate;
            break;
          }
        }
      }
    }

    if (foundUrl) {
      memoryCache.set(key, { url: foundUrl, expiresAt: Date.now() + CACHE_TTL_MS });
      persistStorageCache();
    } else if (hadCleanApiResponse) {
      memoryCache.set(key, { url: '', expiresAt: Date.now() + 90_000 });
    } else {
      memoryCache.set(key, { url: '', expiresAt: Date.now() + 15_000 });
    }

    return foundUrl;
  })().finally(() => {
    inFlightLookups.delete(key);
  });

  inFlightLookups.set(key, job);
  return job;
}
