import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_REPO, FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

const basePath = '/remote-markdown-app/';

async function connect(page: Page, github: StandInGitHub) {
  await page.goto(basePath);
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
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

test('phone layout respects safe areas, readable fields, zoom, and dark theme variables', async ({ page }) => {
  await page.goto(basePath);
  expect(await page.locator('meta[name="viewport"]').getAttribute('content')).not.toMatch(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1/i);
  expect(await page.locator('input').first().evaluate(el => getComputedStyle(el).fontSize)).toBe('16px');
  expect(await page.locator('html').evaluate(el => getComputedStyle(el).getPropertyValue('--surface').trim())).toBe('#fff');
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await page.locator('html').evaluate(el => getComputedStyle(el).getPropertyValue('--surface').trim())).toBe('#20251f');
  expect(await page.locator('body').evaluate(el => getComputedStyle(el).paddingTop)).not.toBe('0px');
});

test('losing signal keeps the open note visible and reports offline status', async ({ page, context }) => {
  const github = new StandInGitHub();
  await github.install(page);
  await connect(page, github);
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  await expect(page.getByRole('heading', { name: 'Read me' })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByRole('status')).toContainText('offline');
  await expect(page.getByRole('heading', { name: 'Read me' })).toBeVisible();
});
