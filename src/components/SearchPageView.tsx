import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, ChevronUp, Search, Shield, Sparkles, X } from 'lucide-react';
import { MatchItem, TeamSearchResult } from '../types';
import { fetchSearchWithFallback } from '../lib/liveFallback';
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

const POPULAR_SEARCHES = [
  'Real Madrid',
  'PSG',
  'Barcelona',
  'Arsenal',
  'Liverpool',
  'Man City',
  'Man United',
  'Chelsea',
  'Bayern',
  'Inter',
];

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
  const [searchingClubs, setSearchingClubs] = useState(false);
  const [showPopular, setShowPopular] = useState(true);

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
      setSearchingClubs(false);
      return;
    }
    let cancelled = false;
    setSearchingClubs(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetchSearchWithFallback(trimmed);
        if (!cancelled) setClubs(res);
      } catch {
        if (!cancelled) setClubs([]);
      } finally {
        if (!cancelled) setSearchingClubs(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  // Includes ALL matches (even matches without logos that are hidden from Home!)
  const { directMatches, similarMatches } = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return { directMatches: [] as MatchItem[], similarMatches: allMatches.slice(0, 15) };
    }
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2 && t !== 'vs' && t !== 'v');

    const direct: MatchItem[] = [];
    const matchedLeagues = new Set<string>();
    const matchedCountries = new Set<string>();

    for (const m of allMatches) {
      const hay = `${m.home.name} ${m.away.name} ${m.home.shortName} ${m.away.shortName} ${m.leagueName} ${m.country}`.toLowerCase();
      const exact = hay.includes(q) || (tokens.length > 0 && tokens.every((t) => hay.includes(t)));
      if (exact) {
        direct.push(m);
        if (m.leagueName) matchedLeagues.add(m.leagueName.toLowerCase());
        if (m.country) matchedCountries.add(m.country.toLowerCase());
      }
    }

    const directIds = new Set(direct.map((m) => m.id));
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

    return { directMatches: direct, similarMatches: similar };
  }, [allMatches, query]);

  const hasQuery = query.trim().length > 0;

  return (
    <div className="fixed inset-0 z-50 bg-[#EAF2FF] dark:bg-[#000000] overflow-y-auto overscroll-contain">
      {/* Sticky Full-Width Search Header */}
      <div className="sticky top-0 z-10 bg-white/95 dark:bg-[#0A0B0E]/95 backdrop-blur-xl border-b border-blue-200 dark:border-white/[0.08] px-4 sm:px-6 py-3.5">
        <div className="max-w-[960px] mx-auto flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to matches"
            className="w-11 h-11 rounded-full bg-blue-50 dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.12] text-slate-800 dark:text-[#E5E7EB] hover:border-blue-500 dark:hover:border-[#5C7CFA] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="relative flex-1 min-w-0">
            <Search className="w-5 h-5 text-blue-600 dark:text-[#8E94A0] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Search any team, match, league, or country..."
              className="w-full h-12 pl-12 pr-11 rounded-2xl bg-blue-50/70 dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.14] focus:border-blue-500 dark:focus:border-[#5C7CFA] focus:outline-none text-[15.5px] font-medium text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-[#6E7480] transition-colors"
            />
            {hasQuery && (
              <button
                type="button"
                onClick={() => onQueryChange('')}
                aria-label="Clear search"
                className="w-8 h-8 rounded-full hover:bg-blue-100 dark:hover:bg-white/[0.08] text-slate-500 dark:text-[#8E94A0] hover:text-slate-900 dark:hover:text-white inline-flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Full Spacious Body */}
      <div className="max-w-[960px] mx-auto px-4 sm:px-6 pt-5 pb-24 space-y-6">
        {/* Popular Quick Chips with Hide / Show Toggle */}
        <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-2xl p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-bold uppercase tracking-wider text-blue-700 dark:text-[#8E94A0]">
              Popular Clubs
            </p>
            <button
              type="button"
              onClick={() => setShowPopular((prev) => !prev)}
              className="h-8 px-3 rounded-full bg-blue-50 dark:bg-white/[0.06] border border-blue-200 dark:border-white/[0.1] text-[12px] font-bold text-blue-700 dark:text-[#8DA2FF] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{showPopular ? 'Hide' : 'Show'}</span>
              {showPopular ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
          {showPopular && (
            <div className="flex flex-wrap gap-2">
              {POPULAR_SEARCHES.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => onQueryChange(chip)}
                  className={`px-3.5 py-2 rounded-xl text-[13px] font-semibold border transition-colors cursor-pointer ${
                    query.toLowerCase() === chip.toLowerCase()
                      ? 'bg-blue-600 dark:bg-[#5C7CFA] border-blue-500 dark:border-[#8DA2FF] text-white'
                      : 'bg-blue-50/70 dark:bg-[#0B0C0E] border-blue-200 dark:border-white/[0.08] text-slate-800 dark:text-[#C4CBD6] hover:border-blue-400 dark:hover:border-white/25'
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Full-Width Club Results */}
        {hasQuery && (searchingClubs || clubs.length > 0) && (
          <section className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Shield className="w-4 h-4 text-blue-600 dark:text-[#5C7CFA]" />
              <h2 className="text-[15px] font-display font-bold text-slate-900 dark:text-white">
                Teams &amp; Clubs {clubs.length > 0 ? `(${clubs.length})` : ''}
              </h2>
            </div>

            {searchingClubs && clubs.length === 0 ? (
              <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-2xl p-6 text-[13.5px] text-slate-600 dark:text-[#8E94A0]">
                Searching all clubs worldwide...
              </div>
            ) : (
              <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-2xl overflow-hidden divide-y divide-blue-100 dark:divide-white/[0.06] shadow-sm">
                {clubs.map((club) => (
                  <button
                    key={club.id}
                    type="button"
                    onClick={() => {
                      onSelectTeam(club);
                      onClose();
                    }}
                    className="w-full flex items-center gap-4 px-5 py-4 hover:bg-blue-50/70 dark:hover:bg-white/[0.04] text-left transition-colors cursor-pointer"
                  >
                    <TeamCrest
                      src={club.logo}
                      name={club.name}
                      abbreviation={club.name.slice(0, 3)}
                      size="lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[16px] font-display font-bold text-slate-900 dark:text-white break-words leading-snug">
                        {club.name}
                      </p>
                      <p className="text-[13px] text-slate-600 dark:text-[#8E94A0] break-words mt-0.5">
                        {club.subtitle || 'Football Club'}
                      </p>
                      <span className="inline-block mt-1 text-[12px] font-bold text-blue-600 dark:text-[#8DA2FF]">
                        Open full schedule, past matches &amp; Full AI →
                      </span>
                    </div>
                    <ChevronRight className="w-5 h-5 text-slate-400 dark:text-[#8E94A0] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Direct Matching Fixtures (includes matches without logos!) */}
        {hasQuery && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <h2 className="text-[15px] font-display font-bold text-slate-900 dark:text-white">
                Matching Matches ({directMatches.length})
              </h2>
              <span className="text-[11.5px] text-slate-600 dark:text-[#8E94A0]">All countries &amp; leagues</span>
            </div>

            {directMatches.length > 0 ? (
              <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-2xl overflow-hidden shadow-sm">
                {directMatches.map((m) => (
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
            ) : (
              <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-2xl p-6 text-center space-y-1.5 shadow-sm">
                <p className="text-[14.5px] font-semibold text-slate-900 dark:text-white">
                  No direct matches today for &ldquo;{query.trim()}&rdquo;
                </p>
                <p className="text-[12.5px] text-slate-600 dark:text-[#8E94A0]">
                  Tap the club above to open their full schedule &amp; predictions.
                </p>
              </div>
            )}
          </section>
        )}

        {/* Similar & Related Matches */}
        {similarMatches.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Sparkles className="w-4 h-4 text-emerald-600 dark:text-[#32D583]" />
              <h2 className="text-[15px] font-display font-bold text-slate-900 dark:text-white">
                {hasQuery ? 'Similar & Related Matches' : 'Today’s Matches (All Countries)'}
              </h2>
            </div>
            <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] rounded-2xl overflow-hidden shadow-sm">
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
