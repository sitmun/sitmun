import { expect, test, type APIRequestContext } from '@playwright/test';

import { APP_ID, SERVICE_ID, TERRITORY_ID, isBackendRequest, readViewerCredentials } from './fixtures';
import { proxyToken } from './helpers/proxy';
import { ADMIN_HEADERS, loginAdmin } from './helpers/tasks';
import { urls } from '../ports.mjs';

/** Seed cartography 10004 is on service SERVICE_ID with layers DTE50_MUN,DTE50_PROV. */
const GET_MAP = `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WMS/${SERVICE_ID}/10004?${new URLSearchParams({
  SERVICE: 'WMS',
  VERSION: '1.3.0',
  REQUEST: 'GetMap',
  LAYERS: 'DTE50_MUN,DTE50_PROV',
  STYLES: '',
  CRS: 'EPSG:25831',
  BBOX: '400000,4500000,500000,4700000',
  WIDTH: '2',
  HEIGHT: '2',
  FORMAT: 'image/png',
})}`;
const PROFILE = `/backend/api/config/client/profile/${APP_ID}/${TERRITORY_ID}`;

async function setMaintenance(admin: APIRequestContext, isUnavailable: boolean): Promise<void> {
  const patched = await admin.patch(`/backend/api/applications/${APP_ID}`, {
    headers: { ...ADMIN_HEADERS, 'Content-Type': 'application/merge-patch+json' },
    data: { isUnavailable },
  });
  expect(patched.ok(), `${patched.status()} ${await patched.text()}`).toBeTruthy();
}

/** Maintenance mode blocks an application on the server, not only in the viewer's dashboard. */
test('an application in maintenance is listed but its profile and proxied services answer 403', async ({
  page,
  playwright,
}) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const headers = { Authorization: `Bearer ${await proxyToken(viewer)}` };
    const open = await viewer.get(GET_MAP, { headers });
    expect(open.status(), await open.text()).toBe(200);
    expect((await viewer.get(PROFILE)).status()).toBe(200);

    await setMaintenance(admin, true);

    expect((await viewer.get(GET_MAP, { headers })).status()).toBe(403);
    expect((await viewer.get(PROFILE)).status()).toBe(403);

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
    await page.getByRole('tab', { name: 'Limited access applications' }).click();
    const item = page.locator('.dashboard-item-maintenance').first();
    await expect(item).toBeVisible();
    await expect(item.locator('.maintenance-tag')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('dashboard-maintenance.png'), fullPage: true });

    await setMaintenance(admin, false);
    expect((await viewer.get(GET_MAP, { headers })).status()).toBe(200);
  } finally {
    await setMaintenance(admin, false);
    await admin.dispose();
    await viewer.dispose();
  }
});
