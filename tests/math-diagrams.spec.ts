import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_REPO, FIXTURE_TOKEN, StandInGitHub } from './support/stand-in-github';

async function openNote(page: Page, github: StandInGitHub, path: string) {
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.evaluate(notePath => { location.hash = `#/note/${encodeURIComponent(notePath)}`; }, path);
  await expect(page.locator('.markdown-body')).toBeVisible();
}

test('a plain note does not request math or diagram code', async ({ page }) => {
  const requestedScripts: string[] = [];
  page.on('request', request => { if (request.resourceType() === 'script') requestedScripts.push(new URL(request.url()).pathname); });
  await openNote(page, new StandInGitHub({ files: new Map([['Plain.md', '# Plain note\n\n$5 and $10 are prices.\n\n`$$inline code$$`\n\n```txt\n$$fenced code$$\n$not math$\n```']]) }), 'Plain.md');
  await expect(page.getByText('$5 and $10 are prices.')).toBeVisible();
  await expect(page.locator('code').getByText('$$inline code$$')).toBeVisible();
  await expect(page.locator('pre code.language-txt')).toContainText('$$fenced code$$');
  await expect(page.locator('.markdown-body math, .markdown-body svg')).toHaveCount(0);
  expect(requestedScripts).toHaveLength(1);
});

test('inline and block formulas render without inline styles and wide output scrolls locally', async ({ page }) => {
  await openNote(page, new StandInGitHub({ files: new Map([['Math.md', 'Inline $x^2 + y^2$ and block:\n\n$$\n\\int_0^1 x^2 \\, dx\n= \\frac{1}{3}\n$$']]) }), 'Math.md');
  await expect(page.locator('.markdown-body math')).toHaveCount(2);
  expect(await page.locator('.markdown-body math').evaluateAll(nodes => nodes.every(node => !node.closest('[style]') && !node.hasAttribute('style')))).toBeTruthy();
  expect(await page.locator('.markdown-body').evaluate(node => getComputedStyle(node).overflowX)).toBe('visible');
});

test('Mermaid diagrams render and hostile SVG content is removed', async ({ page }) => {
  const diagram = 'flowchart LR\n  A["<script>window.pwned = true</script>"] --> B["<img src=x onerror=alert(1)>"]\n  B["<foreignObject><script>window.pwned = true</script></foreignObject>"]\n  click A "javascript:alert(1)" "open"';
  await openNote(page, new StandInGitHub({ files: new Map([['Diagram.md', `# Diagram\n\n\`\`\`mermaid\n${diagram}\n\`\`\``]]) }), 'Diagram.md');
  await expect(page.locator('.markdown-body svg')).toBeVisible();
  expect(await page.locator('.markdown-body svg').evaluate(svg => svg.getAttribute('role'))).not.toBeNull();
  await expect(page.locator('.markdown-body pre code.language-mermaid')).toHaveCount(0);
  expect(await page.locator('.markdown-body svg [onload], .markdown-body svg [onerror], .markdown-body svg [onclick], .markdown-body svg foreignObject, .markdown-body svg script, .markdown-body svg a[href^="javascript:"]').count()).toBe(0);
  await expect(page.locator('.markdown-body svg[style], .markdown-body svg style')).toHaveCount(0);
  expect(await page.evaluate(() => (window as Window & { pwned?: boolean }).pwned)).toBeUndefined();
});

test('invalid math and diagrams keep their source and do not hide other note content', async ({ page }) => {
  const source = '# Still readable\n\nBefore.\n\n$\\notACommand{bad}$\n\n```mermaid\nnot a diagram\n```\n\nAfter.';
  await openNote(page, new StandInGitHub({ files: new Map([['Broken.md', source]]) }), 'Broken.md');
  await expect(page.getByRole('heading', { name: 'Still readable' })).toBeVisible();
  await expect(page.getByText('Before.')).toBeVisible();
  await expect(page.getByText('After.')).toBeVisible();
  await expect(page.getByText('$\\notACommand{bad}$', { exact: true })).toBeVisible();
  await expect(page.getByText('not a diagram', { exact: true })).toBeVisible();
});

test('wide formulas and diagrams can scroll without scrolling the note', async ({ page }) => {
  await openNote(page, new StandInGitHub({ files: new Map([['Wide.md', '$$\\underbrace{x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x+x}_{\\text{a deliberately very wide expression}}$$\n\n```mermaid\nflowchart LR\n  A[One] --> B[Two] --> C[Three] --> D[Four] --> E[Five]\n```']]) }), 'Wide.md');
  await expect(page.locator('.markdown-body math')).toBeVisible();
  await expect(page.locator('.markdown-body svg')).toBeVisible();
  const math = await page.locator('.markdown-body .math-scroll').evaluate(node => ({ width: node.clientWidth, scrollWidth: node.scrollWidth }));
  const diagram = await page.locator('.markdown-body .diagram-scroll').evaluate(node => ({ width: node.clientWidth, scrollWidth: node.scrollWidth }));
  expect(math.scrollWidth).toBeGreaterThan(math.width);
  expect(diagram.scrollWidth).toBeGreaterThan(diagram.width);
  expect(await page.locator('body').evaluate(node => node.scrollWidth <= node.clientWidth)).toBeTruthy();

});
test('math and diagrams render inside callouts and lists without damaging ordinary code', async ({ page }) => {
  const source = [
    '> [!note] Callout',
    '>',
    '> Math $x+y$.',
    '>',
    '> ```mermaid',
    '> flowchart LR',
    '>   A[Quote] --> B[Diagram]',
    '> ```',
    '',
    'Inline display: before $$a+b$$ after.',
    '',
    '- List formula $a+b$',
    '- Mermaid:',
    '  ```mermaid',
    '  flowchart TD',
    '    A[Quote] --> B[Diagram]',
    '  ```',
    '',
    '`$$inline code$$`',
    '',
    '```txt',
    '$$fenced code$$',
    'ordinary code stays code',
    '```',
    '',
    'Literal $& and $1 values; $5 and $10 are prices.',
    '',
    '[Web link](https://example.org) beside $x+y$.',
  ].join('\n');
  await openNote(page, new StandInGitHub({ files: new Map([['Nested.md', source]]) }), 'Nested.md');
  await expect(page.locator('aside math')).toHaveCount(1);
  await expect(page.locator('aside svg')).toHaveCount(1);
  await expect(page.locator('li math')).toHaveCount(1);
  await expect(page.locator('li svg')).toHaveCount(1);
  await expect(page.locator('.markdown-body svg')).toHaveCount(2);
  await expect(page.locator('.markdown-body math')).toHaveCount(4);
  await expect(page.locator('code').getByText('$$inline code$$')).toBeVisible();
  await expect(page.locator('pre code.language-txt')).toContainText('$$fenced code$$');
  await expect(page.locator('pre code.language-txt')).toContainText('ordinary code stays code');
  await expect(page.getByText('Literal $& and $1 values; $5 and $10 are prices.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Web link' })).toHaveAttribute('target', '_blank');
});
