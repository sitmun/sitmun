import type { APIRequestContext } from '@playwright/test';
import { test, expect, type CreatedResource } from '../fixtures';
import { uniqueValue, waitForFormReady } from '../helpers/form';

const ADMIN_JSON = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
const STYLES_TAB = /^Styles$/;

function idFromLocation(location: string | undefined, collection: string): number {
  const match = location?.match(new RegExp(`/${collection}/(\\d+)`));
  expect(match, `Location header for ${collection}: ${location}`).toBeTruthy();
  return Number(match![1]);
}

async function post(
  request: APIRequestContext,
  collection: string,
  data: Record<string, unknown>,
): Promise<number> {
  const response = await request.post(`/backend/api/${collection}`, { headers: ADMIN_JSON, data });
  expect(response.ok(), `POST ${collection}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return idFromLocation(response.headers().location, collection);
}

/** A layer with one style that a tree node names. */
async function seedStyleInUse(
  request: APIRequestContext,
  createdResources: CreatedResource[],
  styleName: string,
): Promise<{ cartographyId: number; styleId: number; layerName: string }> {
  const layerName = uniqueValue('e2e-style-in-use');
  const serviceId = await post(request, 'services', {
    name: layerName,
    type: 'WMS',
    serviceURL: `https://example.org/${layerName}/wms`,
    blocked: false,
    isProxied: false,
  });
  createdResources.push({ collection: 'services', id: serviceId });
  const cartographyId = await post(request, 'cartographies', {
    name: layerName,
    layers: [layerName],
    service: `http://localhost/api/services/${serviceId}`,
    blocked: false,
    queryableFeatureAvailable: false,
    queryableFeatureEnabled: false,
  });
  createdResources.push({ collection: 'cartographies', id: cartographyId });
  const styleId = await post(request, 'cartography-styles', {
    name: styleName,
    title: styleName,
    defaultStyle: true,
    cartography: `http://localhost/api/cartographies/${cartographyId}`,
  });
  const treeId = await post(request, 'trees', { name: layerName });
  createdResources.push({ collection: 'trees', id: treeId });
  await post(request, 'tree-nodes', {
    name: layerName,
    tree: `http://localhost/api/trees/${treeId}`,
    cartography: `http://localhost/api/cartographies/${cartographyId}`,
    style: styleName,
  });
  return { cartographyId, styleId, layerName };
}

test.describe('Layer style in use by a tree node', () => {
  test('the Styles tab keeps a style a tree node uses and says a tree node uses it', async ({
    page,
    request,
    createdResources,
  }, testInfo) => {
    const styleName = uniqueValue('e2e-used-style');
    const { cartographyId, styleId } = await seedStyleInUse(request, createdResources, styleName);

    await page.goto(`/#/layers/${cartographyId}/layersForm`);
    await waitForFormReady(page, 'name');
    const tab = page.getByRole('tab', { name: STYLES_TAB }).first();
    await tab.scrollIntoViewIfNeeded();
    await tab.click();
    const panel = page.getByRole('tabpanel', { name: STYLES_TAB });
    const row = panel.locator('.ag-center-cols-container .ag-row').filter({ hasText: styleName });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.locator('.ag-checkbox-input').check();
    await panel.locator('button').filter({ has: page.locator('mat-icon', { hasText: 'delete' }) }).first().click();

    const deleted = page.waitForResponse(
      (response) =>
        response.request().method() === 'DELETE' &&
        new URL(response.url()).pathname === `/backend/api/cartography-styles/${styleId}`,
    );
    await page.getByTestId('form-save').click();
    expect((await deleted).status()).toBe(422);

    const message = page.locator('mat-snack-bar-container').first();
    await expect(message).toContainText(`“${styleName}”`, { timeout: 10_000 });
    await expect(message).toContainText('Tree nodes');
    const shot = testInfo.outputPath('layer-style-in-use.png');
    await page.screenshot({ path: shot, fullPage: true });
    await testInfo.attach('layer-style-in-use', { path: shot, contentType: 'image/png' });
    testInfo.annotations.push({ type: 'operator message', description: await message.innerText() });

    const stored = await request.get(`/backend/api/cartography-styles/${styleId}`, {
      headers: { 'X-SITMUN-Client': 'admin' },
    });
    expect(stored.status()).toBe(200);
  });
});
