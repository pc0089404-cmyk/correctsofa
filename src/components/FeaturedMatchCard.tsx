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
  const statusBlob = `${match.statusName} ${match.statusDetail} ${match.shortDetail}`.toLowerCase();
  const isPostponed = /postp|canc|aban|susp|forfeit/.test(statusBlob);
  const isDelayedStatus = /delay|interrupt/.test(statusBlob);
  const kickoffMs = new Date(match.date).getTime();
  const ageMs = Number.isFinite(kickoffMs) ? Date.now() - kickoffMs : 0;
  const isOverdue =
    match.state === 'pre' &&
    !isPostponed &&
    !isDelayedStatus &&
    Number.isFinite(kickoffMs) &&
    ageMs >= 15 * 60_000 &&
    ageMs <= 8 * 3600_000;
  const isDelayed = isDelayedStatus || isOverdue;
  const isLive = match.state === 'in' && !isPostponed && !isDelayedStatus;
  const isPost = match.state === 'post' && !isPostponed && !isDelayedStatus;
  const isSubscribed = subscribedIds.includes(match.id);

  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0F1629] via-[#0A0D15] to-[#06080D] border border-[#5C7CFA]/25 p-6 sm:p-7 shadow-[0_14px_40px_rgba(0,0,0,0.55)]">
      {/* Subtle ambient blue glow */}
      <div
        className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-[280px] h-[160px] rounded-full bg-[#5C7CFA]/18 blur-3xl"
        aria-hidden="true"
      />

      {/* Header row */}
      <div className="relative flex items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold tracking-wider shrink-0 ${
              isLive
                ? 'bg-[#F04438]/20 text-[#F97066] border border-[#F04438]/40'
                : 'bg-[#5C7CFA]/20 text-[#9FB2FF] border border-[#758EFF]/35'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>{isLive ? 'LIVE NOW' : 'BIG MATCH'}</span>
          </span>
          <span className="text-[13px] font-semibold text-[#B8BDC7] truncate">
            {match.leagueName}
          </span>
        </div>

        {featuredList.length > 1 && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label="Previous big match"
              onClick={() => setIndex((i) => (i - 1 + featuredList.length) % featuredList.length)}
              className="w-8 h-8 rounded-full bg-[#06080C]/80 hover:bg-[#5C7CFA]/20 border border-[#5C7CFA]/25 inline-flex items-center justify-center text-[#8DA2FF] hover:text-white cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Next big match"
              onClick={() => setIndex((i) => (i + 1) % featuredList.length)}
              className="w-8 h-8 rounded-full bg-[#06080C]/80 hover:bg-[#5C7CFA]/20 border border-[#5C7CFA]/25 inline-flex items-center justify-center text-[#8DA2FF] hover:text-white cursor-pointer transition-colors"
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
          <div className="p-2 rounded-2xl bg-white/[0.04] border border-white/[0.05] group-hover:scale-105 transition-transform">
            <TeamCrest
              src={match.home.logo}
              name={match.home.name}
              abbreviation={match.home.abbreviation}
              color={match.home.color}
              size="xl"
            />
          </div>
          <span className="text-[16px] sm:text-[18px] font-bold text-white leading-snug line-clamp-2">
            {match.home.shortName}
          </span>
        </div>

        {/* Center Time / Live Score */}
        <div className="flex flex-col items-center justify-center min-w-[78px] sm:min-w-[96px]">
          {isDelayed || isPostponed ? (
            <>
              <div className="text-[19px] sm:text-[21px] font-extrabold text-white font-mono-num tracking-tight">
                {formatFeaturedTime(match.date)}
              </div>
              <span className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-[11px] font-extrabold text-[#FBBF24]">
                {isPostponed ? 'Postponed' : 'Delayed'}
              </span>
            </>
          ) : isLive || isPost ? (
            <>
              <div className="font-mono-num text-[30px] sm:text-[34px] font-extrabold text-white leading-none tracking-tight">
                {match.home.score} <span className="text-[#6B7280] text-[22px]">-</span> {match.away.score}
              </div>
              <span
                className={`mt-2 text-[12.5px] font-extrabold font-mono-num ${
                  isLive ? 'text-[#F04438]' : 'text-[#98A0AD]'
                }`}
              >
                {isLive ? match.displayClock || 'LIVE' : 'FULL TIME'}
              </span>
            </>
          ) : (
            <>
              <div className="text-[20px] sm:text-[23px] font-extrabold text-white font-mono-num tracking-tight">
                {formatFeaturedTime(match.date)}
              </div>
              <span className="mt-1.5 text-[12px] font-bold uppercase tracking-widest text-[#8DA2FF]">
                VS
              </span>
            </>
          )}
        </div>

        {/* Away Team */}
        <div className="flex flex-col items-center gap-3 min-w-0">
          <div className="p-2 rounded-2xl bg-white/[0.04] border border-white/[0.05] group-hover:scale-105 transition-transform">
            <TeamCrest
              src={match.away.logo}
              name={match.away.name}
              abbreviation={match.away.abbreviation}
              color={match.away.color}
              size="xl"
            />
          </div>
          <span className="text-[16px] sm:text-[18px] font-bold text-white leading-snug line-clamp-2">
            {match.away.shortName}
          </span>
        </div>
      </button>

      {/* Open, relaxed footer row */}
      <div className="relative mt-6 pt-4 border-t border-white/[0.07] flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onSelectMatch(match.id)}
          className="text-[13.5px] font-semibold text-[#8DA2FF] hover:text-white transition-colors cursor-pointer text-left"
        >
          Tap match to scroll down for details &amp; predictions →
        </button>

        <button
          type="button"
          aria-label={isSubscribed ? `Disable alerts for ${match.name}` : `Enable alerts for ${match.name}`}
          onClick={() => onToggleAlert(match)}
          className={`w-10 h-10 rounded-full inline-flex items-center justify-center shrink-0 border transition-all active:scale-95 cursor-pointer ${
            isSubscribed
              ? 'bg-[#5C7CFA] border-[#8DA2FF] text-white shadow-[0_0_16px_rgba(92,124,250,0.45)]'
              : 'bg-[#06080C] border-[#5C7CFA]/25 text-[#8DA2FF] hover:border-[#758EFF] hover:text-white'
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
                i === safeIndex ? 'w-6 bg-[#5C7CFA]' : 'w-1.5 bg-white/25 hover:bg-white/45'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
