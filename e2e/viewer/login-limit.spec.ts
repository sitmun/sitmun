import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { isBackendRequest } from './fixtures';

// Default sitmun.authentication.login-rate-limit.max-failures-per-username.
const FAILURES_PER_USERNAME = 10;

test.describe('Viewer login limit', () => {
  test('a login refused by the limit shows a translated message', async ({ page }, testInfo) => {
    const username = `e2e-limit-${randomUUID()}`;
    for (let i = 0; i < FAILURES_PER_USERNAME; i++) {
      const failed = await page.request.post('/backend/api/authenticate', {
        data: { username, password: 'wrong' },
      });
      expect(failed.status()).toBe(401);
    }

    await page.goto('/auth/login');
    const form = page.locator('form').filter({ has: page.locator('input[name="username"]') });
    await page.locator('input[name="username"]').fill(username);
    await page.locator('input[name="password"]').fill('wrong');
    const refused = page.waitForResponse((response) =>
      isBackendRequest(response, '/authenticate', 'POST'),
    );
    await page.locator('form .login-button button').click();
    expect((await refused).status()).toBe(429);

    await expect(form).toBeVisible();
    // Before 1.3.1 the refusal opened a generic error dialog; wait for whichever answer shows.
    await expect(
      page
        .getByText(/Too many failed login attempts|error\.too-many-requests|An error has ocurred/)
        .first(),
    ).toBeVisible();
    const screenshot = testInfo.outputPath('login-limit.png');
    await page.screenshot({ path: screenshot });
    await testInfo.attach('login-limit', { path: screenshot, contentType: 'image/png' });

    await expect(page.getByText('An error has ocurred')).toHaveCount(0);
    await expect(page.locator('app-notification')).toContainText(
      'Too many failed login attempts. Try again later',
    );
    await expect(page.locator('app-notification')).not.toContainText('error.too-many-requests');
  });
});
