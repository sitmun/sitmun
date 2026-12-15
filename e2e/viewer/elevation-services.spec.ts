import { expect, test, type APIRequestContext, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { urls } from '../ports.mjs';
import { APP_ID, FEATURE_INFO_TASK_ID, isBackendRequest, readViewerCredentials, TERRITORY_ID } from './fixtures';
import { loginAdmin } from './helpers/tasks';
import { ADMIN_JSON } from './helpers/wfs-t';

/**
 * Elevation services named by an elevation option (here featureInfo's displayElevation). SITNA asks
 * every listed service and keeps, per point, the value of the first in the list that answers
 * (TC/tool/Elevation.js, getElevation). Every elevation host is route-mocked: no request leaves
 * the machine. Each service at its SITNA address and at a `url` override is checked.
 */
const DEFAULT_URL = {
  elevationServiceIDENA: 'https://idena.navarra.es/ogc/wps',
  elevationServiceIGNEs: 'https://api-processes.idee.es/processes/getElevation/execution',
  elevationServiceIGNFr: 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json',
} as const;
const OVERRIDE_URL = {
  elevationServiceIDENA: 'https://idena.elevation.e2e.test/ogc/wps',
  elevationServiceIGNEs: 'https://ign-es.elevation.e2e.test/processes/getElevation',
  elevationServiceIGNFr: 'https://ign-fr.elevation.e2e.test/alti/elevation.json',
} as const;
type ServiceName = keyof typeof DEFAULT_URL;
// IGN France always lists its resources at this address first (ElevationServiceIGNFr.js, #init).
const IGN_FR_RESOURCES = 'https://data.geopf.fr/altimetrie/resources';
const ELEVATION_HOSTS = /^https?:\/\/(idena\.navarra\.es|api-processes\.idee\.es|data\.geopf\.fr|[a-z-]+\.elevation\.e2e\.test)\//;
const ELEVATION = { elevationServiceIDENA: 222, elevationServiceIGNEs: 111, elevationServiceIGNFr: 333 } as const;

/** Answers each elevation host as its service would, and records the URLs asked. */
async function mockElevation(context: BrowserContext, asked: string[]): Promise<void> {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
  await context.route(ELEVATION_HOSTS, async (route) => {
    const url = route.request().url();
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST' } });
      return;
    }
    asked.push(url);
    const json = (body: unknown) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.startsWith(IGN_FR_RESOURCES)) return json({ resources: [{ _id: 'ign_rge_alti_wld' }] });
    if (/idena/.test(url)) return json({ coordinates: [[0, 0, ELEVATION.elevationServiceIDENA], [0, 0, 5]] });
    if (/ign-es|idee/.test(url)) return json({ values: [[-1.6, 42.8, ELEVATION.elevationServiceIGNEs]] });
    return json({ elevations: [{ lon: -1.6, lat: 42.8, z: ELEVATION.elevationServiceIGNFr }] });
  });
}

async function setRows(admin: APIRequestContext, rows: unknown[]): Promise<void> {
  const response = await admin.patch(`/backend/api/tasks/${FEATURE_INFO_TASK_ID}`, {
    headers: ADMIN_JSON,
    data: { properties: rows.length ? { parameters: rows } : null },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

const servicesRow = (services: unknown[]) => [
  { name: 'displayElevation', type: 'object', value: JSON.stringify({ services }) },
];

async function openMap(page: Page): Promise<void> {
  const credentials = await readViewerCredentials();
  await page.goto('/auth/login');
  await page.locator('input[name="username"]').fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  const account = page.waitForResponse((response) => isBackendRequest(response, '/account', 'GET') && response.ok());
  await page.locator('form .login-button button').click();
  await account;
  await page.goto(`/user/map/${APP_ID}/${TERRITORY_ID}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.map-loading-overlay')).toBeHidden({ timeout: 90_000 });
  await page.waitForFunction(() => {
    const w = window as unknown as { TC?: { Map?: { get: (el: Element) => { isLoaded?: boolean } } } };
    const el = document.querySelector('.tc-map');
    return !!(el && w.TC?.Map?.get(el)?.isLoaded);
  }, undefined, { timeout: 90_000 });
}

/** Queries the map centre with the featureInfo control, as a click on the map does. */
async function queryCentre(page: Page): Promise<void> {
  await page.evaluate(() => {
    type SitnaMap = { getExtent: () => number[]; getControlsByClass: (name: string) => Array<{ callback: (coords: number[]) => unknown }> };
    const w = window as unknown as { TC: { Map: { get: (el: Element) => SitnaMap } } };
    const map = w.TC.Map.get(document.querySelector('.tc-map') as Element);
    const [minX, minY, maxX, maxY] = map.getExtent();
    void map.getControlsByClass('TC.control.FeatureInfo')[0].callback([(minX + maxX) / 2, (minY + maxY) / 2]);
  });
}

// SITNA's IDENA address has no scheme (//idena.navarra.es/ogc/wps): an http page asks it over http.
const askedFor = (asked: string[], name: ServiceName, url: Record<ServiceName, string>) =>
  asked.some((a) => a.replace(/^http:/, 'https:').startsWith(url[name]));

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test.describe('Elevation services named by the task', () => {
  let admin: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
  });

  test.afterAll(async () => {
    await setRows(admin, []).catch(() => undefined);
    await admin.dispose();
  });

  test('with no services stored, SITNA asks its own services at their own addresses', async ({ page, context }) => {
    test.setTimeout(240_000);
    await setRows(admin, []);
    const asked: string[] = [];
    await mockElevation(context, asked);
    await openMap(page);
    await queryCentre(page);
    for (const name of Object.keys(DEFAULT_URL) as ServiceName[]) {
      await expect.poll(() => askedFor(asked, name, DEFAULT_URL), { timeout: 60_000, message: name }).toBe(true);
    }
  });

  for (const name of Object.keys(DEFAULT_URL) as ServiceName[]) {
    test(`${name} alone, at its own address, is the only service asked`, async ({ page, context }) => {
      test.setTimeout(240_000);
      await setRows(admin, servicesRow([{ name }]));
      const asked: string[] = [];
      await mockElevation(context, asked);
      await openMap(page);
      await queryCentre(page);
      await expect.poll(() => askedFor(asked, name, DEFAULT_URL), { timeout: 60_000 }).toBe(true);
      for (const other of (Object.keys(DEFAULT_URL) as ServiceName[]).filter((n) => n !== name)) {
        expect(askedFor(asked, other, DEFAULT_URL), `${other} is not asked`).toBe(false);
      }
    });

    test(`${name} at another https address is asked there, not at its own`, async ({ page, context }) => {
      test.setTimeout(240_000);
      await setRows(admin, servicesRow([{ name, url: OVERRIDE_URL[name] }]));
      const asked: string[] = [];
      await mockElevation(context, asked);
      await openMap(page);
      await queryCentre(page);
      await expect.poll(() => asked.some((a) => a.startsWith(OVERRIDE_URL[name])), { timeout: 60_000 }).toBe(true);
      expect(askedFor(asked, name, DEFAULT_URL), `${name} is not asked at its own address`).toBe(false);
    });
  }

  for (const order of [
    ['elevationServiceIGNEs', 'elevationServiceIDENA'],
    ['elevationServiceIDENA', 'elevationServiceIGNEs'],
  ] as ServiceName[][]) {
    test(`the first of ${order.join(', ')} that answers gives the elevation`, async ({ page, context }, testInfo) => {
      test.setTimeout(240_000);
      await setRows(admin, servicesRow(order.map((name) => ({ name, url: OVERRIDE_URL[name] }))));
      const asked: string[] = [];
      await mockElevation(context, asked);
      await openMap(page);
      await queryCentre(page);
      for (const name of order) {
        await expect.poll(() => asked.some((a) => a.startsWith(OVERRIDE_URL[name])), { timeout: 60_000, message: name }).toBe(true);
      }
      const value = page.locator('.tc-ctl-finfo').getByText(new RegExp(`\\b${ELEVATION[order[0]]}\\b`)).first();
      await expect(value).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('.tc-ctl-finfo').getByText(new RegExp(`\\b${ELEVATION[order[1]]}\\b`))).toHaveCount(0);
      // SITNA's toasts, such as its HTTPS notice on this http viewer, grey the map while they fade.
      await page.locator('.tc-toast').evaluateAll((toasts) => toasts.forEach((toast) => (toast as HTMLElement).click()));
      await expect(page.locator('.tc-toast')).toHaveCount(0);
      await page.waitForFunction(() => document.getAnimations()
        .every((animation) => animation.playState !== 'running' || animation.effect?.getTiming().iterations === Infinity));
      await shot(page, testInfo, `elevation-first-${order[0]}-after`);
    });
  }
});
