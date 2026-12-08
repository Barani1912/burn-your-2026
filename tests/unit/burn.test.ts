import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BURN_DURATION_MS,
  EDGE_SAMPLES,
  LOW_MOTION_DURATION_MS,
  PAPER_H,
  PAPER_W,
  computeBurnEdge,
  createEdgeNoise,
  createSeededRng,
} from '../../src/features/burn/edge';
import { createBurnEngine } from '../../src/features/burn/engine';
import {
  LOW_END_MAX_PARTICLES,
  MIDRANGE_MAX_PARTICLES,
  ParticlePool,
} from '../../src/features/burn/particles';

function createMock2DContext(): CanvasRenderingContext2D {
  const gradientStub = {
    addColorStop: vi.fn(),
  };

  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    drawImage: vi.fn(),
    createLinearGradient: vi.fn(() => gradientStub),
    createRadialGradient: vi.fn(() => gradientStub),
  } as unknown as CanvasRenderingContext2D;
}

describe('burn edge, particle pool, and engine', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('createSeededRng and createEdgeNoise', () => {
    it('produces deterministic sequences in [0, 1) and noise in [-1, 1]', () => {
      const rngA = createSeededRng(123456);
      const rngB = createSeededRng(123456);
      const rngC = createSeededRng(654321);

      const seqA = Array.from({ length: 12 }, () => rngA());
      const seqB = Array.from({ length: 12 }, () => rngB());
      const seqC = Array.from({ length: 12 }, () => rngC());

      expect(seqA).toEqual(seqB);
      expect(seqA).not.toEqual(seqC);
      for (const value of seqA) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(1);
      }

      const noiseA = createEdgeNoise(9876);
      const noiseB = createEdgeNoise(9876);
      expect(noiseA).toHaveLength(EDGE_SAMPLES);
      expect(Array.from(noiseA)).toEqual(Array.from(noiseB));
      for (const sample of noiseA) {
        expect(Number.isFinite(sample)).toBe(true);
        expect(sample).toBeGreaterThanOrEqual(-1);
        expect(sample).toBeLessThanOrEqual(1);
      }
    });
  });

  describe('computeBurnEdge', () => {
    it('keeps full paper intact at t=0 and completely dissolved at t=1', () => {
      const noise = createEdgeNoise(42, EDGE_SAMPLES);

      const startEdge = computeBurnEdge(0, noise, PAPER_W, PAPER_H);
      expect(startEdge).toHaveLength(EDGE_SAMPLES);
      for (const pt of startEdge) {
        expect(pt.y).toBe(PAPER_H);
      }

      const endEdge = computeBurnEdge(1, noise, PAPER_W, PAPER_H);
      expect(endEdge).toHaveLength(EDGE_SAMPLES);
      for (const pt of endEdge) {
        expect(pt.y).toBeLessThanOrEqual(0);
      }
    });

    it('produces deterministic organic mid-burn contours progressing from bottom to top', () => {
      const noise = createEdgeNoise(777);
      const midA = computeBurnEdge(0.5, noise);
      const midB = computeBurnEdge(0.5, noise);
      expect(midA).toEqual(midB);

      const early = computeBurnEdge(0.25, noise);
      const late = computeBurnEdge(0.75, noise);
      const avgY = (pts: ReadonlyArray<{ y: number }>) =>
        pts.reduce((acc, p) => acc + p.y, 0) / pts.length;

      expect(avgY(early)).toBeGreaterThan(avgY(midA));
      expect(avgY(midA)).toBeGreaterThan(avgY(late));
    });
  });

  describe('ParticlePool', () => {
    it('enforces 60 low-end and 220 midrange capacities without overflow', () => {
      expect(LOW_END_MAX_PARTICLES).toBe(60);
      expect(MIDRANGE_MAX_PARTICLES).toBe(220);

      const edge = computeBurnEdge(0.4, createEdgeNoise(11));
      const rng = createSeededRng(22);

      const lowEndPool = new ParticlePool(LOW_END_MAX_PARTICLES);
      expect(lowEndPool.getParticles()).toHaveLength(60);
      expect(lowEndPool.countActive()).toBe(0);
      lowEndPool.spawnAlongEdge(edge, 500, rng);
      expect(lowEndPool.countActive()).toBe(60);

      const midrangePool = new ParticlePool(MIDRANGE_MAX_PARTICLES);
      expect(midrangePool.getParticles()).toHaveLength(220);
      midrangePool.spawnAlongEdge(edge, 500, rng);
      expect(midrangePool.countActive()).toBe(220);

      // Step enough time for all particles (max life ~1.2s) to expire
      for (let i = 0; i < 40; i += 1) {
        midrangePool.stepParticles(0.05);
      }
      expect(midrangePool.countActive()).toBe(0);

      midrangePool.spawnAlongEdge(edge, 15, rng);
      expect(midrangePool.countActive()).toBe(15);
      midrangePool.clear();
      expect(midrangePool.countActive()).toBe(0);
    });
  });

  describe('createBurnEngine', () => {
    it('invokes onFallback and provides a safe no-op dispose when Canvas2D is unavailable', () => {
      const canvas = document.createElement('canvas');
      vi.spyOn(canvas, 'getContext').mockReturnValue(null);

      const onComplete = vi.fn();
      const onFallback = vi.fn();

      const handle = createBurnEngine({
        canvas,
        seed: 101,
        lowMotion: false,
        onComplete,
        onFallback,
      });

      expect(onFallback).toHaveBeenCalledTimes(1);
      expect(onComplete).not.toHaveBeenCalled();
      expect(() => handle.dispose()).not.toThrow();
    });

    it('runs rAF to completion and cleans up on dispose()', () => {
      const ctx = createMock2DContext();
      const canvas = document.createElement('canvas');
      vi.spyOn(canvas, 'getContext').mockReturnValue(ctx);
      vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
        const el = Document.prototype.createElement.call(document, tag);
        if (tag === 'canvas') {
          vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue(ctx);
        }
        return el;
      }) as typeof document.createElement);

      const rafQueue = new Map<number, FrameRequestCallback>();
      let nextRafId = 1;
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        const id = nextRafId;
        nextRafId += 1;
        rafQueue.set(id, cb);
        return id;
      });
      const cancelRafSpy = vi
        .spyOn(window, 'cancelAnimationFrame')
        .mockImplementation((id) => {
          rafQueue.delete(id);
        });

      const disconnectSpy = vi.fn();
      const observeSpy = vi.fn();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe = observeSpy;
          disconnect = disconnectSpy;
          unobserve = vi.fn();
        },
      );

      // Case 1: complete full burn
      const onComplete = vi.fn();
      createBurnEngine({
        canvas,
        seed: 55,
        lowMotion: false,
        onComplete,
      });

      expect(observeSpy).toHaveBeenCalledWith(canvas);
      const flushNextFrame = (ts: number) => {
        const first = rafQueue.entries().next();
        if (!first.done) {
          const [id, cb] = first.value;
          rafQueue.delete(id);
          cb(ts);
        }
      };

      flushNextFrame(1000);
      flushNextFrame(1000 + BURN_DURATION_MS / 2);
      expect(onComplete).not.toHaveBeenCalled();

      flushNextFrame(1000 + BURN_DURATION_MS + 10);
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(disconnectSpy).toHaveBeenCalledTimes(1);

      // Case 2: dispose mid-burn cancels pending rAF and suppresses onComplete
      const onComplete2 = vi.fn();
      const handle2 = createBurnEngine({
        canvas,
        seed: 88,
        lowMotion: true,
        onComplete: onComplete2,
      });
      expect(LOW_MOTION_DURATION_MS).toBe(400);
      flushNextFrame(5000);
      handle2.dispose();
      expect(cancelRafSpy).toHaveBeenCalled();
      expect(rafQueue.size).toBe(0);
      expect(onComplete2).not.toHaveBeenCalled();

      vi.unstubAllGlobals();
    });
  });
});
