import { expect, test } from '@playwright/test';
import { openApp, playFullDraft } from './helpers';

test.describe('draft safety and feedback', () => {
  test('resumes an unfinished draft after a refresh', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('mode-classic').click();
    await page.getByTestId('spin-button').click();
    await page.locator('[data-testid^="draft-"]').first().click();
    await expect(page.getByTestId('round-meta')).toContainText('Round 2');
    const drafted = await page.locator('.slot-name').first().textContent();

    await page.reload();
    await expect(page.getByTestId('resume-draft')).toContainText('Classic draft in progress');
    await page.getByTestId('resume-continue').click();
    await expect(page.getByTestId('round-meta')).toContainText('Round 2');
    await expect(page.locator('.slot-name').first()).toHaveText(drafted!);

    await page.getByTestId('undo-pick').click();
    await expect(page.getByTestId('round-meta')).toContainText('Round 1');
    await expect(page.locator('.slot-name')).toHaveCount(0);
  });

  test('starting another mode keeps the unfinished draft', async ({ page }) => {
    await openApp(page);
    for (const mode of ['classic', 'iceiq']) {
      await page.getByTestId(`mode-${mode}`).click();
      await page.getByTestId('spin-button').click();
      await page.locator('[data-testid^="draft-"]').first().click();
      await page.getByTestId('quit').click();
    }
    await expect(page.getByTestId('resume-draft')).toHaveCount(2);
    await expect(page.getByTestId('resume-draft').first()).toContainText('Classic');
  });

  test('a slow challenge post does not clear the friend form', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/challenge-board*', async (route) => {
      if (route.request().method() === 'POST') await held;
      await route.fulfill({ status: 503, json: { error: 'down' } });
    });
    await openApp(page);
    await page.getByTestId('challenge-new').click();
    await playFullDraft(page);
    await page.getByTestId('rematch-name').fill('Sam');
    release();
    await expect(page.getByTestId('board-failed')).toBeVisible();
    await expect(page.getByTestId('rematch-name')).toHaveValue('Sam');
  });

  test('Daily resumes its one attempt instead of restarting', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('mode-daily').click();
    await page.getByTestId('spin-button').click();
    await page.locator('[data-testid^="draft-"]').first().click();
    await expect(page.getByTestId('round-meta')).toContainText('Round 2');
    await page.getByTestId('quit').click();
    await expect(page.getByTestId('mode-daily')).toContainText('1 of 6 picks made');
    await page.getByTestId('mode-daily').click();
    await expect(page.getByTestId('round-meta')).toContainText('Round 2');
  });

  test('a refresh during the reveal keeps the last Daily pick', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('mode-daily').click();
    // Hold the reveal: its counter is driven by animation frames.
    await page.evaluate(() => {
      window.requestAnimationFrame = () => 0;
    });
    for (let round = 1; round <= 6; round++) {
      await page.getByTestId('spin-button').click();
      await page.locator('[data-testid^="draft-"]').first().click();
    }
    await expect(page.getByTestId('reveal')).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('mode-daily')).toContainText('6 of 6 picks made');
    await page.getByTestId('mode-daily').click();
    await expect(page.getByTestId('result')).toBeVisible();
    await expect(page.locator('.slot[data-filled="true"]')).toHaveCount(6);
  });

  test('Ice IQ hides tiers and Hall of Fame badges and lists by name', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('mode-iceiq').click();
    await page.getByTestId('spin-button').click();
    await expect(page.getByTestId('player-list')).toBeVisible();
    await expect(page.locator('.tier-dots, .badge.hof')).toHaveCount(0);
    const names = await page.locator('.player-name').allTextContents();
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  test('One Franchise keeps the club on Play again', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('mode-franchise').click();
    await page.getByTestId('franchise-edm').click();
    await playFullDraft(page);
    await expect(page.getByTestId('hindsight')).toBeVisible();
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(page.getByTestId('round-meta')).toContainText('Edmonton Oilers');
  });

  test('shows the result at once and can retry a failed board post', async ({ page }) => {
    let online = false;
    await page.route('**/api/daily', async (route) => {
      if (online) await route.fulfill({ json: { ok: true, rank: 3 } });
      else await route.fulfill({ status: 503, json: { error: 'down' } });
    });
    await openApp(page);
    await page.getByTestId('mode-daily').click();
    await playFullDraft(page);
    await expect(page.getByTestId('board-failed')).toBeVisible();
    online = true;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('daily-rank')).toContainText('#3');
  });
});
