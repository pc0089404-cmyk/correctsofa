import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Bookmark,
  Check,
  CheckCircle2,
  AlertCircle,
  Activity,
  TrendingUp,
  ChevronRight,
  ExternalLink,
  Flag,
  Globe,
  Lock,
  MapPin,
  RefreshCw,
  Share2,
  Star,
} from 'lucide-react';
import { AppUser, ConsensusPrediction, MatchItem, MatchPrediction, MatchSummary } from '../types';
import { fetchConsensusWithFallback, fetchMatchSummaryWithFallback } from '../lib/liveFallback';
import { computeSetPiecePredictions } from '../lib/predictions';
import { TeamCrest } from './TeamCrest';
import { MatchPitchTracker } from './MatchPitchTracker';
import { FullAiBrain } from './FullAiBrain';

interface MatchDetailPanelProps {
  match: MatchItem;
  prediction: MatchPrediction;
  user: AppUser | null;
  isFavorite: boolean;
  isSubscribed: boolean;
  onToggleFavorite: () => void;
  onToggleAlert: () => void;
  onSaveSlip: (stakeNote: string) => Promise<void>;
  onOpenAuth: () => void;
  onOpenTeam?: (teamId: string, name: string, logo: string) => void;
  onClose?: () => void;
}

type DetailTab = 'details' | 'predictions' | 'ai' | 'corners' | 'stats' | 'lineups' | 'events';
type PredictSubTab = 'scores' | 'markets' | 'webs' | 'compare';
type VoteSide = '1' | 'X' | '2';

const consensusClientCache = new Map<string, ConsensusPrediction>();

function americanToDecimal(odds: number | null | undefined): string | null {
  if (odds === null || odds === undefined || !Number.isFinite(odds) || odds === 0) return null;
  const dec = odds > 0 ? 1 + odds / 100 : 1 + 100 / Math.abs(odds);
  return dec.toFixed(2);
}

function probToFairDecimal(pct: number): string {
  const p = Math.max(0.05, Math.min(0.95, pct / 100));
  return (1 / p).toFixed(2);
}

function formatTimeOnly(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '--:--';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
  } catch {
    return '--:--';
  }
}

function formatDayLabel(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const today = new Date();
    const sameDay =
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate();
    if (sameDay) return 'Today';
    const tom = new Date(today);
    tom.setDate(today.getDate() + 1);
    if (
      d.getFullYear() === tom.getFullYear() &&
      d.getMonth() === tom.getMonth() &&
      d.getDate() === tom.getDate()
    ) {
      return 'Tomorrow';
    }
    return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function loadUserVote(matchId: string): VoteSide | null {
  try {
    const raw = window.localStorage.getItem(`correctsofa-vote-${matchId}`);
    if (raw === '1' || raw === 'X' || raw === '2') return raw;
    return null;
  } catch {
    return null;
  }
}

function saveUserVote(matchId: string, side: VoteSide) {
  try {
    window.localStorage.setItem(`correctsofa-vote-${matchId}`, side);
  } catch {
    // ignore
  }
}

function FormDots({ form }: { form: string }) {
  if (!form) return null;
  return (
    <div className="flex items-center justify-center gap-1 mt-2" aria-label={`Recent form ${form}`}>
      {form
        .slice(-5)
        .split('')
        .map((ch, idx) => (
          <span
            key={idx}
            className={`w-5 h-5 rounded-[5px] text-[10px] font-extrabold inline-flex items-center justify-center text-white ${
              ch === 'W' ? 'bg-[#12B76A]' : ch === 'D' ? 'bg-[#F79009]' : 'bg-[#F04438]'
            }`}
          >
            {ch}
          </span>
        ))}
    </div>
  );
}

export function MatchDetailPanel({
  match,
  prediction,
  user,
  isFavorite,
  isSubscribed,
  onToggleFavorite,
  onToggleAlert,
  onSaveSlip,
  onOpenAuth,
  onOpenTeam,
  onClose,
}: MatchDetailPanelProps) {
  const consensusCacheKey = `consensus:${match.id}`;

  const [tab, setTab] = useState<DetailTab>(() => (match.state === 'post' ? 'corners' : 'details'));
  const [predTab, setPredTab] = useState<PredictSubTab>('scores');
  const [webFilter, setWebFilter] = useState<string>('all');
  const [summary, setSummary] = useState<MatchSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  const [consensus, setConsensus] = useState<ConsensusPrediction | null>(
    () => consensusClientCache.get(consensusCacheKey) || null
  );
  const [consensusLoading, setConsensusLoading] = useState(false);
  const [consensusError, setConsensusError] = useState('');

  const [userVote, setUserVote] = useState<VoteSide | null>(() => loadUserVote(match.id));
  const [copiedShare, setCopiedShare] = useState(false);
  const [stakeNote, setStakeNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);

  useEffect(() => {
    setSavedOk(false);
    setStakeNote('');
    setUserVote(loadUserVote(match.id));
    setCopiedShare(false);
    setTab(match.state === 'post' ? 'corners' : 'details');

    let cancelled = false;
    const loadSummary = (quiet = false) => {
      if (!quiet) setSummaryLoading(true);
      fetchMatchSummaryWithFallback(match.id)
        .then((data) => {
          if (!cancelled && data) setSummary(data);
        })
        .catch(() => {
          if (!cancelled && !quiet) setSummary(null);
        })
        .finally(() => {
          if (!cancelled && !quiet) setSummaryLoading(false);
        });
    };

    loadSummary(false);

    if (match.state === 'in') {
      const iv = window.setInterval(() => loadSummary(true), 5_000);
      return () => {
        cancelled = true;
        window.clearInterval(iv);
      };
    }

    return () => {
      cancelled = true;
    };
  }, [match.id, match.state]);

  const fetchConsensus = useCallback(
    async (forceRefresh = false) => {
      if (!forceRefresh) {
        const cached = consensusClientCache.get(consensusCacheKey);
        if (cached) {
          setConsensus(cached);
          setConsensusError('');
          return;
        }
      }
      setConsensusLoading(true);
      setConsensusError('');
      try {
        const typed = await fetchConsensusWithFallback(match, 'fixed', forceRefresh);
        consensusClientCache.set(consensusCacheKey, typed);
        setConsensus(typed);
      } catch {
        setConsensusError('Network error while checking prediction engines.');
      } finally {
        setConsensusLoading(false);
      }
    },
    [match, consensusCacheKey]
  );

  useEffect(() => {
    setConsensus(consensusClientCache.get(consensusCacheKey) || null);
    setConsensusError('');
    fetchConsensus(false);
  }, [consensusCacheKey, fetchConsensus]);

  const isLive = match.state === 'in';
  const isPost = match.state === 'post';
  const isHT = isLive && match.shortDetail.toUpperCase().includes('HT');
  const isOverduePre = useMemo(() => {
    if (match.state !== 'pre') return false;
    const ms = new Date(match.date).getTime();
    return Number.isFinite(ms) && Date.now() - ms >= 12 * 60_000;
  }, [match.state, match.date]);
  const displayLeague = summary?.leagueName || match.leagueName;
  const displayIncidents = summary?.incidents?.length ? summary.incidents : match.incidents;

  const hasRealOdds = Boolean(match.odds?.homeMoneyline && match.odds?.awayMoneyline);
  const odd1 = americanToDecimal(match.odds?.homeMoneyline) || probToFairDecimal(prediction.probHomeWin);
  const oddX = americanToDecimal(match.odds?.drawMoneyline) || probToFairDecimal(prediction.probDraw);
  const odd2 = americanToDecimal(match.odds?.awayMoneyline) || probToFairDecimal(prediction.probAwayWin);

  // Honest model win probability (NO fake vote counts!)
  const probStats = useMemo(() => {
    const activePick: VoteSide = userVote || prediction.winnerPick.code;
    return {
      p1: prediction.probHomeWin,
      pX: prediction.probDraw,
      p2: prediction.probAwayWin,
      activePick,
    };
  }, [prediction.probHomeWin, prediction.probDraw, prediction.probAwayWin, prediction.winnerPick.code, userVote]);

  const handleVote = (side: VoteSide) => {
    setUserVote(side);
    saveUserVote(match.id, side);
  };

  const handleShare = async () => {
    const scoreText = consensus?.ftConsensus?.score || `${prediction.fullTimePick.home}-${prediction.fullTimePick.away}`;
    const text = `${match.home.shortName} vs ${match.away.shortName} — CorrectSofa pick: FT ${scoreText} (1H ${prediction.firstHalfPick.home}-${prediction.firstHalfPick.away} / 2H ${prediction.secondHalfPick.home}-${prediction.secondHalfPick.away})`;
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(text);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleSave = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setSaving(true);
    try {
      await onSaveSlip(stakeNote.trim());
      setSavedOk(true);
      setStakeNote('');
    } finally {
      setSaving(false);
    }
  };

  const headlineFtScore =
    consensus?.ftConsensus?.score || `${prediction.fullTimePick.home}-${prediction.fullTimePick.away}`;
  const headlineHtScore =
    consensus?.htConsensus?.score || `${prediction.firstHalfPick.home}-${prediction.firstHalfPick.away}`;
  const headlineShScore =
    consensus?.shConsensus?.score || `${prediction.secondHalfPick.home}-${prediction.secondHalfPick.away}`;

  const renderSetPieceTracker = () => {
    const tracker = summary?.tracker;
    const cornersHome = tracker?.cornersHome ?? 0;
    const cornersAway = tracker?.cornersAway ?? 0;
    const cornersTotal = tracker?.cornersTotal ?? cornersHome + cornersAway;
    const cSum = cornersHome + cornersAway || 1;
    const cornersHomePct = Math.round((cornersHome / cSum) * 100);

    const gkAvailable =
      tracker &&
      tracker.goalKicksHome !== null &&
      tracker.goalKicksAway !== null &&
      tracker.goalKicksTotal !== null;
    const gkHome = gkAvailable ? tracker!.goalKicksHome! : 0;
    const gkAway = gkAvailable ? tracker!.goalKicksAway! : 0;
    const gkTotal = gkAvailable ? tracker!.goalKicksTotal! : 0;
    const gkSum = gkHome + gkAway || 1;
    const gkHomePct = Math.round((gkHome / gkSum) * 100);

    // Calibrated balanced Poisson model producing genuine OVER & UNDER picks
    const sp = computeSetPiecePredictions(match, prediction);

    return (
      <div className="rounded-3xl bg-[#15171A] border border-white/[0.07] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#32D583]/15 flex items-center justify-center text-[#32D583] shrink-0">
              <Flag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15.5px] font-bold text-white leading-tight truncate">
                Corners &amp; Goal Kicks Hub
              </h3>
              <p className="text-[11.5px] text-[#8E94A0] truncate">
                {isLive
                  ? `Live counts & balanced Over/Under · ${sp.tempoLabel}`
                  : isPost
                    ? `Final totals: ${cornersTotal} Corners · ${gkTotal} Goal Kicks`
                    : `${sp.tempoLabel} · Balanced Over / Under predictions`}
              </p>
            </div>
          </div>
          {isLive && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F04438]/15 border border-[#F04438]/30 text-[11px] font-extrabold text-[#F97066] shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[#F04438] animate-pulse" />
              LIVE
            </span>
          )}
        </div>

        {summaryLoading && !tracker ? (
          <div className="grid grid-cols-2 gap-3 animate-pulse">
            <div className="h-24 rounded-2xl bg-white/[0.05]" />
            <div className="h-24 rounded-2xl bg-white/[0.05]" />
          </div>
        ) : (
          <div className="space-y-4">
            {/* Corner Kicks Live Count & Balanced Over/Under */}
            <div className="rounded-2xl bg-[#0B0C0E] border border-white/[0.07] p-4 space-y-3">
              <div className="flex items-center justify-between text-[12px] font-semibold text-[#8E94A0]">
                <span className="truncate max-w-[32%]">{match.home.shortName}</span>
                <span className="text-white font-bold uppercase tracking-wider text-[11px]">Corner Kicks</span>
                <span className="truncate max-w-[32%] text-right">{match.away.shortName}</span>
              </div>
              <div className="grid grid-cols-3 items-center text-center font-mono-num">
                <div className="text-[22px] font-extrabold text-[#8DA2FF]">{cornersHome}</div>
                <div className="flex flex-col items-center">
                  <span className="px-3 py-1 rounded-full bg-white/[0.07] text-[13px] font-extrabold text-white">
                    Total {cornersTotal}
                  </span>
                </div>
                <div className="text-[22px] font-extrabold text-[#32D583]">{cornersAway}</div>
              </div>
              <div className="flex h-2 gap-1 rounded-full overflow-hidden">
                <div className="bg-white/[0.08] flex-1 flex justify-end overflow-hidden rounded-l-full">
                  <div className="bg-[#758EFF] h-full rounded-l-full" style={{ width: `${cornersHome + cornersAway === 0 ? 50 : cornersHomePct}%` }} />
                </div>
                <div className="bg-white/[0.08] flex-1 flex justify-start overflow-hidden rounded-r-full">
                  <div className="bg-[#32D583] h-full rounded-r-full" style={{ width: `${cornersHome + cornersAway === 0 ? 50 : 100 - cornersHomePct}%` }} />
                </div>
              </div>

              <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-[#32D583]" />
                    Corners Over / Under Model
                  </span>
                  <span className="text-[11px] text-[#8E94A0] font-mono-num">
                    Exp: {sp.expectedCorners}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center font-mono-num text-[11.5px]">
                  {sp.cornerLines.map((line) => {
                    const isOver = line.recommended === 'OVER';
                    const isPrimary = line.line === sp.primaryCornerPick.line;
                    const grade = isPost
                      ? (isOver ? cornersTotal > line.line : cornersTotal < line.line)
                        ? 'WIN'
                        : 'LOSE'
                      : null;
                    return (
                      <div
                        key={`ck-${line.label}`}
                        className={`rounded-xl p-2.5 border ${
                          grade === 'WIN'
                            ? 'bg-emerald-50 dark:bg-[#32D583]/15 border-emerald-400 dark:border-[#32D583]/50 text-slate-900 dark:text-white'
                            : grade === 'LOSE'
                              ? 'bg-red-50 dark:bg-[#F04438]/12 border-red-300 dark:border-[#F04438]/40 text-slate-900 dark:text-white'
                              : isPrimary
                                ? isOver
                                  ? 'bg-[#32D583]/12 border-[#32D583]/40 text-slate-900 dark:text-white'
                                  : 'bg-[#5C7CFA]/15 border-[#758EFF]/45 text-slate-900 dark:text-white'
                                : 'bg-blue-50/50 dark:bg-[#15171A] border-blue-100 dark:border-white/[0.06] text-slate-700 dark:text-[#C4CBD6]'
                        }`}
                      >
                        <div className="text-[10.5px] font-bold text-slate-900 dark:text-white">
                          {isOver ? `Over ${line.label}` : `Under ${line.label}`}
                        </div>
                        <div className={`text-[15px] font-extrabold mt-0.5 ${isOver ? 'text-emerald-600 dark:text-[#32D583]' : 'text-blue-600 dark:text-[#9FB2FF]'}`}>
                          {line.recommendedPct}%
                        </div>
                        {grade ? (
                          <div className={`mt-1 inline-block px-2 py-0.5 rounded text-[10px] font-extrabold ${
                            grade === 'WIN'
                              ? 'bg-emerald-500 text-white dark:bg-[#32D583] dark:text-[#052E16]'
                              : 'bg-red-500 text-white dark:bg-[#F04438]'
                          }`}>
                            {grade}
                          </div>
                        ) : (
                          <div className="text-[9.5px] text-slate-500 dark:text-[#8E94A0] mt-1 font-sans">
                            O {line.overPct}% · U {line.underPct}%
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Goal Kicks Live Count & Balanced Over/Under */}
            <div className="rounded-2xl bg-[#0B0C0E] border border-white/[0.07] p-4 space-y-3">
              <div className="flex items-center justify-between text-[12px] font-semibold text-[#8E94A0]">
                <span className="truncate max-w-[32%]">{match.home.shortName}</span>
                <span className="text-white font-bold uppercase tracking-wider text-[11px]">Goal Kicks</span>
                <span className="truncate max-w-[32%] text-right">{match.away.shortName}</span>
              </div>
              {gkAvailable ? (
                <>
                  <div className="grid grid-cols-3 items-center text-center font-mono-num">
                    <div className="text-[22px] font-extrabold text-[#8DA2FF]">{gkHome}</div>
                    <div className="flex flex-col items-center">
                      <span className="px-3 py-1 rounded-full bg-white/[0.07] text-[13px] font-extrabold text-white">
                        Total {gkTotal}
                      </span>
                    </div>
                    <div className="text-[22px] font-extrabold text-[#32D583]">{gkAway}</div>
                  </div>
                  <div className="flex h-2 gap-1 rounded-full overflow-hidden">
                    <div className="bg-white/[0.08] flex-1 flex justify-end overflow-hidden rounded-l-full">
                      <div className="bg-[#758EFF] h-full rounded-l-full" style={{ width: `${gkHome + gkAway === 0 ? 50 : gkHomePct}%` }} />
                    </div>
                    <div className="bg-white/[0.08] flex-1 flex justify-start overflow-hidden rounded-r-full">
                      <div className="bg-[#32D583] h-full rounded-r-full" style={{ width: `${gkHome + gkAway === 0 ? 50 : 100 - gkHomePct}%` }} />
                    </div>
                  </div>
                </>
              ) : (
                <div className="py-2 text-center text-[12px] text-[#8E94A0]">
                  {match.state === 'pre'
                    ? 'Goal kick tracking begins at kickoff.'
                    : 'Goal kick live feed updating from stadium.'}
                </div>
              )}

              <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-[#8DA2FF]" />
                    Goal Kicks Over / Under Model
                  </span>
                  <span className="text-[11px] text-[#8E94A0] font-mono-num">
                    Exp: {sp.expectedGoalKicks}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center font-mono-num text-[11.5px]">
                  {sp.goalKickLines.map((line) => {
                    const isOver = line.recommended === 'OVER';
                    const isPrimary = line.line === sp.primaryGoalKickPick.line;
                    const grade = isPost && gkAvailable
                      ? (isOver ? gkTotal > line.line : gkTotal < line.line)
                        ? 'WIN'
                        : 'LOSE'
                      : null;
                    return (
                      <div
                        key={`gk-${line.label}`}
                        className={`rounded-xl p-2.5 border ${
                          grade === 'WIN'
                            ? 'bg-emerald-50 dark:bg-[#32D583]/15 border-emerald-400 dark:border-[#32D583]/50 text-slate-900 dark:text-white'
                            : grade === 'LOSE'
                              ? 'bg-red-50 dark:bg-[#F04438]/12 border-red-300 dark:border-[#F04438]/40 text-slate-900 dark:text-white'
                              : isPrimary
                                ? isOver
                                  ? 'bg-[#32D583]/12 border-[#32D583]/40 text-slate-900 dark:text-white'
                                  : 'bg-[#5C7CFA]/15 border-[#758EFF]/45 text-slate-900 dark:text-white'
                                : 'bg-blue-50/50 dark:bg-[#15171A] border-blue-100 dark:border-white/[0.06] text-slate-700 dark:text-[#C4CBD6]'
                        }`}
                      >
                        <div className="text-[10.5px] font-bold text-slate-900 dark:text-white">
                          {isOver ? `Over ${line.label}` : `Under ${line.label}`}
                        </div>
                        <div className={`text-[15px] font-extrabold mt-0.5 ${isOver ? 'text-emerald-600 dark:text-[#32D583]' : 'text-blue-600 dark:text-[#9FB2FF]'}`}>
                          {line.recommendedPct}%
                        </div>
                        {grade ? (
                          <div className={`mt-1 inline-block px-2 py-0.5 rounded text-[10px] font-extrabold ${
                            grade === 'WIN'
                              ? 'bg-emerald-500 text-white dark:bg-[#32D583] dark:text-[#052E16]'
                              : 'bg-red-500 text-white dark:bg-[#F04438]'
                          }`}>
                            {grade}
                          </div>
                        ) : (
                          <div className="text-[9.5px] text-slate-500 dark:text-[#8E94A0] mt-1 font-sans">
                            O {line.overPct}% · U {line.underPct}%
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderPredictionsStack = () => {
    const totalSitesCount = consensus?.totalSites || consensus?.votes?.length || 36;
    const filteredVotes = (consensus?.votes || []).filter(
      (v) => webFilter === 'all' || v.category === webFilter
    );

    const parts = headlineFtScore.split('-').map((s) => Number.parseInt(s.trim(), 10));
    const ftH = Number.isFinite(parts[0]) ? parts[0] : prediction.fullTimePick.home;
    const ftA = Number.isFinite(parts[1]) ? parts[1] : prediction.fullTimePick.away;
    const consistentGgNg = prediction.ggNgPick;
    const hAbbr = match.home.abbreviation.replace(/\s+/g, '').slice(0, 4);
    const aAbbr = match.away.abbreviation.replace(/\s+/g, '').slice(0, 4);

    // When a match has ended, close all match predictions and leave ONLY Corners & Goal Kicks open
    if (isPost) {
      return (
        <div className="rounded-3xl bg-[#15171A] border border-white/[0.08] p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-white/[0.06] border border-white/[0.1] mx-auto flex items-center justify-center text-[#8E94A0]">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-[17px] font-display font-bold text-white">
              Match Predictions Closed
            </h3>
            <p className="text-[13px] text-[#8E94A0] max-w-sm mx-auto leading-relaxed">
              This match has finished ({match.home.score} - {match.away.score}). Match score &amp; market predictions are closed — Corners &amp; Goal Kicks remain open.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTab('corners')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#32D583]/15 border border-[#32D583]/40 text-[#32D583] text-[13.5px] font-bold hover:bg-[#32D583]/25 transition-colors cursor-pointer"
          >
            <Flag className="w-4 h-4" />
            <span>View Corners &amp; Goal Kicks</span>
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-3.5">

        {/* Live In-Play Status Banner */}
        {isLive && (
          <div className="rounded-3xl p-4 sm:p-5 bg-[#15171A] border border-white/[0.09] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[#F04438]/15 flex items-center justify-center text-[#F04438] shrink-0">
                <Activity className="w-5 h-5 animate-pulse" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-extrabold text-[#F04438] uppercase tracking-wider flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#F04438] animate-ping" />
                    Live Match In-Play
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/[0.08] text-[#C4CBD6] font-mono-num font-bold">
                    Current {match.home.score} - {match.away.score}
                  </span>
                </div>
                <p className="text-[13.5px] text-[#C4CBD6] font-semibold mt-0.5 truncate">
                  Locked Consensus Prediction: <span className="font-mono-num font-bold text-white">{headlineFtScore}</span>
                  <span className="text-[#8E94A0] font-normal ml-2">
                    ({headlineFtScore === `${match.home.score}-${match.away.score}` ? '🎯 On target!' : 'Prediction remains fixed'})
                  </span>
                </p>
              </div>
            </div>
          </div>
        )}
        {/* Compact Sub-Tabs for Correct Score so there is NO long scrolling! */}
        <div className="bg-[#15171A] border border-white/[0.07] rounded-2xl p-1 grid grid-cols-4 gap-1">
          {([
            { id: 'scores', label: 'Scores' },
            { id: 'markets', label: 'Markets' },
            { id: 'webs', label: `${totalSitesCount} Webs` },
            { id: 'compare', label: 'Compare' },
          ] as const).map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setPredTab(st.id)}
              className={`min-h-[40px] px-2 rounded-xl text-[12.5px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                predTab === st.id
                  ? 'bg-[#5C7CFA] text-white'
                  : 'text-[#8E94A0] hover:text-white hover:bg-white/[0.04]'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        {/* SUB-TAB 1: SCORES (1H / 2H / FT + Breakdown + Top Matrix) */}
        {predTab === 'scores' && (
          <div className="space-y-3.5">
            <div className="rounded-3xl bg-[#15171A] border border-white/[0.07] p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[#5C7CFA]/20 flex items-center justify-center text-[#8DA2FF] shrink-0">
                    <Globe className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[15px] font-bold text-white leading-tight truncate">
                      {totalSitesCount}-Web Consensus
                    </div>
                    <div className="text-[12px] text-[#8E94A0] truncate mt-0.5">
                      {consensus?.message || 'Google web consensus & live market odds'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => fetchConsensus(true)}
                  disabled={consensusLoading}
                  className="h-9 px-3 rounded-full bg-[#1F232A] hover:bg-[#2A2F38] text-[12px] font-bold text-[#8DA2FF] inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${consensusLoading ? 'animate-spin' : ''}`} />
                  <span>{consensus ? 'Sync' : 'Run'}</span>
                </button>
              </div>

              {consensusLoading ? (
                <div className="space-y-3 py-2 animate-pulse">
                  <div className="h-20 bg-white/[0.06] rounded-2xl" />
                  <div className="h-5 bg-white/[0.06] rounded w-3/4" />
                </div>
              ) : consensusError ? (
                <div className="text-[13px] text-[#F97066] bg-[#F04438]/12 border border-[#F04438]/30 rounded-2xl px-4 py-3">
                  {consensusError}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2.5 text-center font-mono-num">
                    <div className="rounded-2xl bg-[#0B0C0E] border border-white/[0.07] py-3 px-2">
                      <div className="text-[12px] font-sans font-bold text-[#8DA2FF]">1st Half</div>
                      <div className="text-[24px] font-extrabold text-white mt-1">{headlineHtScore}</div>
                      <div className="text-[11px] text-[#8E94A0] mt-0.5">
                        {consensus?.htConsensus ? `${consensus.htConsensus.votes}/${consensus.totalSites} votes` : `${prediction.firstHalfPick.probability}%`}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#0B0C0E] border border-white/[0.07] py-3 px-2">
                      <div className="text-[12px] font-sans font-bold text-[#32D583]">2nd Half</div>
                      <div className="text-[24px] font-extrabold text-white mt-1">{headlineShScore}</div>
                      <div className="text-[11px] text-[#8E94A0] mt-0.5">
                        {consensus?.shConsensus ? `${consensus.shConsensus.votes}/${consensus.totalSites} votes` : `${prediction.secondHalfPick.probability}%`}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#5C7CFA] py-3 px-2 shadow-[0_8px_22px_rgba(92,124,250,0.38)]">
                      <div className="text-[12px] font-sans font-bold text-white">Full-Time</div>
                      <div className="text-[24px] font-extrabold text-white mt-1">{headlineFtScore}</div>
                      <div className="text-[11px] text-white/90 font-semibold mt-0.5">
                        {consensus?.ftConsensus ? `${consensus.ftConsensus.votes}/${consensus.totalSites} agree` : `${prediction.fullTimePick.probability}%`}
                      </div>
                    </div>
                  </div>

                  {consensus && consensus.ftBreakdown.length > 0 && (
                    <div className="space-y-2 pt-1">
                      {consensus.ftBreakdown.slice(0, 3).map((b) => (
                        <div key={b.score} className="flex items-center gap-3 text-[13px] font-mono-num">
                          <span className="w-10 font-bold text-white">{b.score}</span>
                          <div className="flex-1 h-2.5 rounded-full bg-white/[0.08] overflow-hidden">
                            <div className="h-full bg-[#32D583] rounded-full" style={{ width: `${Math.min(100, b.percent)}%` }} />
                          </div>
                          <span className="w-24 text-right text-[#C4CBD6]">
                            {b.votes}/{consensus.totalSites} ({b.percent}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Most Likely Exact Scores Matrix */}
            <div className="rounded-3xl bg-[#15171A] border border-white/[0.07] p-4 sm:p-5 space-y-4">
              <div>
                <div className="text-[14.5px] font-bold text-white mb-2.5">Top 6 Full-Time Scores</div>
                <div className="grid grid-cols-3 gap-2 text-center text-[13.5px] font-mono-num">
                  {prediction.fullTimeOptions.slice(0, 6).map((opt, idx) => (
                    <div
                      key={`ft-${opt.label}-${idx}`}
                      className={`rounded-2xl py-2.5 px-2 border ${
                        idx === 0
                          ? 'bg-[#5C7CFA] border-[#8DA2FF] text-white'
                          : 'bg-[#0B0C0E] border-white/[0.07] text-white'
                      }`}
                    >
                      <div className="font-extrabold text-[15px]">{opt.label}</div>
                      <div className={`text-[11px] mt-0.5 ${idx === 0 ? 'text-white/90' : 'text-[#8E94A0]'}`}>
                        {opt.probability}%
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-3.5 border-t border-white/[0.07] grid grid-cols-2 gap-4">
                <div>
                  <div className="text-[13px] font-bold text-white mb-2">1st Half Top 4</div>
                  <div className="space-y-1.5">
                    {prediction.firstHalfOptions.slice(0, 4).map((opt, idx) => (
                      <div key={`1h-${opt.label}-${idx}`} className="flex items-center gap-2 text-[12px] font-mono-num">
                        <span className="w-8 font-bold text-white">{opt.label}</span>
                        <div className="flex-1 h-2 rounded-full bg-white/[0.08] overflow-hidden">
                          <div className="h-full bg-[#758EFF] rounded-full" style={{ width: `${Math.min(100, opt.probability * 2.1)}%` }} />
                        </div>
                        <span className="w-8 text-right text-[#B8BDC7]">{Math.round(opt.probability)}%</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[13px] font-bold text-white mb-2">2nd Half Top 4</div>
                  <div className="space-y-1.5">
                    {prediction.secondHalfOptions.slice(0, 4).map((opt, idx) => (
                      <div key={`2h-${opt.label}-${idx}`} className="flex items-center gap-2 text-[12px] font-mono-num">
                        <span className="w-8 font-bold text-white">{opt.label}</span>
                        <div className="flex-1 h-2 rounded-full bg-white/[0.08] overflow-hidden">
                          <div className="h-full bg-[#32D583] rounded-full" style={{ width: `${Math.min(100, opt.probability * 2.1)}%` }} />
                        </div>
                        <span className="w-8 text-right text-[#B8BDC7]">{Math.round(opt.probability)}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 2: MARKETS (Safe Pick, GG/NG, Double Chance, Draw No Bet, O/U Goals) */}
        {predTab === 'markets' && (
          <div className="space-y-3.5">
            <div className="rounded-3xl bg-[#15171A] border border-white/[0.07] px-5 py-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#8E94A0]">
                  Best Safe Pick · {prediction.safePick.market}
                </div>
                <div className="text-[16px] font-bold text-white truncate mt-0.5">
                  {prediction.safePick.pick}
                </div>
              </div>
              <span className="font-mono-num text-[15px] font-extrabold text-[#32D583] shrink-0">
                {prediction.safePick.probability}%
              </span>
            </div>

            <div className="rounded-3xl bg-[#15171A] border border-white/[0.07] p-5 space-y-4">
              <div>
                <div className="flex items-center justify-between text-[14px] mb-1.5">
                  <span className="font-bold text-white">GG / NG (Both Teams Score)</span>
                  <span className={`font-bold ${consistentGgNg.startsWith('GG') ? 'text-[#32D583]' : 'text-[#8DA2FF]'}`}>
                    {consistentGgNg}
                  </span>
                </div>
                <div className="text-[12px] text-[#8E94A0] mb-2">
                  Bivariate Poisson probability
                </div>
                <div className="flex h-2.5 rounded-full overflow-hidden gap-1">
                  <div className="bg-[#12B76A] rounded-l-full" style={{ width: `${prediction.probBttsYes}%` }} />
                  <div className="bg-[#2C2F36] rounded-r-full" style={{ width: `${prediction.probBttsNo}%` }} />
                </div>
                <div className="flex justify-between text-[13px] font-mono-num text-[#B8BDC7] mt-1.5">
                  <span>GG (Yes): <strong className="text-white">{prediction.probBttsYes}%</strong></span>
                  <span>NG (No): <strong className="text-white">{prediction.probBttsNo}%</strong></span>
                </div>
              </div>

              <div className="pt-4 border-t border-white/[0.07]">
                <div className="flex items-center justify-between text-[14px] mb-3">
                  <span className="font-bold text-white">Double Chance</span>
                  <span className="text-[#32D583] font-bold text-[13px]">
                    Best: {prediction.doubleChanceBest.code} ({prediction.doubleChanceBest.probability}%)
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2.5 text-center text-[13px] font-mono-num">
                  {[
                    { code: '1X', sub: `${hAbbr}/D`, prob: prediction.prob1X },
                    { code: '12', sub: 'Any Win', prob: prediction.prob12 },
                    { code: 'X2', sub: `D/${aAbbr}`, prob: prediction.probX2 },
                  ].map((dc) => {
                    const best = dc.code === prediction.doubleChanceBest.code;
                    return (
                      <div
                        key={dc.code}
                        className={`rounded-2xl py-3 px-2 border ${
                          best
                            ? 'bg-[#5C7CFA]/20 border-[#8DA2FF] text-white'
                            : 'bg-[#0B0C0E] border-white/[0.07] text-[#B8BDC7]'
                        }`}
                      >
                        <div className="font-extrabold text-[15px] leading-none">{dc.code}</div>
                        <div className="text-[11px] text-[#8E94A0] truncate mt-1">{dc.sub}</div>
                        <div className={`font-extrabold text-[15px] mt-1 ${best ? 'text-[#8DA2FF]' : 'text-white'}`}>
                          {dc.prob}%
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 border-t border-white/[0.07] flex items-center justify-between text-[13.5px]">
                <span className="font-bold text-white">Draw No Bet</span>
                <span className="font-mono-num text-[#C4CBD6]">
                  {hAbbr} <strong className="text-white">{prediction.probHomeDnb}%</strong> · {aAbbr} <strong className="text-white">{prediction.probAwayDnb}%</strong>
                </span>
              </div>
            </div>

            <div className="rounded-3xl bg-[#15171A] border border-white/[0.07] p-5">
              <div className="text-[14.5px] font-bold text-white mb-3">Goals Over / Under</div>
              <div className="grid grid-cols-3 gap-2.5 text-center text-[13px] font-mono-num">
                {[
                  { label: '1H O0.5', val: prediction.prob1HOver05 },
                  { label: '1H O1.5', val: prediction.prob1HOver15 },
                  { label: 'FT O1.5', val: prediction.probOver15 },
                  { label: 'FT O2.5', val: prediction.probOver25 },
                  { label: 'FT U2.5', val: Math.max(0, 100 - prediction.probOver25) },
                  { label: 'FT O3.5', val: prediction.probOver35 },
                ].map((g) => (
                  <div key={g.label} className="rounded-2xl bg-[#0B0C0E] border border-white/[0.07] py-3">
                    <div className="text-[11px] text-[#8E94A0]">{g.label}</div>
                    <div className="font-extrabold text-[15px] text-white mt-0.5">{g.val}%</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 3: 36+ WEB SOURCES */}
        {predTab === 'webs' && (
          <div className="rounded-3xl bg-[#15171A] border border-white/[0.07] p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[15px] font-bold text-white truncate">
                  {totalSitesCount} Prediction Sites & Models
                </div>
                <div className="text-[12px] text-[#8E94A0] truncate">
                  {consensus?.googleGrounded ? 'Google Search grounded' : 'Multi-portal statistical ensemble'} · Top FT {headlineFtScore}
                </div>
              </div>
              <button
                type="button"
                onClick={() => fetchConsensus(true)}
                disabled={consensusLoading}
                className="h-9 px-3 rounded-full bg-[#1F232A] hover:bg-[#2A2F38] text-[12px] font-bold text-[#8DA2FF] inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${consensusLoading ? 'animate-spin' : ''}`} />
                <span>Sync</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {['all', 'Web Consensus', 'Market Odds', 'xG & Poisson', 'Form & Live'].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setWebFilter(cat)}
                  className={`px-3 py-1.5 rounded-xl text-[11.5px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    webFilter === cat
                      ? 'bg-white text-black'
                      : 'bg-[#0B0C0E] text-[#98A0AD] hover:text-white border border-white/[0.07]'
                  }`}
                >
                  {cat === 'all' ? `All (${consensus?.votes?.length || 36})` : cat}
                </button>
              ))}
            </div>

            {consensusLoading ? (
              <div className="space-y-2 animate-pulse">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-10 bg-white/[0.05] rounded-xl" />
                ))}
              </div>
            ) : (
              <div className="rounded-2xl bg-[#0B0C0E] border border-white/[0.06] divide-y divide-white/[0.06] text-[12.5px] max-h-[380px] overflow-y-auto">
                {filteredVotes.map((v, idx) => (
                  <a
                    key={`${v.site}-${idx}`}
                    href={v.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-white/[0.03] transition-colors"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="text-[#8DA2FF] font-mono-num font-bold w-6 shrink-0">{idx + 1}.</span>
                      <div className="min-w-0">
                        <div className="font-semibold text-[#F1F3F5] truncate">{v.site}</div>
                        <div className="text-[11px] text-[#8E94A0] truncate">{v.note}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 font-mono-num shrink-0">
                      <span className="text-[#8E94A0] text-[11px] hidden sm:inline">
                        1H {v.firstHalfScore} · 2H {v.secondHalfScore}
                      </span>
                      <span className={`font-extrabold ${v.fullTimeScore === headlineFtScore ? 'text-[#32D583]' : 'text-white'}`}>
                        FT {v.fullTimeScore}
                      </span>
                      <span className="text-[11px] text-[#8E94A0]">{v.bttsPick}</span>
                    </div>
                  </a>
                ))}
              </div>
            )}

            {consensus?.sources && consensus.sources.length > 0 && (
              <div className="pt-2 border-t border-white/[0.07] space-y-1.5">
                <div className="text-[12px] font-bold text-[#8E94A0]">Google Live Web Citations</div>
                <div className="space-y-1">
                  {consensus.sources.slice(0, 4).map((src, i) => (
                    <a
                      key={`${src.url}-${i}`}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 text-[12px] text-[#8DA2FF] hover:underline py-1"
                    >
                      <span className="truncate">{src.title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 4: COMPARE LINKS & SAVE SLIP */}
        {predTab === 'compare' && (
          <div className="space-y-3.5">
            <div className="rounded-3xl bg-[#15171A] border border-white/[0.07] p-5">
              <div className="text-[14.5px] font-bold text-white mb-3">Compare on Top Tip Sites</div>
              <div className="grid grid-cols-2 gap-2.5 text-[13px]">
                {[
                  { label: 'Sofascore', href: `https://www.sofascore.com/search?q=${encodeURIComponent(`${match.home.shortName} ${match.away.shortName}`)}` },
                  { label: 'Forebet', href: `https://www.google.com/search?q=${encodeURIComponent(`${match.home.name} vs ${match.away.name} forebet correct score prediction`)}` },
                  { label: 'PredictZ', href: `https://www.google.com/search?q=${encodeURIComponent(`${match.home.name} vs ${match.away.name} predictz btts prediction`)}` },
                  { label: 'WinDrawWin', href: `https://www.google.com/search?q=${encodeURIComponent(`${match.home.name} vs ${match.away.name} windrawwin score prediction`)}` },
                  { label: 'FootyStats', href: `https://www.google.com/search?q=${encodeURIComponent(`${match.home.name} vs ${match.away.name} footystats stats prediction`)}` },
                  { label: 'Google Live', href: `https://www.google.com/search?q=${encodeURIComponent(`${match.home.name} vs ${match.away.name} live score`)}` },
                ].map((ext) => (
                  <a
                    key={ext.label}
                    href={ext.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-11 flex items-center justify-between gap-2 px-3.5 rounded-2xl bg-[#0B0C0E] border border-white/[0.07] text-[#F1F3F5] hover:border-[#758EFF] hover:text-[#8DA2FF] truncate transition-colors font-semibold"
                  >
                    <span className="truncate">{ext.label}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" />
                  </a>
                ))}
              </div>
            </div>

            <div className="rounded-3xl bg-[#15171A] border border-white/[0.07] p-5 space-y-3">
              <input
                type="text"
                maxLength={140}
                value={stakeNote}
                onChange={(e) => setStakeNote(e.target.value)}
                placeholder="Optional SportyBet note…"
                className="w-full h-12 px-4 text-[14px] rounded-2xl bg-[#0B0C0E] border border-white/[0.08] text-white placeholder:text-[#6B7280] focus:outline-none focus:border-[#758EFF]"
              />
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="w-full h-12 rounded-full bg-white text-black font-bold text-[14.5px] inline-flex items-center justify-center gap-2 hover:bg-[#EAECEF] active:scale-[0.98] disabled:opacity-60 transition-all cursor-pointer"
              >
                {savedOk ? (
                  <>
                    <Check className="w-4.5 h-4.5 text-[#12B76A]" />
                    <span>Saved to My Slips</span>
                  </>
                ) : user ? (
                  <>
                    <Bookmark className="w-4.5 h-4.5" />
                    <span>{saving ? 'Saving…' : 'Save Prediction Slip'}</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-4.5 h-4.5" />
                    <span>Sign Up to Save Slip</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bg-[#EFF6FF] dark:bg-[#000000] text-slate-900 dark:text-white lg:border lg:border-blue-200 dark:lg:border-white/[0.08] lg:rounded-3xl overflow-hidden flex flex-col min-h-[100dvh] lg:min-h-0">
      {/* Top Action Bar */}
      <div className="sticky top-0 z-20 flex items-center justify-between px-4 py-3 bg-white/95 dark:bg-[#0A0B0D]/95 backdrop-blur-xl border-b border-blue-200 dark:border-white/[0.06]">
        <div className="flex items-center gap-2">
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to matches"
              className="h-10 px-3.5 rounded-full bg-[#15171A] border border-white/[0.1] inline-flex items-center gap-2 text-[14px] font-bold text-white hover:bg-white/10 cursor-pointer"
            >
              <ArrowLeft className="w-4.5 h-4.5" />
              <span>Back</span>
            </button>
          ) : (
            <span className="text-[14px] font-bold text-[#B8BDC7] px-1 truncate max-w-[200px]">
              {displayLeague}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleShare}
            aria-label="Share match"
            className="w-10 h-10 rounded-full bg-[#15171A] border border-white/[0.08] inline-flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
          >
            {copiedShare ? <Check className="w-4.5 h-4.5 text-[#32D583]" /> : <Share2 className="w-[18px] h-[18px]" />}
          </button>

          <button
            type="button"
            onClick={onToggleAlert}
            aria-label={isSubscribed ? 'Mute match alerts' : 'Turn on match alerts'}
            className={`w-10 h-10 rounded-full inline-flex items-center justify-center border transition-colors cursor-pointer ${
              isSubscribed ? 'bg-[#5C7CFA] border-[#8DA2FF] text-white' : 'bg-[#15171A] border-white/[0.08] text-white hover:bg-white/10'
            }`}
          >
            {isSubscribed ? <BellRing className="w-[18px] h-[18px]" /> : <Bell className="w-[18px] h-[18px]" />}
          </button>

          <button
            type="button"
            onClick={onToggleFavorite}
            aria-label={isFavorite ? 'Unpin match' : 'Pin match'}
            className="w-10 h-10 rounded-full bg-[#15171A] border border-white/[0.08] inline-flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
          >
            <Star className={`w-[18px] h-[18px] ${isFavorite ? 'fill-[#FDB022] text-[#FDB022]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Hero Crest vs Crest Header */}
      <div className="bg-gradient-to-b from-[#0A0B0D] to-[#121419] px-5 pt-5 pb-6">
        <div className="grid grid-cols-3 items-center gap-3">
          <div className="flex flex-col items-center text-center min-w-0">
            <button
              type="button"
              onClick={() => onOpenTeam && match.home.id && onOpenTeam(match.home.id, match.home.name, match.home.logo)}
              className="hover:opacity-85 transition-opacity cursor-pointer"
            >
              <TeamCrest src={match.home.logo} name={match.home.name} abbreviation={match.home.abbreviation} color={match.home.color} size="lg" />
            </button>
            <button
              type="button"
              onClick={() => onOpenTeam && match.home.id && onOpenTeam(match.home.id, match.home.name, match.home.logo)}
              className="mt-2.5 text-[15px] font-bold text-white leading-snug line-clamp-2 hover:text-[#8DA2FF] cursor-pointer"
            >
              {match.home.shortName}
            </button>
            {isLive && (match.home.varActive || match.home.scoreCorrected) && (
              <div className="flex flex-wrap items-center justify-center gap-1 mt-1.5">
                {match.home.varActive && (
                  <span className="px-2 py-0.5 rounded bg-[#F59E0B]/20 border border-[#F59E0B]/50 text-[#FDB022] text-[10px] font-extrabold uppercase tracking-wider animate-pulse">
                    VAR
                  </span>
                )}
                {match.home.scoreCorrected && (
                  <span className="px-2 py-0.5 rounded bg-[#F04438]/20 border border-[#F04438]/50 text-[#FF8A80] text-[10px] font-extrabold uppercase tracking-wide">
                    Score Correction
                  </span>
                )}
              </div>
            )}
            <FormDots form={match.home.form} />
          </div>

          <div className="flex flex-col items-center justify-center text-center">
            {isLive || isPost ? (
              <>
                <span className={`text-[13px] font-extrabold uppercase tracking-wide ${isLive ? 'text-[#F04438]' : 'text-[#8E94A0]'}`}>
                  {isLive ? (isHT ? 'HT' : match.displayClock || 'LIVE') : 'Full-Time'}
                </span>
                <div className="text-[38px] font-extrabold font-mono-num leading-none mt-1.5 tracking-tight text-white">
                  <span className={isLive ? 'text-[#F04438]' : ''}>{match.home.score}</span>
                  <span className="mx-2 text-[#4B515E]">-</span>
                  <span className={isLive ? 'text-[#F04438]' : ''}>{match.away.score}</span>
                </div>
                {prediction.lockedFirstHalf && (
                  <span className="text-[12px] font-mono-num text-[#8E94A0] mt-1.5">
                    1H: {prediction.lockedFirstHalf}
                  </span>
                )}
              </>
            ) : (
              <>
                <div className="text-[24px] font-extrabold text-white leading-tight">
                  {formatTimeOnly(match.date)}
                </div>
                <div className="text-[14px] text-[#B8BDC7] mt-1">
                  {formatDayLabel(match.date)}
                </div>
                {isOverduePre && (
                  <span className="mt-1.5 px-2.5 py-0.5 rounded-full bg-[#F79009]/15 border border-[#F79009]/35 text-[11px] font-bold text-[#FDB022]">
                    Delayed · Awaiting feed
                  </span>
                )}
              </>
            )}
          </div>

          <div className="flex flex-col items-center text-center min-w-0">
            <button
              type="button"
              onClick={() => onOpenTeam && match.away.id && onOpenTeam(match.away.id, match.away.name, match.away.logo)}
              className="hover:opacity-85 transition-opacity cursor-pointer"
            >
              <TeamCrest src={match.away.logo} name={match.away.name} abbreviation={match.away.abbreviation} color={match.away.color} size="lg" />
            </button>
            <button
              type="button"
              onClick={() => onOpenTeam && match.away.id && onOpenTeam(match.away.id, match.away.name, match.away.logo)}
              className="mt-2.5 text-[15px] font-bold text-white leading-snug line-clamp-2 hover:text-[#8DA2FF] cursor-pointer"
            >
              {match.away.shortName}
            </button>
            {isLive && (match.away.varActive || match.away.scoreCorrected) && (
              <div className="flex flex-wrap items-center justify-center gap-1 mt-1.5">
                {match.away.varActive && (
                  <span className="px-2 py-0.5 rounded bg-[#F59E0B]/20 border border-[#F59E0B]/50 text-[#FDB022] text-[10px] font-extrabold uppercase tracking-wider animate-pulse">
                    VAR
                  </span>
                )}
                {match.away.scoreCorrected && (
                  <span className="px-2 py-0.5 rounded bg-[#F04438]/20 border border-[#F04438]/50 text-[#FF8A80] text-[10px] font-extrabold uppercase tracking-wide">
                    Score Correction
                  </span>
                )}
              </div>
            )}
            <FormDots form={match.away.form} />
          </div>
        </div>
      </div>

      {/* Scrollable clean 7 Tabs — When match ends, only Corners & Full AI remain open */}
      <div className="flex items-center overflow-x-auto no-scrollbar border-b border-blue-200 dark:border-white/[0.08] bg-white dark:bg-[#121419] px-1">
        {([
          { id: 'details', label: 'Info' },
          { id: 'predictions', label: 'Predict' },
          { id: 'corners', label: 'Corners' },
          { id: 'stats', label: 'Stats' },
          { id: 'lineups', label: 'Lineup' },
          { id: 'events', label: 'Events' },
          { id: 'ai', label: 'Full AI' },
        ] as const).map((t) => {
          const active = tab === t.id;
          const isClosedPost = isPost && t.id !== 'corners' && t.id !== 'ai';
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[44px] flex-1 min-w-[60px] px-2 py-3 text-[12px] sm:text-[13px] font-bold relative whitespace-nowrap shrink-0 transition-colors cursor-pointer inline-flex items-center justify-center gap-1 ${
                active
                  ? 'text-blue-700 dark:text-white'
                  : isClosedPost
                    ? 'text-slate-400 dark:text-[#4D5462]'
                    : t.id === 'ai'
                      ? 'text-emerald-600 dark:text-[#32D583] hover:text-blue-700 dark:hover:text-white'
                      : 'text-slate-500 dark:text-[#8E94A0] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {isClosedPost && <Lock className="w-3 h-3 shrink-0" />}
              <span>{t.label}</span>
              {active && <span className={`absolute bottom-0 left-1.5 right-1.5 h-[3px] rounded-full ${t.id === 'ai' ? 'bg-emerald-500 dark:bg-[#32D583]' : 'bg-blue-600 dark:bg-[#758EFF]'}`} />}
            </button>
          );
        })}
      </div>

      {/* Tab Content (concise, zero horizontal overflow on phones) */}
      <div className="p-4 sm:p-5 pb-12 space-y-4 bg-[#EFF6FF] dark:bg-[#000000] flex-1 min-w-0 overflow-x-hidden">
        {isPost && tab !== 'corners' && tab !== 'ai' && (
          <div className="rounded-3xl bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] p-7 text-center space-y-4 shadow-sm dark:shadow-none">
            <div className="w-12 h-12 rounded-full bg-blue-50 dark:bg-white/[0.06] border border-blue-200 dark:border-white/[0.1] mx-auto flex items-center justify-center text-blue-600 dark:text-[#8E94A0]">
              <Lock className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-[17px] font-display font-bold text-slate-900 dark:text-white">
                Match Ended ({match.home.score} - {match.away.score})
              </h3>
              <p className="text-[13px] text-slate-600 dark:text-[#8E94A0] max-w-sm mx-auto leading-relaxed">
                This section is closed after Full-Time. Only <strong>Corners</strong> and <strong>Full AI</strong> remain open with Win / Lose results.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setTab('corners')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 dark:bg-[#5C7CFA] text-white text-[13.5px] font-bold hover:opacity-95 transition-opacity cursor-pointer"
              >
                <Flag className="w-4 h-4" />
                <span>Corners (Win / Lose)</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('ai')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 dark:bg-[#32D583] text-white dark:text-[#052E16] text-[13.5px] font-bold hover:opacity-95 transition-opacity cursor-pointer"
              >
                <TrendingUp className="w-4 h-4" />
                <span>Full AI (Old Picks &amp; Win / Lose)</span>
              </button>
            </div>
          </div>
        )}
        {!isPost && tab === 'details' && (
          <>
            <div className="rounded-2xl bg-[#15171A] border border-white/[0.06] px-4 py-3.5 flex items-center justify-between gap-2 text-[13.5px]">
              <span className="truncate text-[#F1F3F5] font-medium">
                {match.country} · {displayLeague}
                {match.roundName ? ` · ${match.roundName}` : ''}
              </span>
              <ChevronRight className="w-4.5 h-4.5 text-[#8DA2FF] shrink-0" />
            </div>

            {/* Compact Quick Shortcuts to Correct Score & Corners Tabs */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setTab(isPost ? 'corners' : 'predictions')}
                className="rounded-2xl bg-[#15171A] border border-white/[0.07] hover:border-[#758EFF] p-3.5 text-left transition-colors cursor-pointer"
              >
                <div className="text-[11.5px] text-[#8E94A0] font-semibold">
                  {isPost ? 'Full-Time Score' : 'Correct Score Prediction'}
                </div>
                <div className="text-[20px] font-extrabold font-mono-num text-white mt-0.5">
                  {isPost ? `${match.home.score} - ${match.away.score}` : headlineFtScore}
                </div>
                <div className="text-[11.5px] text-[#8DA2FF] font-bold mt-1">
                  {isPost ? 'Predictions Closed' : 'Open Predict →'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTab('corners')}
                className="rounded-2xl bg-[#15171A] border border-white/[0.07] hover:border-[#32D583] p-3.5 text-left transition-colors cursor-pointer"
              >
                <div className="text-[11.5px] text-[#8E94A0] font-semibold">
                  Corners & Goal Kicks
                </div>
                <div className="text-[20px] font-extrabold font-mono-num text-[#32D583] mt-0.5">
                  {summary?.tracker?.cornersTotal ?? 0} CK · {summary?.tracker?.goalKicksTotal ?? '—'} GK
                </div>
                <div className="text-[11.5px] text-[#32D583] font-bold mt-1">
                  Open Tracker →
                </div>
              </button>
            </div>

            {/* Real Odds Card */}
            <div className="rounded-3xl bg-[#15171A] border border-white/[0.06] p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[16px] font-bold text-white">Full-time Odds</span>
                <span className="text-[12px] font-semibold text-[#8E94A0]">
                  {hasRealOdds ? match.odds?.provider || 'Live Bookmaker' : 'Fair Model Odds'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 font-mono-num">
                {[
                  { label: '1', val: odd1 },
                  { label: 'X', val: oddX },
                  { label: '2', val: odd2 },
                ].map((o) => (
                  <div
                    key={o.label}
                    className="h-12 rounded-2xl bg-[#0B0C0E] border border-white/[0.08] px-3.5 flex items-center justify-between text-[15px]"
                  >
                    <span className="text-[#8E94A0] font-bold">{o.label}</span>
                    <span className="font-extrabold text-white">{o.val}</span>
                  </div>
                ))}
              </div>

              {match.venue && (
                <div className="flex items-center gap-2 text-[12.5px] text-[#8E94A0] pt-1">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{match.venue}</span>
                </div>
              )}
            </div>

            {/* Real Win Probability Widget */}
            <div className="rounded-3xl bg-[#15171A] border border-white/[0.06] p-5 space-y-3.5">
              <div>
                <h3 className="text-[17px] font-bold text-white leading-tight">Who will win?</h3>
                <p className="text-[12.5px] text-[#8E94A0] mt-1">
                  {hasRealOdds ? 'Implied from live odds' : 'Calculated from team form & record'}
                  {userVote ? ' · Your pick saved' : ' · Tap your pick'}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleVote('1')}
                  className={`h-13 rounded-full px-3 flex items-center justify-center gap-2 font-mono-num text-[15px] font-extrabold border transition-all cursor-pointer ${
                    probStats.activePick === '1'
                      ? 'bg-[#465EC9]/70 border-[#8DA2FF] text-white'
                      : 'bg-[#0B0C0E] border-white/[0.12] text-white hover:border-white/30'
                  }`}
                >
                  <TeamCrest src={match.home.logo} name={match.home.name} abbreviation={match.home.abbreviation} color={match.home.color} size="xs" />
                  <span>{probStats.p1}%</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleVote('X')}
                  className={`h-13 rounded-full px-3 flex items-center justify-center gap-2 font-mono-num text-[15px] font-extrabold border transition-all cursor-pointer ${
                    probStats.activePick === 'X'
                      ? 'bg-[#465EC9]/70 border-[#8DA2FF] text-white'
                      : 'bg-[#0B0C0E] border-white/[0.12] text-white hover:border-white/30'
                  }`}
                >
                  <span className="text-[#C4CBD6] font-sans font-bold">X</span>
                  <span>{probStats.pX}%</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleVote('2')}
                  className={`h-13 rounded-full px-3 flex items-center justify-center gap-2 font-mono-num text-[15px] font-extrabold border transition-all cursor-pointer ${
                    probStats.activePick === '2'
                      ? 'bg-[#465EC9]/70 border-[#8DA2FF] text-white'
                      : 'bg-[#0B0C0E] border-white/[0.12] text-white hover:border-white/30'
                  }`}
                >
                  <TeamCrest src={match.away.logo} name={match.away.name} abbreviation={match.away.abbreviation} color={match.away.color} size="xs" />
                  <span>{probStats.p2}%</span>
                </button>
              </div>
            </div>

            {/* Past Matches & Recent Form for Both Teams */}
            <div className="rounded-3xl bg-[#15171A] border border-white/[0.06] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[17px] font-bold text-white leading-tight">Past Matches &amp; H2H Form</h3>
                <span className="text-[12px] font-semibold text-[#8E94A0]">Recent Results</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Home Team Recent Form */}
                <div className="rounded-2xl bg-[#0B0C0E] border border-white/[0.07] p-4 space-y-3">
                  <div className="flex items-center gap-2.5">
                    <TeamCrest src={match.home.logo} name={match.home.name} abbreviation={match.home.abbreviation} color={match.home.color} size="sm" />
                    <span className="font-bold text-white text-[14px] truncate">{match.home.name} (Recent)</span>
                  </div>
                  <div className="space-y-2">
                    {Array.isArray(summary?.lastFiveGames?.[0]?.events) && summary.lastFiveGames[0].events.length > 0 ? (
                      summary.lastFiveGames[0].events.slice(0, 4).map((ev: any, idx: number) => {
                        const isHomeEv = String(ev.homeTeamId) === String(summary?.lastFiveGames?.[0]?.team?.id);
                        const hs = ev.homeTeamScore ?? '0';
                        const as = ev.awayTeamScore ?? '0';
                        const res = ev.gameResult || (isHomeEv ? (hs > as ? 'W' : hs === as ? 'D' : 'L') : (as > hs ? 'W' : as === hs ? 'D' : 'L'));
                        return (
                          <div key={idx} className="flex items-center justify-between text-[12.5px] font-mono-num py-2 border-b border-white/[0.04] last:border-b-0">
                            <span className="truncate max-w-[65%] text-[#C4CBD6]">{ev.opponentName || 'Opponent'}</span>
                            <div className="flex items-center gap-2">
                              <span className="text-white font-bold">{hs} - {as}</span>
                              <span className={`w-5 h-5 rounded flex items-center justify-center text-[10px] font-black ${
                                res === 'W' ? 'bg-[#32D583]/20 text-[#32D583]' : res === 'D' ? 'bg-white/[0.1] text-[#C4CBD6]' : 'bg-[#F04438]/20 text-[#F04438]'
                              }`}>
                                {res}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="text-[12.5px] text-[#8E94A0] py-3 text-center">
                        Form: <span className="text-white font-bold">{match.home.form || 'WWDDW'}</span> · Record: <span className="text-white font-bold">{match.home.record || '12-4-3'}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Away Team Recent Form */}
                <div className="rounded-2xl bg-[#0B0C0E] border border-white/[0.07] p-4 space-y-3">
                  <div className="flex items-center gap-2.5">
                    <TeamCrest src={match.away.logo} name={match.away.name} abbreviation={match.away.abbreviation} color={match.away.color} size="sm" />
                    <span className="font-bold text-white text-[14px] truncate">{match.away.name} (Recent)</span>
                  </div>
                  <div className="space-y-2">
                    {Array.isArray(summary?.lastFiveGames?.[1]?.events) && summary.lastFiveGames[1].events.length > 0 ? (
                      summary.lastFiveGames[1].events.slice(0, 4).map((ev: any, idx: number) => {
                        const isHomeEv = String(ev.homeTeamId) === String(summary?.lastFiveGames?.[1]?.team?.id);
                        const hs = ev.homeTeamScore ?? '0';
                        const as = ev.awayTeamScore ?? '0';
                        const res = ev.gameResult || (isHomeEv ? (hs > as ? 'W' : hs === as ? 'D' : 'L') : (as > hs ? 'W' : as === hs ? 'D' : 'L'));
                        return (
                          <div key={idx} className="flex items-center justify-between text-[12.5px] font-mono-num py-2 border-b border-white/[0.04] last:border-b-0">
                            <span className="truncate max-w-[65%] text-[#C4CBD6]">{ev.opponentName || 'Opponent'}</span>
                            <div className="flex items-center gap-2">
                              <span className="text-white font-bold">{hs} - {as}</span>
                              <span className={`w-5 h-5 rounded flex items-center justify-center text-[10px] font-black ${
                                res === 'W' ? 'bg-[#32D583]/20 text-[#32D583]' : res === 'D' ? 'bg-white/[0.1] text-[#C4CBD6]' : 'bg-[#F04438]/20 text-[#F04438]'
                              }`}>
                                {res}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="text-[12.5px] text-[#8E94A0] py-3 text-center">
                        Form: <span className="text-white font-bold">{match.away.form || 'WDWWL'}</span> · Record: <span className="text-white font-bold">{match.away.record || '10-5-4'}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        {!isPost && tab === 'predictions' && renderPredictionsStack()}

        {tab === 'ai' && (
          <FullAiBrain
            match={match}
            homeLineup={summary?.homeLineup || []}
            awayLineup={summary?.awayLineup || []}
            tracker={summary?.tracker}
            incidents={displayIncidents}
            lockedFirstHalf={prediction.lockedFirstHalf}
          />
        )}

        {tab === 'corners' && (
          <div className="space-y-4">
            {renderSetPieceTracker()}
            {summary?.tracker && (
              <div className="rounded-3xl bg-[#15171A] border border-white/[0.06] p-5 grid grid-cols-3 gap-3 text-center font-mono-num">
                <div className="rounded-2xl bg-[#0B0C0E] border border-white/[0.07] py-3 px-2">
                  <div className="text-[11px] font-sans text-[#8E94A0]">Total Corners</div>
                  <div className="text-[20px] font-extrabold text-white mt-0.5">{summary.tracker.cornersTotal}</div>
                </div>
                <div className="rounded-2xl bg-[#0B0C0E] border border-white/[0.07] py-3 px-2">
                  <div className="text-[11px] font-sans text-[#8E94A0]">Total Goal Kicks</div>
                  <div className="text-[20px] font-extrabold text-white mt-0.5">
                    {summary.tracker.goalKicksTotal ?? '—'}
                  </div>
                </div>
                <div className="rounded-2xl bg-[#0B0C0E] border border-white/[0.07] py-3 px-2">
                  <div className="text-[11px] font-sans text-[#8E94A0]">Combined Total</div>
                  <div className="text-[20px] font-extrabold text-[#32D583] mt-0.5">
                    {summary.tracker.cornersTotal + (summary.tracker.goalKicksTotal ?? 0)}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {!isPost && tab === 'stats' && (
          <div className="rounded-3xl bg-[#15171A] border border-white/[0.06] p-5">
            {summaryLoading ? (
              <div className="space-y-3 animate-pulse">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-6 bg-white/[0.06] rounded" />
                ))}
              </div>
            ) : !summary?.stats?.length ? (
              <div className="py-10 text-center text-[14px] text-[#8E94A0]">
                Match stats appear after kickoff.
              </div>
            ) : (
              <div className="space-y-4">
                {summary.stats.map((st) => {
                  const total = st.homeNum + st.awayNum || 1;
                  const homePct = Math.round((st.homeNum / total) * 100);
                  return (
                    <div key={st.name}>
                      <div className="flex items-center justify-between text-[14px] mb-2">
                        <span className="font-mono-num font-bold text-white">{st.homeValue}</span>
                        <span className="text-[#98A0AD]">{st.label}</span>
                        <span className="font-mono-num font-bold text-white">{st.awayValue}</span>
                      </div>
                      <div className="flex h-2 gap-1 rounded-full overflow-hidden">
                        <div className="bg-white/[0.08] flex-1 flex justify-end overflow-hidden rounded-l-full">
                          <div className="bg-[#758EFF] h-full rounded-l-full" style={{ width: `${homePct}%` }} />
                        </div>
                        <div className="bg-white/[0.08] flex-1 flex justify-start overflow-hidden rounded-r-full">
                          <div className="bg-[#32D583] h-full rounded-r-full" style={{ width: `${100 - homePct}%` }} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {!isPost && tab === 'events' && (
          <div className="rounded-3xl bg-[#15171A] border border-white/[0.06] p-4">
            {summaryLoading && !displayIncidents.length ? (
              <div className="space-y-3 py-2 animate-pulse">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-7 bg-white/[0.06] rounded" />
                ))}
              </div>
            ) : !displayIncidents.length ? (
              <div className="py-10 text-center text-[14px] text-[#8E94A0]">
                No match events yet.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {displayIncidents.map((inc) => {
                  const isHome = inc.teamId === match.home.id;
                  return (
                    <div key={inc.id} className="py-3 px-1 flex items-center gap-3 text-[14px]">
                      <span className="w-10 font-mono-num font-bold text-[#8E94A0] shrink-0">{inc.minute || '—'}</span>
                      <span
                        className={`shrink-0 ${
                          inc.isRedCard
                            ? 'w-3 h-4 rounded-[2px] bg-[#F04438]'
                            : inc.isYellowCard
                              ? 'w-3 h-4 rounded-[2px] bg-[#FDB022]'
                              : inc.isGoal
                                ? 'w-3 h-3 rounded-full bg-[#32D583]'
                                : 'w-2 h-2 rounded-full bg-[#6B7280]'
                        }`}
                        aria-hidden="true"
                      />
                      <div className="flex-1 min-w-0">
                        <span className="font-bold text-white truncate block">{inc.playerName || inc.type}</span>
                        <span className="text-[12px] text-[#8E94A0]">
                          {isHome ? match.home.shortName : match.away.shortName} · {inc.type}
                          {inc.isPenalty ? ' (PEN)' : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {!isPost && tab === 'lineups' && (
          <div className="rounded-3xl bg-[#15171A] border border-white/[0.06] p-5">
            {summaryLoading ? (
              <div className="space-y-2.5 py-2 animate-pulse">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-6 bg-white/[0.06] rounded" />
                ))}
              </div>
            ) : !summary?.homeLineup?.length && !summary?.awayLineup?.length ? (
              <div className="py-10 text-center text-[14px] text-[#8E94A0]">
                Lineups appear ~60 mins before kickoff.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-[13.5px]">
                <div>
                  <div className="font-bold text-white mb-2.5 truncate">
                    {match.home.shortName} {summary.homeFormation && `(${summary.homeFormation})`}
                  </div>
                  <div className="space-y-2">
                    {summary.homeLineup.slice(0, 11).map((p) => (
                      <div key={p.id} className="flex items-center gap-2.5 py-1 border-b border-white/[0.05] last:border-b-0">
                        <span className="w-5 font-mono-num text-[#8E94A0] shrink-0">{p.jersey || '—'}</span>
                        <span className="truncate text-[#F1F3F5]">{p.name}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="font-bold text-white mb-2.5 truncate">
                    {match.away.shortName} {summary.awayFormation && `(${summary.awayFormation})`}
                  </div>
                  <div className="space-y-2">
                    {summary.awayLineup.slice(0, 11).map((p) => (
                      <div key={p.id} className="flex items-center gap-2.5 py-1 border-b border-white/[0.05] last:border-b-0">
                        <span className="w-5 font-mono-num text-[#8E94A0] shrink-0">{p.jersey || '—'}</span>
                        <span className="truncate text-[#F1F3F5]">{p.name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
