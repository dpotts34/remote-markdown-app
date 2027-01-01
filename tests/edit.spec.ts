import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_REPO, FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

async function openNote(page: Page, github: StandInGitHub, path = 'Folder/Read me.md') {
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  if (path.startsWith('Folder/')) await page.getByRole('link', { name: 'Folder' }).click();
  if (path.startsWith('Attachments/')) await page.getByRole('link', { name: 'Attachments' }).click();
  await page.getByRole('link', { name: path.split('/').at(-1)!.replace(/\.md$/i, ''), exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
}

test('a note can be edited, saved as one commit, and reopened without reloading the file list', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  const original = await editor.inputValue();
  await editor.fill(`${original}\n\nA small saved change.`);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('A small saved change.')).toBeVisible();
  expect(github.commits).toHaveLength(1);
  expect(github.files.get('Folder/Read me.md')).toContain('A small saved change.');
  expect(github.requests.filter(request => request.path.endsWith('/git/trees/main'))).toHaveLength(1);
  await page.getByRole('button', { name: 'Back to folder' }).click();
  await page.getByRole('link', { name: 'Read me', exact: true }).click();
  await expect(page.locator('.markdown-body')).toContainText('A small saved change.');
});

test('drafts survive reload and can be discarded', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  await editor.fill('unsaved but recoverable text');
  await page.reload();
  await expect(page.locator('.draft-indicator')).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('unsaved but recoverable text');
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue(/A readable note/);
});

test('an outdated save keeps its draft, and a retry recognizes text already accepted by GitHub', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  const updated = `${await editor.inputValue()}\n\nLocal change.`;
  await editor.fill(updated);
  github.changeFromElsewhere('Folder/Read me.md', '# changed elsewhere');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText(/changed|conflict/i);
  await expect(editor).toHaveValue(updated);
  github.changeFromElsewhere('Folder/Read me.md', updated);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Local change.')).toBeVisible();
  expect(github.commits).toHaveLength(0);
});

test('write permission failures keep a retryable draft', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  await editor.fill('keep this draft');
  github.denyWrites();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText(/Contents write access/i);
  await expect(editor).toHaveValue('keep this draft');
  github.allowWrites();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('keep this draft')).toBeVisible();
  expect(github.commits).toHaveLength(1);
});

test('a lost save reply is recognized as committed on retry', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  const updated = `${await editor.inputValue()}\\n\\nSaved before the reply was lost.`;
  await editor.fill(updated);
  github.loseNextSaveReply();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText(/could not save/i);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved before the reply was lost.')).toBeVisible();
  expect(github.commits).toHaveLength(1);
});

test('typing during a save survives and a fast second tap does not create another commit', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  await editor.fill('first saved version');
  github.delayNextSave(250);
  const saveButton = page.locator('.edit-actions button').first();
  const firstSave = saveButton.click();
  await expect(saveButton).toBeDisabled();
  await editor.fill('typed while saving');
  await firstSave;
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await expect(editor).toHaveValue('typed while saving');
  expect(github.commits).toHaveLength(1);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('typed while saving')).toBeVisible();
  expect(github.commits).toHaveLength(2);
});

test('plain text files are editable', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github, 'Attachments/README.txt');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('# Plain text attachment\nChanged.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Changed.')).toBeVisible();
  expect(github.files.get('Attachments/README.txt')).toBe('# Plain text attachment\nChanged.');
});

test('structured text files are editable', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['config.json', '{\"enabled\":false}']]) });
  await openNote(page, github, 'config.json');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('{\"enabled\":true}');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('{\"enabled\":true}')).toBeVisible();
  expect(github.files.get('config.json')).toBe('{\"enabled\":true}');
});

test('saving unchanged text makes no commit and byte-preserves original line endings and BOM', async ({ page }) => {
  const source = '\uFEFFfirst\r\nsecond\nfin é';
  const github = new StandInGitHub({ files: new Map([['Text.md', source]]) });
  await openNote(page, github, 'Text.md');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.markdown-body')).toContainText('first');
  expect(github.commits).toHaveLength(0);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('first\nsecond\nfin é edited');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('edited')).toBeVisible();
  expect(github.files.get('Text.md')).toBe('\uFEFFfirst\r\nsecond\nfin é edited');
});
