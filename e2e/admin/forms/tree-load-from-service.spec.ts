import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../fixtures';
import { uniqueValue, waitForFormReady } from '../helpers/form';

// Tree structure → "Load from service" lists the WMS and WFS services to pick from.

const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin' };

async function post(request: APIRequestContext, collection: string, data: object): Promise<number> {
  const response = await request.post(`/backend/api/${collection}`, { headers: ADMIN_HEADERS, data });
  expect(response.ok(), `POST ${collection}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return ((await response.json()) as { id: number }).id;
}

test.describe('Tree load from service', () => {
  test('the service dialog shows column headers and the WMS services', async ({ page, request, createdResources }) => {
    test.setTimeout(90_000);
    const serviceName = uniqueValue('e2e-load-wms');
    const serviceId = await post(request, 'services', {
      name: serviceName,
      type: 'WMS',
      serviceURL: `https://example.org/${serviceName}/wms`,
      blocked: false,
      isProxied: false,
    });
    createdResources.push({ collection: 'services', id: serviceId });
    const treeId = await post(request, 'trees', { name: uniqueValue('e2e-tree-load'), type: 'cartography' });
    createdResources.push({ collection: 'trees', id: treeId });

    await page.goto(`/#/trees/${treeId}/treesForm`);
    await waitForFormReady(page, 'name');
    await page.locator('.mat-mdc-tab').nth(1).click();
    await page.locator('.tree-card mat-toolbar button').filter({ has: page.locator('mat-icon', { hasText: 'settings' }) }).click();

    const grid = page.locator('mat-dialog-container app-data-grid ag-grid-angular');
    await expect(grid.locator('.ag-header-cell-text').filter({ hasText: /^Id$/ })).toBeVisible({ timeout: 20_000 });
    const search = page.locator('mat-dialog-container').getByLabel(/Search|Buscar|Cercar|Rechercher/i);
    await search.fill(serviceName);
    await expect(grid.locator('.ag-center-cols-container .ag-row').filter({ hasText: serviceName })).toHaveCount(1, {
      timeout: 20_000,
    });
  });

  test('a layer node loaded from a service is saved linked to its SITMUN layer', async ({
    page, request, createdResources,
  }, testInfo) => {
    test.setTimeout(90_000);
    const serviceName = uniqueValue('e2e-load-link');
    const serviceId = await post(request, 'services', {
      name: serviceName, type: 'WMS', serviceURL: `https://example.org/${serviceName}/wms`, blocked: false, isProxied: false,
    });
    createdResources.push({ collection: 'services', id: serviceId });
    const layerId = await post(request, 'cartographies', {
      name: `${serviceName} roads`, layers: ['roads'], queryableFeatureAvailable: false, queryableFeatureEnabled: false,
      blocked: false, service: `http://localhost/api/services/${serviceId}`,
    });
    createdResources.push({ collection: 'cartographies', id: layerId });
    const treeId = await post(request, 'trees', { name: uniqueValue('e2e-tree-link'), type: 'cartography' });
    createdResources.push({ collection: 'trees', id: treeId });
    await page.route('**/helpers/capabilities**', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify({
              success: true,
              type: 'OGC:WMS 1.3.0',
              asJson: { WMS_Capabilities: { version: '1.3.0', Capability: { Layer: {
                Title: 'root',
                Layer: [{ Title: 'Transport', Layer: [{ Name: 'roads', Title: 'Roads' }] }],
              } } } },
            }),
          })
        : route.continue(),
    );

    await page.goto(`/#/trees/${treeId}/treesForm`);
    await waitForFormReady(page, 'name');
    await page.locator('.mat-mdc-tab').nth(1).click();
    await page.locator('.tree-card mat-toolbar button').filter({ has: page.locator('mat-icon', { hasText: 'settings' }) }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog.locator('.ag-center-cols-container .ag-row').first()).toBeVisible({ timeout: 20_000 });
    await dialog.getByLabel(/Search|Buscar|Cercar|Rechercher/i).fill(serviceName);
    const row = dialog.locator('.ag-center-cols-container .ag-row').filter({ hasText: serviceName });
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    await row.locator('.ag-checkbox-input').first().click();
    await dialog.locator('button').filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('mat-tree-node').filter({ hasText: 'Transport' })).toBeVisible();
    await page.getByTestId('form-save').click();

    const nodes = async () => {
      const response = await request.get(`/backend/api/trees/${treeId}/allNodes?projection=view`, { headers: ADMIN_HEADERS });
      const body = (await response.json()) as { _embedded?: Record<string, { name: string; cartographyId?: number }[]> };
      return Object.values(body._embedded ?? {}).flat().map(({ name, cartographyId }) => [name, cartographyId ?? null]).sort();
    };
    await expect.poll(async () => (await nodes()).length, { timeout: 20_000 }).toBe(2);
    const path = testInfo.outputPath('tree-loaded-from-service.png');
    await page.locator('.tree-card').screenshot({ path });
    await testInfo.attach('tree-loaded-from-service', { path, contentType: 'image/png' });
    expect(await nodes()).toEqual([['Roads', layerId], ['Transport', null]]);
  });
});
