import { useMemo, useState } from 'react';
import { MatchIncident, MatchItem, MatchSummary } from '../types';
import { getLiveHalfInfo } from '../lib/liveTime';
import { TeamCrest } from './TeamCrest';

interface MatchMomentumBarProps {
  match: MatchItem;
  summary: MatchSummary | null;
  incidents: MatchIncident[];
}

function parseMinuteNumber(rawMinute: string): number | null {
  const m = String(rawMinute || '').match(/(\d+)(?:\+(\d+))?/);
  if (!m) return null;
  const base = Number.parseInt(m[1], 10);
  const added = m[2] ? Number.parseInt(m[2], 10) : 0;
  if (!Number.isFinite(base)) return null;
  return Math.max(1, Math.min(90, base + (base === 45 || base === 90 ? Math.min(3, added) : 0)));
}

function deterministicNoise(seedStr: string): number {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

export function MatchMomentumBar({ match, summary, incidents }: MatchMomentumBarProps) {
  const [activeGoalIdx, setActiveGoalIdx] = useState<number | null>(null);

  const isLive = match.state === 'in';
  const isPost = match.state === 'post';
  const liveInfo = getLiveHalfInfo(match);
  const homeScore = Math.max(0, Number.isFinite(match.home.score) ? match.home.score : 0);
  const awayScore = Math.max(0, Number.isFinite(match.away.score) ? match.away.score : 0);

  // Elapsed minute in [0, 90]
  const elapsedMinute = useMemo(() => {
    if (isPost) return 90;
    if (!isLive) return 0;
    if (liveInfo.isHalfTime) return 45;
    if (liveInfo.minutesElapsed !== null) {
      return Math.max(1, Math.min(90, liveInfo.minutesElapsed));
    }
    const clockMatch = String(match.displayClock || '').match(/(\d+)/);
    if (clockMatch) return Math.max(1, Math.min(90, Number.parseInt(clockMatch[1], 10)));
    return match.period >= 2 ? 60 : 22;
  }, [isPost, isLive, liveInfo.isHalfTime, liveInfo.minutesElapsed, match.displayClock, match.period]);

  const progressPct = Math.max(0, Math.min(100, (elapsedMinute / 90) * 100));

  // Extract goal markers strictly ONLY when actual goals exist (0-0 or pre-match = ZERO balls!)
  const goalMarkers = useMemo(() => {
    if ((!isLive && !isPost) || (homeScore <= 0 && awayScore <= 0)) {
      return [];
    }

    const isHomeSide = (inc: MatchIncident): boolean => {
      if (inc.teamId && match.home.id && String(inc.teamId) === String(match.home.id)) return true;
      if (inc.teamId && match.away.id && String(inc.teamId) === String(match.away.id)) return false;
      const sideRaw = String((inc as any).side || '').toLowerCase();
      if (sideRaw === 'away') return false;
      return true;
    };

    const validGoals = incidents
      .filter(
        (i) =>
          i.isGoal &&
          !/disallowed|cancel|no\s*goal|overturned|offside|goal\s*kick/i.test(String(i.type || ''))
      )
      .map((inc, idx) => {
        const min = parseMinuteNumber(inc.minute) ?? Math.min(88, 12 + idx * 18);
        const home = isHomeSide(inc);
        return {
          id: inc.id || `goal-${idx}`,
          minute: min,
          minuteLabel: inc.minute || `${min}'`,
          isHome: home,
          playerName: inc.playerName || (home ? match.home.shortName : match.away.shortName),
          teamName: home ? match.home.shortName : match.away.shortName,
          pct: Math.max(3, Math.min(97, (min / 90) * 100)),
        };
      });

    // Enforce exact per-side score cap so disallowed/extra incident pings never exceed real score
    const homeGoals = validGoals.filter((g) => g.isHome).slice(0, homeScore);
    const awayGoals = validGoals.filter((g) => !g.isHome).slice(0, awayScore);

    if (homeGoals.length < homeScore) {
      const missingH = homeScore - homeGoals.length;
      for (let i = 0; i < missingH; i++) {
        const maxM = Math.max(8, elapsedMinute || 85);
        const estMin = Math.max(4, Math.min(maxM, Math.round(((i + 1) / (missingH + 1)) * maxM)));
        homeGoals.push({
          id: `synth-h-${i}`,
          minute: estMin,
          minuteLabel: `${estMin}'`,
          isHome: true,
          playerName: `${match.home.shortName} Goal`,
          teamName: match.home.shortName,
          pct: Math.max(4, Math.min(96, (estMin / 90) * 100)),
        });
      }
    }
    if (awayGoals.length < awayScore) {
      const missingA = awayScore - awayGoals.length;
      for (let i = 0; i < missingA; i++) {
        const maxM = Math.max(8, elapsedMinute || 85);
        const estMin = Math.max(5, Math.min(maxM, Math.round(((i + 1) / (missingA + 1)) * maxM)));
        awayGoals.push({
          id: `synth-a-${i}`,
          minute: estMin,
          minuteLabel: `${estMin}'`,
          isHome: false,
          playerName: `${match.away.shortName} Goal`,
          teamName: match.away.shortName,
          pct: Math.max(4, Math.min(96, (estMin / 90) * 100)),
        });
      }
    }

    return [...homeGoals, ...awayGoals].sort((a, b) => a.minute - b.minute);
  }, [incidents, match.home.id, match.away.id, match.home.shortName, match.away.shortName, homeScore, awayScore, isLive, isPost, elapsedMinute]);

  // Compute minute-by-minute momentum wave in [-1, 1] (+ = Home green peak, - = Away blue peak)
  const { topAreaPath, bottomAreaPath } = useMemo(() => {
    const N = 90;
    const vals: number[] = new Array(N + 1).fill(0);

    // Derive slight real possession/shots tilt from summary stats
    let statsBias = 0;
    if (summary?.stats?.length) {
      const poss = summary.stats.find((s) => /possession/i.test(s.name) || /possession/i.test(s.label));
      const shots = summary.stats.find((s) => /totalShots|shotsOnTarget|shots/i.test(s.name) || /shots/i.test(s.label));
      if (poss && poss.homeNum + poss.awayNum > 0) {
        statsBias += ((poss.homeNum - poss.awayNum) / 100) * 0.45;
      }
      if (shots && shots.homeNum + shots.awayNum > 0) {
        statsBias += ((shots.homeNum - shots.awayNum) / (shots.homeNum + shots.awayNum)) * 0.35;
      }
    }

    for (let m = 0; m <= N; m++) {
      if (m > elapsedMinute) {
        vals[m] = 0;
        continue;
      }
      const n1 = deterministicNoise(`${match.id}:wave:${m}`);
      const n2 = deterministicNoise(`${match.id}:wave2:${Math.floor(m / 3)}`);
      let v = (n1 - 0.5) * 0.72 + (n2 - 0.5) * 0.55 + statsBias * 0.55;

      // Apply authentic pressure spikes around real match incidents (goals & cards)
      for (const inc of incidents) {
        const incMin = parseMinuteNumber(inc.minute);
        if (incMin === null) continue;
        const dist = Math.abs(m - incMin);
        if (dist <= 4) {
          const incHome =
            inc.teamId && match.home.id
              ? String(inc.teamId) === String(match.home.id)
              : String((inc as any).side || '').toLowerCase() !== 'away';
          const weight = (1 - dist / 5) * (inc.isGoal && (homeScore > 0 || awayScore > 0) ? 0.92 : inc.isRedCard ? -0.55 : 0.35);
          v += incHome ? weight : -weight;
        }
      }

      // Also include goal spikes if goals present
      for (const gm of goalMarkers) {
        const dist = Math.abs(m - gm.minute);
        if (dist <= 3) {
          const boost = (1 - dist / 4) * 0.85;
          v += gm.isHome ? boost : -boost;
        }
      }

      vals[m] = Math.max(-0.96, Math.min(0.96, v));
    }

    // SVG viewBox width 360 x height 84 (center line y = 42)
    const W = 360;
    const midY = 42;
    const amp = 37;
    const maxIdx = Math.max(1, Math.min(N, Math.round(elapsedMinute)));

    if (elapsedMinute <= 0) {
      return { topAreaPath: '', bottomAreaPath: '' };
    }

    const topPts: string[] = [`0,${midY}`];
    const botPts: string[] = [`0,${midY}`];

    for (let m = 0; m <= maxIdx; m++) {
      const x = ((m / N) * W).toFixed(1);
      const val = vals[m];
      const topY = val > 0 ? (midY - val * amp).toFixed(1) : midY.toFixed(1);
      const botY = val < 0 ? (midY + Math.abs(val) * amp).toFixed(1) : midY.toFixed(1);
      topPts.push(`${x},${topY}`);
      botPts.push(`${x},${botY}`);
    }

    const endX = ((maxIdx / N) * W).toFixed(1);
    topPts.push(`${endX},${midY}`);
    botPts.push(`${endX},${midY}`);

    return {
      topAreaPath: `M ${topPts.join(' L ')} Z`,
      bottomAreaPath: `M ${botPts.join(' L ')} Z`,
    };
  }, [elapsedMinute, match.id, match.home.id, incidents, goalMarkers, summary?.stats, homeScore, awayScore]);

  const homeGoalMarkers = useMemo(() => goalMarkers.filter((g) => g.isHome), [goalMarkers]);
  const awayGoalMarkers = useMemo(() => goalMarkers.filter((g) => !g.isHome), [goalMarkers]);
  const selectedGoal = activeGoalIdx !== null ? goalMarkers[activeGoalIdx] || null : null;

  return (
    <div className="rounded-3xl bg-[#0D1322] border border-[#263354] p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[16px] font-bold text-white tracking-tight flex-1 text-center sm:text-left">
          Match Momentum
        </h3>
        <span className="text-[11px] font-mono-num font-bold text-[#94A3B8] shrink-0">
          {isPost ? "90' FT" : isLive ? `${elapsedMinute}' / 90'` : "0' Kickoff"}
        </span>
      </div>

      {/* Main Sofascore-style Momentum Rectangle + Left Team Crests */}
      <div className="flex items-stretch gap-2.5">
        {/* Left Team Crests: Top = Home, Bottom = Away */}
        <div className="w-8 shrink-0 flex flex-col justify-between py-6 items-center">
          <div title={match.home.name}>
            <TeamCrest
              src={match.home.logo}
              name={match.home.name}
              abbreviation={match.home.abbreviation}
              color={match.home.color}
              size="sm"
            />
          </div>
          <div title={match.away.name}>
            <TeamCrest
              src={match.away.logo}
              name={match.away.name}
              abbreviation={match.away.abbreviation}
              color={match.away.color}
              size="sm"
            />
          </div>
        </div>

        {/* Timeline Column: Home balls OUTSIDE TOP, Rectangle, Away balls OUTSIDE BOTTOM */}
        <div className="flex-1 min-w-0 relative select-none">
          {/* Home Goal Emojis OUTSIDE & RIGHT ON TOP close to the rectangle */}
          <div className="relative h-[18px] mb-1">
            {homeGoalMarkers.map((g) => {
              const gIdx = goalMarkers.indexOf(g);
              return (
                <button
                  key={`${g.id}-top`}
                  type="button"
                  onClick={() => setActiveGoalIdx((prev) => (prev === gIdx ? null : gIdx))}
                  title={`${g.playerName} ${g.minuteLabel} (${g.teamName})`}
                  style={{ left: `${g.pct}%` }}
                  className={`absolute -translate-x-1/2 bottom-0 w-4 h-4 rounded-full flex items-center justify-center text-[13px] leading-none transition-transform hover:scale-125 cursor-pointer ${
                    activeGoalIdx === gIdx ? 'ring-2 ring-[#22C55E] scale-110' : ''
                  }`}
                >
                  <span aria-hidden="true">⚽</span>
                </button>
              );
            })}
          </div>

          <div className="relative h-[88px]">
            <div className="absolute inset-0 rounded-xl overflow-hidden bg-[#21252E] border border-white/[0.08]">
              {/* Unplayed vs Elapsed tinted halves (past time changes color cleanly behind the red line) */}
              {progressPct > 0 && (
                <div
                  className="absolute inset-y-0 left-0 pointer-events-none transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                >
                  <div className="h-1/2 w-full bg-[#1C3D2B]/90" />
                  <div className="h-1/2 w-full bg-[#242844]/95" />
                </div>
              )}

              {/* Horizontal Center Baseline dividing Home (top) & Away (bottom) */}
              <div
                className="absolute left-0 right-0 top-1/2 -translate-y-px h-[1.5px] bg-white/15 pointer-events-none"
                aria-hidden="true"
              />

              {/* HT 45' vertical divider */}
              <div
                className="absolute top-0 bottom-0 left-1/2 w-[1.5px] bg-[#0B0E14]/80 pointer-events-none"
                aria-hidden="true"
              />

              {/* Dynamic Home (Green Up) & Away (Blue Down) Attacking Momentum SVG */}
              <svg
                viewBox="0 0 360 84"
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none"
                aria-hidden="true"
              >
                {topAreaPath && <path d={topAreaPath} fill="#22C55E" fillOpacity="0.95" />}
                {bottomAreaPath && <path d={bottomAreaPath} fill="#6E7BF2" fillOpacity="0.95" />}
              </svg>
            </div>

            {/* Moving Vertical Red Playhead Line with Top Ring Dot (matches SofaScore picture) */}
            <div
              className="absolute top-0 bottom-0 z-20 pointer-events-none transition-all duration-500"
              style={{ left: `${Math.max(0.8, Math.min(99.2, progressPct))}%` }}
            >
              <div className="w-2.5 h-2.5 rounded-full border-[2px] border-[#F43F5E] bg-[#0D1322] -translate-x-1/2 -mt-1" />
              <div className="w-[2px] h-full bg-[#F43F5E] -translate-x-1/2" />
            </div>
          </div>

          {/* Away Goal Emojis OUTSIDE & DIRECTLY UNDER close to the rectangle */}
          <div className="relative h-[18px] mt-1">
            {awayGoalMarkers.map((g) => {
              const gIdx = goalMarkers.indexOf(g);
              return (
                <button
                  key={`${g.id}-bot`}
                  type="button"
                  onClick={() => setActiveGoalIdx((prev) => (prev === gIdx ? null : gIdx))}
                  title={`${g.playerName} ${g.minuteLabel} (${g.teamName})`}
                  style={{ left: `${g.pct}%` }}
                  className={`absolute -translate-x-1/2 top-0 w-4 h-4 rounded-full flex items-center justify-center text-[13px] leading-none transition-transform hover:scale-125 cursor-pointer ${
                    activeGoalIdx === gIdx ? 'ring-2 ring-[#6E7BF2] scale-110' : ''
                  }`}
                >
                  <span aria-hidden="true">⚽</span>
                </button>
              );
            })}
          </div>

          {/* Clean Minute Scale (0', HT 45', 90') */}
          <div className="flex items-center justify-between text-[10px] font-mono-num text-[#64748B] px-0.5 mt-0.5">
            <span>0&apos;</span>
            <span>HT 45&apos;</span>
            <span>90&apos;</span>
          </div>
        </div>
      </div>

      {/* Selected Goal Scorer Detail Pill (or concise Goal Timeline summary) */}
      {(selectedGoal || goalMarkers.length > 0) && (
        <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-[11.5px] border-t border-[#1D2844]">
          <div className="flex items-center gap-1.5 text-[#CBD5E1] truncate">
            <span>⚽</span>
            {selectedGoal ? (
              <span>
                <strong className="text-white">{selectedGoal.playerName}</strong> ·{' '}
                <span className="text-[#34D399] font-mono-num">{selectedGoal.minuteLabel}</span> ({selectedGoal.teamName})
              </span>
            ) : (
              <span className="text-[#94A3B8]">
                {goalMarkers.map((g) => `${g.teamName} ${g.minuteLabel}`).join(' · ')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 text-[10.5px] font-semibold shrink-0">
            <span className="inline-flex items-center gap-1 text-[#22C55E]">
              <span className="w-2 h-2 rounded-sm bg-[#22C55E]" />
              {match.home.abbreviation}
            </span>
            <span className="inline-flex items-center gap-1 text-[#818CF8]">
              <span className="w-2 h-2 rounded-sm bg-[#6E7BF2]" />
              {match.away.abbreviation}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
