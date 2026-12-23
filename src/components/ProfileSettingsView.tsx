import { ChangeEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Bookmark,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Flag,
  Info,
  Lock,
  LogIn,
  LogOut,
  Moon,
  Palette,
  Play,
  RotateCcw,
  ShieldAlert,
  Sun,
  Target,
  Trash2,
  Upload,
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
import {
  CustomSoundMap,
  loadCustomSoundMeta,
  removeCustomSoundFile,
  saveCustomSoundFile,
} from '../lib/customSounds';
import {
  AppThemeMode,
  compressAvatarFile,
  PersonalProfilePrefs,
} from '../lib/profilePrefs';
import {
  hasAnySecurityLock,
  loadSecurityConfig,
  SecurityLockConfig,
} from '../lib/securityLock';
import { SecuritySettingsView } from './SecuritySettingsView';

type SettingsSubPage = 'hub' | 'personal' | 'theme' | 'sounds' | 'security' | 'about' | 'reset';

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
  themeMode: AppThemeMode;
  personalProfile: PersonalProfilePrefs;
  onChangeTheme: (mode: AppThemeMode) => void;
  onUpdateProfile: (next: PersonalProfilePrefs) => void;
  onSecurityConfigChange: (cfg: SecurityLockConfig) => void;
  onResetEverything: () => Promise<void> | void;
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

const ALERT_SOUND_EVENTS: Array<{
  type: MatchAlertType;
  label: string;
  desc: string;
  Icon: typeof Target;
  badgeCls: string;
}> = [
  { type: 'goal', label: 'Goal', desc: 'When a goal is scored', Icon: Target, badgeCls: 'bg-emerald-500/15 text-emerald-600 dark:text-[#32D583] border-emerald-500/30' },
  { type: 'penalty', label: 'Penalty', desc: 'Penalty awarded alert', Icon: Flag, badgeCls: 'bg-amber-500/15 text-amber-600 dark:text-[#FDB022] border-amber-500/30' },
  { type: 'redcard', label: 'Red Card', desc: 'Player sent off', Icon: ShieldAlert, badgeCls: 'bg-red-500/15 text-red-600 dark:text-[#F97066] border-red-500/30' },
  { type: 'kickoff', label: 'Kickoff', desc: 'Match begins', Icon: Play, badgeCls: 'bg-blue-500/15 text-blue-600 dark:text-[#8DA2FF] border-blue-500/30' },
  { type: 'halftime', label: 'Half-Time', desc: 'First half ends', Icon: Clock, badgeCls: 'bg-slate-500/15 text-slate-700 dark:text-white border-slate-400/30' },
  { type: 'secondhalf', label: '2nd Half', desc: 'Second half starts', Icon: Play, badgeCls: 'bg-blue-500/15 text-blue-600 dark:text-[#8DA2FF] border-blue-500/30' },
  { type: 'fulltime', label: 'Full-Time', desc: 'Match finished', Icon: Flag, badgeCls: 'bg-slate-500/15 text-slate-700 dark:text-white border-slate-400/30' },
  { type: 'soon', label: 'Starting Soon', desc: '10 min before kickoff', Icon: Bell, badgeCls: 'bg-indigo-500/15 text-indigo-600 dark:text-[#8DA2FF] border-indigo-500/30' },
];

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
  themeMode,
  personalProfile,
  onChangeTheme,
  onUpdateProfile,
  onSecurityConfigChange,
  onResetEverything,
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
  const [subPage, setSubPage] = useState<SettingsSubPage>('hub');
  const [customSounds, setCustomSounds] = useState<CustomSoundMap>(() => loadCustomSoundMeta());
  const [soundMsg, setSoundMsg] = useState('');
  const [soundErr, setSoundErr] = useState('');
  const [profileName, setProfileName] = useState(personalProfile.displayName);
  const [profileBio, setProfileBio] = useState(personalProfile.bio);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [securityActive, setSecurityActive] = useState(() => hasAnySecurityLock(loadSecurityConfig()));
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const soundInputRefs = useRef<Partial<Record<MatchAlertType, HTMLInputElement | null>>>({});

  useEffect(() => {
    setProfileName(personalProfile.displayName);
    setProfileBio(personalProfile.bio);
  }, [personalProfile.displayName, personalProfile.bio]);

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProfileErr('');
    setProfileMsg('');
    try {
      const dataUrl = await compressAvatarFile(file);
      onUpdateProfile({
        ...personalProfile,
        displayName: profileName.trim(),
        bio: profileBio.trim(),
        avatarDataUrl: dataUrl,
      });
      setProfileMsg('Profile picture updated');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Could not load image.');
    }
  };

  const handleSavePersonal = () => {
    setProfileErr('');
    onUpdateProfile({
      ...personalProfile,
      displayName: profileName.trim().slice(0, 48),
      bio: profileBio.trim().slice(0, 120),
    });
    setProfileMsg('Profile saved');
  };

  const handlePickSound = async (type: MatchAlertType, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSoundErr('');
    setSoundMsg('');
    try {
      await saveCustomSoundFile(type, file);
      setCustomSounds(loadCustomSoundMeta());
      const label = ALERT_SOUND_EVENTS.find((ev) => ev.type === type)?.label || type;
      setSoundMsg(`Custom sound saved for ${label}`);
      onTestAlert(type);
    } catch (err) {
      setSoundErr(err instanceof Error ? err.message : 'Could not save audio file.');
    }
  };

  const handleClearSound = async (type: MatchAlertType) => {
    await removeCustomSoundFile(type);
    setCustomSounds(loadCustomSoundMeta());
    const label = ALERT_SOUND_EVENTS.find((ev) => ev.type === type)?.label || type;
    setSoundMsg(`Reset ${label} to default sound`);
  };

  const handleConfirmReset = async () => {
    setResetBusy(true);
    try {
      await onResetEverything();
      setCustomSounds({});
      setSecurityActive(false);
      setSubPage('hub');
    } finally {
      setResetBusy(false);
    }
  };

  if (subPage === 'security') {
    return (
      <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-5 pb-32">
        <SecuritySettingsView
          onBack={() => {
            setSecurityActive(hasAnySecurityLock(loadSecurityConfig()));
            setSubPage('hub');
          }}
          onConfigChange={(cfg) => {
            setSecurityActive(hasAnySecurityLock(cfg));
            onSecurityConfigChange(cfg);
          }}
        />
      </div>
    );
  }

  const displayTitle = personalProfile.displayName || (user ? `@${user.username}` : 'Guest Profile');
  const avatarInitials = (personalProfile.displayName || user?.username || 'CS').slice(0, 2).toUpperCase();
  const customSoundCount = Object.keys(customSounds).length;

  return (
    <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-5 pb-32 space-y-5">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => (subPage === 'hub' ? onBack() : setSubPage('hub'))}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.08] text-[14px] font-bold text-slate-900 dark:text-white hover:border-blue-500 dark:hover:border-[#758EFF] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4.5 h-4.5" />
          <span>{subPage === 'hub' ? 'Back' : 'Settings'}</span>
        </button>

        {subPage === 'sounds' && (
          <button
            type="button"
            onClick={onToggleSound}
            className={`h-11 px-4 rounded-full text-[13.5px] font-bold flex items-center gap-2 border transition-colors shrink-0 cursor-pointer ${
              soundEnabled
                ? 'bg-blue-600 dark:bg-[#5C7CFA] border-blue-500 dark:border-[#758EFF] text-white'
                : 'bg-white dark:bg-[#15171A] border-blue-200 dark:border-[#2C2F36] text-slate-600 dark:text-[#8E94A0]'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4.5 h-4.5" /> : <VolumeX className="w-4.5 h-4.5" />}
            <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
          </button>
        )}
      </div>

      {/* HUB VIEW — Clean, Organized Tab Menu */}
      {subPage === 'hub' && (
        <div className="space-y-5">
          <div>
            <h1 className="text-[24px] font-display font-bold text-slate-900 dark:text-white tracking-tight">
              Settings
            </h1>
            <p className="text-[14px] text-slate-600 dark:text-[#8E94A0] mt-1">
              Choose a section to customize your profile, theme, sounds, and security
            </p>
          </div>

          {/* Profile Preview Card */}
          <button
            type="button"
            onClick={() => setSubPage('personal')}
            className="w-full text-left bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.07] rounded-3xl p-5 flex items-center gap-4 hover:border-blue-500 dark:hover:border-[#758EFF] transition-colors shadow-sm cursor-pointer"
          >
            <div className="w-16 h-16 rounded-full bg-blue-600 dark:bg-[#5C7CFA] text-white font-extrabold text-[20px] flex items-center justify-center overflow-hidden shrink-0 border-2 border-blue-200 dark:border-white/[0.15]">
              {personalProfile.avatarDataUrl ? (
                <img
                  src={personalProfile.avatarDataUrl}
                  alt="Profile"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>{avatarInitials}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[18px] font-display font-bold text-slate-900 dark:text-white truncate">
                {displayTitle}
              </div>
              <div className="text-[13px] text-slate-600 dark:text-[#8E94A0] truncate mt-0.5">
                {user ? `SportyBet: ${user.sportyBetNumber}` : 'Tap to add photo, name & account'}
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 dark:text-[#8E94A0] shrink-0" />
          </button>

          {/* Organized Settings Sections */}
          <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.07] rounded-3xl overflow-hidden divide-y divide-blue-100 dark:divide-white/[0.06] shadow-sm">
            {([
              {
                id: 'personal' as const,
                title: 'Personal Settings',
                desc: 'Profile picture, display name & SportyBet account',
                meta: user ? `${slipsCount} slips` : 'Guest',
                Icon: User,
                iconCls: 'bg-blue-500/12 text-blue-600 dark:text-[#8DA2FF]',
              },
              {
                id: 'theme' as const,
                title: 'Theme Settings',
                desc: 'Switch between Dark mode and Light & Blue mode',
                meta: themeMode === 'light' ? 'Light & Blue' : 'Dark',
                Icon: Palette,
                iconCls: 'bg-indigo-500/12 text-indigo-600 dark:text-[#8DA2FF]',
              },
              {
                id: 'sounds' as const,
                title: 'Sound Settings',
                desc: 'Presets, alerts & custom phone sounds per event',
                meta: customSoundCount > 0 ? `${customSoundCount} custom` : soundEnabled ? 'On' : 'Muted',
                Icon: Volume2,
                iconCls: 'bg-emerald-500/12 text-emerald-600 dark:text-[#32D583]',
              },
              {
                id: 'security' as const,
                title: 'Security & App Lock',
                desc: 'PIN, password, Fingerprint & Face ID lock',
                meta: securityActive ? 'Protected' : 'Off',
                Icon: Lock,
                iconCls: 'bg-amber-500/12 text-amber-600 dark:text-[#FDB022]',
              },
              {
                id: 'about' as const,
                title: 'App Information',
                desc: 'Version, live feeds, prediction engine & privacy',
                meta: 'v2.0',
                Icon: Info,
                iconCls: 'bg-sky-500/12 text-sky-600 dark:text-sky-300',
              },
            ]).map(({ id, title, desc, meta, Icon, iconCls }) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubPage(id)}
                className="w-full px-5 py-4.5 flex items-center gap-4 text-left hover:bg-blue-50/70 dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${iconCls}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[15.5px] font-bold text-slate-900 dark:text-white leading-snug">
                    {title}
                  </div>
                  <div className="text-[12.5px] text-slate-600 dark:text-[#8E94A0] mt-0.5 leading-snug">
                    {desc}
                  </div>
                </div>
                <span className="text-[12px] font-bold text-blue-600 dark:text-[#8DA2FF] whitespace-nowrap shrink-0">
                  {meta}
                </span>
                <ChevronRight className="w-4.5 h-4.5 text-slate-400 dark:text-[#6E7480] shrink-0" />
              </button>
            ))}
          </div>

          {/* Reset Everything Card */}
          <button
            type="button"
            onClick={() => setSubPage('reset')}
            className="w-full px-5 py-4 bg-white dark:bg-[#15171A] border border-red-200 dark:border-[#F04438]/35 rounded-3xl flex items-center gap-4 text-left hover:bg-red-50 dark:hover:bg-[#F04438]/10 transition-colors cursor-pointer"
          >
            <div className="w-11 h-11 rounded-2xl bg-red-500/12 text-red-600 dark:text-[#F97066] flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[15.5px] font-bold text-red-600 dark:text-[#F97066]">
                Reset Everything to Default
              </div>
              <div className="text-[12.5px] text-slate-600 dark:text-[#8E94A0] mt-0.5">
                Clear custom sounds, photo, theme, app lock &amp; saved preferences
              </div>
            </div>
            <ChevronRight className="w-4.5 h-4.5 text-red-400 shrink-0" />
          </button>
        </div>
      )}

      {/* PERSONAL SETTINGS SUB-PAGE */}
      {subPage === 'personal' && (
        <div className="space-y-5">
          <div>
            <h1 className="text-[22px] font-display font-bold text-slate-900 dark:text-white">
              Personal Settings
            </h1>
            <p className="text-[13.5px] text-slate-600 dark:text-[#8E94A0] mt-1">
              Add your profile picture from your phone and manage your account
            </p>
          </div>

          <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.07] rounded-3xl p-5 sm:p-6 space-y-5 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="relative w-20 h-20 rounded-full bg-blue-600 dark:bg-[#5C7CFA] text-white font-extrabold text-[26px] flex items-center justify-center overflow-hidden shrink-0 border-2 border-blue-200 dark:border-white/[0.15]">
                {personalProfile.avatarDataUrl ? (
                  <img
                    src={personalProfile.avatarDataUrl}
                    alt="Profile"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span>{avatarInitials}</span>
                )}
              </div>

              <div className="flex flex-wrap gap-2.5">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  className="h-11 px-4 rounded-full bg-blue-600 dark:bg-[#5C7CFA] text-white text-[13.5px] font-bold inline-flex items-center gap-2 hover:bg-blue-700 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>{personalProfile.avatarDataUrl ? 'Change Photo' : 'Add Profile Picture'}</span>
                </button>
                {personalProfile.avatarDataUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateProfile({ ...personalProfile, avatarDataUrl: null });
                      setProfileMsg('Profile picture removed');
                    }}
                    className="h-11 px-4 rounded-full bg-red-50 dark:bg-[#F04438]/14 border border-red-200 dark:border-[#F04438]/35 text-red-600 dark:text-[#F97066] text-[13.5px] font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[12px] font-bold text-slate-600 dark:text-[#8E94A0] uppercase tracking-wider mb-1.5">
                  Display Name
                </label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  maxLength={48}
                  placeholder="Enter your name..."
                  className="w-full h-12 px-4 rounded-2xl bg-blue-50/70 dark:bg-[#0B0C0E] border border-blue-200 dark:border-white/[0.1] text-[14.5px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:focus:border-[#758EFF]"
                />
              </div>

              <div>
                <label className="block text-[12px] font-bold text-slate-600 dark:text-[#8E94A0] uppercase tracking-wider mb-1.5">
                  Favorite Club / Bio
                </label>
                <input
                  type="text"
                  value={profileBio}
                  onChange={(e) => setProfileBio(e.target.value)}
                  maxLength={120}
                  placeholder="e.g. PSG & Premier League fan"
                  className="w-full h-12 px-4 rounded-2xl bg-blue-50/70 dark:bg-[#0B0C0E] border border-blue-200 dark:border-white/[0.1] text-[14.5px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:focus:border-[#758EFF]"
                />
              </div>

              {profileErr && <p className="text-[13px] font-semibold text-red-600 dark:text-[#F97066]">{profileErr}</p>}
              {profileMsg && <p className="text-[13px] font-semibold text-emerald-600 dark:text-[#32D583]">{profileMsg}</p>}

              <button
                type="button"
                onClick={handleSavePersonal}
                className="h-11 px-6 rounded-full bg-slate-900 dark:bg-white text-white dark:text-black text-[14px] font-extrabold cursor-pointer"
              >
                Save Profile
              </button>
            </div>
          </div>

          {/* Account Card */}
          <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.07] rounded-3xl p-5 sm:p-6 space-y-4 shadow-sm">
            {user ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[17px] font-bold text-slate-900 dark:text-white truncate">
                      @{user.username}
                    </div>
                    <div className="text-[13px] font-mono-num text-slate-600 dark:text-[#8E94A0] mt-0.5">
                      SportyBet: {user.sportyBetNumber}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="h-11 px-4 rounded-full bg-red-50 dark:bg-[#F04438]/14 border border-red-200 dark:border-[#F04438]/35 text-[13.5px] font-bold text-red-600 dark:text-[#F97066] inline-flex items-center gap-2 shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Log Out</span>
                  </button>
                </div>

                <div className="pt-4 border-t border-blue-100 dark:border-white/[0.06] grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={onOpenSlips}
                    className="h-12 px-4 rounded-2xl bg-blue-50/70 dark:bg-[#0B0C0E] border border-blue-200 dark:border-white/[0.08] hover:border-blue-500 flex items-center justify-between text-[14px] font-bold text-slate-900 dark:text-white cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Bookmark className="w-4 h-4 text-blue-600 dark:text-[#8DA2FF]" />
                      <span>My Slips</span>
                    </span>
                    <span className="font-mono-num text-blue-600 dark:text-[#8DA2FF]">{slipsCount}</span>
                  </button>

                  <div className="h-12 px-4 rounded-2xl bg-blue-50/70 dark:bg-[#0B0C0E] border border-blue-200 dark:border-white/[0.06] flex items-center justify-between text-[14px] font-bold text-slate-900 dark:text-white">
                    <span className="text-slate-600 dark:text-[#98A0AD]">Pinned</span>
                    <span className="font-mono-num">{favoritesCount}</span>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="text-[16px] font-bold text-slate-900 dark:text-white">SportyBet Account</div>
                  <div className="text-[13px] text-slate-600 dark:text-[#8E94A0] mt-0.5">
                    Sign in to save and track your betting slips
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="h-11 px-5 rounded-full bg-blue-600 dark:bg-white text-white dark:text-black text-[14px] font-extrabold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Sign Up / Log In</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* THEME SETTINGS SUB-PAGE */}
      {subPage === 'theme' && (
        <div className="space-y-5">
          <div>
            <h1 className="text-[22px] font-display font-bold text-slate-900 dark:text-white">
              Theme Settings
            </h1>
            <p className="text-[13.5px] text-slate-600 dark:text-[#8E94A0] mt-1">
              Switch between classic Dark mode and crisp Light &amp; Blue mode
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onChangeTheme('dark')}
              className={`rounded-3xl p-5 border-2 text-left transition-all cursor-pointer ${
                themeMode === 'dark'
                  ? 'border-[#5C7CFA] bg-[#15171A] text-white shadow-lg'
                  : 'border-blue-200 dark:border-white/[0.08] bg-white dark:bg-[#15171A] text-slate-900 dark:text-white'
              }`}
            >
              <div
                data-keep-dark="true"
                className="h-24 rounded-2xl bg-[#000000] border border-white/10 p-3 flex flex-col justify-between mb-4"
              >
                <div className="flex items-center justify-between">
                  <span className="h-2.5 w-16 rounded-full bg-[#5C7CFA]" />
                  <span className="h-2.5 w-8 rounded-full bg-[#32D583]" />
                </div>
                <div className="space-y-2">
                  <div className="h-2.5 w-full rounded bg-white/15" />
                  <div className="h-2.5 w-2/3 rounded bg-white/10" />
                </div>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Moon className="w-4.5 h-4.5 text-[#8DA2FF]" />
                  <span className="text-[16px] font-bold">Dark Mode</span>
                </div>
                {themeMode === 'dark' && (
                  <span className="w-7 h-7 rounded-full bg-[#5C7CFA] text-white flex items-center justify-center">
                    <Check className="w-4 h-4" />
                  </span>
                )}
              </div>
              <p className="text-[12.5px] opacity-75 mt-1">Classic OLED black &amp; indigo theme</p>
            </button>

            <button
              type="button"
              onClick={() => onChangeTheme('light')}
              className={`rounded-3xl p-5 border-2 text-left transition-all cursor-pointer ${
                themeMode === 'light'
                  ? 'border-blue-600 bg-white text-slate-900 shadow-lg'
                  : 'border-blue-200 dark:border-white/[0.08] bg-white dark:bg-[#15171A] text-slate-900 dark:text-white'
              }`}
            >
              <div className="h-24 rounded-2xl bg-[#EAF2FF] border border-blue-200 p-3 flex flex-col justify-between mb-4">
                <div className="flex items-center justify-between">
                  <span className="h-2.5 w-16 rounded-full bg-[#2563EB]" />
                  <span className="h-2.5 w-8 rounded-full bg-[#10B981]" />
                </div>
                <div className="space-y-2">
                  <div className="h-2.5 w-full rounded bg-blue-300/70" />
                  <div className="h-2.5 w-2/3 rounded bg-blue-200" />
                </div>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sun className="w-4.5 h-4.5 text-blue-600" />
                  <span className="text-[16px] font-bold">Light &amp; Blue</span>
                </div>
                {themeMode === 'light' && (
                  <span className="w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center">
                    <Check className="w-4 h-4" />
                  </span>
                )}
              </div>
              <p className="text-[12.5px] opacity-75 mt-1">Bright blue sky layout for daylight reading</p>
            </button>
          </div>
        </div>
      )}

      {/* SOUND SETTINGS SUB-PAGE */}
      {subPage === 'sounds' && (
        <div className="space-y-5">
          <div>
            <h1 className="text-[22px] font-display font-bold text-slate-900 dark:text-white">
              Sound Settings
            </h1>
            <p className="text-[13.5px] text-slate-600 dark:text-[#8E94A0] mt-1">
              Pick presets or upload your own sound from your phone for each event
            </p>
          </div>

          {soundErr && (
            <div className="px-4 py-3 rounded-2xl bg-red-50 dark:bg-[#F04438]/15 border border-red-200 dark:border-[#F04438]/35 text-[13px] font-semibold text-red-600 dark:text-[#F97066]">
              {soundErr}
            </div>
          )}
          {soundMsg && (
            <div className="px-4 py-3 rounded-2xl bg-emerald-50 dark:bg-[#32D583]/15 border border-emerald-200 dark:border-[#32D583]/35 text-[13px] font-semibold text-emerald-700 dark:text-[#32D583]">
              {soundMsg}
            </div>
          )}

          {/* Custom Sound Per Event (Pick from phone) */}
          <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.07] rounded-3xl p-5 sm:p-6 space-y-4 shadow-sm">
            <div>
              <h2 className="text-[17px] font-bold text-slate-900 dark:text-white">
                Custom Sound From Phone (Per Event)
              </h2>
              <p className="text-[12.5px] text-slate-600 dark:text-[#8E94A0] mt-0.5">
                Choose MP3, WAV, M4A, or OGG (up to 4 MB). Saved privately on this device.
              </p>
            </div>

            <div className="space-y-2.5">
              {ALERT_SOUND_EVENTS.map(({ type, label, desc, Icon, badgeCls }) => {
                const custom = customSounds[type];
                return (
                  <div
                    key={type}
                    className="p-3.5 rounded-2xl bg-blue-50/60 dark:bg-[#0B0C0E] border border-blue-100 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${badgeCls}`}>
                        <Icon className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-bold text-slate-900 dark:text-white">{label}</div>
                        <div className="text-[12px] text-slate-600 dark:text-[#8E94A0] truncate">
                          {custom ? `Custom: ${custom.fileName}` : desc}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        ref={(el) => {
                          soundInputRefs.current[type] = el;
                        }}
                        type="file"
                        accept="audio/*,.mp3,.wav,.m4a,.ogg"
                        onChange={(e) => handlePickSound(type, e)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => onTestAlert(type)}
                        className="h-9 px-3 rounded-full bg-white dark:bg-[#1A1D23] border border-blue-200 dark:border-white/[0.1] text-[12px] font-bold text-slate-800 dark:text-white hover:border-blue-500 cursor-pointer"
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        onClick={() => soundInputRefs.current[type]?.click()}
                        className="h-9 px-3 rounded-full bg-blue-600 dark:bg-[#5C7CFA] text-[12px] font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Pick</span>
                      </button>
                      {custom && (
                        <button
                          type="button"
                          onClick={() => handleClearSound(type)}
                          aria-label={`Reset ${label} sound`}
                          className="w-9 h-9 rounded-full bg-red-50 dark:bg-[#F04438]/15 border border-red-200 dark:border-[#F04438]/30 text-red-600 dark:text-[#F97066] inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Default Sound Styles */}
          <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.07] rounded-3xl p-5 sm:p-6 space-y-4 shadow-sm">
            <div>
              <h2 className="text-[17px] font-bold text-slate-900 dark:text-white">Default Sound Style</h2>
              <p className="text-[12.5px] text-slate-600 dark:text-[#8E94A0] mt-0.5">
                Used for events that do not have a custom phone audio file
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
                        ? 'bg-blue-50 dark:bg-[#5C7CFA]/18 border-blue-500 dark:border-[#758EFF] text-slate-900 dark:text-white'
                        : 'bg-white dark:bg-[#0B0C0E] border-blue-100 dark:border-white/[0.06] text-slate-800 dark:text-[#EAECEF] hover:border-blue-300 dark:hover:border-white/20'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[14.5px] font-bold">{preset.label}</div>
                      <div className="text-[12px] text-slate-600 dark:text-[#8E94A0] mt-0.5">{preset.desc}</div>
                    </div>
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                        active ? 'bg-blue-600 dark:bg-[#5C7CFA] text-white' : 'bg-blue-100 dark:bg-white/[0.06] text-slate-500 dark:text-[#8E94A0]'
                      }`}
                    >
                      {active ? <Check className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Delivery & Categories */}
          <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.07] rounded-3xl p-5 sm:p-6 space-y-4 shadow-sm">
            <h3 className="text-[17px] font-bold text-slate-900 dark:text-white">Alerts &amp; Delivery</h3>

            <div className="flex items-center justify-between gap-4 pb-3 border-b border-blue-100 dark:border-white/[0.06]">
              <div>
                <div className="text-[14.5px] font-bold text-slate-900 dark:text-white">Phone Notifications</div>
                <div className="text-[12.5px] text-slate-600 dark:text-[#8E94A0]">
                  {browserPermission === 'denied'
                    ? 'Blocked in phone/browser settings'
                    : 'Show alerts in your notification bar'}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {browserPermission === 'default' && (
                  <button
                    type="button"
                    onClick={onRequestPermission}
                    className="h-9 px-3 rounded-full bg-blue-600 text-white text-[12px] font-bold cursor-pointer"
                  >
                    Allow
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={phonePushEnabled}
                  onClick={onTogglePhonePush}
                  className={`w-13 h-8 rounded-full p-1 transition-colors cursor-pointer ${
                    phonePushEnabled ? 'bg-blue-600 dark:bg-[#5C7CFA]' : 'bg-slate-300 dark:bg-[#2C2F36]'
                  }`}
                >
                  <span className={`block w-6 h-6 rounded-full bg-white transition-transform ${phonePushEnabled ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 pb-3 border-b border-blue-100 dark:border-white/[0.06]">
              <div>
                <div className="text-[14.5px] font-bold text-slate-900 dark:text-white">In-App Message Popups</div>
                <div className="text-[12.5px] text-slate-600 dark:text-[#8E94A0]">
                  Show floating banner inside the app
                </div>
              </div>
              <button
                type="button"
                aria-pressed={inAppPopupEnabled}
                onClick={onToggleInAppPopup}
                className={`w-13 h-8 rounded-full p-1 transition-colors shrink-0 cursor-pointer ${
                  inAppPopupEnabled ? 'bg-blue-600 dark:bg-[#5C7CFA]' : 'bg-slate-300 dark:bg-[#2C2F36]'
                }`}
              >
                <span className={`block w-6 h-6 rounded-full bg-white transition-transform ${inAppPopupEnabled ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>

            {([
              { key: 'scoreGoal' as const, label: 'Score / Goal', desc: 'Goals & penalties' },
              { key: 'startFinish' as const, label: 'Start / Finish', desc: 'Kickoff, HT, 2H & FT' },
              { key: 'info' as const, label: 'Info & Cards', desc: 'Starting soon & red cards' },
            ]).map((cat) => (
              <div key={cat.key} className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[14.5px] font-bold text-slate-900 dark:text-white">{cat.label}</div>
                  <div className="text-[12.5px] text-slate-600 dark:text-[#8E94A0]">{cat.desc}</div>
                </div>
                <button
                  type="button"
                  aria-pressed={categories[cat.key]}
                  onClick={() => onToggleCategory(cat.key)}
                  className={`w-13 h-8 rounded-full p-1 transition-colors shrink-0 cursor-pointer ${
                    categories[cat.key] ? 'bg-blue-600 dark:bg-[#5C7CFA]' : 'bg-slate-300 dark:bg-[#2C2F36]'
                  }`}
                >
                  <span className={`block w-6 h-6 rounded-full bg-white transition-transform ${categories[cat.key] ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* APP INFO SUB-PAGE */}
      {subPage === 'about' && (
        <div className="space-y-5">
          <div>
            <h1 className="text-[22px] font-display font-bold text-slate-900 dark:text-white">
              App Information
            </h1>
            <p className="text-[13.5px] text-slate-600 dark:text-[#8E94A0] mt-1">
              Details about CorrectSofa, live feeds, and device privacy
            </p>
          </div>

          <div className="bg-white dark:bg-[#15171A] border border-blue-200 dark:border-white/[0.07] rounded-3xl divide-y divide-blue-100 dark:divide-white/[0.06] overflow-hidden shadow-sm">
            {[
              { label: 'App Name', value: 'CorrectSofa Live Scores & Predictions' },
              { label: 'Version', value: '2.0 (Live Web Grounded)' },
              { label: 'Live Football Feed', value: 'Global leagues, scores, VAR & lineups' },
              { label: 'Prediction Engine', value: 'Highest-vote web consensus + Full AI' },
              { label: 'Injury Verification', value: 'Live news & active squad filtering' },
              { label: 'Theme Modes', value: 'Dark OLED & Light + Blue' },
              { label: 'Local Privacy', value: 'Sounds, photo & lock stay on your phone' },
            ].map((row) => (
              <div key={row.label} className="px-5 py-4 flex items-center justify-between gap-4">
                <span className="text-[14px] font-semibold text-slate-600 dark:text-[#8E94A0]">{row.label}</span>
                <span className="text-[14px] font-bold text-slate-900 dark:text-white text-right">{row.value}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* RESET EVERYTHING SUB-PAGE */}
      {subPage === 'reset' && (
        <div className="space-y-5">
          <div>
            <h1 className="text-[22px] font-display font-bold text-red-600 dark:text-[#F97066]">
              Reset Everything to Default
            </h1>
            <p className="text-[13.5px] text-slate-600 dark:text-[#8E94A0] mt-1">
              This returns your app settings, sounds, theme, profile photo, and lock to factory defaults.
            </p>
          </div>

          <div className="bg-white dark:bg-[#15171A] border border-red-200 dark:border-[#F04438]/35 rounded-3xl p-6 space-y-5 shadow-sm">
            <ul className="space-y-2 text-[14px] text-slate-700 dark:text-[#D5DAE3] list-disc pl-5">
              <li>Resets theme back to Dark Mode</li>
              <li>Deletes custom phone sound files &amp; alert toggles</li>
              <li>Removes profile picture, display name &amp; bio</li>
              <li>Removes PIN, password, Fingerprint &amp; Face ID lock</li>
              <li>Clears cached AI predictions &amp; local match alerts</li>
            </ul>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSubPage('hub')}
                className="h-12 px-6 rounded-full bg-blue-50 dark:bg-white/[0.08] border border-blue-200 dark:border-white/[0.1] text-[14px] font-bold text-slate-900 dark:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetBusy}
                onClick={handleConfirmReset}
                className="h-12 px-6 rounded-full bg-red-600 hover:bg-red-700 text-white text-[14px] font-extrabold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{resetBusy ? 'Resetting...' : 'Reset Everything Now'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
