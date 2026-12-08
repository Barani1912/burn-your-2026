import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactElement } from 'react';
import styles from './App.module.css';
import { BurnScene } from './features/burn/BurnScene';
import { preloadShaderBurn } from './features/burn/preload';
import { PaperForm } from './features/composer/PaperForm';
import { clampToLimits } from './features/composer/validation';
import { Landing } from './features/landing/Landing';
import { DownloadVideoButton } from './features/result/DownloadVideoButton';
import { VideoPreviewCard } from './features/result/Released';
import { useLowMotionPreference } from './shared/motion';
import {
  attachPrivacyLifecycleGuards,
  clearTextareaElement,
  createBurnSeed,
} from './shared/privacy';
import type { PaperRect, Stage } from './shared/types';

export default function App(): ReactElement {
  const [stage, setStage] = useState<Stage>('landing');
  const [note, setNote] = useState('');
  const [runId, setRunId] = useState(0);
  const [seed, setSeed] = useState(1);
  const [paperRect, setPaperRect] = useState<PaperRect | null>(null);
  const [sessionLetter, setSessionLetter] = useState('');
  const [burnFirstFrameReady, setBurnFirstFrameReady] = useState(false);
  const [burnCompleted, setBurnCompleted] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [releaseAnnouncement, setReleaseAnnouncement] = useState('');

  const { lowMotion } = useLowMotionPreference();

  const paperRef = useRef<HTMLDivElement | null>(null);
  const paperSlotRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const burnLetterRef = useRef('');
  const sessionLetterRef = useRef('');
  const savedPaperRectRef = useRef<PaperRect | null>(null);
  const stageRef = useRef<Stage>('landing');
  const runIdRef = useRef(0);
  const stageEnteredAtRef = useRef<number>(-Infinity);
  const lastClickPointerRef = useRef<{ x: number; y: number } | null>(null);
  const lastTransitionPointerRef = useRef<{ x: number; y: number } | null>(
    null
  );

  const transitionStage = useCallback((nextStage: Stage) => {
    stageEnteredAtRef.current = performance.now();
    lastTransitionPointerRef.current = lastClickPointerRef.current;
    lastClickPointerRef.current = null;
    stageRef.current = nextStage;
    setStage(nextStage);
  }, []);

  const handleMainClickCapture = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      if (!(e.target instanceof Element) || e.target.closest('button') === null) {
        return;
      }

      const elapsed = performance.now() - stageEnteredAtRef.current;
      const hasPointerCoords = e.clientX !== 0 || e.clientY !== 0;
      const prev = lastTransitionPointerRef.current;
      const isSameSpot =
        hasPointerCoords &&
        prev !== null &&
        Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= 12;

      const nativeEvent = e.nativeEvent as MouseEvent & {
        pointerType?: string;
      };
      const isTouchPointer = nativeEvent.pointerType === 'touch';

      if (
        elapsed < 450 &&
        (e.detail >= 2 || (isTouchPointer && elapsed < 280 && isSameSpot))
      ) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      lastClickPointerRef.current = hasPointerCoords
        ? { x: e.clientX, y: e.clientY }
        : null;
    },
    []
  );

  const wipeNote = useCallback(() => {
    burnLetterRef.current = '';
    sessionLetterRef.current = '';
    setSessionLetter('');
    setNote('');
    clearTextareaElement(textareaRef.current);
  }, []);

  const startBurnRun = useCallback(
    (letterForVisual: string) => {
      if (stageRef.current === 'burning' && !burnCompleted) {
        return;
      }

      const rectEl = paperRef.current ?? paperSlotRef.current;
      if (rectEl) {
        const rect = rectEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const snapshot: PaperRect = {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          };
          savedPaperRectRef.current = snapshot;
          setPaperRect(snapshot);
        }
      } else if (savedPaperRectRef.current) {
        setPaperRect(savedPaperRectRef.current);
      }

      burnLetterRef.current = letterForVisual;
      sessionLetterRef.current = letterForVisual;
      setSessionLetter(letterForVisual);
      setNote('');
      clearTextareaElement(textareaRef.current);

      const nextRunId = runIdRef.current + 1;
      runIdRef.current = nextRunId;
      setBurnFirstFrameReady(false);
      setBurnCompleted(false);
      setIsPaused(false);
      setRunId(nextRunId);
      setSeed(createBurnSeed(nextRunId));
      transitionStage('burning');
    },
    [burnCompleted, transitionStage]
  );

  const enterBurning = useCallback(() => {
    const clamped = clampToLimits(note);
    startBurnRun(clamped.value);
  }, [note, startBurnRun]);

  const handlePlayReplay = useCallback(() => {
    startBurnRun(sessionLetterRef.current);
  }, [startBurnRun]);

  const handleTogglePause = useCallback(() => {
    setIsPaused((prev) => !prev);
  }, []);

  const handleRestart = useCallback(() => {
    wipeNote();
    setBurnCompleted(false);
    setBurnFirstFrameReady(false);
    setIsPaused(false);
    transitionStage('compose');
  }, [transitionStage, wipeNote]);

  const handleBurnFinish = useCallback((eventRunId: number) => {
    if (stageRef.current !== 'burning' || eventRunId !== runIdRef.current) {
      return;
    }
    burnLetterRef.current = '';
    setIsPaused(false);
    setBurnCompleted(true);
  }, []);

  useEffect(() => {
    preloadShaderBurn();
  }, []);

  useEffect(() => {
    if (stage === 'burning' && burnCompleted) {
      setReleaseAnnouncement('Paper burned. Play again, download video, or restart.');
    } else {
      setReleaseAnnouncement('');
    }
  }, [burnCompleted, stage]);

  useEffect(() => {
    const detach = attachPrivacyLifecycleGuards({
      onPageHide: () => {
        wipeNote();
      },
      onBfcacheRestore: () => {
        wipeNote();
        if (stageRef.current === 'burning') {
          handleBurnFinish(runIdRef.current);
        }
      },
    });

    return () => {
      detach();
    };
  }, [handleBurnFinish, wipeNote]);

  const handleStart = useCallback(() => {
    transitionStage('compose');
  }, [transitionStage]);

  const inRitual = stage !== 'landing';

  return (
    <div
      className={styles.shell}
      data-stage={stage}
      data-burn-completed={String(burnCompleted)}
      data-low-motion={String(lowMotion)}
    >
      <div className={styles.mainWrapper}>
        <a href="#main" className="skip-link">
          Skip to main content
        </a>

        <main
          id="main"
          className={styles.main}
          onClickCapture={handleMainClickCapture}
        >
          {stage === 'landing' ? <Landing onStart={handleStart} /> : null}

          {inRitual ? (
            <div className={styles.ritualStage}>
              <div ref={paperSlotRef} className={styles.paperSlot}>
                {stage === 'compose' ||
                (stage === 'burning' && !burnFirstFrameReady) ? (
                  <PaperForm
                    note={note}
                    paperRef={paperRef}
                    textareaRef={textareaRef}
                    hidePaperVisual={stage === 'burning' && burnFirstFrameReady}
                    readOnly={stage !== 'compose'}
                    onNoteChange={setNote}
                  />
                ) : null}

                {stage === 'burning' && !burnCompleted ? (
                  <div
                    className={styles.playerOverlay}
                    data-paused={String(isPaused)}
                  >
                    <button
                      type="button"
                      className={styles.pausePlayButton}
                      aria-label={isPaused ? 'Play' : 'Pause'}
                      onClick={handleTogglePause}
                    >
                      {isPaused ? (
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <path d="M8.25 5.45a.9.9 0 0 1 1.38-.76l9.9 6.55a.9.9 0 0 1 0 1.52l-9.9 6.55a.9.9 0 0 1-1.38-.76V5.45Z" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <rect x="6.5" y="5" width="4" height="14" rx="1" />
                          <rect x="13.5" y="5" width="4" height="14" rx="1" />
                        </svg>
                      )}
                    </button>
                  </div>
                ) : null}

                {stage === 'burning' && burnCompleted ? (
                  <VideoPreviewCard
                    letterText={sessionLetter}
                    lowMotion={lowMotion}
                    onPlay={handlePlayReplay}
                  />
                ) : null}
              </div>

              {stage === 'burning' && !burnCompleted ? (
                <BurnScene
                  runId={runId}
                  lowMotion={lowMotion}
                  seed={seed}
                  letterText={burnLetterRef.current}
                  paperRect={paperRect}
                  paused={isPaused}
                  onFirstFrame={() => setBurnFirstFrameReady(true)}
                  onComplete={handleBurnFinish}
                />
              ) : null}

              <div className={styles.bottomActionSlot}>
                {stage === 'compose' ? (
                  <button
                    type="button"
                    className={styles.burnButton}
                    onClick={enterBurning}
                  >
                    Burn It
                  </button>
                ) : null}

                {stage === 'burning' && burnCompleted ? (
                  <div className={styles.burningActionsRow}>
                    <DownloadVideoButton seed={seed} />
                    <div className={styles.restartWrap}>
                      <button
                        type="button"
                        className={styles.restartButton}
                        aria-label="Restart"
                        title="Restart"
                        onClick={handleRestart}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                          <path d="M3 3v5h5" />
                        </svg>
                      </button>
                      <span className={styles.restartTooltip} role="tooltip">
                        Restart
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </main>
      </div>

      <div className="sr-only" role="status" aria-live="polite">
        {releaseAnnouncement}
      </div>
    </div>
  );
}
