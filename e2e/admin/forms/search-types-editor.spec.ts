import type { APIRequestContext, Locator, Page, TestInfo } from '@playwright/test';
import { test, expect, type CreatedResource } from '../fixtures';
import { gotoFormRoute, saveUpdate, waitForFormReady } from '../helpers/form';
import { urls } from '../../ports.mjs';

/**
 * The Search tab's Search types table and its dialog. The stub's /wfs-t feature type,
 * app:e2e_wfs_point, has the fields code, place, secret, note, population and surveyed.
 */
const SEARCH_TASK_ID = 24;
const ADMIN = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
const API = 'http://localhost/api';
const TYPE_NAME = 'app:e2e_wfs_point';

async function post(request: APIRequestContext, path: string, data: unknown): Promise<number> {
  const response = await request.post(`/backend/api/${path}`, { headers: ADMIN, data });
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return Number(response.headers().location?.match(new RegExp(`/${path}/(\\d+)`))?.[1]);
}

/** A WFS service on the stub and a layer naming its feature type; removed after the test. */
async function wfsLayer(request: APIRequestContext, created: CreatedResource[], name: string, proxied = false): Promise<number> {
  const service = await post(request, 'services', {
    name, type: 'WFS', serviceURL: `${urls.wmsStub}/wfs-t`, blocked: false, isProxied: proxied,
  });
  created.push({ collection: 'services', id: service });
  const layer = await post(request, 'cartographies', {
    name, layers: [TYPE_NAME], queryableFeatureAvailable: false, queryableFeatureEnabled: false,
    useAllStyles: false, blocked: false, service: `${API}/services/${service}`,
  });
  created.push({ collection: 'cartographies', id: layer });
  return layer;
}

/** An INFO row on the layer: a field setting, shown or not. */
async function infoRow(request: APIRequestContext, layer: number, name: string, order: number, show: boolean): Promise<void> {
  await post(request, 'cartography-parameters', {
    name, value: `${name} label`, type: 'INFO', order, options: { show },
    cartography: `${API}/cartographies/${layer}`,
  });
}

async function setRows(request: APIRequestContext, rows: unknown[] | null): Promise<void> {
  const patch = await request.patch(`/backend/api/tasks/${SEARCH_TASK_ID}`, {
    headers: ADMIN, data: { properties: rows ? { parameters: rows } : null },
  });
  expect(patch.ok(), await patch.text()).toBeTruthy();
}

async function storedRows(request: APIRequestContext): Promise<{ name: string; type: string; value: string }[]> {
  const get = await request.get(`/backend/api/tasks/${SEARCH_TASK_ID}`, { headers: ADMIN });
  expect(get.ok(), await get.text()).toBeTruthy();
  return ((await get.json()) as { properties?: { parameters?: [] } }).properties?.parameters ?? [];
}

/** A role of the search task and a territory where the task is available, the lowest ids of each. */
type Pair = { role: number; territory: number };

async function embedded(request: APIRequestContext, path: string, rel: string): Promise<Record<string, unknown>[]> {
  const response = await request.get(`/backend/api/${path}`, { headers: ADMIN });
  expect(response.ok(), `${path}: ${response.status()}`).toBeTruthy();
  return ((await response.json()) as { _embedded?: Record<string, Record<string, unknown>[]> })._embedded?.[rel] ?? [];
}

/**
 * The search task's lowest role, and a territory where the task is available. The e2e data gives task 24
 * roles but no territory, so a territory is added when it has none; returns what to delete afterwards.
 */
async function taskPair(request: APIRequestContext): Promise<{ pair: Pair; cleanup: string[] }> {
  const roles = (await embedded(request, `tasks/${SEARCH_TASK_ID}/roles`, 'roles')).map((role) => Number(role.id));
  expect(roles.length, 'the search task has a role').toBeGreaterThan(0);
  const territories = (await embedded(request, `tasks/${SEARCH_TASK_ID}/availabilities?projection=view`, 'task-availabilities'))
    .map((availability) => Number(availability.territoryId));
  if (territories.length > 0) {
    return { pair: { role: Math.min(...roles), territory: Math.min(...territories) }, cleanup: [] };
  }
  const territory = Number((await embedded(request, 'territories?size=1&sort=id,asc', 'territories'))[0]?.id);
  const availability = await post(request, 'task-availabilities', {
    task: `${API}/tasks/${SEARCH_TASK_ID}`, territory: `${API}/territories/${territory}`,
  });
  return { pair: { role: Math.min(...roles), territory }, cleanup: [`task-availabilities/${availability}`] };
}

/** Gives the pair's role read access to the layer in the pair's territory; returns what to delete afterwards. */
async function grantLayer(request: APIRequestContext, layer: number, pair: Pair): Promise<string[]> {
  const permission = await post(request, 'cartography-groups', { name: `e2e-search-check-${layer}`, type: 'C' });
  const members = await request.post(`/backend/api/cartography-groups/${permission}/members`, {
    headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'text/uri-list' },
    data: `${API}/cartographies/${layer}`,
  });
  expect(members.ok(), `members: ${members.status()}`).toBeTruthy();
  const role = await request.post('/backend/api/cartography-group-roles', {
    headers: ADMIN,
    data: { permission: `${API}/cartography-groups/${permission}`, role: `${API}/roles/${pair.role}`, access: 'read' },
  });
  expect(role.ok(), `grant: ${role.status()} ${await role.text()}`).toBeTruthy();
  const availability = await request.post('/backend/api/cartography-availabilities', {
    headers: ADMIN,
    data: { cartography: `${API}/cartographies/${layer}`, territory: `${API}/territories/${pair.territory}` },
  });
  expect([201, 204, 409]).toContain(availability.status());
  return [`cartography-group-roles/${permission}-${pair.role}`, `cartography-groups/${permission}`];
}

/** A FES 2.0 filter on place; the service declares no VERSION, so the check asks WFS 2.0.0. */
const PLACE_FILTER =
  '<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0"><fes:PropertyIsEqualTo><fes:ValueReference>place</fes:ValueReference><fes:Literal>none</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>';

async function layerRow(request: APIRequestContext, layer: number, name: string, value: string, rule: 'FIXED' | 'NARROW'): Promise<void> {
  await post(request, 'cartography-service-parameters', {
    name, value, type: 'WFS', use: 'REQUEST', rule, cartography: `${API}/cartographies/${layer}`,
  });
}

/** Stores placeName as a type on the layer that queries place and keys on code. */
async function placeNameOn(request: APIRequestContext, layer: number): Promise<void> {
  await setRows(request, [{
    name: 'placeName', type: 'object', value: JSON.stringify({
      layer: { sitmunRef: 'layer', id: layer },
      queryProperties: { firstQueryWord: ['place'] }, outputProperties: ['place'], dataIdProperty: ['code'],
      suggestionTemplate: '{0}',
    }),
  }]);
}

async function shot(target: Locator, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await target.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

async function openSearchTab(page: Page): Promise<void> {
  await gotoFormRoute(page, `/#/taskBasic/${SEARCH_TASK_ID}/1`, 'name');
  await waitForFormReady(page, 'name');
  await page.getByRole('tab', { name: /^Search/ }).click();
}

/** Picks a layer in the dialog and waits for its fields. */
async function pickLayer(dialog: Locator, page: Page, name: string): Promise<void> {
  await dialog.getByTestId('search-type-layer').click();
  await page.getByRole('option', { name: new RegExp(name) }).click();
  await expect(dialog.getByTestId('search-type-field-place')).toBeVisible({ timeout: 15_000 });
}

test.describe('Search types editor', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });
  test.afterEach(async ({ request }) => setRows(request, null));

  test('a named type on a WFS layer takes its fields from the layer; Off stores false', async ({ page, request, createdResources }, testInfo) => {
    const stamp = Date.now();
    const direct = await wfsLayer(request, createdResources, `e2e-search-direct-${stamp}`);
    await wfsLayer(request, createdResources, `e2e-search-proxied-${stamp}`, true);
    await openSearchTab(page);
    await shot(page.locator('mat-tab-group').first(), testInfo, 'search-types-editor-before');

    const table = page.getByTestId('search-types');
    await expect(table.getByTestId('search-type-placeName')).toBeVisible();
    // A 1.2 name gets a row only when the task stores it.
    await expect(table.getByTestId('search-type-placename')).toHaveCount(0);

    await table.getByTestId('search-type-placeName-state').click();
    await page.getByRole('option', { name: 'On' }).click();
    const dialog = page.getByTestId('search-type-dialog');
    await expect(dialog).toBeVisible();

    // The proxied layer is offered with a note, not a warning: the viewer searches it through the proxy.
    await dialog.getByTestId('search-type-layer').click();
    const proxiedOption = page.getByRole('option', { name: new RegExp(`e2e-search-proxied-${stamp}`) });
    await expect(proxiedOption).toContainText('proxied');
    await expect(proxiedOption).not.toContainText('not sent to the viewer');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await pickLayer(dialog, page, `e2e-search-direct-${stamp}`);
    await expect(dialog.locator('[data-testid^="search-type-field-"][data-testid$="-row"]')).toHaveCount(6);

    await dialog.getByTestId('search-type-field-place-word1').getByRole('checkbox').check();
    await dialog.getByTestId('search-type-field-place-show').getByRole('checkbox').check();
    await dialog.getByTestId('search-type-field-code-key').getByRole('checkbox').check();
    await dialog.getByTestId('search-type-template').fill('{0}');
    await dialog.getByTestId('search-type-header').fill('E2E places');
    await shot(dialog, testInfo, 'search-types-editor-dialog');
    await dialog.getByTestId('search-type-save').click();
    await expect(dialog).toHaveCount(0);

    await expect(table.getByTestId('search-type-placeName-layer')).toHaveText(`e2e-search-direct-${stamp}`);
    await table.getByTestId('search-type-street-state').click();
    await page.getByRole('option', { name: 'Off' }).click();
    await expect(page.locator('.cdk-overlay-pane mat-option')).toHaveCount(0);
    await shot(table, testInfo, 'search-types-editor-after');

    await saveUpdate(page, 'tasks', SEARCH_TASK_ID);
    const rows = await storedRows(request);
    expect(rows.map((row) => row.name)).toEqual(['street', 'placeName']);
    expect(rows[0]).toEqual({ name: 'street', type: 'boolean', value: 'false' });
    expect(JSON.parse(rows[1].value)).toEqual({
      layer: { sitmunRef: 'layer', id: direct, name: `e2e-search-direct-${stamp}` },
      queryProperties: { firstQueryWord: ['place'] },
      outputProperties: ['place'],
      dataIdProperty: ['code'],
      suggestionTemplate: '{0}',
      suggestionListHeader: { labelKey: 'E2E places' },
    });
  });

  test('a proxied layer with field settings offers only the fields marked Show', async ({ page, request, createdResources }, testInfo) => {
    const stamp = Date.now();
    const layer = await wfsLayer(request, createdResources, `e2e-search-shown-${stamp}`, true);
    await infoRow(request, layer, 'place', 1, true);
    await infoRow(request, layer, 'code', 2, true);
    await infoRow(request, layer, 'secret', 3, false);
    await openSearchTab(page);

    await page.getByTestId('search-types').getByTestId('search-type-placeName-state').click();
    await page.getByRole('option', { name: 'On' }).click();
    const dialog = page.getByTestId('search-type-dialog');
    await dialog.getByTestId('search-type-layer').click();
    await page.getByRole('option', { name: new RegExp(`e2e-search-shown-${stamp}`) }).click();
    await expect(dialog.getByTestId('search-type-field-place')).toBeVisible({ timeout: 15_000 });
    await shot(dialog, testInfo, 'search-types-shown-fields-before');

    await expect(dialog.getByTestId('search-type-layer-note')).toContainText('proxy');
    await expect(dialog.getByTestId('search-type-fields-note')).toContainText('marked Show');
    const fields = dialog.locator('[data-testid^="search-type-field-"][data-testid$="-row"]');
    await expect(fields).toHaveCount(2);
    await expect(dialog.getByTestId('search-type-field-secret')).toHaveCount(0);
    await shot(dialog, testInfo, 'search-types-shown-fields-after');
  });

  test('a custom type on a WFS layer needs a pattern', async ({ page, request, createdResources }) => {
    const stamp = Date.now();
    const layer = await wfsLayer(request, createdResources, `e2e-search-custom-${stamp}`);
    await openSearchTab(page);

    await page.getByTestId('search-type-custom-add').click();
    const dialog = page.getByTestId('search-type-dialog');
    await pickLayer(dialog, page, `e2e-search-custom-${stamp}`);
    await dialog.getByTestId('search-type-field-code-word1').getByRole('checkbox').check();
    await dialog.getByTestId('search-type-field-code-show').getByRole('checkbox').check();
    await dialog.getByTestId('search-type-field-code-key').getByRole('checkbox').check();
    await dialog.getByTestId('search-type-template').fill('{0}');
    await dialog.getByTestId('search-type-pattern').fill('^E2E-[0-9]+$');
    await dialog.getByTestId('search-type-save').click();

    await expect(page.getByTestId('search-type-custom-0-layer')).toHaveText(`e2e-search-custom-${stamp}`);
    await saveUpdate(page, 'tasks', SEARCH_TASK_ID);
    const [row] = await storedRows(request);
    expect(row.name).toBe('customSearchTypes');
    expect(JSON.parse(row.value)).toEqual([{
      layer: { sitmunRef: 'layer', id: layer, name: `e2e-search-custom-${stamp}` },
      queryProperties: { firstQueryWord: ['code'] },
      outputProperties: ['code'],
      dataIdProperty: ['code'],
      suggestionTemplate: '{0}',
      parserPattern: '^E2E-[0-9]+$',
    }]);
  });

  test('a type stored under its 1.2 name moves to its current name; settings the form lacks are kept', async ({ page, request }, testInfo) => {
    const placename = {
      url: 'https://ide.example.org/wfs', featurePrefix: 'base', featureType: 'toponyms',
      queryProperties: { firstQueryWord: ['nom'] }, outputProperties: ['nom'], outputFormatLabel: '{0}',
    };
    await setRows(request, [{ name: 'placename', type: 'object', value: JSON.stringify(placename) }]);
    await openSearchTab(page);

    const row = page.getByTestId('search-type-placename');
    await expect(row).toContainText('1.2 name');
    await expect(page.getByTestId('search-type-placename-layer')).toHaveText('https://ide.example.org/wfs');
    await shot(page.getByTestId('search-types'), testInfo, 'search-types-editor-legacy');
    await page.getByTestId('search-type-placename-rename').click();
    await expect(row).toHaveCount(0);

    await saveUpdate(page, 'tasks', SEARCH_TASK_ID);
    expect(await storedRows(request)).toEqual([{ name: 'placeName', type: 'object', value: JSON.stringify(placename) }]);
  });
});

test.describe('Search type check', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });
  let cleanup: string[] = [];
  test.afterEach(async ({ request }) => {
    await setRows(request, null);
    for (const path of cleanup) {
      await request.delete(`/backend/api/${path}`, { headers: ADMIN }).catch(() => undefined);
    }
    cleanup = [];
  });

  async function proxiedGrantedLayer(request: APIRequestContext, created: CreatedResource[], name: string): Promise<{ layer: number; pair: Pair }> {
    const { pair, cleanup: availability } = await taskPair(request);
    const layer = await wfsLayer(request, created, name, true);
    cleanup.push(...await grantLayer(request, layer, pair), ...availability);
    return { layer, pair };
  }

  test('a type the proxy would refuse is marked Left out with the reason', async ({ page, request, createdResources }, testInfo) => {
    const { layer } = await proxiedGrantedLayer(request, createdResources, `e2e-search-check-fixed-${Date.now()}`);
    await layerRow(request, layer, 'FILTER', PLACE_FILTER, 'FIXED');
    await placeNameOn(request, layer);
    await openSearchTab(page);
    const table = page.getByTestId('search-types');
    await expect(table.getByTestId('search-type-placeName-layer')).not.toBeEmpty();
    await shot(table, testInfo, 'search-type-check-before');

    const check = table.getByTestId('search-type-placeName-check');
    await expect(check).toContainText('Left out', { timeout: 15_000 });
    await expect(check).toContainText('a client FILTER is refused beside a FIXED FILTER row');
    await shot(table, testInfo, 'search-type-check-after');

    await table.getByTestId('search-type-placeName-edit').click();
    const box = page.getByTestId('search-type-dialog').getByTestId('search-type-check');
    await expect(box.getByTestId('search-type-check-reason').first()).toContainText('a client FILTER is refused beside a FIXED FILTER row');
    await expect(box.getByTestId('search-type-check-reach')).toContainText(/Reaches the layer in 1 of \d+/);
    await expect(box.getByTestId('search-type-check-as')).toBeVisible();
    await shot(page.getByTestId('search-type-dialog'), testInfo, 'search-type-check-dialog');
  });

  test('a NARROW filter row keeps the type Sent', async ({ page, request, createdResources }) => {
    const { layer } = await proxiedGrantedLayer(request, createdResources, `e2e-search-check-narrow-${Date.now()}`);
    await layerRow(request, layer, 'FILTER', PLACE_FILTER, 'NARROW');
    await placeNameOn(request, layer);
    await openSearchTab(page);
    await expect(page.getByTestId('search-type-placeName-check')).toContainText('Sent', { timeout: 15_000 });
  });

  test('field settings that hide a queried field leave the type out', async ({ page, request, createdResources }) => {
    const { layer } = await proxiedGrantedLayer(request, createdResources, `e2e-search-check-fields-${Date.now()}`);
    await infoRow(request, layer, 'place', 1, false);
    await infoRow(request, layer, 'code', 2, true);
    await placeNameOn(request, layer);
    await openSearchTab(page);
    const check = page.getByTestId('search-type-placeName-check');
    await expect(check).toContainText('Left out', { timeout: 15_000 });
    await expect(check).toContainText('field settings');
  });

  test('a CQL_FILTER service row names the row it refuses beside', async ({ page, request, createdResources }) => {
    const name = `e2e-search-check-cql-${Date.now()}`;
    const { layer } = await proxiedGrantedLayer(request, createdResources, name);
    const service = createdResources.filter((resource) => resource.collection === 'services').at(-1)!.id;
    await post(request, 'service-parameters', {
      name: 'CQL_FILTER', value: "place='none'", type: 'WFS', use: 'REQUEST', rule: 'FIXED', service: `${API}/services/${service}`,
    });
    await placeNameOn(request, layer);
    await openSearchTab(page);
    const check = page.getByTestId('search-type-placeName-check');
    await expect(check).toContainText('Left out', { timeout: 15_000 });
    await expect(check).toContainText('CQL_FILTER');
  });

  test('Change checks the type as another territory', async ({ page, request, createdResources }) => {
    const { layer, pair } = await proxiedGrantedLayer(request, createdResources, `e2e-search-check-change-${Date.now()}`);
    const other = (await embedded(request, 'territories?size=20&sort=id,asc', 'territories'))
      .map((territory) => Number(territory.id)).find((id) => id !== pair.territory);
    const extra = await post(request, 'task-availabilities', {
      task: `${API}/tasks/${SEARCH_TASK_ID}`, territory: `${API}/territories/${other}`,
    });
    cleanup.push(`task-availabilities/${extra}`);
    await placeNameOn(request, layer);
    await openSearchTab(page);
    const table = page.getByTestId('search-types');
    await expect(table.getByTestId('search-type-placeName-check')).toContainText('Sent', { timeout: 15_000 });

    await table.getByTestId('search-type-placeName-edit').click();
    const box = page.getByTestId('search-type-dialog').getByTestId('search-type-check');
    await box.getByTestId('search-type-check-change').click();
    await box.getByTestId('search-type-check-territory').click();
    await page.locator(`mat-option[data-territory="${other}"]`).click();
    await expect(box.getByTestId('search-type-check-reason').first()).toContainText('no role reaches', { timeout: 15_000 });
  });
});
