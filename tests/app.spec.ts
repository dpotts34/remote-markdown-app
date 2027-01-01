import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_REPO, FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';
test.use({ serviceWorkers: 'block' });


async function enterRepo(page: Page, repo = DEFAULT_REPO, token = FIXTURE_TOKEN) {
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(repo);
  await page.getByLabel('Access token').fill(token);
  await page.getByRole('button', { name: 'Connect repository' }).click();
}

async function connected(page: Page, github = new StandInGitHub(), repo = DEFAULT_REPO) {
  await github.install(page);
  await enterRepo(page, repo);
  await expect(page.getByRole('heading', { name: 'Folders' }), github.lastFailure).toBeVisible();
  return github;
}

test('setup has clear instructions and links to a one-year, write-enabled token', async ({ page }) => {
  await new StandInGitHub().install(page);
  await page.goto('/');
  const link = page.getByRole('link', { name: 'Create an access token' });
  const url = new URL(await link.getAttribute('href') ?? '');
  expect(url.searchParams.get('name')).toBe('Remote Markdown Reader');
  expect(url.searchParams.get('expires_in')).toBe('365');
  expect(url.searchParams.get('contents')).toBe('write');
  await expect(page.getByText('YOUR NOTES, PRIVATE BY DESIGN')).toHaveCount(0);
  await expect(page.getByText(/select only the repository that holds your notes/i)).toBeVisible();
  await expect(page.getByText(/does not save changes yet/i)).toHaveCount(0);
});

test('a valid token opens folders and renders safe Markdown', async ({ page }) => {
  const tokenDestinations: string[] = [];
  page.on('request', request => {
    if (request.headers()['authorization'] === `Bearer ${FIXTURE_TOKEN}`) tokenDestinations.push(request.url());
  });
  const github = await connected(page);
  expect(tokenDestinations.every(value => new URL(value).origin === 'https://api.github.com')).toBeTruthy();
  await expect(page.getByRole('link', { name: '.hidden', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('checkbox')).toBeDisabled();
  await expect(page.getByText('second item')).toBeVisible();
  await expect(page.getByText('a note quote')).toBeVisible();
  await expect(page.getByText('sample code')).toBeVisible();
  const web = page.getByRole('link', { name: 'Web link' });
  await expect(web).toHaveAttribute('target', '_blank');
  await expect(web).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
  await expect(page.getByText('Dangerous link')).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { pwned?: boolean }).pwned)).toBeUndefined();
  expect(await page.locator('script').evaluateAll(nodes => nodes.every(node => !node.textContent?.includes('pwned')))).toBeTruthy();
  expect(github.files.size).toBeGreaterThan(0);
});

test('folders keep their parent route and never expose a sign-out control', async ({ page }) => {
  await connected(page);
  await expect(page.getByRole('button', { name: 'Back to setup' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Nested' }).click();
  await page.getByRole('button', { name: 'Back to folder' }).click();
  await expect(page.getByRole('link', { name: 'Nested' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to folder' }).click();
  await expect(page.getByRole('link', { name: 'Folder' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('remote-markdown-settings'))).toContain(FIXTURE_TOKEN);
});

test('the shared list retains hidden and non-Markdown entries', async ({ page }) => {
  await connected(page);
  await expect(page.getByRole('link', { name: '.hidden', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Attachments' })).toBeVisible();
  await page.evaluate(() => { location.hash = `#/note/${encodeURIComponent('.hidden/Secret.md')}`; });
  await expect(page.getByRole('heading', { name: 'Hidden note' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/folder/Attachments'; });
  await expect(page.getByText('This folder is empty.')).toBeVisible();
  await page.evaluate(() => { location.hash = `#/note/${encodeURIComponent('Attachments/README.txt')}`; });
  await expect(page.getByRole('heading', { name: 'Plain text attachment' })).toBeVisible();
});
test('special characters in file paths open and back returns to the same folder', async ({ page }) => {
  await connected(page);
  await page.getByRole('link', { name: 'Symbols' }).click();
  await page.getByRole('link', { name: 'Crème #100%?' }).click();
  await expect(page.getByRole('heading', { name: 'Special characters' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to folder' }).click();
  await expect(page.getByRole('link', { name: 'Crème #100%?' })).toBeVisible();
});

test('unknown repositories and invalid tokens show a plain setup error', async ({ page }) => {
  const github = new StandInGitHub();
  await github.install(page);
  await enterRepo(page, 'demo/missing');
  await expect(page.getByRole('alert')).toContainText('Check the repository and access token');
  await page.getByLabel('Access token').fill('invalid-token');
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('alert')).toContainText('Check the repository and access token');
});

test('file-list failures keep the session and can be retried', async ({ page }) => {
  const github = await connected(page);
  github.goOffline();
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Could not load the file list');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('remote-markdown-settings'))).toContain(FIXTURE_TOKEN);
  github.goOnline();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
});

test('a missing note and malformed hash show a safe recovery screen', async ({ page }) => {
  await connected(page);
  await page.evaluate(() => { location.hash = `#/note/${encodeURIComponent('Missing.md')}`; });
  await expect(page.getByText('This note does not exist')).toBeVisible();
  await page.getByRole('button', { name: 'Back to folder' }).click();
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.evaluate(() => new Promise<void>(resolve => {
    addEventListener('hashchange', () => resolve(), { once: true });
    location.hash = '#/note/%E0%A4%A';
  }));
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('switching notes never displays the previous note under the new title', async ({ page }) => {
  const github = await connected(page);
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  await expect(page.getByText('A readable note')).toBeVisible();
  await page.getByRole('button', { name: 'Back to folder' }).click();
  await page.getByRole('link', { name: 'Nested' }).click();
  github.delayNextBlob(300);
  await page.getByRole('link', { name: 'Child' }).click();
  await expect(page.getByText('Opening note…')).toBeVisible();
  await expect(page.getByText('A readable note')).toHaveCount(0);
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Child' })).toBeVisible();
  await expect(page.getByText('A readable note')).toHaveCount(0);
});

test('folder and note navigation share a single recursive file list', async ({ page }) => {
  const github = await connected(page);
  const treePath = `/repos/${DEFAULT_REPO}/git/trees/main`;
  const blobPath = `/repos/${DEFAULT_REPO}/git/blobs/`;
  const treeRequests = () => github.requests.filter(request => request.path === treePath);
  const blobRequests = () => github.requests.filter(request => request.path.startsWith(blobPath));
  expect(treeRequests()).toHaveLength(1);
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
  expect(treeRequests()).toHaveLength(1);
  expect(blobRequests()).toHaveLength(1);
  await page.getByRole('button', { name: 'Back to folder' }).click();
  await expect(page.getByRole('link', { name: 'Read me' })).toBeVisible();
  expect(treeRequests()).toHaveLength(1);
  expect(blobRequests()).toHaveLength(1);
});

test('GitHub requests use only allowed headers and reread uncached content', async ({ page }) => {
  const github = await connected(page);
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
  const stored = await page.evaluate(async () => ({
    local: localStorage.getItem('remote-markdown-settings'),
    session: JSON.stringify(sessionStorage),
    cacheNames: await caches.keys(),
    databases: typeof indexedDB.databases === 'function' ? await indexedDB.databases() : [],
  }));
  expect(stored.local).toContain(FIXTURE_TOKEN);
  expect(stored.local).not.toContain('A readable note');
  expect(stored.local).not.toContain('Read me');
  expect(stored.session).not.toContain('A readable note');
  expect(stored.cacheNames).toEqual([]);
  expect(stored.databases).toEqual([]);

  let reread = false;
  page.on('request', request => {
    if (request.url().includes('/git/blobs/')) reread = true;
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
  expect(reread).toBeTruthy();
  expect(github.files.size).toBeGreaterThan(0);
});

test('large folders with 3,000 notes open quickly', async ({ page }) => {
  const notes = new Map<string, string>();
  for (let index = 0; index < 3000; index += 1) notes.set(`Large/${String(index).padStart(4, '0')}.md`, `# Note ${index}`);
  await connected(page, new StandInGitHub({ files: notes }));
  const started = Date.now();
  await page.getByRole('link', { name: 'Large' }).click();
  await expect(page.getByRole('link', { name: '2999' })).toBeVisible({ timeout: 2500 });
  expect(Date.now() - started).toBeLessThan(2500);
  await expect(page.locator('.file-list li')).toHaveCount(3000);
});

test('GitHub connections are restricted to its API and scripts stay bundled', async ({ page }) => {
  await new StandInGitHub().install(page);
  await page.goto('/');
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(policy).toContain('connect-src https://api.github.com');
  expect(policy).toContain("script-src 'self'");
  expect(policy).not.toContain('frame-ancestors');
  expect(await page.locator('script[src]').evaluateAll(nodes => nodes.every(node => new URL((node as HTMLScriptElement).src).origin === location.origin))).toBeTruthy();
  const blocked = await page.evaluate(async () => {
    try {
      await fetch('https://example.com/');
      return false;
    } catch {
      return true;
    }
  });
  expect(blocked).toBeTruthy();
});
