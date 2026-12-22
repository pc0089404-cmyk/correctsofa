import { MatchItem, MatchPrediction, ScoreOption } from '../types';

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

  const avgTier = ((homeTier ?? 0.63) + (awayTier ?? 0.63)) / 2;
  if (!match.odds?.overUnderLine) {
    targetTotal = 2.45 + (avgTier - 0.58) * 1.45;
  }
  targetTotal = Math.max(1.85, Math.min(5.0, targetTotal));

  if (rawHomeML && rawDrawML && rawAwayML) {
    const sum = rawHomeML + rawDrawML + rawAwayML;
    const pHome = rawHomeML / sum;
    const pDraw = rawDrawML / sum;
    const pAway = rawAwayML / sum;

    // Exact expected points share mapped sharply to goal share (so -900 favorites dominate!)
    const hPts = pHome + pDraw * 0.5;
    const aPts = pAway + pDraw * 0.5;
    const expH = Math.pow(Math.max(0.05, hPts), 1.65);
    const expA = Math.pow(Math.max(0.05, aPts), 1.65);
    const homeShare = expH / (expH + expA);

    const lambdaH = Math.max(0.22, Math.min(4.2, targetTotal * homeShare));
    const lambdaA = Math.max(0.18, Math.min(3.8, targetTotal * (1 - homeShare)));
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

  const homeAdv = 0.06;
  const diff = (homePower - awayPower) + homeAdv;
  const totalBase = Math.max(2.05, Math.min(3.85, targetTotal));
  const homeShare = Math.max(0.16, Math.min(0.84, 0.5 + diff * 0.92));

  return {
    lambdaH: Math.max(0.25, Math.min(3.4, totalBase * homeShare)),
    lambdaA: Math.max(0.2, Math.min(3.1, totalBase * (1 - homeShare))),
    modelSource: 'Form & Record Model',
  };
}

function buildScoreMatrix(lambdaH: number, lambdaA: number, maxGoals = 5): number[][] {
  const matrix: number[][] = [];
  for (let h = 0; h <= maxGoals; h++) {
    const row: number[] = [];
    const ph = poissonProb(lambdaH, h);
    for (let a = 0; a <= maxGoals; a++) {
      row.push(ph * poissonProb(lambdaA, a));
    }
    matrix.push(row);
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
  preHeadline?: ScoreOption
): ScoreOption {
  if (!isLive) {
    const edge = lambdaH - lambdaA;
    // Calibrate options with realistic goal-share weighting (prevents naive Poisson 1-0 / 0-0 bias)
    const weighted = fullTimeOptions
      .map((opt) => {
        let w = opt.probability;
        const tot = opt.home + opt.away;
        if (lambdaH + lambdaA >= 2.3 && tot === 0) w *= 0.55;
        if (lambdaH >= 0.9 && lambdaA >= 0.72 && opt.home >= 1 && opt.away >= 1) {
          w *= 1.24; // Both sides carry real xG -> favor BTTS scorelines like 2-1 / 1-1 / 1-2
        }
        if (edge >= 0.4 && opt.home <= opt.away) w *= 0.5;
        if (edge <= -0.4 && opt.away <= opt.home) w *= 0.5;
        return { opt, w };
      })
      .sort((a, b) => b.w - a.w);

    if (weighted.length > 0) return weighted[0].opt;
    const h = Math.min(5, Math.max(0, Math.round(lambdaH)));
    const a = Math.min(5, Math.max(0, Math.round(lambdaA)));
    return fullTimeOptions.find((o) => o.home === h && o.away === a) || fullTimeOptions[0];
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

function parseElapsedMinute(clock: string, statusDetail: string, period: number): number {
  const upper = statusDetail.toUpperCase();
  if (upper.includes('HT') || upper.includes('HALFTIME')) return 45;
  if (upper.includes('FT') || upper.includes('FINAL')) return 90;
  const numMatch = clock.match(/(\d+)/);
  if (numMatch) {
    const val = Number.parseInt(numMatch[1], 10);
    if (Number.isFinite(val)) return Math.min(90, Math.max(0, val));
  }
  return period >= 2 ? 60 : 25;
}

export function computeMatchPrediction(match: MatchItem): MatchPrediction {
  const base = estimateExpectedGoals(match);
  const expected1HHome = Math.round(base.lambdaH * 0.44 * 100) / 100;
  const expected1HAway = Math.round(base.lambdaA * 0.44 * 100) / 100;
  const expected2HHome = Math.round(base.lambdaH * 0.56 * 100) / 100;
  const expected2HAway = Math.round(base.lambdaA * 0.56 * 100) / 100;

  // Pre-match anchor so live HT scores don't wipe out a realistic 2-1 FT prediction
  const preFtMatrix = buildScoreMatrix(base.lambdaH, base.lambdaA, 5);
  const preFtOptions = topScoresFromMatrix(preFtMatrix, 0, 0, 8);
  const preHeadlineFt = pickCoherentFullTime(
    base.lambdaH,
    base.lambdaA,
    preFtOptions,
    false,
    0,
    0,
    base.lambdaH,
    base.lambdaA
  );

  let isLiveAdjusted = false;
  let modelSource: MatchPrediction['modelSource'] = base.modelSource;
  let lockedFirstHalf: string | null = null;
  let lockedHtH: number | null = null;
  let lockedHtA: number | null = null;

  let fhMatrix = buildScoreMatrix(expected1HHome, expected1HAway, 3);
  let shMatrix = buildScoreMatrix(expected2HHome, expected2HAway, 3);
  let ftMatrix = preFtMatrix;

  let ftOffsetH = 0;
  let ftOffsetA = 0;
  let shOffsetH = 0;
  let shOffsetA = 0;
  let liveRemH = base.lambdaH;
  let liveRemA = base.lambdaA;

  if (match.state === 'in') {
    isLiveAdjusted = true;
    modelSource = 'Live In-Play Model';
    const minute = parseElapsedMinute(match.displayClock, match.shortDetail, match.period);
    const isHalftime = match.shortDetail.toUpperCase().includes('HT') || match.statusName.includes('HALFTIME');
    const currentH = match.home.score;
    const currentA = match.away.score;
    ftOffsetH = currentH;
    ftOffsetA = currentA;

    if (isHalftime || minute >= 45 || match.period >= 2) {
      const h1H = match.home.firstHalfScore ?? (isHalftime ? currentH : Math.min(currentH, Math.round(expected1HHome)));
      const h1A = match.away.firstHalfScore ?? (isHalftime ? currentA : Math.min(currentA, Math.round(expected1HAway)));
      lockedHtH = h1H;
      lockedHtA = h1A;
      lockedFirstHalf = `${h1H} - ${h1A}`;

      const remFraction = Math.max(0.1, Math.min(1, (90 - (isHalftime ? 45 : minute)) / 45));
      liveRemH = expected2HHome * remFraction;
      liveRemA = expected2HAway * remFraction;

      shOffsetH = Math.max(0, currentH - h1H);
      shOffsetA = Math.max(0, currentA - h1A);

      shMatrix = buildScoreMatrix(liveRemH, liveRemA, 3);
      ftMatrix = buildScoreMatrix(liveRemH, liveRemA, 4);
      fhMatrix = [[0]];
    } else {
      const rem1H = Math.max(0.1, (45 - minute) / 45);
      const remTotal = Math.max(0.18, (90 - minute) / 90);
      liveRemH = base.lambdaH * remTotal;
      liveRemA = base.lambdaA * remTotal;
      fhMatrix = buildScoreMatrix(expected1HHome * rem1H, expected1HAway * rem1H, 3);
      ftMatrix = buildScoreMatrix(liveRemH, liveRemA, 4);
    }
  } else if (match.state === 'post' && match.home.firstHalfScore !== null && match.away.firstHalfScore !== null) {
    lockedHtH = match.home.firstHalfScore;
    lockedHtA = match.away.firstHalfScore;
    lockedFirstHalf = `${match.home.firstHalfScore} - ${match.away.firstHalfScore}`;
  }

  const rawFullTimeOptions = topScoresFromMatrix(ftMatrix, ftOffsetH, ftOffsetA, 8);
  const fullTimePick = pickCoherentFullTime(
    base.lambdaH,
    base.lambdaA,
    rawFullTimeOptions,
    match.state === 'in',
    ftOffsetH,
    ftOffsetA,
    liveRemH,
    liveRemA,
    preHeadlineFt
  );

  // Put headline coherent FT pick first in options list
  const fullTimeOptions: ScoreOption[] = [
    fullTimePick,
    ...rawFullTimeOptions.filter((o) => o.label !== fullTimePick.label),
  ].slice(0, 6);

  const rawFhOptions = lockedFirstHalf
    ? [
        {
          home: lockedHtH ?? match.home.score,
          away: lockedHtA ?? match.away.score,
          label: lockedFirstHalf,
          probability: 100,
        },
        ...topScoresFromMatrix(buildScoreMatrix(expected1HHome, expected1HAway, 3), 0, 0, 3),
      ]
    : topScoresFromMatrix(
        fhMatrix,
        match.state === 'in' && match.period === 1 ? match.home.score : 0,
        match.state === 'in' && match.period === 1 ? match.away.score : 0,
        4
      );

  const rawShOptions = topScoresFromMatrix(shMatrix, shOffsetH, shOffsetA, 4);

  let firstHalfPick = rawFhOptions[0];
  let secondHalfPick = rawShOptions[0];

  if (match.state === 'in' && lockedHtH !== null && lockedHtA !== null) {
    // Coherent 2nd Half = FT Pick - Locked 1st Half (e.g. 1-0 HT + 1-1 2H = 2-1 FT!)
    const rem2hH = Math.max(shOffsetH, fullTimePick.home - lockedHtH);
    const rem2hA = Math.max(shOffsetA, fullTimePick.away - lockedHtA);
    const shProb = rawShOptions.find((o) => o.home === rem2hH && o.away === rem2hA)?.probability
      ?? Math.max(12, Math.round(poissonProb(liveRemH, Math.max(0, rem2hH - shOffsetH)) * poissonProb(liveRemA, Math.max(0, rem2hA - shOffsetA)) * 1000) / 10);
    secondHalfPick = { home: rem2hH, away: rem2hA, label: `${rem2hH} - ${rem2hA}`, probability: shProb };
  } else if (!lockedFirstHalf) {
    const split = match.state === 'in'
      ? {
          htH: Math.max(match.home.score, Math.min(fullTimePick.home, Math.round(fullTimePick.home * 0.44))),
          htA: Math.max(match.away.score, Math.min(fullTimePick.away, Math.round(fullTimePick.away * 0.44))),
          shH: 0,
          shA: 0,
        }
      : splitIntoHalves(fullTimePick.home, fullTimePick.away, match.id);
    split.shH = Math.max(0, fullTimePick.home - split.htH);
    split.shA = Math.max(0, fullTimePick.away - split.htA);

    const htProb = rawFhOptions.find((o) => o.home === split.htH && o.away === split.htA)?.probability
      ?? Math.max(14.5, Math.round(poissonProb(expected1HHome, split.htH) * poissonProb(expected1HAway, split.htA) * 1000) / 10);
    const shProb = rawShOptions.find((o) => o.home === split.shH && o.away === split.shA)?.probability
      ?? Math.max(14.0, Math.round(poissonProb(expected2HHome, split.shH) * poissonProb(expected2HAway, split.shA) * 1000) / 10);

    firstHalfPick = { home: split.htH, away: split.htA, label: `${split.htH} - ${split.htA}`, probability: htProb };
    secondHalfPick = { home: split.shH, away: split.shA, label: `${split.shH} - ${split.shA}`, probability: shProb };
  }

  const firstHalfOptions: ScoreOption[] = lockedFirstHalf
    ? rawFhOptions
    : [firstHalfPick, ...rawFhOptions.filter((o) => o.label !== firstHalfPick.label)].slice(0, 4);

  const secondHalfOptions: ScoreOption[] = [
    secondHalfPick,
    ...rawShOptions.filter((o) => o.label !== secondHalfPick.label),
  ].slice(0, 4);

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
  // ALWAYS align GG/NG pick with the actual headline FT score (never say FT 1-0 + GG Yes!)
  const ggNgPick: MatchPrediction['ggNgPick'] =
    fullTimePick.home >= 1 && fullTimePick.away >= 1 ? 'GG (Yes)' : 'NG (No)';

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

  // Include ALREADY-SCORED 1H goals when match is live in Period 1!
  const fhLiveOffset =
    match.state === 'in' && match.period === 1 ? match.home.score + match.away.score : 0;
  let p1H00 = 0;
  let p1HUnder15 = 0;
  let fhSum = 0;
  for (let h = 0; h < fhMatrix.length; h++) {
    for (let a = 0; a < fhMatrix[h].length; a++) {
      const p = fhMatrix[h][a];
      fhSum += p;
      const tot1H = h + a + fhLiveOffset;
      if (tot1H === 0) p1H00 += p;
      if (tot1H <= 1) p1HUnder15 += p;
    }
  }
  const fhNorm = fhSum > 0 ? fhSum : 1;
  const prob1HOver05 = lockedFirstHalf
    ? (() => {
        const [lh, la] = lockedFirstHalf.split('-').map((s) => Number.parseInt(s.trim(), 10));
        return lh + la >= 1 ? 100 : 0;
      })()
    : fhLiveOffset >= 1
      ? 100
      : Math.round((1 - p1H00 / fhNorm) * 100);
  const prob1HOver15 = lockedFirstHalf
    ? (() => {
        const [lh, la] = lockedFirstHalf.split('-').map((s) => Number.parseInt(s.trim(), 10));
        return lh + la >= 2 ? 100 : 0;
      })()
    : fhLiveOffset >= 2
      ? 100
      : Math.round((1 - p1HUnder15 / fhNorm) * 100);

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
  ].filter((c) => !(match.state === 'in' && c.probability >= 100))
   .sort((a, b) => b.probability - a.probability);
  const safePick = safeCandidates[0] || {
    market: 'Double Chance',
    pick: `${doubleChanceBest.code} (${doubleChanceBest.label})`,
    probability: doubleChanceBest.probability,
  };

  const htCounts = { '1': 0, 'X': 0, '2': 0 };
  if (lockedFirstHalf) {
    const [lh, la] = lockedFirstHalf.split('-').map((s) => Number.parseInt(s.trim(), 10));
    htCounts[lh > la ? '1' : lh === la ? 'X' : '2'] = 1;
  } else {
    for (let h = 0; h < fhMatrix.length; h++) {
      for (let a = 0; a < fhMatrix[h].length; a++) {
        const key = h > a ? '1' : h === a ? 'X' : '2';
        htCounts[key] += fhMatrix[h][a] / fhNorm;
      }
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

  const spreadEdge = Math.max(pH, pD, pA) - Math.min(pH, pD, pA);
  const confidence = Math.min(91, Math.max(52, Math.round(48 + spreadEdge * 0.42 + (match.odds ? 6 : 0) + (getClubStrength(match.home.name) || getClubStrength(match.away.name) ? 5 : 0))));
  const confidenceLabel: MatchPrediction['confidenceLabel'] = confidence >= 72 ? 'High' : confidence >= 60 ? 'Medium' : 'Balanced';

  const baseMatrix4 = buildScoreMatrix(base.lambdaH, base.lambdaA, 3);
  const mSum = baseMatrix4.flat().reduce((acc, v) => acc + v, 0) || 1;
  const matrix = baseMatrix4.map((row) => row.map((v) => Math.round((v / mSum) * 1000) / 10));

  return {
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
  };
}
