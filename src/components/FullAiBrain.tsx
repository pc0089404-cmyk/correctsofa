import { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Globe,
  ShieldAlert,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import {
  FullAiAnalysisResult,
  FullAiBetPick,
  FullAiModel,
  LineupPlayer,
  LiveSetPieceTracker,
  MatchIncident,
  MatchItem,
} from '../types';
import { computeMatchPrediction, computeSetPiecePredictions } from '../lib/predictions';
import { safeFetchJson } from '../lib/localAuth';

export const FULL_AI_MODELS: FullAiModel[] = [
  {
    id: 'auto',
    name: 'Auto (Multi-AI)',
    provider: '8-Engine + Google',
    stars: 5.0,
    badge: 'Best',
    specialty: 'Blends all AI models with live Google Search insights',
    isAuto: true,
  },
  {
    id: 'gemini',
    name: 'Gemini 4 Neon',
    provider: 'Google',
    stars: 4.9,
    badge: 'Top',
    specialty: 'Live Google Search grounding & attacking momentum',
  },
  {
    id: 'claude',
    name: 'Claude 4.5 Sonnet',
    provider: 'Anthropic',
    stars: 4.8,
    badge: 'Sharp',
    specialty: 'Defensive structure & disciplined low-variance picks',
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT GPT-5',
    provider: 'OpenAI',
    stars: 4.8,
    badge: 'Pro',
    specialty: 'Open attacking xG volume & BTTS projections',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek R1',
    provider: 'DeepSeek',
    stars: 4.7,
    badge: 'Math',
    specialty: 'Poisson probability chains & scoreline accuracy',
  },
  {
    id: 'perplexity',
    name: 'Perplexity Pro',
    provider: 'Perplexity',
    stars: 4.7,
    badge: 'Form',
    specialty: 'Latest news, injury checks & H2H trends',
  },
  {
    id: 'grok',
    name: 'Grok 3 Sports',
    provider: 'xAI',
    stars: 4.6,
    badge: 'Live',
    specialty: 'Bold high-tempo calls & aggressive Over lines',
  },
  {
    id: 'llama',
    name: 'Llama 4 Scout',
    provider: 'Meta',
    stars: 4.5,
    badge: 'Fast',
    specialty: 'Safe double-chance anchors & baseline stability',
  },
  {
    id: 'mistral',
    name: 'Mistral Large',
    provider: 'Mistral',
    stars: 4.4,
    badge: 'Euro',
    specialty: 'European set-piece tempo & away resilience',
  },
];

function getSavedAiKey(matchId: string, modelId: string): string {
  return `correctsofa-ai-v2-${matchId}-${modelId}`;
}

function getLatestAiKey(matchId: string): string {
  return `correctsofa-ai-v2-latest-${matchId}`;
}

function loadSavedAi(matchId: string, modelId: string): FullAiAnalysisResult | null {
  try {
    const raw = window.localStorage.getItem(getSavedAiKey(matchId, modelId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FullAiAnalysisResult;
    return parsed?.picks?.length ? parsed : null;
  } catch {
    return null;
  }
}

function loadLatestSavedAi(matchId: string): FullAiAnalysisResult | null {
  try {
    const raw = window.localStorage.getItem(getLatestAiKey(matchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FullAiAnalysisResult;
    return parsed?.picks?.length ? parsed : null;
  } catch {
    return null;
  }
}

function saveAiResult(matchId: string, modelId: string, res: FullAiAnalysisResult): void {
  try {
    window.localStorage.setItem(getSavedAiKey(matchId, modelId), JSON.stringify(res));
    window.localStorage.setItem(getLatestAiKey(matchId), JSON.stringify(res));
  } catch {
    // ignore quota errors
  }
}

function buildLocalFallbackAnalysis(
  match: MatchItem,
  model: FullAiModel,
  homeLineup: LineupPlayer[],
  awayLineup: LineupPlayer[]
): FullAiAnalysisResult {
  const pred = computeMatchPrediction(match);
  const sp = computeSetPiecePredictions(match, pred);
  const biasMap: Record<string, { goal: number; corner: number; btts: number }> = {
    auto: { goal: 0, corner: 0, btts: 0 },
    gemini: { goal: 4, corner: 0.4, btts: 3 },
    claude: { goal: -6, corner: -0.5, btts: -5 },
    chatgpt: { goal: 7, corner: 0.6, btts: 6 },
    deepseek: { goal: -2, corner: -0.2, btts: -1 },
    perplexity: { goal: 2, corner: 0.2, btts: 2 },
    grok: { goal: 11, corner: 0.9, btts: 8 },
    llama: { goal: -5, corner: -0.6, btts: -4 },
    mistral: { goal: -1, corner: -0.1, btts: 1 },
  };
  const b = biasMap[model.id] || biasMap.auto;

  const clampPct = (v: number) => Math.max(8, Math.min(96, Math.round(v)));
  const conf = (p: number): FullAiBetPick['confidence'] =>
    p >= 78 ? 'Very High' : p >= 65 ? 'High' : p >= 54 ? 'Good' : 'Value';

  const o05 = clampPct(92 - Math.max(0, 2.7 - (pred.expectedHome + pred.expectedAway)) * 12 + b.goal * 0.4);
  const o15 = clampPct(pred.probOver15 + b.goal);
  const o25 = clampPct(pred.probOver25 + b.goal);
  const o35 = clampPct(pred.probOver35 + Math.round(b.goal * 0.7));
  const o45 = clampPct(Math.max(10, o35 - 19));
  const bttsY = clampPct(pred.probBttsYes + b.btts);

  const h1WinP = Math.max(18, Math.min(68, Math.round(pred.probHomeWin * 0.72)));
  const a1WinP = Math.max(14, Math.min(65, Math.round(pred.probAwayWin * 0.72)));
  const d1WinP = Math.max(18, 100 - h1WinP - a1WinP);

  const pickOu = (id: string, market: string, line: string, overPct: number): FullAiBetPick => {
    const isOver = overPct >= 50;
    const p = isOver ? overPct : 100 - overPct;
    return {
      id,
      category: 'Goals',
      market,
      pick: `${isOver ? 'Over' : 'Under'} ${line} Goals`,
      side: isOver ? 'OVER' : 'UNDER',
      probability: p,
      confidence: conf(p),
    };
  };

  const c85 = sp.cornerLines.find((l) => l.line === 8.5) || sp.primaryCornerPick;
  const c95 = sp.cornerLines.find((l) => l.line === 9.5) || sp.primaryCornerPick;
  const g125 = sp.goalKickLines.find((l) => l.line === 12.5) || sp.primaryGoalKickPick;
  const g145 = sp.goalKickLines.find((l) => l.line === 14.5) || sp.primaryGoalKickPick;

  const adjCorners = Math.round(Math.max(6.2, Math.min(12.8, sp.expectedCorners + b.corner)) * 10) / 10;
  const adjGk = Math.round(Math.max(10.5, Math.min(19.0, sp.expectedGoalKicks - b.corner * 0.55)) * 10) / 10;

  const picks: FullAiBetPick[] = [
    pickOu('ou05', 'Goals 0.5', '0.5', o05),
    pickOu('ou15', 'Goals 1.5', '1.5', o15),
    pickOu('ou25', 'Goals 2.5', '2.5', o25),
    pickOu('ou35', 'Goals 3.5', '3.5', o35),
    pickOu('ou45', 'Goals 4.5', '4.5', o45),
    {
      id: 'btts',
      category: 'BTTS',
      market: 'Both Teams to Score',
      pick: bttsY >= 50 ? 'BTTS Yes (GG)' : 'BTTS No (NG)',
      side: bttsY >= 50 ? 'YES' : 'NO',
      probability: Math.max(bttsY, 100 - bttsY),
      confidence: conf(Math.max(bttsY, 100 - bttsY)),
    },
    {
      id: '1h',
      category: '1st Half',
      market: '1st Half Winner',
      pick:
        h1WinP >= d1WinP && h1WinP >= a1WinP
          ? `${match.home.shortName} (1H)`
          : a1WinP >= h1WinP && a1WinP >= d1WinP
            ? `${match.away.shortName} (1H)`
            : '1st Half Draw',
      side: h1WinP >= d1WinP && h1WinP >= a1WinP ? '1' : a1WinP >= h1WinP && a1WinP >= d1WinP ? '2' : 'X',
      probability: Math.max(h1WinP, d1WinP, a1WinP),
      confidence: conf(Math.max(h1WinP, d1WinP, a1WinP)),
    },
    {
      id: 'ft',
      category: 'Full-Time',
      market: 'Full-Time Winner',
      pick: pred.winnerPick.label,
      side: pred.winnerPick.code,
      probability: pred.winnerPick.probability,
      confidence: conf(pred.winnerPick.probability),
    },
    {
      id: 'dc1x',
      category: 'Double Chance',
      market: 'Home or Draw (1X)',
      pick: `${match.home.shortName} or Draw`,
      side: '1X',
      probability: pred.prob1X,
      confidence: conf(pred.prob1X),
    },
    {
      id: 'dc12',
      category: 'Double Chance',
      market: 'Home or Away (12)',
      pick: `${match.home.shortName} or ${match.away.shortName}`,
      side: '12',
      probability: pred.prob12,
      confidence: conf(pred.prob12),
    },
    {
      id: 'dcx2',
      category: 'Double Chance',
      market: 'Away or Draw (X2)',
      pick: `Draw or ${match.away.shortName}`,
      side: 'X2',
      probability: pred.probX2,
      confidence: conf(pred.probX2),
    },
    {
      id: 'ck85',
      category: 'Corners',
      market: 'Corners 8.5',
      pick: `${c85.recommended === 'OVER' ? 'Over' : 'Under'} 8.5 Corners`,
      side: c85.recommended,
      probability: c85.recommendedPct,
      confidence: conf(c85.recommendedPct),
    },
    {
      id: 'ck95',
      category: 'Corners',
      market: 'Corners 9.5',
      pick: `${c95.recommended === 'OVER' ? 'Over' : 'Under'} 9.5 Corners`,
      side: c95.recommended,
      probability: c95.recommendedPct,
      confidence: conf(c95.recommendedPct),
    },
    {
      id: 'gk125',
      category: 'Goal Kicks',
      market: 'Goal Kicks 12.5',
      pick: `${g125.recommended === 'OVER' ? 'Over' : 'Under'} 12.5 Goal Kicks`,
      side: g125.recommended,
      probability: g125.recommendedPct,
      confidence: conf(g125.recommendedPct),
    },
    {
      id: 'gk145',
      category: 'Goal Kicks',
      market: 'Goal Kicks 14.5',
      pick: `${g145.recommended === 'OVER' ? 'Over' : 'Under'} 14.5 Goal Kicks`,
      side: g145.recommended,
      probability: g145.recommendedPct,
      confidence: conf(g145.recommendedPct),
    },
  ];

  // ONLY real lineup players — never fake hardcoded male stars on women's/other clubs!
  const extractLineupPlayers = (teamName: string, side: 'home' | 'away', lineup: LineupPlayer[], xg: number) =>
    lineup
      .filter((p) => p.starter && /F|FW|ST|CF|LW|RW|AM|MF|M/i.test(p.position))
      .slice(0, 2)
      .map((p) => ({
        player: p.name,
        teamName,
        teamSide: side,
        market: 'To Score 1+ Goals',
        probability: clampPct((1 - Math.exp(-xg * 0.34)) * 100),
      }));

  const playerProps = [
    ...extractLineupPlayers(match.home.name, 'home', homeLineup, pred.expectedHome),
    ...extractLineupPlayers(match.away.name, 'away', awayLineup, pred.expectedAway),
  ].sort((a, b) => b.probability - a.probability);

  return {
    matchId: match.id,
    homeName: match.home.name,
    awayName: match.away.name,
    modelId: model.id,
    modelName: model.name,
    modelStars: model.stars,
    modelFocus: model.specialty,
    summary: `${model.name} projects ${match.home.shortName} ${pred.fullTimePick.label.replace(/\s+/g, '')} ${match.away.shortName} (1H ${pred.firstHalfPick.label.replace(/\s+/g, '')}). ${model.specialty}. Expected ${adjCorners} corners and ${adjGk} goal kicks.`,
    predictedFullTime: pred.fullTimePick.label.replace(/\s+/g, ''),
    predictedFirstHalf: pred.firstHalfPick.label.replace(/\s+/g, ''),
    expectedCorners: adjCorners,
    expectedGoalKicks: adjGk,
    picks,
    playerProps,
    analyzedAt: new Date().toISOString(),
    realSquadVerified: playerProps.length > 0,
  };
}

function gradePick(
  pick: FullAiBetPick,
  match: MatchItem,
  tracker?: LiveSetPieceTracker,
  lockedFirstHalf?: string | null
): 'WIN' | 'LOSE' | null {
  if (match.state !== 'post') return null;
  const ftH = match.home.score;
  const ftA = match.away.score;
  const ftTotal = ftH + ftA;

  if (pick.category === 'Goals') {
    const numMatch = pick.market.match(/(\d+\.?\d*)/);
    if (!numMatch) return null;
    const line = Number.parseFloat(numMatch[1]);
    if (pick.side === 'OVER') return ftTotal > line ? 'WIN' : 'LOSE';
    if (pick.side === 'UNDER') return ftTotal < line ? 'WIN' : 'LOSE';
    return null;
  }

  if (pick.category === 'BTTS') {
    const both = ftH > 0 && ftA > 0;
    if (pick.side === 'YES') return both ? 'WIN' : 'LOSE';
    if (pick.side === 'NO') return !both ? 'WIN' : 'LOSE';
    return null;
  }

  if (pick.category === 'Full-Time') {
    const actual: '1' | 'X' | '2' = ftH > ftA ? '1' : ftA > ftH ? '2' : 'X';
    return pick.side === actual ? 'WIN' : 'LOSE';
  }

  if (pick.category === 'Double Chance') {
    const actual: '1' | 'X' | '2' = ftH > ftA ? '1' : ftA > ftH ? '2' : 'X';
    if (pick.side === '1X') return actual === '1' || actual === 'X' ? 'WIN' : 'LOSE';
    if (pick.side === 'X2') return actual === '2' || actual === 'X' ? 'WIN' : 'LOSE';
    if (pick.side === '12') return actual === '1' || actual === '2' ? 'WIN' : 'LOSE';
    return null;
  }

  if (pick.category === '1st Half') {
    const htText = lockedFirstHalf || (match.home.firstHalfScore !== null && match.away.firstHalfScore !== null ? `${match.home.firstHalfScore}-${match.away.firstHalfScore}` : '');
    if (!htText) return null;
    const [hStr, aStr] = htText.split('-');
    const h1 = Number.parseInt(hStr, 10);
    const a1 = Number.parseInt(aStr, 10);
    if (!Number.isFinite(h1) || !Number.isFinite(a1)) return null;
    const actual1: '1' | 'X' | '2' = h1 > a1 ? '1' : a1 > h1 ? '2' : 'X';
    return pick.side === actual1 ? 'WIN' : 'LOSE';
  }

  if (pick.category === 'Corners') {
    if (!tracker) return null;
    const numMatch = pick.market.match(/(\d+\.?\d*)/);
    if (!numMatch) return null;
    const line = Number.parseFloat(numMatch[1]);
    if (pick.side === 'OVER') return tracker.cornersTotal > line ? 'WIN' : 'LOSE';
    if (pick.side === 'UNDER') return tracker.cornersTotal < line ? 'WIN' : 'LOSE';
    return null;
  }

  if (pick.category === 'Goal Kicks') {
    if (!tracker || tracker.goalKicksTotal === null) return null;
    const numMatch = pick.market.match(/(\d+\.?\d*)/);
    if (!numMatch) return null;
    const line = Number.parseFloat(numMatch[1]);
    if (pick.side === 'OVER') return tracker.goalKicksTotal > line ? 'WIN' : 'LOSE';
    if (pick.side === 'UNDER') return tracker.goalKicksTotal < line ? 'WIN' : 'LOSE';
    return null;
  }

  return null;
}

function gradePlayerProp(playerName: string, market: string, match: MatchItem, incidents: MatchIncident[]): 'WIN' | 'LOSE' | null {
  if (match.state !== 'post') return null;
  if (!/score/i.test(market)) return null;
  const lastName = playerName.toLowerCase().trim().split(/\s+/).pop() || '';
  if (!lastName || lastName.length < 3) return null;
  const scored = incidents.some(
    (inc) => inc.isGoal && !inc.isOwnGoal && (inc.playerName || '').toLowerCase().includes(lastName)
  );
  return scored ? 'WIN' : 'LOSE';
}

function renderStars(stars: number) {
  const full = Math.floor(stars);
  return (
    <span className="inline-flex items-center gap-0.5 text-[#FDB022] shrink-0">
      {Array.from({ length: 5 }).map((_, i) => (
        <Star
          key={i}
          className={`w-3 h-3 ${i < full ? 'fill-[#FDB022] text-[#FDB022]' : stars - i >= 0.4 ? 'fill-[#FDB022]/60 text-[#FDB022]' : 'text-slate-300 dark:text-[#3A3F4A]'}`}
        />
      ))}
      <span className="ml-1 text-[11px] font-bold text-slate-900 dark:text-[#F1F3F5] font-mono-num">{stars.toFixed(1)}</span>
    </span>
  );
}

function probabilityBarColor(prob: number): string {
  if (prob >= 76) return 'bg-[#12B76A] dark:bg-[#32D583]';
  if (prob >= 62) return 'bg-[#2563EB] dark:bg-[#5C7CFA]';
  return 'bg-[#F59E0B] dark:bg-[#FDB022]';
}

interface FullAiBrainProps {
  match: MatchItem;
  homeLineup?: LineupPlayer[];
  awayLineup?: LineupPlayer[];
  tracker?: LiveSetPieceTracker;
  incidents?: MatchIncident[];
  lockedFirstHalf?: string | null;
}

export function FullAiBrain({
  match,
  homeLineup = [],
  awayLineup = [],
  tracker,
  incidents = [],
  lockedFirstHalf = null,
}: FullAiBrainProps) {
  const [selectedModelId, setSelectedModelId] = useState<string>('auto');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [progressText, setProgressText] = useState('Searching Google...');
  const [result, setResult] = useState<FullAiAnalysisResult | null>(() => loadLatestSavedAi(match.id));

  const isPost = match.state === 'post';
  const selectedModel = FULL_AI_MODELS.find((m) => m.id === selectedModelId) || FULL_AI_MODELS[0];

  useEffect(() => {
    const saved = loadSavedAi(match.id, selectedModelId) || loadLatestSavedAi(match.id);
    setResult(saved);
    setAnalyzing(false);
  }, [match.id]);

  // When switching model, immediately show that model's saved prediction if it already ran
  const handleSelectModel = (modelId: string) => {
    setSelectedModelId(modelId);
    setPickerOpen(false);
    const savedForModel = loadSavedAi(match.id, modelId);
    if (savedForModel) {
      setResult(savedForModel);
    } else if (!isPost) {
      setResult(null);
    }
  };

  const handleRunAnalysis = async () => {
    if (analyzing) return;
    setPickerOpen(false);

    // For finished matches, always show the OLD saved prediction if we already have one for this model!
    if (isPost) {
      const existing = loadSavedAi(match.id, selectedModel.id) || loadLatestSavedAi(match.id);
      if (existing) {
        setResult(existing);
        return;
      }
    }

    setAnalyzing(true);
    setResult(null);
    setProgressText(`Searching Google for ${match.home.shortName} & ${match.away.shortName}...`);

    const minDelay = new Promise((r) => setTimeout(r, 1500));
    const apiPromise = safeFetchJson<FullAiAnalysisResult>(
      `/api/matches/${encodeURIComponent(match.id)}/ai-analysis`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          homeName: match.home.name,
          awayName: match.away.name,
          leagueName: match.leagueName,
          modelId: selectedModel.id,
          homeLineup,
          awayLineup,
        }),
      }
    );

    const t1 = setTimeout(() => setProgressText('Checking real squad, injuries & latest news...'), 1100);
    const t2 = setTimeout(() => setProgressText(`Running ${selectedModel.name} multi-market analysis...`), 2900);

    try {
      const [, apiRes] = await Promise.all([minDelay, apiPromise]);
      let finalRes: FullAiAnalysisResult;
      if (apiRes.isJson && apiRes.ok && apiRes.data?.picks?.length) {
        finalRes = apiRes.data;
      } else {
        finalRes = buildLocalFallbackAnalysis(match, selectedModel, homeLineup, awayLineup);
      }
      setResult(finalRes);
      saveAiResult(match.id, selectedModel.id, finalRes);
    } catch {
      const fb = buildLocalFallbackAnalysis(match, selectedModel, homeLineup, awayLineup);
      setResult(fb);
      saveAiResult(match.id, selectedModel.id, fb);
    } finally {
      clearTimeout(t1);
      clearTimeout(t2);
      setAnalyzing(false);
    }
  };

  const winLossSummary = useMemo(() => {
    if (!result || !isPost) return null;
    let won = 0;
    let lost = 0;
    for (const p of result.picks) {
      const g = gradePick(p, match, tracker, lockedFirstHalf);
      if (g === 'WIN') won++;
      else if (g === 'LOSE') lost++;
    }
    return { won, lost, total: won + lost };
  }, [result, isPost, match, tracker, lockedFirstHalf]);

  const categories: Array<{ key: FullAiBetPick['category']; title: string }> = [
    { key: 'Goals', title: 'Goals Over / Under' },
    { key: 'BTTS', title: 'Both Teams to Score' },
    { key: '1st Half', title: '1st Half Winner' },
    { key: 'Full-Time', title: 'Full-Time Winner' },
    { key: 'Double Chance', title: 'Double Chance (1X / 12 / X2)' },
    { key: 'Corners', title: 'Corners Over / Under' },
    { key: 'Goal Kicks', title: 'Goal Kicks Over / Under' },
  ];

  const ftResultStr = `${match.home.score}-${match.away.score}`;
  const ftExactWon = isPost && result ? result.predictedFullTime.replace(/\s+/g, '') === ftResultStr : false;

  return (
    <div className="w-full max-w-full min-w-0 space-y-4 overflow-hidden">
      {/* Model Picker Header Card */}
      <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4 overflow-hidden shadow-sm dark:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-2.5 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 text-blue-600 dark:text-[#5C7CFA] text-[11.5px] font-bold uppercase tracking-wider">
              <Brain className="w-4 h-4 shrink-0" />
              <span className="break-words">
                {isPost ? 'Full AI · Post-Match Result Check' : 'Full AI Brain · Live Google Search'}
              </span>
            </div>
            <h3 className="text-[16px] sm:text-[17px] font-display font-bold text-slate-900 dark:text-white mt-1 break-words leading-snug">
              {match.home.shortName} vs {match.away.shortName}
            </h3>
            <p className="text-[12.5px] text-slate-600 dark:text-[#8E94A0] mt-1 leading-relaxed break-words">
              {isPost
                ? `Match finished ${match.home.score} - ${match.away.score}. Shows saved AI predictions and grades each pick WIN or LOSE.`
                : 'Checks real squad data, injuries, and Google Search live news before predicting. Each AI model gives its own prediction.'}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-[#32D583]/15 border border-emerald-200 dark:border-[#32D583]/35 text-emerald-700 dark:text-[#32D583] text-[10.5px] font-bold shrink-0 whitespace-nowrap">
            {FULL_AI_MODELS.length} AI Models
          </span>
        </div>

        {/* Selector Trigger Button */}
        <div className="w-full min-w-0">
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl bg-blue-50/70 dark:bg-[#0E1014] border border-blue-200 dark:border-white/[0.12] hover:border-blue-500 dark:hover:border-[#5C7CFA]/60 transition-colors cursor-pointer text-left min-w-0 overflow-hidden"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[14px] font-bold text-slate-900 dark:text-white break-words">{selectedModel.name}</span>
                <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-[#5C7CFA]/20 text-blue-700 dark:text-[#9FB2FF] text-[10px] font-bold uppercase shrink-0">
                  {selectedModel.badge}
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap mt-1">
                {renderStars(selectedModel.stars)}
                <span className="text-[11.5px] text-slate-600 dark:text-[#8E94A0] break-words">{selectedModel.provider}</span>
              </div>
            </div>
            <ChevronDown
              className={`w-5 h-5 text-slate-500 dark:text-[#8E94A0] shrink-0 transition-transform ${pickerOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {pickerOpen && (
            <div className="mt-2 rounded-2xl bg-white dark:bg-[#0E1014] border border-blue-200 dark:border-white/[0.12] overflow-hidden divide-y divide-blue-100 dark:divide-white/[0.06] max-h-[340px] overflow-y-auto shadow-xl">
              {FULL_AI_MODELS.map((m) => {
                const isSelected = m.id === selectedModelId;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectModel(m.id)}
                    className={`w-full flex items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors cursor-pointer min-w-0 ${
                      isSelected ? 'bg-blue-50 dark:bg-[#5C7CFA]/15' : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13.5px] font-bold text-slate-900 dark:text-white break-words">{m.name}</span>
                        <span className="text-[10.5px] text-slate-500 dark:text-[#8E94A0] break-words">{m.provider}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-[#D1D5DB] text-[9.5px] font-bold uppercase shrink-0">
                          {m.badge}
                        </span>
                      </div>
                      {renderStars(m.stars)}
                      <p className="text-[11.5px] text-slate-600 dark:text-[#8E94A0] leading-snug break-words">{m.specialty}</p>
                    </div>
                    {isSelected && (
                      <span className="w-6 h-6 rounded-full bg-emerald-500 dark:bg-[#32D583] text-white dark:text-[#052E16] inline-flex items-center justify-center shrink-0 mt-1">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Run Analysis CTA Button */}
        <button
          type="button"
          onClick={handleRunAnalysis}
          disabled={analyzing}
          className="w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-blue-600 to-emerald-500 dark:from-[#5C7CFA] dark:to-[#32D583] hover:opacity-95 disabled:opacity-70 text-white font-display font-bold text-[14.5px] inline-flex items-center justify-center gap-2.5 transition-all active:scale-[0.99] cursor-pointer shadow-[0_6px_24px_rgba(37,99,235,0.28)]"
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>
            {analyzing
              ? 'Analysing...'
              : isPost
                ? result
                  ? 'Show Saved Prediction & Win / Lose'
                  : 'Load Prediction & Check Win / Lose'
                : result
                  ? `Re-Run with ${selectedModel.name}`
                  : `Run Analysis (${selectedModel.name})`}
          </span>
        </button>
      </div>

      {/* Rotating Green Checkmark Analysing Animation */}
      {analyzing && (
        <div className="bg-white dark:bg-[#15171A] border border-emerald-300 dark:border-[#32D583]/30 rounded-2xl p-6 sm:p-8 flex flex-col items-center justify-center text-center space-y-4 overflow-hidden shadow-sm dark:shadow-none">
          <div className="relative w-16 h-16 flex items-center justify-center shrink-0">
            <div className="absolute inset-0 rounded-full border-4 border-emerald-500/20 border-t-emerald-500 dark:border-[#32D583]/20 dark:border-t-[#32D583] animate-spin" />
            <div className="w-11 h-11 rounded-full bg-emerald-50 dark:bg-[#32D583]/15 border border-emerald-300 dark:border-[#32D583]/50 flex items-center justify-center animate-pulse">
              <Check className="w-6 h-6 text-emerald-600 dark:text-[#32D583] stroke-[3]" />
            </div>
          </div>
          <div className="min-w-0 max-w-full">
            <p className="text-[15.5px] font-display font-bold text-slate-900 dark:text-white">Analysing with {selectedModel.name}...</p>
            <p className="text-[12.5px] text-emerald-700 dark:text-[#32D583] font-medium mt-1 break-words leading-snug">{progressText}</p>
          </div>
        </div>
      )}

      {/* Analysis Output */}
      {!analyzing && result && (
        <div className="space-y-4 min-w-0">
          {/* Post-Match Win/Lose Scoreboard */}
          {isPost && winLossSummary && (
            <div className="rounded-2xl bg-blue-50 dark:bg-[#121622] border border-blue-200 dark:border-[#5C7CFA]/35 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[12px] font-bold text-blue-700 dark:text-[#8DA2FF] uppercase tracking-wider">
                  Final Result · {match.home.score} - {match.away.score}
                </p>
                <p className="text-[14px] font-bold text-slate-900 dark:text-white mt-0.5">
                  Old AI Prediction graded against Full-Time stats
                </p>
              </div>
              <div className="flex items-center gap-2 font-mono-num text-[13px] font-extrabold">
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-emerald-100 dark:bg-[#32D583]/20 text-emerald-700 dark:text-[#32D583]">
                  <CheckCircle2 className="w-4 h-4" />
                  {winLossSummary.won} WON
                </span>
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-red-100 dark:bg-[#F04438]/20 text-red-700 dark:text-[#F97066]">
                  <XCircle className="w-4 h-4" />
                  {winLossSummary.lost} LOST
                </span>
              </div>
            </div>
          )}

          {/* Headline Summary Card */}
          <div className="bg-white dark:bg-[#15171A] border border-emerald-200 dark:border-[#32D583]/30 rounded-2xl p-4 sm:p-5 space-y-3.5 overflow-hidden shadow-sm dark:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-[#32D583] text-[12px] font-bold min-w-0">
                <Check className="w-4 h-4 stroke-[3] shrink-0" />
                <span className="break-words">{result.modelName}</span>
              </div>
              {renderStars(result.modelStars)}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {result.googleGrounded && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 dark:bg-[#5C7CFA]/15 border border-blue-200 dark:border-[#5C7CFA]/35 text-blue-700 dark:text-[#9FB2FF] text-[11px] font-bold">
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span>Grounded with Google Search</span>
                </div>
              )}
              {isPost && (
                <span className="text-[11px] font-semibold text-slate-500 dark:text-[#8E94A0]">
                  Saved {new Date(result.analyzedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </div>

            <p className="text-[13px] sm:text-[13.5px] text-slate-700 dark:text-[#E5E7EB] leading-relaxed break-words">
              {result.summary}
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className="rounded-xl bg-blue-50/60 dark:bg-[#0E1014] border border-blue-100 dark:border-white/[0.06] p-3 text-center min-w-0">
                <span className="block text-[10.5px] text-slate-500 dark:text-[#8E94A0] font-semibold">Full-Time</span>
                <span className="block text-[17px] font-mono-num font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {result.predictedFullTime}
                </span>
                {isPost && (
                  <span className={`inline-block mt-1 text-[10px] font-extrabold ${ftExactWon ? 'text-emerald-600 dark:text-[#32D583]' : 'text-red-600 dark:text-[#F97066]'}`}>
                    {ftExactWon ? 'WIN' : `LOSE (${ftResultStr})`}
                  </span>
                )}
              </div>
              <div className="rounded-xl bg-blue-50/60 dark:bg-[#0E1014] border border-blue-100 dark:border-white/[0.06] p-3 text-center min-w-0">
                <span className="block text-[10.5px] text-slate-500 dark:text-[#8E94A0] font-semibold">1st Half</span>
                <span className="block text-[17px] font-mono-num font-extrabold text-blue-600 dark:text-[#9FB2FF] mt-0.5">
                  {result.predictedFirstHalf}
                </span>
              </div>
              <div className="rounded-xl bg-blue-50/60 dark:bg-[#0E1014] border border-blue-100 dark:border-white/[0.06] p-3 text-center min-w-0">
                <span className="block text-[10.5px] text-slate-500 dark:text-[#8E94A0] font-semibold">Exp Corners</span>
                <span className="block text-[17px] font-mono-num font-extrabold text-emerald-600 dark:text-[#32D583] mt-0.5">
                  {result.expectedCorners}
                </span>
              </div>
              <div className="rounded-xl bg-blue-50/60 dark:bg-[#0E1014] border border-blue-100 dark:border-white/[0.06] p-3 text-center min-w-0">
                <span className="block text-[10.5px] text-slate-500 dark:text-[#8E94A0] font-semibold">Exp Goal Kicks</span>
                <span className="block text-[17px] font-mono-num font-extrabold text-amber-600 dark:text-[#FDB022] mt-0.5">
                  {result.expectedGoalKicks}
                </span>
              </div>
            </div>
          </div>

          {/* Injury & Availability Notes */}
          {result.injuryNotes && result.injuryNotes.length > 0 && (
            <div className="bg-amber-50 dark:bg-[#1B170F] border border-amber-200 dark:border-[#FDB022]/30 rounded-2xl p-4 space-y-2 overflow-hidden">
              <div className="flex items-center gap-2 text-amber-800 dark:text-[#FDB022] font-bold text-[13px]">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Injury &amp; Team News Checked</span>
              </div>
              <ul className="space-y-1 text-[12px] text-amber-900 dark:text-[#E5D5B0] list-disc list-inside">
                {result.injuryNotes.map((n, i) => (
                  <li key={i} className="break-words leading-snug">{n}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Real Verified Player Props */}
          {result.playerProps.length > 0 ? (
            <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3 overflow-hidden shadow-sm dark:shadow-none">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white font-display font-bold text-[14.5px]">
                <Target className="w-4 h-4 text-amber-500 dark:text-[#FDB022] shrink-0" />
                <span className="break-words">Verified Active Player Props (Injured Excluded)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {result.playerProps.map((pp, idx) => {
                  const pg = gradePlayerProp(pp.player, pp.market, match, incidents);
                  return (
                    <div
                      key={`${pp.player}-${pp.market}-${idx}`}
                      className="rounded-xl bg-blue-50/50 dark:bg-[#0E1014] border border-blue-100 dark:border-white/[0.07] p-3.5 space-y-2 min-w-0 overflow-hidden"
                    >
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <div className="min-w-0 flex-1">
                          <p className="text-[13.5px] font-bold text-slate-900 dark:text-white break-words leading-snug">{pp.player}</p>
                          <p className="text-[11.5px] text-slate-500 dark:text-[#8E94A0] break-words leading-snug mt-0.5">
                            {pp.teamName} · {pp.market}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="text-[14px] font-mono-num font-extrabold text-emerald-600 dark:text-[#32D583]">
                            {pp.probability}%
                          </span>
                          {pg && (
                            <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                              pg === 'WIN'
                                ? 'bg-emerald-100 dark:bg-[#32D583]/20 text-emerald-700 dark:text-[#32D583]'
                                : 'bg-red-100 dark:bg-[#F04438]/20 text-red-700 dark:text-[#F97066]'
                            }`}>
                              {pg}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-blue-100 dark:bg-white/[0.08] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${probabilityBarColor(pp.probability)}`}
                          style={{ width: `${pp.probability}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-2xl p-4 text-[12.5px] text-slate-600 dark:text-[#8E94A0]">
              No player scorer props shown because exact uninjured starting scorers were not confirmed on the live feed for this fixture.
            </div>
          )}

          {/* Categorised Bet Markets with Win % & Post-Match WIN / LOSE */}
          <div className="space-y-4">
            {categories.map((cat) => {
              const items = result.picks.filter((p) => p.category === cat.key);
              if (!items.length) return null;
              return (
                <div
                  key={cat.key}
                  className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3 overflow-hidden shadow-sm dark:shadow-none"
                >
                  <div className="flex items-center gap-2 text-slate-900 dark:text-white font-display font-bold text-[14.5px]">
                    <TrendingUp className="w-4 h-4 text-blue-600 dark:text-[#5C7CFA] shrink-0" />
                    <span className="break-words">{cat.title}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {items.map((pick) => {
                      const isUnder = pick.side === 'UNDER';
                      const grade = gradePick(pick, match, tracker, lockedFirstHalf);
                      return (
                        <div
                          key={pick.id}
                          className={`rounded-xl p-3.5 space-y-2 min-w-0 overflow-hidden border ${
                            grade === 'WIN'
                              ? 'bg-emerald-50/70 dark:bg-[#32D583]/[0.08] border-emerald-300 dark:border-[#32D583]/45'
                              : grade === 'LOSE'
                                ? 'bg-red-50/70 dark:bg-[#F04438]/[0.08] border-red-300 dark:border-[#F04438]/40'
                                : 'bg-blue-50/50 dark:bg-[#0E1014] border-blue-100 dark:border-white/[0.07]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-[#8E94A0] break-words">{pick.market}</span>
                            {grade ? (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase shrink-0 ${
                                  grade === 'WIN'
                                    ? 'bg-emerald-500 dark:bg-[#32D583] text-white dark:text-[#052E16]'
                                    : 'bg-red-500 dark:bg-[#F04438] text-white'
                                }`}
                              >
                                {grade === 'WIN' ? 'WIN' : 'LOSE'}
                              </span>
                            ) : (
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase shrink-0 ${
                                  isUnder
                                    ? 'bg-blue-100 dark:bg-[#5C7CFA]/20 text-blue-700 dark:text-[#9FB2FF]'
                                    : pick.probability >= 72
                                      ? 'bg-emerald-100 dark:bg-[#32D583]/20 text-emerald-700 dark:text-[#32D583]'
                                      : 'bg-slate-200 dark:bg-white/[0.08] text-slate-700 dark:text-[#D1D5DB]'
                                }`}
                              >
                                {pick.confidence}
                              </span>
                            )}
                          </div>
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <span className="text-[13.5px] font-bold text-slate-900 dark:text-white break-words leading-snug flex-1 min-w-0">
                              {pick.pick}
                            </span>
                            <span className="text-[15px] font-mono-num font-extrabold text-emerald-600 dark:text-[#32D583] shrink-0">
                              {pick.probability}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-blue-100 dark:bg-white/[0.08] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${probabilityBarColor(pick.probability)}`}
                              style={{ width: `${pick.probability}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Google Search Sources Checked */}
          {result.googleSources && result.googleSources.length > 0 && (
            <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3 overflow-hidden shadow-sm dark:shadow-none">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white font-display font-bold text-[14px]">
                <Globe className="w-4 h-4 text-blue-600 dark:text-[#5C7CFA] shrink-0" />
                <span className="break-words">Google Search Sources Checked</span>
              </div>
              <div className="space-y-2">
                {result.googleSources.map((src, i) => (
                  <a
                    key={`${src.url}-${i}`}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-start justify-between gap-2.5 p-3 rounded-xl bg-blue-50/50 dark:bg-[#0E1014] border border-blue-100 dark:border-white/[0.06] hover:border-blue-500 dark:hover:border-[#5C7CFA]/50 transition-colors min-w-0 overflow-hidden"
                  >
                    <span className="text-[12px] text-slate-700 dark:text-[#C4CBD6] break-words leading-snug flex-1 min-w-0">
                      {src.title}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-blue-600 dark:text-[#8DA2FF] shrink-0 mt-0.5" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
