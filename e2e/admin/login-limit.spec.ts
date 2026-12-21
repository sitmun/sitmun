import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

// Default sitmun.authentication.login-rate-limit.max-failures-per-username.
const FAILURES_PER_USERNAME = 10;

test('admin login refused by the limit says so, not that the password is wrong', async ({ page }, testInfo) => {
  const username = `e2e-limit-${randomUUID()}`;
  for (let i = 0; i < FAILURES_PER_USERNAME; i++) {
    const failed = await page.request.post('/backend/api/authenticate/admin', {
      data: { username, password: 'wrong' },
    });
    expect(failed.status()).toBe(401);
  }

  await page.goto('/#/login');
  await page.locator('[formControlName="username"]').fill(username);
  await page.locator('[formControlName="password"]').fill('wrong');
  const refused = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/backend/api/authenticate/admin' &&
      response.request().method() === 'POST',
  );
  await page.locator('button[type="submit"]').click();
  expect((await refused).status()).toBe(429);

  const alert = page.locator('.alert-danger');
  await expect(alert).toBeVisible();
  const screenshot = testInfo.outputPath('admin-login-limit.png');
  await page.locator('mat-card').first().screenshot({ path: screenshot });
  await testInfo.attach('admin-login-limit', { path: screenshot, contentType: 'image/png' });

  await expect(alert).toHaveText('Too many failed login attempts. Try again later');
});
