import { expect, test } from '@playwright/test';

test.describe('Double-tap stage transition click-through protection', () => {
  test('double-clicking Start must land on Compose without triggering Burn It', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    const startBtn = page.getByRole('button', { name: 'Start' });
    const box = await startBtn.boundingBox();
    expect(box).not.toBeNull();

    await page.mouse.dblclick(box!.x + box!.width / 2, box!.y + box!.height / 2);

    await expect(page.locator('[data-stage]')).toHaveAttribute(
      'data-stage',
      'compose'
    );
    await expect(page.getByLabel('Write your letter to burn')).toBeVisible();
  });

  test('double-tapping Burn It on 320x568 must not trigger Download Video immediately', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start' }).click();

    const burnBtn = page.getByRole('button', { name: 'Burn It' });
    const box = await burnBtn.boundingBox();
    expect(box).not.toBeNull();

    await page.mouse.dblclick(box!.x + box!.width / 2, box!.y + box!.height / 2);

    await expect(page.locator('[data-stage]')).toHaveAttribute(
      'data-stage',
      'burning'
    );
    await expect(
      page.getByRole('button', { name: 'Download Video' })
    ).toBeHidden();
  });

  test('double-tapping Play on 320x568 restarts burn cleanly without triggering Download Video', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start' }).click();
    await page.getByRole('button', { name: 'Burn It' }).click();
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => false,
      });
    });

    const playBtn = page.getByRole('button', { name: 'Play' });
    const box = await playBtn.boundingBox();
    expect(box).not.toBeNull();

    await page.mouse.dblclick(box!.x + box!.width / 2, box!.y + box!.height / 2);

    await expect(page.locator('[data-stage]')).toHaveAttribute(
      'data-stage',
      'burning'
    );
    await expect(
      page.getByRole('button', { name: 'Download Video' })
    ).toBeHidden();
  });
});
