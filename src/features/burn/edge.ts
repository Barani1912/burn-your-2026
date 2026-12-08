export const PAPER_W = 400;
export const PAPER_H = 520;
export const EDGE_SAMPLES = 60;
export const BURN_DURATION_MS = 3000;
export const LOW_MOTION_DURATION_MS = 400;

export interface EdgePoint {
  x: number;
  y: number;
}

/**
 * Deterministic 32-bit PRNG (mulberry32).
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates deterministic, smoothed noise values strictly in [-1, 1].
 */
export function createEdgeNoise(
  seed: number,
  samples: number = EDGE_SAMPLES,
): Float32Array {
  const count = Math.max(0, Math.floor(samples));
  const noise = new Float32Array(count);
  if (count === 0) {
    return noise;
  }

  const rng = createSeededRng(seed);
  const raw = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    raw[i] = rng() * 2 - 1;
  }

  // Smooth neighboring samples slightly for organic paper-tear contours
  // while keeping every element strictly within [-1, 1].
  for (let i = 0; i < count; i += 1) {
    const prev = raw[i > 0 ? i - 1 : i];
    const curr = raw[i];
    const next = raw[i + 1 < count ? i + 1 : i];
    const blended = prev * 0.25 + curr * 0.5 + next * 0.25;
    noise[i] = Math.max(-1, Math.min(1, blended));
  }

  return noise;
}

/**
 * Computes the moving bottom-to-top burn boundary across the paper width.
 * - At t <= 0: all points sit exactly at y === height (full paper intact).
 * - At t >= 1: all points sit at y <= 0 (paper completely dissolved).
 * - Between 0 < t < 1: smooth easing + organic sine waves + seeded noise.
 */
export function computeBurnEdge(
  t: number,
  noise: ArrayLike<number>,
  width: number = PAPER_W,
  height: number = PAPER_H,
): EdgePoint[] {
  const clampedT = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  const noiseLen = noise.length;
  const count = noiseLen > 1 ? noiseLen : EDGE_SAMPLES;
  const points: EdgePoint[] = new Array(count);

  if (clampedT <= 0) {
    for (let i = 0; i < count; i += 1) {
      const x = count > 1 ? (i / (count - 1)) * width : 0;
      points[i] = { x, y: height };
    }
    return points;
  }

  if (clampedT >= 1) {
    for (let i = 0; i < count; i += 1) {
      const x = count > 1 ? (i / (count - 1)) * width : 0;
      points[i] = { x, y: 0 };
    }
    return points;
  }

  // Smoothstep progression from bottom (height) to top (0)
  const eased = clampedT * clampedT * (3 - 2 * clampedT);
  const baseY = height * (1 - eased);
  const envelope = Math.sin(Math.PI * clampedT);

  for (let i = 0; i < count; i += 1) {
    const u = count > 1 ? i / (count - 1) : 0;
    const x = u * width;

    const wavePrimary = Math.sin(u * Math.PI * 3.0 + clampedT * 4.2) * 14;
    const waveSecondary = Math.cos(u * Math.PI * 5.0 - clampedT * 2.7) * 7;
    const centerArc = Math.sin(u * Math.PI) * -10;
    const n = noiseLen > 0 ? (noise[i % noiseLen] ?? 0) : 0;
    const noiseOffset = n * 18;

    const rawY =
      baseY + envelope * (wavePrimary + waveSecondary + centerArc + noiseOffset);
    const y = Math.max(0, Math.min(height, rawY));
    points[i] = { x, y };
  }

  return points;
}
