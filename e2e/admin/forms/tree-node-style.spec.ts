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
  await post(request, 'cartography-styles', { name: 'alt', title: 'alt', defaultStyle: false, cartography });

  const treeId = await post(request, 'trees', { name: uniqueValue('e2e-node-style-tree'), type: 'cartography' });
  createdResources.push({ collection: 'trees', id: treeId });
  const nodeId = await post(request, 'tree-nodes', {
    name: uniqueValue('e2e-node-style-leaf'),
    type: 'cartography',
    order: 0,
    tree: `${API}/trees/${treeId}`,
    cartography,
    style: 'alt',
  });
  return { treeId, nodeId };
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

// Fixture e2e/fixtures/30_tree_node_removed_style_e2e.yaml: the API no longer creates this state.
test('the tree form warns about a node whose style its layer no longer has', async ({ page }) => {
  test.skip(!!process.env.SITMUN_E2E_DATASOURCE_URL, 'an external database does not load the E2E fixtures');
  await openTree(page, 19900);
  const alerts = page.locator('app-entity-form-alerts');
  await expect(alerts).toContainText('E2E node with a removed style');
  await expect(alerts).toContainText('no longer has');
});
