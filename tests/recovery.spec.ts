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

test('setup distinguishes an invalid access token from an unavailable repository', async ({ page }) => {
  const github = new StandInGitHub();
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill('wrong-token');
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('alert')).toHaveText('This access token is no longer valid. Enter a new token to continue.');

  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByLabel('Notes repository').fill('demo/not-here');
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('alert')).toHaveText('GitHub could not find this repository, or this token cannot access it. Check both and try again.');
});

test('signing out lists unsaved drafts and removes them only after confirmation', async ({ page }) => {
  await connect(page);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByRole('link', { name: 'Read me', exact: true }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('text that must be named before sign out');
  await page.getByRole('button', { name: 'Back' }).click();
  const dialog = page.waitForEvent('dialog').then(async event => {
    expect(event.message()).toContain('Folder/Read me.md');
    await event.accept();
  });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await dialog;
  await expect(page.getByRole('heading', { name: 'Connect your notes repo' })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('remote-markdown-draft:')))).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('remote-markdown-settings'))).toBeNull();
});
