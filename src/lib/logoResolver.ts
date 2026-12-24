import { simpleCorsJsonGet } from './localAuth';

const LOGO_STORAGE_KEY = 'correctsofa-logo-cache-v3';
const CACHE_TTL_MS = 7 * 24 * 60 * 60_000;
const MAX_PERSISTED_ENTRIES = 650;

interface CachedLogoEntry {
  url: string;
  expiresAt: number;
}

const memoryCache = new Map<string, CachedLogoEntry>();
const inFlightLookups = new Map<string, Promise<string>>();
const failedUrls = new Set<string>();
const failedProxyUrls = new Set<string>();

let storageHydrated = false;
let proxyFailedUntil = 0;
let proxyConsecutiveFailures = 0;
let apiLogoLookupFailedUntil = 0;
let tsdbClientCooldownUntil = 0;
const proxyUnavailableListeners = new Set<() => void>();

export function subscribeLogoProxyUnavailable(cb: () => void): () => void {
  proxyUnavailableListeners.add(cb);
  return () => {
    proxyUnavailableListeners.delete(cb);
  };
}

export function isLogoUrlFailed(url: string): boolean {
  return Boolean(url && failedUrls.has(url));
}

export function markLogoUrlFailed(url: string): void {
  if (!url) return;
  if (failedUrls.size > 1000) failedUrls.clear();
  failedUrls.add(url);
}

export function upgradeToHttpsUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.includes('ui-avatars.com')) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
    }
    if (parsed.protocol !== 'https:') return '';
    if (
      parsed.searchParams.has('utm_source') ||
      parsed.searchParams.has('utm_campaign') ||
      parsed.searchParams.has('utm_content')
    ) {
      parsed.searchParams.delete('utm_source');
      parsed.searchParams.delete('utm_campaign');
      parsed.searchParams.delete('utm_content');
    }
    return parsed.toString();
  } catch {
    return '';
  }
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

export function isProxyPreferredLogoHost(url: string): boolean {
  const httpsUrl = upgradeToHttpsUrl(url);
  if (!httpsUrl) return false;
  try {
    const h = new URL(httpsUrl).hostname.toLowerCase();
    return h.endsWith('wikimedia.org') || h.endsWith('wikipedia.org');
  } catch {
    return false;
  }
}

export function shouldUseLogoProxy(url = ''): boolean {
  if (isApkOrLocalOrigin()) return false;
  if (Date.now() < proxyFailedUntil) return false;
  if (!url) return true;
  return isProxyPreferredLogoHost(url);
}

/**
 * Reset proxy failure counter as soon as any single proxied logo loads cleanly.
 */
export function markLogoProxySuccess(): void {
  proxyConsecutiveFailures = 0;
  proxyFailedUntil = 0;
}

/**
 * Only pause the proxy globally if several DIFFERENT URLs fail with zero successes
 * (prevents one single 404/broken logo from killing proxy loading for the whole app!).
 */
export function markLogoProxyUnavailable(failedUrl = ''): void {
  if (failedUrl) {
    if (failedProxyUrls.has(failedUrl)) return;
    if (failedProxyUrls.size > 300) failedProxyUrls.clear();
    failedProxyUrls.add(failedUrl);
  }
  proxyConsecutiveFailures += 1;
  if (proxyConsecutiveFailures < 6) {
    return;
  }
  const wasAvailable = Date.now() >= proxyFailedUntil;
  proxyFailedUntil = Date.now() + 60_000;
  proxyConsecutiveFailures = 0;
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
      if (
        v &&
        typeof v.url === 'string' &&
        v.url &&
        !v.url.includes('ui-avatars.com') &&
        typeof v.expiresAt === 'number' &&
        v.expiresAt > now
      ) {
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
      if (v.url && !v.url.includes('ui-avatars.com') && v.expiresAt > now) {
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

export function getCachedClientLogo(name: string, excludeUrl = ''): { hit: boolean; url: string } {
  hydrateStorageOnce();
  const key = (name || '').trim().toLowerCase();
  if (!key) return { hit: false, url: '' };
  const entry = memoryCache.get(key);
  if (!entry) return { hit: false, url: '' };
  if (entry.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return { hit: false, url: '' };
  }
  const cleanExcl = upgradeToHttpsUrl(excludeUrl);
  if (entry.url && (entry.url === cleanExcl || isLogoUrlFailed(entry.url))) {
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

async function resolveClientWikiLogo(rawName: string, excludeUrl = ''): Promise<string> {
  const clean = rawName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const compact = normalizeClubSearchKey(rawName);
  if (!clean && !compact) return '';

  const hasClubSuffix = /\b(f\.?c\.?|a\.?f\.?c\.?|s\.?c\.?|c\.?f\.?|f\.?k\.?|club|united|city|rovers|athletic|wanderers|harriers|mariners)\b/i.test(clean);
  const queries = Array.from(
    new Set(hasClubSuffix ? [clean, compact] : [`${compact} F.C.`, `${clean} FC`, clean])
  );

  for (const q of queries.slice(0, 2)) {
    if (!q || q.length < 2) continue;
    const os = await simpleCorsJsonGet<unknown[]>(
      `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=4&namespace=0&format=json&origin=*`,
      3000
    );
    if (!os.ok || !Array.isArray(os.data) || !Array.isArray(os.data[1])) continue;
    const titles = os.data[1] as string[];
    const ranked = [...titles].sort((a, b) => {
      const rank = (t: string) => {
        const tl = t.toLowerCase();
        if (/\b(season|stadium|list of|manager|women|youth|reserve|u\d\d|academy)\b/.test(tl)) return 5;
        if (/\b(f\.?c\.?|a\.?f\.?c\.?|s\.?c\.?|c\.?f\.?|f\.?k\.?|a\.?s\.?|u\.?s\.?|r\.?c\.?|club|united|city|rovers|athletic|wanderers|harriers|mariners|sporting|albion)\b/.test(tl)) return 0;
        return 2;
      };
      return rank(a) - rank(b);
    });
    for (const title of ranked.slice(0, 2)) {
      if (scoreLogoCandidate(clean, title) < 35) continue;
      const sum = await simpleCorsJsonGet<Record<string, any>>(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?origin=*`,
        2800
      );
      if (!sum.ok || !sum.data) continue;
      const desc = String(sum.data.description || '').toLowerCase();
      const extract = String(sum.data.extract || '').toLowerCase().slice(0, 260);
      const tLow = String(sum.data.title || '').toLowerCase();
      if (/\b(season|stadium|ground|arena|manager|coach|footballer|player|defunct|list of)\b/.test(tLow)) continue;
      if (/\b(town|city|village|municipality|commune|district|borough|parish|suburb|footballer|politician|actor|river)\b/.test(desc) && !/\b(football|soccer|club|team)\b/.test(desc)) continue;
      if (!/\b(football|soccer|f\.?c\.?|a\.?f\.?c\.?|s\.?c\.?|c\.?f\.?|association football|club|league)\b/.test(`${desc} ${extract}`)) continue;
      const thumb = upgradeToHttpsUrl(String(sum.data?.thumbnail?.source || ''));
      if (thumb && thumb !== excludeUrl && !isLogoUrlFailed(thumb)) return thumb;
    }
  }
  return '';
}

export async function resolveClientTeamLogo(name: string, excludeUrl = ''): Promise<string> {
  hydrateStorageOnce();
  const rawTrimmed = (name || '').trim();
  const key = rawTrimmed.toLowerCase();
  if (!key || key === 'tbd' || key.length < 2) return '';

  const cleanExcl = upgradeToHttpsUrl(excludeUrl);
  const cached = getCachedClientLogo(key, cleanExcl);
  if (cached.hit) return cached.url;

  const jobKey = cleanExcl ? `${key}::excl::${cleanExcl}` : key;
  const existingJob = inFlightLookups.get(jobKey);
  if (existingJob) return existingJob;

  const job = (async (): Promise<string> => {
    let foundUrl = '';
    let hadCleanApiResponse = false;

    // 1) Try same-origin /api/team-logo (has persistent global cache + Wikipedia/ESPN/TSDB) when NOT in an APK
    if (!isApkOrLocalOrigin() && Date.now() >= apiLogoLookupFailedUntil) {
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? window.setTimeout(() => controller.abort(), 3800) : 0;
        try {
          const qs = cleanExcl
            ? `/api/team-logo?name=${encodeURIComponent(rawTrimmed)}&exclude=${encodeURIComponent(cleanExcl)}`
            : `/api/team-logo?name=${encodeURIComponent(rawTrimmed)}`;
          const r = await fetch(qs, {
            cache: 'default',
            signal: controller ? controller.signal : undefined,
          });
          const text = await r.text();
          if (r.ok) {
            try {
              const j = JSON.parse(text) as { logo?: string };
              hadCleanApiResponse = true;
              const candidate = upgradeToHttpsUrl(typeof j?.logo === 'string' ? j.logo : '');
              if (candidate && candidate !== cleanExcl && !isLogoUrlFailed(candidate)) {
                foundUrl = candidate;
              }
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

    // 2) Direct zero-preflight CORS resolution (runs in APKs OR if server returned empty/unavailable)
    if (!foundUrl) {
      const stripped = rawTrimmed.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
      const compact = normalizeClubSearchKey(rawTrimmed);
      const queries = Array.from(new Set([compact, stripped].filter((q) => q.length >= 2)));

      const espnCommon = async (): Promise<string> => {
        for (const q of queries.slice(0, 2)) {
          const espnRes = await simpleCorsJsonGet<{ items?: Array<Record<string, any>> }>(
            `https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(q)}&limit=5&type=team&sport=soccer`,
            3500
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
              if (candidate && candidate !== cleanExcl && !isLogoUrlFailed(candidate)) return candidate;
            }
          }
        }
        return '';
      };

      const espnWeb = async (): Promise<string> => {
        if (!queries[0]) return '';
        const wRes = await simpleCorsJsonGet<Record<string, any>>(
          `https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(queries[0])}&limit=5&type=team`,
          3200
        );
        if (wRes.ok && wRes.data) {
          hadCleanApiResponse = true;
          const contents: Record<string, any>[] = Array.isArray(wRes.data?.results?.[0]?.contents)
            ? wRes.data.results[0].contents
            : [];
          for (const item of contents) {
            if (item?.sport && item.sport !== 'soccer') continue;
            const candidate = upgradeToHttpsUrl(String(item?.image?.default || ''));
            if (candidate && candidate !== cleanExcl && !isLogoUrlFailed(candidate)) return candidate;
          }
        }
        return '';
      };

      const tsdb = async (): Promise<string> => {
        if (Date.now() < tsdbClientCooldownUntil) return '';
        for (const q of queries.slice(0, 2)) {
          const res = await simpleCorsJsonGet<{ teams?: Array<Record<string, any>> | null }>(
            `https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=${encodeURIComponent(q)}`,
            3200
          );
          if (!res.ok) {
            // Avoid hammering rate-limited demo key
            tsdbClientCooldownUntil = Date.now() + 90_000;
            return '';
          }
          if (res.data) {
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
              if (badge && badge !== cleanExcl && !isLogoUrlFailed(badge)) return badge;
            }
          }
        }
        return '';
      };

      const [eCommon, eWeb, tHit] = await Promise.all([espnCommon(), espnWeb(), tsdb()]);
      foundUrl = eCommon || tHit || eWeb;

      if (!foundUrl) {
        const wikiHit = await resolveClientWikiLogo(rawTrimmed, cleanExcl);
        if (wikiHit) {
          foundUrl = wikiHit;
          hadCleanApiResponse = true;
        }
      }
    }

    if (foundUrl) {
      memoryCache.set(key, { url: foundUrl, expiresAt: Date.now() + CACHE_TTL_MS });
      persistStorageCache();
    } else if (!cleanExcl && hadCleanApiResponse) {
      memoryCache.set(key, { url: '', expiresAt: Date.now() + 90_000 });
    } else if (!cleanExcl) {
      memoryCache.set(key, { url: '', expiresAt: Date.now() + 15_000 });
    }

    return foundUrl;
  })().finally(() => {
    inFlightLookups.delete(jobKey);
  });

  inFlightLookups.set(jobKey, job);
  return job;
}
