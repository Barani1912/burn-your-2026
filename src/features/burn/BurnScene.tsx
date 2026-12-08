import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import type { BurnSceneProps } from '../../shared/types';
import { BURN_DURATION_MS, LOW_MOTION_DURATION_MS } from './edge';
import { createBurnEngine, type BurnEngineHandle } from './engine';
import {
  getCachedShaderBurn,
  loadShaderBurn,
  type ShaderBurnModule,
} from './preload';
import styles from './BurnScene.module.css';

export function BurnScene({
  runId,
  lowMotion,
  seed,
  letterText,
  paperRect,
  paused = false,
  onFirstFrame,
  onBluePhase,
  onComplete,
}: BurnSceneProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<BurnEngineHandle | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const resolvedRunIdRef = useRef<number | null>(null);
  const lowMotionRef = useRef(lowMotion);
  const letterTextRef = useRef(letterText);
  const paperRectRef = useRef(paperRect);
  const startedRunRef = useRef<{ runId: number; lowMotion: boolean } | null>(null);
  const onFirstFrameRef = useRef(onFirstFrame);
  const onBluePhaseRef = useRef(onBluePhase);
  const onCompleteRef = useRef(onComplete);

  const [fallbackRunId, setFallbackRunId] = useState<number | null>(null);
  const isFallback = fallbackRunId === runId;

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const stopActiveRun = useCallback(() => {
    if (engineRef.current) {
      engineRef.current.dispose();
      engineRef.current = null;
    }
    clearFallbackTimer();
    letterTextRef.current = '';
  }, [clearFallbackTimer]);

  const resolveOnce = useCallback(
    (targetRunId: number) => {
      if (resolvedRunIdRef.current === targetRunId) {
        return;
      }
      resolvedRunIdRef.current = targetRunId;
      stopActiveRun();
      onCompleteRef.current(targetRunId);
    },
    [stopActiveRun]
  );

  useEffect(() => {
    onFirstFrameRef.current = onFirstFrame;
    onBluePhaseRef.current = onBluePhase;
    onCompleteRef.current = onComplete;
  }, [onFirstFrame, onBluePhase, onComplete]);

  useEffect(() => {
    lowMotionRef.current = lowMotion;
  }, [lowMotion]);

  useEffect(() => {
    letterTextRef.current = letterText;
  }, [letterText]);

  useEffect(() => {
    paperRectRef.current = paperRect;
  }, [paperRect]);

  useEffect(() => {
    let cancelled = false;
    const initialLowMotion = lowMotionRef.current;
    const ephemeralLetter = letterTextRef.current;
    const initialRect = paperRectRef.current;
    letterTextRef.current = '';
    startedRunRef.current = { runId, lowMotion: initialLowMotion };

    if (typeof document !== 'undefined' && document.hidden) {
      onFirstFrameRef.current?.();
      resolveOnce(runId);
      return;
    }

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        resolveOnce(runId);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    const startCssFallback = () => {
      if (cancelled || resolvedRunIdRef.current === runId) {
        return;
      }
      onFirstFrameRef.current?.();
      setFallbackRunId(runId);
      clearFallbackTimer();
      const duration = lowMotionRef.current
        ? LOW_MOTION_DURATION_MS
        : BURN_DURATION_MS;
      fallbackTimerRef.current = window.setTimeout(() => {
        resolveOnce(runId);
      }, duration);
    };

    const startCanvas2DFallback = (canvas: HTMLCanvasElement) => {
      if (cancelled || resolvedRunIdRef.current === runId) {
        return;
      }
      onFirstFrameRef.current?.();
      engineRef.current = createBurnEngine({
        canvas,
        seed,
        lowMotion: initialLowMotion,
        onComplete: () => {
          resolveOnce(runId);
        },
        onFallback: startCssFallback,
      });
    };

    const startWebGLBurn = (mod: ShaderBurnModule, targetCanvas: HTMLCanvasElement) => {
      if (cancelled || resolvedRunIdRef.current === runId) {
        return;
      }
      engineRef.current = mod.createWebGLBurnEngine({
        canvas: targetCanvas,
        seed,
        letterText: ephemeralLetter,
        paperRect: initialRect,
        transparentBackdrop: true,
        onFirstFrame: () => {
          onFirstFrameRef.current?.();
        },
        onBluePhase: () => {
          onBluePhaseRef.current?.();
        },
        onComplete: () => {
          resolveOnce(runId);
        },
        onFallback: () => {
          startCanvas2DFallback(targetCanvas);
        },
      });
    };

    const canvas = canvasRef.current;
    const cachedMod = getCachedShaderBurn();
    if (!canvas) {
      startCssFallback();
    } else if (
      initialLowMotion ||
      typeof WebGLRenderingContext === 'undefined'
    ) {
      startCanvas2DFallback(canvas);
    } else if (cachedMod) {
      startWebGLBurn(cachedMod, canvas);
    } else {
      void loadShaderBurn()
        .then((mod) => {
          startWebGLBurn(mod, canvas);
        })
        .catch(() => {
          startCanvas2DFallback(canvas);
        });
    }

    return () => {
      cancelled = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      stopActiveRun();
    };
  }, [runId, seed, clearFallbackTimer, resolveOnce, stopActiveRun]);

  useEffect(() => {
    engineRef.current?.setPaused?.(paused);
  }, [paused]);

  useEffect(() => {
    const started = startedRunRef.current;
    if (
      started &&
      started.runId === runId &&
      !started.lowMotion &&
      lowMotion
    ) {
      resolveOnce(runId);
    }
  }, [lowMotion, runId, resolveOnce]);

  return (
    <div
      className={styles.stageFrame}
      role="region"
      aria-label="Burning paper"
      data-low-motion={String(lowMotion)}
      data-fallback={String(isFallback)}
    >
      <canvas
        key={runId}
        ref={canvasRef}
        className={styles.canvas}
        aria-hidden="true"
      />
      <div
        className={styles.fallbackPaper}
        style={
          paperRect
            ? {
                left: `${paperRect.left}px`,
                top: `${paperRect.top}px`,
                width: `${paperRect.width}px`,
                height: `${paperRect.height}px`,
              }
            : undefined
        }
        aria-hidden="true"
      />
    </div>
  );
}
