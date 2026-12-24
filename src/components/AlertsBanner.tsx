import { Bell, Clock, Flag, Play, ShieldAlert, Target, Volume2, X } from 'lucide-react';
import { MatchAlertEvent, MatchAlertType } from '../lib/notifications';

import {
  getAlternateCdnUrl,
  markLogoProxyUnavailable,
  shouldUseLogoProxy,
  toLogoProxyUrl,
  upgradeToHttpsUrl,
} from '../lib/logoResolver';

interface AlertsBannerProps {
  alert: MatchAlertEvent | null;
  onDismiss: () => void;
  onOpenMatch?: (matchId: string) => void;
}

const ALERT_STYLES: Record<MatchAlertType, { badge: string; accent: string; label: string; Icon: typeof Bell }> = {
  goal: {
    badge: 'bg-[#32D583] text-black',
    accent: 'border-[#32D583]/60',
    label: 'GOAL',
    Icon: Target,
  },
  penalty: {
    badge: 'bg-[#FDB022] text-black',
    accent: 'border-[#FDB022]/60',
    label: 'PEN',
    Icon: Flag,
  },
  correction: {
    badge: 'bg-[#F04438] text-white',
    accent: 'border-[#F04438]/60',
    label: 'CORR',
    Icon: ShieldAlert,
  },
  redcard: {
    badge: 'bg-[#F04438] text-white',
    accent: 'border-[#F04438]/60',
    label: 'RED',
    Icon: ShieldAlert,
  },
  kickoff: {
    badge: 'bg-[#758EFF] text-black',
    accent: 'border-[#758EFF]/60',
    label: 'LIVE',
    Icon: Play,
  },
  secondhalf: {
    badge: 'bg-[#758EFF] text-black',
    accent: 'border-[#758EFF]/60',
    label: '2H',
    Icon: Play,
  },
  halftime: {
    badge: 'bg-[#121A2E] text-[#8DA2FF] border border-[#5C7CFA]/40',
    accent: 'border-[#5C7CFA]/45',
    label: 'HT',
    Icon: Clock,
  },
  fulltime: {
    badge: 'bg-[#5C7CFA] text-white',
    accent: 'border-[#5C7CFA]/55',
    label: 'FT',
    Icon: Flag,
  },
  soon: {
    badge: 'bg-[#5C7CFA] text-white',
    accent: 'border-[#5C7CFA]/60',
    label: 'SOON',
    Icon: Bell,
  },
};

export function AlertsBanner({ alert, onDismiss, onOpenMatch }: AlertsBannerProps) {
  if (!alert) return null;
  const style = ALERT_STYLES[alert.type];
  const Icon = style.Icon;
  const directLogo = alert.teamLogo ? upgradeToHttpsUrl(alert.teamLogo) : '';
  const initialLogoSrc = directLogo
    ? shouldUseLogoProxy()
      ? toLogoProxyUrl(directLogo)
      : directLogo
    : '';

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-32px)] max-w-[430px]">
      <div
        role="status"
        aria-live="assertive"
        onClick={() => {
          if (onOpenMatch && alert.matchId !== 'test') onOpenMatch(alert.matchId);
          onDismiss();
        }}
        className={`flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-[#0B0E14]/95 backdrop-blur-xl border ${style.accent} shadow-[0_16px_44px_rgba(0,0,0,0.85)] cursor-pointer`}
      >
        {initialLogoSrc ? (
          <img
            src={initialLogoSrc}
            alt={alert.teamName || ''}
            width={40}
            height={40}
            referrerPolicy="no-referrer"
            onError={(e) => {
              const el = e.currentTarget;
              if (!el.dataset.directTried && directLogo && el.src !== directLogo) {
                markLogoProxyUnavailable();
                el.dataset.directTried = '1';
                el.src = directLogo;
              } else if (!el.dataset.altTried && directLogo) {
                const alt = getAlternateCdnUrl(directLogo);
                el.dataset.altTried = '1';
                if (alt && alt !== el.src) {
                  el.src = alt;
                } else {
                  el.style.display = 'none';
                }
              } else {
                el.style.display = 'none';
              }
            }}
            className="w-10 h-10 block rounded-full object-contain bg-[#06080C] border border-[#5C7CFA]/20 p-1.5 shrink-0"
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-[#121A2E] border border-[#5C7CFA]/25 flex items-center justify-center shrink-0 text-[#8DA2FF]">
            <Icon className="w-4.5 h-4.5" />
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-black tracking-wide ${style.badge}`}>
              {style.label}
            </span>
            {alert.minute && (
              <span className="text-[11px] font-mono-num text-[#8E94A0]">{alert.minute}</span>
            )}
            <Volume2 className="w-3.5 h-3.5 text-[#758EFF] ml-auto shrink-0" />
          </div>
          <div className="text-[14px] font-bold text-white break-words leading-snug">{alert.title}</div>
          <div className="text-[12px] text-[#B8BDC7] break-words leading-snug mt-0.5">{alert.body}</div>
        </div>

        <button
          type="button"
          aria-label="Dismiss alert"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          className="w-8 h-8 rounded-full flex items-center justify-center text-[#8E94A0] hover:text-white hover:bg-[#5C7CFA]/15 shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
