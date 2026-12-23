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
    <div className="space-y-3">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full bg-[#0B0E14] border border-[#5C7CFA]/25 text-[12.5px] font-bold text-white hover:border-[#5C7CFA] transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5 text-[#8DA2FF]" />
        <span>Back to Live Scores</span>
      </button>

      {/* Compact Club Header */}
      <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <TeamCrest
            src={data?.team.logo || initialLogo || ''}
            name={data?.team.name || initialName || 'Club'}
            abbreviation={data?.team.abbreviation || (initialName || 'FC').slice(0, 3)}
            color={data?.team.color || '#5C7CFA'}
            size="md"
          />
          <div className="min-w-0">
            <h1 className="font-display font-bold text-base text-white truncate">
              {data?.team.name || initialName || 'Loading…'}
            </h1>
            <p className="text-[11px] text-[#8E94A0] truncate">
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
                  ch === 'W' ? 'bg-[#12B76A]' : ch === 'D' ? 'bg-[#F79009]' : 'bg-[#F04438]'
                }`}
              >
                {ch}
              </span>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-2xl p-4 space-y-2 animate-pulse">
          <div className="h-16 bg-[#121A2E] rounded-lg" />
          <div className="h-10 bg-[#121A2E] rounded-lg" />
          <div className="h-10 bg-[#121A2E] rounded-lg" />
        </div>
      ) : error ? (
        <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-2xl p-6 text-center text-xs text-[#8E94A0]">
          {error}
        </div>
      ) : (
        <>
          {nextMatch && nextPred && (
            <button
              type="button"
              onClick={() => onSelectMatch(nextMatch, nextPred)}
              className="w-full text-left bg-gradient-to-br from-[#0F1629] via-[#0B0E16] to-[#06080D] hover:border-[#5C7CFA]/50 text-white rounded-2xl p-4 transition-colors border border-[#5C7CFA]/25 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#8DA2FF] mb-2">
                <span className="font-semibold truncate">Next · {nextMatch.leagueName}</span>
                <span className="inline-flex items-center gap-1 font-mono-num shrink-0">
                  <Calendar className="w-3 h-3" />
                  {formatFullKickoff(nextMatch.date)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <TeamCrest src={nextMatch.home.logo} name={nextMatch.home.name} abbreviation={nextMatch.home.abbreviation} size="xs" />
                    <span className="font-display font-bold text-sm truncate text-white">{nextMatch.home.shortName}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <TeamCrest src={nextMatch.away.logo} name={nextMatch.away.name} abbreviation={nextMatch.away.abbreviation} size="xs" />
                    <span className="font-display font-bold text-sm truncate text-white">{nextMatch.away.shortName}</span>
                  </div>
                  {nextMatch.venue && (
                    <div className="flex items-center gap-1 text-[10px] text-[#8E94A0]">
                      <MapPin className="w-2.5 h-2.5 shrink-0 text-[#5C7CFA]" />
                      <span className="truncate">{nextMatch.venue}</span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5 shrink-0 text-center font-mono-num text-[11px]">
                  <div className="rounded-lg bg-[#06080C] border border-[#5C7CFA]/20 px-2.5 py-1.5">
                    <div className="text-[9px] text-[#8DA2FF]">1H</div>
                    <div className="font-bold">{nextPred.firstHalfPick.home}-{nextPred.firstHalfPick.away}</div>
                  </div>
                  <div className="rounded-lg bg-[#06080C] border border-[#5C7CFA]/20 px-2.5 py-1.5">
                    <div className="text-[9px] text-[#8DA2FF]">2H</div>
                    <div className="font-bold">{nextPred.secondHalfPick.home}-{nextPred.secondHalfPick.away}</div>
                  </div>
                  <div className="rounded-lg bg-[#5C7CFA] px-2.5 py-1.5">
                    <div className="text-[9px] text-[#DBE4FF]">FT</div>
                    <div className="font-bold text-white">{nextPred.fullTimePick.home}-{nextPred.fullTimePick.away}</div>
                  </div>
                </div>
              </div>

              <div className="mt-2.5 pt-2.5 border-t border-[#5C7CFA]/15 flex items-center justify-between text-[10.5px] text-[#B8BDC7]">
                <span>
                  {nextPred.ggNgPick} · DC <strong className="text-[#8DA2FF]">{nextPred.doubleChanceBest.code}</strong> · {nextPred.winnerPick.label}
                </span>
                <span className="font-semibold text-[#8DA2FF] shrink-0">36-Web Consensus →</span>
              </div>
            </button>
          )}

          <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-2xl overflow-hidden">
            <div className="flex items-center gap-1.5 p-2 bg-[#07090E] border-b border-[#5C7CFA]/15">
              <button
                type="button"
                onClick={() => setTab('upcoming')}
                className={`px-3 py-1.5 text-[11.5px] font-semibold rounded-lg transition-colors cursor-pointer ${
                  tab === 'upcoming' ? 'bg-[#5C7CFA] text-white' : 'text-[#8E94A0] hover:bg-[#111829] hover:text-white'
                }`}
              >
                Upcoming ({data?.upcoming.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setTab('recent')}
                className={`px-3 py-1.5 text-[11.5px] font-semibold rounded-lg transition-colors cursor-pointer ${
                  tab === 'recent' ? 'bg-[#5C7CFA] text-white' : 'text-[#8E94A0] hover:bg-[#111829] hover:text-white'
                }`}
              >
                Results ({data?.recent.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setTab('ai')}
                className={`px-3 py-1.5 text-[11.5px] font-bold rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  tab === 'ai' ? 'bg-[#5C7CFA] text-white' : 'text-[#8DA2FF] hover:bg-[#5C7CFA]/15'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>Full AI</span>
              </button>
            </div>

            {tab === 'ai' ? (
              <div className="p-4 bg-[#000000]">
                {nextMatch ? (
                  <FullAiBrain match={nextMatch} />
                ) : (
                  <div className="p-8 text-center text-[13px] text-[#8E94A0] rounded-2xl bg-[#0B0E14] border border-[#5C7CFA]/20">
                    No upcoming match scheduled for AI prediction yet.
                  </div>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#5C7CFA]/15">
                {(tab === 'upcoming' ? data?.upcoming || [] : data?.recent || []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#8E94A0]">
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
                        className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#111829] transition-colors text-left cursor-pointer"
                      >
                        <div className="w-12 shrink-0 text-center font-mono-num leading-tight">
                          <div className="text-[10px] font-semibold text-[#D1D5DB]">{dateShort}</div>
                          <div className="text-[9px] text-[#8DA2FF]">{m.state === 'post' ? 'FT' : timeShort}</div>
                        </div>
                        <div className="w-px h-7 bg-[#5C7CFA]/20 shrink-0" aria-hidden="true" />
                        <div className="flex-1 min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <TeamCrest src={m.home.logo} name={m.home.name} abbreviation={m.home.abbreviation} size="xs" />
                            <span className="text-[12px] font-medium text-white truncate">{m.home.shortName}</span>
                          </div>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <TeamCrest src={m.away.logo} name={m.away.name} abbreviation={m.away.abbreviation} size="xs" />
                            <span className="text-[12px] font-medium text-white truncate">{m.away.shortName}</span>
                          </div>
                        </div>
                        {m.state === 'post' ? (
                          <div className="font-mono-num font-bold text-[12px] text-white flex flex-col items-end w-6 shrink-0 leading-4">
                            <span>{m.home.score}</span>
                            <span>{m.away.score}</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 shrink-0 font-mono-num text-[10px]">
                            <span className="text-[#8DA2FF] font-semibold">1H {pred.firstHalfPick.home}-{pred.firstHalfPick.away}</span>
                            <span className="font-bold text-white">FT {pred.fullTimePick.home}-{pred.fullTimePick.away}</span>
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
