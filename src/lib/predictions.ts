import {
  MatchItem,
  MatchPrediction,
  ScoreOption,
  SetPieceLinePrediction,
  SetPiecePredictions,
} from '../types';

function factorial(n: number): number {
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}

function poissonProb(lambda: number, k: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  return (Math.pow(lambda, k) * Math.exp(-lambda)) / factorial(k);
}

function americanToImplied(odds: number | null): number | null {
  if (odds === null || !Number.isFinite(odds) || odds === 0) return null;
  if (odds > 0) return 100 / (odds + 100);
  return Math.abs(odds) / (Math.abs(odds) + 100);
}

// Calibrated club strength index (0.35 underdog .. 0.96 European elite)
// Prevents strong teams like PSG, Real Madrid, Liverpool, Man City from ever defaulting to 0-0 / 1-1!
const CLUB_STRENGTH_ENTRIES: Array<[string, number]> = [
  ['paris saint-germain', 0.93], ['psg', 0.93], ['real madrid', 0.95], ['barcelona', 0.94],
  ['manchester city', 0.93], ['man city', 0.93], ['liverpool', 0.94], ['arsenal', 0.91],
  ['bayern munich', 0.94], ['bayern', 0.94], ['inter', 0.90], ['internazionale', 0.90],
  ['bayer leverkusen', 0.88], ['leverkusen', 0.88], ['atletico madrid', 0.87], ['atlético', 0.87],
  ['borussia dortmund', 0.86], ['dortmund', 0.86], ['chelsea', 0.85], ['ac milan', 0.84],
  ['milan', 0.84], ['juventus', 0.85], ['napoli', 0.85], ['atalanta', 0.84],
  ['tottenham', 0.82], ['aston villa', 0.81], ['newcastle', 0.81], ['manchester united', 0.79],
  ['man united', 0.79], ['benfica', 0.83], ['sporting', 0.85], ['porto', 0.82],
  ['psv', 0.83], ['ajax', 0.81], ['feyenoord', 0.79], ['rb leipzig', 0.82],
  ['monaco', 0.80], ['marseille', 0.79], ['lille', 0.78], ['lyon', 0.77], ['lens', 0.74],
  ['roma', 0.79], ['lazio', 0.78], ['fiorentina', 0.76], ['bologna', 0.74],
  ['athletic club', 0.79], ['villarreal', 0.78], ['real sociedad', 0.77], ['real betis', 0.76],
  ['sevilla', 0.74], ['girona', 0.76], ['brighton', 0.77], ['fulham', 0.73],
  ['west ham', 0.73], ['bournemouth', 0.73], ['nottingham', 0.75], ['brentford', 0.72],
  ['celtic', 0.80], ['rangers', 0.76], ['galatasaray', 0.82], ['fenerbahce', 0.81],
  ['fenerbahçe', 0.81], ['besiktas', 0.75], ['al hilal', 0.83], ['al nassr', 0.81],
  ['al ittihad', 0.79], ['al ahli', 0.78], ['club brugge', 0.76], ['braga', 0.74],
  ['flamengo', 0.80], ['palmeiras', 0.80], ['river plate', 0.79], ['boca juniors', 0.77],
  ['inter miami', 0.77], ['tigres', 0.74], ['américa', 0.76], ['club america', 0.76],
  ['mohun bagan', 0.72], ['goa', 0.67], ['bengaluru', 0.66], ['punjab', 0.58],
  ['juárez', 0.57], ['juarez', 0.57], ['estoril', 0.58], ['viseu', 0.52],
  ['leeds', 0.68], ['brest', 0.72], ['stuttgart', 0.78], ['frankfurt', 0.77],
  ['freiburg', 0.73], ['wolfsburg', 0.71], ['nice', 0.74], ['rennes', 0.72],
];

const YOUTH_OR_RESERVE_RE = /\b(u-?\d{2}|women|ladies|reserves?|b team|academy|ii)\b/i;

export function getClubStrength(name: string): number | null {
  const lower = (name || '').toLowerCase();
  if (YOUTH_OR_RESERVE_RE.test(lower)) return 0.44;
  for (const [key, rating] of CLUB_STRENGTH_ENTRIES) {
    if (lower.includes(key)) return rating;
  }
  return null;
}

/**
 * Returns true for newly introduced teams/sources (v2.5 multi-source providers
 * or clubs not in the original pre-v2.5 club database). Existing "old" teams
 * keep the classic prediction engine; only "new" teams use the v2.5 model.
 */
export function isNewTeamMatch(match: MatchItem): boolean {
  const id = String(match?.id || '');
  if (/^(hl_|rp_|lfa_|tsdb[-_]|gsearch-)/.test(id)) return true;
  const hKnown = getClubStrength(match?.home?.name || '') !== null;
  const aKnown = getClubStrength(match?.away?.name || '') !== null;
  return !hKnown && !aKnown;
}

function parseFormScore(form: string): { score: number; hasData: boolean } {
  if (!form || typeof form !== 'string') return { score: 0.5, hasData: false };
  const clean = form.toUpperCase().replace(/[^WDL]/g, '').slice(-5);
  if (!clean.length) return { score: 0.5, hasData: false };
  let pts = 0;
  for (let i = 0; i < clean.length; i++) {
    const w = i + 1;
    const ch = clean[i];
    if (ch === 'W') pts += 1 * w;
    else if (ch === 'D') pts += 0.4 * w;
  }
  const wSum = (clean.length * (clean.length + 1)) / 2;
  return { score: pts / wSum, hasData: true };
}

function parseRecordRate(record: string): { winRate: number; drawRate: number; hasData: boolean } {
  if (!record) return { winRate: 0.42, drawRate: 0.24, hasData: false };
  const parts = record.split('-').map((p) => Number.parseInt(p.trim(), 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return { winRate: 0.42, drawRate: 0.24, hasData: false };
  }
  const [w, d, l] = parts;
  const total = w + d + l;
  if (total <= 0) return { winRate: 0.42, drawRate: 0.24, hasData: false };
  return { winRate: w / total, drawRate: d / total, hasData: true };
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function estimateExpectedGoals(match: MatchItem): {
  lambdaH: number;
  lambdaA: number;
  modelSource: MatchPrediction['modelSource'];
} {
  const homeForm = parseFormScore(match.home.form);
  const awayForm = parseFormScore(match.away.form);
  const homeRec = parseRecordRate(match.home.record);
  const awayRec = parseRecordRate(match.away.record);

  const homeTier = getClubStrength(match.home.name);
  const awayTier = getClubStrength(match.away.name);

  const rawHomeML = americanToImplied(match.odds?.homeMoneyline ?? null);
  const rawDrawML = americanToImplied(match.odds?.drawMoneyline ?? null);
  const rawAwayML = americanToImplied(match.odds?.awayMoneyline ?? null);

  let targetTotal = match.odds?.overUnderLine ?? 2.75;
  if (match.odds?.overOdds !== null && match.odds?.overOdds !== undefined && match.odds?.underOdds !== null && match.odds?.underOdds !== undefined) {
    const oImp = americanToImplied(match.odds.overOdds);
    const uImp = americanToImplied(match.odds.underOdds);
    if (oImp && uImp) {
      const oFair = oImp / (oImp + uImp);
      targetTotal += (oFair - 0.5) * 1.15;
    }
  }

  const leagueLower = `${match.leagueName || ''} ${match.leagueSlug || ''} ${match.country || ''}`.toLowerCase();
  let leagueBaseGoals = 2.68;
  if (/bundesliga|eredivisie|mls|usa|australia|a-league|norway|sweden|iceland|austria|switzerland|youth|u21|u19|u20|u23|women|wsl|saudi|pro league|thai|singapore|indonesia|malaysia|philippines/.test(leagueLower)) {
    leagueBaseGoals = 3.05;
  } else if (/premier league|champions league|europa|conference|la liga|championship|brazil|argentina|copa|ligue 1|turkey|super lig|belgium|scotland|denmark|czech/.test(leagueLower)) {
    leagueBaseGoals = 2.82;
  } else if (/serie a|greece|africa|caf|egypt|morocco|tunisia|algeria|iran|iraq|portugal|segunda|serie b|ligue 2|international/.test(leagueLower)) {
    leagueBaseGoals = 2.48;
  }

  const avgTier = ((homeTier ?? 0.62) + (awayTier ?? 0.62)) / 2;
  if (!match.odds?.overUnderLine) {
    targetTotal = leagueBaseGoals + (avgTier - 0.58) * 1.35;
    // Fixture attacking/tempo spread so different matches express defensive (0-0/1-0) through high-scoring (3-2/4-2/5-3/6-5) profiles
    const totVar = (hashSeed(`tot:${match.id}:${match.home.name}:${match.away.name}`) - 0.42) * 2.15;
    targetTotal += totVar;
  }
  targetTotal = Math.max(1.45, Math.min(5.9, targetTotal));

  if (rawHomeML && rawAwayML) {
    let pHome: number;
    let pDraw: number;
    let pAway: number;
    if (rawDrawML) {
      const sum = rawHomeML + rawDrawML + rawAwayML;
      pHome = rawHomeML / sum;
      pDraw = rawDrawML / sum;
      pAway = rawAwayML / sum;
    } else {
      const sum2 = rawHomeML + rawAwayML;
      const pH2 = rawHomeML / sum2;
      const pA2 = rawAwayML / sum2;
      pDraw = Math.max(0.14, 0.29 * (1 - Math.abs(pH2 - pA2)));
      pHome = pH2 * (1 - pDraw);
      pAway = pA2 * (1 - pDraw);
    }

    // Exact expected points share mapped sharply to goal share (so -900 favorites dominate!)
    const hPts = pHome + pDraw * 0.5;
    const aPts = pAway + pDraw * 0.5;
    const expH = Math.pow(Math.max(0.05, hPts), 1.65);
    const expA = Math.pow(Math.max(0.05, aPts), 1.65);
    const homeShare = expH / (expH + expA);

    const lambdaH = Math.max(0.22, Math.min(4.8, targetTotal * homeShare));
    const lambdaA = Math.max(0.18, Math.min(4.5, targetTotal * (1 - homeShare)));
    return { lambdaH, lambdaA, modelSource: 'Market Odds + Form' };
  }

  // Combine real form, record, and Club Power Tier (senior teams only)
  const hFormVal = homeForm.hasData ? homeForm.score : (homeTier ?? 0.56);
  const aFormVal = awayForm.hasData ? awayForm.score : (awayTier ?? 0.56);
  const hRecVal = homeRec.hasData ? (homeRec.winRate + homeRec.drawRate * 0.35) : (homeTier ?? 0.56);
  const aRecVal = awayRec.hasData ? (awayRec.winRate + awayRec.drawRate * 0.35) : (awayTier ?? 0.56);

  const homePower =
    homeTier !== null
      ? homeTier * 0.42 + hFormVal * 0.28 + hRecVal * 0.3
      : hFormVal * 0.48 + hRecVal * 0.52;
  const awayPower =
    awayTier !== null
      ? awayTier * 0.42 + aFormVal * 0.28 + aRecVal * 0.3
      : aFormVal * 0.48 + aRecVal * 0.52;

  const homeAdv = 0.08;
  const rawDiff = (homePower - awayPower) + homeAdv;
  const tierDiff = (homeTier ?? 0.6) - (awayTier ?? 0.6);
  const hasRealEdgeData = homeForm.hasData || awayForm.hasData || homeRec.hasData || awayRec.hasData || homeTier !== null || awayTier !== null;
  const unknownEdgeVar = hasRealEdgeData
    ? 0
    : (hashSeed(`edge:${match.id}:${match.home.name}:${match.away.name}`) - 0.48) * 0.72;
  const diff = rawDiff + tierDiff * 0.5 + unknownEdgeVar;
  const totalBase = Math.max(1.45, Math.min(5.9, targetTotal));
  const homeShare = Math.max(0.14, Math.min(0.88, 0.5 + diff * 1.18));

  return {
    lambdaH: Math.max(0.28, Math.min(4.8, totalBase * homeShare)),
    lambdaA: Math.max(0.22, Math.min(4.6, totalBase * (1 - homeShare))),
    modelSource: hasRealEdgeData ? 'Form & Record Model' : 'Poisson Baseline',
  };
}

function dixonColesTau(h: number, a: number, lambdaH: number, lambdaA: number, rho = -0.11): number {
  if (h === 0 && a === 0) return 1 - lambdaH * lambdaA * rho;
  if (h === 0 && a === 1) return 1 + lambdaH * rho;
  if (h === 1 && a === 0) return 1 + lambdaA * rho;
  if (h === 1 && a === 1) return 1 - rho;
  return 1;
}

function buildScoreMatrix(lambdaH: number, lambdaA: number, maxGoals = 5, useDixonColes = true): number[][] {
  const matrix: number[][] = [];
  let sum = 0;
  for (let h = 0; h <= maxGoals; h++) {
    const row: number[] = [];
    const ph = poissonProb(lambdaH, h);
    for (let a = 0; a <= maxGoals; a++) {
      const base = ph * poissonProb(lambdaA, a);
      const tau = useDixonColes ? Math.max(0.15, dixonColesTau(h, a, lambdaH, lambdaA, -0.11)) : 1;
      const val = base * tau;
      row.push(val);
      sum += val;
    }
    matrix.push(row);
  }
  if (sum > 0) {
    for (let h = 0; h <= maxGoals; h++) {
      for (let a = 0; a <= maxGoals; a++) {
        matrix[h][a] /= sum;
      }
    }
  }
  return matrix;
}

function topScoresFromMatrix(matrix: number[][], offsetH = 0, offsetA = 0, count = 6): ScoreOption[] {
  const options: ScoreOption[] = [];
  let sum = 0;
  for (let h = 0; h < matrix.length; h++) {
    for (let a = 0; a < matrix[h].length; a++) {
      sum += matrix[h][a];
      options.push({
        home: h + offsetH,
        away: a + offsetA,
        label: `${h + offsetH} - ${a + offsetA}`,
        probability: matrix[h][a],
      });
    }
  }
  options.sort((a, b) => b.probability - a.probability);
  const norm = sum > 0 ? sum : 1;
  return options.slice(0, count).map((opt) => ({
    ...opt,
    probability: Math.round((opt.probability / norm) * 1000) / 10,
  }));
}

/**
 * Picks a realistic Full-Time headline score aligned with expected goals & win edge,
 * preventing degenerate 0-0 / 1-0 / 1-1 outputs for high-xG matches or strong favorites (e.g. PSG).
 */
function pickCoherentFullTime(
  lambdaH: number,
  lambdaA: number,
  fullTimeOptions: ScoreOption[],
  isLive: boolean,
  curH: number,
  curA: number,
  remH: number,
  remA: number,
  preHeadline?: ScoreOption,
  useNewModel = false
): ScoreOption {
  if (!isLive) {
    if (useNewModel) {
      // New v2.5 model: mean-aligned Poisson over 0..6 so full football scores (0-0, 1-0, 2-1, 2-2, 3-2, 3-3, 4-2, 0-4, 0-5, 5-2, 5-3, 3-6, 4-5, 5-5, 6-5) emerge naturally without 1-1 trap
      const totalXg = lambdaH + lambdaA;
      const edge = lambdaH - lambdaA;
      const expH = lambdaH;
      const expA = lambdaA;
      const vSeed = hashSeed(`v25ft:${lambdaH.toFixed(2)}:${lambdaA.toFixed(2)}:${fullTimeOptions[0]?.label || ''}`);
      const candidates: Array<{ o: ScoreOption; w: number }> = [];
      for (let h = 0; h <= 6; h++) {
        for (let a = 0; a <= 6; a++) {
          const poisP = poissonProb(lambdaH, h) * poissonProb(lambdaA, a) * Math.max(0.2, dixonColesTau(h, a, lambdaH, lambdaA, -0.06));
          const distPenalty = Math.exp(-(((h - expH) * (h - expH)) / 1.95 + ((a - expA) * (a - expA)) / 1.95));
          let w = Math.pow(Math.max(1e-6, poisP), 0.38) * distPenalty * 100;
          const tot = h + a;
          if (totalXg <= 1.85 && tot <= 1) w *= 1.32;
          if (totalXg >= 2.05 && tot === 0) w *= 0.48;
          if ((totalXg >= 2.45 || Math.abs(edge) >= 0.34) && h === 1 && a === 1) w *= 0.62;
          if (edge >= 0.36 && h <= a) w *= 0.54;
          if (edge <= -0.36 && a <= h) w *= 0.54;
          if (edge >= 1.05 && h - a >= 2) w *= 1.15;
          if (edge <= -1.05 && a - h >= 2) w *= 1.15;
          const existing = fullTimeOptions.find((x) => x.home === h && x.away === a);
          candidates.push({
            o: existing || {
              home: h,
              away: a,
              label: `${h} - ${a}`,
              probability: Math.max(2.5, Math.round(poisP * 1000) / 10),
            },
            w,
          });
        }
      }
      candidates.sort((a, b) => b.w - a.w);
      if (candidates.length >= 3 && vSeed > 0.72 && candidates[2].w >= candidates[0].w * 0.7) return candidates[2].o;
      if (candidates.length >= 2 && vSeed > 0.4 && candidates[1].w >= candidates[0].w * 0.74) return candidates[1].o;
      if (candidates.length > 0) return candidates[0].o;
      const h = Math.min(6, Math.max(0, Math.round(expH)));
      const a = Math.min(6, Math.max(0, Math.round(expA)));
      return { home: h, away: a, label: `${h} - ${a}`, probability: 12 };
    }

    // Classic prediction model (restored for old/existing teams)
    const totalXg = lambdaH + lambdaA;
    const edge = lambdaH - lambdaA;
    const scored = fullTimeOptions.map((o) => {
      let w = o.probability;
      const tot = o.home + o.away;
      if (totalXg >= 2.25 && tot === 0) w *= 0.48;
      if (lambdaH >= 0.85 && lambdaA >= 0.68 && o.home >= 1 && o.away >= 1) w *= 1.24;
      if (edge >= 0.42 && o.home <= o.away) w *= 0.5;
      if (edge <= -0.42 && o.away <= o.home) w *= 0.5;
      if (edge >= 0.7 && o.home - o.away >= 2) w *= 1.18;
      if (edge <= -0.7 && o.away - o.home >= 2) w *= 1.18;
      return { o, w };
    }).sort((a, b) => b.w - a.w);
    if (scored.length > 0) return scored[0].o;
    const h = Math.min(5, Math.max(0, Math.round(lambdaH)));
    const a = Math.min(5, Math.max(0, Math.round(lambdaA)));
    return { home: h, away: a, label: `${h} - ${a}`, probability: 12 };
  }

  // Live In-Play: prevent collapsing pre-match 2-1 down to 1-0 at HT simply because P(0,0) > P(1,1)!
  const remTotal = Math.max(0, remH + remA);
  const probMoreGoals = 1 - Math.exp(-remTotal);

  if (probMoreGoals >= 0.54) {
    // Still >=54% chance of at least 1 more goal (e.g. Half-Time or early 2nd half)
    const expFinalH = curH + remH;
    const expFinalA = curA + remA;

    // Prefer original pre-match anchor if still reachable and consistent with remaining xG
    if (
      preHeadline &&
      preHeadline.home >= curH &&
      preHeadline.away >= curA &&
      preHeadline.home + preHeadline.away > curH + curA
    ) {
      const distPre =
        Math.abs(preHeadline.home - expFinalH) + Math.abs(preHeadline.away - expFinalA);
      if (distPre <= 1.25) {
        const anchorMatch = fullTimeOptions.find(
          (o) => o.home === preHeadline.home && o.away === preHeadline.away
        );
        if (anchorMatch) return anchorMatch;
        return {
          home: preHeadline.home,
          away: preHeadline.away,
          label: `${preHeadline.home} - ${preHeadline.away}`,
          probability: Math.max(12, Math.round(poissonProb(remH, preHeadline.home - curH) * poissonProb(remA, preHeadline.away - curA) * 1000) / 10),
        };
      }
    }

    const withMoreGoals = fullTimeOptions.filter(
      (o) => o.home >= curH && o.away >= curA && o.home + o.away > curH + curA
    );
    if (withMoreGoals.length > 0) {
      return withMoreGoals[0];
    }
  }

  return fullTimeOptions[0];
}

/**
 * Splits a predicted FT score cleanly into realistic 1H + 2H = FT so users NEVER see
 * contradictory scores like FT 3-1 with 1H 0-0 and 2H 0-0.
 */
function splitIntoHalves(
  ftHome: number,
  ftAway: number,
  matchId: string
): { htH: number; htA: number; shH: number; shA: number } {
  const seed = hashSeed(matchId);
  const splitGoal = (g: number, bias: number) => {
    if (g <= 0) return 0;
    if (g === 1) return bias > 0.56 ? 1 : 0; // Most single-goal teams score slightly more often in 2H
    if (g === 2) return bias > 0.25 ? 1 : 0; // Usually 1-1 split across halves
    if (g === 3) return bias > 0.45 ? 2 : 1; // 2+1 or 1+2
    return Math.round(g * 0.44);
  };
  const htH = splitGoal(ftHome, seed);
  const htA = splitGoal(ftAway, (seed * 1.7) % 1);
  return {
    htH,
    htA,
    shH: ftHome - htH,
    shA: ftAway - htA,
  };
}

export function computeMatchPrediction(match: MatchItem): MatchPrediction {
  const base = estimateExpectedGoals(match);
  const expected1HHome = Math.round(base.lambdaH * 0.44 * 100) / 100;
  const expected1HAway = Math.round(base.lambdaA * 0.44 * 100) / 100;
  const expected2HHome = Math.round(base.lambdaH * 0.56 * 100) / 100;
  const expected2HAway = Math.round(base.lambdaA * 0.56 * 100) / 100;

  const useNewModel = isNewTeamMatch(match);
  // Old teams keep the classic 0..5 matrix & coherent scoring; new teams use v2.5 0..6 unbiased Poisson
  const preFtMatrix = buildScoreMatrix(base.lambdaH, base.lambdaA, useNewModel ? 6 : 5);
  const preFtOptions = topScoresFromMatrix(preFtMatrix, 0, 0, useNewModel ? 10 : 8);
  const preHeadlineFt = pickCoherentFullTime(
    base.lambdaH,
    base.lambdaA,
    preFtOptions,
    false,
    0,
    0,
    base.lambdaH,
    base.lambdaA,
    undefined,
    useNewModel
  );

  // Strict pre-match lock: predictions NEVER change once kickoff happens or goals are scored!
  const ftMatrix = preFtMatrix;
  const ftOffsetH = 0;
  const ftOffsetA = 0;
  const fullTimePick = preHeadlineFt;

  const fullTimeOptions: ScoreOption[] = [
    fullTimePick,
    ...preFtOptions.filter((o) => o.label !== fullTimePick.label),
  ].slice(0, 6);

  const fhMatrix = buildScoreMatrix(expected1HHome, expected1HAway, 3, true);
  const shMatrix = buildScoreMatrix(expected2HHome, expected2HAway, 3, true);

  // Pick 1st Half directly from the calibrated 1H Poisson matrix (natural 0-0, 1-0, 0-1, 1-1, 2-0, 0-2, 2-1, 1-2)
  // constrained only so HT <= FT and avoiding collapsing almost every match to 1-0 / 0-1
  const rawFhOptions = topScoresFromMatrix(fhMatrix, 0, 0, 8);
  const rawShOptions = topScoresFromMatrix(shMatrix, 0, 0, 6);

  const fhSeed = hashSeed(`1h:${match.id}:${match.home.name}:${match.away.name}`);
  const validFhCandidates = rawFhOptions.filter(
    (o) => o.home <= fullTimePick.home && o.away <= fullTimePick.away
  );
  const fhPool = validFhCandidates.length > 0 ? validFhCandidates : rawFhOptions;

  // Weight candidates smoothly by Poisson probability + subtle match-specific variance
  // so 0-0, 1-1, 2-0, 0-2, 1-0, 0-1 all emerge naturally instead of constant 1-0 / 0-1
  const scoredFh = fhPool
    .map((o) => {
      let w = o.probability;
      const tot = o.home + o.away;
      if (expected1HHome + expected1HAway >= 1.25 && tot === 0) w *= 0.56;
      if (expected1HHome + expected1HAway <= 0.92 && tot === 0) w *= 1.25;
      if (expected1HHome >= 0.5 && expected1HAway >= 0.42 && o.home >= 1 && o.away >= 1) w *= 1.42;
      if (expected1HHome + expected1HAway >= 1.45 && tot >= 2) w *= 1.28;
      if ((o.home === 1 && o.away === 0) || (o.home === 0 && o.away === 1)) {
        w *= 0.84 + fhSeed * 0.18;
      }
      return { o, w };
    })
    .sort((a, b) => b.w - a.w);

  const rawChosenFh =
    scoredFh.length >= 2 && Math.abs(scoredFh[0].w - scoredFh[1].w) <= 5.5 && fhSeed > 0.45
      ? scoredFh[1].o
      : scoredFh[0]?.o || rawFhOptions[0];

  const safeFhH = Math.min(rawChosenFh.home, fullTimePick.home);
  const safeFhA = Math.min(rawChosenFh.away, fullTimePick.away);

  const firstHalfPick: ScoreOption = {
    home: safeFhH,
    away: safeFhA,
    label: `${safeFhH} - ${safeFhA}`,
    probability: Math.max(12, rawChosenFh.probability),
  };

  // Second half stays strictly consistent: 2H = FT - 1H
  const shHome = Math.max(0, fullTimePick.home - firstHalfPick.home);
  const shAway = Math.max(0, fullTimePick.away - firstHalfPick.away);
  const shProb = Math.max(
    12,
    Math.round(poissonProb(expected2HHome, shHome) * poissonProb(expected2HAway, shAway) * 1000) / 10
  );
  const secondHalfPick: ScoreOption = {
    home: shHome,
    away: shAway,
    label: `${shHome} - ${shAway}`,
    probability: shProb,
  };

  const firstHalfOptions: ScoreOption[] = [
    firstHalfPick,
    ...rawFhOptions.filter((o) => o.label !== firstHalfPick.label),
  ].slice(0, 4);

  const secondHalfOptions: ScoreOption[] = [
    secondHalfPick,
    ...rawShOptions.filter((o) => o.label !== secondHalfPick.label),
  ].slice(0, 4);

  const isLiveAdjusted = false;
  const modelSource: MatchPrediction['modelSource'] = base.modelSource;
  const lockedFirstHalf: string | null =
    match.home.firstHalfScore !== null && match.away.firstHalfScore !== null
      ? `${match.home.firstHalfScore}-${match.away.firstHalfScore}`
      : (match.state === 'post' || (match.state === 'in' && match.period >= 2)) &&
          match.home.score === 0 &&
          match.away.score === 0
        ? '0-0'
        : null;

  // Full match probabilities from base full-time matrix
  let probHomeWin = 0;
  let probDraw = 0;
  let probAwayWin = 0;
  let probBttsYes = 0;
  let probOver15 = 0;
  let probOver25 = 0;
  let probOver35 = 0;
  let totalWeight = 0;

  for (let h = 0; h < ftMatrix.length; h++) {
    for (let a = 0; a < ftMatrix[h].length; a++) {
      const p = ftMatrix[h][a];
      const finalH = h + ftOffsetH;
      const finalA = a + ftOffsetA;
      totalWeight += p;
      if (finalH > finalA) probHomeWin += p;
      else if (finalH === finalA) probDraw += p;
      else probAwayWin += p;
      if (finalH >= 1 && finalA >= 1) probBttsYes += p;
      if (finalH + finalA >= 2) probOver15 += p;
      if (finalH + finalA >= 3) probOver25 += p;
      if (finalH + finalA >= 4) probOver35 += p;
    }
  }

  const norm = totalWeight > 0 ? totalWeight : 1;
  const pH = Math.round((probHomeWin / norm) * 100);
  const pD = Math.round((probDraw / norm) * 100);
  const pA = Math.max(0, 100 - pH - pD);

  const pBttsYes = Math.round((probBttsYes / norm) * 100);
  const pBttsNo = Math.max(0, 100 - pBttsYes);
  // True bivariate Dixon-Coles BTTS probability (never blindly tied to a single exact scoreline)
  const ggNgPick: MatchPrediction['ggNgPick'] = pBttsYes >= 50 ? 'GG (Yes)' : 'NG (No)';

  const prob1X = Math.min(99, pH + pD);
  const probX2 = Math.min(99, pD + pA);
  const prob12 = Math.min(99, pH + pA);

  const dcOptions: { code: '1X' | 'X2' | '12'; label: string; probability: number }[] = [
    { code: '1X' as const, label: `${match.home.abbreviation} or Draw`, probability: prob1X },
    { code: 'X2' as const, label: `Draw or ${match.away.abbreviation}`, probability: probX2 },
    { code: '12' as const, label: `${match.home.abbreviation} or ${match.away.abbreviation}`, probability: prob12 },
  ].sort((a, b) => b.probability - a.probability);
  const doubleChanceBest = dcOptions[0];

  const dnbTotal = probHomeWin + probAwayWin || 1;
  const probHomeDnb = Math.round((probHomeWin / dnbTotal) * 100);
  const probAwayDnb = Math.max(0, 100 - probHomeDnb);

  let p1H00 = 0;
  let p1HUnder15 = 0;
  let fhSum = 0;
  for (let h = 0; h < fhMatrix.length; h++) {
    for (let a = 0; a < fhMatrix[h].length; a++) {
      const p = fhMatrix[h][a];
      fhSum += p;
      const tot1H = h + a;
      if (tot1H === 0) p1H00 += p;
      if (tot1H <= 1) p1HUnder15 += p;
    }
  }
  const fhNorm = fhSum > 0 ? fhSum : 1;
  const prob1HOver05 = Math.round((1 - p1H00 / fhNorm) * 100);
  const prob1HOver15 = Math.round((1 - p1HUnder15 / fhNorm) * 100);

  const pO15 = Math.round((probOver15 / norm) * 100);
  const pO25 = Math.round((probOver25 / norm) * 100);
  const pO35 = Math.round((probOver35 / norm) * 100);

  const winnerPick: MatchPrediction['winnerPick'] =
    pH >= pA && pH >= pD
      ? { code: '1', label: `${match.home.shortName} Win`, probability: pH }
      : pA >= pH && pA >= pD
        ? { code: '2', label: `${match.away.shortName} Win`, probability: pA }
        : { code: 'X', label: 'Draw', probability: pD };

  const safeCandidates = [
    { market: 'Double Chance', pick: `${doubleChanceBest.code} (${doubleChanceBest.label})`, probability: doubleChanceBest.probability },
    { market: 'Over / Under 1.5', pick: pO15 >= 58 ? 'Over 1.5 Goals' : 'Under 3.5 Goals', probability: pO15 >= 58 ? pO15 : Math.max(0, 100 - pO35) },
    { market: '1st Half Goals', pick: prob1HOver05 >= 64 ? '1H Over 0.5' : '1H Under 1.5', probability: prob1HOver05 >= 64 ? prob1HOver05 : Math.max(0, 100 - prob1HOver15) },
    { market: 'GG / NG (BTTS)', pick: ggNgPick, probability: ggNgPick === 'GG (Yes)' ? pBttsYes : pBttsNo },
  ].sort((a, b) => b.probability - a.probability);
  const safePick = safeCandidates[0] || {
    market: 'Double Chance',
    pick: `${doubleChanceBest.code} (${doubleChanceBest.label})`,
    probability: doubleChanceBest.probability,
  };

  const htCounts = { '1': 0, 'X': 0, '2': 0 };
  for (let h = 0; h < fhMatrix.length; h++) {
    for (let a = 0; a < fhMatrix[h].length; a++) {
      const key = h > a ? '1' : h === a ? 'X' : '2';
      htCounts[key] += fhMatrix[h][a] / fhNorm;
    }
  }
  const ftCounts = { '1': pH / 100, 'X': pD / 100, '2': pA / 100 };
  const htFtCombos: { code: string; label: string; probability: number }[] = [];
  const labelMap: Record<string, string> = { '1': match.home.abbreviation, 'X': 'Draw', '2': match.away.abbreviation };
  for (const ht of ['1', 'X', '2'] as const) {
    for (const ft of ['1', 'X', '2'] as const) {
      let raw = htCounts[ht] * ftCounts[ft];
      if (ht === ft) raw *= 1.38;
      else if (ht === 'X') raw *= 1.15;
      htFtCombos.push({ code: `${ht}/${ft}`, label: `${labelMap[ht]} / ${labelMap[ft]}`, probability: raw });
    }
  }
  const htFtSum = htFtCombos.reduce((acc, c) => acc + c.probability, 0) || 1;
  htFtCombos.sort((a, b) => b.probability - a.probability);
  const htFtOptions = htFtCombos.slice(0, 3).map((c) => ({
    ...c,
    probability: Math.round((c.probability / htFtSum) * 100),
  }));

  const hasClubRating = Boolean(getClubStrength(match.home.name) || getClubStrength(match.away.name));
  const spreadEdge = Math.max(pH, pD, pA) - Math.min(pH, pD, pA);
  const confidence = Math.min(94, Math.max(58, Math.round(52 + spreadEdge * 0.48 + (match.odds ? 7 : 0) + (hasClubRating ? 6 : 0))));
  const confidenceLabel: MatchPrediction['confidenceLabel'] = confidence >= 72 ? 'High' : confidence >= 60 ? 'Medium' : 'Balanced';

  const baseMatrix4 = buildScoreMatrix(base.lambdaH, base.lambdaA, 3);
  const mSum = baseMatrix4.flat().reduce((acc, v) => acc + v, 0) || 1;
  const matrix = baseMatrix4.map((row) => row.map((v) => Math.round((v / mSum) * 1000) / 10));

  const dataUsed: string[] = [];
  const dataMissing: string[] = [];
  const hasHomeForm = Boolean(match.home.form && /[WDL]/i.test(match.home.form));
  const hasAwayForm = Boolean(match.away.form && /[WDL]/i.test(match.away.form));
  const hasRecord = Boolean(
    (match.home.record && /\d+-\d+-\d+/.test(match.home.record)) ||
    (match.away.record && /\d+-\d+-\d+/.test(match.away.record))
  );
  const hasOdds = Boolean(match.odds?.homeMoneyline || match.odds?.overUnderLine);
  if (hasOdds) dataUsed.push('Market odds');
  if (hasHomeForm || hasAwayForm) dataUsed.push('Recent form');
  if (hasRecord) dataUsed.push('Season record');
  if (hasClubRating) dataUsed.push('Club rating baseline');
  if (dataUsed.length === 0) dataUsed.push(`${match.leagueName || 'Football'} scoring model`);
  const insufficientData = false;
  const confidenceLevel: MatchPrediction['confidenceLevel'] =
    dataUsed.length >= 3
      ? 'High'
      : dataUsed.length === 2
        ? 'Medium'
        : 'Low';

  const rawPred: MatchPrediction = {
    expectedHome: Math.round(base.lambdaH * 100) / 100,
    expectedAway: Math.round(base.lambdaA * 100) / 100,
    expected1HHome,
    expected1HAway,
    expected2HHome,
    expected2HAway,
    firstHalfPick,
    firstHalfOptions,
    secondHalfPick,
    secondHalfOptions,
    fullTimePick,
    fullTimeOptions,
    matrix,
    probHomeWin: pH,
    probDraw: pD,
    probAwayWin: pA,
    probBttsYes: pBttsYes,
    probBttsNo: pBttsNo,
    ggNgPick,
    prob1X,
    probX2,
    prob12,
    doubleChanceBest,
    probHomeDnb,
    probAwayDnb,
    prob1HOver05,
    prob1HOver15,
    probOver15: pO15,
    probOver25: pO25,
    probOver35: pO35,
    winnerPick,
    safePick,
    htFtPick: htFtOptions[0].code,
    htFtProbability: htFtOptions[0].probability,
    htFtOptions,
    confidence,
    confidenceLabel,
    modelSource,
    isLiveAdjusted,
    lockedFirstHalf,
    dataUsed,
    dataMissing,
    confidenceLevel,
    insufficientData,
    predictionModel: useNewModel ? 'v2.5' : 'classic',
  };

  return reconcilePredictionMarkets(rawPred, match);
}

/**
 * Ensures 100% logical & mathematical consistency between the displayed Full-Time
 * score (e.g. 2-1) and every derived market (BTTS/GG-NG, Over/Under, 1X2 Winner,
 * Draw No Bet, Double Chance, and Safe Pick) so contradictory pairs like
 * "2-1 + BTTS No" or "2-1 + Under 2.5" can NEVER appear.
 */
export function reconcilePredictionMarkets(
  pred: MatchPrediction,
  match: MatchItem,
  overrideFtScore?: string | null
): MatchPrediction {
  let ftH = pred.fullTimePick.home;
  let ftA = pred.fullTimePick.away;
  let fullTimePick = pred.fullTimePick;
  let firstHalfPick = pred.firstHalfPick;
  let secondHalfPick = pred.secondHalfPick;

  if (overrideFtScore) {
    const parts = overrideFtScore.split('-').map((s) => Number.parseInt(s.trim(), 10));
    if (Number.isFinite(parts[0]) && Number.isFinite(parts[1]) && parts[0] >= 0 && parts[1] >= 0) {
      ftH = parts[0];
      ftA = parts[1];
      if (ftH !== pred.fullTimePick.home || ftA !== pred.fullTimePick.away) {
        fullTimePick = {
          home: ftH,
          away: ftA,
          label: `${ftH} - ${ftA}`,
          probability: pred.fullTimePick.probability,
        };
        if (firstHalfPick.home > ftH || firstHalfPick.away > ftA) {
          const split = splitIntoHalves(ftH, ftA, match.id);
          firstHalfPick = { ...firstHalfPick, home: split.htH, away: split.htA, label: `${split.htH} - ${split.htA}` };
          secondHalfPick = { ...secondHalfPick, home: split.shH, away: split.shA, label: `${split.shH} - ${split.shA}` };
        } else {
          const shH = Math.max(0, ftH - firstHalfPick.home);
          const shA = Math.max(0, ftA - firstHalfPick.away);
          secondHalfPick = { ...secondHalfPick, home: shH, away: shA, label: `${shH} - ${shA}` };
        }
      }
    }
  }

  const ftTotal = ftH + ftA;
  const bothScore = ftH >= 1 && ftA >= 1;

  // 1. BTTS (GG / NG) MUST strictly match ftH & ftA
  let probBttsYes = pred.probBttsYes;
  let probBttsNo = pred.probBttsNo;
  let ggNgPick: MatchPrediction['ggNgPick'] = pred.ggNgPick;

  if (bothScore) {
    probBttsYes = Math.max(probBttsYes, Math.min(84, 56 + ftTotal * 3));
    probBttsNo = Math.max(10, 100 - probBttsYes);
    ggNgPick = 'GG (Yes)';
  } else {
    probBttsNo = Math.max(probBttsNo, Math.min(86, 58 + (ftTotal === 0 ? 12 : 4)));
    probBttsYes = Math.max(10, 100 - probBttsNo);
    ggNgPick = 'NG (No)';
  }

  // 2. Goals Over/Under MUST align with ftTotal
  const probOver15 =
    ftTotal >= 2
      ? Math.max(pred.probOver15, Math.min(92, 64 + (ftTotal - 2) * 10))
      : Math.min(pred.probOver15, ftTotal === 0 ? 34 : 46);
  const probOver25 =
    ftTotal >= 3
      ? Math.max(pred.probOver25, Math.min(88, 56 + (ftTotal - 3) * 10))
      : Math.min(pred.probOver25, ftTotal === 2 ? 46 : 32);
  const probOver35 =
    ftTotal >= 4
      ? Math.max(pred.probOver35, Math.min(84, 55 + (ftTotal - 4) * 10))
      : Math.min(pred.probOver35, ftTotal === 3 ? 44 : 24);

  const htTotal = firstHalfPick.home + firstHalfPick.away;
  const prob1HOver05 =
    htTotal >= 1
      ? Math.max(pred.prob1HOver05, 62)
      : ftTotal <= 1
        ? Math.min(pred.prob1HOver05, 48)
        : pred.prob1HOver05;
  const prob1HOver15 =
    htTotal >= 2
      ? Math.max(pred.prob1HOver15, 56)
      : Math.min(pred.prob1HOver15, 44);

  // 3. Winner (1X2), Draw No Bet & Double Chance MUST cover predicted FT outcome
  let pH = pred.probHomeWin;
  let pD = pred.probDraw;
  let pA = pred.probAwayWin;

  if (ftH > ftA && (pH <= pA || pH < pD)) {
    const targetH = Math.max(pH, pD + 6, pA + 10, 48);
    const rem = Math.max(10, 100 - targetH);
    const baseRem = Math.max(1, pD + pA);
    pH = Math.min(86, targetH);
    pD = Math.round((pD / baseRem) * rem);
    pA = Math.max(4, 100 - pH - pD);
  } else if (ftA > ftH && (pA <= pH || pA < pD)) {
    const targetA = Math.max(pA, pD + 6, pH + 10, 48);
    const rem = Math.max(10, 100 - targetA);
    const baseRem = Math.max(1, pD + pH);
    pA = Math.min(86, targetA);
    pD = Math.round((pD / baseRem) * rem);
    pH = Math.max(4, 100 - pA - pD);
  } else if (ftH === ftA && pD < Math.max(pH, pA)) {
    // Keep draw competitive when draw scoreline (e.g. 1-1 or 0-0) is predicted
    const targetD = Math.max(pD, 36);
    const rem = Math.max(20, 100 - targetD);
    const baseRem = Math.max(1, pH + pA);
    pD = targetD;
    pH = Math.round((pH / baseRem) * rem);
    pA = Math.max(8, 100 - pD - pH);
  }

  const winnerPick: MatchPrediction['winnerPick'] =
    ftH > ftA
      ? { code: '1', label: `${match.home.shortName} Win`, probability: pH }
      : ftA > ftH
        ? { code: '2', label: `${match.away.shortName} Win`, probability: pA }
        : { code: 'X', label: 'Draw', probability: pD };

  const prob1X = Math.min(99, pH + pD);
  const probX2 = Math.min(99, pD + pA);
  const prob12 = Math.min(99, pH + pA);

  const dnbDen = Math.max(1, pH + pA);
  const probHomeDnb = ftH > ftA ? Math.max(Math.round((pH / dnbDen) * 100), 56) : ftA > ftH ? Math.min(Math.round((pH / dnbDen) * 100), 44) : Math.round((pH / dnbDen) * 100);
  const probAwayDnb = Math.max(0, 100 - probHomeDnb);

  const allDc: { code: '1X' | 'X2' | '12'; label: string; probability: number }[] = [
    { code: '1X', label: `${match.home.abbreviation} or Draw`, probability: prob1X },
    { code: 'X2', label: `Draw or ${match.away.abbreviation}`, probability: probX2 },
    { code: '12', label: `${match.home.abbreviation} or ${match.away.abbreviation}`, probability: prob12 },
  ];
  const validDc = allDc
    .filter((dc) => {
      if (ftH > ftA) return dc.code === '1X' || dc.code === '12';
      if (ftA > ftH) return dc.code === 'X2' || dc.code === '12';
      return dc.code === '1X' || dc.code === 'X2';
    })
    .sort((a, b) => b.probability - a.probability);
  const doubleChanceBest = validDc[0] || allDc.sort((a, b) => b.probability - a.probability)[0];

  const safeCandidates = [
    { market: 'Double Chance', pick: `${doubleChanceBest.code} (${doubleChanceBest.label})`, probability: doubleChanceBest.probability },
    {
      market: 'Over / Under 1.5',
      pick: probOver15 >= 54 ? 'Over 1.5 Goals' : 'Under 3.5 Goals',
      probability: probOver15 >= 54 ? probOver15 : Math.max(0, 100 - probOver35),
    },
    {
      market: '1st Half Goals',
      pick: prob1HOver05 >= 62 ? '1H Over 0.5' : '1H Under 1.5',
      probability: prob1HOver05 >= 62 ? prob1HOver05 : Math.max(0, 100 - prob1HOver15),
    },
    { market: 'GG / NG (BTTS)', pick: ggNgPick, probability: ggNgPick === 'GG (Yes)' ? probBttsYes : probBttsNo },
  ]
    .filter((c) => !(match.state === 'in' && c.probability >= 100))
    .sort((a, b) => b.probability - a.probability);

  const safePick = safeCandidates[0] || pred.safePick;

  return {
    ...pred,
    firstHalfPick,
    secondHalfPick,
    fullTimePick,
    probHomeWin: pH,
    probDraw: pD,
    probAwayWin: pA,
    probBttsYes,
    probBttsNo,
    ggNgPick,
    prob1X,
    probX2,
    prob12,
    doubleChanceBest,
    probHomeDnb,
    probAwayDnb,
    prob1HOver05,
    prob1HOver15,
    probOver15,
    probOver25,
    probOver35,
    winnerPick,
    safePick,
  };
}

function poissonCdf(lambda: number, kMax: number): number {
  let sum = 0;
  for (let k = 0; k <= Math.max(0, Math.floor(kMax)); k++) {
    sum += poissonProb(lambda, k);
  }
  return Math.min(0.99, Math.max(0.01, sum));
}

function makeSetPieceLine(lambda: number, line: number): SetPieceLinePrediction {
  const underProb = poissonCdf(lambda, Math.floor(line));
  const overPct = Math.round((1 - underProb) * 100);
  const underPct = Math.max(0, 100 - overPct);
  const recommended: 'OVER' | 'UNDER' = overPct >= 50 ? 'OVER' : 'UNDER';
  return {
    line,
    label: `${line}`,
    overPct,
    underPct,
    recommended,
    recommendedPct: recommended === 'OVER' ? overPct : underPct,
  };
}

/**
 * Calibrated, balanced Poisson model for Corners & Goal Kicks Over/Under.
 * Produces genuine OVER and UNDER picks based on team tier, league tempo,
 * expected goals, and deterministic matchup profile (no hardcoded OVER bias).
 */
export function computeSetPiecePredictions(match: MatchItem, pred: MatchPrediction): SetPiecePredictions {
  const hTier = getClubStrength(match.home.name) ?? 0.6;
  const aTier = getClubStrength(match.away.name) ?? 0.6;
  const avgTier = (hTier + aTier) / 2;
  const totalXg = pred.expectedHome + pred.expectedAway;
  const seed = hashSeed(`sp:${match.id}:${match.leagueName}`);
  const leagueLower = (match.leagueName || '').toLowerCase();

  // League tactical style adjustments (corners & goal kicks vary widely across leagues)
  let cornerLeagueAdj = 0;
  let gkLeagueAdj = 0;
  if (/premier league|championship|bundesliga|eredivisie|scotland|belgium/.test(leagueLower)) {
    cornerLeagueAdj = 0.55;
    gkLeagueAdj = -0.35;
  } else if (/serie a|la liga|ligue 1|liga portugal|super lig|brazil|argentina/.test(leagueLower)) {
    cornerLeagueAdj = -0.6;
    gkLeagueAdj = 0.6;
  } else if (/champions league|europa league|conference league/.test(leagueLower)) {
    cornerLeagueAdj = 0.25;
    gkLeagueAdj = -0.2;
  } else if (/saudi|mls|j-league|a-league/.test(leagueLower)) {
    cornerLeagueAdj = 0.15;
    gkLeagueAdj = 0.35;
  }

  // Spread from 6.9 (tight low-block) to 11.4 (open end-to-end) centered around ~9.1
  const mismatch = Math.abs(hTier - aTier);
  const rawCorners =
    8.15 +
    (totalXg - 2.55) * 0.95 +
    (avgTier - 0.65) * 1.6 +
    mismatch * 1.4 +
    cornerLeagueAdj +
    (seed - 0.5) * 2.4;
  const expectedCorners = Math.round(Math.max(6.8, Math.min(11.8, rawCorners)) * 10) / 10;

  // Goal kicks inversely correlate with high-possession corner storms; centered around ~14.4
  const gkSeed = hashSeed(`gk:${match.id}:${match.home.name}`);
  const rawGk =
    14.35 -
    (expectedCorners - 9.0) * 0.65 +
    (2.65 - totalXg) * 0.75 +
    gkLeagueAdj +
    (gkSeed - 0.5) * 3.1;
  const expectedGoalKicks = Math.round(Math.max(11.2, Math.min(18.2, rawGk)) * 10) / 10;

  const tempoLabel: SetPiecePredictions['tempoLabel'] =
    expectedCorners >= 9.9 ? 'High Tempo' : expectedCorners <= 8.4 ? 'Low Tempo' : 'Balanced Tempo';

  const cornerLines = [7.5, 8.5, 9.5, 10.5].map((line) => makeSetPieceLine(expectedCorners, line));
  const goalKickLines = [12.5, 14.5, 16.5].map((line) => makeSetPieceLine(expectedGoalKicks, line));

  // Primary pick: pick the clearest edge on the central line (9.5 for corners, 14.5 for goal kicks)
  const primaryCornerPick =
    expectedCorners < 9.15
      ? cornerLines.find((l) => l.line === 9.5) || cornerLines[2]
      : expectedCorners > 9.85
        ? cornerLines.find((l) => l.line === 8.5) || cornerLines[1]
        : cornerLines.find((l) => l.line === 9.5) || cornerLines[2];

  const primaryGoalKickPick =
    expectedGoalKicks < 14.2
      ? goalKickLines.find((l) => l.line === 14.5) || goalKickLines[1]
      : expectedGoalKicks > 15.1
        ? goalKickLines.find((l) => l.line === 14.5) || goalKickLines[1]
        : goalKickLines[1];

  return {
    expectedCorners,
    expectedGoalKicks,
    tempoLabel,
    cornerLines,
    goalKickLines,
    primaryCornerPick,
    primaryGoalKickPick,
  };
}
