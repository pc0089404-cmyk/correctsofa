import { MatchItem } from '../types';
import { playCustomSoundIfSet } from './customSounds';

export type MatchAlertType =
  | 'soon'
  | 'kickoff'
  | 'goal'
  | 'penalty'
  | 'correction'
  | 'redcard'
  | 'halftime'
  | 'secondhalf'
  | 'fulltime';

/**
 * Official Sofascore notification categories + sound themes inspired by
 * Sofascore's minimalist Audity acoustic design (Start/Finish, Score/Goal, Info)
 * plus expressive stadium alternatives.
 */
export type SoundPresetId = 'sofascore' | 'stadium' | 'whistle' | 'cheer' | 'pulse';

export interface SoundPresetInfo {
  id: SoundPresetId;
  label: string;
  desc: string;
}

export const SOUND_PRESETS: SoundPresetInfo[] = [
  { id: 'sofascore', label: 'Sofa Minimal', desc: 'Clean modern chime' },
  { id: 'stadium', label: 'Goal Horn', desc: 'Stadium brass horn' },
  { id: 'whistle', label: 'Ref Whistle', desc: 'Match whistle cues' },
  { id: 'cheer', label: 'Crowd Cheer', desc: 'Fanfare & roar' },
  { id: 'pulse', label: 'Soft Pulse', desc: 'Subtle crisp ping' },
];

export interface AlertCategoryPrefs {
  scoreGoal: boolean;   // Goals & Penalties
  startFinish: boolean; // Kickoff, HT, 2H, FT
  info: boolean;        // Starting soon, Red Cards
}

export interface MatchAlertEvent {
  id: string;
  matchId: string;
  type: MatchAlertType;
  category: keyof AlertCategoryPrefs;
  title: string;
  body: string;
  scoreLabel: string;
  teamLogo?: string;
  teamName?: string;
  minute?: string;
  timestamp: number;
}

const SUBS_STORAGE_KEY = 'correctsofa-alert-subs';
const SOUND_STORAGE_KEY = 'correctsofa-alert-sound';
const PRESET_STORAGE_KEY = 'correctsofa-sound-preset';
const CATS_STORAGE_KEY = 'correctsofa-alert-cats';
const INAPP_POPUP_STORAGE_KEY = 'correctsofa-inapp-popup';
const PHONE_PUSH_STORAGE_KEY = 'correctsofa-phone-push';
const FIRED_SOON_KEY = 'correctsofa-fired-soon';

let audioCtx: AudioContext | null = null;
let masterBus: AudioNode | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
    const compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-16, audioCtx.currentTime);
    compressor.knee.setValueAtTime(18, audioCtx.currentTime);
    compressor.ratio.setValueAtTime(6, audioCtx.currentTime);
    compressor.attack.setValueAtTime(0.004, audioCtx.currentTime);
    compressor.release.setValueAtTime(0.14, audioCtx.currentTime);
    const boost = audioCtx.createGain();
    boost.gain.setValueAtTime(1.85, audioCtx.currentTime);
    boost.connect(compressor);
    compressor.connect(audioCtx.destination);
    masterBus = boost;
  }
  return audioCtx;
}

function getAudioDest(ctx: AudioContext): AudioNode {
  return masterBus || ctx.destination;
}

export function primeAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch {
    // ignore
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  gainVal = 0.34,
  type: OscillatorType = 'triangle',
  endFreq?: number
) {
  const osc = ctx.createOscillator();
  const harmonic = ctx.createOscillator();
  const gain = ctx.createGain();
  const hGain = ctx.createGain();
  osc.type = type;
  harmonic.type = 'sine';
  const t0 = ctx.currentTime + startOffset;
  osc.frequency.setValueAtTime(freq, t0);
  harmonic.frequency.setValueAtTime(freq * 2, t0);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + duration);
    harmonic.frequency.exponentialRampToValueAtTime(Math.max(80, endFreq * 2), t0 + duration);
  }
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(Math.min(0.65, gainVal), t0 + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  hGain.gain.setValueAtTime(0.0001, t0);
  hGain.gain.exponentialRampToValueAtTime(Math.min(0.28, gainVal * 0.38), t0 + 0.015);
  hGain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration * 0.85);
  osc.connect(gain);
  harmonic.connect(hGain);
  gain.connect(getAudioDest(ctx));
  hGain.connect(getAudioDest(ctx));
  osc.start(t0);
  harmonic.start(t0);
  osc.stop(t0 + duration + 0.04);
  harmonic.stop(t0 + duration + 0.04);
}

function playCrowdNoise(ctx: AudioContext, startOffset: number, duration: number, peakGain = 0.14) {
  const sampleRate = ctx.sampleRate;
  const frameCount = Math.floor(sampleRate * duration);
  const buffer = ctx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(680, ctx.currentTime + startOffset);
  filter.frequency.linearRampToValueAtTime(1180, ctx.currentTime + startOffset + duration * 0.45);
  filter.frequency.linearRampToValueAtTime(520, ctx.currentTime + startOffset + duration);
  filter.Q.value = 1.1;

  const gain = ctx.createGain();
  const t0 = ctx.currentTime + startOffset;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(peakGain, t0 + Math.min(0.18, duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(getAudioDest(ctx));
  source.start(t0);
  source.stop(t0 + duration + 0.05);
}

function playWhistleBurst(ctx: AudioContext, startOffset: number, duration: number, freq = 2620, gainVal = 0.16) {
  // Subtle pea-whistle warble using FM oscillator
  const carrier = ctx.createOscillator();
  const lfo = ctx.createOscillator();
  const lfoGain = ctx.createGain();
  const amp = ctx.createGain();

  const t0 = ctx.currentTime + startOffset;
  carrier.type = 'sine';
  carrier.frequency.setValueAtTime(freq, t0);
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(34, t0);
  lfoGain.gain.setValueAtTime(115, t0);

  lfo.connect(lfoGain);
  lfoGain.connect(carrier.frequency);

  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(gainVal, t0 + 0.02);
  amp.gain.setValueAtTime(gainVal, Math.max(t0 + 0.03, t0 + duration - 0.04));
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  carrier.connect(amp);
  amp.connect(getAudioDest(ctx));
  carrier.start(t0);
  lfo.start(t0);
  carrier.stop(t0 + duration + 0.03);
  lfo.stop(t0 + duration + 0.03);
}

/** Play notification audio tailored to custom uploaded file OR event type & chosen preset */
export function playAlertSound(type: MatchAlertType, presetOverride?: SoundPresetId): void {
  const playBuiltIn = () => {
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const preset = presetOverride || loadSoundPreset();
      playPresetAudio(ctx, type, preset);
    } catch {
      // ignore audio restrictions
    }
  };

  if (typeof window === 'undefined') return;
  playCustomSoundIfSet(type)
    .then((played) => {
      if (!played) playBuiltIn();
    })
    .catch(() => playBuiltIn());
}

function playPresetAudio(ctx: AudioContext, type: MatchAlertType, preset: SoundPresetId): void {
  try {

    if (preset === 'stadium' && (type === 'goal' || type === 'penalty')) {
      // Rich stadium brass horn + crowd roar swell
      playTone(ctx, 196.0, 0.0, 0.55, 0.16, 'sawtooth');
      playTone(ctx, 246.94, 0.0, 0.55, 0.14, 'sawtooth');
      playTone(ctx, 293.66, 0.0, 0.55, 0.14, 'triangle');
      playTone(ctx, 293.66, 0.62, 0.55, 0.16, 'sawtooth');
      playCrowdNoise(ctx, 0.08, 1.15, 0.18);
      return;
    }

    if (preset === 'cheer' && (type === 'goal' || type === 'penalty')) {
      playCrowdNoise(ctx, 0.0, 1.25, 0.22);
      playTone(ctx, 523.25, 0.0, 0.16, 0.18, 'triangle');
      playTone(ctx, 659.25, 0.12, 0.16, 0.18, 'triangle');
      playTone(ctx, 783.99, 0.24, 0.36, 0.20, 'sine');
      return;
    }

    if (preset === 'pulse') {
      if (type === 'goal' || type === 'penalty') {
        playTone(ctx, 660, 0.0, 0.12, 0.16, 'sine');
        playTone(ctx, 880, 0.12, 0.22, 0.18, 'sine');
      } else {
        playTone(ctx, 540, 0.0, 0.16, 0.12, 'sine');
      }
      return;
    }

    // Referee Whistle mode OR Start/Finish whistle events
    if (preset === 'whistle' || type === 'kickoff' || type === 'secondhalf' || type === 'halftime' || type === 'fulltime') {
      if (type === 'fulltime') {
        playWhistleBurst(ctx, 0.0, 0.2, 2550, 0.09);
        playWhistleBurst(ctx, 0.26, 0.2, 2550, 0.09);
        playWhistleBurst(ctx, 0.54, 0.5, 2480, 0.11);
      } else if (type === 'halftime') {
        playWhistleBurst(ctx, 0.0, 0.24, 2600, 0.09);
        playWhistleBurst(ctx, 0.32, 0.38, 2460, 0.09);
      } else if (type === 'goal') {
        playWhistleBurst(ctx, 0.0, 0.16, 2750, 0.09);
        playTone(ctx, 587.33, 0.18, 0.18, 0.2, 'triangle');
        playTone(ctx, 880.0, 0.30, 0.34, 0.22, 'sine');
      } else {
        playWhistleBurst(ctx, 0.0, 0.28, 2680, 0.095);
      }
      return;
    }

    // Default: "Sofa Minimal" — Audity-inspired sleek, clean, non-intrusive acoustic signature
    switch (type) {
      case 'goal':
        playTone(ctx, 587.33, 0.0, 0.11, 0.18, 'sine');
        playTone(ctx, 880.0, 0.09, 0.15, 0.20, 'sine');
        playTone(ctx, 1174.66, 0.2, 0.38, 0.22, 'triangle');
        break;
      case 'penalty':
        playTone(ctx, 783.99, 0.0, 0.12, 0.18, 'triangle');
        playTone(ctx, 659.25, 0.14, 0.12, 0.16, 'triangle');
        playTone(ctx, 987.77, 0.28, 0.28, 0.20, 'sine');
        break;
      case 'redcard':
      case 'correction':
        playTone(ctx, 329.63, 0.0, 0.16, 0.22, 'triangle', 277.18);
        playTone(ctx, 261.63, 0.2, 0.26, 0.22, 'triangle', 220.0);
        break;
      case 'soon':
      default:
        playTone(ctx, 659.25, 0.0, 0.14, 0.13, 'sine');
        playTone(ctx, 880.0, 0.13, 0.26, 0.14, 'sine');
        break;
    }
  } catch {
    // ignore audio restrictions
  }
}

export function loadSubscribedMatchIds(): string[] {
  try {
    const raw = window.localStorage.getItem(SUBS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveSubscribedMatchIds(ids: string[]): void {
  try {
    window.localStorage.setItem(SUBS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore
  }
}

export function loadSoundEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function saveSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadSoundPreset(): SoundPresetId {
  try {
    const raw = window.localStorage.getItem(PRESET_STORAGE_KEY) as SoundPresetId | null;
    if (raw && SOUND_PRESETS.some((p) => p.id === raw)) return raw;
    return 'sofascore';
  } catch {
    return 'sofascore';
  }
}

export function saveSoundPreset(preset: SoundPresetId): void {
  try {
    window.localStorage.setItem(PRESET_STORAGE_KEY, preset);
  } catch {
    // ignore
  }
}

export function loadCategoryPrefs(): AlertCategoryPrefs {
  try {
    const raw = window.localStorage.getItem(CATS_STORAGE_KEY);
    if (!raw) return { scoreGoal: true, startFinish: true, info: true };
    const p = JSON.parse(raw);
    return {
      scoreGoal: p.scoreGoal !== false,
      startFinish: p.startFinish !== false,
      info: p.info !== false,
    };
  } catch {
    return { scoreGoal: true, startFinish: true, info: true };
  }
}

export function saveCategoryPrefs(prefs: AlertCategoryPrefs): void {
  try {
    window.localStorage.setItem(CATS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function loadInAppPopupEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(INAPP_POPUP_STORAGE_KEY);
    // Default OFF so inside-the-app floating message popups stay off unless turned on
    return raw === '1';
  } catch {
    return false;
  }
}

export function saveInAppPopupEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(INAPP_POPUP_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadPhonePushEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(PHONE_PUSH_STORAGE_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function savePhonePushEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(PHONE_PUSH_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function fireBrowserNotification(event: MatchAlertEvent): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  // Android Chrome / WebViews require ServiceWorkerRegistration.showNotification when SW is registered
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (reg && typeof reg.showNotification === 'function') {
          return reg.showNotification(event.title, {
            body: event.body,
            tag: event.id,
            icon: event.teamLogo || undefined,
          });
        }
        new Notification(event.title, {
          body: event.body,
          tag: event.id,
          icon: event.teamLogo || undefined,
        });
      })
      .catch(() => {
        try {
          new Notification(event.title, {
            body: event.body,
            tag: event.id,
            icon: event.teamLogo || undefined,
          });
        } catch {
          // ignore
        }
      });
    return;
  }

  try {
    new Notification(event.title, {
      body: event.body,
      tag: event.id,
      icon: event.teamLogo || undefined,
    });
  } catch {
    // ignore
  }
}

function isHalfTime(m: MatchItem): boolean {
  const detail = `${m.shortDetail} ${m.statusDetail} ${m.displayClock}`.toUpperCase();
  return m.state === 'in' && (detail.includes('HT') || detail.includes('HALF'));
}

function getFiredSoonSet(): Set<string> {
  try {
    const raw = window.sessionStorage.getItem(FIRED_SOON_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveFiredSoonSet(set: Set<string>): void {
  try {
    window.sessionStorage.setItem(FIRED_SOON_KEY, JSON.stringify(Array.from(set).slice(-120)));
  } catch {
    // ignore
  }
}

export function detectMatchAlerts(
  prevList: MatchItem[],
  nextList: MatchItem[],
  subscribedIds: string[]
): MatchAlertEvent[] {
  if (!subscribedIds.length) return [];
  const subSet = new Set(subscribedIds);
  const prevMap = new Map<string, MatchItem>();
  for (const m of prevList) prevMap.set(m.id, m);

  const events: MatchAlertEvent[] = [];
  const now = Date.now();
  const soonFired = getFiredSoonSet();
  let soonChanged = false;

  for (const next of nextList) {
    if (!subSet.has(next.id)) continue;
    const score = `${next.home.score} - ${next.away.score}`;
    const matchup = `${next.home.shortName} ${score} ${next.away.shortName}`;

    // Info: Starting soon (<= 15m)
    if (next.state === 'pre' && next.date) {
      const minsLeft = Math.round((new Date(next.date).getTime() - now) / 60_000);
      if (minsLeft > 0 && minsLeft <= 15 && !soonFired.has(next.id)) {
        soonFired.add(next.id);
        soonChanged = true;
        events.push({
          id: `${next.id}-soon`,
          matchId: next.id,
          type: 'soon',
          category: 'info',
          title: `${next.home.shortName} vs ${next.away.shortName}`,
          body: `Kickoff in ${minsLeft} min • ${next.leagueName}`,
          scoreLabel: `${minsLeft}m`,
          teamLogo: next.home.logo,
          minute: `${minsLeft}m`,
          timestamp: now,
        });
      }
    }

    const prev = prevMap.get(next.id);
    if (!prev) continue;

    // Start/Finish: Kickoff
    if (prev.state === 'pre' && next.state === 'in') {
      events.push({
        id: `${next.id}-kickoff`,
        matchId: next.id,
        type: 'kickoff',
        category: 'startFinish',
        title: `Kickoff • ${next.home.shortName} vs ${next.away.shortName}`,
        body: `${next.leagueName}`,
        scoreLabel: '0 - 0',
        teamLogo: next.home.logo,
        minute: "1'",
        timestamp: now,
      });
    }

    // Start/Finish: Half-Time
    if (!isHalfTime(prev) && isHalfTime(next)) {
      events.push({
        id: `${next.id}-ht`,
        matchId: next.id,
        type: 'halftime',
        category: 'startFinish',
        title: `HT ${matchup}`,
        body: 'Half-time',
        scoreLabel: score,
        minute: 'HT',
        timestamp: now,
      });
    }

    // Start/Finish: 2nd Half
    if ((isHalfTime(prev) && !isHalfTime(next) && next.state === 'in') || (prev.period === 1 && next.period === 2 && !isHalfTime(next))) {
      events.push({
        id: `${next.id}-2h`,
        matchId: next.id,
        type: 'secondhalf',
        category: 'startFinish',
        title: `2nd Half • ${matchup}`,
        body: 'Play resumed',
        scoreLabel: score,
        minute: next.displayClock || "46'",
        timestamp: now,
      });
    }

    // Score/Goal: Penalty
    const prevPenaltyIds = new Set(prev.incidents.filter((i) => i.isPenalty).map((i) => i.id));
    for (const inc of next.incidents) {
      if (inc.isPenalty && !prevPenaltyIds.has(inc.id)) {
        const team = inc.teamId === next.home.id ? next.home : inc.teamId === next.away.id ? next.away : null;
        events.push({
          id: `${next.id}-pen-${inc.id}`,
          matchId: next.id,
          type: 'penalty',
          category: 'scoreGoal',
          title: `PENALTY${team ? ` • ${team.shortName}` : ''}`,
          body: `${inc.playerName ? `${inc.playerName} • ` : ''}${matchup}`,
          scoreLabel: score,
          teamLogo: team?.logo,
          teamName: team?.shortName,
          minute: inc.minute || next.displayClock,
          timestamp: now,
        });
      }
    }

    // Info: Red Card
    const prevRedIds = new Set(prev.incidents.filter((i) => i.isRedCard).map((i) => i.id));
    for (const inc of next.incidents) {
      if (inc.isRedCard && !prevRedIds.has(inc.id)) {
        const team = inc.teamId === next.home.id ? next.home : inc.teamId === next.away.id ? next.away : null;
        events.push({
          id: `${next.id}-red-${inc.id}`,
          matchId: next.id,
          type: 'redcard',
          category: 'info',
          title: `RED CARD${team ? ` • ${team.shortName}` : ''}`,
          body: `${inc.playerName ? `${inc.playerName} • ` : ''}${matchup}`,
          scoreLabel: score,
          teamLogo: team?.logo,
          teamName: team?.shortName,
          minute: inc.minute || next.displayClock,
          timestamp: now,
        });
      }
    }

    // Score/Goal: Score Correction (home or away goal disallowed)
    if (prev.state === 'in' && next.state === 'in') {
      if (next.home.score < prev.home.score) {
        events.push({
          id: `${next.id}-corr-h-${next.home.score}-${next.away.score}-${Date.now()}`,
          matchId: next.id,
          type: 'correction',
          category: 'scoreGoal',
          title: `Score Correction • ${next.home.shortName}`,
          body: `Goal disallowed • ${next.home.shortName} ${score} ${next.away.shortName}`,
          scoreLabel: score,
          teamLogo: next.home.logo,
          teamName: next.home.shortName,
          minute: next.displayClock || '',
          timestamp: now,
        });
      }
      if (next.away.score < prev.away.score) {
        events.push({
          id: `${next.id}-corr-a-${next.home.score}-${next.away.score}-${Date.now()}`,
          matchId: next.id,
          type: 'correction',
          category: 'scoreGoal',
          title: `Score Correction • ${next.away.shortName}`,
          body: `Goal disallowed • ${next.home.shortName} ${score} ${next.away.shortName}`,
          scoreLabel: score,
          teamLogo: next.away.logo,
          teamName: next.away.shortName,
          minute: next.displayClock || '',
          timestamp: now,
        });
      }
    }

    // Score/Goal: Home Goal
    if (next.home.score > prev.home.score) {
      const latestGoal = [...next.incidents].reverse().find((i) => i.isGoal && i.teamId === next.home.id);
      events.push({
        id: `${next.id}-goal-h-${next.home.score}-${next.away.score}`,
        matchId: next.id,
        type: 'goal',
        category: 'scoreGoal',
        title: `GOAL! ${next.home.shortName}  ${score}`,
        body: `${latestGoal?.playerName ? `${latestGoal.playerName} ${latestGoal.minute || next.displayClock}` : matchup}`,
        scoreLabel: score,
        teamLogo: next.home.logo,
        teamName: next.home.shortName,
        minute: latestGoal?.minute || next.displayClock,
        timestamp: now,
      });
    }

    // Score/Goal: Away Goal
    if (next.away.score > prev.away.score) {
      const latestGoal = [...next.incidents].reverse().find((i) => i.isGoal && i.teamId === next.away.id);
      events.push({
        id: `${next.id}-goal-a-${next.home.score}-${next.away.score}`,
        matchId: next.id,
        type: 'goal',
        category: 'scoreGoal',
        title: `GOAL! ${next.away.shortName}  ${score}`,
        body: `${latestGoal?.playerName ? `${latestGoal.playerName} ${latestGoal.minute || next.displayClock}` : matchup}`,
        scoreLabel: score,
        teamLogo: next.away.logo,
        teamName: next.away.shortName,
        minute: latestGoal?.minute || next.displayClock,
        timestamp: now,
      });
    }

    // Start/Finish: Full-Time
    if (prev.state === 'in' && next.state === 'post') {
      events.push({
        id: `${next.id}-ft`,
        matchId: next.id,
        type: 'fulltime',
        category: 'startFinish',
        title: `FT ${matchup}`,
        body: next.leagueName,
        scoreLabel: score,
        minute: 'FT',
        timestamp: now,
      });
    }
  }

  if (soonChanged) saveFiredSoonSet(soonFired);
  return events;
}
