import { expect, test, type Page } from '@playwright/test';
import { FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

const files = new Map([
  ['Journal/Index.md', '# Index\n\n[[Target]] · [[target|read it]] · [[../Shared/Target#Details|Details]] · [[Version.2]] · [[Crème]] · [[Missing]] · [[#^local-block|local-block]]\n\n[standard](../Shared/Target.md)\n\n> [!warning]- Careful\n> quoted **text**\n>\n> > [!tip] Nested\n\nBlock destination ^local-block'],
  ['Journal/Target.md', '# Nearby target\n\n## Details\n\nDestination'],
  ['Shared/Target.md', '# Shared target\n\n## Details'],
  ['Journal/Formats.md', '---\ntitle: Formats\ntags: [one, two]\n---\n\n==marked== %%hidden%% #inbox\n\n![[Drawing]]\n\n- [ ] pending\n\n```md\n[[Target]]\n```'],
  ['Journal/Long.md', `# Long\n\n${Array.from({ length: 35 }, (_, index) => `Paragraph ${index}: enough text to make this note scroll on a phone-sized screen.`).join('\n\n')}\n\n[[Target]]`],
  ['Journal/Version.2.md', '# Dotted name'],
  ['Journal/Crème.md', '# Accented name'],
  ['Journal/Invalid.md', '---\ntitle: [unfinished\n---\n\n# Still visible'],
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
  await page.getByRole('button', { name: 'Back to folder' }).click();
  await page.locator('.note-header').getByRole('button', { name: 'Back to folder' }).click();
  await page.getByRole('link', { name: 'Invalid' }).click();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Invalid' })).toBeVisible();
  await expect(page.locator('.markdown-body')).toContainText('Still visible');
});

test('a restarted note history falls back to its folder after reload and back navigation', async ({ page }) => {
  await connected(page);
  await page.evaluate(() => history.replaceState({}, '', `#/note/${encodeURIComponent('Journal/Index.md')}`));
  await page.reload();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Index' })).toBeVisible();
  await page.getByRole('link', { name: 'Target', exact: true }).click();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Target' })).toBeVisible();
  await page.reload();
  await page.goBack();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Index' })).toBeVisible();
  await page.locator('.note-header').getByRole('button', { name: 'Back to folder' }).click();
  await expect(page.getByRole('link', { name: 'Long' })).toBeVisible();
});

test('browser Back restores the previous note scroll position', async ({ page }) => {
  await connected(page);
  await page.getByRole('button', { name: 'Back to folder' }).click();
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

test('same-note block links scroll without fetching the note again', async ({ page }) => {
  const github = await connected(page);
  const blobPath = `/repos/demo/notes/git/blobs/`;
  const blobCount = () => github.requests.filter(request => request.path.startsWith(blobPath)).length;
  await expect(page.locator('.markdown-body')).toBeVisible();
  const before = blobCount();
  await page.getByRole('link', { name: 'local-block' }).click();
  await expect(page.locator('#local-block')).toBeInViewport();
  expect(blobCount()).toBe(before);
});

test('callouts, properties and Obsidian inline formatting render safely', async ({ page }) => {
  await connected(page);
  await page.getByRole('button', { name: 'Back to folder' }).click();
  await page.getByRole('link', { name: 'Formats' }).click();
  await expect(page.locator('.note-header').getByRole('heading', { name: 'Formats' })).toBeVisible();
  await expect(page.locator('mark')).toHaveText('marked');
  await expect(page.locator('.obsidian-tag')).toHaveText('#inbox');
  await expect(page.getByText('hidden')).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toBeDisabled();
  await expect(page.getByRole('checkbox')).toHaveAttribute('data-source-line', '10');
  await expect(page.locator('.markdown-properties')).toBeVisible();
  await expect(page.locator('pre')).toContainText('[[Target]]');
  await expect(page.getByText('![[Drawing]]')).toBeVisible();
  await expect(page.locator('a[href*=\"Drawing\"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to folder' }).click();
  await page.getByRole('link', { name: 'Index' }).click();
  const callout = page.locator('.markdown-callout.callout-warning');
  await expect(callout).toContainText('warning');
  await expect(callout).toContainText('Careful');
  await expect(callout).toContainText('quoted text');
  await expect(callout.locator('.markdown-callout')).toHaveCount(1);
  await expect(callout.locator('.markdown-callout')).toContainText('Nested');
  const fold = callout.locator('summary').first();
  await expect(fold).toBeVisible();
  await expect(callout.locator('> details > .markdown-callout-content')).toBeHidden();
  await fold.click();
  await expect(callout.locator('> details > .markdown-callout-content')).toBeVisible();
});
