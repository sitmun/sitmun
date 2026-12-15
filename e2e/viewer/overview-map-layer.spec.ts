import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { urls } from '../ports.mjs';
import { APP_ID, isBackendRequest, OVERVIEW_MAP_TASK_ID, readViewerCredentials, TERRITORY_ID } from './fixtures';
import { loginAdmin } from './helpers/tasks';
import { ADMIN_JSON } from './helpers/wfs-t';

/**
 * The Overview Map task names its layer as a layer reference. The profile sends it as layer/<id>
 * when the user's roles reach the layer, and the viewer draws that layer in the overview instead of
 * the situation map. The test reads the PNOA WMS at www.ign.es, so it needs that service.
 */
// Seed layer PNOA (WMS service 10002), which the viewer user's role reaches in the territory.
const PNOA_LAYER_ID = 10003;
const PNOA_URL = 'https://www.ign.es/wms-inspire/pnoa-ma';
const WMTS_STUB = `${urls.wmtsStub}/wmts`;

type Profile = {
  layers: Array<Record<string, unknown>>;
  services: Array<Record<string, unknown>>;
  tasks: Array<{ 'ui-control'?: string; parameters?: Record<string, unknown> }>;
};

/**
 * Adds a layer of the local WMTS stub to the profile and names it in the Overview Map task, as the
 * profile does for a WMTS layer the user's roles reach. Returns the overview task's parameters.
 */
async function withWmtsOverviewLayer(page: Page): Promise<() => Record<string, unknown> | undefined> {
  let parameters: Record<string, unknown> | undefined;
  await page.context().route(`**/config/client/profile/${APP_ID}/${TERRITORY_ID}**`, async (route) => {
    const response = await route.fetch();
    const profile = (await response.json()) as Profile;
    profile.services.push({ id: 'service/e2e-wmts', url: WMTS_STUB, type: 'WMTS', isProxied: false, parameters: { matrixSet: 'EPSG:25831', format: 'image/png' } });
    profile.layers.push({ id: 'layer/e2e-wmts', title: 'E2E WMTS overview', service: 'service/e2e-wmts', layers: ['orto'] });
    for (const task of profile.tasks) {
      if (task['ui-control'] === 'sitna.overviewMap') {
        task.parameters = { ...task.parameters, layer: 'layer/e2e-wmts' };
        parameters = task.parameters;
      }
    }
    await route.fulfill({ response, json: profile });
  });
  return () => parameters;
}

/** The Overview Map task's parameters in the profile the viewer reads. */
function overviewParameters(page: Page): () => Record<string, unknown> | undefined | null {
  let parameters: Record<string, unknown> | undefined | null = null;
  page.on('response', async (response) => {
    if (!response.url().includes(`/config/client/profile/${APP_ID}/${TERRITORY_ID}`) || !response.ok()) return;
    const profile = (await response.json().catch(() => null)) as Profile | null;
    parameters = profile?.tasks.find((task) => task['ui-control'] === 'sitna.overviewMap')?.parameters;
  });
  return () => parameters;
}

async function setTaskRows(admin: APIRequestContext, rows: unknown[]): Promise<void> {
  const response = await admin.patch(`/backend/api/tasks/${OVERVIEW_MAP_TASK_ID}`, {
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
  await page.goto(`/user/map/${APP_ID}/${TERRITORY_ID}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#tc-slot-ovmap').waitFor({ state: 'attached', timeout: 90_000 });
}

/** The URL and layer names of the overview's layer, once the map and the overview have loaded. */
async function overviewLayer(page: Page): Promise<{ url?: string; names?: unknown } | null> {
  return page.evaluate(() => {
    type Layer = { url?: string; names?: unknown };
    type SitnaMap = { isLoaded?: boolean; getControlsByClass: (name: string) => Array<{ isLoaded?: boolean; layer?: Layer }> };
    const w = window as unknown as { TC?: { Map?: { get: (el: Element) => SitnaMap } } };
    const el = document.querySelector('.tc-map');
    const map = el ? w.TC?.Map?.get(el) : undefined;
    const overview = map?.isLoaded ? map.getControlsByClass('TC.control.OverviewMap')[0] : undefined;
    return overview?.isLoaded && overview.layer ? { url: overview.layer.url, names: overview.layer.names } : null;
  });
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.locator('.tc-ovmap-panel').screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test.describe('Overview map layer named by its task', () => {
  let admin: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
  });

  test.afterAll(async () => {
    await setTaskRows(admin, []).catch(() => undefined);
    await admin.dispose();
  });

  test('the overview draws the layer the Overview Map task names', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await setTaskRows(admin, [
      { name: 'layer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'layer', id: PNOA_LAYER_ID, name: 'PNOA' }) },
    ]);
    const painted: string[] = [];
    page.on('response', (response) => {
      const url = response.url();
      if (url.startsWith(PNOA_URL) && /request=GetMap/i.test(url) && response.ok()) painted.push(url);
    });

    await openMap(page);
    await expect.poll(() => overviewLayer(page), { timeout: 90_000 }).not.toBeNull();
    const panel = page.locator('.tc-ovmap-panel');
    await panel.locator('> h1').click();
    await expect(panel).not.toHaveClass(/tc-collapsed-right/);
    await shot(page, testInfo, 'overview-map-layer-before');

    expect(await overviewLayer(page)).toEqual({ url: PNOA_URL, names: ['OI.OrthoimageCoverage'] });
    await expect.poll(() => painted.length, { timeout: 60_000, message: 'the overview asks PNOA for a map' }).toBeGreaterThan(0);
    await shot(page, testInfo, 'overview-map-layer-after');
  });

  test('a WMTS layer the task names is drawn with its matrix set', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await setTaskRows(admin, []);
    const parameters = await withWmtsOverviewLayer(page);
    const tiles: string[] = [];
    page.on('request', (request) => {
      if (request.url().startsWith(WMTS_STUB) && /[?&]layer=orto(&|$)/i.test(request.url())) tiles.push(request.url());
    });

    await openMap(page);
    await expect.poll(() => overviewLayer(page), { timeout: 90_000 }).not.toBeNull();
    expect(parameters()).toEqual({ layer: 'layer/e2e-wmts' });
    const panel = page.locator('.tc-ovmap-panel');
    await panel.locator('> h1').click();
    expect((await overviewLayer(page))?.url).toBe(WMTS_STUB);
    await expect.poll(() => tiles.length, { timeout: 60_000, message: 'the overview asks the WMTS stub for tiles' }).toBeGreaterThan(0);
    await shot(page, testInfo, 'overview-map-wmts-layer-after');
  });

  test('a deleted layer is left out of the profile and the overview shows its default layer', async ({ page }) => {
    test.setTimeout(240_000);
    await setTaskRows(admin, [
      { name: 'layer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'layer', id: 999999, name: 'Old situation map' }) },
    ]);
    const parameters = overviewParameters(page);
    await openMap(page);
    await expect.poll(() => overviewLayer(page), { timeout: 90_000 }).not.toBeNull();
    expect(parameters()?.['layer'], 'the profile leaves the reference out').toBeUndefined();
    expect((await overviewLayer(page))?.url).not.toBe(PNOA_URL);
  });

  test('with no layer stored, the overview shows the situation map or the first background', async ({ page }) => {
    test.setTimeout(240_000);
    await setTaskRows(admin, []);
    await openMap(page);
    await expect.poll(() => overviewLayer(page), { timeout: 90_000 }).not.toBeNull();
    expect((await overviewLayer(page))?.url).not.toBe(PNOA_URL);
  });
});
