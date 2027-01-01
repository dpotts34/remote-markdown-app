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
});

test('missing and unsupported image embeds show a filename placeholder', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([['Missing.md', '![[missing.png]]\n\n![[sound.mp3]]']]) });
  await openNote(page, github, 'Missing.md');
  await expect(page.getByText('Missing or unsupported attachment: missing.png')).toBeVisible();
  await expect(page.getByText('Missing or unsupported attachment: sound.mp3')).toBeVisible();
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
  await page.getByRole('link', { name: /guide\.pdf/ }).click();
  await expect(page.getByRole('heading', { name: 'guide.pdf' })).toBeVisible();
  await expect(page.locator('.pdf-page canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('link', { name: /guide\.pdf/ })).toBeVisible();
});

test('Markdown and Obsidian PDF links open the in-app viewer', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([
    ['Folder/Links.md', '[Read PDF](guide.pdf)\n\n[[guide.pdf]]\n\n![[guide.pdf]]'],
    ['Folder/guide.pdf', makePdf()],
  ]) });
  await openNote(page, github, 'Folder/Links.md');
  const links = page.locator('.markdown-body a[href=\"#/pdf/Folder%2Fguide.pdf\"]');
  await expect(links).toHaveCount(3);
  await links.first().click();
  await expect(page.getByRole('heading', { name: 'guide.pdf' })).toBeVisible();
  await expect(page.locator('.pdf-page canvas')).toBeVisible();
});

test('embedded headings render relative to the embedded note without looping', async ({ page }) => {
  const github = new StandInGitHub({ files: new Map([
    ['Root.md', '# Root\n\n- [ ] Outer task\n\n![[Embedded#Chosen]]'],
    ['Embedded.md', '# First\n\nWrong section\n\n# Chosen\n\nRight section\n\n- [ ] Embedded task\n\n![[Root]]\n\n# Later\n\nNot included'],
  ]) });
  await openNote(page, github, 'Root.md');
  await expect(page.getByText('Right section')).toBeVisible();
  await expect(page.getByText('Wrong section')).toHaveCount(0);
  await expect(page.getByText('Not included')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Embedded' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Root' })).toBeVisible();
  await expect(page.locator('input[type=\"checkbox\"][data-embedded=\"true\"]')).toBeDisabled();
  await expect(page.locator('input[type=\"checkbox\"][data-source-line]:not([data-embedded])')).toBeDisabled();
  expect(github.requests.filter(request => request.path.includes('/git/blobs/'))).toHaveLength(2);
});

function makePdf(): string {
  const content = 'BT /F1 18 Tf 30 350 Td (Reading sample PDF) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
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
