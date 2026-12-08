export type Stage = 'landing' | 'compose' | 'burning' | 'released';

export interface PaperRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface AppSettings {
  /** User's explicit low-motion override, or null when following OS prefers-reduced-motion */
  lowMotionOverride: boolean | null;
}

export interface ValidationMetrics {
  value: string;
  graphemes: number;
  bytes: number;
  truncated: boolean;
}

export interface BurnSceneProps {
  /** Monotonically increasing run identifier to guard against duplicate/stale completion */
  runId: number;
  /** Effective reduced/low-motion flag */
  lowMotion: boolean;
  /** Deterministic PRNG seed generated at burn start (independent of note content) */
  seed: number;
  /** Ephemeral letter text used strictly for local GPU burn canvas rendering, wiped immediately */
  letterText: string;
  /** Exact viewport rect of the paper card at Burn It click for zero-shift alignment */
  paperRect: PaperRect | null;
  /** Whether burn playback is currently paused */
  paused?: boolean;
  /** Called once WebGL has drawn frame 0 so the underlying DOM paper can hide seamlessly */
  onFirstFrame?: () => void;
  /** Called once when the burn transitions into the cooling blue atmosphere */
  onBluePhase?: () => void;
  /** Called exactly once when animation completes cleanly for matching runId */
  onComplete: (completedRunId: number) => void;
}

export const STORY_ROTATING_WORDS = [
  'journey',
  'life',
  'chapter',
  'beginning',
  'story',
] as const;
