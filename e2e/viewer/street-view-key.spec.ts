import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { urls } from '../ports.mjs';
import { APP_ID, isBackendRequest, readViewerCredentials, STREET_VIEW_TASK_ID, TERRITORY_ID } from './fixtures';
import { loginAdmin } from './helpers/tasks';
import { ADMIN_JSON } from './helpers/wfs-t';

/**
 * The Street View task's Google Maps key reaches the address SITNA loads the Google Maps API from
 * (TC/control/StreetView.js, register and callback). The loader is route-mocked and answers an empty
 * script: no request reaches Google, so no panorama opens.
 */
// SITNA's address has no scheme (`Consts.url.GOOGLEMAPS`), so it takes the viewer's.
const GOOGLE_MAPS = /^https?:\/\/maps\.googleapis\.com\/maps\/api\/js/;
const KEY = 'AIzaSyD-e2e_TestKey0123456789abcdefghi';

async function setRows(admin: APIRequestContext, rows: unknown[]): Promise<void> {
  const response = await admin.patch(`/backend/api/tasks/${STREET_VIEW_TASK_ID}`, {
    headers: ADMIN_JSON,
    data: { properties: rows.length ? { parameters: rows } : null },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

/** Opens the map, drops Street View on its centre, and returns the Google Maps address asked. */
async function loaderUrl(page: Page): Promise<URL> {
  const asked: string[] = [];
  await page.context().route(GOOGLE_MAPS, async (route) => {
    asked.push(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
  });
  const credentials = await readViewerCredentials();
  await page.goto('/auth/login');
  await page.locator('input[name="username"]').fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  const account = page.waitForResponse((response) => isBackendRequest(response, '/account', 'GET') && response.ok());
  await page.locator('form .login-button button').click();
  await account;
  await page.goto(`/user/map/${APP_ID}/${TERRITORY_ID}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    type SitnaMap = { isLoaded?: boolean; getControlsByClass: (name: string) => unknown[] };
    const w = window as unknown as { TC?: { Map?: { get: (el: Element) => SitnaMap } } };
    const el = document.querySelector('.tc-map');
    const map = el ? w.TC?.Map?.get(el) : undefined;
    return !!map?.isLoaded && map.getControlsByClass('TC.control.StreetView').length > 0;
  }, undefined, { timeout: 90_000 });
  // As a drop of the Street View figure on the map does (StreetView.js, line 233).
  await page.evaluate(() => {
    type SitnaMap = { getExtent: () => number[]; getControlsByClass: (name: string) => Array<{ callback: (coords: number[]) => unknown }> };
    const w = window as unknown as { TC: { Map: { get: (el: Element) => SitnaMap } } };
    const map = w.TC.Map.get(document.querySelector('.tc-map') as Element);
    const [minX, minY, maxX, maxY] = map.getExtent();
    void map.getControlsByClass('TC.control.StreetView')[0].callback([(minX + maxX) / 2, (minY + maxY) / 2]);
  });
  await expect.poll(() => asked.length, { timeout: 30_000, message: 'SITNA asks for the Google Maps API' }).toBeGreaterThan(0);
  return new URL(asked[0]);
}

test.describe('Street View Google Maps key', () => {
  let admin: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
  });

  test.afterAll(async () => {
    await setRows(admin, []).catch(() => undefined);
    await admin.dispose();
  });

  test('the key the task stores reaches the Google Maps address', async ({ page }) => {
    test.setTimeout(180_000);
    await setRows(admin, [{ name: 'googleMapsKey', type: 'string', value: KEY }]);
    const url = await loaderUrl(page);
    expect(url.searchParams.get('key')).toBe(KEY);
    expect(url.searchParams.get('callback')).toMatch(/^SV_/);
  });

  test('with no key stored, the Google Maps address carries none', async ({ page }) => {
    test.setTimeout(180_000);
    await setRows(admin, []);
    const url = await loaderUrl(page);
    expect(url.searchParams.has('key')).toBe(false);
  });
});
