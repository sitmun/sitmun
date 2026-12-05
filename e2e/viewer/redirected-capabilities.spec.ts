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
 * #502: AMB topografia_1000 answers its published URL with a 307, and its capabilities
 * advertise the redirect target. The stub repeats that, refuses `STYLES=`, and wants one
 * STYLES entry per LAYERS name, so a GetMap renders only through the proxy, which adds
 * the service STYLES row.
 */
const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
const API = 'http://localhost/api';
const LAYERS = ['1', '2'];
const LEAF_TITLE = 'E2E AMB redirected WMS';

type Created = { service?: number; cartography?: number; node?: number };

test('a proxied WMS whose capabilities come from a redirect draws through the proxy', async ({
  page,
  playwright,
}) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    await createRedirectedLeaf(admin, created);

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

    const response = await getMap;
    expect(response.url(), 'GetMap must use the proxy, not the redirect target').toContain(
      `${urls.viewer}/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WMS/${created.service}/`,
    );
    expect(response.headers()['content-type']).toBe('image/png');
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});

async function loginAdmin(admin: APIRequestContext): Promise<void> {
  const login = await admin.post('/backend/api/authenticate/admin', {
    data: { username: 'admin', password: 'admin' },
  });
  expect(login.ok(), `admin login failed: ${login.status()}`).toBeTruthy();
}

async function createRedirectedLeaf(admin: APIRequestContext, created: Created): Promise<void> {
  created.service = await create(admin, '/backend/api/services', 'services', {
    name: `e2e-amb-${Date.now()}`,
    type: 'WMS',
    serviceURL: `${urls.wmsStub}/amb/wms`,
    isProxied: true,
    blocked: false,
    supportedSRS: ['EPSG:25831'],
  });
  const service = `${API}/services/${created.service}`;
  await create(admin, '/backend/api/service-parameters', 'service-parameters', {
    name: 'STYLES',
    value: LAYERS.map(() => 'default').join(','),
    type: 'WMS',
    service,
  });

  created.cartography = await create(admin, '/backend/api/cartographies', 'cartographies', {
    name: LEAF_TITLE,
    layers: LAYERS,
    queryableFeatureAvailable: false,
    queryableFeatureEnabled: false,
    useAllStyles: false,
    blocked: false,
    service,
  });
  const cartography = `${API}/cartographies/${created.cartography}`;
  await shareLikeSeedLayer(admin, cartography);

  created.node = await create(admin, '/backend/api/tree-nodes', 'tree-nodes', {
    name: LEAF_TITLE,
    order: 99,
    active: false,
    type: 'cartography',
    tree: `${API}/trees/${APP_ID}`,
    parent: `${API}/tree-nodes/${CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID}`,
    cartography,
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
