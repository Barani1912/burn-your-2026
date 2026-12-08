import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

function trackRuntimeErrors(page: Page): {
  consoleErrors: string[];
  pageErrors: string[];
} {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  return { consoleErrors, pageErrors };
}

test.describe('Core Burn Your 2026 flow, replay with typed text, and 9:16 download', () => {
  test('completes Start -> Paper (no Dear 2026) -> Burn It -> complete burn -> Same Paper Preview (with user text + Play + Download + Restart) -> Restart', async ({
    page,
  }) => {
    test.setTimeout(35000);
    const errors = trackRuntimeErrors(page);
    await page.goto('/');

    await expect(
      page.getByRole('heading', { name: 'Burn Your 2026' })
    ).toBeVisible();
    await expect(page.locator('button:visible')).toHaveCount(1);
    await expect(page.locator('svg:visible')).toHaveCount(0);

    await page.getByRole('button', { name: 'Start' }).click();

    const textarea = page.getByLabel('Write your letter to burn');
    await expect(textarea).toBeVisible();
    await expect(page.getByText(/Dear 2026/i)).toHaveCount(0);

    const paperBox = await textarea.boundingBox();
    expect(paperBox).not.toBeNull();
    expect(paperBox!.height).toBeGreaterThan(paperBox!.width * 0.9);

    const burnBtn = page.getByRole('button', { name: 'Burn It' });
    const burnBtnBox = await burnBtn.boundingBox();
    expect(burnBtnBox).not.toBeNull();

    await textarea.fill('Lingering doubt from 2026');
    await burnBtn.click();

    await expect(
      page.getByRole('region', { name: 'Burning paper' })
    ).toBeVisible();

    const downloadBtn = page.getByRole('button', { name: 'Download Video' });
    const restartBtn = page.getByRole('button', { name: 'Restart' });
    // Hidden while paper is burning
    await expect(downloadBtn).toBeHidden();
    await expect(restartBtn).toBeHidden();

    const pauseBtn = page.getByRole('button', { name: 'Pause' });
    await pauseBtn.click({ force: true });
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
    await page.getByRole('button', { name: 'Play' }).click();

    // Wait for complete ~6800ms burn -> same paper with user text + Play + Download + Restart fade in
    const replayCard = page.getByRole('region', {
      name: 'Burned paper replay',
    });
    await expect(replayCard).toBeVisible({ timeout: 10000 });
    await expect(replayCard.getByText('Lingering doubt from 2026')).toBeVisible();
    await expect(downloadBtn).toBeVisible();
    await expect(restartBtn).toBeVisible();
    const downloadBox = await downloadBtn.boundingBox();
    expect(downloadBox).not.toBeNull();
    expect(Math.abs(downloadBox!.y - burnBtnBox!.y)).toBeLessThanOrEqual(2);
    await expect(page.getByText(/Start the new/i)).toHaveCount(0);

    const playBtn = page.getByRole('button', { name: 'Play' });
    await expect(playBtn).toBeVisible();

    await restartBtn.hover();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await expect(page.getByRole('tooltip')).toHaveText('Restart');

    // Play replays burn with the same user text
    await playBtn.click();
    await expect(
      page.getByRole('region', { name: 'Burning paper' })
    ).toBeVisible();

    // Restart wipes note and returns to blank compose paper
    await restartBtn.click();
    await expect(page.getByLabel('Write your letter to burn')).toHaveValue('');

    expect(errors.consoleErrors).toEqual([]);
    expect(errors.pageErrors).toEqual([]);
  });

  test('downloads a 9:16 story video reliably after burn', async ({ page }) => {
    test.setTimeout(35000);
    const errors = trackRuntimeErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start' }).click();
    await page.getByRole('button', { name: 'Burn It' }).click();

    await expect(
      page.getByRole('region', { name: 'Burned paper replay' })
    ).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 25000 }),
      page.getByRole('button', { name: 'Download Video' }).click(),
    ]);

    expect(download.suggestedFilename()).toMatch(
      /^burn-2026-story\.(mp4|webm)$/
    );
    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    const stats = fs.statSync(filePath!);
    expect(stats.size).toBeGreaterThan(5000);

    await expect(page.getByText('9:16 story video downloaded.')).toBeVisible();

    expect(errors.consoleErrors).toEqual([]);
    expect(errors.pageErrors).toEqual([]);
  });
});
