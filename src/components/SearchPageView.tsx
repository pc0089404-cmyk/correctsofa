import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  ChevronRight,
  Radio,
  Search,
  Shield,
  Sparkles,
  Trophy,
  User,
  X,
} from 'lucide-react';
import { LeagueSearchResult, MatchItem, PlayerSearchResult, TeamSearchResult } from '../types';
import { fetchRichSearchWithFallback, fetchUniversalMatchSearchWithFallback } from '../lib/liveFallback';
import { getLiveHalfInfo } from '../lib/liveTime';
import { MatchRow } from './MatchRow';
import { TeamCrest } from './TeamCrest';

interface SearchPageViewProps {
  query: string;
  onQueryChange: (q: string) => void;
  allMatches: MatchItem[];
  selectedMatchId: string | null;
  subscribedIds: string[];
  onSelectMatch: (match: MatchItem) => void;
  onToggleAlert: (match: MatchItem) => void;
  onSelectTeam: (team: TeamSearchResult) => void;
  onClose: () => void;
}



function formatMatchDateBadge(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(d);
    target.setHours(0, 0, 0, 0);
    const diff = Math.round((target.getTime() - today.getTime()) / 86_400_000);
    if (diff === 0) return 'Today';
    if (diff === -1) return 'Yesterday';
    if (diff === -2) return '2 days ago';
    if (diff === 1) return 'Tomorrow';
    if (diff < -1 && diff >= -7) return `${Math.abs(diff)} days ago`;
    return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export function SearchPageView({
  query,
  onQueryChange,
  allMatches,
  selectedMatchId,
  subscribedIds,
  onSelectMatch,
  onToggleAlert,
  onSelectTeam,
  onClose,
}: SearchPageViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [clubs, setClubs] = useState<TeamSearchResult[]>([]);
  const [players, setPlayers] = useState<PlayerSearchResult[]>([]);
  const [leagues, setLeagues] = useState<LeagueSearchResult[]>([]);
  const [remoteMatches, setRemoteMatches] = useState<MatchItem[]>([]);
  const [googleGrounded, setGoogleGrounded] = useState(false);
  const [searchingGlobal, setSearchingGlobal] = useState(false);


  const handleBack = () => {
    onQueryChange('');
    onClose();
  };

  useEffect(() => {
    inputRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setClubs([]);
      setPlayers([]);
      setLeagues([]);
      setRemoteMatches([]);
      setGoogleGrounded(false);
      setSearchingGlobal(false);
      return;
    }

    let cancelled = false;
    setSearchingGlobal(true);

    const timer = window.setTimeout(async () => {
      try {
        const [richRes, matchRes] = await Promise.all([
          fetchRichSearchWithFallback(trimmed),
          fetchUniversalMatchSearchWithFallback(trimmed, allMatches),
        ]);
        if (!cancelled) {
          setClubs(richRes.teams);
          setPlayers(richRes.players);
          setLeagues(richRes.leagues);
          setRemoteMatches(matchRes.matches);
          setGoogleGrounded(matchRes.googleGrounded);
        }
      } catch {
        if (!cancelled) {
          setClubs([]);
          setPlayers([]);
          setLeagues([]);
          setRemoteMatches([]);
        }
      } finally {
        if (!cancelled) setSearchingGlobal(false);
      }
    }, 75);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, allMatches]);

  // Combine instant local matches + global Google/ESPN/TheSportsDB matches across dates & countries
  const { liveDirect, upcomingDirect, finishedDirect, similarMatches } = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return {
        liveDirect: [] as MatchItem[],
        upcomingDirect: [] as MatchItem[],
        finishedDirect: [] as MatchItem[],
        similarMatches: allMatches.slice(0, 18),
      };
    }

    const cleanQ = q
      .replace(/\b(last|past|previous|ago|days?|yesterday|today|tomorrow|live|score|scores|match|matches)\b/gi, ' ')
      .replace(/\b\d+\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\bpsg\b/g, 'paris saint-germain');
    const tokens = cleanQ.split(/\s+/).filter((t) => t.length >= 2 && t !== 'vs' && t !== 'v');

    const localDirect: MatchItem[] = [];
    const matchedLeagues = new Set<string>();
    const matchedCountries = new Set<string>();

    for (const m of allMatches) {
      const hay = `${m.home.name} ${m.away.name} ${m.home.shortName} ${m.away.shortName} ${m.leagueName} ${m.country}`
        .toLowerCase()
        .replace(/\bparis saint-germain\b|\bparis sg\b/g, 'paris saint-germain psg');
      const exact =
        hay.includes(cleanQ) ||
        (tokens.length > 0 && tokens.every((t) => hay.includes(t)));
      if (exact) {
        localDirect.push(m);
        if (m.leagueName) matchedLeagues.add(m.leagueName.toLowerCase());
        if (m.country) matchedCountries.add(m.country.toLowerCase());
      }
    }

    // Merge remoteMatches + localDirect deduplicated cleanly
    const mergedMap = new Map<string, MatchItem>();
    for (const m of [...localDirect, ...remoteMatches]) {
      const key = `${m.home.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}__${m.away.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}__${(m.date || '').slice(0, 10)}`;
      const existing = mergedMap.get(key);
      if (!existing) {
        mergedMap.set(key, m);
      } else if (existing.state !== 'in' && m.state === 'in') {
        mergedMap.set(key, m);
      } else if (!existing.home.logo && m.home.logo) {
        mergedMap.set(key, {
          ...existing,
          home: { ...existing.home, logo: m.home.logo },
          away: { ...existing.away, logo: existing.away.logo || m.away.logo },
        });
      }
    }

    const merged = Array.from(mergedMap.values());
    const liveDirect = merged.filter((m) => m.state === 'in');
    const upcomingDirect = merged
      .filter((m) => m.state === 'pre')
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const finishedDirect = merged
      .filter((m) => m.state === 'post')
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const directIds = new Set(merged.map((m) => m.id));
    const similar = allMatches
      .filter((m) => {
        if (directIds.has(m.id)) return false;
        const hay = `${m.home.name} ${m.away.name} ${m.leagueName} ${m.country}`.toLowerCase();
        if (tokens.some((t) => hay.includes(t))) return true;
        if (m.leagueName && matchedLeagues.has(m.leagueName.toLowerCase())) return true;
        if (m.country && m.country !== 'World' && matchedCountries.has(m.country.toLowerCase())) return true;
        return false;
      })
      .slice(0, 16);

    return { liveDirect, upcomingDirect, finishedDirect, similarMatches: similar };
  }, [allMatches, remoteMatches, query]);

  const hasQuery = query.trim().length > 0;
  const totalDirectCount = liveDirect.length + upcomingDirect.length + finishedDirect.length;

  return (
    <div className="fixed inset-0 z-50 bg-[#04070E] text-white overflow-y-auto overscroll-contain">
      {/* Sticky Full-Width Google-Connected Search Header */}
      <div className="sticky top-0 z-10 bg-[#070B16]/95 backdrop-blur-xl border-b border-[#5C7CFA]/25 px-4 sm:px-6 py-3.5">
        <div className="max-w-[960px] mx-auto flex items-center gap-3">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Back to matches"
            className="w-11 h-11 rounded-full bg-[#101729] border border-[#5C7CFA]/30 text-[#E5E7EB] hover:border-[#5C7CFA] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5 text-[#8DA2FF]" />
          </button>

          <div className="relative flex-1 min-w-0">
            <Search className="w-5 h-5 text-[#22D3EE] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Search any match, team, league, or player..."
              className="w-full h-12 pl-12 pr-11 rounded-2xl bg-[#0F172A] border border-[#3B82F6]/35 focus:border-[#22D3EE] focus:outline-none text-[15px] font-medium text-white placeholder:text-[#7B88A8] transition-colors"
            />
            {hasQuery && (
              <button
                type="button"
                onClick={() => onQueryChange('')}
                aria-label="Clear search"
                className="w-8 h-8 rounded-full hover:bg-[#5C7CFA]/15 text-[#8E94A0] hover:text-white inline-flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Full Spacious Body */}
      <div className="max-w-[960px] mx-auto px-4 sm:px-6 pt-5 pb-24 space-y-6">


        {/* 1) LIVE MATCHES (showing 1st Half / 2nd Half & Minutes Left + Locked Prediction) */}
        {hasQuery && liveDirect.length > 0 && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#F43F5E]" />
                <h2 className="text-[15.5px] font-display font-bold text-white">
                  Live Right Now ({liveDirect.length})
                </h2>
              </div>
              <span className="text-[11.5px] font-semibold text-[#34D399]">
                Predictions stay locked pre-match
              </span>
            </div>

            <div className="bg-[#0D1322] border border-[#F43F5E]/35 rounded-2xl overflow-hidden divide-y divide-[#24304D]">
              {liveDirect.map((m) => {
                const liveInfo = getLiveHalfInfo(m);
                return (
                  <div key={m.id}>
                    <div className="px-4 py-2 bg-[#161E35] border-b border-[#24304D] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                      <span className="font-semibold text-[#94A3B8] truncate">
                        {m.country} · {m.leagueName}
                      </span>
                      <span className="font-mono-num font-extrabold text-[#FBBF24]">
                        {liveInfo.halfLabel} · {liveInfo.minutesLeftLabel}
                      </span>
                    </div>
                    <MatchRow
                      match={m}
                      selected={selectedMatchId === m.id}
                      isSubscribed={subscribedIds.includes(m.id)}
                      onSelect={() => {
                        onSelectMatch(m);
                        onClose();
                      }}
                      onToggleAlert={() => onToggleAlert(m)}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        )}



        {/* 2) UPCOMING MATCHES (today, tomorrow, or next days) */}
        {hasQuery && upcomingDirect.length > 0 && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#34D399]" />
                <h2 className="text-[15.5px] font-display font-bold text-white">
                  Upcoming Fixtures ({upcomingDirect.length})
                </h2>
              </div>
              <span className="text-[11.5px] text-[#22D3EE]">All countries &amp; leagues</span>
            </div>

            <div className="bg-[#0D1322] border border-[#10B981]/30 rounded-2xl overflow-hidden divide-y divide-[#24304D]">
              {upcomingDirect.map((m) => (
                <div key={m.id}>
                  <div className="px-4 py-2 bg-[#131B2E] border-b border-[#24304D] flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="font-semibold text-[#94A3B8] truncate">
                      {m.country} · {m.leagueName}
                    </span>
                    <span className="font-bold text-[#34D399] shrink-0">
                      {formatMatchDateBadge(m.date)}
                    </span>
                  </div>
                  <MatchRow
                    match={m}
                    selected={selectedMatchId === m.id}
                    isSubscribed={subscribedIds.includes(m.id)}
                    onSelect={() => {
                      onSelectMatch(m);
                      onClose();
                    }}
                    onToggleAlert={() => onToggleAlert(m)}
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 3) LAST PLAYED MATCHES (recent scores across last days) */}
        {hasQuery && finishedDirect.length > 0 && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#FBBF24]" />
                <h2 className="text-[15.5px] font-display font-bold text-white">
                  Last Played &amp; Recent Results ({finishedDirect.length})
                </h2>
              </div>
              <span className="text-[11.5px] text-[#94A3B8]">Past days &amp; today</span>
            </div>

            <div className="bg-[#0D1322] border border-[#F59E0B]/30 rounded-2xl overflow-hidden divide-y divide-[#24304D]">
              {finishedDirect.map((m) => (
                <div key={m.id}>
                  <div className="px-4 py-2 bg-[#131B2E] border-b border-[#24304D] flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="font-semibold text-[#94A3B8] truncate">
                      {m.country} · {m.leagueName}
                    </span>
                    <span className="font-bold text-[#FBBF24] shrink-0">
                      {formatMatchDateBadge(m.date)} · Final
                    </span>
                  </div>
                  <MatchRow
                    match={m}
                    selected={selectedMatchId === m.id}
                    isSubscribed={subscribedIds.includes(m.id)}
                    onSelect={() => {
                      onSelectMatch(m);
                      onClose();
                    }}
                    onToggleAlert={() => onToggleAlert(m)}
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Cool Searching Loading Screen - no written text */}
        {hasQuery && searchingGlobal && totalDirectCount === 0 && clubs.length === 0 && players.length === 0 && leagues.length === 0 && (
          <div className="py-20 flex flex-col items-center justify-center">
            <div className="relative w-16 h-16 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-[#38BDF8]/25 to-[#6366F1]/25 blur-xl animate-pulse" />
              <div className="absolute -inset-1 rounded-full border border-[#38BDF8]/35 animate-ping opacity-60" />
              <div className="w-14 h-14 rounded-full border-3 border-transparent border-t-[#38BDF8] border-r-[#6366F1] animate-spin" />
              <div className="absolute w-7 h-7 rounded-full bg-[#0F172A] border border-[#38BDF8]/40 flex items-center justify-center shadow-inner">
                <Search className="w-3.5 h-3.5 text-[#38BDF8] animate-pulse" />
              </div>
            </div>
          </div>
        )}

        {/* Empty state ONLY when search is finished and nothing was found across any source */}
        {hasQuery && !searchingGlobal && totalDirectCount === 0 && clubs.length === 0 && players.length === 0 && leagues.length === 0 && (
          <div className="bg-[#0D1322] border border-[#24304D] rounded-2xl p-8 text-center flex items-center justify-center">
            <div className="space-y-1.5">
              <p className="text-[15px] font-bold text-white">
                Not available from our sources
              </p>
              <p className="text-[12.5px] text-[#94A3B8]">
                No matches, clubs, leagues, or players matched &ldquo;{query.trim()}&rdquo; across our cache and connected APIs.
              </p>
            </div>
          </div>
        )}

        {/* 4) Teams & Clubs Worldwide (under match if match exists, or standalone) */}
        {hasQuery && clubs.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Shield className="w-4 h-4 text-[#818CF8]" />
              <h2 className="text-[15px] font-display font-bold text-white">
                Teams &amp; Clubs ({clubs.length})
              </h2>
            </div>

            <div className="bg-[#0D1322] border border-[#24304D] rounded-2xl overflow-hidden divide-y divide-[#24304D]">
              {clubs.map((club) => (
                <button
                  key={club.id}
                  type="button"
                  onClick={() => {
                    onSelectTeam(club);
                    onClose();
                  }}
                  className="w-full flex items-center gap-4 px-5 py-4 hover:bg-[#141D33] text-left transition-colors cursor-pointer"
                >
                  <TeamCrest
                    src={club.logo}
                    name={club.name}
                    abbreviation={club.name.slice(0, 3)}
                    size="lg"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px] font-display font-bold text-white break-words leading-snug">
                      {club.name}
                    </p>
                    <p className="text-[13px] text-[#94A3B8] break-words mt-0.5">
                      {club.subtitle || 'Football Club'}
                    </p>
                    <span className="inline-block mt-1 text-[12px] font-bold text-[#38BDF8]">
                      Open full schedule, last played &amp; Full AI →
                    </span>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#818CF8] shrink-0" />
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 5) Players */}
        {hasQuery && players.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <User className="w-4 h-4 text-[#22D3EE]" />
              <h2 className="text-[15px] font-display font-bold text-white">
                Players ({players.length})
              </h2>
            </div>

            <div className="bg-[#0D1322] border border-[#24304D] rounded-2xl overflow-hidden divide-y divide-[#24304D]">
              {players.map((pl) => (
                <button
                  key={`${pl.id}-${pl.name}`}
                  type="button"
                  onClick={() => onQueryChange(pl.team || pl.name)}
                  className="w-full flex items-center gap-3.5 px-5 py-3.5 hover:bg-[#141D33] text-left transition-colors cursor-pointer"
                >
                  {pl.photo ? (
                    <img
                      src={pl.photo}
                      alt={pl.name}
                      className="w-11 h-11 rounded-full object-cover bg-[#161E35] border border-[#2D3B63] shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-full bg-[#161E35] border border-[#2D3B63] flex items-center justify-center text-[#22D3EE] shrink-0">
                      <User className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold text-white truncate">{pl.name}</p>
                    <p className="text-[12.5px] text-[#94A3B8] truncate">
                      {[pl.team, pl.position, pl.nationality].filter(Boolean).join(' · ') || 'Football Player'}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#22D3EE] shrink-0" />
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 6) Leagues & Competitions */}
        {hasQuery && leagues.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Trophy className="w-4 h-4 text-[#FBBF24]" />
              <h2 className="text-[15px] font-display font-bold text-white">
                Leagues ({leagues.length})
              </h2>
            </div>

            <div className="bg-[#0D1322] border border-[#24304D] rounded-2xl overflow-hidden divide-y divide-[#24304D]">
              {leagues.map((lg) => (
                <button
                  key={`${lg.id}-${lg.name}`}
                  type="button"
                  onClick={() => onQueryChange(lg.name)}
                  className="w-full flex items-center gap-3.5 px-5 py-3.5 hover:bg-[#141D33] text-left transition-colors cursor-pointer"
                >
                  <TeamCrest
                    src={lg.logo}
                    name={lg.name}
                    abbreviation={lg.name.slice(0, 3)}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold text-white truncate">{lg.name}</p>
                    <p className="text-[12.5px] text-[#94A3B8] truncate">{lg.country || 'World'}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#FBBF24] shrink-0" />
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Similar & Today's Matches */}
        {similarMatches.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Sparkles className="w-4 h-4 text-[#22D3EE]" />
              <h2 className="text-[15px] font-display font-bold text-white">
                {hasQuery ? 'Similar & Related Matches' : 'Today’s Matches (All Countries)'}
              </h2>
            </div>
            <div className="bg-[#0D1322] border border-[#24304D] rounded-2xl overflow-hidden">
              {similarMatches.map((m) => (
                <MatchRow
                  key={m.id}
                  match={m}
                  selected={selectedMatchId === m.id}
                  isSubscribed={subscribedIds.includes(m.id)}
                  onSelect={() => {
                    onSelectMatch(m);
                    onClose();
                  }}
                  onToggleAlert={() => onToggleAlert(m)}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
