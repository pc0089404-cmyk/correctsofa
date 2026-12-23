import type { MatchAlertType } from './notifications';

const DB_NAME = 'correctsofa-custom-sounds';
const STORE_NAME = 'sounds';
const DB_VERSION = 1;
const META_KEY = 'correctsofa-custom-sounds-meta';

export interface CustomSoundMeta {
  fileName: string;
  mimeType: string;
  size: number;
  updatedAt: number;
}

export type CustomSoundMap = Partial<Record<MatchAlertType, CustomSoundMeta>>;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function loadCustomSoundMeta(): CustomSoundMap {
  try {
    const raw = window.localStorage.getItem(META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as CustomSoundMap) : {};
  } catch {
    return {};
  }
}

function saveCustomSoundMeta(map: CustomSoundMap): void {
  try {
    window.localStorage.setItem(META_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export async function saveCustomSoundFile(type: MatchAlertType, file: File): Promise<CustomSoundMeta> {
  if (!file.type.startsWith('audio/') && !/\.(mp3|wav|ogg|m4a|aac|webm)$/i.test(file.name)) {
    throw new Error('Please choose a valid audio file (MP3, WAV, M4A, OGG).');
  }
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('Audio file is too large. Please keep it under 4 MB.');
  }

  const buffer = await file.arrayBuffer();
  const db = await openDb();
  if (!db) throw new Error('Audio storage is not supported on this browser.');

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put({ buffer, mimeType: file.type || 'audio/mpeg', fileName: file.name }, type);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(new Error('Could not save sound file.'));
  });

  const meta: CustomSoundMeta = {
    fileName: file.name.slice(0, 60),
    mimeType: file.type || 'audio/mpeg',
    size: file.size,
    updatedAt: Date.now(),
  };
  const map = loadCustomSoundMeta();
  map[type] = meta;
  saveCustomSoundMeta(map);
  return meta;
}

export async function removeCustomSoundFile(type: MatchAlertType): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(type);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
  const map = loadCustomSoundMeta();
  delete map[type];
  saveCustomSoundMeta(map);
}

export async function clearAllCustomSounds(): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
  try {
    window.localStorage.removeItem(META_KEY);
  } catch {
    // ignore
  }
}

export async function playCustomSoundIfSet(type: MatchAlertType): Promise<boolean> {
  try {
    const meta = loadCustomSoundMeta()[type];
    if (!meta) return false;
    const db = await openDb();
    if (!db) return false;

    const record = await new Promise<{ buffer: ArrayBuffer; mimeType: string } | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(type);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    if (!record?.buffer) return false;

    const blob = new Blob([record.buffer], { type: record.mimeType || 'audio/mpeg' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = 0.9;
    audio.onended = () => URL.revokeObjectURL(url);
    audio.onerror = () => URL.revokeObjectURL(url);
    await audio.play();
    return true;
  } catch {
    return false;
  }
}
