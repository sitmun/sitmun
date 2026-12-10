import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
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
 * `readWrite`; the profile marks such a layer `editable`; the WFS Edit layer list offers the loaded
 * layers the profile marks `editable`, and no others. The task names no layer.
 *
 * Both layers are proxied WFS layers on the stub's /wfs-t, which advertises Transaction. The
 * editable one is in its own permission, granted `readWrite`; the read-only one is only in the seed
 * permission, which reaches the viewer role with `read`.
 */
const API = 'http://localhost/api';
const ADMIN_JSON = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
const ADMIN = { 'X-SITMUN-Client': 'admin' };
// Seeded basic task on sitna.WFSEdit.
const WFS_EDIT_TASK_ID = 28;
const TYPE_NAME = 'e2e_wfs_point';
const TRANSACTION = `<wfs:Transaction service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"><wfs:Insert><${TYPE_NAME}><code>E2E-2</code></${TYPE_NAME}></wfs:Insert></wfs:Transaction>`;

type Seed = {
  service: number;
  cartography: number;
  permission: number;
  node: number;
  title: string;
  readOnly: { cartography: number; node: number; title: string };
};

async function create(admin: APIRequestContext, path: string, collection: string, data: unknown): Promise<number> {
  const response = await admin.post(`/backend/api/${path}`, { headers: ADMIN_JSON, data });
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBeTruthy();
  const id = (response.headers().location ?? '').match(new RegExp(`/${collection}/(\\d+)`));
  expect(id, `${path} returned no id`).toBeTruthy();
  return Number(id?.[1]);
}

async function addLayer(admin: APIRequestContext, service: number, title: string): Promise<number> {
  return create(admin, 'cartographies', 'cartographies', {
    name: title,
    layers: [TYPE_NAME],
    queryableFeatureAvailable: false,
    queryableFeatureEnabled: false,
    useAllStyles: false,
    blocked: false,
    service: `${API}/services/${service}`,
  });
}

/** Publishes the layer to the viewer role in the viewer territory, under the checkbox folder. */
async function publish(admin: APIRequestContext, seedGroup: string, cartography: number, title: string): Promise<number> {
  // The seed permission of layer 10005 reaches the viewer role with the access every link had
  // before 1.3.1, so the layer is in the profile whatever another permission grants.
  const shared = await admin.post(`/backend/api/cartography-groups/${seedGroup}/members`, {
    headers: { ...ADMIN, 'Content-Type': 'text/uri-list' },
    data: `${API}/cartographies/${cartography}`,
  });
  expect(shared.ok(), `seed members: ${shared.status()}`).toBeTruthy();
  const availability = await admin.post('/backend/api/cartography-availabilities', {
    headers: ADMIN_JSON,
    data: { cartography: `${API}/cartographies/${cartography}`, territory: `${API}/territories/${TERRITORY_ID}` },
  });
  expect([201, 204, 409]).toContain(availability.status());
  return create(admin, 'tree-nodes', 'tree-nodes', {
    name: title,
    order: 99,
    active: false,
    type: 'cartography',
    tree: `${API}/trees/${APP_ID}`,
    parent: `${API}/tree-nodes/${CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID}`,
    cartography: `${API}/cartographies/${cartography}`,
  });
}

async function seedLayer(admin: APIRequestContext): Promise<Seed> {
  const stamp = Date.now();
  const title = `E2E editable WFS ${stamp}`;
  const readOnlyTitle = `E2E read-only WFS ${stamp}`;
  const service = await create(admin, 'services', 'services', {
    name: `e2e-wfs-t-${stamp}`,
    type: 'WFS',
    serviceURL: `${urls.wmsStub}/wfs-t`,
    isProxied: true,
    blocked: false,
  });
  const cartography = await addLayer(admin, service, title);
  const readOnly = await addLayer(admin, service, readOnlyTitle);
  const permission = await create(admin, 'cartography-groups', 'cartography-groups', {
    name: `${title} permission`,
    type: 'C',
  });
  const members = await admin.post(`/backend/api/cartography-groups/${permission}/members`, {
    headers: { ...ADMIN, 'Content-Type': 'text/uri-list' },
    data: `${API}/cartographies/${cartography}`,
  });
  expect(members.ok(), `members: ${members.status()}`).toBeTruthy();
  const seedPermissions = await admin.get('/backend/api/cartographies/10005/permissions', { headers: ADMIN });
  const seedGroup = JSON.stringify(await seedPermissions.json()).match(/\/cartography-groups\/(\d+)/)?.[1];
  expect(seedGroup, 'seed permission group missing').toBeTruthy();
  const node = await publish(admin, seedGroup!, cartography, title);
  const readOnlyNode = await publish(admin, seedGroup!, readOnly, readOnlyTitle);
  return {
    service,
    cartography,
    permission,
    node,
    title,
    readOnly: { cartography: readOnly, node: readOnlyNode, title: readOnlyTitle },
  };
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

async function saveTaskRows(admin: APIRequestContext, parameters: unknown[]): Promise<number> {
  const response = await admin.patch(`/backend/api/tasks/${WFS_EDIT_TASK_ID}`, {
    headers: { ...ADMIN, 'Content-Type': 'application/merge-patch+json' },
    data: { properties: { parameters } },
  });
  return response.status();
}

async function cleanUp(admin: APIRequestContext, seed: Seed | undefined): Promise<void> {
  await saveTaskRows(admin, []);
  if (!seed) return;
  const remove = (path: string) => admin.delete(`/backend/api/${path}`, { headers: ADMIN }).catch(() => undefined);
  await remove(`tree-nodes/${seed.node}`);
  await remove(`tree-nodes/${seed.readOnly.node}`);
  await remove(`cartography-groups/${seed.permission}`);
  await remove(`cartographies/${seed.cartography}`);
  await remove(`cartographies/${seed.readOnly.cartography}`);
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

test.describe('WFS Edit write access', () => {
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

  test('the WFS Edit task takes no layer; the profile marks only read/write layers editable', async ({ playwright }) => {
    const layerRow = { name: 'layer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'cartography', id: seed!.cartography }) };
    expect(await saveTaskRows(admin, [layerRow])).toBe(400);
    await setAccess(admin, seed!, 'readWrite');
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      await viewerSession(viewer);
      const body = await profile(viewer);
      expect(body.tasks?.find((t) => t.id === `task/${WFS_EDIT_TASK_ID}`)?.parameters ?? {}).not.toHaveProperty('layer');
      expect(body.layers?.find((l) => l.id === `layer/${seed!.cartography}`)?.editable).toBe(true);
      // A read grant publishes the layer without `editable`.
      const readOnly = body.layers?.find((l) => l.id === `layer/${seed!.readOnly.cartography}`);
      expect(readOnly).toBeTruthy();
      expect(readOnly).not.toHaveProperty('editable');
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

  test('WFS Edit lists the loaded layers the user may edit, and no others', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await setAccess(admin, seed!, 'readWrite');
    await loginAndOpenMap(page);
    await addLeaf(page, seed!.node);
    await addLeaf(page, seed!.readOnly.node);

    const rows = page.locator('#tc-slot-wlm li.tc-ctl-wlm-elm');
    const editable = rows.filter({ hasText: seed!.title });
    const readOnly = rows.filter({ hasText: seed!.readOnly.title });
    await expect(editable).toBeVisible({ timeout: 30_000 });
    await expect(readOnly).toBeVisible({ timeout: 30_000 });
    for (const row of [editable, readOnly]) {
      // The edit toggle sits among the row's other tools.
      await row.locator('sitna-button.tc-ctl-wlm-btn-more').click();
      await expect(row.locator('sitna-toggle.tc-ctl-wfsedit-btn-edit')).toBeAttached({ timeout: 30_000 });
    }
    for (const [name, row] of [['wfs-edit-loaded-editable', editable], ['wfs-edit-loaded-read-only', readOnly]] as const) {
      const path = testInfo.outputPath(`${name}.png`);
      await row.screenshot({ path });
      await testInfo.attach(name, { path, contentType: 'image/png' });
    }
    await expect(editable.locator('sitna-toggle.tc-ctl-wfsedit-btn-edit')).toBeVisible();
    await expect(readOnly.locator('sitna-toggle.tc-ctl-wfsedit-btn-edit')).toBeHidden();

    // WFS Edit lives in the left tools panel, like the other editing tools, not over the map.
    const wfsEdit = page.locator('#tc-slot-wfsedit');
    await page.locator('#tools-tab').click();
    await expect(wfsEdit).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await page.locator('.tc-left-panel').boundingBox())?.x, { timeout: 10_000 }).toBe(0);
    if (await wfsEdit.evaluate((el) => el.classList.contains('tc-collapsed'))) {
      await wfsEdit.locator('h2').first().click();
    }
    await expect(wfsEdit).not.toHaveClass(/tc-collapsed/);
    const select = wfsEdit.locator('select.tc-ctl-wfsedit-layer-sel');
    const options = select.locator('option');
    await expect(options.filter({ hasText: seed!.title })).toHaveCount(1, { timeout: 30_000 });
    // SITNA adds an option once the layer's WFS answers; give the read-only layer the same time.
    await page.waitForTimeout(3000);
    const listed = testInfo.outputPath('wfs-edit-layer-list.png');
    // A native drop-down does not paint in a screenshot; show the options as a list box instead.
    await select.evaluate((el: HTMLSelectElement) => {
      el.size = el.options.length;
      el.style.height = 'auto';
    });
    await wfsEdit.screenshot({ path: listed });
    await select.evaluate((el: HTMLSelectElement) => {
      el.removeAttribute('size');
      el.style.height = '';
    });
    await testInfo.attach('wfs-edit-layer-list', { path: listed, contentType: 'image/png' });
    await expect(options.filter({ hasText: seed!.readOnly.title })).toHaveCount(0);

    // Choosing the layer opens an edit session.
    await select.selectOption({ label: seed!.title });
    await expect.poll(() => editedLayer(page), { timeout: 30_000 }).toBe(`layer/${seed!.cartography}`);
    await expect(wfsEdit.locator('.tc-ctl-wfsedit-edit')).toBeVisible({ timeout: 30_000 });
    const search = await page.locator('#tc-slot-search').boundingBox();
    const box = await wfsEdit.boundingBox();
    expect(
      box!.y + box!.height <= search!.y ||
        search!.y + search!.height <= box!.y ||
        box!.x + box!.width <= search!.x ||
        search!.x + search!.width <= box!.x,
    ).toBe(true);
    const inUse = testInfo.outputPath('wfs-edit-in-use.png');
    await page.screenshot({ path: inUse });
    await testInfo.attach('wfs-edit-in-use', { path: inUse, contentType: 'image/png' });
  });
});

async function addLeaf(page: Page, node: number): Promise<void> {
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
  const load = page.locator(`#tc-slot-toc input.sitmun-lcat-leaf-load[data-layer-name="node/${node}"]`);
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
