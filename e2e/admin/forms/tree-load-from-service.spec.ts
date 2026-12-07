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
});
