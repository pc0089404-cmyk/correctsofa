import { useEffect, useState } from 'react';
import { ArrowLeft, Calendar, MapPin, Sparkles } from 'lucide-react';
import { MatchItem, MatchPrediction, TeamSchedulePayload } from '../types';
import { computeMatchPrediction } from '../lib/predictions';
import { fetchTeamScheduleWithFallback } from '../lib/liveFallback';
import { TeamCrest } from './TeamCrest';
import { FullAiBrain } from './FullAiBrain';

interface TeamProfileViewProps {
  teamId: string;
  initialName?: string;
  initialLogo?: string;
  onBack: () => void;
  onSelectMatch: (match: MatchItem, pred: MatchPrediction) => void;
}

function formatFullKickoff(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'TBD';
    return d.toLocaleString([], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return 'TBD';
  }
}

export function TeamProfileView({ teamId, initialName, initialLogo, onBack, onSelectMatch }: TeamProfileViewProps) {
  const [data, setData] = useState<TeamSchedulePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'upcoming' | 'recent' | 'ai'>('upcoming');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setTab('upcoming');
    fetchTeamScheduleWithFallback(teamId)
      .then((payload) => {
        if (cancelled) return;
        if (!payload) {
          setError('Could not load club schedule.');
        } else {
          setData(payload);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load team schedule.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [teamId]);

  const nextMatch = data?.upcoming?.[0] || null;
  const nextPred = nextMatch ? computeMatchPrediction(nextMatch) : null;

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Live Scores
      </button>

      {/* Compact Club Header */}
      <div className="bg-white dark:bg-[#151B26] border border-slate-200 dark:border-[#252F42] rounded-xl px-3.5 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <TeamCrest
            src={data?.team.logo || initialLogo || ''}
            name={data?.team.name || initialName || 'Club'}
            abbreviation={data?.team.abbreviation || (initialName || 'FC').slice(0, 3)}
            color={data?.team.color || '#374DF5'}
            size="md"
          />
          <div className="min-w-0">
            <h1 className="font-display font-bold text-base text-slate-900 dark:text-white truncate">
              {data?.team.name || initialName || 'Loading…'}
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {data?.team.leagueName || 'Football'}
              {data?.team.standingSummary ? ` · ${data.team.standingSummary}` : ''}
              {data?.team.record ? ` · ${data.team.record}` : ''}
            </p>
          </div>
        </div>
        {data?.team.form && (
          <div className="flex items-center gap-0.5 shrink-0" aria-label={`Form ${data.team.form}`}>
            {data.team.form.split('').map((ch, i) => (
              <span
                key={i}
                className={`w-4 h-4 rounded-[3px] text-[9px] font-bold inline-flex items-center justify-center text-white ${
                  ch === 'W' ? 'bg-emerald-600' : ch === 'D' ? 'bg-amber-500' : 'bg-rose-600'
                }`}
              >
                {ch}
              </span>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className="bg-white dark:bg-[#151B26] border border-slate-200 dark:border-[#252F42] rounded-xl p-4 space-y-2 animate-pulse">
          <div className="h-16 bg-slate-100 dark:bg-[#1E2636] rounded-lg" />
          <div className="h-10 bg-slate-100 dark:bg-[#1E2636] rounded-lg" />
          <div className="h-10 bg-slate-100 dark:bg-[#1E2636] rounded-lg" />
        </div>
      ) : error ? (
        <div className="bg-white dark:bg-[#151B26] border border-slate-200 dark:border-[#252F42] rounded-xl p-6 text-center text-xs text-slate-500">
          {error}
        </div>
      ) : (
        <>
          {nextMatch && nextPred && (
            <button
              type="button"
              onClick={() => onSelectMatch(nextMatch, nextPred)}
              className="w-full text-left bg-[#1B2C4A] dark:bg-[#131C31] hover:bg-[#223558] text-white rounded-xl p-3.5 transition-colors border border-white/10"
            >
              <div className="flex items-center justify-between gap-2 text-[10px] text-blue-200 mb-2">
                <span className="font-semibold truncate">Next · {nextMatch.leagueName}</span>
                <span className="inline-flex items-center gap-1 font-mono-num shrink-0">
                  <Calendar className="w-3 h-3" />
                  {formatFullKickoff(nextMatch.date)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <TeamCrest src={nextMatch.home.logo} name={nextMatch.home.name} abbreviation={nextMatch.home.abbreviation} size="xs" />
                    <span className="font-display font-bold text-sm truncate">{nextMatch.home.shortName}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <TeamCrest src={nextMatch.away.logo} name={nextMatch.away.name} abbreviation={nextMatch.away.abbreviation} size="xs" />
                    <span className="font-display font-bold text-sm truncate">{nextMatch.away.shortName}</span>
                  </div>
                  {nextMatch.venue && (
                    <div className="flex items-center gap-1 text-[10px] text-slate-300">
                      <MapPin className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate">{nextMatch.venue}</span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1 shrink-0 text-center font-mono-num text-[11px]">
                  <div className="rounded bg-white/10 px-2 py-1">
                    <div className="text-[9px] text-blue-200">1H</div>
                    <div className="font-bold">{nextPred.firstHalfPick.home}-{nextPred.firstHalfPick.away}</div>
                  </div>
                  <div className="rounded bg-white/10 px-2 py-1">
                    <div className="text-[9px] text-emerald-300">2H</div>
                    <div className="font-bold">{nextPred.secondHalfPick.home}-{nextPred.secondHalfPick.away}</div>
                  </div>
                  <div className="rounded bg-[#374DF5] px-2 py-1">
                    <div className="text-[9px] text-blue-100">FT</div>
                    <div className="font-bold">{nextPred.fullTimePick.home}-{nextPred.fullTimePick.away}</div>
                  </div>
                </div>
              </div>

              <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between text-[10px] text-blue-100">
                <span>
                  {nextPred.ggNgPick} · DC <strong>{nextPred.doubleChanceBest.code}</strong> · {nextPred.winnerPick.label}
                </span>
                <span className="font-semibold text-white shrink-0">5-Engine Vote →</span>
              </div>
            </button>
          )}

          <div className="bg-white dark:bg-[#151B26] border border-slate-200 dark:border-[#252F42] rounded-xl overflow-hidden">
            <div className="flex items-center gap-1 p-1.5 bg-slate-50 dark:bg-[#111622] border-b border-slate-200 dark:border-[#252F42]">
              <button
                type="button"
                onClick={() => setTab('upcoming')}
                className={`px-3 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                  tab === 'upcoming' ? 'bg-[#374DF5] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#1E2636]'
                }`}
              >
                Upcoming ({data?.upcoming.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setTab('recent')}
                className={`px-3 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                  tab === 'recent' ? 'bg-[#374DF5] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#1E2636]'
                }`}
              >
                Results ({data?.recent.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setTab('ai')}
                className={`px-3 py-1 text-[11px] font-bold rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  tab === 'ai' ? 'bg-[#32D583] text-[#052E16]' : 'text-[#32D583] hover:bg-[#32D583]/15'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>Full AI</span>
              </button>
            </div>

            {tab === 'ai' ? (
              <div className="p-4 bg-[#F4F8FF] dark:bg-[#000000]">
                {nextMatch ? (
                  <FullAiBrain match={nextMatch} />
                ) : (
                  <div className="p-8 text-center text-[13px] text-slate-600 dark:text-[#8E94A0] rounded-2xl bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08]">
                    No upcoming match scheduled for AI prediction yet.
                  </div>
                )}
              </div>
            ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1E2636]">
              {(tab === 'upcoming' ? data?.upcoming || [] : data?.recent || []).length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No {tab === 'upcoming' ? 'upcoming fixtures' : 'recent results'} found.
                </div>
              ) : (
                (tab === 'upcoming' ? data?.upcoming || [] : data?.recent || []).map((m) => {
                  const pred = computeMatchPrediction(m);
                  const d = new Date(m.date);
                  const dateShort = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
                  const timeShort = Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onSelectMatch(m, pred)}
                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#182030] transition-colors text-left"
                    >
                      <div className="w-12 shrink-0 text-center font-mono-num leading-tight">
                        <div className="text-[10px] font-semibold text-slate-700 dark:text-slate-200">{dateShort}</div>
                        <div className="text-[9px] text-slate-400">{m.state === 'post' ? 'FT' : timeShort}</div>
                      </div>
                      <div className="w-px h-7 bg-slate-200/80 dark:bg-[#252F42] shrink-0" aria-hidden="true" />
                      <div className="flex-1 min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <TeamCrest src={m.home.logo} name={m.home.name} abbreviation={m.home.abbreviation} size="xs" />
                          <span className="text-[12px] font-medium text-slate-900 dark:text-slate-100 truncate">{m.home.shortName}</span>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <TeamCrest src={m.away.logo} name={m.away.name} abbreviation={m.away.abbreviation} size="xs" />
                          <span className="text-[12px] font-medium text-slate-900 dark:text-slate-100 truncate">{m.away.shortName}</span>
                        </div>
                      </div>
                      {m.state === 'post' ? (
                        <div className="font-mono-num font-bold text-[12px] text-slate-900 dark:text-white flex flex-col items-end w-6 shrink-0 leading-4">
                          <span>{m.home.score}</span>
                          <span>{m.away.score}</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 shrink-0 font-mono-num text-[10px]">
                          <span className="text-[#374DF5] dark:text-[#818CF8] font-semibold">1H {pred.firstHalfPick.home}-{pred.firstHalfPick.away}</span>
                          <span className="font-bold text-slate-900 dark:text-white">FT {pred.fullTimePick.home}-{pred.fullTimePick.away}</span>
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
