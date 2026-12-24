import { memo } from 'react';
import { Bell, BellRing } from 'lucide-react';
import { MatchItem } from '../types';
import { getLiveHalfInfo } from '../lib/liveTime';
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
  const statusBlob = `${match.statusName} ${match.statusDetail} ${match.shortDetail}`.toLowerCase();
  const isPostponed = /postp|canc|aban|susp|forfeit/.test(statusBlob);
  const isDelayedStatus = /delay|interrupt/.test(statusBlob);
  const isLive = match.state === 'in' && !isPostponed && !isDelayedStatus;
  const isPost = match.state === 'post' && !isPostponed && !isDelayedStatus;
  const liveInfo = getLiveHalfInfo(match);
  const kickoffMs = new Date(match.date).getTime();
  const ageMs = Number.isFinite(kickoffMs) ? Date.now() - kickoffMs : 0;
  const isOverdue =
    !isLive &&
    !isPost &&
    !isPostponed &&
    !isDelayedStatus &&
    Number.isFinite(kickoffMs) &&
    ageMs >= 15 * 60_000 &&
    ageMs <= 8 * 3600_000;
  const isDelayed = isDelayedStatus || isOverdue;

  const timeLabel = isLive
    ? liveInfo.compactTimeLabel || 'LIVE'
    : isPostponed
      ? 'PPD'
      : isPost
        ? 'FT'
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
      className={`flex items-center gap-3.5 sm:gap-4 px-4 sm:px-5 py-4.5 cursor-pointer transition-colors border-b border-white/[0.06] last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#758EFF] ${
        selected ? 'bg-[#111829]' : 'hover:bg-[#5C7CFA]/[0.06]'
      }`}
    >
      {/* Left Time / Live Red Clock column */}
      <div className="w-[82px] shrink-0 flex flex-col items-center justify-center text-center leading-tight">
        {isLive ? (
          <span className="inline-flex items-center gap-1.5 text-[13.5px] font-extrabold text-[#F43F5E] font-mono-num">
            <span className="w-2 h-2 rounded-full bg-[#F43F5E] animate-pulse" aria-hidden="true" />
            {timeLabel}
          </span>
        ) : (
          <>
            <span
              className={`text-[13.5px] font-semibold whitespace-nowrap ${
                isPost || isPostponed ? 'text-[#8E94A0]' : 'text-[#C4CBD6]'
              }`}
            >
              {timeLabel}
            </span>
            {isDelayed && (
              <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-[9.5px] font-bold text-[#FBBF24]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
                <span>Delayed</span>
              </span>
            )}
          </>
        )}
      </div>

      {/* Subtle Vertical Hairline */}
      <div className="w-px h-12 bg-[#5C7CFA]/20 shrink-0" aria-hidden="true" />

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
                ? 'font-bold text-white'
                : 'font-semibold text-[#F1F3F5]'
            }`}
          >
            {match.home.shortName}
          </span>
          {isLive && match.home.varActive && (
            <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded bg-[#5C7CFA]/20 border border-[#5C7CFA]/50 text-[#8DA2FF] text-[10px] font-extrabold uppercase tracking-wider animate-pulse">
              VAR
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
                ? 'font-bold text-white'
                : 'font-semibold text-[#F1F3F5]'
            }`}
          >
            {match.away.shortName}
          </span>
          {isLive && match.away.varActive && (
            <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded bg-[#5C7CFA]/20 border border-[#5C7CFA]/50 text-[#8DA2FF] text-[10px] font-extrabold uppercase tracking-wider animate-pulse">
              VAR
            </span>
          )}
        </div>
      </div>

      {/* Actual Live / Final Score Column ONLY (never show 0-0 on delayed/postponed/upcoming) */}
      {(isLive || (isPost && !isPostponed && !isDelayed)) && (
        <div className="w-8 shrink-0 flex flex-col items-end justify-center space-y-3 font-mono-num">
          <span
            className={`text-[18px] font-extrabold leading-tight ${
              isLive
                ? 'text-[#F04438]'
                : match.home.score > match.away.score
                  ? 'text-white'
                  : 'text-[#8E94A0]'
            }`}
          >
            {match.home.score}
          </span>
          <span
            className={`text-[18px] font-extrabold leading-tight ${
              isLive
                ? 'text-[#F04438]'
                : match.away.score > match.home.score
                  ? 'text-white'
                  : 'text-[#8E94A0]'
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
            ? 'bg-[#5C7CFA] border-[#8DA2FF] text-white shadow-[0_0_16px_rgba(92,124,250,0.45)]'
            : 'bg-[#06080C] border-[#5C7CFA]/25 text-[#8DA2FF] hover:border-[#758EFF] hover:text-white'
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
