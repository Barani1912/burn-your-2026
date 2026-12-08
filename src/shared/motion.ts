import { useCallback, useEffect, useState } from 'react';
import { loadSettings, saveSettings } from './settings';
import type { AppSettings } from './types';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export function getSystemPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export function subscribeSystemPrefersReducedMotion(
  onChange: (prefersReduced: boolean) => void
): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }

  const mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY);
  const handleChange = (event: MediaQueryListEvent) => {
    onChange(event.matches);
  };

  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }

  // Legacy Safari fallback
  const legacyQuery = mediaQuery as MediaQueryList & {
    addListener?: (listener: (event: MediaQueryListEvent) => void) => void;
    removeListener?: (listener: (event: MediaQueryListEvent) => void) => void;
  };
  if (typeof legacyQuery.addListener === 'function') {
    legacyQuery.addListener(handleChange);
    return () => {
      legacyQuery.removeListener?.(handleChange);
    };
  }

  return () => {};
}

export function resolveLowMotion(
  settings: AppSettings,
  systemPrefersReducedMotion: boolean
): boolean {
  return settings.lowMotionOverride ?? systemPrefersReducedMotion;
}

export function useLowMotionPreference(): {
  lowMotion: boolean;
  lowMotionOverride: boolean | null;
  systemPrefersReducedMotion: boolean;
  toggleLowMotion: () => void;
} {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [systemPrefersReducedMotion, setSystemPrefersReducedMotion] =
    useState<boolean>(() => getSystemPrefersReducedMotion());

  useEffect(() => {
    setSystemPrefersReducedMotion(getSystemPrefersReducedMotion());
    return subscribeSystemPrefersReducedMotion((prefersReduced) => {
      setSystemPrefersReducedMotion(prefersReduced);
    });
  }, []);

  const lowMotion = systemPrefersReducedMotion;

  const toggleLowMotion = useCallback(() => {
    setSettings((prev) => {
      const currentEffective = prev.lowMotionOverride ?? systemPrefersReducedMotion;
      const next: AppSettings = {
        lowMotionOverride: !currentEffective,
      };
      saveSettings(next);
      return next;
    });
  }, [systemPrefersReducedMotion]);

  return {
    lowMotion,
    lowMotionOverride: settings.lowMotionOverride,
    systemPrefersReducedMotion,
    toggleLowMotion,
  };
}
