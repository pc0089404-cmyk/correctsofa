import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Flame,
  Globe,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Star,
  TrendingUp,
  Trophy,
  User,
  X,
} from 'lucide-react';
import { computeMatchPrediction, reconcilePredictionMarkets } from './lib/predictions';
import {
  AlertCategoryPrefs,
  detectMatchAlerts,
  fireBrowserNotification,
  loadCategoryPrefs,
  loadInAppPopupEnabled,
  loadPhonePushEnabled,
  loadSoundEnabled,
  loadSoundPreset,
  loadSubscribedMatchIds,
  MatchAlertEvent,
  MatchAlertType,
  playAlertSound,
  primeAudioContext,
  requestBrowserNotificationPermission,
  saveCategoryPrefs,
  saveInAppPopupEnabled,
  savePhonePushEnabled,
  saveSoundEnabled,
  saveSoundPreset,
  saveSubscribedMatchIds,
  SOUND_PRESETS,
  SoundPresetId,
} from './lib/notifications';
import { ALL_COUNTRY_LEAGUES, POPULAR_LEAGUES } from './data/leagues';
import { AppUser, MatchItem, MatchPrediction, SavedSlip, TeamSearchResult } from './types';
import { CorrectSofaLogo } from './components/CorrectSofaLogo';
import { IpGateView } from './components/IpGateView';
import { WelcomeSuccessOverlay } from './components/WelcomeSuccessOverlay';
import { AlertsBanner } from './components/AlertsBanner';
import { AlertsSheet } from './components/AlertsSheet';
import { MatchRow } from './components/MatchRow';
import { FeaturedMatchCard } from './components/FeaturedMatchCard';
import { MatchDetailPanel } from './components/MatchDetailPanel';
import { AuthView } from './components/AuthView';
import { StandingsView } from './components/StandingsView';
import { SlipsView } from './components/SlipsView';
import { PredictionsHubView } from './components/PredictionsHubView';
import { TeamProfileView } from './components/TeamProfileView';
import { TeamCrest } from './components/TeamCrest';
import { ProfileSettingsView } from './components/ProfileSettingsView';
import { SearchPageView } from './components/SearchPageView';
import { AppLockScreen } from './components/AppLockScreen';
import {
  applyThemeMode,
  clearPersonalProfile,
  loadPersonalProfile,
  PersonalProfilePrefs,
  savePersonalProfile,
} from './lib/profilePrefs';
import { clearAllCustomSounds } from './lib/customSounds';
import {
  clearSecurityConfig,
  hasAnySecurityLock,
  loadSecurityConfig,
  SecurityLockConfig,
} from './lib/securityLock';
import {
  clearSavedAccessToken,
  hasExceededInactivityWindow,
  loadAccessExpiry,
  loadSavedAccessToken,
  saveAccessExpiry,
  saveAccessToken,
  touchLastActive,
} from './lib/accessStorage';
import { checkLocalFallbackToken, isLocalFallbackToken } from './lib/accessFallback';
import {
  appControlledLogin,
  appControlledSignup,
  clearSavedAuthSession,
  loadLocalFavorites,
  loadLocalSlips,
  loadSavedAuthSession,
  safeFetchJson,
  saveLocalFavorites,
  saveLocalSlips,
} from './lib/localAuth';
import {
  fetchLeagueMatchesWithFallback,
  fetchMatchesWithFallback,
  fetchSearchWithFallback,
} from './lib/liveFallback';

type PageTab = 'scores' | 'predictions' | 'alerts' | 'slips' | 'standings' | 'auth' | 'profile';
type MainMode = 'matches' | 'leagues';
type MatchFilter = 'all' | 'live' | 'upcoming' | 'finished' | 'pinned';

function formatCompactDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function addDays(base: Date, offset: number): Date {
  const next = new Date(base);
  next.setDate(base.getDate() + offset);
  return next;
}

const TODAY_CACHE_STORAGE_KEY = 'correctsofa-today-cache-v2';

function loadTodayMatchesSnapshot(todayCompact: string, allowStale = false): MatchItem[] {
  try {
    const raw = window.localStorage.getItem(TODAY_CACHE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { date?: string; savedAt?: number; matches?: MatchItem[] };
    if (
      parsed?.date === todayCompact &&
      Array.isArray(parsed.matches) &&
      parsed.matches.length > 0 &&
      (allowStale || (typeof parsed.savedAt === 'number' && Date.now() - parsed.savedAt < 25_000))
    ) {
      return parsed.matches.map((m) => ({
        ...m,
        incidents: Array.isArray(m?.incidents) ? m.incidents : [],
      }));
    }
    return [];
  } catch {
    return [];
  }
}

function saveTodayMatchesSnapshot(todayCompact: string, list: MatchItem[]): void {
  try {
    if (list.length === 0) return;
    window.localStorage.setItem(
      TODAY_CACHE_STORAGE_KEY,
      JSON.stringify({ date: todayCompact, savedAt: Date.now(), matches: list.slice(0, 140) })
    );
  } catch {
    // ignore storage quota errors
  }
}

function matchesSignature(list: MatchItem[]): string {
  return list
    .map(
      (m) =>
        `${m.id}:${m.state}:${m.shortDetail}:${m.displayClock}:${m.home.score}-${m.away.score}:${m.incidents.length}:${m.home.logo ? 1 : 0}${m.away.logo ? 1 : 0}:${m.home.varActive ? 1 : 0}${m.away.varActive ? 1 : 0}:${m.home.scoreCorrected ? 1 : 0}${m.away.scoreCorrected ? 1 : 0}`
    )
    .join('|');
}

function toInputDateValue(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getRelativeLabel(d: Date): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(d);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';
  if (target.getFullYear() !== today.getFullYear()) {
    return target.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  }
  return target.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

export default function App() {
  // Server-verified IP access gate (3-day inactivity expiry for standard IP; 7-hour fixed expiry for temp IP)
  const [accessStatus, setAccessStatus] = useState<'checking' | 'locked' | 'granted'>('checking');
  const [accessExpiresAt, setAccessExpiresAt] = useState<number | null>(() => loadAccessExpiry());
  const [expiredLogoutNotice, setExpiredLogoutNotice] = useState<string | null>(null);
  const [postIpAuthRequired, setPostIpAuthRequired] = useState(false);
  const [welcomeUsername, setWelcomeUsername] = useState<string | null>(null);
  const activeBearerRef = useRef<string | null>(null);
  const forceExpireLogoutRef = useRef<(notice?: string) => void>(() => {});

  const [personalProfile, setPersonalProfile] = useState<PersonalProfilePrefs>(() => loadPersonalProfile());
  const [securityConfig, setSecurityConfig] = useState<SecurityLockConfig>(() => loadSecurityConfig());
  const [appLocked, setAppLocked] = useState<boolean>(() => hasAnySecurityLock(loadSecurityConfig()));
  const hiddenAtRef = useRef<number | null>(null);

  useEffect(() => {
    applyThemeMode('dark');
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
      } else if (document.visibilityState === 'visible') {
        const hiddenAt = hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (hiddenAt && Date.now() - hiddenAt >= 10_000 && hasAnySecurityLock(loadSecurityConfig())) {
          setSecurityConfig(loadSecurityConfig());
          setAppLocked(true);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Auto-update: clear stale browser caches & check /api/version whenever the user opens or returns to the app
  const appBuildIdRef = useRef<string | null>(null);
  useEffect(() => {
    // Remove any old cached service worker / asset caches so updates always arrive immediately
    if ('caches' in window) {
      caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
    }

    let checking = false;
    const checkAppVersion = async () => {
      if (checking) return;
      checking = true;
      try {
        const res = await fetch(`/api/version?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: string };
        const remoteId = typeof data?.buildId === 'string' ? data.buildId : null;
        if (!remoteId) return;
        if (!appBuildIdRef.current) {
          appBuildIdRef.current = remoteId;
        } else if (appBuildIdRef.current !== remoteId) {
          // Fresh update detected — wipe caches and load newest app instantly
          if ('caches' in window) {
            await caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).catch(() => {});
          }
          window.location.reload();
        }
      } catch {
        // offline — keep running smoothly
      } finally {
        checking = false;
      }
    };

    void checkAppVersion();
    const onReturn = () => {
      if (document.visibilityState === 'visible') void checkAppVersion();
    };
    const onPageShow = () => {
      void checkAppVersion();
    };
    window.addEventListener('focus', onPageShow);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onReturn);
    const iv = window.setInterval(checkAppVersion, 60_000);
    return () => {
      window.removeEventListener('focus', onPageShow);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onReturn);
      window.clearInterval(iv);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const savedToken = loadSavedAccessToken();
    const savedExp = loadAccessExpiry();

    if (!savedToken) {
      setAccessStatus('locked');
      return;
    }

    // Enforce 7-hour hard expiration if this session used the temporary IP
    if (savedExp !== null && Date.now() >= savedExp) {
      forceExpireLogoutRef.current('Your 7-hour IP access has expired and you have been logged out.');
      return;
    }

    // Re-prompt IP only if user has been away from the app for > 3 full days (standard IP)
    if (hasExceededInactivityWindow()) {
      clearSavedAccessToken();
      setAccessExpiresAt(null);
      setAccessStatus('locked');
      return;
    }

    if (isLocalFallbackToken(savedToken)) {
      const fb = checkLocalFallbackToken(savedToken);
      if (fb.ok) {
        if (fb.remainingMs !== null) {
          const deadline = Date.now() + fb.remainingMs;
          saveAccessExpiry(deadline);
          setAccessExpiresAt(deadline);
        }
        touchLastActive();
        setAccessStatus('granted');
      } else if (fb.expired) {
        forceExpireLogoutRef.current('Your 7-hour IP access has expired and you have been logged out.');
      } else {
        clearSavedAccessToken();
        setAccessExpiresAt(null);
        setAccessStatus('locked');
      }
      return;
    }

    const checkAccess = async (attempt = 0) => {
      try {
        const res = await fetch('/api/access/check', {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: {
            Authorization: `Bearer ${savedToken}`,
            'X-Access-Token': savedToken,
          },
        });
        if (!res.ok) throw new Error('status_' + res.status);
        const rawText = await res.text();
        let data: { ok?: boolean; expired?: boolean; remainingMs?: number | null } | null = null;
        try {
          const parsed = JSON.parse(rawText);
          if (parsed && typeof parsed === 'object' && 'ok' in parsed) {
            data = parsed;
          }
        } catch {
          data = null;
        }
        if (cancelled) return;
        if (!data) {
          if (savedToken.includes('.') && (savedExp === null || Date.now() < savedExp)) {
            touchLastActive();
            setAccessStatus('granted');
          } else {
            setAccessStatus('locked');
          }
          return;
        }
        if (data.ok) {
          if (typeof data.remainingMs === 'number') {
            const deadline = Date.now() + data.remainingMs;
            saveAccessExpiry(deadline);
            setAccessExpiresAt(deadline);
          } else {
            saveAccessExpiry(null);
            setAccessExpiresAt(null);
          }
          touchLastActive();
          setAccessStatus('granted');
        } else if (data.expired) {
          forceExpireLogoutRef.current('Your 7-hour IP access has expired and you have been logged out.');
        } else {
          clearSavedAccessToken();
          setAccessExpiresAt(null);
          setAccessStatus('locked');
        }
      } catch {
        if (cancelled) return;
        if (attempt < 1) {
          window.setTimeout(() => {
            if (!cancelled) void checkAccess(attempt + 1);
          }, 500);
          return;
        }
        if (savedToken.includes('.') && (savedExp === null || Date.now() < savedExp)) {
          touchLastActive();
          setAccessStatus('granted');
        } else {
          setAccessStatus('locked');
        }
      }
    };

    void checkAccess(0);

    return () => {
      cancelled = true;
    };
  }, []);

  // Keep last-active timestamp fresh while using the app so 24h returns stay unlocked
  useEffect(() => {
    if (accessStatus !== 'granted') return;
    touchLastActive();
    const onActive = () => {
      if (document.visibilityState === 'visible') touchLastActive();
    };
    window.addEventListener('focus', onActive);
    document.addEventListener('visibilitychange', onActive);
    const iv = window.setInterval(() => touchLastActive(), 60_000);
    return () => {
      window.removeEventListener('focus', onActive);
      document.removeEventListener('visibilitychange', onActive);
      window.clearInterval(iv);
    };
  }, [accessStatus]);

  // Automatic logout when the temporary 7-hour IP expires (never triggers for permanent IP)
  useEffect(() => {
    if (accessStatus !== 'granted' || accessExpiresAt === null) return;

    const triggerLogoutIfExpired = () => {
      if (Date.now() >= accessExpiresAt) {
        forceExpireLogoutRef.current('Your 7-hour IP access has expired and you have been logged out.');
        return true;
      }
      return false;
    };

    if (triggerLogoutIfExpired()) return;

    const remaining = Math.max(0, accessExpiresAt - Date.now());
    const exactTimer = window.setTimeout(triggerLogoutIfExpired, Math.min(remaining + 250, 2_147_483_647));
    const tickTimer = window.setInterval(triggerLogoutIfExpired, 10_000);

    const serverSyncTimer = window.setInterval(async () => {
      const tok = loadSavedAccessToken();
      if (!tok || isLocalFallbackToken(tok)) return;
      try {
        const res = await fetch('/api/access/check', {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { Authorization: `Bearer ${tok}`, 'X-Access-Token': tok },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; expired?: boolean; remainingMs?: number | null };
        if (data?.expired || data?.ok === false) {
          forceExpireLogoutRef.current('Your 7-hour IP access has expired and you have been logged out.');
        } else if (typeof data?.remainingMs === 'number') {
          const nextDeadline = Date.now() + data.remainingMs;
          saveAccessExpiry(nextDeadline);
          setAccessExpiresAt(nextDeadline);
        }
      } catch {
        // offline; local exactTimer & tickTimer still enforce deadline
      }
    }, 60_000);

    const onReturn = () => {
      if (document.visibilityState === 'visible') triggerLogoutIfExpired();
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);

    return () => {
      window.clearTimeout(exactTimer);
      window.clearInterval(tickTimer);
      window.clearInterval(serverSyncTimer);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [accessStatus, accessExpiresAt]);

  const handleIpVerified = useCallback((token: string, remainingMs?: number | null) => {
    saveAccessToken(token);
    if (typeof remainingMs === 'number' && remainingMs >= 0) {
      const deadline = Date.now() + remainingMs;
      saveAccessExpiry(deadline);
      setAccessExpiresAt(deadline);
    } else {
      saveAccessExpiry(null);
      setAccessExpiresAt(null);
    }
    setExpiredLogoutNotice(null);
    touchLastActive();
    setAccessStatus('granted');
    const existingSession = loadSavedAuthSession();
    if (!existingSession) {
      setPostIpAuthRequired(true);
    }
  }, []);

  // Navigation state
  const [activeTab, setActiveTab] = useState<PageTab>('scores');
  const [mainMode, setMainMode] = useState<MainMode>('matches');
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  // Selected date state
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const dateCompact = useMemo(() => formatCompactDate(selectedDate), [selectedDate]);
  const isViewingToday = useMemo(() => formatCompactDate(new Date()) === dateCompact, [dateCompact]);

  // Live matches data + instant client-side cache by date (0ms tab/day switching!)
  const initialTodaySnapshot = useMemo(() => loadTodayMatchesSnapshot(formatCompactDate(new Date())), []);
  const [matches, setMatches] = useState<MatchItem[]>(() => initialTodaySnapshot);
  const prevMatchesRef = useRef<MatchItem[]>(initialTodaySnapshot);
  const matchesSignatureRef = useRef<string>(
    initialTodaySnapshot.length > 0 ? matchesSignature(initialTodaySnapshot) : ''
  );
  const fetchingMatchesRef = useRef<boolean>(false);
  const matchesCacheRef = useRef<Map<string, MatchItem[]>>(
    new Map(
      initialTodaySnapshot.length > 0 ? [[formatCompactDate(new Date()), initialTodaySnapshot]] : []
    )
  );
  const [loading, setLoading] = useState(() => initialTodaySnapshot.length === 0);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');
  const [filter, setFilter] = useState<MatchFilter>('all');
  const [selectedLeague, setSelectedLeague] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchPageOpen, setSearchPageOpen] = useState(false);
  const scoreCorrectionsRef = useRef<Map<string, { homeUntil?: number; awayUntil?: number }>>(new Map());
  const [collapsedLeagues, setCollapsedLeagues] = useState<Set<string>>(new Set());
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [customSelectedMatch, setCustomSelectedMatch] = useState<MatchItem | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Live Match Alerts (Sofascore sound styles + 3 categories + browser notifications)
  const [subscribedIds, setSubscribedIds] = useState<string[]>(() => loadSubscribedMatchIds());
  const subscribedIdsRef = useRef<string[]>(subscribedIds);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => loadSoundEnabled());
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const [soundPreset, setSoundPreset] = useState<SoundPresetId>(() => loadSoundPreset());
  const soundPresetRef = useRef<SoundPresetId>(soundPreset);
  const [categories, setCategories] = useState<AlertCategoryPrefs>(() => loadCategoryPrefs());
  const categoriesRef = useRef<AlertCategoryPrefs>(categories);
  const [inAppPopupEnabled, setInAppPopupEnabled] = useState<boolean>(() => loadInAppPopupEnabled());
  const inAppPopupEnabledRef = useRef<boolean>(inAppPopupEnabled);
  const [phonePushEnabled, setPhonePushEnabled] = useState<boolean>(() => loadPhonePushEnabled());
  const phonePushEnabledRef = useRef<boolean>(phonePushEnabled);
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [activeBanner, setActiveBanner] = useState<MatchAlertEvent | null>(null);
  const [alertHistory, setAlertHistory] = useState<MatchAlertEvent[]>([]);
  const bannerTimerRef = useRef<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string, durationMs = 5000) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    subscribedIdsRef.current = subscribedIds;
    saveSubscribedMatchIds(subscribedIds);
  }, [subscribedIds]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    saveSoundEnabled(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    soundPresetRef.current = soundPreset;
    saveSoundPreset(soundPreset);
  }, [soundPreset]);

  useEffect(() => {
    categoriesRef.current = categories;
    saveCategoryPrefs(categories);
  }, [categories]);

  useEffect(() => {
    inAppPopupEnabledRef.current = inAppPopupEnabled;
    saveInAppPopupEnabled(inAppPopupEnabled);
    if (!inAppPopupEnabled) setActiveBanner(null);
  }, [inAppPopupEnabled]);

  useEffect(() => {
    phonePushEnabledRef.current = phonePushEnabled;
    savePhonePushEnabled(phonePushEnabled);
  }, [phonePushEnabled]);

  const dispatchAlert = useCallback((event: MatchAlertEvent, forcePlay = false) => {
    if (!forcePlay && !categoriesRef.current[event.category]) return;
    setAlertHistory((prev) => [event, ...prev.slice(0, 29)]);

    // Keep inside-the-app floating popup message OFF by default unless user turns it ON
    if (inAppPopupEnabledRef.current) {
      setActiveBanner(event);
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = window.setTimeout(() => {
        setActiveBanner((curr) => (curr?.id === event.id ? null : curr));
      }, 5000);
    }

    if (soundEnabledRef.current || forcePlay) {
      playAlertSound(event.type, soundPresetRef.current);
    }
    if (phonePushEnabledRef.current || forcePlay) {
      fireBrowserNotification(event);
    }
  }, []);

  const handleSelectPreset = useCallback(
    (preset: SoundPresetId) => {
      primeAudioContext();
      setSoundPreset(preset);
      soundPresetRef.current = preset;
      const meta = SOUND_PRESETS.find((p) => p.id === preset);
      playAlertSound('goal', preset);
      showToast(`Sound: ${meta?.label || preset}`);
    },
    [showToast]
  );

  const handleToggleAlert = useCallback(
    async (match: MatchItem) => {
      primeAudioContext();
      const exists = subscribedIdsRef.current.includes(match.id);
      if (exists) {
        setSubscribedIds((prev) => prev.filter((id) => id !== match.id));
        showToast(`Alerts off: ${match.home.shortName} vs ${match.away.shortName}`);
      } else {
        setSubscribedIds((prev) => [...prev, match.id]);
        showToast(`Alerts on: ${match.home.shortName} vs ${match.away.shortName}`);
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
          const perm = await requestBrowserNotificationPermission();
          setBrowserPermission(perm);
        }
      }
    },
    [showToast]
  );

  const handleTestAlert = useCallback(
    (type: MatchAlertType) => {
      primeAudioContext();
      const samples: Record<MatchAlertType, { title: string; body: string; min: string; cat: keyof AlertCategoryPrefs }> = {
        goal: { title: 'GOAL! PSG  2 - 0', body: "Mbappé 34' • PSG vs Lens", min: "34'", cat: 'scoreGoal' },
        penalty: { title: 'PENALTY • PSG', body: 'Awarded in the box • PSG 1 - 0 Lens', min: "28'", cat: 'scoreGoal' },
        correction: { title: 'Score Correction • PSG', body: 'Goal disallowed • PSG 1 - 0 Lens', min: "36'", cat: 'scoreGoal' },
        redcard: { title: 'RED CARD • Lens', body: "Sent off 61' • PSG 2 - 0 Lens", min: "61'", cat: 'info' },
        kickoff: { title: 'Kickoff • PSG vs Lens', body: 'Ligue 1', min: "1'", cat: 'startFinish' },
        halftime: { title: 'HT PSG 1 - 0 Lens', body: 'Half-time', min: 'HT', cat: 'startFinish' },
        secondhalf: { title: '2nd Half • PSG 1 - 0 Lens', body: 'Play resumed', min: "46'", cat: 'startFinish' },
        fulltime: { title: 'FT PSG 2 - 0 Lens', body: 'Ligue 1', min: 'FT', cat: 'startFinish' },
        soon: { title: 'PSG vs Lens', body: 'Kickoff in 10 min • Ligue 1', min: '10m', cat: 'info' },
      };
      const meta = samples[type];
      dispatchAlert(
        {
          id: `test-${type}-${Date.now()}`,
          matchId: 'test',
          type,
          category: meta.cat,
          title: meta.title,
          body: meta.body,
          scoreLabel: '2 - 0',
          minute: meta.min,
          timestamp: Date.now(),
        },
        true
      );
    },
    [dispatchAlert]
  );

  // Global club search
  const [globalResults, setGlobalResults] = useState<TeamSearchResult[]>([]);
  const [globalSearching, setGlobalSearching] = useState(false);
  const [globalDropdownOpen, setGlobalDropdownOpen] = useState(false);
  const [activeTeam, setActiveTeam] = useState<{ id: string; name: string; logo: string } | null>(null);

  // Country filter
  const [countryFilterQuery, setCountryFilterQuery] = useState('');
  const [activeLeagueView, setActiveLeagueView] = useState<{ slug: string; name: string } | null>(null);

  // Auth & persistence (app-controlled session + slips/favorites)
  const initialSession = useMemo(() => loadSavedAuthSession(), []);
  const [user, setUser] = useState<AppUser | null>(() => initialSession?.user ?? null);
  const [bearerToken, setBearerToken] = useState<string | null>(() => initialSession?.token ?? null);
  const [slips, setSlips] = useState<SavedSlip[]>(() =>
    initialSession?.user ? loadLocalSlips(initialSession.user.id) : []
  );
  const [favorites, setFavorites] = useState<string[]>(() =>
    loadLocalFavorites(initialSession?.user?.id)
  );

  // Fast fetch with instant cached render + background live diffing + smooth startTransition updates
  const fetchMatches = useCallback(
    async (targetCompact: string, quiet = false) => {
      if (quiet && fetchingMatchesRef.current) return;

      const cached = matchesCacheRef.current.get(targetCompact);
      if (!quiet && cached && cached.length > 0) {
        const sig = matchesSignature(cached);
        if (sig !== matchesSignatureRef.current) {
          matchesSignatureRef.current = sig;
          setMatches(cached);
        }
        prevMatchesRef.current = cached;
        setLoading(false);
      } else if (!quiet) {
        setLoading(true);
        setError('');
      }

      fetchingMatchesRef.current = true;
      try {
        const result = await fetchMatchesWithFallback(targetCompact);
        if (result.error && result.matches.length === 0) {
          // Emergency fallback: show last saved snapshot for this day instead of a blank error screen
          const emergency = loadTodayMatchesSnapshot(targetCompact, true);
          if (emergency.length > 0 && !cached) {
            matchesCacheRef.current.set(targetCompact, emergency);
            prevMatchesRef.current = emergency;
            matchesSignatureRef.current = matchesSignature(emergency);
            setMatches(emergency);
            setError('');
          } else if (!quiet && !cached) {
            setError(result.error);
          }
          return;
        }
        const rawList = (Array.isArray(result.matches) ? result.matches : []).map((m) => ({
          ...m,
          incidents: Array.isArray(m?.incidents) ? m.incidents : [],
        }));

        // Track live Score Corrections silently for inside-match view (notifications only fire if user enabled alerts for the match)
        const nowTs = Date.now();
        const prevMap = new Map(prevMatchesRef.current.map((pm) => [pm.id, pm]));
        const list = rawList.map((m) => {
          const prev = prevMap.get(m.id);
          let entry = scoreCorrectionsRef.current.get(m.id);
          if (prev && prev.state === 'in' && m.state === 'in') {
            if (prev.home.score > m.home.score) {
              entry = { ...(entry || {}), homeUntil: nowTs + 15 * 60_000 };
              scoreCorrectionsRef.current.set(m.id, entry);
            }
            if (prev.away.score > m.away.score) {
              entry = { ...(entry || {}), awayUntil: nowTs + 15 * 60_000 };
              scoreCorrectionsRef.current.set(m.id, entry);
            }
          }
          const homeCorrected = Boolean(m.home.scoreCorrected || (entry?.homeUntil && entry.homeUntil > nowTs));
          const awayCorrected = Boolean(m.away.scoreCorrected || (entry?.awayUntil && entry.awayUntil > nowTs));
          if (homeCorrected !== Boolean(m.home.scoreCorrected) || awayCorrected !== Boolean(m.away.scoreCorrected)) {
            return {
              ...m,
              home: { ...m.home, scoreCorrected: homeCorrected },
              away: { ...m.away, scoreCorrected: awayCorrected },
            };
          }
          return m;
        });

        // Detect live events safely (never allow notification logic to fail the match feed)
        try {
          const detected = detectMatchAlerts(prevMatchesRef.current, list, subscribedIdsRef.current);
          for (const ev of detected) {
            dispatchAlert(ev);
          }
        } catch {
          // ignore alert detection error
        }

        matchesCacheRef.current.set(targetCompact, list);
        prevMatchesRef.current = list;
        if (targetCompact === formatCompactDate(new Date())) {
          saveTodayMatchesSnapshot(targetCompact, list);
        }

        const nextSig = matchesSignature(list);
        const applyUpdate = () => {
          if (nextSig !== matchesSignatureRef.current || list.length === 0) {
            matchesSignatureRef.current = nextSig;
            setMatches(list);
          }
          setError('');
          setLastUpdated(
            new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: false,
            })
          );
          setSelectedMatchId((curr) => (curr && list.some((m) => m.id === curr) ? curr : list[0]?.id ?? null));
        };

        if (quiet) {
          startTransition(applyUpdate);
        } else {
          applyUpdate();
        }
      } catch {
        if (!quiet && !cached) setError('Unable to reach live football feed.');
      } finally {
        fetchingMatchesRef.current = false;
        if (!quiet) setLoading(false);
      }
    },
    [dispatchAlert]
  );

  useEffect(() => {
    if (accessStatus !== 'granted') return;
    setSelectedLeague('all');
    fetchMatches(dateCompact);
  }, [dateCompact, accessStatus, fetchMatches]);

  // Auto-retry whenever live feed encounters an error so the app self-heals without manual refresh
  useEffect(() => {
    if (accessStatus !== 'granted' || !error) return;
    const retryTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchMatches(dateCompact, false);
      }
    }, 4_000);
    return () => window.clearInterval(retryTimer);
  }, [accessStatus, error, dateCompact, fetchMatches]);

  // Fast 2-second smooth live polling on Today + instant refresh whenever returning to app
  useEffect(() => {
    if (accessStatus !== 'granted' || !isViewingToday || activeLeagueView) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchMatches(dateCompact, true);
      }
    }, 2_000);
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        fetchMatches(dateCompact, true);
      }
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    window.addEventListener('pageshow', onResume);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('pageshow', onResume);
    };
  }, [accessStatus, isViewingToday, activeLeagueView, dateCompact, fetchMatches]);

  // 60-second background global refresh ensuring matches, scores, and logos update every 1 minute
  useEffect(() => {
    if (accessStatus !== 'granted' || (isViewingToday && !activeLeagueView)) return;
    const globalRefreshInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchMatches(dateCompact, true);
      }
    }, 60_000);
    return () => {
      window.clearInterval(globalRefreshInterval);
    };
  }, [accessStatus, isViewingToday, activeLeagueView, dateCompact, fetchMatches]);

  const predictionsCacheRef = useRef<Map<string, MatchPrediction>>(new Map());
  const getOrLockPrediction = useCallback((m: MatchItem): MatchPrediction => {
    let pred = predictionsCacheRef.current.get(m.id);
    let dirtyStorage = false;
    if (!pred) {
      try {
        const saved = window.localStorage.getItem(`correctsofa-locked-pred-v4-${m.id}`);
        if (saved) {
          const parsed = JSON.parse(saved) as MatchPrediction;
          const reconciled = reconcilePredictionMarkets(parsed, m);
          if (
            reconciled.ggNgPick !== parsed.ggNgPick ||
            reconciled.probBttsYes !== parsed.probBttsYes ||
            reconciled.winnerPick?.code !== parsed.winnerPick?.code ||
            reconciled.doubleChanceBest?.code !== parsed.doubleChanceBest?.code ||
            reconciled.probOver25 !== parsed.probOver25
          ) {
            dirtyStorage = true;
          }
          pred = reconciled;
        }
      } catch {
        // ignore storage errors
      }
    }
    if (!pred) {
      pred = computeMatchPrediction(m);
      dirtyStorage = true;
    }
    const liveHt =
      m.home.firstHalfScore !== null && m.away.firstHalfScore !== null
        ? `${m.home.firstHalfScore}-${m.away.firstHalfScore}`
        : (m.state === 'post' || (m.state === 'in' && m.period >= 2)) &&
            m.home.score === 0 &&
            m.away.score === 0
          ? '0-0'
          : pred.lockedFirstHalf;
    if (liveHt !== pred.lockedFirstHalf) {
      pred = { ...pred, lockedFirstHalf: liveHt };
    }
    if (dirtyStorage) {
      try {
        window.localStorage.setItem(`correctsofa-locked-pred-v4-${m.id}`, JSON.stringify(pred));
      } catch {
        // ignore quota errors
      }
    }
    predictionsCacheRef.current.set(m.id, pred);
    return pred;
  }, []);

  const predictions = useMemo<Record<string, MatchPrediction>>(() => {
    const map: Record<string, MatchPrediction> = {};
    for (const m of matches) {
      map[m.id] = getOrLockPrediction(m);
    }
    return map;
  }, [matches, getOrLockPrediction]);

  const liveCount = useMemo(() => matches.filter((m) => m.state === 'in').length, [matches]);
  const followedCount = useMemo(() => new Set([...subscribedIds, ...favorites]).size, [subscribedIds, favorites]);

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matches.filter((m) => {
      if (filter === 'live' && m.state !== 'in') return false;
      if (filter === 'upcoming' && m.state !== 'pre') return false;
      if (filter === 'finished' && m.state !== 'post') return false;
      if (filter === 'pinned' && !favorites.includes(m.id) && !subscribedIds.includes(m.id)) return false;
      if (selectedLeague !== 'all' && m.leagueName !== selectedLeague) return false;
      if (q) {
        const hay = `${m.home.name} ${m.home.shortName} ${m.home.abbreviation} ${m.away.name} ${m.away.shortName} ${m.away.abbreviation} ${m.leagueName} ${m.country}`.toLowerCase();
        const parts = q.split(/\s+(?:vs|v)\s+/i).map((s) => s.trim()).filter(Boolean);
        if (parts.length > 1) {
          const matchA = hay.includes(parts[0]) || hay.includes(parts[0].replace(/man u/i, 'manchester united'));
          const matchB = hay.includes(parts[1]) || hay.includes(parts[1].replace(/man city/i, 'manchester city'));
          if (!(matchA && matchB)) return false;
        } else {
          const normalizedQ = q
            .replace(/\bman u\b/i, 'manchester united')
            .replace(/\bman city\b/i, 'manchester city')
            .replace(/\bpsg\b/i, 'paris saint-germain')
            .replace(/\bmadrid\b/i, 'real madrid');
          const hayNormalized = hay
            .replace(/\bmanchester united\b/g, 'manchester united man u')
            .replace(/\bmanchester city\b/g, 'manchester city man city');
          if (!hayNormalized.includes(q) && !hayNormalized.includes(normalizedQ)) return false;
        }
      }
      return true;
    });
  }, [matches, filter, selectedLeague, searchQuery, favorites, subscribedIds]);

  const groupedLeagues = useMemo(() => {
    const groups = new Map<string, { name: string; country: string; items: MatchItem[] }>();
    for (const m of filteredMatches) {
      const existing = groups.get(m.leagueName);
      if (existing) existing.items.push(m);
      else groups.set(m.leagueName, { name: m.leagueName, country: m.country, items: [m] });
    }
    return Array.from(groups.values());
  }, [filteredMatches]);

  // Global club search (skip when SearchPageView is active, as it runs its own search)
  useEffect(() => {
    const q = searchQuery.trim();
    if (searchPageOpen || q.length < 2) {
      setGlobalResults([]);
      setGlobalSearching(false);
      return;
    }
    let cancelled = false;
    setGlobalSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const teams = await fetchSearchWithFallback(q);
        if (!cancelled) {
          setGlobalResults(teams);
          setGlobalDropdownOpen(true);
        }
      } catch {
        if (!cancelled) setGlobalResults([]);
      } finally {
        if (!cancelled) setGlobalSearching(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, searchPageOpen]);

  const loadPopularLeagueFixtures = useCallback(async (slug: string, name: string) => {
    setActiveTeam(null);
    setActiveLeagueView({ slug, name });
    setMainMode('matches');
    setSelectedLeague('all');
    setSearchQuery('');
    setLoading(true);
    setError('');
    try {
      const data = await fetchLeagueMatchesWithFallback(slug, name);
      if (data.error) {
        setError(data.error);
        setMatches([]);
      } else {
        const list = data.matches;
        prevMatchesRef.current = list;
        setMatches(list);
        setLastUpdated(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }));
        setSelectedMatchId(list[0]?.id ?? null);
        setCustomSelectedMatch(null);
      }
    } catch {
      setError(`Unable to reach ${name} schedule.`);
    } finally {
      setLoading(false);
    }
  }, []);

  const filteredDirectoryLeagues = useMemo(() => {
    const q = countryFilterQuery.trim().toLowerCase();
    if (!q) return ALL_COUNTRY_LEAGUES;
    return ALL_COUNTRY_LEAGUES.filter(
      (l) => l.country.toLowerCase().includes(q) || l.name.toLowerCase().includes(q)
    );
  }, [countryFilterQuery]);

  const selectedMatch = useMemo(() => {
    if (customSelectedMatch) {
      const liveHit = matches.find((m) => m.id === customSelectedMatch.id);
      return liveHit || customSelectedMatch;
    }
    return matches.find((m) => m.id === selectedMatchId) || filteredMatches[0] || null;
  }, [customSelectedMatch, matches, filteredMatches, selectedMatchId]);

  const selectedPrediction = useMemo(() => {
    if (!selectedMatch) return null;
    return predictions[selectedMatch.id] || getOrLockPrediction(selectedMatch);
  }, [selectedMatch, predictions, getOrLockPrediction]);

  // App-controlled Auth & persistence handlers
  const loadSportyData = async (token: string, userId: string) => {
    const localSlips = loadLocalSlips(userId);
    const localFavs = loadLocalFavorites(userId);
    setSlips(localSlips);
    setFavorites(localFavs);

    if (token.startsWith('local-auth:')) return;

    const headers = { Authorization: `Bearer ${token}` };
    const [slipsRes, favRes] = await Promise.all([
      safeFetchJson<{ slips?: SavedSlip[] }>('/api/slips', { headers }),
      safeFetchJson<{ favorites?: string[] }>('/api/favorites', { headers }),
    ]);
    if (slipsRes.isJson && slipsRes.ok && Array.isArray(slipsRes.data?.slips)) {
      setSlips(slipsRes.data.slips);
      saveLocalSlips(userId, slipsRes.data.slips);
    }
    if (favRes.isJson && favRes.ok && Array.isArray(favRes.data?.favorites)) {
      setFavorites(favRes.data.favorites);
      saveLocalFavorites(favRes.data.favorites, userId);
    }
  };

  const handleSportySignup = async (username: string, sportyBetNumber: string, password: string) => {
    const session = await appControlledSignup(username, sportyBetNumber, password);
    setBearerToken(session.token);
    setUser(session.user);
    setSlips([]);
    saveLocalSlips(session.user.id, []);
    setPostIpAuthRequired(false);
    setWelcomeUsername(session.user.username);
  };

  const handleSportyLogin = async (identifier: string, password: string) => {
    const session = await appControlledLogin(identifier, password);
    setBearerToken(session.token);
    setUser(session.user);
    await loadSportyData(session.token, session.user.id);
    setPostIpAuthRequired(false);
    setWelcomeUsername(session.user.username);
  };

  const handleLogout = async () => {
    if (bearerToken && !bearerToken.startsWith('local-auth:')) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${bearerToken}` },
      }).catch(() => {});
    }
    clearSavedAuthSession();
    setUser(null);
    setBearerToken(null);
    setSlips([]);
    setFavorites(loadLocalFavorites());
    showToast('Signed out');
  };

  useEffect(() => {
    activeBearerRef.current = bearerToken;
  }, [bearerToken]);

  useEffect(() => {
    forceExpireLogoutRef.current = (notice?: string) => {
      const tok = activeBearerRef.current;
      if (tok && !tok.startsWith('local-auth:')) {
        fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tok}` },
        }).catch(() => {});
      }
      clearSavedAuthSession();
      clearSavedAccessToken();
      setUser(null);
      setBearerToken(null);
      setSlips([]);
      setFavorites(loadLocalFavorites());
      setWelcomeUsername(null);
      setPostIpAuthRequired(false);
      setMobileDrawerOpen(false);
      setAccessExpiresAt(null);
      setExpiredLogoutNotice(
        notice || 'Your 7-hour IP access has expired and you have been logged out.'
      );
      setAccessStatus('locked');
    };
  }, []);

  const handleToggleFavorite = async (matchId: string) => {
    const isFav = favorites.includes(matchId);
    const nextFavs = isFav ? favorites.filter((id) => id !== matchId) : [...favorites, matchId];
    setFavorites(nextFavs);
    saveLocalFavorites(nextFavs, user?.id);
    if (!user || !bearerToken || bearerToken.startsWith('local-auth:')) return;
    try {
      if (!isFav) {
        await safeFetchJson('/api/favorites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearerToken}` },
          body: JSON.stringify({ matchId }),
        });
      } else {
        await safeFetchJson(`/api/favorites/${encodeURIComponent(matchId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${bearerToken}` },
        });
      }
    } catch {
      // Local favorites already saved cleanly
    }
  };

  const handleSaveSlip = async (match: MatchItem, pred: MatchPrediction, stakeNote = '') => {
    if (!user) {
      setActiveTab('auth');
      return;
    }
    const slipPayload = {
      matchId: match.id,
      matchLabel: `${match.home.name} vs ${match.away.name}`,
      leagueName: match.leagueName,
      matchDate: match.date,
      homeName: match.home.name,
      awayName: match.away.name,
      firstHalfPick: `${pred.firstHalfPick.home} - ${pred.firstHalfPick.away}`,
      secondHalfPick: `${pred.secondHalfPick.home} - ${pred.secondHalfPick.away}`,
      fullTimePick: `${pred.fullTimePick.home} - ${pred.fullTimePick.away}`,
      confidence: pred.confidence,
      stakeNote,
    };

    const localSlip: SavedSlip = {
      id: `slip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      ownerId: user.id,
      ...slipPayload,
      status: 'pending',
      createdAt: Date.now(),
    };

    let savedSlip = localSlip;
    if (bearerToken && !bearerToken.startsWith('local-auth:')) {
      const serverRes = await safeFetchJson<{ slip?: SavedSlip }>('/api/slips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearerToken}` },
        body: JSON.stringify(slipPayload),
      });
      if (serverRes.isJson && serverRes.ok && serverRes.data?.slip) {
        savedSlip = serverRes.data.slip;
      }
    }

    setSlips((curr) => {
      const next = [savedSlip, ...curr];
      saveLocalSlips(user.id, next);
      return next;
    });
    showToast(`Saved ${match.home.abbreviation} vs ${match.away.abbreviation}`);
  };

  const handleDeleteSlip = async (slipId: string) => {
    setSlips((curr) => {
      const next = curr.filter((s) => s.id !== slipId);
      if (user) saveLocalSlips(user.id, next);
      return next;
    });
    if (!user || !bearerToken || bearerToken.startsWith('local-auth:')) {
      showToast('Slip removed');
      return;
    }
    await safeFetchJson(`/api/slips/${encodeURIComponent(slipId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    showToast('Slip removed');
  };

  const toggleLeagueAccordion = (name: string) => {
    setCollapsedLeagues((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const handleSelectMatch = useCallback(
    (id: string) => {
      setSelectedMatchId(id);
      if (window.innerWidth < 1024) setMobileDrawerOpen(true);
      if (isViewingToday && !activeLeagueView) {
        void fetchMatches(dateCompact, true);
      }
    },
    [isViewingToday, activeLeagueView, dateCompact, fetchMatches]
  );

  const handleLiveMatchSync = useCallback(
    (patch: {
      id: string;
      state: MatchItem['state'];
      homeScore: number;
      awayScore: number;
      firstHalfHome: number | null;
      firstHalfAway: number | null;
      displayClock: string;
      shortDetail: string;
      statusDetail: string;
      statusName: string;
      period: number;
    }) => {
      const applyPatch = (m: MatchItem): MatchItem => {
        if (m.id !== patch.id) return m;
        if (
          m.state === patch.state &&
          m.home.score === patch.homeScore &&
          m.away.score === patch.awayScore &&
          m.displayClock === patch.displayClock &&
          m.shortDetail === patch.shortDetail &&
          m.period === patch.period
        ) {
          return m;
        }
        const nowTs = Date.now();
        let entry = scoreCorrectionsRef.current.get(m.id);
        if (m.state === 'in' && patch.state === 'in') {
          if (patch.homeScore < m.home.score) {
            entry = { ...(entry || {}), homeUntil: nowTs + 15 * 60_000 };
            scoreCorrectionsRef.current.set(m.id, entry);
          }
          if (patch.awayScore < m.away.score) {
            entry = { ...(entry || {}), awayUntil: nowTs + 15 * 60_000 };
            scoreCorrectionsRef.current.set(m.id, entry);
          }
        }
        const homeCorrected = Boolean(m.home.scoreCorrected || (entry?.homeUntil && entry.homeUntil > nowTs));
        const awayCorrected = Boolean(m.away.scoreCorrected || (entry?.awayUntil && entry.awayUntil > nowTs));
        return {
          ...m,
          state: patch.state,
          statusName: patch.statusName || m.statusName,
          statusDetail: patch.statusDetail || m.statusDetail,
          shortDetail: patch.shortDetail || m.shortDetail,
          displayClock: patch.displayClock,
          period: patch.period,
          home: {
            ...m.home,
            score: patch.homeScore,
            firstHalfScore: patch.firstHalfHome ?? m.home.firstHalfScore,
            scoreCorrected: homeCorrected,
          },
          away: {
            ...m.away,
            score: patch.awayScore,
            firstHalfScore: patch.firstHalfAway ?? m.away.firstHalfScore,
            scoreCorrected: awayCorrected,
          },
        };
      };

      setMatches((prev) => prev.map(applyPatch));
      setCustomSelectedMatch((prev) => (prev ? applyPatch(prev) : prev));
      const cached = matchesCacheRef.current.get(dateCompact);
      if (cached) {
        matchesCacheRef.current.set(dateCompact, cached.map(applyPatch));
      }
      prevMatchesRef.current = prevMatchesRef.current.map(applyPatch);
    },
    [dateCompact]
  );

  const handleUpdateProfile = useCallback(
    (next: PersonalProfilePrefs) => {
      setPersonalProfile(next);
      savePersonalProfile(next);
    },
    []
  );

  const handleResetEverything = useCallback(async () => {
    await clearAllCustomSounds();
    clearSecurityConfig();
    clearPersonalProfile();
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (
          k &&
          (k.startsWith('correctsofa-ai-') ||
            k.startsWith('correctsofa-locked-pred-') ||
            k.startsWith('correctsofa-sound') ||
            k.startsWith('correctsofa-alert') ||
            k.startsWith('correctsofa-subscribed') ||
            k.startsWith('correctsofa-inapp') ||
            k.startsWith('correctsofa-phone-push'))
        ) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => window.localStorage.removeItem(k));
    } catch {
      // ignore storage errors
    }
    applyThemeMode('dark');
    setPersonalProfile({ displayName: '', avatarDataUrl: null, bio: '' });
    setSecurityConfig({});
    setAppLocked(false);
    setSoundEnabled(true);
    setSoundPreset('sofascore');
    setCategories({ scoreGoal: true, startFinish: true, info: true });
    setInAppPopupEnabled(false);
    setPhonePushEnabled(true);
    setSubscribedIds([]);
    setAlertHistory([]);
    predictionsCacheRef.current.clear();
    showToast('All settings reset to default');
  }, [showToast]);

  if (accessStatus === 'checking') {
    return (
      <div className="min-h-screen bg-[#000000] text-white flex flex-col items-center justify-center gap-3">
        <CorrectSofaLogo size={54} showWordmark />
        <p className="text-[12.5px] text-[#8E94A0]">Opening CorrectSofa…</p>
      </div>
    );
  }

  if (accessStatus === 'locked') {
    return (
      <IpGateView
        initialExpiredNotice={expiredLogoutNotice}
        onVerified={handleIpVerified}
      />
    );
  }

  if (welcomeUsername) {
    return (
      <WelcomeSuccessOverlay
        username={welcomeUsername}
        onContinue={() => {
          setWelcomeUsername(null);
          setPostIpAuthRequired(false);
          setActiveTab('scores');
        }}
      />
    );
  }

  if (postIpAuthRequired && !user) {
    return (
      <AuthView
        currentUser={user}
        isFirstScreen
        onSportySignup={handleSportySignup}
        onSportyLogin={handleSportyLogin}
        onCancel={() => {
          setPostIpAuthRequired(false);
          setActiveTab('scores');
        }}
      />
    );
  }

  if (appLocked && hasAnySecurityLock(securityConfig)) {
    return (
      <AppLockScreen
        config={securityConfig}
        onUnlocked={() => setAppLocked(false)}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#000000] text-white pb-32 lg:pb-10">
      {/* Live Alert Floating Banner (only shown if user enables In-App Message Popups in Settings) */}
      {inAppPopupEnabled && (
        <AlertsBanner
          alert={activeBanner}
          onDismiss={() => setActiveBanner(null)}
          onOpenMatch={(matchId) => {
            setActiveTab('scores');
            setSelectedMatchId(matchId);
            if (window.innerWidth < 1024) setMobileDrawerOpen(true);
          }}
        />
      )}

      {/* Spacious Header — Obsidian Black & Tiny Blue Accent */}
      <header className="sticky top-0 z-40 bg-[#05070B]/95 backdrop-blur-xl border-b border-[#5C7CFA]/20">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3.5 flex items-center gap-3.5">
          {/* Single responsive logo (no duplicates!) */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('scores');
              setActiveTeam(null);
              setActiveLeagueView(null);
              setMainMode('matches');
              setSearchPageOpen(false);
            }}
            className="shrink-0 cursor-pointer"
            aria-label="CorrectSofa home"
          >
            <CorrectSofaLogo size={38} showWordmark responsiveWordmark />
          </button>

          {/* Sleek Obsidian Pill Search Bar with subtle blue border */}
          <div className="relative flex-1 min-w-0 max-w-[560px]">
            <div className="h-12 rounded-full bg-[#0B0E17] border border-[#5C7CFA]/30 focus-within:border-[#758EFF] text-white px-4 flex items-center gap-2.5 shadow-[0_2px_12px_rgba(0,0,0,0.6)] transition-colors">
              <Search className="w-5 h-5 text-[#758EFF] shrink-0" />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => {
                  setGlobalDropdownOpen(false);
                  setSearchPageOpen(true);
                }}
                onClick={() => {
                  setGlobalDropdownOpen(false);
                  setSearchPageOpen(true);
                }}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchPageOpen(true);
                  if (activeTab !== 'scores') setActiveTab('scores');
                }}
                placeholder="Search PSG, Arsenal, Real Madrid…"
                className="flex-1 min-w-0 bg-transparent text-[15px] font-medium text-white placeholder:text-[#6B7690] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchQuery('');
                    setGlobalResults([]);
                    setGlobalDropdownOpen(false);
                  }}
                  className="text-[#8E94A0] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {globalDropdownOpen && searchQuery.trim().length >= 2 && (
              <div className="absolute left-0 right-0 mt-2 bg-[#0B0E14] border border-[#5C7CFA]/25 rounded-2xl shadow-2xl overflow-hidden max-h-80 overflow-y-auto z-50">
                <div className="px-4 py-2.5 bg-[#07090E] border-b border-white/[0.06] flex items-center justify-between text-[11.5px] font-semibold text-[#8E94A0]">
                  <span>{globalSearching ? 'Searching clubs…' : `Clubs (${globalResults.length})`}</span>
                  <button
                    type="button"
                    onClick={() => setGlobalDropdownOpen(false)}
                    className="text-[#8DA2FF] hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                {globalResults.length === 0 && !globalSearching ? (
                  <div className="p-4 text-[12.5px] text-[#8E94A0]">
                    No clubs matched &ldquo;{searchQuery}&rdquo;.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.05]">
                    {globalResults.map((team) => (
                      <button
                        key={team.id}
                        type="button"
                        onClick={() => {
                          setGlobalDropdownOpen(false);
                          setActiveTab('scores');
                          setActiveTeam({ id: team.id, name: team.name, logo: team.logo });
                        }}
                        className="w-full px-4 py-3 flex items-center gap-3 hover:bg-[#5C7CFA]/10 text-left cursor-pointer"
                      >
                        <TeamCrest src={team.logo} name={team.name} abbreviation={team.name.slice(0, 3)} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13.5px] font-bold text-white truncate">{team.name}</div>
                          <div className="text-[11.5px] text-[#8E94A0] truncate">{team.subtitle}</div>
                        </div>
                        <span className="text-[11.5px] font-bold text-[#758EFF] shrink-0">Schedule →</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-6 text-[13.5px] font-bold ml-auto mr-3">
            {([
              { id: 'scores', label: 'Football' },
              { id: 'predictions', label: 'Predict' },
              { id: 'alerts', label: `Alerts${followedCount ? ` (${followedCount})` : ''}` },
              { id: 'slips', label: 'Slips' },
              { id: 'standings', label: 'Tables' },
              { id: 'profile', label: 'Settings' },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'alerts' || item.id === 'profile') primeAudioContext();
                  setActiveTab(item.id);
                }}
                className={`py-1 whitespace-nowrap cursor-pointer transition-colors ${
                  activeTab === item.id
                    ? 'text-[#758EFF]'
                    : 'text-[#8E94A0] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Quick Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                primeAudioContext();
                setActiveTab('alerts');
              }}
              aria-label="Open followed matches and messages"
              className={`relative w-11 h-11 rounded-full inline-flex items-center justify-center border transition-colors cursor-pointer ${
                activeTab === 'alerts'
                  ? 'bg-[#5C7CFA] border-[#8DA2FF] text-white'
                  : 'bg-[#0B0E17] border-[#5C7CFA]/25 text-white/90 hover:border-[#758EFF]'
              }`}
            >
              <Bell className="w-5 h-5" />
              {followedCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#F04438] text-[10px] font-extrabold flex items-center justify-center text-white">
                  {followedCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                primeAudioContext();
                setActiveTab('profile');
              }}
              aria-label="Open profile and settings"
              className={`w-11 h-11 rounded-full inline-flex items-center justify-center border overflow-hidden transition-colors cursor-pointer ${
                activeTab === 'profile'
                  ? 'bg-[#5C7CFA] border-[#8DA2FF] text-white'
                  : user
                    ? 'bg-[#5C7CFA]/85 border-[#758EFF]/60 text-white hover:bg-[#5C7CFA]'
                    : 'bg-[#0B0E17] border-[#5C7CFA]/25 text-white/90 hover:border-[#758EFF]'
              }`}
            >
              {personalProfile.avatarDataUrl ? (
                <img src={personalProfile.avatarDataUrl} alt="Profile" className="w-full h-full object-cover" />
              ) : personalProfile.displayName ? (
                <span className="font-bold text-[13px] uppercase">{personalProfile.displayName.slice(0, 2)}</span>
              ) : user ? (
                <span className="font-bold text-[13px] uppercase">{user.username.slice(0, 2)}</span>
              ) : (
                <User className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {searchPageOpen ? (
          <SearchPageView
            query={searchQuery}
            onQueryChange={(q) => setSearchQuery(q)}
            allMatches={matches}
            selectedMatchId={selectedMatchId}
            subscribedIds={subscribedIds}
            onSelectMatch={(match) => {
              const inCurrentFeed = matches.some((m) => m.id === match.id);
              setCustomSelectedMatch(inCurrentFeed ? null : match);
              setActiveTab('scores');
              setActiveTeam(null);
              handleSelectMatch(match.id);
              setSearchQuery('');
              setSearchPageOpen(false);
            }}
            onToggleAlert={handleToggleAlert}
            onSelectTeam={(team) => {
              setActiveTab('scores');
              setActiveTeam({ id: team.id, name: team.name, logo: team.logo });
              setSearchQuery('');
              setSearchPageOpen(false);
            }}
            onClose={() => {
              setSearchQuery('');
              setSearchPageOpen(false);
            }}
          />
        ) : (
        <>
        {activeTab === 'auth' && (
          <AuthView
            currentUser={user}
            isFirstScreen={false}
            onSportySignup={handleSportySignup}
            onSportyLogin={handleSportyLogin}
            onCancel={() => setActiveTab('profile')}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileSettingsView
            user={user}
            slipsCount={slips.length}
            favoritesCount={favorites.length}
            soundEnabled={soundEnabled}
            soundPreset={soundPreset}
            categories={categories}
            inAppPopupEnabled={inAppPopupEnabled}
            phonePushEnabled={phonePushEnabled}
            browserPermission={browserPermission}
            personalProfile={personalProfile}
            onUpdateProfile={handleUpdateProfile}
            onSecurityConfigChange={(cfg) => setSecurityConfig(cfg)}
            onResetEverything={handleResetEverything}
            onBack={() => setActiveTab('scores')}
            onOpenAuth={() => setActiveTab('auth')}
            onOpenSlips={() => setActiveTab('slips')}
            onLogout={handleLogout}
            onToggleSound={() => {
              primeAudioContext();
              setSoundEnabled((prev) => !prev);
            }}
            onSelectPreset={handleSelectPreset}
            onToggleCategory={(cat) => {
              setCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
            }}
            onToggleInAppPopup={() => {
              setInAppPopupEnabled((prev) => {
                const next = !prev;
                showToast(next ? 'In-app popups turned on' : 'In-app popups turned off');
                return next;
              });
            }}
            onTogglePhonePush={() => {
              setPhonePushEnabled((prev) => {
                const next = !prev;
                showToast(next ? 'Phone notifications on' : 'Phone notifications off');
                return next;
              });
            }}
            onRequestPermission={async () => {
              const perm = await requestBrowserNotificationPermission();
              setBrowserPermission(perm);
            }}
            onTestAlert={handleTestAlert}
          />
        )}

        {activeTab === 'alerts' && (
          <AlertsSheet
            subscribedIds={subscribedIds}
            favorites={favorites}
            matches={matches}
            alertHistory={alertHistory}
            onBack={() => setActiveTab('scores')}
            onOpenSettings={() => {
              primeAudioContext();
              setActiveTab('profile');
            }}
            onUnsubscribe={(id) => setSubscribedIds((prev) => prev.filter((x) => x !== id))}
            onToggleFavorite={handleToggleFavorite}
            onSelectMatch={(id) => {
              setActiveTab('scores');
              setSelectedMatchId(id);
              if (window.innerWidth < 1024) setMobileDrawerOpen(true);
            }}
            onClearMessages={() => setAlertHistory([])}
          />
        )}

        {activeTab === 'standings' && <StandingsView onBack={() => setActiveTab('scores')} />}

        {activeTab === 'slips' && (
          <SlipsView
            user={user}
            slips={slips}
            matches={matches}
            onBack={() => setActiveTab('scores')}
            onDeleteSlip={handleDeleteSlip}
            onOpenAuth={() => setActiveTab('auth')}
            onBrowseScores={() => setActiveTab('scores')}
          />
        )}

        {activeTab === 'predictions' && (
          <PredictionsHubView
            matches={matches}
            predictions={predictions}
            dateLabel={getRelativeLabel(selectedDate)}
            onBack={() => setActiveTab('scores')}
            onSelectMatch={(id) => {
              setSelectedMatchId(id);
              setActiveTab('scores');
              if (window.innerWidth < 1024) setMobileDrawerOpen(true);
            }}
            onSaveSlip={(m, pred) => {
              handleSaveSlip(m, pred).catch(() => showToast('Could not save slip.'));
            }}
          />
        )}

        {activeTab === 'scores' && (
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-5">
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_460px] gap-6 items-start">
              {/* MAIN MATCHES COLUMN with generous spacing */}
              <section className="min-w-0 space-y-5">
                {/* Back button when browsing a specific league */}
                {activeLeagueView && !activeTeam && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveLeagueView(null);
                      fetchMatches(dateCompact);
                    }}
                    className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-[#0B0E17] border border-[#5C7CFA]/25 text-[14px] font-bold text-white hover:border-[#758EFF] cursor-pointer"
                  >
                    <ArrowLeft className="w-4.5 h-4.5" />
                    <span>All Matches</span>
                  </button>
                )}

                {/* MATCHES | LEAGUES Segmented Switch — Black + Subtle Blue */}
                <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-full p-1.5 grid grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setMainMode('matches')}
                    className={`h-12 rounded-full text-[14px] font-extrabold tracking-wide transition-all cursor-pointer ${
                      mainMode === 'matches'
                        ? 'bg-[#5C7CFA] text-white shadow-[0_4px_16px_rgba(92,124,250,0.35)]'
                        : 'text-[#8E94A0] hover:text-white'
                    }`}
                  >
                    MATCHES
                  </button>
                  <button
                    type="button"
                    onClick={() => setMainMode('leagues')}
                    className={`h-12 rounded-full text-[14px] font-extrabold tracking-wide transition-all cursor-pointer ${
                      mainMode === 'leagues'
                        ? 'bg-[#5C7CFA] text-white shadow-[0_4px_16px_rgba(92,124,250,0.35)]'
                        : 'text-[#8E94A0] hover:text-white'
                    }`}
                  >
                    LEAGUES
                  </button>
                </div>

                {/* Filter | Live ○ | < Today > Date Stepper — wrap-friendly, no horizontal clipping */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setFilterDrawerOpen((prev) => !prev)}
                    className={`h-11 px-4 rounded-full border text-[14px] font-bold inline-flex items-center gap-2 shrink-0 cursor-pointer transition-colors ${
                      filterDrawerOpen || filter === 'upcoming' || filter === 'finished' || filter === 'pinned'
                        ? 'bg-[#121A2E] border-[#5C7CFA]/50 text-[#8DA2FF]'
                        : 'bg-[#0B0E14] border-[#5C7CFA]/20 text-white hover:border-[#5C7CFA]/45'
                    }`}
                  >
                    <SlidersHorizontal className="w-4 h-4 text-[#758EFF]" />
                    <span>Filter</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFilter((curr) => (curr === 'live' ? 'all' : 'live'))}
                    className={`h-11 px-4 rounded-full border text-[14px] font-bold inline-flex items-center gap-2 shrink-0 cursor-pointer transition-all ${
                      filter === 'live'
                        ? 'bg-[#F04438]/20 border-[#F04438] text-[#F97066]'
                        : 'bg-[#0B0E14] border-[#F04438]/60 text-[#F04438] hover:border-[#F04438]'
                    }`}
                  >
                    <span>Live</span>
                    <span className="w-2.5 h-2.5 rounded-full border-[1.5px] border-[#F04438] inline-block" />
                    {liveCount > 0 && <span className="font-mono-num text-[13px]">{liveCount}</span>}
                  </button>

                  <div className="relative flex-1 min-w-[168px]">
                    <div className="h-11 rounded-full bg-[#0B0E14] border border-[#5C7CFA]/20 flex items-center justify-between px-1.5">
                      <button
                        type="button"
                        aria-label="Previous day"
                        onClick={() => {
                          setActiveLeagueView(null);
                          setActiveTeam(null);
                          setCustomSelectedMatch(null);
                          setDatePickerOpen(false);
                          setSelectedDate((d) => addDays(d, -1));
                        }}
                        className="w-9 h-9 rounded-full inline-flex items-center justify-center text-[#8DA2FF] hover:bg-[#5C7CFA]/15 cursor-pointer"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Choose date or past season"
                        onClick={() => {
                          if (!activeLeagueView) setDatePickerOpen((p) => !p);
                        }}
                        className="flex-1 min-w-0 h-9 px-2 rounded-full inline-flex items-center justify-center gap-1.5 text-[14px] font-bold text-[#8DA2FF] hover:text-white hover:bg-[#5C7CFA]/10 truncate cursor-pointer"
                      >
                        {!activeLeagueView && <Calendar className="w-3.5 h-3.5 shrink-0 opacity-80" />}
                        <span className="truncate">
                          {activeLeagueView ? activeLeagueView.name : getRelativeLabel(selectedDate)}
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label="Next day"
                        onClick={() => {
                          setActiveLeagueView(null);
                          setActiveTeam(null);
                          setCustomSelectedMatch(null);
                          setDatePickerOpen(false);
                          setSelectedDate((d) => addDays(d, 1));
                        }}
                        className="w-9 h-9 rounded-full inline-flex items-center justify-center text-[#8DA2FF] hover:bg-[#5C7CFA]/15 cursor-pointer"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    </div>

                    {datePickerOpen && !activeLeagueView && (
                      <div className="absolute left-0 right-0 sm:left-auto sm:w-72 top-13 z-30 rounded-2xl bg-[#0D1322] border border-[#5C7CFA]/35 shadow-[0_14px_36px_rgba(0,0,0,0.65)] p-3.5 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[12px] font-bold text-white">Jump to Date (Any Year)</span>
                          <button
                            type="button"
                            onClick={() => setDatePickerOpen(false)}
                            aria-label="Close date picker"
                            className="w-6 h-6 rounded-full bg-[#141E36] text-[#94A3B8] hover:text-white inline-flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="date"
                          min="1950-01-01"
                          max="2030-12-31"
                          value={toInputDateValue(selectedDate)}
                          onChange={(e) => {
                            const val = e.target.value;
                            const m = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
                            if (!m) return;
                            const next = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
                            if (!Number.isNaN(next.getTime())) {
                              setActiveLeagueView(null);
                              setActiveTeam(null);
                              setCustomSelectedMatch(null);
                              setSelectedDate(next);
                              setDatePickerOpen(false);
                            }
                          }}
                          style={{ colorScheme: 'dark' }}
                          className="w-full h-10 px-3 rounded-xl bg-[#060911] border border-[#263354] text-[13.5px] font-mono-num text-white focus:outline-none focus:border-[#5C7CFA]"
                        />
                        <div className="grid grid-cols-4 gap-1.5 text-[11.5px] font-bold">
                          {[
                            { label: 'Today', date: new Date() },
                            { label: 'Yesterday', date: addDays(new Date(), -1) },
                            { label: '2022', date: new Date(2022, 4, 14, 12, 0, 0) },
                            { label: '1985', date: new Date(1985, 4, 25, 12, 0, 0) },
                          ].map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => {
                                setActiveLeagueView(null);
                                setActiveTeam(null);
                                setCustomSelectedMatch(null);
                                setSelectedDate(preset.date);
                                setDatePickerOpen(false);
                              }}
                              className="h-8 rounded-lg bg-[#141E36] hover:bg-[#5C7CFA]/25 border border-[#263354] text-[#CBD5E1] hover:text-white transition-colors cursor-pointer"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    aria-label="Refresh scores"
                    title={lastUpdated ? `Updated ${lastUpdated}` : 'Refresh'}
                    onClick={() => {
                      if (activeLeagueView) loadPopularLeagueFixtures(activeLeagueView.slug, activeLeagueView.name);
                      else fetchMatches(dateCompact);
                    }}
                    className="w-11 h-11 rounded-full bg-[#0B0E14] border border-[#5C7CFA]/20 inline-flex items-center justify-center text-[#8DA2FF] hover:text-white hover:border-[#758EFF] shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-4.5 h-4.5 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {/* Expandable Quick Filter Pills */}
                {filterDrawerOpen && (
                  <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-2xl p-3 flex flex-wrap items-center gap-2">
                    {([
                      { id: 'all', label: `All (${matches.length})` },
                      { id: 'upcoming', label: 'Upcoming' },
                      { id: 'finished', label: 'Finished' },
                      { id: 'pinned', label: `Following (${followedCount})` },
                    ] as const).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setFilter(t.id)}
                        className={`px-4 py-2.5 rounded-full text-[13px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                          filter === t.id
                            ? 'bg-[#5C7CFA] text-white'
                            : 'bg-[#06080C] border border-white/[0.06] text-[#B8BDC7] hover:text-white'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                )}

                {/* Team Profile OR Leagues Directory OR Matches List */}
                {activeTeam ? (
                  <TeamProfileView
                    teamId={activeTeam.id}
                    initialName={activeTeam.name}
                    initialLogo={activeTeam.logo}
                    onBack={() => setActiveTeam(null)}
                    onSelectMatch={(match) => {
                      setCustomSelectedMatch(match);
                      setSelectedMatchId(match.id);
                      if (window.innerWidth < 1024) setMobileDrawerOpen(true);
                    }}
                  />
                ) : mainMode === 'leagues' ? (
                  <div className="space-y-4">
                    <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center gap-2.5">
                        <Flame className="w-4.5 h-4.5 text-[#758EFF]" />
                        <span className="text-[15.5px] font-bold text-white">Popular Leagues</span>
                      </div>
                      <div className="divide-y divide-white/[0.05]">
                        {POPULAR_LEAGUES.map((lg) => (
                          <button
                            key={lg.slug}
                            type="button"
                            onClick={() => loadPopularLeagueFixtures(lg.slug, lg.name)}
                            className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-[#5C7CFA]/10 cursor-pointer"
                          >
                            <span className="text-[14px] font-semibold text-white">{lg.name}</span>
                            <ChevronRight className="w-4 h-4 text-[#758EFF]" />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center gap-2.5">
                        <Globe className="w-4.5 h-4.5 text-[#8DA2FF]" />
                        <span className="text-[15.5px] font-bold text-white">
                          All Countries ({ALL_COUNTRY_LEAGUES.length})
                        </span>
                      </div>
                      <div className="p-3.5 border-b border-white/[0.06]">
                        <input
                          type="search"
                          value={countryFilterQuery}
                          onChange={(e) => setCountryFilterQuery(e.target.value)}
                          placeholder="Filter country or league…"
                          className="w-full h-11 px-4 rounded-full bg-[#06080C] border border-[#5C7CFA]/25 text-[13.5px] text-white placeholder:text-[#5C626E] focus:outline-none focus:border-[#758EFF]"
                        />
                      </div>
                      <div className="divide-y divide-white/[0.05] max-h-[420px] overflow-y-auto">
                        {filteredDirectoryLeagues.map((lg) => (
                          <button
                            key={lg.slug}
                            type="button"
                            onClick={() => loadPopularLeagueFixtures(lg.slug, lg.name)}
                            className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#5C7CFA]/10 cursor-pointer"
                          >
                            <div className="min-w-0 truncate">
                              <span className="text-[13.5px] font-bold text-white">{lg.country}</span>
                              <span className="text-[13px] text-[#8E94A0] ml-2">{lg.name}</span>
                            </div>
                            <ChevronRight className="w-4 h-4 text-[#758EFF] shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : loading ? (
                  <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl overflow-hidden divide-y divide-white/[0.05]">
                    {Array.from({ length: 7 }).map((_, i) => (
                      <div key={i} className="h-[72px] px-4 flex items-center gap-3.5 animate-pulse">
                        <div className="w-12 h-4 bg-[#5C7CFA]/15 rounded" />
                        <div className="flex-1 space-y-2.5">
                          <div className="w-32 h-3 bg-white/[0.07] rounded" />
                          <div className="w-28 h-3 bg-white/[0.07] rounded" />
                        </div>
                        <div className="w-10 h-10 rounded-full bg-[#5C7CFA]/15" />
                      </div>
                    ))}
                  </div>
                ) : error ? (
                  <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl p-10 text-center space-y-4">
                    <p className="text-[13.5px] text-[#B8BDC7]">{error}</p>
                    <button
                      type="button"
                      onClick={() => fetchMatches(dateCompact)}
                      className="h-10 px-6 rounded-full bg-[#5C7CFA] hover:bg-[#4B6CF0] text-white text-[13px] font-bold cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                ) : groupedLeagues.length === 0 ? (
                  <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl p-10 text-center space-y-3">
                    <Star className="w-7 h-7 text-[#5C7CFA]/50 mx-auto" />
                    <p className="text-[14.5px] font-bold text-white">
                      {isViewingToday && !searchQuery.trim() && filter === 'all' && selectedLeague === 'all'
                        ? 'No matches found for today'
                        : 'No matches in this view'}
                    </p>
                    <p className="text-[12.5px] text-[#94A3B8]">
                      {isViewingToday && !searchQuery.trim() && filter === 'all' && selectedLeague === 'all'
                        ? 'No scheduled worldwide fixtures were returned from our live sources for today. Try checking another date or search any team.'
                        : 'Try another date or search any club, league, or player above.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setFilter('all');
                        setSelectedLeague('all');
                        setSearchQuery('');
                      }}
                      className="h-10 px-5 rounded-full bg-[#5C7CFA] hover:bg-[#4B6CF0] text-white text-[12.5px] font-bold cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {/* Big Featured Match Hero Card at top of Home Page */}
                    {!activeLeagueView && !searchQuery.trim() && filter === 'all' && (
                      <FeaturedMatchCard
                        matches={filteredMatches}
                        subscribedIds={subscribedIds}
                        onSelectMatch={(id) => {
                          setCustomSelectedMatch(null);
                          handleSelectMatch(id);
                        }}
                        onToggleAlert={handleToggleAlert}
                      />
                    )}

                    <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl overflow-hidden">
                      <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <Flame className="w-5 h-5 text-[#758EFF]" />
                          <span className="text-[18px] font-bold text-white">
                            {activeLeagueView ? activeLeagueView.name : 'Trending matches'}
                          </span>
                        </div>
                        <span className="px-2.5 h-8 rounded-full bg-[#5C7CFA]/15 border border-[#5C7CFA]/30 text-[13px] font-bold font-mono-num flex items-center justify-center text-[#8DA2FF]">
                          {filteredMatches.length}
                        </span>
                      </div>

                      {groupedLeagues.map((group) => {
                        const collapsed = collapsedLeagues.has(group.name);
                        return (
                          <div key={group.name} className="border-b border-white/[0.06] last:border-b-0">
                            <button
                              type="button"
                              onClick={() => toggleLeagueAccordion(group.name)}
                              className="w-full px-5 py-3.5 bg-[#0F141F] flex items-center justify-between gap-2 text-left hover:bg-[#141B2B] cursor-pointer"
                            >
                              <div className="min-w-0 truncate">
                                <div className="text-[15px] font-bold text-white truncate leading-snug">
                                  {group.name}
                                </div>
                                <div className="text-[12.5px] text-[#8E94A0] truncate">
                                  {group.country} · {group.items.length}
                                </div>
                              </div>
                              <span className="w-9 h-9 rounded-full border border-[#5C7CFA]/25 inline-flex items-center justify-center text-[#8DA2FF] shrink-0">
                                {collapsed ? <ChevronDown className="w-4.5 h-4.5" /> : <ChevronUp className="w-4.5 h-4.5" />}
                              </span>
                            </button>

                            {!collapsed && (
                              <div>
                                {group.items.map((match) => (
                                  <MatchRow
                                    key={match.id}
                                    match={match}
                                    selected={selectedMatch?.id === match.id}
                                    isSubscribed={subscribedIds.includes(match.id)}
                                    onSelect={() => {
                                      setCustomSelectedMatch(null);
                                      handleSelectMatch(match.id);
                                    }}
                                    onToggleAlert={() => handleToggleAlert(match)}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* DESKTOP RIGHT RAIL */}
              <aside className="hidden lg:block sticky top-[78px]">
                {selectedMatch && selectedPrediction ? (
                  <MatchDetailPanel
                    match={selectedMatch}
                    prediction={selectedPrediction}
                    user={user}
                    isFavorite={favorites.includes(selectedMatch.id)}
                    isSubscribed={subscribedIds.includes(selectedMatch.id)}
                    onToggleFavorite={() => handleToggleFavorite(selectedMatch.id)}
                    onToggleAlert={() => handleToggleAlert(selectedMatch)}
                    onSaveSlip={(note) => handleSaveSlip(selectedMatch, selectedPrediction, note)}
                    onOpenAuth={() => setActiveTab('auth')}
                    onOpenTeam={(id, name, logo) => setActiveTeam({ id, name, logo })}
                    onMatchLiveSync={handleLiveMatchSync}
                  />
                ) : (
                  <div className="bg-[#0B0E14] border border-[#5C7CFA]/20 rounded-3xl p-10 text-center">
                    <p className="text-[14.5px] font-bold text-white">Tap any match</p>
                    <p className="text-[12.5px] text-[#8E94A0] mt-1.5">
                      Live odds, Who Will Win vote, and 36-web consensus 1H/2H/FT predictions.
                    </p>
                  </div>
                )}
              </aside>
            </div>
          </div>
        )}
        </>
        )}
      </main>

      {/* Mobile Full-Screen Match Detail Page */}
      {mobileDrawerOpen && selectedMatch && selectedPrediction && (
        <div className="fixed inset-0 z-50 lg:hidden bg-[#000000] overflow-y-auto overscroll-contain">
          <MatchDetailPanel
            match={selectedMatch}
            prediction={selectedPrediction}
            user={user}
            isFavorite={favorites.includes(selectedMatch.id)}
            isSubscribed={subscribedIds.includes(selectedMatch.id)}
            onToggleFavorite={() => handleToggleFavorite(selectedMatch.id)}
            onToggleAlert={() => handleToggleAlert(selectedMatch)}
            onSaveSlip={(note) => handleSaveSlip(selectedMatch, selectedPrediction, note)}
            onOpenAuth={() => {
              setMobileDrawerOpen(false);
              setActiveTab('auth');
            }}
            onOpenTeam={(id, name, logo) => {
              setMobileDrawerOpen(false);
              setActiveTeam({ id, name, logo });
            }}
            onMatchLiveSync={handleLiveMatchSync}
            onClose={() => setMobileDrawerOpen(false)}
          />
        </div>
      )}

      {/* Floating Pill Bottom Navigation Dock — Obsidian Black + Subtle Blue */}
      <nav
        aria-label="Primary mobile navigation"
        className="lg:hidden fixed bottom-3 left-3 right-3 z-40 h-[70px] rounded-full bg-[#090C13]/95 backdrop-blur-xl border border-[#5C7CFA]/25 shadow-[0_12px_36px_rgba(0,0,0,0.85)] grid grid-cols-4 px-2"
      >
        {([
          { id: 'scores', label: 'Football', Icon: Activity },
          { id: 'predictions', label: 'Predict', Icon: TrendingUp },
          { id: 'alerts', label: 'Alerts', Icon: Bell },
          { id: 'standings', label: 'Tables', Icon: Trophy },
        ] as const).map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (id === 'alerts') primeAudioContext();
                setActiveTab(id);
              }}
              className={`relative flex flex-col items-center justify-center gap-1 rounded-full text-[12px] font-bold transition-colors cursor-pointer ${
                active ? 'text-[#758EFF]' : 'text-[#8E94A0] hover:text-white'
              }`}
            >
              <Icon className="w-[21px] h-[21px]" />
              <span>{label}</span>
              {id === 'alerts' && followedCount > 0 && (
                <span className="absolute top-2.5 right-[24%] w-2 h-2 rounded-full bg-[#F04438]" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Full-Text Mobile-Safe Notification Toast — Obsidian + Subtle Blue */}
      {toast && (
        <div className="fixed inset-x-0 bottom-[92px] lg:bottom-6 z-[120] flex justify-center px-4 pointer-events-none">
          <div
            role="status"
            aria-live="polite"
            onClick={() => {
              if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
              setToast(null);
            }}
            className="pointer-events-auto w-fit max-w-full px-4 py-2.5 rounded-2xl bg-[#0C1220] border border-[#5C7CFA]/45 text-white text-[13px] font-bold shadow-[0_12px_36px_rgba(0,0,0,0.75)] text-center leading-snug break-words cursor-pointer"
          >
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}
