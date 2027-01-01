import { expect, test, type Page } from '@playwright/test';

const files = [
  { path: 'Folder/Read me.md', type: 'blob', sha: 'note-sha' },
  { path: 'Folder/Nested/Child.md', type: 'blob', sha: 'child-sha' },
  { path: '.hidden/Secret.md', type: 'blob', sha: 'hidden-sha' },
  { path: '.hidden.md', type: 'blob', sha: 'hidden-file-sha' },
  { path: 'Symbols/Crème #100%?.md', type: 'blob', sha: 'special-sha' },
  { path: 'image.png', type: 'blob', sha: 'image-sha' },
];
const markdown = `# A readable note

| Item | Value |
| --- | --- |
| Made up | Safe |

- [x] finished
- second item

> a note quote

\`inline code\`

\`\`\`txt
sample code
\`\`\`

[Web link](https://example.org)

<script>window.pwned = true</script><img src=x onerror="window.pwned = true">`;

async function installGithub(page: Page) {
  await page.route('https://api.github.com/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/repos/demo/notes') {
      return route.fulfill({ json: { default_branch: 'main' } });
    }
    if (url.pathname === '/repos/demo/notes/git/trees/main') {
      return route.fulfill({ json: { sha: 'tree-sha', truncated: false, tree: files } });
    }
    if (url.pathname === '/repos/demo/notes/git/blobs/note-sha') {
      return route.fulfill({ json: { encoding: 'base64', content: Buffer.from(markdown).toString('base64') } });
    }
    if (url.pathname === '/repos/demo/notes/git/blobs/child-sha') {
      return route.fulfill({ json: { encoding: 'base64', content: Buffer.from('# Child').toString('base64') } });
    }
    if (url.pathname === '/repos/demo/notes/git/blobs/special-sha') {
      return route.fulfill({ json: { encoding: 'base64', content: Buffer.from('# Special characters').toString('base64') } });
    }
    return route.fulfill({ status: 404, json: { message: 'Not Found' } });
  });
}

async function signIn(page: import('@playwright/test').Page) {
  await installGithub(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill('demo/notes');
  await page.getByLabel('Access token').fill('github_pat_test_only');
  await page.getByRole('button', { name: 'Connect repository' }).click();
}

test('setup links to a scoped fine-grained token and opens the notes folder', async ({ page }) => {
  await page.goto('/');
  const tokenLink = page.getByRole('link', { name: 'Create an access token' });
  await expect(tokenLink).toHaveAttribute('href', /settings\/personal-access-tokens\/new\?name=.*expires_in=one_year&contents=write/);
  await expect(page.getByText(/restrict the token to only the repository/i)).toBeVisible();
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await expect(page.getByText('.hidden', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Folder' }).click();
  await expect(page.getByRole('link', { name: 'Read me' })).toBeVisible();
  await page.getByRole('link', { name: 'Read me' }).click();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('checkbox')).toBeDisabled();
  await expect(page.getByText('second item')).toBeVisible();
  await expect(page.getByText('a note quote')).toBeVisible();
  await expect(page.getByText('sample code')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Web link' })).toHaveAttribute('href', 'https://example.org');
  expect(await page.evaluate(() => (window as Window & { pwned?: boolean }).pwned)).toBeUndefined();
  expect(await page.locator('script').evaluateAll(nodes => nodes.every(node => !node.textContent?.includes('pwned')))).toBeTruthy();
});

test('folders, special paths, and back navigation work with formatted notes', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Symbols' }).click();
  const special = page.getByRole('link', { name: 'Crème #100%?' });
  await expect(special).toBeVisible();
  await special.click();
  await expect(page.getByRole('heading', { name: 'Special characters' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to folder' }).click();
  await expect(page.getByRole('link', { name: 'Crème #100%?' })).toBeVisible();
});

test('the page blocks connections outside GitHub and uses no remote scripts', async ({ page }) => {
  await page.goto('/');
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(policy).toContain('connect-src https://api.github.com');
  expect(policy).toContain("script-src 'self'");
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

test('connection failures leave setup visible with a plain explanation', async ({ page }) => {
  await page.route('https://api.github.com/**', route => route.fulfill({ status: 401, json: { message: 'Bad credentials' } }));
  await page.goto('/');
  await page.getByLabel('Notes repository').fill('demo/notes');
  await page.getByLabel('Access token').fill('bad-token');
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('alert')).toContainText('Check the repository and access token');
  await expect(page.getByRole('heading', { name: 'Connect your notes repo' })).toBeVisible();
});

test('the token persists, note content does not, and GitHub data is never cached', async ({ page }) => {
  const destinations: string[] = [];
  await page.route('**/*', route => {
    if (route.request().url().includes('github_pat_test_only')) destinations.push(route.request().url());
    return route.continue();
  });
  await signIn(page);
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  expect(destinations).toEqual([]);
  const storage = await page.evaluate(() => ({ local: JSON.stringify(localStorage), session: JSON.stringify(sessionStorage) }));
  expect(storage.local).toContain('github_pat_test_only');
  expect(storage.local).not.toContain('A readable note');
  expect(storage.local).not.toContain('Read me');
  expect(storage.session).not.toContain('A readable note');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
});

test('all GitHub API requests use no-store and no note response enters HTTP cache', async ({ page }) => {
  const requests: Array<{ url: string; cache: string | undefined }> = [];
  await page.route('https://api.github.com/**', async route => {
    requests.push({ url: route.request().url(), cache: route.request().headers()['cache-control'] });
    const url = new URL(route.request().url());
    if (url.pathname === '/repos/demo/notes') return route.fulfill({ json: { default_branch: 'main' } });
    if (url.pathname.endsWith('/git/trees/main')) return route.fulfill({ json: { truncated: false, tree: files } });
    return route.fulfill({ json: { encoding: 'base64', content: Buffer.from('# Note').toString('base64') } });
  });
  await page.goto('/');
  await page.getByLabel('Notes repository').fill('demo/notes');
  await page.getByLabel('Access token').fill('token');
  await page.getByRole('button', { name: 'Connect repository' }).click();
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every(request => request.cache === 'no-cache' || request.cache === 'no-store')).toBeTruthy();
});
