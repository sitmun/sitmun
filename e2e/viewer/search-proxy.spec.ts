import { expect, test, type APIRequestContext } from '@playwright/test';

import { urls } from '../ports.mjs';
import { APP_ID, TERRITORY_ID, UPSTREAM_PASSWORD, UPSTREAM_USER } from './fixtures';
import { type ProfileTask } from './helpers/print-map';
import { layerRoute, type ProxiedLayer, recordLayerRoute, removeLayer, revoke, seedProxiedLayer } from './helpers/proxied-layer';
import { attach, onlySearchTask, openSearch, results, setSearchParameters, type } from './helpers/search';
import { ADMIN_HEADERS, loginAdmin } from './helpers/tasks';
import { API, TYPE_NAME } from './helpers/wfs-t';

type StubRequest = { method: string; contentType: string; request: string; resultType: string; params: Record<string, string>; auth: string };

/** A WFS service on the stub's /wfs-private (no CORS headers, basic auth), proxied. */
const seedPrivateLayer = (admin: APIRequestContext) =>
  seedProxiedLayer(admin, {
    name: 'E2E private WFS',
    serviceURL: `${urls.wmsStub}/wfs-private`,
    typeName: TYPE_NAME,
    credentials: { user: UPSTREAM_USER, password: UPSTREAM_PASSWORD },
  });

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

async function stubLog(admin: APIRequestContext): Promise<StubRequest[]> {
  const response = await admin.get(`${urls.wmsStub}/wfs-private/log`);
  return (await response.json()) as StubRequest[];
}

/** Texts of the viewer's default language (en-US) for a denied and a refused search. */
const SEARCH_DENIED = 'You are not allowed to run this search.';
const SEARCH_REFUSED = 'This search could not be run.';

/** A FIXED FILTER row: the proxy then refuses a GetFeature that brings its own filter, as a search does. */
const FIXED_FILTER =
  '<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0"><fes:PropertyIsEqualTo><fes:ValueReference>place</fes:ValueReference><fes:Literal>none</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>';

const customTypes = (tasks: ProfileTask[]) => {
  expect(tasks).toHaveLength(1);
  return (tasks[0].parameters?.['customSearchTypes'] as unknown[] | undefined) ?? [];
};

test.describe('Map search box on a proxied SITMUN layer', () => {
  let admin: APIRequestContext;
  const layers: ProxiedLayer[] = [];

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
    const capabilities = routed.filter((seen) => seen.request === 'getcapabilities');
    expect(capabilities.map((seen) => seen.response.status()), 'the layer route answers GetCapabilities').not.toContain(403);
    expect(log.filter((entry) => /^hits$/i.test(entry.resultType)), 'no count request').toEqual([]);
  });

  test('a search the proxy denies says so instead of listing no results', async ({ page }, testInfo) => {
    const layer = await seedPrivateLayer(admin);
    layers.push(layer);
    await setSearchParameters(admin, [{ name: 'customSearchTypes', type: 'array', value: JSON.stringify([customType(layer.cartography)]) }]);
    await onlySearchTask(page);
    await openSearch(page);
    await revoke(admin, layer.permission);
    const routed = recordLayerRoute(page, layer);

    await type(page, 'e2e-wfs');
    const answer = results(page).locator('li > a.tc-ctl-search-li-empty');
    await expect(answer).toBeVisible({ timeout: 30_000 });
    await attach(page, testInfo, 'search-refused-before');
    expect(routed.map((seen) => seen.response.status()), 'the layer route denied the search').toContain(403);
    await expect(answer).toHaveText(SEARCH_DENIED);
    await attach(page, testInfo, 'search-refused-after');
  });

  test('a search the proxy refuses says so instead of listing no results', async ({ page }) => {
    const layer = await seedPrivateLayer(admin);
    layers.push(layer);
    await setSearchParameters(admin, [{ name: 'customSearchTypes', type: 'array', value: JSON.stringify([customType(layer.cartography)]) }]);
    await onlySearchTask(page);
    await openSearch(page);
    const fixed = await admin.post('/backend/api/cartography-service-parameters', {
      headers: ADMIN_HEADERS,
      data: {
        name: 'FILTER',
        value: FIXED_FILTER,
        type: 'WFS',
        use: 'REQUEST',
        rule: 'FIXED',
        cartography: `${API}/cartographies/${layer.cartography}`,
      },
    });
    expect(fixed.ok(), `${fixed.status()} ${await fixed.text()}`).toBeTruthy();
    const routed = recordLayerRoute(page, layer);

    await type(page, 'e2e-wfs');
    const answer = results(page).locator('li > a.tc-ctl-search-li-empty');
    await expect(answer).toBeVisible({ timeout: 30_000 });
    expect(routed.map((seen) => seen.response.status()), 'the layer route refused the search').toContain(400);
    await expect(answer).toHaveText(SEARCH_REFUSED);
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
