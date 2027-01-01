import { expect, test, type Page } from '@playwright/test';
import { connect } from './support/app';
import { StandInGitHub } from './support/stand-in-github';

async function openNote(page: Page, github: StandInGitHub, path: string) {
  await connect(page, github);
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

test('failed math and diagram code downloads leave the note readable', async ({ page }) => {
  await page.route('**/assets/temml-*.js', route => route.abort());
  await page.route('**/assets/lazy-*.js', route => route.abort());
  const source = '# Still readable\n\nBefore.\n\n$x^2$\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\nAfter.';
  await openNote(page, new StandInGitHub({ files: new Map([['BrokenLoader.md', source]]) }), 'BrokenLoader.md');
  await expect(page.getByRole('heading', { name: 'Still readable' })).toBeVisible();
  await expect(page.locator('.markdown-body')).toContainText('$x^2$');
  await expect(page.locator('.markdown-body')).toContainText('A --> B');
  await expect(page.locator('.markdown-body')).toContainText('After.');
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

test('preserves diagram and MathML rendering attributes', async ({ page }) => {
  const source = [
    '$$',
    '\\sum_{k=1}^{n} \\frac{\\mathbf{x}_k^2}{\\sqrt{y_k}} + \\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix} + \\cancel{\\color{red}{z}} + \\left(\\sqrt[3]{q}\\right) + \\overbrace{a+b}^{sum} + \\mathbb{R} + \\mathrm{w} + \\phantom{u} + \\smash{v} + \\text{label}',
    '$$',
    '',
    '```mermaid',
    'flowchart LR',
    '  A["A deliberately long label"] -.-> B[Next]',
    '```',
    '',
    '```mermaid',
    'sequenceDiagram',
    '  Alice->>Bob: Hello',
    '```',
    '',
    '```mermaid',
    'pie',
    '  title Effort',
    '  "Work": 7',
    '  "Play": 3',
    '```',
    '',
    '```mermaid',
    'mindmap',
    '  root((Root))',
    '    Child',
    '```',
    '',
    '```mermaid',
    'railroad-ebnf-beta',
    'title "Expression Grammar"',
    'expression = term ( ( "+" | "-" ) term )* ;',
    'term = "number" ;',
    '```',
  ].join('\n');
  await openNote(page, new StandInGitHub({ files: new Map([['Preserve.md', source]]) }), 'Preserve.md');
  await expect(page.locator('.markdown-body svg')).toHaveCount(5);
  expect(await page.locator('svg.pele-pie text.pele-title').evaluate(node => getComputedStyle(node).fontWeight)).toBe('700');
  await expect(page.locator('.markdown-body math[display="block"]')).toHaveCount(1);
  await expect(page.locator('.markdown-body math mtable')).toHaveCount(1);
  await expect(page.locator('.markdown-body math mtd.math-matrix-cell')).toHaveCount(4);
  await expect(page.locator('.markdown-body math menclose[notation]')).toHaveCount(1);
  await expect(page.locator('.markdown-body math mi[mathvariant]')).toHaveCount(1);
  await expect(page.locator('.markdown-body math mi[mathcolor="#ff0000"]')).toHaveCount(1);

  const presentTags = await page.locator('.markdown-body svg, .markdown-body svg *').evaluateAll(elements =>
    [...new Set(elements.map(element => element.localName))],
  );
  for (const tag of ['svg', 'g', 'path', 'rect', 'circle', 'text', 'tspan']) {
    expect(presentTags, `${tag} survives sanitization`).toContain(tag);
  }
  const presentAttributes = await page.locator('.markdown-body svg, .markdown-body svg *').evaluateAll(elements =>
    [...new Set(elements.flatMap(element => [...element.attributes].map(attribute => attribute.name)))],
  );
  for (const attribute of ['aria-roledescription', 'class', 'cx', 'cy', 'd', 'data-id', 'fill', 'font-family', 'font-size', 'font-weight', 'height', 'r', 'role', 'rx', 'stroke', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'stroke-width', 'text-anchor', 'transform', 'viewBox', 'width', 'xml:space', 'xmlns', 'x', 'y']) {
    expect(presentAttributes, `${attribute} survives sanitization`).toContain(attribute);
  }
  const mathTags = await page.locator('.markdown-body math, .markdown-body math *').evaluateAll(elements =>
    [...new Set(elements.map(element => element.localName))],
  );
  for (const tag of ['math', 'menclose', 'mfrac', 'mi', 'mn', 'mo', 'mover', 'mroot', 'mrow', 'mpadded', 'mphantom', 'msqrt', 'msub', 'msubsup', 'mtable', 'mtd', 'mtext', 'mtr', 'munderover']) {
    expect(mathTags, `${tag} survives sanitization`).toContain(tag);
  }
  const mathAttributes = await page.locator('.markdown-body math, .markdown-body math *').evaluateAll(elements =>
    [...new Set(elements.flatMap(element => [...element.attributes].map(attribute => attribute.name)))],
  );
  for (const attribute of ['class', 'display', 'fence', 'form', 'mathvariant', 'mathcolor', 'movablelimits', 'notation', 'stretchy']) {
    expect(mathAttributes, `${attribute} survives sanitization`).toContain(attribute);
  }
  expect(await page.locator('svg.pele-flowchart .pele-node').evaluateAll(nodes => nodes.every(node => {
    const shape = node.querySelector<SVGGraphicsElement>('rect, ellipse, polygon, path')?.getBBox();
    const label = node.querySelector<SVGGraphicsElement>('text')?.getBBox();
    return shape && label && label.x >= shape.x && label.y >= shape.y && label.x + label.width <= shape.x + shape.width && label.y + label.height <= shape.y + shape.height;
  }))).toBeTruthy();
  await expect(page.locator('.markdown-body svg[style], .markdown-body svg style, .markdown-body math[style], .markdown-body math *[style]')).toHaveCount(0);
});

test('a diagram keeps its own colours, hidden boxes and blank labels', async ({ page }) => {
  const diagram = [
    'flowchart LR',
    '  subgraph Outer ["Parts"]',
    '    subgraph Plain [" "]',
    '      A["one"] ~~~ B["&emsp;&emsp;<br><br>"]',
    '    end',
    '  end',
    '  classDef box fill:#CFDCEE,stroke:#3F72A6,stroke-width:2px,rx:5px;',
    '  classDef invisible fill:none,stroke:none;',
    '  class A,B box;',
    '  class Plain invisible;',
  ].join('\n');
  await openNote(page, new StandInGitHub({ files: new Map([['Diagram.md', `\`\`\`mermaid\n${diagram}\n\`\`\``]]) }), 'Diagram.md');
  const look = (id: string) => page.locator(`.markdown-body [data-id="${id}"] > rect`).evaluate(rect => {
    const { fill, stroke, strokeWidth, rx } = getComputedStyle(rect);
    return { fill, stroke, strokeWidth, rx };
  });
  expect(await look('A')).toEqual({ fill: 'rgb(207, 220, 238)', stroke: 'rgb(63, 114, 166)', strokeWidth: '2px', rx: '5px' });
  expect(await look('Plain')).toMatchObject({ fill: 'none', stroke: 'none' });
  await expect(page.locator('.markdown-body svg')).not.toContainText('emsp');
  await expect(page.locator('.markdown-body svg [style]')).toHaveCount(0);
});
