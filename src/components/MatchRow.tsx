import { memo } from 'react';
import { Bell, BellRing } from 'lucide-react';
import { MatchItem } from '../types';
import { TeamCrest } from './TeamCrest';

interface MatchRowProps {
  match: MatchItem;
  selected: boolean;
  isSubscribed: boolean;
  onSelect: () => void;
  onToggleAlert: () => void;
}

function formatKickoffTime(isoDate: string): string {
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return '--:--';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
  } catch {
    return '--:--';
  }
}

export const MatchRow = memo(function MatchRow({
  match,
  selected,
  isSubscribed,
  onSelect,
  onToggleAlert,
}: MatchRowProps) {
  const isLive = match.state === 'in';
  const isPost = match.state === 'post';
  const isPostponed = match.shortDetail.toLowerCase().includes('postp');
  const isHT = isLive && match.shortDetail.toUpperCase().includes('HT');
  const kickoffMs = new Date(match.date).getTime();
  const isOverdue =
    !isLive &&
    !isPost &&
    !isPostponed &&
    Number.isFinite(kickoffMs) &&
    Date.now() - kickoffMs >= 15 * 60_000;

  const timeLabel = isLive
    ? isHT
      ? 'HT'
      : match.displayClock || 'LIVE'
    : isPost
      ? isPostponed
        ? 'PPD'
        : 'FT'
      : formatKickoffTime(match.date);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`flex items-center gap-4 px-5 py-4.5 cursor-pointer transition-colors border-b border-blue-100 dark:border-white/[0.06] last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 dark:focus-visible:ring-[#758EFF] ${
        selected ? 'bg-blue-50 dark:bg-[#1F232C]' : 'hover:bg-blue-50/60 dark:hover:bg-white/[0.035]'
      }`}
    >
      {/* Left Time / Live Clock column */}
      <div className="w-[70px] shrink-0 flex flex-col items-center justify-center text-center leading-tight">
        {isLive ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-[13.5px] font-extrabold text-red-600 dark:text-[#F04438] font-mono-num">
              <span className="w-2 h-2 rounded-full bg-red-600 dark:bg-[#F04438] animate-pulse" aria-hidden="true" />
              {timeLabel}
            </span>
            <span className="text-[10.5px] font-bold text-red-600/90 dark:text-[#F04438]/90 mt-1 tracking-wider">
              LIVE
            </span>
          </>
        ) : (
          <>
            <span
              className={`text-[13.5px] font-semibold whitespace-nowrap ${
                isPost ? 'text-slate-500 dark:text-[#8E94A0]' : 'text-blue-900 dark:text-[#C4CBD6]'
              }`}
            >
              {timeLabel}
            </span>
            {isOverdue && (
              <span className="text-[10px] font-bold text-amber-600 dark:text-[#FDB022] mt-1 tracking-wide">
                Delayed
              </span>
            )}
          </>
        )}
      </div>

      {/* Subtle Vertical Hairline */}
      <div className="w-px h-12 bg-blue-200 dark:bg-white/[0.09] shrink-0" aria-hidden="true" />

      {/* Clean, Spacious Team Crest + Name Rows (NO predicted scores cluttering list!) */}
      <div className="flex-1 min-w-0 space-y-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <TeamCrest
            src={match.home.logo}
            name={match.home.name}
            abbreviation={match.home.abbreviation}
            color={match.home.color}
            size="md"
          />
          <span
            className={`text-[16px] leading-tight truncate ${
              isPost && match.home.score > match.away.score
                ? 'font-bold text-slate-900 dark:text-white'
                : 'font-semibold text-slate-800 dark:text-[#F1F3F5]'
            }`}
          >
            {match.home.shortName}
          </span>
          {isLive && match.home.varActive && (
            <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 text-amber-700 dark:text-[#FDB022] text-[10px] font-extrabold uppercase tracking-wider animate-pulse">
              VAR
            </span>
          )}
          {isLive && match.home.scoreCorrected && (
            <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded bg-red-500/20 border border-red-500/50 text-red-700 dark:text-[#FF8A80] text-[9.5px] font-extrabold uppercase tracking-wide">
              Score Correction
            </span>
          )}
        </div>

        <div className="flex items-center gap-3.5 min-w-0">
          <TeamCrest
            src={match.away.logo}
            name={match.away.name}
            abbreviation={match.away.abbreviation}
            color={match.away.color}
            size="md"
          />
          <span
            className={`text-[16px] leading-tight truncate ${
              isPost && match.away.score > match.home.score
                ? 'font-bold text-slate-900 dark:text-white'
                : 'font-semibold text-slate-800 dark:text-[#F1F3F5]'
            }`}
          >
            {match.away.shortName}
          </span>
          {isLive && match.away.varActive && (
            <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 text-amber-700 dark:text-[#FDB022] text-[10px] font-extrabold uppercase tracking-wider animate-pulse">
              VAR
            </span>
          )}
          {isLive && match.away.scoreCorrected && (
            <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded bg-red-500/20 border border-red-500/50 text-red-700 dark:text-[#FF8A80] text-[9.5px] font-extrabold uppercase tracking-wide">
              Score Correction
            </span>
          )}
        </div>
      </div>

      {/* Actual Live / Final Score Column ONLY (hidden on upcoming matches) */}
      {(isLive || (isPost && !isPostponed)) && (
        <div className="w-8 shrink-0 flex flex-col items-end justify-center space-y-3 font-mono-num">
          <span
            className={`text-[18px] font-extrabold leading-tight ${
              isLive
                ? 'text-red-600 dark:text-[#F04438]'
                : match.home.score > match.away.score
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-400 dark:text-[#8E94A0]'
            }`}
          >
            {match.home.score}
          </span>
          <span
            className={`text-[18px] font-extrabold leading-tight ${
              isLive
                ? 'text-red-600 dark:text-[#F04438]'
                : match.away.score > match.home.score
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-400 dark:text-[#8E94A0]'
            }`}
          >
            {match.away.score}
          </span>
        </div>
      )}

      {/* Circular Bell Notification Toggle Button */}
      <button
        type="button"
        aria-label={isSubscribed ? `Disable alerts for ${match.name}` : `Enable alerts for ${match.name}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleAlert();
        }}
        className={`w-11 h-11 rounded-full inline-flex items-center justify-center shrink-0 border transition-all active:scale-95 cursor-pointer ${
          isSubscribed
            ? 'bg-blue-600 dark:bg-[#5C7CFA] border-blue-500 dark:border-[#8DA2FF] text-white shadow-[0_0_16px_rgba(37,99,235,0.35)] dark:shadow-[0_0_16px_rgba(92,124,250,0.45)]'
            : 'bg-white dark:bg-transparent border-blue-200 dark:border-[#343842] text-blue-700 dark:text-[#C4CBD6] hover:border-blue-500 dark:hover:border-[#758EFF] hover:text-blue-600 dark:hover:text-[#758EFF]'
        }`}
      >
        {isSubscribed ? (
          <BellRing className="w-[19px] h-[19px]" />
        ) : (
          <Bell className="w-[19px] h-[19px]" />
        )}
      </button>
    </div>
  );
});
