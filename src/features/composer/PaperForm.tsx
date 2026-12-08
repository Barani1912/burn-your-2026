import { useEffect, useId, useRef } from 'react';
import type {
  ChangeEvent,
  CompositionEvent,
  FormEvent,
  ReactElement,
  RefObject,
} from 'react';
import { drawAgedParchmentPaper } from '../burn/paperTexture';
import { preloadShaderBurn } from '../burn/preload';
import { clearTextareaElement } from '../../shared/privacy';
import styles from './Composer.module.css';
import { clampToLimits } from './validation';

export interface PaperFormProps {
  note: string;
  paperRef: RefObject<HTMLDivElement | null>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  hidePaperVisual?: boolean;
  readOnly?: boolean;
  onNoteChange: (nextNote: string) => void;
}

export function PaperForm({
  note,
  paperRef,
  textareaRef,
  hidePaperVisual = false,
  readOnly = false,
  onNoteChange,
}: PaperFormProps): ReactElement {
  const headingId = useId();
  const textareaId = useId();
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isComposingRef = useRef(false);

  useEffect(() => {
    preloadShaderBurn();
    const textareaEl = textareaRef.current;
    return () => {
      clearTextareaElement(textareaEl);
    };
  }, [textareaRef]);

  useEffect(() => {
    const paperEl = paperRef.current;
    const bgCanvas = bgCanvasRef.current;
    if (!paperEl || !bgCanvas) {
      return;
    }

    const paint = () => {
      const w = paperEl.clientWidth > 0 ? paperEl.clientWidth : 360;
      const h = paperEl.clientHeight > 0 ? paperEl.clientHeight : 460;
      drawAgedParchmentPaper(bgCanvas, w, h, 1, 1.5);
    };

    paint();

    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(paint);
      observer.observe(paperEl);
      return () => {
        observer.disconnect();
      };
    }
    return undefined;
  }, [paperRef]);

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
  };

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const rawValue = event.target.value;
    const nativeInputEvent = event.nativeEvent as InputEvent | Event;
    const nativeComposing =
      'isComposing' in nativeInputEvent && Boolean(nativeInputEvent.isComposing);

    if (isComposingRef.current || nativeComposing) {
      onNoteChange(rawValue);
      return;
    }

    const clamped = clampToLimits(rawValue);
    onNoteChange(clamped.value);
  };

  const handleCompositionStart = () => {
    isComposingRef.current = true;
  };

  const handleCompositionEnd = (
    event: CompositionEvent<HTMLTextAreaElement>
  ) => {
    isComposingRef.current = false;
    const clamped = clampToLimits(event.currentTarget.value);
    onNoteChange(clamped.value);
  };

  return (
    <section className={styles.composer} aria-labelledby={headingId}>
      <h1 id={headingId} className="sr-only">
        Compose your letter
      </h1>

      <form className={styles.form} onSubmit={handleFormSubmit}>
        <div
          className={styles.letterEnvelope}
          data-hidden-visual={String(hidePaperVisual)}
        >
          <div ref={paperRef} className={styles.paperSheet}>
            <canvas
              ref={bgCanvasRef}
              className={styles.paperBgCanvas}
              aria-hidden="true"
            />
            <label htmlFor={textareaId} className="sr-only">
              Write your letter to burn
            </label>
            <textarea
              id={textareaId}
              ref={textareaRef}
              className={styles.textarea}
              value={note}
              readOnly={readOnly}
              tabIndex={readOnly ? -1 : 0}
              dir="auto"
              autoComplete="off"
              spellCheck={false}
              placeholder="Write what you want to let go of…"
              onChange={handleChange}
              onCompositionStart={handleCompositionStart}
              onCompositionEnd={handleCompositionEnd}
            />
          </div>
        </div>
      </form>
    </section>
  );
}
