import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_REPO, FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

async function openNote(page: Page, github: StandInGitHub) {
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Read me', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
}

test('separate note changes are combined and saved', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const original = await page.getByLabel('Note text').inputValue();
  const yours = original.replace('- second item', '- local item');
  await page.getByLabel('Note text').fill(yours);
  github.changeFromElsewhere('Folder/Read me.md', original.replace('`inline code`', '`remote code`'));
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Changes combined and saved.')).toBeVisible();
  await expect(page.locator('.markdown-body')).toContainText('local item');
  await expect(page.locator('.markdown-body')).toContainText('remote code');
  expect(github.files.get('Folder/Read me.md')).toContain('local item');
  expect(github.files.get('Folder/Read me.md')).toContain('remote code');
});

test('overlapping changes can be chosen and the choice survives reload', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const original = await page.getByLabel('Note text').inputValue();
  await page.getByLabel('Note text').fill(original.replace('a note quote', 'my quote'));
  github.changeFromElsewhere('Folder/Read me.md', original.replace('a note quote', 'GitHub quote'));
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Yours', { exact: true })).toBeVisible();
  await expect(page.getByText('From GitHub', { exact: true })).toBeVisible();
  await expect(page.locator('.conflict-versions')).toContainText('my quote');
await expect(page.locator('.conflict-versions')).toContainText('GitHub quote');
  await page.getByRole('button', { name: 'Keep GitHub' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Keep GitHub' })).toBeVisible();
  await page.getByRole('button', { name: 'Save resolved note' }).click();
  await expect(page.locator('.markdown-body')).toContainText('GitHub quote');
  await expect(page.locator('.markdown-body')).not.toContainText('my quote');
});

test('identical edits from both sides save without a conflict screen', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const original = await page.getByLabel('Note text').inputValue();
  const same = original.replace('a note quote', 'shared quote');
  await page.getByLabel('Note text').fill(same);
  github.changeFromElsewhere('Folder/Read me.md', same);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.markdown-body')).toContainText('shared quote');
  await expect(page.getByRole('heading', { name: 'Resolve changes' })).toHaveCount(0);
});

test('a deleted note can be recreated at the same path', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  await editor.fill('Draft to keep as a new note.');
  github.files.delete('Folder/Read me.md');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Save draft as new note' })).toBeVisible();
  await page.getByRole('button', { name: 'Save draft as new note' }).click();
  await expect(page.locator('.markdown-body')).toContainText('Draft to keep as a new note.');
  expect(github.files.get('Folder/Read me.md')).toBe('Draft to keep as a new note.');
});
