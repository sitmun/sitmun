import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { urls } from '../ports.mjs';
import {
  APP_ID,
  CHECKBOX_LOAD_FOLDER_TITLE,
  CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID,
  NON_RADIO_ROOT_FOLDER_TITLE,
  ROLE_ID,
  TERRITORY_ID,
  readViewerCredentials,
} from './fixtures';
import { grant, loginAdmin } from './helpers/tasks';
import { loginAndOpenMap } from './helpers/print-map';

/**
 * WFS Edit write access. A layer reaches a role through a permission with an access level,
 * `read` or `readWrite`. The proxy passes a WFS Transaction on the layer path only with
 * `readWrite`; the profile marks such a layer `editable`; the sitna.WFSEdit task names the layer
 * to edit, and the viewer selects it in WFS Edit when the user adds it from the catalog.
 *
 * The layer is a proxied WFS on the stub's /wfs-t, which advertises Transaction.
 */
const API = 'http://localhost/api';
const ADMIN_JSON = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
const ADMIN = { 'X-SITMUN-Client': 'admin' };
// Seeded basic task on sitna.WFSEdit.
const WFS_EDIT_TASK_ID = 28;
const TYPE_NAME = 'e2e_wfs_point';
const TRANSACTION = `<wfs:Transaction service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"><wfs:Insert><${TYPE_NAME}><code>E2E-2</code></${TYPE_NAME}></wfs:Insert></wfs:Transaction>`;

type Seed = { service: number; cartography: number; permission: number; node: number; title: string };

async function create(admin: APIRequestContext, path: string, collection: string, data: unknown): Promise<number> {
  const response = await admin.post(`/backend/api/${path}`, { headers: ADMIN_JSON, data });
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBeTruthy();
  const id = (response.headers().location ?? '').match(new RegExp(`/${collection}/(\\d+)`));
  expect(id, `${path} returned no id`).toBeTruthy();
  return Number(id?.[1]);
}

async function seedLayer(admin: APIRequestContext): Promise<Seed> {
  const title = `E2E editable WFS ${Date.now()}`;
  const service = await create(admin, 'services', 'services', {
    name: `e2e-wfs-t-${Date.now()}`,
    type: 'WFS',
    serviceURL: `${urls.wmsStub}/wfs-t`,
    isProxied: true,
    blocked: false,
  });
  const cartography = await create(admin, 'cartographies', 'cartographies', {
    name: title,
    layers: [TYPE_NAME],
    queryableFeatureAvailable: false,
    queryableFeatureEnabled: false,
    useAllStyles: false,
    blocked: false,
    service: `${API}/services/${service}`,
  });
  const permission = await create(admin, 'cartography-groups', 'cartography-groups', {
    name: `${title} permission`,
    type: 'C',
  });
  const members = await admin.post(`/backend/api/cartography-groups/${permission}/members`, {
    headers: { ...ADMIN, 'Content-Type': 'text/uri-list' },
    data: `${API}/cartographies/${cartography}`,
  });
  expect(members.ok(), `members: ${members.status()}`).toBeTruthy();
  // The seed permission of layer 10005 reaches the viewer role with the access every link had
  // before 1.3.1, so the layer is in the profile whatever the new permission grants.
  const seedPermissions = await admin.get('/backend/api/cartographies/10005/permissions', { headers: ADMIN });
  const seedGroup = JSON.stringify(await seedPermissions.json()).match(/\/cartography-groups\/(\d+)/);
  expect(seedGroup, 'seed permission group missing').toBeTruthy();
  const shared = await admin.post(`/backend/api/cartography-groups/${seedGroup?.[1]}/members`, {
    headers: { ...ADMIN, 'Content-Type': 'text/uri-list' },
    data: `${API}/cartographies/${cartography}`,
  });
  expect(shared.ok(), `seed members: ${shared.status()}`).toBeTruthy();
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
  return { service, cartography, permission, node, title };
}

/** Grants the viewer role the seeded permission at {@code access}; creates the link the first time. */
async function setAccess(admin: APIRequestContext, seed: Seed, access: 'read' | 'readWrite'): Promise<void> {
  const link = `/backend/api/cartography-group-roles/${seed.permission}-${ROLE_ID}`;
  const existing = await admin.get(link, { headers: ADMIN });
  const response = existing.ok()
    ? await admin.patch(link, { headers: ADMIN_JSON, data: { access } })
    : await admin.post('/backend/api/cartography-group-roles', {
        headers: ADMIN_JSON,
        data: {
          permission: `${API}/cartography-groups/${seed.permission}`,
          role: `${API}/roles/${ROLE_ID}`,
          access,
        },
      });
  expect(response.ok(), `access ${access}: ${response.status()} ${await response.text()}`).toBeTruthy();
}

/** Drops the viewer role from the seeded permission, leaving the seed permission's grant. */
async function removeAccess(admin: APIRequestContext, seed: Seed): Promise<void> {
  const response = await admin.delete(`/backend/api/cartography-group-roles/${seed.permission}-${ROLE_ID}`, {
    headers: ADMIN,
  });
  expect([204, 404]).toContain(response.status());
}

async function setTaskLayer(admin: APIRequestContext, cartography: number | null): Promise<number> {
  const parameters =
    cartography === null
      ? []
      : [{ name: 'layer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'cartography', id: cartography }) }];
  const response = await admin.patch(`/backend/api/tasks/${WFS_EDIT_TASK_ID}`, {
    headers: { ...ADMIN, 'Content-Type': 'application/merge-patch+json' },
    data: { properties: { parameters } },
  });
  return response.status();
}

async function cleanUp(admin: APIRequestContext, seed: Seed | undefined): Promise<void> {
  await setTaskLayer(admin, null);
  if (!seed) return;
  const remove = (path: string) => admin.delete(`/backend/api/${path}`, { headers: ADMIN }).catch(() => undefined);
  await remove(`tree-nodes/${seed.node}`);
  await remove(`cartography-groups/${seed.permission}`);
  await remove(`cartographies/${seed.cartography}`);
  await remove(`services/${seed.service}`);
}

async function viewerSession(viewer: APIRequestContext): Promise<string> {
  const credentials = await readViewerCredentials();
  const login = await viewer.post('/backend/api/authenticate', {
    data: { username: credentials.username, password: credentials.password },
  });
  expect(login.ok(), `viewer login: ${login.status()}`).toBeTruthy();
  const proxy = await viewer.post('/backend/api/authenticate/proxy');
  expect(proxy.ok(), `proxy token: ${proxy.status()}`).toBeTruthy();
  return ((await proxy.json()) as { proxy_token: string }).proxy_token;
}

type ProfileLayer = { id: string; editable?: boolean };
type Profile = { layers?: ProfileLayer[]; tasks?: Array<{ id: string; parameters?: Record<string, unknown> }> };

async function profile(viewer: APIRequestContext): Promise<Profile> {
  const response = await viewer.get(`/backend/api/config/client/profile/${APP_ID}/${TERRITORY_ID}`);
  expect(response.ok(), `profile: ${response.status()}`).toBeTruthy();
  return (await response.json()) as Profile;
}

async function transaction(viewer: APIRequestContext, token: string, seed: Seed): Promise<number> {
  const response = await viewer.post(
    `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WFS/${seed.service}/${seed.cartography}`,
    { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/xml' }, data: TRANSACTION },
  );
  return response.status();
}

async function upstreamTransactions(viewer: APIRequestContext): Promise<number> {
  const response = await viewer.get(`${urls.wmsStub}/wfs-t/transactions`);
  return ((await response.json()) as { count: number }).count;
}

test.describe('WFS Edit layer and write access', () => {
  let seed: Seed | undefined;
  let admin: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
    seed = await seedLayer(admin);
    await grant(admin, WFS_EDIT_TASK_ID);
  });

  test.afterAll(async () => {
    await cleanUp(admin, seed);
    await admin.dispose();
  });

  test('the WFS Edit task names its layer; the profile sends it as a profile layer id', async ({ playwright }) => {
    expect(await setTaskLayer(admin, seed!.cartography)).toBe(200);
    await removeAccess(admin, seed!);
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      await viewerSession(viewer);
      const body = await profile(viewer);
      const task = body.tasks?.find((t) => t.id === `task/${WFS_EDIT_TASK_ID}`);
      expect(task?.parameters?.['layer']).toBe(`layer/${seed!.cartography}`);
      // A read grant publishes the layer without `editable`.
      const layer = body.layers?.find((l) => l.id === `layer/${seed!.cartography}`);
      expect(layer).toBeTruthy();
      expect(layer).not.toHaveProperty('editable');
    } finally {
      await viewer.dispose();
    }
  });

  test('the proxy passes a Transaction with a read/write grant and refuses it with read', async ({ playwright }) => {
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      await setAccess(admin, seed!, 'readWrite');
      let token = await viewerSession(viewer);
      expect(
        (await profile(viewer)).layers?.find((l) => l.id === `layer/${seed!.cartography}`)?.editable,
      ).toBe(true);
      const before = await upstreamTransactions(viewer);
      expect(await transaction(viewer, token, seed!)).toBe(200);
      expect(await upstreamTransactions(viewer)).toBe(before + 1);

      await setAccess(admin, seed!, 'read');
      token = await viewerSession(viewer);
      expect(await transaction(viewer, token, seed!)).toBe(403);
      expect(await upstreamTransactions(viewer)).toBe(before + 1);
    } finally {
      await viewer.dispose();
    }
  });

  for (const access of ['readWrite', 'read'] as const) {
    test(`adding the task's layer from the catalog with ${access} ${access === 'readWrite' ? 'selects it in WFS Edit' : 'leaves WFS Edit without a layer'}`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(180_000);
      const saved = await setTaskLayer(admin, seed!.cartography);
      if (access === 'readWrite') {
        await setAccess(admin, seed!, access);
      } else {
        await removeAccess(admin, seed!);
      }
      await loginAndOpenMap(page);
      await addLeaf(page, seed!);

      const row = page.locator('#tc-slot-wlm li.tc-ctl-wlm-elm').filter({ hasText: seed!.title });
      await expect(row).toBeVisible({ timeout: 30_000 });
      // The edit toggle sits among the row's other tools.
      await row.locator('sitna-button.tc-ctl-wlm-btn-more').click();
      // Taken before the assertions, so the red run captures the old row too.
      await shot(page, testInfo, `wfs-edit-${access}`, row);
      const toggle = row.locator('sitna-toggle.tc-ctl-wfsedit-btn-edit');
      await expect(toggle).toBeAttached({ timeout: 30_000 });

      if (access === 'readWrite') {
        await expect.poll(() => editedLayer(page), { timeout: 30_000 }).toBe(`layer/${seed!.cartography}`);
        await expect(toggle).toBeVisible();
      } else {
        await expect(toggle).toBeHidden({ timeout: 30_000 });
        expect(await editedLayer(page)).toBeNull();
      }
      expect(saved).toBe(200);
    });
  }
});

async function addLeaf(page: Page, seed: Seed): Promise<void> {
  await page.locator('#tc-slot-toc').waitFor({ state: 'attached', timeout: 90_000 });
  await page.locator('.tc-tools-panel').evaluate((panel) => panel.classList.remove('tc-collapsed-right'));
  await expect(page.locator('.tc-tools-panel')).not.toHaveClass(/tc-collapsed-right/);
  await page.locator('#tc-slot-wlm').evaluate((el) => el.classList.remove('tc-collapsed'));
  for (const title of [NON_RADIO_ROOT_FOLDER_TITLE, CHECKBOX_LOAD_FOLDER_TITLE]) {
    const item = page.locator('#tc-slot-toc li').filter({
      has: page.locator(':scope > span, :scope > .tc-ctl-lcat-node-title').filter({ hasText: new RegExp(`^${title}$`) }),
    });
    const branch = item.locator(':scope > ul').first();
    if (!((await branch.count()) > 0 && (await branch.isVisible()))) {
      await item.getByRole('button', { name: /Expandir|Expand|Desplegar/i }).click();
      await expect(branch).toBeVisible({ timeout: 15_000 });
    }
  }
  const load = page.locator(`#tc-slot-toc input.sitmun-lcat-leaf-load[data-layer-name="node/${seed.node}"]`);
  await expect(load).toBeVisible({ timeout: 30_000 });
  await load.click();
}

/** The profile layer id of the layer WFS Edit is editing, or null. */
async function editedLayer(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const w = window as unknown as {
      TC: { Map: { get(el: Element | null): { getControlsByClass(c: string): Array<{ layer?: { options?: { profileLayerId?: string }; wmsLayer?: { options?: { profileLayerId?: string } } } }> } } };
    };
    const control = w.TC.Map.get(document.querySelector('.tc-map')).getControlsByClass('TC.control.WFSEdit')[0];
    const layer = control?.layer;
    return layer?.options?.profileLayerId ?? layer?.wmsLayer?.options?.profileLayerId ?? null;
  });
}

async function shot(
  page: Page,
  testInfo: TestInfo,
  name: string,
  row: ReturnType<Page['locator']>,
): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await row.scrollIntoViewIfNeeded();
  await page.locator('#tc-slot-wlm').screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}
