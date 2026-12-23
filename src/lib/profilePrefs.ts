export type AppThemeMode = 'dark' | 'light';

export interface PersonalProfilePrefs {
  displayName: string;
  avatarDataUrl: string | null;
  bio: string;
}

const THEME_STORAGE_KEY = 'correctsofa-theme';
const PROFILE_PREFS_KEY = 'correctsofa-profile-prefs';

export function loadThemeMode(): AppThemeMode {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return raw === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function saveThemeMode(mode: AppThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
  applyThemeMode(mode);
}

export function applyThemeMode(mode: AppThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (mode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export function loadPersonalProfile(): PersonalProfilePrefs {
  try {
    const raw = window.localStorage.getItem(PROFILE_PREFS_KEY);
    if (!raw) return { displayName: '', avatarDataUrl: null, bio: '' };
    const parsed = JSON.parse(raw) as Partial<PersonalProfilePrefs>;
    return {
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName.slice(0, 48) : '',
      avatarDataUrl:
        typeof parsed.avatarDataUrl === 'string' && parsed.avatarDataUrl.startsWith('data:image/')
          ? parsed.avatarDataUrl
          : null,
      bio: typeof parsed.bio === 'string' ? parsed.bio.slice(0, 120) : '',
    };
  } catch {
    return { displayName: '', avatarDataUrl: null, bio: '' };
  }
}

export function savePersonalProfile(prefs: PersonalProfilePrefs): void {
  try {
    window.localStorage.setItem(PROFILE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

export async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, WebP).');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image is too large. Please pick a photo under 10 MB.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode photo.'));
      img.onload = () => {
        const max = 256;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function clearPersonalProfile(): void {
  try {
    window.localStorage.removeItem(PROFILE_PREFS_KEY);
    window.localStorage.removeItem(THEME_STORAGE_KEY);
  } catch {
    // ignore
  }
}
