const ACCESS_TOKEN_KEY = 'correctsofa-access-token';
const ACCESS_COOKIE_NAME = 'correctsofa_access_token';
const ACCESS_EXP_KEY = 'correctsofa-access-exp';
const ACCESS_EXP_COOKIE_NAME = 'correctsofa_access_exp';
const LAST_ACTIVE_KEY = 'correctsofa-last-active-at';
const LAST_ACTIVE_COOKIE_NAME = 'correctsofa_last_active';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;
export const INACTIVITY_EXPIRY_MS = 3 * 24 * 60 * 60 * 1000; // 3 days (72 hours)

function readCookie(name: string): string {
  if (typeof document === 'undefined' || !document.cookie) return '';
  const prefix = `${name}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return trimmed.slice(prefix.length);
      }
    }
  }
  return '';
}

function writeCookie(name: string, value: string, maxAgeSeconds: number): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const proto = window.location.protocol;
  if (proto !== 'http:' && proto !== 'https:') return;
  const secureAttr = proto === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${maxAgeSeconds}; path=/; SameSite=Lax${secureAttr}`;
}

export function loadLastActiveAt(): number | null {
  let raw = '';
  try {
    raw = window.localStorage.getItem(LAST_ACTIVE_KEY) || '';
  } catch {
    raw = '';
  }
  if (!raw) {
    try {
      raw = window.sessionStorage.getItem(LAST_ACTIVE_KEY) || '';
    } catch {
      raw = '';
    }
  }
  if (!raw) {
    raw = readCookie(LAST_ACTIVE_COOKIE_NAME);
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function touchLastActive(): void {
  const now = String(Date.now());
  try {
    window.localStorage.setItem(LAST_ACTIVE_KEY, now);
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.setItem(LAST_ACTIVE_KEY, now);
  } catch {
    // ignore
  }
  writeCookie(LAST_ACTIVE_COOKIE_NAME, now, ONE_YEAR_SECONDS);
}

export function hasExceededInactivityWindow(): boolean {
  const last = loadLastActiveAt();
  if (!last) return false;
  return Date.now() - last > INACTIVITY_EXPIRY_MS;
}

export function loadSavedAccessToken(): string {
  let token = '';
  try {
    token = window.localStorage.getItem(ACCESS_TOKEN_KEY) || '';
  } catch {
    token = '';
  }

  if (!token) {
    try {
      token = window.sessionStorage.getItem(ACCESS_TOKEN_KEY) || '';
    } catch {
      token = '';
    }
  }

  if (!token) {
    token = readCookie(ACCESS_COOKIE_NAME);
  }

  if (token) {
    saveAccessToken(token);
  }

  return token;
}

export function saveAccessToken(token: string): void {
  if (!token) return;
  try {
    window.localStorage.setItem(ACCESS_TOKEN_KEY, token);
  } catch {
    // WebView may have DOM storage disabled
  }
  try {
    window.sessionStorage.setItem(ACCESS_TOKEN_KEY, token);
  } catch {
    // ignore
  }
  writeCookie(ACCESS_COOKIE_NAME, token, ONE_YEAR_SECONDS);
}

export function loadAccessExpiry(): number | null {
  let raw = '';
  try {
    raw = window.localStorage.getItem(ACCESS_EXP_KEY) || '';
  } catch {
    raw = '';
  }
  if (!raw) {
    try {
      raw = window.sessionStorage.getItem(ACCESS_EXP_KEY) || '';
    } catch {
      raw = '';
    }
  }
  if (!raw) {
    raw = readCookie(ACCESS_EXP_COOKIE_NAME);
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function saveAccessExpiry(expiresAt: number | null): void {
  if (expiresAt === null) {
    clearAccessExpiry();
    return;
  }
  const str = String(expiresAt);
  try {
    window.localStorage.setItem(ACCESS_EXP_KEY, str);
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.setItem(ACCESS_EXP_KEY, str);
  } catch {
    // ignore
  }
  writeCookie(ACCESS_EXP_COOKIE_NAME, str, ONE_YEAR_SECONDS);
}

export function clearAccessExpiry(): void {
  try {
    window.localStorage.removeItem(ACCESS_EXP_KEY);
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.removeItem(ACCESS_EXP_KEY);
  } catch {
    // ignore
  }
  writeCookie(ACCESS_EXP_COOKIE_NAME, '', 0);
}

export function clearSavedAccessToken(): void {
  try {
    window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  } catch {
    // ignore
  }
  writeCookie(ACCESS_COOKIE_NAME, '', 0);
  clearAccessExpiry();
}
