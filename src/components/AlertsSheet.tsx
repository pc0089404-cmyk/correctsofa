import { ArrowLeft, Bell, BellOff, MessageSquare, Settings, Star, Trash2 } from 'lucide-react';
import { MatchItem } from '../types';
import { MatchAlertEvent } from '../lib/notifications';
import { TeamCrest } from './TeamCrest';

interface AlertsSheetProps {
  subscribedIds: string[];
  favorites: string[];
  matches: MatchItem[];
  alertHistory: MatchAlertEvent[];
  onBack: () => void;
  onOpenSettings: () => void;
  onUnsubscribe: (matchId: string) => void;
  onToggleFavorite: (matchId: string) => void;
  onSelectMatch: (matchId: string) => void;
  onClearMessages: () => void;
}

export function AlertsSheet({
  subscribedIds,
  favorites,
  matches,
  alertHistory,
  onBack,
  onOpenSettings,
  onUnsubscribe,
  onToggleFavorite,
  onSelectMatch,
  onClearMessages,
}: AlertsSheetProps) {
  const followedIds = Array.from(new Set([...subscribedIds, ...favorites]));
  const followedMatches = followedIds
    .map((id) => matches.find((m) => m.id === id))
    .filter((m): m is MatchItem => Boolean(m));

  return (
    <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-5 pb-32 space-y-6">
      {/* Clean Page Back Header */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-[#0B0E14] border border-[#5C7CFA]/25 text-[14px] font-bold text-white hover:border-[#5C7CFA] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4.5 h-4.5 text-[#8DA2FF]" />
          <span>Back</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-[#0B0E14] border border-[#5C7CFA]/25 text-[13.5px] font-bold text-[#B8BDC7] hover:text-white hover:border-[#5C7CFA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Settings className="w-4 h-4 text-[#8DA2FF]" />
          <span>Sound Settings</span>
        </button>
      </div>

      {/* Title */}
      <div>
        <h1 className="text-[24px] font-display font-bold text-white tracking-tight">
          Followed &amp; Messages
        </h1>
        <p className="text-[14px] text-[#8E94A0] mt-1">
          Matches you follow or favorite, and live match alert messages
        </p>
      </div>

      {/* Followed & Favorite Matches Section */}
      <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#5C7CFA]/15 flex items-center justify-between bg-[#07090E]">
          <div className="flex items-center gap-2.5">
            <Star className="w-4.5 h-4.5 text-[#FDB022]" />
            <h2 className="text-[16px] font-bold text-white">Your Followed Matches</h2>
          </div>
          <span className="text-[13px] font-mono-num font-bold text-[#8DA2FF]">
            {followedMatches.length}
          </span>
        </div>

        {followedMatches.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2.5">
            <Bell className="w-9 h-9 text-[#5C7CFA]/40 mx-auto" />
            <p className="text-[15.5px] font-bold text-[#EAECEF]">No followed matches yet</p>
            <p className="text-[13.5px] text-[#8E94A0] max-w-sm mx-auto leading-relaxed">
              Tap the Bell or Favorite Star on any match to track it here and receive live messages.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#5C7CFA]/15">
            {followedMatches.map((m) => {
              const hasBell = subscribedIds.includes(m.id);
              const isFav = favorites.includes(m.id);
              const isLive = m.state === 'in';
              const isPost = m.state === 'post';
              const kickoff = new Date(m.date).toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
                hour12: true,
              }).toLowerCase();

              return (
                <div
                  key={m.id}
                  className="flex items-center gap-3.5 px-5 py-4 hover:bg-[#111829] transition-colors cursor-pointer"
                  onClick={() => onSelectMatch(m.id)}
                >
                  <div className="w-[62px] shrink-0 text-center">
                    {isLive ? (
                      <span className="text-[13px] font-extrabold font-mono-num text-[#F04438]">
                        {m.displayClock || 'LIVE'}
                      </span>
                    ) : (
                      <span className="text-[13px] font-semibold font-mono-num text-[#98A0AD]">
                        {isPost ? 'FT' : kickoff}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="text-[12px] text-[#8E94A0] truncate">{m.leagueName}</div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TeamCrest
                          src={m.home.logo}
                          name={m.home.name}
                          abbreviation={m.home.abbreviation}
                          color={m.home.color}
                          size="md"
                        />
                        <span className="text-[15px] font-semibold text-white truncate">
                          {m.home.shortName}
                        </span>
                      </div>
                      {(isLive || isPost) && (
                        <span className="text-[16px] font-bold font-mono-num text-white">
                          {m.home.score}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TeamCrest
                          src={m.away.logo}
                          name={m.away.name}
                          abbreviation={m.away.abbreviation}
                          color={m.away.color}
                          size="md"
                        />
                        <span className="text-[15px] font-semibold text-white truncate">
                          {m.away.shortName}
                        </span>
                      </div>
                      {(isLive || isPost) && (
                        <span className="text-[16px] font-bold font-mono-num text-white">
                          {m.away.score}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label={`Remove ${m.name} from followed alerts`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (hasBell) onUnsubscribe(m.id);
                      if (isFav) onToggleFavorite(m.id);
                    }}
                    className="w-11 h-11 rounded-full bg-[#121A2E] border border-[#5C7CFA]/40 text-[#8DA2FF] flex items-center justify-center shrink-0 hover:bg-[#5C7CFA] hover:text-white transition-colors cursor-pointer"
                  >
                    <BellOff className="w-4.5 h-4.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Match Messages Feed */}
      <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#5C7CFA]/15 flex items-center justify-between gap-3 bg-[#07090E]">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-4.5 h-4.5 text-[#8DA2FF]" />
            <h2 className="text-[16px] font-bold text-white">Match Messages</h2>
          </div>
          {alertHistory.length > 0 && (
            <button
              type="button"
              onClick={onClearMessages}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#111829] border border-[#5C7CFA]/25 hover:bg-[#5C7CFA]/20 text-[12px] font-bold text-[#B8BDC7] hover:text-white cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {alertHistory.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <p className="text-[15px] font-bold text-[#EAECEF]">No match messages yet</p>
            <p className="text-[13.5px] text-[#8E94A0] max-w-sm mx-auto">
              Goals, penalties, kickoff, half-time, and full-time updates for your followed matches will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#5C7CFA]/15">
            {alertHistory.slice(0, 30).map((item) => {
              const clickable = item.matchId && item.matchId !== 'test';
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!clickable}
                  onClick={() => clickable && onSelectMatch(item.matchId)}
                  className={`w-full px-5 py-4 flex items-center justify-between gap-3 text-left transition-colors ${
                    clickable ? 'hover:bg-[#111829] cursor-pointer' : 'cursor-default'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-bold text-white break-words leading-snug">{item.title}</div>
                    <div className="text-[13.5px] text-[#98A0AD] break-words leading-snug mt-0.5">{item.body}</div>
                  </div>
                  <span className="text-[12px] font-mono-num text-[#8DA2FF] shrink-0">
                    {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
