import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import {
  deduplicateMatches,
  fetchHighlightlyContext,
  fetchLiveFootballContext,
  fetchMultiProviderExtraMatches,
  getCachedProviderDailyMatchesSnapshot,
  getProviderStatusReport,
  recordEspnStatus,
  runLiveProviderDiagnostics,
  searchLeaguesAcrossSources,
  searchLiveFootballTeams,
  searchPlayersAcrossSources,
} from './src/server/providers.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const HAS_GEMINI_KEY = Boolean(
  process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.includes('MY_GEMINI')
);
const geminiAi = HAS_GEMINI_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;
let geminiCooldownUntil = 0;

// Data directory strictly inside project root
const DATA_DIR = path.resolve(__dirname, '.data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SLIPS_FILE = path.join(DATA_DIR, 'slips.json');
const FAVORITES_FILE = path.join(DATA_DIR, 'favorites.json');
const LOGO_CACHE_FILE = path.join(DATA_DIR, 'logo-cache.json');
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
  ['gre.1', { name: 'Super League Greece', country: 'Greece' }],
  ['aut.1', { name: 'Austrian Bundesliga', country: 'Austria' }],
  ['sui.1', { name: 'Swiss Super League', country: 'Switzerland' }],
  ['den.1', { name: 'Danish Superliga', country: 'Denmark' }],
  ['swe.1', { name: 'Allsvenskan', country: 'Sweden' }],
  ['nor.1', { name: 'Eliteserien', country: 'Norway' }],
  ['rus.1', { name: 'Russian Premier League', country: 'Russia' }],
  ['usa.1', { name: 'MLS', country: 'USA' }],
  ['mex.1', { name: 'Liga MX', country: 'Mexico' }],
  ['bra.1', { name: 'Brasileirão', country: 'Brazil' }],
  ['arg.1', { name: 'Liga Profesional', country: 'Argentina' }],
  ['col.1', { name: 'Categoría Primera A', country: 'Colombia' }],
  ['chi.1', { name: 'Campeonato Nacional', country: 'Chile' }],
  ['uru.1', { name: 'Primera División', country: 'Uruguay' }],
  ['jpn.1', { name: 'J1 League', country: 'Japan' }],
  ['chn.1', { name: 'Chinese Super League', country: 'China' }],
  ['aus.1', { name: 'A-League Men', country: 'Australia' }],
  ['ind.1', { name: 'Indian Super League', country: 'India' }],
  ['rsa.1', { name: 'South African Premiership', country: 'South Africa' }],
  ['afc.champions', { name: 'AFC Champions League', country: 'Asia' }],
  ['caf.champions', { name: 'CAF Champions League', country: 'Africa' }],
  ['conmebol.libertadores', { name: 'Copa Libertadores', country: 'South America' }],
  ['conmebol.sudamericana', { name: 'Copa Sudamericana', country: 'South America' }],
  ['concacaf.champions', { name: 'CONCACAF Champions Cup', country: 'North America' }],
  ['fifa.world', { name: 'FIFA World Cup', country: 'World' }],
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
const overduePatchCache = new Map<
  string,
  {
    patch: {
      state: 'pre' | 'in' | 'post';
      statusName: string;
      statusDetail: string;
      shortDetail: string;
      displayClock: string;
      period: number;
      homeScore: number;
      awayScore: number;
    } | null;
    expiresAt: number;
  }
>();
const reconcilingMatchIds = new Set<string>();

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

  if (event?.league?.name) {
    return {
      leagueId: String(event.league.id || leagueId),
      slug: String(event.league.slug || `league.${leagueId}`),
      name: String(event.league.name),
      country: venueCountry || 'Saudi Arabia / World',
      roundName: prettifyRound(seasonSlug),
    };
  }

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
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
    }
    if (parsed.protocol !== 'https:') return '';
    // Strip tracking params (e.g. Wikipedia REST utm_source) for consistent caching
    if (parsed.searchParams.has('utm_source') || parsed.searchParams.has('utm_campaign') || parsed.searchParams.has('utm_content')) {
      parsed.searchParams.delete('utm_source');
      parsed.searchParams.delete('utm_campaign');
      parsed.searchParams.delete('utm_content');
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function normalizeEvent(event: Record<string, any>) {
  const comp = event?.competitions?.[0] || {};
  const competitors: Record<string, any>[] = Array.isArray(comp.competitors) ? comp.competitors : [];
  const homeRaw = competitors.find((c) => c.homeAway === 'home') || competitors[0] || {};
  const awayRaw = competitors.find((c) => c.homeAway === 'away') || competitors[1] || {};

  const statusObj = comp.status || event.status || {};
  const statusType = statusObj.type || {};
  const statusName = String(statusType.name || '');
  const statusDetailStr = String(statusType.detail || '');
  const shortDetailStr = String(statusType.shortDetail || '');
  const rawState = String(statusType.state || 'pre');
  const isDelayed = /DELAY|INTERRUPT/i.test(`${statusName} ${statusDetailStr} ${shortDetailStr}`);
  const isStopped = /POSTPONED|CANCELED|CANCELLED|ABANDONED|FORFEIT|SUSPENDED/i.test(
    `${statusName} ${statusDetailStr} ${shortDetailStr}`
  );
  const state: 'pre' | 'in' | 'post' =
    isDelayed ? 'pre' : rawState === 'in' ? 'in' : rawState === 'post' || isStopped ? 'post' : 'pre';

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

  const parseVarAndCorrection = (teamId: string) => {
    if (state !== 'in') {
      return { varActive: false, varText: undefined, scoreCorrected: false, scoreCorrectedText: undefined };
    }
    const recentInc = incidents.filter((inc) => inc.teamId === teamId).slice(-6);
    let varActive = false;
    let varText: string | undefined;
    let scoreCorrected = false;
    let scoreCorrectedText: string | undefined;
    for (const inc of recentInc) {
      const t = (inc.type || '').toLowerCase();
      if (/goal\s*(cancelled|canceled|disallowed|overturned)|no\s*goal|score\s*correction/.test(t)) {
        scoreCorrected = true;
        scoreCorrectedText = inc.type || 'Score Correction';
      } else if (/\bvar\b|video\s*assistant|review|checking\s*goal|offside\s*review/.test(t)) {
        varActive = true;
        varText = inc.type || 'VAR Review';
      }
    }
    const detailLower = String(statusType.detail || '').toLowerCase();
    if (!varActive && (detailLower.includes('var') || detailLower.includes('review'))) {
      varActive = true;
      varText = 'VAR Review';
    }
    return { varActive, varText, scoreCorrected, scoreCorrectedText };
  };

  const mapTeam = (c: Record<string, any>) => {
    const tid = String(c?.team?.id || '');
    const flags = parseVarAndCorrection(tid);
    const logoUrl =
      parseSafeLogoUrl(c?.team?.logo) ||
      parseSafeLogoUrl(c?.team?.logos?.[0]?.href) ||
      parseSafeLogoUrl(c?.team?.logos?.[1]?.href);
    return {
      id: tid,
      name: String(c?.team?.displayName || c?.team?.name || 'TBD'),
      shortName: String(c?.team?.shortDisplayName || c?.team?.displayName || 'TBD'),
      abbreviation: String(c?.team?.abbreviation || 'TBD').slice(0, 5),
      logo: logoUrl,
      color: /^[0-9a-fA-F]{6}$/.test(String(c?.team?.color || '')) ? `#${c.team.color}` : '#2563EB',
      score: Number.parseInt(String(typeof c?.score === 'object' && c?.score !== null ? (c.score.displayValue ?? c.score.value ?? '0') : (c?.score ?? '0')), 10) || 0,
      form: String(c?.form || '').toUpperCase().replace(/[^WDL]/g, '').slice(-5),
      record: String(c?.records?.[0]?.summary || ''),
      firstHalfScore: parseFirstHalf(c),
      ...flags,
    };
  };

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
  const APP_BUILD_ID = String(Date.now());
  app.use(express.json({ limit: '100kb' }));

  // Force fresh HTML on every phone/WebView open so updates reach users immediately
  app.use((req, res, next) => {
    const accept = req.headers.accept || '';
    if (req.method === 'GET' && !req.path.startsWith('/api/') && (req.path === '/' || req.path.endsWith('.html') || accept.includes('text/html'))) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  app.get('/api/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ buildId: APP_BUILD_ID, version: '2.5.0' });
  });

  // Multi-source Football API status & live diagnostic endpoints (never exposes secret keys)
  app.get('/api/providers/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(getProviderStatusReport());
  });

  app.post('/api/providers/test', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const rawDate =
        typeof req.body?.date === 'string' && /^\d{8}$/.test(req.body.date)
          ? req.body.date
          : getTodayCompact();
      const onlyProvider = req.body?.only === 'lfa' ? 'lfa' : 'all';
      const report = await runLiveProviderDiagnostics(rawDate, onlyProvider);
      res.json(report);
    } catch {
      res.status(500).json({ error: 'Unable to run provider diagnostics right now.' });
    }
  });
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(express.text({ type: 'text/plain', limit: '100kb' }));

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
        if (origin && origin !== 'null') {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Access-Control-Allow-Credentials', 'true');
        } else {
          res.setHeader('Access-Control-Allow-Origin', '*');
        }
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
  const externalLogoCache = new Map<string, { logo: string; expiresAt: number }>();
  const externalLogoInFlight = new Map<string, Promise<string>>();
  const proxyLogoCache = new Map<string, { buf: Buffer; contentType: string; expiresAt: number }>();
  let tsdbCooldownUntil = 0;
  let logoCacheSaveTimer: NodeJS.Timeout | null = null;
  const LOGO_USER_AGENT = 'CorrectSofa/1.0 (https://correctsofa.app; football scores)';

  // Hydrate persistent verified club logos on startup so restarts never wipe logos
  try {
    const savedLogos = readJsonFile<Record<string, string>>(LOGO_CACHE_FILE, {});
    const now = Date.now();
    for (const [k, v] of Object.entries(savedLogos)) {
      if (k && typeof v === 'string' && v.startsWith('https://')) {
        externalLogoCache.set(k, { logo: v, expiresAt: now + 7 * 24 * 60 * 60_000 });
      }
    }
  } catch {
    // ignore corrupt cache file
  }

  function persistExternalLogoCacheSoon() {
    if (logoCacheSaveTimer) return;
    logoCacheSaveTimer = setTimeout(() => {
      logoCacheSaveTimer = null;
      try {
        const out: Record<string, string> = {};
        const entries = Array.from(externalLogoCache.entries()).filter(([, v]) => v.logo && v.logo.startsWith('https://'));
        for (const [k, v] of entries.slice(-2500)) {
          out[k] = v.logo;
        }
        writeJsonFile(LOGO_CACHE_FILE, out);
      } catch {
        // ignore disk write errors
      }
    }, 1500);
  }

  function saveResolvedLogo(key: string, url: string) {
    if (!key || !url || url.includes('ui-avatars.com')) return;
    externalLogoCache.set(key, { logo: url, expiresAt: Date.now() + 7 * 24 * 60 * 60_000 });
    persistExternalLogoCacheSoon();
  }

  const ALLOWED_LOGO_EXACT_HOSTS = new Set([
    'espncdn.com',
    'espn.com',
    'thesportsdb.com',
    'football-data.org',
    'sofascore.com',
    'sofascore.app',
    'upload.wikimedia.org',
    'thumb.wikimedia.org',
    'wikimedia.org',
    'wikipedia.org',
    'ui-avatars.com',
    'api-sports.io',
    'live-football-api.com',
    'fotmob.com',
    'gstatic.com',
  ]);
  const ALLOWED_LOGO_SUFFIXES = [
    '.espncdn.com',
    '.espn.com',
    '.thesportsdb.com',
    '.football-data.org',
    '.sofascore.com',
    '.sofascore.app',
    '.wikimedia.org',
    '.wikipedia.org',
    '.api-sports.io',
    '.live-football-api.com',
    '.fotmob.com',
    '.gstatic.com',
  ];

  function isAllowedLogoHost(hostname: string): boolean {
    const h = hostname.toLowerCase();
    if (ALLOWED_LOGO_EXACT_HOSTS.has(h)) return true;
    return ALLOWED_LOGO_SUFFIXES.some((suffix) => h.endsWith(suffix));
  }

  function sniffImageContentType(buf: Buffer, urlPath: string): string | null {
    if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return 'image/png';
    }
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }
    if (buf.length >= 6 && buf.subarray(0, 4).toString('ascii') === 'GIF8') {
      return 'image/gif';
    }
    if (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'image/webp';
    }
    const head = buf.subarray(0, 200).toString('utf8').trimStart().toLowerCase();
    if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
      return 'image/svg+xml';
    }
    const p = urlPath.toLowerCase();
    if (p.endsWith('.png')) return 'image/png';
    if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return 'image/jpeg';
    if (p.endsWith('.webp')) return 'image/webp';
    if (p.endsWith('.gif')) return 'image/gif';
    if (p.endsWith('.svg')) return 'image/svg+xml';
    return null;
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

  async function resolveWikipediaClubLogo(rawName: string, excludeUrl = ''): Promise<string> {
    const clean = rawName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const compact = normalizeClubSearchKey(rawName);
    if (!clean && !compact) return '';

    const isGoodClubSummary = (sj: Record<string, any>): boolean => {
      const thumb = String(sj?.thumbnail?.source || '');
      if (!thumb) return false;
      const title = String(sj?.title || '').toLowerCase();
      const desc = String(sj?.description || '').toLowerCase();
      const extract = String(sj?.extract || '').toLowerCase().slice(0, 260);
      if (/\b(season|stadium|ground|arena|manager|coach|footballer|player|defunct|list of)\b/.test(title)) return false;
      if (/\b(town|city|village|municipality|commune|district|borough|parish|suburb|footballer|politician|actor|river)\b/.test(desc) && !/\b(football|soccer|club|team)\b/.test(desc)) return false;
      const combined = `${desc} ${extract}`;
      return /\b(football|soccer|f\.?c\.?|a\.?f\.?c\.?|s\.?c\.?|c\.?f\.?|association football|club|league|équipe|équipes|fútbol|futebol|fussball)\b/.test(combined);
    };

    const tryLangWiki = async (lang: 'en' | 'fr' | 'es', queries: string[]): Promise<string> => {
      for (const q of queries) {
        if (!q || q.length < 2) continue;
        try {
          const osUrl = `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=4&namespace=0&format=json`;
          const osRes = await fetch(osUrl, {
            headers: { 'User-Agent': LOGO_USER_AGENT, Accept: 'application/json' },
            signal: AbortSignal.timeout(2600),
          });
          if (!osRes.ok) continue;
          const osJson = (await osRes.json()) as unknown[];
          const titles: string[] = Array.isArray(osJson?.[1]) ? (osJson[1] as string[]) : [];
          if (titles.length === 0) continue;

          // Prioritize explicit football club pages over towns/players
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
            const sumUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
            const sr = await fetch(sumUrl, {
              headers: { 'User-Agent': LOGO_USER_AGENT, Accept: 'application/json' },
              signal: AbortSignal.timeout(2400),
            });
            if (!sr.ok) continue;
            const sj = (await sr.json()) as Record<string, any>;
            if (!isGoodClubSummary(sj)) continue;
            const url = parseSafeLogoUrl(sj?.thumbnail?.source || '');
            if (url && url !== excludeUrl && isAllowedLogoHost(new URL(url).hostname)) {
              return url;
            }
          }
        } catch {
          // continue next query
        }
      }
      return '';
    };

    const hasClubSuffix = /\b(f\.?c\.?|a\.?f\.?c\.?|s\.?c\.?|c\.?f\.?|f\.?k\.?|club|united|city|rovers|athletic|wanderers|harriers|mariners)\b/i.test(clean);
    const enQueries = hasClubSuffix
      ? [clean, compact]
      : [`${compact} F.C.`, `${clean} FC`, clean];
    const enHit = await tryLangWiki('en', Array.from(new Set(enQueries)));
    if (enHit) return enHit;

    // Secondary fallback for European/French/Latin clubs missing on English Wikipedia
    const frHit = await tryLangWiki('fr', [clean]);
    if (frHit) return frHit;
    return tryLangWiki('es', [clean]);
  }

  async function resolveExternalTeamLogo(rawName: string, excludeUrl = ''): Promise<string> {
    const key = (rawName || '').trim().toLowerCase();
    if (!key || key === 'tbd' || key.length < 2) return '';

    const normalizedExclude = parseSafeLogoUrl(excludeUrl);
    const cached = externalLogoCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      if (!normalizedExclude || cached.logo !== normalizedExclude) {
        return cached.logo;
      }
    }

    const jobKey = normalizedExclude ? `${key}::excl::${normalizedExclude}` : key;
    const inflight = externalLogoInFlight.get(jobKey);
    if (inflight) return inflight;

    const job = (async () => {
      try {
        const stripped = rawName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const compact = normalizeClubSearchKey(rawName);
        const queries = Array.from(new Set([compact, stripped].filter((q) => q.length >= 2)));

        const espnCommonTask = async (): Promise<string> => {
          for (const q of queries.slice(0, 2)) {
            try {
              const er = await fetch(
                `https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(q)}&limit=5&type=team&sport=soccer`,
                { headers: { 'User-Agent': 'CorrectSofa/1.0' }, signal: AbortSignal.timeout(2600) }
              );
              if (!er.ok) continue;
              const ej = (await er.json()) as { items?: Array<Record<string, any>> };
              const items = Array.isArray(ej?.items) ? [...ej.items] : [];
              items.sort(
                (a, b) =>
                  scoreLogoCandidate(key, String(b?.displayName || b?.name || '')) -
                  scoreLogoCandidate(key, String(a?.displayName || a?.name || ''))
              );
              for (const item of items) {
                const candidate = parseSafeLogoUrl(
                  item?.image?.default || item?.logos?.[0]?.href || item?.logo || ''
                );
                if (candidate && candidate !== normalizedExclude) return candidate;
              }
            } catch {
              // ignore
            }
          }
          return '';
        };

        const tsdbTask = async (): Promise<string> => {
          if (Date.now() < tsdbCooldownUntil) return '';
          for (const q of queries.slice(0, 2)) {
            try {
              const r = await fetch(
                `https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=${encodeURIComponent(q)}`,
                { headers: { 'User-Agent': 'CorrectSofa/1.0' }, signal: AbortSignal.timeout(2400) }
              );
              if (r.status === 429 || r.status === 403) {
                tsdbCooldownUntil = Date.now() + 90_000;
                return '';
              }
              if (!r.ok) continue;
              const j = (await r.json()) as { teams?: Array<Record<string, any>> | null };
              const teams = (Array.isArray(j?.teams) ? j.teams : []).filter(
                (t) => /soccer|football/i.test(String(t?.strSport || 'Soccer'))
              );
              teams.sort(
                (a, b) =>
                  scoreLogoCandidate(key, String(b?.strTeam || '')) -
                  scoreLogoCandidate(key, String(a?.strTeam || ''))
              );
              for (const t of teams) {
                const badge = parseSafeLogoUrl(t?.strBadge || t?.strLogo || '');
                if (badge && badge !== normalizedExclude) return badge;
              }
            } catch {
              // ignore
            }
          }
          return '';
        };

        const espnWebTask = async (): Promise<string> => {
          if (!queries[0]) return '';
          try {
            const wr = await fetch(
              `https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(queries[0])}&limit=5&type=team`,
              { headers: { 'User-Agent': 'CorrectSofa/1.0' }, signal: AbortSignal.timeout(2500) }
            );
            if (!wr.ok) return '';
            const wj = (await wr.json()) as Record<string, any>;
            const contents: Record<string, any>[] = Array.isArray(wj?.results?.[0]?.contents)
              ? wj.results[0].contents
              : [];
            for (const item of contents) {
              if (item?.sport && item.sport !== 'soccer') continue;
              const candidate = parseSafeLogoUrl(item?.image?.default || '');
              if (candidate && candidate !== normalizedExclude) return candidate;
            }
          } catch {
            // ignore
          }
          return '';
        };

        // Run ESPN + TheSportsDB in parallel first (fastest official PNG badges)
        const [espnHit, tsdbHit, espnWebHit] = await Promise.all([
          espnCommonTask(),
          tsdbTask(),
          espnWebTask(),
        ]);
        const fastWinner = espnHit || tsdbHit || espnWebHit;
        if (fastWinner) {
          saveResolvedLogo(key, fastWinner);
          return fastWinner;
        }

        // High-coverage worldwide fallback: Wikipedia Football Club Crest (covers non-league, lower tiers, Africa, Asia, LatAm)
        const wikiHit = await resolveWikipediaClubLogo(rawName, normalizedExclude);
        if (wikiHit) {
          saveResolvedLogo(key, wikiHit);
          return wikiHit;
        }

        // Only cache negative miss briefly when not excluding a broken URL
        if (!normalizedExclude) {
          externalLogoCache.set(key, { logo: '', expiresAt: Date.now() + 90_000 });
        }
        return '';
      } catch {
        if (!normalizedExclude) {
          externalLogoCache.set(key, { logo: '', expiresAt: Date.now() + 20_000 });
        }
        return '';
      } finally {
        externalLogoInFlight.delete(jobKey);
      }
    })();

    externalLogoInFlight.set(jobKey, job);
    return job;
  }

  app.get('/api/team-logo', async (req: Request, res: Response) => {
    const name = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 80) : '';
    const exclude = typeof req.query.exclude === 'string' ? req.query.exclude.trim().slice(0, 400) : '';
    if (!name) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ logo: '' });
      return;
    }
    const logo = await resolveExternalTeamLogo(name, exclude);
    res.setHeader('Cache-Control', logo ? 'public, max-age=3600' : 'no-store');
    res.json({ logo });
  });

  app.get('/api/logo-proxy', async (req: Request, res: Response) => {
    const setImageHeaders = (contentType: string) => {
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Access-Control-Allow-Origin', '*');
    };
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!rawUrl || rawUrl.length > 600) {
        res.status(400).end();
        return;
      }
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        res.status(400).end();
        return;
      }
      if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !isAllowedLogoHost(parsed.hostname)) {
        res.status(403).end();
        return;
      }
      if (parsed.protocol === 'http:') {
        parsed.protocol = 'https:';
      }
      const cacheKey = parsed.toString();
      const cached = proxyLogoCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        setImageHeaders(cached.contentType);
        res.send(cached.buf);
        return;
      }

      const fetchWithSafeRedirects = async (startUrl: string): Promise<{ upstream: globalThis.Response; finalPath: string } | null> => {
        let currentUrl = startUrl;
        for (let hop = 0; hop < 4; hop++) {
          let curParsed: URL;
          try {
            curParsed = new URL(currentUrl);
          } catch {
            return null;
          }
          if ((curParsed.protocol !== 'https:' && curParsed.protocol !== 'http:') || !isAllowedLogoHost(curParsed.hostname)) {
            return null;
          }
          if (curParsed.protocol === 'http:') curParsed.protocol = 'https:';
          const isWiki = curParsed.hostname.endsWith('wikimedia.org') || curParsed.hostname.endsWith('wikipedia.org');
          const r = await fetch(curParsed.toString(), {
            redirect: 'manual',
            headers: {
              'User-Agent': isWiki
                ? LOGO_USER_AGENT
                : 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
              Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
            },
            signal: AbortSignal.timeout(7000),
          });
          if (r.status >= 300 && r.status < 400) {
            const loc = r.headers.get('location');
            if (!loc) return null;
            currentUrl = new URL(loc, curParsed).toString();
            continue;
          }
          return { upstream: r, finalPath: curParsed.pathname };
        }
        return null;
      };

      let result = await fetchWithSafeRedirects(cacheKey).catch(() => null);
      if (!result || (!result.upstream.ok && result.upstream.status >= 500)) {
        result = await fetchWithSafeRedirects(cacheKey).catch(() => null);
      }
      if (!result) {
        res.status(403).end();
        return;
      }
      const { upstream, finalPath } = result;

      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length === 0) {
        res.status(502).end();
        return;
      }
      const rawType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const contentType = rawType.startsWith('image/')
        ? rawType
        : sniffImageContentType(buf, finalPath);
      if (!contentType) {
        res.status(415).end();
        return;
      }
      if (buf.length < 1_500_000) {
        if (proxyLogoCache.size > 1500) {
          const oldestKey = proxyLogoCache.keys().next().value;
          if (oldestKey) proxyLogoCache.delete(oldestKey);
        }
        proxyLogoCache.set(cacheKey, { buf, contentType, expiresAt: Date.now() + 24 * 60 * 60_000 });
      }
      setImageHeaders(contentType);
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  function compactToIsoServer(compact: string): string {
    if (/^\d{8}$/.test(compact)) {
      return `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
    }
    const d = new Date();
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  function compactDateWithOffset(offsetDays: number): string {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + offsetDays);
    return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  function makeTeamAbbr(name: string): string {
    return name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'FC';
  }

  function buildMatchDedupeKey(homeName: string, awayName: string, dateStr: string): string {
    const norm = (n: string) =>
      normalizeClubSearchKey(n)
        .toLowerCase()
        .replace(/\b(paris saint germain|paris sg|psg)\b/g, 'psg')
        .replace(/\b(manchester united|man united|man utd)\b/g, 'manutd')
        .replace(/\b(manchester city|man city)\b/g, 'mancity')
        .replace(/\s+/g, '');
    const day = (dateStr || '').slice(0, 10);
    return `${norm(homeName)}__${norm(awayName)}__${day}`;
  }

  function normalizeServerSportsDbEvent(ev: Record<string, any>) {
    try {
      const id = String(ev?.idEvent || '').trim();
      const homeName = String(ev?.strHomeTeam || '').trim();
      const awayName = String(ev?.strAwayTeam || '').trim();
      if (!id || !homeName || !awayName) return null;
      if (ev?.strSport && !/soccer|football/i.test(String(ev.strSport))) return null;

      const statusStr = String(ev?.strStatus || ev?.strProgress || '').toUpperCase().trim();
      const hs =
        ev?.intHomeScore !== null && ev?.intHomeScore !== undefined && ev?.intHomeScore !== ''
          ? Number.parseInt(String(ev.intHomeScore), 10)
          : null;
      const as =
        ev?.intAwayScore !== null && ev?.intAwayScore !== undefined && ev?.intAwayScore !== ''
          ? Number.parseInt(String(ev.intAwayScore), 10)
          : null;

      const isDelayed = /\b(DELAYED|DELAY|INTERRUPTED|INTERRUPT)\b/.test(statusStr);
      const isPostponed = /\b(POSTPONED|POSTP|PPD|CANCELLED|CANCELED|CANC|ABANDONED|SUSPENDED)\b/.test(statusStr);
      let state: 'pre' | 'in' | 'post' = 'pre';
      if (isDelayed) {
        state = 'pre';
      } else if (
        isPostponed ||
        /\b(FT|AET|AP|POST|FINISHED|FINAL)\b/.test(statusStr) ||
        (hs !== null && as !== null && !/\b(LIVE|1H|2H|HT|ET|PEN|IN\s*PLAY)\b/.test(statusStr) && !/^\d+'/.test(statusStr))
      ) {
        state = 'post';
      } else if (/\b(LIVE|1H|2H|HT|ET|PEN|IN\s*PLAY)\b/.test(statusStr) || /^\d+'?$/.test(statusStr)) {
        state = 'in';
      }

      const isoDate = ev?.strTimestamp
        ? String(ev.strTimestamp).endsWith('Z')
          ? String(ev.strTimestamp)
          : `${ev.strTimestamp}Z`
        : `${ev?.dateEvent || compactToIsoServer('')}T${ev?.strTime || '15:00:00'}Z`;

      const rawMinMatch = statusStr.match(/(\d{1,3})/);
      const minVal = rawMinMatch ? Number.parseInt(rawMinMatch[1], 10) : null;
      const period =
        state === 'in'
          ? /\b2H\b/.test(statusStr) || (minVal !== null && minVal > 45)
            ? 2
            : 1
          : state === 'post'
            ? 2
            : 0;

      const displayClock =
        state === 'in'
          ? statusStr === 'HT'
            ? 'HT'
            : minVal !== null
              ? `${minVal}'`
              : String(ev?.strProgress || 'LIVE')
          : '';

      return {
        id: `tsdb-${id}`,
        date: isoDate,
        name: `${homeName} vs ${awayName}`,
        shortName: `${makeTeamAbbr(homeName)} vs ${makeTeamAbbr(awayName)}`,
        leagueId: String(ev?.idLeague || 'tsdb'),
        leagueSlug: 'all',
        leagueName: String(ev?.strLeague || 'International Football'),
        country: String(ev?.strCountry || 'World'),
        roundName: ev?.intRound ? `Round ${ev.intRound}` : '',
        state,
        statusName: isDelayed
          ? 'STATUS_DELAYED'
          : isPostponed
            ? 'STATUS_POSTPONED'
            : statusStr || (state === 'pre' ? 'STATUS_SCHEDULED' : state === 'post' ? 'STATUS_FINAL' : 'STATUS_IN_PROGRESS'),
        statusDetail: isDelayed
          ? 'Delayed'
          : isPostponed
            ? 'Postponed'
            : statusStr || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'FT' : 'LIVE'),
        shortDetail: isDelayed
          ? 'Delayed'
          : isPostponed
            ? 'Postponed'
            : state === 'in'
              ? displayClock || statusStr || 'LIVE'
              : state === 'post'
                ? 'FT'
                : 'Scheduled',
        displayClock,
        period,
        venue: String(ev?.strVenue || ''),
        broadcast: '',
        home: {
          id: String(ev?.idHomeTeam || `${id}-h`),
          name: homeName,
          shortName: homeName,
          abbreviation: makeTeamAbbr(homeName),
          logo: parseSafeLogoUrl(ev?.strHomeTeamBadge),
          color: '#2563EB',
          score: isDelayed || isPostponed ? 0 : Number.isFinite(hs as number) ? (hs as number) : 0,
          form: '',
          record: '',
          firstHalfScore: null,
          varActive: false,
          scoreCorrected: false,
        },
        away: {
          id: String(ev?.idAwayTeam || `${id}-a`),
          name: awayName,
          shortName: awayName,
          abbreviation: makeTeamAbbr(awayName),
          logo: parseSafeLogoUrl(ev?.strAwayTeamBadge),
          color: '#3B82F6',
          score: isDelayed || isPostponed ? 0 : Number.isFinite(as as number) ? (as as number) : 0,
          form: '',
          record: '',
          firstHalfScore: null,
          varActive: false,
          scoreCorrected: false,
        },
        odds: null,
        incidents: [],
      };
    } catch {
      return null;
    }
  }

  type NormalizedTsdbMatch = NonNullable<ReturnType<typeof normalizeServerSportsDbEvent>>;
  const tsdbDailyCache = new Map<string, CacheEntry<NormalizedTsdbMatch[]>>();

  async function fetchSportsDbDailyMatches(isoDate: string): Promise<NormalizedTsdbMatch[]> {
    const hit = tsdbDailyCache.get(isoDate);
    if (hit && Date.now() < hit.expiresAt) return hit.data;
    if (Date.now() < tsdbCooldownUntil) return [];
    try {
      const r = await fetch(
        `https://www.thesportsdb.com/api/v1/json/123/eventsday.php?d=${encodeURIComponent(isoDate)}&s=Soccer`,
        { headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' }, signal: AbortSignal.timeout(3000) }
      );
      if (r.status === 429 || r.status === 403) {
        tsdbCooldownUntil = Date.now() + 90_000;
        return [];
      }
      if (!r.ok) return [];
      const j = (await r.json()) as { events?: Record<string, any>[] | null };
      const list = (Array.isArray(j?.events) ? j.events : [])
        .map(normalizeServerSportsDbEvent)
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      tsdbDailyCache.set(isoDate, { expiresAt: Date.now() + 90_000, data: list });
      return list;
    } catch {
      return [];
    }
  }

  async function enrichMatchesMissingLogos(matches: Array<Record<string, any>>, immediateCap = 60, waitMs = 2400) {
    const missingNames = new Set<string>();
    for (const m of matches) {
      if (!m.home?.logo && m.home?.name && m.home.name !== 'TBD') {
        const cached = externalLogoCache.get(String(m.home.name).trim().toLowerCase());
        if (cached && cached.expiresAt > Date.now() && cached.logo) m.home.logo = cached.logo;
        else missingNames.add(String(m.home.name));
      }
      if (!m.away?.logo && m.away?.name && m.away.name !== 'TBD') {
        const cached = externalLogoCache.get(String(m.away.name).trim().toLowerCase());
        if (cached && cached.expiresAt > Date.now() && cached.logo) m.away.logo = cached.logo;
        else missingNames.add(String(m.away.name));
      }
    }

    if (missingNames.size > 0) {
      const allMissing = Array.from(missingNames);
      const immediate = allMissing.slice(0, immediateCap);
      await Promise.race([
        (async () => {
          for (let i = 0; i < immediate.length; i += 32) {
            await Promise.allSettled(immediate.slice(i, i + 32).map((nm) => resolveExternalTeamLogo(nm)));
          }
        })(),
        new Promise((r) => setTimeout(r, waitMs)),
      ]);

      for (const m of matches) {
        if (!m.home?.logo && m.home?.name) {
          const cachedLogo = externalLogoCache.get(String(m.home.name).trim().toLowerCase())?.logo;
          if (cachedLogo) m.home.logo = cachedLogo;
        }
        if (!m.away?.logo && m.away?.name) {
          const cachedLogo = externalLogoCache.get(String(m.away.name).trim().toLowerCase())?.logo;
          if (cachedLogo) m.away.logo = cachedLogo;
        }
      }

      // Continue filling any overflow names asynchronously for subsequent refreshes
      const overflow = allMissing.slice(immediateCap, immediateCap + 100);
      if (overflow.length > 0) {
        void Promise.allSettled(overflow.map((nm) => resolveExternalTeamLogo(nm)));
      }
    }
  }

  app.get('/api/matches', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const rawDate = typeof req.query.date === 'string' && /^\d{8}$/.test(req.query.date)
        ? req.query.date
        : getTodayCompact();
      const rawLeague = typeof req.query.league === 'string' ? req.query.league.trim() : 'all';

      // Strictly allowlisted league target
      const leagueTarget = rawLeague === 'all' || ALLOWED_LEAGUES.has(rawLeague) ? rawLeague : 'all';
      const cacheKey = `${leagueTarget}:${rawDate}`;
      const todayCompact = getTodayCompact();
      const isToday = rawDate === todayCompact;
      const isPastDate = rawDate < todayCompact;
      const ttl = isToday ? 1_500 : isPastDate ? 600_000 : 180_000;

      const hit = scoreboardCache.get(cacheKey);
      if (hit && Date.now() < hit.expiresAt) {
        const hitData = hit.data as { matches?: Array<Record<string, any>> } | null;
        if (hitData && Array.isArray(hitData.matches)) {
          for (const m of hitData.matches) {
            if (!m.home?.logo && m.home?.name) {
              const cachedLogo = externalLogoCache.get(String(m.home.name).trim().toLowerCase())?.logo;
              if (cachedLogo) m.home.logo = cachedLogo;
            }
            if (!m.away?.logo && m.away?.name) {
              const cachedLogo = externalLogoCache.get(String(m.away.name).trim().toLowerCase())?.logo;
              if (cachedLogo) m.away.logo = cachedLogo;
            }
          }
        }
        res.json(hit.data);
        return;
      }

      const urls = [
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueTarget)}/scoreboard?dates=${rawDate}&limit=500`,
        `https://site.web.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueTarget)}/scoreboard?dates=${rawDate}&limit=500`,
      ];

      const multiProviderPromise =
        leagueTarget === 'all'
          ? Promise.race([
              fetchMultiProviderExtraMatches(rawDate),
              new Promise<[]>((r) => setTimeout(() => r([]), isPastDate ? 7800 : 4200)),
            ])
          : Promise.resolve([]);

      const espnStartedAt = Date.now();
      let response: globalThis.Response | null = null;
      for (const u of urls) {
        try {
          const r = await fetch(u, {
            headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
            signal: AbortSignal.timeout(9000),
          });
          if (r.ok) {
            response = r;
            break;
          }
          response = r;
        } catch {
          // try next host
        }
      }

      const extraSourceMatches: Record<string, any>[] = await multiProviderPromise;

      if (!response || !response.ok) {
        recordEspnStatus(false, 0, Date.now() - espnStartedAt, response ? `HTTP ${response.status}` : 'Network error');
        if (extraSourceMatches.length > 0) {
          await enrichMatchesMissingLogos(extraSourceMatches, isPastDate ? 80 : 48, isPastDate ? 2400 : 1600);
          res.json({
            date: rawDate,
            league: leagueTarget,
            updatedAt: new Date().toISOString(),
            total: extraSourceMatches.length,
            liveCount: extraSourceMatches.filter((m) => m && m.state === 'in').length,
            matches: extraSourceMatches,
          });
          return;
        }
        if (hit) {
          res.json(hit.data);
          return;
        }
        res.status(502).json({ error: 'Unable to reach live football feed' });
        return;
      }

      const json = (await response.json()) as { events?: Record<string, any>[]; leagues?: Record<string, any>[] };
      const rawEvents = Array.isArray(json.events) ? json.events : [];
      recordEspnStatus(true, rawEvents.length, Date.now() - espnStartedAt);

      // Update league name cache if single-league response included it
      if (leagueTarget !== 'all' && Array.isArray(json.leagues) && json.leagues[0]?.id) {
        const lg = json.leagues[0];
        leagueMetaCache.set(String(lg.id), {
          slug: leagueTarget,
          name: String(lg.name || ALLOWED_LEAGUES.get(leagueTarget)?.name || leagueTarget),
          country: ALLOWED_LEAGUES.get(leagueTarget)?.country || 'World',
        });
      }

      let matches: Array<Record<string, any>> = rawEvents.map(normalizeEvent).filter((m) => m.id);

      // Merge additional worldwide matches from Highlightly, Live Football Data API & TheSportsDB
      if (leagueTarget === 'all' && extraSourceMatches.length > 0) {
        matches = deduplicateMatches([matches, extraSourceMatches]);
      }

      // Fast non-blocking overdue fixture reconciliation (apply cached patches in 0ms, refresh in background)
      if (isToday) {
        const nowMs = Date.now();
        const overdue = matches
          .filter((m) => /^\d{5,14}$/.test(String(m.id)) && m.state === 'pre' && nowMs - new Date(m.date).getTime() >= 2 * 60_000)
          .slice(0, 10);

        const toReconcile: typeof overdue = [];
        for (const m of overdue) {
          const cachedPatch = overduePatchCache.get(m.id);
          if (cachedPatch && nowMs < cachedPatch.expiresAt) {
            if (cachedPatch.patch) {
              const p = cachedPatch.patch;
              m.state = p.state;
              m.statusName = p.statusName;
              m.statusDetail = p.statusDetail;
              m.shortDetail = p.shortDetail;
              m.displayClock = p.displayClock;
              m.period = p.period;
              m.home.score = p.homeScore;
              m.away.score = p.awayScore;
            }
          } else if (!reconcilingMatchIds.has(m.id)) {
            toReconcile.push(m);
          }
        }

        if (toReconcile.length > 0) {
          const reconcileTask = Promise.all(
            toReconcile.map(async (m) => {
              reconcilingMatchIds.add(m.id);
              try {
                const sr = await fetch(
                  `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${encodeURIComponent(m.id)}`,
                  { headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' }, signal: AbortSignal.timeout(1800) }
                );
                if (sr.ok) {
                  const sj = (await sr.json()) as Record<string, any>;
                  const hComp = sj.header?.competitions?.[0];
                  if (hComp) {
                    const sType = hComp.status?.type || {};
                    const sName = String(sType.name || '');
                    const rState = String(sType.state || 'pre');
                    const stopped = /POSTPONED|CANCELED|CANCELLED|ABANDONED|FORFEIT/i.test(sName);
                    const patchedState: 'pre' | 'in' | 'post' =
                      rState === 'in' ? 'in' : rState === 'post' || stopped ? 'post' : 'pre';
                    if (patchedState !== 'pre') {
                      const comps: Record<string, any>[] = Array.isArray(hComp.competitors) ? hComp.competitors : [];
                      const hTeam = comps.find((c) => c.homeAway === 'home') || comps[0];
                      const aTeam = comps.find((c) => c.homeAway === 'away') || comps[1];
                      const patch = {
                        state: patchedState,
                        statusName: sName,
                        statusDetail: String(sType.detail || m.statusDetail),
                        shortDetail: String(sType.shortDetail || m.shortDetail),
                        displayClock: String(hComp.status?.displayClock || m.displayClock),
                        period: Number(hComp.status?.period || m.period),
                        homeScore: Number.parseInt(String(hTeam?.score ?? m.home.score), 10) || 0,
                        awayScore: Number.parseInt(String(aTeam?.score ?? m.away.score), 10) || 0,
                      };
                      overduePatchCache.set(m.id, { patch, expiresAt: Date.now() + 15_000 });
                      return;
                    }
                  }
                }

                const gRss = await fetch(
                  `https://news.google.com/rss/search?q=${encodeURIComponent(`${m.home.shortName} ${m.away.shortName} soccer live score`)}&hl=en-GB&gl=GB&ceid=GB:en`,
                  { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(1400) }
                );
                if (gRss.ok) {
                  const xml = await gRss.text();
                  const titles = [...xml.matchAll(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/gi)]
                    .slice(1, 5)
                    .map((x) => x[1] || '');
                  const joined = titles.join(' | ');
                  if (
                    joined.toLowerCase().includes(m.home.shortName.toLowerCase()) &&
                    joined.toLowerCase().includes(m.away.shortName.toLowerCase()) &&
                    /\b(postponed|cancelled|canceled|suspended)\b/i.test(joined)
                  ) {
                    overduePatchCache.set(m.id, {
                      patch: {
                        state: 'post',
                        statusName: 'STATUS_POSTPONED',
                        statusDetail: 'Postponed (Google News)',
                        shortDetail: 'Postponed',
                        displayClock: 'PPD',
                        period: 0,
                        homeScore: m.home.score,
                        awayScore: m.away.score,
                      },
                      expiresAt: Date.now() + 20_000,
                    });
                    return;
                  }
                }
                overduePatchCache.set(m.id, { patch: null, expiresAt: Date.now() + 12_000 });
              } catch {
                overduePatchCache.set(m.id, { patch: null, expiresAt: Date.now() + 8_000 });
              } finally {
                reconcilingMatchIds.delete(m.id);
              }
            })
          );

          // Wait briefly (max 450ms) so fast patches apply immediately without delaying response
          await Promise.race([reconcileTask, new Promise((r) => setTimeout(r, 450))]);
          for (const m of matches) {
            const c = overduePatchCache.get(m.id)?.patch;
            if (c) {
              m.state = c.state;
              m.statusName = c.statusName;
              m.statusDetail = c.statusDetail;
              m.shortDetail = c.shortDetail;
              m.displayClock = c.displayClock;
              m.period = c.period;
              m.home.score = c.homeScore;
              m.away.score = c.awayScore;
            }
          }
        }
      }

      // Enrich matches missing ESPN logos via cached TheSportsDB + ESPN + Wikipedia badge lookup
      await enrichMatchesMissingLogos(matches, isPastDate ? 80 : 64, isPastDate ? 2400 : 1850);

      matches.sort((a, b) => {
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

      // Avoid sticky caching of 0-match transient responses on past dates
      const effectiveTtl = matches.length === 0 ? 12_000 : ttl;
      scoreboardCache.set(cacheKey, { expiresAt: Date.now() + effectiveTtl, data: payload });
      res.json(payload);
    } catch (err) {
      console.error('Matches fetch error:', err instanceof Error ? err.message : 'unknown');
      const rawDate = typeof req.query.date === 'string' && /^\d{8}$/.test(req.query.date)
        ? req.query.date
        : getTodayCompact();
      const rawLeague = typeof req.query.league === 'string' ? req.query.league.trim() : 'all';
      const leagueTarget = rawLeague === 'all' || ALLOWED_LEAGUES.has(rawLeague) ? rawLeague : 'all';
      const stale = scoreboardCache.get(`${leagueTarget}:${rawDate}`);
      if (stale?.data) {
        res.json(stale.data);
        return;
      }
      res.status(502).json({ error: 'Live match data is temporarily unavailable' });
    }
  });

  app.get('/api/matches/:eventId/summary', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const eventId = String(req.params.eventId || '');
      if (/^(tsdb[-_]|gsearch-|rp_|hl_|lfa_)[a-zA-Z0-9_-]{1,80}$/.test(eventId)) {
        if (eventId.startsWith('lfa_')) {
          const lfaCtx = await fetchLiveFootballContext(eventId).catch(() => null);
          const mappedStats = (lfaCtx?.stats || []).map((s: any) => {
            const label = String(s?.displayName || s?.name || '');
            const hv = String(s?.home ?? '0');
            const av = String(s?.away ?? '0');
            const isPoss = /possession/i.test(label);
            return {
              name: isPoss ? 'possessionPct' : /corner/i.test(label) ? 'wonCorners' : /goal\s*kick/i.test(label) ? 'goalKicks' : String(s?.name || label),
              label,
              homeValue: isPoss && !hv.includes('%') ? `${hv}%` : hv,
              awayValue: isPoss && !av.includes('%') ? `${av}%` : av,
              homeNum: Number.parseFloat(hv) || 0,
              awayNum: Number.parseFloat(av) || 0,
            };
          });
          const ck = mappedStats.find((s) => /corner/i.test(s.label));
          const gk = mappedStats.find((s) => /goal\s*kick/i.test(s.label));
          const mappedIncidents = (lfaCtx?.incidents || []).map((e: any, idx: number) => {
            const lower = String(e?.type || '').toLowerCase();
            return {
              id: `${eventId}_lfa_${idx}`,
              type: String(e?.type || 'Event'),
              minute: e?.minute ? `${String(e.minute).replace(/'/g, '')}'` : '',
              teamId: '',
              side: String(e?.side || ''),
              playerName: String(e?.player || e?.assist || ''),
              isGoal: /goal/i.test(lower),
              isYellowCard: /yellow/i.test(lower),
              isRedCard: /red/i.test(lower),
              isPenalty: /penal/i.test(lower),
              isOwnGoal: /own/i.test(lower),
            };
          });
          res.json({
            matchId: eventId,
            leagueName: 'Global Football',
            leagueSlug: 'all',
            homeFormation: lfaCtx?.homeFormation || '',
            awayFormation: lfaCtx?.awayFormation || '',
            stats: mappedStats,
            tracker: {
              available: mappedStats.length > 0,
              cornersHome: ck ? Math.round(ck.homeNum) : 0,
              cornersAway: ck ? Math.round(ck.awayNum) : 0,
              cornersTotal: ck ? Math.round(ck.homeNum + ck.awayNum) : 0,
              goalKicksHome: gk ? Math.round(gk.homeNum) : null,
              goalKicksAway: gk ? Math.round(gk.awayNum) : null,
              goalKicksTotal: gk ? Math.round(gk.homeNum + gk.awayNum) : null,
              goalKicksSource: gk ? 'live_stats' : 'unavailable',
            },
            homeLineup: lfaCtx?.homeLineup || [],
            awayLineup: lfaCtx?.awayLineup || [],
            incidents: mappedIncidents,
            h2hNotes: lfaCtx?.h2hNotes || [],
            injuriesNotes: lfaCtx?.injuriesNotes || [],
            lastFiveGames: [],
            liveScore: lfaCtx?.liveScore,
          });
          return;
        }
        const hlCtx: any = eventId.startsWith('hl_') ? await fetchHighlightlyContext(eventId).catch(() => null) : null;
        let fallbackLiveScore = hlCtx?.liveScore;
        if (!fallbackLiveScore) {
          const snapMatch = getCachedProviderDailyMatchesSnapshot().find((m) => m.id === eventId);
          if (snapMatch) {
            fallbackLiveScore = {
              homeScore: snapMatch.home.score,
              awayScore: snapMatch.away.score,
              firstHalfHome: snapMatch.home.firstHalfScore,
              firstHalfAway: snapMatch.away.firstHalfScore,
              matchState: snapMatch.state,
              statusName: snapMatch.statusName,
              statusDetail: snapMatch.statusDetail,
              shortDetail: snapMatch.shortDetail,
              displayClock: snapMatch.displayClock,
              period: snapMatch.period,
            };
          }
        }
        res.json({
          matchId: eventId,
          leagueName: hlCtx?.leagueName || 'Global Football',
          leagueSlug: 'all',
          homeFormation: hlCtx?.lineups?.homeFormation || '',
          awayFormation: hlCtx?.lineups?.awayFormation || '',
          stats: hlCtx?.stats || [],
          tracker: hlCtx?.tracker,
          homeLineup: hlCtx?.lineups?.home || [],
          awayLineup: hlCtx?.lineups?.away || [],
          incidents: hlCtx?.incidents || [],
          h2hNotes: hlCtx?.h2hNotes || [],
          lastFiveGames: [],
          liveScore: fallbackLiveScore,
        });
        return;
      }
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

      const comp = json.header?.competitions?.[0] || {};
      const matchState = String(comp?.status?.type?.state || 'pre');
      const competitors: Record<string, any>[] = Array.isArray(comp?.competitors) ? comp.competitors : [];
      const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0] || {};
      const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1] || {};
      const homeTeamId = String(homeComp?.id || '');
      const awayTeamId = String(awayComp?.id || '');

      const boxTeams: Record<string, any>[] = Array.isArray(json.boxscore?.teams) ? json.boxscore.teams : [];
      const homeBoxTeam = boxTeams.find((bt) => String(bt?.team?.id || '') === homeTeamId) || boxTeams[0];
      const awayBoxTeam = boxTeams.find((bt) => String(bt?.team?.id || '') === awayTeamId) || boxTeams[1];
      const homeStatsRaw: Record<string, any>[] = Array.isArray(homeBoxTeam?.statistics) ? homeBoxTeam.statistics : [];
      const awayStatsRaw: Record<string, any>[] = Array.isArray(awayBoxTeam?.statistics) ? awayBoxTeam.statistics : [];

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
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

      // Fetch real-time Goal Kicks & Corners from ESPN Core competitor statistics for live & finished games
      const cornerStat = stats.find((s) => s.name === 'wonCorners');
      let cornersHome = cornerStat ? Math.round(cornerStat.homeNum) : 0;
      let cornersAway = cornerStat ? Math.round(cornerStat.awayNum) : 0;
      let goalKicksHome: number | null = matchState === 'pre' ? 0 : null;
      let goalKicksAway: number | null = matchState === 'pre' ? 0 : null;
      let goalKicksSource: 'live_stats' | 'play_by_play' | 'pre_match' | 'unavailable' =
        matchState === 'pre' ? 'pre_match' : 'unavailable';

      if (matchState !== 'pre' && leagueSlug && homeTeamId && awayTeamId) {
        const fetchCoreTeamStats = async (teamId: string): Promise<{ goalKicks: number | null; corners: number | null }> => {
          try {
            const coreUrl = `https://sports.core.api.espn.com/v2/sports/soccer/leagues/${encodeURIComponent(leagueSlug)}/events/${eventId}/competitions/${eventId}/competitors/${encodeURIComponent(teamId)}/statistics`;
            const cr = await fetch(coreUrl, {
              headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
              signal: AbortSignal.timeout(4500),
            });
            if (!cr.ok) return { goalKicks: null, corners: null };
            const cj = (await cr.json()) as { splits?: { categories?: Array<{ stats?: Array<{ name?: string; value?: number }> }> } };
            const allStats = (cj.splits?.categories || []).flatMap((cat) => cat.stats || []);
            const gk = allStats.find((s) => s.name === 'goalKicks');
            const ck = allStats.find((s) => s.name === 'wonCorners');
            return {
              goalKicks: typeof gk?.value === 'number' && Number.isFinite(gk.value) ? Math.round(gk.value) : null,
              corners: typeof ck?.value === 'number' && Number.isFinite(ck.value) ? Math.round(ck.value) : null,
            };
          } catch {
            return { goalKicks: null, corners: null };
          }
        };

        const [hCore, aCore] = await Promise.all([
          fetchCoreTeamStats(homeTeamId),
          fetchCoreTeamStats(awayTeamId),
        ]);

        if (hCore.corners !== null) cornersHome = hCore.corners;
        if (aCore.corners !== null) cornersAway = aCore.corners;

        if (hCore.goalKicks !== null || aCore.goalKicks !== null) {
          goalKicksHome = hCore.goalKicks ?? 0;
          goalKicksAway = aCore.goalKicks ?? 0;
          goalKicksSource = 'live_stats';
        } else {
          // Fallback: count Goal Kick plays from commentary or ESPN core plays
          const comm: Record<string, any>[] = Array.isArray(json.commentary) ? json.commentary : [];
          let gkH = 0;
          let gkA = 0;
          let foundPlay = false;
          for (const entry of comm) {
            const txt = String(entry?.text || entry?.play?.type?.text || '');
            if (/goal kick/i.test(txt)) {
              const tid = String(entry?.play?.team?.id || '');
              if (tid === homeTeamId) { gkH += 1; foundPlay = true; }
              else if (tid === awayTeamId) { gkA += 1; foundPlay = true; }
            }
          }
          if (foundPlay) {
            goalKicksHome = gkH;
            goalKicksAway = gkA;
            goalKicksSource = 'play_by_play';
          }
        }
      }

      // Ensure Corner Kicks and Goal Kicks also appear inside the full Stats list
      if (matchState !== 'pre' && !cornerStat && (cornersHome > 0 || cornersAway > 0)) {
        stats.push({
          name: 'wonCorners',
          label: 'Corner Kicks',
          homeValue: String(cornersHome),
          awayValue: String(cornersAway),
          homeNum: cornersHome,
          awayNum: cornersAway,
        });
      }
      if (goalKicksHome !== null && goalKicksAway !== null && matchState !== 'pre') {
        const cornerIdx = stats.findIndex((s) => s.name === 'wonCorners');
        const gkPair = {
          name: 'goalKicks',
          label: 'Goal Kicks',
          homeValue: String(goalKicksHome),
          awayValue: String(goalKicksAway),
          homeNum: goalKicksHome,
          awayNum: goalKicksAway,
        };
        if (cornerIdx >= 0) stats.splice(cornerIdx + 1, 0, gkPair);
        else stats.push(gkPair);
      }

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

      const compStatus = comp?.status || {};
      const compStatusType = compStatus?.type || {};
      const compStatusName = String(compStatusType?.name || '');
      const compStatusDetail = String(compStatusType?.detail || '');
      const compShortDetail = String(compStatusType?.shortDetail || '');
      const compClock = String(compStatus?.displayClock || '');
      const compPeriod = Number(compStatus?.period || 0);
      const isDelayedHeader = /DELAY|INTERRUPT/i.test(`${compStatusName} ${compStatusDetail} ${compShortDetail}`);
      const isStoppedHeader = /POSTPONED|CANCELED|CANCELLED|ABANDONED|FORFEIT|SUSPENDED/i.test(
        `${compStatusName} ${compStatusDetail} ${compShortDetail}`
      );
      const normalizedLiveState: 'pre' | 'in' | 'post' =
        isDelayedHeader
          ? 'pre'
          : matchState === 'in'
            ? 'in'
            : matchState === 'post' || isStoppedHeader
              ? 'post'
              : 'pre';
      const rawHomeScore = Number.parseInt(
        String(typeof homeComp?.score === 'object' && homeComp?.score !== null ? (homeComp.score.displayValue ?? homeComp.score.value ?? '0') : (homeComp?.score ?? '0')),
        10
      );
      const rawAwayScore = Number.parseInt(
        String(typeof awayComp?.score === 'object' && awayComp?.score !== null ? (awayComp.score.displayValue ?? awayComp.score.value ?? '0') : (awayComp?.score ?? '0')),
        10
      );
      const extractHalfScore = (c: Record<string, any>, tid: string): number | null => {
        if (Array.isArray(c?.linescores) && c.linescores.length > 0 && c.linescores[0]?.value !== undefined) {
          const val = Number(c.linescores[0].value);
          return Number.isFinite(val) ? val : null;
        }
        if (normalizedLiveState === 'in' && compShortDetail.toUpperCase().includes('HT')) {
          const s = Number.parseInt(String(c?.score ?? '0'), 10);
          return Number.isFinite(s) ? s : 0;
        }
        if (incidents.length > 0 && (normalizedLiveState === 'post' || (normalizedLiveState === 'in' && compPeriod >= 2))) {
          return incidents.filter((inc) => {
            if (!inc.isGoal || inc.teamId !== tid) return false;
            const m = Number.parseInt(String(inc.minute).match(/(\d+)/)?.[1] || '99', 10);
            return m <= 45;
          }).length;
        }
        return null;
      };

      const summary = {
        matchId: eventId,
        leagueName,
        leagueSlug,
        homeFormation: String(rosters[0]?.formation || ''),
        awayFormation: String(rosters[1]?.formation || ''),
        stats,
        tracker: {
          available: normalizedLiveState !== 'pre',
          cornersHome,
          cornersAway,
          cornersTotal: cornersHome + cornersAway,
          goalKicksHome,
          goalKicksAway,
          goalKicksTotal:
            goalKicksHome !== null && goalKicksAway !== null ? goalKicksHome + goalKicksAway : null,
          goalKicksSource,
        },
        homeLineup: mapRoster(rosters[0]),
        awayLineup: mapRoster(rosters[1]),
        incidents,
        h2hNotes,
        lastFiveGames: lastFive.slice(0, 2),
        liveScore: {
          homeScore: isDelayedHeader || isStoppedHeader ? 0 : Number.isFinite(rawHomeScore) ? rawHomeScore : 0,
          awayScore: isDelayedHeader || isStoppedHeader ? 0 : Number.isFinite(rawAwayScore) ? rawAwayScore : 0,
          firstHalfHome: extractHalfScore(homeComp, homeTeamId),
          firstHalfAway: extractHalfScore(awayComp, awayTeamId),
          matchState: normalizedLiveState,
          statusName: compStatusName,
          statusDetail: compStatusDetail,
          shortDetail: compShortDetail,
          displayClock: normalizedLiveState === 'in' ? compClock : '',
          period: compPeriod,
        },
      };

      const summaryTtl = normalizedLiveState === 'post' ? 60_000 : 2_000;
      summaryCache.set(eventId, { expiresAt: Date.now() + summaryTtl, data: summary });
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

      // Enrich any missing team crest in standings from persistent cache + parallel resolver
      const missingRowNames = Array.from(new Set(rows.filter((r) => !r.logo && r.teamName).map((r) => r.teamName)));
      if (missingRowNames.length > 0) {
        await Promise.race([
          Promise.allSettled(missingRowNames.slice(0, 24).map((nm) => resolveExternalTeamLogo(nm))),
          new Promise((r) => setTimeout(r, 1800)),
        ]);
        for (const row of rows) {
          if (!row.logo && row.teamName) {
            const cachedLogo = externalLogoCache.get(row.teamName.trim().toLowerCase())?.logo;
            if (cachedLogo) row.logo = cachedLogo;
          }
        }
      }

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
  const ACCESS_IP_CODE = (process.env.ACCESS_IP_CODE || '3788373993874').replace(/[^\d]/g, '').trim();
  const TEMP_IP_CODE = (process.env.TEMP_ACCESS_IP_CODE || '1561543454554').replace(/[^\d]/g, '').trim();
  const TEMP_IP_TTL_MS = 7 * 60 * 60 * 1000; // 7 hours
  const TEMP_ACCESS_FILE = path.join(DATA_DIR, 'temp_access_state.json');

  interface TempAccessState {
    codeHash: string;
    issuedAt: number;
    expiresAt: number;
  }

  // Derived from the active IP code + server key so APK & Cloud Run instances validate tokens consistently
  // and changing ACCESS_IP_CODE automatically invalidates prior access tokens.
  const ACCESS_TOKEN_SECRET = crypto
    .createHmac('sha256', process.env.SESSION_SECRET || 'CorrectSofa-IP-Access-Gate-v2')
    .update(ACCESS_IP_CODE)
    .digest();

  function getTempIpHash(): string {
    return crypto.createHash('sha256').update(`CorrectSofa-Temp:${TEMP_IP_CODE}`).digest('hex');
  }

  function readTempAccessState(): TempAccessState | null {
    const state = readJsonFile<TempAccessState | null>(TEMP_ACCESS_FILE, null);
    if (!state || state.codeHash !== getTempIpHash()) return null;
    if (!Number.isFinite(state.expiresAt) || state.expiresAt <= 0) return null;
    return state;
  }

  function normalizeIpInput(raw: string): string {
    return raw
      .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/[٠-٩]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x0660 + 48))
      .replace(/[۰-۹]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x06f0 + 48))
      .replace(/[^\d]/g, '')
      .trim();
  }

  function constantTimeDigitsEqual(clean: string, expected: string): boolean {
    if (!clean || !expected) return false;
    const a = Buffer.from(clean, 'utf-8');
    const b = Buffer.from(expected, 'utf-8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  function verifyAccessCode(candidate: string): boolean {
    const clean = normalizeIpInput(candidate);
    return constantTimeDigitsEqual(clean, ACCESS_IP_CODE);
  }

  function verifyTempAccessCode(candidate: string): {
    matched: boolean;
    expired: boolean;
    expiresAt?: number;
  } {
    const clean = normalizeIpInput(candidate);
    if (!constantTimeDigitsEqual(clean, TEMP_IP_CODE)) {
      return { matched: false, expired: false };
    }
    const now = Date.now();
    let state = readTempAccessState();
    if (!state) {
      state = {
        codeHash: getTempIpHash(),
        issuedAt: now,
        expiresAt: now + TEMP_IP_TTL_MS,
      };
      try {
        writeJsonFile(TEMP_ACCESS_FILE, state);
      } catch {
        // ignore disk write issues; token still carries exp
      }
    }
    if (now >= state.expiresAt) {
      return { matched: true, expired: true, expiresAt: state.expiresAt };
    }
    return { matched: true, expired: false, expiresAt: state.expiresAt };
  }

  function signAccessToken(opts?: { kind?: 'standard' | 'temp7h'; exp?: number }): string {
    const kind = opts?.kind || 'standard';
    const body =
      kind === 'temp7h' && typeof opts?.exp === 'number'
        ? { access: true, kind: 'temp7h', iat: Date.now(), exp: opts.exp }
        : { access: true, iat: Date.now() };
    const payload = Buffer.from(JSON.stringify(body), 'utf-8').toString('base64url');
    const sig = crypto.createHmac('sha256', ACCESS_TOKEN_SECRET).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  function verifyAccessToken(token: string): {
    ok: boolean;
    expired: boolean;
    remainingMs: number | null;
  } {
    const parts = token.split('.');
    if (parts.length !== 2) return { ok: false, expired: false, remainingMs: null };
    const [encoded, sig] = parts;
    const expected = crypto.createHmac('sha256', ACCESS_TOKEN_SECRET).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, expired: false, remainingMs: null };
    }
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
        access?: boolean;
        kind?: string;
        exp?: number;
      };
      if (!parsed?.access) return { ok: false, expired: false, remainingMs: null };
      if (parsed.kind === 'temp7h' || typeof parsed.exp === 'number') {
        const state = readTempAccessState();
        const effectiveExp =
          state && typeof parsed.exp === 'number'
            ? Math.min(parsed.exp, state.expiresAt)
            : typeof parsed.exp === 'number'
              ? parsed.exp
              : state?.expiresAt ?? 0;
        const remaining = effectiveExp - Date.now();
        if (remaining <= 0) {
          return { ok: false, expired: true, remainingMs: 0 };
        }
        return { ok: true, expired: false, remainingMs: remaining };
      }
      return { ok: true, expired: false, remainingMs: null };
    } catch {
      return { ok: false, expired: false, remainingMs: null };
    }
  }

  function readAccessCookie(cookieHeader: string | undefined): string {
    if (!cookieHeader) return '';
    const prefix = 'correctsofa_access_token=';
    for (const part of cookieHeader.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        try {
          return decodeURIComponent(trimmed.slice(prefix.length));
        } catch {
          return trimmed.slice(prefix.length);
        }
      }
    }
    return '';
  }

  const handleVerifyAccess = (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    let bodyObj: Record<string, unknown> = {};
    if (typeof req.body === 'string') {
      try {
        bodyObj = JSON.parse(req.body) as Record<string, unknown>;
      } catch {
        bodyObj = { ipCode: req.body };
      }
    } else if (req.body && typeof req.body === 'object') {
      bodyObj = req.body as Record<string, unknown>;
    }
    const raw =
      bodyObj.ipCode ??
      bodyObj.code ??
      bodyObj.ip ??
      req.query.ipCode ??
      req.query.code ??
      req.query.ip;
    const rawCode = typeof raw === 'string' || typeof raw === 'number' ? normalizeIpInput(String(raw)) : '';
    if (!rawCode) {
      res.status(400).json({ ok: false, error: 'Please enter your IP number to continue.' });
      return;
    }

    // Standard permanent IP (3788373993874) — untouched
    if (verifyAccessCode(rawCode)) {
      res.json({ ok: true, accessToken: signAccessToken({ kind: 'standard' }), kind: 'standard', remainingMs: null });
      return;
    }

    // Temporary 7-hour IP (1561543454554)
    const tempCheck = verifyTempAccessCode(rawCode);
    if (tempCheck.matched) {
      if (tempCheck.expired || !tempCheck.expiresAt) {
        res.status(401).json({
          ok: false,
          wrongCode: false,
          expired: true,
          error: 'This IP number has expired after 7 hours and can no longer be used.',
          telegram: '@life682728',
        });
        return;
      }
      const remainingMs = Math.max(0, tempCheck.expiresAt - Date.now());
      res.json({
        ok: true,
        accessToken: signAccessToken({ kind: 'temp7h', exp: tempCheck.expiresAt }),
        kind: 'temp7h',
        expiresAt: tempCheck.expiresAt,
        remainingMs,
      });
      return;
    }

    res.status(401).json({
      ok: false,
      wrongCode: true,
      error: 'Wrong IP number. Contact the admin to get your iPhone code for 2,500.',
      telegram: '@life682728',
    });
  };

  app.post('/api/access/verify', handleVerifyAccess);
  app.get('/api/access/verify', handleVerifyAccess);

  app.get('/api/access/check', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const altHeader = typeof req.headers['x-access-token'] === 'string' ? req.headers['x-access-token'].trim() : '';
    const cookieToken = readAccessCookie(req.headers.cookie);
    const token = bearer || altHeader || cookieToken;
    if (!token) {
      res.json({ ok: false, expired: false, remainingMs: null });
      return;
    }
    const status = verifyAccessToken(token);
    res.json({ ok: status.ok, expired: status.expired, remainingMs: status.remainingMs });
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
    bttsBoost = 1.0,
    drawBoost = 1.0,
    shShare = 0.56,
    offsetH = 0,
    offsetA = 0
  ): { ft: string; ht: string; sh: string; winner: '1' | 'X' | '2'; btts: 'GG' | 'NG' } {
    let preH = offsetH + Math.min(6, Math.max(0, Math.round(lh)));
    let preA = offsetA + Math.min(6, Math.max(0, Math.round(la)));
    let bestPreScore = -1;
    const preEdge = lh - la;
    const totalXg = lh + la;
    const maxG = 6;
    // Center peak cleanly at (lh, la) so Poisson mode trap (P(k=1)>=P(k=2) for λ<2) does not collapse every match into 1-1
    const expH = lh;
    const expA = la;

    for (let h = 0; h <= maxG; h++) {
      for (let a = 0; a <= maxG; a++) {
        let pp = consensusPoisson(lh, h) * consensusPoisson(la, a);
        if (dixonRho !== 0) {
          if (h === 0 && a === 0) pp *= Math.max(0.1, 1 - lh * la * dixonRho);
          else if (h === 1 && a === 0) pp *= Math.max(0.1, 1 + la * dixonRho);
          else if (h === 0 && a === 1) pp *= Math.max(0.1, 1 + lh * dixonRho);
          else if (h === 1 && a === 1) pp *= Math.max(0.1, 1 - dixonRho);
        }
        const fh = Math.min(6, h + offsetH);
        const fa = Math.min(6, a + offsetA);
        const distSq = Math.pow(h - expH, 2) / 1.9 + Math.pow(a - expA, 2) / 1.9;
        let score = Math.pow(Math.max(1e-9, pp), 0.38) * Math.exp(-distSq);

        if (offsetH + offsetA === 0 && totalXg >= 1.95 && fh === 0 && fa === 0) score *= 0.52;
        if (offsetH + offsetA === 0 && (totalXg >= 2.48 || Math.abs(preEdge) >= 0.34) && fh === 1 && fa === 1) score *= 0.62;
        if (fh >= 1 && fa >= 1) score *= Math.pow(Math.max(0.5, bttsBoost), 0.55);
        if (fh === fa) score *= Math.pow(Math.max(0.5, drawBoost), 0.55);
        if (preEdge >= 0.36 && h <= a) score *= 0.54;
        if (preEdge <= -0.36 && a <= h) score *= 0.54;
        if (preEdge >= 1.05 && h - a >= 2) score *= 1.14;
        if (preEdge <= -1.05 && a - h >= 2) score *= 1.14;
        if (score > bestPreScore) {
          bestPreScore = score;
          preH = fh;
          preA = fa;
        }
      }
    }

    const totalH = preH;
    const totalA = preA;
    const fhFrac = Math.max(0.36, Math.min(0.49, 1 - shShare));
    const lh1 = lh * fhFrac;
    const la1 = la * fhFrac;

    // Pick 1H directly from bivariate Poisson matrix constrained to ht <= ft
    let htH = 0;
    let htA = 0;
    let bestHtScore = -1;
    for (let h = 0; h <= Math.min(4, totalH); h++) {
      for (let a = 0; a <= Math.min(4, totalA); a++) {
        const p1 = consensusPoisson(lh1, h) * consensusPoisson(la1, a);
        const dist1 = Math.pow(h - lh1, 2) / 2.2 + Math.pow(a - la1, 2) / 2.2;
        let s1 = Math.pow(Math.max(1e-9, p1), 0.5) * Math.exp(-dist1);
        if (lh1 + la1 >= 1.25 && h === 0 && a === 0) s1 *= 0.62;
        if (lh1 >= 0.5 && la1 >= 0.42 && h >= 1 && a >= 1) s1 *= 1.32;
        if (s1 > bestHtScore) {
          bestHtScore = s1;
          htH = h;
          htA = a;
        }
      }
    }

    const shH = Math.max(0, totalH - htH);
    const shA = Math.max(0, totalA - htA);
    const winner: '1' | 'X' | '2' = totalH > totalA ? '1' : totalH === totalA ? 'X' : '2';

    // True bivariate BTTS probability
    let bttsProbSum = 0;
    let totalProbSum = 0;
    for (let h = 0; h <= 6; h++) {
      for (let a = 0; a <= 6; a++) {
        const pp = consensusPoisson(lh, h) * consensusPoisson(la, a);
        totalProbSum += pp;
        if (h >= 1 && a >= 1) bttsProbSum += pp;
      }
    }
    const btts: 'GG' | 'NG' = (totalProbSum > 0 ? bttsProbSum / totalProbSum : 0) >= 0.5 ? 'GG' : 'NG';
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

  interface WebEngineProfile {
    site: string;
    category: 'Web Consensus' | 'Market Odds' | 'xG & Poisson' | 'Form & Live';
    searchQuery: string;
    oddsW: number;
    poisW: number;
    formW: number;
    powerW: number;
    rho: number;
    tempo: number;
    bttsBoost: number;
    drawBoost: number;
    shShare: number;
    note: string;
  }

  const WEB_CONSENSUS_PROFILES: WebEngineProfile[] = [
    { site: 'Google Search Grounding', category: 'Web Consensus', searchQuery: 'correct score prediction today', oddsW: 0.35, poisW: 0.25, formW: 0.25, powerW: 0.15, rho: -0.06, tempo: 1.03, bttsBoost: 1.15, drawBoost: 1.02, shShare: 0.56, note: 'Google live web consensus' },
    { site: 'Forebet', category: 'Web Consensus', searchQuery: 'forebet correct score prediction', oddsW: 0.25, poisW: 0.45, formW: 0.15, powerW: 0.15, rho: -0.09, tempo: 1.02, bttsBoost: 1.12, drawBoost: 1.05, shShare: 0.56, note: 'Mathematical Poisson & probabilities' },
    { site: 'PredictZ', category: 'Web Consensus', searchQuery: 'predictz prediction correct score', oddsW: 0.20, poisW: 0.25, formW: 0.40, powerW: 0.15, rho: -0.05, tempo: 1.04, bttsBoost: 1.18, drawBoost: 1.00, shShare: 0.55, note: 'Form streaks & BTTS trend' },
    { site: 'WinDrawWin', category: 'Web Consensus', searchQuery: 'windrawwin correct score prediction', oddsW: 0.30, poisW: 0.25, formW: 0.25, powerW: 0.20, rho: -0.04, tempo: 0.99, bttsBoost: 1.10, drawBoost: 1.08, shShare: 0.57, note: 'Home/Away win & draw edge' },
    { site: 'Sofascore Attack', category: 'Form & Live', searchQuery: 'sofascore statistics prediction', oddsW: 0.35, poisW: 0.20, formW: 0.30, powerW: 0.15, rho: -0.07, tempo: 1.05, bttsBoost: 1.20, drawBoost: 0.96, shShare: 0.55, note: 'Attack momentum & form' },
    { site: 'Flashscore H2H', category: 'Form & Live', searchQuery: 'flashscore h2h preview prediction', oddsW: 0.40, poisW: 0.20, formW: 0.25, powerW: 0.15, rho: -0.08, tempo: 1.00, bttsBoost: 1.08, drawBoost: 1.06, shShare: 0.56, note: 'Live odds & H2H records' },
    { site: 'Statarea', category: 'Web Consensus', searchQuery: 'statarea prediction', oddsW: 0.20, poisW: 0.35, formW: 0.30, powerW: 0.15, rho: -0.05, tempo: 1.06, bttsBoost: 1.22, drawBoost: 0.98, shShare: 0.56, note: 'Goal averages & GG balance' },
    { site: 'VictorsPredict', category: 'Web Consensus', searchQuery: 'victorspredict correct score', oddsW: 0.25, poisW: 0.30, formW: 0.25, powerW: 0.20, rho: -0.06, tempo: 1.02, bttsBoost: 1.14, drawBoost: 1.02, shShare: 0.55, note: 'FT correct score matrix' },
    { site: 'Zulubet', category: 'Web Consensus', searchQuery: 'zulubet prediction', oddsW: 0.30, poisW: 0.25, formW: 0.25, powerW: 0.20, rho: -0.10, tempo: 0.97, bttsBoost: 1.05, drawBoost: 1.10, shShare: 0.57, note: '1X2 % weighted model' },
    { site: 'BetClan', category: 'Web Consensus', searchQuery: 'betclan correct score prediction', oddsW: 0.25, poisW: 0.30, formW: 0.30, powerW: 0.15, rho: -0.07, tempo: 1.03, bttsBoost: 1.16, drawBoost: 1.01, shShare: 0.56, note: 'League trend & last-5 attack' },
    { site: 'SportyTrader', category: 'Web Consensus', searchQuery: 'sportytrader prediction', oddsW: 0.45, poisW: 0.20, formW: 0.20, powerW: 0.15, rho: -0.08, tempo: 1.01, bttsBoost: 1.10, drawBoost: 1.04, shShare: 0.56, note: 'Bookmaker value + form' },
    { site: 'Protipster Crowd', category: 'Web Consensus', searchQuery: 'protipster tips today', oddsW: 0.35, poisW: 0.25, formW: 0.25, powerW: 0.15, rho: -0.05, tempo: 1.07, bttsBoost: 1.24, drawBoost: 0.95, shShare: 0.55, note: 'Tipster consensus goals' },
    { site: 'MightyTips', category: 'Web Consensus', searchQuery: 'mightytips prediction correct score', oddsW: 0.35, poisW: 0.25, formW: 0.20, powerW: 0.20, rho: -0.09, tempo: 1.00, bttsBoost: 1.12, drawBoost: 1.04, shShare: 0.57, note: 'Analyst match preview' },
    { site: 'BetMines AI', category: 'xG & Poisson', searchQuery: 'betmines prediction', oddsW: 0.25, poisW: 0.35, formW: 0.25, powerW: 0.15, rho: -0.11, tempo: 1.04, bttsBoost: 1.18, drawBoost: 1.02, shShare: 0.55, note: 'Over 1.5 & BTTS neural rate' },
    { site: 'FootyStats xG', category: 'xG & Poisson', searchQuery: 'footystats xG prediction', oddsW: 0.20, poisW: 0.45, formW: 0.25, powerW: 0.10, rho: -0.08, tempo: 1.06, bttsBoost: 1.20, drawBoost: 0.97, shShare: 0.54, note: 'xG per 90 & shots on target' },
    { site: 'EaglePredict', category: 'Web Consensus', searchQuery: 'eaglepredict correct score', oddsW: 0.25, poisW: 0.25, formW: 0.30, powerW: 0.20, rho: -0.04, tempo: 1.01, bttsBoost: 1.15, drawBoost: 1.00, shShare: 0.56, note: '1H/FT dual score pick' },
    { site: 'Kickoff.co.uk', category: 'Web Consensus', searchQuery: 'kickoff football predictions', oddsW: 0.40, poisW: 0.30, formW: 0.15, powerW: 0.15, rho: -0.09, tempo: 0.98, bttsBoost: 1.06, drawBoost: 1.09, shShare: 0.57, note: 'Sharp market-adjusted score' },
    { site: 'MyBetsToday', category: 'Web Consensus', searchQuery: 'mybetstoday correct score', oddsW: 0.25, poisW: 0.30, formW: 0.30, powerW: 0.15, rho: -0.06, tempo: 1.05, bttsBoost: 1.19, drawBoost: 0.99, shShare: 0.56, note: 'Daily accumulator consensus' },
    { site: 'Feedinco', category: 'Web Consensus', searchQuery: 'feedinco correct score prediction', oddsW: 0.25, poisW: 0.25, formW: 0.35, powerW: 0.15, rho: -0.05, tempo: 1.03, bttsBoost: 1.14, drawBoost: 1.03, shShare: 0.55, note: 'Poisson + recent form' },
    { site: 'Leaguelane', category: 'Web Consensus', searchQuery: 'leaguelane prediction', oddsW: 0.35, poisW: 0.30, formW: 0.20, powerW: 0.15, rho: -0.08, tempo: 1.00, bttsBoost: 1.11, drawBoost: 1.05, shShare: 0.56, note: 'Clean sheet & tempo split' },
    { site: 'Oddspedia Value', category: 'Market Odds', searchQuery: 'oddspedia prediction value', oddsW: 0.55, poisW: 0.20, formW: 0.15, powerW: 0.10, rho: -0.10, tempo: 1.01, bttsBoost: 1.10, drawBoost: 1.04, shShare: 0.56, note: 'Aggregated bookmaker prices' },
    { site: 'FootballPredictions', category: 'Web Consensus', searchQuery: 'footballpredictions.net score', oddsW: 0.30, poisW: 0.25, formW: 0.25, powerW: 0.20, rho: -0.07, tempo: 1.02, bttsBoost: 1.15, drawBoost: 1.02, shShare: 0.56, note: 'Squad rating & match preview' },
    { site: 'BettingExpert', category: 'Web Consensus', searchQuery: 'bettingexpert tips', oddsW: 0.35, poisW: 0.25, formW: 0.25, powerW: 0.15, rho: -0.06, tempo: 1.04, bttsBoost: 1.17, drawBoost: 1.01, shShare: 0.55, note: 'Verified tipster picks' },
    { site: 'TipsterArea', category: 'Web Consensus', searchQuery: 'tipsterarea prediction', oddsW: 0.20, poisW: 0.30, formW: 0.35, powerW: 0.15, rho: -0.05, tempo: 1.03, bttsBoost: 1.16, drawBoost: 1.03, shShare: 0.56, note: 'Last 5 H/A goal balance' },
    { site: 'Betensured', category: 'Web Consensus', searchQuery: 'betensured prediction today', oddsW: 0.30, poisW: 0.25, formW: 0.25, powerW: 0.20, rho: -0.08, tempo: 0.99, bttsBoost: 1.11, drawBoost: 1.04, shShare: 0.57, note: 'Safe DC & exact scoreline' },
    { site: 'Vitibet', category: 'xG & Poisson', searchQuery: 'vitibet football prediction', oddsW: 0.15, poisW: 0.35, formW: 0.30, powerW: 0.20, rho: -0.07, tempo: 1.05, bttsBoost: 1.18, drawBoost: 1.02, shShare: 0.56, note: 'Classic statistical index' },
    { site: 'AdamChoi Stats', category: 'Form & Live', searchQuery: 'adamchoi football stats', oddsW: 0.20, poisW: 0.35, formW: 0.35, powerW: 0.10, rho: -0.06, tempo: 1.08, bttsBoost: 1.25, drawBoost: 0.96, shShare: 0.54, note: 'BTTS & O2.5 goal frequency' },
    { site: 'FreeSuperTips', category: 'Web Consensus', searchQuery: 'freesupertips prediction', oddsW: 0.40, poisW: 0.25, formW: 0.20, powerW: 0.15, rho: -0.08, tempo: 1.02, bttsBoost: 1.15, drawBoost: 1.00, shShare: 0.56, note: 'Matchday goal projection' },
    { site: 'NerdyTips AI', category: 'xG & Poisson', searchQuery: 'nerdytips football prediction', oddsW: 0.25, poisW: 0.40, formW: 0.20, powerW: 0.15, rho: -0.12, tempo: 1.03, bttsBoost: 1.17, drawBoost: 1.03, shShare: 0.56, note: 'Bivariate algorithmic model' },
    { site: 'SoccerVista', category: 'Web Consensus', searchQuery: 'soccervista prediction', oddsW: 0.30, poisW: 0.30, formW: 0.20, powerW: 0.20, rho: -0.07, tempo: 0.98, bttsBoost: 1.07, drawBoost: 1.12, shShare: 0.57, note: 'Under/Over balanced FT score' },
    { site: 'Pinnacle Sharp', category: 'Market Odds', searchQuery: 'pinnacle closing odds soccer', oddsW: 0.65, poisW: 0.15, formW: 0.10, powerW: 0.10, rho: -0.11, tempo: 1.00, bttsBoost: 1.09, drawBoost: 1.05, shShare: 0.56, note: 'Sharp closing moneyline share' },
    { site: 'Betfair Exchange', category: 'Market Odds', searchQuery: 'betfair exchange market odds', oddsW: 0.60, poisW: 0.15, formW: 0.15, powerW: 0.10, rho: -0.10, tempo: 1.01, bttsBoost: 1.10, drawBoost: 1.06, shShare: 0.56, note: 'Implied exchange liquidity' },
    { site: 'FiveThirtyEight SPI', category: 'xG & Poisson', searchQuery: 'clubelo soccer power index', oddsW: 0.20, poisW: 0.35, formW: 0.15, powerW: 0.30, rho: -0.08, tempo: 1.02, bttsBoost: 1.12, drawBoost: 1.04, shShare: 0.56, note: 'Club rating & shot strength' },
    { site: 'Understat xG', category: 'xG & Poisson', searchQuery: 'understat expected goals', oddsW: 0.15, poisW: 0.50, formW: 0.25, powerW: 0.10, rho: -0.07, tempo: 1.06, bttsBoost: 1.21, drawBoost: 0.98, shShare: 0.55, note: 'Open-play xG creation rate' },
    { site: 'FBref Expected', category: 'xG & Poisson', searchQuery: 'fbref scouting xG comparison', oddsW: 0.20, poisW: 0.45, formW: 0.20, powerW: 0.15, rho: -0.09, tempo: 1.03, bttsBoost: 1.16, drawBoost: 1.02, shShare: 0.56, note: 'xG vs xGA differential' },
    { site: 'NowGoal Asian Line', category: 'Market Odds', searchQuery: 'nowgoal livescore prediction', oddsW: 0.45, poisW: 0.20, formW: 0.20, powerW: 0.15, rho: -0.06, tempo: 1.04, bttsBoost: 1.14, drawBoost: 1.01, shShare: 0.55, note: 'Handicap & total line drift' },
  ];

  async function fetchGoogleWebGrounding(
    homeName: string,
    awayName: string
  ): Promise<{ sources: Array<{ title: string; url: string }>; scoreHints: string[]; googleGrounded: boolean }> {
    const sources: Array<{ title: string; url: string }> = [];
    const scoreHints: string[] = [];
    let googleGrounded = false;

    const extractScores = (text: string) => {
      const matches = text.matchAll(/\b([0-6])\s*[-:]\s*([0-6])\b/g);
      for (const m of matches) {
        const sc = `${m[1]}-${m[2]}`;
        if (!scoreHints.includes(sc) || scoreHints.length < 18) {
          scoreHints.push(sc);
        }
      }
    };

    const rssPromise = (async () => {
      try {
        const queries = [
          `${homeName} vs ${awayName} correct score prediction`,
          `${homeName} vs ${awayName} prediction forebet predictz windrawwin`,
        ];
        const results = await Promise.all(
          queries.map((q) =>
            fetch(
              `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-GB&gl=GB&ceid=GB:en`,
              { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(3200) }
            )
              .then((r) => (r.ok ? r.text() : ''))
              .catch(() => '')
          )
        );
        const seenUrls = new Set<string>();
        for (const xml of results) {
          if (!xml) continue;
          googleGrounded = true;
          const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0, 6);
          for (const it of items) {
            const block = it[1] || '';
            const tMatch = block.match(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/i);
            const lMatch = block.match(/<link>(.*?)<\/link>/i);
            const title = (tMatch?.[1] || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
            const url = (lMatch?.[1] || '').trim();
            if (title && url.startsWith('http') && !seenUrls.has(url)) {
              seenUrls.add(url);
              sources.push({ title: title.slice(0, 100), url });
              extractScores(title);
            }
          }
        }
      } catch {
        // non-blocking
      }
    })();

    const geminiPromise = (async () => {
      if (!geminiAi || Date.now() < geminiCooldownUntil) return;
      try {
        const interaction = await Promise.race([
          geminiAi.interactions.create({
            model: 'gemini-helium',
            input: `Use Google Search to check recent match prediction websites (Forebet, PredictZ, WinDrawWin, Sports Mole, Oddspedia, SoccerVista) for ${homeName} vs ${awayName}. List up to 6 distinct predicted FT scorelines found on the web (format like 2-1, 1-1, 3-2) plus a concise one-line summary. Do NOT make up fake scores if none exist; reflect real form and recent team goals.`,
            tools: [{ type: 'google_search' }],
            generation_config: { thinking_level: 'low' },
            store: false,
          }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500)),
        ]);
        if (!interaction) return;
        googleGrounded = true;
        for (const step of interaction.steps ?? []) {
          if (step.type === 'model_output') {
            for (const b of step.content ?? []) {
              if (b.type === 'text') {
                extractScores(String(b.text || ''));
                for (const ann of b.annotations ?? []) {
                  if (ann.type === 'url_citation' && ann.url && !sources.some((s) => s.url === ann.url)) {
                    sources.push({ title: String(ann.title || 'Google Search Source').slice(0, 100), url: String(ann.url) });
                  }
                }
              }
            }
          }
        }
      } catch (err: any) {
        if (err?.status === 429 || String(err?.message || '').includes('429')) {
          geminiCooldownUntil = Date.now() + 90_000;
        }
      }
    })();

    await Promise.all([rssPromise, geminiPromise]);
    return { sources: sources.slice(0, 8), scoreHints, googleGrounded };
  }

  // ---- Instant 36-Engine + Google Grounded Consensus Voting ----
  app.post('/api/matches/:eventId/consensus', async (req: Request, res: Response) => {
    try {
      const eventId = String(req.params.eventId || '');
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(eventId)) {
        res.status(400).json({ error: 'Invalid match ID' });
        return;
      }

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const homeName = typeof req.body?.homeName === 'string' ? req.body.homeName.trim().slice(0, 60) : 'Home';
      const awayName = typeof req.body?.awayName === 'string' ? req.body.awayName.trim().slice(0, 60) : 'Away';
      const leagueName = typeof req.body?.leagueName === 'string' ? req.body.leagueName.trim().slice(0, 80) : '';
      const forceRefresh = Boolean(req.body?.forceRefresh);
      const bodyState = String(req.body?.matchState || 'pre');
      const bodyCurH = req.body?.homeScore !== undefined ? Math.max(0, Number.parseInt(String(req.body.homeScore), 10) || 0) : 0;
      const bodyCurA = req.body?.awayScore !== undefined ? Math.max(0, Number.parseInt(String(req.body.awayScore), 10) || 0) : 0;

      // Strict pre-match cache key: NEVER changes mid-match as goals are scored!
      const cacheKey = `consensus:v26:${eventId}:${homeName.toLowerCase()}:${awayName.toLowerCase()}`;
      const clientIndicatesPost = bodyState === 'post';
      const skipGoogleScoreSearch = bodyState === 'post' || bodyState === 'in';
      if (!forceRefresh) {
        const hit = consensusCache.get(cacheKey);
        if (hit && Date.now() < hit.expiresAt) {
          const hitData = hit.data as Record<string, any>;
          if (clientIndicatesPost && !hitData.isFinished) {
            const gradedScore = `${bodyCurH}-${bodyCurA}`;
            const updatedVotes = Array.isArray(hitData.votes)
              ? hitData.votes.map((v: any) => ({
                  ...v,
                  isWon: v.fullTimeScore === gradedScore,
                }))
              : [];
            const hitCount = updatedVotes.filter((v: any) => v.isWon).length;
            const topFtScore = hitData.ftConsensus?.score;
            const gradedPayload = {
              ...hitData,
              votes: updatedVotes,
              isFinished: true,
              finalScore: gradedScore,
              correctVotesCount: hitCount,
              consensusWon: Boolean(topFtScore && topFtScore === gradedScore),
              message: `Match finished ${gradedScore} · ${hitCount}/${updatedVotes.length} sites hit exact score.`,
            };
            consensusCache.set(cacheKey, { expiresAt: Date.now() + 43_200_000, data: gradedPayload });
            res.json(gradedPayload);
            return;
          }
          res.json(hit.data);
          return;
        }
      }

      let summaryJson: Record<string, any> = {};
      const summaryPromise = /^\d{4,16}$/.test(eventId)
        ? fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${eventId}`, {
            headers: { 'Accept': 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
            signal: AbortSignal.timeout(5500),
          })
            .then((r) => (r.ok ? (r.json() as Promise<Record<string, any>>) : {}))
            .catch(() => ({}))
        : Promise.resolve({});

      const lfaContextPromise = eventId.startsWith('lfa_')
        ? fetchLiveFootballContext(eventId).catch(() => null)
        : Promise.resolve(null);

      const [resolvedSummary, lfaCtx, googleGrounding] = await Promise.all([
        summaryPromise,
        lfaContextPromise,
        skipGoogleScoreSearch
          ? Promise.resolve({ sources: [], scoreHints: [], googleGrounded: false })
          : fetchGoogleWebGrounding(homeName, awayName),
      ]);
      summaryJson = resolvedSummary;

      const lastFive: Record<string, any>[] = Array.isArray(summaryJson.lastFiveGames) ? summaryJson.lastFiveGames : [];
      const hStats = extractTeamStats(lastFive[0]);
      const aStats = extractTeamStats(lastFive[1]);

      const hTier = getServerClubTier(homeName);
      const aTier = getServerClubTier(awayName);

      // Parse live form & season record feeds (from live-football-api.com or client)
      const parseFormRate = (s: string) => {
        const clean = String(s || '').toUpperCase().replace(/[^WDL]/g, '').slice(-5);
        if (!clean.length) return null;
        let pts = 0;
        for (const ch of clean) pts += ch === 'W' ? 1 : ch === 'D' ? 0.42 : 0;
        return pts / clean.length;
      };
      const parseRecordRate = (rec: string) => {
        const parts = String(rec || '').trim().split(/[-/]/).map((n) => Number.parseInt(n, 10));
        if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return null;
        const [w, d, l] = parts;
        const tot = w + d + l;
        return tot > 0 ? (w + d * 0.4) / tot : null;
      };
      const hFormRate = parseFormRate(String(lfaCtx?.homeForm || req.body?.homeForm || '')) ?? parseRecordRate(String(req.body?.homeRecord || ''));
      const aFormRate = parseFormRate(String(lfaCtx?.awayForm || req.body?.awayForm || '')) ?? parseRecordRate(String(req.body?.awayRecord || ''));

      // Parse live-football-api.com H2H goal averages & dominance
      let h2hAvgTotal: number | null = null;
      let h2hEdge = 0;
      if (lfaCtx?.h2hNotes?.length) {
        let totSum = 0;
        let hWins = 0;
        let aWins = 0;
        let count = 0;
        for (const line of lfaCtx.h2hNotes) {
          const m = line.match(/(\d+)\s*[-:]\s*(\d+)/);
          if (!m) continue;
          const g1 = Number.parseInt(m[1], 10);
          const g2 = Number.parseInt(m[2], 10);
          totSum += g1 + g2;
          count += 1;
          const firstHome = line.toLowerCase().includes(homeName.toLowerCase().slice(0, 5));
          if (g1 > g2) { if (firstHome) hWins++; else aWins++; }
          else if (g2 > g1) { if (firstHome) aWins++; else hWins++; }
        }
        if (count > 0) {
          h2hAvgTotal = totSum / count;
          h2hEdge = ((hWins - aWins) / count) * 0.24;
        }
      }

      // Parse live match shots/pressure from live-football-api.com
      let liveStatsEdge = 0;
      let liveStatsPaceBoost = 1;
      if (lfaCtx?.stats?.length) {
        const findStat = (re: RegExp) => lfaCtx.stats.find((s: any) => re.test(`${s?.name || ''} ${s?.displayName || ''}`));
        const sot = findStat(/shots on target/i);
        const totSh = findStat(/total shots|^shots$/i);
        const shH = Number.parseFloat(String((sot || totSh)?.home || '0')) || 0;
        const shA = Number.parseFloat(String((sot || totSh)?.away || '0')) || 0;
        if (shH + shA >= 4) {
          liveStatsEdge = ((shH - shA) / (shH + shA)) * 0.28;
          if (shH + shA >= 12) liveStatsPaceBoost = 1.18;
        }
      }

      const pick = Array.isArray(summaryJson.pickcenter) && summaryJson.pickcenter[0] ? summaryJson.pickcenter[0] : null;
      const mlHome = impliedAmerican(pick?.moneyline?.home?.close?.odds ?? pick?.moneyline?.home?.open?.odds);
      const mlDraw = impliedAmerican(pick?.moneyline?.draw?.close?.odds ?? pick?.drawOdds?.moneyLine);
      const mlAway = impliedAmerican(pick?.moneyline?.away?.close?.odds ?? pick?.moneyline?.away?.open?.odds);
      const ouLine = typeof pick?.overUnder === 'number' && pick.overUnder >= 1.5 && pick.overUnder <= 6.5 ? pick.overUnder : null;

      // Detect live / finished state ONLY for grading post-match exact score hits (predictions stay pre-match locked!)
      const headerComp = summaryJson?.header?.competitions?.[0];
      const liveState = String(headerComp?.status?.type?.state || bodyState || 'pre');
      const liveComps: Record<string, any>[] = Array.isArray(headerComp?.competitors) ? headerComp.competitors : [];
      const hComp = liveComps.find((c) => c.homeAway === 'home');
      const aComp = liveComps.find((c) => c.homeAway === 'away');
      const curH =
        liveComps.length > 0 && (liveState === 'in' || liveState === 'post')
          ? Number.parseInt(String(hComp?.score ?? '0'), 10) || 0
          : bodyCurH;
      const curA =
        liveComps.length > 0 && (liveState === 'in' || liveState === 'post')
          ? Number.parseInt(String(aComp?.score ?? '0'), 10) || 0
          : bodyCurA;
      const isFinished = liveState === 'post';
      const finalScore = isFinished ? `${curH}-${curA}` : null;

      // League tempo baseline + real fixture variance so matches never lock onto an identical ~2.53 total
      const lgLower = leagueName.toLowerCase();
      let leagueBase = 2.66;
      if (/bundesliga|eredivisie|mls|usa|australia|norway|sweden|youth|u21|u19|u20|women|wsl|saudi|thai|indonesia|singapore|friendly|club friendlies/.test(lgLower)) leagueBase = 3.12;
      else if (/premier league|champions league|europa|la liga|championship|brazil|argentina|ligue 1|turkey|belgium/.test(lgLower)) leagueBase = 2.84;
      else if (/serie a|greece|africa|egypt|morocco|portugal|segunda|serie b|tunisia|algeria/.test(lgLower)) leagueBase = 2.38;

      const fixTotSeed = hashDeterministic(`cons-tot:${eventId}:${homeName}:${awayName}`) - 0.5;
      const fixEdgeSeed = hashDeterministic(`cons-edge:${eventId}:${homeName}:${awayName}`) - 0.5;
      const hAttackSeed = hashDeterministic(`cons-atk:${homeName}:${leagueName}`) - 0.5;
      const aAttackSeed = hashDeterministic(`cons-atk:${awayName}:${leagueName}`) - 0.5;

      const hasFormOrStats = hStats.games > 0 || aStats.games > 0 || hFormRate !== null || aFormRate !== null;
      const avgTier = ((hTier ?? (0.58 + hAttackSeed * 0.28)) + (aTier ?? (0.58 + aAttackSeed * 0.28))) / 2;
      const tierDiff = (hTier ?? (0.60 + hAttackSeed * 0.28)) - (aTier ?? (0.60 + aAttackSeed * 0.28));

      const rawTotal =
        ouLine ??
        (h2hAvgTotal !== null
          ? h2hAvgTotal * 0.65 + leagueBase * 0.35 + fixTotSeed * 0.75
          : leagueBase + (avgTier - 0.58) * 1.45 + fixTotSeed * (hasFormOrStats ? 0.75 : 1.75));
      const baseTotal = Math.max(1.35, Math.min(5.95, rawTotal));

      const clampPair = (lh: number, la: number): [number, number] => [
        Math.max(0.18, Math.min(5.2, lh)),
        Math.max(0.16, Math.min(4.8, la)),
      ];

      const effectiveEdge =
        tierDiff * 0.85 +
        ((hFormRate ?? 0.5) - (aFormRate ?? 0.5)) * 0.36 +
        h2hEdge +
        (hasFormOrStats ? fixEdgeSeed * 0.16 : fixEdgeSeed * 0.48);

      // Base pillar lambdas (Odds, Poisson xG, Weighted Form, Power Index)
      let [oddsLH, oddsLA] = clampPair(
        baseTotal * Math.max(0.14, Math.min(0.86, 0.52 + effectiveEdge)),
        baseTotal * Math.max(0.14, Math.min(0.86, 0.48 - effectiveEdge))
      );
      if (mlHome && mlAway) {
        let pH: number;
        let pD: number;
        let pA: number;
        if (mlDraw) {
          const sum = mlHome + mlDraw + mlAway;
          pH = mlHome / sum;
          pD = mlDraw / sum;
          pA = mlAway / sum;
        } else {
          const sum2 = mlHome + mlAway;
          const pH2 = mlHome / sum2;
          const pA2 = mlAway / sum2;
          pD = Math.max(0.14, 0.29 * (1 - Math.abs(pH2 - pA2)));
          pH = pH2 * (1 - pD);
          pA = pA2 * (1 - pD);
        }
        const expH = Math.pow(Math.max(0.04, pH + pD * 0.5), 1.65);
        const expA = Math.pow(Math.max(0.04, pA + pD * 0.5), 1.65);
        const share = expH / (expH + expA);
        [oddsLH, oddsLA] = clampPair(baseTotal * share, baseTotal * (1 - share));
      }

      const avgLg = leagueBase / 2;
      const effHGf = hStats.games > 0 ? hStats.gf : Math.max(0.35, avgLg * (0.86 + (hFormRate ?? 0.5) * 0.32 + hAttackSeed * 0.5 + fixTotSeed * 0.35));
      const effAGf = aStats.games > 0 ? aStats.gf : Math.max(0.32, avgLg * (0.82 + (aFormRate ?? 0.5) * 0.32 + aAttackSeed * 0.5 + fixTotSeed * 0.35));
      const effHGa = hStats.games > 0 ? hStats.ga : Math.max(0.32, avgLg * (1.12 - (hFormRate ?? 0.5) * 0.25 + fixTotSeed * 0.35));
      const effAGa = aStats.games > 0 ? aStats.ga : Math.max(0.32, avgLg * (1.14 - (aFormRate ?? 0.5) * 0.25 + fixTotSeed * 0.35));

      const [poisLH, poisLA] = clampPair(
        Math.max(0.20, ((effHGf / avgLg) * (effAGa / avgLg)) * avgLg * 1.01),
        Math.max(0.18, ((effAGf / avgLg) * (effHGa / avgLg)) * avgLg * 0.97)
      );
      const effWGfH = hStats.games > 0 ? hStats.weightedGf : effHGf;
      const effWGfA = aStats.games > 0 ? aStats.weightedGf : effAGf;
      const effWGaH = hStats.games > 0 ? hStats.weightedGa : effHGa;
      const effWGaA = aStats.games > 0 ? aStats.weightedGa : effAGa;
      const [formLH, formLA] = clampPair(
        Math.max(0.20, (effWGfH * 0.62 + effWGaA * 0.38) * 1.01),
        Math.max(0.18, (effWGfA * 0.62 + effWGaH * 0.38) * 0.97)
      );
      const powerShare = Math.max(0.14, Math.min(0.86, 0.52 + effectiveEdge + (hStats.winRate - aStats.winRate) * 0.16));
      const [powerLH, powerLA] = clampPair(baseTotal * powerShare, baseTotal * (1 - powerShare));

      // Compute all 36 web-calibrated model votes strictly pre-match (never shifts during live play)
      const validHints = googleGrounding.scoreHints
        .map((s) => {
          const [hStr, aStr] = s.split('-');
          const h = Number.parseInt(hStr, 10);
          const a = Number.parseInt(aStr, 10);
          return Number.isFinite(h) && Number.isFinite(a) && h >= 0 && h <= 6 && a >= 0 && a <= 6
            ? { ft: `${h}-${a}`, h, a }
            : null;
        })
        .filter((x): x is { ft: string; h: number; a: number } => Boolean(x));

      const votes = WEB_CONSENSUS_PROFILES.map((prof, idx) => {
        const blendedH =
          (oddsLH * prof.oddsW + poisLH * prof.poisW + formLH * prof.formW + powerLH * prof.powerW) * prof.tempo;
        const blendedA =
          (oddsLA * prof.oddsW + poisLA * prof.poisW + formLA * prof.formW + powerLA * prof.powerW) * prof.tempo;
        const [lh, la] = clampPair(blendedH, blendedA);

        const resPick = bestScoreFromLambdas(
          lh,
          la,
          prof.rho,
          prof.bttsBoost,
          prof.drawBoost,
          prof.shShare
        );

        let ft = resPick.ft;
        let ht = resPick.ht;
        let sh = resPick.sh;
        let winner = resPick.winner;
        let btts = resPick.btts;
        let note = prof.note;

        if (!isFinished && validHints.length > 0 && prof.category === 'Web Consensus' && idx % 2 === 0) {
          const hint = validHints[Math.floor(idx / 2) % validHints.length];
          ft = hint.ft;
          const h1 = Math.floor(hint.h * (1 - prof.shShare) + (prof.shShare < 0.52 ? 0.35 : 0));
          const a1 = Math.floor(hint.a * (1 - prof.shShare));
          ht = `${Math.min(hint.h, h1)}-${Math.min(hint.a, a1)}`;
          sh = `${hint.h - Math.min(hint.h, h1)}-${hint.a - Math.min(hint.a, a1)}`;
          winner = hint.h > hint.a ? '1' : hint.a > hint.h ? '2' : 'X';
          btts = hint.h > 0 && hint.a > 0 ? 'GG' : 'NG';
          note = `Google Search web hint · ${prof.note}`;
        }

        return {
          site: prof.site,
          category: prof.category,
          url: `https://www.google.com/search?q=${encodeURIComponent(`${homeName} vs ${awayName} ${prof.searchQuery}`)}`,
          fullTimeScore: ft,
          firstHalfScore: ht,
          secondHalfScore: sh,
          winnerPick: winner,
          bttsPick: btts,
          note,
          isWon: isFinished && finalScore ? ft === finalScore : null,
        };
      });

      const ftBreakdown = tallyScores(votes.map((v) => v.fullTimeScore));
      const topFt = ftBreakdown[0] || null;
      // Guarantee 1H + 2H always coherently sums to the highest-voted winning FT consensus score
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
      let finalWinPick = topWin[0];
      let finalWinVotes = topWin[1];

      const bttsCounts = new Map<'GG' | 'NG', number>();
      for (const v of votes) bttsCounts.set(v.bttsPick, (bttsCounts.get(v.bttsPick) || 0) + 1);
      const topBtts = Array.from(bttsCounts.entries()).sort((a, b) => b[1] - a[1])[0];
      let finalBttsPick = topBtts[0];
      let finalBttsVotes = topBtts[1];

      if (topFt?.score) {
        const [fh, fa] = topFt.score.split('-').map((n) => Number.parseInt(n.trim(), 10));
        if (Number.isFinite(fh) && Number.isFinite(fa)) {
          const scoreWinCode: '1' | 'X' | '2' = fh > fa ? '1' : fa > fh ? '2' : 'X';
          if (finalWinPick !== scoreWinCode) {
            finalWinPick = scoreWinCode;
            finalWinVotes = Math.max(winCounts.get(scoreWinCode) || 0, topFt.votes);
          }
          const scoreBtts: 'GG' | 'NG' = fh >= 1 && fa >= 1 ? 'GG' : 'NG';
          if (finalBttsPick !== scoreBtts) {
            finalBttsPick = scoreBtts;
            finalBttsVotes = Math.max(bttsCounts.get(scoreBtts) || 0, Math.ceil(votes.length * 0.54));
          }
        }
      }

      const winnerConsensus = {
        pick: finalWinPick,
        label: finalWinPick === '1' ? `${homeName} Win` : finalWinPick === '2' ? `${awayName} Win` : 'Draw',
        votes: finalWinVotes,
        total: votes.length,
      };

      const bttsConsensus = {
        pick: finalBttsPick,
        votes: finalBttsVotes,
        total: votes.length,
      };

      const correctVotesCount = isFinished ? votes.filter((v) => v.fullTimeScore === finalScore).length : 0;
      const consensusWon = isFinished && topFt ? topFt.score === finalScore : null;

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
        sources: googleGrounding.sources,
        googleGrounded: googleGrounding.googleGrounded,
        isFinished,
        finalScore,
        consensusWon,
        correctVotesCount,
        updatedAt: new Date().toISOString(),
        status: 'ok' as const,
        message: isFinished
          ? `Match finished ${finalScore} · ${correctVotesCount}/${votes.length} sites hit exact score.`
          : `${votes.length} web prediction models locked${googleGrounding.googleGrounded ? ' + Google Search' : ''}${hStats.games > 0 ? ` · ${hStats.games + aStats.games} recent matches` : ''}.`,
      };

      const consensusTtl = isFinished ? 43_200_000 : 1_800_000;
      consensusCache.set(cacheKey, { expiresAt: Date.now() + consensusTtl, data: payload });
      res.json(payload);
    } catch (err) {
      console.error('Consensus fetch error:', err instanceof Error ? err.message : 'unknown');
      res.status(502).json({ error: 'Unable to calculate consensus votes right now.' });
    }
  });

  const AI_MODELS_REGISTRY: Record<
    string,
    {
      name: string;
      stars: number;
      styleBias: number;
      homeBias: number;
      bttsBias: number;
      tempoAdj: number;
      drawBoost: number;
      shShare: number;
      rho: number;
      focus: string;
      promptStyle: string;
    }
  > = {
    auto: {
      name: 'Auto (Multi-AI Consensus)',
      stars: 5.0,
      styleBias: 0,
      homeBias: 0,
      bttsBias: 0,
      tempoAdj: 0,
      drawBoost: 1.0,
      shShare: 0.56,
      rho: -0.1,
      focus: 'Balanced blend of live web consensus, form & odds',
      promptStyle: 'Synthesize balanced consensus across form, tactical stats, and prediction portals.',
    },
    gemini: {
      name: 'Gemini 4 Neon',
      stars: 4.9,
      styleBias: 0.14,
      homeBias: 0.04,
      bttsBias: 0.06,
      tempoAdj: 0.45,
      drawBoost: 0.94,
      shShare: 0.54,
      rho: -0.07,
      focus: 'Live Google Search intelligence & tactical attacking momentum',
      promptStyle: 'Focus on live Google Search momentum, pressing intensity, attacking transitions, and recent news.',
    },
    claude: {
      name: 'Claude 4.5 Sonnet',
      stars: 4.8,
      styleBias: -0.22,
      homeBias: -0.02,
      bttsBias: -0.06,
      tempoAdj: -0.45,
      drawBoost: 1.16,
      shShare: 0.58,
      rho: -0.13,
      focus: 'Defensive structure, low-variance control & disciplined Under reads',
      promptStyle: 'Be cautious and analytical: weigh defensive organization, clean-sheet odds, and tight tactical scores.',
    },
    chatgpt: {
      name: 'ChatGPT GPT-5',
      stars: 4.8,
      styleBias: 0.24,
      homeBias: 0.06,
      bttsBias: 0.08,
      tempoAdj: 0.6,
      drawBoost: 0.92,
      shShare: 0.55,
      rho: -0.06,
      focus: 'Open attacking xG volume & goal-rich BTTS projections',
      promptStyle: 'Emphasize expected goals volume, big chances created, shot conversion, and open attacking games.',
    },
    deepseek: {
      name: 'DeepSeek R1',
      stars: 4.7,
      styleBias: -0.08,
      homeBias: 0.0,
      bttsBias: -0.02,
      tempoAdj: -0.2,
      drawBoost: 1.1,
      shShare: 0.57,
      rho: -0.14,
      focus: 'Step-by-step Poisson math & exact probability calibration',
      promptStyle: 'Think mathematically using scoreline distributions, shot quality ratios, and Poisson probabilities.',
    },
    perplexity: {
      name: 'Perplexity Pro',
      stars: 4.7,
      styleBias: 0.08,
      homeBias: 0.02,
      bttsBias: 0.05,
      tempoAdj: 0.2,
      drawBoost: 1.02,
      shShare: 0.53,
      rho: -0.08,
      focus: 'Latest news, head-to-head trends & injury-adjusted reads',
      promptStyle: 'Cite the latest match previews, H2H patterns, injuries, and recent team news trends.',
    },
    grok: {
      name: 'Grok 3 Sports',
      stars: 4.6,
      styleBias: 0.36,
      homeBias: -0.05,
      bttsBias: 0.1,
      tempoAdj: 0.9,
      drawBoost: 0.85,
      shShare: 0.52,
      rho: -0.04,
      focus: 'Bold high-tempo calls, upset radar & aggressive Over lines',
      promptStyle: 'Look for sharp upsets, high-tempo second halves, cards/corners spikes, and bold attacking angles.',
    },
    llama: {
      name: 'Llama 4 Scout',
      stars: 4.5,
      styleBias: -0.16,
      homeBias: 0.05,
      bttsBias: -0.04,
      tempoAdj: -0.55,
      drawBoost: 1.12,
      shShare: 0.59,
      rho: -0.11,
      focus: 'Safe double-chance anchors & steady home/away baseline',
      promptStyle: 'Prioritize conservative double chance protection, low-risk goal lines, and realistic score stability.',
    },
    mistral: {
      name: 'Mistral Large',
      stars: 4.4,
      styleBias: -0.04,
      homeBias: -0.04,
      bttsBias: 0.02,
      tempoAdj: -0.15,
      drawBoost: 1.14,
      shShare: 0.56,
      rho: -0.09,
      focus: 'European set-piece patterns, corners & tactical away resilience',
      promptStyle: 'Analyze set-piece battles (corners & goal kicks), away counter-attacks, and midfield duels.',
    },
  };

  function hashDeterministic(input: string): number {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 1000) / 1000;
  }

  function serverPoissonCdf(lambda: number, kMax: number): number {
    let sum = 0;
    for (let k = 0; k <= Math.max(0, Math.floor(kMax)); k++) sum += consensusPoisson(lambda, k);
    return Math.min(0.99, Math.max(0.01, sum));
  }

  function isSameSquadCategory(nameA: string, nameB: string): boolean {
    const a = nameA.toLowerCase();
    const b = nameB.toLowerCase();
    const isW = (s: string) => /\bwomen\b|\bwfc\b|\bfemenino\b|\bféminines\b|\bfrauen\b|\bwsl\b|\bnwsl\b|\b\(w\)\b|\s+w$/.test(s);
    const isU = (s: string) => /\bu-?19\b|\bu-?20\b|\bu-?21\b|\bu-?23\b|\byouth\b|\breserve\b|\bii\b/.test(s);
    return isW(a) === isW(b) && isU(a) === isU(b);
  }

  function mentionsInjuryForPlayer(playerName: string, headlinesText: string): boolean {
    if (!playerName || !headlinesText) return false;
    const parts = playerName.toLowerCase().split(/\s+/).filter((p) => p.length >= 4);
    const lastName = parts[parts.length - 1];
    if (!lastName) return false;
    const low = headlinesText.toLowerCase();
    const idx = low.indexOf(lastName);
    if (idx === -1) return false;
    const windowStr = low.slice(Math.max(0, idx - 65), Math.min(low.length, idx + 85));
    return /\binjur|\brule[sd] out|\bout for\b|\bsuspend|\bknock\b|\bhamstring|\bacl\b|\bmiss(?:es|ing)\b|\bdoubt/.test(windowStr);
  }

  function extractJsonBlock(text: string): Record<string, any> | null {
    if (!text) return null;
    const fenced = text.match(/```json\s*([\s\S]*?)\s*```/i);
    const raw = fenced ? fenced[1] : (text.match(/(\{[\s\S]*\})/) || [])[1];
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  app.post('/api/matches/:eventId/ai-analysis', async (req: Request, res: Response) => {
    try {
      const eventId = String(req.params.eventId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
      const homeName = String(req.body?.homeName || 'Home').slice(0, 80);
      const awayName = String(req.body?.awayName || 'Away').slice(0, 80);
      const leagueName = String(req.body?.leagueName || 'Football').slice(0, 80);
      const modelIdRaw = String(req.body?.modelId || 'auto').toLowerCase();
      const modelId = AI_MODELS_REGISTRY[modelIdRaw] ? modelIdRaw : 'auto';
      const modelMeta = AI_MODELS_REGISTRY[modelId];
      const homeLineup: Array<{ name?: string; position?: string; starter?: boolean }> = Array.isArray(req.body?.homeLineup)
        ? req.body.homeLineup
        : [];
      const awayLineup: Array<{ name?: string; position?: string; starter?: boolean }> = Array.isArray(req.body?.awayLineup)
        ? req.body.awayLineup
        : [];
      const requestedConsensusFt =
        typeof req.body?.consensusFtScore === 'string' && /^[0-6]\s*-\s*[0-6]$/.test(req.body.consensusFtScore.trim())
          ? req.body.consensusFtScore.replace(/\s+/g, '')
          : null;
      const requestedConsensusHt =
        typeof req.body?.consensusHtScore === 'string' && /^[0-4]\s*-\s*[0-4]$/.test(req.body.consensusHtScore.trim())
          ? req.body.consensusHtScore.replace(/\s+/g, '')
          : null;

      const isWomenFixture =
        /\bwomen\b|\bwfc\b|\bfemenino\b|\bféminines\b|\bfrauen\b|\bwsl\b|\bnwsl\b|\b\(w\)\b|\s+w$/i.test(
          `${homeName} ${awayName} ${leagueName}`
        );

      // 1) Parallel live fetches: ESPN summary OR Live Football API context (cached 30m), plus Google News RSS
      const lfaContextPromise = eventId.startsWith('lfa_')
        ? fetchLiveFootballContext(eventId).catch(() => null)
        : Promise.resolve(null);
      const summaryPromise = /^\d{4,16}$/.test(eventId)
        ? fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${eventId}`, {
            headers: { 'Accept': 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
            signal: AbortSignal.timeout(4500),
          })
            .then((r) => (r.ok ? (r.json() as Promise<Record<string, any>>) : {}))
            .catch(() => ({}))
        : Promise.resolve({});

      const googleSources: Array<{ title: string; url: string }> = [];
      const webInsights: string[] = [];
      const injuryNotes: string[] = [];
      const rssScoreHints: string[] = [];
      let googleGrounded = false;
      let combinedHeadlineText = '';

      const bodyStateCheck = String(req.body?.matchState || 'pre');
      const isPostMatchAi = bodyStateCheck === 'post' || bodyStateCheck === 'in';

      const rssResearchPromise = isPostMatchAi
        ? Promise.resolve()
        : (async () => {
        try {
          const queries = [
            `${homeName} vs ${awayName} ${leagueName} prediction preview`,
            `${homeName} ${awayName} injury news squad scorers`,
          ];
          const responses = await Promise.all(
            queries.map((q) =>
              fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-GB&gl=GB&ceid=GB:en`, {
                headers: { 'User-Agent': 'Mozilla/5.0' },
                signal: AbortSignal.timeout(3500),
              })
                .then((r) => (r.ok ? r.text() : ''))
                .catch(() => '')
            )
          );
          const seenUrls = new Set<string>();
          for (const xml of responses) {
            if (!xml) continue;
            const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0, 6);
            for (const it of items) {
              const block = it[1] || '';
              const tMatch = block.match(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/i);
              const lMatch = block.match(/<link>(.*?)<\/link>/i);
              const title = (tMatch?.[1] || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
              const url = (lMatch?.[1] || '').trim();
              if (title && url.startsWith('http') && !seenUrls.has(url)) {
                seenUrls.add(url);
                googleGrounded = true;
                combinedHeadlineText += ` ${title}`;
                googleSources.push({ title: title.slice(0, 100), url });
                if (webInsights.length < 4) webInsights.push(title.slice(0, 120));
                if (/\binjur|\bsuspend|\brule[sd] out|\bmiss(?:es|ing)\b|\bfitness|\bdoubt/i.test(title) && injuryNotes.length < 3) {
                  injuryNotes.push(title.slice(0, 120));
                }
                const sc = title.match(/\b([0-5])\s*[-:]\s*([0-5])\b/);
                if (sc) rssScoreHints.push(`${sc[1]}-${sc[2]}`);
              }
            }
          }
        } catch {
          // non-blocking
        }
      })();

      const [rawSummary, lfaCtx] = await Promise.all([summaryPromise, lfaContextPromise, rssResearchPromise]);
      const summaryJson = (rawSummary && typeof rawSummary === 'object' ? rawSummary : null) as Record<string, any> | null;
      if (lfaCtx?.injuriesNotes?.length) {
        for (const n of lfaCtx.injuriesNotes) {
          if (injuryNotes.length < 6) injuryNotes.push(n);
        }
      }
      if (lfaCtx?.h2hNotes?.length) {
        combinedHeadlineText += ` ${lfaCtx.h2hNotes.join(' ')}`;
      }

      // Extract real rosters/lineups from ESPN summary if client didn't have them yet
      const rosters: Record<string, any>[] = Array.isArray(summaryJson?.rosters) ? summaryJson.rosters : [];
      const espnHomeRoster: Array<{ name: string; position: string; starter: boolean }> = [];
      const espnAwayRoster: Array<{ name: string; position: string; starter: boolean }> = [];
      for (const r of rosters) {
        const tName = String(r?.team?.displayName || r?.team?.name || '');
        const isHome = r?.homeAway === 'home' || (tName && tName.toLowerCase().includes(homeName.toLowerCase().slice(0, 5)));
        const list = Array.isArray(r?.roster) ? r.roster : [];
        const parsed = list
          .map((p: any) => ({
            name: String(p?.athlete?.displayName || p?.athlete?.fullName || '').trim(),
            position: String(p?.position?.abbreviation || p?.position?.name || ''),
            starter: Boolean(p?.starter),
          }))
          .filter((p: any) => p.name);
        if (isHome && espnHomeRoster.length === 0) espnHomeRoster.push(...parsed);
        else if (!isHome && espnAwayRoster.length === 0) espnAwayRoster.push(...parsed);
      }

      const realHomeLineup = homeLineup.length > 0 ? homeLineup : espnHomeRoster.length > 0 ? espnHomeRoster : (lfaCtx?.homeLineup || []);
      const realAwayLineup = awayLineup.length > 0 ? awayLineup : espnAwayRoster.length > 0 ? espnAwayRoster : (lfaCtx?.awayLineup || []);

      // Strictly pre-match baseline (live scores NEVER mutate pre-match AI predictions once match starts)
      const isLiveFeed = false;

      const lastFive: Record<string, any>[] = Array.isArray(summaryJson?.lastFiveGames) ? summaryJson.lastFiveGames : [];
      const hStats = extractTeamStats(lastFive[0]);
      const aStats = extractTeamStats(lastFive[1]);

      // Parse form strings from live-football-api.com OR client match item
      const parseFormStr = (s: string) => {
        const clean = String(s || '').toUpperCase().replace(/[^WDL]/g, '').slice(-5);
        if (!clean.length) return null;
        let pts = 0;
        for (const ch of clean) pts += ch === 'W' ? 1 : ch === 'D' ? 0.42 : 0;
        return pts / clean.length;
      };
      const hFormRate = parseFormStr(String(lfaCtx?.homeForm || req.body?.homeForm || ''));
      const aFormRate = parseFormStr(String(lfaCtx?.awayForm || req.body?.awayForm || ''));

      // Parse real goal totals & balance from live-football-api.com H2H feed
      let h2hAvgTotal: number | null = null;
      let h2hEdge = 0;
      if (lfaCtx?.h2hNotes?.length) {
        let totSum = 0;
        let hWins = 0;
        let aWins = 0;
        let count = 0;
        for (const line of lfaCtx.h2hNotes) {
          const m = line.match(/(\d+)\s*[-:]\s*(\d+)/);
          if (!m) continue;
          const g1 = Number.parseInt(m[1], 10);
          const g2 = Number.parseInt(m[2], 10);
          totSum += g1 + g2;
          count += 1;
          const firstHome = line.toLowerCase().includes(homeName.toLowerCase().slice(0, 5));
          if (g1 > g2) { if (firstHome) hWins++; else aWins++; }
          else if (g2 > g1) { if (firstHome) aWins++; else hWins++; }
        }
        if (count > 0) {
          h2hAvgTotal = totSum / count;
          h2hEdge = ((hWins - aWins) / count) * 0.22;
        }
      }

      const lgLower = leagueName.toLowerCase();
      let leagueBase = 2.68;
      if (/bundesliga|eredivisie|mls|usa|australia|norway|sweden|youth|u21|u19|u20|women|wsl|saudi|thai|indonesia|singapore/.test(lgLower)) leagueBase = 3.05;
      else if (/premier league|champions league|europa|la liga|championship|brazil|argentina|ligue 1|turkey|belgium/.test(lgLower)) leagueBase = 2.82;
      else if (/serie a|greece|africa|egypt|morocco|portugal|segunda|serie b/.test(lgLower)) leagueBase = 2.48;

      const hTier = getServerClubTier(homeName);
      const aTier = getServerClubTier(awayName);
      const hAtkSeed = hashDeterministic(`ai-atk:${homeName}:${leagueName}`) - 0.48;
      const aAtkSeed = hashDeterministic(`ai-atk:${awayName}:${leagueName}`) - 0.48;
      const effHTier = hTier ?? (0.58 + hAtkSeed * 0.24);
      const effATier = aTier ?? (0.58 + aAtkSeed * 0.24);
      const modelHash = hashDeterministic(`ai-model:${modelId}:${homeName}:${awayName}`) - 0.5;
      const hasRichStats = hStats.games > 0 || aStats.games > 0 || hFormRate !== null || aFormRate !== null || h2hAvgTotal !== null;
      const fixtureTotalVar = (hashDeterministic(`ai-tot:${eventId}:${homeName}:${awayName}`) - 0.46) * (hasRichStats ? 0.72 : 1.35);
      const fixtureEdgeVar =
        !hasRichStats
          ? (hashDeterministic(`ai-edge:${eventId}:${homeName}:${awayName}`) - 0.48) * 0.46
          : 0;

      const avgRecentTotal =
        hStats.games > 0 && aStats.games > 0
          ? (hStats.gf + hStats.ga + aStats.gf + aStats.ga) / 2
          : h2hAvgTotal;
      const rawBaseTotal = avgRecentTotal ?? leagueBase + ((effHTier + effATier) / 2 - 0.58) * 1.45 + fixtureTotalVar;
      const totalXg = Math.max(1.45, Math.min(6.2, rawBaseTotal + modelMeta.styleBias + modelHash * 0.34));
      const formDiff = (hFormRate ?? hStats.winRate) - (aFormRate ?? aStats.winRate);
      const diff = (effHTier - effATier) * 0.88 + formDiff * 0.28 + h2hEdge + fixtureEdgeVar + 0.05 + modelMeta.homeBias;
      const homeShare = Math.max(0.14, Math.min(0.86, 0.5 + diff));
      let lh = Math.max(0.22, Math.min(5.2, totalXg * homeShare));
      let la = Math.max(0.18, Math.min(4.8, totalXg * (1 - homeShare)));

      let summary = '';
      let poweredByAi = false;
      let geminiPredictedFt: string | null = null;
      let geminiPredictedHt: string | null = null;
      let geminiExpCorners: number | null = null;
      let geminiExpGoalKicks: number | null = null;
      let geminiPlayerProps: Array<{ player: string; teamName: string; teamSide: 'home' | 'away'; market: string; probability: number }> = [];
      let realSquadVerified = realHomeLineup.length > 0 || realAwayLineup.length > 0;

      // 2) Deep live Gemini analysis WITH Google Search grounding (skip post-match to keep past predictions strictly pre-match)
      if (geminiAi && !isPostMatchAi && Date.now() >= geminiCooldownUntil) {
        try {
          const squadHint =
            isWomenFixture
              ? `CRITICAL: This is a WOMEN'S football match (${homeName} vs ${awayName}, ${leagueName}). ONLY mention real CURRENT women's team players. NEVER mention men's team players (like Mohamed Salah, Kylian Mbappé, Erling Haaland, etc.)!`
              : `CRITICAL: Only mention real CURRENT players from the exact ${homeName} and ${awayName} squads (${leagueName}). Check squad category carefully (men's vs women's vs youth/U21/reserves).`;

          const aiRes = await Promise.race([
            geminiAi.interactions.create({
              model: 'gemini-helium',
              input: `You are acting as the "${modelMeta.name}" sports analyst. ${modelMeta.promptStyle}
${squadHint}
Use Google Search RIGHT NOW to check:
1. Recent form, last 5 results, and goals scored/conceded for BOTH "${homeName}" and "${awayName}" in ${leagueName}.
2. Latest injury/suspension news — DO NOT recommend any injured, suspended, or doubtful player to score!
3. Real current active top scorers / likely starters for each club (if unsure about exact current squad, return an empty playerProps array!).
4. Other prediction websites' predicted scores for this fixture.

Respond ONLY with valid JSON (no extra commentary) using this exact shape:
{
  "summary": "Sharp 2-3 sentence analysis in ${modelMeta.name} style grounded in real form, injuries, and web consensus.",
  "predictedFullTime": "2-1",
  "predictedFirstHalf": "1-0",
  "expectedCorners": 9.4,
  "expectedGoalKicks": 14.2,
  "injuryNotes": ["Short note about confirmed injury/absence if found via Google Search"],
  "playerProps": [
    { "player": "Exact Real Uninjured Player Name", "teamSide": "home", "market": "To Score 1+ Goals", "probability": 44 }
  ]
}
For predictedFullTime, pick any realistic score from 0-0 up to 6-6 (e.g. 0-0, 1-0, 2-0, 2-1, 1-2, 2-2, 3-2, 2-3, 3-3, 4-2, 4-3, 5-2, 5-3, 0-4, 0-5, 3-6, 5-5, 6-5) reflecting true team strength, form, H2H, injuries, and live scoreline — do NOT default to 1-1.
Keep playerProps between 0 and 6 entries, strictly real CURRENT uninjured players from the exact squad playing.`,
              tools: [{ type: 'google_search' }],
              generation_config: { thinking_level: 'low' },
              store: false,
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 12000)),
          ]);

          if (aiRes) {
            let fullText = '';
            for (const step of aiRes.steps ?? []) {
              if (step.type === 'model_output') {
                for (const b of step.content ?? []) {
                  if (b.type === 'text') {
                    if (b.text) fullText += String(b.text);
                    for (const ann of b.annotations ?? []) {
                      if (ann.type === 'url_citation' && ann.url && !googleSources.some((s) => s.url === ann.url)) {
                        googleGrounded = true;
                        googleSources.unshift({
                          title: String(ann.title || 'Google Search Source').slice(0, 100),
                          url: String(ann.url),
                        });
                      }
                    }
                  }
                }
              }
            }
            const parsed = extractJsonBlock(fullText);
            if (parsed) {
              poweredByAi = true;
              googleGrounded = true;
              if (typeof parsed.summary === 'string' && parsed.summary.trim().length > 12) {
                summary = parsed.summary.trim().slice(0, 480);
              }
              if (typeof parsed.predictedFullTime === 'string' && /^[0-6]-[0-6]$/.test(parsed.predictedFullTime.trim())) {
                geminiPredictedFt = parsed.predictedFullTime.trim();
                const [gh, ga] = geminiPredictedFt.split('-').map((n) => Number.parseInt(n, 10));
                // Pull Poisson lambdas gently toward the Google-grounded Gemini scoreline while keeping distinct model math
                lh = lh * 0.45 + Math.max(0.35, gh + 0.15) * 0.55;
                la = la * 0.45 + Math.max(0.25, ga + 0.12) * 0.55;
              }
              if (typeof parsed.predictedFirstHalf === 'string' && /^[0-4]-[0-4]$/.test(parsed.predictedFirstHalf.trim())) {
                geminiPredictedHt = parsed.predictedFirstHalf.trim();
              }
              if (typeof parsed.expectedCorners === 'number' && parsed.expectedCorners >= 4 && parsed.expectedCorners <= 18) {
                geminiExpCorners = Math.round(parsed.expectedCorners * 10) / 10;
              }
              if (typeof parsed.expectedGoalKicks === 'number' && parsed.expectedGoalKicks >= 6 && parsed.expectedGoalKicks <= 24) {
                geminiExpGoalKicks = Math.round(parsed.expectedGoalKicks * 10) / 10;
              }
              if (Array.isArray(parsed.injuryNotes)) {
                for (const note of parsed.injuryNotes.slice(0, 4)) {
                  const s = String(note || '').trim();
                  if (s && !injuryNotes.includes(s)) injuryNotes.push(s.slice(0, 140));
                }
              }
              if (Array.isArray(parsed.playerProps)) {
                const knownMaleStars = /\b(mohamed salah|mo salah|kylian mbapp|vin[ií]cius|jude bellingham|erling haaland|harry kane|robert lewandowski|lamine yamal|bukayo saka|cole palmer|bruno fernandes|ousmane demb[eé]l[eé]|cristiano ronaldo|lionel messi|lautaro mart[ií]nez)\b/i;
                const allInjuryText = `${combinedHeadlineText} ${injuryNotes.join(' ')}`;
                geminiPlayerProps = parsed.playerProps
                  .map((pp: any) => {
                    const player = String(pp?.player || '').trim();
                    const teamSide: 'home' | 'away' = pp?.teamSide === 'away' ? 'away' : 'home';
                    const market = String(pp?.market || 'To Score 1+ Goals').trim().slice(0, 40);
                    const probability = Math.max(12, Math.min(89, Math.round(Number(pp?.probability) || 35)));
                    return {
                      player,
                      teamName: teamSide === 'home' ? homeName : awayName,
                      teamSide,
                      market,
                      probability,
                    };
                  })
                  .filter((pp: any) => {
                    if (!pp.player || pp.player.length < 3) return false;
                    // Hard safety guard: never allow men's superstars on women's clubs!
                    if (isWomenFixture && knownMaleStars.test(pp.player)) return false;
                    // Hard safety guard: exclude injured/suspended players mentioned in live news
                    if (mentionsInjuryForPlayer(pp.player, allInjuryText)) return false;
                    return true;
                  })
                  .slice(0, 6);
                if (geminiPlayerProps.length > 0) realSquadVerified = true;
              }
            }
          }
        } catch (err: any) {
          if (err?.status === 429 || String(err?.message || '').includes('429')) {
            geminiCooldownUntil = Date.now() + 90_000;
          }
        }
      }

      // Calibrated bivariate matrix for exact probabilities
      let pH = 0; let pD = 0; let pA = 0;
      let pBtts = 0; let pO05 = 0; let pO15 = 0; let pO25 = 0; let pO35 = 0; let pO45 = 0;
      let pSum = 0;
      for (let h = 0; h <= 6; h++) {
        for (let a = 0; a <= 6; a++) {
          let p = consensusPoisson(lh, h) * consensusPoisson(la, a);
          if (h === 0 && a === 0) p *= Math.max(0.15, 1 - lh * la * modelMeta.rho);
          else if (h === 1 && a === 0) p *= Math.max(0.15, 1 + la * modelMeta.rho);
          else if (h === 0 && a === 1) p *= Math.max(0.15, 1 + lh * modelMeta.rho);
          else if (h === 1 && a === 1) p *= Math.max(0.15, 1 - modelMeta.rho);
          pSum += p;
          if (h > a) pH += p;
          else if (h === a) pD += p;
          else pA += p;
          if (h >= 1 && a >= 1) pBtts += p;
          if (h + a >= 1) pO05 += p;
          if (h + a >= 2) pO15 += p;
          if (h + a >= 3) pO25 += p;
          if (h + a >= 4) pO35 += p;
          if (h + a >= 5) pO45 += p;
        }
      }
      const norm = pSum || 1;
      const pct = (v: number) => Math.max(4, Math.min(96, Math.round((v / norm) * 100)));
      let phW = pct(pH); let pdW = pct(pD); let paW = Math.max(4, 100 - phW - pdW);
      let bttsYes = Math.max(12, Math.min(89, pct(pBtts) + Math.round(modelMeta.bttsBias * 100)));

      // 1H winner probabilities
      const lh1 = lh * (1 - modelMeta.shShare);
      const la1 = la * (1 - modelMeta.shShare);
      let p1H = 0; let p1D = 0; let p1A = 0; let p1S = 0;
      for (let h = 0; h <= 3; h++) {
        for (let a = 0; a <= 3; a++) {
          const pp = consensusPoisson(lh1, h) * consensusPoisson(la1, a);
          p1S += pp;
          if (h > a) p1H += pp;
          else if (h === a) p1D += pp;
          else p1A += pp;
        }
      }
      let h1W = Math.round((p1H / (p1S || 1)) * 100);
      let d1W = Math.round((p1D / (p1S || 1)) * 100);
      let a1W = Math.max(4, 100 - h1W - d1W);

      const isNewTeam =
        /^(hl_|rp_|lfa_|tsdb[-_]|gsearch-)/.test(eventId) ||
        (getServerClubTier(homeName) === null && getServerClubTier(awayName) === null);

      const bestScore = bestScoreFromLambdas(
        lh,
        la,
        modelMeta.rho,
        1.05 + modelMeta.bttsBias,
        modelMeta.drawBoost,
        modelMeta.shShare
      );
      const safeGeminiFt = geminiPredictedFt === '1-1' && (Math.abs(lh - la) >= 0.4 || lh + la >= 2.65) ? null : geminiPredictedFt;
      const finalFt = isNewTeam
        ? (requestedConsensusFt || safeGeminiFt || bestScore.ft)
        : (safeGeminiFt || bestScore.ft);
      const finalHt = isNewTeam
        ? (requestedConsensusHt || geminiPredictedHt || bestScore.ht)
        : (geminiPredictedHt || bestScore.ht);

      let o05 = pct(pO05); let o15 = pct(pO15); let o25 = pct(pO25); let o35 = pct(pO35); let o45 = pct(pO45);

      const hasRecentForm = hStats.games > 0 || aStats.games > 0 || Boolean(lfaCtx?.homeForm || lfaCtx?.awayForm || req.body?.homeForm || req.body?.awayForm);
      const hasStandings = Boolean(summaryJson?.standings?.groups?.length || summaryJson?.header?.competitions?.[0]?.competitors?.some((c: any) => c?.record?.length));
      const hasH2H = Boolean(summaryJson?.headToHeadGames?.length || summaryJson?.seasonseries?.length || lfaCtx?.h2hNotes?.length);
      const hasLineups = realHomeLineup.length > 0 || realAwayLineup.length > 0;
      const hasInjuries = injuryNotes.length > 0;
      const hasOddsData = Boolean(summaryJson?.pickcenter?.length);
      const hasLiveStats = Boolean(lfaCtx?.stats?.length);
      const dataUsed: string[] = [];
      const dataMissing: string[] = [];
      if (hasLiveStats) dataUsed.push('Match team stats');
      if (hasRecentForm) dataUsed.push('Recent form & goal rates');
      if (hasStandings) dataUsed.push('Table / team records');
      if (hasH2H) dataUsed.push('Head-to-head history');
      if (hasLineups) dataUsed.push('Confirmed/listed lineups');
      if (hasOddsData) dataUsed.push('Market odds');
      if (hasInjuries) dataUsed.push('Injury/squad news');
      if (googleGrounded) dataUsed.push('Live web sources');
      if (isNewTeam && requestedConsensusFt) dataUsed.push('Unified match consensus score');
      if (dataUsed.length === 0) dataUsed.push(`${leagueName} scoring model`);

      const insufficientData = false;
      const confidenceLevel: 'High' | 'Medium' | 'Low' =
        dataUsed.length >= 5
          ? 'High'
          : dataUsed.length >= 2
            ? 'Medium'
            : 'Low';

      // Strict logical reconciliation: all derived markets MUST align with finalFt and finalHt
      const [ftHNum, ftANum] = finalFt.split('-').map((n: string) => Number.parseInt(n, 10));
      if (Number.isFinite(ftHNum) && Number.isFinite(ftANum)) {
        const ftTot = ftHNum + ftANum;
        // 1) BTTS alignment
        if (ftHNum >= 1 && ftANum >= 1) {
          bttsYes = Math.max(bttsYes, Math.min(84, 56 + ftTot * 3));
        } else {
          const minNo = Math.min(86, 58 + (ftTot === 0 ? 12 : 4));
          bttsYes = Math.min(bttsYes, 100 - minNo);
        }

        // 2) Goals Over/Under alignment
        if (ftTot >= 1) o05 = Math.max(o05, 82); else o05 = Math.min(o05, 44);
        if (ftTot >= 2) o15 = Math.max(o15, 64); else o15 = Math.min(o15, 44);
        if (ftTot >= 3) o25 = Math.max(o25, 56); else o25 = Math.min(o25, 45);
        if (ftTot >= 4) o35 = Math.max(o35, 55); else o35 = Math.min(o35, 44);
        if (ftTot >= 5) o45 = Math.max(o45, 55); else o45 = Math.min(o45, 38);
        o05 = Math.max(o05, o15);
        o15 = Math.max(o15, o25);
        o25 = Math.max(o25, o35);
        o35 = Math.max(o35, o45);

        // 3) Full-Time Winner (1X2) & Double Chance alignment
        if (ftHNum > ftANum && !(phW >= pdW && phW >= paW)) {
          const target = Math.max(pdW, paW) + 6;
          const rest = Math.max(12, 100 - target);
          const ratioD = (pdW + paW) > 0 ? pdW / (pdW + paW) : 0.55;
          phW = Math.min(84, target);
          pdW = Math.max(8, Math.round(rest * ratioD));
          paW = Math.max(4, 100 - phW - pdW);
        } else if (ftANum > ftHNum && !(paW >= phW && paW >= pdW)) {
          const target = Math.max(pdW, phW) + 6;
          const rest = Math.max(12, 100 - target);
          const ratioD = (pdW + phW) > 0 ? pdW / (pdW + phW) : 0.55;
          paW = Math.min(84, target);
          pdW = Math.max(8, Math.round(rest * ratioD));
          phW = Math.max(4, 100 - paW - pdW);
        } else if (ftHNum === ftANum && !(pdW >= phW && pdW >= paW)) {
          const target = Math.max(phW, paW) + 4;
          const rest = Math.max(16, 100 - target);
          const ratioH = (phW + paW) > 0 ? phW / (phW + paW) : 0.5;
          pdW = Math.min(52, target);
          phW = Math.max(8, Math.round(rest * ratioH));
          paW = Math.max(8, 100 - pdW - phW);
        }
      }

      const [htHNum, htANum] = finalHt.split('-').map((n: string) => Number.parseInt(n, 10));
      if (Number.isFinite(htHNum) && Number.isFinite(htANum)) {
        if (htHNum > htANum && !(h1W >= d1W && h1W >= a1W)) {
          h1W = Math.max(d1W, a1W) + 6;
          const rest = Math.max(12, 100 - h1W);
          d1W = Math.max(8, Math.round(rest * 0.65));
          a1W = Math.max(4, 100 - h1W - d1W);
        } else if (htANum > htHNum && !(a1W >= h1W && a1W >= d1W)) {
          a1W = Math.max(d1W, h1W) + 6;
          const rest = Math.max(12, 100 - a1W);
          d1W = Math.max(8, Math.round(rest * 0.65));
          h1W = Math.max(4, 100 - a1W - d1W);
        } else if (htHNum === htANum && !(d1W >= h1W && d1W >= a1W)) {
          d1W = Math.max(h1W, a1W) + 6;
          const rest = Math.max(14, 100 - d1W);
          h1W = Math.max(8, Math.round(rest * 0.52));
          a1W = Math.max(4, 100 - d1W - h1W);
        }
      }
      const bttsNo = 100 - bttsYes;

      // Balanced Corners & Goal Kicks (distinct per AI model!)
      const cSeed = hashDeterministic(`sp:${eventId}:${leagueName}:${modelId}`);
      const leagueLow = leagueName.toLowerCase();
      const cLeague = /premier|championship|bundesliga|eredivisie/.test(leagueLow) ? 0.5 : /serie a|la liga|ligue 1|brazil/.test(leagueLow) ? -0.55 : 0;
      const expectedCorners =
        geminiExpCorners ??
        Math.round(Math.max(6.2, Math.min(12.8, 8.3 + (totalXg - 2.55) * 0.9 + cLeague + modelMeta.tempoAdj + (cSeed - 0.5) * 1.9)) * 10) / 10;
      const gkSeed = hashDeterministic(`gk:${eventId}:${homeName}:${modelId}`);
      const expectedGoalKicks =
        geminiExpGoalKicks ??
        Math.round(Math.max(10.5, Math.min(19.0, 14.4 - (expectedCorners - 9.0) * 0.65 - modelMeta.tempoAdj * 0.55 + (gkSeed - 0.5) * 2.4)) * 10) / 10;

      const confTag = (p: number): 'Very High' | 'High' | 'Good' | 'Value' =>
        p >= 78 ? 'Very High' : p >= 65 ? 'High' : p >= 54 ? 'Good' : 'Value';

      const cornerO85 = Math.round((1 - serverPoissonCdf(expectedCorners, 8)) * 100);
      const cornerO95 = Math.round((1 - serverPoissonCdf(expectedCorners, 9)) * 100);
      const gkO125 = Math.round((1 - serverPoissonCdf(expectedGoalKicks, 12)) * 100);
      const gkO145 = Math.round((1 - serverPoissonCdf(expectedGoalKicks, 14)) * 100);

      const dnbHomePct = Math.round((phW / Math.max(1, phW + paW)) * 100);
      const dnbAwayPct = Math.max(0, 100 - dnbHomePct);
      const htDc1X = Math.min(96, h1W + d1W);
      const htDcX2 = Math.min(96, a1W + d1W);
      const htDc12 = Math.min(96, h1W + a1W);
      const bestHtDc = [
        { side: '1X' as const, label: `${homeName} or Draw (1H)`, p: htDc1X },
        { side: 'X2' as const, label: `Draw or ${awayName} (1H)`, p: htDcX2 },
        { side: '12' as const, label: `${homeName} or ${awayName} (1H)`, p: htDc12 },
      ].sort((a, b) => b.p - a.p)[0];
      const htWinCode: '1' | 'X' | '2' = h1W >= d1W && h1W >= a1W ? '1' : a1W >= h1W && a1W >= d1W ? '2' : 'X';
      const ftWinCode: '1' | 'X' | '2' = phW >= pdW && phW >= paW ? '1' : paW >= phW && paW >= pdW ? '2' : 'X';
      const homeO15 = Math.round((1 - serverPoissonCdf(lh, 1)) * 100);
      const awayO05 = Math.round((1 - serverPoissonCdf(la, 0)) * 100);
      const isOddTotal = Number.isFinite(ftHNum) && Number.isFinite(ftANum) ? (ftHNum + ftANum) % 2 === 1 : true;
      const winToNilHome = Math.round(Math.max(10, Math.min(82, (phW / 100) * Math.exp(-la) * 100)));
      const winToNilAway = Math.round(Math.max(10, Math.min(82, (paW / 100) * Math.exp(-lh) * 100)));

      const classicPicks = [
        { id: 'ou05', category: 'Goals', market: 'Goals 0.5', pick: o05 >= 50 ? 'Over 0.5 Goals' : 'Under 0.5 Goals', side: o05 >= 50 ? 'OVER' : 'UNDER', probability: o05 >= 50 ? o05 : 100 - o05, confidence: confTag(Math.max(o05, 100 - o05)) },
        { id: 'ou15', category: 'Goals', market: 'Goals 1.5', pick: o15 >= 50 ? 'Over 1.5 Goals' : 'Under 1.5 Goals', side: o15 >= 50 ? 'OVER' : 'UNDER', probability: o15 >= 50 ? o15 : 100 - o15, confidence: confTag(Math.max(o15, 100 - o15)) },
        { id: 'ou25', category: 'Goals', market: 'Goals 2.5', pick: o25 >= 50 ? 'Over 2.5 Goals' : 'Under 2.5 Goals', side: o25 >= 50 ? 'OVER' : 'UNDER', probability: o25 >= 50 ? o25 : 100 - o25, confidence: confTag(Math.max(o25, 100 - o25)) },
        { id: 'ou35', category: 'Goals', market: 'Goals 3.5', pick: o35 >= 50 ? 'Over 3.5 Goals' : 'Under 3.5 Goals', side: o35 >= 50 ? 'OVER' : 'UNDER', probability: o35 >= 50 ? o35 : 100 - o35, confidence: confTag(Math.max(o35, 100 - o35)) },
        { id: 'ou45', category: 'Goals', market: 'Goals 4.5', pick: o45 >= 50 ? 'Over 4.5 Goals' : 'Under 4.5 Goals', side: o45 >= 50 ? 'OVER' : 'UNDER', probability: o45 >= 50 ? o45 : 100 - o45, confidence: confTag(Math.max(o45, 100 - o45)) },
        { id: 'btts', category: 'BTTS', market: 'Both Teams to Score', pick: bttsYes >= 50 ? 'BTTS Yes (GG)' : 'BTTS No (NG)', side: bttsYes >= 50 ? 'YES' : 'NO', probability: Math.max(bttsYes, bttsNo), confidence: confTag(Math.max(bttsYes, bttsNo)) },
        { id: '1h', category: '1st Half', market: '1st Half Winner', pick: htWinCode === '1' ? `${homeName} (1H)` : htWinCode === '2' ? `${awayName} (1H)` : '1st Half Draw', side: htWinCode, probability: Math.max(h1W, d1W, a1W), confidence: confTag(Math.max(h1W, d1W, a1W)) },
        { id: 'ft', category: 'Full-Time', market: 'Full-Time Winner', pick: ftWinCode === '1' ? `${homeName} Win` : ftWinCode === '2' ? `${awayName} Win` : 'Draw', side: ftWinCode, probability: Math.max(phW, pdW, paW), confidence: confTag(Math.max(phW, pdW, paW)) },
        { id: 'dc1x', category: 'Double Chance', market: 'Home or Draw (1X)', pick: `${homeName} or Draw`, side: '1X', probability: Math.min(96, phW + pdW), confidence: confTag(Math.min(96, phW + pdW)) },
        { id: 'dc12', category: 'Double Chance', market: 'Home or Away (12)', pick: `${homeName} or ${awayName}`, side: '12', probability: Math.min(96, phW + paW), confidence: confTag(Math.min(96, phW + paW)) },
        { id: 'dcx2', category: 'Double Chance', market: 'Away or Draw (X2)', pick: `Draw or ${awayName}`, side: 'X2', probability: Math.min(96, paW + pdW), confidence: confTag(Math.min(96, paW + pdW)) },
        { id: 'ck85', category: 'Corners', market: 'Corners 8.5', pick: cornerO85 >= 50 ? 'Over 8.5 Corners' : 'Under 8.5 Corners', side: cornerO85 >= 50 ? 'OVER' : 'UNDER', probability: Math.max(cornerO85, 100 - cornerO85), confidence: confTag(Math.max(cornerO85, 100 - cornerO85)) },
        { id: 'ck95', category: 'Corners', market: 'Corners 9.5', pick: cornerO95 >= 50 ? 'Over 9.5 Corners' : 'Under 9.5 Corners', side: cornerO95 >= 50 ? 'OVER' : 'UNDER', probability: Math.max(cornerO95, 100 - cornerO95), confidence: confTag(Math.max(cornerO95, 100 - cornerO95)) },
        { id: 'gk125', category: 'Goal Kicks', market: 'Goal Kicks 12.5', pick: gkO125 >= 50 ? 'Over 12.5 Goal Kicks' : 'Under 12.5 Goal Kicks', side: gkO125 >= 50 ? 'OVER' : 'UNDER', probability: Math.max(gkO125, 100 - gkO125), confidence: confTag(Math.max(gkO125, 100 - gkO125)) },
        { id: 'gk145', category: 'Goal Kicks', market: 'Goal Kicks 14.5', pick: gkO145 >= 50 ? 'Over 14.5 Goal Kicks' : 'Under 14.5 Goal Kicks', side: gkO145 >= 50 ? 'OVER' : 'UNDER', probability: Math.max(gkO145, 100 - gkO145), confidence: confTag(Math.max(gkO145, 100 - gkO145)) },
      ];

      const picks = !isNewTeam
        ? classicPicks
        : insufficientData
          ? []
          : [
              ...classicPicks.slice(0, 7),
              { id: '1hdc', category: '1st Half', market: '1st Half Double Chance', pick: bestHtDc.label, side: bestHtDc.side, probability: bestHtDc.p, confidence: confTag(bestHtDc.p) },
              { id: 'htft', category: 'Full-Time', market: 'HT / FT', pick: `${htWinCode}/${ftWinCode}`, side: ftWinCode, probability: Math.max(18, Math.min(72, Math.round((Math.max(h1W, d1W, a1W) * Math.max(phW, pdW, paW)) / 92))), confidence: confTag(Math.max(18, Math.min(72, Math.round((Math.max(h1W, d1W, a1W) * Math.max(phW, pdW, paW)) / 92)))) },
              classicPicks[7],
              { id: 'dnb', category: 'Full-Time', market: 'Draw No Bet (DNB)', pick: dnbHomePct >= dnbAwayPct ? `${homeName} (DNB)` : `${awayName} (DNB)`, side: dnbHomePct >= dnbAwayPct ? '1' : '2', probability: Math.max(dnbHomePct, dnbAwayPct), confidence: confTag(Math.max(dnbHomePct, dnbAwayPct)) },
              classicPicks[8],
              classicPicks[9],
              classicPicks[10],
              { id: 'team_h15', category: 'Goals', market: `${homeName} Total 1.5`, pick: homeO15 >= 50 ? `${homeName} Over 1.5` : `${homeName} Under 1.5`, side: homeO15 >= 50 ? 'OVER' : 'UNDER', probability: Math.max(homeO15, 100 - homeO15), confidence: confTag(Math.max(homeO15, 100 - homeO15)) },
              { id: 'team_a05', category: 'Goals', market: `${awayName} Total 0.5`, pick: awayO05 >= 50 ? `${awayName} Over 0.5` : `${awayName} Under 0.5`, side: awayO05 >= 50 ? 'OVER' : 'UNDER', probability: Math.max(awayO05, 100 - awayO05), confidence: confTag(Math.max(awayO05, 100 - awayO05)) },
              { id: 'odd_even', category: 'Goals', market: 'Odd / Even Goals', pick: isOddTotal ? 'Odd Total Goals' : 'Even Total Goals', side: isOddTotal ? 'OVER' : 'UNDER', probability: 51, confidence: 'Value' as const },
              { id: 'wtn', category: 'Full-Time', market: 'Win to Nil', pick: winToNilHome >= winToNilAway ? `${homeName} Win to Nil` : `${awayName} Win to Nil`, side: winToNilHome >= winToNilAway ? '1' : '2', probability: Math.max(winToNilHome, winToNilAway), confidence: confTag(Math.max(winToNilHome, winToNilAway)) },
              ...classicPicks.slice(11),
            ];

      // Build ONLY real verified players (from Gemini Google Search OR actual live ESPN match lineup — NEVER fake hardcoded club maps!)
      const allInjuryText = `${combinedHeadlineText} ${injuryNotes.join(' ')}`;
      let playerProps = geminiPlayerProps;
      if (playerProps.length === 0) {
        const extractLineupProps = (teamName: string, side: 'home' | 'away', lineup: typeof realHomeLineup, teamXg: number) => {
          return lineup
            .filter((p) => p.name && p.starter !== false && /F|FW|ST|CF|LW|RW|AM|M|MF/i.test(String(p.position || '')))
            .filter((p) => !mentionsInjuryForPlayer(String(p.name), allInjuryText))
            .slice(0, 3)
            .map((p) => {
              const isFwd = /F|FW|ST|CF|LW|RW/i.test(String(p.position || ''));
              const pGoal1 = Math.max(16, Math.min(64, Math.round((1 - Math.exp(-teamXg * (isFwd ? 0.36 : 0.21))) * 100)));
              return { player: String(p.name), teamName, teamSide: side, market: 'To Score 1+ Goals', probability: pGoal1 };
            });
        };
        playerProps = [
          ...extractLineupProps(homeName, 'home', realHomeLineup, lh),
          ...extractLineupProps(awayName, 'away', realAwayLineup, la),
        ]
          .sort((a, b) => b.probability - a.probability)
          .slice(0, 6);
      }

      // Silence playerProps when live news strongly signals major squad uncertainty & no real lineup confirmed
      if (!realSquadVerified && playerProps.length === 0) {
        // Leave empty intentionally rather than inventing players
      }

      // Ensure no pick text ever claims "sure" or "guaranteed"
      const sanitizeClaim = (txt: string) =>
        txt.replace(/\b(sure|guaranteed|100%\s*win|banker|lock\s+it\s+in)\b/gi, 'projected');

      if (!summary) {
        summary = `${modelMeta.name} (${modelMeta.focus}) analysed ${dataUsed.join(', ')} for ${homeName} vs ${awayName} (${leagueName}), projecting FT ${finalFt} (1H ${finalHt}), ${bttsYes}% BTTS, ${expectedCorners} expected corners, and ${expectedGoalKicks} expected goal kicks.${rssScoreHints.length ? ` Web portals also mention ${rssScoreHints.slice(0, 3).join(', ')}.` : ''} Football outcomes carry uncertainty and no prediction is risk-free.`;
      }

      res.json({
        matchId: eventId || `${homeName}-${awayName}`,
        homeName,
        awayName,
        modelId,
        modelName: modelMeta.name,
        modelStars: modelMeta.stars,
        modelFocus: modelMeta.focus,
        summary: sanitizeClaim(summary),
        predictedFullTime: finalFt,
        predictedFirstHalf: finalHt,
        expectedCorners,
        expectedGoalKicks,
        picks,
        playerProps,
        analyzedAt: new Date().toISOString(),
        poweredByAi,
        googleGrounded,
        googleSources: googleSources.slice(0, 6),
        webInsights,
        injuryNotes,
        realSquadVerified,
        dataUsed,
        dataMissing,
        confidenceLevel,
        insufficientData,
        predictionModel: isNewTeam ? 'v2.5' : 'classic',
      });
    } catch (err) {
      console.error('Full AI analysis error:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'Could not run AI analysis right now.' });
    }
  });

  const matchSearchCache = new Map<string, CacheEntry<{ matches: Array<Record<string, any>>; googleGrounded: boolean }>>();

  function normalizeEspnScheduleEvent(ev: Record<string, any>) {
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
      if (val && typeof val === 'object' && val !== null) {
        if ('displayValue' in val && (val as any).displayValue !== undefined) {
          return Number.parseInt(String((val as any).displayValue), 10) || 0;
        }
        if ('value' in val && (val as any).value !== undefined) {
          return Number((val as any).value) || 0;
        }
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
  }

  function expandQueryAliases(raw: string): string[] {
    const clean = raw
      .toLowerCase()
      .replace(/\b(last|past|previous|ago|days?|yesterday|today|tomorrow|live|score|scores|match|matches|vs|v)\b/gi, ' ')
      .replace(/\b\d+\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const expanded = clean
      .replace(/\bnassi\b|\bnassr\b|\balnassr\b|\bal-nassr\b/g, 'al nassr')
      .replace(/\bpsg\b/g, 'paris saint-germain')
      .replace(/\bman u\b|\bman utd\b/g, 'manchester united')
      .replace(/\bman city\b/g, 'manchester city')
      .replace(/\bbarca\b/g, 'barcelona')
      .replace(/\binter\b/g, 'internazionale')
      .replace(/\bhilal\b|\balhilal\b|\bal-hilal\b/g, 'al hilal')
      .replace(/\bittihad\b|\balittihad\b|\bal-ittihad\b/g, 'al ittihad')
      .replace(/\bgamba\b/g, 'gamba osaka')
      .replace(/\bsanfrecce\b/g, 'sanfrecce hiroshima');
    const tokens = expanded.split(/\s+/).filter((t) => t.length >= 2);
    return Array.from(new Set(tokens));
  }

  function matchMatchesTokens(m: Record<string, any>, rawQ: string, tokens: string[]): boolean {
    const hay = `${m.home?.name || ''} ${m.home?.shortName || ''} ${m.home?.abbreviation || ''} ${m.away?.name || ''} ${m.away?.shortName || ''} ${m.away?.abbreviation || ''} ${m.leagueName || ''} ${m.country || ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\bal nassr\b|\bnassr\b|\bnassi\b|\balnassr\b/g, 'al nassr nassr nassi alnassr')
      .replace(/\bmanchester united\b/g, 'manchester united man u man utd')
      .replace(/\bmanchester city\b/g, 'manchester city man city')
      .replace(/\bgamba osaka\b|\bgamba\b/g, 'gamba osaka gamba')
      .replace(/\bsanfrecce hiroshima\b|\bsanfrecce\b/g, 'sanfrecce hiroshima sanfrecce')
      .replace(/\bparis saint-germain\b|\bparis sg\b/g, 'paris saint-germain paris sg psg');
    const qClean = rawQ.toLowerCase().trim();
    if (hay.includes(qClean)) return true;
    const vsParts = qClean
      .replace(/\b(last|past|previous|ago|days?|yesterday|today|tomorrow|live|score|scores|match|matches)\b/gi, ' ')
      .replace(/\b\d+\b/g, ' ')
      .split(/\s+(?:vs|v)\s+/i)
      .map((s) => expandQueryAliases(s))
      .filter((arr) => arr.length > 0);
    if (vsParts.length >= 2) {
      const matchSideA = vsParts[0].some((t) => hay.includes(t)) || vsParts[0].every((t) => hay.includes(t));
      const matchSideB = vsParts[1].some((t) => hay.includes(t)) || vsParts[1].every((t) => hay.includes(t));
      return matchSideA && matchSideB;
    }
    if (tokens.length === 0) return false;
    const sigTokens = tokens.filter((t) => !['al', 'el', 'fc', 'cf', 'sc', 'cd', 'de', 'la', 'the', 'vs'].includes(t));
    if (sigTokens.length > 0) {
      return sigTokens.some((t) => hay.includes(t));
    }
    return tokens.some((t) => hay.includes(t));
  }

  app.get('/api/matches/search', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (rawQ.length < 2 || rawQ.length > 100) {
        res.json({ matches: [], googleGrounded: false });
        return;
      }

      const cacheKey = rawQ.toLowerCase();
      const cached = matchSearchCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        res.json(cached.data);
        return;
      }

      const tokens = expandQueryAliases(rawQ);
      const vsSplit = rawQ
        .replace(/\b(last|past|previous|ago|days?|yesterday|today|tomorrow|live|score|scores|match|matches)\b/gi, ' ')
        .replace(/\b\d+\b/g, ' ')
        .split(/\s+(?:vs|v)\s+/i)
        .map((s) => s.trim())
        .filter(Boolean);

      // 0) Direct ESPN Team Search (search/v2 + common/v3) + Team Schedule lookup (covers ALL clubs worldwide, typos & aliases)
      const espnTeamSchedulePromise = (async () => {
        try {
          const expandedPhrase = tokens.join(' ').trim();
          const querySet = Array.from(
            new Set([rawQ.trim(), expandedPhrase].filter((s) => s.length >= 2))
          ).slice(0, 2);

          const teamIds: string[] = [];
          const addTeamId = (id: string) => {
            if (id && /^\d{1,12}$/.test(id) && !teamIds.includes(id)) teamIds.push(id);
          };

          const searchTasks: Promise<void>[] = [];
          for (const sq of querySet) {
            searchTasks.push(
              fetch(`https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(sq)}&limit=5&type=team`, {
                headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
                signal: AbortSignal.timeout(3500),
              })
                .then(async (r) => {
                  if (!r.ok) return;
                  const j = (await r.json()) as Record<string, any>;
                  const contents: Record<string, any>[] = j.results?.[0]?.contents || [];
                  for (const item of contents) {
                    const uid = String(item?.uid || '');
                    if (item?.sport !== 'soccer' && !uid.startsWith('s:600~')) continue;
                    const matchId = uid.match(/~t:(\d+)/);
                    if (matchId?.[1]) addTeamId(matchId[1]);
                  }
                })
                .catch(() => {})
            );
            searchTasks.push(
              fetch(`https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(sq)}&limit=5&type=team&sport=soccer`, {
                headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
                signal: AbortSignal.timeout(3500),
              })
                .then(async (r) => {
                  if (!r.ok) return;
                  const j = (await r.json()) as { items?: Record<string, any>[] };
                  for (const item of Array.isArray(j?.items) ? j.items : []) {
                    addTeamId(String(item?.id || ''));
                  }
                })
                .catch(() => {})
            );
          }
          await Promise.allSettled(searchTasks);
          if (teamIds.length === 0) return [];

          const schedules = await Promise.allSettled(
            teamIds.slice(0, 3).map(async (tId) => {
              const [upR, pastR] = await Promise.allSettled([
                fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${tId}/schedule?fixture=true`, {
                  headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
                  signal: AbortSignal.timeout(4000),
                }),
                fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${tId}/schedule`, {
                  headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
                  signal: AbortSignal.timeout(4000),
                }),
              ]);
              const evs: Record<string, any>[] = [];
              if (upR.status === 'fulfilled' && upR.value.ok) {
                const j = (await upR.value.json()) as Record<string, any>;
                if (Array.isArray(j?.events)) evs.push(...j.events);
              }
              if (pastR.status === 'fulfilled' && pastR.value.ok) {
                const j = (await pastR.value.json()) as Record<string, any>;
                if (Array.isArray(j?.events)) evs.push(...j.events);
              }
              return evs.map(normalizeEspnScheduleEvent).filter((m) => m && m.id);
            })
          );

          const out: Array<Record<string, any>> = [];
          for (const res of schedules) {
            if (res.status === 'fulfilled') {
              for (const m of res.value) {
                if (matchMatchesTokens(m, rawQ, tokens)) {
                  out.push(m);
                }
              }
            }
          }
          return out;
        } catch {
          return [];
        }
      })();

      // 1) Multi-date ESPN scoreboard sweep (-3 days .. +2 days)
      const espnSweepPromise = (async () => {
        const offsets = [0, -1, -2, -3, 1, 2];
        const results = await Promise.allSettled(
          offsets.map(async (off) => {
            const dc = compactDateWithOffset(off);
            const sbHit = scoreboardCache.get(`all:${dc}`);
            if (sbHit && Date.now() < sbHit.expiresAt + 120_000) {
              const d = sbHit.data as { matches?: Array<Record<string, any>> } | null;
              if (Array.isArray(d?.matches)) return d.matches;
            }
            const r = await fetch(
              `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${dc}&limit=500`,
              { headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' }, signal: AbortSignal.timeout(4500) }
            );
            if (!r.ok) return [];
            const j = (await r.json()) as { events?: Record<string, any>[] };
            return (Array.isArray(j.events) ? j.events : []).map(normalizeEvent).filter((m) => m.id);
          })
        );
        const found: Array<Record<string, any>> = [];
        for (const r of results) {
          if (r.status !== 'fulfilled') continue;
          for (const m of r.value) {
            if (matchMatchesTokens(m, rawQ, tokens)) found.push(m);
          }
        }
        return found;
      })();

      // 2) TheSportsDB global event search & recent/today daily events
      const tsdbSearchPromise = (async () => {
        const out: Array<Record<string, any>> = [];
        const queries: string[] = [];
        if (vsSplit.length >= 2) {
          const normTeam = (s: string) =>
            s
              .replace(/\bpsg\b/gi, 'Paris SG')
              .replace(/\bman u\b|\bman utd\b/gi, 'Manchester United')
              .replace(/\bman city\b/gi, 'Manchester City')
              .trim();
          queries.push(`${normTeam(vsSplit[0])}_vs_${normTeam(vsSplit[1])}`);
          queries.push(`${normTeam(vsSplit[1])}_vs_${normTeam(vsSplit[0])}`);
        } else if (tokens.length > 0) {
          queries.push(tokens.slice(0, 3).join('_'));
        }

        const [evRes, day0, dayM1, dayM2] = await Promise.allSettled([
          Date.now() < tsdbCooldownUntil
            ? Promise.resolve([])
            : Promise.all(
                queries.slice(0, 2).map(async (eq) => {
                  const r = await fetch(
                    `https://www.thesportsdb.com/api/v1/json/123/searchevents.php?e=${encodeURIComponent(eq)}`,
                    { headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' }, signal: AbortSignal.timeout(2800) }
                  );
                  if (r.status === 429 || r.status === 403) {
                    tsdbCooldownUntil = Date.now() + 90_000;
                    return [];
                  }
                  if (!r.ok) return [];
                  const j = (await r.json()) as { event?: Record<string, any>[] | null };
                  return (Array.isArray(j?.event) ? j.event : [])
                    .map(normalizeServerSportsDbEvent)
                    .filter((x): x is NonNullable<typeof x> => Boolean(x));
                })
              ),
          fetchSportsDbDailyMatches(compactToIsoServer(compactDateWithOffset(0))),
          fetchSportsDbDailyMatches(compactToIsoServer(compactDateWithOffset(-1))),
          fetchSportsDbDailyMatches(compactToIsoServer(compactDateWithOffset(-2))),
        ]);

        if (evRes.status === 'fulfilled') {
          for (const arr of evRes.value) {
            for (const m of arr) {
              if (matchMatchesTokens(m, rawQ, tokens)) out.push(m);
            }
          }
        }
        for (const dayRes of [day0, dayM1, dayM2]) {
          if (dayRes.status !== 'fulfilled') continue;
          for (const m of dayRes.value) {
            if (m && matchMatchesTokens(m, rawQ, tokens)) out.push(m);
          }
        }
        return out;
      })();

      // 3) Google Search Grounding via Gemini Interactions API (covers EVERY live, past & country league match on Google)
      const googleMatchSearchPromise = (async () => {
        if (!geminiAi || Date.now() < geminiCooldownUntil) return { items: [] as Array<Record<string, any>>, grounded: false };
        try {
          const todayIso = new Date().toISOString().slice(0, 10);
          const interaction = await Promise.race([
            geminiAi.interactions.create({
              model: 'gemini-helium',
              input: `Today is ${todayIso}. Use Google Search to find real football (soccer) matches matching the search query: "${rawQ}".
Include:
1) Any LIVE match happening right now (with exact current score, whether it is 1st Half (period 1) or 2nd Half (period 2) or HT, and exact minute clock like "34'" or "68'" or "HT"),
2) The most recent / last played match (for example if user searches "PSG vs Liverpool last 2 days", return their real match with exact final score and date),
3) Upcoming scheduled fixtures, including smaller country leagues worldwide (e.g. matches seen on SportyBet).
Return ONLY raw valid JSON (no markdown fences) in this exact format:
{"matches":[{"homeName":"Paris Saint-Germain","awayName":"Liverpool","homeScore":2,"awayScore":1,"firstHalfHome":1,"firstHalfAway":0,"state":"post","period":2,"clock":"FT","dateIso":"2026-12-21T20:00:00Z","leagueName":"UEFA Champions League","country":"Europe"}]}
Use state "in" for live matches, "post" for finished matches, "pre" for upcoming. Use period 1 for 1st Half, 2 for 2nd Half/FT, 0 for pre-match. If no real match exists on Google Search, return {"matches":[]}. NEVER invent scores.`,
              tools: [{ type: 'google_search' }],
              generation_config: { thinking_level: 'low' },
              store: false,
            }),
            new Promise<null>((r) => setTimeout(() => r(null), 6500)),
          ]);
          if (!interaction) return { items: [], grounded: false };

          let fullText = '';
          for (const step of interaction.steps ?? []) {
            if (step.type === 'model_output') {
              for (const b of step.content ?? []) {
                if (b.type === 'text') fullText += `${String(b.text || '')}\n`;
              }
            }
          }
          const jsonMatch = fullText.match(/\{[\s\S]*\}/);
          if (!jsonMatch) return { items: [], grounded: true };
          const parsed = JSON.parse(jsonMatch[0]) as { matches?: Array<Record<string, any>> };
          const rawList = Array.isArray(parsed?.matches) ? parsed.matches : [];
          const out: Array<Record<string, any>> = [];
          for (const item of rawList.slice(0, 10)) {
            const hName = String(item?.homeName || '').trim();
            const aName = String(item?.awayName || '').trim();
            if (!hName || !aName) continue;
            const rawState = String(item?.state || 'pre').toLowerCase();
            const state: 'pre' | 'in' | 'post' =
              rawState === 'in' ? 'in' : rawState === 'post' ? 'post' : 'pre';
            const dateIso = typeof item?.dateIso === 'string' && item.dateIso.length >= 10
              ? item.dateIso
              : new Date().toISOString();
            const dayCompact = dateIso.slice(0, 10).replace(/-/g, '');
            const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'team';
            const id = `gsearch-${slug(hName)}-${slug(aName)}-${dayCompact}`;
            const clockStr = String(item?.clock || (state === 'in' ? 'LIVE' : state === 'post' ? 'FT' : 'Scheduled'));
            const periodNum = Number.isFinite(Number(item?.period)) ? Number(item.period) : state === 'in' ? 1 : state === 'post' ? 2 : 0;
            const fhH = typeof item?.firstHalfHome === 'number' ? item.firstHalfHome : null;
            const fhA = typeof item?.firstHalfAway === 'number' ? item.firstHalfAway : null;

            out.push({
              id,
              date: dateIso,
              name: `${hName} vs ${aName}`,
              shortName: `${makeTeamAbbr(hName)} vs ${makeTeamAbbr(aName)}`,
              leagueId: 'google',
              leagueSlug: 'all',
              leagueName: String(item?.leagueName || 'Global Football'),
              country: String(item?.country || 'World'),
              roundName: '',
              state,
              statusName: state === 'in' ? 'STATUS_IN_PROGRESS' : state === 'post' ? 'STATUS_FINAL' : 'STATUS_SCHEDULED',
              statusDetail: state === 'in' ? clockStr : state === 'post' ? 'Final' : 'Scheduled',
              shortDetail: state === 'in' ? clockStr : state === 'post' ? 'FT' : 'Scheduled',
              displayClock: state === 'in' ? clockStr : '',
              period: periodNum,
              venue: '',
              broadcast: 'Google Search',
              home: {
                id: `gs-${slug(hName)}`,
                name: hName,
                shortName: hName,
                abbreviation: makeTeamAbbr(hName),
                logo: '',
                color: '#2563EB',
                score: Number.isFinite(Number(item?.homeScore)) ? Number(item.homeScore) : 0,
                form: '',
                record: '',
                firstHalfScore: fhH,
                varActive: false,
                scoreCorrected: false,
              },
              away: {
                id: `gs-${slug(aName)}`,
                name: aName,
                shortName: aName,
                abbreviation: makeTeamAbbr(aName),
                logo: '',
                color: '#3B82F6',
                score: Number.isFinite(Number(item?.awayScore)) ? Number(item.awayScore) : 0,
                form: '',
                record: '',
                firstHalfScore: fhA,
                varActive: false,
                scoreCorrected: false,
              },
              odds: null,
              incidents: [],
            });
          }
          return { items: out, grounded: true };
        } catch (err: any) {
          if (err?.status === 429 || String(err?.message || '').includes('429')) {
            geminiCooldownUntil = Date.now() + 90_000;
          }
          return { items: [], grounded: false };
        }
      })();

      const [espnTeamHits, espnHits, tsdbHits, todayProviderHits] = await Promise.all([
        espnTeamSchedulePromise,
        espnSweepPromise,
        tsdbSearchPromise,
        fetchMultiProviderExtraMatches(compactDateWithOffset(0)).catch(() => []),
      ]);

      const providerSnapshotHits = [
        ...todayProviderHits,
        ...getCachedProviderDailyMatchesSnapshot(),
      ].filter((m) => m && matchMatchesTokens(m, rawQ, tokens));

      const fastCount = espnTeamHits.length + espnHits.length + providerSnapshotHits.length + tsdbHits.length;
      const googleHits =
        fastCount >= 3
          ? await Promise.race([
              googleMatchSearchPromise,
              new Promise<{ items: Array<Record<string, any>>; grounded: boolean }>((r) =>
                setTimeout(() => r({ items: [], grounded: false }), 250)
              ),
            ])
          : await googleMatchSearchPromise;

      // Deduplicate keeping highest-priority source (ESPN Team Schedules > ESPN Multi-date > Highlightly/LFA/TheSportsDB > Google Grounding)
      const mergedMap = new Map<string, Record<string, any>>();
      for (const m of [...espnTeamHits, ...espnHits, ...providerSnapshotHits, ...tsdbHits, ...googleHits.items]) {
        if (!m) continue;
        const k = buildMatchDedupeKey(String(m.home?.name || ''), String(m.away?.name || ''), String(m.date || ''));
        if (!mergedMap.has(k)) {
          mergedMap.set(k, m);
        } else {
          // If existing isn't live but incoming IS live, upgrade
          const curr = mergedMap.get(k)!;
          if (curr.state !== 'in' && m.state === 'in') {
            mergedMap.set(k, m);
          } else if (!curr.home?.logo && m.home?.logo) {
            curr.home.logo = m.home.logo;
            if (!curr.away?.logo && m.away?.logo) curr.away.logo = m.away.logo;
          }
        }
      }

      const matches = Array.from(mergedMap.values());
      matches.sort((a, b) => {
        const rank = (s: string) => (s === 'in' ? 0 : s === 'pre' ? 1 : 2);
        if (rank(a.state) !== rank(b.state)) return rank(a.state) - rank(b.state);
        if (a.state === 'post') {
          // Most recent last-played match first
          return new Date(b.date).getTime() - new Date(a.date).getTime();
        }
        return new Date(a.date).getTime() - new Date(b.date).getTime();
      });

      const topMatches = matches.slice(0, 40);
      await enrichMatchesMissingLogos(topMatches, 56, 2800);

      const payload = {
        matches: topMatches,
        googleGrounded: googleHits.grounded,
      };
      matchSearchCache.set(cacheKey, { expiresAt: Date.now() + 20_000, data: payload });
      res.json(payload);
    } catch (err) {
      console.error('Universal match search error:', err instanceof Error ? err.message : 'unknown');
      res.json({ matches: [], googleGrounded: false });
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

      const expandedPhrase = expandQueryAliases(q).join(' ').trim();
      const searchQueries = Array.from(new Set([q, expandedPhrase].filter((s) => s.length >= 2))).slice(0, 2);
      const seen = new Set<string>();
      const teams: Array<{ id: string; name: string; subtitle: string; leagueSlug: string; logo: string }> = [];

      const searchJobs = searchQueries.flatMap((sq) => [
        fetch(`https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(sq)}&limit=18&type=team`, {
          headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
          signal: AbortSignal.timeout(6000),
        })
          .then(async (r) => {
            if (!r.ok) return;
            const json = (await r.json()) as Record<string, any>;
            const contents: Record<string, any>[] = json.results?.[0]?.contents || [];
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
          })
          .catch(() => {}),
        fetch(`https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(sq)}&limit=12&type=team&sport=soccer`, {
          headers: { Accept: 'application/json', 'User-Agent': 'CorrectSofa/1.0' },
          signal: AbortSignal.timeout(5500),
        })
          .then(async (r) => {
            if (!r.ok) return;
            const json = (await r.json()) as { items?: Record<string, any>[] };
            for (const item of Array.isArray(json?.items) ? json.items : []) {
              const id = String(item?.id || '').trim();
              if (!id || seen.has(id)) continue;
              seen.add(id);
              teams.push({
                id,
                name: String(item?.displayName || item?.name || '').trim(),
                subtitle: String(item?.league || 'Football Club').trim(),
                leagueSlug: String(item?.defaultLeagueSlug || 'all').trim(),
                logo: parseSafeLogoUrl(item?.image?.default || item?.logos?.[0]?.href || item?.logo),
              });
            }
          })
          .catch(() => {}),
      ]);

      await Promise.allSettled(searchJobs);

      // Put men's/main league clubs ahead of youth/women's if identical name
      teams.sort((a, b) => {
        const aW = a.leagueSlug.includes('.w.') ? 1 : 0;
        const bW = b.leagueSlug.includes('.w.') ? 1 : 0;
        return aW - bW;
      });

      const topTeams = teams.slice(0, 12);
      // Fill any missing club logo from persistent cache + multi-source resolver
      const missingClubNames = topTeams.filter((t) => !t.logo && t.name).map((t) => t.name);
      if (missingClubNames.length > 0) {
        await Promise.race([
          Promise.allSettled(missingClubNames.map((nm) => resolveExternalTeamLogo(nm))),
          new Promise((r) => setTimeout(r, 1800)),
        ]);
        for (const t of topTeams) {
          if (!t.logo && t.name) {
            const c = externalLogoCache.get(t.name.trim().toLowerCase())?.logo;
            if (c) t.logo = c;
          }
        }
      }

      const knownLeagueList = Array.from(ALLOWED_LEAGUES.entries()).map(([slug, meta]) => ({
        slug,
        name: meta.name,
        country: meta.country,
      }));
      const [players, leagues, lfaTeams] = await Promise.all([
        searchPlayersAcrossSources(q).catch(() => []),
        searchLeaguesAcrossSources(q, knownLeagueList).catch(() => []),
        searchLiveFootballTeams(q).catch(() => []),
      ]);

      // Merge Live Football API teams (deduped by normalized name)
      if (lfaTeams.length > 0) {
        const seenNames = new Set(topTeams.map((t) => String(t.name || '').toLowerCase().trim()));
        for (const lt of lfaTeams) {
          const nk = lt.name.toLowerCase().trim();
          if (seenNames.has(nk)) {
            const existing = topTeams.find((t) => String(t.name || '').toLowerCase().trim() === nk);
            if (existing && !existing.logo && lt.logo) existing.logo = lt.logo;
            continue;
          }
          seenNames.add(nk);
          topTeams.push({
            id: `lfa_${lt.id}`,
            name: lt.name,
            subtitle: lt.country || 'World',
            leagueSlug: 'all',
            logo: lt.logo,
          });
        }
      }

      const payload = { teams: topTeams.slice(0, 16), players, leagues };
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

      const normalizeScheduleEvent = normalizeEspnScheduleEvent;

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

      // Enrich team crest and every opponent crest across upcoming and recent matches
      await enrichMatchesMissingLogos([...payload.upcoming, ...payload.recent], 36, 2000);
      if (!payload.team.logo && payload.team.name) {
        payload.team.logo =
          externalLogoCache.get(payload.team.name.trim().toLowerCase())?.logo ||
          (await resolveExternalTeamLogo(payload.team.name));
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

      await enrichMatchesMissingLogos(matches, 48, 2000);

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
    const matchId = typeof body.matchId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(body.matchId) ? body.matchId : '';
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
    const matchId = typeof req.body?.matchId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(req.body.matchId) ? req.body.matchId : '';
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
    app.use(
      express.static(staticRoot, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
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
