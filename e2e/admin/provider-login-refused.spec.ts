import { test, expect } from '@playwright/test';

test('a provider login that gives no session does not blame the password', async ({ page }, testInfo) => {
  // The provider returns here after its own login. With no session cookie, SITMUN refused the user.
  await page.goto('/#/callback');

  const message = page.getByText(/Incorrect username and\/or password|You could not enter SITMUN/);
  await expect(message).toBeVisible();
  const screenshot = testInfo.outputPath('admin-provider-login-refused.png');
  await page.screenshot({ path: screenshot });
  await testInfo.attach('admin-provider-login-refused', {
    path: screenshot,
    contentType: 'image/png',
  });

  await expect(message).toHaveText(
    'You could not enter SITMUN with this account. Contact the administrator',
  );
});
