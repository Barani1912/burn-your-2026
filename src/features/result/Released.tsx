import { useEffect, useRef, type JSX } from 'react';
import { drawAgedParchmentPaper } from '../burn/paperTexture';
import styles from './Released.module.css';

export interface VideoPreviewCardProps {
  letterText: string;
  lowMotion: boolean;
  onPlay: () => void;
}

export function VideoPreviewCard({
  letterText,
  lowMotion,
  onPlay,
}: VideoPreviewCardProps): JSX.Element {
  const previewRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const el = previewRef.current;
    const bgCanvas = bgCanvasRef.current;
    if (!el || !bgCanvas) {
      return;
    }

    const paint = () => {
      const w = el.clientWidth > 0 ? el.clientWidth : 360;
      const h = el.clientHeight > 0 ? el.clientHeight : 460;
      drawAgedParchmentPaper(bgCanvas, w, h, 1, 1.5);
    };

    paint();

    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(paint);
      observer.observe(el);
      return () => {
        observer.disconnect();
      };
    }
    return undefined;
  }, []);

  return (
    <section
      className={styles.videoBox}
      data-low-motion={String(lowMotion)}
      aria-label="Burned paper replay"
    >
      <div ref={previewRef} className={styles.paperPreview}>
        <canvas
          ref={bgCanvasRef}
          className={styles.paperBgCanvas}
          aria-hidden="true"
        />
        <p className={styles.paperText} dir="auto">
          {letterText}
        </p>
      </div>

      <div className={styles.scrim} aria-hidden="true" />

      <button
        type="button"
        className={styles.playButton}
        aria-label="Play"
        onClick={onPlay}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M8.25 5.45a.9.9 0 0 1 1.38-.76l9.9 6.55a.9.9 0 0 1 0 1.52l-9.9 6.55a.9.9 0 0 1-1.38-.76V5.45Z" />
        </svg>
      </button>
    </section>
  );
}
