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
    <div className="rounded-3xl bg-[#0B0E14] border border-[#5C7CFA]/20 p-4 sm:p-5 space-y-4 shadow-xl overflow-hidden relative">
      {/* Header bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-[#121A2E] border border-[#5C7CFA]/30 flex items-center justify-center text-[#8DA2FF]">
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
      <div className="rounded-2xl bg-[#06080C] border border-[#5C7CFA]/20 p-3 space-y-2">
        <div className="flex items-center justify-between text-[11.5px] font-mono-num text-[#B8BDC7]">
          <span className="flex items-center gap-1 font-bold text-white">
            <Clock className="w-3.5 h-3.5 text-[#8DA2FF]" />
            Match Timeline
          </span>
          <span className="text-[#8DA2FF] font-bold">
            {isPost ? 'Match Ended (90\')' : isLive ? `${minuteNum}' elapsed · ${timeLeftMin} min left` : 'Pre-Match'}
          </span>
        </div>
        <div className="relative w-full h-3 bg-[#0B0E14] rounded-full overflow-hidden p-0.5 border border-[#5C7CFA]/20">
          <div
            className="h-full rounded-full bg-[#5C7CFA] transition-all duration-500"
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
          <span className="text-[#8DA2FF] font-bold">FT (90')</span>
        </div>
      </div>

      {/* Miniature Dark Pitch Field Graphic */}
      <div className="relative w-full h-36 sm:h-40 rounded-2xl bg-[#08121E] border border-[#5C7CFA]/30 overflow-hidden shadow-inner flex flex-col justify-between p-3">
        {/* Pitch markings overlay */}
        <div className="absolute inset-0 pointer-events-none opacity-20">
          {/* Halfway line */}
          <div className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-[#8DA2FF] -translate-x-1/2" />
          {/* Center circle */}
          <div className="absolute top-1/2 left-1/2 w-14 h-14 rounded-full border border-[#8DA2FF] -translate-x-1/2 -translate-y-1/2" />
          {/* Home penalty box */}
          <div className="absolute top-1/2 left-0 w-10 h-20 border-r border-y border-[#8DA2FF] -translate-y-1/2" />
          {/* Away penalty box */}
          <div className="absolute top-1/2 right-0 w-10 h-20 border-l border-y border-[#8DA2FF] -translate-y-1/2" />
        </div>

        {/* Top Teams Legend */}
        <div className="relative z-10 flex items-center justify-between text-[12px] font-bold text-white/90">
          <span className="bg-black/60 border border-[#5C7CFA]/20 px-2 py-0.5 rounded-md truncate max-w-[45%]">
            {match.home.shortName}
          </span>
          <span className="bg-black/60 border border-[#5C7CFA]/20 px-2 py-0.5 rounded-md truncate max-w-[45%] text-right">
            {match.away.shortName}
          </span>
        </div>

        {/* Animated Ball & Radar / Tracking dots */}
        <div className="relative z-10 my-auto h-8 flex items-center">
          <div className="w-full relative">
            {/* Field axis track */}
            <div className="w-full h-1 bg-[#5C7CFA]/25 rounded-full" />
            {/* Moving Ball Indicator */}
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 transition-all duration-700 ease-out flex items-center justify-center"
              style={{ left: `${Math.max(10, Math.min(90, ballPos))}%` }}
            >
              <div className="relative flex items-center justify-center">
                <span className="absolute w-5 h-5 rounded-full bg-[#5C7CFA]/50 animate-ping" />
                <div className="w-4 h-4 rounded-full bg-[#8DA2FF] shadow-[0_0_12px_#5C7CFA] flex items-center justify-center text-[9px] font-black text-black">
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
            <span className="text-[#8DA2FF] font-bold flex items-center gap-1">
              <Zap className="w-3 h-3" /> Pressure Flow
            </span>
            <span>Possession {Math.max(35, Math.min(65, possessionA))}%</span>
          </div>
          <div className="w-full h-1.5 bg-black/60 rounded-full overflow-hidden flex">
            <div className="bg-[#5C7CFA] h-full transition-all" style={{ width: `${Math.max(35, Math.min(65, possessionH))}%` }} />
            <div className="bg-[#93B4FF] h-full transition-all" style={{ width: `${Math.max(35, Math.min(65, possessionA))}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}
