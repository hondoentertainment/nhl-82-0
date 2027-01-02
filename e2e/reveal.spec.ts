import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test('the season plays out game by game and can be skipped', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('mode-classic').click();
  for (let round = 1; round <= 6; round++) {
    await page.getByTestId('spin-button').click();
    if (round === 6) await page.evaluate(() => (window.__E2E__ = false));
    await page.locator('[data-testid^="draft-"]').first().click();
  }
  await expect(page.getByTestId('season-strip').locator('span')).toHaveCount(82);
  await expect(page.getByTestId('reveal')).toContainText(/Game \d+ of 82/);
  await page.getByTestId('skip-reveal').click();
  await expect(page.getByTestId('result')).toBeVisible();
  const [wins, losses] = (await page.getByTestId('final-record').innerText()).split('-').map(Number);
  await expect(page.locator('[data-state="lost"]')).toHaveCount(losses!);
  await expect(page.locator('[data-state="won"], [data-state="perfect"]')).toHaveCount(wins!);
});
