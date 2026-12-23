import { ArrowLeft, Bookmark } from 'lucide-react';
import { MatchItem, MatchPrediction } from '../types';
import { TeamCrest } from './TeamCrest';

interface PredictionsHubViewProps {
  matches: MatchItem[];
  predictions: Record<string, MatchPrediction>;
  dateLabel: string;
  onBack: () => void;
  onSelectMatch: (matchId: string) => void;
  onSaveSlip: (match: MatchItem, pred: MatchPrediction) => void;
}

export function PredictionsHubView({
  matches,
  predictions,
  dateLabel,
  onBack,
  onSelectMatch,
  onSaveSlip,
}: PredictionsHubViewProps) {
  const activeMatches = matches.filter((m) => m.state !== 'post');
  const finishedMatches = matches.filter((m) => m.state === 'post');
  const sorted = [
    ...[...activeMatches].sort((a, b) => (predictions[b.id]?.confidence ?? 0) - (predictions[a.id]?.confidence ?? 0)),
    ...finishedMatches,
  ];

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-5 pb-32 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] text-[14px] font-bold text-slate-900 dark:text-white hover:border-blue-500 dark:hover:border-[#758EFF] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4.5 h-4.5" />
          <span>Back</span>
        </button>
        <span className="text-[13px] text-slate-600 dark:text-[#8E94A0] font-medium truncate">
          {dateLabel} · {sorted.length} games
        </span>
      </div>

      <div>
        <h1 className="text-[24px] font-display font-bold text-slate-900 dark:text-white tracking-tight">
          Top Predictions
        </h1>
        <p className="text-[14px] text-slate-600 dark:text-[#8E94A0] mt-1">
          Tap any match for full odds, 1H/2H picks &amp; web consensus
        </p>
      </div>

      {sorted.length === 0 ? (
        <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.06] rounded-3xl p-12 text-center text-[14.5px] text-slate-600 dark:text-[#8E94A0] shadow-sm">
          No scheduled matches available on this date.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {sorted.map((match) => {
            const pred = predictions[match.id];
            if (!pred) return null;
            const isLive = match.state === 'in';
            const isPost = match.state === 'post';
            const kickoff = new Date(match.date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();

            return (
              <div
                key={match.id}
                className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.06] rounded-3xl p-5 flex flex-col justify-between gap-4 hover:border-blue-500 dark:hover:border-[#758EFF]/50 transition-colors shadow-sm"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-[12.5px] text-slate-500 dark:text-[#8E94A0] mb-3.5">
                    <span className="truncate font-medium">{match.leagueName}</span>
                    <span className={`font-mono-num shrink-0 font-bold ${isLive ? 'text-red-600 dark:text-[#F04438]' : isPost ? 'text-slate-600 dark:text-[#B8BDC7]' : ''}`}>
                      {isLive ? `${match.displayClock || 'LIVE'}` : isPost ? 'FT' : kickoff}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectMatch(match.id)}
                    className="w-full text-left space-y-3 mb-4 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <TeamCrest src={match.home.logo} name={match.home.name} abbreviation={match.home.abbreviation} color={match.home.color} size="md" />
                        <span className="text-[15.5px] font-semibold text-slate-900 dark:text-white truncate">{match.home.shortName}</span>
                      </div>
                      {(isLive || isPost) && (
                        <span className="font-mono-num font-bold text-[17px] text-slate-900 dark:text-white">{match.home.score}</span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <TeamCrest src={match.away.logo} name={match.away.name} abbreviation={match.away.abbreviation} color={match.away.color} size="md" />
                        <span className="text-[15.5px] font-semibold text-slate-900 dark:text-white truncate">{match.away.shortName}</span>
                      </div>
                      {(isLive || isPost) && (
                        <span className="font-mono-num font-bold text-[17px] text-slate-900 dark:text-white">{match.away.score}</span>
                      )}
                    </div>
                  </button>

                  {!isPost ? (
                    <div className="grid grid-cols-3 gap-2.5 text-center font-mono-num mb-3">
                      <div className="rounded-2xl bg-blue-50 dark:bg-[#0B0C0E] border border-blue-100 dark:border-white/[0.06] py-2.5">
                        <div className="text-[11px] text-blue-600 dark:text-[#758EFF] font-sans font-bold">1H</div>
                        <div className="font-bold text-[15px] text-slate-900 dark:text-white mt-0.5">
                          {pred.firstHalfPick.home}-{pred.firstHalfPick.away}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-blue-50 dark:bg-[#0B0C0E] border border-blue-100 dark:border-white/[0.06] py-2.5">
                        <div className="text-[11px] text-emerald-600 dark:text-[#32D583] font-sans font-bold">2H</div>
                        <div className="font-bold text-[15px] text-slate-900 dark:text-white mt-0.5">
                          {pred.secondHalfPick.home}-{pred.secondHalfPick.away}
                        </div>
                      </div>
                      <div className="rounded-2xl py-2.5 border bg-blue-600 dark:bg-[#5C7CFA]/22 border-blue-600 dark:border-[#758EFF]/45">
                        <div className="text-[11px] text-blue-100 dark:text-[#8DA2FF] font-sans font-bold">FT Pick</div>
                        <div className="font-bold text-[15px] text-white mt-0.5">
                          {pred.fullTimePick.home}-{pred.fullTimePick.away}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl py-2.5 px-3 text-center text-[12px] font-semibold bg-blue-50 dark:bg-white/[0.04] text-slate-600 dark:text-[#98A0AD] border border-blue-100 dark:border-white/[0.07]">
                      Predictions closed · Final {match.home.score}-{match.away.score}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-blue-100 dark:border-white/[0.06] text-[12px]">
                  <span className="text-slate-600 dark:text-[#B8BDC7] font-mono-num truncate">
                    {isPost
                      ? 'Corners & Goal Kicks open'
                      : `${pred.ggNgPick} · DC ${pred.doubleChanceBest.code} · ${pred.confidence}%`}
                  </span>
                  {!isPost ? (
                    <button
                      type="button"
                      onClick={() => onSaveSlip(match, pred)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-50 dark:bg-white/[0.08] hover:bg-blue-100 dark:hover:bg-white/[0.15] border border-blue-200 dark:border-transparent text-[11.5px] font-bold text-blue-700 dark:text-white shrink-0 cursor-pointer"
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectMatch(match.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 text-[11.5px] font-bold text-emerald-700 dark:text-[#32D583] shrink-0 cursor-pointer"
                    >
                      <span>Corners</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
