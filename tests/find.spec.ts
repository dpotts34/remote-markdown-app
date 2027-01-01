import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_REPO, FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

async function connected(page: Page, github = new StandInGitHub()) {
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  return github;
}

test('search finds title fragments across folders without case sensitivity and shows folder paths', async ({ page }) => {
  await connected(page);
  const search = page.getByRole('searchbox', { name: 'Find a note' });
  await search.fill('rEaD');
  const result = page.getByRole('link', { name: /Read me.*Folder/ });
  await expect(result).toBeVisible();
  await expect(page.getByRole('link', { name: /Child.*Nested/ })).toHaveCount(0);
  await search.fill('child');
  await expect(page.getByRole('link', { name: /Child.*Nested/ })).toBeVisible();
});

test('search results strip Markdown extensions and sort exact, prefix, then remaining titles alphabetically', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([
    ['Folder/Zebra Read.md', '# Zebra'],
    ['Folder/Read later.md', '# Later'],
    ['Folder/Read.md', '# Exact'],
    ['Folder/A Read note.md', '# Other'],
    ['Folder/Read ahead.md', '# Ahead'],
  ]) });
  await connected(page, github);
  await page.getByRole('searchbox', { name: 'Find a note' }).fill('read');
  await expect(page.locator('.search-results strong').first()).toHaveText('Read');
  await expect(page.locator('.search-results strong').allTextContents()).resolves.toEqual([
    'Read', 'Read ahead', 'Read later', 'A Read note', 'Zebra Read',
  ]);
});

test('clearing search restores its originating folder and browser back leaves search', async ({ page }) => {
  await connected(page);
  await page.getByRole('link', { name: 'Folder' }).click();
  const search = page.getByRole('searchbox', { name: 'Find a note' });
  await search.fill('c');
  await search.fill('ch');
  await search.fill('child');
  await expect(page.getByRole('link', { name: /Child.*Nested/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Read me' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/folder/Folder');

  await search.fill('c');
  await search.fill('ch');
  await search.fill('child');
  await search.fill('');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/folder/Folder');
  await expect(page.getByRole('link', { name: 'Read me' })).toBeVisible();
});

test('folder and search cards are not nested', async ({ page }) => {
  await connected(page);
  await expect(page.locator('main.panel main.panel')).toHaveCount(0);
});

test('folder and search restore scroll and expanded rows after opening a note', async ({ page }) => {
  const files = new Map<string, string>();
  for (let index = 0; index < 3000; index += 1) files.set(`Large/${String(index).padStart(4, '0')}.md`, `# Note ${index}`);
  await connected(page, new StandInGitHub({ files }));
  await page.getByRole('link', { name: 'Large' }).click();
  for (let pageNumber = 0; pageNumber < 2; pageNumber += 1) {
    await page.getByRole('button', { name: 'Show more items' }).click();
  }
  await expect(page.locator('.file-list li')).toHaveCount(300);
  const folderRow = page.locator('.file-list li').nth(149);
  await folderRow.scrollIntoViewIfNeeded();
  const folderScroll = await page.evaluate(() => window.scrollY);
  await folderRow.getByRole('link').click();
  await expect(page.locator('.note-header')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.file-list li')).toHaveCount(300);
  await expect.poll(() => page.evaluate(scroll => Math.abs(window.scrollY - scroll), folderScroll)).toBeLessThan(10);

  await page.getByRole('searchbox', { name: 'Find a note' }).fill('0');
  for (let pageNumber = 0; pageNumber < 2; pageNumber += 1) {
    await page.getByRole('button', { name: 'Show more results' }).click();
  }
  await expect(page.locator('.search-results li')).toHaveCount(300);
  const resultRow = page.locator('.search-results li').nth(149);
  await resultRow.scrollIntoViewIfNeeded();
  const searchScroll = await page.evaluate(() => window.scrollY);
  await resultRow.getByRole('link').click();
  await expect(page.locator('.note-header')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.locator('.search-results li')).toHaveCount(300);
  await expect.poll(() => page.evaluate(scroll => Math.abs(window.scrollY - scroll), searchScroll)).toBeLessThan(10);
});

test('note back navigation restores folder and search routes, including browser back', async ({ page }) => {
  await connected(page);
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Read me' })).toBeVisible();

  await page.getByRole('searchbox', { name: 'Find a note' }).fill('child');
  await page.getByRole('link', { name: /Child.*Nested/ }).click();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Child' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('link', { name: /Child.*Nested/ })).toBeVisible();
});

test('a note opened as the initial route falls back to its parent folder on Back', async ({ page }) => {
  const github = await connected(page);
  const direct = await page.context().newPage();
  await github.install(direct);
  await direct.goto(`${new URL(page.url()).origin}/#/note/${encodeURIComponent('Folder/Read me.md')}`);
  await expect(direct.locator('.note-header').getByRole('heading', { name: 'Read me' })).toBeVisible();
  await direct.getByRole('button', { name: 'Back' }).click();
  await expect(direct.getByRole('link', { name: 'Read me' })).toBeVisible();
  await direct.close();
});

test('hidden files and folders are opt-in, remembered, and hidden text files open as plain text', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map<string, string | Uint8Array>([
    ['.hidden/Secret.md', '# Hidden note'],
    ['.hidden/config.json', '{"visible": true}'],
    ['.hidden/image.png', '\u0000\u00ff'],
    ['Visible.md', '# Visible'],
    ['Visible.txt', 'plain text & <safe>'],
    ['.gitignore', 'ignored: false'],
    ['Canvas.canvas', '{"nodes": []}'],
    ['Bom.txt', '\uFEFFdisplayed'],
    ['Corrupt.txt', `before${String.fromCharCode(0)}after`],
    ['InvalidUtf8.txt', new Uint8Array([0x66, 0x80])],
  ]) });
  await connected(page, github);
  await expect(page.getByRole('link', { name: '.hidden', exact: true })).toHaveCount(0);
  await page.evaluate(() => { location.hash = `#/note/${encodeURIComponent('.hidden/Secret.md')}`; });
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Secret' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('link', { name: 'Visible.txt' })).toBeVisible();
  await page.getByRole('link', { name: 'Visible.txt' }).click();
  await expect(page.getByText('plain text & <safe>')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.evaluate(() => { location.hash = `#/note/${encodeURIComponent('.gitignore')}`; });
  await expect(page.getByText('ignored: false')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Canvas.canvas' }).click();
  await expect(page.getByText('{"nodes": []}')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Bom.txt' }).click();
  await expect(page.getByText('displayed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Corrupt.txt' }).click();
  await expect(page.getByRole('alert')).toHaveText("This file can't be shown as text.");
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'InvalidUtf8.txt' }).click();
  await expect(page.getByRole('alert')).toHaveText("This file can't be shown as text.");
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('searchbox', { name: 'Find a note' }).fill('secret');
  await expect(page.getByRole('link', { name: /Secret/ })).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Find a note' }).fill('');
  const option = page.getByRole('checkbox', { name: 'Show hidden files and folders' });
  await option.check();
  await expect(page.getByRole('link', { name: '.gitignore' })).toBeVisible();
  await page.getByRole('link', { name: '.hidden', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Secret' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'config.json' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'image.png' })).toHaveCount(0);
  await page.getByRole('link', { name: 'config.json' }).click();
  await expect(page.getByText('{"visible": true}')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('checkbox', { name: 'Show hidden files and folders' })).toBeChecked();
  await page.getByRole('link', { name: 'All notes' }).click();
  await page.getByRole('searchbox', { name: 'Find a note' }).fill('secret');
  await expect(page.getByRole('link', { name: /Secret/ })).toBeVisible();
  expect(github.requests.filter(request => request.path.endsWith('/git/trees/main'))).toHaveLength(2);
});

test('a truncated GitHub tree remains browsable with an incomplete-list warning', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['Visible.md', '# Visible']]), truncated: true });
  await connected(page, github);
  await expect(page.getByRole('link', { name: 'Visible' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText(/incomplete|could not return the complete file list/i);
});

test('folders and search stay responsive across 3,000 notes', async ({ page }) => {
  const files = new Map<string, string>();
  for (let index = 0; index < 3000; index += 1) files.set(`Large/${String(index).padStart(4, '0')}.md`, `# Note ${index}`);
  await connected(page, new StandInGitHub({ files }));
  const folderStarted = Date.now();
  await page.getByRole('link', { name: 'Large' }).click();
  await expect(page.getByRole('link', { name: '0000' })).toBeVisible({ timeout: 2500 });
  expect(Date.now() - folderStarted).toBeLessThan(2500);
  const firstMore = page.getByRole('button', { name: 'Show more items' });
  const lastVisibleRow = page.locator('.file-list li').last();
  expect((await firstMore.boundingBox())!.y).toBeGreaterThan((await lastVisibleRow.boundingBox())!.y);
  await expect(page.locator('.file-list li')).toHaveCount(100);
  await expect(page.getByText('Showing 100 of 3000 items')).toBeVisible();

  await page.getByRole('button', { name: 'Show more items' }).click();
  await expect(page.locator('.file-list li')).toHaveCount(200);
  const searchStarted = Date.now();
  await page.getByRole('searchbox', { name: 'Find a note' }).fill('2999');
  await expect(page.getByRole('link', { name: /2999.*Large/ })).toBeVisible({ timeout: 2500 });
  expect(Date.now() - searchStarted).toBeLessThan(2500);
  await page.getByRole('searchbox', { name: 'Find a note' }).fill('0');
  await expect(page.locator('.search-results li')).toHaveCount(100);

  await expect(page.getByRole('button', { name: 'Show more results' })).toBeVisible();
  const moreResults = page.getByRole('button', { name: 'Show more results' });
  const lastResult = page.locator('.search-results li').last();
  expect((await moreResults.boundingBox())!.y).toBeGreaterThan((await lastResult.boundingBox())!.y);
});
