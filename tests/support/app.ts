import { expect, type Page } from '@playwright/test';
import { DEFAULT_REPO, FIXTURE_TOKEN, type StandInGitHub } from './stand-in-github';

export async function connect(page: Page, github: StandInGitHub): Promise<void> {
  await github.install(page);
  await page.goto('/');
  await page.getByLabel('Notes repo').fill(DEFAULT_REPO);
  await page.getByLabel('Access token').fill(FIXTURE_TOKEN);
  await page.getByRole('button', { name: 'Connect to Notes repo' }).click();
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
}
