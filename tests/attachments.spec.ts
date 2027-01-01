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
  const github = new StandInGitHub({ files: new Map<string, string | Uint8Array>([
    ['Folder/picture.png', Uint8Array.from([1, 2, 3])],
    ['Folder/guide.pdf', '%PDF-1.4 sample'],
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
});
