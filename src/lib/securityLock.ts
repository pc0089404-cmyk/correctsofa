const LOCK_CONFIG_KEY = 'correctsofa-security-lock-v1';
const LOCK_ATTEMPTS_KEY = 'correctsofa-security-attempts-v1';
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes

export interface SecurityLockConfig {
  pinHash?: string;
  pinSalt?: string;
  passwordHash?: string;
  passwordSalt?: string;
  fingerprintMode?: 'device' | 'inapp';
  fingerprintCredentialId?: string;
  fingerprintHoldTargetMs?: number;
  faceMode?: 'device' | 'inapp';
  faceCredentialId?: string;
  faceTemplate?: number[]; // Lightweight local brightness grid (never uploaded!)
  updatedAt?: number;
}

export interface LockAttemptsState {
  failedCount: number;
  lockedUntil: number | null;
}

export interface DeviceBiometricSupport {
  webAuthnSupported: boolean;
  platformAuthenticatorAvailable: boolean;
  inIframe: boolean;
  isLikelyFaceDevice: boolean;
  isLikelyFingerprintDevice: boolean;
  hint: string;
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
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SecurityLockConfig) : {};
  } catch {
    return {};
  }
}

export function saveSecurityConfig(cfg: SecurityLockConfig): void {
  try {
    window.localStorage.setItem(LOCK_CONFIG_KEY, JSON.stringify({ ...cfg, updatedAt: Date.now() }));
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
  const hasRealFingerprint = c.fingerprintMode === 'device' && Boolean(c.fingerprintCredentialId);
  const hasRealFace =
    (c.faceMode === 'device' && Boolean(c.faceCredentialId)) ||
    (c.faceMode === 'inapp' && Boolean(c.faceTemplate && c.faceTemplate.length > 0));
  return Boolean(c.pinHash || c.passwordHash || hasRealFingerprint || hasRealFace);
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

export async function detectDeviceBiometrics(): Promise<DeviceBiometricSupport> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  let inIframe = false;
  try {
    inIframe = typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    inIframe = true;
  }

  const webAuthnSupported =
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.credentials && navigator.credentials.create);

  let platformAuthenticatorAvailable = false;
  try {
    if (webAuthnSupported) {
      platformAuthenticatorAvailable =
        await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
  } catch {
    platformAuthenticatorAvailable = false;
  }

  let hint = '';
  if (inIframe) {
    hint = 'Preview window blocks built-in Face ID/Fingerprint. Open in your phone browser for your real phone sensor, or use PIN, Password, or Face ID.';
  } else if (!platformAuthenticatorAvailable) {
    hint = isAndroid
      ? 'This browser/WebView did not expose built-in Face/Fingerprint unlock. Open directly in Chrome over HTTPS to use your real phone sensor, or use PIN/Password.'
      : isIOS
        ? 'Native Face ID/Touch ID is unavailable in this view. Open directly in Safari over HTTPS to use your real phone sensor, or use PIN/Password.'
        : 'Built-in phone biometrics were not detected here. Use a 4-digit PIN or Password for real protection.';
  } else {
    hint = 'Phone biometrics supported! Tap Face ID or Fingerprint to use your phone’s real built-in sensor.';
  }

  // Android phones can have Face ID/Unlock too — never restrict Face ID to iOS only!
  return {
    webAuthnSupported,
    platformAuthenticatorAvailable,
    inIframe,
    isLikelyFaceDevice: platformAuthenticatorAvailable,
    isLikelyFingerprintDevice: platformAuthenticatorAvailable,
    hint,
  };
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let str = '';
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuffer(b64url: string): ArrayBuffer {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
  const bin = atob(b64 + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export async function enrollDeviceWebAuthn(label: 'Fingerprint' | 'Face ID'): Promise<string> {
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const userId = new Uint8Array(16);
  crypto.getRandomValues(userId);

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: 'CorrectSofa App Lock' },
      user: {
        id: userId,
        name: `correctsofa-${label.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`,
        displayName: `CorrectSofa ${label}`,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;

  if (!credential) throw new Error(`${label} enrollment was cancelled.`);
  return bufferToBase64Url(credential.rawId);
}

export async function verifyDeviceWebAuthn(credentialIdB64: string): Promise<boolean> {
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [
        {
          id: base64UrlToBuffer(credentialIdB64),
          type: 'public-key',
        },
      ],
      userVerification: 'required',
      timeout: 60_000,
    },
  });
  return Boolean(assertion);
}

/** Captures a privacy-safe 8x8 grayscale luminance vector from a video element strictly on-device */
export function captureLocalFaceTemplate(video: HTMLVideoElement): number[] | null {
  try {
    const w = 8;
    const h = 8;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx || !video.videoWidth || !video.videoHeight) return null;

    const side = Math.min(video.videoWidth, video.videoHeight) * 0.65;
    const sx = (video.videoWidth - side) / 2;
    const sy = (video.videoHeight - side) / 2;
    ctx.drawImage(video, sx, sy, side, side, 0, 0, w, h);

    const img = ctx.getImageData(0, 0, w, h).data;
    const vec: number[] = [];
    let mean = 0;
    for (let i = 0; i < img.length; i += 4) {
      const lum = 0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2];
      vec.push(lum);
      mean += lum;
    }
    mean /= vec.length || 1;
    let normSq = 0;
    const centered = vec.map((v) => {
      const d = v - mean;
      normSq += d * d;
      return d;
    });
    const norm = Math.sqrt(normSq) || 1;
    return centered.map((d) => Number((d / norm).toFixed(4)));
  } catch {
    return null;
  }
}

export function compareFaceTemplates(enrolled: number[], candidate: number[]): number {
  if (enrolled.length !== candidate.length || enrolled.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < enrolled.length; i++) dot += enrolled[i] * candidate[i];
  return dot; // cosine similarity in [-1, 1]
}
