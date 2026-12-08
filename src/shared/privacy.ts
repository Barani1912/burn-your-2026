export function clearTextareaElement(
  textarea: HTMLTextAreaElement | null
): void {
  if (!textarea) {
    return;
  }
  textarea.value = '';
  textarea.defaultValue = '';
}

export interface PrivacyLifecycleHandlers {
  onPageHide: () => void;
  onBfcacheRestore: () => void;
}

export function attachPrivacyLifecycleGuards(
  handlers: PrivacyLifecycleHandlers
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const handlePageHide = () => {
    handlers.onPageHide();
  };

  const handlePageShow = (event: PageTransitionEvent) => {
    if (event.persisted) {
      handlers.onBfcacheRestore();
    }
  };

  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('pageshow', handlePageShow);

  return () => {
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('pageshow', handlePageShow);
  };
}

export function createBurnSeed(runId: number): number {
  try {
    if (
      typeof crypto !== 'undefined' &&
      typeof crypto.getRandomValues === 'function'
    ) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return (buf[0] ^ (runId * 2654435761)) >>> 0 || 1;
    }
  } catch {
    // Fall back to time-based non-note-dependent seed.
  }
  return ((Date.now() ^ (runId * 2654435761)) >>> 0) || 1;
}
