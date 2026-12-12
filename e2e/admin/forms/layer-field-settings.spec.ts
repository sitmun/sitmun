import type { APIRequestContext, Locator, Page, TestInfo } from '@playwright/test';
import { test, expect } from '../fixtures';
import { waitForFormReady } from '../helpers/form';
import { urls } from '../../ports.mjs';

/**
 * Per-field settings on the layer's Feature information table. The settings live as keys in each
 * INFO row's options JSON: show and edit. The stub's /wfs-t feature type is e2e_wfs_point.
 */
const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
const API = 'http://localhost/api';
const TYPE_NAME = 'e2e_wfs_point';
const NAMESPACE = 'http://e2e.sitmun/wfs';
const FEATURE_INFORMATION_TAB = 'Feature information';

function idFromLocation(location: string | undefined, collection: string): number {
  const match = location?.match(new RegExp(`/${collection}/(\\d+)`));
  expect(match, `Location header for ${collection}: ${location}`).toBeTruthy();
  return Number(match![1]);
}

async function post(request: APIRequestContext, path: string, data: unknown): Promise<number> {
  const response = await request.post(`/backend/api/${path}`, { headers: ADMIN_HEADERS, data });
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return idFromLocation(response.headers().location, path);
}

async function field(
  request: APIRequestContext,
  layer: number,
  name: string,
  order: number,
  options: Record<string, unknown> | null,
): Promise<number> {
  return post(request, 'cartography-parameters', {
    name,
    value: `${name} label`,
    type: 'INFO',
    order,
    options,
    cartography: `${API}/cartographies/${layer}`,
  });
}

async function storedOptions(request: APIRequestContext, id: number): Promise<Record<string, unknown>> {
  const response = await request.get(`/backend/api/cartography-parameters/${id}`, { headers: ADMIN_HEADERS });
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { options?: Record<string, unknown> | null }).options ?? {};
}

async function shot(target: Locator | Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await target.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test.describe('Layer field settings', () => {
  test.use({ viewport: { width: 1800, height: 900 } });

  test('the Feature information table edits show and edit per field; edit implies show', async ({
    page,
    request,
    createdResources,
  }, testInfo) => {
    const stamp = Date.now();
    const service = await post(request, 'services', {
      name: `e2e-field-settings-${stamp}`,
      type: 'WFS',
      serviceURL: `${urls.wmsStub}/wfs-t`,
      blocked: false,
      isProxied: false,
    });
    createdResources.push({ collection: 'services', id: service });
    const layer = await post(request, 'cartographies', {
      name: `e2e-field-settings-${stamp}`,
      layers: [TYPE_NAME],
      queryableFeatureAvailable: false,
      queryableFeatureEnabled: false,
      useAllStyles: false,
      blocked: false,
      service: `${API}/services/${service}`,
    });
    createdResources.push({ collection: 'cartographies', id: layer });
    const code = await field(request, layer, 'code', 1, { show: true, edit: true });
    const place = await field(request, layer, 'place', 2, { show: true });
    const secret = await field(request, layer, 'secret', 3, null);

    await page.goto(`/#/layers/${layer}/layersForm`);
    await waitForFormReady(page, 'name');
    await page.getByRole('tab', { name: FEATURE_INFORMATION_TAB, exact: true }).click();
    const panel = page.getByRole('tabpanel');
    const row = (name: string) =>
      panel.locator('.ag-center-cols-container .ag-row').filter({
        has: page.locator('[col-id="name"]', { hasText: new RegExp(`^${name}$`) }),
      });
    await expect(row('code')).toBeVisible({ timeout: 15_000 });
    await shot(panel, testInfo, 'layer-field-settings-before');

    const headers = await panel.locator('.ag-header-row-column .ag-header-cell-text').evaluateAll((cells) =>
      cells.map((cell) => (cell.textContent ?? '').trim()).filter((text) => text !== ''),
    );
    expect(headers.slice(0, 7).map((text) => text.replace(/\s*\(.*\)$/, ''))).toEqual([
      'Name',
      'Label',
      'Show',
      'Edit',
      'Format',
      'Format options',
      'Order',
    ]);

    // The feature type's namespace, for display only.
    await expect(panel.getByText(NAMESPACE, { exact: true })).toBeVisible({ timeout: 15_000 });

    // The notes say what the proxy does with each option.
    await expect(panel.locator('.sitmun-field-settings-note li')).toHaveText([
      /^Show: .*the proxy removes the field from every GetFeature and GetFeatureInfo answer/,
      /^Edit: .*Ticking Edit ticks Show; unticking Show unticks Edit\.$/,
      /^The geometry is always returned\. A field not listed is never returned/,
    ]);
    await shot(panel.locator('.sitmun-field-settings-note'), testInfo, 'layer-field-settings-notes');

    const flag = (name: string, option: 'show' | 'edit') => row(name).locator(`[col-id="${option}"] input[type="checkbox"]`);
    await flag('place', 'edit').check();
    // Edit implies Show: a field the user may change is one the user can read.
    await flag('secret', 'edit').check();
    await expect(flag('secret', 'show')).toBeChecked();
    await flag('code', 'show').uncheck();
    await expect(flag('code', 'edit')).not.toBeChecked();
    await shot(panel, testInfo, 'layer-field-settings-after');
    await page.getByTestId('form-save').click();
    await expect
      .poll(async () => storedOptions(request, place), { timeout: 15_000 })
      .toEqual({ show: true, edit: true });
    expect(await storedOptions(request, secret)).toEqual({ show: true, edit: true });
    expect(await storedOptions(request, code)).toEqual({});
  });
});
