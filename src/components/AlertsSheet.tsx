import {
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  Clock,
  Flag,
  Play,
  ShieldAlert,
  Target,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MatchItem } from '../types';
import {
  AlertCategoryPrefs,
  MatchAlertEvent,
  MatchAlertType,
  SOUND_PRESETS,
  SoundPresetId,
} from '../lib/notifications';
import { TeamCrest } from './TeamCrest';

interface AlertsSheetProps {
  subscribedIds: string[];
  matches: MatchItem[];
  soundEnabled: boolean;
  soundPreset: SoundPresetId;
  categories: AlertCategoryPrefs;
  browserPermission: NotificationPermission | 'unsupported';
  alertHistory: MatchAlertEvent[];
  onBack: () => void;
  onToggleSound: () => void;
  onSelectPreset: (preset: SoundPresetId) => void;
  onToggleCategory: (cat: keyof AlertCategoryPrefs) => void;
  onRequestPermission: () => void;
  onTestAlert: (type: MatchAlertType) => void;
  onUnsubscribe: (matchId: string) => void;
  onSelectMatch: (matchId: string) => void;
}

export function AlertsSheet({
  subscribedIds,
  matches,
  soundEnabled,
  soundPreset,
  categories,
  browserPermission,
  alertHistory,
  onBack,
  onToggleSound,
  onSelectPreset,
  onToggleCategory,
  onRequestPermission,
  onTestAlert,
  onUnsubscribe,
  onSelectMatch,
}: AlertsSheetProps) {
  const subscribedMatches = subscribedIds
    .map((id) => matches.find((m) => m.id === id))
    .filter((m): m is MatchItem => Boolean(m));

  return (
    <div className="max-w-[720px] mx-auto px-4 sm:px-6 py-4 pb-28 space-y-4">
      {/* Page Back Header */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 h-10 px-3.5 rounded-full bg-[#15171A] border border-white/[0.08] text-[13px] font-bold text-white hover:border-[#758EFF] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <button
          type="button"
          onClick={onToggleSound}
          className={`h-10 px-4 rounded-full text-[12.5px] font-bold flex items-center gap-2 border transition-colors shrink-0 cursor-pointer ${
            soundEnabled
              ? 'bg-[#5C7CFA] border-[#758EFF] text-white'
              : 'bg-[#15171A] border-[#2C2F36] text-[#8E94A0]'
          }`}
        >
          {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
        </button>
      </div>

      {/* Sofascore Sound Style Selector */}
      <div className="bg-[#15171A] border border-white/[0.06] rounded-3xl p-5 space-y-4">
        <div>
          <h2 className="text-[18px] font-bold text-white leading-tight">Notification Sounds</h2>
          <p className="text-[12.5px] text-[#8E94A0] mt-1">
            Tap any sound style to select &amp; preview it
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {SOUND_PRESETS.map((preset) => {
            const active = soundPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset.id)}
                className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-[#5C7CFA]/18 border-[#758EFF] text-white'
                    : 'bg-[#0B0C0E] border-white/[0.06] text-[#EAECEF] hover:border-white/20'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold leading-tight">{preset.label}</div>
                  <div className="text-[11.5px] text-[#8E94A0] mt-0.5">{preset.desc}</div>
                </div>
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                    active ? 'bg-[#5C7CFA] text-white' : 'bg-white/[0.06] text-[#8E94A0]'
                  }`}
                >
                  {active ? <Check className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </div>
              </button>
            );
          })}
        </div>

        {/* Device permission row */}
        <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-3">
          <span className="text-[12.5px] text-[#B8BDC7]">
            {browserPermission === 'granted'
              ? 'Device pop-up alerts active'
              : browserPermission === 'denied'
                ? 'Pop-up alerts blocked in browser settings'
                : browserPermission === 'unsupported'
                  ? 'In-app sound & banner alerts ready'
                  : 'Turn on phone/desktop pop-up notifications'}
          </span>
          {browserPermission === 'default' && (
            <button
              type="button"
              onClick={onRequestPermission}
              className="h-9 px-4 rounded-full bg-white text-black text-[12px] font-bold hover:bg-[#EAECEF] shrink-0 cursor-pointer"
            >
              Enable
            </button>
          )}
        </div>
      </div>

      {/* Official Sofascore 3 Alert Categories */}
      <div className="bg-[#15171A] border border-white/[0.06] rounded-3xl p-5 space-y-3">
        <h3 className="text-[15px] font-bold text-white">Alert Categories</h3>
        {([
          { key: 'scoreGoal' as const, label: 'Score / Goal', desc: 'Goals & penalties (shows scoring team)' },
          { key: 'startFinish' as const, label: 'Start / Finish', desc: 'Kickoff, half-time, 2nd half & full-time' },
          { key: 'info' as const, label: 'Info & Cards', desc: 'Starting soon reminder & red cards' },
        ]).map((cat) => {
          const on = categories[cat.key];
          return (
            <div
              key={cat.key}
              className="flex items-center justify-between gap-4 py-2 border-b border-white/[0.05] last:border-b-0"
            >
              <div className="min-w-0">
                <div className="text-[13.5px] font-bold text-white">{cat.label}</div>
                <div className="text-[11.5px] text-[#8E94A0] mt-0.5">{cat.desc}</div>
              </div>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onToggleCategory(cat.key)}
                className={`w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
                  on ? 'bg-[#5C7CFA]' : 'bg-[#2C2F36]'
                }`}
              >
                <span
                  className={`block w-6 h-6 rounded-full bg-white transition-transform ${
                    on ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          );
        })}
      </div>

      {/* Test Every Alert Sound */}
      <div className="bg-[#15171A] border border-white/[0.06] rounded-3xl p-5 space-y-3.5">
        <div>
          <h3 className="text-[15px] font-bold text-white">Preview Event Sounds</h3>
          <p className="text-[12px] text-[#8E94A0] mt-0.5">Tap any event to hear it now</p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {([
            { type: 'goal' as const, label: 'Goal', Icon: Target, cls: 'bg-[#32D583]/15 border-[#32D583]/35 text-[#32D583]' },
            { type: 'penalty' as const, label: 'Penalty', Icon: Flag, cls: 'bg-[#FDB022]/15 border-[#FDB022]/35 text-[#FDB022]' },
            { type: 'redcard' as const, label: 'Red Card', Icon: ShieldAlert, cls: 'bg-[#F04438]/15 border-[#F04438]/35 text-[#F97066]' },
            { type: 'kickoff' as const, label: 'Kickoff', Icon: Play, cls: 'bg-[#758EFF]/15 border-[#758EFF]/35 text-[#758EFF]' },
            { type: 'halftime' as const, label: 'Half-Time', Icon: Clock, cls: 'bg-white/10 border-white/20 text-white' },
            { type: 'secondhalf' as const, label: '2nd Half', Icon: Play, cls: 'bg-[#758EFF]/15 border-[#758EFF]/35 text-[#758EFF]' },
            { type: 'fulltime' as const, label: 'Full-Time', Icon: Flag, cls: 'bg-white/10 border-white/20 text-white' },
            { type: 'soon' as const, label: 'Soon', Icon: Bell, cls: 'bg-[#5C7CFA]/15 border-[#5C7CFA]/35 text-[#8DA2FF]' },
          ]).map(({ type, label, Icon, cls }) => (
            <button
              key={type}
              type="button"
              onClick={() => onTestAlert(type)}
              className={`h-11 rounded-full border text-[12.5px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.97] transition-all cursor-pointer ${cls}`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Following Matches */}
      <div className="bg-[#15171A] border border-white/[0.06] rounded-3xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-white">Following Matches</h3>
          <span className="px-2.5 py-0.5 rounded-full bg-white/[0.08] text-[11.5px] font-mono-num text-[#B8BDC7]">
            {subscribedIds.length}
          </span>
        </div>

        {subscribedMatches.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <Bell className="w-8 h-8 text-[#3D424D] mx-auto mb-2.5" />
            <p className="text-[14px] font-semibold text-[#EAECEF]">No match alerts active</p>
            <p className="text-[12px] text-[#8E94A0] mt-1">
              Tap the bell button on any match to follow it live.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {subscribedMatches.map((m) => (
              <div
                key={m.id}
                className="flex items-center gap-3.5 px-5 py-3.5 hover:bg-white/[0.03] cursor-pointer"
                onClick={() => onSelectMatch(m.id)}
              >
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="text-[11px] text-[#8E94A0] truncate">{m.leagueName}</div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamCrest src={m.home.logo} name={m.home.name} abbreviation={m.home.abbreviation} color={m.home.color} size="xs" />
                      <span className="text-[13.5px] font-medium text-white truncate">{m.home.shortName}</span>
                    </div>
                    {(m.state === 'in' || m.state === 'post') && (
                      <span className="text-[13.5px] font-bold font-mono-num text-white">{m.home.score}</span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamCrest src={m.away.logo} name={m.away.name} abbreviation={m.away.abbreviation} color={m.away.color} size="xs" />
                      <span className="text-[13.5px] font-medium text-white truncate">{m.away.shortName}</span>
                    </div>
                    {(m.state === 'in' || m.state === 'post') && (
                      <span className="text-[13.5px] font-bold font-mono-num text-white">{m.away.score}</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Mute ${m.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUnsubscribe(m.id);
                  }}
                  className="w-10 h-10 rounded-full bg-[#5C7CFA] text-white flex items-center justify-center shrink-0 hover:bg-[#4C6EF5] cursor-pointer"
                >
                  <BellOff className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Alerts */}
      {alertHistory.length > 0 && (
        <div className="bg-[#15171A] border border-white/[0.06] rounded-3xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.06]">
            <h3 className="text-[15px] font-bold text-white">Recent Alerts</h3>
          </div>
          <div className="divide-y divide-white/[0.05]">
            {alertHistory.slice(0, 15).map((item) => (
              <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-white truncate">{item.title}</div>
                  <div className="text-[11.5px] text-[#8E94A0] truncate mt-0.5">{item.body}</div>
                </div>
                <span className="text-[11px] font-mono-num text-[#6B7280] shrink-0">
                  {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
