import { readFile } from 'node:fs/promises';
import { expect, test, type APIRequestContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { urls } from '../ports.mjs';
import { grant, loginAdmin } from './helpers/tasks';
import { loginAndOpenMap } from './helpers/print-map';
import { ADMIN, ADMIN_JSON, API, addLeaf, create, publish, removeAccess, setAccess, type Seed } from './helpers/wfs-t';

/**
 * WFS Query against a real GeoServer (opt-in, SITMUN_E2E_GEOSERVER_URL; see
 * layer-field-settings-geoserver.spec.ts for the published `cat:municipis`). A query by municipality
 * name runs through the proxy, and the download of its results offers elevation only when the task
 * stores `displayElevation`.
 */
const GEOSERVER = process.env.SITMUN_E2E_GEOSERVER_URL;
const WFS_QUERY_TASK_ID = 29;
const FIELDS = [
  { name: 'codimuni', value: 'Code', order: 1, options: { show: true } },
  { name: 'nommuni', value: 'Name', order: 2, options: { show: true } },
  { name: 'aream5000', value: 'Area (km²)', order: 3, options: { show: true } },
];

type Layer = { service: number; cartography: number; permission: number; node: number; title: string };

async function shot(target: Locator, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await target.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

async function setTaskRows(admin: APIRequestContext, rows: unknown[]): Promise<void> {
  const response = await admin.patch(`/backend/api/tasks/${WFS_QUERY_TASK_ID}`, {
    headers: ADMIN_JSON,
    data: { properties: rows.length ? { parameters: rows } : null },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

async function queryAbrera(page: Page, layer: Layer): Promise<Locator> {
  await loginAndOpenMap(page);
  await addLeaf(page, layer.node);
  const row = page.locator('#tc-slot-wlm li.tc-ctl-wlm-elm').filter({ hasText: layer.title });
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.locator('sitna-button.tc-ctl-wlm-btn-more').click();
  await row.locator('sitna-button.tc-ctl-wfsquery-btn-open').click();

  const dialog = page.locator('.tc-ctl-wfsquery-dialog');
  const attribute = dialog.locator('select').filter({ has: page.locator('option[value="nommuni"]') }).first();
  await expect(attribute).toBeAttached({ timeout: 60_000 });
  await attribute.selectOption('nommuni');
  const value = dialog.locator('.tc-ctl-wfsquery-value input').first();
  await expect(value).toBeVisible({ timeout: 30_000 });
  await value.fill('Abrera');
  await dialog.locator('.tc-ctl-wfsquery-value sitna-button').first().click();
  await dialog.locator('.tc-ctl-wfsquery-btn-launch').click();

  const table = page.locator('.tc-ctl-rpanel-table table.tc-table');
  await expect(table).toBeVisible({ timeout: 90_000 });
  await expect(table).toContainText('Abrera');
  return page.locator('.tc-ctl-wfsquery-results');
}

async function openDownload(page: Page, results: Locator): Promise<Locator> {
  await results.locator('[class*="-btn-dwn"]').first().click();
  // SITNA keeps closed dialogs in the page; the open one is the visible body's window.
  const modal = page.locator('.tc-modal-body:visible').first().locator('xpath=..');
  await expect(modal).toBeVisible({ timeout: 30_000 });
  return modal;
}

type GeoJson = { features: { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }[] };

/** Downloads the results as GeoJSON from the open dialog and returns the parsed file. */
async function downloadGeoJson(page: Page, modal: Locator, testInfo: TestInfo, name: string): Promise<GeoJson> {
  // SITNA confirms that GeoJSON drops the layer's symbology.
  page.once('dialog', (dialog) => void dialog.accept().catch(() => undefined));
  const download = page.waitForEvent('download', { timeout: 180_000 });
  await modal.locator('sitna-button[data-format="GeoJSON"]').click();
  const path = testInfo.outputPath(name);
  await (await download).saveAs(path);
  await testInfo.attach(name, { path, contentType: 'application/geo+json' });
  return JSON.parse(await readFile(path, 'utf8'));
}

/** Flattens GeoJSON coordinates of any depth into their positions. */
function positions(coordinates: unknown): number[][] {
  const list = coordinates as unknown[];
  return Array.isArray(list[0]) ? list.flatMap(positions) : [list as number[]];
}

test.describe('WFS Query on GeoServer', () => {
  test.skip(!GEOSERVER, 'SITMUN_E2E_GEOSERVER_URL is not set');

  let admin: APIRequestContext;
  let layer: Layer | undefined;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
    const stamp = Date.now();
    const title = `E2E GeoServer query ${stamp}`;
    const service = await create(admin, 'services', 'services', {
      name: `e2e-geoserver-query-${stamp}`,
      type: 'WFS',
      serviceURL: GEOSERVER,
      isProxied: true,
      blocked: false,
    });
    const cartography = await create(admin, 'cartographies', 'cartographies', {
      name: title,
      layers: ['cat:municipis'],
      queryableFeatureAvailable: false,
      queryableFeatureEnabled: false,
      useAllStyles: false,
      blocked: false,
      service: `${API}/services/${service}`,
    });
    for (const field of FIELDS) {
      const response = await admin.post('/backend/api/cartography-parameters', {
        headers: ADMIN_JSON,
        data: { ...field, type: 'INFO', cartography: `${API}/cartographies/${cartography}` },
      });
      expect(response.ok(), `${field.name}: ${response.status()}`).toBeTruthy();
    }
    const permission = await create(admin, 'cartography-groups', 'cartography-groups', { name: `${title} permission`, type: 'C' });
    const members = await admin.post(`/backend/api/cartography-groups/${permission}/members`, {
      headers: { ...ADMIN, 'Content-Type': 'text/uri-list' },
      data: `${API}/cartographies/${cartography}`,
    });
    expect(members.ok()).toBeTruthy();
    const seedPermissions = await admin.get('/backend/api/cartographies/10005/permissions', { headers: ADMIN });
    const seedGroup = JSON.stringify(await seedPermissions.json()).match(/\/cartography-groups\/(\d+)/)?.[1];
    const node = await publish(admin, seedGroup!, cartography, title);
    layer = { service, cartography, permission, node, title };
    await setAccess(admin, layer as unknown as Seed, 'read');
    await grant(admin, WFS_QUERY_TASK_ID);
  });

  test.afterAll(async () => {
    await setTaskRows(admin, []).catch(() => undefined);
    if (layer) {
      await removeAccess(admin, layer as unknown as Seed);
      const remove = (path: string) => admin.delete(`/backend/api/${path}`, { headers: ADMIN }).catch(() => undefined);
      await remove(`tree-nodes/${layer.node}`);
      await remove(`cartography-groups/${layer.permission}`);
      await remove(`cartographies/${layer.cartography}`);
      await remove(`services/${layer.service}`);
    }
    await admin.dispose();
  });

  test('without displayElevation the results download offers no elevation', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await setTaskRows(admin, []);
    const results = await queryAbrera(page, layer!);
    await shot(results, testInfo, 'geoserver-wfs-query-results-default');
    const modal = await openDownload(page, results);
    await shot(modal, testInfo, 'geoserver-wfs-query-download-default');
    await expect(modal.locator('[class*="-elev"] sitna-toggle')).toHaveCount(0);
  });

  test('with displayElevation the results download offers elevation', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await setTaskRows(admin, [{ name: 'displayElevation', type: 'boolean', value: 'true' }]);
    const results = await queryAbrera(page, layer!);
    await shot(results, testInfo, 'geoserver-wfs-query-results-elevation');
    const modal = await openDownload(page, results);
    await expect(modal.locator('[class*="-elev"] sitna-toggle')).toBeVisible();
    await shot(modal, testInfo, 'geoserver-wfs-query-download-elevation');
  });

  test('the GeoJSON download has elevations only when the user asks for them', async ({ page }, testInfo) => {
    test.setTimeout(600_000);
    await setTaskRows(admin, [{ name: 'displayElevation', type: 'boolean', value: 'true' }]);
    const results = await queryAbrera(page, layer!);

    const flat = await downloadGeoJson(page, await openDownload(page, results), testInfo, 'abrera-2d.geojson');
    expect(flat.features).toHaveLength(1);
    expect(flat.features[0].properties).toMatchObject({ codimuni: '080018', nommuni: 'Abrera' });
    const flatPositions = positions(flat.features[0].geometry.coordinates);
    expect(flatPositions.every((p) => p.length === 2)).toBe(true);
    await page.keyboard.press('Escape');

    const modal = await openDownload(page, results);
    const include = modal.locator('[class*="-elev"] sitna-toggle');
    // The toggle spans the dialog's width; its box and label are at the left.
    await include.click({ position: { x: 8, y: 10 } });
    await expect.poll(() => include.evaluate((el) => (el as HTMLInputElement).checked)).toBe(true);
    const raised = await downloadGeoJson(page, modal, testInfo, 'abrera-3d.geojson');
    const raisedPositions = positions(raised.features[0].geometry.coordinates);
    const heights = raisedPositions.map((p) => p[2]);
    testInfo.annotations.push(
      { type: 'positions', description: `2D ${flatPositions.length}, 3D ${raisedPositions.length}` },
      { type: 'heights', description: `min ${Math.min(...heights)} max ${Math.max(...heights)} missing ${heights.filter((h) => typeof h !== 'number').length}` },
    );
    expect(raisedPositions.every((p) => p.length === 3)).toBe(true);
    // Abrera lies between the Llobregat (about 50 m) and its hills (under 400 m).
    expect(Math.min(...heights)).toBeGreaterThan(20);
    expect(Math.max(...heights)).toBeLessThan(450);
    expect(raisedPositions.map((p) => p.slice(0, 2))).toEqual(flatPositions);

    // The download keeps GeoServer's geometry: the same vertices in WGS 84.
    const source = await (
      await page.request.get(GEOSERVER!, {
        params: {
          service: 'WFS', version: '1.0.0', request: 'GetFeature', typeName: 'cat:municipis',
          outputFormat: 'application/json', srsName: 'EPSG:4326', cql_filter: "nommuni='Abrera'",
        },
      })
    ).json();
    const sourcePositions = positions(source.features[0].geometry.coordinates);
    expect(flatPositions).toHaveLength(sourcePositions.length);
    flatPositions.forEach((p, n) => {
      expect(p[0]).toBeCloseTo(sourcePositions[n][0], 6);
      expect(p[1]).toBeCloseTo(sourcePositions[n][1], 6);
    });
  });
});
