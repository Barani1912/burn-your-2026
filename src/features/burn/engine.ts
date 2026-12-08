import {
  BURN_DURATION_MS,
  EDGE_SAMPLES,
  LOW_MOTION_DURATION_MS,
  PAPER_H,
  PAPER_W,
  computeBurnEdge,
  createEdgeNoise,
  createSeededRng,
  type EdgePoint,
} from './edge';
import {
  LOW_END_MAX_PARTICLES,
  MIDRANGE_MAX_PARTICLES,
  ParticlePool,
} from './particles';

export interface BurnEngineOptions {
  canvas: HTMLCanvasElement;
  seed: number;
  lowMotion: boolean;
  maxParticles?: number;
  onComplete: () => void;
  onFallback?: () => void;
}

export interface BurnEngineHandle {
  setPaused?: (paused: boolean) => void;
  dispose: () => void;
}

const PAPER_FILL = '#EFECE4';
const EMBER_COLORS = ['#F5C26B', '#E28A3B', '#C85A28'] as const;

function createPaperTexture(seed: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') {
    return null;
  }

  const offscreen = document.createElement('canvas');
  offscreen.width = PAPER_W;
  offscreen.height = PAPER_H;
  const offCtx = offscreen.getContext('2d');
  if (!offCtx) {
    return null;
  }

  // Unbleached cotton-rag base
  offCtx.fillStyle = PAPER_FILL;
  offCtx.fillRect(0, 0, PAPER_W, PAPER_H);

  // Subtle top/bottom vignette for paper depth
  const vignette = offCtx.createLinearGradient(0, 0, 0, PAPER_H);
  vignette.addColorStop(0, 'rgba(31, 29, 26, 0.035)');
  vignette.addColorStop(0.08, 'rgba(31, 29, 26, 0)');
  vignette.addColorStop(0.92, 'rgba(31, 29, 26, 0)');
  vignette.addColorStop(1, 'rgba(31, 29, 26, 0.05)');
  offCtx.fillStyle = vignette;
  offCtx.fillRect(0, 0, PAPER_W, PAPER_H);

  // Subtle horizontal ruled lines (purely decorative stationery texture, zero note content)
  offCtx.strokeStyle = 'rgba(31, 29, 26, 0.075)';
  offCtx.lineWidth = 1;
  offCtx.beginPath();
  for (let y = 56; y <= PAPER_H - 28; y += 28) {
    offCtx.moveTo(24, y + 0.5);
    offCtx.lineTo(PAPER_W - 24, y + 0.5);
  }
  offCtx.stroke();

  // Subtle deterministic paper fiber grain flecks
  const grainRng = createSeededRng((seed ^ 0x9e3779b9) >>> 0);
  for (let i = 0; i < 160; i += 1) {
    const gx = grainRng() * PAPER_W;
    const gy = grainRng() * PAPER_H;
    const gw = 0.8 + grainRng() * 1.4;
    offCtx.fillStyle =
      grainRng() > 0.5 ? 'rgba(31, 29, 26, 0.03)' : 'rgba(255, 252, 245, 0.35)';
    offCtx.fillRect(gx, gy, gw, 1);
  }

  return offscreen;
}

function traceEdgePath(ctx: CanvasRenderingContext2D, edge: ReadonlyArray<EdgePoint>): void {
  if (edge.length === 0) {
    return;
  }
  ctx.beginPath();
  ctx.moveTo(edge[0].x, edge[0].y);
  for (let i = 1; i < edge.length; i += 1) {
    ctx.lineTo(edge[i].x, edge[i].y);
  }
}

function getDprCap(): number {
  const cores =
    typeof navigator !== 'undefined' &&
    typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 8;
  return cores <= 4 ? 1.5 : 2;
}

function getDefaultMaxParticles(): number {
  const cores =
    typeof navigator !== 'undefined' &&
    typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 8;
  return cores <= 4 ? LOW_END_MAX_PARTICLES : MIDRANGE_MAX_PARTICLES;
}

export function createBurnEngine(options: BurnEngineOptions): BurnEngineHandle {
  const { canvas, seed, lowMotion, maxParticles, onComplete, onFallback } = options;

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }

  if (!ctx) {
    onFallback?.();
    return {
      dispose: () => {},
    };
  }

  const context = ctx;
  const dprCap = getDprCap();
  const capacity = lowMotion
    ? 0
    : Math.max(0, Math.floor(maxParticles ?? getDefaultMaxParticles()));

  const pool = new ParticlePool(capacity);
  const noise = createEdgeNoise(seed, EDGE_SAMPLES);
  const particleRng = createSeededRng((seed ^ 0x85ebca6b) >>> 0);
  let paperTexture = createPaperTexture(seed);

  let disposed = false;
  let completed = false;
  let rafId = 0;
  let resizeObserver: ResizeObserver | null = null;
  let startTime: number | null = null;
  let lastTime: number | null = null;

  const syncCanvasResolution = () => {
    if (disposed) {
      return;
    }
    const dpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      dprCap,
    );
    const cssWidth = canvas.clientWidth > 0 ? canvas.clientWidth : PAPER_W;
    const cssHeight = canvas.clientHeight > 0 ? canvas.clientHeight : PAPER_H;
    const nextW = Math.max(1, Math.round(cssWidth * dpr));
    const nextH = Math.max(1, Math.round(cssHeight * dpr));

    if (canvas.width !== nextW || canvas.height !== nextH) {
      canvas.width = nextW;
      canvas.height = nextH;
    }
  };

  syncCanvasResolution();

  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => {
      syncCanvasResolution();
    });
    resizeObserver.observe(canvas);
  }

  const cleanupResources = () => {
    if (rafId !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    pool.clear();
    paperTexture = null;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
  };

  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    cleanupResources();
  };

  const renderPaperContent = () => {
    if (paperTexture) {
      context.drawImage(paperTexture, 0, 0, PAPER_W, PAPER_H);
    } else {
      context.fillStyle = PAPER_FILL;
      context.fillRect(0, 0, PAPER_W, PAPER_H);
    }
  };

  const renderFrame = (t: number, dt: number) => {
    const scaleX = canvas.width / PAPER_W;
    const scaleY = canvas.height / PAPER_H;
    context.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    context.clearRect(0, 0, PAPER_W, PAPER_H);

    if (lowMotion) {
      const easedFade = 1 - (1 - t) * (1 - t);
      const alpha = Math.max(0, 1 - easedFade);
      if (alpha > 0) {
        context.save();
        context.globalAlpha = alpha;
        renderPaperContent();
        context.restore();
      }
      return;
    }

    const edge = computeBurnEdge(t, noise, PAPER_W, PAPER_H);

    if (t < 1 && edge.length > 0) {
      // Clip paper silhouette above the moving burn boundary
      context.save();
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(PAPER_W, 0);
      for (let i = edge.length - 1; i >= 0; i -= 1) {
        context.lineTo(edge[i].x, edge[i].y);
      }
      context.closePath();
      context.clip();

      renderPaperContent();

      if (t > 0.002) {
        context.lineCap = 'round';
        context.lineJoin = 'round';

        traceEdgePath(context, edge);
        context.lineWidth = 24;
        context.strokeStyle = 'rgba(138, 92, 52, 0.28)';
        context.stroke();

        traceEdgePath(context, edge);
        context.lineWidth = 11;
        context.strokeStyle = 'rgba(34, 24, 18, 0.84)';
        context.stroke();

        traceEdgePath(context, edge);
        context.lineWidth = 4;
        context.strokeStyle = 'rgba(18, 17, 16, 0.96)';
        context.stroke();
      }

      context.restore();

      // Unclipped warm ember glow along the active burn edge
      if (t > 0.005 && t < 0.995) {
        const glowStrength = Math.min(1, t * 12) * Math.min(1, (1 - t) * 10);
        context.save();
        context.lineCap = 'round';
        context.lineJoin = 'round';

        traceEdgePath(context, edge);
        context.lineWidth = 14;
        context.strokeStyle = `rgba(226, 138, 59, ${(0.28 * glowStrength).toFixed(3)})`;
        context.stroke();

        traceEdgePath(context, edge);
        context.lineWidth = 3.2;
        context.strokeStyle = `rgba(244, 168, 86, ${(0.85 * glowStrength).toFixed(3)})`;
        context.stroke();

        traceEdgePath(context, edge);
        context.lineWidth = 1.3;
        context.strokeStyle = `rgba(255, 226, 168, ${(0.72 * glowStrength).toFixed(3)})`;
        context.stroke();

        context.restore();
      }
    }

    // Spawn and render pooled sparks unclipped above the paper
    if (capacity > 0) {
      if (t > 0.01 && t < 0.94 && edge.length > 0) {
        const spawnCount = Math.max(1, Math.round(capacity * dt * 1.4));
        pool.spawnAlongEdge(edge, spawnCount, particleRng);
      }

      pool.stepParticles(dt);

      const particles = pool.getParticles();
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        if (!p.active) {
          continue;
        }
        const remaining = 1 - p.age / p.life;
        if (remaining <= 0) {
          continue;
        }
        context.globalAlpha = Math.max(0, Math.min(1, remaining * 0.9));
        context.fillStyle = EMBER_COLORS[p.colorIndex] ?? EMBER_COLORS[1];
        context.beginPath();
        context.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
    }
  };

  const duration = lowMotion ? LOW_MOTION_DURATION_MS : BURN_DURATION_MS;

  const tick = (now: number) => {
    if (disposed || completed) {
      return;
    }

    if (startTime === null) {
      startTime = now;
      lastTime = now;
    }

    const dt = Math.min(Math.max((now - (lastTime ?? now)) / 1000, 0), 0.05);
    lastTime = now;

    const elapsed = Math.max(0, now - startTime);
    const t = Math.min(1, elapsed / duration);

    renderFrame(t, dt);

    if (t >= 1) {
      completed = true;
      dispose();
      onComplete();
      return;
    }

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  return {
    dispose,
  };
}
