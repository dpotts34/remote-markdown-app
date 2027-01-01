import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_REPO, FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

const PATH = 'Area/List.md';
const ORIGINAL = '# List\n\nintro\n\none\n\n- [ ] first\n- [ ] second\n\nlast\n';
const OTHER_CHANGE = ORIGINAL.replace('last', 'last\n\nadded elsewhere').replace('# List', '# List\n\n- [ ] new elsewhere');

async function connect(page: Page, github: StandInGitHub) {
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
}

async function open(page: Page, files: Array<[string, string]> = [[PATH, ORIGINAL]], options: { truncated?: boolean } = {}) {
  const github = new StandInGitHub({ files: new Map(files), ...options });
  await connect(page, github);
  await page.goto(`/#/note/${encodeURIComponent(PATH)}`);
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
  return github;
}

const content = (github: StandInGitHub, path = PATH) => String(github.files.get(path));
const editor = (page: Page) => page.getByLabel('Note text');
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true });

test('typing after a combined save fails keeps the change from elsewhere', async ({ page }) => {
  const github = await open(page);
  await page.getByRole('button', { name: 'Edit' }).click();
  await editor(page).fill(ORIGINAL.replace('one', 'one edited'));
  github.changeFromElsewhere(PATH, OTHER_CHANGE);
  let puts = 0;
  await page.route('https://api.github.com/**', async route => {
    if (route.request().method() === 'PUT' && ++puts === 2) await route.abort('failed');
    else await route.fallback();
  });
  await save(page).click();
  await expect(page.locator('.draft-indicator, .note-panel > p[role="status"]').filter({ hasText: /could not save/i })).toBeVisible();
  await expect(editor(page)).toHaveValue(/added elsewhere/);
  await editor(page).press('Control+End');
  await editor(page).pressSequentially('!');
  await save(page).click();
  await expect(page.locator('.markdown-body')).toContainText('added elsewhere');
  expect(content(github)).toBe(`${OTHER_CHANGE.replace('one', 'one edited')}!`);
});

test('typing during a combined save keeps the change from elsewhere and the cursor', async ({ page }) => {
  const github = await open(page);
  await page.getByRole('button', { name: 'Edit' }).click();
  await editor(page).fill(ORIGINAL.replace('one', 'one edited'));
  await editor(page).evaluate((element: HTMLTextAreaElement) => {
    const at = element.value.indexOf('one edited') + 'one edited'.length;
    element.setSelectionRange(at, at);
  });
  github.changeFromElsewhere(PATH, OTHER_CHANGE);
  let puts = 0;
  await page.route('https://api.github.com/**', async route => {
    if (route.request().method() === 'PUT' && ++puts === 2) await new Promise(resolve => setTimeout(resolve, 1_500));
    await route.fallback();
  });
  await save(page).click();
  await expect(editor(page)).toHaveValue(/added elsewhere/);
  await editor(page).pressSequentially(' again');
  await expect(page.getByText('Saved. Newer edits are still a draft.')).toBeVisible();
  await save(page).click();
  await expect(page.locator('.markdown-body')).toContainText('one edited again');
  expect(content(github)).toBe(OTHER_CHANGE.replace('one', 'one edited again'));
});

test('ticking after a combined save fails ticks the box that was tapped', async ({ page }) => {
  const github = await open(page);
  await page.locator('.markdown-body li', { hasText: 'first' }).getByRole('checkbox').click();
  github.changeFromElsewhere(PATH, OTHER_CHANGE);
  let puts = 0;
  await page.route('https://api.github.com/**', async route => {
    if (route.request().method() === 'PUT' && ++puts === 2) await route.abort('failed');
    else await route.fallback();
  });
  await save(page).click();
  await expect(page.locator('.draft-indicator, .note-panel > p[role="status"]').filter({ hasText: /could not save/i })).toBeVisible();
  await page.locator('.markdown-body li', { hasText: 'second' }).getByRole('checkbox').click();
  await save(page).click();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  expect(content(github)).toBe(OTHER_CHANGE.replace('[ ] first', '[x] first').replace('[ ] second', '[x] second'));
});

test('a conflict can be resolved part by part after hand-editing and reopening', async ({ page }) => {
  const github = await open(page);
  await page.getByRole('button', { name: 'Edit' }).click();
  await editor(page).fill(ORIGINAL.replace('one', 'mine one').replace('last', 'mine last'));
  github.changeFromElsewhere(PATH, ORIGINAL.replace('one', 'theirs one').replace('last', 'theirs last'));
  await save(page).click();
  await page.getByLabel('Combined note text').fill('combined by hand');
  await page.reload();
  await expect(page.getByLabel('Combined note text')).toHaveValue('combined by hand');
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Keep GitHub' }).first().click();
  await expect(page.getByRole('button', { name: 'Save resolved note' })).toBeDisabled();
  await page.getByRole('button', { name: 'Keep yours' }).last().click();
  await page.getByRole('button', { name: 'Save resolved note' }).click();
  await expect(page.locator('.markdown-body')).toContainText('theirs one');
  expect(content(github)).toBe(ORIGINAL.replace('one', 'theirs one').replace('last', 'mine last'));
});

test('undoing an edit after a lost reply also undoes it on GitHub', async ({ page }) => {
  const github = await open(page);
  await page.getByRole('button', { name: 'Edit' }).click();
  await editor(page).fill(ORIGINAL.replace('one', 'WRONG'));
  github.loseNextSaveReply();
  await save(page).click();
  await expect(page.locator('.draft-indicator, .note-panel > p[role="status"]').filter({ hasText: /could not save/i })).toBeVisible();
  expect(content(github)).toContain('WRONG');
  await editor(page).fill(ORIGINAL);
  await save(page).click();
  await expect(page.locator('.markdown-body')).toContainText('one');
  await expect.poll(() => content(github)).toBe(ORIGINAL);
});

test('a draft of a note deleted elsewhere is listed, found and can be saved', async ({ page }) => {
  const github = await open(page, [[PATH, ORIGINAL], ['Other.md', 'x']]);
  await page.getByRole('button', { name: 'Edit' }).click();
  await editor(page).fill('kept text');
  github.files.delete(PATH);
  await page.goto('/#/folder/');
  await page.reload();
  await page.getByRole('link', { name: 'Area' }).click();
  await expect(page.getByRole('link', { name: 'List Draft' })).toBeVisible();
  await page.getByLabel('Find a note').fill('list');
  await page.getByRole('link', { name: /List/ }).click();
  await expect(page.locator('.markdown-body')).toContainText('kept text');
  await page.getByRole('button', { name: 'Save draft as new note' }).click();
  await expect(page.getByText('Draft saved as a new note.')).toBeVisible();
  expect(content(github)).toBe('kept text');
});

test('a draft in a hidden folder stays listed', async ({ page }) => {
  await open(page);
  await page.goto('/#/create/.private?title=Secret%20plan');
  await page.getByRole('button', { name: 'Create note' }).click();
  await editor(page).fill('hidden text');
  await page.goto('/#/folder/');
  await page.reload();
  await page.getByRole('link', { name: '.private' }).click();
  await page.getByRole('link', { name: 'Secret plan Draft' }).click();
  await expect(editor(page)).toHaveValue('hidden text');
});

test('two tabs share one draft', async ({ context, page }) => {
  const github = await open(page);
  const other = await context.newPage();
  await github.install(other);
  await other.goto(`/#/note/${encodeURIComponent(PATH)}`);
  await page.getByRole('button', { name: 'Edit' }).click();
  await other.getByRole('button', { name: 'Edit' }).click();
  await editor(page).fill(`${ORIGINAL}from A`);
  await expect(editor(other)).toHaveValue(`${ORIGINAL}from A`);
  await editor(other).press('Control+End');
  await editor(other).pressSequentially(' and B');
  await expect(editor(page)).toHaveValue(`${ORIGINAL}from A and B`);
  await save(page).click();
  await expect(page.locator('.markdown-body')).toContainText('from A and B');
  await expect(other.getByRole('button', { name: 'Discard draft' })).toHaveCount(0);
});

test('signing out in one tab signs out the other', async ({ context, page }) => {
  const github = await open(page);
  const other = await context.newPage();
  await github.install(other);
  await other.goto('/#/folder/');
  await expect(other.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.goto('/#/folder/');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(other.getByLabel('Access token')).toBeVisible();
});

test('a combined save keeps Windows line endings', async ({ page }) => {
  const windows = ORIGINAL.replace(/\n/g, '\r\n');
  const github = await open(page, [[PATH, windows]]);
  await page.getByRole('button', { name: 'Edit' }).click();
  await editor(page).fill(ORIGINAL.replace('one', 'one\nextra'));
  github.changeFromElsewhere(PATH, windows.replace('last', 'changed last'));
  await save(page).click();
  await expect(page.getByText('Changes combined and saved.')).toBeVisible();
  expect(content(github)).toBe(windows.replace('one', 'one\r\nextra').replace('last', 'changed last'));
});

test('a draft the phone cannot store is reported while reading too', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await page.getByRole('checkbox').first().click();
  await expect(page.getByRole('alert')).toContainText(/could not keep this draft/i);
});

test('a new token brings back the note that could not open', async ({ page }) => {
  const github = await open(page);
  github.expireToken();
  await page.reload();
  const token = page.getByLabel('Access token');
  await expect(token).toBeVisible();
  await expect(page.getByText(/does not exist/)).toHaveCount(0);
  github.restoreToken();
  await token.fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: /connect|continue|token/i }).last().click();
  await expect(page.locator('.markdown-body')).toContainText('one');
  await expect(page.getByText(/no longer valid/)).toHaveCount(0);
});

test('a name taken elsewhere with other capitals is refused when saving', async ({ page }) => {
  const github = await open(page);
  await page.goto('/#/create/Area?title=todo');
  await page.getByRole('button', { name: 'Create note' }).click();
  await expect(editor(page)).toBeFocused();
  await editor(page).fill('mine');
  github.changeFromElsewhere('Area/Todo.md', 'theirs');
  await save(page).click();
  await expect(page.getByRole('alert')).toContainText(/name is now taken/i);
  expect(github.files.has('Area/todo.md')).toBe(false);
});

test('discarding a draft shows the newest version', async ({ page }) => {
  const github = await open(page);
  await page.getByRole('checkbox').first().click();
  github.changeFromElsewhere(PATH, OTHER_CHANGE);
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await expect(page.locator('.markdown-body')).toContainText('added elsewhere');
});

test('a clash with an unrelated commit is retried, and never blamed on the token', async ({ page }) => {
  const github = await open(page);
  await page.getByRole('checkbox').first().click();
  github.clashNextSaves(2);
  await save(page).click();
  await expect(page.locator('.draft-indicator, .note-panel > p[role="status"]').filter({ hasText: /could not save/i })).toBeVisible();
  github.clashNextSaves(1);
  await save(page).click();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  expect(github.commits).toHaveLength(1);
});

test('a note missing from a shortened list still opens', async ({ page }) => {
  const github = await open(page, [[PATH, ORIGINAL]], { truncated: true });
  github.omitFromList(PATH);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  await expect(page.getByText(/deleted or moved/)).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.markdown-body')).toContainText('one');
});

test('refreshing opens a note that now exists', async ({ page }) => {
  const github = await open(page);
  await page.goto('/#/note/Area%2FLater.md');
  await expect(page.getByText(/does not exist/)).toBeVisible();
  github.changeFromElsewhere('Area/Later.md', 'here now');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('.markdown-body')).toContainText('here now');
});

test('opening a note offline never says it does not exist', async ({ page }) => {
  const github = await open(page);
  github.goOffline();
  await page.reload();
  await expect(page.locator('.offline-message')).toBeVisible();
  await expect(page.getByText(/does not exist/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create note' })).toHaveCount(0);
});

test('a draft cannot be discarded while it is being saved', async ({ page }) => {
  const github = await open(page);
  await page.getByRole('checkbox').first().click();
  github.delayNextSave(800);
  await save(page).click();
  await expect(page.getByRole('button', { name: 'Discard draft' })).toBeDisabled();
});

test('a first save that never arrives says it could not save', async ({ page }) => {
  await open(page);
  await page.goto('/#/create/Area?title=Fresh');
  await page.getByRole('button', { name: 'Create note' }).click();
  await editor(page).fill('text');
  await page.route('https://api.github.com/**', async route => {
    if (route.request().method() === 'PUT') await route.abort('failed');
    else await route.fallback();
  });
  await save(page).click();
  await expect(page.getByText(/could not save/i)).toBeVisible();
  await expect(page.getByText(/no longer available/i)).toHaveCount(0);
});

test('a note may share its name with a folder, and hidden folders stay out of the list', async ({ page }) => {
  await open(page, [[PATH, ORIGINAL], ['.hidden/x.md', 'x']]);
  await page.goto('/#/create/');
  await expect(page.getByLabel('Folder').locator('option', { hasText: '.hidden' })).toHaveCount(0);
  await page.getByLabel('Title').fill('Area');
  await expect(page.getByRole('button', { name: 'Create note' })).toBeEnabled();
});
