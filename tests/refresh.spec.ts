import { connect } from './support/app';
import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_FILES, StandInGitHub } from './support/stand-in-github';

test('loads the tree by the commit captured from the branch reference', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  const treeRequests = github.requests.filter(request => request.path.includes('/git/trees/'));
  expect(treeRequests.length).toBeGreaterThan(0);
  expect(treeRequests.every(request => request.path.endsWith(`/${github.headCommitSha()}`))).toBeTruthy();
});
test('encodes each branch path segment separately', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await page.evaluate(() => {
    const key = 'remote-markdown-settings';
    const settings = JSON.parse(localStorage.getItem(key)!);
    settings.branch = 'feature/refresh';
    localStorage.setItem(key, JSON.stringify(settings));
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await expect.poll(() => github.requests.some(request => request.path.endsWith('/git/ref/heads/feature/refresh'))).toBeTruthy();
});

async function openNote(page: Page) {
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
}

test('checks branch changes conditionally and shows them without replacing the current note', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await expect.poll(() => github.requests.some(request => request.path.endsWith('/git/ref/heads/main') && request.headers['if-none-match'])).toBeTruthy();
  await expect.poll(() => github.requests.some(request => request.path.endsWith('/git/ref/heads/main') && request.status === 304)).toBeTruthy();
  await expect(page.getByRole('button', { name: 'Changes available' })).toHaveCount(0);

  await openNote(page);
  github.changeFromElsewhere('Folder/Read me.md', '# Changed elsewhere');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('button', { name: 'Changes available' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
  await page.getByRole('button', { name: 'Changes available' }).click();
  await expect(page.getByRole('heading', { name: 'Changed elsewhere' })).toBeVisible();
  await expect(page.getByText('Changes available')).toHaveCount(0);
});

test('the folder change notice refreshes before the note is opened', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  github.changeFromElsewhere('Folder/Read me.md', '# Folder refresh result');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('button', { name: 'Changes available' })).toBeVisible();
  await page.getByRole('button', { name: 'Changes available' }).click();
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  await page.getByRole('link', { name: 'Folder' }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  await expect(page.getByRole('heading', { name: 'Folder refresh result' })).toBeVisible();
});

test('checks again when visible and on the minute, but stays quiet while hidden', async ({ page }) => {
  await page.clock.install();
  const github = new StandInGitHub();
  await connect(page, github);
  await expect.poll(() => github.requests.some(request => request.path.endsWith('/git/ref/heads/main'))).toBeTruthy();
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }));
  github.changeFromElsewhere('Folder/Read me.md', '# Visible update');
  const previousChecks = github.requests.filter(request => request.path.endsWith('/git/ref/heads/main')).length;
  await page.clock.fastForward(60_000);
  expect(github.requests.filter(request => request.path.endsWith('/git/ref/heads/main'))).toHaveLength(previousChecks);
  await expect(page.getByText('Changes available')).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.getByRole('button', { name: 'Changes available' }).click();
  await expect(page.getByText('Changes available')).toHaveCount(0);
  github.changeFromElsewhere('Folder/Read me.md', '# Minute update');
  await page.clock.fastForward(60_000);
  await expect(page.getByText('Changes available')).toBeVisible();
});

test('refreshing an unchanged note does not say the draft changed', async ({ page }) => {
  const github = new StandInGitHub();
  let blobReplies = 0;
  page.on('response', response => { if (response.url().includes('/git/blobs/')) blobReplies += 1; });
  await connect(page, github);
  await openNote(page);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('# Unchanged draft');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  expect(blobReplies).toBe(1);
  await expect(page.getByLabel('Note text')).toHaveValue('# Unchanged draft');
  await expect(page.getByText('This note changed on GitHub', { exact: false })).toHaveCount(0);
});

test('refreshing an unchanged note does not download the note again', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await openNote(page);
  const blobCount = github.requests.filter(request => request.path.includes('/git/blobs/')).length;
  github.delayNextBlob(200);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  await page.waitForTimeout(300);
  expect(github.requests.filter(request => request.path.includes('/git/blobs/'))).toHaveLength(blobCount);
});

test('refresh updates the file list while keeping a note draft untouched', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await openNote(page);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('# My phone draft');
  github.changeFromElsewhere('Folder/Read me.md', '# New GitHub text');
  github.changeFromElsewhere('New folder/New note.md', '# New file');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('# My phone draft');
  await expect(page.getByRole('status')).toContainText('This note changed on GitHub');
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'New folder' }).click();
  await expect(page.getByRole('link', { name: 'New note' })).toBeVisible();
});

test('pulling down at the top refreshes the open note', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await openNote(page);
  github.changeFromElsewhere('Folder/Read me.md', '# Refreshed by gesture');
  await page.evaluate(() => {
    const target = document.body;
    const touch = (clientY: number, clientX = 100) => ({ clientX, clientY } as Touch);
    const dispatchTouch = (type: string, touches: Touch[], changedTouches: Touch[]) => {
      const event = new Event(type, { bubbles: true }) as TouchEvent;
      Object.defineProperties(event, { touches: { value: touches }, changedTouches: { value: changedTouches } });
      target.dispatchEvent(event);
    };
    dispatchTouch('touchstart', [touch(24)], [touch(24)]);
    // A finger wobbles sideways before it pulls, and iOS scrolls past the top while it does.
    dispatchTouch('touchmove', [touch(25, 103)], [touch(25, 103)]);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: -60 });
    dispatchTouch('touchmove', [touch(130)], [touch(130)]);
  });
  const progress = page.locator('.refresh-progress');
  await expect(progress).toHaveText('Release to refresh');
  github.delayNextTree(400);
  await page.evaluate(() => {
    const event = new Event('touchend', { bubbles: true }) as TouchEvent;
    Object.defineProperties(event, {
      touches: { value: [] },
      changedTouches: { value: [{ clientX: 100, clientY: 130 } as Touch] },
    });
    document.body.dispatchEvent(event);
  });
  await expect(progress).toHaveText('Refreshing…');
  await expect(page.getByRole('heading', { name: 'Refreshed by gesture' })).toBeVisible();
  await expect(progress).toHaveText('Updated with the latest changes');
  await expect(progress).toBeEmpty();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(progress).toHaveText('Already up to date');
});

test('a refresh after the change notice says it updated, and a failed one never does', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  const progress = page.locator('.refresh-progress');
  github.changeFromElsewhere('Folder/Read me.md', '# Newer');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.getByRole('button', { name: 'Changes available' }).click();
  await expect(progress).toHaveText('Updated with the latest changes');
  await expect(progress).toBeEmpty();
  github.goOffline();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('.refresh-error')).toBeVisible();
  await expect(progress).toBeEmpty();
});

test('a save during refresh keeps the newly saved file SHA', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await openNote(page);
  github.delayNextTree(2000);
  const treeCount = () => github.requests.filter(request => request.path.includes('/git/trees/')).length;
  const before = treeCount();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect.poll(treeCount).toBe(before + 1);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('# Save won the race');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Save won the race' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Read me' }).click();
  await expect(page.getByRole('heading', { name: 'Save won the race' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('# Saved after refresh');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Saved after refresh' })).toBeVisible();
});

test('a successful save advances the known commit without showing the change indicator', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await openNote(page);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('# My saved text');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'My saved text' })).toBeVisible();
  await expect(page.getByText('Changes available')).toHaveCount(0);
  expect(github.commits).toHaveLength(1);
});

test('a failed refresh keeps the current note on screen and can be retried', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await openNote(page);
  github.changeFromElsewhere('Folder/Read me.md', '# New GitHub text');
  github.goOffline();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
  await expect(page.locator('.refresh-error')).toContainText('offline');
  github.goOnline();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('heading', { name: 'New GitHub text' })).toBeVisible();
});

test('refresh leaves a conflict choice screen and its draft untouched', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await openNote(page);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('# Keep this draft');
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.endsWith(':base')) localStorage.removeItem(key);
  });
  await page.reload();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The original version is unavailable. Compare both full versions.')).toBeVisible();
  const versions = page.locator('.conflict-versions');
  await expect(versions).toContainText('Keep this draft');
  github.changeFromElsewhere('Folder/Read me.md', '# Remote changed during conflict');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(versions).toContainText('Keep this draft');
  await expect(versions).toContainText('A readable note');
  await expect(page.getByRole('button', { name: 'Keep yours' })).toBeVisible();
});

test('a failed refresh keeps a note draft safe and names the shared read failure', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await openNote(page);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Note text').fill('# Phone draft');
  github.changeFromElsewhere('Folder/Read me.md', '# New remote version');
  github.failNextBlobRead(500);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByLabel('Note text')).toHaveValue('# Phone draft');
  await expect(page.getByText('GitHub is having a problem', { exact: false })).toBeVisible();
  await expect(page.getByText('Your draft is safe on this device.', { exact: false })).toBeVisible();
});

test('a failed note read during refresh keeps content and does not claim the note is gone', async ({ page }) => {
  const github = new StandInGitHub();
  await connect(page, github);
  await openNote(page);
  github.changeFromElsewhere('Folder/Read me.md', '# New remote version');
  github.failNextBlobRead(500);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
  await expect(page.getByText('GitHub is having a problem', { exact: false })).toBeVisible();
  await expect(page.getByText('no longer available on GitHub', { exact: false })).toHaveCount(0);
  await expect(page.getByText('draft', { exact: false })).toHaveCount(0);
});

test('a moved note can be opened at its new path and the old route stays readable', async ({ page }) => {
  const files = new Map(DEFAULT_FILES);
  const text = files.get('Folder/Read me.md')!;
  const github = new StandInGitHub({ files });
  await connect(page, github);
  await openNote(page);
  github.files.delete('Folder/Read me.md');
  github.files.set('Moved/Read me.md', text);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText('This note was deleted or moved on GitHub')).toBeVisible();
  await page.getByRole('button', { name: 'Open moved note' }).click();
  await expect(page.getByRole('heading', { name: 'A readable note' })).toBeVisible();
});
