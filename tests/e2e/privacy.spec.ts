import fs from 'node:fs';
import { expect, test } from '@playwright/test';

const SENTINEL = 'SENTINEL_PRIVATE_9942_DO_NOT_LEAK';

test.describe('Strict privacy, security headers, and zero third-party requests', () => {
  test('never leaks typed sentinel into storage, URL, network, console, or exported 9:16 video', async ({
    browser,
  }) => {
    test.setTimeout(35000);
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();

    const requests: Array<{
      url: string;
      resourceType: string;
      postData: string | null;
    }> = [];
    const consoleMessages: string[] = [];
    const pageErrors: string[] = [];

    page.on('request', (req) => {
      requests.push({
        url: req.url(),
        resourceType: req.resourceType(),
        postData: req.postData(),
      });
    });
    page.on('console', (msg) => {
      consoleMessages.push(`[${msg.type()}] ${msg.text()}`);
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    const response = await page.goto('/');
    expect(response).not.toBeNull();

    const headers = response!.headers();
    const csp = headers['content-security-policy'] ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self'");
    expect(csp).toContain("font-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['x-content-type-options']).toBe('nosniff');

    await page.getByRole('button', { name: 'Start' }).click();
    const textarea = page.getByLabel('Write your letter to burn');
    await textarea.fill(SENTINEL);
    await page.getByRole('button', { name: 'Burn It' }).click();

    await expect(
      page.getByRole('button', { name: 'Download Video' })
    ).toBeVisible({ timeout: 10000 });

    const [videoDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 25000 }),
      page.getByRole('button', { name: 'Download Video' }).click(),
    ]);
    const videoPath = await videoDownload.path();
    const videoBuffer = fs.readFileSync(videoPath!);
    expect(videoBuffer.includes(Buffer.from(SENTINEL, 'utf8'))).toBe(false);
    expect(videoBuffer.includes(Buffer.from(SENTINEL, 'utf16le'))).toBe(false);

    // Clicking Restart wipes the session note completely from memory
    await page.getByRole('button', { name: 'Restart' }).click();
    await expect(page.getByLabel('Write your letter to burn')).toHaveValue('');

    // Inspect all browser storage, cookies, URL, and IndexedDB
    const storageSnapshot = await page.evaluate(async () => {
      const localEntries: Record<string, string | null> = {};
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key) {
          localEntries[key] = window.localStorage.getItem(key);
        }
      }
      const sessionEntries: Record<string, string | null> = {};
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const key = window.sessionStorage.key(i);
        if (key) {
          sessionEntries[key] = window.sessionStorage.getItem(key);
        }
      }
      const idbDatabases =
        typeof window.indexedDB?.databases === 'function'
          ? await window.indexedDB.databases()
          : [];
      return {
        localEntries,
        sessionEntries,
        idbDatabases,
        cookies: document.cookie,
        href: window.location.href,
      };
    });

    expect(JSON.stringify(storageSnapshot.localEntries)).not.toContain(SENTINEL);
    expect(JSON.stringify(storageSnapshot.sessionEntries)).not.toContain(
      SENTINEL
    );
    expect(JSON.stringify(storageSnapshot.idbDatabases)).not.toContain(
      SENTINEL
    );
    expect(storageSnapshot.idbDatabases).toEqual([]);
    expect(storageSnapshot.cookies).toBe('');
    expect(storageSnapshot.href).not.toContain(SENTINEL);
    expect(storageSnapshot.href).toBe('http://localhost:4173/');

    for (const req of requests) {
      expect(req.url).not.toContain(SENTINEL);
      expect(req.postData ?? '').not.toContain(SENTINEL);
      const isLocalOrInline =
        req.url.startsWith('http://localhost:4173/') ||
        req.url.startsWith('blob:') ||
        req.url.startsWith('data:');
      expect(isLocalOrInline).toBe(true);
    }

    for (const msg of consoleMessages) {
      expect(msg).not.toContain(SENTINEL);
      expect(msg.toLowerCase()).not.toContain('content security policy');
      expect(msg.startsWith('[error]')).toBe(false);
    }
    expect(pageErrors).toEqual([]);

    await context.close();
  });
});
