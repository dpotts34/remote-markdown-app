import { expect, test, type Page } from '@playwright/test';
import { connect } from './support/app';
import { StandInGitHub } from './support/stand-in-github';

async function connected(page: Page, github = new StandInGitHub()) {
  await connect(page, github);
  return github;
}

test('a new note starts in its folder and is saved once without fetching its contents', async ({ page }) => {
  const github = await connected(page);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByRole('button', { name: 'New note' }).click();
  await expect(page.getByLabel('Folder', { exact: true })).toHaveText('Notes repo / Folder');
  await page.getByLabel('Title').fill('Field notes');
  await page.getByRole('button', { name: 'Create note' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('');
  await page.getByLabel('Note text').fill('# First entry');
  const priorBlobReads = github.requests.filter(request => request.method === 'GET' && request.path.includes('/git/blobs/')).length;
  await page.getByRole('button', { name: 'Save' }).click();
  expect(github.requests.filter(request => request.method === 'GET' && request.path.includes('/git/blobs/'))).toHaveLength(priorBlobReads);
  await expect(page.getByRole('heading', { name: 'Field notes' })).toBeVisible();
  expect(github.files.get('Folder/Field notes.md')).toBe('# First entry');
  expect(github.commits.filter(commit => commit.path === 'Folder/Field notes.md')).toHaveLength(1);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('link', { name: 'Field notes' })).toBeVisible();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  await expect(page.getByRole('link', { name: 'Field notes' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Changes available' })).toHaveCount(0);
});

test('invalid and case-insensitive duplicate note titles explain the restriction', async ({ page }) => {
  const github = await connected(page);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByRole('button', { name: 'New note' }).click();
  const title = page.getByLabel('Title');
  for (const invalid of ['bad?', 'bad#title', 'bad^title', 'bad[title', 'bad/title', 'bad\\title', 'bad:title', 'bad*title', 'bad"title', 'bad<title', 'bad>title', 'bad|title', 'bad\u0001title', '.hidden', 'trailing.', ' leading', 'NUL', 'COM9', 'LPT1', 'a'.repeat(253)]) {
    await title.fill(invalid);
    await expect(page.getByRole('button', { name: 'Create note' })).toBeDisabled();
    await expect(page.getByRole('alert')).toBeVisible();
  }
  await title.fill('field notes');
  await expect(page.getByRole('button', { name: 'Create note' })).toBeEnabled();
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('safe draft');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'field notes' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('link', { name: 'field notes' })).toBeVisible();
  await page.getByRole('button', { name: 'New note' }).click();
  await title.fill('FIELD NOTES');
  await expect(page.getByRole('button', { name: 'Create note' })).toBeDisabled();
  expect(github.commits.filter(commit => commit.path.toLowerCase() === 'folder/field notes.md')).toHaveLength(1);
});

test('duplicate titles compare Unicode-normalized names', async ({ page }) => {
  await connected(page, new StandInGitHub({ files: new Map([['Folder/Café.md', 'existing note']]) }));
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByLabel('Title').fill('Cafe\u0301');
  await expect(page.getByRole('button', { name: 'Create note' })).toBeDisabled();
  await expect(page.getByText(/Unicode spelling/i)).toBeVisible();
});

test('a missing note can be created and a path collision keeps a draft that can be renamed', async ({ page }) => {
  const github = await connected(page);
  await page.goto('/#/note/Folder%2FNew%20note.md');
  await page.getByRole('button', { name: 'Create note' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('New note');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('my new text');
  github.changeFromElsewhere('Folder/New note.md', 'other text');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText('created elsewhere');
  await expect(page.getByLabel('Note text')).toHaveValue('my new text');
  await page.getByRole('button', { name: 'Choose another name' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('New note');
  await expect(page.getByText(/name is now taken/i)).toBeVisible();
  await page.getByLabel('Title').fill('Different name');
  await page.getByRole('button', { name: 'Create note' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('my new text');
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Different name Draft' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'New note Draft' })).toHaveCount(0);
});

test('an unsaved new note survives reload and is findable as a draft in its folder', async ({ page }) => {
  await connected(page);
  await page.goto('/#/create/Folder?title=Persistent');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('kept on this phone');
  await page.reload();
  await page.goto('/#/folder/Folder');
  await expect(page.getByText('Draft')).toBeVisible();
  await page.getByRole('link', { name: 'Persistent Draft' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('kept on this phone');
});

test('opening a new-note draft goes straight to its editor', async ({ page }) => {
  await connected(page);
  await page.goto('/#/create/Folder?title=Persistent');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('kept on this phone');
  await page.goto('/#/folder/Folder');
  await page.getByRole('link', { name: 'Persistent Draft' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('kept on this phone');
  await expect(page.getByLabel('Title')).toHaveCount(0);
});

test('a blank create draft can be discarded and Back does not leave an empty draft', async ({ page }) => {
  await connected(page);
  await page.goto('/#/create/Folder?title=Untyped');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.goto('/#/folder/Folder');
  await expect(page.getByRole('link', { name: 'Untyped Draft' })).toHaveCount(0);
  await page.goto('/#/create/Folder?title=Typed');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('draft text');
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard for good' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.goto('/#/folder/Folder');
  await expect(page.getByRole('link', { name: 'Typed Draft' })).toHaveCount(0);
});

test('new-note drafts are listed by name before sign-out removes them', async ({ page }) => {
  await connected(page);
  await page.goto('/#/create/Folder?title=Unsaved%20note');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('unsaved text');
  await page.goto('/#/folder/Folder');
  await expect(page.getByRole('link', { name: 'Unsaved note Draft' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Folder/Unsaved note.md')).toBeVisible();
  await dialog.getByRole('button', { name: 'Sign out and remove drafts' }).click();
  await expect(page.getByRole('button', { name: 'Connect to Notes repo' })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('remote-markdown-draft:')))).toEqual([]);
});

test('a lost create reply is confirmed by reading back the exact saved text', async ({ page }) => {
  const github = await connected(page);
  await page.goto('/#/create/Folder?title=Reply%20lost');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('accepted despite lost reply');
  github.loseNextSaveReply();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Reply lost' })).toBeVisible();
  expect(github.files.get('Folder/Reply lost.md')).toBe('accepted despite lost reply');
  expect(github.commits.filter(commit => commit.path === 'Folder/Reply lost.md')).toHaveLength(1);
});

test('a lost reply can be retried after the user edits the draft', async ({ page }) => {
  const github = await connected(page);
  await page.goto('/#/create/Folder?title=Retry%20after%20reply');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('first text');
  github.loseNextSaveReply();
  github.failNextFileRead();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('p[role=status]').filter({ hasText: 'Could not save' })).toBeVisible();
  await page.getByLabel('Note text').fill('edited after reply');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Retry after reply' })).toBeVisible();
  expect(github.files.get('Folder/Retry after reply.md')).toBe('edited after reply');
  expect(github.commits.filter(commit => commit.path === 'Folder/Retry after reply.md')).toHaveLength(2);
});

test('a folder-qualified faded link creates its target folder and note', async ({ page }) => {
  const github = await connected(page, new StandInGitHub({ files: new Map([
    ['Folder/Read me.md', 'Open [[Missing folder/New note]].'],
  ]) }));
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  await page.getByRole('link', { name: 'Missing folder/New note' }).click();
  await page.getByRole('button', { name: 'Create note' }).click();
  await expect(page.getByLabel('Folder', { exact: true })).toHaveText('Notes repo / Folder / Missing folder');
  await expect(page.getByLabel('Title')).toHaveValue('New note');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('followed the link');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'New note' })).toBeVisible();
  expect(github.files.get('Folder/Missing folder/New note.md')).toBe('followed the link');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'Read me' })).toBeVisible();
  
  await expect(page.locator('a.is-missing')).toHaveCount(0);
});

test('a search started from a folder suggests that folder, and a missing attachment offers no note creation', async ({ page }) => {
  await connected(page, new StandInGitHub({ files: new Map([
    ['Folder/Read me.md', 'Open [[missing-image.png]].'],
  ]) }));
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  await page.getByLabel('Find a note').fill('does not exist');
  await page.getByRole('button', { name: 'New note' }).click();
  await expect(page.getByLabel('Folder', { exact: true })).toHaveText('Notes repo / Folder');
  await page.goto('/#/note/Folder%2FRead%20me.md');
  await page.getByRole('link', { name: 'missing-image.png' }).click();
  await expect(page.getByRole('button', { name: 'Create note' })).toHaveCount(0);
});
test('refresh leaves an open create form untouched', async ({ page }) => {
  const github = await connected(page);
  await page.getByRole('link', { name: 'Folder', exact: true }).click();
  github.delayNextTree(100);
  const refreshedTree = page.waitForResponse(response => new URL(response.url()).pathname.includes('/git/trees/'));
  await page.getByRole('button', { name: 'Refresh' }).click();
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByLabel('Title').fill('Still here');
  await refreshedTree;
  await expect(page.getByLabel('Title')).toHaveValue('Still here');
  await expect(page.getByRole('button', { name: 'Create note' })).toBeEnabled();
});

test('refresh leaves an open new-note draft untouched', async ({ page }) => {
  const github = await connected(page);
  await page.goto('/#/create/Folder?title=Refreshing%20draft');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('text held during refresh');
  await page.goto('/#/folder/Folder');
  github.delayNextTree(100);
  const refreshedTree = page.waitForResponse(response => new URL(response.url()).pathname.includes('/git/trees/'));
  await page.getByRole('button', { name: 'Refresh' }).click();
  await page.getByRole('link', { name: 'Refreshing draft Draft' }).click();
  await refreshedTree;
  await expect(page.getByLabel('Note text')).toHaveValue('text held during refresh');
});

test('faded links suggest a folder near the note they are in', async ({ page }) => {
  await connected(page, new StandInGitHub({ files: new Map([
    ['Area/Area/Current.md', '[[Bare]] [[topics/Shared]] [[Nowhere/Deep]] [[Bare heading#Part]] [markdown](Plain%20note.md) [parent](../Upper.md)'],
    ['Area/Topics/Known.md', 'known'],
  ]) }));
  for (const [link, folder, title] of [
    ['Bare', 'Area/Area', 'Bare'],
    ['topics/Shared', 'Area/Topics', 'Shared'],
    ['Nowhere/Deep', 'Area/Area/Nowhere', 'Deep'],
    ['Bare heading', 'Area/Area', 'Bare heading'],
    ['markdown', 'Area/Area', 'Plain note'],
    ['parent', 'Area', 'Upper'],
  ]) {
    await page.goto('/#/note/Area%2FArea%2FCurrent.md');
    await page.getByRole('link', { name: link, exact: true }).click();
    await page.getByRole('button', { name: 'Create note' }).click();
    await expect(page.getByLabel('Folder', { exact: true })).toHaveText(`Notes repo / ${folder.replaceAll('/', ' / ')}`);
    await expect(page.getByLabel('Title')).toHaveValue(title);
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByRole('heading', { name: 'Current' })).toBeVisible();
  }
});

test('a note in a new folder is listed as a draft and after saving, without a refresh', async ({ page }) => {
  await connected(page, new StandInGitHub({ files: new Map([['Area/Current.md', '[[Fresh/Idea]]']]) }));
  await page.goto('/#/note/Area%2FCurrent.md');
  await page.getByRole('link', { name: 'Fresh/Idea' }).click();
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('text');
  await page.goto('/#/folder/Area');
  await page.getByRole('link', { name: 'Fresh' }).click();
  await page.getByRole('link', { name: 'Idea Draft' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.markdown-body')).toContainText('text');
  await page.goto('/#/folder/Area');
  await page.getByRole('link', { name: 'Fresh' }).click();
  await expect(page.getByRole('link', { name: 'Idea', exact: true })).toBeVisible();
});

test('renaming a draft cannot replace another draft', async ({ page }) => {
  const github = await connected(page);
  await page.goto('/#/create/Folder?title=Second');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('second text');
  await page.goto('/#/create/Folder?title=First');
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('first text');
  github.changeFromElsewhere('Folder/First.md', 'other text');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Choose another name' }).click();
  await page.getByLabel('Title').fill('Second');
  await expect(page.getByRole('button', { name: 'Create note' })).toBeDisabled();
  await page.getByLabel('Title').fill('Third');
  await page.getByRole('button', { name: 'Create note' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('first text');
  await page.goto('/#/folder/Folder');
  await page.getByRole('link', { name: 'Second Draft' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('second text');
});

test('the folder for a new note is chosen by walking through the folders', async ({ page }) => {
  const github = await connected(page, new StandInGitHub({ files: new Map([
    ['Area/Projects/Garden/Plan.md', 'x'], ['Area/Topics/Known.md', 'x'], ['Other/Note.md', 'x'], ['.hidden/Secret.md', 'x'],
  ]) }));
  await page.getByRole('link', { name: 'Other', exact: true }).click();
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByLabel('Title').fill('Beds');
  const chosen = page.getByLabel('Folder', { exact: true });
  const inside = page.getByRole('list', { name: 'Folders inside' });
  await expect(chosen).toHaveText('Notes repo / Other');
  await expect(inside).toHaveCount(0);
  await page.getByRole('button', { name: 'Change' }).click();
  await expect(page.getByText('No folders inside this one.')).toBeVisible();
  await chosen.getByRole('link', { name: 'Notes repo' }).click();
  await expect(inside.getByRole('button')).toHaveText([/Area/, /Other/]);
  await inside.getByRole('button', { name: 'Area' }).click();
  await expect(inside.getByRole('button')).toHaveText([/Projects/, /Topics/]);
  await inside.getByRole('button', { name: 'Projects' }).click();
  await inside.getByRole('button', { name: 'Garden' }).click();
  await chosen.getByRole('link', { name: 'Projects' }).click();
  await expect(chosen).toHaveText('Notes repo / Area / Projects');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(inside).toHaveCount(0);
  await page.getByRole('button', { name: 'Create note' }).click();
  await page.getByLabel('Note text').fill('carrots');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.markdown-body')).toContainText('carrots');
  expect(github.files.get('Area/Projects/Beds.md')).toBe('carrots');
});
