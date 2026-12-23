import { AppUser, SavedSlip } from '../types';
import { sha256AsciiHex } from './accessFallback';

const LOCAL_USERS_KEY = 'correctsofa-app-users-v1';
const ACTIVE_SESSION_KEY = 'correctsofa-app-session-v1';
const SLIPS_PREFIX = 'correctsofa-user-slips:';
const FAVS_PREFIX = 'correctsofa-user-favs:';

interface LocalUserRecord {
  id: string;
  username: string;
  usernameLower: string;
  sportyBetNumber: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

export interface AuthSession {
  user: AppUser;
  token: string;
}

export function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 9000
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(input, init);
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  return fetch(input, { ...init, signal: init.signal || controller.signal }).finally(() => {
    window.clearTimeout(timer);
  });
}

/**
 * Simple CORS GET without custom headers or cache directives (prevents CORS preflight
 * 403 rejections from strict WebViews/CDNs on site.api.espn.com) with XMLHttpRequest fallback.
 */
export async function simpleCorsJsonGet<T = Record<string, unknown>>(
  url: string,
  timeoutMs = 10000
): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : 0;
    try {
      const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
      const text = await res.text();
      if (res.ok) {
        const parsed = JSON.parse(text) as T;
        if (parsed && typeof parsed === 'object') {
          return { ok: true, status: res.status, data: parsed };
        }
      }
      return { ok: false, status: res.status, data: null };
    } finally {
      if (timer) window.clearTimeout(timer);
    }
  } catch {
    // Fallback to XMLHttpRequest for older Android WebViews where fetch/AbortController fails
    try {
      return await new Promise((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.timeout = timeoutMs;
        xhr.onload = () => {
          try {
            if (xhr.status >= 200 && xhr.status < 300 && xhr.responseText) {
              const parsed = JSON.parse(xhr.responseText) as T;
              if (parsed && typeof parsed === 'object') {
                resolve({ ok: true, status: xhr.status, data: parsed });
                return;
              }
            }
          } catch {
            // ignore parse error
          }
          resolve({ ok: false, status: xhr.status || 0, data: null });
        };
        xhr.onerror = () => resolve({ ok: false, status: 0, data: null });
        xhr.ontimeout = () => resolve({ ok: false, status: 0, data: null });
        xhr.send();
      });
    } catch {
      return { ok: false, status: 0, data: null };
    }
  }
}

export async function safeFetchJson<T = Record<string, unknown>>(
  input: RequestInfo | URL,
  init?: RequestInit,
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; isJson: boolean; data: T | null }> {
  try {
    const res = await fetchWithTimeout(
      input,
      {
        cache: 'no-store',
        credentials: 'same-origin',
        ...init,
      },
      timeoutMs
    );
    const raw = await res.text();
    try {
      const parsed = JSON.parse(raw) as T;
      if (parsed && typeof parsed === 'object') {
        return { ok: res.ok, status: res.status, isJson: true, data: parsed };
      }
      return { ok: false, status: res.status, isJson: false, data: null };
    } catch {
      return { ok: false, status: res.status, isJson: false, data: null };
    }
  } catch {
    return { ok: false, status: 0, isJson: false, data: null };
  }
}

function hashPassword(password: string, salt: string): string {
  let h = `CorrectSofa-Auth:${salt}:${password}`;
  for (let i = 0; i < 600; i++) {
    h = sha256AsciiHex(h);
  }
  return h;
}

function randomSalt(): string {
  try {
    const bytes = new Uint8Array(12);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
  }
}

function readLocalUsers(): LocalUserRecord[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalUsers(users: LocalUserRecord[]): void {
  try {
    window.localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
  } catch {
    // ignore storage quota errors
  }
}

export function saveAuthSession(session: AuthSession): void {
  try {
    window.localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

export function loadSavedAuthSession(): AuthSession | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (parsed?.user?.id && parsed?.user?.username) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearSavedAuthSession(): void {
  try {
    window.localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // ignore
  }
}

export function loadLocalSlips(userId: string): SavedSlip[] {
  try {
    const raw = window.localStorage.getItem(`${SLIPS_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalSlips(userId: string, slips: SavedSlip[]): void {
  try {
    window.localStorage.setItem(`${SLIPS_PREFIX}${userId}`, JSON.stringify(slips));
  } catch {
    // ignore
  }
}

export function loadLocalFavorites(userId?: string): string[] {
  const key = userId ? `${FAVS_PREFIX}${userId}` : `${FAVS_PREFIX}guest`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalFavorites(favorites: string[], userId?: string): void {
  const key = userId ? `${FAVS_PREFIX}${userId}` : `${FAVS_PREFIX}guest`;
  try {
    window.localStorage.setItem(key, JSON.stringify(favorites));
  } catch {
    // ignore
  }
}

function normalizePhone(raw: string): string {
  return raw.replace(/[\s\-()]/g, '').trim();
}

export async function appControlledSignup(
  username: string,
  sportyBetNumber: string,
  password: string
): Promise<AuthSession> {
  const cleanUser = username.trim();
  const cleanPhone = normalizePhone(sportyBetNumber);

  // Try syncing to backend API if reachable, but never fail if proxy/APK returns HTML
  const serverRes = await safeFetchJson<{ user?: AppUser; token?: string; error?: string }>('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: cleanUser, sportyBetNumber: cleanPhone, password }),
  });

  if (serverRes.isJson) {
    if (!serverRes.ok || !serverRes.data?.user || !serverRes.data?.token) {
      throw new Error(serverRes.data?.error || 'Could not create account.');
    }
    const session: AuthSession = { user: serverRes.data.user, token: serverRes.data.token };
    // Mirror record locally so login still works even if backend is later unreachable
    const existing = readLocalUsers().filter((u) => u.usernameLower !== cleanUser.toLowerCase());
    const salt = randomSalt();
    existing.push({
      id: session.user.id,
      username: session.user.username,
      usernameLower: session.user.username.toLowerCase(),
      sportyBetNumber: session.user.sportyBetNumber,
      salt,
      passwordHash: hashPassword(password, salt),
      createdAt: session.user.createdAt,
    });
    writeLocalUsers(existing);
    saveAuthSession(session);
    return session;
  }

  // App-controlled local account creation (when running in APK / proxy-blocked / offline mode)
  const users = readLocalUsers();
  const userLower = cleanUser.toLowerCase();
  if (users.some((u) => u.usernameLower === userLower)) {
    throw new Error('That username is already registered on this device.');
  }
  if (users.some((u) => u.sportyBetNumber === cleanPhone)) {
    throw new Error('That SportyBet number is already registered on this device.');
  }

  const salt = randomSalt();
  const nowIso = new Date().toISOString();
  const id = `cs_${Date.now().toString(36)}_${randomSalt().slice(0, 8)}`;
  const record: LocalUserRecord = {
    id,
    username: cleanUser,
    usernameLower: userLower,
    sportyBetNumber: cleanPhone,
    salt,
    passwordHash: hashPassword(password, salt),
    createdAt: nowIso,
  };
  writeLocalUsers([...users, record]);

  const user: AppUser = {
    id: record.id,
    username: record.username,
    sportyBetNumber: record.sportyBetNumber,
    authProvider: 'sportybet',
    createdAt: record.createdAt,
  };
  const session: AuthSession = { user, token: `local-auth:${id}` };
  saveAuthSession(session);
  return session;
}

export async function appControlledLogin(identifier: string, password: string): Promise<AuthSession> {
  const cleanIdent = identifier.trim();
  const cleanPhone = normalizePhone(cleanIdent);

  // Check local records first if it's a device-created account, or try server if reachable
  const serverRes = await safeFetchJson<{ user?: AppUser; token?: string; error?: string }>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: cleanIdent, password }),
  });

  if (serverRes.isJson && serverRes.ok && serverRes.data?.user && serverRes.data?.token) {
    const session: AuthSession = { user: serverRes.data.user, token: serverRes.data.token };
    saveAuthSession(session);
    return session;
  }

  // Fallback to local app-controlled user store
  const users = readLocalUsers();
  const lower = cleanIdent.toLowerCase();
  const match = users.find(
    (u) => u.usernameLower === lower || u.sportyBetNumber === cleanPhone
  );

  if (match && hashPassword(password, match.salt) === match.passwordHash) {
    const session: AuthSession = {
      user: {
        id: match.id,
        username: match.username,
        sportyBetNumber: match.sportyBetNumber,
        authProvider: 'sportybet',
        createdAt: match.createdAt,
      },
      token: `local-auth:${match.id}`,
    };
    saveAuthSession(session);
    return session;
  }

  if (serverRes.isJson && !serverRes.ok) {
    throw new Error(serverRes.data?.error || 'Invalid login details.');
  }

  throw new Error('Incorrect username/SportyBet number or password.');
}
