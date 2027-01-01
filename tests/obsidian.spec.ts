import { expect, test, type Page } from '@playwright/test';
import { FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

const files = new Map([
  ['Journal/Index.md', '# Index\n\n[[Target]] · [[target|read it]] · [[../Shared/Target#Details|Details]] · [[../Shared/Target#Parent#Child bold|Nested heading]] · [[Version.2]] · [[Crème]] · [[Missing]] · [[#^local-block|local-block]] · [[#Local heading|same heading]]\n\n[standard](../Shared/Target.md) · [no prefix](Other%20note.md) · [angle path](<Sub/Other note.md>) · [parent link](../Shared/Note.md#Part)\n\n| Table |\n| --- |\n| [[Target\\|table alias]] |\n\n> [!note]\n> Always open\n\n> [!warning]- Careful\n> quoted **text**\n> - [ ] callout task\n>\n> > [!tip] Nested\n\n> [!tip]+ Open tip\n> Open content\n\n## Local heading\n\nBlock destination ^local-block'],
  ['Journal/Target.md', '# Nearby target\n\n## Details\n\nDestination'],
  ['Target.md', '# Root target'],
  ['Journal/Other note.md', '# Same-folder other'],
  ['Journal/Sub/Other note.md', '# Subfolder other'],
  ['Shared/Note.md', '# Shared note\n\n## Part'],
  ['Shared/Target.md', '# Shared target\n\n## Details\n\n## Parent\n\n### Child **bold**'],
  ['Journal/Formats.md', '---\ntitle: Formats\ntags:\n  - one\n  - two\n---\n\n==**bold**== %%hidden%% #inbox #123 %%hidden\n\nacross lines%% visible\n\n![[Drawing]]\n\n- [ ] pending\n\n```md\n[[Target]]\n```'],
  ['Journal/Long.md', `# Long\n\n${Array.from({ length: 35 }, (_, index) => `Paragraph ${index}: enough text to make this note scroll on a phone-sized screen.`).join('\n\n')}\n\n[[Target]]`],
  ['Journal/Version.2.md', '# Dotted name'],
  ['Journal/Crème.md', '# Accented name'],
  ['Journal/Invalid.md', '---\ntitle: [unfinished\nunparsed: surprise\n---\n\n# Still visible'],
]);

async function connected(page: Page) {
  const github = new StandInGitHub({ files });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill('demo/notes');
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.getByRole('link', { name: 'Journal' }).click();
  await page.getByRole('link', { name: 'Index' }).click();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Index' })).toBeVisible();
  return github;
}

test('wikilinks resolve the closest case-insensitive note, including headings and Markdown paths', async ({ page }) => {
  await connected(page);
  const nearby = page.getByRole('link', { name: 'Target', exact: true });
  await expect(nearby).toHaveAttribute('href', /Journal%2FTarget\.md/);
  await nearby.click();
  await expect(page.getByRole('heading', { name: 'Nearby target' })).toBeVisible();
  await page.goBack();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Index' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'no prefix' })).toHaveAttribute('href', '#/note/Journal%2FOther%20note.md');
  await expect(page.getByRole('link', { name: 'angle path' })).toHaveAttribute('href', '#/note/Journal%2FSub%2FOther%20note.md');
  await expect(page.getByRole('link', { name: 'parent link' })).toHaveAttribute('href', '#/note/Shared%2FNote.md#Part');
  await expect(page.getByRole('link', { name: 'table alias' })).toHaveAttribute('href', '#/note/Journal%2FTarget.md');
  await page.getByRole('link', { name: 'Nested heading' }).click();
  await expect(page.locator('.markdown-body #h-child-bold')).toBeInViewport();
  await page.goBack();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Index' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nested heading' })).toHaveAttribute('href', '#/note/Shared%2FTarget.md#Parent%23Child%20bold');
  await expect(page.getByText('Always open')).toBeVisible();
  await expect(page.getByText('Always open').locator('xpath=ancestor::aside')).toHaveCount(1);
  const alwaysOpen = page.getByText('Always open').locator('xpath=ancestor::aside');
  await expect(alwaysOpen.locator('details')).toHaveCount(0);
  const openTip = page.locator('.markdown-callout.callout-tip details[open]');
  await expect(openTip).toContainText('Open content');
  await expect(page.getByText('Always open').locator('xpath=ancestor::aside').locator('details')).toHaveCount(0);
  const markdown = page.getByRole('link', { name: 'standard' });
  await expect(markdown).toHaveAttribute('href', '#/note/Shared%2FTarget.md');
  await expect(page.getByRole('link', { name: 'Version.2' })).toHaveAttribute('href', '#/note/Journal%2FVersion.2.md');
  await expect(page.getByRole('link', { name: 'Crème' })).toHaveAttribute('href', '#/note/Journal%2FCr%C3%A8me.md');
  await expect(page.getByRole('link', { name: 'Missing' })).toHaveClass(/is-missing/);
  const heading = page.getByRole('link', { name: 'Details' });
  await heading.click();
  await expect(page.getByRole('heading', { name: 'Details' })).toBeInViewport();
  expect((await page.locator('.markdown-body').innerText()).includes('[[Target]]')).toBeFalsy();
});

test('missing notes explain they do not exist and malformed properties do not hide a note', async ({ page }) => {
  await connected(page);
  await page.getByRole('link', { name: 'Missing' }).click();
  await expect(page.getByRole('alert')).toContainText('This note does not exist');
  await page.getByRole('button', { name: 'Back' }).click();
  await page.locator('.note-header').getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Invalid' }).click();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Invalid' })).toBeVisible();
  await expect(page.locator('.markdown-body')).toContainText('Still visible');
  await expect(page.locator('.markdown-properties pre')).toContainText('unparsed: surprise');
});

test('a restarted note history falls back to its folder after reload and back navigation', async ({ page }) => {
  await connected(page);
  await page.evaluate(() => history.replaceState({}, '', `#/note/${encodeURIComponent('Journal/Index.md')}`));
  await page.reload();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Index' })).toBeVisible();
  await page.getByRole('link', { name: 'Target', exact: true }).click();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Target' })).toBeVisible();
  await page.reload();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Target' })).toBeVisible();
  await page.goBack();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Index' })).toBeVisible();
  await page.locator('.note-header').getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('link', { name: 'Long' })).toBeVisible();
});

test('folder-qualified lookup searches parent folders and then suffix matches', async ({ page }) => {
  const links = new Map([
    ['Vault/Day/Index.md', '# Index\\n\\n[[Folder/Target]] · [[Other/Folder/Target]] · [[Deep/Folder/Target]]'],
    ['Vault/Day/Folder/Target.md', '# Nearest folder target'],
    ['Vault/Folder/Target.md', '# Parent folder target'],
    ['Other/Folder/Target.md', '# Suffix target'],
    ['Other/Deep/Folder/Target.md', '# Deep suffix target'],
  ]);
  const github = new StandInGitHub({ files: links });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill('demo/notes');
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.getByRole('link', { name: 'Vault' }).click();
  await page.getByRole('link', { name: 'Day' }).click();
  await page.getByRole('link', { name: 'Index' }).click();
  await expect(page.getByRole('link', { name: 'Folder/Target', exact: true })).toHaveAttribute('href', '#/note/Vault%2FDay%2FFolder%2FTarget.md');
  await expect(page.getByRole('link', { name: 'Other/Folder/Target', exact: true })).toHaveAttribute('href', '#/note/Other%2FFolder%2FTarget.md');
  await expect(page.getByRole('link', { name: 'Deep/Folder/Target', exact: true })).toHaveAttribute('href', '#/note/Other%2FDeep%2FFolder%2FTarget.md');
});

test('browser Back restores the previous note scroll position', async ({ page }) => {
  await connected(page);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Long' }).click();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Long' })).toBeVisible();
  const target = page.getByRole('link', { name: 'Target', exact: true });
  await target.scrollIntoViewIfNeeded();
  const position = await page.evaluate(() => window.scrollY);
  await target.click();
  await expect(page.getByRole('heading', { name: 'Nearby target' })).toBeVisible();
  await page.goBack();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Long' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(position);
});

test('heading links support browser-reserved names and duplicate headings', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['Journal/Headings.md', '# Links\n\n## Links\n\n## Links\n\n[Plans](#links) · [self](#links) · [[#Links|wikijump]]']]) });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill('demo/notes');
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.evaluate(() => { location.hash = `#/note/${encodeURIComponent('Journal/Headings.md')}`; });
  const headings = page.locator('.markdown-body h1, .markdown-body h2');
  await expect(headings).toHaveCount(3);
  const ids = await headings.evaluateAll(nodes => nodes.map(node => node.id));
  expect(new Set(ids).size).toBe(3);
  expect(ids.every(id => id.startsWith('h-'))).toBeTruthy();
  await page.getByRole('link', { name: 'Plans' }).click();
  await expect(headings.first()).toBeInViewport();
  await page.getByRole('link', { name: 'self' }).click();
  await expect(headings.first()).toBeInViewport();
  await page.getByRole('link', { name: 'wikijump' }).click();
  await expect(headings.first()).toBeInViewport();
  await page.goBack();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Headings' })).toBeVisible();
});
test('light and dark phone screenshots show every note format', async ({ page }) => {
  const note = [
    '---', 'title: Formats', 'tags:', '  - sample', '---', '',
    '# Formats on a phone', '',
    'One line', 'continues on the next line.', '',
    '> [!note] Callout', '> A standout note quote.', '',
    '> Quoted line.', '',
    '| Format | Example |', '| --- | --- |', '| Code | `inline` |', '',
    '- [ ] Open task ^task-one', '- [x] Finished task', '',
    '```ts', 'const sample = "safe";', '```', '',
    'Inline math $x^2 + y^2$ and block math:', '', '$$', '\\int_0^1 x^2 \\, dx', '$$', '',
    '```mermaid', 'flowchart LR', '  A[Read] --> B[Understand]', '```', '',
    '![A made-up image](https://images.example.invalid/sample.png)', '',
    '[A sample PDF](sample.pdf)', '',
    '[A web link](https://example.org)',
  ].join('\n');
  const github = new StandInGitHub({ files: new Map<string, string | Uint8Array>([['Formats.md', note], ['sample.pdf', new Uint8Array([1, 2, 3])]]) });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill('demo/notes');
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/note/Formats.md'; });
  await expect(page.locator('.markdown-body')).toContainText('A sample PDF');
  await expect(page.locator('.markdown-body svg')).toBeVisible();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot({ path: 'test-results/reading-light.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: 'test-results/reading-dark.png', fullPage: true });
});
test('task checkboxes survive block-id removal', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['Tasks.md', '- [ ] with id ^abc1']]) });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill('demo/notes');
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/note/Tasks.md'; });
  await expect(page.locator('.markdown-body input[type="checkbox"]')).toHaveCount(1);
  await expect(page.locator('.markdown-body')).not.toContainText('^abc1');
  await expect(page.locator('.markdown-body')).toContainText('with id');
});
test('line breaks stay visible and plain filenames are not guessed into web links', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['Reading.md', '# Read\n\nLine one\nLine two\n\nREADME.md and example.com, but https://example.org is a link.']]) });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill('demo/notes');
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/note/Reading.md'; });
  await expect(page.locator('.markdown-body')).toBeVisible();
  await expect(page.locator('.markdown-body br')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'README.md' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'example.com' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'https://example.org' })).toHaveAttribute('href', 'https://example.org');
});
test('a callout without a title keeps its first line as content', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['Journal/Untitled.md', '> [!note]\n> First line.\n> Second line.']]) });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill('demo/notes');
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await page.getByRole('link', { name: 'Journal' }).click();
  await page.getByRole('link', { name: 'Untitled' }).click();
  await expect(page.locator('.markdown-callout-content')).toContainText('First line.');
  await expect(page.locator('.markdown-callout-content')).toContainText('Second line.');
  await expect(page.locator('.callout-heading')).toHaveText('note');
});

test('same-note block links scroll without fetching the note again', async ({ page }) => {
  const github = await connected(page);
  const blobPath = `/repos/demo/notes/git/blobs/`;
  const blobCount = () => github.requests.filter(request => request.path.startsWith(blobPath)).length;
  await expect(page.locator('.markdown-body')).toBeVisible();
  const before = blobCount();
  await page.getByRole('link', { name: 'same heading' }).click();
  await expect(page.locator('#h-local-heading')).toBeInViewport();
  await expect.poll(blobCount).toBe(before);
  await page.getByRole('link', { name: 'local-block' }).click();
  await expect(page.locator('#b-local-block')).toBeInViewport();
  expect(blobCount()).toBe(before);
});

test('callouts, properties and Obsidian inline formatting render safely', async ({ page }) => {
  await connected(page);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Formats' }).click();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Formats' })).toBeVisible();
  await expect(page.locator('mark strong')).toHaveText('bold');
  await expect(page.locator('.obsidian-tag')).toHaveText('#inbox');
  await expect(page.getByText('hidden')).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toBeEnabled();
  await expect(page.getByRole('checkbox')).toHaveAttribute('data-source-line', '14');
  await expect(page.locator('.markdown-properties')).toBeVisible();
  await expect(page.locator('.markdown-properties')).toContainText('one');
  await expect(page.locator('.markdown-properties')).toContainText('two');
  await expect(page.locator('mark strong')).toHaveText('bold');
  await expect(page.locator('.obsidian-tag')).not.toContainText('123');
  await expect(page.locator('.markdown-body')).toContainText('#123');
  await expect(page.locator('.markdown-body')).toContainText('visible');
  await expect(page.locator('.markdown-body pre').filter({ hasText: '[[Target]]' })).toContainText('[[Target]]');
  await expect(page.getByText('![[Drawing]]')).toBeVisible();
  await expect(page.locator('a[href*=\"Drawing\"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Index' }).click();
  const callout = page.locator('.markdown-callout.callout-warning');
  await expect(callout).toContainText('warning');
  await expect(callout).toContainText('Careful');
  await expect(callout).toContainText('quoted text');
  await expect(callout.locator('input[type=\"checkbox\"]')).toHaveAttribute('data-source-line', '16');
  await expect(callout.locator('.markdown-callout')).toHaveCount(1);
  await expect(callout.locator('.markdown-callout')).toContainText('Nested');
  const fold = callout.locator('summary').first();
  await expect(fold).toBeVisible();
  await expect(callout.locator('> details > .markdown-callout-content')).toBeHidden();
  await fold.click();
  await expect(callout.locator('> details > .markdown-callout-content')).toBeVisible();
});
