import { ArrowLeft, Bookmark, Sparkles } from 'lucide-react';
import { MatchItem, MatchPrediction } from '../types';
import { getLiveHalfInfo } from '../lib/liveTime';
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
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-[#0D1322] border border-[#263354] text-[14px] font-bold text-white hover:border-[#5C7CFA] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4.5 h-4.5 text-[#22D3EE]" />
          <span>Back</span>
        </button>
        <span className="text-[13px] px-3 py-1 rounded-full bg-[#131C31] border border-[#263354] text-[#22D3EE] font-semibold truncate">
          {dateLabel} · {sorted.length} games
        </span>
      </div>

      <div className="rounded-3xl bg-gradient-to-r from-[#0F172A] via-[#131E3A] to-[#1A1635] border border-[#2D3B63] p-5 flex items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11.5px] font-extrabold uppercase tracking-wider text-[#34D399]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Locked Pre-Match Consensus</span>
          </div>
          <h1 className="text-[24px] font-display font-bold text-white tracking-tight mt-0.5">
            Top Predictions
          </h1>
          <p className="text-[13.5px] text-[#94A3B8] mt-1">
            Tap any match for full odds, 1H/2H picks &amp; 36-web consensus
          </p>
        </div>
      </div>

      {sorted.length === 0 ? (
        <div className="bg-[#0D1322] border border-[#263354] rounded-3xl p-12 text-center text-[14.5px] text-[#94A3B8]">
          No scheduled matches available on this date.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {sorted.map((match) => {
            const pred = predictions[match.id];
            if (!pred) return null;
            const isLive = match.state === 'in';
            const isPost = match.state === 'post';
            const liveInfo = getLiveHalfInfo(match);
            const kickoff = new Date(match.date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();

            const confBadgeClass =
              pred.confidence >= 75
                ? 'bg-[#10B981]/15 border-[#10B981]/35 text-[#34D399]'
                : pred.confidence >= 60
                  ? 'bg-[#06B6D4]/15 border-[#06B6D4]/35 text-[#22D3EE]'
                  : 'bg-[#F59E0B]/15 border-[#F59E0B]/35 text-[#FBBF24]';

            return (
              <div
                key={match.id}
                className="bg-[#0D1322] border border-[#263354] rounded-3xl p-5 flex flex-col justify-between gap-4 hover:border-[#5C7CFA]/60 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-[12px] text-[#94A3B8] mb-3.5">
                    <span className="truncate font-semibold text-[#CBD5E1]">{match.leagueName}</span>
                    {isLive ? (
                      <div className="flex items-center gap-1.5 shrink-0 font-mono-num">
                        <span className="px-2 py-0.5 rounded-full bg-[#F43F5E]/15 border border-[#F43F5E]/35 text-[#FDA4AF] font-extrabold text-[11px]">
                          {liveInfo.compactTimeLabel || match.displayClock || 'LIVE'}
                        </span>
                        {liveInfo.compactSubLabel && (
                          <span className="px-2 py-0.5 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-[#FCD34D] font-bold text-[10.5px]">
                            {liveInfo.compactSubLabel}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className={`font-mono-num shrink-0 font-bold ${isPost ? 'text-[#94A3B8]' : 'text-[#22D3EE]'}`}>
                        {isPost ? 'FT' : kickoff}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectMatch(match.id)}
                    className="w-full text-left space-y-3 mb-4 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <TeamCrest src={match.home.logo} name={match.home.name} abbreviation={match.home.abbreviation} color={match.home.color} size="md" />
                        <span className="text-[15.5px] font-semibold text-white truncate">{match.home.shortName}</span>
                      </div>
                      {(isLive || isPost) && (
                        <span className={`font-mono-num font-bold text-[17px] ${isLive ? 'text-[#FDA4AF]' : 'text-white'}`}>
                          {match.home.score}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <TeamCrest src={match.away.logo} name={match.away.name} abbreviation={match.away.abbreviation} color={match.away.color} size="md" />
                        <span className="text-[15.5px] font-semibold text-white truncate">{match.away.shortName}</span>
                      </div>
                      {(isLive || isPost) && (
                        <span className={`font-mono-num font-bold text-[17px] ${isLive ? 'text-[#FDA4AF]' : 'text-white'}`}>
                          {match.away.score}
                        </span>
                      )}
                    </div>
                  </button>

                  {!isPost ? (
                    <div className="grid grid-cols-3 gap-2.5 text-center font-mono-num mb-3">
                      <div className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/35 py-2.5">
                        <div className="text-[11px] text-[#34D399] font-sans font-bold">1H</div>
                        <div className="font-bold text-[15px] text-white mt-0.5">
                          {pred.firstHalfPick.home}-{pred.firstHalfPick.away}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/35 py-2.5">
                        <div className="text-[11px] text-[#FBBF24] font-sans font-bold">2H</div>
                        <div className="font-bold text-[15px] text-white mt-0.5">
                          {pred.secondHalfPick.home}-{pred.secondHalfPick.away}
                        </div>
                      </div>
                      <div className="rounded-2xl py-2.5 border bg-gradient-to-br from-[#4F6DF5] to-[#7C3AED] border-[#8B5CF6]/60 shadow-[0_6px_16px_rgba(92,124,250,0.28)]">
                        <div className="text-[11px] text-white/90 font-sans font-bold">FT Pick</div>
                        <div className="font-bold text-[15px] text-white mt-0.5">
                          {pred.fullTimePick.home}-{pred.fullTimePick.away}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl py-2.5 px-3 text-center text-[12px] font-semibold bg-[#131C31] text-[#CBD5E1] border border-[#263354]">
                      Predictions closed · Final {match.home.score}-{match.away.score}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#263354] text-[12px]">
                  {isPost ? (
                    <span className="text-[#22D3EE] font-semibold truncate">
                      Corners &amp; Goal Kicks open
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5 min-w-0 font-mono-num">
                      <span className="text-[#CBD5E1] font-semibold truncate">
                        {pred.ggNgPick} · {pred.doubleChanceBest.code}
                      </span>
                      <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-extrabold shrink-0 ${confBadgeClass}`}>
                        {pred.confidence}%
                      </span>
                    </div>
                  )}
                  {!isPost ? (
                    <button
                      type="button"
                      onClick={() => onSaveSlip(match, pred)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#141E36] hover:bg-gradient-to-r hover:from-[#4F6DF5] hover:to-[#7C3AED] border border-[#5C7CFA]/40 text-[11.5px] font-bold text-[#93B4FF] hover:text-white shrink-0 transition-colors cursor-pointer"
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectMatch(match.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#06B6D4]/15 hover:bg-[#06B6D4] border border-[#06B6D4]/40 text-[11.5px] font-bold text-[#22D3EE] hover:text-[#041D24] shrink-0 transition-colors cursor-pointer"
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

