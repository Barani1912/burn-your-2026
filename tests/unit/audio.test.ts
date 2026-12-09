import { describe, expect, it, vi, afterEach } from 'vitest';
import { computeBurnAudioEnvelope, createBurnAudioEngine } from '../../src/features/burn/audio';

function createMockAudioConstructor() {
  const instance = {
    preload: '',
    loop: true,
    volume: 1,
    paused: false,
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(() => {
      instance.paused = true;
    }),
    removeAttribute: vi.fn(),
    load: vi.fn(),
  };

  const MockAudio = vi.fn().mockImplementation(() => instance);
  return { MockAudio, instance };
}

describe('computeBurnAudioEnvelope', () => {
  it('returns 0 at or below 0 and at or above 0.90', () => {
    expect(computeBurnAudioEnvelope(-0.1)).toBe(0);
    expect(computeBurnAudioEnvelope(0)).toBe(0);
    expect(computeBurnAudioEnvelope(0.9)).toBe(0);
    expect(computeBurnAudioEnvelope(1)).toBe(0);
    expect(computeBurnAudioEnvelope(1.2)).toBe(0);
  });

  it('ramps smoothly from 0 to 1 during ignition (0..0.07)', () => {
    const start = computeBurnAudioEnvelope(0.01);
    const mid = computeBurnAudioEnvelope(0.035);
    const end = computeBurnAudioEnvelope(0.07);
    expect(start).toBeGreaterThan(0);
    expect(mid).toBeGreaterThan(start);
    expect(mid).toBeLessThan(1);
    expect(end).toBeCloseTo(1, 5);
  });

  it('stays steady at 1 during the main burn phase (0.07..0.72)', () => {
    expect(computeBurnAudioEnvelope(0.1)).toBe(1);
    expect(computeBurnAudioEnvelope(0.4)).toBe(1);
    expect(computeBurnAudioEnvelope(0.72)).toBe(1);
  });

  it('tapers smoothly from 1 to 0 over 0.72..0.90', () => {
    const early = computeBurnAudioEnvelope(0.75);
    const mid = computeBurnAudioEnvelope(0.81);
    const late = computeBurnAudioEnvelope(0.88);
    expect(early).toBeLessThan(1);
    expect(early).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(late);
    expect(late).toBeGreaterThan(0);
  });
});

describe('createBurnAudioEngine', () => {
  const originalAudio = globalThis.Audio;

  afterEach(() => {
    if (originalAudio) {
      globalThis.Audio = originalAudio;
    } else {
      delete (globalThis as { Audio?: typeof Audio }).Audio;
    }
    vi.restoreAllMocks();
  });

  it('returns a safe no-op handle when lowMotion is true', () => {
    const { MockAudio } = createMockAudioConstructor();
    globalThis.Audio = MockAudio as unknown as typeof Audio;

    const handle = createBurnAudioEngine({ seed: 123, lowMotion: true });
    expect(MockAudio).not.toHaveBeenCalled();

    expect(() => {
      handle.setProgress(0.3);
      handle.setPaused(true);
      handle.setPaused(false);
      handle.dispose();
    }).not.toThrow();
  });

  it('returns a safe no-op handle when Audio is unavailable', () => {
    delete (globalThis as { Audio?: typeof Audio }).Audio;

    const handle = createBurnAudioEngine({ seed: 42 });
    expect(() => {
      handle.setProgress(0.5);
      handle.setPaused(true);
      handle.dispose();
    }).not.toThrow();
  });

  it('plays /sounds/paper-burn.mp3, modulates subtle volume, pauses, stops at >= 0.90, and disposes cleanly', () => {
    const { MockAudio, instance } = createMockAudioConstructor();
    globalThis.Audio = MockAudio as unknown as typeof Audio;

    const handle = createBurnAudioEngine({ seed: 99, lowMotion: false });
    expect(MockAudio).toHaveBeenCalledWith('/sounds/paper-burn.mp3');
    expect(instance.loop).toBe(false);
    expect(instance.volume).toBe(0);

    handle.setProgress(0.25);
    expect(instance.play).toHaveBeenCalledTimes(1);
    expect(instance.volume).toBeCloseTo(0.36, 5);

    handle.setPaused(true);
    expect(instance.pause).toHaveBeenCalled();

    instance.paused = false;
    handle.setPaused(false);
    expect(instance.play).toHaveBeenCalledTimes(2);

    handle.setProgress(0.92);
    expect(instance.volume).toBe(0);
    expect(instance.pause).toHaveBeenCalledTimes(2);

    handle.dispose();
    // Second dispose should be a safe no-op
    handle.dispose();
    expect(instance.removeAttribute).toHaveBeenCalledWith('src');
    expect(instance.load).toHaveBeenCalledTimes(1);
  });
});
