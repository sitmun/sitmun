import { test, expect, type Locator, type Page } from '@playwright/test';
import { APP_ID, isBackendRequest, readViewerCredentials, TERRITORY_ID } from './fixtures';

/**
 * On a map, **Hide toolbar** collapses the navigation bar to zero height and makes it
 * ignore the pointer; **Show toolbar** restores it (#159: the collapse no longer uses
 * @angular/animations).
 */
async function login(page: Page): Promise<void> {
  const credentials = await readViewerCredentials();
  await page.goto('/auth/login');
  await page.locator('input[name="username"]').fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  const account = page.waitForResponse(
    (response) => isBackendRequest(response, '/account', 'GET') && response.ok(),
  );
  await page.locator('form .login-button button').click();
  await account;
  await expect(page).toHaveURL(/\/user\/dashboard/);
}

function hostHeight(bar: Locator): Promise<number> {
  return bar.evaluate((el) => el.getBoundingClientRect().height);
}

test.describe('Navigation bar collapse on the map (#159)', () => {
  test('hide collapses the toolbar and show restores it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await login(page);
    await page.goto(`/user/map/${APP_ID}/${TERRITORY_ID}`, { waitUntil: 'domcontentloaded' });

    const bar = page.locator('app-navigation-bar');
    const hide = page.getByRole('button', { name: 'Hide toolbar' });
    const show = page.getByRole('button', { name: 'Show toolbar' });

    await expect(hide).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => hostHeight(bar)).toBe(64);

    await hide.click();
    await expect(show).toBeVisible();
    await expect.poll(() => hostHeight(bar)).toBe(0);
    await expect(bar).toHaveCSS('pointer-events', 'none');

    await show.click();
    await expect(hide).toBeVisible();
    await expect.poll(() => hostHeight(bar)).toBe(64);
    await expect(bar).toHaveCSS('pointer-events', 'auto');
  });
});
