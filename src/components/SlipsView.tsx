import { ArrowLeft, Bookmark, Trash2 } from 'lucide-react';
import { AppUser, SavedSlip } from '../types';

interface SlipsViewProps {
  user: AppUser | null;
  slips: SavedSlip[];
  onBack: () => void;
  onDeleteSlip: (slipId: string) => void;
  onOpenAuth: () => void;
  onBrowseScores: () => void;
}

export function SlipsView({
  user,
  slips,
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
          className="inline-flex items-center gap-2 h-10 px-3.5 rounded-full bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] text-[13px] font-bold text-slate-900 dark:text-white hover:border-blue-500 dark:hover:border-[#758EFF] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>
      </div>

      {!user ? (
        <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.06] rounded-3xl p-8 sm:p-10 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-blue-50 dark:bg-[#5C7CFA]/15 border border-blue-200 dark:border-[#5C7CFA]/30 flex items-center justify-center mx-auto text-blue-600 dark:text-[#758EFF]">
            <Bookmark className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-[20px] font-display font-bold text-slate-900 dark:text-white">Save your prediction slips</h1>
            <p className="text-[13px] text-slate-600 dark:text-[#8E94A0] mt-1.5 max-w-md mx-auto">
              Create an account with your SportyBet number to store 1st half, 2nd half, and full-time correct score picks.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="h-11 px-6 rounded-full text-[13.5px] font-bold text-white dark:text-black bg-blue-600 dark:bg-white hover:bg-blue-700 dark:hover:bg-[#EAECEF] transition-colors cursor-pointer"
          >
            Sign Up or Log In
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h1 className="text-[20px] font-display font-bold text-slate-900 dark:text-white tracking-tight">
                My Saved Slips
              </h1>
              <p className="text-[12.5px] text-slate-600 dark:text-[#8E94A0] mt-0.5">
                @{user.username} · SportyBet {user.sportyBetNumber} · {slips.length} saved
              </p>
            </div>
            <button
              type="button"
              onClick={onBrowseScores}
              className="h-10 px-5 rounded-full text-[12.5px] font-bold text-white dark:text-black bg-blue-600 dark:bg-white hover:bg-blue-700 dark:hover:bg-[#EAECEF] transition-colors self-start sm:self-auto whitespace-nowrap cursor-pointer"
            >
              Add from Live Scores
            </button>
          </div>

          {slips.length === 0 ? (
            <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.06] rounded-3xl p-10 text-center space-y-4 shadow-sm">
              <p className="text-[13.5px] text-slate-600 dark:text-[#8E94A0]">
                You haven&apos;t saved any correct score slips yet. Open any match and tap Save Prediction Slip.
              </p>
              <button
                type="button"
                onClick={onBrowseScores}
                className="h-10 px-5 rounded-full text-[12.5px] font-bold text-blue-700 dark:text-[#8DA2FF] bg-blue-50 dark:bg-[#5C7CFA]/15 border border-blue-200 dark:border-[#5C7CFA]/35 cursor-pointer"
              >
                Browse Matches
              </button>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.06] rounded-3xl overflow-hidden divide-y divide-blue-100 dark:divide-white/[0.05] shadow-sm">
              {slips.map((slip) => (
                <div key={slip.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-[11.5px] text-slate-500 dark:text-[#8E94A0]">
                      {slip.leagueName} · {slip.matchDate ? new Date(slip.matchDate).toLocaleDateString() : 'Scheduled'}
                    </div>
                    <div className="text-[14.5px] font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                      {slip.matchLabel}
                    </div>
                    {slip.stakeNote && (
                      <p className="text-[12px] text-slate-600 dark:text-[#B8BDC7] mt-1">{slip.stakeNote}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="grid grid-cols-3 gap-3 text-center text-[12.5px] font-mono-num">
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-[#8E94A0]">1H</div>
                        <div className="font-bold text-blue-600 dark:text-[#8DA2FF]">{slip.firstHalfPick}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-[#8E94A0]">2H</div>
                        <div className="font-bold text-emerald-600 dark:text-[#32D583]">{slip.secondHalfPick}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-[#8E94A0]">FT</div>
                        <div className="font-bold text-slate-900 dark:text-white">{slip.fullTimePick}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onDeleteSlip(slip.id)}
                      aria-label={`Remove slip for ${slip.matchLabel}`}
                      className="w-9 h-9 rounded-full inline-flex items-center justify-center text-slate-500 dark:text-[#8E94A0] hover:text-red-600 dark:hover:text-[#F97066] hover:bg-red-50 dark:hover:bg-[#F04438]/15 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
