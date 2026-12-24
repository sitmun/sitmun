import { test, expect } from '@playwright/test';

test('a provider login that gives no session does not blame the password', async ({ page }, testInfo) => {
  // The provider returns here after its own login. With no session cookie, SITMUN refused the user.
  await page.goto('/callback');

  const notification = page.locator('app-notification');
  await expect(notification).toContainText(/\S/);
  const screenshot = testInfo.outputPath('provider-login-refused.png');
  await page.screenshot({ path: screenshot });
  await testInfo.attach('provider-login-refused', { path: screenshot, contentType: 'image/png' });

  await expect(notification).toContainText(
    'You could not enter SITMUN with this account. Contact the administrator',
  );
  await expect(notification).not.toContainText('Incorrect access data');
});
