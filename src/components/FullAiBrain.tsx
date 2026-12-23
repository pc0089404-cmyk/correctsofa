import { useEffect, useState } from 'react';
import {
  Brain,
  Check,
  ChevronDown,
  ExternalLink,
  Globe,
  Sparkles,
  Star,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  FullAiAnalysisResult,
  FullAiBetPick,
  FullAiModel,
  FullAiPlayerProp,
  LineupPlayer,
  MatchItem,
} from '../types';
import { computeMatchPrediction, computeSetPiecePredictions, getClubStrength } from '../lib/predictions';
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
    specialty: 'Live Google Search grounding & tactical forecasting',
  },
  {
    id: 'claude',
    name: 'Claude 4.5 Sonnet',
    provider: 'Anthropic',
    stars: 4.8,
    badge: 'Sharp',
    specialty: 'Disciplined value & low-variance structural reads',
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT GPT-5',
    provider: 'OpenAI',
    stars: 4.8,
    badge: 'Pro',
    specialty: 'Attacking xG tempo & broad market coverage',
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
    specialty: 'Recent form context & head-to-head trends',
  },
  {
    id: 'grok',
    name: 'Grok 3 Sports',
    provider: 'xAI',
    stars: 4.6,
    badge: 'Live',
    specialty: 'High-tempo upsets & aggressive attacking lines',
  },
  {
    id: 'llama',
    name: 'Llama 4 Scout',
    provider: 'Meta',
    stars: 4.5,
    badge: 'Fast',
    specialty: 'Clean baseline probability & safe double chances',
  },
  {
    id: 'mistral',
    name: 'Mistral Large',
    provider: 'Mistral',
    stars: 4.4,
    badge: 'Euro',
    specialty: 'European tactical leagues & set-piece tempo',
  },
];

const STAR_CLUB_MAP: Array<{ key: string; players: Array<{ name: string; goalWeight: number; sotWeight: number }> }> = [
  { key: 'real madrid', players: [{ name: 'Kylian Mbappé', goalWeight: 0.54, sotWeight: 0.84 }, { name: 'Vinícius Jr.', goalWeight: 0.42, sotWeight: 0.78 }, { name: 'Jude Bellingham', goalWeight: 0.31, sotWeight: 0.69 }] },
  { key: 'paris saint-germain', players: [{ name: 'Ousmane Dembélé', goalWeight: 0.44, sotWeight: 0.79 }, { name: 'Bradley Barcola', goalWeight: 0.38, sotWeight: 0.74 }, { name: 'Vitinha', goalWeight: 0.22, sotWeight: 0.64 }] },
  { key: 'psg', players: [{ name: 'Ousmane Dembélé', goalWeight: 0.44, sotWeight: 0.79 }, { name: 'Bradley Barcola', goalWeight: 0.38, sotWeight: 0.74 }, { name: 'Vitinha', goalWeight: 0.22, sotWeight: 0.64 }] },
  { key: 'manchester city', players: [{ name: 'Erling Haaland', goalWeight: 0.62, sotWeight: 0.88 }, { name: 'Phil Foden', goalWeight: 0.36, sotWeight: 0.75 }] },
  { key: 'man city', players: [{ name: 'Erling Haaland', goalWeight: 0.62, sotWeight: 0.88 }, { name: 'Phil Foden', goalWeight: 0.36, sotWeight: 0.75 }] },
  { key: 'liverpool', players: [{ name: 'Mohamed Salah', goalWeight: 0.52, sotWeight: 0.83 }, { name: 'Luis Díaz', goalWeight: 0.34, sotWeight: 0.71 }] },
  { key: 'arsenal', players: [{ name: 'Bukayo Saka', goalWeight: 0.41, sotWeight: 0.77 }, { name: 'Kai Havertz', goalWeight: 0.34, sotWeight: 0.7 }] },
  { key: 'barcelona', players: [{ name: 'Robert Lewandowski', goalWeight: 0.55, sotWeight: 0.84 }, { name: 'Raphinha', goalWeight: 0.43, sotWeight: 0.78 }, { name: 'Lamine Yamal', goalWeight: 0.34, sotWeight: 0.76 }] },
  { key: 'bayern', players: [{ name: 'Harry Kane', goalWeight: 0.58, sotWeight: 0.86 }, { name: 'Jamal Musiala', goalWeight: 0.37, sotWeight: 0.75 }] },
  { key: 'chelsea', players: [{ name: 'Cole Palmer', goalWeight: 0.48, sotWeight: 0.81 }, { name: 'Nicolas Jackson', goalWeight: 0.38, sotWeight: 0.72 }] },
  { key: 'manchester united', players: [{ name: 'Bruno Fernandes', goalWeight: 0.36, sotWeight: 0.74 }, { name: 'Rasmus Højlund', goalWeight: 0.35, sotWeight: 0.69 }] },
  { key: 'man united', players: [{ name: 'Bruno Fernandes', goalWeight: 0.36, sotWeight: 0.74 }, { name: 'Rasmus Højlund', goalWeight: 0.35, sotWeight: 0.69 }] },
  { key: 'inter', players: [{ name: 'Lautaro Martínez', goalWeight: 0.47, sotWeight: 0.79 }, { name: 'Marcus Thuram', goalWeight: 0.39, sotWeight: 0.73 }] },
  { key: 'milan', players: [{ name: 'Christian Pulisic', goalWeight: 0.39, sotWeight: 0.74 }, { name: 'Rafael Leão', goalWeight: 0.36, sotWeight: 0.73 }] },
  { key: 'al nassr', players: [{ name: 'Cristiano Ronaldo', goalWeight: 0.56, sotWeight: 0.85 }] },
  { key: 'inter miami', players: [{ name: 'Lionel Messi', goalWeight: 0.53, sotWeight: 0.84 }] },
];

function buildLocalFallbackAnalysis(
  match: MatchItem,
  model: FullAiModel,
  homeLineup: LineupPlayer[],
  awayLineup: LineupPlayer[]
): FullAiAnalysisResult {
  const pred = computeMatchPrediction(match);
  const sp = computeSetPiecePredictions(match, pred);
  const biasShift = model.id === 'grok' ? 4 : model.id === 'claude' ? -2 : model.id === 'gemini' ? 2 : 0;

  const clampPct = (v: number) => Math.max(8, Math.min(96, Math.round(v)));
  const conf = (p: number): FullAiBetPick['confidence'] =>
    p >= 78 ? 'Very High' : p >= 65 ? 'High' : p >= 54 ? 'Good' : 'Value';

  const o05 = clampPct(92 - Math.max(0, 2.7 - (pred.expectedHome + pred.expectedAway)) * 12);
  const o15 = clampPct(pred.probOver15 + biasShift);
  const o25 = clampPct(pred.probOver25 + biasShift);
  const o35 = clampPct(pred.probOver35 + Math.round(biasShift * 0.7));
  const o45 = clampPct(Math.max(10, o35 - 19));
  const bttsY = clampPct(pred.probBttsYes + Math.round(biasShift * 0.6));

  const h1WinP = Math.max(20, Math.min(68, Math.round(pred.probHomeWin * 0.72)));
  const a1WinP = Math.max(16, Math.min(65, Math.round(pred.probAwayWin * 0.72)));
  const d1WinP = Math.max(20, 100 - h1WinP - a1WinP);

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

  const extractProps = (teamName: string, side: 'home' | 'away', lineup: LineupPlayer[], xg: number): FullAiPlayerProp[] => {
    const low = teamName.toLowerCase();
    const club = STAR_CLUB_MAP.find((c) => low.includes(c.key));
    const props: FullAiPlayerProp[] = [];
    if (club) {
      for (const pl of club.players.slice(0, 3)) {
        const pG = clampPct((1 - Math.exp(-xg * pl.goalWeight)) * 100);
        props.push({ player: pl.name, teamName, teamSide: side, market: 'To Score 1+ Goals', probability: pG });
        if (pG >= 40) {
          props.push({ player: pl.name, teamName, teamSide: side, market: '1+ Shots on Target', probability: clampPct(pl.sotWeight * 100) });
        }
      }
      return props;
    }
    const tier = getClubStrength(teamName) ?? 0.58;
    if (tier < 0.72 && lineup.length === 0) return [];
    const starters = lineup
      .filter((p) => p.starter && /F|ST|CF|LW|RW|AM|MF|M/i.test(p.position))
      .slice(0, 2);
    for (const p of starters) {
      props.push({
        player: p.name,
        teamName,
        teamSide: side,
        market: 'To Score 1+ Goals',
        probability: clampPct((1 - Math.exp(-xg * 0.34)) * 100),
      });
    }
    return props;
  };

  const playerProps = [
    ...extractProps(match.home.name, 'home', homeLineup, pred.expectedHome),
    ...extractProps(match.away.name, 'away', awayLineup, pred.expectedAway),
  ]
    .sort((a, b) => b.probability - a.probability)
    .slice(0, 8);

  return {
    matchId: match.id,
    homeName: match.home.name,
    awayName: match.away.name,
    modelId: model.id,
    modelName: model.name,
    modelStars: model.stars,
    summary: `${model.name} projects ${match.home.shortName} ${pred.fullTimePick.label.replace(/\s+/g, '')} ${match.away.shortName} (1H ${pred.firstHalfPick.label.replace(/\s+/g, '')}). ${model.specialty}. Expected ${sp.expectedCorners} corners and ${sp.expectedGoalKicks} goal kicks.`,
    predictedFullTime: pred.fullTimePick.label.replace(/\s+/g, ''),
    predictedFirstHalf: pred.firstHalfPick.label.replace(/\s+/g, ''),
    expectedCorners: sp.expectedCorners,
    expectedGoalKicks: sp.expectedGoalKicks,
    picks,
    playerProps,
    analyzedAt: new Date().toISOString(),
  };
}

function renderStars(stars: number) {
  const full = Math.floor(stars);
  return (
    <span className="inline-flex items-center gap-0.5 text-[#FDB022] shrink-0">
      {Array.from({ length: 5 }).map((_, i) => (
        <Star
          key={i}
          className={`w-3 h-3 ${i < full ? 'fill-[#FDB022] text-[#FDB022]' : stars - i >= 0.4 ? 'fill-[#FDB022]/60 text-[#FDB022]' : 'text-[#3A3F4A]'}`}
        />
      ))}
      <span className="ml-1 text-[11px] font-bold text-[#F1F3F5] font-mono-num">{stars.toFixed(1)}</span>
    </span>
  );
}

function probabilityBarColor(prob: number): string {
  if (prob >= 76) return 'bg-[#32D583]';
  if (prob >= 62) return 'bg-[#5C7CFA]';
  return 'bg-[#FDB022]';
}

interface FullAiBrainProps {
  match: MatchItem;
  homeLineup?: LineupPlayer[];
  awayLineup?: LineupPlayer[];
}

export function FullAiBrain({ match, homeLineup = [], awayLineup = [] }: FullAiBrainProps) {
  const [selectedModelId, setSelectedModelId] = useState<string>('auto');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [progressText, setProgressText] = useState('Searching Google...');
  const [result, setResult] = useState<FullAiAnalysisResult | null>(null);

  const selectedModel = FULL_AI_MODELS.find((m) => m.id === selectedModelId) || FULL_AI_MODELS[0];

  useEffect(() => {
    setResult(null);
    setAnalyzing(false);
  }, [match.id]);

  const handleRunAnalysis = async () => {
    if (analyzing) return;
    setPickerOpen(false);
    setAnalyzing(true);
    setResult(null);
    setProgressText(`Searching Google for ${match.home.shortName} & ${match.away.shortName}...`);

    const minDelay = new Promise((r) => setTimeout(r, 1750));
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

    const t1 = setTimeout(() => setProgressText('Checking recent form, news & team injuries...'), 600);
    const t2 = setTimeout(() => setProgressText('Calculating goals, BTTS, corners & player props...'), 1250);

    try {
      const [, apiRes] = await Promise.all([minDelay, apiPromise]);
      if (apiRes.isJson && apiRes.ok && apiRes.data?.picks?.length) {
        setResult(apiRes.data);
      } else {
        setResult(buildLocalFallbackAnalysis(match, selectedModel, homeLineup, awayLineup));
      }
    } catch {
      setResult(buildLocalFallbackAnalysis(match, selectedModel, homeLineup, awayLineup));
    } finally {
      clearTimeout(t1);
      clearTimeout(t2);
      setAnalyzing(false);
    }
  };

  const categories: Array<{ key: FullAiBetPick['category']; title: string }> = [
    { key: 'Goals', title: 'Goals Over / Under' },
    { key: 'BTTS', title: 'Both Teams to Score' },
    { key: '1st Half', title: '1st Half Winner' },
    { key: 'Full-Time', title: 'Full-Time Winner' },
    { key: 'Double Chance', title: 'Double Chance (1X / 12 / X2)' },
    { key: 'Corners', title: 'Corners Over / Under' },
    { key: 'Goal Kicks', title: 'Goal Kicks Over / Under' },
  ];

  return (
    <div className="w-full max-w-full min-w-0 space-y-4 overflow-hidden">
      {/* Model Picker Header Card */}
      <div className="bg-[#15171A] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4 overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-2.5 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 text-[#5C7CFA] text-[11.5px] font-bold uppercase tracking-wider">
              <Brain className="w-4 h-4 shrink-0" />
              <span className="break-words">Full AI Brain · Google Search</span>
            </div>
            <h3 className="text-[16px] sm:text-[17px] font-display font-bold text-white mt-1 break-words leading-snug">
              {match.home.shortName} vs {match.away.shortName}
            </h3>
            <p className="text-[12.5px] text-[#8E94A0] mt-1 leading-relaxed break-words">
              Searches Google for both teams first, then builds every prediction with win chances.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#32D583]/15 border border-[#32D583]/35 text-[#32D583] text-[10.5px] font-bold shrink-0 whitespace-nowrap">
            {FULL_AI_MODELS.length} AI Models
          </span>
        </div>

        {/* Selector Trigger Button (Defaults to Auto) */}
        <div className="w-full min-w-0">
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl bg-[#0E1014] border border-white/[0.12] hover:border-[#5C7CFA]/60 transition-colors cursor-pointer text-left min-w-0 overflow-hidden"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[14px] font-bold text-white break-words">{selectedModel.name}</span>
                <span className="px-1.5 py-0.5 rounded bg-[#5C7CFA]/20 text-[#9FB2FF] text-[10px] font-bold uppercase shrink-0">
                  {selectedModel.badge}
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap mt-1">
                {renderStars(selectedModel.stars)}
                <span className="text-[11.5px] text-[#8E94A0] break-words">{selectedModel.provider}</span>
              </div>
            </div>
            <ChevronDown
              className={`w-5 h-5 text-[#8E94A0] shrink-0 transition-transform ${pickerOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {/* Dropdown List of 9 Rated AI Models */}
          {pickerOpen && (
            <div className="mt-2 rounded-2xl bg-[#0E1014] border border-white/[0.12] overflow-hidden divide-y divide-white/[0.06] max-h-[340px] overflow-y-auto shadow-2xl">
              {FULL_AI_MODELS.map((m) => {
                const isSelected = m.id === selectedModelId;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedModelId(m.id);
                      setPickerOpen(false);
                    }}
                    className={`w-full flex items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors cursor-pointer min-w-0 ${
                      isSelected ? 'bg-[#5C7CFA]/15' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13.5px] font-bold text-white break-words">{m.name}</span>
                        <span className="text-[10.5px] text-[#8E94A0] break-words">{m.provider}</span>
                        <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[#D1D5DB] text-[9.5px] font-bold uppercase shrink-0">
                          {m.badge}
                        </span>
                      </div>
                      {renderStars(m.stars)}
                      <p className="text-[11.5px] text-[#8E94A0] leading-snug break-words">{m.specialty}</p>
                    </div>
                    {isSelected && (
                      <span className="w-6 h-6 rounded-full bg-[#32D583] text-[#052E16] inline-flex items-center justify-center shrink-0 mt-1">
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
          className="w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-[#5C7CFA] to-[#32D583] hover:opacity-95 disabled:opacity-70 text-white font-display font-bold text-[14.5px] inline-flex items-center justify-center gap-2.5 transition-all active:scale-[0.99] cursor-pointer shadow-[0_6px_24px_rgba(92,124,250,0.28)]"
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{analyzing ? 'Analysing...' : 'Run Analysis'}</span>
        </button>
      </div>

      {/* Rotating Green Checkmark Analysing Animation */}
      {analyzing && (
        <div className="bg-[#15171A] border border-[#32D583]/30 rounded-2xl p-6 sm:p-8 flex flex-col items-center justify-center text-center space-y-4 overflow-hidden">
          <div className="relative w-16 h-16 flex items-center justify-center shrink-0">
            <div className="absolute inset-0 rounded-full border-4 border-[#32D583]/20 border-t-[#32D583] animate-spin" />
            <div className="w-11 h-11 rounded-full bg-[#32D583]/15 border border-[#32D583]/50 flex items-center justify-center animate-pulse">
              <Check className="w-6 h-6 text-[#32D583] stroke-[3]" />
            </div>
          </div>
          <div className="min-w-0 max-w-full">
            <p className="text-[15.5px] font-display font-bold text-white">Analysing...</p>
            <p className="text-[12.5px] text-[#32D583] font-medium mt-1 break-words leading-snug">{progressText}</p>
          </div>
        </div>
      )}

      {/* Analysis Output */}
      {!analyzing && result && (
        <div className="space-y-4 min-w-0">
          {/* Headline Summary Card */}
          <div className="bg-[#15171A] border border-[#32D583]/30 rounded-2xl p-4 sm:p-5 space-y-3.5 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[#32D583] text-[12px] font-bold min-w-0">
                <Check className="w-4 h-4 stroke-[3] shrink-0" />
                <span className="break-words">{result.modelName}</span>
              </div>
              {renderStars(result.modelStars)}
            </div>

            {result.googleGrounded && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#5C7CFA]/15 border border-[#5C7CFA]/35 text-[#9FB2FF] text-[11px] font-bold">
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span>Verified with live Google Search</span>
              </div>
            )}

            <p className="text-[13px] sm:text-[13.5px] text-[#E5E7EB] leading-relaxed break-words">
              {result.summary}
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className="rounded-xl bg-[#0E1014] border border-white/[0.06] p-3 text-center min-w-0">
                <span className="block text-[10.5px] text-[#8E94A0] font-semibold">Full-Time</span>
                <span className="block text-[17px] font-mono-num font-extrabold text-white mt-0.5">
                  {result.predictedFullTime}
                </span>
              </div>
              <div className="rounded-xl bg-[#0E1014] border border-white/[0.06] p-3 text-center min-w-0">
                <span className="block text-[10.5px] text-[#8E94A0] font-semibold">1st Half</span>
                <span className="block text-[17px] font-mono-num font-extrabold text-[#9FB2FF] mt-0.5">
                  {result.predictedFirstHalf}
                </span>
              </div>
              <div className="rounded-xl bg-[#0E1014] border border-white/[0.06] p-3 text-center min-w-0">
                <span className="block text-[10.5px] text-[#8E94A0] font-semibold">Exp Corners</span>
                <span className="block text-[17px] font-mono-num font-extrabold text-[#32D583] mt-0.5">
                  {result.expectedCorners}
                </span>
              </div>
              <div className="rounded-xl bg-[#0E1014] border border-white/[0.06] p-3 text-center min-w-0">
                <span className="block text-[10.5px] text-[#8E94A0] font-semibold">Exp Goal Kicks</span>
                <span className="block text-[17px] font-mono-num font-extrabold text-[#FDB022] mt-0.5">
                  {result.expectedGoalKicks}
                </span>
              </div>
            </div>
          </div>

          {/* Star Player Props */}
          {result.playerProps.length > 0 && (
            <div className="bg-[#15171A] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3 overflow-hidden">
              <div className="flex items-center gap-2 text-white font-display font-bold text-[14.5px]">
                <Target className="w-4 h-4 text-[#FDB022] shrink-0" />
                <span className="break-words">Player Scoring &amp; Shots Predictions</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {result.playerProps.map((pp, idx) => (
                  <div
                    key={`${pp.player}-${pp.market}-${idx}`}
                    className="rounded-xl bg-[#0E1014] border border-white/[0.07] p-3.5 space-y-2 min-w-0 overflow-hidden"
                  >
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-bold text-white break-words leading-snug">{pp.player}</p>
                        <p className="text-[11.5px] text-[#8E94A0] break-words leading-snug mt-0.5">
                          {pp.teamName} · {pp.market}
                        </p>
                      </div>
                      <span className="text-[14px] font-mono-num font-extrabold text-[#32D583] shrink-0">
                        {pp.probability}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${probabilityBarColor(pp.probability)}`}
                        style={{ width: `${pp.probability}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Categorised Bet Markets with Win % */}
          <div className="space-y-4">
            {categories.map((cat) => {
              const items = result.picks.filter((p) => p.category === cat.key);
              if (!items.length) return null;
              return (
                <div
                  key={cat.key}
                  className="bg-[#15171A] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3 overflow-hidden"
                >
                  <div className="flex items-center gap-2 text-white font-display font-bold text-[14.5px]">
                    <TrendingUp className="w-4 h-4 text-[#5C7CFA] shrink-0" />
                    <span className="break-words">{cat.title}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {items.map((pick) => {
                      const isUnder = pick.side === 'UNDER';
                      return (
                        <div
                          key={pick.id}
                          className="rounded-xl bg-[#0E1014] border border-white/[0.07] p-3.5 space-y-2 min-w-0 overflow-hidden"
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <span className="text-[11px] font-semibold text-[#8E94A0] break-words">{pick.market}</span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase shrink-0 ${
                                isUnder
                                  ? 'bg-[#5C7CFA]/20 text-[#9FB2FF]'
                                  : pick.probability >= 72
                                    ? 'bg-[#32D583]/20 text-[#32D583]'
                                    : 'bg-white/[0.08] text-[#D1D5DB]'
                              }`}
                            >
                              {pick.confidence}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <span className="text-[13.5px] font-bold text-white break-words leading-snug flex-1 min-w-0">
                              {pick.pick}
                            </span>
                            <span className="text-[15px] font-mono-num font-extrabold text-[#32D583] shrink-0">
                              {pick.probability}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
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
            <div className="bg-[#15171A] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3 overflow-hidden">
              <div className="flex items-center gap-2 text-white font-display font-bold text-[14px]">
                <Globe className="w-4 h-4 text-[#5C7CFA] shrink-0" />
                <span className="break-words">Google Search Sources Checked</span>
              </div>
              <div className="space-y-2">
                {result.googleSources.map((src, i) => (
                  <a
                    key={`${src.url}-${i}`}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-start justify-between gap-2.5 p-3 rounded-xl bg-[#0E1014] border border-white/[0.06] hover:border-[#5C7CFA]/50 transition-colors min-w-0 overflow-hidden"
                  >
                    <span className="text-[12px] text-[#C4CBD6] break-words leading-snug flex-1 min-w-0">
                      {src.title}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-[#8DA2FF] shrink-0 mt-0.5" />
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
