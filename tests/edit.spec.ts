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
  expect(github.requests.filter(request => request.path.includes('/git/trees/'))).toHaveLength(1);
  await page.getByRole('button', { name: 'Back' }).click();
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
  page.once('dialog', dialog => { void dialog.accept(); });
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await expect(page.locator('.markdown-body')).toContainText('A readable note');
});

test('base text is stored once and draft storage keys include the repository', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  await editor.fill('one draft update');
  const keys = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('remote-markdown-draft:')));
  expect(keys).toHaveLength(2);
  expect(keys.every(key => key.includes(encodeURIComponent('demo/notes')))).toBeTruthy();
  const draftKey = keys.find(key => !key.endsWith(':base'))!;
  const baseKey = keys.find(key => key.endsWith(':base'))!;
  const base = await page.evaluate(key => localStorage.getItem(key), baseKey);
  const baseRecord = JSON.parse(base ?? 'null') as { sha?: string } | null;
  const draftRecord = JSON.parse(await page.evaluate(key => localStorage.getItem(key), draftKey) ?? 'null') as { sha?: string };
  expect(baseRecord?.sha).toBe(draftRecord.sha);
  await editor.fill('a later draft update');
  expect(await page.evaluate(key => localStorage.getItem(key), baseKey)).toBe(base);
  expect(await page.evaluate(key => localStorage.getItem(key), draftKey)).not.toContain('baseText');
});

test('save and discard controls are above the editor and the viewport height is tracked', async ({ page }) => {
  const github = new StandInGitHub();
  await page.emulateMedia({ colorScheme: 'light' });
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toBeVisible();
  const layout = await page.evaluate(() => {
    const button = document.querySelector('.edit-actions')!;
    const editor = document.querySelector('textarea')!;
    return {
      controlsAboveEditor: Boolean(button.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING),
      visibleHeight: getComputedStyle(document.documentElement).getPropertyValue('--visible-height'),
      editorFontSize: getComputedStyle(editor).fontSize,
    };
  });
  expect(layout.controlsAboveEditor).toBeTruthy();
  expect(parseFloat(layout.visibleHeight)).toBeGreaterThan(0);
  expect(parseFloat(layout.editorFontSize)).toBeGreaterThanOrEqual(16);
});

test('a stale conflict explicitly says the draft is safe', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('local pending change');
  github.changeFromElsewhere('Folder/Read me.md', 'new remote version');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.draft-indicator')).toContainText(/resolve the overlapping changes.*draft is safe/i);
});

test('a draft can be resolved after a newer version already matches it', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  const updated = `${await editor.inputValue()}\n\nLocal change.`;
  await editor.fill(updated);
  github.changeFromElsewhere('Folder/Read me.md', '# changed elsewhere');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Keep yours' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save resolved note' })).toBeDisabled();
  await page.getByRole('button', { name: 'Keep yours' }).click();
  const resolved = await page.getByLabel('Combined note text').inputValue();
  github.changeFromElsewhere('Folder/Read me.md', resolved);
  await page.getByRole('button', { name: 'Save resolved note' }).click();
  await expect(page.locator('.markdown-body')).toContainText('Local change.');
  expect(github.commits).toHaveLength(0);
  expect(github.files.get('Folder/Read me.md')).toContain('Local change.');
});

test('a rejected save reports validation separately', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('invalid content for the stand-in');
  github.rejectNextSave();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText(/rejected/i);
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

test('deleted files are distinguished from token permission failures', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('must remain a draft');
  github.files.delete('Folder/Read me.md');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.draft-indicator')).toContainText(/deleted/i);
  await expect(page.getByRole('button', { name: 'Save draft as new note' })).toBeVisible();
  await expect(page.locator('.markdown-body')).toContainText('must remain a draft');
});

test('invalid UTF-8 is reported as not editable', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['invalid.txt', new Uint8Array([0xff, 0xfe, 0x80])]]) });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await page.getByRole('link', { name: 'invalid.txt', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(/can't be shown as text/i);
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
  github.delayNextSave(1_500);
  const saveButton = page.locator('.edit-actions button').first();
  const pendingPut = page.waitForRequest(request => request.method() === 'PUT');
  const firstSave = saveButton.click();
  await pendingPut;
  await expect(saveButton).toBeDisabled();
  await editor.fill('typed while saving');
  await firstSave;
  await expect(page.locator('.note-panel p[role="status"]').last()).toContainText(/newer edits are still a draft/i);
  await expect(editor).toHaveValue('typed while saving');
  expect(github.commits).toHaveLength(1);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('typed while saving')).toBeVisible();
  expect(github.commits).toHaveLength(2);
});

test('typing during lost-save verification is preserved through reload', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  const sentText = 'first accepted version';
  await editor.fill(sentText);
  github.loseNextSaveReply();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText(/could not save/i);
  expect(github.commits).toHaveLength(1);
  expect(github.files.get('Folder/Read me.md')).toBe(sentText);
  const sentHash = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(item => item.startsWith('remote-markdown-draft:') && !item.endsWith(':base'));
    return key ? (JSON.parse(localStorage.getItem(key) ?? 'null') as { lastSentHash?: string } | null)?.lastSentHash : undefined;
  });
  expect(sentHash).toBeTruthy();
  const remoteHash = await page.evaluate(async text => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }, github.files.get('Folder/Read me.md') as string);
  expect(sentHash).toBe(remoteHash);

  github.delayNextFileRead(3_000);
  const pendingRead = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('/contents/'));
  const retryButton = page.getByRole('button', { name: 'Save' });
  const retry = retryButton.click();
  await pendingRead;
  await expect(page.getByRole('status')).toHaveText('Saving…');
  const newerText = 'typed while GitHub verifies the previous save';
  await editor.fill(newerText);
  await retry;
  await expect(page.locator('.draft-indicator')).toContainText('Saved.');
  expect(github.commits.map(commit => commit.content)).toEqual([sentText, newerText]);
  expect(github.files.get('Folder/Read me.md')).toBe(newerText);
  if (!await editor.isVisible()) await page.getByRole('button', { name: 'Edit' }).click();
  await expect(editor).toHaveValue(newerText);
  await page.reload();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue(newerText);
});

test('returning to a note during its save waits for the new SHA before another edit', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('first version');
  github.delayNextSave(700);
  const putStarted = page.waitForRequest(request => request.method() === 'PUT');
  const firstSave = page.getByRole('button', { name: 'Save' }).click();
  await putStarted;
  await page.evaluate(() => { location.hash = '#/note/Folder/Nested/Child.md'; });
  await expect(page.locator('.note-header h1')).toHaveText('Child');
  await page.evaluate(() => { location.hash = '#/note/Folder/Read%20me.md'; });
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible({ timeout: 5_000 });
  await firstSave;

  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('second version');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('second version')).toBeVisible();
  await expect(page.getByText(/changed on GitHub/i)).toHaveCount(0);
  expect(github.commits.map(commit => commit.content)).toEqual(['first version', 'second version']);
});

test('a missing draft base shows both full versions and can still be saved safely', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  await editor.fill('a draft that must be preserved');
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.endsWith(':base')) localStorage.removeItem(key);
  });
  await page.reload();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('a draft that must be preserved');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The original version is unavailable. Compare both full versions.')).toBeVisible();
  await expect(page.locator('.conflict-versions')).toContainText('a draft that must be preserved');
  await expect(page.locator('.conflict-versions')).toContainText('A readable note');
  await page.getByRole('button', { name: 'Keep yours' }).click();
  await page.getByRole('button', { name: 'Save resolved note' }).click();
  await expect(page.locator('.markdown-body')).toContainText('a draft that must be preserved');
  expect(github.commits).toHaveLength(1);
});

test('a mismatched base SHA keeps the draft visible and lets the reader resolve it', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  await editor.fill('a preserved edit');
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(item => item.startsWith('remote-markdown-draft:') && item.endsWith(':base'))!;
    const base = JSON.parse(localStorage.getItem(key) ?? 'null') as { sha: string; text: string };
    localStorage.setItem(key, JSON.stringify({ ...base, sha: 'different-blob-sha' }));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('a preserved edit');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The original version is unavailable. Compare both full versions.')).toBeVisible();
  await expect(page.locator('.conflict-versions')).toContainText('a preserved edit');
  await expect(page.locator('.conflict-versions')).toContainText('A readable note');
  await page.getByRole('button', { name: 'Keep yours' }).click();
  await page.getByRole('button', { name: 'Save resolved note' }).click();
  await expect(page.locator('.markdown-body')).toContainText('a preserved edit');
  expect(github.commits).toHaveLength(1);
});

test('plain text files are editable', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github, 'Attachments/README.txt');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('# Plain text attachment' + String.fromCharCode(10) + 'Changed.');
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

test('typing after a lost reply advances the base and saves the newer text', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  const sentText = 'first accepted version';
  await editor.fill(sentText);
  github.loseNextSaveReply();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText(/could not save/i);
  const newerText = 'second local version';
  await editor.fill(newerText);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(newerText)).toBeVisible();
  expect(github.commits.map(commit => commit.content)).toEqual([sentText, newerText]);
});

test('a newer draft survives leaving the screen while its save is in flight', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  await editor.fill('first version');
  github.delayNextSave(400);
  const saveResponse = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().includes('/contents/Folder/Read%20me.md'));
  await page.getByRole('button', { name: 'Save' }).click();
  await editor.fill('newer version while saving');
  await page.evaluate(() => { location.hash = '#/note/Folder/Nested/Child.md'; });
  await expect(page.locator('.note-header h1')).toHaveText('Child');
  await saveResponse;
  await page.evaluate(() => { location.hash = '#/note/Folder/Read%20me.md'; });
  await expect(page.locator('.draft-indicator')).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('newer version while saving');
});

test('an offline or deleted note still opens its saved draft', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('recover this offline draft');
  github.goOffline();
  await page.reload();
  await expect(page.locator('.draft-indicator')).toContainText(/draft/i);
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('recover this offline draft');

  github.goOnline();
  await page.reload();
  await expect(page.locator('.draft-indicator')).toContainText(/draft/i);
  github.files.delete('Folder/Read me.md');
  await page.reload();
  await expect(page.locator('.draft-indicator')).toContainText(/draft/i);
});

test('undoing line-ending-normalized edits makes no commit', async ({ page }) => {
  const source = `first${String.fromCharCode(13, 10)}second${String.fromCharCode(13, 10)}`;
  const github = new StandInGitHub({ files: new Map([['notes.md', source]]) });
  await openNote(page, github, 'notes.md');
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByLabel('Note text');
  await editor.fill('temporary change');
  await editor.fill(`first${String.fromCharCode(10)}second${String.fromCharCode(10)}`);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.note-panel p[role="status"]').last()).toHaveText('No changes to save.');
  expect(github.commits).toHaveLength(0);
});

test('preview leaves the editor, shows the draft and saves nothing', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('**Previewed** text');
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.locator('.markdown-body strong')).toHaveText('Previewed');
  await expect(page.locator('.draft-indicator')).toBeVisible();
  expect(github.commits).toHaveLength(0);
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('**Previewed** text');
});

test('untouched lone carriage-return lines are preserved', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['notes.md', `first${String.fromCharCode(13)}legacy${String.fromCharCode(10)}third`]]) });
  await openNote(page, github, 'notes.md');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill(`first${String.fromCharCode(13)}legacy${String.fromCharCode(10)}third changed`);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('changed')).toBeVisible();
  expect(github.files.get('notes.md')).toBe(`first${String.fromCharCode(13)}legacy${String.fromCharCode(10)}third changed`);
});

test('a blank line added after a lone carriage return is not lost', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['notes.md', 'first\rsecond\nthird\nfourth\n']]) });
  await openNote(page, github, 'notes.md');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('first\n\nsecond\nthird\nfourth\n');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
  expect(String(github.files.get('notes.md')).replace(/\r\n|\r/g, '\n')).toBe('first\n\nsecond\nthird\nfourth\n');
});

test('a 10,000-line 660 KB edit completes within five seconds with uniform and mixed endings', async ({ page }) => {
  const lines = Array.from({ length: 10_000 }, (_, index) => `line-${index}-${'x'.repeat(60)}`);
  const source = lines.join(String.fromCharCode(10));
  const mixed = lines.map((line, index) => line + (index === lines.length - 1 ? '' : index % 2 ? String.fromCharCode(10) : String.fromCharCode(13, 10))).join('');
  const github = new StandInGitHub({ files: new Map([['large.md', source], ['mixed-large.md', mixed]]) });
  await openNote(page, github, 'large.md');
  for (const name of ['large.md', 'mixed-large.md']) {
    if (name === 'mixed-large.md') {
      await page.getByRole('button', { name: 'Back' }).click();
      await page.getByRole('link', { name: name.slice(0, -3), exact: true }).click();
    }
    await page.getByRole('button', { name: 'Edit' }).click();
    const editor = page.getByLabel('Note text');
    await editor.press('Control+End');
    await editor.press('Enter');
    await editor.type('changed');
    const started = Date.now();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.draft-indicator')).toHaveText('Saved.', { timeout: 5_000 });
    expect(Date.now() - started).toBeLessThan(5_000);
  }
});

test('an empty note can be saved', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['empty.md', 'not empty']]) });
  await openNote(page, github, 'empty.md');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.draft-indicator')).toHaveText('Saved.');
  expect(github.files.get('empty.md')).toBe('');
});

test('discard requires confirmation', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('draft that should not vanish silently');
  let confirmed = false;
  page.once('dialog', dialog => { confirmed = true; void dialog.accept(); });
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
  expect(confirmed).toBeTruthy();
  await expect(page.getByText('This note has an unsaved draft.')).toHaveCount(0);
  await expect(page.locator('.markdown-body')).toContainText('A readable note');
});

test('localStorage quota failure is visible and text stays on screen', async ({ page }) => {
  const github = new StandInGitHub();
  await openNote(page, github);
  await page.evaluate(() => {
    let index = 0;
    for (const size of [32_768, 256, 32]) {
      const chunk = 'x'.repeat(size);
      try {
        while (true) localStorage.setItem(`filler-${index++}`, chunk);
      } catch {
        // Use the browser's actual quota rather than a simulated storage exception.
      }
    }
  });
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('still visible despite full storage');
  await expect(page.getByRole('alert')).toContainText(/could not keep this draft/i);
  await expect(page.getByLabel('Note text')).toHaveValue('still visible despite full storage');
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
