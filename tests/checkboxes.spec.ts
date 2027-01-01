import { expect, test, type Page } from '@playwright/test';
import { FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

async function openNote(page: Page, github: StandInGitHub, path = 'Tasks.md') {
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repo').fill('demo/notes');
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect to Notes repo' }).click();
  if (path.includes('/')) await page.getByRole('link', { name: path.split('/')[0], exact: true }).click();
  await page.getByRole('link', { name: path.split('/').at(-1)!.replace(/\.md$/i, ''), exact: true }).click();
  await expect(page.locator('.markdown-body')).toBeVisible();
}

test('checkbox source lines count lone carriage returns and deeply nested quotes', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['Folder/Read me.md', 'intro\rmore\n\n- item\n    > - [ ] nested']]) });
  await openNote(page, github, 'Folder/Read me.md');
  await page.getByRole('checkbox').click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('checkbox')).toBeChecked();
  expect(github.files.get('Folder/Read me.md')).toBe('intro\rmore\n\n- item\n    > - [x] nested');
});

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
  const original = '\uFEFF---\r\ntitle: Tasks\r\n---\r\n\r\n1. [ ] same\r\n   - [ ] same\r\n\r\n> [!note] Check\r\n> - [ ] same\r\n\r\n> - [ ] same\r\n- [X] uppercase\r\n';
  const github = new StandInGitHub({ files: new Map([['Tasks.md', original]]) });
  await openNote(page, github);
  const boxes = page.locator('.markdown-body input[type=checkbox]');
  await expect(boxes).toHaveCount(5);
  expect(await boxes.evaluateAll(items => items.map(item => item.getAttribute('data-source-line')))).toEqual(['5', '6', '9', '11', '12']);
  await boxes.nth(2).click();
  await expect(boxes.nth(2)).toBeChecked();
  await boxes.nth(4).click();
  await expect(boxes.nth(4)).not.toBeChecked();
  await page.getByRole('button', { name: 'Edit' }).click();
  const edited = original.replace('> [!note] Check\r\n> - [ ] same', '> [!note] Check\r\n> - [x] same').replace('- [X] uppercase', '- [ ] uppercase');
  await expect(page.getByLabel('Note text')).toHaveValue(edited.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'));
  await page.getByRole('button', { name: 'Save' }).first().click();
  expect(github.files.get('Tasks.md')).toBe(edited);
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

test('unticking during a delayed save keeps the later draft', async ({ page }) => {
  const original = '- [ ] reversible\n';
  const github = new StandInGitHub({ files: new Map([['Tasks.md', original]]) });
  await openNote(page, github);
  await page.locator('.markdown-body input[type="checkbox"]').click();
  github.delayNextSave(600);
  const saveRequest = page.waitForRequest(request => request.method() === 'PUT');
  const save = page.getByRole('button', { name: 'Save' }).click();
  await saveRequest;
  await page.locator('.markdown-body input[type="checkbox"]').click();
  await save;
  await expect(page.locator('p[role="status"]').last()).toContainText(/^Saved/i);
  await expect(page.locator('.tick-save-bar')).toBeVisible();
  expect(github.files.get('Tasks.md')).toBe('- [x] reversible\n');
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue(original);
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
});

test('unticking after a lost save reply keeps the later draft', async ({ page }) => {
  const original = '- [ ] reversible\n';
  const github = new StandInGitHub({ files: new Map([['Tasks.md', original]]) });
  await openNote(page, github);
  await page.locator('.markdown-body input[type="checkbox"]').click();
  github.loseNextSaveReply();
  const saveRequest = page.waitForRequest(request => request.method() === 'PUT');
  void page.getByRole('button', { name: 'Save' }).click();
  await saveRequest;
  await expect(page.locator('p[role="status"]').last()).toContainText(/could not save/i);
  await page.locator('.markdown-body input[type="checkbox"]').click();
  await expect(page.locator('.tick-save-bar')).toBeVisible();
  expect(github.files.get('Tasks.md')).toBe('- [x] reversible\n');
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue(original);
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
});

test('discarding a tick redraws the original checkbox state', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['Tasks.md', '- [ ] reversible\n']]) });
  await openNote(page, github);
  const checkbox = page.locator('.markdown-body input[type="checkbox"]');
  await checkbox.click();
  await expect(checkbox).toBeChecked();
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await page.getByRole('button', { name: 'Discard for good' }).click();
  await expect(checkbox).not.toBeChecked();
});

test('the bottom save bar and checkbox target stay clear of note content', async ({ page }) => {
  const longText = Array.from({ length: 18 }, (_, index) => `A long paragraph ${index} keeps the note scrollable on a phone.`).join('\n\n');
  const github = new StandInGitHub({ files: new Map([['Tasks.md', `${longText}\n\n- [ ] final task with a [link](https://example.org)\n  - [ ] nested task with enough words to wrap across the phone screen without overlapping the link.\n`]]) });
  await openNote(page, github);
  await page.setViewportSize({ width: 393, height: 852 });
  const checkbox = page.locator('.markdown-body input[type="checkbox"]').first();
  await expect(checkbox).toBeEnabled();
  await expect(page.locator('.task-checkbox-target')).toHaveCount(2);
  const layout = await checkbox.evaluate(input => {
    const target = input.closest('.task-checkbox-target')!;
    const inputRect = input.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    return { inputWidth: inputRect.width, inputHeight: inputRect.height, targetWidth: targetRect.width, targetHeight: targetRect.height };
  });
  expect(layout).toEqual({ inputWidth: 20, inputHeight: 20, targetWidth: 44, targetHeight: 44 });
  await checkbox.locator('xpath=..').click({ position: { x: 35, y: 35 } });
  await expect(checkbox).toBeChecked();
  const bar = page.locator('.tick-save-bar');
  await expect(bar).toBeVisible();
  const geometry = await bar.evaluate(element => {
    const button = element.querySelector('button')!.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return { position: getComputedStyle(element).position, bottom: window.innerHeight - rect.bottom, buttonBottom: window.innerHeight - button.bottom, buttonTop: button.top };
  });
  expect(geometry.position).toBe('fixed');
  expect(geometry.bottom).toBeGreaterThanOrEqual(0);
  expect(geometry.buttonBottom).toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const finalTaskBottom = await page.locator('.markdown-body input[type="checkbox"]').last().evaluate(input => input.getBoundingClientRect().bottom);
  expect(finalTaskBottom).toBeLessThan(await bar.evaluate(element => element.getBoundingClientRect().top));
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

// #5 supplies embedded-note content and the `data-embedded` marker this assertion covers.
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
