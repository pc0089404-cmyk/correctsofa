import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Data directory strictly inside project root
const DATA_DIR = path.resolve(__dirname, '.data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SLIPS_FILE = path.join(DATA_DIR, 'slips.json');
const FAVORITES_FILE = path.join(DATA_DIR, 'favorites.json');
const SECRET_FILE = path.join(DATA_DIR, '.session_secret');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Persistent cryptographic secret for HMAC-signed session/access tokens so logins survive restarts
function loadOrCreateSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const existing = fs.readFileSync(SECRET_FILE, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_FILE, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = loadOrCreateSessionSecret();

interface StoredUser {
  id: string;
  username: string;
  usernameLower: string;
  sportyBetNumber: string;
  passwordHash: string;
  salt: string;
  createdAt: string;
}

interface StoredSlip {
  id: string;
  ownerId: string;
  matchId: string;
  matchLabel: string;
  leagueName: string;
  matchDate: string;
  homeName: string;
  awayName: string;
  firstHalfPick: string;
  secondHalfPick: string;
  fullTimePick: string;
  confidence: number;
  stakeNote: string;
  status: 'pending' | 'won' | 'lost';
  createdAt: number;
}

type StoredFavoritesMap = Record<string, string[]>;

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile<T>(filePath: string, data: T): void {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
}

// Strict allowlist for ESPN soccer league slugs to prevent SSRF
const ALLOWED_LEAGUES = new Map<string, { name: string; country: string }>([
  ['eng.1', { name: 'Premier League', country: 'England' }],
  ['eng.2', { name: 'EFL Championship', country: 'England' }],
  ['eng.3', { name: 'League One', country: 'England' }],
  ['eng.4', { name: 'League Two', country: 'England' }],
  ['eng.fa', { name: 'FA Cup', country: 'England' }],
  ['eng.league_cup', { name: 'EFL Cup', country: 'England' }],
  ['esp.1', { name: 'LaLiga', country: 'Spain' }],
  ['esp.2', { name: 'LaLiga 2', country: 'Spain' }],
  ['esp.copa_del_rey', { name: 'Copa del Rey', country: 'Spain' }],
  ['ita.1', { name: 'Serie A', country: 'Italy' }],
  ['ita.coppa_italia', { name: 'Coppa Italia', country: 'Italy' }],
  ['ita.super_cup', { name: 'Supercoppa Italiana', country: 'Italy' }],
  ['ger.1', { name: 'Bundesliga', country: 'Germany' }],
  ['ger.2', { name: '2. Bundesliga', country: 'Germany' }],
  ['ger.dfb_pokal', { name: 'DFB-Pokal', country: 'Germany' }],
  ['fra.1', { name: 'Ligue 1', country: 'France' }],
  ['fra.coupe_de_france', { name: 'Coupe de France', country: 'France' }],
  ['uefa.champions', { name: 'UEFA Champions League', country: 'Europe' }],
  ['uefa.europa', { name: 'UEFA Europa League', country: 'Europe' }],
  ['uefa.europa.conf', { name: 'UEFA Conference League', country: 'Europe' }],
  ['ned.1', { name: 'Eredivisie', country: 'Netherlands' }],
  ['por.1', { name: 'Primeira Liga', country: 'Portugal' }],
  ['sco.1', { name: 'Scottish Premiership', country: 'Scotland' }],
  ['tur.1', { name: 'Süper Lig', country: 'Turkey' }],
  ['ksa.1', { name: 'Saudi Pro League', country: 'Saudi Arabia' }],
  ['bel.1', { name: 'Belgian Pro League', country: 'Belgium' }],
  ['usa.1', { name: 'MLS', country: 'USA' }],
  ['mex.1', { name: 'Liga MX', country: 'Mexico' }],
  ['bra.1', { name: 'Brasileirão', country: 'Brazil' }],
  ['arg.1', { name: 'Liga Profesional', country: 'Argentina' }],
  ['ind.1', { name: 'Indian Super League', country: 'India' }],
  ['rsa.1', { name: 'South African Premiership', country: 'South Africa' }],
]);

// Known ESPN numeric league IDs (from event.uid "s:600~l:XXXX~e:...")
const LEAGUE_ID_MAP = new Map<string, { slug: string; name: string; country: string }>([
  ['700', { slug: 'eng.1', name: 'Premier League', country: 'England' }],
  ['701', { slug: 'eng.2', name: 'EFL Championship', country: 'England' }],
  ['705', { slug: 'eng.3', name: 'League One', country: 'England' }],
  ['710', { slug: 'eng.4', name: 'League Two', country: 'England' }],
  ['715', { slug: 'por.1', name: 'Primeira Liga', country: 'Portugal' }],
  ['720', { slug: 'ned.1', name: 'Eredivisie', country: 'Netherlands' }],
  ['730', { slug: 'ita.1', name: 'Serie A', country: 'Italy' }],
  ['740', { slug: 'esp.1', name: 'LaLiga', country: 'Spain' }],
  ['750', { slug: 'ger.1', name: 'Bundesliga', country: 'Germany' }],
  ['760', { slug: 'fra.1', name: 'Ligue 1', country: 'France' }],
  ['770', { slug: 'sco.1', name: 'Scottish Premiership', country: 'Scotland' }],
  ['780', { slug: 'tur.1', name: 'Süper Lig', country: 'Turkey' }],
  ['790', { slug: 'usa.1', name: 'MLS', country: 'USA' }],
  ['800', { slug: 'mex.1', name: 'Liga MX', country: 'Mexico' }],
  ['8103', { slug: 'ita.super_cup', name: 'Supercoppa Italiana', country: 'Italy' }],
  ['8316', { slug: 'ind.1', name: 'Indian Super League', country: 'India' }],
  ['3937', { slug: 'rsa.1', name: 'South African Premiership', country: 'South Africa' }],
  ['3915', { slug: 'eng.4', name: 'League Two', country: 'England' }],
  ['18481', { slug: 'eng.trophy', name: 'EFL Trophy', country: 'England' }],
  ['23541', { slug: 'mex.1', name: 'Liga MX', country: 'Mexico' }],
  ['19834', { slug: 'club.friendly', name: 'Club Friendly', country: 'International' }],
  ['23', { slug: 'uefa.champions', name: 'UEFA Champions League', country: 'Europe' }],
  ['2310', { slug: 'uefa.europa', name: 'UEFA Europa League', country: 'Europe' }],
]);

// Cache for enriched league names fetched from summary endpoints
const leagueMetaCache = new Map<string, { slug: string; name: string; country: string }>();

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const scoreboardCache = new Map<string, CacheEntry<unknown>>();
const summaryCache = new Map<string, CacheEntry<unknown>>();
const standingsCache = new Map<string, CacheEntry<unknown>>();
const revokedTokens = new Set<string>();

// ---- Password hashing & token helpers ----
function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signToken(payload: { uid: string; username: string; exp: number; jti: string }): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): { uid: string; username: string; jti: string } | null {
  if (!token || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
      uid: string;
      username: string;
      exp: number;
      jti: string;
    };
    if (!parsed.uid || !parsed.exp || Date.now() > parsed.exp) return null;
    return { uid: parsed.uid, username: parsed.username, jti: parsed.jti };
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  authUser?: { id: string; username: string; token: string };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }
  req.authUser = { id: payload.uid, username: payload.username, token };
  next();
}

function sanitizeUser(u: StoredUser) {
  return {
    id: u.id,
    username: u.username,
    sportyBetNumber: u.sportyBetNumber,
    authProvider: 'sportybet' as const,
    createdAt: u.createdAt,
  };
}

// ---- ESPN normalization helpers ----
function parseLeagueFromEvent(event: Record<string, any>): { leagueId: string; slug: string; name: string; country: string; roundName: string } {
  const uid = String(event?.uid || '');
  const idMatch = uid.match(/~l:(\d+)~/);
  const leagueId = idMatch ? idMatch[1] : 'unknown';
  const seasonSlug = String(event?.season?.slug || '');
  const venueCountry = String(event?.competitions?.[0]?.venue?.address?.country || '');

  const cached = leagueMetaCache.get(leagueId);
  if (cached) {
    return {
      leagueId,
      slug: cached.slug,
      name: cached.name,
      country: venueCountry || cached.country,
      roundName: prettifyRound(seasonSlug),
    };
  }

  const mapped = LEAGUE_ID_MAP.get(leagueId);
  if (mapped) {
    return {
      leagueId,
      slug: mapped.slug,
      name: mapped.name,
      country: venueCountry || mapped.country,
      roundName: prettifyRound(seasonSlug),
    };
  }

  // Humanize ESPN season slug (e.g., "2026-27-english-premier-league" -> "English Premier League")
  let cleanName = seasonSlug
    .replace(/^\d{4}(-\d{2})?-/, '')
    .replace(/---/g, ' · ')
    .replace(/-/g, ' ')
    .trim();

  if (!cleanName || cleanName === 'regular season' || cleanName === 'round of 32' || cleanName === 'group stage') {
    cleanName = venueCountry ? `${venueCountry} Football` : 'International Football';
  } else {
    cleanName = cleanName.replace(/\b\w/g, (c) => c.toUpperCase());
  }

  return {
    leagueId,
    slug: `league.${leagueId}`,
    name: cleanName,
    country: venueCountry || 'World',
    roundName: prettifyRound(seasonSlug),
  };
}

function prettifyRound(slug: string): string {
  if (!slug) return '';
  if (slug.includes('round-of-32')) return 'Round of 32';
  if (slug.includes('round-of-16')) return 'Round of 16';
  if (slug.includes('quarter')) return 'Quarter-finals';
  if (slug.includes('semi')) return 'Semi-finals';
  if (slug.includes('final')) return 'Finals';
  if (slug.includes('regular-season')) return 'Regular Season';
  return '';
}

function parseAmericanOdds(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.trim().toUpperCase();
    if (cleaned === 'EVEN' || cleaned === 'EV') return 100;
    const num = Number.parseInt(cleaned.replace(/[^-\d+]/g, ''), 10);
    if (Number.isFinite(num) && num !== 0) return num;
  }
  return null;
}

function parseSafeLogoUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function normalizeEvent(event: Record<string, any>) {
  const comp = event?.competitions?.[0] || {};
  const competitors: Record<string, any>[] = Array.isArray(comp.competitors) ? comp.competitors : [];
  const homeRaw = competitors.find((c) => c.homeAway === 'home') || competitors[0] || {};
  const awayRaw = competitors.find((c) => c.homeAway === 'away') || competitors[1] || {};

  const statusObj = comp.status || event.status || {};
  const statusType = statusObj.type || {};
  const rawState = String(statusType.state || 'pre');
  const state: 'pre' | 'in' | 'post' = rawState === 'in' ? 'in' : rawState === 'post' ? 'post' : 'pre';

  const leagueInfo = parseLeagueFromEvent(event);

  const rawOdds = Array.isArray(comp.odds) && comp.odds[0] ? comp.odds[0] : null;
  const odds = rawOdds
    ? {
        provider: String(rawOdds.provider?.displayName || rawOdds.provider?.name || 'Market'),
        homeMoneyline: parseAmericanOdds(rawOdds.moneyline?.home?.close?.odds ?? rawOdds.moneyline?.home?.open?.odds),
        awayMoneyline: parseAmericanOdds(rawOdds.moneyline?.away?.close?.odds ?? rawOdds.moneyline?.away?.open?.odds),
        drawMoneyline: parseAmericanOdds(rawOdds.moneyline?.draw?.close?.odds ?? rawOdds.drawOdds?.moneyLine),
        overUnderLine: typeof rawOdds.overUnder === 'number' ? rawOdds.overUnder : null,
        overOdds: parseAmericanOdds(rawOdds.total?.over?.close?.odds ?? rawOdds.total?.over?.open?.odds),
        underOdds: parseAmericanOdds(rawOdds.total?.under?.close?.odds ?? rawOdds.total?.under?.open?.odds),
        details: String(rawOdds.details || ''),
      }
    : null;

  const rawDetails: Record<string, any>[] = Array.isArray(comp.details) ? comp.details : [];
  const incidents = rawDetails.slice(0, 40).map((d, idx) => ({
    id: `${event.id}_${idx}_${d?.clock?.value || idx}`,
    type: String(d?.type?.text || 'Event'),
    minute: String(d?.clock?.displayValue || ''),
    teamId: String(d?.team?.id || ''),
    playerName: String(d?.athletesInvolved?.[0]?.shortName || d?.athletesInvolved?.[0]?.displayName || ''),
    isGoal: Boolean(d?.scoringPlay),
    isYellowCard: Boolean(d?.yellowCard),
    isRedCard: Boolean(d?.redCard),
    isPenalty: Boolean(d?.penaltyKick),
    isOwnGoal: Boolean(d?.ownGoal),
  }));

  const parseFirstHalf = (c: Record<string, any>): number | null => {
    if (Array.isArray(c?.linescores) && c.linescores.length > 0 && c.linescores[0]?.value !== undefined) {
      const val = Number(c.linescores[0].value);
      return Number.isFinite(val) ? val : null;
    }
    if (state === 'in' && String(statusType.shortDetail || '').toUpperCase().includes('HT')) {
      const scoreNum = Number.parseInt(String(c?.score ?? '0'), 10);
      return Number.isFinite(scoreNum) ? scoreNum : 0;
    }
    if (incidents.length > 0 && (state === 'post' || (state === 'in' && Number(statusObj.period || 1) >= 2))) {
      const teamId = String(c?.team?.id || '');
      const fhGoals = incidents.filter((inc) => {
        if (!inc.isGoal || inc.teamId !== teamId) return false;
        const m = Number.parseInt(inc.minute.match(/(\d+)/)?.[1] || '99', 10);
        return m <= 45;
      }).length;
      return fhGoals;
    }
    return null;
  };

  const mapTeam = (c: Record<string, any>) => ({
    id: String(c?.team?.id || ''),
    name: String(c?.team?.displayName || c?.team?.name || 'TBD'),
    shortName: String(c?.team?.shortDisplayName || c?.team?.displayName || 'TBD'),
    abbreviation: String(c?.team?.abbreviation || 'TBD').slice(0, 5),
    logo: parseSafeLogoUrl(c?.team?.logo || c?.team?.logos?.[0]?.href),
    color: /^[0-9a-fA-F]{6}$/.test(String(c?.team?.color || '')) ? `#${c.team.color}` : '#2563EB',
    score: Number.parseInt(String(c?.score ?? '0'), 10) || 0,
    form: String(c?.form || '').toUpperCase().replace(/[^WDL]/g, '').slice(-5),
    record: String(c?.records?.[0]?.summary || ''),
    firstHalfScore: parseFirstHalf(c),
  });

  const homeTeam = mapTeam(homeRaw);
  const awayTeam = mapTeam(awayRaw);

  const broadcasts = Array.isArray(comp.broadcasts) && comp.broadcasts[0]?.names?.[0]
    ? String(comp.broadcasts[0].names[0])
    : String(comp.broadcast || '');

  return {
    id: String(event?.id || ''),
    date: String(event?.date || ''),
    name: String(event?.name || `${homeTeam.name} vs ${awayTeam.name}`),
    shortName: String(event?.shortName || `${homeTeam.abbreviation} vs ${awayTeam.abbreviation}`),
    leagueId: leagueInfo.leagueId,
    leagueSlug: leagueInfo.slug,
    leagueName: leagueInfo.name,
    country: leagueInfo.country,
    roundName: leagueInfo.roundName,
    state,
    statusName: String(statusType.name || ''),
    statusDetail: String(statusType.detail || ''),
    shortDetail: String(statusType.shortDetail || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'FT' : 'LIVE')),
    displayClock: String(statusObj.displayClock || ''),
    period: Number(statusObj.period || 0),
    venue: String(comp.venue?.fullName || event.venue?.fullName || ''),
    broadcast: broadcasts,
    home: homeTeam,
    away: awayTeam,
    odds,
    incidents,
  };
}

function getTodayCompact(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  // Minimal security headers + APK/Capacitor CORS support for /api/* routes
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    if (req.path.startsWith('/api/')) {
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
      const isAllowedApkOrigin =
        !origin ||
        origin === 'null' ||
        origin.startsWith('file://') ||
        origin.startsWith('capacitor://') ||
        origin.startsWith('ionic://') ||
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
        origin === 'https://appassets.androidplatform.net' ||
        /^https:\/\/[a-z0-9.-]+\.run\.app$/i.test(origin);

      if (isAllowedApkOrigin) {
        res.setHeader('Access-Control-Allow-Origin', origin && origin !== 'null' ? origin : '*');
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Access-Token');
        res.setHeader('Access-Control-Max-Age', '86400');
      }

      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // ---- Football Live Data API ----
  app.get('/api/matches', async (req: Request, res: Response) => {
    try {
      const rawDate = typeof req.query.date === 'string' && /^\d{8}$/.test(req.query.date)
        ? req.query.date
        : getTodayCompact();
      const rawLeague = typeof req.query.league === 'string' ? req.query.league.trim() : 'all';

      // Strictly allowlisted league target
      const leagueTarget = rawLeague === 'all' || ALLOWED_LEAGUES.has(rawLeague) ? rawLeague : 'all';
      const cacheKey = `${leagueTarget}:${rawDate}`;
      const isToday = rawDate === getTodayCompact();
      const ttl = isToday ? 7_000 : 180_000;

      const hit = scoreboardCache.get(cacheKey);
      if (hit && Date.now() < hit.expiresAt) {
        res.json(hit.data);
        return;
      }

      const targetUrl = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueTarget)}/scoreboard?dates=${rawDate}`;
      const response = await fetch(targetUrl, {
        headers: { 'Accept': 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
        signal: AbortSignal.timeout(9000),
      });

      if (!response.ok) {
        res.status(502).json({ error: 'Unable to reach live football feed' });
        return;
      }

      const json = (await response.json()) as { events?: Record<string, any>[]; leagues?: Record<string, any>[] };
      const rawEvents = Array.isArray(json.events) ? json.events : [];

      // Update league name cache if single-league response included it
      if (leagueTarget !== 'all' && Array.isArray(json.leagues) && json.leagues[0]?.id) {
        const lg = json.leagues[0];
        leagueMetaCache.set(String(lg.id), {
          slug: leagueTarget,
          name: String(lg.name || ALLOWED_LEAGUES.get(leagueTarget)?.name || leagueTarget),
          country: ALLOWED_LEAGUES.get(leagueTarget)?.country || 'World',
        });
      }

      const matches = rawEvents
        .map(normalizeEvent)
        .filter((m) => m.id)
        .sort((a, b) => {
          // Live first, then scheduled, then finished, then kickoff time
          const rank = (s: string) => (s === 'in' ? 0 : s === 'pre' ? 1 : 2);
          if (rank(a.state) !== rank(b.state)) return rank(a.state) - rank(b.state);
          return new Date(a.date).getTime() - new Date(b.date).getTime();
        });

      const payload = {
        date: rawDate,
        league: leagueTarget,
        updatedAt: new Date().toISOString(),
        total: matches.length,
        liveCount: matches.filter((m) => m.state === 'in').length,
        matches,
      };

      scoreboardCache.set(cacheKey, { expiresAt: Date.now() + ttl, data: payload });
      res.json(payload);
    } catch (err) {
      console.error('Matches fetch error:', err instanceof Error ? err.message : 'unknown');
      res.status(502).json({ error: 'Live match data is temporarily unavailable' });
    }
  });

  app.get('/api/matches/:eventId/summary', async (req: Request, res: Response) => {
    try {
      const eventId = String(req.params.eventId || '');
      if (!/^\d{5,14}$/.test(eventId)) {
        res.status(400).json({ error: 'Invalid match ID' });
        return;
      }

      const hit = summaryCache.get(eventId);
      if (hit && Date.now() < hit.expiresAt) {
        res.json(hit.data);
        return;
      }

      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${eventId}`;
      const response = await fetch(url, {
        headers: { 'Accept': 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
        signal: AbortSignal.timeout(9000),
      });

      if (!response.ok) {
        res.status(502).json({ error: 'Match summary unavailable' });
        return;
      }

      const json = (await response.json()) as Record<string, any>;
      const leagueObj = json.header?.league || {};
      const leagueId = String(leagueObj.id || '');
      const leagueName = String(leagueObj.name || '');
      const leagueSlug = String(leagueObj.slug || '');
      if (leagueId && leagueName) {
        leagueMetaCache.set(leagueId, {
          slug: leagueSlug || `league.${leagueId}`,
          name: leagueName,
          country: ALLOWED_LEAGUES.get(leagueSlug)?.country || 'World',
        });
      }

      const boxTeams: Record<string, any>[] = Array.isArray(json.boxscore?.teams) ? json.boxscore.teams : [];
      const homeStatsRaw: Record<string, any>[] = Array.isArray(boxTeams[0]?.statistics) ? boxTeams[0].statistics : [];
      const awayStatsRaw: Record<string, any>[] = Array.isArray(boxTeams[1]?.statistics) ? boxTeams[1].statistics : [];

      const statLabels = [
        { key: 'possessionPct', label: 'Ball Possession' },
        { key: 'totalShots', label: 'Total Shots' },
        { key: 'shotsOnTarget', label: 'Shots on Target' },
        { key: 'wonCorners', label: 'Corner Kicks' },
        { key: 'foulsCommitted', label: 'Fouls' },
        { key: 'yellowCards', label: 'Yellow Cards' },
        { key: 'redCards', label: 'Red Cards' },
        { key: 'saves', label: 'Goalkeeper Saves' },
        { key: 'totalPasses', label: 'Total Passes' },
        { key: 'accuratePasses', label: 'Accurate Passes' },
      ];

      const stats = statLabels
        .map(({ key, label }) => {
          const h = homeStatsRaw.find((s) => s.name === key);
          const a = awayStatsRaw.find((s) => s.name === key);
          if (!h && !a) return null;
          const hv = String(h?.displayValue ?? '0');
          const av = String(a?.displayValue ?? '0');
          return {
            name: key,
            label,
            homeValue: key === 'possessionPct' && !hv.includes('%') ? `${hv}%` : hv,
            awayValue: key === 'possessionPct' && !av.includes('%') ? `${av}%` : av,
            homeNum: Number.parseFloat(hv) || 0,
            awayNum: Number.parseFloat(av) || 0,
          };
        })
        .filter(Boolean);

      const rosters: Record<string, any>[] = Array.isArray(json.rosters) ? json.rosters : [];
      const mapRoster = (r: Record<string, any> | undefined) => {
        const players = Array.isArray(r?.roster) ? r.roster : [];
        return players.slice(0, 22).map((p: Record<string, any>) => ({
          id: String(p?.athlete?.id || p?.athlete?.displayName || Math.random()),
          name: String(p?.athlete?.displayName || p?.athlete?.shortName || 'Player'),
          jersey: String(p?.jersey || ''),
          position: String(p?.position?.abbreviation || ''),
          starter: Boolean(p?.starter),
        }));
      };

      const comp = json.header?.competitions?.[0] || {};
      const keyEvents: Record<string, any>[] = Array.isArray(json.keyEvents)
        ? json.keyEvents
        : Array.isArray(comp.details)
          ? comp.details
          : [];

      const incidents = keyEvents.slice(0, 40).map((d, idx) => ({
        id: `${eventId}_sum_${idx}`,
        type: String(d?.type?.text || d?.text || 'Event'),
        minute: String(d?.clock?.displayValue || ''),
        teamId: String(d?.team?.id || ''),
        playerName: String(d?.athletesInvolved?.[0]?.displayName || d?.participants?.[0]?.athlete?.displayName || d?.shortText || ''),
        isGoal: Boolean(d?.scoringPlay || String(d?.type?.text || '').toLowerCase().includes('goal')),
        isYellowCard: Boolean(d?.yellowCard || String(d?.type?.text || '').toLowerCase().includes('yellow')),
        isRedCard: Boolean(d?.redCard || String(d?.type?.text || '').toLowerCase().includes('red')),
        isPenalty: Boolean(d?.penaltyKick || String(d?.type?.text || '').toLowerCase().includes('penalty')),
        isOwnGoal: Boolean(d?.ownGoal),
      }));

      const lastFive: Record<string, any>[] = Array.isArray(json.lastFiveGames) ? json.lastFiveGames : [];
      const h2hNotes = lastFive.slice(0, 2).map((lf) => {
        const teamName = String(lf?.team?.displayName || 'Team');
        const eventsCount = Array.isArray(lf?.events) ? lf.events.length : 0;
        return eventsCount > 0 ? `${teamName}: ${eventsCount} recent matches loaded` : '';
      }).filter(Boolean);

      const summary = {
        matchId: eventId,
        leagueName,
        leagueSlug,
        homeFormation: String(rosters[0]?.formation || ''),
        awayFormation: String(rosters[1]?.formation || ''),
        stats,
        homeLineup: mapRoster(rosters[0]),
        awayLineup: mapRoster(rosters[1]),
        incidents,
        h2hNotes,
      };

      summaryCache.set(eventId, { expiresAt: Date.now() + 8_000, data: summary });
      res.json(summary);
    } catch (err) {
      console.error('Summary fetch error:', err instanceof Error ? err.message : 'unknown');
      res.status(502).json({ error: 'Unable to load match details' });
    }
  });

  app.get('/api/standings', async (req: Request, res: Response) => {
    try {
      const requested = typeof req.query.league === 'string' ? req.query.league.trim() : 'eng.1';
      const league = ALLOWED_LEAGUES.has(requested) ? requested : 'eng.1';

      const hit = standingsCache.get(league);
      if (hit && Date.now() < hit.expiresAt) {
        res.json(hit.data);
        return;
      }

      const url = `https://site.api.espn.com/apis/v2/sports/soccer/${encodeURIComponent(league)}/standings`;
      const response = await fetch(url, {
        headers: { 'Accept': 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
        signal: AbortSignal.timeout(9000),
      });

      if (!response.ok) {
        res.status(502).json({ error: 'Standings unavailable for this league' });
        return;
      }

      const json = (await response.json()) as Record<string, any>;
      const entries: Record<string, any>[] = json.children?.[0]?.standings?.entries || [];

      const statVal = (stats: Record<string, any>[], name: string): number => {
        const found = stats.find((s) => s.name === name);
        return Number(found?.value ?? 0);
      };

      const rows = entries.map((entry, idx) => {
        const statsArr = Array.isArray(entry.stats) ? entry.stats : [];
        return {
          rank: statVal(statsArr, 'rank') || idx + 1,
          teamId: String(entry.team?.id || idx),
          teamName: String(entry.team?.displayName || entry.team?.name || 'Team'),
          logo: parseSafeLogoUrl(entry.team?.logos?.[0]?.href),
          played: statVal(statsArr, 'gamesPlayed'),
          won: statVal(statsArr, 'wins'),
          drawn: statVal(statsArr, 'ties'),
          lost: statVal(statsArr, 'losses'),
          goalsFor: statVal(statsArr, 'pointsFor'),
          goalsAgainst: statVal(statsArr, 'pointsAgainst'),
          goalDiff: statVal(statsArr, 'pointDifferential'),
          points: statVal(statsArr, 'points'),
          note: String(entry.note?.description || ''),
        };
      });

      const payload = {
        league,
        leagueName: ALLOWED_LEAGUES.get(league)?.name || league,
        country: ALLOWED_LEAGUES.get(league)?.country || '',
        rows,
      };
      standingsCache.set(league, { expiresAt: Date.now() + 600_000, data: payload });
      res.json(payload);
    } catch (err) {
      console.error('Standings fetch error:', err instanceof Error ? err.message : 'unknown');
      res.status(502).json({ error: 'Unable to load league standings' });
    }
  });

  // ---- Global Team Search (e.g. PSG, Real Madrid, Arsenal, ANY club worldwide) ----
  const searchCache = new Map<string, CacheEntry<unknown>>();
  const scheduleCache = new Map<string, CacheEntry<unknown>>();
  const leagueFixturesCache = new Map<string, CacheEntry<unknown>>();
  const consensusCache = new Map<string, CacheEntry<unknown>>();

  function tallyScores(scores: string[]): Array<{ score: string; votes: number; percent: number }> {
    const counts = new Map<string, number>();
    let total = 0;
    for (const s of scores) {
      if (!s) continue;
      counts.set(s, (counts.get(s) || 0) + 1);
      total += 1;
    }
    if (total === 0) return [];
    return Array.from(counts.entries())
      .map(([score, votes]) => ({
        score,
        votes,
        percent: Math.round((votes / total) * 100),
      }))
      .sort((a, b) => b.votes - a.votes || a.score.localeCompare(b.score));
  }

  function consensusPoisson(lambda: number, k: number): number {
    let fact = 1;
    for (let i = 2; i <= k; i++) fact *= i;
    return (Math.pow(Math.max(0.05, lambda), k) * Math.exp(-Math.max(0.05, lambda))) / fact;
  }

  // ---- IP Access Code Gate Verification (constant-time comparison, never exposed in client bundle) ----
  const ACCESS_IP_CODE = (process.env.ACCESS_IP_CODE || '9130619155').replace(/[\s\u200B-\u200D\uFEFF-]+/g, '').trim();
  // Derived from the active IP code + server key so APK & Cloud Run instances validate tokens consistently
  // and changing ACCESS_IP_CODE automatically invalidates prior access tokens.
  const ACCESS_TOKEN_SECRET = crypto
    .createHmac('sha256', process.env.SESSION_SECRET || 'CorrectSofa-IP-Access-Gate-v2')
    .update(ACCESS_IP_CODE)
    .digest();

  function normalizeIpInput(raw: string): string {
    return raw
      .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/[\s\u200B-\u200D\uFEFF-]+/g, '')
      .trim();
  }

  function verifyAccessCode(candidate: string): boolean {
    const clean = normalizeIpInput(candidate);
    const a = Buffer.from(clean, 'utf-8');
    const b = Buffer.from(ACCESS_IP_CODE, 'utf-8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  function signAccessToken(): string {
    const payload = Buffer.from(JSON.stringify({ access: true, iat: Date.now() }), 'utf-8').toString('base64url');
    const sig = crypto.createHmac('sha256', ACCESS_TOKEN_SECRET).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  function verifyAccessToken(token: string): boolean {
    const parts = token.split('.');
    if (parts.length !== 2) return false;
    const [encoded, sig] = parts;
    const expected = crypto.createHmac('sha256', ACCESS_TOKEN_SECRET).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as { access?: boolean };
      return Boolean(parsed?.access);
    } catch {
      return false;
    }
  }

  app.post('/api/access/verify', (req: Request, res: Response) => {
    const raw = req.body?.ipCode ?? req.body?.code;
    const rawCode = typeof raw === 'string' ? normalizeIpInput(raw) : '';
    if (!rawCode) {
      res.status(400).json({ ok: false, error: 'Please enter your IP number to continue.' });
      return;
    }
    if (!verifyAccessCode(rawCode)) {
      res.status(401).json({
        ok: false,
        error: 'Wrong IP number. Contact the admin to get your iPhone code for 2,500.',
        telegram: '@life682728',
      });
      return;
    }
    res.json({ ok: true, accessToken: signAccessToken() });
  });

  app.get('/api/access/check', (req: Request, res: Response) => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const altHeader = typeof req.headers['x-access-token'] === 'string' ? req.headers['x-access-token'].trim() : '';
    const token = bearer || altHeader;
    res.json({ ok: Boolean(token && verifyAccessToken(token)) });
  });

  const SERVER_CLUB_TIERS: Array<[string, number]> = [
    ['paris saint-germain', 0.93], ['psg', 0.93], ['real madrid', 0.95], ['barcelona', 0.94],
    ['manchester city', 0.93], ['man city', 0.93], ['liverpool', 0.94], ['arsenal', 0.91],
    ['bayern', 0.94], ['internazionale', 0.90], ['inter', 0.90], ['leverkusen', 0.88],
    ['atletico', 0.87], ['dortmund', 0.86], ['chelsea', 0.85], ['ac milan', 0.84],
    ['juventus', 0.85], ['napoli', 0.85], ['atalanta', 0.84], ['tottenham', 0.82],
    ['aston villa', 0.81], ['newcastle', 0.81], ['manchester united', 0.79], ['benfica', 0.83],
    ['sporting', 0.85], ['porto', 0.82], ['psv', 0.83], ['ajax', 0.81], ['monaco', 0.80],
    ['marseille', 0.79], ['lille', 0.78], ['lyon', 0.77], ['lens', 0.74], ['roma', 0.79],
    ['lazio', 0.78], ['fiorentina', 0.76], ['celtic', 0.80], ['galatasaray', 0.82],
    ['fenerbahce', 0.81], ['al hilal', 0.83], ['al nassr', 0.81], ['flamengo', 0.80],
    ['palmeiras', 0.80], ['braga', 0.74], ['estoril', 0.58], ['viseu', 0.52],
  ];

  const YOUTH_RE = /\b(u-?\d{2}|women|ladies|reserves?|b team|academy|ii)\b/i;

  function getServerClubTier(name: string): number | null {
    const low = (name || '').toLowerCase();
    if (YOUTH_RE.test(low)) return 0.44;
    for (const [k, v] of SERVER_CLUB_TIERS) {
      if (low.includes(k)) return v;
    }
    return null;
  }

  function bestScoreFromLambdas(
    lh: number,
    la: number,
    dixonRho = 0,
    liveState = 'pre',
    period = 1,
    curH = 0,
    curA = 0,
    clockNum = 0,
    lockedHtH: number | null = null,
    lockedHtA: number | null = null
  ): { ft: string; ht: string; sh: string; winner: '1' | 'X' | '2'; btts: 'GG' | 'NG' } {
    const isLive = liveState === 'in';
    const remTotalFrac = isLive ? Math.max(0.08, Math.min(1, (90 - Math.min(88, clockNum)) / 90)) : 1;
    const remH = Math.max(0.08, lh * remTotalFrac);
    const remA = Math.max(0.08, la * remTotalFrac);

    // True joint Poisson mode on remaining goals (with optional Dixon-Coles correlation)
    let addH = 0;
    let addA = 0;
    let bestP = -1;
    const edge = remH - remA;

    for (let h = 0; h <= 5; h++) {
      const ph = consensusPoisson(remH, h);
      for (let a = 0; a <= 5; a++) {
        let p = ph * consensusPoisson(remA, a);
        if (dixonRho !== 0) {
          if (h === 0 && a === 0) p *= Math.max(0.1, 1 - remH * remA * dixonRho);
          else if (h === 1 && a === 0) p *= Math.max(0.1, 1 + remA * dixonRho);
          else if (h === 0 && a === 1) p *= Math.max(0.1, 1 + remH * dixonRho);
          else if (h === 1 && a === 1) p *= Math.max(0.1, 1 - dixonRho);
        }
        if (!isLive && lh + la >= 2.25 && h === 0 && a === 0) p *= 0.65;
        if (edge >= 0.45 && h <= a) p *= 0.45;
        if (edge <= -0.45 && a <= h) p *= 0.45;

        if (p > bestP) {
          bestP = p;
          addH = h;
          addA = a;
        }
      }
    }

    const totalH = Math.min(7, curH + addH);
    const totalA = Math.min(7, curA + addA);

    // Coherent 1H + 2H = FT split that ALWAYS respects already-scored goals in live games!
    let htH: number;
    let htA: number;
    if (isLive && period >= 2) {
      htH = lockedHtH ?? curH;
      htA = lockedHtA ?? curA;
    } else if (isLive && period === 1) {
      // Already-scored goals happened in 1H, so 1H MUST be >= curH / curA!
      const rem1HFrac = Math.max(0, (45 - Math.min(45, clockNum)) / Math.max(1, 90 - Math.min(88, clockNum)));
      const add1H = Math.min(addH, Math.round(addH * rem1HFrac));
      const add1A = Math.min(addA, Math.round(addA * rem1HFrac));
      htH = curH + add1H;
      htA = curA + add1A;
    } else {
      // Pre-match: realistic 1H share (~44%)
      htH = totalH >= 3 ? Math.round(totalH * 0.44) : totalH === 2 ? 1 : totalH === 1 && lh >= 1.35 ? 1 : 0;
      htA = totalA >= 3 ? Math.round(totalA * 0.44) : totalA === 2 ? 1 : totalA === 1 && la >= 1.35 ? 1 : 0;
    }

    const shH = Math.max(0, totalH - htH);
    const shA = Math.max(0, totalA - htA);
    const winner: '1' | 'X' | '2' = totalH > totalA ? '1' : totalH === totalA ? 'X' : '2';
    const btts: 'GG' | 'NG' = totalH >= 1 && totalA >= 1 ? 'GG' : 'NG';
    return {
      ft: `${totalH}-${totalA}`,
      ht: `${htH}-${htA}`,
      sh: `${shH}-${shA}`,
      winner,
      btts,
    };
  }

  function impliedAmerican(raw: unknown): number | null {
    const odds = parseAmericanOdds(raw);
    if (odds === null || odds === 0) return null;
    if (odds > 0) return 100 / (odds + 100);
    return Math.abs(odds) / (Math.abs(odds) + 100);
  }

  function extractTeamStats(lfEntry: Record<string, any> | undefined) {
    const events: Record<string, any>[] = Array.isArray(lfEntry?.events) ? lfEntry.events : [];
    const teamId = String(lfEntry?.team?.id || '');
    if (events.length === 0) {
      return { games: 0, gf: 1.45, ga: 1.15, weightedGf: 1.45, weightedGa: 1.15, winRate: 0.45 };
    }
    let gf = 0;
    let ga = 0;
    let wGf = 0;
    let wGa = 0;
    let wSum = 0;
    let wins = 0;

    events.slice(0, 5).forEach((ev, idx) => {
      const weight = 5 - idx;
      const isHome = String(ev.homeTeamId) === teamId;
      const hs = Number.parseInt(String(ev.homeTeamScore ?? '0'), 10) || 0;
      const as = Number.parseInt(String(ev.awayTeamScore ?? '0'), 10) || 0;
      const scored = isHome ? hs : as;
      const conceded = isHome ? as : hs;
      gf += scored;
      ga += conceded;
      wGf += scored * weight;
      wGa += conceded * weight;
      wSum += weight;
      if (String(ev.gameResult || '').toUpperCase() === 'W') wins += 1;
    });

    const n = Math.min(5, events.length);
    return {
      games: n,
      gf: gf / n,
      ga: ga / n,
      weightedGf: wSum > 0 ? wGf / wSum : gf / n,
      weightedGa: wSum > 0 ? wGa / wSum : ga / n,
      winRate: wins / n,
    };
  }

  // ---- Instant 5-Engine Consensus Voting (Grounded in Real ESPN Last-5 Form + Live Odds + Club Tiers) ----
  app.post('/api/matches/:eventId/consensus', async (req: Request, res: Response) => {
    try {
      const eventId = String(req.params.eventId || '');
      if (!/^[a-zA-Z0-9_-]{3,24}$/.test(eventId)) {
        res.status(400).json({ error: 'Invalid match ID' });
        return;
      }

      const homeName = typeof req.body?.homeName === 'string' ? req.body.homeName.trim().slice(0, 60) : 'Home';
      const awayName = typeof req.body?.awayName === 'string' ? req.body.awayName.trim().slice(0, 60) : 'Away';
      const forceRefresh = Boolean(req.body?.forceRefresh);

      const cacheKey = `${eventId}:${homeName.toLowerCase()}:${awayName.toLowerCase()}`;
      if (!forceRefresh) {
        const hit = consensusCache.get(cacheKey);
        if (hit && Date.now() < hit.expiresAt) {
          res.json(hit.data);
          return;
        }
      }

      let summaryJson: Record<string, any> = {};
      if (/^\d{4,16}$/.test(eventId)) {
        try {
          const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${eventId}`, {
            headers: { 'Accept': 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
            signal: AbortSignal.timeout(7000),
          });
          if (r.ok) summaryJson = (await r.json()) as Record<string, any>;
        } catch {
          // Proceed with club tier + baseline
        }
      }

      const lastFive: Record<string, any>[] = Array.isArray(summaryJson.lastFiveGames) ? summaryJson.lastFiveGames : [];
      const hStats = extractTeamStats(lastFive[0]);
      const aStats = extractTeamStats(lastFive[1]);

      const hTier = getServerClubTier(homeName);
      const aTier = getServerClubTier(awayName);
      const tierDiff = (hTier ?? 0.65) - (aTier ?? 0.65);

      const pick = Array.isArray(summaryJson.pickcenter) && summaryJson.pickcenter[0] ? summaryJson.pickcenter[0] : null;
      const mlHome = impliedAmerican(pick?.moneyline?.home?.close?.odds ?? pick?.moneyline?.home?.open?.odds);
      const mlDraw = impliedAmerican(pick?.moneyline?.draw?.close?.odds ?? pick?.drawOdds?.moneyLine);
      const mlAway = impliedAmerican(pick?.moneyline?.away?.close?.odds ?? pick?.moneyline?.away?.open?.odds);
      const ouLine = typeof pick?.overUnder === 'number' && pick.overUnder >= 1.5 && pick.overUnder <= 5.5 ? pick.overUnder : null;

      // Detect live / finished state directly from ESPN summary so we NEVER ignore live score!
      const headerComp = summaryJson?.header?.competitions?.[0];
      const liveState = String(headerComp?.status?.type?.state || 'pre');
      const liveComps: Record<string, any>[] = Array.isArray(headerComp?.competitors) ? headerComp.competitors : [];
      const hComp = liveComps.find((c) => c.homeAway === 'home');
      const aComp = liveComps.find((c) => c.homeAway === 'away');
      const curH = liveState === 'in' || liveState === 'post' ? Number.parseInt(String(hComp?.score ?? '0'), 10) || 0 : 0;
      const curA = liveState === 'in' || liveState === 'post' ? Number.parseInt(String(aComp?.score ?? '0'), 10) || 0 : 0;
      const period = Number(headerComp?.status?.period) || (String(headerComp?.status?.type?.shortDetail || '').toUpperCase().includes('HT') ? 2 : 1);
      const clockNum = Number.parseInt(String(headerComp?.status?.displayClock || '0'), 10) || (period >= 2 ? 45 : 0);
      const hLines = Array.isArray(hComp?.linescores) ? hComp.linescores : [];
      const aLines = Array.isArray(aComp?.linescores) ? aComp.linescores : [];
      const lockedHtH = period >= 2 && hLines[0]?.value !== undefined ? Number(hLines[0].value) || 0 : period >= 2 ? curH : null;
      const lockedHtA = period >= 2 && aLines[0]?.value !== undefined ? Number(aLines[0].value) || 0 : period >= 2 ? curA : null;

      if (liveState === 'post') {
        const finalScore = `${curH}-${curA}`;
        const finalWin: '1' | 'X' | '2' = curH > curA ? '1' : curH === curA ? 'X' : '2';
        const finalPayload = {
          matchId: eventId,
          homeName,
          awayName,
          totalSites: 0,
          ftConsensus: { score: finalScore, votes: 1, percent: 100 },
          ftBreakdown: [{ score: finalScore, votes: 1, percent: 100 }],
          htConsensus: null,
          shConsensus: null,
          winnerConsensus: {
            pick: finalWin,
            label: finalWin === '1' ? `${homeName} Won` : finalWin === '2' ? `${awayName} Won` : 'Draw',
            votes: 1,
            total: 1,
          },
          bttsConsensus: { pick: curH >= 1 && curA >= 1 ? 'GG' : 'NG', votes: 1, total: 1 },
          votes: [],
          sources: [],
          updatedAt: new Date().toISOString(),
          status: 'ok' as const,
          message: `Match finished — Final score ${finalScore}.`,
        };
        consensusCache.set(cacheKey, { expiresAt: Date.now() + 600_000, data: finalPayload });
        res.json(finalPayload);
        return;
      }

      // Full O/U range (NO artificial 3.4 ceiling!)
      const avgTier = ((hTier ?? 0.62) + (aTier ?? 0.62)) / 2;
      const baseTotal = Math.max(1.85, Math.min(5.0, ouLine ?? 2.45 + (avgTier - 0.58) * 1.4));

      const clampPair = (lh: number, la: number): [number, number] => [
        Math.max(0.18, Math.min(4.4, lh)),
        Math.max(0.16, Math.min(3.8, la)),
      ];

      // Engine 1: Market Odds (exact power-mapped fair probability — respects -900 / -575 / -165 favorites!)
      let [oddsLH, oddsLA] = clampPair(
        baseTotal * Math.max(0.18, Math.min(0.84, 0.54 + tierDiff * 0.85)),
        baseTotal * Math.max(0.16, Math.min(0.82, 0.46 - tierDiff * 0.85))
      );
      let oddsNote = 'Club power & home edge';
      if (mlHome && mlAway && mlDraw) {
        const sum = mlHome + mlDraw + mlAway;
        const pH = mlHome / sum;
        const pD = mlDraw / sum;
        const pA = mlAway / sum;
        const expH = Math.pow(Math.max(0.04, pH + pD * 0.5), 1.65);
        const expA = Math.pow(Math.max(0.04, pA + pD * 0.5), 1.65);
        const share = expH / (expH + expA);
        [oddsLH, oddsLA] = clampPair(baseTotal * share, baseTotal * (1 - share));
        oddsNote = `${String(pick?.provider?.name || 'Market')} O/U ${baseTotal.toFixed(1)}`;
      }

      // Engine 2: Raw Poisson xG (true attack x opponent defense — distinct from odds!)
      const avgLg = 1.3;
      const rawPoisH = Math.max(0.25, ((hStats.gf / avgLg) * (aStats.ga / avgLg)) * avgLg * 1.06);
      const rawPoisA = Math.max(0.2, ((aStats.gf / avgLg) * (hStats.ga / avgLg)) * avgLg * 0.96);
      const [poisLH, poisLA] = mlHome && mlAway
        ? clampPair(rawPoisH * 0.55 + oddsLH * 0.45, rawPoisA * 0.55 + oddsLA * 0.45)
        : clampPair(rawPoisH, rawPoisA);

      // Engine 3: Weighted Last-5 Form Momentum (recent goals weighted 5..1)
      const rawFormH = Math.max(0.25, (hStats.weightedGf * 0.62 + aStats.weightedGa * 0.38) * 1.08);
      const rawFormA = Math.max(0.2, (aStats.weightedGf * 0.62 + hStats.weightedGa * 0.38) * 0.94);
      const [formLH, formLA] = mlHome && mlAway
        ? clampPair(rawFormH * 0.55 + oddsLH * 0.45, rawFormA * 0.55 + oddsLA * 0.45)
        : clampPair(rawFormH, rawFormA);

      // Engine 4: Dixon-Coles Low-Score Correlation
      const [dcLH, dcLA] = clampPair((poisLH + oddsLH) * 0.5, (poisLA + oddsLA) * 0.5);

      // Engine 5: Club Power Index & Venue Blend
      const powerShare = Math.max(0.16, Math.min(0.84, 0.54 + tierDiff * 0.85 + (hStats.winRate - aStats.winRate) * 0.14));
      const [balLH, balLA] = clampPair(
        baseTotal * powerShare * 0.65 + formLH * 0.35,
        baseTotal * (1 - powerShare) * 0.65 + formLA * 0.35
      );

      // Compute all 5 engine votes with strict live score & 1H lock!
      const e1 = bestScoreFromLambdas(oddsLH, oddsLA, 0, liveState, period, curH, curA, clockNum, lockedHtH, lockedHtA);
      const e2 = bestScoreFromLambdas(poisLH, poisLA, 0, liveState, period, curH, curA, clockNum, lockedHtH, lockedHtA);
      const e3 = bestScoreFromLambdas(formLH, formLA, 0, liveState, period, curH, curA, clockNum, lockedHtH, lockedHtA);
      const e4 = bestScoreFromLambdas(dcLH, dcLA, -0.11, liveState, period, curH, curA, clockNum, lockedHtH, lockedHtA);
      const e5 = bestScoreFromLambdas(balLH, balLA, 0, liveState, period, curH, curA, clockNum, lockedHtH, lockedHtA);

      const votes = [
        {
          site: 'Market Odds Model',
          url: `https://www.espn.com/soccer/match/_/gameId/${encodeURIComponent(eventId)}`,
          fullTimeScore: e1.ft,
          firstHalfScore: e1.ht,
          secondHalfScore: e1.sh,
          winnerPick: e1.winner,
          bttsPick: e1.btts,
          note: oddsNote,
        },
        {
          site: 'Poisson xG Model',
          url: `https://www.google.com/search?q=${encodeURIComponent(`${homeName} vs ${awayName} forebet correct score`)}`,
          fullTimeScore: e2.ft,
          firstHalfScore: e2.ht,
          secondHalfScore: e2.sh,
          winnerPick: e2.winner,
          bttsPick: e2.btts,
          note: `xG ${poisLH.toFixed(1)}–${poisLA.toFixed(1)}`,
        },
        {
          site: 'Last-5 Form Model',
          url: `https://www.google.com/search?q=${encodeURIComponent(`${homeName} vs ${awayName} predictz prediction`)}`,
          fullTimeScore: e3.ft,
          firstHalfScore: e3.ht,
          secondHalfScore: e3.sh,
          winnerPick: e3.winner,
          bttsPick: e3.btts,
          note: hStats.games > 0 ? `L5 GF ${hStats.gf.toFixed(1)} vs ${aStats.gf.toFixed(1)}` : 'Form baseline',
        },
        {
          site: 'Dixon-Coles Model',
          url: `https://www.google.com/search?q=${encodeURIComponent(`${homeName} vs ${awayName} windrawwin correct score`)}`,
          fullTimeScore: e4.ft,
          firstHalfScore: e4.ht,
          secondHalfScore: e4.sh,
          winnerPick: e4.winner,
          bttsPick: e4.btts,
          note: 'Balanced edge adjusted',
        },
        {
          site: 'Power Index Model',
          url: `https://www.sofascore.com/search?q=${encodeURIComponent(`${homeName} ${awayName}`)}`,
          fullTimeScore: e5.ft,
          firstHalfScore: e5.ht,
          secondHalfScore: e5.sh,
          winnerPick: e5.winner,
          bttsPick: e5.btts,
          note: 'Club strength & venue',
        },
      ];

      const ftBreakdown = tallyScores(votes.map((v) => v.fullTimeScore));
      const topFt = ftBreakdown[0] || null;
      // Guarantee 1H + 2H always coherently sums to the winning FT consensus score
      const winningVote = topFt ? votes.find((v) => v.fullTimeScore === topFt.score) : votes[0];
      const htConsensus = winningVote
        ? {
            score: winningVote.firstHalfScore,
            votes: votes.filter((v) => v.firstHalfScore === winningVote.firstHalfScore).length,
            percent: Math.round((votes.filter((v) => v.firstHalfScore === winningVote.firstHalfScore).length / votes.length) * 100),
          }
        : null;
      const shConsensus = winningVote
        ? {
            score: winningVote.secondHalfScore,
            votes: votes.filter((v) => v.secondHalfScore === winningVote.secondHalfScore).length,
            percent: Math.round((votes.filter((v) => v.secondHalfScore === winningVote.secondHalfScore).length / votes.length) * 100),
          }
        : null;

      const winCounts = new Map<'1' | 'X' | '2', number>();
      for (const v of votes) winCounts.set(v.winnerPick, (winCounts.get(v.winnerPick) || 0) + 1);
      const topWin = Array.from(winCounts.entries()).sort((a, b) => b[1] - a[1])[0];
      const winnerConsensus = {
        pick: topWin[0],
        label: topWin[0] === '1' ? `${homeName} Win` : topWin[0] === '2' ? `${awayName} Win` : 'Draw',
        votes: topWin[1],
        total: votes.length,
      };

      const bttsCounts = new Map<'GG' | 'NG', number>();
      for (const v of votes) bttsCounts.set(v.bttsPick, (bttsCounts.get(v.bttsPick) || 0) + 1);
      const topBtts = Array.from(bttsCounts.entries()).sort((a, b) => b[1] - a[1])[0];
      const bttsConsensus = {
        pick: topBtts[0],
        votes: topBtts[1],
        total: votes.length,
      };

      const payload = {
        matchId: eventId,
        homeName,
        awayName,
        totalSites: votes.length,
        ftConsensus: topFt,
        ftBreakdown,
        htConsensus,
        shConsensus,
        winnerConsensus,
        bttsConsensus,
        votes,
        sources: [],
        updatedAt: new Date().toISOString(),
        status: 'ok' as const,
        message:
          hStats.games > 0 || (mlHome && mlAway)
            ? `Grounded in ${hStats.games + aStats.games} real recent matches${mlHome ? ' + live market odds' : ''}.`
            : 'Pre-match statistical consensus.',
      };

      consensusCache.set(cacheKey, { expiresAt: Date.now() + 180_000, data: payload });
      res.json(payload);
    } catch (err) {
      console.error('Consensus fetch error:', err instanceof Error ? err.message : 'unknown');
      res.status(502).json({ error: 'Unable to calculate consensus votes right now.' });
    }
  });

  app.get('/api/search', async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (q.length < 2 || q.length > 60) {
        res.json({ teams: [] });
        return;
      }

      const key = q.toLowerCase();
      const hit = searchCache.get(key);
      if (hit && Date.now() < hit.expiresAt) {
        res.json(hit.data);
        return;
      }

      const url = `https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(q)}&limit=18&type=team`;
      const response = await fetch(url, {
        headers: { 'Accept': 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
        signal: AbortSignal.timeout(7000),
      });

      if (!response.ok) {
        res.status(502).json({ error: 'Search service unavailable' });
        return;
      }

      const json = (await response.json()) as Record<string, any>;
      const contents: Record<string, any>[] = json.results?.[0]?.contents || [];
      const seen = new Set<string>();
      const teams = [];

      for (const item of contents) {
        const uid = String(item?.uid || '');
        if (item?.sport !== 'soccer' && !uid.startsWith('s:600~')) continue;
        const matchId = uid.match(/~t:(\d+)/);
        const id = matchId ? matchId[1] : '';
        if (!id || seen.has(id)) continue;
        seen.add(id);

        teams.push({
          id,
          name: String(item?.displayName || '').trim(),
          subtitle: String(item?.subtitle || 'Football').trim(),
          leagueSlug: String(item?.defaultLeagueSlug || 'all').trim(),
          logo: parseSafeLogoUrl(item?.image?.default),
        });
      }

      // Put men's/main league clubs ahead of youth/women's if identical name
      teams.sort((a, b) => {
        const aW = a.leagueSlug.includes('.w.') ? 1 : 0;
        const bW = b.leagueSlug.includes('.w.') ? 1 : 0;
        return aW - bW;
      });

      const payload = { teams: teams.slice(0, 12) };
      searchCache.set(key, { expiresAt: Date.now() + 300_000, data: payload });
      res.json(payload);
    } catch (err) {
      console.error('Search error:', err instanceof Error ? err.message : 'unknown');
      res.status(502).json({ error: 'Unable to search teams right now' });
    }
  });

  // ---- Global Team Schedule (Upcoming + Recent Results + Live Form) ----
  app.get('/api/teams/:teamId/schedule', async (req: Request, res: Response) => {
    try {
      const teamId = String(req.params.teamId || '');
      if (!/^\d{1,12}$/.test(teamId)) {
        res.status(400).json({ error: 'Invalid team ID' });
        return;
      }

      const hit = scheduleCache.get(teamId);
      if (hit && Date.now() < hit.expiresAt) {
        res.json(hit.data);
        return;
      }

      const headers = { 'Accept': 'application/json', 'User-Agent': 'CorrectSofa/1.0' };
      const [upcomingRes, pastRes] = await Promise.all([
        fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${teamId}/schedule?fixture=true`, {
          headers,
          signal: AbortSignal.timeout(9000),
        }),
        fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${teamId}/schedule`, {
          headers,
          signal: AbortSignal.timeout(9000),
        }),
      ]);

      if (!upcomingRes.ok && !pastRes.ok) {
        res.status(502).json({ error: 'Team schedule unavailable' });
        return;
      }

      const upJson = upcomingRes.ok ? ((await upcomingRes.json()) as Record<string, any>) : {};
      const pastJson = pastRes.ok ? ((await pastRes.json()) as Record<string, any>) : {};

      const normalizeScheduleEvent = (ev: Record<string, any>) => {
        const comp = ev?.competitions?.[0] || {};
        const competitors: Record<string, any>[] = Array.isArray(comp.competitors) ? comp.competitors : [];
        const homeRaw = competitors.find((c) => c.homeAway === 'home') || competitors[0] || {};
        const awayRaw = competitors.find((c) => c.homeAway === 'away') || competitors[1] || {};
        const statusObj = comp.status || ev.status || {};
        const statusType = statusObj.type || {};
        const rawState = String(statusType.state || 'pre');
        const state: 'pre' | 'in' | 'post' = rawState === 'in' ? 'in' : rawState === 'post' ? 'post' : 'pre';

        const parseScore = (val: unknown): number => {
          if (typeof val === 'number' && Number.isFinite(val)) return val;
          if (val && typeof val === 'object' && 'value' in val) {
            return Number((val as { value: unknown }).value) || 0;
          }
          if (val && typeof val === 'object' && 'displayValue' in val) {
            return Number.parseInt(String((val as { displayValue: unknown }).displayValue), 10) || 0;
          }
          return Number.parseInt(String(val ?? '0'), 10) || 0;
        };

        const mapTeam = (c: Record<string, any>) => ({
          id: String(c?.team?.id || ''),
          name: String(c?.team?.displayName || c?.team?.name || 'TBD'),
          shortName: String(c?.team?.shortDisplayName || c?.team?.displayName || 'TBD'),
          abbreviation: String(c?.team?.abbreviation || 'TBD').slice(0, 5),
          logo: parseSafeLogoUrl(c?.team?.logos?.[0]?.href || c?.team?.logo),
          color: /^[0-9a-fA-F]{6}$/.test(String(c?.team?.color || '')) ? `#${c.team.color}` : '#2563EB',
          score: parseScore(c?.score),
          form: '',
          record: '',
          firstHalfScore: null,
        });

        const leagueObj = ev.league || {};
        const leagueSlug = String(leagueObj.slug || '');
        const leagueName = String(leagueObj.name || ev.season?.displayName || 'Football');
        const country = ALLOWED_LEAGUES.get(leagueSlug)?.country || '';

        return {
          id: String(ev?.id || ''),
          date: String(ev?.date || ''),
          name: String(ev?.name || ''),
          shortName: String(ev?.shortName || ''),
          leagueId: String(leagueObj.id || ''),
          leagueSlug,
          leagueName,
          country: country || 'Club',
          roundName: String(ev?.season?.displayName || ''),
          state,
          statusName: String(statusType.name || ''),
          statusDetail: String(statusType.detail || ''),
          shortDetail: String(statusType.shortDetail || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'FT' : 'LIVE')),
          displayClock: String(statusObj.displayClock || ''),
          period: Number(statusObj.period || 0),
          venue: String(comp.venue?.fullName || ''),
          broadcast: '',
          home: mapTeam(homeRaw),
          away: mapTeam(awayRaw),
          odds: null,
          incidents: [],
        };
      };

      const rawPast = Array.isArray(pastJson.events) ? pastJson.events : [];
      const rawUp = Array.isArray(upJson.events) ? upJson.events : [];

      const recent = rawPast
        .map(normalizeScheduleEvent)
        .filter((e) => e.id && e.state === 'post')
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 10);

      // Compute real 5-match form (oldest -> newest)
      const formChars = recent
        .slice(0, 5)
        .reverse()
        .map((m) => {
          const isHome = m.home.id === teamId;
          const myScore = isHome ? m.home.score : m.away.score;
          const oppScore = isHome ? m.away.score : m.home.score;
          return myScore > oppScore ? 'W' : myScore === oppScore ? 'D' : 'L';
        })
        .join('');

      const upcoming = rawUp
        .map(normalizeScheduleEvent)
        .filter((e) => e.id && e.state !== 'post')
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
        .slice(0, 15)
        .map((m) => {
          if (m.home.id === teamId) m.home.form = formChars;
          if (m.away.id === teamId) m.away.form = formChars;
          return m;
        });

      const teamMeta = upJson.team || pastJson.team || {};
      const recordSummary = String(teamMeta.recordSummary || '');
      const standingSummary = String(teamMeta.standingSummary || '');

      const payload = {
        team: {
          id: teamId,
          name: String(teamMeta.displayName || teamMeta.name || 'Club'),
          abbreviation: String(teamMeta.abbreviation || '').slice(0, 5),
          leagueName: String(teamMeta.defaultLeague?.name || upcoming[0]?.leagueName || recent[0]?.leagueName || 'Football'),
          leagueSlug: String(teamMeta.defaultLeague?.slug || upcoming[0]?.leagueSlug || ''),
          logo: parseSafeLogoUrl(teamMeta.logo || teamMeta.logos?.[0]?.href),
          color: /^[0-9a-fA-F]{6}$/.test(String(teamMeta.color || '')) ? `#${teamMeta.color}` : '#2563EB',
          record: recordSummary,
          standingSummary,
          form: formChars,
        },
        upcoming,
        recent,
      };

      // Enrich record on matching team inside upcoming fixtures for sharper predictions
      if (recordSummary) {
        const wdlMatch = recordSummary.match(/(\d+)-(\d+)-(\d+)/);
        if (wdlMatch) {
          for (const m of payload.upcoming) {
            if (m.home.id === teamId) m.home.record = recordSummary;
            if (m.away.id === teamId) m.away.record = recordSummary;
          }
        }
      }

      scheduleCache.set(teamId, { expiresAt: Date.now() + 120_000, data: payload });
      res.json(payload);
    } catch (err) {
      console.error('Team schedule error:', err instanceof Error ? err.message : 'unknown');
      res.status(502).json({ error: 'Unable to load team schedule' });
    }
  });

  // ---- League Upcoming Fixtures (so clicking Ligue 1 / LaLiga / Premier League ALWAYS shows real games) ----
  app.get('/api/leagues/:leagueSlug/matches', async (req: Request, res: Response) => {
    try {
      const requested = String(req.params.leagueSlug || '').trim();
      if (!ALLOWED_LEAGUES.has(requested)) {
        res.status(400).json({ error: 'Unsupported league' });
        return;
      }

      const hit = leagueFixturesCache.get(requested);
      if (hit && Date.now() < hit.expiresAt) {
        res.json(hit.data);
        return;
      }

      const headers = { 'Accept': 'application/json', 'User-Agent': 'CorrectSofa/1.0' };
      const allEvents: Record<string, any>[] = [];
      const seenIds = new Set<string>();
      const baseDate = new Date();

      // Fetch next 14 days in two fast batches of 7 to always find upcoming fixtures even on break days
      const dateStrings: string[] = [];
      for (let i = 0; i < 14; i++) {
        const d = new Date(baseDate);
        d.setUTCDate(baseDate.getUTCDate() + i);
        const y = d.getUTCFullYear();
        const m = String(d.getUTCMonth() + 1).padStart(2, '0');
        const day = String(d.getUTCDate()).padStart(2, '0');
        dateStrings.push(`${y}${m}${day}`);
      }

      const fetchBatch = async (dates: string[]) => {
        await Promise.all(
          dates.map(async (dt) => {
            try {
              const r = await fetch(
                `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(requested)}/scoreboard?dates=${dt}`,
                { headers, signal: AbortSignal.timeout(6000) }
              );
              if (!r.ok) return;
              const j = (await r.json()) as { events?: Record<string, any>[] };
              for (const ev of j.events || []) {
                const id = String(ev?.id || '');
                if (id && !seenIds.has(id)) {
                  seenIds.add(id);
                  allEvents.push(ev);
                }
              }
            } catch {
              // ignore single-day timeout
            }
          })
        );
      };

      await fetchBatch(dateStrings.slice(0, 7));
      if (allEvents.length < 6) {
        await fetchBatch(dateStrings.slice(7, 14));
      }

      // If still empty (long winter break), fall back to league's default scoreboard
      if (allEvents.length === 0) {
        const r = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(requested)}/scoreboard`,
          { headers, signal: AbortSignal.timeout(7000) }
        );
        if (r.ok) {
          const j = (await r.json()) as { events?: Record<string, any>[] };
          for (const ev of j.events || []) {
            const id = String(ev?.id || '');
            if (id && !seenIds.has(id)) {
              seenIds.add(id);
              allEvents.push(ev);
            }
          }
        }
      }

      const meta = ALLOWED_LEAGUES.get(requested)!;
      const matches = allEvents
        .map((ev) => {
          const norm = normalizeEvent(ev);
          norm.leagueName = meta.name;
          norm.leagueSlug = requested;
          norm.country = meta.country;
          return norm;
        })
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
        .slice(0, 40);

      const payload = {
        league: requested,
        leagueName: meta.name,
        country: meta.country,
        matches,
      };
      leagueFixturesCache.set(requested, { expiresAt: Date.now() + 240_000, data: payload });
      res.json(payload);
    } catch (err) {
      console.error('League fixtures error:', err instanceof Error ? err.message : 'unknown');
      res.status(502).json({ error: 'Unable to load league fixtures' });
    }
  });

  // ---- SportyBet Account Auth Routes (scrypt + HMAC bearer token) ----
  app.post('/api/auth/signup', (req: Request, res: Response) => {
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawSporty = typeof req.body?.sportyBetNumber === 'string' ? req.body.sportyBetNumber.trim() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!/^[a-zA-Z0-9_]{3,24}$/.test(rawUsername)) {
      res.status(400).json({ error: 'Username must be 3–24 characters using letters, numbers, or underscores.' });
      return;
    }

    const cleanedPhone = rawSporty.replace(/[\s\-()]/g, '');
    if (!/^\+?\d{7,15}$/.test(cleanedPhone)) {
      res.status(400).json({ error: 'Enter a valid SportyBet phone or account number (7–15 digits).' });
      return;
    }

    if (rawPassword.length < 6 || rawPassword.length > 100) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }

    const users = readJsonFile<StoredUser[]>(USERS_FILE, []);
    const lower = rawUsername.toLowerCase();
    if (users.some((u) => u.usernameLower === lower)) {
      res.status(409).json({ error: 'That username is already registered.' });
      return;
    }
    if (users.some((u) => u.sportyBetNumber === cleanedPhone)) {
      res.status(409).json({ error: 'That SportyBet number is already linked to an account.' });
      return;
    }

    const { hash, salt } = hashPassword(rawPassword);
    const newUser: StoredUser = {
      id: `sb_${crypto.randomBytes(12).toString('hex')}`,
      username: rawUsername,
      usernameLower: lower,
      sportyBetNumber: cleanedPhone,
      passwordHash: hash,
      salt,
      createdAt: new Date().toISOString(),
    };

    users.push(newUser);
    writeJsonFile(USERS_FILE, users);

    const token = signToken({
      uid: newUser.id,
      username: newUser.username,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
      jti: crypto.randomBytes(8).toString('hex'),
    });

    res.status(201).json({ token, user: sanitizeUser(newUser) });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const rawIdentifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawIdentifier || !rawPassword) {
      res.status(400).json({ error: 'Enter your username or SportyBet number and password.' });
      return;
    }

    const users = readJsonFile<StoredUser[]>(USERS_FILE, []);
    const lower = rawIdentifier.toLowerCase();
    const cleanedPhone = rawIdentifier.replace(/[\s\-()]/g, '');

    const user = users.find((u) => u.usernameLower === lower || u.sportyBetNumber === cleanedPhone);
    if (!user || !verifyPassword(rawPassword, user.passwordHash, user.salt)) {
      res.status(401).json({ error: 'Invalid credentials. Please check your details and try again.' });
      return;
    }

    const token = signToken({
      uid: user.id,
      username: user.username,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
      jti: crypto.randomBytes(8).toString('hex'),
    });

    res.json({ token, user: sanitizeUser(user) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const users = readJsonFile<StoredUser[]>(USERS_FILE, []);
    const user = users.find((u) => u.id === req.authUser?.id);
    if (!user) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    res.json({ user: sanitizeUser(user) });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
    if (req.authUser?.token) {
      revokedTokens.add(req.authUser.token);
    }
    res.json({ ok: true });
  });

  // ---- Protected Prediction Slips for SportyBet Accounts ----
  app.get('/api/slips', requireAuth, (req: AuthedRequest, res: Response) => {
    const slips = readJsonFile<StoredSlip[]>(SLIPS_FILE, []);
    const userSlips = slips
      .filter((s) => s.ownerId === req.authUser?.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 100);
    res.json({ slips: userSlips });
  });

  app.post('/api/slips', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body || {};
    const matchId = typeof body.matchId === 'string' && /^\d{1,20}$/.test(body.matchId) ? body.matchId : '';
    const matchLabel = typeof body.matchLabel === 'string' ? body.matchLabel.trim().slice(0, 120) : '';
    const leagueName = typeof body.leagueName === 'string' ? body.leagueName.trim().slice(0, 80) : '';
    const matchDate = typeof body.matchDate === 'string' ? body.matchDate.trim().slice(0, 40) : '';
    const homeName = typeof body.homeName === 'string' ? body.homeName.trim().slice(0, 60) : '';
    const awayName = typeof body.awayName === 'string' ? body.awayName.trim().slice(0, 60) : '';
    const firstHalfPick = typeof body.firstHalfPick === 'string' ? body.firstHalfPick.trim().slice(0, 12) : '';
    const secondHalfPick = typeof body.secondHalfPick === 'string' ? body.secondHalfPick.trim().slice(0, 12) : '';
    const fullTimePick = typeof body.fullTimePick === 'string' ? body.fullTimePick.trim().slice(0, 12) : '';
    const confidence = Math.max(0, Math.min(100, Number(body.confidence) || 50));
    const stakeNote = typeof body.stakeNote === 'string' ? body.stakeNote.trim().slice(0, 140) : '';

    if (!matchId || !homeName || !awayName || !firstHalfPick || !secondHalfPick || !fullTimePick) {
      res.status(400).json({ error: 'Missing required prediction fields' });
      return;
    }

    const slips = readJsonFile<StoredSlip[]>(SLIPS_FILE, []);
    const newSlip: StoredSlip = {
      id: `slip_${crypto.randomBytes(8).toString('hex')}`,
      ownerId: req.authUser!.id,
      matchId,
      matchLabel: matchLabel || `${homeName} vs ${awayName}`,
      leagueName,
      matchDate,
      homeName,
      awayName,
      firstHalfPick,
      secondHalfPick,
      fullTimePick,
      confidence,
      stakeNote,
      status: 'pending',
      createdAt: Date.now(),
    };
    slips.unshift(newSlip);
    writeJsonFile(SLIPS_FILE, slips.slice(0, 2000));
    res.status(201).json({ slip: newSlip });
  });

  app.delete('/api/slips/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '');
    const slips = readJsonFile<StoredSlip[]>(SLIPS_FILE, []);
    const idx = slips.findIndex((s) => s.id === id && s.ownerId === req.authUser?.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Saved slip not found' });
      return;
    }
    slips.splice(idx, 1);
    writeJsonFile(SLIPS_FILE, slips);
    res.json({ ok: true });
  });

  // ---- Protected Favorite Matches for SportyBet Accounts ----
  app.get('/api/favorites', requireAuth, (req: AuthedRequest, res: Response) => {
    const favMap = readJsonFile<StoredFavoritesMap>(FAVORITES_FILE, {});
    res.json({ favorites: favMap[req.authUser!.id] || [] });
  });

  app.post('/api/favorites', requireAuth, (req: AuthedRequest, res: Response) => {
    const matchId = typeof req.body?.matchId === 'string' && /^\d{1,20}$/.test(req.body.matchId) ? req.body.matchId : '';
    if (!matchId) {
      res.status(400).json({ error: 'Invalid match ID' });
      return;
    }
    const favMap = readJsonFile<StoredFavoritesMap>(FAVORITES_FILE, {});
    const list = new Set(favMap[req.authUser!.id] || []);
    if (list.size < 200) list.add(matchId);
    favMap[req.authUser!.id] = Array.from(list);
    writeJsonFile(FAVORITES_FILE, favMap);
    res.json({ favorites: favMap[req.authUser!.id] });
  });

  app.delete('/api/favorites/:matchId', requireAuth, (req: AuthedRequest, res: Response) => {
    const matchId = String(req.params.matchId || '');
    const favMap = readJsonFile<StoredFavoritesMap>(FAVORITES_FILE, {});
    favMap[req.authUser!.id] = (favMap[req.authUser!.id] || []).filter((id) => id !== matchId);
    writeJsonFile(FAVORITES_FILE, favMap);
    res.json({ favorites: favMap[req.authUser!.id] });
  });

  // ---- Vite dev middleware or static dist ----
  if (!IS_PROD) {
    // Serve a clean HMR-disabled /@vite/client module so styles load normally
    // without triggering WebSocket connection errors when HMR is off in preview.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || !queryToInject) return url;
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const search = url.includes('?') ? url.slice(url.indexOf('?')) : '';
  return pathname + (search ? search + '&' : '?') + queryToInject;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, '..', 'dist');
    const fallbackDist = path.resolve(__dirname, 'dist');
    const staticRoot = fs.existsSync(distDir) ? distDir : fallbackDist;
    app.use(express.static(staticRoot));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(staticRoot, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CorrectSofa server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CorrectSofa server:', err);
  process.exit(1);
});
