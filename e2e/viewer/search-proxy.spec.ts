import { expect, test, type APIRequestContext, type Page, type Response } from '@playwright/test';

import { urls } from '../ports.mjs';
import { APP_ID, CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID, ROLE_ID, TERRITORY_ID, UPSTREAM_PASSWORD, UPSTREAM_USER } from './fixtures';
import { type ProfileTask } from './helpers/print-map';
import { attach, onlySearchTask, openSearch, results, setSearchParameters, type } from './helpers/search';
import { loginAdmin } from './helpers/tasks';
import { ADMIN, ADMIN_JSON, API, addLayer, create, TYPE_NAME } from './helpers/wfs-t';

type Layer = { service: number; cartography: number; permission: number; node: number };

type StubRequest = { method: string; contentType: string; request: string; resultType: string; params: Record<string, string>; auth: string };

/**
 * A WFS service on the stub's /wfs-private (no CORS headers, basic auth), proxied, with one layer granted to the viewer
 * role through its own permission, so the grant can be taken away.
 */
async function seedPrivateLayer(admin: APIRequestContext): Promise<Layer> {
  const stamp = Date.now();
  const title = `E2E private WFS ${stamp}`;
  const service = await create(admin, 'services', 'services', {
    name: `e2e-search-private-${stamp}`,
    type: 'WFS',
    serviceURL: `${urls.wmsStub}/wfs-private`,
    isProxied: true,
    blocked: false,
    authenticationMode: 'HTTP Basic authentication',
    user: UPSTREAM_USER,
    password: UPSTREAM_PASSWORD,
  });
  const cartography = await addLayer(admin, service, title);
  const permission = await create(admin, 'cartography-groups', 'cartography-groups', { name: `${title} permission`, type: 'C' });
  const members = await admin.post(`/backend/api/cartography-groups/${permission}/members`, {
    headers: { ...ADMIN, 'Content-Type': 'text/uri-list' },
    data: `${API}/cartographies/${cartography}`,
  });
  expect(members.ok(), `members: ${members.status()}`).toBeTruthy();
  await grant(admin, permission);
  const availability = await admin.post('/backend/api/cartography-availabilities', {
    headers: ADMIN_JSON,
    data: { cartography: `${API}/cartographies/${cartography}`, territory: `${API}/territories/${TERRITORY_ID}` },
  });
  expect([201, 204, 409]).toContain(availability.status());
  const node = await create(admin, 'tree-nodes', 'tree-nodes', {
    name: title,
    order: 99,
    active: false,
    type: 'cartography',
    tree: `${API}/trees/${APP_ID}`,
    parent: `${API}/tree-nodes/${CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID}`,
    cartography: `${API}/cartographies/${cartography}`,
  });
  return { service, cartography, permission, node };
}

async function grant(admin: APIRequestContext, permission: number): Promise<void> {
  const response = await admin.post('/backend/api/cartography-group-roles', {
    headers: ADMIN_JSON,
    data: { permission: `${API}/cartography-groups/${permission}`, role: `${API}/roles/${ROLE_ID}`, access: 'read' },
  });
  expect(response.ok(), `grant: ${response.status()} ${await response.text()}`).toBeTruthy();
}

async function revoke(admin: APIRequestContext, permission: number): Promise<void> {
  const response = await admin.delete(`/backend/api/cartography-group-roles/${permission}-${ROLE_ID}`, { headers: ADMIN });
  expect([204, 404]).toContain(response.status());
}

async function removeLayer(admin: APIRequestContext, layer: Layer): Promise<void> {
  const remove = (path: string) => admin.delete(`/backend/api/${path}`, { headers: ADMIN }).catch(() => undefined);
  await remove(`tree-nodes/${layer.node}`);
  await remove(`cartography-group-roles/${layer.permission}-${ROLE_ID}`);
  await remove(`cartography-groups/${layer.permission}`);
  await remove(`cartographies/${layer.cartography}`);
  await remove(`services/${layer.service}`);
}

/** A custom search type on the layer; SITNA needs the template and styles on a custom type. */
const customType = (cartography: number) => ({
  layer: { sitmunRef: 'layer', id: cartography },
  dataIdProperty: ['code'],
  queryProperties: { firstQueryWord: ['place'] },
  outputProperties: ['place'],
  suggestionListHeader: { labelKey: 'E2E private places', colorSource: 'strokeColor' },
  suggestionTemplate: '{0}',
  styles: [{ point: { radius: 6, strokeColor: '#1e88e5', strokeWidth: 2, fillColor: '#1e88e5', fillOpacity: 0.3 } }],
  parserPattern: '^e2e',
});

const layerRoute = (layer: Layer) => `/proxy/${APP_ID}/${TERRITORY_ID}/WFS/${layer.service}/${layer.cartography}`;

/** Responses from the layer route, with the request's name read from its query or its form body. */
function recordLayerRoute(page: Page, layer: Layer): Array<{ response: Response; method: string; request: string; params: URLSearchParams }> {
  const seen: Array<{ response: Response; method: string; request: string; params: URLSearchParams }> = [];
  page.on('response', (response) => {
    const request = response.request();
    const url = new URL(request.url());
    if (!url.pathname.endsWith(layerRoute(layer))) return;
    const form = /x-www-form-urlencoded/i.test(request.headers()['content-type'] ?? '');
    const params = form ? new URLSearchParams(request.postData() ?? '') : url.searchParams;
    const name = [...params].find(([key]) => /^request$/i.test(key))?.[1]?.toLowerCase() ?? '';
    seen.push({ response, method: request.method(), request: name, params });
  });
  return seen;
}

async function stubLog(admin: APIRequestContext): Promise<StubRequest[]> {
  const response = await admin.get(`${urls.wmsStub}/wfs-private/log`);
  return (await response.json()) as StubRequest[];
}

const customTypes = (tasks: ProfileTask[]) => {
  expect(tasks).toHaveLength(1);
  return (tasks[0].parameters?.['customSearchTypes'] as unknown[] | undefined) ?? [];
};

test.describe('Map search box on a proxied SITMUN layer', () => {
  let admin: APIRequestContext;
  const layers: Layer[] = [];

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
  });

  test.beforeEach(async () => {
    await admin.delete(`${urls.wmsStub}/wfs-private/log`);
  });

  test.afterEach(async () => {
    await setSearchParameters(admin, null);
  });

  test.afterAll(async () => {
    for (const layer of layers) await removeLayer(admin, layer);
    await admin.dispose();
  });

  test('a search type on a proxied layer searches through the layer route with the service credentials', async ({ page }, testInfo) => {
    const layer = await seedPrivateLayer(admin);
    layers.push(layer);
    await setSearchParameters(admin, [{ name: 'customSearchTypes', type: 'array', value: JSON.stringify([customType(layer.cartography)]) }]);
    await onlySearchTask(page);
    await admin.delete(`${urls.wmsStub}/wfs-private/log`);
    const routed = recordLayerRoute(page, layer);

    const tasks = await openSearch(page);
    await type(page, 'e2e-wfs');
    await page.waitForLoadState('networkidle');
    await attach(page, testInfo, 'search-proxy-before');
    expect(customTypes(tasks), 'the profile keeps the type on the proxied layer').toEqual([
      expect.objectContaining({ layer: `layer/${layer.cartography}` }),
    ]);

    const suggestion = results(page).locator('li[data-role] a', { hasText: 'e2e-wfs-place' });
    await expect(suggestion).toBeVisible({ timeout: 30_000 });
    await attach(page, testInfo, 'search-proxy-after');
    const describe = routed.find((seen) => seen.request === 'describefeaturetype');
    expect(describe?.method, 'DescribeFeatureType on the layer route').toBe('GET');
    expect([...describe!.params].find(([key]) => /^typenames?$/i.test(key))?.[1]).toBe(TYPE_NAME);
    expect(describe!.response.status()).toBe(200);
    const typing = routed.find((seen) => seen.request === 'getfeature');
    expect(typing, 'the typing GetFeature goes to the layer route').toBeTruthy();
    expect(typing!.response.status()).toBe(200);

    await suggestion.click();
    const typed = routed.length;
    await expect.poll(() => routed.slice(typed).filter((seen) => seen.request === 'getfeature').length).toBeGreaterThan(0);
    const pick = routed.slice(typed).find((seen) => seen.request === 'getfeature')!;
    expect(pick.response.status(), 'the picked feature is read through the layer route').toBe(200);
    await attach(page, testInfo, 'search-proxy-result');

    const log = await stubLog(admin);
    expect(log.length, 'requests reached the private WFS').toBeGreaterThan(0);
    expect(log.every((entry) => entry.auth === 'accepted'), JSON.stringify(log)).toBe(true);
    const typedUpstream = log.find((entry) => entry.request === 'getfeature' && /place/i.test(entry.params['FILTER'] ?? entry.params['filter'] ?? ''));
    expect(typedUpstream, `the typing GetFeature reached the WFS with its filter on the queried field: ${JSON.stringify(log)}`).toBeTruthy();
    // The backend's scheduled service check may still ask the stub for capabilities; the search never does.
    expect(routed.filter((seen) => seen.request === 'getcapabilities'), 'the viewer builds the layer route capabilities itself').toEqual([]);
    expect(log.filter((entry) => /^hits$/i.test(entry.resultType)), 'no count request').toEqual([]);
  });

  test('the search follows the layer grant: allowed, then denied and left out', async ({ page }) => {
    const layer = await seedPrivateLayer(admin);
    layers.push(layer);
    await setSearchParameters(admin, [{ name: 'customSearchTypes', type: 'array', value: JSON.stringify([customType(layer.cartography)]) }]);
    await onlySearchTask(page);
    await openSearch(page);

    const query = `?SERVICE=WFS&REQUEST=GetFeature&VERSION=2.0.0&TYPENAMES=${encodeURIComponent(TYPE_NAME)}&OUTPUTFORMAT=JSON`;
    const fetchStatus = () =>
      page.evaluate(async (url) => (await fetch(url)).status, `${urls.viewer}/middleware${layerRoute(layer)}${query}`);
    expect(await fetchStatus(), 'granted').toBe(200);

    await revoke(admin, layer.permission);
    expect(await fetchStatus(), 'grant taken away').toBe(403);
    const profile = page.waitForResponse((response) => response.url().includes(`/config/client/profile/${APP_ID}/${TERRITORY_ID}`) && response.ok());
    await page.reload();
    const { tasks } = (await (await profile).json()) as { tasks: ProfileTask[] };
    const search = tasks.filter((task) => task['ui-control'] === 'sitna.search');
    expect(customTypes(search), 'the type is left out once the layer is not granted').toEqual([]);
  });
});
