import { useMemo, useState } from 'react';
import { Bell, BellRing, ChevronLeft, ChevronRight, Flame } from 'lucide-react';
import { MatchItem } from '../types';
import { TeamCrest } from './TeamCrest';

const BIG_CLUB_RE =
  /\b(psg|paris saint|man city|manchester city|man united|manchester united|real madrid|barcelona|liverpool|arsenal|chelsea|tottenham|bayern|dortmund|internazionale|\binter\b|ac milan|milan|juventus|napoli|lazio|roma|atletico|atlético|sporting|benfica|porto|ajax|marseille|lyon|monaco|leverkusen|leipzig|newcastle|aston villa|al nassr|al hilal|inter miami|flamengo|palmeiras|boca|river plate|am[eé]rica|monterrey|tigres|leicester|braga)\b/i;

const YOUTH_OR_WOMEN_RE = /\b(u-?\d{2}|women|ladies|reserves?|b team|academy|ii)\b/i;

const BIG_LEAGUE_RE =
  /\b(champions league|europa league|super cup|premier league|laliga|la liga|serie a|bundesliga|ligue 1|primeira liga|liga portugal|world cup|euro|copa|fa cup|carabao|efl cup|liga mx)\b/i;

function scoreMatchInterest(m: MatchItem): number {
  let score = 0;
  if (m.state === 'in') score += 40;
  else if (m.state === 'pre') score += 25;
  else score += 5;

  const hName = m.home.name || '';
  const aName = m.away.name || '';
  const hYouth = YOUTH_OR_WOMEN_RE.test(hName);
  const aYouth = YOUTH_OR_WOMEN_RE.test(aName);

  if (!hYouth && BIG_CLUB_RE.test(hName)) score += 35;
  if (!aYouth && BIG_CLUB_RE.test(aName)) score += 35;
  if (hYouth || aYouth) score -= 30;

  if (BIG_LEAGUE_RE.test(m.leagueName || '')) score += 25;
  if (/final|semi/i.test(m.shortDetail || '') || /super cup/i.test(m.leagueName || '')) score += 20;
  return score;
}

function formatFeaturedTime(isoDate: string): string {
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return '--:--';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
  } catch {
    return '--:--';
  }
}

interface FeaturedMatchCardProps {
  matches: MatchItem[];
  subscribedIds: string[];
  onSelectMatch: (matchId: string) => void;
  onToggleAlert: (match: MatchItem) => void;
}

export function FeaturedMatchCard({
  matches,
  subscribedIds,
  onSelectMatch,
  onToggleAlert,
}: FeaturedMatchCardProps) {
  const [index, setIndex] = useState(0);

  const featuredList = useMemo(() => {
    const candidates = matches.filter((m) => m.state !== 'post');
    const pool = candidates.length > 0 ? candidates : matches;
    return [...pool]
      .sort((a, b) => scoreMatchInterest(b) - scoreMatchInterest(a))
      .slice(0, 3);
  }, [matches]);

  if (featuredList.length === 0) return null;

  const safeIndex = index % featuredList.length;
  const match = featuredList[safeIndex];
  const isLive = match.state === 'in';
  const isPost = match.state === 'post';
  const isSubscribed = subscribedIds.includes(match.id);

  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-white via-[#F0F6FF] to-[#DBEAFE] dark:from-[#1B2233] dark:via-[#14171F] dark:to-[#0D0F14] border border-blue-200 dark:border-white/[0.1] p-6 sm:p-7 shadow-[0_12px_32px_rgba(37,99,235,0.14)] dark:shadow-[0_14px_40px_rgba(0,0,0,0.45)]">
      {/* Subtle ambient glow */}
      <div
        className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-[280px] h-[160px] rounded-full bg-blue-400/20 dark:bg-[#5C7CFA]/18 blur-3xl"
        aria-hidden="true"
      />

      {/* Header row */}
      <div className="relative flex items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold tracking-wider shrink-0 ${
              isLive
                ? 'bg-red-500/15 dark:bg-[#F04438]/20 text-red-700 dark:text-[#F97066] border border-red-300 dark:border-[#F04438]/40'
                : 'bg-blue-600 dark:bg-[#5C7CFA]/20 text-white dark:text-[#9FB2FF] border border-blue-600 dark:border-[#758EFF]/35'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>{isLive ? 'LIVE NOW' : 'BIG MATCH'}</span>
          </span>
          <span className="text-[13px] font-semibold text-blue-900/75 dark:text-[#B8BDC7] truncate">
            {match.leagueName}
          </span>
        </div>

        {featuredList.length > 1 && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label="Previous big match"
              onClick={() => setIndex((i) => (i - 1 + featuredList.length) % featuredList.length)}
              className="w-8 h-8 rounded-full bg-white dark:bg-white/[0.06] hover:bg-blue-50 dark:hover:bg-white/[0.12] border border-blue-200 dark:border-white/[0.08] inline-flex items-center justify-center text-blue-700 dark:text-white cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Next big match"
              onClick={() => setIndex((i) => (i + 1) % featuredList.length)}
              className="w-8 h-8 rounded-full bg-white dark:bg-white/[0.06] hover:bg-blue-50 dark:hover:bg-white/[0.12] border border-blue-200 dark:border-white/[0.08] inline-flex items-center justify-center text-blue-700 dark:text-white cursor-pointer transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Main spacious matchup showcase (NO spoiler predicted score!) */}
      <button
        type="button"
        onClick={() => onSelectMatch(match.id)}
        className="relative w-full grid grid-cols-[1fr_auto_1fr] items-center gap-4 sm:gap-6 text-center cursor-pointer group focus-visible:outline-none"
      >
        {/* Home Team */}
        <div className="flex flex-col items-center gap-3 min-w-0">
          <div className="p-2 rounded-2xl bg-white dark:bg-white/[0.04] shadow-sm dark:shadow-none group-hover:scale-105 transition-transform">
            <TeamCrest
              src={match.home.logo}
              name={match.home.name}
              abbreviation={match.home.abbreviation}
              color={match.home.color}
              size="xl"
            />
          </div>
          <span className="text-[16px] sm:text-[18px] font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
            {match.home.shortName}
          </span>
        </div>

        {/* Center Time / Live Score */}
        <div className="flex flex-col items-center justify-center min-w-[78px] sm:min-w-[96px]">
          {isLive || isPost ? (
            <>
              <div className="font-mono-num text-[30px] sm:text-[34px] font-extrabold text-slate-900 dark:text-white leading-none tracking-tight">
                {match.home.score} <span className="text-blue-400 dark:text-[#6B7280] text-[22px]">-</span> {match.away.score}
              </div>
              <span
                className={`mt-2 text-[12.5px] font-extrabold font-mono-num ${
                  isLive ? 'text-red-600 dark:text-[#F04438]' : 'text-slate-500 dark:text-[#98A0AD]'
                }`}
              >
                {isLive ? match.displayClock || 'LIVE' : 'FULL TIME'}
              </span>
            </>
          ) : (
            <>
              <div className="text-[20px] sm:text-[23px] font-extrabold text-slate-900 dark:text-white font-mono-num tracking-tight">
                {formatFeaturedTime(match.date)}
              </div>
              <span className="mt-1.5 text-[12px] font-bold uppercase tracking-widest text-blue-600 dark:text-[#8DA2FF]">
                VS
              </span>
            </>
          )}
        </div>

        {/* Away Team */}
        <div className="flex flex-col items-center gap-3 min-w-0">
          <div className="p-2 rounded-2xl bg-white dark:bg-white/[0.04] shadow-sm dark:shadow-none group-hover:scale-105 transition-transform">
            <TeamCrest
              src={match.away.logo}
              name={match.away.name}
              abbreviation={match.away.abbreviation}
              color={match.away.color}
              size="xl"
            />
          </div>
          <span className="text-[16px] sm:text-[18px] font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
            {match.away.shortName}
          </span>
        </div>
      </button>

      {/* Open, relaxed footer row */}
      <div className="relative mt-6 pt-4 border-t border-blue-200 dark:border-white/[0.07] flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onSelectMatch(match.id)}
          className="text-[13.5px] font-semibold text-blue-700 dark:text-[#B8C4FF] hover:text-blue-900 dark:hover:text-white transition-colors cursor-pointer text-left"
        >
          Tap match to scroll down for details &amp; predictions →
        </button>

        <button
          type="button"
          aria-label={isSubscribed ? `Disable alerts for ${match.name}` : `Enable alerts for ${match.name}`}
          onClick={() => onToggleAlert(match)}
          className={`w-10 h-10 rounded-full inline-flex items-center justify-center shrink-0 border transition-all active:scale-95 cursor-pointer ${
            isSubscribed
              ? 'bg-blue-600 dark:bg-[#5C7CFA] border-blue-600 dark:border-[#8DA2FF] text-white shadow-[0_0_16px_rgba(37,99,235,0.4)] dark:shadow-[0_0_16px_rgba(92,124,250,0.45)]'
              : 'bg-white dark:bg-white/[0.05] border-blue-200 dark:border-white/[0.12] text-blue-700 dark:text-[#D1D5DB] hover:border-blue-500 dark:hover:border-[#758EFF]'
          }`}
        >
          {isSubscribed ? <BellRing className="w-[18px] h-[18px]" /> : <Bell className="w-[18px] h-[18px]" />}
        </button>
      </div>

      {/* Subtle page dots if multiple big matches */}
      {featuredList.length > 1 && (
        <div className="relative flex items-center justify-center gap-2 mt-4">
          {featuredList.map((fm, i) => (
            <button
              key={fm.id}
              type="button"
              aria-label={`Show featured match ${i + 1}`}
              onClick={() => setIndex(i)}
              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                i === safeIndex ? 'w-6 bg-blue-600 dark:bg-[#8DA2FF]' : 'w-1.5 bg-blue-300 dark:bg-white/25 hover:bg-blue-400 dark:hover:bg-white/45'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
