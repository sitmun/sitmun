import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  APP_ID,
  CHECKBOX_LOAD_FOLDER_TITLE,
  CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID,
  NON_RADIO_ROOT_FOLDER_TITLE,
  TERRITORY_ID,
  isBackendRequest,
  readViewerCredentials,
} from './fixtures';
import { urls } from '../ports.mjs';

/**
 * The layer Styles tab reaches GetMap. The stub's /amb/WMSServer refuses `STYLES=` and wants one
 * STYLES entry per LAYERS name, like the ArcGIS Server behind AMB topografia_1000 (#502).
 */
const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
const API = 'http://localhost/api';
const LAYERS = ['1', '2'];

type Created = { service?: number; cartography?: number; node?: number };

for (const isProxied of [false, true]) {
  test(`the default style reaches GetMap once per layer name (${isProxied ? 'proxied' : 'direct'})`, async ({
    page,
    playwright,
  }) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    const created: Created = {};
    try {
      await loginAdmin(admin);
      await createStyledLeaf(admin, created, { isProxied });

      const response = await loadLeaf(page, created);
      expect(new URL(response.url()).searchParams.get('STYLES')).toBe('default,default');
      expect(response.headers()['content-type']).toBe('image/png');

      const narrowed = page.waitForResponse(
        (next) =>
          /REQUEST=GetMap/i.test(next.url()) &&
          new URL(next.url()).searchParams.get('LAYERS') === '2',
        { timeout: 30_000 },
      );
      await page.evaluate(async () => {
        const TC = (window as unknown as { TC?: { Map?: { get: (el: Element) => any } } }).TC;
        const map = TC?.Map?.get(document.querySelector('.tc-map') as Element);
        const layer = map?.workLayers?.find(
          (candidate: { names?: string[] }) => candidate.names?.join(',') === '1,2',
        );
        await layer.setLayerNames(['2']);
      });
      const afterChange = await narrowed;
      expect(new URL(afterChange.url()).searchParams.get('STYLES')).toBe('default');
      // The proxy answers a layer's URL only for its full name set, so only the direct case draws.
      if (!isProxied) {
        expect(afterChange.headers()['content-type']).toBe('image/png');
      }
    } finally {
      await cleanUp(admin, created);
      await admin.dispose();
    }
  });
}

for (const isProxied of [false, true]) {
  test(`a tree node style overrides the layer default style (${isProxied ? 'proxied' : 'direct'})`, async ({
    page,
    playwright,
  }) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    const created: Created = {};
    try {
      await loginAdmin(admin);
      await createStyledLeaf(admin, created, { isProxied, nodeStyle: 'alt' });

      const response = await loadLeaf(page, created);
      expect(new URL(response.url()).searchParams.get('STYLES')).toBe('alt,alt');
      expect(response.headers()['content-type']).toBe('image/png');
    } finally {
      await cleanUp(admin, created);
      await admin.dispose();
    }
  });
}

for (const isProxied of [false, true]) {
  test(`with no style, STYLES has one empty entry per layer name (${isProxied ? 'proxied' : 'direct'})`, async ({
    page,
    playwright,
  }) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    const created: Created = {};
    try {
      await loginAdmin(admin);
      await createStyledLeaf(admin, created, { isProxied, noDefaultStyle: true });

      // WMS 1.3.0 7.3.3.4 allows `STYLES=,` for two default styles; AMB refuses a bare `STYLES=`.
      const response = await loadLeaf(page, created);
      expect(new URL(response.url()).searchParams.get('STYLES')).toBe(',');
      expect(response.headers()['content-type']).toBe('image/png');

      const narrowed = page.waitForResponse(
        (next) =>
          /REQUEST=GetMap/i.test(next.url()) &&
          new URL(next.url()).searchParams.get('LAYERS') === '1,2,3',
        { timeout: 30_000 },
      );
      await page.evaluate(async () => {
        const TC = (window as unknown as { TC?: { Map?: { get: (el: Element) => any } } }).TC;
        const map = TC?.Map?.get(document.querySelector('.tc-map') as Element);
        const layer = map?.workLayers?.find(
          (candidate: { names?: string[] }) => candidate.names?.join(',') === '1,2',
        );
        await layer.setLayerNames(['1', '2', '3']);
      });
      const afterChange = await narrowed;
      expect(new URL(afterChange.url()).searchParams.get('STYLES')).toBe(',,');
    } finally {
      await cleanUp(admin, created);
      await admin.dispose();
    }
  });
}

test('a STYLES row in Service parameters overrides the Styles tab', async ({ page, playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    await createStyledLeaf(admin, created, { isProxied: true, stylesRow: 'custom,custom' });

    const response = await loadLeaf(page, created);
    expect(response.headers()['content-type']).toBe('image/png');
    const upstream = await admin.get(`${urls.wmsStub}/last-query`);
    const { recent } = (await upstream.json()) as {
      recent: Array<{ request?: string; query: Record<string, string> }>;
    };
    const getMaps = recent.filter(
      (query) => query.request === 'getmap' && query.query.LAYERS === LAYERS.join(','),
    );
    expect(getMaps.length).toBeGreaterThan(0);
    expect(getMaps.at(-1)?.query.STYLES).toBe('custom,custom');
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});

async function loadLeaf(page: Page, created: Created) {
  await openMap(page);
  const getMap = page.waitForResponse(
    (response) =>
      /REQUEST=GetMap/i.test(response.url()) &&
      new URL(response.url()).searchParams.get('LAYERS') === LAYERS.join(','),
    { timeout: 60_000 },
  );
  await page.locator('#tc-slot-wlm').evaluate((el) => el.classList.remove('tc-collapsed'));
  await expandNodeByTitle(page, NON_RADIO_ROOT_FOLDER_TITLE);
  await expandNodeByTitle(page, CHECKBOX_LOAD_FOLDER_TITLE);
  const leafLoad = page.locator(
    `#tc-slot-toc input.sitmun-lcat-leaf-load[data-layer-name="node/${created.node}"]`,
  );
  await expect(leafLoad).toBeVisible({ timeout: 30_000 });
  await leafLoad.click();
  return getMap;
}

async function loginAdmin(admin: APIRequestContext): Promise<void> {
  const login = await admin.post('/backend/api/authenticate/admin', {
    data: { username: 'admin', password: 'admin' },
  });
  expect(login.ok(), `admin login failed: ${login.status()}`).toBeTruthy();
}

async function createStyledLeaf(
  admin: APIRequestContext,
  created: Created,
  options: { isProxied: boolean; stylesRow?: string; nodeStyle?: string; noDefaultStyle?: boolean },
): Promise<void> {
  const title = `E2E styled WMS ${Date.now()}`;
  created.service = await create(admin, '/backend/api/services', 'services', {
    name: `e2e-styles-${Date.now()}`,
    type: 'WMS',
    serviceURL: `${urls.wmsStub}/amb/WMSServer`,
    isProxied: options.isProxied,
    blocked: false,
    supportedSRS: ['EPSG:25831'],
  });
  created.cartography = await create(admin, '/backend/api/cartographies', 'cartographies', {
    name: title,
    layers: LAYERS,
    queryableFeatureAvailable: false,
    queryableFeatureEnabled: false,
    useAllStyles: false,
    blocked: false,
    service: `${API}/services/${created.service}`,
  });
  const cartography = `${API}/cartographies/${created.cartography}`;
  if (!options.noDefaultStyle) {
    await create(admin, '/backend/api/cartography-styles', 'cartography-styles', {
      name: 'default',
      title: 'default',
      defaultStyle: true,
      cartography,
    });
  }
  if (options.nodeStyle) {
    await create(admin, '/backend/api/cartography-styles', 'cartography-styles', {
      name: options.nodeStyle,
      title: options.nodeStyle,
      defaultStyle: false,
      cartography,
    });
  }
  if (options.stylesRow) {
    await create(
      admin,
      '/backend/api/cartography-service-parameters',
      'cartography-service-parameters',
      { name: 'STYLES', value: options.stylesRow, type: 'WMS', cartography },
    );
  }
  await shareLikeSeedLayer(admin, cartography);

  created.node = await create(admin, '/backend/api/tree-nodes', 'tree-nodes', {
    name: title,
    order: 99,
    active: false,
    type: 'cartography',
    tree: `${API}/trees/${APP_ID}`,
    parent: `${API}/tree-nodes/${CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID}`,
    cartography,
    style: options.nodeStyle,
  });
}

/** Same permission group and territory as seed cartography 10005, so the profile publishes it. */
async function shareLikeSeedLayer(admin: APIRequestContext, cartography: string): Promise<void> {
  const permissions = await admin.get('/backend/api/cartographies/10005/permissions', {
    headers: { 'X-SITMUN-Client': 'admin' },
  });
  expect(permissions.ok(), `permissions lookup failed: ${permissions.status()}`).toBeTruthy();
  const group = JSON.stringify(await permissions.json()).match(/\/cartography-groups\/(\d+)/);
  expect(group, 'seed permission group missing').toBeTruthy();
  const linked = await admin.post(`/backend/api/cartography-groups/${group?.[1]}/members`, {
    headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'text/uri-list' },
    data: cartography,
  });
  expect(linked.ok(), `link permission failed: ${linked.status()}`).toBeTruthy();
  const availability = await admin.post('/backend/api/cartography-availabilities', {
    headers: ADMIN_HEADERS,
    data: { cartography, territory: `${API}/territories/${TERRITORY_ID}` },
  });
  expect([201, 204, 409]).toContain(availability.status());
}

async function create(
  admin: APIRequestContext,
  path: string,
  collection: string,
  data: Record<string, unknown>,
): Promise<number> {
  const response = await admin.post(path, { headers: ADMIN_HEADERS, data });
  expect(response.ok(), `${path} failed: ${response.status()} ${await response.text()}`).toBeTruthy();
  const id = (response.headers().location ?? '').match(new RegExp(`/${collection}/(\\d+)`));
  expect(id, `${path} returned no ${collection} id`).toBeTruthy();
  return Number(id?.[1]);
}

async function cleanUp(admin: APIRequestContext, created: Created): Promise<void> {
  const remove = (path: string) =>
    admin.delete(path, { headers: { 'X-SITMUN-Client': 'admin' } }).catch(() => undefined);
  if (created.node) await remove(`/backend/api/tree-nodes/${created.node}`);
  if (created.cartography) await remove(`/backend/api/cartographies/${created.cartography}`);
  if (created.service) await remove(`/backend/api/services/${created.service}`);
}

async function openMap(page: Page): Promise<void> {
  const credentials = await readViewerCredentials();
  await page.goto('/auth/login');
  await page.locator('input[name="username"]').fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  const account = page.waitForResponse(
    (response) => isBackendRequest(response, '/account', 'GET') && response.ok(),
  );
  await page.locator('form .login-button button').click();
  await account;
  await expect(page).toHaveURL(/\/user\/dashboard/);
  await page.goto(`/user/map/${APP_ID}/${TERRITORY_ID}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#tc-slot-toc').waitFor({ state: 'attached', timeout: 90_000 });
  await page.locator('.tc-tools-panel').evaluate((panel) => {
    panel.classList.remove('tc-collapsed-right');
  });
  await expect(page.getByText(NON_RADIO_ROOT_FOLDER_TITLE, { exact: true })).toBeVisible({
    timeout: 90_000,
  });
}

async function expandNodeByTitle(page: Page, title: string): Promise<void> {
  const item = page.locator('#tc-slot-toc li').filter({
    has: page.locator(':scope > span, :scope > .tc-ctl-lcat-node-title').filter({
      hasText: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    }),
  });
  await expect(item).toBeVisible({ timeout: 30_000 });
  const branch = item.locator(':scope > ul').first();
  if ((await branch.count()) > 0 && (await branch.isVisible())) {
    return;
  }
  await item.getByRole('button', { name: /Expandir|Expand|Desplegar/i }).click();
  await expect(branch).toBeVisible({ timeout: 15_000 });
}
