import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, type CreatedResource } from '../fixtures';
import { gotoFormRoute, waitForFormReady } from '../helpers/form';

const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };

type CapabilitiesStyle = { Name: string; Title: string; Abstract?: string };
type StoredStyle = { name: string; title?: string; description?: string; defaultStyle?: boolean };

function capabilitiesStub(layerName: string, styles: CapabilitiesStyle[]) {
  return {
    success: true,
    type: 'OGC:WMS 1.3.0',
    asJson: {
      WMS_Capabilities: {
        version: '1.3.0',
        Service: { Title: 'E2E styles', Abstract: 'E2E capabilities stub' },
        Capability: {
          Layer: {
            CRS: ['EPSG:25831'],
            Layer: { Name: layerName, Title: `E2E layer ${layerName}`, Style: styles },
          },
        },
      },
    },
  };
}

function idFromLocation(location: string | undefined, collection: string): number {
  const match = location?.match(new RegExp(`/${collection}/(\\d+)`));
  expect(match, `Location header for ${collection}: ${location}`).toBeTruthy();
  return Number(match![1]);
}

/** Registers one capabilities layer from the service form and returns the new cartography id. */
async function registerLayer(
  page: Page,
  request: APIRequestContext,
  createdResources: CreatedResource[],
  layerName: string,
  styles: CapabilitiesStyle[],
): Promise<number> {
  const created = await request.post('/backend/api/services', {
    headers: ADMIN_HEADERS,
    data: {
      name: `e2e-styles-${Date.now()}`,
      type: 'WMS',
      serviceURL: `https://example.org/${layerName}/wms`,
      blocked: false,
      isProxied: false,
    },
  });
  expect(created.ok(), `create service: ${created.status()} ${await created.text()}`).toBeTruthy();
  const serviceId = idFromLocation(created.headers().location, 'services');
  createdResources.push({ collection: 'services', id: serviceId });

  await page.route('**/helpers/capabilities**', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(capabilitiesStub(layerName, styles)),
    });
  });
  const styleResponses: number[] = [];
  const cartographies: number[] = [];
  page.on('response', (response) => {
    const sent = response.request();
    if (sent.method() !== 'POST') return;
    if (/\/api\/cartography-styles(\?|$)/.test(response.url())) styleResponses.push(response.status());
    if (/\/api\/cartographies(\?|$)/.test(response.url()) && response.ok()) {
      const id = idFromLocation(response.headers().location, 'cartographies');
      cartographies.push(id);
      createdResources.push({ collection: 'cartographies', id });
    }
  });

  await page.goto(`/#/service/${serviceId}/serviceForm`);
  await waitForFormReady(page, 'name');
  await page.getByRole('tab', { name: 'Layers', exact: true }).click();

  await page.locator('#capabilitiesButton').click();
  const dialog = page.locator('mat-dialog-container');
  await dialog.locator('button').filter({ has: page.locator('mat-icon', { hasText: 'check' }) }).click();

  const panel = page.getByRole('tabpanel');
  const row = panel.locator('.ag-row').filter({ hasText: layerName });
  await expect(row.first()).toBeVisible({ timeout: 15_000 });
  await row.first().locator('.ag-checkbox-input').check();
  await panel
    .locator('button')
    .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
    .first()
    .click();

  await page.getByTestId('form-save').click();

  await expect
    .poll(() => styleResponses.length, { timeout: 15_000, message: 'POST /api/cartography-styles' })
    .toBe(styles.length);
  expect(styleResponses.every((status) => status >= 200 && status < 300), `statuses ${styleResponses}`).toBe(true);
  expect(cartographies).toHaveLength(1);
  return cartographies[0];
}

async function storedStyles(request: APIRequestContext, cartographyId: number): Promise<StoredStyle[]> {
  const response = await request.get(`/backend/api/cartographies/${cartographyId}/styles`, {
    headers: { 'X-SITMUN-Client': 'admin' },
  });
  expect(response.ok(), `styles: ${response.status()}`).toBeTruthy();
  const body = (await response.json()) as { _embedded?: { 'cartography-styles'?: StoredStyle[] } };
  return (body._embedded?.['cartography-styles'] ?? []).sort((a, b) => a.name.localeCompare(b.name));
}

test.describe('Service form layer registration', () => {
  test('stores every advertised style of a registered WMS layer (#384)', async ({
    page,
    request,
    createdResources,
  }) => {
    const names = ['default', 'border', 'label'];
    await registerLayer(
      page,
      request,
      createdResources,
      'E2E.Styles384',
      names.map((name) => ({ Name: name, Title: name })),
    );
  });

  test('leaves the service form while its save finishes, without the unsaved-changes prompt', async ({
    page,
    request,
    createdResources,
  }) => {
    const cartographyId = await registerLayer(page, request, createdResources, 'E2E.LeaveGuard', [
      { Name: 'default', Title: 'default' },
    ]);

    await page.evaluate((id) => {
      window.location.hash = `#/layers/${id}/layersForm`;
    }, cartographyId);

    await expect(page).toHaveURL(new RegExp(`#/layers/${cartographyId}/layersForm$`));
    await waitForFormReady(page, 'name');
    await expect(page.getByText('Unsaved changes')).toHaveCount(0);
  });

  test('imports title and abstract, and picks the style named default when it is not first (#502)', async ({
    page,
    request,
    createdResources,
  }) => {
    const cartographyId = await registerLayer(page, request, createdResources, 'E2E.Styles502', [
      { Name: 'border', Title: 'Border only', Abstract: 'Outlines without fill' },
      { Name: 'default', Title: 'Full symbology', Abstract: 'The server default rendering' },
      { Name: 'label', Title: 'Labels' },
    ]);

    const styles = await storedStyles(request, cartographyId);
    expect(styles.map(({ name, title, description, defaultStyle }) => ({ name, title, description: description ?? null, defaultStyle })))
      .toEqual([
        { name: 'border', title: 'Border only', description: 'Outlines without fill', defaultStyle: false },
        { name: 'default', title: 'Full symbology', description: 'The server default rendering', defaultStyle: true },
        { name: 'label', title: 'Labels', description: null, defaultStyle: false },
      ]);

    await gotoFormRoute(page, `/#/layers/${cartographyId}/layersForm`, 'name');
    await waitForFormReady(page, 'name');
    const tab = page.getByRole('tab', { name: /^Styles/ }).first();
    await tab.scrollIntoViewIfNeeded();
    await tab.click();
    const panel = page.getByRole('tabpanel', { name: /^Styles/ });
    const headers = panel.locator('.ag-header-cell');
    await expect(panel.locator('.ag-row').filter({ hasText: 'Full symbology' })).toBeVisible({ timeout: 15_000 });
    const headerTexts = (await headers.allInnerTexts()).map((text) => text.trim()).filter(Boolean);
    expect(headerTexts.slice(0, 4)).toEqual([
      'Name',
      'Default style',
      expect.stringMatching(/^Title \(\w+\)$/),
      expect.stringMatching(/^Description \(\w+\)$/),
    ]);
    // Legend columns stay behind the experimental legend flag, which the e2e build turns on.
    // AG Grid renders only the header cells in view, so check the first legend column.
    await expect(panel.locator('.ag-header-cell.sitmun-experimental-header').filter({ hasText: 'URL' })).toHaveCount(1);
    const defaultRow = panel.locator('.ag-row').filter({ hasText: 'Full symbology' }).first();
    await expect(defaultRow.locator('.sitmun-i18n-cell-translate')).toHaveCount(2);
  });
});
