export type MatchState = 'pre' | 'in' | 'post';

export interface TeamInfo {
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
  varActive?: boolean;
  varText?: string;
  scoreCorrected?: boolean;
  scoreCorrectedText?: string;
}

export interface MatchOdds {
  provider: string;
  homeMoneyline: number | null;
  awayMoneyline: number | null;
  drawMoneyline: number | null;
  overUnderLine: number | null;
  overOdds: number | null;
  underOdds: number | null;
  details: string;
}

export interface MatchIncident {
  id: string;
  type: string;
  minute: string;
  teamId: string;
  playerName: string;
  isGoal: boolean;
  isYellowCard: boolean;
  isRedCard: boolean;
  isPenalty: boolean;
  isOwnGoal: boolean;
}

export interface MatchItem {
  id: string;
  date: string;
  name: string;
  shortName: string;
  leagueId: string;
  leagueSlug: string;
  leagueName: string;
  country: string;
  roundName: string;
  state: MatchState;
  statusName: string;
  statusDetail: string;
  shortDetail: string;
  displayClock: string;
  period: number;
  venue: string;
  broadcast: string;
  home: TeamInfo;
  away: TeamInfo;
  odds: MatchOdds | null;
  incidents: MatchIncident[];
}

export interface ScoreOption {
  home: number;
  away: number;
  label: string;
  probability: number;
}

export interface MatchPrediction {
  expectedHome: number;
  expectedAway: number;
  expected1HHome: number;
  expected1HAway: number;
  expected2HHome: number;
  expected2HAway: number;
  firstHalfPick: ScoreOption;
  firstHalfOptions: ScoreOption[];
  secondHalfPick: ScoreOption;
  secondHalfOptions: ScoreOption[];
  fullTimePick: ScoreOption;
  fullTimeOptions: ScoreOption[];
  matrix: number[][];
  probHomeWin: number;
  probDraw: number;
  probAwayWin: number;
  probBttsYes: number;
  probBttsNo: number;
  ggNgPick: 'GG (Yes)' | 'NG (No)';
  prob1X: number;
  probX2: number;
  prob12: number;
  doubleChanceBest: { code: '1X' | 'X2' | '12'; label: string; probability: number };
  probHomeDnb: number;
  probAwayDnb: number;
  prob1HOver05: number;
  prob1HOver15: number;
  probOver15: number;
  probOver25: number;
  probOver35: number;
  winnerPick: { code: '1' | 'X' | '2'; label: string; probability: number };
  safePick: { market: string; pick: string; probability: number };
  htFtPick: string;
  htFtProbability: number;
  htFtOptions: { code: string; label: string; probability: number }[];
  confidence: number;
  confidenceLabel: 'High' | 'Medium' | 'Balanced';
  modelSource: 'Market Odds + Form' | 'Form & Record Model' | 'Live In-Play Model' | 'Live In-Play Feed' | 'Poisson Baseline';
  isLiveAdjusted: boolean;
  lockedFirstHalf: string | null;
  dataUsed?: string[];
  dataMissing?: string[];
  confidenceLevel?: 'High' | 'Medium' | 'Low' | 'Unavailable';
  insufficientData?: boolean;
  predictionModel?: 'classic' | 'v2.5';
}

export interface TeamSearchResult {
  id: string;
  name: string;
  subtitle: string;
  leagueSlug: string;
  logo: string;
}

export interface PlayerSearchResult {
  id: string;
  name: string;
  team: string;
  position: string;
  nationality: string;
  photo: string;
  source?: string;
}

export interface LeagueSearchResult {
  id: string;
  slug: string;
  name: string;
  country: string;
  logo: string;
  source?: string;
}

export interface ProviderStatusItem {
  id: string;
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
  docsBaseUrl: string;
}

export interface ProviderStatusReport {
  fallbackOrder: string[];
  checkedAt: string;
  cache: { dailyEntries: number; playerEntries: number; leagueEntries: number };
  providers: ProviderStatusItem[];
}

export interface WebsiteVote {
  site: string;
  url: string;
  category?: string;
  firstHalfScore: string;
  secondHalfScore: string;
  fullTimeScore: string;
  winnerPick: '1' | 'X' | '2' | '';
  bttsPick: 'GG' | 'NG' | '';
  note: string;
  isWon?: boolean | null;
}

export interface ScoreTallyItem {
  score: string;
  votes: number;
  percent: number;
}

export interface ConsensusPrediction {
  matchId: string;
  homeName: string;
  awayName: string;
  totalSites: number;
  ftConsensus: ScoreTallyItem | null;
  ftBreakdown: ScoreTallyItem[];
  htConsensus: ScoreTallyItem | null;
  shConsensus: ScoreTallyItem | null;
  winnerConsensus: { pick: '1' | 'X' | '2'; label: string; votes: number; total: number } | null;
  bttsConsensus: { pick: 'GG' | 'NG'; votes: number; total: number } | null;
  votes: WebsiteVote[];
  sources: Array<{ title: string; url: string }>;
  googleGrounded?: boolean;
  isFinished?: boolean;
  finalScore?: string | null;
  consensusWon?: boolean | null;
  correctVotesCount?: number;
  updatedAt: string;
  status: 'ok' | 'limited' | 'error';
  message?: string;
}

export interface TeamSchedulePayload {
  team: {
    id: string;
    name: string;
    abbreviation: string;
    leagueName: string;
    leagueSlug: string;
    logo: string;
    color: string;
    record: string;
    standingSummary: string;
    form: string;
  };
  upcoming: MatchItem[];
  recent: MatchItem[];
}

export interface StatPair {
  name: string;
  label: string;
  homeValue: string;
  awayValue: string;
  homeNum: number;
  awayNum: number;
}

export interface LineupPlayer {
  id: string;
  name: string;
  jersey: string;
  position: string;
  starter: boolean;
}

export interface LiveSetPieceTracker {
  available: boolean;
  cornersHome: number;
  cornersAway: number;
  cornersTotal: number;
  goalKicksHome: number | null;
  goalKicksAway: number | null;
  goalKicksTotal: number | null;
  goalKicksSource: 'live_stats' | 'play_by_play' | 'pre_match' | 'unavailable';
}

export interface MatchSummary {
  matchId: string;
  leagueName: string;
  leagueSlug: string;
  homeFormation: string;
  awayFormation: string;
  stats: StatPair[];
  tracker?: LiveSetPieceTracker;
  homeLineup: LineupPlayer[];
  awayLineup: LineupPlayer[];
  incidents: MatchIncident[];
  h2hNotes: string[];
  lastFiveGames?: Record<string, any>[];
  liveScore?: {
    homeScore: number;
    awayScore: number;
    firstHalfHome: number | null;
    firstHalfAway: number | null;
    matchState: MatchState;
    statusName: string;
    statusDetail: string;
    shortDetail: string;
    displayClock: string;
    period: number;
  };
}

export interface StandingRow {
  rank: number;
  teamId: string;
  teamName: string;
  logo: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  note: string;
}

export interface AppUser {
  id: string;
  username: string;
  sportyBetNumber: string;
  email?: string;
  authProvider: 'sportybet' | 'google';
  createdAt: string;
}

export interface SavedSlip {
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

export interface SetPieceLinePrediction {
  line: number;
  label: string;
  overPct: number;
  underPct: number;
  recommended: 'OVER' | 'UNDER';
  recommendedPct: number;
}

export interface SetPiecePredictions {
  expectedCorners: number;
  expectedGoalKicks: number;
  tempoLabel: 'Low Tempo' | 'Balanced Tempo' | 'High Tempo';
  cornerLines: SetPieceLinePrediction[];
  goalKickLines: SetPieceLinePrediction[];
  primaryCornerPick: SetPieceLinePrediction;
  primaryGoalKickPick: SetPieceLinePrediction;
}

export interface FullAiModel {
  id: string;
  name: string;
  provider: string;
  stars: number;
  badge: string;
  specialty: string;
  isAuto?: boolean;
}

export interface FullAiBetPick {
  id: string;
  category: 'Goals' | 'BTTS' | '1st Half' | 'Full-Time' | 'Double Chance' | 'Corners' | 'Goal Kicks';
  market: string;
  pick: string;
  probability: number;
  side?: 'OVER' | 'UNDER' | 'YES' | 'NO' | '1' | 'X' | '2' | '1X' | '12' | 'X2';
  confidence: 'Very High' | 'High' | 'Good' | 'Value';
}

export interface FullAiPlayerProp {
  player: string;
  teamName: string;
  teamSide: 'home' | 'away';
  market: string;
  probability: number;
}

export interface FullAiAnalysisResult {
  matchId: string;
  homeName: string;
  awayName: string;
  modelId: string;
  modelName: string;
  modelStars: number;
  modelFocus?: string;
  summary: string;
  predictedFullTime: string;
  predictedFirstHalf: string;
  expectedCorners: number;
  expectedGoalKicks: number;
  picks: FullAiBetPick[];
  playerProps: FullAiPlayerProp[];
  analyzedAt: string;
  poweredByAi?: boolean;
  googleGrounded?: boolean;
  googleSources?: Array<{ title: string; url: string }>;
  webInsights?: string[];
  injuryNotes?: string[];
  realSquadVerified?: boolean;
  dataUsed?: string[];
  dataMissing?: string[];
  confidenceLevel?: 'High' | 'Medium' | 'Low' | 'Unavailable';
  insufficientData?: boolean;
  predictionModel?: 'classic' | 'v2.5';
}

