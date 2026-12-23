import type { APIRequestContext, Page, TestInfo } from '@playwright/test';
import { expect, test } from '../fixtures';
import type { CreatedResource } from '../fixtures';
import { control, dismissBlockingOverlays, waitForFormReady } from '../helpers/form';

const ADMIN = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
const API = 'http://localhost/api';
const TERRITORY = `${API}/territories/10001`;

type Row = Record<string, unknown> & { id: number };

async function post(request: APIRequestContext, path: string, data: unknown): Promise<number> {
  const response = await request.post(`/backend/api/${path}`, { headers: ADMIN, data });
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return Number(response.headers().location?.match(new RegExp(`/${path}/(\\d+)`))?.[1]);
}

async function rows(request: APIRequestContext, path: string): Promise<Row[]> {
  const response = await request.get(`/backend/api/${path}`, { headers: ADMIN });
  expect(response.ok(), `${path}: ${response.status()}`).toBeTruthy();
  const body = (await response.json()) as { _embedded?: Record<string, Row[]> };
  return Object.values(body._embedded ?? {}).flat();
}

/** Child rows as their stored fields, without ids, links or the parent. */
function comparable(list: Row[], fields: string[]): Record<string, unknown>[] {
  return list
    .map((row) => Object.fromEntries(fields.map((field) => [field, row[field] ?? null])))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

type Relation = { label: string; path: (id: number) => string; fields: string[] };

/**
 * Opens the duplicate form of `sourceId`, saves it, and checks for each relation that the copy got new rows
 * equal to the original's and that the original kept its rows.
 */
async function duplicateAndCheck(
  page: Page,
  request: APIRequestContext,
  createdResources: CreatedResource[],
  testInfo: TestInfo,
  options: {
    route: string;
    primaryField: string;
    collection: CreatedResource['collection'];
    sourceId: number;
    relations: Relation[];
    /** Tabs that hold the relation grids, opened in this order; the first is shown in the screenshot. */
    tabs: (string | RegExp)[];
    beforeSave?: () => Promise<void>;
    /** Save at once, with every tab but the first still unopened. */
    unopened?: boolean;
  },
): Promise<void> {
  const before = new Map<string, Row[]>();
  for (const relation of options.relations) {
    const list = await rows(request, relation.path(options.sourceId));
    expect(list.length, `${relation.label} of the original`).toBeGreaterThan(0);
    before.set(relation.label, list);
  }

  await page.goto(`/#/${options.route}/${options.sourceId}`);
  await waitForFormReady(page, options.primaryField);
  await expect(control(page, options.primaryField)).toHaveValue(/^copy_/);
  await options.beforeSave?.();
  for (const tab of options.unopened ? [] : options.tabs) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.locator('.mat-mdc-tab-body-active .ag-center-cols-container .ag-row').first()).toBeVisible({
      timeout: 15_000,
    });
  }

  const created = page.waitForResponse(
    (response) => response.request().method() === 'POST'
      && new URL(response.url()).pathname === `/backend/api/${options.collection}`,
  );
  await dismissBlockingOverlays(page);
  await page.getByTestId('form-save').click();
  const response = await created;
  expect(response.ok(), await response.text()).toBeTruthy();
  const copyId = ((await response.json()) as { id: number }).id;
  createdResources.push({ collection: options.collection, id: copyId });
  expect(copyId).not.toBe(options.sourceId);

  for (const relation of options.relations) {
    const original = before.get(relation.label)!;
    await test.step(relation.label, async () => {
      // The child rows are posted after the copy exists, so wait for them.
      await expect.poll(
        async () => comparable(await rows(request, relation.path(copyId)), relation.fields),
        { message: `${relation.label} of the copy`, timeout: 15_000 },
      ).toEqual(comparable(original, relation.fields));
      const copyIds = (await rows(request, relation.path(copyId))).map((row) => row.id);
      expect.soft(copyIds.filter((id) => original.some((row) => row.id === id)), `${relation.label} shared with the original`)
        .toEqual([]);
      const after = await rows(request, relation.path(options.sourceId));
      expect.soft(after.map((row) => row.id).sort(), `${relation.label} of the original`)
        .toEqual(original.map((row) => row.id).sort());
      expect.soft(comparable(after, relation.fields)).toEqual(comparable(original, relation.fields));
    });
  }

  // The original's first relation grid after the copy was saved: empty when the copy took its rows.
  await page.goto(`/#/${options.route.replace('/-1/', `/${options.sourceId}/`)}`);
  await page.reload();
  await waitForFormReady(page, options.primaryField);
  await page.getByRole('tab', { name: options.tabs[0] }).click();
  const grid = page.locator('.mat-mdc-tab-body-active app-relation-grid').first();
  await expect(grid.locator('.ag-center-cols-container')).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState('networkidle');
  const path = testInfo.outputPath(`${options.collection}-original-after-duplicate.png`);
  await grid.screenshot({ path });
  await testInfo.attach(`${options.collection}-original-after-duplicate`, { path, contentType: 'image/png' });
}

async function createUser(request: APIRequestContext, username: string): Promise<number> {
  return post(request, 'users', {
    username, password: 'E2e-dup-Passw0rd!', administrator: false, blocked: false,
    firstName: 'E2E', lastName: 'Duplicate', email: `${username}@example.com`,
  });
}

test.describe('Duplicating an entity copies its child rows and leaves the original its own', () => {
  test('application parameters', async ({ page, request, createdResources }, testInfo) => {
    const name = `e2e-dup-app-${Date.now()}`;
    const sourceId = await post(request, 'applications', { name, type: 'I' });
    createdResources.push({ collection: 'applications', id: sourceId });
    for (const [parameter, value] of [['e2e_a', '1'], ['e2e_b', '2']]) {
      await post(request, 'application-parameters', {
        name: parameter, value, type: 'MOBILE', application: `${API}/applications/${sourceId}`,
      });
    }

    await duplicateAndCheck(page, request, createdResources, testInfo, {
      route: 'application/-1/applicationForm', primaryField: 'name', collection: 'applications', sourceId,
      tabs: [/^Parameters$/],
      relations: [{
        label: 'parameters', path: (id) => `applications/${id}/parameters`, fields: ['name', 'type', 'value'],
      }],
    });
  });

  for (const unopened of [false, true]) test(`layer rows, tabs ${unopened ? 'never opened' : 'opened'}`, async ({
    page, request, createdResources,
  }, testInfo) => {
    const name = `e2e-dup-layer-${Date.now()}`;
    const serviceId = await post(request, 'services', {
      name, type: 'WMS', serviceURL: 'https://example.org/e2e-dup/wms', blocked: false, isProxied: true,
    });
    createdResources.push({ collection: 'services', id: serviceId });
    const sourceId = await post(request, 'cartographies', {
      name, layers: ['e2e_dup'], queryableFeatureAvailable: false, queryableFeatureEnabled: false,
      useAllStyles: false, blocked: false, service: `${API}/services/${serviceId}`,
    });
    createdResources.push({ collection: 'cartographies', id: sourceId });
    const cartography = `${API}/cartographies/${sourceId}`;
    await post(request, 'cartography-parameters', { name: 'NAME', value: 'Name', format: 'T', type: 'INFO', cartography });
    await post(request, 'cartography-filters', {
      name: 'e2e_filter', required: false, type: 'C', column: 'CODE', valueType: 'A', cartography,
    });
    await post(request, 'cartography-styles', { name: 'e2e_style', title: 'E2E style', defaultStyle: false, cartography });
    await post(request, 'cartography-service-parameters', {
      name: 'FORMAT', value: 'image/png', type: 'WMS', use: 'REQUEST', rule: 'FIXED', cartography,
    });
    await post(request, 'cartography-availabilities', { territory: TERRITORY, cartography });

    await duplicateAndCheck(page, request, createdResources, testInfo, {
      route: 'layers/-1/layersForm', primaryField: 'name', collection: 'cartographies', sourceId,
      unopened,
      tabs: [/^Territories$/, /^Feature information$/, /^Service parameters$/, /^Styles$/, /^Filters$/],
      relations: [
        { label: 'parameters', path: (id) => `cartographies/${id}/parameters`, fields: ['name', 'value', 'format', 'type'] },
        { label: 'filters', path: (id) => `cartographies/${id}/filters`, fields: ['name', 'required', 'type', 'column', 'valueType'] },
        { label: 'styles', path: (id) => `cartographies/${id}/styles`, fields: ['name', 'title', 'defaultStyle'] },
        {
          label: 'service parameters', path: (id) => `cartographies/${id}/serviceParameters`,
          fields: ['name', 'value', 'type', 'use', 'rule'],
        },
        {
          label: 'territories', path: (id) => `cartographies/${id}/availabilities?projection=view`,
          fields: ['territoryId'],
        },
      ],
    });
  });

  test('role user configurations', async ({ page, request, createdResources }, testInfo) => {
    const stamp = Date.now();
    const sourceId = await post(request, 'roles', { name: `e2e-dup-role-${stamp}` });
    createdResources.push({ collection: 'roles', id: sourceId });
    const userId = await createUser(request, `e2e-dup-role-user-${stamp}`);
    createdResources.push({ collection: 'users', id: userId });
    await post(request, 'user-configurations', {
      user: `${API}/users/${userId}`, territory: TERRITORY, role: `${API}/roles/${sourceId}`,
      appliesToChildrenTerritories: false,
    });

    await duplicateAndCheck(page, request, createdResources, testInfo, {
      route: 'role/-1/roleForm', primaryField: 'name', collection: 'roles', sourceId,
      tabs: [/^Users per Territory$/],
      relations: [{
        label: 'user configurations', path: (id) => `roles/${id}/userConfigurations?projection=view`,
        fields: ['userId', 'territoryId', 'appliesToChildrenTerritories'],
      }],
    });
  });

  test('user permissions', async ({ page, request, createdResources }, testInfo) => {
    const stamp = Date.now();
    const roleId = await post(request, 'roles', { name: `e2e-dup-user-role-${stamp}` });
    createdResources.push({ collection: 'roles', id: roleId });
    const sourceId = await createUser(request, `e2e-dup-user-${stamp}`);
    createdResources.push({ collection: 'users', id: sourceId });
    await post(request, 'user-configurations', {
      user: `${API}/users/${sourceId}`, territory: TERRITORY, role: `${API}/roles/${roleId}`,
      appliesToChildrenTerritories: false,
    });

    await duplicateAndCheck(page, request, createdResources, testInfo, {
      route: 'user/-1/userForm', primaryField: 'username', collection: 'users', sourceId,
      tabs: [/^Roles per Territory/],
      relations: [{
        label: 'permissions', path: (id) => `users/${id}/permissions?projection=view`,
        fields: ['roleId', 'territoryId', 'appliesToChildrenTerritories'],
      }],
    });
  });

  // A permission adds a position for its territory, so this user has positions only.
  test('user positions', async ({ page, request, createdResources }, testInfo) => {
    const sourceId = await createUser(request, `e2e-dup-pos-${Date.now()}`);
    createdResources.push({ collection: 'users', id: sourceId });
    await post(request, 'user-positions', {
      user: `${API}/users/${sourceId}`, territory: TERRITORY, name: 'E2E position', organization: 'E2E org',
    });

    await duplicateAndCheck(page, request, createdResources, testInfo, {
      route: 'user/-1/userForm', primaryField: 'username', collection: 'users', sourceId,
      tabs: [/^Data associated to territory/],
      relations: [{
        label: 'positions', path: (id) => `users/${id}/positions?projection=view`,
        fields: ['territoryId', 'name', 'organization'],
      }],
    });
  });

  test('territory user configurations', async ({ page, request, createdResources }, testInfo) => {
    const stamp = Date.now();
    const types = await rows(request, 'territory-types?size=1');
    const typeId = types[0].id ?? Number(String((types[0]._links as { self: { href: string } }).self.href).match(/(\d+)$/)?.[1]);
    const sourceId = await post(request, 'territories', {
      name: `e2e-dup-ter-${stamp}`, code: `E2EDUP${stamp}`.slice(0, 20), blocked: false,
      type: `${API}/territory-types/${typeId}`,
    });
    createdResources.push({ collection: 'territories', id: sourceId });
    const roleId = await post(request, 'roles', { name: `e2e-dup-ter-role-${stamp}` });
    createdResources.push({ collection: 'roles', id: roleId });
    const userId = await createUser(request, `e2e-dup-ter-user-${stamp}`);
    createdResources.push({ collection: 'users', id: userId });
    await post(request, 'user-configurations', {
      user: `${API}/users/${userId}`, territory: `${API}/territories/${sourceId}`, role: `${API}/roles/${roleId}`,
      appliesToChildrenTerritories: false,
    });

    await duplicateAndCheck(page, request, createdResources, testInfo, {
      route: 'territory/-1/territoryForm', primaryField: 'name', collection: 'territories', sourceId,
      tabs: [/^Users with rol$/],
      relations: [{
        label: 'user configurations', path: (id) => `territories/${id}/userConfigurations?projection=view`,
        fields: ['userId', 'roleId', 'appliesToChildrenTerritories'],
      }],
      beforeSave: async () => {
        await control(page, 'code').fill(`E2EDUPC${stamp}`.slice(0, 20));
      },
    });
  });
});
