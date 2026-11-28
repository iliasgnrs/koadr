import { expect, test } from '@playwright/test';

/*
 * End-to-end proof for the provisioned innovation accounts (the live check for
 * supabase/seed_innovation_accounts.sql and scripts/seed-deepseek-keys.mjs):
 *
 *   E2E_BASE_URL=http://127.0.0.1:5173 npx playwright test --config=playwright.verify-accounts.config.ts
 *
 * The expected account is configurable so the same test covers all seven:
 *
 *   E2E_EMAIL=innovation4@gnrs.gr E2E_PASSWORD=4innovation npx playwright test ...
 */

const email = process.env.E2E_EMAIL ?? 'innovation1@gnrs.gr';
const password = process.env.E2E_PASSWORD ?? '1innovation';

test('a provisioned account signs in and is locked to DeepSeek V4 Flash', async ({ page }) => {
  await page.goto('/login');

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();

  // A full reload follows sign-in, so wait for the workspace rather than a URL.
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 });

  /*
   * The welcome flow must not appear: the seed marks the account onboarded, and
   * the provider step is already done.
   */
  await expect(page.getByText('Your profile')).toHaveCount(0);

  // Provider and model are pinned, shown as text not an open picker.
  await expect(page.getByText('Deepseek', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('DeepSeek V4 Flash').first()).toBeVisible({ timeout: 30_000 });

  // The account lock is what keeps both dropdowns read-only.
  await expect(page.getByTitle('Model is set by your account')).toBeVisible();

  // Clicking the model box must not open the list.
  await page.getByText('DeepSeek V4 Flash').first().click();
  await expect(page.getByRole('listbox', { name: '' })).toHaveCount(0);

  // The key is stored on the account, never rendered.
  await expect(page.locator('body')).not.toContainText('sk-a54bc3004368411ca1c3115224bfae68');
});
