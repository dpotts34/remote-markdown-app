import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { cp, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { DEFAULT_REPO, FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

const basePath = '/remote-markdown-app/';
test.use({ serviceWorkers: 'allow' });

async function connect(page: Page, github: StandInGitHub) {
  await page.goto(basePath);
  await page.getByLabel('Notes repo').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect to Notes repo' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await expect.poll(() => github.requests.length).toBeGreaterThan(0);
}

test('the installed app has scoped manifest metadata and an iPhone icon', async ({ page }) => {
  await page.goto(basePath);
  const manifest = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifest).toBe(`${basePath}manifest.webmanifest`);
  const manifestResponse = await page.request.get(manifest!);
  const appManifest = await manifestResponse.json();
  expect(appManifest).toMatchObject({ name: 'Remote Markdown', start_url: basePath, scope: basePath, display: 'standalone' });
  expect(appManifest.icons).toEqual(expect.arrayContaining([expect.objectContaining({ src: `${basePath}icons/apple-touch-icon.png`, sizes: '180x180', type: 'image/png' })]));
  expect(await page.locator('meta[name="apple-mobile-web-app-capable"]').getAttribute('content')).toBe('yes');
  expect(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content')).toBe('Remote Markdown');
  const icon = page.locator('link[rel="apple-touch-icon"]');
  expect(await icon.getAttribute('href')).toBe(`${basePath}icons/apple-touch-icon.png`);
  const response = await page.request.get(`${basePath}icons/apple-touch-icon.png`);
  expect(response.headers()['content-type']).toContain('image/png');
  const iconBytes = await response.body();
  expect(iconBytes.subarray(1, 4).toString()).toBe('PNG');
  expect(iconBytes.readUInt32BE(16)).toBe(180);
  expect(iconBytes.readUInt32BE(20)).toBe(180);
});

test('setup explains Home Screen installation and stays out of the installed app', async ({ page }) => {
  await page.goto(basePath);
  await expect(page.getByText(/Share, then Add to Home Screen/i)).toBeVisible();
  await page.addInitScript(() => Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: true }));
  await page.reload();
  await expect(page.getByText(/Share, then Add to Home Screen/i)).toHaveCount(0);
});

test('the app caches only its own built files, never GitHub responses', async ({ page }) => {
  const github = new StandInGitHub();
  await github.install(page);
  await connect(page, github);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  const requestsBeforeNote = github.requests.length;
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  await expect(page.getByRole('heading', { name: 'Read me' })).toBeVisible();
  await expect.poll(() => github.requests.length).toBeGreaterThan(requestsBeforeNote);
  const { cachedUrls, origin } = await page.evaluate(async () => ({
    origin: location.origin,
    cachedUrls: (await Promise.all((await caches.keys()).map(async key => (await (await caches.open(key)).keys()).map(request => request.url)))).flat(),
  }));
  expect(cachedUrls.length).toBeGreaterThan(0);
  expect(cachedUrls.every(url => new URL(url).origin === origin && new URL(url).pathname.startsWith('/remote-markdown-app/'))).toBe(true);
  expect(cachedUrls.some(url => url.includes('api.github.com'))).toBe(false);
  expect(github.requests.length).toBeGreaterThan(0);
});

test('a cached app opens offline with a retry action', async ({ page, context }) => {
  await page.goto(basePath);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await context.setOffline(true);
  await page.goto(basePath);
  await expect(page.getByText(/offline/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /try again/i })).toBeVisible();
});

test('phone layout keeps readable fields and accessible text contrast in both themes', async ({ page }) => {
  await page.goto(basePath);
  expect(await page.locator('meta[name="viewport"]').getAttribute('content')).not.toMatch(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1/i);
  expect(await page.locator('input').first().evaluate(el => getComputedStyle(el).fontSize)).toBe('16px');
  expect(await page.locator('body').evaluate(el => getComputedStyle(el).paddingTop)).not.toBe('0px');

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const contrasts = await page.evaluate(() => {
      function rgb(value: string): [number, number, number] {
        const channels = value.match(/[0-9.]+/g)!.map(Number);
        return [channels[0], channels[1], channels[2]];
      }
      function luminance(color: [number, number, number]): number {
        const channels = color.map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
      }
      function contrast(foreground: string, background: string): number {
        const values = [luminance(rgb(foreground)), luminance(rgb(background))].sort((a, b) => b - a);
        return (values[0] + 0.05) / (values[1] + 0.05);
      }
      function behind(element: Element): string {
        let current: Element | null = element;
        while (current) {
          const background = getComputedStyle(current).backgroundColor;
          if (!background.endsWith(', 0)') && background !== 'rgba(0, 0, 0, 0)') return background;
          current = current.parentElement;
        }
        return getComputedStyle(document.documentElement).backgroundColor;
      }
      return ['h1', '.intro', 'a', 'form button'].map(selector => {
        const element = document.querySelector(selector)!;
        return contrast(getComputedStyle(element).color, behind(element));
      });
    });
    expect(contrasts).toHaveLength(4);
    for (const contrast of contrasts) expect(contrast).toBeGreaterThanOrEqual(4.5);
  }
});

test('going offline and online preserves setup values', async ({ page, context }) => {
  await page.goto(basePath);
  const repo = page.getByLabel('Notes repo');
  const token = page.getByLabel('Access token');
  await repo.fill('demo/notes');
  await token.fill('fixture-token');
  await context.setOffline(true);
  await expect(page.getByRole('status')).toContainText('offline');
  await expect(repo).toHaveValue('demo/notes');
  await expect(token).toHaveValue('fixture-token');
  await context.setOffline(false);
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(repo).toHaveValue('demo/notes');
  await expect(token).toHaveValue('fixture-token');
});

test('an update waits while a note is being edited, then replaces the open app by itself', async ({ browser }) => {
  test.setTimeout(90_000);
  const projectRoot = process.cwd();
  const temporaryRoot = await mkdtemp(join(tmpdir(), 'remote-markdown-upgrade-'));
  let context: BrowserContext | undefined;
  let server: Server | undefined;
  try {
    const sourceRoot = join(temporaryRoot, 'source');
    const v1Directory = join(temporaryRoot, 'v1');
    const v2Directory = join(temporaryRoot, 'v2');
    await cp(projectRoot, sourceRoot, {
      recursive: true,
      filter: source => !source.slice(projectRoot.length).split(sep).some(part => ['.git', 'node_modules', 'dist', 'test-results', 'playwright-report'].includes(part)),
    });
    await symlink(join(projectRoot, 'node_modules'), join(sourceRoot, 'node_modules'), 'dir');

    const mainPath = join(sourceRoot, 'src/main.tsx');
    const originalMain = await readFile(mainPath, 'utf8');
    await writeFile(join(sourceRoot, 'src/release-probe.ts'), "export const releaseProbe = 'old-only-chunk';\n");
    await writeFile(mainPath, `${originalMain}\nObject.assign(window, { loadReleaseProbe: () => import('./release-probe') });\n`);
    const viteCli = join(projectRoot, 'node_modules/vite/bin/vite.js');
    execFileSync(process.execPath, [viteCli, 'build', '--outDir', v1Directory, '--emptyOutDir'], { cwd: sourceRoot, stdio: 'pipe' });
    await writeFile(mainPath, originalMain);
    const cssPath = join(sourceRoot, 'src/style.css');
    await writeFile(cssPath, `${await readFile(cssPath, 'utf8')}\n:root { --release-test-marker: v2; }\n`);
    execFileSync(process.execPath, [viteCli, 'build', '--outDir', v2Directory, '--emptyOutDir'], { cwd: sourceRoot, stdio: 'pipe' });

    let activeDirectory = v1Directory;
    const v2Requests: string[] = [];
    server = createServer(async (request, response) => {
      const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
      if (pathname === '/') {
        response.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'public, max-age=600' });
        response.end('<!doctype html><html><body>Outside app scope</body></html>');
        return;
      }
      if (!pathname.startsWith(basePath)) {
        response.writeHead(404).end();
        return;
      }
      const relative = pathname.slice(basePath.length) || 'index.html';
      const file = resolve(activeDirectory, relative);
      if (!file.startsWith(`${resolve(activeDirectory)}${sep}`)) {
        response.writeHead(404).end();
        return;
      }
      if (activeDirectory === v2Directory) v2Requests.push(pathname);
      try {
        const body = await readFile(file);
        const contentTypes: Record<string, string> = {
          '.css': 'text/css',
          '.html': 'text/html',
          '.js': 'text/javascript',
          '.json': 'application/manifest+json',
          '.png': 'image/png',
          '.svg': 'image/svg+xml',
          '.webmanifest': 'application/manifest+json',
        };
        response.writeHead(200, {
          'content-type': contentTypes[extname(file)] ?? 'application/octet-stream',
          'cache-control': 'public, max-age=600',
        });
        response.end(body);
      } catch {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>(resolveListening => server!.listen(0, '127.0.0.1', resolveListening));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('The upgrade fixture server did not start.');
    const origin = `http://127.0.0.1:${address.port}`;
    const appUrl = `${origin}${basePath}`;

    context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'allow' });
    const oldPage = await context.newPage();
    // The stand-in can't answer a page that a service worker controls, so this page works from its draft alone.
    await oldPage.addInitScript(() => {
      const original = window.fetch.bind(window);
      window.fetch = (input, init) => String(input).startsWith('https://api.github.com') ? Promise.reject(new TypeError('Load failed')) : original(input, init);
    });
    await oldPage.goto(appUrl);
    await oldPage.evaluate(({ repo, token }) => {
      localStorage.setItem('remote-markdown-settings', JSON.stringify({ repo, token, branch: 'main' }));
      const key = `remote-markdown-draft:${encodeURIComponent(repo)}:${encodeURIComponent('Folder/Read me.md')}`;
      localStorage.setItem(key, JSON.stringify({ repo, path: 'Folder/Read me.md', text: 'started', sha: 'abc' }));
      localStorage.setItem(`${key}:base`, JSON.stringify({ sha: 'abc', text: 'original' }));
    }, { repo: DEFAULT_REPO, token: FIXTURE_TOKEN });
    await oldPage.evaluate(async () => { await navigator.serviceWorker.ready; });
    await oldPage.goto(`${appUrl}#/note/${encodeURIComponent('Folder/Read me.md')}`);
    await oldPage.reload();
    await expect.poll(() => oldPage.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    await oldPage.getByRole('button', { name: 'Edit' }).click();
    await oldPage.getByLabel('Note text').fill('still typing');

    const oldChunks = (await readdir(join(v1Directory, 'assets'))).filter(file => file.startsWith('release-probe-'));
    expect(oldChunks).toHaveLength(1);
    const oldChunkUrl = `${basePath}assets/${oldChunks[0]}`;
    await oldPage.evaluate(async () => {
      localStorage.setItem('upgrade-sentinel', 'preserve-this');
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('upgrade-draft-fixture', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('drafts');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const transaction = request.result.transaction('drafts', 'readwrite');
          transaction.objectStore('drafts').put('preserve-draft', 'draft-1');
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
        };
      });
    });
    const oldCacheNames = await oldPage.evaluate(() => caches.keys());
    expect(oldCacheNames).toHaveLength(1);

    activeDirectory = v2Directory;
    const shownAgain = () => oldPage.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await shownAgain();
    await expect.poll(() => oldPage.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting))).toBe(true);
    const loadedOldChunk = await oldPage.evaluate(async () => {
      const browserWindow = window as unknown as Window & { loadReleaseProbe: () => Promise<{ releaseProbe: string }> };
      return (await browserWindow.loadReleaseProbe()).releaseProbe;
    });
    expect(loadedOldChunk).toBe('old-only-chunk');
    expect(v2Requests).not.toContain(oldChunkUrl);

    await shownAgain();
    await expect(oldPage.getByLabel('Note text')).toHaveValue('still typing');

    const marker = (target: Page) => target.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--release-test-marker').trim());
    await oldPage.getByRole('button', { name: 'Preview' }).click();
    await expect(oldPage.locator('.markdown-body')).toContainText('still typing');
    expect(await marker(oldPage)).toBe('');
    await shownAgain();
    await expect.poll(() => marker(oldPage).catch(() => '')).toBe('v2');
    await expect(oldPage.locator('.markdown-body')).toContainText('still typing');
    await expect(oldPage.getByText(/Your draft is safe/)).toBeVisible();
    await oldPage.getByRole('button', { name: 'Back' }).click();
    await oldPage.getByRole('link', { name: 'Folder', exact: true }).click();
    await expect(oldPage.getByRole('link', { name: 'Read me Draft' })).toBeVisible();
    await expect.poll(() => oldPage.evaluate(async oldCacheName => {
      const names = await caches.keys();
      return names.length === 1 && !names.includes(oldCacheName);
    }, oldCacheNames[0])).toBe(true);
    await oldPage.close();

    await context.setOffline(true);
    const newPage = await context.newPage();
    await newPage.goto(appUrl);
    expect(await newPage.locator('html').evaluate(element => getComputedStyle(element).getPropertyValue('--release-test-marker').trim())).toBe('v2');
    expect(await newPage.evaluate(() => localStorage.getItem('upgrade-sentinel'))).toBe('preserve-this');
    expect(await newPage.evaluate(async () => {
      return await new Promise<unknown>((resolve, reject) => {
        const request = indexedDB.open('upgrade-draft-fixture', 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const result = request.result.transaction('drafts').objectStore('drafts').get('draft-1');
          result.onsuccess = () => resolve(result.result);
          result.onerror = () => reject(result.error);
        };
      });
    })).toBe('preserve-draft');
    const newResources = await newPage.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name));
    expect(newResources.some(resource => resource.endsWith(oldChunks[0]))).toBe(false);
    expect(v2Requests).not.toContain(oldChunkUrl);
  } finally {
    await context?.close();
    if (server?.listening) await new Promise<void>(resolveClose => server!.close(() => resolveClose()));
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});
