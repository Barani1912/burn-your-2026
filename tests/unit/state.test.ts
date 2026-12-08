import '@testing-library/jest-dom/vitest';
import { createElement } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App';
import { BurnScene } from '../../src/features/burn/BurnScene';
import {
  attachPrivacyLifecycleGuards,
  clearTextareaElement,
} from '../../src/shared/privacy';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  isValidAppSettings,
  loadSettings,
  saveSettings,
} from '../../src/shared/settings';

function mockMatchMedia(matches = false): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('settings, privacy lifecycle, and unified app state machine', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockMatchMedia(false);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('settings localStorage recovery', () => {
    it('recovers cleanly from corrupted JSON or invalid shapes in localStorage', () => {
      const corruptPayloads = [
        '{not-valid-json',
        'null',
        '[]',
        '123',
        '"true"',
        '{"lowMotionOverride":"yes"}',
        '{"lowMotionOverride":1}',
      ];

      for (const payload of corruptPayloads) {
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, payload);
        expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
      }

      expect(isValidAppSettings({ lowMotionOverride: true })).toBe(true);
      expect(isValidAppSettings({ lowMotionOverride: false })).toBe(true);
      expect(isValidAppSettings({ lowMotionOverride: null })).toBe(true);
      expect(isValidAppSettings(['nope'])).toBe(false);
    });

    it('saves and loads valid boolean overrides and tolerates storage errors', () => {
      saveSettings({ lowMotionOverride: true });
      expect(loadSettings()).toEqual({ lowMotionOverride: true });

      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });

      expect(() => saveSettings({ lowMotionOverride: false })).not.toThrow();
      expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    });
  });

  describe('privacy DOM and lifecycle helpers', () => {
    it('clears textarea value and defaultValue safely', () => {
      expect(() => clearTextareaElement(null)).not.toThrow();
      const textarea = document.createElement('textarea');
      textarea.defaultValue = 'initial';
      textarea.value = 'private thought';
      clearTextareaElement(textarea);
      expect(textarea.value).toBe('');
      expect(textarea.defaultValue).toBe('');
    });

    it('triggers pagehide and persisted-only pageshow callbacks and detaches cleanly', () => {
      const onPageHide = vi.fn();
      const onBfcacheRestore = vi.fn();
      const detach = attachPrivacyLifecycleGuards({
        onPageHide,
        onBfcacheRestore,
      });

      window.dispatchEvent(new Event('pagehide'));
      expect(onPageHide).toHaveBeenCalledTimes(1);

      const nonPersisted = new Event('pageshow') as PageTransitionEvent;
      Object.defineProperty(nonPersisted, 'persisted', { value: false });
      window.dispatchEvent(nonPersisted);
      expect(onBfcacheRestore).not.toHaveBeenCalled();

      const persisted = new Event('pageshow') as PageTransitionEvent;
      Object.defineProperty(persisted, 'persisted', { value: true });
      window.dispatchEvent(persisted);
      expect(onBfcacheRestore).toHaveBeenCalledTimes(1);

      detach();
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(persisted);
      expect(onPageHide).toHaveBeenCalledTimes(1);
      expect(onBfcacheRestore).toHaveBeenCalledTimes(1);
    });
  });

  describe('App stage transitions', () => {
    it('walks Start -> Paper (no Dear 2026) -> Burn It -> Pause/Play -> Burned Paper Preview (with user text + Play + Download + Restart) -> Restart', () => {
      vi.useFakeTimers();
      render(createElement(App));

      expect(
        screen.getByRole('heading', { name: 'Burn Your 2026' })
      ).toBeInTheDocument();
      expect(screen.getAllByRole('button')).toHaveLength(1);

      fireEvent.click(screen.getByRole('button', { name: 'Start' }));

      const textarea = screen.getByLabelText('Write your letter to burn');
      expect(textarea).toBeInTheDocument();
      expect(screen.queryByText(/Dear 2026/i)).not.toBeInTheDocument();
      expect(screen.getAllByRole('button')).toHaveLength(1);

      fireEvent.change(textarea, { target: { value: 'Old hesitation' } });
      fireEvent.click(screen.getByRole('button', { name: 'Burn It' }));

      expect(
        screen.getByRole('region', { name: 'Burning paper' })
      ).toBeInTheDocument();
      // Download Video and Restart stay hidden while paper is actively burning
      expect(
        screen.queryByRole('button', { name: 'Download Video' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Restart' })
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));

      act(() => {
        vi.advanceTimersByTime(3100);
      });

      // Same paper with typed text shown inside preview box, zero blue "Start the new" card
      expect(screen.getByText('Old hesitation')).toBeInTheDocument();
      expect(screen.queryByText(/Start the new/i)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Download Video' })
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Restart' })).toBeInTheDocument();
      expect(screen.getByRole('tooltip')).toHaveTextContent('Restart');

      // Clicking Play inside video card replays burn
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      expect(
        screen.getByRole('region', { name: 'Burning paper' })
      ).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(3100);
      });

      // Clicking Restart wipes note and returns to blank letter compose
      fireEvent.click(screen.getByRole('button', { name: 'Restart' }));
      expect(screen.getByLabelText('Write your letter to burn')).toHaveValue('');
    });

    it('enforces single-run runId guard for BurnScene completion', () => {
      const onComplete = vi.fn();
      vi.useFakeTimers();

      const { rerender } = render(
        createElement(BurnScene, {
          runId: 1,
          lowMotion: false,
          seed: 42,
          letterText: '',
          paperRect: null,
          onComplete,
        })
      );

      act(() => {
        vi.advanceTimersByTime(3100);
      });
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith(1);

      rerender(
        createElement(BurnScene, {
          runId: 2,
          lowMotion: true,
          seed: 99,
          letterText: '',
          paperRect: null,
          onComplete,
        })
      );
      act(() => {
        vi.advanceTimersByTime(450);
      });
      expect(onComplete).toHaveBeenCalledTimes(2);
      expect(onComplete).toHaveBeenLastCalledWith(2);
    });
  });
});
