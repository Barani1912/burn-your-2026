import { expect, test } from '@playwright/test';

test.describe('Edge cases, motion preferences, lifecycle, memory, and responsive layout', () => {
  test('Enter inserts newline in textarea without triggering burn', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Start' }).click();

    const textarea = page.getByLabel('Write your letter to burn');
    await textarea.click();
    await page.keyboard.type('First line');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Second line');

    await expect(textarea).toHaveValue('First line\nSecond line');
    await expect(
      page.getByRole('region', { name: 'Burning paper' })
    ).toHaveCount(0);
  });

  test('renders pasted HTML safely as plain text with zero script execution', async ({
    page,
  }) => {
    let dialogFired = false;
    page.on('dialog', async (dialog) => {
      dialogFired = true;
      await dialog.dismiss();
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Start' }).click();

    const payload = '<script>window.__xss=1;alert(1)</script><b>hi</b>';
    const textarea = page.getByLabel('Write your letter to burn');
    await textarea.focus();
    await textarea.fill(payload);

    await expect(textarea).toHaveValue(payload);
    expect(dialogFired).toBe(false);
    expect(
      await page.evaluate(
        () => (window as unknown as { __xss?: number }).__xss
      )
    ).toBeUndefined();
  });

  test('does not truncate mid-IME composition and clamps cleanly on compositionend', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Start' }).click();

    const textarea = page.getByLabel('Write your letter to burn');
    const base278 = 'a'.repeat(278);
    await textarea.fill(base278);

    const midLength = await page.evaluate((prefix) => {
      const el = document.querySelector('textarea')!;
      el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));

      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value'
      )!.set!;
      setter.call(el, `${prefix}かんじ漢字`);
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          isComposing: true,
          data: 'かんじ漢字',
        })
      );
      return el.value.length;
    }, base278);

    expect(midLength).toBe(283);

    await page.evaluate(() => {
      const el = document.querySelector('textarea')!;
      el.dispatchEvent(
        new CompositionEvent('compositionend', {
          bubbles: true,
          data: 'かんじ漢字',
        })
      );
    });

    await expect(textarea).toHaveValue(`${base278}かん`);
  });

  test('resolves burn in <= 500ms under prefers-reduced-motion and mid-burn flip, announcing once', async ({
    page,
  }) => {
    const measureInBrowserBurnCompleteMs = () =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const shell = document.querySelector('[data-stage]')!;
            if (shell.getAttribute('data-burn-completed') === 'true') {
              resolve(0);
              return;
            }
            let burnStart =
              shell.getAttribute('data-stage') === 'burning'
                ? performance.now()
                : null;
            const observer = new MutationObserver(() => {
              const stage = shell.getAttribute('data-stage');
              const done = shell.getAttribute('data-burn-completed') === 'true';
              if (stage === 'burning' && burnStart === null) {
                burnStart = performance.now();
              } else if (done) {
                observer.disconnect();
                resolve(performance.now() - (burnStart ?? performance.now()));
              }
            });
            observer.observe(shell, {
              attributes: true,
              attributeFilter: ['data-stage', 'data-burn-completed'],
            });
          })
      );

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start' }).click();

    const reducedPromise = measureInBrowserBurnCompleteMs();
    await page.getByRole('button', { name: 'Burn It' }).click();
    const reducedDurationMs = await reducedPromise;
    expect(reducedDurationMs).toBeLessThanOrEqual(500);
    await expect(
      page.getByRole('region', { name: 'Burned paper replay' })
    ).toBeVisible();
    await expect(
      page
        .locator('[role="status"]')
        .filter({ hasText: 'Paper burned. Play again, download video, or restart.' })
    ).toHaveCount(1);

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.reload();
    await page.getByRole('button', { name: 'Start' }).click();
    await page.getByRole('button', { name: 'Burn It' }).click();
    await expect(
      page.getByRole('region', { name: 'Burning paper' })
    ).toBeVisible();
    await page.waitForTimeout(700);

    const flipPromise = measureInBrowserBurnCompleteMs();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const flipDurationMs = await flipPromise;
    expect(flipDurationMs).toBeLessThanOrEqual(500);
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  });

  test('resolves burn cleanly on visibilitychange hidden tab', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Start' }).click();
    await page.getByRole('button', { name: 'Burn It' }).click();
    await expect(
      page.getByRole('region', { name: 'Burning paper' })
    ).toBeVisible();

    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({
      timeout: 500,
    });
  });

  test('wipes note on pagehide, persisted pageshow, and reload', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Start' }).click();

    const textarea = page.getByLabel('Write your letter to burn');
    await textarea.fill('Private note before pagehide');
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide'));
    });
    await expect(textarea).toHaveValue('');

    await textarea.fill('Private note before bfcache');
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await expect(textarea).toHaveValue('');

    await textarea.fill('Private note before reload');
    await page.reload();
    await page.getByRole('button', { name: 'Start' }).click();
    await expect(page.getByLabel('Write your letter to burn')).toHaveValue('');
  });

  test('runs 20 repeated Play cycles cleanly with bounded CDP heap, DOM nodes, and listeners', async ({
    context,
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => errors.push(err.message));

    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');

    const readMetricMap = async () => {
      const { metrics } = await cdp.send('Performance.getMetrics');
      const map = new Map<string, number>();
      for (const m of metrics) {
        map.set(m.name, m.value);
      }
      return {
        jsHeapUsedSize: map.get('JSHeapUsedSize') ?? 0,
        nodes: map.get('Nodes') ?? 0,
        jsEventListeners: map.get('JSEventListeners') ?? 0,
      };
    };

    await page.goto('/');
    await page.getByRole('button', { name: 'Start' }).click();
    await page.getByLabel('Write your letter to burn').fill('Initial note');
    await page.getByRole('button', { name: 'Burn It' }).click();

    let baseline = { jsHeapUsedSize: 0, nodes: 0, jsEventListeners: 0 };

    for (let i = 0; i < 20; i += 1) {
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', {
          configurable: true,
          get: () => true,
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();

      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', {
          configurable: true,
          get: () => false,
        });
      });
      await page.getByRole('button', { name: 'Play' }).click();

      if (i === 2) {
        await cdp.send('HeapProfiler.collectGarbage');
        baseline = await readMetricMap();
      }
    }

    await cdp.send('HeapProfiler.collectGarbage');
    const after = await readMetricMap();

    expect(errors).toEqual([]);
    expect(after.nodes - baseline.nodes).toBeLessThanOrEqual(30);
    expect(after.jsEventListeners - baseline.jsEventListeners).toBeLessThanOrEqual(
      15
    );
    expect(after.jsHeapUsedSize - baseline.jsHeapUsedSize).toBeLessThan(
      8 * 1024 * 1024
    );
  });

  const viewports = [
    { name: '320x568', width: 320, height: 568 },
    { name: '360x800', width: 360, height: 800 },
    { name: '430x932', width: 430, height: 932 },
    { name: '1280x800', width: 1280, height: 800 },
    { name: '360x420 (short keyboard-like)', width: 360, height: 420 },
  ] as const;

  for (const vp of viewports) {
    test(`ensures no horizontal overflow, >=44px touch targets, reachable primary actions, and visible focus at ${vp.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');

      const assertScreenLayout = async (primaryButtonName: string) => {
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth
        );
        expect(overflow).toBe(false);

        const buttons = page.locator('button:visible');
        const count = await buttons.count();
        expect(count).toBeGreaterThan(0);

        for (let i = 0; i < count; i += 1) {
          const box = await buttons.nth(i).boundingBox();
          expect(box).not.toBeNull();
          expect(box!.width).toBeGreaterThanOrEqual(44);
          expect(box!.height).toBeGreaterThanOrEqual(44);
        }

        const primaryBtn = page.getByRole('button', { name: primaryButtonName });
        await expect(primaryBtn).toBeVisible();
        const primaryBox = await primaryBtn.boundingBox();
        expect(primaryBox).not.toBeNull();
        expect(primaryBox!.y).toBeGreaterThanOrEqual(0);
        expect(primaryBox!.y + primaryBox!.height).toBeLessThanOrEqual(
          vp.height
        );
      };

      await assertScreenLayout('Start');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      const startBtn = page.getByRole('button', { name: 'Start' });
      await expect(startBtn).toBeFocused();
      const focusStyles = await startBtn.evaluate((el) => {
        const style = window.getComputedStyle(el);
        return {
          matchesFocusVisible: el.matches(':focus-visible'),
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
        };
      });
      expect(focusStyles.matchesFocusVisible).toBe(true);
      expect(focusStyles.outlineStyle).not.toBe('none');
      expect(focusStyles.outlineWidth).not.toBe('0px');

      await startBtn.click();
      await assertScreenLayout('Burn It');

      await page.getByRole('button', { name: 'Burn It' }).click();
      await expect(
        page.getByRole('button', { name: 'Download Video' })
      ).toBeHidden();

      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', {
          configurable: true,
          get: () => true,
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await assertScreenLayout('Play');
      await assertScreenLayout('Download Video');
      await assertScreenLayout('Restart');
    });
  }
});
