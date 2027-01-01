import { expect, test, type Page } from '@playwright/test';
import { FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

async function openNote(page: Page, github: StandInGitHub, path = 'Tasks.md') {
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill('demo/notes');
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  if (path.includes('/')) await page.getByRole('link', { name: path.split('/')[0], exact: true }).click();
  await page.getByRole('link', { name: path.split('/').at(-1)!.replace(/\.md$/i, ''), exact: true }).click();
  await expect(page.locator('.markdown-body')).toBeVisible();
}

test('ticking tasks updates only their source markers, keeps a draft for Edit, then saves once', async ({ page }) => {
  const original = '# Tasks\n\n- [ ] repeated\n- [ ] repeated\n';
  const github = new StandInGitHub({ files: new Map([['Tasks.md', original]]) });
  await openNote(page, github);

  const boxes = page.locator('.markdown-body input[type=checkbox]');
  await expect(boxes).toHaveCount(2);
  expect(await boxes.evaluateAll(items => items.map(item => item.getAttribute('data-source-line')))).toEqual(['3', '4']);
  await boxes.nth(1).click();
  await expect(boxes.nth(1)).toBeChecked();
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
  await boxes.nth(0).click();
  await expect(page.locator('.markdown-body input[type="checkbox"]:checked')).toHaveCount(2);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.markdown-body input[type=checkbox]:checked')).toHaveCount(2);
  expect(github.files.get('Tasks.md')).toBe('# Tasks\n\n- [x] repeated\n- [x] repeated\n');
  expect(github.commits).toHaveLength(1);
});

test('task source lines select nested ordered, quoted and callout items with properties and CRLF', async ({ page }) => {
  const original = '\uFEFF---\r\ntitle: Tasks\r\n---\r\n\r\n1. [ ] same\r\n   - [ ] same\r\n\r\n> [!note] Check\r\n> - [ ] same\r\n\r\n> - [ ] same\r\n';
  const github = new StandInGitHub({ files: new Map([['Tasks.md', original]]) });
  await openNote(page, github);
  const boxes = page.locator('.markdown-body input[type=checkbox]');
  await expect(boxes).toHaveCount(4);
  expect(await boxes.evaluateAll(items => items.map(item => item.getAttribute('data-source-line')))).toEqual(['5', '6', '9', '11']);
  await boxes.nth(2).click();
  await expect(boxes.nth(2)).toBeChecked();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue(original.replace(/^\uFEFF/, '').replace('> [!note] Check\r\n> - [ ] same', '> [!note] Check\r\n> - [x] same').replace(/\r\n/g, '\n'));
  await page.getByRole('button', { name: 'Save' }).first().click();
  expect(github.files.get('Tasks.md')).toBe(original.replace('> [!note] Check\r\n> - [ ] same', '> [!note] Check\r\n> - [x] same'));
  expect(github.commits).toHaveLength(1);
});

test('ticking and unticking back to the saved note removes the draft', async ({ page }) => {
  const original = '- [ ] reversible\n';
  const github = new StandInGitHub({ files: new Map([['Tasks.md', original]]) });
  await openNote(page, github);
  const checkbox = page.locator('.markdown-body input[type="checkbox"]');
  await checkbox.click();
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
  await checkbox.click();
  await expect(checkbox).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue(original);
  expect(github.commits).toHaveLength(0);
});

test('checkbox-looking code stays plain and unsupported custom task states are not changed', async ({ page }) => {
  const original = '- [ ] real\n\n```md\n- [ ] code\n```\n\n- [/] custom\n- [-] custom\n';
  const github = new StandInGitHub({ files: new Map([['Tasks.md', original]]) });
  await openNote(page, github);
  await expect(page.locator('.markdown-body input[type=checkbox]')).toHaveCount(1);
  await page.locator('.markdown-body input[type=checkbox]').click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('- [x] real\n\n```md\n- [ ] code\n```\n\n- [/] custom\n- [-] custom\n');
});

test('embedded note checkboxes remain display-only', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([
    ['Tasks.md', '![[Embedded]]'],
    ['Embedded.md', '- [ ] inside'],
  ]) });
  await openNote(page, github);
  const embedded = page.locator('.embedded-note-body input[type=checkbox]');
  await expect(embedded).toHaveCount(1);
  await expect(embedded).toBeDisabled();
  await expect(embedded).toHaveAttribute('data-embedded', 'true');
});
