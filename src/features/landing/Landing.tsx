import type { ReactElement } from 'react';
import styles from './Landing.module.css';

export interface LandingProps {
  onStart: () => void;
}

export function Landing({ onStart }: LandingProps): ReactElement {
  return (
    <section className={styles.landing} aria-labelledby="landing-title">
      <div className={styles.center}>
        <h1 id="landing-title" className={styles.headline}>
          Burn Your 2026
        </h1>

        <button type="button" className={styles.startButton} onClick={onStart}>
          Start
        </button>
      </div>
    </section>
  );
}
