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

function getHighlightlyKey(): string {
  return (process.env.HIGHLIGHTLY_KEY || '').trim();
}
function getRapidApiKey(): string {
  return (process.env.LIVEFOOTBALL_KEY || process.env.RAPIDAPI_KEY || '').trim();
}
function getRapidApiKeyEnvName(): string {
  if ((process.env.LIVEFOOTBALL_KEY || '').trim()) return 'LIVEFOOTBALL_KEY';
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

  const rp = getRapidApiKey();
  const rpEnv = getRapidApiKeyEnvName();
  providerStates.rapidapi_live.keyEnvVar = rpEnv;
  providerStates.rapidapi_live.configured = Boolean(rp);
  providerStates.rapidapi_live.mode = rp ? 'live_key' : 'missing_key';
  if (!rp) {
    providerStates.rapidapi_live.status = 'unconfigured';
    providerStates.rapidapi_live.lastError = 'Add LIVEFOOTBALL_KEY or RAPIDAPI_KEY in Secrets to enable';
  } else if (providerStates.rapidapi_live.status === 'unconfigured') {
    providerStates.rapidapi_live.status = 'ok';
    providerStates.rapidapi_live.lastError = null;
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
let cacheSaveTimer: ReturnType<typeof setTimeout> | null = null;

function loadDiskCache(): void {
  try {
    if (!fs.existsSync(CACHE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) as {
      daily?: Record<string, CacheBucket<NormalizedProviderMatch[]>>;
      players?: Record<string, CacheBucket<PlayerSearchResult[]>>;
      leagues?: Record<string, CacheBucket<LeagueSearchResult[]>>;
    };
    const now = Date.now();
    if (raw.daily) {
      for (const [k, v] of Object.entries(raw.daily)) {
        if (v && Array.isArray(v.data) && now < v.expiresAt + 600_000) memDailyCache.set(k, v);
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
      const payload = {
        daily: Object.fromEntries(dailyEntries),
        players: Object.fromEntries(playerEntries),
        leagues: Object.fromEntries(leagueEntries),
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
  const state: 'pre' | 'in' | 'post' =
    /in progress|first half|second half|half time|live|extra time|penalties/.test(stateType)
      ? 'in'
      : /finished|ft|ended|aet|postponed|cancelled/.test(stateType)
        ? 'post'
        : 'pre';

  const currentScore = parseHighlightlyScore(item?.state?.score?.current || item?.score?.current);
  const htScore = parseHighlightlyScore(item?.state?.score?.halfTime || item?.score?.halfTime);
  const clock = String(item?.state?.clock ?? '');
  const isoDate = String(item?.date || item?.startTime || new Date().toISOString());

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
    statusName: stateType.toUpperCase() || state.toUpperCase(),
    statusDetail: String(item?.state?.description || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'FT' : 'LIVE')),
    shortDetail: clock ? `${clock}'` : state === 'pre' ? 'Scheduled' : state === 'post' ? 'FT' : 'LIVE',
    displayClock: clock ? `${clock}'` : '',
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
      score: currentScore ? currentScore[0] : 0,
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
      score: currentScore ? currentScore[1] : 0,
      form: '',
      record: '',
      firstHalfScore: htScore ? htScore[1] : null,
    },
    odds: null,
    incidents: [],
    sourceProvider: 'highlightly',
  };
}

let highlightlyMode: 'direct' | 'rapidapi' | null = null;

async function fetchHighlightlyRequest(path: string, key: string, timeoutMs: number): Promise<Response> {
  const order: Array<'direct' | 'rapidapi'> =
    highlightlyMode === 'rapidapi' ? ['rapidapi', 'direct'] : ['direct', 'rapidapi'];
  let lastRes: Response | null = null;
  for (const mode of order) {
    const url =
      mode === 'direct'
        ? `https://soccer.highlightly.net${path}`
        : `https://football-highlights-api.p.rapidapi.com${path}`;
    const headers: Record<string, string> =
      mode === 'direct'
        ? { Accept: 'application/json', 'x-rapidapi-key': key }
        : {
            Accept: 'application/json',
            'x-rapidapi-key': key,
            'x-rapidapi-host': 'football-highlights-api.p.rapidapi.com',
          };
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (r.ok) {
      highlightlyMode = mode;
      return r;
    }
    lastRes = r;
    if (r.status !== 401 && r.status !== 403) {
      return r;
    }
  }
  return lastRes!;
}

async function fetchHighlightlyMatches(isoDate: string): Promise<NormalizedProviderMatch[]> {
  const key = getHighlightlyKey();
  const state = providerStates.highlightly;
  if (!canUseProvider('highlightly') || !key) return [];
  const started = Date.now();
  state.lastCheckedAt = new Date().toISOString();
  state.requestsUsed += 1;
  try {
    const r = await fetchHighlightlyRequest(
      `/matches?date=${encodeURIComponent(isoDate)}&limit=100`,
      key,
      7000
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
    return normalized;
  } catch (err) {
    state.lastLatencyMs = Date.now() - started;
    state.status = 'error';
    state.lastError = sanitizeErrMessage(err, [key]);
    return [];
  }
}

export async function fetchHighlightlyContext(rawMatchId: string): Promise<{
  lineups?: { home: any[]; away: any[]; homeFormation?: string; awayFormation?: string };
  h2hNotes?: string[];
}> {
  const key = getHighlightlyKey();
  const cleanId = rawMatchId.replace(/^hl_/, '');
  if (!canUseProvider('highlightly') || !key || !/^\d+$/.test(cleanId)) return {};
  try {
    const r = await fetchHighlightlyRequest(`/lineups/${encodeURIComponent(cleanId)}`, key, 4500);
    readRateLimitHeaders('highlightly', r.headers);
    if (!r.ok) return {};
    const j = (await r.json()) as Record<string, any>;
    const mapList = (arr: any[], starter: boolean) =>
      (Array.isArray(arr) ? arr : []).map((p: any) => ({
        id: String(p?.id || ''),
        name: String(p?.name || p?.player?.name || '').trim(),
        jersey: String(p?.number || p?.shirtNumber || ''),
        position: String(p?.position || ''),
        starter,
      })).filter((p) => p.name);
    const home = [...mapList(j?.homeTeam?.initialLineup, true), ...mapList(j?.homeTeam?.substitutes, false)];
    const away = [...mapList(j?.awayTeam?.initialLineup, true), ...mapList(j?.awayTeam?.substitutes, false)];
    return {
      lineups: {
        home,
        away,
        homeFormation: String(j?.homeTeam?.formation || ''),
        awayFormation: String(j?.awayTeam?.formation || ''),
      },
    };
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

let liveFootballMode: 'rapidapi' | 'allsports' | 'apisports' | null = null;

function normalizeApiSportsMatch(item: Record<string, any>): NormalizedProviderMatch | null {
  const fx = item?.fixture || {};
  const id = String(fx?.id ?? '').trim();
  const homeName = String(item?.teams?.home?.name || '').trim();
  const awayName = String(item?.teams?.away?.name || '').trim();
  if (!id || !homeName || !awayName) return null;

  const shortSt = String(fx?.status?.short || '').toUpperCase();
  const isPost = /^(FT|AET|PEN|PST|CANC|ABD|AWD|WO)$/.test(shortSt);
  const isLive = !isPost && /^(1H|HT|2H|ET|BT|P|LIVE|INT)$/.test(shortSt);
  const state: 'pre' | 'in' | 'post' = isLive ? 'in' : isPost ? 'post' : 'pre';
  const elapsed = fx?.status?.elapsed;
  const displayClock = isLive ? (elapsed ? `${elapsed}'` : shortSt) : '';

  return {
    id: `rp_${id}`,
    date: String(fx?.date || new Date().toISOString()),
    name: `${homeName} vs ${awayName}`,
    shortName: `${safeAbbrev(homeName)} vs ${safeAbbrev(awayName)}`,
    leagueId: String(item?.league?.id || ''),
    leagueSlug: item?.league?.id ? `as3-${item.league.id}` : '',
    leagueName: String(item?.league?.name || 'Football'),
    country: String(item?.league?.country || 'World'),
    roundName: String(item?.league?.round || ''),
    state,
    statusName: shortSt || state.toUpperCase(),
    statusDetail: String(fx?.status?.long || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'Full-Time' : 'LIVE')),
    shortDetail: displayClock || shortSt || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'FT' : 'LIVE'),
    displayClock,
    period: isLive ? (shortSt === '1H' || shortSt === 'HT' ? 1 : 2) : state === 'post' ? 2 : 0,
    venue: String(fx?.venue?.name || ''),
    broadcast: '',
    home: {
      id: String(item?.teams?.home?.id || ''),
      name: homeName,
      shortName: homeName,
      abbreviation: safeAbbrev(homeName),
      logo: safeHttps(item?.teams?.home?.logo),
      color: '#5C7CFA',
      score: Number.isFinite(Number(item?.goals?.home)) ? Number(item.goals.home) : 0,
      form: '',
      record: '',
      firstHalfScore: Number.isFinite(Number(item?.score?.halftime?.home)) ? Number(item.score.halftime.home) : null,
    },
    away: {
      id: String(item?.teams?.away?.id || ''),
      name: awayName,
      shortName: awayName,
      abbreviation: safeAbbrev(awayName),
      logo: safeHttps(item?.teams?.away?.logo),
      color: '#22D3EE',
      score: Number.isFinite(Number(item?.goals?.away)) ? Number(item.goals.away) : 0,
      form: '',
      record: '',
      firstHalfScore: Number.isFinite(Number(item?.score?.halftime?.away)) ? Number(item.score.halftime.away) : null,
    },
    odds: null,
    incidents: [],
    sourceProvider: 'rapidapi_live',
  };
}

function normalizeAllSportsMatch(ev: Record<string, any>): NormalizedProviderMatch | null {
  const id = String(ev?.event_key || '').trim();
  const homeName = String(ev?.event_home_team || '').trim();
  const awayName = String(ev?.event_away_team || '').trim();
  if (!id || !homeName || !awayName) return null;

  const statusRaw = String(ev?.event_status || '').trim();
  const statusUp = statusRaw.toUpperCase();
  const isPost = /^(FINISHED|FT|AET|AFTER ET|AFTER PEN\.?|PENALTIES|POSTP\.?|CANCELLED|AWARDED)$/i.test(statusUp);
  const isLive = !isPost && (String(ev?.event_live || '0') === '1' || /^\d+['’+]?|HT|HALF TIME/i.test(statusUp));
  const state: 'pre' | 'in' | 'post' = isLive ? 'in' : isPost ? 'post' : 'pre';

  const scoreStr = String(ev?.event_final_result || ev?.event_ft_result || '').trim();
  const scoreParts = scoreStr.split('-').map((s) => Number.parseInt(s.trim(), 10));
  const homeScore = Number.isFinite(scoreParts[0]) ? scoreParts[0] : 0;
  const awayScore = Number.isFinite(scoreParts[1]) ? scoreParts[1] : 0;

  const htStr = String(ev?.event_halftime_result || '').trim();
  const htParts = htStr.split('-').map((s) => Number.parseInt(s.trim(), 10));
  const htHome = Number.isFinite(htParts[0]) ? htParts[0] : null;
  const htAway = Number.isFinite(htParts[1]) ? htParts[1] : null;

  const dStr = String(ev?.event_date || '');
  const tStr = String(ev?.event_time || '00:00').slice(0, 5);
  const isoDate = dStr ? `${dStr}T${tStr}:00Z` : new Date().toISOString();

  return {
    id: `rp_${id}`,
    date: isoDate,
    name: `${homeName} vs ${awayName}`,
    shortName: `${safeAbbrev(homeName)} vs ${safeAbbrev(awayName)}`,
    leagueId: String(ev?.league_key || ''),
    leagueSlug: ev?.league_key ? `as-${ev.league_key}` : '',
    leagueName: String(ev?.league_name || 'Football'),
    country: String(ev?.country_name || 'World'),
    roundName: String(ev?.league_round || ''),
    state,
    statusName: statusRaw || state.toUpperCase(),
    statusDetail: statusRaw || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'Full-Time' : 'LIVE'),
    shortDetail: statusRaw || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'FT' : 'LIVE'),
    displayClock: isLive ? statusRaw : '',
    period: isLive ? (/HT|HALF/i.test(statusUp) ? 1 : 2) : state === 'post' ? 2 : 0,
    venue: String(ev?.event_stadium || ''),
    broadcast: '',
    home: {
      id: String(ev?.home_team_key || ''),
      name: homeName,
      shortName: homeName,
      abbreviation: safeAbbrev(homeName),
      logo: safeHttps(ev?.home_team_logo),
      color: '#5C7CFA',
      score: homeScore,
      form: '',
      record: '',
      firstHalfScore: htHome,
    },
    away: {
      id: String(ev?.away_team_key || ''),
      name: awayName,
      shortName: awayName,
      abbreviation: safeAbbrev(awayName),
      logo: safeHttps(ev?.away_team_logo),
      color: '#22D3EE',
      score: awayScore,
      form: '',
      record: '',
      firstHalfScore: htAway,
    },
    odds: null,
    incidents: [],
    sourceProvider: 'rapidapi_live',
  };
}

async function fetchRapidMatchesByDate(compactDate: string): Promise<NormalizedProviderMatch[]> {
  const key = getRapidApiKey();
  const state = providerStates.rapidapi_live;
  if (!canUseProvider('rapidapi_live') || !key) return [];
  const isoDate = `${compactDate.slice(0, 4)}-${compactDate.slice(4, 6)}-${compactDate.slice(6, 8)}`;
  const started = Date.now();
  state.lastCheckedAt = new Date().toISOString();
  state.requestsUsed += 1;

  // Auto-detect official provider format from key shape
  const looksLikeHexKey = /^[0-9a-f]{24,80}$/i.test(key);
  const baseOrder: Array<'rapidapi' | 'allsports' | 'apisports'> = looksLikeHexKey
    ? ['allsports', 'apisports', 'rapidapi']
    : ['rapidapi', 'apisports', 'allsports'];
  const order: Array<'rapidapi' | 'allsports' | 'apisports'> = liveFootballMode
    ? [liveFootballMode, ...baseOrder.filter((m) => m !== liveFootballMode)]
    : baseOrder;

  const errors: string[] = [];
  for (const mode of order) {
    try {
      if (mode === 'allsports') {
        const r = await fetch(
          `https://apiv2.allsportsapi.com/football/?met=Fixtures&APIkey=${encodeURIComponent(key)}&from=${encodeURIComponent(isoDate)}&to=${encodeURIComponent(isoDate)}`,
          {
            headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/2.5' },
            signal: AbortSignal.timeout(7000),
          }
        );
        state.lastLatencyMs = Date.now() - started;
        if (r.status === 429) {
          state.status = 'cooldown';
          state.cooldownUntil = Date.now() + 90_000;
          state.lastError = 'HTTP 429 rate limited — paused 90s';
          return [];
        }
        if (!r.ok) {
          errors.push(`AllSportsAPI HTTP ${r.status}`);
          continue;
        }
        const j = (await r.json()) as { success?: number; error?: number | string; result?: any[]; message?: string };
        if (j?.error || j?.success === 0) {
          const detailRaw =
            typeof j?.result?.[0]?.msg === 'string'
              ? j.result[0].msg
              : typeof j?.message === 'string'
                ? j.message
                : 'rejected key or subscription';
          errors.push(`AllSportsAPI: ${sanitizeErrMessage(detailRaw, [key]).slice(0, 80)}`);
          continue;
        }
        liveFootballMode = 'allsports';
        state.name = 'AllSportsAPI Live Football';
        state.docsBaseUrl = 'https://apiv2.allsportsapi.com/football';
        const rows = Array.isArray(j?.result) ? j.result : [];
        const list = rows
          .map(normalizeAllSportsMatch)
          .filter((x): x is NormalizedProviderMatch => Boolean(x));
        state.status = 'ok';
        state.lastSuccessAt = new Date().toISOString();
        state.lastMatchCount = list.length;
        state.lastError = null;
        return list;
      }

      if (mode === 'apisports') {
        const r = await fetch(
          `https://v3.football.api-sports.io/fixtures?date=${encodeURIComponent(isoDate)}`,
          {
            headers: { Accept: 'application/json', 'x-apisports-key': key },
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
          errors.push(`API-Football HTTP ${r.status}`);
          continue;
        }
        const j = (await r.json()) as { errors?: Record<string, string> | string[]; response?: any[] };
        const hasErrObj =
          j?.errors &&
          ((Array.isArray(j.errors) && j.errors.length > 0) ||
            (!Array.isArray(j.errors) && Object.keys(j.errors).length > 0));
        if (hasErrObj) {
          const msg = Array.isArray(j.errors)
            ? j.errors.join(', ')
            : Object.values(j.errors || {}).join(', ');
          errors.push(`API-Football: ${sanitizeErrMessage(msg, [key]).slice(0, 80)}`);
          continue;
        }
        liveFootballMode = 'apisports';
        state.name = 'API-Football (api-sports.io)';
        state.docsBaseUrl = 'https://v3.football.api-sports.io';
        const rows = Array.isArray(j?.response) ? j.response : [];
        const list = rows
          .map(normalizeApiSportsMatch)
          .filter((x): x is NormalizedProviderMatch => Boolean(x));
        state.status = state.requestsRemaining !== null && state.requestsRemaining <= state.reserveThreshold ? 'limit_reached' : 'ok';
        state.lastSuccessAt = new Date().toISOString();
        state.lastMatchCount = list.length;
        state.lastError = null;
        return list;
      }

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
        errors.push(`Live Football Data API HTTP ${r.status}`);
        if (r.status === 401 || r.status === 403) continue;
        break;
      }
      liveFootballMode = 'rapidapi';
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
      errors.push(sanitizeErrMessage(err, [key]));
    }
  }

  state.status = 'error';
  state.lastError =
    errors.length > 0
      ? errors.join(' | ').slice(0, 260)
      : `Check ${getRapidApiKeyEnvName()} validity and subscription`;
  return [];
}

async function fetchRapidPlayers(query: string): Promise<PlayerSearchResult[]> {
  const key = getRapidApiKey();
  if (!canUseProvider('rapidapi_live') || !key || query.length < 2) return [];
  providerStates.rapidapi_live.requestsUsed += 1;
  try {
    const looksLikeHexKey = /^[0-9a-f]{48,80}$/i.test(key);
    if (liveFootballMode === 'allsports' || (liveFootballMode === null && looksLikeHexKey)) {
      const r = await fetch(
        `https://apiv2.allsportsapi.com/football/?met=Players&APIkey=${encodeURIComponent(key)}&playerName=${encodeURIComponent(query)}`,
        {
          headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/2.5' },
          signal: AbortSignal.timeout(4500),
        }
      );
      if (!r.ok) return [];
      const j = (await r.json()) as { success?: number; error?: number | string; result?: any[] };
      if (j?.error || j?.success === 0 || !Array.isArray(j?.result)) return [];
      return j.result
        .slice(0, 12)
        .map((p) => ({
          id: `rp_p_${p?.player_key || p?.player_name}`,
          name: String(p?.player_name || '').trim(),
          team: String(p?.team_name || ''),
          position: String(p?.player_type || ''),
          nationality: String(p?.player_country || ''),
          photo: safeHttps(p?.player_image),
          source: 'rapidapi_live' as ProviderId,
        }))
        .filter((p) => p.name);
    }

    if (liveFootballMode === 'apisports') {
      return [];
    }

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
  const cacheKey = `tsdb_raw:${isoDate}`;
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
    memDailyCache.set(cacheKey, { data: list, expiresAt: Date.now() + 60_000, updatedAt: Date.now() });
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
  const cacheKey = `multi:${compactDate}`;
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
    memDailyCache.set(cacheKey, {
      data: merged,
      expiresAt: Date.now() + 90_000,
      updatedAt: Date.now(),
    });
    scheduleDiskSave();
  }
  return merged;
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

export async function runLiveProviderDiagnostics(compactDate: string) {
  syncKeyPresence();
  const isoDate = `${compactDate.slice(0, 4)}-${compactDate.slice(4, 6)}-${compactDate.slice(6, 8)}`;

  const tests: Promise<unknown>[] = [];

  // 1. Highlightly
  tests.push(fetchHighlightlyMatches(isoDate));
  // 2. RapidAPI Live Football Data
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
