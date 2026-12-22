import React from 'react';
import { Activity, Clock, Zap } from 'lucide-react';
import { MatchItem, MatchSummary } from '../types';

interface MatchPitchTrackerProps {
  match: MatchItem;
  summary: MatchSummary | null;
}

export function MatchPitchTracker({ match, summary: _summary }: MatchPitchTrackerProps) {
  const isLive = match.state === 'in';
  const isPost = match.state === 'post';
  const possessionH = 50 + (match.home.score - match.away.score) * 8 + 2;
  const possessionA = 100 - possessionH;

  // Approximate ball position along the pitch (0% = Home goal line, 50% = Center circle, 100% = Away goal line)
  const ballPos = isLive ? 42 + Math.sin(Date.now() / 1400) * 28 : 50;

  // Parse elapsed minute for Sofascore timeline bar
  const clockStr = match.displayClock || (isPost ? '90\'' : match.shortDetail || '0\'');
  const minuteNum = Number.parseInt(clockStr.replace(/\D/g, ''), 10) || (isPost ? 90 : isLive ? 45 : 0);
  const timeProgressPct = Math.min(100, Math.max(0, (minuteNum / 90) * 100));
  const timeLeftMin = Math.max(0, 90 - minuteNum);

  return (
    <div className="rounded-3xl bg-[#121418] border border-white/[0.08] p-4 sm:p-5 space-y-4 shadow-xl overflow-hidden relative">
      {/* Header bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-[#5C7CFA]/20 flex items-center justify-center text-[#8DA2FF]">
            <Activity className="w-3.5 h-3.5" />
          </div>
          <span className="text-[14px] font-bold text-white tracking-tight">Sofascore Live Match &amp; Radar</span>
        </div>
        {isLive ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F04438]/20 border border-[#F04438]/40 text-[10.5px] font-extrabold text-[#F97066]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#F04438] animate-ping" />
            LIVE RADAR
          </span>
        ) : (
          <span className="text-[11.5px] font-mono-num text-[#8E94A0]">
            {isPost ? 'Full-Time Radar' : 'Kickoff Soon'}
          </span>
        )}
      </div>

      {/* Sofascore Long Timeline Box Showing Time Left */}
      <div className="rounded-2xl bg-[#191C23] border border-white/[0.07] p-3 space-y-2">
        <div className="flex items-center justify-between text-[11.5px] font-mono-num text-[#B8BDC7]">
          <span className="flex items-center gap-1 font-bold text-white">
            <Clock className="w-3.5 h-3.5 text-[#32D583]" />
            Match Timeline
          </span>
          <span className="text-[#32D583] font-bold">
            {isPost ? 'Match Ended (90\')' : isLive ? `${minuteNum}' elapsed · ${timeLeftMin} min left` : 'Pre-Match'}
          </span>
        </div>
        <div className="relative w-full h-3 bg-black/60 rounded-full overflow-hidden p-0.5 border border-white/[0.06]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#5C7CFA] via-[#32D583] to-[#F04438] transition-all duration-500"
            style={{ width: `${isPost ? 100 : timeProgressPct}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[10.5px] font-mono-num text-[#8E94A0] px-1">
          <span>0'</span>
          <span>15'</span>
          <span>30'</span>
          <span className="text-white font-bold">HT (45')</span>
          <span>60'</span>
          <span>75'</span>
          <span className="text-[#32D583] font-bold">FT (90')</span>
        </div>
      </div>

      {/* Miniature Sofascore-Style Green Pitch Field Graphic */}
      <div className="relative w-full h-36 sm:h-40 rounded-2xl bg-[#1A3A2A] border border-[#2B543D] overflow-hidden shadow-inner flex flex-col justify-between p-3">
        {/* Pitch markings overlay */}
        <div className="absolute inset-0 pointer-events-none opacity-25">
          {/* Halfway line */}
          <div className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-white -translate-x-1/2" />
          {/* Center circle */}
          <div className="absolute top-1/2 left-1/2 w-14 h-14 rounded-full border border-white -translate-x-1/2 -translate-y-1/2" />
          {/* Home penalty box */}
          <div className="absolute top-1/2 left-0 w-10 h-20 border-r border-y border-white -translate-y-1/2" />
          {/* Away penalty box */}
          <div className="absolute top-1/2 right-0 w-10 h-20 border-l border-y border-white -translate-y-1/2" />
        </div>

        {/* Top Teams Legend */}
        <div className="relative z-10 flex items-center justify-between text-[12px] font-bold text-white/90">
          <span className="bg-black/40 px-2 py-0.5 rounded-md truncate max-w-[45%]">
            {match.home.shortName}
          </span>
          <span className="bg-black/40 px-2 py-0.5 rounded-md truncate max-w-[45%] text-right">
            {match.away.shortName}
          </span>
        </div>

        {/* Animated Ball & Radar / Tracking dots */}
        <div className="relative z-10 my-auto h-8 flex items-center">
          <div className="w-full relative">
            {/* Field axis track */}
            <div className="w-full h-1 bg-white/20 rounded-full" />
            {/* Moving Ball Indicator */}
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 transition-all duration-700 ease-out flex items-center justify-center"
              style={{ left: `${Math.max(10, Math.min(90, ballPos))}%` }}
            >
              <div className="relative flex items-center justify-center">
                <span className="absolute w-5 h-5 rounded-full bg-[#32D583]/40 animate-ping" />
                <div className="w-4 h-4 rounded-full bg-white shadow-[0_0_12px_#32D583] flex items-center justify-center text-[9px] font-black text-black">
                  ⚽
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Possession & Attack Pressure */}
        <div className="relative z-10 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono-num text-[#A0ABC0]">
            <span>Possession {Math.max(35, Math.min(65, possessionH))}%</span>
            <span className="text-[#32D583] font-bold flex items-center gap-1">
              <Zap className="w-3 h-3" /> Pressure Flow
            </span>
            <span>Possession {Math.max(35, Math.min(65, possessionA))}%</span>
          </div>
          <div className="w-full h-1.5 bg-black/50 rounded-full overflow-hidden flex">
            <div className="bg-[#758EFF] h-full transition-all" style={{ width: `${Math.max(35, Math.min(65, possessionH))}%` }} />
            <div className="bg-[#32D583] h-full transition-all" style={{ width: `${Math.max(35, Math.min(65, possessionA))}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}
