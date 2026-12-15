import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { urls } from '../ports.mjs';
import { APP_ID, isBackendRequest, readViewerCredentials, TERRITORY_ID } from './fixtures';
import { loginAdmin } from './helpers/tasks';
import { ADMIN_JSON } from './helpers/wfs-t';

/**
 * The 3D view element is the viewer's own (`controlDefaults` `sitna.threed.div`), not a task option:
 * an id the page lacks breaks 3D. Saving a `div` row on the 3D View task answers 400, and the view
 * opens in `#tc-slot-threed`. The globe stays blank here: no seed background has EPSG:4326 tiles.
 */
// Seeded basic task on sitna.threed.
const THREED_TASK_ID = 27;
const mapUrl = `/user/map/${APP_ID}/${TERRITORY_ID}`;

async function setTaskRows(admin: APIRequestContext, rows: unknown[]): Promise<void> {
  const response = await admin.patch(`/backend/api/tasks/${THREED_TASK_ID}`, {
    headers: ADMIN_JSON,
    data: { properties: rows.length ? { parameters: rows } : null },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

async function openMap(page: Page): Promise<void> {
  const credentials = await readViewerCredentials();
  await page.goto('/auth/login');
  await page.locator('input[name="username"]').fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  const account = page.waitForResponse((response) => isBackendRequest(response, '/account', 'GET') && response.ok());
  await page.locator('form .login-button button').click();
  await account;
  await page.goto(mapUrl, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.tc-ctl-3d-btn')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('.map-loading-overlay')).toBeHidden({ timeout: 90_000 });
}

function on3D(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const TC = (window as unknown as { TC?: { getMap?: (el: Element) => any } }).TC;
    return Array.from(document.querySelectorAll('.tc-map, #mapa'))
      .map((el) => TC?.getMap?.(el))
      .some((map) => map?.on3DView);
  });
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test.describe('3D view element', () => {
  let admin: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
  });

  test.afterAll(async () => {
    await setTaskRows(admin, []).catch(() => undefined);
    await admin.dispose();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
  });

  test('saving a view element on the 3D View task answers 400', async () => {
    const response = await admin.patch(`/backend/api/tasks/${THREED_TASK_ID}`, {
      headers: ADMIN_JSON,
      data: { properties: { parameters: [{ name: 'div', type: 'string', value: 'map-3d' }] } },
    });
    expect(response.status()).toBe(400);
  });

  test('the 3D view opens in the viewer\'s own element', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await openMap(page);
    await page.locator('.tc-ctl-3d-btn').click();
    await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(true);
    await expect(page.locator('#tc-slot-threed .cesium-widget canvas')).toBeVisible();
    await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
    await shot(page, testInfo, 'threed-view');
  });
});
