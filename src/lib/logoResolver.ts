import { simpleCorsJsonGet } from './localAuth';

const LOGO_STORAGE_KEY = 'correctsofa-logo-cache-v2';
const CACHE_TTL_MS = 24 * 60 * 60_000;
const MAX_PERSISTED_ENTRIES = 450;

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
    .replace(/\b(fc|ec|sc|ac|cf|afc|club|fk|nk|sk|bk|if|ik|sv|ud|cd|ca|as|us|do sul|de|la|women|wfc|ladies)\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreLogoCandidate(queryLower: string, candidateName: string): number {
  const q = normalizeClubSearchKey(queryLower).toLowerCase();
  const c = normalizeClubSearchKey(candidateName).toLowerCase();
  if (!q || !c) return 0;
  if (c === q) return 100;
  if (c.startsWith(q) || q.startsWith(c)) return 80;
  const qTokens = q.split(/\s+/).filter((t) => t.length >= 2);
  const cTokens = c.split(/\s+/).filter((t) => t.length >= 2);
  let hits = 0;
  for (const qt of qTokens) {
    if (cTokens.some((ct) => ct === qt || ct.includes(qt) || qt.includes(ct))) hits++;
  }
  return qTokens.length > 0 ? Math.round((hits / qTokens.length) * 70) : 0;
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
          const teams = (Array.isArray(res.data.teams) ? res.data.teams : []).filter(
            (t) => /soccer|football/i.test(String(t?.strSport || 'Soccer'))
          );
          teams.sort(
            (a, b) =>
              scoreLogoCandidate(key, String(b?.strTeam || '')) -
              scoreLogoCandidate(key, String(a?.strTeam || ''))
          );
          for (const t of teams) {
            const badge = upgradeToHttpsUrl(String(t?.strBadge || t?.strLogo || ''));
            if (badge) {
              foundUrl = badge;
              break;
            }
          }
          if (foundUrl) break;
        }
      }
    }

    // 3) Secondary direct CORS resolution via ESPN common/v3 club search
    if (!foundUrl) {
      for (const q of queries.slice(0, 2)) {
        const espnRes = await simpleCorsJsonGet<{ items?: Array<Record<string, any>> }>(
          `https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(q)}&limit=5&type=team&sport=soccer`,
          4000
        );
        if (espnRes.ok && espnRes.data) {
          hadCleanApiResponse = true;
          const items = Array.isArray(espnRes.data.items) ? [...espnRes.data.items] : [];
          items.sort(
            (a, b) =>
              scoreLogoCandidate(key, String(b?.displayName || b?.name || '')) -
              scoreLogoCandidate(key, String(a?.displayName || a?.name || ''))
          );
          for (const item of items) {
            const candidate = upgradeToHttpsUrl(
              String(item?.image?.default || item?.logos?.[0]?.href || item?.logo || '')
            );
            if (candidate) {
              foundUrl = candidate;
              break;
            }
          }
          if (foundUrl) break;
        }
      }
    }

    // 4) Tertiary direct CORS resolution via ESPN search v2
    if (!foundUrl && queries[0]) {
      const wRes = await simpleCorsJsonGet<Record<string, any>>(
        `https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(queries[0])}&limit=5&type=team`,
        3500
      );
      if (wRes.ok && wRes.data) {
        hadCleanApiResponse = true;
        const contents: Record<string, any>[] = Array.isArray(wRes.data?.results?.[0]?.contents)
          ? wRes.data.results[0].contents
          : [];
        for (const item of contents) {
          if (item?.sport && item.sport !== 'soccer') continue;
          const candidate = upgradeToHttpsUrl(String(item?.image?.default || ''));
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
