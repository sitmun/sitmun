import { expect, test } from '../fixtures';
import { control, dismissBlockingOverlays, waitForFormReady } from '../helpers/form';

const ADMIN = { 'X-SITMUN-Client': 'admin' };

test.describe('Service Accept POST', () => {
  test('a WFS service starts at No, Transaction off and form POST on, and the chosen values are saved', async ({ page, request }) => {
    const created = await request.post('/backend/api/services', {
      headers: { ...ADMIN, 'Content-Type': 'application/json' },
      data: {
        name: `e2e-accept-post-${Date.now()}`,
        type: 'WFS',
        serviceURL: 'https://example.org/wfs',
        blocked: false,
        isProxied: true,
      },
    });
    expect(created.ok(), await created.text()).toBeTruthy();
    const id = Number(created.headers().location?.match(/\/services\/(\d+)/)?.[1]);
    try {
      expect(((await (await request.get(`/backend/api/services/${id}`, { headers: ADMIN })).json()) as {
        acceptPost: string;
        allowTransaction: boolean;
      }).acceptPost).toBe('OFF');
      expect(((await (await request.get(`/backend/api/services/${id}`, { headers: ADMIN })).json()) as {
        formPostUpstream: boolean;
      }).formPostUpstream).toBe(true);

      await page.goto(`/#/service/${id}/serviceForm`);
      await waitForFormReady(page, 'name');
      const select = page.getByTestId('service-accept-post');
      await select.scrollIntoViewIfNeeded();
      await dismissBlockingOverlays(page);
      await expect(select).toContainText(/^\s*No\s*$/);
      await select.click();
      await page.getByRole('option', { name: 'Authenticated users' }).click();
      await expect(select).toContainText('Authenticated users');
      const transaction = page.getByTestId('service-allow-transaction');
      await expect(transaction.locator('button[role="switch"]')).toHaveAttribute('aria-checked', 'false');
      await transaction.locator('button[role="switch"]').click();
      await expect(transaction.locator('button[role="switch"]')).toHaveAttribute('aria-checked', 'true');
      const formPost = page.getByTestId('service-form-post-upstream').locator('button[role="switch"]');
      await expect(formPost).toHaveAttribute('aria-checked', 'true');
      await formPost.click();
      await expect(formPost).toHaveAttribute('aria-checked', 'false');
      await control(page, 'isProxied').scrollIntoViewIfNeeded();
      await page
        .locator('.sitmun-service-form-proxy-auth-card')
        .screenshot({ path: test.info().outputPath('service-accept-post.png') });

      const saved = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith(`/api/services/${id}`) &&
          ['PUT', 'PATCH'].includes(response.request().method()),
      );
      await page.getByTestId('form-save').click();
      expect((await saved).ok()).toBeTruthy();

      const stored = (await (await request.get(`/backend/api/services/${id}`, { headers: ADMIN })).json()) as {
        acceptPost: string;
        allowTransaction: boolean;
        formPostUpstream: boolean;
      };
      expect(stored.acceptPost).toBe('AUTHENTICATED');
      expect(stored.allowTransaction).toBe(true);
      expect(stored.formPostUpstream).toBe(false);
    } finally {
      await request.delete(`/backend/api/services/${id}`, { headers: ADMIN });
    }
  });
});
