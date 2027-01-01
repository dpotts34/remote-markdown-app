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

test('private note images render with Obsidian and Markdown size syntax', async ({ page }) => {
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/S7sAAAAASUVORK5CYII=', 'base64'));
  const github = new StandInGitHub({ files: new Map<string, string | Uint8Array>([
    ['Images.md', '![[picture.png|200]]\n\n![caption|120](picture.png)'],
    ['picture.png', png],
  ]) });
  await openNote(page, github, 'Images.md');
  const images = page.locator('.markdown-body img');
  await expect(images).toHaveCount(2);
  await expect(images.nth(0)).toHaveAttribute('width', '200');
  await expect(images.nth(1)).toHaveAttribute('width', '120');
  await expect(images.nth(0)).toHaveAttribute('src', /^blob:/);
  await expect(images.nth(1)).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => images.nth(0).evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect.poll(() => images.nth(1).evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(images.nth(0)).toHaveCSS('width', '200px');
  await expect(images.nth(1)).toHaveCSS('width', '120px');
});

test('external images are links and opening a note never requests their host', async ({ page }) => {
  const external = 'https://tracker.example/picture.png?reader=demo';
  const requested: string[] = [];
  const github = new StandInGitHub({ files: new Map([['Remote.md', `![Description](${external})\n\n![[Embedded]]`], ['Embedded.md', `![Embedded image](${external})`]]) });
  await page.route('https://tracker.example/**', route => { requested.push(route.request().url()); return route.abort(); });
  await openNote(page, github, 'Remote.md');
  await expect(page.locator('.markdown-body img')).toHaveCount(0);
  await expect(page.locator('.markdown-body a[href^="https://tracker.example/"]')).toHaveCount(2);
  await expect(page.locator('.markdown-body a[href^="https://tracker.example/"]').first()).toContainText('Description');
  expect(requested).toHaveLength(0);
});

test('a failed embedded note download can be retried after scrolling away and back', async ({ page }) => {
  const longText = Array.from({ length: 30 }, (_, index) => `Before ${index}`).join('\n\n');
  const github = new StandInGitHub({ files: new Map([
    ['Retry.md', `${longText}\n\n![[Embedded]]`],
    ['Embedded.md', '# Embedded note'],
  ]) });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/note/Retry.md'; });
  await expect(page.locator('.markdown-body')).toBeVisible();
  github.failNextBlobRead();
  const embed = page.locator('.embedded-note-placeholder');
  await embed.scrollIntoViewIfNeeded();
  await expect(page.getByText('Could not load embedded note: Embedded')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(embed).not.toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole('heading', { name: 'Embedded note' })).toBeVisible();
});

test('missing and unsupported image embeds show a filename placeholder', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map<string, string | Uint8Array>([['Missing.md', '![[missing.png]]\n\n![[sound.mp3]]'], ['sound.mp3', Uint8Array.from([1, 2, 3])]]) });
  await openNote(page, github, 'Missing.md');
  await expect(page.getByText('Missing attachment: missing.png')).toBeVisible();
  await expect(page.getByText('Unsupported attachment: sound.mp3')).toBeVisible();
});

test('folders list supported images and PDFs', async ({ page }) => {
  const pdf = makePdf();
  const github = new StandInGitHub({ files: new Map<string, string | Uint8Array>([
    ['Folder/picture.png', Uint8Array.from([1, 2, 3])],
    ['Folder/guide.pdf', pdf],
  ]) });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/folder/Folder'; });
  await expect(page.getByRole('link', { name: /picture\.png/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /guide\.pdf/ })).toBeVisible();
  await page.getByRole('link', { name: /picture\.png/ }).click();
  await expect(page.getByRole('heading', { name: 'picture.png' })).toBeVisible();
  await expect(page.locator('.image-viewer img')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('link', { name: /picture\.png/ })).toBeVisible();
  await page.getByRole('link', { name: /guide\.pdf/ }).click();
  await expect(page.getByRole('heading', { name: 'guide.pdf' })).toBeVisible();
  await expect(page.locator('.pdf-page canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('link', { name: /guide\.pdf/ })).toBeVisible();
});

test('Markdown and Obsidian PDF links open the in-app viewer', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map<string, string | Uint8Array>([
    ['Folder/Links.md', '[Read PDF](guide.pdf)\n\n[[guide.pdf]]\n\n![[guide.pdf#page=3]]\n\n[[picture.png]]\n\n[View image](picture.png)\n\n[Missing PDF](lost.pdf)\n\n[[lost.pdf]]'],
    ['Folder/guide.pdf', makePdf(3)],
    ['Folder/picture.png', Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/S7sAAAAASUVORK5CYII=', 'base64'))],
  ]) });
  await openNote(page, github, 'Folder/Links.md');
  const links = page.locator('.markdown-body a[href^=\"#/pdf/Folder%2Fguide.pdf\"]');
  await expect(links).toHaveCount(3);
  await expect(links.nth(2)).toHaveAttribute('href', '#/pdf/Folder%2Fguide.pdf?page=3');
  const missing = page.locator('.markdown-body .is-missing');
  await expect(missing).toHaveCount(2);
  await expect(missing.first()).toHaveCSS('opacity', '0.55');
  await links.nth(2).click();
  await expect(page.getByRole('heading', { name: 'guide.pdf' })).toBeVisible();
  await expect(page.locator('.pdf-page').nth(2)).toBeInViewport();
  const pdfCanvas = page.locator('.pdf-page').nth(2).locator('canvas');
  await expect(pdfCanvas).toBeVisible();
  await expect.poll(() => pdfCanvas.evaluate(node => {
    const canvas = node as HTMLCanvasElement;
    const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data ?? new Uint8ClampedArray();
    let nonWhite = 0;
    for (let index = 0; index < pixels.length; index += 4) if (pixels[index] < 245 || pixels[index + 1] < 245 || pixels[index + 2] < 245) nonWhite++;
    return nonWhite;
  })).toBeGreaterThan(20);
  await page.getByRole('button', { name: 'Back' }).click();
  const imageLinks = page.locator('.markdown-body a[href="#/image/Folder%2Fpicture.png"]');
  await expect(imageLinks).toHaveCount(2);
  await imageLinks.first().click();
  await expect(page.getByRole('heading', { name: 'picture.png' })).toBeVisible();
});

test('embedded headings render relative to the embedded note without looping', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([
    ['Root.md', '# Root\n\n- [ ] Outer task\n\n![[Embedded#Chosen]]'],
    ['Embedded.md', '---\ntags: [sample]\n---\n\n# First\n\nWrong section\n\n```md\n# not a real heading\n```\n\n# Chosen\n\nRight section\n\n- [ ] Embedded task\n\n![[Root]]\n\n# Later\n\nNot included'],
  ]) });
  await openNote(page, github, 'Root.md');
  await expect(page.getByText('Right section')).toBeVisible();
  await expect(page.getByText('Wrong section')).toHaveCount(0);
  await expect(page.getByText('Not included')).toHaveCount(0);
  await expect(page.getByText('not a real heading')).toHaveCount(0);
  await expect(page.locator('.embedded-note-body .markdown-properties')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Embedded' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Root' })).toBeVisible();
  await expect(page.locator('input[type=\"checkbox\"][data-embedded=\"true\"]')).toBeDisabled();
  await expect(page.locator('input[type=\"checkbox\"][data-source-line]:not([data-embedded])')).toBeEnabled();
  expect(github.requests.filter(request => request.path.includes('/git/blobs/'))).toHaveLength(2);
});

test('block embeds include the complete list item and report missing targets', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([
    ['Root.md', '![[Embedded#^whole-task]]\n\n![[Embedded#^not-there]]'],
    ['Embedded.md', '- First line\n  continuation of first line ^whole-task\n- Second item'],
  ]) });
  await openNote(page, github, 'Root.md');
  await expect(page.getByText('First line')).toBeVisible();
  await expect(page.getByText('continuation of first line')).toBeVisible();
  await expect(page.getByText('Second item')).toHaveCount(0);
  await expect(page.getByText('Block not found: not-there')).toBeVisible();
});

test('PDF canvases scale for zoom and release distant pages', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['Long.pdf', makePdf(42)]]) });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/pdf/Long.pdf'; });
  const canvases = page.locator('.pdf-page canvas');
  await expect(canvases).toHaveCount(42);
  await expect.poll(() => canvases.evaluateAll(items => items.filter(item => (item as HTMLCanvasElement).width > 0).length)).toBeGreaterThan(0);
  await expect.poll(() => canvases.evaluateAll(items => items.filter(item => (item as HTMLCanvasElement).width > 0).length)).toBeLessThan(12);
  const first = canvases.first();
  await expect(first).toBeVisible();
  const displayed = await first.evaluate(item => item.clientWidth);
  const backing = await first.evaluate(item => (item as HTMLCanvasElement).width);
  expect(backing).toBeGreaterThanOrEqual(displayed);
  await page.locator('.pdf-page').last().scrollIntoViewIfNeeded();
  await expect.poll(() => canvases.last().evaluate(item => (item as HTMLCanvasElement).width)).toBeGreaterThan(0);
  const initial = await canvases.last().evaluate(item => item.clientWidth);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(() => canvases.last().evaluate(item => item.clientWidth)).toBeGreaterThan(initial);
});

test('PDF pages remain visible under the app security policy', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map<string, string | Uint8Array>([['guide.pdf', makePdf()]]) });
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repository').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect repository' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/pdf/guide.pdf'; });
  await expect(page.locator('.pdf-page canvas')).toBeVisible();
});

test('ticking a task keeps an already loaded image URL without another fetch', async ({ page }) => {
  const image = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#3a6"/></svg>';
  const github = new StandInGitHub({ files: new Map<string, string | Uint8Array>([
    ['Tasks.md', '- [ ] tick me\n\n![[picture.svg|240]]'],
    ['picture.svg', image],
  ]) });
  await openNote(page, github, 'Tasks.md');
  const imageLocator = page.locator('.markdown-body img');
  await expect.poll(() => imageLocator.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBe(320);
  const originalUrl = await imageLocator.getAttribute('src');
  const initialBlobRequests = github.requests.filter(request => request.path.includes('/git/blobs/')).length;
  await page.locator('.markdown-body input[type="checkbox"]').click();
  await expect(page.locator('.markdown-body input[type="checkbox"]')).toBeChecked();
  await expect.poll(() => imageLocator.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBe(320);
  await expect(imageLocator).toHaveAttribute('src', originalUrl!);
  expect(github.requests.filter(request => request.path.includes('/git/blobs/')).length).toBe(initialBlobRequests);
});

function makePdf(pageCount = 1): string {
  const content = 'BT /F1 18 Tf 30 350 Td (Reading sample PDF) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  objects[1] = `<< /Type /Pages /Kids [${Array.from({ length: pageCount }, (_, index) => `${5 + index} 0 R`).join(' ')}] /Count ${pageCount} >>`;
  for (let index = 0; index < pageCount; index++) objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>`);
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return pdf;
}

test('a linked web picture keeps its link, and plain http pictures are links too', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['Remote.md', '[![Badge](https://img.example/b.svg)](https://project.example/)\n\n![](http://old.example/p.png)']]) });
  await openNote(page, github, 'Remote.md');
  await expect(page.locator('.markdown-body img')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Badge' })).toHaveAttribute('href', 'https://project.example/');
  await expect(page.getByRole('link', { name: 'old.example' })).toHaveAttribute('href', 'http://old.example/p.png');
});

test('a picture still loading appears after a box is ticked', async ({ page }) => {
  const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const github = new StandInGitHub({ files: new Map<string, string | Buffer>([['Tasks.md', '- [ ] box\n\n![[dot.png]]'], ['dot.png', picture]]) });
  await page.route('https://api.github.com/**/git/blobs/**', async route => {
    await new Promise(resolve => setTimeout(resolve, 600));
    await route.fallback();
  });
  await openNote(page, github, 'Tasks.md');
  await page.getByRole('checkbox').click();
  await expect(page.locator('.tick-save-bar')).toBeVisible();
  await expect.poll(() => page.locator('.markdown-body img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
});
