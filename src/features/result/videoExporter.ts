import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { createSeededRng } from '../burn/edge';
import {
  createWebGLBurnFrameRenderer,
  type WebGLBurnFrameRenderer,
} from '../burn/shaderBurn';

export const STORY_VIDEO_WIDTH = 720;
export const STORY_VIDEO_HEIGHT = 1280;
export const STORY_VIDEO_FPS = 30;
export const STORY_VIDEO_DURATION_SEC = 6;

export interface StoryVideoExportOptions {
  seed: number;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

export interface StoryVideoExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
}

function drawFallbackBurnFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  burnProgress: number,
  seed: number
): void {
  const warmGrad = ctx.createRadialGradient(w * 0.5, h * 0.48, 30, w * 0.5, h * 0.48, h * 0.65);
  warmGrad.addColorStop(0, '#5a260d');
  warmGrad.addColorStop(0.55, '#261309');
  warmGrad.addColorStop(1, '#140c07');
  ctx.fillStyle = warmGrad;
  ctx.fillRect(0, 0, w, h);

  const paperT = Math.min(1, burnProgress / 0.88);
  if (paperT < 1) {
    const pw = 480;
    const ph = 600;
    const px = (w - pw) / 2;
    const py = (h - ph) / 2;
    const cutY = py + ph * (1 - paperT);

    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, Math.max(0, cutY - py));
    ctx.clip();
    ctx.fillStyle = '#f4ead5';
    ctx.fillRect(px, py, pw, ph);

    if (paperT > 0.02) {
      const rng = createSeededRng(seed);
      const edgeGrad = ctx.createLinearGradient(0, cutY - 36, 0, cutY);
      edgeGrad.addColorStop(0, 'rgba(244, 234, 213, 0)');
      edgeGrad.addColorStop(0.55, 'rgba(56, 26, 10, 0.88)');
      edgeGrad.addColorStop(0.85, 'rgba(234, 88, 12, 0.95)');
      edgeGrad.addColorStop(1, 'rgba(255, 237, 179, 1)');
      ctx.fillStyle = edgeGrad;
      ctx.fillRect(px, cutY - 36, pw, 36);

      for (let i = 0; i < 18; i += 1) {
        const sx = px + rng() * pw;
        const sy = cutY - rng() * 90;
        ctx.fillStyle = 'rgba(255, 170, 56, 0.75)';
        ctx.beginPath();
        ctx.arc(sx, sy, 2 + rng() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

/**
 * Draws a single 9:16 composite frame of the realistic burning paper on warm hearth.
 * Never accepts or renders any user-written note content.
 */
export function renderStoryCompositeFrame(
  ctx: CanvasRenderingContext2D,
  webglCanvas: HTMLCanvasElement | null,
  webglRenderer: WebGLBurnFrameRenderer | null,
  frameIndex: number,
  totalFrames: number,
  fps: number,
  seed: number
): void {
  const w = STORY_VIDEO_WIDTH;
  const h = STORY_VIDEO_HEIGHT;
  const progress = totalFrames > 1 ? frameIndex / (totalFrames - 1) : 1;
  const elapsedSec = frameIndex / fps;
  const dtSec = 1 / fps;

  if (webglRenderer && webglCanvas) {
    webglRenderer.renderAt(progress, elapsedSec, dtSec);
    ctx.drawImage(webglCanvas, 0, 0, w, h);
  } else {
    drawFallbackBurnFrame(ctx, w, h, progress, seed);
  }
}

async function selectSupportedWebCodecsConfig(
  width: number,
  height: number,
  fps: number
): Promise<VideoEncoderConfig | null> {
  if (
    typeof VideoEncoder !== 'function' ||
    typeof VideoFrame !== 'function' ||
    typeof VideoEncoder.isConfigSupported !== 'function'
  ) {
    return null;
  }

  const candidates = ['avc1.4d001f', 'avc1.42001f', 'avc1.42001e'];
  for (const codec of candidates) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: 3_500_000,
      framerate: fps,
    };
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) {
        return config;
      }
    } catch {
      // Try next codec profile
    }
  }
  return null;
}

function selectMediaRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') {
    return '';
  }
  const candidates = [
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Video export aborted', 'AbortError');
  }
}

export async function exportStoryVideo(
  options: StoryVideoExportOptions
): Promise<StoryVideoExportResult> {
  const { seed, onProgress, signal } = options;
  const width = STORY_VIDEO_WIDTH;
  const height = STORY_VIDEO_HEIGHT;
  const fps = STORY_VIDEO_FPS;
  const totalFrames = STORY_VIDEO_DURATION_SEC * fps;

  throwIfAborted(signal);

  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = width;
  outputCanvas.height = height;
  const outCtx = outputCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('Unable to create 2D video canvas');
  }

  const webglCanvas = document.createElement('canvas');
  webglCanvas.width = width;
  webglCanvas.height = height;
  const webglRenderer = createWebGLBurnFrameRenderer({
    canvas: webglCanvas,
    width,
    height,
    dpr: 1,
    seed,
    letterText: '',
    paperRect: { left: 110, top: 320, width: 500, height: 560 },
    preserveDrawingBuffer: true,
  });

  try {
    const encoderConfig = await selectSupportedWebCodecsConfig(width, height, fps);

    if (encoderConfig) {
      let muxer: Muxer<ArrayBufferTarget> | null = null;
      let videoEncoder: VideoEncoder | null = null;

      try {
        muxer = new Muxer({
          target: new ArrayBufferTarget(),
          video: {
            codec: 'avc',
            width,
            height,
            frameRate: fps,
          },
          fastStart: 'in-memory',
        });

        let encoderError: Error | null = null;
        videoEncoder = new VideoEncoder({
          output: (chunk, meta) => {
            muxer?.addVideoChunk(chunk, meta);
          },
          error: (err) => {
            encoderError = err instanceof Error ? err : new Error(String(err));
          },
        });
        videoEncoder.configure(encoderConfig);

        for (let i = 0; i < totalFrames; i += 1) {
          throwIfAborted(signal);
          if (encoderError) {
            throw encoderError;
          }

          while (videoEncoder.encodeQueueSize > 6) {
            await new Promise<void>((resolve) => {
              window.setTimeout(resolve, 10);
            });
            throwIfAborted(signal);
            if (encoderError) {
              throw encoderError;
            }
          }

          renderStoryCompositeFrame(
            outCtx,
            webglCanvas,
            webglRenderer,
            i,
            totalFrames,
            fps,
            seed
          );

          const timestampUs = Math.round((i * 1_000_000) / fps);
          const frame = new VideoFrame(outputCanvas, { timestamp: timestampUs });
          try {
            videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
          } finally {
            frame.close();
          }

          if (i % 8 === 0 || i === totalFrames - 1) {
            onProgress?.(Math.round(((i + 1) / totalFrames) * 95));
            await new Promise<void>((resolve) => {
              window.setTimeout(resolve, 0);
            });
          }
        }

        await videoEncoder.flush();
        if (encoderError) {
          throw encoderError;
        }
        muxer.finalize();
        onProgress?.(100);

        const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
        if (blob.size > 0) {
          return {
            blob,
            filename: 'burn-2026-story.mp4',
            mimeType: 'video/mp4',
          };
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        // Fall through to MediaRecorder fallback if WebCodecs fails at runtime
      } finally {
        if (videoEncoder && videoEncoder.state !== 'closed') {
          try {
            videoEncoder.close();
          } catch {
            // Ignore close errors
          }
        }
      }
    }

    // Fallback: MediaRecorder captureStream
    if (
      typeof MediaRecorder === 'undefined' ||
      typeof outputCanvas.captureStream !== 'function'
    ) {
      throw new Error('Video recording is not supported in this browser');
    }

    const mimeType = selectMediaRecorderMimeType();
    const stream = outputCanvas.captureStream(fps);
    const chunks: BlobPart[] = [];

    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_500_000 })
      : new MediaRecorder(stream);

    const recordedBlob = await new Promise<Blob>((resolve, reject) => {
      let stopped = false;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onerror = () => {
        if (!stopped) {
          stopped = true;
          reject(new Error('MediaRecorder encoding failed'));
        }
      };

      recorder.onstop = () => {
        if (!stopped) {
          stopped = true;
          resolve(
            new Blob(chunks, {
              type: recorder.mimeType || mimeType || 'video/webm',
            })
          );
        }
      };

      recorder.start();

      let frameIndex = 0;
      const frameIntervalMs = 1000 / fps;

      const step = () => {
        if (signal?.aborted) {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
          reject(new DOMException('Video export aborted', 'AbortError'));
          return;
        }

        renderStoryCompositeFrame(
          outCtx,
          webglCanvas,
          webglRenderer,
          frameIndex,
          totalFrames,
          fps,
          seed
        );
        onProgress?.(Math.round(((frameIndex + 1) / totalFrames) * 95));

        frameIndex += 1;
        if (frameIndex >= totalFrames) {
          window.setTimeout(() => {
            if (recorder.state !== 'inactive') {
              recorder.stop();
            }
          }, 80);
          return;
        }
        window.setTimeout(step, frameIntervalMs);
      };

      step();
    }).finally(() => {
      for (const track of stream.getTracks()) {
        track.stop();
      }
    });

    onProgress?.(100);
    const actualMime = recordedBlob.type || mimeType || 'video/webm';
    const ext = actualMime.includes('mp4') ? 'mp4' : 'webm';
    return {
      blob: recordedBlob,
      filename: `burn-2026-story.${ext}`,
      mimeType: actualMime,
    };
  } finally {
    webglRenderer?.dispose();
    outCtx.clearRect(0, 0, width, height);
  }
}
