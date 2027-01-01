import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_REPO, FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

async function connect(page: Page, github = new StandInGitHub()) {
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('link', { name: 'Folder', exact: true })).toBeVisible();
}

test('setup distinguishes a token that never worked from an unreachable repository', async ({ page }) => {
  const github = new StandInGitHub();
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill('wrong-token');
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('alert')).toHaveText('This access token was not accepted. Check it and try again.');
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByLabel('Notes repository').fill('demo/not-here');
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('alert')).toHaveText('GitHub could not find this repository, or this token cannot access it. Check the repository and access token, then try again.');
});

test('expired token recovery keeps the same open editor and draft', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByRole('link', { name: 'Read me', exact: true }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('unsaved text across token replacement');
  github.expireToken();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Enter a new access token' })).toBeVisible();
  github.restoreToken();
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('unsaved text across token replacement');
  expect(github.requests.filter(request => request.path.endsWith(`/git/trees/${github.headCommitSha()}`))).toHaveLength(1);
});

test('hourly and short-term limits stop requests and show local retry times', async ({ page }) => {
  const github = new StandInGitHub();
  await github.install(page);
  await page.clock.install({ time: new Date() });
  github.limitNextRequest('hourly', 30);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('alert')).toContainText('Try again at');
  const requestCount = github.requests.length;
  await page.getByRole('button', { name: 'Connect repository' }).click();
  expect(github.requests).toHaveLength(requestCount);
  await page.clock.runFor(31_000);
  github.limitNextRequest('short', 20);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('alert')).toContainText('Try again at');
});

test('a read-only token is identified on its first save while preserving the draft', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByRole('link', { name: 'Read me', exact: true }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('draft rejected by GitHub');
  github.denyWrites();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText('This token cannot save changes');
  await expect(page.getByLabel('Note text')).toHaveValue('draft rejected by GitHub');
});
test('a save that reached GitHub but timed out is verified on retry without another commit', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByRole('link', { name: 'Read me', exact: true }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('saved despite a lost answer');
  await page.clock.install({ time: new Date() });
  github.neverReplyToNextSave();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => github.commits.length).toBe(1);
  await page.clock.runFor(61_000);
  await expect(page.getByRole('status')).toContainText('did not answer in time');
  expect(github.commits).toHaveLength(1);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('saved despite a lost answer')).toBeVisible();
  expect(github.commits).toHaveLength(1);
});

test('offline state clears and the current note retries when the app becomes visible', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.context().setOffline(true);
  github.goOffline();
  await page.getByRole('link', { name: 'Read me', exact: true }).click();
  await expect(page.locator('.offline-message')).toContainText('offline');
  github.goOnline();
  await page.context().setOffline(false);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.markdown-body')).toContainText('A readable note');
  await expect(page.locator('.offline-message')).toHaveCount(0);
});

test('an open editor stays open over time, on returning to the app, and through lost signal', async ({ page }) => {
  await page.clock.install();
  const github = new StandInGitHub();
  await connect(page, github);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByRole('link', { name: 'Read me', exact: true }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  await editor.fill('still typing');
  await editor.evaluate(element => { (element as HTMLElement).dataset.original = 'yes'; });
  const requestsBefore = github.requests.length;

  await page.clock.runFor(120_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(editor).toHaveAttribute('data-original', 'yes');
  expect(github.requests.slice(requestsBefore).filter(request => request.path.includes('/git/trees/'))).toHaveLength(0);

  github.goOffline();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/draft is safe/i).first()).toBeVisible();
  await page.clock.runFor(95_000);
  await expect(editor).toHaveAttribute('data-original', 'yes');
  github.goOnline();
  await page.clock.runFor(35_000);
  await expect(page.locator('.offline-message')).toHaveCount(0);
  await expect(editor).toHaveAttribute('data-original', 'yes');
  await expect(editor).toHaveValue('still typing');
});

test('a file list that could not load comes back by itself when GitHub answers again', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  github.goOffline();
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  github.goOnline();
  await page.clock.runFor(31_000);
  await expect(page.getByRole('link', { name: 'Folder', exact: true })).toBeVisible();
});

test('settings saved before showHidden existed still connect with the default', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem('remote-markdown-settings') ?? '{}') as Record<string, unknown>;
    delete settings.showHidden;
    localStorage.setItem('remote-markdown-settings', JSON.stringify(settings));
  });
  await page.reload();
  await expect(page.getByRole('link', { name: 'Folder', exact: true })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('remote-markdown-settings') ?? '{}').showHidden)).toBeUndefined();
});

test('sign out waits for a running save before removing its draft', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByRole('link', { name: 'Read me', exact: true }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('must not be saved after sign out');
  github.delayNextSave(1_000);
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Sign out and remove drafts' }).click();
  await expect(page.getByRole('button', { name: 'Signing out…' })).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Connect your notes repo' })).toBeVisible();
  expect(github.commits).toHaveLength(1);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('remote-markdown-draft:')))).toEqual([]);
});

test('sign out presents all draft names in a panel before removing them', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByRole('link', { name: 'Read me', exact: true }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('unsaved sign-out draft');
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('dialog')).toContainText('Folder/Read me.md');
  await page.getByRole('button', { name: 'Sign out and remove drafts' }).click();
  await expect(page.getByRole('heading', { name: 'Connect your notes repo' })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('remote-markdown-draft:')))).toEqual([]);
});
