export interface BurnAudioOptions {
  seed: number;
  lowMotion?: boolean;
}

export interface BurnAudioHandle {
  setProgress: (progress: number) => void;
  setPaused: (paused: boolean) => void;
  dispose: () => void;
}

const PAPER_BURN_AUDIO_SRC = '/sounds/paper-burn.mp3';
const BASE_BURN_VOLUME = 0.36;

const NOOP_AUDIO: BurnAudioHandle = {
  setProgress: () => {},
  setPaused: () => {},
  dispose: () => {},
};

/**
 * Computes a smooth, subtle gain envelope for the paper burn lifecycle:
 * - 0..0.07: gentle ignition fade-in
 * - 0.07..0.72: steady subtle paper-burning crackle
 * - 0.72..0.90: smooth fade-out as final ash clears
 * - >= 0.90: silent (0)
 */
export function computeBurnAudioEnvelope(progress: number): number {
  const p = Math.max(0, Math.min(1, progress));
  if (p <= 0 || p >= 0.9) {
    return 0;
  }
  if (p < 0.07) {
    const k = p / 0.07;
    return k * k * (3 - 2 * k);
  }
  if (p <= 0.72) {
    return 1;
  }
  const k = (p - 0.72) / 0.18;
  return Math.max(0, 1 - k * k * (3 - 2 * k));
}

function getAudioConstructor(): typeof Audio | null {
  const g = globalThis as typeof globalThis & {
    Audio?: typeof Audio;
  };
  return typeof g.Audio === 'function' ? g.Audio : null;
}

export function createBurnAudioEngine(
  options: BurnAudioOptions
): BurnAudioHandle {
  const { lowMotion = false } = options;
  if (lowMotion) {
    return NOOP_AUDIO;
  }

  const AudioCtor = getAudioConstructor();
  if (!AudioCtor) {
    return NOOP_AUDIO;
  }

  let el: HTMLAudioElement;
  try {
    el = new AudioCtor(PAPER_BURN_AUDIO_SRC);
  } catch {
    return NOOP_AUDIO;
  }

  let disposed = false;
  let paused = false;
  let started = false;
  let lastProgress = 0;

  el.preload = 'auto';
  el.loop = false;
  el.volume = 0;

  const safePlay = () => {
    if (disposed || paused) {
      return;
    }
    try {
      const maybePromise = el.play();
      if (maybePromise && typeof maybePromise.catch === 'function') {
        void maybePromise.catch(() => {});
      }
    } catch {
      // Ignore autoplay / environment restrictions
    }
  };

  const setProgress = (progress: number) => {
    if (disposed || paused) {
      return;
    }
    lastProgress = progress;
    const env = computeBurnAudioEnvelope(progress);
    const nextVol = Math.max(0, Math.min(1, BASE_BURN_VOLUME * env));
    el.volume = nextVol;

    if (!started && progress > 0 && progress < 0.9) {
      started = true;
      safePlay();
    } else if (progress >= 0.9 && !el.paused) {
      el.volume = 0;
      try {
        el.pause();
      } catch {
        // Ignore cleanup errors
      }
    }
  };

  const setPaused = (nextPaused: boolean) => {
    if (disposed || paused === nextPaused) {
      return;
    }
    paused = nextPaused;
    if (paused) {
      try {
        el.pause();
      } catch {
        // Ignore pause errors
      }
    } else if (lastProgress < 0.9) {
      setProgress(lastProgress);
      safePlay();
    }
  };

  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    try {
      el.volume = 0;
      el.pause();
      el.removeAttribute('src');
      el.load();
    } catch {
      // Ignore cleanup errors
    }
  };

  return {
    setProgress,
    setPaused,
    dispose,
  };
}
