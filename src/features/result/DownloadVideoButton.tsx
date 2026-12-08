import { useEffect, useRef, useState, type JSX } from 'react';
import styles from './Released.module.css';

const LINK_REMOVE_DELAY_MS = 300;
const OBJECT_URL_REVOKE_DELAY_MS = 15000;

export interface DownloadVideoButtonProps {
  seed: number;
}

export function DownloadVideoButton({
  seed,
}: DownloadVideoButtonProps): JSX.Element {
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const isExportingRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pendingObjectUrlsRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    isMountedRef.current = true;
    const pendingUrls = pendingObjectUrlsRef.current;

    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
      for (const [url, timerId] of pendingUrls.entries()) {
        window.clearTimeout(timerId);
        URL.revokeObjectURL(url);
      }
      pendingUrls.clear();
    };
  }, []);

  async function handleDownloadVideo(): Promise<void> {
    if (isExportingRef.current) {
      return;
    }

    isExportingRef.current = true;
    setIsExporting(true);
    setExportProgress(0);
    setExportStatus(null);
    setExportError(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const { exportStoryVideo } = await import('./videoExporter');
      const result = await exportStoryVideo({
        seed,
        signal: controller.signal,
        onProgress: (pct) => {
          if (isMountedRef.current) {
            setExportProgress(pct);
          }
        },
      });

      if (!isMountedRef.current) {
        return;
      }

      const objectUrl = URL.createObjectURL(result.blob);
      const link = document.createElement('a');
      link.style.display = 'none';
      link.href = objectUrl;
      link.download = result.filename;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();

      window.setTimeout(() => {
        link.remove();
      }, LINK_REMOVE_DELAY_MS);

      const timerId = window.setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
        pendingObjectUrlsRef.current.delete(objectUrl);
      }, OBJECT_URL_REVOKE_DELAY_MS);
      pendingObjectUrlsRef.current.set(objectUrl, timerId);

      setExportStatus('9:16 story video downloaded.');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (isMountedRef.current) {
        setExportError('Video export is not supported in this browser.');
      }
    } finally {
      isExportingRef.current = false;
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (isMountedRef.current) {
        setIsExporting(false);
      }
    }
  }

  return (
    <div className={styles.downloadWrap}>
      <button
        type="button"
        className={styles.downloadButton}
        onClick={() => void handleDownloadVideo()}
        disabled={isExporting}
        aria-busy={isExporting}
      >
        {isExporting
          ? `Creating 9:16 video… ${exportProgress}%`
          : 'Download Video'}
      </button>

      {exportStatus !== null || exportError !== null ? (
        <div className={styles.feedback} role="status" aria-live="polite">
          {exportStatus !== null ? (
            <p className={styles.statusText}>{exportStatus}</p>
          ) : null}
          {exportError !== null ? (
            <p className={styles.errorText}>{exportError}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
