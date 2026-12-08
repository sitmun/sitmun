import { test, expect } from '../fixtures';
import { control, waitForFormReady } from '../helpers/form';

test.describe('Slow startup', () => {
  test('keeps the requested route when setup status answers after the waiting page', async ({
    page,
  }, testInfo) => {
    let delayed = false;
    await page.route('**/api/setup/status', async (route) => {
      if (!delayed) {
        delayed = true;
        await new Promise((resolve) => setTimeout(resolve, 2_500));
      }
      await route.continue();
    });

    await page.goto('/#/role/-1/roleForm');
    await expect(page.locator('app-backend-waiting')).toBeVisible();
    await expect(page.locator('app-backend-waiting')).toBeHidden({ timeout: 15_000 });
    await expect(
      control(page, 'name').or(page.locator('[formControlName="username"]')),
    ).toBeVisible({ timeout: 15_000 });

    const shot = testInfo.outputPath('slow-startup-route.png');
    await page.screenshot({ path: shot });
    await testInfo.attach('slow-startup-route', {
      path: shot,
      contentType: 'image/png',
    });

    await expect(page).toHaveURL(/#\/role\/-1\/roleForm$/);
    await waitForFormReady(page, 'name');
  });
});
