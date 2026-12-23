import { useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { StandingRow } from '../types';
import { TeamCrest } from './TeamCrest';
import { fetchStandingsWithFallback } from '../lib/liveFallback';

const STANDINGS_LEAGUES = [
  { slug: 'eng.1', label: 'Premier League', country: 'England' },
  { slug: 'esp.1', label: 'LaLiga', country: 'Spain' },
  { slug: 'ita.1', label: 'Serie A', country: 'Italy' },
  { slug: 'ger.1', label: 'Bundesliga', country: 'Germany' },
  { slug: 'fra.1', label: 'Ligue 1', country: 'France' },
  { slug: 'por.1', label: 'Primeira Liga', country: 'Portugal' },
  { slug: 'ned.1', label: 'Eredivisie', country: 'Netherlands' },
  { slug: 'sco.1', label: 'Scottish Premiership', country: 'Scotland' },
  { slug: 'tur.1', label: 'Süper Lig', country: 'Turkey' },
  { slug: 'ind.1', label: 'Indian Super League', country: 'India' },
];

interface StandingsViewProps {
  onBack: () => void;
}

export function StandingsView({ onBack }: StandingsViewProps) {
  const [league, setLeague] = useState('eng.1');
  const [rows, setRows] = useState<StandingRow[]>([]);
  const [leagueName, setLeagueName] = useState('Premier League');
  const [country, setCountry] = useState('England');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchStandings = async (target: string) => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchStandingsWithFallback(target);
      if (data.error) {
        setError(data.error);
        setRows([]);
      } else {
        setRows(data.rows);
        setLeagueName(data.leagueName || target);
        setCountry(data.country || '');
      }
    } catch {
      setError('Unable to reach standings feed.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStandings(league);
  }, [league]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 pb-32 space-y-5">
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
          onClick={() => fetchStandings(league)}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full text-[13.5px] font-bold text-slate-900 dark:text-white bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] hover:border-blue-500 dark:hover:border-[#758EFF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div>
        <h1 className="text-[24px] font-display font-bold text-slate-900 dark:text-white tracking-tight">
          {leagueName} Standings
        </h1>
        <p className="text-[14px] text-slate-600 dark:text-[#8E94A0] mt-1">
          {country} · Live season league table
        </p>
      </div>

      {/* League selector pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {STANDINGS_LEAGUES.map((lg) => (
          <button
            key={lg.slug}
            type="button"
            onClick={() => setLeague(lg.slug)}
            className={`h-10 px-4 text-[13px] font-bold rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              league === lg.slug
                ? 'bg-blue-600 dark:bg-white text-white dark:text-black shadow-sm'
                : 'bg-white dark:bg-[#15171A] text-slate-700 dark:text-[#B8BDC7] border border-blue-200 dark:border-white/[0.08] hover:text-blue-700 dark:hover:text-white'
            }`}
          >
            {lg.label}
          </button>
        ))}
      </div>

      <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.06] rounded-3xl overflow-hidden shadow-sm">
        {loading ? (
          <div className="divide-y divide-blue-100 dark:divide-white/[0.06]">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="h-14 px-5 flex items-center gap-4 animate-pulse">
                <div className="w-7 h-4 bg-blue-100 dark:bg-white/[0.08] rounded" />
                <div className="w-44 h-4 bg-blue-100 dark:bg-white/[0.08] rounded" />
                <div className="ml-auto w-28 h-4 bg-blue-100 dark:bg-white/[0.08] rounded" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="p-10 text-center">
            <p className="text-[14.5px] text-slate-600 dark:text-[#B8BDC7] mb-4">{error}</p>
            <button
              type="button"
              onClick={() => fetchStandings(league)}
              className="h-11 px-6 text-[13.5px] font-bold text-white dark:text-black bg-blue-600 dark:bg-white rounded-full cursor-pointer"
            >
              Try Again
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-[14.5px] text-slate-600 dark:text-[#8E94A0]">
            No table entries available for this competition right now.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[12.5px] font-bold text-blue-800 dark:text-[#8E94A0] bg-blue-50/90 dark:bg-[#0F1115] border-b border-blue-200 dark:border-white/[0.06]">
                  <th className="py-3.5 pl-4 pr-2 w-12">#</th>
                  <th className="py-3.5 px-2">Club</th>
                  <th className="py-3.5 px-2 text-right w-12">P</th>
                  <th className="py-3.5 px-2 text-right w-12 hidden sm:table-cell">W</th>
                  <th className="py-3.5 px-2 text-right w-12 hidden sm:table-cell">D</th>
                  <th className="py-3.5 px-2 text-right w-12 hidden sm:table-cell">L</th>
                  <th className="py-3.5 px-2 text-right w-14 hidden md:table-cell">GF</th>
                  <th className="py-3.5 px-2 text-right w-14 hidden md:table-cell">GA</th>
                  <th className="py-3.5 px-2 text-right w-14">GD</th>
                  <th className="py-3.5 pl-2 pr-4 text-right w-14">PTS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-100 dark:divide-white/[0.05] text-[14.5px]">
                {rows.map((row) => (
                  <tr key={row.teamId} className="hover:bg-blue-50/60 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="py-3.5 pl-4 pr-2 font-mono-num font-bold text-slate-700 dark:text-[#B8BDC7]">
                      <span
                        className={`inline-flex items-center justify-center w-7 h-7 rounded-lg text-[13px] ${
                          row.rank <= 4
                            ? 'bg-blue-100 dark:bg-[#5C7CFA]/20 text-blue-700 dark:text-[#8DA2FF]'
                            : row.rank >= rows.length - 2
                              ? 'bg-red-100 dark:bg-[#F04438]/20 text-red-700 dark:text-[#F97066]'
                              : ''
                        }`}
                      >
                        {row.rank}
                      </span>
                    </td>
                    <td className="py-3.5 px-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <TeamCrest src={row.logo} name={row.teamName} abbreviation={row.teamName.slice(0, 2)} size="md" />
                        <span className="font-semibold text-slate-900 dark:text-white truncate">{row.teamName}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-700 dark:text-[#B8BDC7]">{row.played}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-500 dark:text-[#8E94A0] hidden sm:table-cell">{row.won}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-500 dark:text-[#8E94A0] hidden sm:table-cell">{row.drawn}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-500 dark:text-[#8E94A0] hidden sm:table-cell">{row.lost}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-500 dark:text-[#8E94A0] hidden md:table-cell">{row.goalsFor}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-500 dark:text-[#8E94A0] hidden md:table-cell">{row.goalsAgainst}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-700 dark:text-[#B8BDC7]">
                      {row.goalDiff > 0 ? `+${row.goalDiff}` : row.goalDiff}
                    </td>
                    <td className="py-3.5 pl-2 pr-4 text-right font-mono-num font-bold text-blue-700 dark:text-white text-[15.5px]">
                      {row.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
