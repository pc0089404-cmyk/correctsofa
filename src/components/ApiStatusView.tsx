import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Database,
  KeyRound,
  RefreshCw,
  Server,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { ProviderStatusItem, ProviderStatusReport } from '../types';

interface ApiStatusViewProps {
  onBack: () => void;
}

function statusMeta(p: ProviderStatusItem) {
  switch (p.status) {
    case 'ok':
      return {
        label: p.mode === 'live_key' ? 'Connected' : 'Active (Free)',
        cls: 'bg-[#10B981]/15 border-[#10B981]/40 text-[#34D399]',
        Icon: CheckCircle2,
      };
    case 'unconfigured':
      return {
        label: 'Key Missing',
        cls: 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#FBBF24]',
        Icon: KeyRound,
      };
    case 'cooldown':
      return {
        label: 'Paused (429)',
        cls: 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#FBBF24]',
        Icon: AlertTriangle,
      };
    case 'limit_reached':
      return {
        label: 'Limit Reserve',
        cls: 'bg-[#F43F5E]/15 border-[#F43F5E]/40 text-[#FDA4AF]',
        Icon: AlertTriangle,
      };
    default:
      return {
        label: 'Error',
        cls: 'bg-[#F43F5E]/15 border-[#F43F5E]/40 text-[#FDA4AF]',
        Icon: XCircle,
      };
  }
}

export function ApiStatusView({ onBack }: ApiStatusViewProps) {
  const [report, setReport] = useState<ProviderStatusReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await fetch(`/api/providers/status?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = (await r.json()) as ProviderStatusReport;
      setReport(data);
    } catch {
      setError('Could not load API status from the server.');
    } finally {
      setLoading(false);
    }
  }, []);

  const runLiveTest = useCallback(async () => {
    setTesting(true);
    setError('');
    try {
      const r = await fetch('/api/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = (await r.json()) as ProviderStatusReport;
      setReport(data);
    } catch {
      setError('Live test failed to reach the server.');
    } finally {
      setTesting(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  return (
    <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-5 pb-32 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-[#0B1020] border border-[#22D3EE]/30 text-[14px] font-bold text-white hover:border-[#22D3EE] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4.5 h-4.5 text-[#22D3EE]" />
          <span>Settings</span>
        </button>

        <button
          type="button"
          onClick={runLiveTest}
          disabled={testing}
          className="h-11 px-4 rounded-full bg-gradient-to-r from-[#10B981] to-[#06B6D4] text-[#04131A] text-[13.5px] font-extrabold inline-flex items-center gap-2 hover:opacity-95 disabled:opacity-60 transition-opacity cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${testing ? 'animate-spin' : ''}`} />
          <span>{testing ? 'Testing…' : 'Run Live Test'}</span>
        </button>
      </div>

      <div>
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-[#06B6D4]/15 border border-[#06B6D4]/35 text-[#22D3EE] flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-[22px] font-display font-bold text-white leading-tight">
              Football API Status &amp; Diagnostics
            </h1>
            <p className="text-[13px] text-[#94A3B8]">
              Server-side keys only · automatic fallback order &amp; quota tracking
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl bg-[#F43F5E]/15 border border-[#F43F5E]/40 px-4 py-3 text-[13px] text-[#FDA4AF]">
          {error}
        </div>
      )}

      {/* Fallback order & cache overview */}
      {report && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="rounded-3xl bg-[#0B1020] border border-[#5C7CFA]/25 p-4 space-y-2">
            <div className="flex items-center gap-2 text-[12.5px] font-bold text-[#22D3EE]">
              <Server className="w-4 h-4" />
              <span>Fallback Priority Order</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-white">
              {report.providers.map((p, idx) => (
                <span key={p.id} className="inline-flex items-center gap-1.5">
                  <span className="px-2.5 py-1 rounded-xl bg-[#131B30] border border-[#263354]">
                    {idx + 1}. {p.name.replace('Football API', '').replace('Free API ', '').trim()}
                  </span>
                </span>
              ))}
            </div>
          </div>

          <div className="rounded-3xl bg-[#0B1020] border border-[#10B981]/25 p-4 space-y-2">
            <div className="flex items-center gap-2 text-[12.5px] font-bold text-[#34D399]">
              <Database className="w-4 h-4" />
              <span>Shared Server Cache</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center font-mono-num">
              <div className="rounded-xl bg-[#131B30] py-2 border border-[#263354]">
                <div className="text-[16px] font-extrabold text-white">{report.cache.dailyEntries}</div>
                <div className="text-[10.5px] text-[#94A3B8]">Daily</div>
              </div>
              <div className="rounded-xl bg-[#131B30] py-2 border border-[#263354]">
                <div className="text-[16px] font-extrabold text-white">{report.cache.playerEntries}</div>
                <div className="text-[10.5px] text-[#94A3B8]">Players</div>
              </div>
              <div className="rounded-xl bg-[#131B30] py-2 border border-[#263354]">
                <div className="text-[16px] font-extrabold text-white">{report.cache.leagueEntries}</div>
                <div className="text-[10.5px] text-[#94A3B8]">Leagues</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Provider cards */}
      {loading && !report ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 rounded-3xl bg-[#0B1020] border border-[#263354]" />
          ))}
        </div>
      ) : (
        <div className="space-y-3.5">
          {(report?.providers || []).map((p) => {
            const meta = statusMeta(p);
            const StatusIcon = meta.Icon;
            const usedPct =
              p.requestsLimit && p.requestsRemaining !== null
                ? Math.min(100, Math.max(0, Math.round(((p.requestsLimit - p.requestsRemaining) / p.requestsLimit) * 100)))
                : null;

            return (
              <div
                key={p.id}
                className="rounded-3xl bg-[#0B1020] border border-[#263354] p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono-num font-bold text-[#94A3B8] px-2 py-0.5 rounded-lg bg-[#141E36] border border-[#263354]">
                        #{p.priority}
                      </span>
                      <h2 className="text-[16px] font-display font-bold text-white truncate">
                        {p.name}
                      </h2>
                    </div>
                    <p className="text-[12px] text-[#94A3B8] mt-1">
                      {p.docsBaseUrl}
                      {p.keyEnvVar ? ` · Secret: ${p.keyEnvVar}` : ' · No key required'}
                    </p>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[12px] font-bold shrink-0 ${meta.cls}`}
                  >
                    <StatusIcon className="w-3.5 h-3.5" />
                    <span>{meta.label}</span>
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-center font-mono-num">
                  <div className="rounded-2xl bg-[#11192C] border border-[#263354] py-2.5 px-2">
                    <div className="text-[10.5px] text-[#94A3B8] font-sans">Matches Found</div>
                    <div className="text-[18px] font-extrabold text-white mt-0.5">{p.lastMatchCount}</div>
                  </div>
                  <div className="rounded-2xl bg-[#11192C] border border-[#263354] py-2.5 px-2">
                    <div className="text-[10.5px] text-[#94A3B8] font-sans">Requests Used</div>
                    <div className="text-[18px] font-extrabold text-[#22D3EE] mt-0.5">{p.requestsUsed}</div>
                  </div>
                  <div className="rounded-2xl bg-[#11192C] border border-[#263354] py-2.5 px-2">
                    <div className="text-[10.5px] text-[#94A3B8] font-sans">Latency</div>
                    <div className="text-[18px] font-extrabold text-[#34D399] mt-0.5">
                      {p.lastLatencyMs !== null ? `${p.lastLatencyMs}ms` : '--'}
                    </div>
                  </div>
                </div>

                {p.requestsLimit !== null && p.requestsRemaining !== null && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11.5px] text-[#CBD5E1]">
                      <span>Quota Remaining</span>
                      <span className="font-mono-num font-bold">
                        {p.requestsRemaining} / {p.requestsLimit} (switches at {p.reserveThreshold})
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#19233C] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          p.requestsRemaining <= p.reserveThreshold
                            ? 'bg-[#F43F5E]'
                            : usedPct !== null && usedPct >= 75
                              ? 'bg-[#F59E0B]'
                              : 'bg-gradient-to-r from-[#10B981] to-[#06B6D4]'
                        }`}
                        style={{ width: `${usedPct ?? 0}%` }}
                      />
                    </div>
                  </div>
                )}

                {p.lastError && (
                  <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 px-3.5 py-2.5 text-[12px] text-[#FDE68A]">
                    {p.lastError}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-2xl bg-[#0B1020] border border-[#5C7CFA]/20 p-4 flex items-start gap-3 text-[12.5px] text-[#94A3B8]">
        <ShieldCheck className="w-5 h-5 text-[#34D399] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          API secrets stay strictly on the server and are never sent to the browser. Add{' '}
          <strong className="text-white">HIGHLIGHTLY_KEY</strong>,{' '}
          <strong className="text-white">RAPIDAPI_KEY</strong>, and{' '}
          <strong className="text-white">SPORTSDB_KEY</strong> in the AI Studio Secrets panel, then restart to activate them automatically.
        </p>
      </div>
    </div>
  );
}
