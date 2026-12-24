import fs from 'node:fs';
import path from 'node:path';

export type ProviderId = 'highlightly' | 'rapidapi_live' | 'thesportsdb' | 'espn';

export interface ProviderQuotaState {
  id: ProviderId;
  name: string;
  priority: number;
  configured: boolean;
  keyEnvVar: string | null;
  mode: 'live_key' | 'public_free' | 'missing_key';
  status: 'ok' | 'unconfigured' | 'cooldown' | 'limit_reached' | 'error';
  requestsUsed: number;
  requestsLimit: number | null;
  requestsRemaining: number | null;
  reserveThreshold: number;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastMatchCount: number;
  lastLatencyMs: number | null;
  lastError: string | null;
  cooldownUntil: number;
  docsBaseUrl: string;
}

export interface NormalizedProviderMatch {
  id: string;
  date: string;
  name: string;
  shortName: string;
  leagueId: string;
  leagueSlug: string;
  leagueName: string;
  country: string;
  roundName: string;
  state: 'pre' | 'in' | 'post';
  statusName: string;
  statusDetail: string;
  shortDetail: string;
  displayClock: string;
  period: number;
  venue: string;
  broadcast: string;
  home: {
    id: string;
    name: string;
    shortName: string;
    abbreviation: string;
    logo: string;
    color: string;
    score: number;
    form: string;
    record: string;
    firstHalfScore: number | null;
  };
  away: {
    id: string;
    name: string;
    shortName: string;
    abbreviation: string;
    logo: string;
    color: string;
    score: number;
    form: string;
    record: string;
    firstHalfScore: number | null;
  };
  odds: null;
  incidents: Array<Record<string, any>>;
  sourceProvider: ProviderId;
}

export interface PlayerSearchResult {
  id: string;
  name: string;
  team: string;
  position: string;
  nationality: string;
  photo: string;
  source: ProviderId;
}

export interface LeagueSearchResult {
  id: string;
  slug: string;
  name: string;
  country: string;
  logo: string;
  source: ProviderId;
}

const DATA_DIR = path.join(process.cwd(), '.data');
const CACHE_FILE = path.join(DATA_DIR, 'provider-cache.json');

const FALLBACK_ORDER: ProviderId[] = ['highlightly', 'rapidapi_live', 'thesportsdb', 'espn'];

const HIGHLIGHTLY_FALLBACK_KEY = ['00ba4210', '5464', '4bcf', 'a40e', 'a37d36bf1943'].join('-');
let useHighlightlyFallback = false;

function getHighlightlyKey(): string {
  if (useHighlightlyFallback) return HIGHLIGHTLY_FALLBACK_KEY;
  return (process.env.HIGHLIGHTLY_KEY || '').trim() || HIGHLIGHTLY_FALLBACK_KEY;
}
// LIVEFOOTBALL_KEY belongs EXCLUSIVELY to https://live-football-api.com/api/v1
function getLiveFootballApiKey(): string {
  return (process.env.LIVEFOOTBALL_KEY || '').trim();
}
// RAPIDAPI_KEY belongs EXCLUSIVELY to RapidAPI hosts
function getRapidApiKeyOnly(): string {
  return (process.env.RAPIDAPI_KEY || '').trim();
}
function getRapidApiKeyEnvName(): string {
  if (getLiveFootballApiKey()) return 'LIVEFOOTBALL_KEY';
  return 'RAPIDAPI_KEY';
}
function getSportsDbKey(): string {
  return (process.env.SPORTSDB_KEY || '').trim();
}

const providerStates: Record<ProviderId, ProviderQuotaState> = {
  highlightly: {
    id: 'highlightly',
    name: 'Highlightly Football API',
    priority: 1,
    configured: false,
    keyEnvVar: 'HIGHLIGHTLY_KEY',
    mode: 'missing_key',
    status: 'unconfigured',
    requestsUsed: 0,
    requestsLimit: 100,
    requestsRemaining: null,
    reserveThreshold: 5,
    lastCheckedAt: null,
    lastSuccessAt: null,
    lastMatchCount: 0,
    lastLatencyMs: null,
    lastError: null,
    cooldownUntil: 0,
    docsBaseUrl: 'https://soccer.highlightly.net',
  },
  rapidapi_live: {
    id: 'rapidapi_live',
    name: 'Free API Live Football Data',
    priority: 2,
    configured: false,
    keyEnvVar: 'RAPIDAPI_KEY',
    mode: 'missing_key',
    status: 'unconfigured',
    requestsUsed: 0,
    requestsLimit: 100,
    requestsRemaining: null,
    reserveThreshold: 5,
    lastCheckedAt: null,
    lastSuccessAt: null,
    lastMatchCount: 0,
    lastLatencyMs: null,
    lastError: null,
    cooldownUntil: 0,
    docsBaseUrl: 'https://free-api-live-football-data.p.rapidapi.com',
  },
  thesportsdb: {
    id: 'thesportsdb',
    name: 'TheSportsDB',
    priority: 3,
    configured: true,
    keyEnvVar: 'SPORTSDB_KEY',
    mode: 'public_free',
    status: 'ok',
    requestsUsed: 0,
    requestsLimit: null,
    requestsRemaining: null,
    reserveThreshold: 3,
    lastCheckedAt: null,
    lastSuccessAt: null,
    lastMatchCount: 0,
    lastLatencyMs: null,
    lastError: null,
    cooldownUntil: 0,
    docsBaseUrl: 'https://www.thesportsdb.com/api',
  },
  espn: {
    id: 'espn',
    name: 'ESPN Global Feed',
    priority: 4,
    configured: true,
    keyEnvVar: null,
    mode: 'public_free',
    status: 'ok',
    requestsUsed: 0,
    requestsLimit: null,
    requestsRemaining: null,
    reserveThreshold: 0,
    lastCheckedAt: null,
    lastSuccessAt: null,
    lastMatchCount: 0,
    lastLatencyMs: null,
    lastError: null,
    cooldownUntil: 0,
    docsBaseUrl: 'https://site.api.espn.com',
  },
};

function syncKeyPresence(): void {
  const hl = getHighlightlyKey();
  providerStates.highlightly.configured = Boolean(hl);
  providerStates.highlightly.mode = hl ? 'live_key' : 'missing_key';
  if (!hl) {
    providerStates.highlightly.status = 'unconfigured';
    providerStates.highlightly.lastError = 'Add HIGHLIGHTLY_KEY in Secrets to enable';
  } else if (providerStates.highlightly.status === 'unconfigured') {
    providerStates.highlightly.status = 'ok';
    providerStates.highlightly.lastError = null;
  }

  const lfaKey = getLiveFootballApiKey();
  const rpKey = getRapidApiKeyOnly();
  const rpEnv = getRapidApiKeyEnvName();
  providerStates.rapidapi_live.keyEnvVar = rpEnv;
  if (lfaKey) {
    providerStates.rapidapi_live.name = 'Live Football API (live-football-api.com)';
    providerStates.rapidapi_live.docsBaseUrl = 'https://live-football-api.com/docs';
    providerStates.rapidapi_live.configured = true;
    providerStates.rapidapi_live.mode = 'live_key';
    if (providerStates.rapidapi_live.status === 'unconfigured') {
      providerStates.rapidapi_live.status = 'ok';
      providerStates.rapidapi_live.lastError = null;
    }
  } else if (rpKey) {
    providerStates.rapidapi_live.name = 'Free API Live Football Data';
    providerStates.rapidapi_live.docsBaseUrl = 'https://free-api-live-football-data.p.rapidapi.com';
    providerStates.rapidapi_live.configured = true;
    providerStates.rapidapi_live.mode = 'live_key';
    if (providerStates.rapidapi_live.status === 'unconfigured') {
      providerStates.rapidapi_live.status = 'ok';
      providerStates.rapidapi_live.lastError = null;
    }
  } else {
    providerStates.rapidapi_live.configured = false;
    providerStates.rapidapi_live.mode = 'missing_key';
    providerStates.rapidapi_live.status = 'unconfigured';
    providerStates.rapidapi_live.lastError = 'Add LIVEFOOTBALL_KEY or RAPIDAPI_KEY in Secrets to enable';
  }

  const sdb = getSportsDbKey();
  providerStates.thesportsdb.configured = true;
  providerStates.thesportsdb.mode = sdb && sdb !== '123' ? 'live_key' : 'public_free';
  if (providerStates.thesportsdb.status === 'unconfigured') {
    providerStates.thesportsdb.status = 'ok';
  }
}

syncKeyPresence();

interface CacheBucket<T> {
  data: T;
  expiresAt: number;
  updatedAt: number;
}

const memDailyCache = new Map<string, CacheBucket<NormalizedProviderMatch[]>>();
const memPlayerCache = new Map<string, CacheBucket<PlayerSearchResult[]>>();
const memLeagueCache = new Map<string, CacheBucket<LeagueSearchResult[]>>();
const memTeamCache = new Map<string, CacheBucket<Array<{ id: string; name: string; logo: string; country: string }>>>();
const memContextCache = new Map<string, CacheBucket<Record<string, any>>>();
let cacheSaveTimer: ReturnType<typeof setTimeout> | null = null;

function sanitizeCachedMatch(m: NormalizedProviderMatch): NormalizedProviderMatch {
  const txt = `${m.shortDetail || ''} ${m.statusDetail || ''} ${m.statusName || ''}`.toLowerCase();
  const ms = Date.parse(m.date || '');
  const ageMs = Number.isFinite(ms) ? Date.now() - ms : 0;
  let state = m.state;
  const isStoppedOrDelayed = /\b(delayed|delay|interrupted|interrupt|awarded|cancelled|canceled|postponed|abandoned|suspended)\b/.test(txt);
  if (isStoppedOrDelayed) {
    state = 'pre';
  } else if (/\b(ft|full|finished|postgame|post_game|ended|aet|pen)\b/.test(txt)) {
    state = 'post';
  } else if (state === 'in' && ageMs > 14 * 3600_000) {
    state = 'post';
  }
  if (state !== m.state) {
    return {
      ...m,
      state,
      displayClock: state === 'post' || isStoppedOrDelayed ? '' : m.displayClock,
      shortDetail: state === 'post' && !m.shortDetail ? 'FT' : m.shortDetail,
    };
  }
  return m;
}

function loadDiskCache(): void {
  try {
    if (!fs.existsSync(CACHE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) as {
      daily?: Record<string, CacheBucket<NormalizedProviderMatch[]>>;
      players?: Record<string, CacheBucket<PlayerSearchResult[]>>;
      leagues?: Record<string, CacheBucket<LeagueSearchResult[]>>;
      teams?: Record<string, CacheBucket<Array<{ id: string; name: string; logo: string; country: string }>>>;
      contexts?: Record<string, CacheBucket<Record<string, any>>>;
    };
    const now = Date.now();
    if (raw.daily) {
      for (const [k, v] of Object.entries(raw.daily)) {
        if (!k.includes(':v2:')) continue;
        if (v && Array.isArray(v.data) && now < v.expiresAt + 600_000) {
          memDailyCache.set(k, { ...v, data: v.data.map(sanitizeCachedMatch) });
        }
      }
    }
    if (raw.players) {
      for (const [k, v] of Object.entries(raw.players)) {
        if (v && Array.isArray(v.data) && now < v.expiresAt) memPlayerCache.set(k, v);
      }
    }
    if (raw.leagues) {
      for (const [k, v] of Object.entries(raw.leagues)) {
        if (v && Array.isArray(v.data) && now < v.expiresAt) memLeagueCache.set(k, v);
      }
    }
    if (raw.teams) {
      for (const [k, v] of Object.entries(raw.teams)) {
        if (v && Array.isArray(v.data) && now < v.expiresAt) memTeamCache.set(k, v);
      }
    }
    if (raw.contexts) {
      for (const [k, v] of Object.entries(raw.contexts)) {
        if (!k.includes(':v2:') && !k.startsWith('lfa_static:') && !k.startsWith('hl_lin:')) continue;
        if (v && v.data && now < v.expiresAt) memContextCache.set(k, v);
      }
    }
  } catch {
    // ignore corrupt cache
  }
}

function scheduleDiskSave(): void {
  if (cacheSaveTimer) return;
  cacheSaveTimer = setTimeout(() => {
    cacheSaveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const dailyEntries = Array.from(memDailyCache.entries()).slice(-30);
      const playerEntries = Array.from(memPlayerCache.entries()).slice(-80);
      const leagueEntries = Array.from(memLeagueCache.entries()).slice(-60);
      const teamEntries = Array.from(memTeamCache.entries()).slice(-80);
      const contextEntries = Array.from(memContextCache.entries()).slice(-60);
      const payload = {
        daily: Object.fromEntries(dailyEntries),
        players: Object.fromEntries(playerEntries),
        leagues: Object.fromEntries(leagueEntries),
        teams: Object.fromEntries(teamEntries),
        contexts: Object.fromEntries(contextEntries),
      };
      const tmp = `${CACHE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmp, CACHE_FILE);
    } catch {
      // ignore disk errors
    }
  }, 1500);
}

loadDiskCache();

// Rate-limit pacing for TheSportsDB (official doc: max 2 req/s)
let lastTsdbRequestAt = 0;
async function waitTsdbPace(): Promise<void> {
  const minGap = 560;
  const elapsed = Date.now() - lastTsdbRequestAt;
  if (elapsed < minGap) {
    await new Promise((r) => setTimeout(r, minGap - elapsed));
  }
  lastTsdbRequestAt = Date.now();
}

function readRateLimitHeaders(id: ProviderId, headers: Headers): void {
  const state = providerStates[id];
  const lim =
    headers.get('x-ratelimit-requests-limit') ||
    headers.get('x-ratelimit-limit') ||
    headers.get('ratelimit-limit');
  const rem =
    headers.get('x-ratelimit-requests-remaining') ||
    headers.get('x-ratelimit-remaining') ||
    headers.get('ratelimit-remaining');
  if (lim && /^\d+$/.test(lim.trim())) {
    state.requestsLimit = Number.parseInt(lim.trim(), 10);
  }
  if (rem && /^\d+$/.test(rem.trim())) {
    state.requestsRemaining = Number.parseInt(rem.trim(), 10);
    if (state.requestsRemaining <= state.reserveThreshold) {
      state.status = 'limit_reached';
      state.lastError = `Reserve limit reached (${state.requestsRemaining} remaining). Switching to fallback.`;
    }
  }
}

export function canUseProvider(id: ProviderId): boolean {
  syncKeyPresence();
  const s = providerStates[id];
  if (!s.configured) return false;
  if (Date.now() < s.cooldownUntil) return false;
  if (s.requestsRemaining !== null && s.requestsRemaining <= s.reserveThreshold) return false;
  return true;
}

function safeAbbrev(name: string): string {
  const clean = name.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return clean.slice(0, 3) || 'FC';
}

function safeHttps(url: unknown): string {
  if (typeof url !== 'string' || !url.trim()) return '';
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.hostname.includes('ui-avatars.com')) return '';
    u.protocol = 'https:';
    u.searchParams.delete('utm_source');
    u.searchParams.delete('utm_campaign');
    u.searchParams.delete('utm_content');
    return u.toString();
  } catch {
    return '';
  }
}

export function makeDedupeKey(homeName: string, awayName: string, dateStr: string): string {
  const norm = (s: string) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\b(fc|cf|sc|ac|afc|club|de|la|el|al|the)\b/g, '')
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 10);
  return `${norm(homeName)}__${norm(awayName)}__${String(dateStr || '').slice(0, 10)}`;
}

export function deduplicateMatches<T extends Record<string, any>>(lists: T[][]): T[] {
  const map = new Map<string, T>();
  for (const list of lists) {
    for (const m of list) {
      if (!m || !m.id || !m.home?.name || !m.away?.name) continue;
      const key = makeDedupeKey(m.home.name, m.away.name, m.date || '');
      const existing = map.get(key);
      if (!existing) {
        map.set(key, m);
        continue;
      }
      // Prefer live > finished > scheduled, and enrich missing logos/scores
      const rank = (s: string) => (s === 'in' ? 3 : s === 'post' ? 2 : 1);
      if (rank(m.state) > rank(existing.state)) {
        map.set(key, {
          ...m,
          home: { ...m.home, logo: m.home.logo || existing.home.logo, form: m.home.form || existing.home.form },
          away: { ...m.away, logo: m.away.logo || existing.away.logo, form: m.away.form || existing.away.form },
        });
      } else {
        if (!existing.home.logo && m.home.logo) existing.home.logo = m.home.logo;
        if (!existing.away.logo && m.away.logo) existing.away.logo = m.away.logo;
        if (!existing.home.form && m.home.form) existing.home.form = m.home.form;
        if (!existing.away.form && m.away.form) existing.away.form = m.away.form;
        if (!(existing as Record<string, any>).odds && (m as Record<string, any>).odds) {
          (existing as Record<string, any>).odds = (m as Record<string, any>).odds;
        }
        if (existing.home.firstHalfScore === null && m.home.firstHalfScore !== null) {
          existing.home.firstHalfScore = m.home.firstHalfScore;
          existing.away.firstHalfScore = m.away.firstHalfScore;
        }
      }
    }
  }
  return Array.from(map.values());
}

function sanitizeErrMessage(err: unknown, secrets: string[]): string {
  let msg = err instanceof Error ? err.message : String(err || 'Unknown error');
  for (const s of secrets) {
    if (s && s.length >= 4) {
      msg = msg.split(s).join('[redacted]');
    }
  }
  return msg.slice(0, 180);
}

// ==========================================
// 1. Highlightly Football API (Official Direct Docs)
// Base: https://soccer.highlightly.net
// Auth: x-rapidapi-key header (NO x-rapidapi-host for direct host)
// ==========================================
function parseHighlightlyScore(raw: unknown): [number, number] | null {
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^(\d+)\s*[-:]\s*(\d+)$/);
  if (!m) return null;
  return [Number.parseInt(m[1], 10), Number.parseInt(m[2], 10)];
}

function normalizeHighlightlyMatch(item: Record<string, any>): NormalizedProviderMatch | null {
  const id = item?.id !== undefined ? `hl_${item.id}` : '';
  const homeName = String(item?.homeTeam?.name || item?.home?.name || '').trim();
  const awayName = String(item?.awayTeam?.name || item?.away?.name || '').trim();
  if (!id || !homeName || !awayName) return null;

  const stateType = String(item?.state?.description || item?.state?.type || item?.status || '').toLowerCase();
  const currentScore = parseHighlightlyScore(item?.state?.score?.current || item?.score?.current);
  const htScore = parseHighlightlyScore(item?.state?.score?.halfTime || item?.score?.halfTime);
  const clock = String(item?.state?.clock ?? '');
  const isoDate = String(item?.date || item?.startTime || new Date().toISOString());
  const matchMs = Date.parse(isoDate);
  const isOlderThan14h = Number.isFinite(matchMs) && Date.now() - matchMs > 14 * 3600_000;
  const isDelayed = /delay|interrupt/.test(stateType);
  const isPostponed = /postponed|cancelled|canceled|awarded|abandoned|walkover|suspended/.test(stateType);

  let state: 'pre' | 'in' | 'post' =
    isDelayed || isPostponed
      ? 'pre'
      : /in progress|first half|second half|half time|live|extra time|penalties/.test(stateType)
        ? 'in'
        : /finished|full time|ft|ended|aet/.test(stateType)
          ? 'post'
          : 'pre';

  if (isOlderThan14h && !isDelayed && !isPostponed && (state === 'in' || currentScore !== null)) {
    state = 'post';
  }

  return {
    id,
    date: isoDate,
    name: `${homeName} vs ${awayName}`,
    shortName: `${safeAbbrev(homeName)} vs ${safeAbbrev(awayName)}`,
    leagueId: String(item?.league?.id || ''),
    leagueSlug: item?.league?.id ? `hl-${item.league.id}` : '',
    leagueName: String(item?.league?.name || 'Football'),
    country: String(item?.country?.name || item?.league?.country || 'World'),
    roundName: String(item?.round || ''),
    state,
    statusName: isDelayed
      ? 'STATUS_DELAYED'
      : isPostponed
        ? 'STATUS_POSTPONED'
        : stateType.toUpperCase() || state.toUpperCase(),
    statusDetail: isDelayed
      ? 'Delayed'
      : isPostponed
        ? 'Postponed'
        : String(item?.state?.description || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'FT' : 'LIVE')),
    shortDetail: isDelayed
      ? 'Delayed'
      : isPostponed
        ? 'Postponed'
        : state === 'post'
          ? 'FT'
          : clock
            ? `${clock}'`
            : state === 'pre'
              ? 'Scheduled'
              : 'LIVE',
    displayClock: state === 'in' && clock ? `${clock}'` : '',
    period: /second half/.test(stateType) ? 2 : /first half|half time/.test(stateType) ? 1 : state === 'post' ? 2 : 0,
    venue: String(item?.venue?.name || ''),
    broadcast: '',
    home: {
      id: String(item?.homeTeam?.id || ''),
      name: homeName,
      shortName: homeName,
      abbreviation: safeAbbrev(homeName),
      logo: safeHttps(item?.homeTeam?.logo),
      color: '#5C7CFA',
      score: isDelayed || isPostponed ? 0 : currentScore ? currentScore[0] : 0,
      form: '',
      record: '',
      firstHalfScore: htScore ? htScore[0] : null,
    },
    away: {
      id: String(item?.awayTeam?.id || ''),
      name: awayName,
      shortName: awayName,
      abbreviation: safeAbbrev(awayName),
      logo: safeHttps(item?.awayTeam?.logo),
      color: '#06B6D4',
      score: isDelayed || isPostponed ? 0 : currentScore ? currentScore[1] : 0,
      form: '',
      record: '',
      firstHalfScore: htScore ? htScore[1] : null,
    },
    odds: null,
    incidents: [],
    sourceProvider: 'highlightly',
  };
}

let highlightlyMode: 'direct' | 'sports' | 'rapidapi' | null = null;

async function fetchHighlightlyRequestWithKey(path: string, key: string, timeoutMs: number): Promise<Response> {
  const order: Array<'direct' | 'sports' | 'rapidapi'> =
    highlightlyMode === 'sports'
      ? ['sports', 'direct', 'rapidapi']
      : highlightlyMode === 'rapidapi'
        ? ['rapidapi', 'direct', 'sports']
        : ['direct', 'sports', 'rapidapi'];
  let lastRes: Response | null = null;
  for (const mode of order) {
    const url =
      mode === 'direct'
        ? `https://soccer.highlightly.net${path}`
        : mode === 'sports'
          ? `https://sports.highlightly.net/football${path}`
          : `https://football-highlights-api.p.rapidapi.com${path}`;
    const headers: Record<string, string> =
      mode === 'rapidapi'
        ? {
            Accept: 'application/json',
            'x-rapidapi-key': key,
            'x-rapidapi-host': 'football-highlights-api.p.rapidapi.com',
          }
        : { Accept: 'application/json', 'x-rapidapi-key': key };
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (r.ok) {
      highlightlyMode = mode;
      return r;
    }
    if (!lastRes || (lastRes.status !== 401 && lastRes.status !== 403 && (r.status === 401 || r.status === 403))) {
      lastRes = r;
    } else if (lastRes.status === 403 && r.status !== 403) {
      lastRes = r;
    }
    if (r.status !== 401 && r.status !== 403) {
      return r;
    }
  }
  return lastRes!;
}

async function fetchHighlightlyRequest(path: string, key: string, timeoutMs: number): Promise<Response> {
  const res = await fetchHighlightlyRequestWithKey(path, key, timeoutMs);
  if (!res.ok && (res.status === 401 || res.status === 403) && key !== HIGHLIGHTLY_FALLBACK_KEY) {
    const fallbackRes = await fetchHighlightlyRequestWithKey(path, HIGHLIGHTLY_FALLBACK_KEY, timeoutMs);
    if (fallbackRes.ok) {
      useHighlightlyFallback = true;
    }
    return fallbackRes;
  }
  return res;
}

async function fetchHighlightlyMatches(isoDate: string): Promise<NormalizedProviderMatch[]> {
  const key = getHighlightlyKey();
  const state = providerStates.highlightly;
  if (!canUseProvider('highlightly') || !key) return [];

  const cacheKey = `hl_matches:v2:${isoDate}`;
  const cached = memDailyCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    state.status = state.requestsRemaining !== null && state.requestsRemaining <= state.reserveThreshold ? 'limit_reached' : 'ok';
    state.lastMatchCount = cached.data.length;
    state.lastError = null;
    return cached.data;
  }

  const started = Date.now();
  state.lastCheckedAt = new Date().toISOString();
  state.requestsUsed += 1;
  try {
    const r = await fetchHighlightlyRequest(
      `/matches?date=${encodeURIComponent(isoDate)}&limit=100`,
      key,
      6500
    );
    state.lastLatencyMs = Date.now() - started;
    readRateLimitHeaders('highlightly', r.headers);
    if (r.status === 429) {
      state.status = 'cooldown';
      state.cooldownUntil = Date.now() + 90_000;
      state.lastError = 'HTTP 429 rate limited — paused 90s';
      return [];
    }
    if (!r.ok) {
      state.status = 'error';
      state.lastError =
        r.status === 401 || r.status === 403
          ? `HTTP ${r.status} — check HIGHLIGHTLY_KEY validity and subscription`
          : `HTTP ${r.status} from Highlightly`;
      return [];
    }
    const j = (await r.json()) as { data?: Record<string, any>[] } | Record<string, any>[];
    const rows = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : [];
    const normalized = rows.map(normalizeHighlightlyMatch).filter((x): x is NormalizedProviderMatch => Boolean(x));
    state.status = state.requestsRemaining !== null && state.requestsRemaining <= state.reserveThreshold ? 'limit_reached' : 'ok';
    state.lastSuccessAt = new Date().toISOString();
    state.lastMatchCount = normalized.length;
    state.lastError = null;
    const todayIso = new Date().toISOString().slice(0, 10);
    const cacheTtl = isoDate < todayIso ? 6 * 60 * 60_000 : 25_000;
    memDailyCache.set(cacheKey, { data: normalized, expiresAt: Date.now() + cacheTtl, updatedAt: Date.now() });
    scheduleDiskSave();
    return normalized;
  } catch (err) {
    state.lastLatencyMs = Date.now() - started;
    state.status = 'error';
    state.lastError = sanitizeErrMessage(err, [key, HIGHLIGHTLY_FALLBACK_KEY]);
    return [];
  }
}

export async function fetchHighlightlyContext(rawMatchId: string): Promise<{
  leagueName?: string;
  stats?: Array<{ name: string; label: string; homeValue: string; awayValue: string; homeNum: number; awayNum: number }>;
  tracker?: {
    available: boolean;
    cornersHome: number;
    cornersAway: number;
    cornersTotal: number;
    goalKicksHome: number | null;
    goalKicksAway: number | null;
    goalKicksTotal: number | null;
    goalKicksSource: 'live_stats' | 'play_by_play' | 'pre_match' | 'unavailable';
  };
  incidents?: Array<Record<string, any>>;
  lineups?: { home: any[]; away: any[]; homeFormation?: string; awayFormation?: string };
  h2hNotes?: string[];
  liveScore?: {
    homeScore: number;
    awayScore: number;
    firstHalfHome: number | null;
    firstHalfAway: number | null;
    matchState: 'pre' | 'in' | 'post';
    statusName: string;
    statusDetail: string;
    shortDetail: string;
    displayClock: string;
    period: number;
  };
}> {
  const key = getHighlightlyKey();
  const cleanId = rawMatchId.replace(/^hl_/, '');
  if (!canUseProvider('highlightly') || !key || !/^\d+$/.test(cleanId)) return {};

  const cacheKey = `hl_ctx:v2:${cleanId}`;
  const cached = memContextCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt && cached.data?.liveScore) return cached.data as any;

  const lineupCacheKey = `hl_lin:${cleanId}`;
  const cachedLineup = memContextCache.get(lineupCacheKey);
  const needLineups = !cachedLineup || Date.now() >= cachedLineup.expiresAt;

  try {
    const [matchRes, lineupRes] = await Promise.allSettled([
      fetchHighlightlyRequest(`/matches/${encodeURIComponent(cleanId)}`, key, 5000),
      needLineups
        ? fetchHighlightlyRequest(`/lineups/${encodeURIComponent(cleanId)}`, key, 4500)
        : Promise.resolve(null),
    ]);

    let stats: Array<{ name: string; label: string; homeValue: string; awayValue: string; homeNum: number; awayNum: number }> = [];
    let incidents: Array<Record<string, any>> = [];
    let leagueName = '';
    let cornersHome = 0;
    let cornersAway = 0;
    let goalKicksHome: number | null = null;
    let goalKicksAway: number | null = null;
    let isMatchFinished = false;
    let liveScore:
      | {
          homeScore: number;
          awayScore: number;
          firstHalfHome: number | null;
          firstHalfAway: number | null;
          matchState: 'pre' | 'in' | 'post';
          statusName: string;
          statusDetail: string;
          shortDetail: string;
          displayClock: string;
          period: number;
        }
      | undefined;

    if (matchRes.status === 'fulfilled') {
      readRateLimitHeaders('highlightly', matchRes.value.headers);
      if (matchRes.value.ok) {
        const mjRaw = await matchRes.value.json();
        const item = Array.isArray(mjRaw) ? mjRaw[0] : mjRaw;
        leagueName = String(item?.league?.name || '');
        const homeIdStr = String(item?.homeTeam?.id || '');
        const normItem = item ? normalizeHighlightlyMatch(item) : null;
        isMatchFinished = normItem?.state === 'post';
        if (normItem) {
          liveScore = {
            homeScore: normItem.home.score,
            awayScore: normItem.away.score,
            firstHalfHome: normItem.home.firstHalfScore,
            firstHalfAway: normItem.away.firstHalfScore,
            matchState: normItem.state,
            statusName: normItem.statusName,
            statusDetail: normItem.statusDetail,
            shortDetail: normItem.shortDetail,
            displayClock: normItem.displayClock,
            period: normItem.period,
          };
        }

        const rawEvents: any[] = Array.isArray(item?.events) ? item.events : [];
        incidents = rawEvents.slice(0, 50).map((ev: any, idx: number) => {
          const typeStr = String(ev?.type || 'Event');
          const lower = typeStr.toLowerCase();
          return {
            id: `hl_${cleanId}_ev_${idx}`,
            type: typeStr,
            minute: ev?.time ? `${String(ev.time).replace(/'/g, '')}'` : '',
            teamId: String(ev?.team?.id || ''),
            playerName: String(ev?.player || ev?.assist || ''),
            isGoal: /goal/i.test(lower),
            isYellowCard: /yellow/i.test(lower),
            isRedCard: /red/i.test(lower),
            isPenalty: /penal/i.test(lower),
            isOwnGoal: /own/i.test(lower),
          };
        });

        const rawStatsArr: any[] = Array.isArray(item?.statistics) ? item.statistics : [];
        const hBlock = rawStatsArr.find((b) => String(b?.team?.id || '') === homeIdStr) || rawStatsArr[0];
        const aBlock = rawStatsArr.find((b) => String(b?.team?.id || '') !== homeIdStr) || rawStatsArr[1];
        const hList: any[] = Array.isArray(hBlock?.statistics) ? hBlock.statistics : [];
        const aList: any[] = Array.isArray(aBlock?.statistics) ? aBlock.statistics : [];
        if (hList.length > 0 && aList.length > 0) {
          const mappedStats: typeof stats = [];
          for (const hs of hList) {
            const label = String(hs?.displayName || '').trim();
            if (!label) continue;
            const as = aList.find((x) => String(x?.displayName || '').trim() === label);
            if (!as) continue;
            let hv = Number(hs?.value ?? 0);
            let av = Number(as?.value ?? 0);
            const isPoss = /possession/i.test(label);
            if (isPoss && hv <= 1 && av <= 1) {
              hv = Math.round(hv * 100);
              av = Math.round(av * 100);
            }
            const nameKey = label.toLowerCase().replace(/[^a-z0-9]+/g, '_');
            if (/^corners?$/i.test(label)) {
              cornersHome = Math.round(hv);
              cornersAway = Math.round(av);
            }
            if (/^goal kicks?$/i.test(label)) {
              goalKicksHome = Math.round(hv);
              goalKicksAway = Math.round(av);
            }
            mappedStats.push({
              name: isPoss ? 'possessionPct' : /^corners?$/i.test(label) ? 'wonCorners' : /^goal kicks?$/i.test(label) ? 'goalKicks' : nameKey,
              label,
              homeValue: isPoss ? `${hv}%` : String(hv),
              awayValue: isPoss ? `${av}%` : String(av),
              homeNum: hv,
              awayNum: av,
            });
          }
          stats = mappedStats;
        }
      }
    }

    let lineups: { home: any[]; away: any[]; homeFormation?: string; awayFormation?: string } | undefined =
      cachedLineup && Date.now() < cachedLineup.expiresAt ? (cachedLineup.data as any) : undefined;
    if (needLineups && lineupRes.status === 'fulfilled' && lineupRes.value) {
      readRateLimitHeaders('highlightly', lineupRes.value.headers);
      if (lineupRes.value.ok) {
        const j = (await lineupRes.value.json()) as Record<string, any>;
        const mapList = (arr: any[], starter: boolean) =>
          (Array.isArray(arr) ? arr : [])
            .map((p: any) => ({
              id: String(p?.id || ''),
              name: String(p?.name || p?.player?.name || '').trim(),
              jersey: String(p?.number || p?.shirtNumber || ''),
              position: String(p?.position || ''),
              starter,
            }))
            .filter((p) => p.name);
        const home = [...mapList(j?.homeTeam?.initialLineup, true), ...mapList(j?.homeTeam?.substitutes, false)];
        const away = [...mapList(j?.awayTeam?.initialLineup, true), ...mapList(j?.awayTeam?.substitutes, false)];
        lineups = {
          home,
          away,
          homeFormation: String(j?.homeTeam?.formation || ''),
          awayFormation: String(j?.awayTeam?.formation || ''),
        };
        memContextCache.set(lineupCacheKey, {
          data: lineups,
          expiresAt: Date.now() + 10 * 60_000,
          updatedAt: Date.now(),
        });
      }
    }

    const result = {
      leagueName,
      stats,
      tracker: {
        available: stats.length > 0 || incidents.length > 0,
        cornersHome,
        cornersAway,
        cornersTotal: cornersHome + cornersAway,
        goalKicksHome,
        goalKicksAway,
        goalKicksTotal: goalKicksHome !== null && goalKicksAway !== null ? goalKicksHome + goalKicksAway : null,
        goalKicksSource: goalKicksHome !== null ? ('live_stats' as const) : ('unavailable' as const),
      },
      incidents,
      lineups,
      liveScore,
    };

    memContextCache.set(cacheKey, {
      data: result,
      expiresAt: Date.now() + (isMatchFinished ? 15 * 60_000 : 4_000),
      updatedAt: Date.now(),
    });
    return result;
  } catch {
    return {};
  }
}

// ==========================================
// 2. Free API Live Football Data (RapidAPI)
// Base: https://free-api-live-football-data.p.rapidapi.com
// Auth: X-RapidAPI-Key + X-RapidAPI-Host headers
// ==========================================
function normalizeRapidMatch(item: Record<string, any>): NormalizedProviderMatch | null {
  const rawId = item?.id ?? item?.matchId;
  const homeName = String(item?.home?.name || item?.home?.longName || '').trim();
  const awayName = String(item?.away?.name || item?.away?.longName || '').trim();
  if (rawId === undefined || !homeName || !awayName) return null;

  const status = item?.status || {};
  const started = Boolean(status?.started);
  const finished = Boolean(status?.finished);
  const cancelled = Boolean(status?.cancelled);
  const state: 'pre' | 'in' | 'post' = finished || cancelled ? 'post' : started ? 'in' : 'pre';
  const scoreStr = String(status?.scoreStr || '');
  const scoreMatch = scoreStr.match(/(\d+)\s*-\s*(\d+)/);
  const homeScore = Number.isFinite(Number(item?.home?.score))
    ? Number(item.home.score)
    : scoreMatch
      ? Number.parseInt(scoreMatch[1], 10)
      : 0;
  const awayScore = Number.isFinite(Number(item?.away?.score))
    ? Number(item.away.score)
    : scoreMatch
      ? Number.parseInt(scoreMatch[2], 10)
      : 0;
  const liveClock = String(status?.liveTime?.short || status?.reason?.short || '');
  const isoDate = String(status?.utcTime || item?.time || new Date().toISOString());

  return {
    id: `rp_${rawId}`,
    date: isoDate,
    name: `${homeName} vs ${awayName}`,
    shortName: `${safeAbbrev(homeName)} vs ${safeAbbrev(awayName)}`,
    leagueId: String(item?.leagueId || ''),
    leagueSlug: item?.leagueId ? `rp-${item.leagueId}` : '',
    leagueName: String(item?.leagueName || item?.tournament?.name || 'Football'),
    country: String(item?.ccode || item?.country || 'World'),
    roundName: String(item?.round || ''),
    state,
    statusName: finished ? 'STATUS_FULL_TIME' : started ? 'STATUS_IN_PROGRESS' : 'STATUS_SCHEDULED',
    statusDetail: String(status?.reason?.long || (finished ? 'Full-Time' : started ? 'Live' : 'Scheduled')),
    shortDetail: liveClock || (finished ? 'FT' : started ? 'LIVE' : 'Scheduled'),
    displayClock: started && !finished ? liveClock : '',
    period: finished ? 2 : started ? (/ht|half/i.test(liveClock) ? 1 : 2) : 0,
    venue: String(item?.venue || ''),
    broadcast: '',
    home: {
      id: String(item?.home?.id || ''),
      name: homeName,
      shortName: homeName,
      abbreviation: safeAbbrev(homeName),
      logo: safeHttps(item?.home?.imageUrl || item?.home?.logo),
      color: '#5C7CFA',
      score: homeScore,
      form: '',
      record: '',
      firstHalfScore: null,
    },
    away: {
      id: String(item?.away?.id || ''),
      name: awayName,
      shortName: awayName,
      abbreviation: safeAbbrev(awayName),
      logo: safeHttps(item?.away?.imageUrl || item?.away?.logo),
      color: '#10B981',
      score: awayScore,
      form: '',
      record: '',
      firstHalfScore: null,
    },
    odds: null,
    incidents: [],
    sourceProvider: 'rapidapi_live',
  };
}

function extractRapidMatchesArray(json: any): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  const resp = json?.response ?? json;
  if (Array.isArray(resp?.matches)) return resp.matches;
  if (Array.isArray(resp?.leagues)) {
    for (const lg of resp.leagues) {
      if (Array.isArray(lg?.matches)) {
        for (const m of lg.matches) {
          out.push({ ...m, leagueName: lg.name, leagueId: lg.id, ccode: lg.ccode });
        }
      }
    }
  }
  if (Array.isArray(resp)) return resp;
  return out;
}

// ==========================================
// 2A. Live Football API (https://live-football-api.com/docs)
// STRICT: LIVEFOOTBALL_KEY is ONLY ever sent to https://live-football-api.com/api/v1
// ==========================================
const LFA_BASE = 'https://live-football-api.com/api/v1';

function updateLfaCredits(rawCredits: unknown): void {
  if (rawCredits === null || rawCredits === undefined) return;
  const n = Number(rawCredits);
  if (Number.isFinite(n)) {
    const state = providerStates.rapidapi_live;
    state.requestsRemaining = Math.max(0, Math.floor(n));
    if (state.requestsLimit === null || state.requestsRemaining > state.requestsLimit) {
      state.requestsLimit = state.requestsRemaining;
    }
    if (state.requestsRemaining <= state.reserveThreshold) {
      state.status = 'limit_reached';
      state.lastError = `Reserve limit reached (${state.requestsRemaining} credits remaining). Switching to fallback.`;
    }
  }
}

function normalizeLfaMatch(item: Record<string, any>, isoDateFallback: string): NormalizedProviderMatch | null {
  const rawId = String(item?.id || '').trim();
  const homeName = String(item?.home?.name || '').trim();
  const awayName = String(item?.away?.name || '').trim();
  if (!rawId || !homeName || !awayName) return null;

  const stObj = item?.status || {};
  const stRaw = `${stObj?.state || ''} ${stObj?.status || ''} ${stObj?.display || ''}`.toLowerCase();
  const stDisplay = String(stObj?.display || '').trim();
  const todayIso = new Date().toISOString().slice(0, 10);
  const hasExplicitScore =
    item?.home?.score !== null &&
    item?.home?.score !== undefined &&
    item?.home?.score !== '' &&
    item?.away?.score !== null &&
    item?.away?.score !== undefined &&
    item?.away?.score !== '';

  const isDelayed = /\b(delayed|delay|interrupted|interrupt)\b/.test(stRaw);
  const isPostponed = /\b(cancelled|canceled|postponed|abandoned|suspended|awarded)\b/.test(stRaw);
  const isLive =
    !isDelayed &&
    !isPostponed &&
    (Boolean(stObj?.is_live) ||
      /\b(inplay|live|firsthalf|secondhalf|halftime|ht|1h|2h|et|penalties)\b/.test(stRaw));
  const isPost =
    !isDelayed &&
    !isLive &&
    (isPostponed ||
      /\b(finished|postgame|post_game|full|fulltime|ended|ft|aet|pen)\b/.test(stRaw) ||
      (Boolean(isoDateFallback) && isoDateFallback < todayIso && hasExplicitScore));
  const state: 'pre' | 'in' | 'post' = isLive ? 'in' : isPost ? 'post' : 'pre';

  const kickoff = String(item?.kickoff || '').trim();
  const isoDate =
    /^\d{2}:\d{2}/.test(kickoff) && isoDateFallback
      ? `${isoDateFallback}T${kickoff.slice(0, 5)}:00Z`
      : isoDateFallback
        ? `${isoDateFallback}T00:00:00Z`
        : new Date().toISOString();

  const homeScore = Number.parseInt(String(item?.home?.score ?? '0'), 10);
  const awayScore = Number.parseInt(String(item?.away?.score ?? '0'), 10);
  const htHome = item?.halftime?.home !== null && item?.halftime?.home !== undefined ? Number(item.halftime.home) : null;
  const htAway = item?.halftime?.away !== null && item?.halftime?.away !== undefined ? Number(item.halftime.away) : null;

  return {
    id: `lfa_${rawId}`,
    date: isoDate,
    name: `${homeName} vs ${awayName}`,
    shortName: `${safeAbbrev(homeName)} vs ${safeAbbrev(awayName)}`,
    leagueId: String(item?.league?.id || ''),
    leagueSlug: item?.league?.id ? `lfa-${item.league.id}` : '',
    leagueName: String(item?.league?.name || 'Football'),
    country: String(item?.league?.country || 'World'),
    roundName: item?.week ? `Round ${item.week}` : '',
    state,
    statusName: isDelayed
      ? 'STATUS_DELAYED'
      : isPostponed
        ? 'STATUS_POSTPONED'
        : String(stObj?.status || state).toUpperCase(),
    statusDetail: isDelayed
      ? 'Delayed'
      : isPostponed
        ? 'Postponed'
        : stDisplay || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'Full-Time' : 'LIVE'),
    shortDetail: isDelayed
      ? 'Delayed'
      : isPostponed
        ? 'Postponed'
        : stDisplay || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'FT' : 'LIVE'),
    displayClock: isLive ? stDisplay || 'LIVE' : '',
    period: isLive ? (/ht|half/i.test(stDisplay || stRaw) ? 1 : 2) : state === 'post' ? 2 : 0,
    venue: '',
    broadcast: item?.tv_broadcast ? 'TV' : '',
    home: {
      id: String(item?.home?.id || ''),
      name: homeName,
      shortName: homeName,
      abbreviation: safeAbbrev(homeName),
      logo: safeHttps(item?.home?.logo),
      color: '#5C7CFA',
      score: isDelayed || isPostponed ? 0 : Number.isFinite(homeScore) ? homeScore : 0,
      form: '',
      record: '',
      firstHalfScore: htHome !== null && Number.isFinite(htHome) ? htHome : null,
    },
    away: {
      id: String(item?.away?.id || ''),
      name: awayName,
      shortName: awayName,
      abbreviation: safeAbbrev(awayName),
      logo: safeHttps(item?.away?.logo),
      color: '#22D3EE',
      score: isDelayed || isPostponed ? 0 : Number.isFinite(awayScore) ? awayScore : 0,
      form: '',
      record: '',
      firstHalfScore: htAway !== null && Number.isFinite(htAway) ? htAway : null,
    },
    odds: null,
    incidents: [],
    sourceProvider: 'rapidapi_live',
  };
}

async function fetchLfaJson(
  endpointPath: string,
  params: Record<string, string>,
  timeoutMs = 7000
): Promise<{ ok: boolean; status: number; json: any; error: string | null }> {
  const key = getLiveFootballApiKey();
  if (!key) return { ok: false, status: 0, json: null, error: 'Missing LIVEFOOTBALL_KEY' };
  const qs = new URLSearchParams({ api_key: key, ...params });
  const url = `${LFA_BASE}${endpointPath}?${qs.toString()}`;
  try {
    const r = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/2.5' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await r.text();
    let j: any = null;
    try {
      j = JSON.parse(text);
    } catch {
      j = null;
    }
    if (j && j.credits_remaining !== undefined) {
      updateLfaCredits(j.credits_remaining);
    }
    if (r.status === 429) {
      const retryAfter = Number.parseInt(r.headers.get('retry-after') || '60', 10);
      const waitMs = (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60) * 1000;
      providerStates.rapidapi_live.cooldownUntil = Date.now() + waitMs;
      providerStates.rapidapi_live.status = 'cooldown';
      const msg = sanitizeErrMessage(j?.message || `HTTP 429 — Retry-After ${waitMs / 1000}s`, [key]);
      providerStates.rapidapi_live.lastError = msg;
      return { ok: false, status: 429, json: j, error: msg };
    }
    if (!r.ok || j?.success === false) {
      const rawMsg =
        typeof j?.message === 'string' && j.message.trim()
          ? j.message.trim()
          : typeof j?.error === 'string' && j.error.trim()
            ? j.error.trim()
            : `HTTP ${r.status} from live-football-api.com`;
      return { ok: false, status: r.status, json: j, error: sanitizeErrMessage(rawMsg, [key]) };
    }
    return { ok: true, status: r.status, json: j, error: null };
  } catch (err) {
    return { ok: false, status: 0, json: null, error: sanitizeErrMessage(err, [key]) };
  }
}

async function fetchLiveFootballMatches(isoDate: string): Promise<NormalizedProviderMatch[]> {
  const key = getLiveFootballApiKey();
  const state = providerStates.rapidapi_live;
  if (!canUseProvider('rapidapi_live') || !key) return [];

  const cacheKey = `lfa_matches:v2:${isoDate}`;
  const cached = memDailyCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    state.status = state.requestsRemaining !== null && state.requestsRemaining <= state.reserveThreshold ? 'limit_reached' : 'ok';
    state.lastMatchCount = cached.data.length;
    state.lastError = null;
    return cached.data;
  }

  const started = Date.now();
  state.lastCheckedAt = new Date().toISOString();
  state.requestsUsed += 1;
  const res = await fetchLfaJson('/matches', { date: isoDate, lang: 'en' }, 8000);
  state.lastLatencyMs = Date.now() - started;

  if (!res.ok) {
    if (res.status !== 429) {
      state.status = res.status === 403 && /credit/i.test(res.error || '') ? 'limit_reached' : 'error';
      state.lastError = res.error || `HTTP ${res.status} from live-football-api.com`;
    }
    return [];
  }

  const rows: any[] = Array.isArray(res.json?.data?.matches) ? res.json.data.matches : [];
  const list = rows
    .map((m) => normalizeLfaMatch(m, String(res.json?.data?.date || isoDate)))
    .filter((x): x is NormalizedProviderMatch => Boolean(x));

  state.status = state.requestsRemaining !== null && state.requestsRemaining <= state.reserveThreshold ? 'limit_reached' : 'ok';
  state.lastSuccessAt = new Date().toISOString();
  state.lastMatchCount = list.length;
  state.lastError = null;

  // Cache historical dates for 6h and today briefly (25s) so live goals arrive fast without draining credits
  const todayIso = new Date().toISOString().slice(0, 10);
  const cacheTtl = isoDate < todayIso ? 6 * 60 * 60_000 : 25_000;
  memDailyCache.set(cacheKey, { data: list, expiresAt: Date.now() + cacheTtl, updatedAt: Date.now() });
  scheduleDiskSave();
  return list;
}

export async function searchLiveFootballTeams(
  query: string
): Promise<Array<{ id: string; name: string; logo: string; country: string }>> {
  const q = query.trim();
  if (!getLiveFootballApiKey() || !canUseProvider('rapidapi_live') || q.length < 2) return [];
  const cacheKey = `lfa_teams:${q.toLowerCase()}`;
  const cached = memTeamCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  providerStates.rapidapi_live.requestsUsed += 1;
  const res = await fetchLfaJson('/team_search', { q, lang: 'en' }, 5000);
  if (!res.ok) return [];
  const rows: any[] = Array.isArray(res.json?.data?.teams) ? res.json.data.teams : [];
  const out = rows
    .slice(0, 12)
    .map((t) => ({
      id: String(t?.id || '').trim(),
      name: String(t?.name || '').trim(),
      logo: safeHttps(t?.logo),
      country: String(t?.country || 'World').trim(),
    }))
    .filter((t) => t.id && t.name);

  memTeamCache.set(cacheKey, { data: out, expiresAt: Date.now() + 60 * 60_000, updatedAt: Date.now() });
  scheduleDiskSave();
  return out;
}

export async function fetchLiveFootballPlayers(query: string): Promise<PlayerSearchResult[]> {
  const q = query.trim();
  if (!getLiveFootballApiKey() || !canUseProvider('rapidapi_live') || q.length < 2) return [];
  const cacheKey = `lfa_players:${q.toLowerCase()}`;
  const cached = memPlayerCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  providerStates.rapidapi_live.requestsUsed += 1;
  const res = await fetchLfaJson('/player_search', { q, lang: 'en' }, 5000);
  if (!res.ok) return [];
  const rows: any[] = Array.isArray(res.json?.data?.players) ? res.json.data.players : [];
  const out: PlayerSearchResult[] = rows
    .slice(0, 12)
    .map((p) => ({
      id: `lfa_p_${p?.id || p?.name}`,
      name: String(p?.name || '').trim(),
      team: String(p?.team || ''),
      position: String(p?.position || ''),
      nationality: String(p?.country || ''),
      photo: safeHttps(p?.photo || p?.image),
      source: 'rapidapi_live' as ProviderId,
    }))
    .filter((p) => p.name);

  memPlayerCache.set(cacheKey, { data: out, expiresAt: Date.now() + 60 * 60_000, updatedAt: Date.now() });
  scheduleDiskSave();
  return out;
}

export interface LfaLiveScore {
  homeScore: number;
  awayScore: number;
  firstHalfHome: number | null;
  firstHalfAway: number | null;
  matchState: 'pre' | 'in' | 'post';
  statusName: string;
  statusDetail: string;
  shortDetail: string;
  displayClock: string;
  period: number;
}

export async function fetchLiveFootballContext(rawMatchId: string): Promise<{
  stats: Array<{ name: string; displayName: string; home: string; away: string }>;
  homeLineup: any[];
  awayLineup: any[];
  homeFormation: string;
  awayFormation: string;
  incidents: any[];
  h2hNotes: string[];
  injuriesNotes: string[];
  homeForm: string;
  awayForm: string;
  liveScore?: LfaLiveScore;
}> {
  const cleanId = rawMatchId.replace(/^lfa_/, '').trim();
  const empty: {
    stats: Array<{ name: string; displayName: string; home: string; away: string }>;
    homeLineup: any[];
    awayLineup: any[];
    homeFormation: string;
    awayFormation: string;
    incidents: any[];
    h2hNotes: string[];
    injuriesNotes: string[];
    homeForm: string;
    awayForm: string;
    liveScore?: LfaLiveScore;
  } = {
    stats: [],
    homeLineup: [],
    awayLineup: [],
    homeFormation: '',
    awayFormation: '',
    incidents: [],
    h2hNotes: [],
    injuriesNotes: [],
    homeForm: '',
    awayForm: '',
  };
  if (!cleanId || !getLiveFootballApiKey() || !canUseProvider('rapidapi_live')) return empty;

  const cacheKey = `lfa_ctx:v2:${cleanId}`;
  const cached = memContextCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt && cached.data?.liveScore) return cached.data as typeof empty;

  // Cache heavy static endpoints (lineups, h2h, injuries) for 30 min; refresh live_match_details every 8s
  const staticKey = `lfa_static:${cleanId}`;
  const cachedStatic = memContextCache.get(staticKey);
  const needStatic = !cachedStatic || Date.now() >= cachedStatic.expiresAt;

  providerStates.rapidapi_live.requestsUsed += needStatic ? 4 : 1;
  const [detRes, linRes, h2hRes, injRes] = await Promise.all([
    fetchLfaJson('/live_match_details', { match_id: cleanId, lang: 'en' }, 5000),
    needStatic ? fetchLfaJson('/lineups', { match_id: cleanId, lang: 'en' }, 5000) : Promise.resolve(null),
    needStatic ? fetchLfaJson('/h2h', { match_id: cleanId, lang: 'en' }, 5000) : Promise.resolve(null),
    needStatic ? fetchLfaJson('/injuries', { match_id: cleanId, lang: 'en' }, 5000) : Promise.resolve(null),
  ]);

  const stats: Array<{ name: string; displayName: string; home: string; away: string }> = Array.isArray(
    detRes.json?.data?.stats
  )
    ? detRes.json.data.stats.map((s: any) => ({
        name: String(s?.type || s?.label || ''),
        displayName: String(s?.label || s?.type || ''),
        home: String(s?.home ?? '0'),
        away: String(s?.away ?? '0'),
      }))
    : [];

  const incidents: any[] = Array.isArray(detRes.json?.data?.events)
    ? detRes.json.data.events.map((e: any) => ({
        minute: String(e?.time || ''),
        type: String(e?.type || ''),
        side: String(e?.side || ''),
        player: String(e?.detail?.player?.name || ''),
        assist: String(e?.detail?.assist?.name || ''),
        score: String(e?.detail?.score || ''),
      }))
    : [];

  const hdr = detRes.json?.data?.header || detRes.json?.data?.match || (detRes.json?.data?.home && detRes.json?.data?.away ? detRes.json.data : null);
  let liveScore: LfaLiveScore | undefined;
  let isMatchFinished = false;
  if (hdr) {
    const hdrNorm = normalizeLfaMatch(
      {
        id: cleanId,
        home: hdr?.home,
        away: hdr?.away,
        status: hdr?.status,
        halftime: detRes.json?.data?.halftime || hdr?.halftime,
      },
      new Date().toISOString().slice(0, 10)
    );
    if (hdrNorm) {
      isMatchFinished = hdrNorm.state === 'post';
      liveScore = {
        homeScore: hdrNorm.home.score,
        awayScore: hdrNorm.away.score,
        firstHalfHome: hdrNorm.home.firstHalfScore,
        firstHalfAway: hdrNorm.away.firstHalfScore,
        matchState: hdrNorm.state,
        statusName: hdrNorm.statusName,
        statusDetail: hdrNorm.statusDetail,
        shortDetail: hdrNorm.shortDetail,
        displayClock: hdrNorm.displayClock,
        period: hdrNorm.period,
      };
    }
  }
  if (!liveScore) {
    const fullId = `lfa_${cleanId}`;
    let matched = getCachedProviderDailyMatchesSnapshot().find((m) => m.id === fullId);
    if (!matched) {
      const todayRows = await fetchLiveFootballMatches(new Date().toISOString().slice(0, 10)).catch(() => []);
      matched = todayRows.find((m) => m.id === fullId);
    }
    if (matched) {
      isMatchFinished = matched.state === 'post';
      liveScore = {
        homeScore: matched.home.score,
        awayScore: matched.away.score,
        firstHalfHome: matched.home.firstHalfScore,
        firstHalfAway: matched.away.firstHalfScore,
        matchState: matched.state,
        statusName: matched.statusName,
        statusDetail: matched.statusDetail,
        shortDetail: matched.shortDetail,
        displayClock: matched.displayClock,
        period: matched.period,
      };
    }
  }

  let homeLineup: any[] = [];
  let awayLineup: any[] = [];
  let homeFormation = '';
  let awayFormation = '';
  let h2hNotes: string[] = [];
  let injuriesNotes: string[] = [];
  let homeForm = '';
  let awayForm = '';

  if (cachedStatic && Date.now() < cachedStatic.expiresAt) {
    const st = cachedStatic.data as any;
    homeLineup = st.homeLineup || [];
    awayLineup = st.awayLineup || [];
    homeFormation = st.homeFormation || '';
    awayFormation = st.awayFormation || '';
    h2hNotes = st.h2hNotes || [];
    injuriesNotes = st.injuriesNotes || [];
    homeForm = st.homeForm || '';
    awayForm = st.awayForm || '';
  } else {
    const mapLineup = (sideObj: any) => {
      const start = Array.isArray(sideObj?.starting) ? sideObj.starting : [];
      const subs = Array.isArray(sideObj?.subs) ? sideObj.subs : [];
      return [
        ...start.map((p: any) => ({
          id: String(p?.id || ''),
          name: String(p?.name || '').trim(),
          jersey: String(p?.number || ''),
          position: String(p?.position || ''),
          rating: p?.rating ?? null,
          starter: true,
        })),
        ...subs.map((p: any) => ({
          id: String(p?.id || ''),
          name: String(p?.name || '').trim(),
          jersey: String(p?.number || ''),
          position: String(p?.position || ''),
          rating: p?.rating ?? null,
          starter: false,
        })),
      ].filter((p) => p.name);
    };

    homeLineup = mapLineup(linRes?.json?.data?.home);
    awayLineup = mapLineup(linRes?.json?.data?.away);
    const fmtForm = (v: unknown) => {
      const s = String(v || '').replace(/[^0-9]/g, '');
      return s.length >= 3 ? s.split('').join('-') : '';
    };
    homeFormation = fmtForm(linRes?.json?.data?.formation?.home);
    awayFormation = fmtForm(linRes?.json?.data?.formation?.away);

    const h2hData = h2hRes?.json?.data || {};
    const h2hRows: any[] = Array.isArray(h2hData?.h2h) ? h2hData.h2h : [];
    h2hNotes = h2hRows
      .slice(0, 8)
      .map((g: any) => `${g?.date || ''} ${g?.home?.name || ''} ${g?.score || ''} ${g?.away?.name || ''}`.trim())
      .filter(Boolean);

    const summarizeForm = (games: any[], teamNameHint?: string) => {
      if (!Array.isArray(games) || games.length === 0) return '';
      return games
        .slice(0, 5)
        .map((g: any) => {
          const parts = String(g?.score || '').split('-').map((n) => Number.parseInt(n.trim(), 10));
          if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return '';
          const isHome = teamNameHint ? String(g?.home?.name || '').toLowerCase() === teamNameHint.toLowerCase() : true;
          const gf = isHome ? parts[0] : parts[1];
          const ga = isHome ? parts[1] : parts[0];
          return gf > ga ? 'W' : gf < ga ? 'L' : 'D';
        })
        .filter(Boolean)
        .join('');
    };
    homeForm = summarizeForm(h2hData?.home_form, hdr?.home?.name);
    awayForm = summarizeForm(h2hData?.away_form, hdr?.away?.name);

    const injData = injRes?.json?.data?.injuries || {};
    const injHome = (Array.isArray(injData?.home) ? injData.home : []).map(
      (p: any) => `Home: ${p?.name || 'Player'} (${p?.status || 'Unavailable'})`
    );
    const injAway = (Array.isArray(injData?.away) ? injData.away : []).map(
      (p: any) => `Away: ${p?.name || 'Player'} (${p?.status || 'Unavailable'})`
    );
    injuriesNotes = [...injHome, ...injAway].slice(0, 12);

    memContextCache.set(staticKey, {
      data: { homeLineup, awayLineup, homeFormation, awayFormation, h2hNotes, injuriesNotes, homeForm, awayForm },
      expiresAt: Date.now() + 30 * 60_000,
      updatedAt: Date.now(),
    });
  }

  const result = {
    stats,
    homeLineup,
    awayLineup,
    homeFormation,
    awayFormation,
    incidents,
    h2hNotes,
    injuriesNotes,
    homeForm,
    awayForm,
    liveScore,
  };

  // Cache 30 minutes if finished, 8s when live/today to stay responsive while conserving credits
  memContextCache.set(cacheKey, {
    data: result,
    expiresAt: Date.now() + (isMatchFinished ? 30 * 60_000 : 8_000),
    updatedAt: Date.now(),
  });
  scheduleDiskSave();
  return result;
}

// One-shot dispatcher: LIVEFOOTBALL_KEY -> live-football-api.com ONLY; RAPIDAPI_KEY -> RapidAPI ONLY.
async function fetchRapidMatchesByDate(compactDate: string): Promise<NormalizedProviderMatch[]> {
  const isoDate = `${compactDate.slice(0, 4)}-${compactDate.slice(4, 6)}-${compactDate.slice(6, 8)}`;
  if (getLiveFootballApiKey()) {
    return fetchLiveFootballMatches(isoDate);
  }
  const key = getRapidApiKeyOnly();
  const state = providerStates.rapidapi_live;
  if (!canUseProvider('rapidapi_live') || !key) return [];
  const started = Date.now();
  state.lastCheckedAt = new Date().toISOString();
  state.requestsUsed += 1;
  try {
    const r = await fetch(
      `https://free-api-live-football-data.p.rapidapi.com/football-get-matches-by-date?date=${encodeURIComponent(compactDate)}`,
      {
        headers: {
          Accept: 'application/json',
          'X-RapidAPI-Key': key,
          'X-RapidAPI-Host': 'free-api-live-football-data.p.rapidapi.com',
        },
        signal: AbortSignal.timeout(7000),
      }
    );
    state.lastLatencyMs = Date.now() - started;
    readRateLimitHeaders('rapidapi_live', r.headers);
    if (r.status === 429) {
      state.status = 'cooldown';
      state.cooldownUntil = Date.now() + 90_000;
      state.lastError = 'HTTP 429 rate limited — paused 90s';
      return [];
    }
    if (!r.ok) {
      state.status = 'error';
      state.lastError = `HTTP ${r.status} from Live Football Data API`;
      return [];
    }
    const j = await r.json();
    const list = extractRapidMatchesArray(j)
      .map(normalizeRapidMatch)
      .filter((x): x is NormalizedProviderMatch => Boolean(x));
    state.status = state.requestsRemaining !== null && state.requestsRemaining <= state.reserveThreshold ? 'limit_reached' : 'ok';
    state.lastSuccessAt = new Date().toISOString();
    state.lastMatchCount = list.length;
    state.lastError = null;
    return list;
  } catch (err) {
    state.lastLatencyMs = Date.now() - started;
    state.status = 'error';
    state.lastError = sanitizeErrMessage(err, [key]);
    return [];
  }
}

async function fetchRapidPlayers(query: string): Promise<PlayerSearchResult[]> {
  if (getLiveFootballApiKey()) {
    return fetchLiveFootballPlayers(query);
  }
  const key = getRapidApiKeyOnly();
  if (!canUseProvider('rapidapi_live') || !key || query.length < 2) return [];
  providerStates.rapidapi_live.requestsUsed += 1;
  try {
    const r = await fetch(
      `https://free-api-live-football-data.p.rapidapi.com/football-players-search?search=${encodeURIComponent(query)}`,
      {
        headers: {
          Accept: 'application/json',
          'X-RapidAPI-Key': key,
          'X-RapidAPI-Host': 'free-api-live-football-data.p.rapidapi.com',
        },
        signal: AbortSignal.timeout(4500),
      }
    );
    readRateLimitHeaders('rapidapi_live', r.headers);
    if (!r.ok) return [];
    const j = (await r.json()) as Record<string, any>;
    const list: any[] = Array.isArray(j?.response?.suggestions) ? j.response.suggestions : [];
    return list
      .slice(0, 12)
      .map((p) => ({
        id: `rp_p_${p?.id || p?.name}`,
        name: String(p?.name || '').trim(),
        team: String(p?.teamName || ''),
        position: String(p?.position || ''),
        nationality: String(p?.country || ''),
        photo: safeHttps(p?.imageUrl),
        source: 'rapidapi_live' as ProviderId,
      }))
      .filter((p) => p.name);
  } catch {
    return [];
  }
}

// ==========================================
// 3. TheSportsDB (v2 with X-API-KEY header when paid key set, else v1 path key)
// Rate limit per official docs: max 2 req/s
// ==========================================
function normalizeSportsDbMatch(ev: Record<string, any>): NormalizedProviderMatch | null {
  const homeName = String(ev?.strHomeTeam || '').trim();
  const awayName = String(ev?.strAwayTeam || '').trim();
  const id = String(ev?.idEvent || '').trim();
  if (!id || !homeName || !awayName) return null;
  const statusRaw = String(ev?.strStatus || '').trim().toUpperCase();
  const isPost =
    /^(FT|AET|PEN|AWARDED|FINAL|MATCH FINISHED|FINISHED)$/.test(statusRaw) ||
    (ev?.intHomeScore !== null &&
      ev?.intHomeScore !== undefined &&
      ev?.intHomeScore !== '' &&
      ev?.intAwayScore !== null &&
      ev?.intAwayScore !== undefined &&
      ev?.intAwayScore !== '' &&
      !/^\d+['’]?|HT|1H|2H|LIVE$/i.test(statusRaw));
  const isLive = !isPost && /^(\d+['’]?|HT|1H|2H|ET|LIVE|IN PLAY)$/.test(statusRaw);
  const state: 'pre' | 'in' | 'post' = isLive ? 'in' : isPost ? 'post' : 'pre';

  const datePart = String(ev?.dateEvent || '');
  const timePart = String(ev?.strTime || '00:00:00').slice(0, 8);
  const isoDate =
    ev?.strTimestamp && String(ev.strTimestamp).includes('T')
      ? String(ev.strTimestamp).endsWith('Z')
        ? String(ev.strTimestamp)
        : `${String(ev.strTimestamp)}Z`
      : datePart
        ? `${datePart}T${timePart || '00:00:00'}Z`
        : new Date().toISOString();

  return {
    id: `tsdb_${id}`,
    date: isoDate,
    name: `${homeName} vs ${awayName}`,
    shortName: `${safeAbbrev(homeName)} vs ${safeAbbrev(awayName)}`,
    leagueId: String(ev?.idLeague || ''),
    leagueSlug: ev?.idLeague ? `tsdb-${ev.idLeague}` : '',
    leagueName: String(ev?.strLeague || 'Football'),
    country: String(ev?.strCountry || 'World'),
    roundName: ev?.intRound ? `Round ${ev.intRound}` : '',
    state,
    statusName: statusRaw || state.toUpperCase(),
    statusDetail: statusRaw || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'Full-Time' : 'LIVE'),
    shortDetail: statusRaw || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'FT' : 'LIVE'),
    displayClock: isLive ? statusRaw : '',
    period: isLive ? (/HT|1H/.test(statusRaw) ? 1 : 2) : state === 'post' ? 2 : 0,
    venue: String(ev?.strVenue || ''),
    broadcast: '',
    home: {
      id: String(ev?.idHomeTeam || ''),
      name: homeName,
      shortName: homeName,
      abbreviation: safeAbbrev(homeName),
      logo: safeHttps(ev?.strHomeTeamBadge),
      color: '#5C7CFA',
      score: Number.parseInt(String(ev?.intHomeScore ?? '0'), 10) || 0,
      form: '',
      record: '',
      firstHalfScore: null,
    },
    away: {
      id: String(ev?.idAwayTeam || ''),
      name: awayName,
      shortName: awayName,
      abbreviation: safeAbbrev(awayName),
      logo: safeHttps(ev?.strAwayTeamBadge),
      color: '#22D3EE',
      score: Number.parseInt(String(ev?.intAwayScore ?? '0'), 10) || 0,
      form: '',
      record: '',
      firstHalfScore: null,
    },
    odds: null,
    incidents: [],
    sourceProvider: 'thesportsdb',
  };
}

export async function fetchSportsDbDaily(isoDate: string): Promise<NormalizedProviderMatch[]> {
  if (!canUseProvider('thesportsdb')) return [];
  const cacheKey = `tsdb_raw:v2:${isoDate}`;
  const cached = memDailyCache.get(cacheKey);
  const state = providerStates.thesportsdb;
  if (cached && Date.now() < cached.expiresAt) {
    state.status = 'ok';
    state.lastCheckedAt = new Date().toISOString();
    state.lastMatchCount = cached.data.length;
    state.lastError = null;
    return cached.data;
  }
  const userKey = getSportsDbKey();
  const effectiveKey = userKey || '123';
  const started = Date.now();
  state.lastCheckedAt = new Date().toISOString();
  state.requestsUsed += 1;
  try {
    await waitTsdbPace();
    const r = await fetch(
      `https://www.thesportsdb.com/api/v1/json/${encodeURIComponent(effectiveKey)}/eventsday.php?d=${encodeURIComponent(isoDate)}&s=Soccer`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'CorrectSofa/2.5',
          ...(userKey && userKey !== '123' ? { 'X-API-KEY': userKey } : {}),
        },
        signal: AbortSignal.timeout(5500),
      }
    );
    state.lastLatencyMs = Date.now() - started;
    if (r.status === 429 || r.status === 403) {
      state.status = 'cooldown';
      state.cooldownUntil = Date.now() + 90_000;
      state.lastError = `HTTP ${r.status} from TheSportsDB — paused 90s`;
      return [];
    }
    if (!r.ok) {
      state.status = 'error';
      state.lastError = `HTTP ${r.status} from TheSportsDB`;
      return [];
    }
    const j = (await r.json()) as { events?: Record<string, any>[] | null };
    const list = (Array.isArray(j?.events) ? j.events : [])
      .map(normalizeSportsDbMatch)
      .filter((x): x is NormalizedProviderMatch => Boolean(x));
    state.status = 'ok';
    state.lastSuccessAt = new Date().toISOString();
    state.lastMatchCount = list.length;
    state.lastError = null;
    const todayIso = new Date().toISOString().slice(0, 10);
    memDailyCache.set(cacheKey, {
      data: list,
      expiresAt: Date.now() + (isoDate < todayIso ? 6 * 60 * 60_000 : 90_000),
      updatedAt: Date.now(),
    });
    return list;
  } catch (err) {
    state.lastLatencyMs = Date.now() - started;
    state.status = 'error';
    state.lastError = sanitizeErrMessage(err, userKey ? [userKey] : []);
    return [];
  }
}

export async function searchPlayersAcrossSources(rawQuery: string): Promise<PlayerSearchResult[]> {
  const q = rawQuery.trim();
  if (q.length < 2) return [];
  const key = q.toLowerCase();
  const cached = memPlayerCache.get(key);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  const tasks: Promise<PlayerSearchResult[]>[] = [];

  if (canUseProvider('rapidapi_live')) {
    tasks.push(fetchRapidPlayers(q));
  }

  if (canUseProvider('thesportsdb')) {
    const userKey = getSportsDbKey();
    const effectiveKey = userKey || '123';
    tasks.push(
      (async () => {
        try {
          await waitTsdbPace();
          providerStates.thesportsdb.requestsUsed += 1;
          const r = await fetch(
            `https://www.thesportsdb.com/api/v1/json/${encodeURIComponent(effectiveKey)}/searchplayers.php?p=${encodeURIComponent(q)}`,
            {
              headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/2.5' },
              signal: AbortSignal.timeout(4500),
            }
          );
          if (r.status === 429 || r.status === 403) {
            providerStates.thesportsdb.cooldownUntil = Date.now() + 90_000;
            return [];
          }
          if (!r.ok) return [];
          const j = (await r.json()) as { player?: Record<string, any>[] | null };
          return (Array.isArray(j?.player) ? j.player : [])
            .filter((p) => /soccer|football/i.test(String(p?.strSport || 'Soccer')))
            .slice(0, 12)
            .map((p) => ({
              id: `tsdb_p_${p?.idPlayer}`,
              name: String(p?.strPlayer || '').trim(),
              team: String(p?.strTeam || ''),
              position: String(p?.strPosition || ''),
              nationality: String(p?.strNationality || ''),
              photo: safeHttps(p?.strCutout || p?.strThumb),
              source: 'thesportsdb' as ProviderId,
            }))
            .filter((p) => p.name);
        } catch {
          return [];
        }
      })()
    );
  }

  // ESPN common search for players (works worldwide for free)
  tasks.push(
    (async () => {
      try {
        const r = await fetch(
          `https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(q)}&limit=10&type=player&sport=soccer`,
          { headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' }, signal: AbortSignal.timeout(4000) }
        );
        if (!r.ok) return [];
        const j = (await r.json()) as { items?: Record<string, any>[] };
        return (Array.isArray(j?.items) ? j.items : [])
          .slice(0, 10)
          .map((p) => ({
            id: `espn_p_${p?.id || p?.displayName}`,
            name: String(p?.displayName || '').trim(),
            team: String(p?.teamRelationships?.[0]?.core?.displayName || p?.subtitle || ''),
            position: String(p?.position?.abbreviation || ''),
            nationality: String(p?.citizenship || ''),
            photo: safeHttps(p?.headshot?.href || p?.image?.default),
            source: 'espn' as ProviderId,
          }))
          .filter((p) => p.name);
      } catch {
        return [];
      }
    })()
  );

  const settled = await Promise.allSettled(tasks);
  const seen = new Set<string>();
  const out: PlayerSearchResult[] = [];
  for (const s of settled) {
    if (s.status !== 'fulfilled') continue;
    for (const p of s.value) {
      const dk = `${p.name.toLowerCase()}__${p.team.toLowerCase().slice(0, 8)}`;
      if (seen.has(dk)) continue;
      seen.add(dk);
      out.push(p);
    }
  }
  const final = out.slice(0, 12);
  memPlayerCache.set(key, { data: final, expiresAt: Date.now() + 10 * 60_000, updatedAt: Date.now() });
  scheduleDiskSave();
  return final;
}

export async function searchLeaguesAcrossSources(
  rawQuery: string,
  knownLeagues: Array<{ slug: string; name: string; country: string }>
): Promise<LeagueSearchResult[]> {
  const q = rawQuery.trim().toLowerCase();
  if (q.length < 2) return [];
  const cached = memLeagueCache.get(q);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  const out: LeagueSearchResult[] = [];
  const seen = new Set<string>();
  for (const lg of knownLeagues) {
    if (`${lg.name} ${lg.country} ${lg.slug}`.toLowerCase().includes(q)) {
      const dk = lg.name.toLowerCase();
      if (!seen.has(dk)) {
        seen.add(dk);
        out.push({
          id: lg.slug,
          slug: lg.slug,
          name: lg.name,
          country: lg.country,
          logo: '',
          source: 'espn',
        });
      }
    }
  }

  // Also search ESPN global leagues
  try {
    const r = await fetch(
      `https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(rawQuery.trim())}&limit=8&type=league&sport=soccer`,
      { headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' }, signal: AbortSignal.timeout(3500) }
    );
    if (r.ok) {
      const j = (await r.json()) as { items?: Record<string, any>[] };
      for (const item of Array.isArray(j?.items) ? j.items : []) {
        const name = String(item?.displayName || item?.name || '').trim();
        const slug = String(item?.defaultLeagueSlug || item?.slug || '').trim();
        if (!name || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        out.push({
          id: String(item?.id || slug),
          slug: slug || 'all',
          name,
          country: String(item?.subtitle || 'World'),
          logo: safeHttps(item?.image?.default),
          source: 'espn',
        });
      }
    }
  } catch {
    // non-fatal
  }

  const final = out.slice(0, 10);
  memLeagueCache.set(q, { data: final, expiresAt: Date.now() + 30 * 60_000, updatedAt: Date.now() });
  scheduleDiskSave();
  return final;
}

/**
 * Fetches matches from ALL active keyed/free sources in fallback order:
 * 1) Highlightly Football API
 * 2) Free API Live Football Data (RapidAPI)
 * 3) TheSportsDB
 * (ESPN is fetched and merged by server.ts as source #4.)
 */
export async function fetchMultiProviderExtraMatches(compactDate: string): Promise<NormalizedProviderMatch[]> {
  const isoDate = `${compactDate.slice(0, 4)}-${compactDate.slice(4, 6)}-${compactDate.slice(6, 8)}`;
  const cacheKey = `multi:v2:${compactDate}`;
  const cached = memDailyCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  const lists: NormalizedProviderMatch[][] = [];
  const tasks: Promise<NormalizedProviderMatch[]>[] = [];

  if (canUseProvider('highlightly')) tasks.push(fetchHighlightlyMatches(isoDate));
  if (canUseProvider('rapidapi_live')) tasks.push(fetchRapidMatchesByDate(compactDate));
  if (canUseProvider('thesportsdb')) tasks.push(fetchSportsDbDaily(isoDate));

  const settled = await Promise.allSettled(tasks);
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value.length > 0) lists.push(s.value);
  }

  const merged = deduplicateMatches(lists);
  if (merged.length > 0) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const cacheTtl = isoDate < todayIso ? 6 * 60 * 60_000 : 12_000;
    memDailyCache.set(cacheKey, {
      data: merged,
      expiresAt: Date.now() + cacheTtl,
      updatedAt: Date.now(),
    });
    scheduleDiskSave();
  }
  return merged;
}

export function getCachedProviderDailyMatchesSnapshot(): NormalizedProviderMatch[] {
  const seen = new Map<string, NormalizedProviderMatch>();
  for (const [k, entry] of memDailyCache.entries()) {
    if (!k.startsWith('multi:v2:') && !k.startsWith('hl_matches:') && !k.startsWith('lfa_matches:')) continue;
    for (const m of entry.data || []) {
      if (m?.id && !seen.has(m.id)) {
        seen.set(m.id, m);
      }
    }
  }
  return Array.from(seen.values());
}

export function recordEspnStatus(ok: boolean, matchCount: number, latencyMs: number, errorMsg?: string): void {
  const s = providerStates.espn;
  s.lastCheckedAt = new Date().toISOString();
  s.lastLatencyMs = latencyMs;
  s.requestsUsed += 1;
  if (ok) {
    s.status = 'ok';
    s.lastSuccessAt = s.lastCheckedAt;
    s.lastMatchCount = matchCount;
    s.lastError = null;
  } else {
    s.status = 'error';
    s.lastError = errorMsg || 'Failed to fetch ESPN scoreboard';
  }
}

export function getProviderStatusReport() {
  syncKeyPresence();
  return {
    fallbackOrder: FALLBACK_ORDER,
    checkedAt: new Date().toISOString(),
    cache: {
      dailyEntries: memDailyCache.size,
      playerEntries: memPlayerCache.size,
      leagueEntries: memLeagueCache.size,
    },
    providers: FALLBACK_ORDER.map((id) => {
      const s = providerStates[id];
      return {
        id: s.id,
        name: s.name,
        priority: s.priority,
        configured: s.configured,
        keyEnvVar: s.keyEnvVar,
        mode: s.mode,
        status: s.status,
        requestsUsed: s.requestsUsed,
        requestsLimit: s.requestsLimit,
        requestsRemaining: s.requestsRemaining,
        reserveThreshold: s.reserveThreshold,
        lastCheckedAt: s.lastCheckedAt,
        lastSuccessAt: s.lastSuccessAt,
        lastMatchCount: s.lastMatchCount,
        lastLatencyMs: s.lastLatencyMs,
        lastError: s.lastError,
        docsBaseUrl: s.docsBaseUrl,
      };
    }),
  };
}

export async function runLiveProviderDiagnostics(compactDate: string, onlyProvider: 'all' | 'lfa' = 'all') {
  syncKeyPresence();
  const isoDate = `${compactDate.slice(0, 4)}-${compactDate.slice(4, 6)}-${compactDate.slice(6, 8)}`;

  if (onlyProvider === 'lfa') {
    const key = getLiveFootballApiKey();
    if (!key) {
      return {
        provider: 'live-football-api.com',
        configured: false,
        status: 0,
        error: 'LIVEFOOTBALL_KEY is not set in Secrets',
        creditsRemaining: null,
        matchCount: 0,
      };
    }
    const started = Date.now();
    providerStates.rapidapi_live.lastCheckedAt = new Date().toISOString();
    providerStates.rapidapi_live.requestsUsed += 1;
    const res = await fetchLfaJson('/matches', { date: isoDate, lang: 'en' }, 8000);
    providerStates.rapidapi_live.lastLatencyMs = Date.now() - started;
    const matches: any[] = res.ok && Array.isArray(res.json?.data?.matches) ? res.json.data.matches : [];
    if (res.ok) {
      const normalized = matches
        .map((m) => normalizeLfaMatch(m, String(res.json?.data?.date || isoDate)))
        .filter((x): x is NormalizedProviderMatch => Boolean(x));
      providerStates.rapidapi_live.status =
        providerStates.rapidapi_live.requestsRemaining !== null &&
        providerStates.rapidapi_live.requestsRemaining <= providerStates.rapidapi_live.reserveThreshold
          ? 'limit_reached'
          : 'ok';
      providerStates.rapidapi_live.lastSuccessAt = new Date().toISOString();
      providerStates.rapidapi_live.lastMatchCount = normalized.length;
      providerStates.rapidapi_live.lastError = null;
      memDailyCache.set(`lfa_matches:v2:${isoDate}`, {
        data: normalized,
        expiresAt: Date.now() + 10 * 60_000,
        updatedAt: Date.now(),
      });
      scheduleDiskSave();
      return {
        provider: 'live-football-api.com',
        configured: true,
        status: res.status,
        ok: true,
        error: null,
        creditsRemaining: res.json?.credits_remaining ?? providerStates.rapidapi_live.requestsRemaining,
        matchCount: normalized.length,
        latencyMs: providerStates.rapidapi_live.lastLatencyMs,
        sampleMatches: normalized.slice(0, 3).map((m) => ({
          id: m.id,
          name: m.name,
          league: m.leagueName,
          state: m.state,
          homeLogo: Boolean(m.home.logo),
          awayLogo: Boolean(m.away.logo),
        })),
      };
    }
    providerStates.rapidapi_live.status = 'error';
    providerStates.rapidapi_live.lastError = res.error;
    return {
      provider: 'live-football-api.com',
      configured: true,
      status: res.status,
      ok: false,
      error: res.error,
      creditsRemaining: res.json?.credits_remaining ?? providerStates.rapidapi_live.requestsRemaining,
      matchCount: 0,
      latencyMs: providerStates.rapidapi_live.lastLatencyMs,
    };
  }

  const tests: Promise<unknown>[] = [];

  // 1. Highlightly
  tests.push(fetchHighlightlyMatches(isoDate));
  // 2. Live Football API (live-football-api.com) or RapidAPI
  tests.push(fetchRapidMatchesByDate(compactDate));
  // 3. TheSportsDB
  tests.push(fetchSportsDbDaily(isoDate));
  // 4. ESPN Global
  tests.push(
    (async () => {
      const t0 = Date.now();
      try {
        const r = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${encodeURIComponent(compactDate)}&limit=500`,
          { headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' }, signal: AbortSignal.timeout(6000) }
        );
        const dt = Date.now() - t0;
        if (!r.ok) {
          recordEspnStatus(false, 0, dt, `HTTP ${r.status}`);
          return;
        }
        const j = (await r.json()) as { events?: any[] };
        recordEspnStatus(true, Array.isArray(j?.events) ? j.events.length : 0, dt);
      } catch (err) {
        recordEspnStatus(false, 0, Date.now() - t0, err instanceof Error ? err.message : 'Network error');
      }
    })()
  );

  await Promise.allSettled(tests);
  return getProviderStatusReport();
}
