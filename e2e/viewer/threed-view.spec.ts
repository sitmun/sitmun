import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { urls } from '../ports.mjs';
import { APP_ID, isBackendRequest, readViewerCredentials, TERRITORY_ID } from './fixtures';
import { loginAdmin } from './helpers/tasks';
import { ADMIN_JSON } from './helpers/wfs-t';

/**
 * The 3D view element is the viewer's own (`controlDefaults` `sitna.threed.div`), not a task option:
 * an id the page lacks breaks 3D. Saving a `div` row on the 3D View task answers 400, and the view
 * opens in `#tc-slot-threed`. No seed background has EPSG:4326 tiles, so the globe is blank until
 * the task names a 3D basemap (`baseLayer`): the viewer sends that layer as every basemap's
 * `fallbackLayer`, and SITNA draws it in 3D when it cannot draw the basemap. The basemap test
 * reads the PNOA WMS at www.ign.es, so it needs that service.
 */
// Seeded basic task on sitna.threed.
const THREED_TASK_ID = 27;
// Seed layer PNOA (WMS service 10002), which the viewer user's role reaches in the territory.
const PNOA_LAYER_ID = 10003;
const PNOA_URL = 'https://www.ign.es/wms-inspire/pnoa-ma';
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

  test('the globe paints the layer the 3D View task names', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await setTaskRows(admin, [
      { name: 'baseLayer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'layer', id: PNOA_LAYER_ID }) },
    ]);
    try {
      // GetMap requests to PNOA in geographic coordinates: only the 3D view asks for them.
      const pending = new Set<string>();
      let painted = 0;
      const geographic = (url: string): boolean => {
        if (!url.startsWith(PNOA_URL)) return false;
        const params = new Map([...new URL(url).searchParams].map(([key, value]) => [key.toUpperCase(), value]));
        // Cesium asks WMS 1.3.0 for CRS:84, geographic coordinates in longitude, latitude order.
        return params.get('REQUEST') === 'GetMap' && ['CRS:84', 'EPSG:4326'].includes(params.get('CRS') ?? params.get('SRS') ?? '');
      };
      page.on('request', (request) => {
        if (geographic(request.url())) pending.add(request.url());
      });
      page.on('response', (response) => {
        if (pending.delete(response.url()) && response.ok()) painted += 1;
      });
      page.on('requestfailed', (request) => pending.delete(request.url()));

      await openMap(page);
      expect(painted + pending.size, 'no geographic imagery before 3D').toBe(0);
      await page.locator('.tc-ctl-3d-btn').click();
      await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(true);
      await expect.poll(() => painted, { timeout: 90_000 }).toBeGreaterThan(0);
      await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
      await expect.poll(() => pending.size, { timeout: 90_000 }).toBe(0);
      await shot(page, testInfo, 'threed-view-basemap');
    } finally {
      await setTaskRows(admin, []);
    }
  });
});
