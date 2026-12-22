const FALLBACK_REMOTE_API_BASE = 'https://ais-pre-nq2mlfc3ervgcuragwmu6g-395972149360.europe-west2.run.app';

const CONFIGURED_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

function isHostedRunAppOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.endsWith('.run.app');
}

function isStandaloneApkOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const { protocol, hostname, port } = window.location;
  if (protocol === 'file:' || protocol === 'capacitor:' || protocol === 'ionic:' || protocol === 'app:') {
    return true;
  }
  if (hostname === 'appassets.androidplatform.net') {
    return true;
  }
  if ((hostname === 'localhost' || hostname === '127.0.0.1') && !port) {
    return true;
  }
  return false;
}

export function resolveRemoteApiBase(): string {
  return CONFIGURED_API_BASE || FALLBACK_REMOTE_API_BASE;
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return fetch(path, init);
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const remoteBase = resolveRemoteApiBase();

  if (CONFIGURED_API_BASE || isStandaloneApkOrigin()) {
    return fetch(`${remoteBase}${normalizedPath}`, init);
  }

  try {
    const localRes = await fetch(normalizedPath, init);
    if (!isHostedRunAppOrigin()) {
      const contentType = localRes.headers.get('content-type') || '';
      const looksLikeStaticFallback = localRes.status === 404 || contentType.includes('text/html');
      if (looksLikeStaticFallback) {
        return fetch(`${remoteBase}${normalizedPath}`, init);
      }
    }
    return localRes;
  } catch (err) {
    if (!isHostedRunAppOrigin() && typeof window !== 'undefined' && window.location.hostname === 'localhost') {
      return fetch(`${remoteBase}${normalizedPath}`, init);
    }
    throw err;
  }
}
