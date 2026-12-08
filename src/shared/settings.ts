import type { AppSettings } from './types';

export const SETTINGS_STORAGE_KEY = 'burn2026:settings:v1';

export const DEFAULT_SETTINGS: Readonly<AppSettings> = Object.freeze({
  lowMotionOverride: null,
});

export function isValidAppSettings(value: unknown): value is AppSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    candidate.lowMotionOverride === null ||
    typeof candidate.lowMotionOverride === 'boolean'
  );
}

export function loadSettings(): AppSettings {
  try {
    if (typeof window === 'undefined' || !('localStorage' in window)) {
      return { ...DEFAULT_SETTINGS };
    }
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isValidAppSettings(parsed)) {
      return { ...DEFAULT_SETTINGS };
    }
    return {
      lowMotionOverride: parsed.lowMotionOverride,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    if (typeof window === 'undefined' || !('localStorage' in window)) {
      return;
    }
    const sanitized: AppSettings = {
      lowMotionOverride:
        typeof settings.lowMotionOverride === 'boolean'
          ? settings.lowMotionOverride
          : null,
    };
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify(sanitized)
    );
  } catch {
    // Ignore storage quota, private-mode, or security errors silently.
  }
}
