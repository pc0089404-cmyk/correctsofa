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
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] text-[14px] font-bold text-slate-900 dark:text-white hover:border-blue-500 dark:hover:border-[#758EFF] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4.5 h-4.5" />
          <span>Back</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] text-[13.5px] font-bold text-slate-700 dark:text-[#B8BDC7] hover:text-slate-900 dark:hover:text-white hover:border-blue-500 dark:hover:border-[#758EFF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Settings className="w-4 h-4 text-blue-600 dark:text-[#8DA2FF]" />
          <span>Sound Settings</span>
        </button>
      </div>

      {/* Title */}
      <div>
        <h1 className="text-[24px] font-display font-bold text-slate-900 dark:text-white tracking-tight">
          Followed &amp; Messages
        </h1>
        <p className="text-[14px] text-slate-600 dark:text-[#8E94A0] mt-1">
          Matches you follow or favorite, and live match alert messages
        </p>
      </div>

      {/* Followed & Favorite Matches Section */}
      <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.06] rounded-3xl overflow-hidden shadow-sm">
        <div className="px-5 py-4 border-b border-blue-100 dark:border-white/[0.06] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Star className="w-4.5 h-4.5 text-amber-500 dark:text-[#FDB022]" />
            <h2 className="text-[16px] font-bold text-slate-900 dark:text-white">Your Followed Matches</h2>
          </div>
          <span className="text-[13px] font-mono-num font-bold text-blue-700 dark:text-[#8E94A0]">
            {followedMatches.length}
          </span>
        </div>

        {followedMatches.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2.5">
            <Bell className="w-9 h-9 text-blue-300 dark:text-[#3D424D] mx-auto" />
            <p className="text-[15.5px] font-bold text-slate-900 dark:text-[#EAECEF]">No followed matches yet</p>
            <p className="text-[13.5px] text-slate-600 dark:text-[#8E94A0] max-w-sm mx-auto leading-relaxed">
              Tap the Bell or Favorite Star on any match to track it here and receive live messages.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-blue-100 dark:divide-white/[0.05]">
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
                  className="flex items-center gap-3.5 px-5 py-4 hover:bg-blue-50/70 dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
                  onClick={() => onSelectMatch(m.id)}
                >
                  <div className="w-[62px] shrink-0 text-center">
                    {isLive ? (
                      <span className="text-[13px] font-extrabold font-mono-num text-red-600 dark:text-[#F04438]">
                        {m.displayClock || 'LIVE'}
                      </span>
                    ) : (
                      <span className="text-[13px] font-semibold font-mono-num text-slate-600 dark:text-[#98A0AD]">
                        {isPost ? 'FT' : kickoff}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="text-[12px] text-slate-500 dark:text-[#8E94A0] truncate">{m.leagueName}</div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TeamCrest
                          src={m.home.logo}
                          name={m.home.name}
                          abbreviation={m.home.abbreviation}
                          color={m.home.color}
                          size="md"
                        />
                        <span className="text-[15px] font-semibold text-slate-900 dark:text-white truncate">
                          {m.home.shortName}
                        </span>
                      </div>
                      {(isLive || isPost) && (
                        <span className="text-[16px] font-bold font-mono-num text-slate-900 dark:text-white">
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
                        <span className="text-[15px] font-semibold text-slate-900 dark:text-white truncate">
                          {m.away.shortName}
                        </span>
                      </div>
                      {(isLive || isPost) && (
                        <span className="text-[16px] font-bold font-mono-num text-slate-900 dark:text-white">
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
                    className="w-11 h-11 rounded-full bg-blue-50 dark:bg-[#5C7CFA]/20 border border-blue-200 dark:border-[#758EFF]/40 text-blue-600 dark:text-[#8DA2FF] flex items-center justify-center shrink-0 hover:bg-blue-600 dark:hover:bg-[#5C7CFA] hover:text-white transition-colors cursor-pointer"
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
      <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.06] rounded-3xl overflow-hidden shadow-sm">
        <div className="px-5 py-4 border-b border-blue-100 dark:border-white/[0.06] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-4.5 h-4.5 text-blue-600 dark:text-[#8DA2FF]" />
            <h2 className="text-[16px] font-bold text-slate-900 dark:text-white">Match Messages</h2>
          </div>
          {alertHistory.length > 0 && (
            <button
              type="button"
              onClick={onClearMessages}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-50 dark:bg-white/[0.06] hover:bg-blue-100 dark:hover:bg-white/[0.12] text-[12px] font-bold text-blue-700 dark:text-[#B8BDC7] hover:text-blue-900 dark:hover:text-white cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {alertHistory.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <p className="text-[15px] font-bold text-slate-900 dark:text-[#EAECEF]">No match messages yet</p>
            <p className="text-[13.5px] text-slate-600 dark:text-[#8E94A0] max-w-sm mx-auto">
              Goals, penalties, kickoff, half-time, and full-time updates for your followed matches will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-blue-100 dark:divide-white/[0.05]">
            {alertHistory.slice(0, 30).map((item) => {
              const clickable = item.matchId && item.matchId !== 'test';
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!clickable}
                  onClick={() => clickable && onSelectMatch(item.matchId)}
                  className={`w-full px-5 py-4 flex items-center justify-between gap-3 text-left transition-colors ${
                    clickable ? 'hover:bg-blue-50/70 dark:hover:bg-white/[0.03] cursor-pointer' : 'cursor-default'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-bold text-slate-900 dark:text-white break-words leading-snug">{item.title}</div>
                    <div className="text-[13.5px] text-slate-600 dark:text-[#98A0AD] break-words leading-snug mt-0.5">{item.body}</div>
                  </div>
                  <span className="text-[12px] font-mono-num text-slate-500 dark:text-[#8E94A0] shrink-0">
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
