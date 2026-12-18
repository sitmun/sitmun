import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { urls } from '../../ports.mjs';
import {
  APP_ID,
  CHECKBOX_LOAD_FOLDER_TITLE,
  CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID,
  NON_RADIO_ROOT_FOLDER_TITLE,
  ROLE_ID,
  TERRITORY_ID,
  readViewerCredentials,
} from '../fixtures';

/** Proxied WFS layers on the stub's /wfs-t (feature type app:e2e_wfs_point), published to the viewer role. */
export const API = 'http://localhost/api';
export const ADMIN_JSON = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
export const ADMIN = { 'X-SITMUN-Client': 'admin' };
/** The stub's feature type namespace, bound to the {@link TYPE_NAME} prefix. */
export const NAMESPACE = 'http://e2e.sitmun/wfs';
// Saved with its prefix, as GeoServer names layers: OpenLayers always writes a prefixed type name,
// and the proxy matches it against the saved name.
export const TYPE_NAME = 'app:e2e_wfs_point';

export type Seed = {
  service: number;
  cartography: number;
  permission: number;
  node: number;
  title: string;
  readOnly: { cartography: number; node: number; title: string };
};

export async function create(admin: APIRequestContext, path: string, collection: string, data: unknown): Promise<number> {
  const response = await admin.post(`/backend/api/${path}`, { headers: ADMIN_JSON, data });
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBeTruthy();
  const id = (response.headers().location ?? '').match(new RegExp(`/${collection}/(\\d+)`));
  expect(id, `${path} returned no id`).toBeTruthy();
  return Number(id?.[1]);
}

export async function addLayer(admin: APIRequestContext, service: number, title: string, typeName = TYPE_NAME): Promise<number> {
  return create(admin, 'cartographies', 'cartographies', {
    name: title,
    layers: [typeName],
    queryableFeatureAvailable: false,
    queryableFeatureEnabled: false,
    useAllStyles: false,
    blocked: false,
    service: `${API}/services/${service}`,
  });
}

/** Publishes the layer to the viewer role in the viewer territory, under the checkbox folder. */
export async function publish(admin: APIRequestContext, seedGroup: string, cartography: number, title: string): Promise<number> {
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

export async function seedLayer(admin: APIRequestContext): Promise<Seed> {
  const stamp = Date.now();
  const title = `E2E editable WFS ${stamp}`;
  const readOnlyTitle = `E2E read-only WFS ${stamp}`;
  const service = await create(admin, 'services', 'services', {
    name: `e2e-wfs-t-${stamp}`,
    type: 'WFS',
    serviceURL: `${urls.wmsStub}/wfs-t`,
    isProxied: true,
    blocked: false,
    allowTransaction: true,
    acceptPost: 'AUTHENTICATED',
  });
  // A body that binds the type's prefix needs the service to declare it.
  await create(admin, 'service-parameters', 'service-parameters', {
    name: 'NAMESPACES',
    value: `xmlns(app,${NAMESPACE})`,
    type: 'WFS',
    use: 'REQUEST',
    rule: 'FIXED',
    service: `${API}/services/${service}`,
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
export async function setAccess(admin: APIRequestContext, seed: Seed, access: 'read' | 'readWrite'): Promise<void> {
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
export async function removeAccess(admin: APIRequestContext, seed: Seed): Promise<void> {
  const response = await admin.delete(`/backend/api/cartography-group-roles/${seed.permission}-${ROLE_ID}`, {
    headers: ADMIN,
  });
  expect([204, 404]).toContain(response.status());
}

export async function viewerSession(viewer: APIRequestContext): Promise<string> {
  const credentials = await readViewerCredentials();
  const login = await viewer.post('/backend/api/authenticate', {
    data: { username: credentials.username, password: credentials.password },
  });
  expect(login.ok(), `viewer login: ${login.status()}`).toBeTruthy();
  const proxy = await viewer.post('/backend/api/authenticate/proxy');
  expect(proxy.ok(), `proxy token: ${proxy.status()}`).toBeTruthy();
  return ((await proxy.json()) as { proxy_token: string }).proxy_token;
}

export type ProfileLayer = { id: string; editable?: boolean };
export type Profile = { layers?: ProfileLayer[]; tasks?: Array<{ id: string; parameters?: Record<string, unknown> }> };

export async function profile(viewer: APIRequestContext): Promise<Profile> {
  const response = await viewer.get(`/backend/api/config/client/profile/${APP_ID}/${TERRITORY_ID}`);
  expect(response.ok(), `profile: ${response.status()}`).toBeTruthy();
  return (await response.json()) as Profile;
}

export async function upstreamTransactions(viewer: APIRequestContext): Promise<number> {
  const response = await viewer.get(`${urls.wmsStub}/wfs-t/transactions`);
  return ((await response.json()) as { count: number }).count;
}

export async function addLeaf(page: Page, node: number): Promise<void> {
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

