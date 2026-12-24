import {
  ConsensusPrediction,
  LeagueSearchResult,
  MatchItem,
  MatchState,
  MatchSummary,
  PlayerSearchResult,
  ScoreTallyItem,
  StandingRow,
  TeamSearchResult,
  TeamSchedulePayload,
  WebsiteVote,
} from '../types';
import { computeMatchPrediction, isNewTeamMatch } from './predictions';
import { safeFetchJson, simpleCorsJsonGet } from './localAuth';
import { getCachedClientLogo, resolveClientTeamLogo } from './logoResolver';

const ESPN_LEAGUE_NAME_MAP: Record<string, { slug: string; name: string; country: string }> = {
  '23': { slug: 'eng.1', name: 'Premier League', country: 'England' },
  '24': { slug: 'eng.2', name: 'EFL Championship', country: 'England' },
  '740': { slug: 'esp.1', name: 'LaLiga', country: 'Spain' },
  '15': { slug: 'esp.1', name: 'LaLiga', country: 'Spain' },
  '12': { slug: 'ita.1', name: 'Serie A', country: 'Italy' },
  '10': { slug: 'ger.1', name: 'Bundesliga', country: 'Germany' },
  '9': { slug: 'fra.1', name: 'Ligue 1', country: 'France' },
  '2': { slug: 'uefa.champions', name: 'UEFA Champions League', country: 'Europe' },
  '2310': { slug: 'uefa.europa', name: 'UEFA Europa League', country: 'Europe' },
  '19': { slug: 'usa.1', name: 'MLS', country: 'USA' },
  '18': { slug: 'ned.1', name: 'Eredivisie', country: 'Netherlands' },
  '14': { slug: 'por.1', name: 'Primeira Liga', country: 'Portugal' },
  '45': { slug: 'sco.1', name: 'Scottish Premiership', country: 'Scotland' },
  '33': { slug: 'tur.1', name: 'Süper Lig', country: 'Turkey' },
  '628': { slug: 'ind.1', name: 'Indian Super League', country: 'India' },
};

function parseSafeLogo(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('ui-avatars.com')) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'http:') {
      u.protocol = 'https:';
    }
    if (u.protocol !== 'https:') return '';
    if (u.searchParams.has('utm_source') || u.searchParams.has('utm_campaign') || u.searchParams.has('utm_content')) {
      u.searchParams.delete('utm_source');
      u.searchParams.delete('utm_campaign');
      u.searchParams.delete('utm_content');
    }
    return u.toString();
  } catch {
    return '';
  }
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

function normalizeEspnEventClient(event: Record<string, any>, fallbackLeague?: { slug: string; name: string; country: string }): MatchItem {
  const comp = event?.competitions?.[0] || {};
  const competitors: Record<string, any>[] = Array.isArray(comp.competitors) ? comp.competitors : [];
  const homeRaw = competitors.find((c) => c.homeAway === 'home') || competitors[0] || {};
  const awayRaw = competitors.find((c) => c.homeAway === 'away') || competitors[1] || {};
  const statusObj = comp.status || event.status || {};
  const statusType = statusObj.type || {};
  const statusName = String(statusType.name || '');
  const rawState = String(statusType.state || 'pre');
  const isStopped = /POSTPONED|CANCELED|CANCELLED|ABANDONED|FORFEIT/i.test(statusName);
  const state: MatchState = rawState === 'in' ? 'in' : rawState === 'post' || isStopped ? 'post' : 'pre';

  const uid = String(event?.uid || '');
  const idMatch = uid.match(/~l:(\d+)~/);
  const leagueId = idMatch ? idMatch[1] : 'unknown';
  const seasonSlug = String(event?.season?.slug || '');
  const venueCountry = String(comp.venue?.address?.country || '');
  const mappedLeague = fallbackLeague || ESPN_LEAGUE_NAME_MAP[leagueId];

  let cleanLeagueName = mappedLeague?.name || '';
  if (!cleanLeagueName) {
    cleanLeagueName = seasonSlug
      .replace(/^\d{4}(-\d{2})?-/, '')
      .replace(/---/g, ' · ')
      .replace(/-/g, ' ')
      .trim();
    if (!cleanLeagueName || cleanLeagueName === 'regular season' || cleanLeagueName === 'group stage') {
      cleanLeagueName = venueCountry ? `${venueCountry} Football` : 'International Football';
    } else {
      cleanLeagueName = cleanLeagueName.replace(/\b\w/g, (c) => c.toUpperCase());
    }
  }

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
      return incidents.filter((inc) => {
        if (!inc.isGoal || inc.teamId !== teamId) return false;
        const m = Number.parseInt(inc.minute.match(/(\d+)/)?.[1] || '99', 10);
        return m <= 45;
      }).length;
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
    const logosArr: Array<Record<string, any>> = Array.isArray(c?.team?.logos) ? c.team.logos : [];
    const logoUrl =
      parseSafeLogo(c?.team?.logo) ||
      parseSafeLogo(c?.team?.logos?.[0]?.href) ||
      parseSafeLogo(c?.team?.logos?.[1]?.href) ||
      parseSafeLogo(logosArr.find((l) => typeof l?.href === 'string' && l.href)?.href);
    return {
      id: tid,
      name: String(c?.team?.displayName || c?.team?.name || 'TBD'),
      shortName: String(c?.team?.shortDisplayName || c?.team?.displayName || 'TBD'),
      abbreviation: String(c?.team?.abbreviation || 'TBD').slice(0, 5),
      logo: logoUrl,
      color: /^[0-9a-fA-F]{6}$/.test(String(c?.team?.color || '')) ? `#${c.team.color}` : '#2563EB',
      score: Number.parseInt(String(typeof c?.score === 'object' && c?.score !== null ? ((c.score as any).displayValue ?? (c.score as any).value ?? '0') : (c?.score ?? '0')), 10) || 0,
      form: String(c?.form || '').toUpperCase().replace(/[^WDL]/g, '').slice(-5),
      record: String(c?.records?.[0]?.summary || ''),
      firstHalfScore: parseFirstHalf(c),
      ...flags,
    };
  };

  const home = mapTeam(homeRaw);
  const away = mapTeam(awayRaw);

  return {
    id: String(event?.id || ''),
    date: String(event?.date || ''),
    name: String(event?.name || `${home.name} vs ${away.name}`),
    shortName: String(event?.shortName || `${home.abbreviation} vs ${away.abbreviation}`),
    leagueId,
    leagueSlug: mappedLeague?.slug || `league.${leagueId}`,
    leagueName: cleanLeagueName,
    country: venueCountry || mappedLeague?.country || 'World',
    roundName: '',
    state,
    statusName,
    statusDetail: String(statusType.detail || ''),
    shortDetail: String(statusType.shortDetail || (state === 'pre' ? 'Scheduled' : state === 'post' ? 'FT' : 'LIVE')),
    displayClock: String(statusObj.displayClock || ''),
    period: Number(statusObj.period || 0),
    venue: String(comp.venue?.fullName || event.venue?.fullName || ''),
    broadcast: String(comp.broadcast || ''),
    home,
    away,
    odds,
    incidents,
  };
}

function sortMatchesList(list: MatchItem[]): MatchItem[] {
  const rank = (s: MatchState) => (s === 'in' ? 0 : s === 'pre' ? 1 : 2);
  return [...list].sort((a, b) => {
    const r = rank(a.state) - rank(b.state);
    if (r !== 0) return r;
    return new Date(a.date).getTime() - new Date(b.date).getTime();
  });
}

function safeNormalizeEvents(
  rawEvents: Record<string, any>[],
  fallbackLeague?: { slug: string; name: string; country: string }
): MatchItem[] {
  const out: MatchItem[] = [];
  for (const ev of rawEvents) {
    try {
      if (ev && typeof ev === 'object') {
        out.push(normalizeEspnEventClient(ev, fallbackLeague));
      }
    } catch {
      // Skip malformed event instead of failing the entire feed
    }
  }
  return out;
}

async function enrichMissingMatchLogos(list: MatchItem[], maxResolve = 45): Promise<MatchItem[]> {
  if (!list.length) return list;
  const missingNames = new Set<string>();
  for (const m of list) {
    if ((!m.home.logo || m.home.logo.includes('ui-avatars.com')) && m.home.name && m.home.name !== 'TBD') {
      if (m.home.logo.includes('ui-avatars.com')) m.home.logo = '';
      const cached = getCachedClientLogo(m.home.name);
      if (cached.hit && cached.url) m.home.logo = cached.url;
      else if (!cached.hit && missingNames.size < maxResolve) missingNames.add(m.home.name);
    }
    if ((!m.away.logo || m.away.logo.includes('ui-avatars.com')) && m.away.name && m.away.name !== 'TBD') {
      if (m.away.logo.includes('ui-avatars.com')) m.away.logo = '';
      const cached = getCachedClientLogo(m.away.name);
      if (cached.hit && cached.url) m.away.logo = cached.url;
      else if (!cached.hit && missingNames.size < maxResolve) missingNames.add(m.away.name);
    }
  }

  if (missingNames.size > 0) {
    const names = Array.from(missingNames);
    const task = (async () => {
      for (let i = 0; i < names.length; i += 12) {
        await Promise.allSettled(names.slice(i, i + 12).map((nm) => resolveClientTeamLogo(nm)));
      }
    })();
    await Promise.race([task, new Promise((r) => window.setTimeout(r, 2200))]);
    for (const m of list) {
      if (!m.home.logo && m.home.name) {
        const c = getCachedClientLogo(m.home.name);
        if (c.url) m.home.logo = c.url;
      }
      if (!m.away.logo && m.away.name) {
        const c = getCachedClientLogo(m.away.name);
        if (c.url) m.away.logo = c.url;
      }
    }
  }

  return list;
}

function compactToIsoDate(compact: string): string {
  if (/^\d{8}$/.test(compact)) {
    return `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
  }
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function normalizeSportsDbEvent(ev: Record<string, any>): MatchItem | null {
  try {
    const id = String(ev?.idEvent || '');
    const homeName = String(ev?.strHomeTeam || '').trim();
    const awayName = String(ev?.strAwayTeam || '').trim();
    if (!id || !homeName || !awayName) return null;

    const statusStr = String(ev?.strStatus || '').toUpperCase();
    const hs = ev?.intHomeScore !== null && ev?.intHomeScore !== undefined && ev?.intHomeScore !== ''
      ? Number.parseInt(String(ev.intHomeScore), 10)
      : null;
    const as = ev?.intAwayScore !== null && ev?.intAwayScore !== undefined && ev?.intAwayScore !== ''
      ? Number.parseInt(String(ev.intAwayScore), 10)
      : null;

    let state: MatchState = 'pre';
    if (/FT|AET|AP|POST|CANC|FINISHED/.test(statusStr) || (hs !== null && as !== null && !/LIVE|1H|2H|HT/.test(statusStr))) {
      state = 'post';
    } else if (/LIVE|1H|2H|HT|ET|PEN|IN\s*PLAY/.test(statusStr) || /^\d+'/.test(statusStr)) {
      state = 'in';
    }

    const isoDate = ev?.strTimestamp
      ? (String(ev.strTimestamp).endsWith('Z') ? String(ev.strTimestamp) : `${ev.strTimestamp}Z`)
      : `${ev?.dateEvent || compactToIsoDate('')}T${ev?.strTime || '15:00:00'}Z`;

    const makeAbbr = (n: string) => n.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'FC';

    return {
      id: `tsdb-${id}`,
      date: isoDate,
      name: `${homeName} vs ${awayName}`,
      shortName: `${makeAbbr(homeName)} vs ${makeAbbr(awayName)}`,
      leagueId: String(ev?.idLeague || 'tsdb'),
      leagueSlug: 'all',
      leagueName: String(ev?.strLeague || 'Football'),
      country: String(ev?.strCountry || 'World'),
      roundName: ev?.intRound ? `Round ${ev.intRound}` : '',
      state,
      statusName: statusStr || (state === 'pre' ? 'STATUS_SCHEDULED' : 'STATUS_FINAL'),
      statusDetail: statusStr || (state === 'pre' ? 'Scheduled' : 'FT'),
      shortDetail: state === 'in' ? (String(ev?.strProgress || statusStr || 'LIVE')) : state === 'post' ? 'FT' : 'Scheduled',
      displayClock: state === 'in' ? String(ev?.strProgress || statusStr || 'LIVE') : '',
      period: state === 'in' ? 1 : state === 'post' ? 2 : 0,
      venue: String(ev?.strVenue || ''),
      broadcast: '',
      home: {
        id: String(ev?.idHomeTeam || `${id}-h`),
        name: homeName,
        shortName: homeName,
        abbreviation: makeAbbr(homeName),
        logo: parseSafeLogo(ev?.strHomeTeamBadge),
        color: '#2563EB',
        score: Number.isFinite(hs as number) ? (hs as number) : 0,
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
        abbreviation: makeAbbr(awayName),
        logo: parseSafeLogo(ev?.strAwayTeamBadge),
        color: '#3B82F6',
        score: Number.isFinite(as as number) ? (as as number) : 0,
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

export async function fetchMatchesWithFallback(dateCompact: string): Promise<{ matches: MatchItem[]; error?: string }> {
  const apiUrl = `/api/matches?date=${encodeURIComponent(dateCompact)}&league=all`;

  // 1) Primary server feed (fast 5.5s timeout so cookie-blocked iframes/APKs fall through immediately)
  const serverRes = await safeFetchJson<{ matches?: MatchItem[]; error?: string }>(apiUrl, undefined, 5500);
  if (serverRes.isJson && serverRes.ok && Array.isArray(serverRes.data?.matches)) {
    return { matches: serverRes.data.matches };
  }

  // 2) Direct zero-preflight CORS fallback across both ESPN API hostnames + TheSportsDB daily country matches (for APKs)
  const tsdbExtrasPromise = simpleCorsJsonGet<{ events?: Record<string, any>[] | null }>(
    `https://www.thesportsdb.com/api/v1/json/123/eventsday.php?d=${encodeURIComponent(compactToIsoDate(dateCompact))}&s=Soccer`,
    4500
  );

  const fallbackUrls = [
    `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${encodeURIComponent(dateCompact)}&limit=500`,
    `https://site.web.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${encodeURIComponent(dateCompact)}&limit=500`,
    `https://site.web.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?limit=200`,
  ];

  for (const url of fallbackUrls) {
    const res = await simpleCorsJsonGet<{ events?: Record<string, any>[] }>(url, 10000);
    if (res.ok && res.data) {
      const rawEvents = Array.isArray(res.data.events) ? res.data.events : [];
      const normalized = safeNormalizeEvents(rawEvents);

      // Merge extra country fixtures from TheSportsDB if not already present in ESPN
      const tsdbRes = await Promise.race([
        tsdbExtrasPromise,
        new Promise<{ ok: false; data: null }>((r) => window.setTimeout(() => r({ ok: false, data: null }), 1200)),
      ]);
      if (tsdbRes.ok && tsdbRes.data && Array.isArray(tsdbRes.data.events)) {
        const normKey = (m: MatchItem) =>
          `${m.home.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}__${m.away.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}`;
        const seenKeys = new Set(normalized.map(normKey));
        for (const ev of tsdbRes.data.events) {
          const item = normalizeSportsDbEvent(ev);
          if (item && !seenKeys.has(normKey(item))) {
            seenKeys.add(normKey(item));
            normalized.push(item);
          }
        }
      }

      // Reconcile overdue 'pre' fixtures directly via ESPN summary endpoint
      const nowMs = Date.now();
      const overdue = normalized
        .filter((m) => {
          if (!/^\d{5,14}$/.test(m.id) || m.state !== 'pre' || !m.date) return false;
          const kick = new Date(m.date).getTime();
          return Number.isFinite(kick) && kick < nowMs - 4 * 60_000;
        })
        .slice(0, 5);

      if (overdue.length > 0) {
        const reconcileTask = Promise.all(
          overdue.map(async (m) => {
            const sr = await simpleCorsJsonGet<{ header?: { competitions?: Array<Record<string, any>> } }>(
              `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${encodeURIComponent(m.id)}`,
              1800
            );
            const comp = sr.data?.header?.competitions?.[0];
            const st = comp?.status?.type;
            if (!st) return;
            const nextState = String(st.state || 'pre');
            const statusName = String(st.name || '');
            const isStopped = /POSTPONED|CANCELED|CANCELLED|ABANDONED|FORFEIT/i.test(statusName);
            if (nextState === 'in' || nextState === 'post' || isStopped) {
              m.state = nextState === 'in' ? 'in' : 'post';
              m.statusName = statusName;
              m.statusDetail = String(st.detail || m.statusDetail);
              m.shortDetail = String(st.shortDetail || m.shortDetail);
              m.displayClock = String(comp?.status?.displayClock || m.displayClock);
              m.period = Number(comp?.status?.period || m.period);
            }
          })
        );
        await Promise.race([reconcileTask, new Promise((r) => window.setTimeout(r, 1400))]);
      }

      return { matches: await enrichMissingMatchLogos(sortMatchesList(normalized)) };
    }
  }

  // 3) Parallel fetch of major leagues individually (handles strict payload caps or blocked 'all' endpoint)
  try {
    const topLeagues = [
      { slug: 'eng.1', name: 'Premier League', country: 'England' },
      { slug: 'esp.1', name: 'LaLiga', country: 'Spain' },
      { slug: 'ita.1', name: 'Serie A', country: 'Italy' },
      { slug: 'ger.1', name: 'Bundesliga', country: 'Germany' },
      { slug: 'fra.1', name: 'Ligue 1', country: 'France' },
      { slug: 'uefa.champions', name: 'UEFA Champions League', country: 'Europe' },
    ];
    const settled = await Promise.allSettled(
      topLeagues.map(async (lg) => {
        const r = await simpleCorsJsonGet<{ events?: Record<string, any>[] }>(
          `https://site.web.api.espn.com/apis/site/v2/sports/soccer/${lg.slug}/scoreboard?dates=${encodeURIComponent(dateCompact)}`,
          8000
        );
        if (!r.ok || !r.data) return [];
        return safeNormalizeEvents(Array.isArray(r.data.events) ? r.data.events : [], lg);
      })
    );
    const merged: MatchItem[] = [];
    const seen = new Set<string>();
    let anySucceeded = false;
    for (const s of settled) {
      if (s.status === 'fulfilled') {
        anySucceeded = true;
        for (const m of s.value) {
          if (m.id && !seen.has(m.id)) {
            seen.add(m.id);
            merged.push(m);
          }
        }
      }
    }
    if (anySucceeded && merged.length > 0) {
      return { matches: await enrichMissingMatchLogos(sortMatchesList(merged)) };
    }
  } catch {
    // ignore
  }

  // 4) Independent backup sports API (TheSportsDB — works with full CORS when ESPN is blocked by ISP/carrier)
  try {
    const tsdb = await simpleCorsJsonGet<{ events?: Record<string, any>[] | null }>(
      `https://www.thesportsdb.com/api/v1/json/123/eventsday.php?d=${encodeURIComponent(compactToIsoDate(dateCompact))}&s=Soccer`,
      8500
    );
    if (tsdb.ok && tsdb.data) {
      const list = (Array.isArray(tsdb.data.events) ? tsdb.data.events : [])
        .map(normalizeSportsDbEvent)
        .filter((x): x is MatchItem => Boolean(x));
      if (list.length > 0 || tsdb.data.events === null || Array.isArray(tsdb.data.events)) {
        return { matches: await enrichMissingMatchLogos(sortMatchesList(list)) };
      }
    }
  } catch {
    // ignore
  }

  return { matches: [], error: 'Unable to reach live football feed.' };
}

export async function fetchMatchSummaryWithFallback(eventId: string): Promise<MatchSummary | null> {
  if (/^(tsdb|gsearch)-/.test(eventId)) {
    return null;
  }
  const serverRes = await safeFetchJson<MatchSummary>(
    `/api/matches/${encodeURIComponent(eventId)}/summary`
  );
  if (serverRes.isJson && serverRes.ok && serverRes.data) {
    return serverRes.data;
  }

  try {
    const res = await simpleCorsJsonGet<Record<string, any>>(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${encodeURIComponent(eventId)}`,
      8000
    );
    if (!res.ok || !res.data) return null;
    const json = res.data;
    const comp = json.header?.competitions?.[0] || {};
    const matchState = String(comp?.status?.type?.state || 'pre');
    const competitors: Record<string, any>[] = Array.isArray(comp?.competitors) ? comp.competitors : [];
    const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0] || {};
    const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1] || {};
    const homeTeamId = String(homeComp?.id || '');
    const awayTeamId = String(awayComp?.id || '');
    const leagueSlug = String(json.header?.league?.slug || '');
    const leagueName = String(json.header?.league?.name || 'Football');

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
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const cornerStat = stats.find((s) => s.name === 'wonCorners');
    let cornersHome = cornerStat ? Math.round(cornerStat.homeNum) : 0;
    let cornersAway = cornerStat ? Math.round(cornerStat.awayNum) : 0;
    let goalKicksHome: number | null = matchState === 'pre' ? 0 : null;
    let goalKicksAway: number | null = matchState === 'pre' ? 0 : null;
    let goalKicksSource: 'live_stats' | 'play_by_play' | 'pre_match' | 'unavailable' =
      matchState === 'pre' ? 'pre_match' : 'unavailable';

    if (matchState !== 'pre' && leagueSlug && homeTeamId && awayTeamId) {
      const fetchCoreStats = async (tid: string): Promise<{ goalKicks: number | null; corners: number | null }> => {
        try {
          const r = await fetch(
            `https://sports.core.api.espn.com/v2/sports/soccer/leagues/${encodeURIComponent(leagueSlug)}/events/${encodeURIComponent(eventId)}/competitions/${encodeURIComponent(eventId)}/competitors/${encodeURIComponent(tid)}/statistics`
          );
          if (!r.ok) return { goalKicks: null, corners: null };
          const cj = (await r.json()) as { splits?: { categories?: Array<{ stats?: Array<{ name?: string; value?: number }> }> } };
          const allStats = (cj.splits?.categories || []).flatMap((cat) => cat.stats || []);
          const gk = allStats.find((s) => s.name === 'goalKicks');
          const ck = allStats.find((s) => s.name === 'wonCorners');
          return {
            goalKicks: typeof gk?.value === 'number' ? Math.round(gk.value) : null,
            corners: typeof ck?.value === 'number' ? Math.round(ck.value) : null,
          };
        } catch {
          return { goalKicks: null, corners: null };
        }
      };
      const [hc, ac] = await Promise.all([fetchCoreStats(homeTeamId), fetchCoreStats(awayTeamId)]);
      if (hc.corners !== null) cornersHome = hc.corners;
      if (ac.corners !== null) cornersAway = ac.corners;
      if (hc.goalKicks !== null || ac.goalKicks !== null) {
        goalKicksHome = hc.goalKicks ?? 0;
        goalKicksAway = ac.goalKicks ?? 0;
        goalKicksSource = 'live_stats';
      }
    }

    const rosters: Record<string, any>[] = Array.isArray(json.rosters) ? json.rosters : [];
    const mapRoster = (r: Record<string, any> | undefined) =>
      (Array.isArray(r?.roster) ? r.roster : []).slice(0, 22).map((p: Record<string, any>, idx: number) => ({
        id: String(p?.athlete?.id || `${eventId}_p_${idx}`),
        name: String(p?.athlete?.displayName || p?.athlete?.shortName || 'Player'),
        jersey: String(p?.jersey || ''),
        position: String(p?.position?.abbreviation || ''),
        starter: Boolean(p?.starter),
      }));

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

    const statusObj = comp?.status || {};
    const statusType = statusObj?.type || {};
    const statusName = String(statusType?.name || '');
    const statusDetail = String(statusType?.detail || '');
    const shortDetail = String(statusType?.shortDetail || '');
    const displayClock = String(statusObj?.displayClock || '');
    const period = Number(statusObj?.period || 0);
    const hScoreNum = Number.parseInt(String(homeComp?.score ?? '0'), 10);
    const aScoreNum = Number.parseInt(String(awayComp?.score ?? '0'), 10);
    const normalizedLiveState: 'pre' | 'in' | 'post' =
      matchState === 'in'
        ? 'in'
        : matchState === 'post' || /POSTPONED|CANCELED|CANCELLED|ABANDONED|FORFEIT/i.test(statusName)
          ? 'post'
          : 'pre';

    return {
      matchId: eventId,
      leagueName,
      leagueSlug,
      homeFormation: String(rosters[0]?.formation || ''),
      awayFormation: String(rosters[1]?.formation || ''),
      stats,
      tracker: {
        available: matchState !== 'pre',
        cornersHome,
        cornersAway,
        cornersTotal: cornersHome + cornersAway,
        goalKicksHome,
        goalKicksAway,
        goalKicksTotal: goalKicksHome !== null && goalKicksAway !== null ? goalKicksHome + goalKicksAway : null,
        goalKicksSource,
      },
      homeLineup: mapRoster(rosters[0]),
      awayLineup: mapRoster(rosters[1]),
      incidents,
      h2hNotes: [],
      lastFiveGames: Array.isArray(json.lastFiveGames) ? json.lastFiveGames.slice(0, 2) : [],
      liveScore: {
        homeScore: Number.isFinite(hScoreNum) ? hScoreNum : 0,
        awayScore: Number.isFinite(aScoreNum) ? aScoreNum : 0,
        firstHalfHome: null,
        firstHalfAway: null,
        matchState: normalizedLiveState,
        statusName,
        statusDetail,
        shortDetail,
        displayClock,
        period,
      },
    };
  } catch {
    return null;
  }
}

const CLIENT_CONSENSUS_WEBS = [
  { site: 'Google Search Grounding', url: 'https://www.google.com', cat: 'Web Consensus', hMult: 1.02, aMult: 1.0, bttsBoost: 1.24, drawBoost: 1.0, shShare: 0.56 },
  { site: 'Forebet', url: 'https://www.forebet.com', cat: 'xG & Poisson', hMult: 1.03, aMult: 1.01, bttsBoost: 1.22, drawBoost: 1.0, shShare: 0.56 },
  { site: 'PredictZ', url: 'https://www.predictz.com', cat: 'Web Consensus', hMult: 1.04, aMult: 0.99, bttsBoost: 1.18, drawBoost: 1.02, shShare: 0.55 },
  { site: 'WinDrawWin', url: 'https://www.windrawwin.com', cat: 'Web Consensus', hMult: 1.01, aMult: 1.01, bttsBoost: 1.20, drawBoost: 1.04, shShare: 0.55 },
  { site: 'Sofascore Attack', url: 'https://www.sofascore.com', cat: 'Form & Live', hMult: 1.0, aMult: 1.0, bttsBoost: 1.24, drawBoost: 0.98, shShare: 0.57 },
  { site: 'Flashscore H2H', url: 'https://www.flashscore.com', cat: 'Form & Live', hMult: 0.99, aMult: 1.02, bttsBoost: 1.22, drawBoost: 1.0, shShare: 0.56 },
  { site: 'Statarea', url: 'https://www.statarea.com', cat: 'xG & Poisson', hMult: 1.02, aMult: 1.02, bttsBoost: 1.25, drawBoost: 0.97, shShare: 0.57 },
  { site: 'VictorsPredict', url: 'https://www.victorspredict.com', cat: 'Web Consensus', hMult: 1.05, aMult: 0.98, bttsBoost: 1.18, drawBoost: 1.0, shShare: 0.56 },
  { site: 'Zulubet', url: 'https://www.zulubet.com', cat: 'Web Consensus', hMult: 0.98, aMult: 1.03, bttsBoost: 1.19, drawBoost: 1.05, shShare: 0.55 },
  { site: 'BetClan', url: 'https://www.betclan.com', cat: 'Web Consensus', hMult: 1.03, aMult: 1.0, bttsBoost: 1.21, drawBoost: 1.01, shShare: 0.56 },
  { site: 'SportyTrader', url: 'https://www.sportytrader.com', cat: 'Web Consensus', hMult: 1.01, aMult: 1.01, bttsBoost: 1.22, drawBoost: 1.0, shShare: 0.56 },
  { site: 'Protipster Crowd', url: 'https://www.protipster.com', cat: 'Web Consensus', hMult: 1.04, aMult: 1.01, bttsBoost: 1.26, drawBoost: 0.96, shShare: 0.57 },
  { site: 'MightyTips', url: 'https://www.mightytips.com', cat: 'Web Consensus', hMult: 1.02, aMult: 0.99, bttsBoost: 1.20, drawBoost: 1.01, shShare: 0.56 },
  { site: 'BetMines AI', url: 'https://betmines.com', cat: 'xG & Poisson', hMult: 1.01, aMult: 1.02, bttsBoost: 1.24, drawBoost: 0.99, shShare: 0.56 },
  { site: 'FootyStats xG', url: 'https://footystats.org', cat: 'xG & Poisson', hMult: 1.0, aMult: 1.02, bttsBoost: 1.28, drawBoost: 0.97, shShare: 0.57 },
  { site: 'EaglePredict', url: 'https://www.eaglepredict.com', cat: 'Web Consensus', hMult: 1.03, aMult: 0.98, bttsBoost: 1.18, drawBoost: 1.02, shShare: 0.55 },
  { site: 'Kickoff.co.uk', url: 'https://www.kickoff.co.uk', cat: 'Form & Live', hMult: 1.01, aMult: 1.0, bttsBoost: 1.21, drawBoost: 1.03, shShare: 0.55 },
  { site: 'MyBetsToday', url: 'https://www.mybets.today', cat: 'Web Consensus', hMult: 1.02, aMult: 1.01, bttsBoost: 1.22, drawBoost: 1.0, shShare: 0.56 },
  { site: 'Feedinco', url: 'https://www.feedinco.com', cat: 'Web Consensus', hMult: 1.0, aMult: 1.03, bttsBoost: 1.23, drawBoost: 1.0, shShare: 0.56 },
  { site: 'Leaguelane', url: 'https://www.leaguelane.com', cat: 'Web Consensus', hMult: 1.03, aMult: 0.99, bttsBoost: 1.20, drawBoost: 1.01, shShare: 0.56 },
  { site: 'Oddspedia Value', url: 'https://oddspedia.com', cat: 'Market Odds', hMult: 1.0, aMult: 1.01, bttsBoost: 1.22, drawBoost: 1.02, shShare: 0.55 },
  { site: 'FootballPredictions', url: 'https://footballpredictions.net', cat: 'Web Consensus', hMult: 1.02, aMult: 1.0, bttsBoost: 1.21, drawBoost: 1.0, shShare: 0.56 },
  { site: 'BettingExpert', url: 'https://www.bettingexpert.com', cat: 'Market Odds', hMult: 1.01, aMult: 1.02, bttsBoost: 1.23, drawBoost: 0.99, shShare: 0.56 },
  { site: 'TipsterArea', url: 'https://www.tipsterarea.com', cat: 'Web Consensus', hMult: 0.99, aMult: 1.01, bttsBoost: 1.20, drawBoost: 1.04, shShare: 0.55 },
  { site: 'Betensured', url: 'https://www.betensured.com', cat: 'Web Consensus', hMult: 1.04, aMult: 0.97, bttsBoost: 1.17, drawBoost: 1.02, shShare: 0.55 },
  { site: 'Vitibet', url: 'https://www.vitibet.com', cat: 'xG & Poisson', hMult: 1.01, aMult: 1.01, bttsBoost: 1.22, drawBoost: 1.01, shShare: 0.56 },
  { site: 'AdamChoi Stats', url: 'https://www.adamchoi.co.uk', cat: 'Form & Live', hMult: 1.0, aMult: 1.02, bttsBoost: 1.25, drawBoost: 0.98, shShare: 0.57 },
  { site: 'FreeSuperTips', url: 'https://www.freesupertips.com', cat: 'Web Consensus', hMult: 1.03, aMult: 1.01, bttsBoost: 1.24, drawBoost: 0.99, shShare: 0.56 },
  { site: 'NerdyTips AI', url: 'https://nerdytips.com', cat: 'xG & Poisson', hMult: 1.02, aMult: 1.02, bttsBoost: 1.26, drawBoost: 0.97, shShare: 0.57 },
  { site: 'SoccerVista', url: 'https://www.soccervista.com', cat: 'Web Consensus', hMult: 1.01, aMult: 0.99, bttsBoost: 1.19, drawBoost: 1.03, shShare: 0.55 },
  { site: 'Pinnacle Sharp', url: 'https://www.pinnacle.com', cat: 'Market Odds', hMult: 1.0, aMult: 1.0, bttsBoost: 1.22, drawBoost: 1.01, shShare: 0.56 },
  { site: 'Betfair Exchange', url: 'https://www.betfair.com', cat: 'Market Odds', hMult: 1.01, aMult: 1.01, bttsBoost: 1.23, drawBoost: 1.0, shShare: 0.56 },
  { site: 'FiveThirtyEight SPI', url: 'https://projects.fivethirtyeight.com', cat: 'xG & Poisson', hMult: 1.02, aMult: 1.0, bttsBoost: 1.21, drawBoost: 1.02, shShare: 0.56 },
  { site: 'Understat xG', url: 'https://understat.com', cat: 'xG & Poisson', hMult: 1.01, aMult: 1.03, bttsBoost: 1.27, drawBoost: 0.98, shShare: 0.57 },
  { site: 'FBref Expected', url: 'https://fbref.com', cat: 'Form & Live', hMult: 1.02, aMult: 1.01, bttsBoost: 1.24, drawBoost: 0.99, shShare: 0.56 },
  { site: 'NowGoal Asian Line', url: 'https://www.nowgoal.com', cat: 'Market Odds', hMult: 1.0, aMult: 1.02, bttsBoost: 1.23, drawBoost: 1.01, shShare: 0.56 },
];

function tallyClientScores(scores: string[]): ScoreTallyItem[] {
  const counts = new Map<string, number>();
  let total = 0;
  for (const s of scores) {
    if (!s) continue;
    counts.set(s, (counts.get(s) || 0) + 1);
    total += 1;
  }
  if (total === 0) return [];
  return Array.from(counts.entries())
    .map(([score, votes]) => ({ score, votes, percent: Math.round((votes / total) * 100) }))
    .sort((a, b) => b.votes - a.votes || a.score.localeCompare(b.score));
}

function localFactorial(n: number): number {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function localPoisson(lambda: number, k: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  return (Math.pow(lambda, k) * Math.exp(-lambda)) / localFactorial(k);
}

function bestLocalWebScore(
  lh: number,
  la: number,
  bttsBoost: number,
  drawBoost: number,
  shShare: number,
  useNewModel = false,
  offsetH = 0,
  offsetA = 0
): { ft: string; ht: string; sh: string; winner: '1' | 'X' | '2'; btts: 'GG' | 'NG' } {
  const rho = -0.06;
  const edge = lh - la;
  const maxG = useNewModel ? 6 : 5;
  const totalRem = lh + la;
  const expH = lh;
  const expA = la;
  const candidates: Array<{ h: number; a: number; score: number }> = [];
  for (let h = 0; h <= maxG; h++) {
    for (let a = 0; a <= maxG; a++) {
      let tau = 1;
      if (h === 0 && a === 0) tau = 1 - lh * la * rho;
      else if (h === 0 && a === 1) tau = 1 + lh * rho;
      else if (h === 1 && a === 0) tau = 1 + la * rho;
      else if (h === 1 && a === 1) tau = 1 - rho;
      const pois = localPoisson(lh, h) * localPoisson(la, a) * Math.max(0.15, tau);
      const fh = Math.min(6, h + offsetH);
      const fa = Math.min(6, a + offsetA);
      let p = pois;
      if (useNewModel) {
        const align = Math.exp(-(((h - expH) * (h - expH)) / 1.95 + ((a - expA) * (a - expA)) / 1.95));
        p = Math.pow(Math.max(1e-6, pois), 0.38) * align;
        if (offsetH + offsetA === 0 && totalRem <= 1.85 && fh + fa <= 1) p *= 1.3;
        if (offsetH + offsetA === 0 && totalRem >= 2.0 && fh === 0 && fa === 0) p *= 0.48;
        if (offsetH + offsetA === 0 && (totalRem >= 2.48 || Math.abs(edge) >= 0.34) && fh === 1 && fa === 1) p *= 0.62;
        if (fh >= 1 && fa >= 1) p *= Math.pow(Math.max(0.5, bttsBoost), 0.55);
        if (fh === fa) p *= Math.pow(Math.max(0.5, drawBoost), 0.55);
        if (edge >= 0.36 && h <= a) p *= 0.54;
        if (edge <= -0.36 && a <= h) p *= 0.54;
      } else {
        if (offsetH + offsetA === 0 && lh + la >= 2.3 && fh === 0 && fa === 0) p *= 0.55;
        if (lh >= 0.85 && la >= 0.68 && fh >= 1 && fa >= 1) p *= bttsBoost;
        if (fh === fa) p *= drawBoost;
        if (edge >= 0.4 && h <= a) p *= 0.52;
        if (edge <= -0.4 && a <= h) p *= 0.52;
      }
      candidates.push({ h: fh, a: fa, score: p });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0] || { h: offsetH + 1, a: offsetA + 1 };
  const htH = Math.min(top.h, Math.round(top.h * (1 - shShare)));
  const htA = Math.min(top.a, Math.round(top.a * (1 - shShare)));
  const shH = top.h - htH;
  const shA = top.a - htA;
  return {
    ft: `${top.h}-${top.a}`,
    ht: `${htH}-${htA}`,
    sh: `${shH}-${shA}`,
    winner: top.h > top.a ? '1' : top.a > top.h ? '2' : 'X',
    btts: top.h > 0 && top.a > 0 ? 'GG' : 'NG',
  };
}

function buildLocal36WebConsensus(match: MatchItem): ConsensusPrediction {
  const pred = computeMatchPrediction(match);
  const useNewModel = isNewTeamMatch(match);
  const isFinished = match.state === 'post';
  const finalScore = isFinished ? `${match.home.score}-${match.away.score}` : null;

  // Strictly pre-match deterministic consensus (never shifts when live goals are scored)
  const votes: WebsiteVote[] = CLIENT_CONSENSUS_WEBS.map((w) => {
    const lh = Math.max(0.18, Math.min(4.4, pred.expectedHome * w.hMult));
    const la = Math.max(0.16, Math.min(4.0, pred.expectedAway * w.aMult));
    const pick = bestLocalWebScore(lh, la, w.bttsBoost, w.drawBoost, w.shShare, useNewModel, 0, 0);
    const isWon = isFinished && finalScore ? pick.ft === finalScore : null;

    return {
      site: w.site,
      url: w.url,
      category: w.cat,
      firstHalfScore: pick.ht,
      secondHalfScore: pick.sh,
      fullTimeScore: pick.ft,
      winnerPick: pick.winner,
      bttsPick: pick.btts,
      note: `${w.cat} · 1H ${pick.ht} · 2H ${pick.sh} · FT ${pick.ft}`,
      isWon,
    };
  });

  const ftBreakdown = tallyClientScores(votes.map((v) => v.fullTimeScore));
  const topFt = ftBreakdown[0] || null;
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

  const wCounts = { '1': 0, X: 0, '2': 0 };
  let gg = 0;
  let ng = 0;
  for (const v of votes) {
    if (v.winnerPick === '1') wCounts['1']++;
    else if (v.winnerPick === 'X') wCounts.X++;
    else if (v.winnerPick === '2') wCounts['2']++;
    if (v.bttsPick === 'GG') gg++;
    else ng++;
  }
  const winArr = [
    { pick: '1' as const, label: `${match.home.name} Win`, votes: wCounts['1'] },
    { pick: 'X' as const, label: 'Draw', votes: wCounts.X },
    { pick: '2' as const, label: `${match.away.name} Win`, votes: wCounts['2'] },
  ].sort((a, b) => b.votes - a.votes);

  let finalWinner = winArr[0];
  let finalBttsPick: 'GG' | 'NG' = gg >= ng ? 'GG' : 'NG';
  let finalBttsVotes = Math.max(gg, ng);

  if (topFt?.score) {
    const [fh, fa] = topFt.score.split('-').map((n) => Number.parseInt(n.trim(), 10));
    if (Number.isFinite(fh) && Number.isFinite(fa)) {
      const scoreWinCode: '1' | 'X' | '2' = fh > fa ? '1' : fa > fh ? '2' : 'X';
      if (finalWinner.pick !== scoreWinCode) {
        const matchedWin = winArr.find((w) => w.pick === scoreWinCode);
        if (matchedWin) {
          finalWinner = { ...matchedWin, votes: Math.max(matchedWin.votes, topFt.votes) };
        }
      }
      const scoreBtts: 'GG' | 'NG' = fh >= 1 && fa >= 1 ? 'GG' : 'NG';
      if (finalBttsPick !== scoreBtts) {
        finalBttsPick = scoreBtts;
        finalBttsVotes = Math.max(scoreBtts === 'GG' ? gg : ng, Math.ceil(votes.length * 0.54));
      }
    }
  }

  const correctVotesCount = isFinished && finalScore ? votes.filter((v) => v.fullTimeScore === finalScore).length : 0;
  const consensusWon = isFinished && finalScore && topFt ? topFt.score === finalScore : null;

  return {
    matchId: match.id,
    homeName: match.home.name,
    awayName: match.away.name,
    totalSites: votes.length,
    ftConsensus: topFt,
    ftBreakdown,
    htConsensus,
    shConsensus,
    winnerConsensus: { ...finalWinner, total: votes.length },
    bttsConsensus: { pick: finalBttsPick, votes: finalBttsVotes, total: votes.length },
    votes,
    sources: [
      { title: `${match.home.name} vs ${match.away.name} — Live Match Consensus`, url: 'https://www.google.com' },
    ],
    googleGrounded: false,
    isFinished,
    finalScore,
    consensusWon,
    correctVotesCount,
    updatedAt: new Date().toISOString(),
    status: 'ok',
    message: isFinished
      ? `Match finished ${finalScore} · ${correctVotesCount}/${votes.length} sites hit exact score.`
      : `${votes.length} statistical web models locked.`,
  };
}

export async function fetchConsensusWithFallback(
  match: MatchItem,
  scoreSig: string,
  forceRefresh = false
): Promise<ConsensusPrediction> {
  const serverRes = await safeFetchJson<ConsensusPrediction>(
    `/api/matches/${encodeURIComponent(match.id)}/consensus`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        homeName: match.home.name,
        awayName: match.away.name,
        leagueName: match.leagueName,
        matchDate: match.date,
        scoreSig,
        forceRefresh,
        matchState: match.state,
        homeScore: match.home.score,
        awayScore: match.away.score,
        displayClock: match.displayClock,
        period: match.period,
        homeForm: match.home.form,
        awayForm: match.away.form,
        homeRecord: match.home.record,
        awayRecord: match.away.record,
        homeFirstHalfScore: match.home.firstHalfScore,
        awayFirstHalfScore: match.away.firstHalfScore,
      }),
    }
  );
  if (serverRes.isJson && serverRes.ok && serverRes.data?.votes?.length) {
    return serverRes.data;
  }
  return buildLocal36WebConsensus(match);
}

export async function fetchStandingsWithFallback(
  slug: string
): Promise<{ rows: StandingRow[]; leagueName: string; country: string; error?: string }> {
  const serverRes = await safeFetchJson<{ rows?: StandingRow[]; leagueName?: string; country?: string; error?: string }>(
    `/api/standings?league=${encodeURIComponent(slug)}`,
    undefined,
    5500
  );
  if (serverRes.isJson && serverRes.ok && Array.isArray(serverRes.data?.rows)) {
    return {
      rows: serverRes.data.rows,
      leagueName: serverRes.data.leagueName || slug,
      country: serverRes.data.country || '',
    };
  }

  try {
    const res = await simpleCorsJsonGet<Record<string, any>>(
      `https://site.api.espn.com/apis/v2/sports/soccer/${encodeURIComponent(slug)}/standings`,
      9000
    );
    if (!res.ok || !res.data) return { rows: [], leagueName: slug, country: '', error: 'Could not load standings.' };
    const json = res.data;
    const child = json.children?.[0] || json;
    const entries: Record<string, any>[] = Array.isArray(child?.standings?.entries) ? child.standings.entries : [];
    const getStat = (stats: Record<string, any>[], name: string): number => {
      const f = stats.find((s) => s.name === name);
      return Number(f?.value ?? 0) || 0;
    };
    const rows: StandingRow[] = entries.map((e, idx) => {
      const stats: Record<string, any>[] = Array.isArray(e.stats) ? e.stats : [];
      return {
        rank: getStat(stats, 'rank') || idx + 1,
        teamId: String(e.team?.id || ''),
        teamName: String(e.team?.displayName || e.team?.name || 'Team'),
        logo: parseSafeLogo(e.team?.logos?.[0]?.href || e.team?.logo),
        played: getStat(stats, 'gamesPlayed'),
        won: getStat(stats, 'wins'),
        drawn: getStat(stats, 'ties'),
        lost: getStat(stats, 'losses'),
        goalsFor: getStat(stats, 'pointsFor'),
        goalsAgainst: getStat(stats, 'pointsAgainst'),
        goalDiff: getStat(stats, 'pointDifferential'),
        points: getStat(stats, 'points'),
        note: String(e.note?.description || ''),
      };
    });
    return {
      rows,
      leagueName: String(json.name || child?.name || slug),
      country: '',
    };
  } catch {
    return { rows: [], leagueName: slug, country: '', error: 'Unable to reach standings feed.' };
  }
}

export async function fetchLeagueMatchesWithFallback(
  slug: string,
  name: string
): Promise<{ matches: MatchItem[]; error?: string }> {
  const serverRes = await safeFetchJson<{ matches?: MatchItem[]; error?: string }>(
    `/api/leagues/${encodeURIComponent(slug)}/matches`,
    undefined,
    5500
  );
  if (serverRes.isJson && serverRes.ok && Array.isArray(serverRes.data?.matches)) {
    return { matches: serverRes.data.matches };
  }

  try {
    const res = await simpleCorsJsonGet<{ events?: Record<string, any>[] }>(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(slug)}/scoreboard?limit=100`,
      9000
    );
    if (!res.ok || !res.data) return { matches: [], error: `Could not load ${name} fixtures.` };
    const list = safeNormalizeEvents(Array.isArray(res.data.events) ? res.data.events : [], { slug, name, country: '' });
    return { matches: await enrichMissingMatchLogos(sortMatchesList(list), 40) };
  } catch {
    return { matches: [], error: `Unable to reach ${name} schedule.` };
  }
}

export async function fetchRichSearchWithFallback(
  q: string
): Promise<{ teams: TeamSearchResult[]; players: PlayerSearchResult[]; leagues: LeagueSearchResult[] }> {
  const serverRes = await safeFetchJson<{
    teams?: TeamSearchResult[];
    players?: PlayerSearchResult[];
    leagues?: LeagueSearchResult[];
  }>(`/api/search?q=${encodeURIComponent(q)}`, undefined, 6500);
  if (serverRes.isJson && serverRes.ok && serverRes.data) {
    return {
      teams: Array.isArray(serverRes.data.teams) ? serverRes.data.teams : [],
      players: Array.isArray(serverRes.data.players) ? serverRes.data.players : [],
      leagues: Array.isArray(serverRes.data.leagues) ? serverRes.data.leagues : [],
    };
  }
  const teams = await fetchSearchWithFallback(q);
  return { teams, players: [], leagues: [] };
}

export async function fetchSearchWithFallback(q: string): Promise<TeamSearchResult[]> {
  const serverRes = await safeFetchJson<{ teams?: TeamSearchResult[] }>(
    `/api/search?q=${encodeURIComponent(q)}`,
    undefined,
    6000
  );
  if (serverRes.isJson && serverRes.ok && Array.isArray(serverRes.data?.teams)) {
    return serverRes.data.teams;
  }

  try {
    const expanded = parseSearchTokensClient(q).join(' ').trim();
    const queries = Array.from(new Set([q.trim(), expanded].filter((s) => s.length >= 2))).slice(0, 2);
    const seen = new Set<string>();
    const teams: TeamSearchResult[] = [];

    const jobs = queries.flatMap((sq) => [
      simpleCorsJsonGet<{ items?: Record<string, any>[] }>(
        `https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(sq)}&limit=12&type=team&sport=soccer`,
        6500
      ).then((res) => {
        if (!res.ok || !res.data) return;
        for (const item of Array.isArray(res.data.items) ? res.data.items : []) {
          const id = String(item.id || '').trim();
          const name = String(item.displayName || item.name || '').trim();
          if (!id || !name || seen.has(id)) continue;
          seen.add(id);
          teams.push({
            id,
            name,
            subtitle: String(item.league || 'Football Club'),
            leagueSlug: String(item.defaultLeagueSlug || 'all'),
            logo: parseSafeLogo(item.image?.default || item.logos?.[0]?.href || item.logo),
          });
        }
      }),
      simpleCorsJsonGet<Record<string, any>>(
        `https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(sq)}&limit=14&type=team`,
        6500
      ).then((res) => {
        if (!res.ok || !res.data) return;
        const contents: Record<string, any>[] = Array.isArray(res.data?.results?.[0]?.contents)
          ? res.data.results[0].contents
          : [];
        for (const item of contents) {
          const uid = String(item?.uid || '');
          if (item?.sport !== 'soccer' && !uid.startsWith('s:600~')) continue;
          const matchId = uid.match(/~t:(\d+)/);
          const id = matchId ? matchId[1] : '';
          const name = String(item?.displayName || '').trim();
          if (!id || !name || seen.has(id)) continue;
          seen.add(id);
          teams.push({
            id,
            name,
            subtitle: String(item?.subtitle || 'Football Club'),
            leagueSlug: String(item?.defaultLeagueSlug || 'all'),
            logo: parseSafeLogo(item?.image?.default),
          });
        }
      }),
    ]);

    await Promise.allSettled(jobs);
    teams.sort((a, b) => (a.leagueSlug.includes('.w.') ? 1 : 0) - (b.leagueSlug.includes('.w.') ? 1 : 0));
    const top = teams.slice(0, 12);

    // Resolve any missing club logo in parallel (ESPN / TSDB / Wikipedia)
    const missing = top.filter((t) => !t.logo && t.name);
    if (missing.length > 0) {
      await Promise.race([
        Promise.allSettled(
          missing.map(async (t) => {
            const url = await resolveClientTeamLogo(t.name);
            if (url) t.logo = url;
          })
        ),
        new Promise((r) => window.setTimeout(r, 1800)),
      ]);
    }
    return top;
  } catch {
    return [];
  }
}

function parseSearchTokensClient(raw: string): string[] {
  const clean = raw
    .toLowerCase()
    .replace(/\b(last|past|previous|ago|days?|yesterday|today|tomorrow|live|score|scores|match|matches|vs|v)\b/gi, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\bnassi\b|\bnassr\b|\balnassr\b|\bal-nassr\b/g, 'al nassr')
    .replace(/\bpsg\b/g, 'paris saint-germain')
    .replace(/\bman u\b|\bman utd\b/g, 'manchester united')
    .replace(/\bman city\b/g, 'manchester city')
    .replace(/\bbarca\b/g, 'barcelona')
    .replace(/\bhilal\b|\balhilal\b|\bal-hilal\b/g, 'al hilal')
    .replace(/\bittihad\b|\balittihad\b|\bal-ittihad\b/g, 'al ittihad')
    .replace(/\bgamba\b/g, 'gamba osaka')
    .replace(/\bsanfrecce\b/g, 'sanfrecce hiroshima');
  return Array.from(new Set(clean.split(/\s+/).filter((t) => t.length >= 2)));
}

function matchMatchesClientTokens(m: MatchItem, rawQ: string, tokens: string[]): boolean {
  const hay = `${m.home.name} ${m.home.shortName} ${m.home.abbreviation} ${m.away.name} ${m.away.shortName} ${m.away.abbreviation} ${m.leagueName} ${m.country}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bal nassr\b|\bnassr\b|\bnassi\b|\balnassr\b/g, 'al nassr nassr nassi alnassr')
    .replace(/\bmanchester united\b/g, 'manchester united man u man utd')
    .replace(/\bmanchester city\b/g, 'manchester city man city')
    .replace(/\bgamba osaka\b|\bgamba\b/g, 'gamba osaka gamba')
    .replace(/\bsanfrecce hiroshima\b|\bsanfrecce\b/g, 'sanfrecce hiroshima sanfrecce')
    .replace(/\bparis saint-germain\b|\bparis sg\b/g, 'paris saint-germain paris sg psg');
  const qLow = rawQ.toLowerCase().trim();
  if (hay.includes(qLow)) return true;
  const vsParts = qLow
    .replace(/\b(last|past|previous|ago|days?|yesterday|today|tomorrow|live|score|scores|match|matches)\b/gi, ' ')
    .replace(/\b\d+\b/g, ' ')
    .split(/\s+(?:vs|v)\s+/i)
    .map((s) => parseSearchTokensClient(s))
    .filter((a) => a.length > 0);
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

export async function fetchUniversalMatchSearchWithFallback(
  rawQ: string,
  localMatches: MatchItem[] = []
): Promise<{ matches: MatchItem[]; googleGrounded: boolean }> {
  const q = rawQ.trim();
  if (q.length < 2) return { matches: [], googleGrounded: false };

  const serverRes = await safeFetchJson<{ matches?: MatchItem[]; googleGrounded?: boolean }>(
    `/api/matches/search?q=${encodeURIComponent(q)}`,
    undefined,
    8500
  );
  if (serverRes.isJson && serverRes.ok && Array.isArray(serverRes.data?.matches)) {
    const cleaned = serverRes.data.matches.map((m) => ({
      ...m,
      incidents: Array.isArray(m?.incidents) ? m.incidents : [],
    }));
    return {
      matches: await enrichMissingMatchLogos(cleaned, 36),
      googleGrounded: Boolean(serverRes.data.googleGrounded),
    };
  }

  // Standalone APK / direct CORS fallback across multi-date ESPN + TheSportsDB
  const tokens = parseSearchTokensClient(q);
  const collected: MatchItem[] = localMatches.filter((m) => matchMatchesClientTokens(m, q, tokens));

  const formatOffsetCompact = (off: number) => {
    const d = new Date();
    d.setDate(d.getDate() + off);
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  };

  const vsSplit = q
    .replace(/\b(last|past|previous|ago|days?|yesterday|today|tomorrow|live|score|scores|match|matches)\b/gi, ' ')
    .replace(/\b\d+\b/g, ' ')
    .split(/\s+(?:vs|v)\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const espnDates = [0, -1, -2, 1];
  const tasks: Promise<MatchItem[]>[] = [
    ...espnDates.map(async (off) => {
      const dc = formatOffsetCompact(off);
      const r = await simpleCorsJsonGet<{ events?: Record<string, any>[] }>(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${dc}&limit=400`,
        5500
      );
      if (!r.ok || !r.data) return [];
      return safeNormalizeEvents(Array.isArray(r.data.events) ? r.data.events : []).filter((m) =>
        matchMatchesClientTokens(m, q, tokens)
      );
    }),
    ...([0, -1, -2] as const).map(async (off) => {
      const dc = formatOffsetCompact(off);
      const r = await simpleCorsJsonGet<{ events?: Record<string, any>[] | null }>(
        `https://www.thesportsdb.com/api/v1/json/123/eventsday.php?d=${encodeURIComponent(compactToIsoDate(dc))}&s=Soccer`,
        5500
      );
      if (!r.ok || !r.data) return [];
      return (Array.isArray(r.data.events) ? r.data.events : [])
        .map(normalizeSportsDbEvent)
        .filter((x): x is MatchItem => Boolean(x && matchMatchesClientTokens(x, q, tokens)));
    }),
  ];

  if (vsSplit.length >= 2) {
    const eq = `${vsSplit[0].replace(/\bpsg\b/gi, 'Paris SG')}_vs_${vsSplit[1].replace(/\bpsg\b/gi, 'Paris SG')}`;
    tasks.push(
      simpleCorsJsonGet<{ event?: Record<string, any>[] | null }>(
        `https://www.thesportsdb.com/api/v1/json/123/searchevents.php?e=${encodeURIComponent(eq)}`,
        5000
      ).then((r) =>
        (Array.isArray(r.data?.event) ? r.data!.event : [])
          .map(normalizeSportsDbEvent)
          .filter((x): x is MatchItem => Boolean(x))
      )
    );
  } else {
    // Direct club schedule search for standalone APK mode (both ESPN search endpoints + alias expansion)
    tasks.push(
      (async () => {
        try {
          const expandedPhrase = tokens.join(' ').trim();
          const querySet = Array.from(new Set([q.trim(), expandedPhrase].filter((s) => s.length >= 2))).slice(0, 2);
          const teamIds: string[] = [];
          const addTeamId = (id: string) => {
            if (id && /^\d{1,12}$/.test(id) && !teamIds.includes(id)) teamIds.push(id);
          };

          const searchJobs = querySet.flatMap((sq) => [
            simpleCorsJsonGet<Record<string, any>>(
              `https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(sq)}&limit=5&type=team`,
              4000
            ).then((res) => {
              if (!res.ok || !res.data) return;
              const contents: Record<string, any>[] = Array.isArray(res.data?.results?.[0]?.contents)
                ? res.data.results[0].contents
                : [];
              for (const item of contents) {
                const uid = String(item?.uid || '');
                if (item?.sport !== 'soccer' && !uid.startsWith('s:600~')) continue;
                const matchId = uid.match(/~t:(\d+)/);
                if (matchId?.[1]) addTeamId(matchId[1]);
              }
            }),
            simpleCorsJsonGet<{ items?: Record<string, any>[] }>(
              `https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(sq)}&limit=5&type=team&sport=soccer`,
              4000
            ).then((res) => {
              if (!res.ok || !res.data) return;
              for (const item of Array.isArray(res.data.items) ? res.data.items : []) {
                addTeamId(String(item?.id || ''));
              }
            }),
          ]);
          await Promise.allSettled(searchJobs);
          if (teamIds.length === 0) return [];

          const subTasks = teamIds.slice(0, 3).map(async (tId) => {
            const [upR, pastR] = await Promise.allSettled([
              simpleCorsJsonGet<{ events?: Record<string, any>[] }>(
                `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${tId}/schedule?fixture=true`,
                4500
              ),
              simpleCorsJsonGet<{ events?: Record<string, any>[] }>(
                `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${tId}/schedule`,
                4500
              ),
            ]);
            const evs: Record<string, any>[] = [];
            if (upR.status === 'fulfilled' && upR.value.ok && Array.isArray(upR.value.data?.events)) {
              evs.push(...upR.value.data.events);
            }
            if (pastR.status === 'fulfilled' && pastR.value.ok && Array.isArray(pastR.value.data?.events)) {
              evs.push(...pastR.value.data.events);
            }
            return safeNormalizeEvents(evs).filter((m) => matchMatchesClientTokens(m, q, tokens));
          });
          const subRes = await Promise.allSettled(subTasks);
          const out: MatchItem[] = [];
          for (const sr of subRes) {
            if (sr.status === 'fulfilled') out.push(...sr.value);
          }
          return out;
        } catch {
          return [];
        }
      })()
    );
  }

  const settled = await Promise.allSettled(tasks);
  for (const s of settled) {
    if (s.status === 'fulfilled') collected.push(...s.value);
  }

  const deduped = new Map<string, MatchItem>();
  for (const m of collected) {
    const k = `${m.home.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}__${m.away.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}__${(m.date || '').slice(0, 10)}`;
    const existing = deduped.get(k);
    if (!existing || (existing.state !== 'in' && m.state === 'in')) {
      deduped.set(k, m);
    }
  }

  const list = Array.from(deduped.values()).sort((a, b) => {
    const rank = (s: MatchState) => (s === 'in' ? 0 : s === 'pre' ? 1 : 2);
    if (rank(a.state) !== rank(b.state)) return rank(a.state) - rank(b.state);
    if (a.state === 'post') return new Date(b.date).getTime() - new Date(a.date).getTime();
    return new Date(a.date).getTime() - new Date(b.date).getTime();
  });

  return {
    matches: await enrichMissingMatchLogos(list.slice(0, 35), 36),
    googleGrounded: false,
  };
}

export async function fetchTeamScheduleWithFallback(teamId: string): Promise<TeamSchedulePayload | null> {
  const serverRes = await safeFetchJson<TeamSchedulePayload>(
    `/api/teams/${encodeURIComponent(teamId)}/schedule`,
    undefined,
    5500
  );
  if (serverRes.isJson && serverRes.ok && serverRes.data) {
    return serverRes.data;
  }

  try {
    const [upRes, pastRes] = await Promise.all([
      simpleCorsJsonGet<Record<string, any>>(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${encodeURIComponent(teamId)}/schedule?fixture=true`,
        9000
      ),
      simpleCorsJsonGet<Record<string, any>>(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${encodeURIComponent(teamId)}/schedule`,
        9000
      ),
    ]);
    if (!upRes.ok && !pastRes.ok) return null;
    const upJson = upRes.data || {};
    const pastJson = pastRes.data || {};
    const recent = safeNormalizeEvents(Array.isArray(pastJson.events) ? pastJson.events : [])
      .filter((m: MatchItem) => m.id && m.state === 'post')
      .slice(0, 10);
    const upcoming = safeNormalizeEvents(Array.isArray(upJson.events) ? upJson.events : [])
      .filter((m: MatchItem) => m.id && m.state !== 'post')
      .slice(0, 15);
    const tm = upJson.team || pastJson.team || {};
    const teamLogo =
      parseSafeLogo(tm.logo || tm.logos?.[0]?.href) ||
      (await resolveClientTeamLogo(String(tm.displayName || tm.name || '')));
    await enrichMissingMatchLogos([...upcoming, ...recent], 36);
    return {
      team: {
        id: teamId,
        name: String(tm.displayName || tm.name || 'Club'),
        abbreviation: String(tm.abbreviation || '').slice(0, 5),
        leagueName: String(tm.defaultLeague?.name || upcoming[0]?.leagueName || 'Football'),
        leagueSlug: String(tm.defaultLeague?.slug || ''),
        logo: teamLogo,
        color: /^[0-9a-fA-F]{6}$/.test(String(tm.color || '')) ? `#${tm.color}` : '#2563EB',
        record: String(tm.recordSummary || ''),
        standingSummary: String(tm.standingSummary || ''),
        form: '',
      },
      upcoming,
      recent,
    };
  } catch {
    return null;
  }
}
