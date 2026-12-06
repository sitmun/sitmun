import { type APIRequestContext, type Page } from '@playwright/test';
import { test, expect, type CreatedResource } from '../fixtures';
import { uniqueValue, waitForFormReady } from '../helpers/form';

const JSON_HEADERS = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
const API = 'http://localhost/api';

async function post(request: APIRequestContext, collection: string, data: object): Promise<number> {
  const response = await request.post(`/backend/api/${collection}`, { headers: JSON_HEADERS, data });
  expect(response.ok(), `POST ${collection}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return ((await response.json()) as { id: number }).id;
}

async function createNodeWithStyle(request: APIRequestContext, createdResources: CreatedResource[]) {
  const serviceId = await post(request, 'services', {
    name: uniqueValue('e2e-node-style-service'),
    type: 'WMS',
    serviceURL: 'http://localhost/wms',
    blocked: false,
  });
  createdResources.push({ collection: 'services', id: serviceId });
  const cartographyId = await post(request, 'cartographies', {
    name: uniqueValue('e2e-node-style-layer'),
    layers: ['1', '2'],
    queryableFeatureAvailable: false,
    queryableFeatureEnabled: false,
    useAllStyles: false,
    blocked: false,
    service: `${API}/services/${serviceId}`,
  });
  createdResources.push({ collection: 'cartographies', id: cartographyId });
  const cartography = `${API}/cartographies/${cartographyId}`;
  await post(request, 'cartography-styles', { name: 'default', title: 'default', defaultStyle: true, cartography });
  const altStyleId = await post(request, 'cartography-styles', {
    name: 'alt',
    title: 'alt',
    defaultStyle: false,
    cartography,
  });

  const treeId = await post(request, 'trees', { name: uniqueValue('e2e-node-style-tree'), type: 'cartography' });
  createdResources.push({ collection: 'trees', id: treeId });
  const nodeName = uniqueValue('e2e-node-style-leaf');
  const nodeId = await post(request, 'tree-nodes', {
    name: nodeName,
    type: 'cartography',
    order: 0,
    tree: `${API}/trees/${treeId}`,
    cartography,
    style: 'alt',
  });
  return { cartographyId, altStyleId, treeId, nodeId, nodeName };
}

async function openTree(page: Page, treeId: number): Promise<void> {
  await page.goto(`/#/trees/${treeId}/treesForm`);
  await waitForFormReady(page, 'name');
}

test('the tree node Style field lists the layer styles and shows the stored one', async ({
  page,
  request,
  createdResources,
}) => {
  const { treeId, nodeId } = await createNodeWithStyle(request, createdResources);

  await openTree(page, treeId);
  await page.locator('.mat-mdc-tab').nth(1).click();
  await page.locator(`mat-tree-node[data-node-id="${nodeId}"]`).click();

  const style = page.locator('mat-select[formcontrolname="style"]');
  await expect(style).toBeEnabled();
  await expect(style).toHaveText('alt');
  const header = page
    .locator('mat-expansion-panel')
    .filter({ has: style })
    .locator('mat-expansion-panel-header');
  if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
  await style.click();
  await expect(page.getByRole('option')).toHaveText(['default', 'alt']);
});

test('the tree form warns about a node whose style its layer no longer has', async ({
  page,
  request,
  createdResources,
}) => {
  const { cartographyId, altStyleId, treeId, nodeName } = await createNodeWithStyle(request, createdResources);
  // Unlinking a style from its layer skips the in-use check that DELETE /cartography-styles/{id} runs.
  const unlink = await request.delete(`/backend/api/cartographies/${cartographyId}/styles/${altStyleId}`, {
    headers: JSON_HEADERS,
  });
  expect(unlink.ok(), `unlink style: ${unlink.status()} ${await unlink.text()}`).toBeTruthy();

  await openTree(page, treeId);
  const alerts = page.locator('app-entity-form-alerts');
  await expect(alerts).toContainText(nodeName);
  await expect(alerts).toContainText('no longer has');
});
