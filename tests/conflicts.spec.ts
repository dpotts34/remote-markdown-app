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

test('overlapping changes can be chosen and a choice survives reload', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const original = await page.getByLabel('Note text').inputValue();
  await page.getByLabel('Note text').fill(original.replace('a note quote', 'my quote'));
  github.changeFromElsewhere('Folder/Read me.md', original.replace('a note quote', 'GitHub quote'));
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.conflict-versions')).toContainText('my quote');
  await expect(page.locator('.conflict-versions')).toContainText('GitHub quote');
  await page.getByRole('button', { name: 'Keep GitHub' }).click();
  const selected = await page.getByLabel('Combined note text').inputValue();
  github.changeFromElsewhere('Folder/Read me.md', selected.replace('# A readable note', '# New remote heading'));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Keep GitHub' })).toBeVisible();
  await page.getByRole('button', { name: 'Save resolved note' }).click();
  await expect(page.locator('.markdown-body')).toContainText('GitHub quote');
  await expect(page.locator('.markdown-body')).toContainText('New remote heading');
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

test('keeping both conflicting versions keeps both changes', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const original = await page.getByLabel('Note text').inputValue();
  await page.getByLabel('Note text').fill(original.replace('a note quote', 'my quote'));
  github.changeFromElsewhere('Folder/Read me.md', original.replace('a note quote', 'GitHub quote'));
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Keep both' }).click();
  await page.getByRole('button', { name: 'Save resolved note' }).click();
  await expect(page.locator('.markdown-body')).toContainText('my quote');
  await expect(page.locator('.markdown-body')).toContainText('GitHub quote');
});

test('hand-edited conflict results still ask before choosing a side after reload', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const original = await page.getByLabel('Note text').inputValue();
  await page.getByLabel('Note text').fill(original.replace('a note quote', 'my quote'));
  github.changeFromElsewhere('Folder/Read me.md', original.replace('a note quote', 'GitHub quote'));
  await page.getByRole('button', { name: 'Save' }).click();
  const result = page.getByLabel('Combined note text');
  await result.fill('Hand-edited final text');
  await page.reload();
  await expect(page.getByLabel('Combined note text')).toHaveValue('Hand-edited final text');
  page.once('dialog', dialog => { void dialog.dismiss(); });
  await page.getByRole('button', { name: 'Keep GitHub' }).click();
  await expect(page.getByLabel('Combined note text')).toHaveValue('Hand-edited final text');
  await expect(page.getByRole('button', { name: 'Save resolved note' })).toBeEnabled();
});

test('choosing a conflict preserves text containing a Unicode line separator', async ({ page }) => {
  const original = 'Important start\u2028pasted rest\nshared';
  const github = new StandInGitHub({ files: new Map([['Folder/Read me.md', original]]) });
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('Important start\u2028pasted rest\nmy version');
  github.changeFromElsewhere('Folder/Read me.md', 'Important start\u2028pasted rest\nGitHub version');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Keep yours' }).click();
  await page.getByRole('button', { name: 'Save resolved note' }).click();
  expect(github.files.get('Folder/Read me.md')).toContain('Important start\u2028pasted rest');
  expect(github.files.get('Folder/Read me.md')).toContain('my version');
});

test('whole-result edits are not replaced without confirmation', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const original = await page.getByLabel('Note text').inputValue();
  await page.getByLabel('Note text').fill(original.replace('a note quote', 'my quote'));
  github.changeFromElsewhere('Folder/Read me.md', original.replace('a note quote', 'GitHub quote'));
  await page.getByRole('button', { name: 'Save' }).click();
  const result = page.getByLabel('Combined note text');
  await result.fill('Hand-edited final text');
  page.once('dialog', dialog => { void dialog.dismiss(); });
  await page.getByRole('button', { name: 'Keep GitHub' }).click();
  await expect(result).toHaveValue('Hand-edited final text');
  await expect(page.getByRole('button', { name: 'Save resolved note' })).toBeEnabled();
});

test('a remote first-line change and local append do not join the final base line', async ({ page }) => {
  const github = new StandInGitHub();
  github.changeFromElsewhere('Folder/Read me.md', ['a', 'x', 'b'].join(String.fromCharCode(10)));
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('a\nx\nb\nc');
  github.changeFromElsewhere('Folder/Read me.md', 'A\nx\nb');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.markdown-body')).toContainText('A');
  expect(github.files.get('Folder/Read me.md')).toBe('A\nx\nb\nc');
});

test('a BOM and mixed line endings survive independent edits', async ({ page }) => {
  const github = new StandInGitHub();
  github.changeFromElsewhere('Folder/Read me.md', '\uFEFFa\r\nx\nb');
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('a\nx\nb\nc');
  github.changeFromElsewhere('Folder/Read me.md', '\uFEFFA\r\nx\nb');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.markdown-body')).toContainText('c');
  expect(github.files.get('Folder/Read me.md')).toBe('\uFEFFA\r\nx\nb\nc');
});

test('edits typed during a delayed conflict check survive the merge', async ({ page }) => {
  const github = new StandInGitHub();
  github.changeFromElsewhere('Folder/Read me.md', 'a\nx\nb');
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  await editor.fill('a\nx\nb\nc');
  github.changeFromElsewhere('Folder/Read me.md', 'A\nx\nb');
  github.delayNextFileRead(1_000);
  const before = github.requests.filter(request => request.method === 'GET' && request.path.endsWith('/contents/Folder/Read%20me.md')).length;
  const saving = page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => github.requests.filter(request => request.method === 'GET' && request.path.endsWith('/contents/Folder/Read%20me.md')).length).toBeGreaterThan(before);
  await editor.fill('a\nx\nb\nc\nd');
  await saving;
  await expect(page.locator('.markdown-body')).toContainText('A');
  expect(github.files.get('Folder/Read me.md')).toBe('A\nx\nb\nc\nd');
});

test('a rate-limited latest-version read preserves the conflict draft', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  const text = (await editor.inputValue()).replace('- second item', '- local item');
  await editor.fill(text);
  github.changeFromElsewhere('Folder/Read me.md', '# Remote version');
  github.delayNextSave(300);
  const before = github.requests.filter(request => request.method === 'PUT').length;
  const saving = page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => github.requests.filter(request => request.method === 'PUT').length).toBeGreaterThan(before);
  github.limitNextRequest('short', 20);
  await saving;
  await expect(page.getByRole('status')).toContainText('GitHub is limiting requests.');
  await expect(editor).toHaveValue(text);
});

test('an expired token while reading latest version preserves the conflict draft', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  const text = (await editor.inputValue()).replace('- second item', '- local item');
  await editor.fill(text);
  github.changeFromElsewhere('Folder/Read me.md', '# Remote version');
  github.delayNextSave(300);
  const before = github.requests.filter(request => request.method === 'PUT').length;
  const saving = page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => github.requests.filter(request => request.method === 'PUT').length).toBeGreaterThan(before);
  github.expireToken();
  await saving;
  await expect(page.getByRole('status')).toContainText('This access token is no longer valid.');
  await expect(editor).toHaveValue(text);
});

test('a timed-out latest-version read preserves the conflict draft', async ({ page }) => {
  test.setTimeout(35_000);
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  const text = (await editor.inputValue()).replace('- second item', '- local item');
  await editor.fill(text);
  github.changeFromElsewhere('Folder/Read me.md', '# Remote version');
  github.delayNextFileRead(21_000);
  const before = github.requests.filter(request => request.method === 'PUT').length;
  const saving = page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => github.requests.filter(request => request.method === 'PUT').length).toBeGreaterThan(before);
  await saving;
  await expect(page.getByRole('status')).toContainText('GitHub did not answer in time.', { timeout: 25_000 });
  await expect(editor).toHaveValue(text);
});

test('a deleted note draft can be recreated after reopening the app', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('Draft to keep as a new note.');
  github.files.delete('Folder/Read me.md');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Save draft as new note' })).toBeVisible();
  await page.getByRole('button', { name: 'Save draft as new note' }).click();
  await expect(page.locator('.markdown-body')).toContainText('Draft to keep as a new note.');
  expect(github.files.get('Folder/Read me.md')).toBe('Draft to keep as a new note.');
});
