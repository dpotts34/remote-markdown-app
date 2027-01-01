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

test('hidden files and folders are opt-in, remembered, and hidden text files open as plain text', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([
    ['.hidden/Secret.md', '# Hidden note'],
    ['.hidden/config.json', '{"visible": true}'],
    ['.hidden/image.png', '\u0000\u00ff'],
    ['Visible.md', '# Visible'],
    ['Visible.txt', 'plain text & <safe>'],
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
  await page.getByRole('searchbox', { name: 'Find a note' }).fill('secret');
  await expect(page.getByRole('link', { name: /Secret/ })).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Find a note' }).fill('');
  const option = page.getByRole('checkbox', { name: 'Show hidden folders' });
  await option.check();
  await page.getByRole('link', { name: '.hidden', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Secret' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'config.json' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'image.png' })).toHaveCount(0);
  await page.getByRole('link', { name: 'config.json' }).click();
  await expect(page.getByText('{"visible": true}')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('checkbox', { name: 'Show hidden folders' })).toBeChecked();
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
});
