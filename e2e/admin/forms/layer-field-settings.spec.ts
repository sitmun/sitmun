import type { APIRequestContext, Locator, Page, TestInfo } from '@playwright/test';
import { test, expect } from '../fixtures';
import { waitForFormReady } from '../helpers/form';
import { urls } from '../../ports.mjs';

/**
 * Per-field settings on the layer's Feature information table. The settings live as keys in each
 * INFO row's options JSON: show, edit, required, default and setOn. The stub's /wfs-t feature type
 * declares `code` as required (no minOccurs) and `place` and `secret` as optional.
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

  test('the Feature information table edits show, edit, required, default and set on per field', async ({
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
    await field(request, layer, 'code', 1, { show: true, edit: true, required: true });
    const place = await field(request, layer, 'place', 2, { show: true });
    // Required, but the user cannot type it and nothing fills it: the table flags the row.
    await field(request, layer, 'secret', 3, { required: true });

    await page.goto(`/#/layers/${layer}/layersForm`);
    await waitForFormReady(page, 'name');
    await page.getByRole('tab', { name: FEATURE_INFORMATION_TAB, exact: true }).click();
    const panel = page.getByRole('tabpanel');
    const row = (name: string) =>
      panel.locator('.ag-center-cols-container .ag-row').filter({
        has: page.locator('[col-id="name"]', { hasText: new RegExp(`^${name}(warning)?$`) }),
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
      'Required',
      'Default',
      'Set on',
    ]);

    // The feature type's namespace, for display only.
    await expect(panel.getByText(NAMESPACE, { exact: true })).toBeVisible({ timeout: 15_000 });

    // The notes say what the proxy does with each option.
    await expect(panel.locator('.sitmun-field-settings-note li')).toHaveText([
      /^Show: .*the proxy removes the field from every GetFeature and GetFeatureInfo answer/,
      /^Edit: .*Edit without Show lets users write a value they cannot read back\.$/,
      /^Default: the proxy writes this value .*even with Edit\.$/,
      /^The geometry is always returned\. A field not listed is never returned/,
    ]);
    await shot(panel.locator('.sitmun-field-settings-note'), testInfo, 'layer-field-settings-notes');

    // DescribeFeatureType requires `code`: Required is on and locked.
    const codeRequired = row('code').locator('[col-id="required"] input[type="checkbox"]');
    await expect(codeRequired).toBeChecked();
    await expect(codeRequired).toBeDisabled();
    await expect(row('place').locator('[col-id="required"] input[type="checkbox"]')).toBeEnabled();

    await expect(row('secret').locator('.sitmun-field-settings-flag')).toBeVisible();
    await expect(row('code').locator('.sitmun-field-settings-flag')).toHaveCount(0);

    // Default autocompletes system variables.
    const input = row('place').locator('[col-id="default"] input');
    await expect(input).toBeVisible();
    const listId = await input.getAttribute('list');
    expect(listId).toBeTruthy();
    const suggestions = await page.locator(`datalist#${listId} option`).evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value),
    );
    expect(suggestions).toContain('#{USER_NAME}');
    await input.fill('#{USER_NAME}');
    await input.press('Tab');
    await row('place').locator('[col-id="setOn"] select').selectOption('createAndUpdate');
    await row('place').locator('[col-id="edit"] input[type="checkbox"]').check();

    await shot(panel, testInfo, 'layer-field-settings-after');
    await page.getByTestId('form-save').click();
    await expect
      .poll(async () => storedOptions(request, place), { timeout: 15_000 })
      .toMatchObject({ show: true, edit: true, default: '#{USER_NAME}', setOn: 'createAndUpdate' });
  });

  test('the backend refuses an unknown system variable and an unknown set on', async ({ request, createdResources }) => {
    const stamp = Date.now();
    const service = await post(request, 'services', {
      name: `e2e-field-settings-api-${stamp}`,
      type: 'WFS',
      serviceURL: `${urls.wmsStub}/wfs-t`,
      blocked: false,
      isProxied: false,
    });
    createdResources.push({ collection: 'services', id: service });
    const layer = await post(request, 'cartographies', {
      name: `e2e-field-settings-api-${stamp}`,
      layers: [TYPE_NAME],
      queryableFeatureAvailable: false,
      queryableFeatureEnabled: false,
      useAllStyles: false,
      blocked: false,
      service: `${API}/services/${service}`,
    });
    createdResources.push({ collection: 'cartographies', id: layer });
    const attempt = (options: Record<string, unknown>) =>
      request.post('/backend/api/cartography-parameters', {
        headers: ADMIN_HEADERS,
        data: { name: 'place', value: 'Place', type: 'INFO', options, cartography: `${API}/cartographies/${layer}` },
      });
    expect((await attempt({ show: true, default: '#{USER_NAME}', setOn: 'create' })).status()).toBe(201);
    expect((await attempt({ show: true, default: '#{NO_SUCH_VARIABLE}', setOn: 'create' })).status()).toBe(400);
    expect((await attempt({ show: true, default: 'fixed', setOn: 'always' })).status()).toBe(400);
  });
});
