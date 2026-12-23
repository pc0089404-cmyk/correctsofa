import { ArrowLeft, Bookmark, CheckCircle2, Clock, Trash2, XCircle } from 'lucide-react';
import { AppUser, MatchItem, SavedSlip } from '../types';

interface SlipsViewProps {
  user: AppUser | null;
  slips: SavedSlip[];
  matches?: MatchItem[];
  onBack: () => void;
  onDeleteSlip: (slipId: string) => void;
  onOpenAuth: () => void;
  onBrowseScores: () => void;
}

function normalizeScore(raw: string): string {
  return raw.replace(/\s+/g, '');
}

export function SlipsView({
  user,
  slips,
  matches = [],
  onBack,
  onDeleteSlip,
  onOpenAuth,
  onBrowseScores,
}: SlipsViewProps) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 pb-28 space-y-4">
      <div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 h-10 px-3.5 rounded-full bg-[#0B0E14] border border-[#5C7CFA]/25 text-[13px] font-bold text-white hover:border-[#5C7CFA] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 text-[#8DA2FF]" />
          <span>Back</span>
        </button>
      </div>

      {!user ? (
        <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl p-8 sm:p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-[#5C7CFA]/15 border border-[#5C7CFA]/30 flex items-center justify-center mx-auto text-[#8DA2FF]">
            <Bookmark className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-[20px] font-display font-bold text-white">Save your prediction slips</h1>
            <p className="text-[13px] text-[#8E94A0] mt-1.5 max-w-md mx-auto">
              Create an account with your SportyBet number to store 1st half, 2nd half, and full-time correct score picks.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="h-11 px-6 rounded-full text-[13.5px] font-bold text-white bg-[#5C7CFA] hover:bg-[#4C6EF5] shadow-[0_8px_22px_rgba(92,124,250,0.3)] transition-colors cursor-pointer"
          >
            Sign Up or Log In
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h1 className="text-[20px] font-display font-bold text-white tracking-tight">
                My Saved Slips
              </h1>
              <p className="text-[12.5px] text-[#8E94A0] mt-0.5">
                @{user.username} · SportyBet {user.sportyBetNumber} · {slips.length} saved
              </p>
            </div>
            <button
              type="button"
              onClick={onBrowseScores}
              className="h-10 px-5 rounded-full text-[12.5px] font-bold text-white bg-[#5C7CFA] hover:bg-[#4C6EF5] transition-colors self-start sm:self-auto whitespace-nowrap cursor-pointer"
            >
              Add from Live Scores
            </button>
          </div>

          {slips.length === 0 ? (
            <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl p-10 text-center space-y-4">
              <p className="text-[13.5px] text-[#8E94A0]">
                You haven&apos;t saved any correct score slips yet. Open any match and tap Save Prediction Slip.
              </p>
              <button
                type="button"
                onClick={onBrowseScores}
                className="h-10 px-5 rounded-full text-[12.5px] font-bold text-[#8DA2FF] bg-[#121A2E] border border-[#5C7CFA]/35 hover:bg-[#5C7CFA] hover:text-white transition-colors cursor-pointer"
              >
                Browse Matches
              </button>
            </div>
          ) : (
            <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl overflow-hidden divide-y divide-[#5C7CFA]/15">
              {slips.map((slip) => {
                const liveMatch = matches.find((m) => m.id === slip.matchId);
                const isPost = liveMatch?.state === 'post';
                const isLive = liveMatch?.state === 'in';
                const actualFt = liveMatch ? `${liveMatch.home.score}-${liveMatch.away.score}` : '';
                const ftWon = isPost && normalizeScore(slip.fullTimePick) === actualFt;

                return (
                  <div key={slip.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#111829] transition-colors">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#8E94A0]">
                        <span>
                          {slip.leagueName} · {slip.matchDate ? new Date(slip.matchDate).toLocaleDateString() : 'Scheduled'}
                        </span>
                        {isLive && liveMatch && (
                          <span className="px-2 py-0.5 rounded bg-[#F04438]/20 text-[#FF8A80] font-mono-num font-bold text-[10px]">
                            LIVE {liveMatch.home.score}-{liveMatch.away.score} ({liveMatch.displayClock})
                          </span>
                        )}
                        {isPost && liveMatch && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono-num font-bold text-[10px] ${
                              ftWon ? 'bg-[#32D583]/20 text-[#32D583]' : 'bg-[#F04438]/20 text-[#F97066]'
                            }`}
                          >
                            {ftWon ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                            {ftWon ? `WON (${actualFt})` : `FT ${actualFt}`}
                          </span>
                        )}
                        {!isLive && !isPost && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#121A2E] text-[#8DA2FF] font-bold text-[10px]">
                            <Clock className="w-3 h-3" />
                            {Math.round(slip.confidence)}% conf
                          </span>
                        )}
                      </div>
                      <div className="text-[14.5px] font-bold text-white truncate">
                        {slip.matchLabel}
                      </div>
                      {slip.stakeNote && (
                        <p className="text-[12px] text-[#B8BDC7]">{slip.stakeNote}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="grid grid-cols-3 gap-3 text-center text-[12.5px] font-mono-num">
                        <div>
                          <div className="text-[10px] text-[#8E94A0]">1H</div>
                          <div className="font-bold text-[#758EFF]">{slip.firstHalfPick}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#8E94A0]">2H</div>
                          <div className="font-bold text-[#8DA2FF]">{slip.secondHalfPick}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#8E94A0]">FT</div>
                          <div className="font-bold text-white">{slip.fullTimePick}</div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onDeleteSlip(slip.id)}
                        aria-label={`Remove slip for ${slip.matchLabel}`}
                        className="w-9 h-9 rounded-full inline-flex items-center justify-center text-[#8E94A0] hover:text-[#F97066] hover:bg-[#F04438]/15 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
