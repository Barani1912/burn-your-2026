import { describe, expect, it, vi } from 'vitest';
import {
  STORY_VIDEO_DURATION_SEC,
  STORY_VIDEO_FPS,
  STORY_VIDEO_HEIGHT,
  STORY_VIDEO_WIDTH,
  renderStoryCompositeFrame,
} from '../../src/features/result/videoExporter';

function createMockVideoContext(): CanvasRenderingContext2D {
  const grad = { addColorStop: vi.fn() };
  return {
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    drawImage: vi.fn(),
    fillText: vi.fn(),
    createRadialGradient: vi.fn(() => grad),
    createLinearGradient: vi.fn(() => grad),
  } as unknown as CanvasRenderingContext2D;
}

describe('9:16 story video exporter', () => {
  it('enforces exact 9:16 portrait dimensions (720x1280) for Instagram Stories & WhatsApp Status', () => {
    expect(STORY_VIDEO_WIDTH).toBe(720);
    expect(STORY_VIDEO_HEIGHT).toBe(1280);
    expect(STORY_VIDEO_WIDTH / STORY_VIDEO_HEIGHT).toBeCloseTo(9 / 16, 5);
    expect(STORY_VIDEO_FPS).toBe(30);
    expect(STORY_VIDEO_DURATION_SEC).toBeGreaterThanOrEqual(5);
  });

  it('renders clean warm-hearth burn frames without any private note text or blue overlay', () => {
    const ctx = createMockVideoContext();
    const totalFrames = STORY_VIDEO_DURATION_SEC * STORY_VIDEO_FPS;

    renderStoryCompositeFrame(ctx, null, null, 10, totalFrames, STORY_VIDEO_FPS, 42);
    renderStoryCompositeFrame(
      ctx,
      null,
      null,
      totalFrames - 1,
      totalFrames,
      STORY_VIDEO_FPS,
      42
    );

    expect(ctx.fillText).not.toHaveBeenCalled();
  });
});
