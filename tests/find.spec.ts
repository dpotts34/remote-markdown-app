import { expect, test, type Page } from '@playwright/test';
import { connect } from './support/app';
import { StandInGitHub } from './support/stand-in-github';

async function connected(page: Page, github = new StandInGitHub()) {
  await connect(page, github);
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
  await expect(page.getByRole('link', { name: 'image.png' })).toBeVisible();
  await page.getByRole('link', { name: 'config.json' }).click();
  await expect(page.getByText('{"visible": true}')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('checkbox', { name: 'Show hidden files and folders' })).toBeChecked();
  await page.getByRole('link', { name: 'Notes repo' }).click();
  await page.getByRole('searchbox', { name: 'Find a note' }).fill('secret');
  await expect(page.getByRole('link', { name: /Secret/ })).toBeVisible();
  expect(github.requests.filter(request => request.path.includes('/git/trees/'))).toHaveLength(2);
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

test('notes can be sorted by last edit, and the choice is kept', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([
    ['Area/Alpha.md', 'a'], ['Area/Beta.md', 'b'], ['Area/Gamma.md', 'c'], ['Area/Sub/Deep.md', 'd'],
  ]) });
  github.editedAt.set('Area/Beta.md', '2024-03-05T12:00:00Z');
  github.editedAt.set('Area/Gamma.md', '2025-06-07T12:00:00Z');
  await connected(page, github);
  await page.getByRole('link', { name: 'Area', exact: true }).click();
  const rows = page.locator('.file-list li');
  await expect(rows).toHaveText([/Sub/, /Alpha/, /Beta/, /Gamma/]);
  expect(github.requests.some(request => request.path === '/graphql')).toBe(false);
  await page.getByLabel('Sort by').selectOption('Last edited');
  await expect(rows).toHaveText([/Sub/, /Gamma.*2025/, /Beta.*2024/, /Alpha.*2020/]);

  await page.getByRole('link', { name: /Alpha/ }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('newer');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(rows).toHaveText([/Sub/, /Gamma/, /Beta/, /AlphaDraft/]);
  await page.getByRole('link', { name: /Alpha/ }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(rows).toHaveText([/Sub/, /Alpha.*Today/, /Gamma/, /Beta/]);
  expect(github.requests.filter(request => request.path === '/graphql')).toHaveLength(1);

  github.editedAt.set('Area/Alpha.md', '2026-01-02T12:00:00Z');
  await page.reload();
  await expect(rows).toHaveText([/Sub/, /Alpha/, /Gamma/, /Beta/]);
  await page.getByLabel('Sort by').selectOption('Name');
  await expect(rows).toHaveText([/Sub/, /Alpha/, /Beta/, /Gamma/]);
});

test('without edit dates the notes are sorted by name, and a refresh tries again', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['Alpha.md', 'a'], ['Beta.md', 'b']]) });
  github.editedAt.set('Beta.md', '2024-03-05T12:00:00Z');
  await connected(page, github);
  github.failNextDates();
  await page.getByLabel('Sort by').selectOption('Last edited');
  await expect(page.getByText(/could not get the edit dates/i)).toBeVisible();
  await expect(page.locator('.file-list li')).toHaveText([/Alpha/, /Beta/]);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('.file-list li')).toHaveText([/Beta/, /Alpha/]);
  await expect(page.getByText(/could not get the edit dates/i)).toHaveCount(0);
});

test('a search stays in its folder until it is widened, and remembers that when coming back', async ({ page }) => {
  await connected(page, new StandInGitHub({ files: new Map([
    ['Area/Plan one.md', 'a'], ['Area/Sub/Plan two.md', 'b'], ['Area two/Plan three.md', 'c'], ['Other/Plan four.md', 'd'], ['Other/Solo.md', 'e'],
  ]) }));
  const results = page.locator('.search-results strong');
  const search = page.getByRole('searchbox');
  await search.fill('plan');
  await expect(results).toHaveCount(4);
  await expect(page.getByRole('group', { name: 'Where to search' })).toHaveCount(0);
  await search.fill('');

  await page.getByRole('link', { name: 'Area', exact: true }).click();
  await expect(page.getByLabel('Find a note in Area')).toBeVisible();
  await search.fill('plan');
  await expect(results).toHaveText(['Plan one', 'Plan two']);
  await page.getByRole('button', { name: 'Everywhere (4)' }).click();
  await expect(results).toHaveCount(4);
  await page.getByRole('link', { name: /Plan four/ }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(results).toHaveCount(4);
  await page.getByRole('button', { name: 'Area (2)' }).click();
  await expect(results).toHaveCount(2);

  await search.fill('solo');
  await expect(page.getByText('No matching notes in Area.')).toBeVisible();
  await page.getByRole('button', { name: 'Everywhere (1)' }).click();
  await expect(results).toHaveText(['Solo']);
  await search.fill('');
  await search.fill('plan');
  await expect(results).toHaveCount(2);
});

test('a note reached through a link shows where it is, and its path opens the folders', async ({ page }) => {
  await connected(page, new StandInGitHub({ files: new Map([
    ['Area/Start.md', '[[Target]]'], ['Other/Deep/Target.md', 'found it'], ['Top.md', 'top'],
  ]) }));
  await page.getByRole('link', { name: 'Area', exact: true }).click();
  await page.getByRole('link', { name: 'Start' }).click();
  const location = page.getByRole('navigation', { name: 'Location' });
  await expect(location).toHaveText('Notes repo / Area');
  await page.getByRole('link', { name: 'Target' }).click();
  await expect(location).toHaveText('Notes repo / Other / Deep');
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(location).toHaveCount(0);
  await page.getByRole('button', { name: 'Preview' }).click();
  await location.getByRole('link', { name: 'Other' }).click();
  await expect(page.getByRole('navigation', { name: 'Folder path' })).toHaveText('Notes repo / Other');
  await expect(page.getByRole('link', { name: 'Deep' })).toBeVisible();
  await page.goBack();
  await expect(page.locator('.markdown-body')).toContainText('found it');
});

test('the search box can be emptied with one tap and stays ready for typing', async ({ page }) => {
  await connected(page);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  const search = page.getByRole('searchbox');
  await expect(page.getByRole('button', { name: 'Clear search' })).toHaveCount(0);
  await search.fill('child');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(page.getByRole('navigation', { name: 'Folder path' })).toHaveText('Notes repo / Folder');
  await expect(page.getByRole('button', { name: 'Clear search' })).toHaveCount(0);
});

test('Home leads from a deep note straight to the top folder, and Back returns to the note', async ({ page }) => {
  await connected(page);
  await page.goto('/#/note/Folder%2FNested%2FChild.md');
  await page.getByRole('button', { name: 'Home' }).click();
  await expect(page.getByRole('navigation', { name: 'Folder path' })).toHaveText('Notes repo');
  await expect(page.getByRole('link', { name: 'Folder', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Child' })).toBeVisible();
});

test('signing out asks first, even without drafts', async ({ page }) => {
  await connected(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Stay signed in' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Access token')).toBeVisible();
});

test('the folder controls fit a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await connected(page);
  await page.getByLabel('Sort by').selectOption('Last edited');
  const right = (locator: ReturnType<Page['locator']>) => locator.evaluate(element => element.getBoundingClientRect().right);
  expect(await right(page.getByRole('button', { name: 'New note' }))).toBeLessThanOrEqual(await right(page.locator('.browse-tools')) + 0.5);
  expect(await right(page.getByRole('button', { name: 'Sign out' }))).toBeLessThanOrEqual(await right(page.locator('.list-options')) + 0.5);
});
