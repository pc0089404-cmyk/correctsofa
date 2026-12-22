import {
  ArrowLeft,
  Bell,
  Bookmark,
  Check,
  Clock,
  Flag,
  LogIn,
  LogOut,
  Play,
  ShieldAlert,
  Target,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AppUser } from '../types';
import {
  AlertCategoryPrefs,
  MatchAlertType,
  SOUND_PRESETS,
  SoundPresetId,
} from '../lib/notifications';

interface ProfileSettingsViewProps {
  user: AppUser | null;
  slipsCount: number;
  favoritesCount: number;
  soundEnabled: boolean;
  soundPreset: SoundPresetId;
  categories: AlertCategoryPrefs;
  inAppPopupEnabled: boolean;
  phonePushEnabled: boolean;
  browserPermission: NotificationPermission | 'unsupported';
  onBack: () => void;
  onOpenAuth: () => void;
  onOpenSlips: () => void;
  onLogout: () => void;
  onToggleSound: () => void;
  onSelectPreset: (preset: SoundPresetId) => void;
  onToggleCategory: (cat: keyof AlertCategoryPrefs) => void;
  onToggleInAppPopup: () => void;
  onTogglePhonePush: () => void;
  onRequestPermission: () => void;
  onTestAlert: (type: MatchAlertType) => void;
}

export function ProfileSettingsView({
  user,
  slipsCount,
  favoritesCount,
  soundEnabled,
  soundPreset,
  categories,
  inAppPopupEnabled,
  phonePushEnabled,
  browserPermission,
  onBack,
  onOpenAuth,
  onOpenSlips,
  onLogout,
  onToggleSound,
  onSelectPreset,
  onToggleCategory,
  onToggleInAppPopup,
  onTogglePhonePush,
  onRequestPermission,
  onTestAlert,
}: ProfileSettingsViewProps) {
  return (
    <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-5 pb-32 space-y-6">
      {/* Page Back Header */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-[#15171A] border border-white/[0.08] text-[14px] font-bold text-white hover:border-[#758EFF] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4.5 h-4.5" />
          <span>Back</span>
        </button>

        <button
          type="button"
          onClick={onToggleSound}
          className={`h-11 px-4 rounded-full text-[13.5px] font-bold flex items-center gap-2 border transition-colors shrink-0 cursor-pointer ${
            soundEnabled
              ? 'bg-[#5C7CFA] border-[#758EFF] text-white'
              : 'bg-[#15171A] border-[#2C2F36] text-[#8E94A0]'
          }`}
        >
          {soundEnabled ? <Volume2 className="w-4.5 h-4.5" /> : <VolumeX className="w-4.5 h-4.5" />}
          <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
        </button>
      </div>

      {/* Title */}
      <div>
        <h1 className="text-[24px] font-display font-bold text-white tracking-tight">
          Profile &amp; Settings
        </h1>
        <p className="text-[14px] text-[#8E94A0] mt-1">
          Manage your SportyBet account, saved slips, and alert sound preferences
        </p>
      </div>

      {/* Account Card */}
      <div className="bg-[#15171A] border border-white/[0.06] rounded-3xl p-5 sm:p-6 space-y-4">
        {user ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-13 h-13 rounded-full bg-[#5C7CFA] text-white font-extrabold text-[17px] flex items-center justify-center uppercase shrink-0">
                  {user.username.slice(0, 2)}
                </div>
                <div className="min-w-0">
                  <div className="text-[18px] font-bold text-white truncate">@{user.username}</div>
                  <div className="text-[13px] font-mono-num text-[#8E94A0] truncate mt-0.5">
                    SportyBet: {user.sportyBetNumber}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onLogout}
                className="h-11 px-4 rounded-full bg-[#F04438]/14 border border-[#F04438]/35 text-[13.5px] font-bold text-[#F97066] hover:bg-[#F04438]/22 inline-flex items-center gap-2 shrink-0 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Log Out</span>
              </button>
            </div>

            <div className="pt-4 border-t border-white/[0.06] grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={onOpenSlips}
                className="h-12 px-4 rounded-2xl bg-[#0B0C0E] border border-white/[0.08] hover:border-[#758EFF] flex items-center justify-between text-[14px] font-bold text-white cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Bookmark className="w-4 h-4 text-[#8DA2FF]" />
                  <span>My Slips</span>
                </span>
                <span className="font-mono-num text-[#8DA2FF]">{slipsCount}</span>
              </button>

              <div className="h-12 px-4 rounded-2xl bg-[#0B0C0E] border border-white/[0.06] flex items-center justify-between text-[14px] font-bold text-white">
                <span className="text-[#98A0AD]">Pinned</span>
                <span className="font-mono-num text-white">{favoritesCount}</span>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-full bg-white/[0.06] border border-white/[0.1] text-[#8DA2FF] flex items-center justify-center shrink-0">
                <User className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <div className="text-[17px] font-bold text-white">Guest Profile</div>
                <div className="text-[13px] text-[#8E94A0] mt-0.5">
                  Sign up with your SportyBet number to sync your saved slips
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenAuth}
              className="h-12 px-5 rounded-full bg-white text-black text-[14px] font-extrabold hover:bg-[#EAECEF] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign Up / Log In</span>
            </button>
          </div>
        )}
      </div>

      {/* Settings: Notification Sounds */}
      <div className="bg-[#15171A] border border-white/[0.06] rounded-3xl p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-[18px] font-bold text-white leading-tight">Settings · Notification Sounds</h2>
          <p className="text-[13.5px] text-[#8E94A0] mt-1">
            Tap any sound style to select and preview it
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {SOUND_PRESETS.map((preset) => {
            const active = soundPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset.id)}
                className={`p-4 rounded-2xl border flex items-center justify-between gap-3 text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-[#5C7CFA]/18 border-[#758EFF] text-white'
                    : 'bg-[#0B0C0E] border-white/[0.06] text-[#EAECEF] hover:border-white/20'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[15px] font-bold leading-tight">{preset.label}</div>
                  <div className="text-[12.5px] text-[#8E94A0] mt-1">{preset.desc}</div>
                </div>
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                    active ? 'bg-[#5C7CFA] text-white' : 'bg-white/[0.06] text-[#8E94A0]'
                  }`}
                >
                  {active ? <Check className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </div>
              </button>
            );
          })}
        </div>

        {/* Device & In-App delivery controls */}
        <div className="pt-4 border-t border-white/[0.06] space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[14.5px] font-bold text-white">Phone Notifications</div>
              <div className="text-[12.5px] text-[#8E94A0] mt-0.5">
                {browserPermission === 'denied'
                  ? 'Blocked in phone/browser settings'
                  : 'Send live goal & kickoff alerts to your phone notification bar'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {browserPermission === 'default' && (
                <button
                  type="button"
                  onClick={onRequestPermission}
                  className="h-9 px-3.5 rounded-full bg-white text-black text-[12px] font-bold hover:bg-[#EAECEF] cursor-pointer"
                >
                  Allow
                </button>
              )}
              <button
                type="button"
                aria-pressed={phonePushEnabled}
                onClick={onTogglePhonePush}
                className={`w-13 h-8 rounded-full p-1 transition-colors cursor-pointer ${
                  phonePushEnabled ? 'bg-[#5C7CFA]' : 'bg-[#2C2F36]'
                }`}
              >
                <span
                  className={`block w-6 h-6 rounded-full bg-white transition-transform ${
                    phonePushEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-2 border-t border-white/[0.05]">
            <div className="min-w-0">
              <div className="text-[14.5px] font-bold text-white">In-App Message Popups</div>
              <div className="text-[12.5px] text-[#8E94A0] mt-0.5">
                Off by default so banners do not pop up inside the app screen
              </div>
            </div>
            <button
              type="button"
              aria-pressed={inAppPopupEnabled}
              onClick={onToggleInAppPopup}
              className={`w-13 h-8 rounded-full p-1 transition-colors shrink-0 cursor-pointer ${
                inAppPopupEnabled ? 'bg-[#5C7CFA]' : 'bg-[#2C2F36]'
              }`}
            >
              <span
                className={`block w-6 h-6 rounded-full bg-white transition-transform ${
                  inAppPopupEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Settings: Alert Categories */}
      <div className="bg-[#15171A] border border-white/[0.06] rounded-3xl p-5 sm:p-6 space-y-3">
        <h3 className="text-[17px] font-bold text-white">Alert Categories</h3>
        {([
          { key: 'scoreGoal' as const, label: 'Score / Goal', desc: 'Goals & penalties (shows scoring team)' },
          { key: 'startFinish' as const, label: 'Start / Finish', desc: 'Kickoff, half-time, 2nd half & full-time' },
          { key: 'info' as const, label: 'Info & Cards', desc: 'Starting soon reminder & red cards' },
        ]).map((cat) => {
          const on = categories[cat.key];
          return (
            <div
              key={cat.key}
              className="flex items-center justify-between gap-4 py-3 border-b border-white/[0.05] last:border-b-0"
            >
              <div className="min-w-0">
                <div className="text-[15px] font-bold text-white">{cat.label}</div>
                <div className="text-[12.5px] text-[#8E94A0] mt-0.5">{cat.desc}</div>
              </div>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onToggleCategory(cat.key)}
                className={`w-13 h-8 rounded-full p-1 transition-colors shrink-0 cursor-pointer ${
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

      {/* Settings: Preview Event Sounds */}
      <div className="bg-[#15171A] border border-white/[0.06] rounded-3xl p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-[17px] font-bold text-white">Preview Event Sounds</h3>
          <p className="text-[13px] text-[#8E94A0] mt-0.5">Tap any match event to test the sound</p>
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
              className={`h-11 rounded-full border text-[13px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.97] transition-all cursor-pointer ${cls}`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
