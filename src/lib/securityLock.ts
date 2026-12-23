const LOCK_CONFIG_KEY = 'correctsofa-security-lock-v1';
const LOCK_ATTEMPTS_KEY = 'correctsofa-security-attempts-v1';
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes

export interface SecurityLockConfig {
  pinHash?: string;
  pinSalt?: string;
  passwordHash?: string;
  passwordSalt?: string;
  updatedAt?: number;
}

export interface LockAttemptsState {
  failedCount: number;
  lockedUntil: number | null;
}

function randomSaltHex(): string {
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashSecret(secret: string): Promise<{ hash: string; salt: string }> {
  const salt = randomSaltHex();
  const hash = await sha256Hex(`${salt}:${secret}`);
  return { hash, salt };
}

export async function verifySecret(secret: string, hash?: string, salt?: string): Promise<boolean> {
  if (!hash || !salt) return false;
  const computed = await sha256Hex(`${salt}:${secret}`);
  return computed === hash;
}

export function loadSecurityConfig(): SecurityLockConfig {
  try {
    const raw = window.localStorage.getItem(LOCK_CONFIG_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      pinHash: typeof parsed.pinHash === 'string' ? parsed.pinHash : undefined,
      pinSalt: typeof parsed.pinSalt === 'string' ? parsed.pinSalt : undefined,
      passwordHash: typeof parsed.passwordHash === 'string' ? parsed.passwordHash : undefined,
      passwordSalt: typeof parsed.passwordSalt === 'string' ? parsed.passwordSalt : undefined,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : undefined,
    };
  } catch {
    return {};
  }
}

export function saveSecurityConfig(cfg: SecurityLockConfig): void {
  try {
    const clean: SecurityLockConfig = {
      pinHash: cfg.pinHash,
      pinSalt: cfg.pinSalt,
      passwordHash: cfg.passwordHash,
      passwordSalt: cfg.passwordSalt,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(LOCK_CONFIG_KEY, JSON.stringify(clean));
  } catch {
    // ignore
  }
}

export function clearSecurityConfig(): void {
  try {
    window.localStorage.removeItem(LOCK_CONFIG_KEY);
    window.localStorage.removeItem(LOCK_ATTEMPTS_KEY);
  } catch {
    // ignore
  }
}

export function hasAnySecurityLock(cfg?: SecurityLockConfig): boolean {
  const c = cfg || loadSecurityConfig();
  return Boolean(c.pinHash || c.passwordHash);
}

export function loadAttemptsState(): LockAttemptsState {
  try {
    const raw = window.localStorage.getItem(LOCK_ATTEMPTS_KEY);
    if (!raw) return { failedCount: 0, lockedUntil: null };
    const parsed = JSON.parse(raw) as Partial<LockAttemptsState>;
    const lockedUntil = typeof parsed.lockedUntil === 'number' ? parsed.lockedUntil : null;
    if (lockedUntil && Date.now() >= lockedUntil) {
      return { failedCount: 0, lockedUntil: null };
    }
    return {
      failedCount: typeof parsed.failedCount === 'number' ? parsed.failedCount : 0,
      lockedUntil,
    };
  } catch {
    return { failedCount: 0, lockedUntil: null };
  }
}

export function recordFailedAttempt(): LockAttemptsState {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([150, 70, 150, 70, 220]);
    }
  } catch {
    // ignore vibration error
  }
  const cur = loadAttemptsState();
  const nextCount = cur.failedCount + 1;
  const next: LockAttemptsState =
    nextCount >= MAX_ATTEMPTS
      ? { failedCount: nextCount, lockedUntil: Date.now() + LOCKOUT_MS }
      : { failedCount: nextCount, lockedUntil: null };
  try {
    window.localStorage.setItem(LOCK_ATTEMPTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function resetAttemptsState(): void {
  try {
    window.localStorage.removeItem(LOCK_ATTEMPTS_KEY);
  } catch {
    // ignore
  }
}

export function triggerSuccessVibration(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(45);
    }
  } catch {
    // ignore
  }
}
