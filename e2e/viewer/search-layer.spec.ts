import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { urls } from '../ports.mjs';
import { SEARCH_TASK_ID } from './fixtures';
import { type ProfileTask } from './helpers/print-map';
import { attach, onlySearchTask, openSearch, results, setSearchParameters, type } from './helpers/search';
import { loginAdmin } from './helpers/tasks';
import { ADMIN, ADMIN_JSON, addLayer, create, publish, TYPE_NAME } from './helpers/wfs-t';

type Layer = { service: number; cartography: number; node: number };

/** Seed WMS layer 10005, published to the viewer role. */
const WMS_LAYER_ID = 10005;

/** A WFS service on the stub's /wfs-t with one layer, published to the viewer role. */
async function seedSearchLayer(admin: APIRequestContext, proxied: boolean): Promise<Layer> {
  const stamp = Date.now();
  const title = `E2E search ${proxied ? 'proxied' : 'direct'} WFS ${stamp}`;
  const service = await create(admin, 'services', 'services', {
    name: `e2e-search-wfs-${stamp}`,
    type: 'WFS',
    serviceURL: `${urls.wmsStub}/wfs-t`,
    isProxied: proxied,
    blocked: false,
  });
  const cartography = await addLayer(admin, service, title);
  const seedPermissions = await admin.get(`/backend/api/cartographies/${WMS_LAYER_ID}/permissions`, { headers: ADMIN });
  const seedGroup = JSON.stringify(await seedPermissions.json()).match(/\/cartography-groups\/(\d+)/)?.[1];
  expect(seedGroup, 'seed permission group missing').toBeTruthy();
  const node = await publish(admin, seedGroup!, cartography, title);
  return { service, cartography, node };
}

async function removeLayer(admin: APIRequestContext, layer: Layer): Promise<void> {
  const remove = (path: string) => admin.delete(`/backend/api/${path}`, { headers: ADMIN }).catch(() => undefined);
  await remove(`tree-nodes/${layer.node}`);
  await remove(`cartographies/${layer.cartography}`);
  await remove(`services/${layer.service}`);
}

/** Search settings for the stub's feature type; the layer gives the WFS address and the type name. */
const searchType = (cartography: number) => ({
  layer: { sitmunRef: 'layer', id: cartography },
  dataIdProperty: ['code'],
  queryProperties: { firstQueryWord: ['place'] },
  outputProperties: ['place'],
  suggestionListHead: { label: 'E2E places', color: 'strokeColor' },
  // A custom type inherits no IDENA settings: without a template and styles SITNA throws and lists nothing.
  suggestionTemplate: '{0}',
  styles: [{ point: { radius: 6, strokeColor: '#d81b60', strokeWidth: 2, fillColor: '#d81b60', fillOpacity: 0.3 } }],
});

/** The key-value parameters of every request to the stub's /wfs-t: the query, or the form body SITNA's search POSTs. */
function recordWfs(page: Page): URLSearchParams[] {
  const stub = new URL(urls.wmsStub).origin;
  const requests: URLSearchParams[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== stub || url.pathname !== '/wfs-t') return;
    const form = /x-www-form-urlencoded/i.test(request.headers()['content-type'] ?? '');
    requests.push(form ? new URLSearchParams(request.postData() ?? '') : url.searchParams);
  });
  return requests;
}

const parameter = (params: URLSearchParams, name: RegExp) => [...params].find(([key]) => name.test(key))?.[1];

const onlyTask = (tasks: ProfileTask[]): ProfileTask => {
  expect(tasks).toHaveLength(1);
  return tasks[0];
};

test.describe('Map search box on a SITMUN layer', () => {
  let admin: APIRequestContext;
  const layers: Layer[] = [];

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
  });

  test.afterEach(async () => {
    await setSearchParameters(admin, null);
  });

  test.afterAll(async () => {
    for (const layer of layers) await removeLayer(admin, layer);
    await admin.dispose();
  });

  test('a named search type on a WFS layer searches that layer and lists its features', async ({ page }, testInfo) => {
    const layer = await seedSearchLayer(admin, false);
    layers.push(layer);
    await setSearchParameters(admin, [{ name: 'placeName', type: 'object', value: JSON.stringify(searchType(layer.cartography)) }]);
    await onlySearchTask(page);
    const requests = recordWfs(page);

    const task = onlyTask(await openSearch(page));
    expect(task.parameters?.['placeName'], 'the profile names the layer').toMatchObject({ layer: `layer/${layer.cartography}` });
    await type(page, 'e2e-wfs');
    await expect(results(page).locator('li[data-role] a', { hasText: 'e2e-wfs-place' })).toBeVisible({ timeout: 30_000 });
    await attach(page, testInfo, 'search-layer-suggestions');

    const getFeature = requests.find((params) => /^getfeature$/i.test(parameter(params, /^request$/i) ?? ''));
    expect(getFeature, 'a GetFeature to the layer').toBeTruthy();
    expect(parameter(getFeature!, /^typenames?$/i)).toBe(TYPE_NAME);
  });

  test('a custom search type on a WFS layer searches that layer', async ({ page }) => {
    const layer = await seedSearchLayer(admin, false);
    layers.push(layer);
    const custom = { ...searchType(layer.cartography), parserPattern: '^e2e' };
    await setSearchParameters(admin, [{ name: 'customSearchTypes', type: 'array', value: JSON.stringify([custom]) }]);
    await onlySearchTask(page);
    const requests = recordWfs(page);

    const task = onlyTask(await openSearch(page));
    expect(task.parameters?.['customSearchTypes']).toEqual([expect.objectContaining({ layer: `layer/${layer.cartography}` })]);
    await type(page, 'e2e-wfs');
    await expect(results(page).locator('li[data-role] a', { hasText: 'e2e-wfs-place' })).toBeVisible({ timeout: 30_000 });
    expect(requests.length, 'requests to the layer').toBeGreaterThan(0);
  });

  test('a search type on a proxied layer is left out of the profile', async ({ page }) => {
    const layer = await seedSearchLayer(admin, true);
    layers.push(layer);
    await setSearchParameters(admin, [
      { name: 'placeName', type: 'object', value: JSON.stringify(searchType(layer.cartography)) },
      { name: 'customSearchTypes', type: 'array', value: JSON.stringify([{ ...searchType(layer.cartography), parserPattern: '^e2e' }]) },
    ]);
    await onlySearchTask(page);

    const task = onlyTask(await openSearch(page));
    expect(task.parameters ?? {}).not.toHaveProperty('placeName');
    // The profile drops each custom type whose layer it leaves out; an empty list searches nothing.
    expect(task.parameters?.customSearchTypes ?? []).toEqual([]);
  });

  test('saving a search type on a layer whose service is not WFS is refused', async () => {
    const response = await admin.patch(`/backend/api/tasks/${SEARCH_TASK_ID}`, {
      headers: { ...ADMIN_JSON, 'Content-Type': 'application/merge-patch+json' },
      data: { properties: { parameters: [{ name: 'placeName', type: 'object', value: JSON.stringify(searchType(WMS_LAYER_ID)) }] } },
    });
    expect(response.status(), await response.text()).toBe(400);
    expect(await response.text()).toContain('not a WFS service');
  });
});
