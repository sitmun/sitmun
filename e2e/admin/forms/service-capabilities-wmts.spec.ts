import type { APIRequestContext, Page, TestInfo } from '@playwright/test';

import { test, expect, type CreatedResource } from '../fixtures';
import { control, dismissBlockingOverlays, gotoCreateForm, waitForFormReady } from '../helpers/form';
import { urls } from '../../ports.mjs';

// Served by e2e/scripts/e2e-wmts-stub.mjs. The backend fetches it; nothing is stubbed in the browser.
// `/rest` answers only the RESTful `1.0.0/WMTSCapabilities.xml`, not KVP GetCapabilities.
const WMTS_KVP_URL = `${urls.wmtsStub}/wmts`;
const WMTS_RESTFUL_URL = `${urls.wmtsStub}/rest`;

const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };

type StoredStyle = {
  name: string;
  title?: string;
  description?: string;
  defaultStyle?: boolean;
  legendURL?: { format?: string; onlineResource?: string };
};

async function selectServiceTypeWmts(page: Page): Promise<void> {
  const typeSelect = control(page, 'type');
  await typeSelect.scrollIntoViewIfNeeded();
  await dismissBlockingOverlays(page);
  // Required-marker span in mdc-notched-outline covers the type mat-select trigger.
  await typeSelect.locator('.mat-mdc-select-trigger').click({ force: true });
  const option = page.getByRole('option', { name: 'WMTS', exact: true });
  await option.waitFor({ state: 'visible', timeout: 15_000 });
  await option.click();
  await expect(typeSelect.locator('.mat-mdc-select-value-text')).toContainText('WMTS');
}

async function confirmCapabilities(page: Page, button: string): Promise<void> {
  const helper = page.waitForResponse(
    (response) => /\/helpers\/capabilities/.test(response.url()) && response.request().method() === 'POST',
  );
  await page.locator(button).click();
  const dialog = page.locator('mat-dialog-container');
  await expect(dialog).toBeVisible();
  await dialog.locator('button').filter({ has: page.locator('mat-icon', { hasText: 'check' }) }).click();
  const response = await helper;
  expect(response.status(), await response.text()).toBe(200);
}

/** Attaches a viewport screenshot to the report, with `locator` scrolled into view. */
async function attachShot(page: Page, testInfo: TestInfo, name: string, locator: string): Promise<void> {
  await page.locator(locator).first().scrollIntoViewIfNeeded();
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

function idFromLocation(location: string | undefined, collection: string): number {
  const match = location?.match(new RegExp(`/${collection}/(\\d+)`));
  expect(match, `Location header for ${collection}: ${location}`).toBeTruthy();
  return Number(match![1]);
}

async function storedStyles(request: APIRequestContext, cartographyId: number): Promise<StoredStyle[]> {
  const response = await request.get(`/backend/api/cartographies/${cartographyId}/styles`, {
    headers: { 'X-SITMUN-Client': 'admin' },
  });
  expect(response.ok(), `styles: ${response.status()}`).toBeTruthy();
  const body = (await response.json()) as { _embedded?: { 'cartography-styles'?: StoredStyle[] } };
  return (body._embedded?.['cartography-styles'] ?? []).sort((a, b) => a.name.localeCompare(b.name));
}

test.describe('Service form WMTS capabilities (#553)', () => {
  for (const [name, url] of [
    ['KVP GetCapabilities', WMTS_KVP_URL],
    ['the RESTful capabilities document when KVP fails', WMTS_RESTFUL_URL],
  ] as const) {
    test(`reads WMTS service details from ${name}`, async ({ page }, testInfo) => {
      await gotoCreateForm(page, '/#/service/-1/serviceForm', 'name');
      await selectServiceTypeWmts(page);
      await control(page, 'serviceURL').fill(url);
      const shot = url === WMTS_KVP_URL ? 'wmts-service-details' : 'wmts-service-details-restful';
      await attachShot(page, testInfo, `${shot}-before`, '[formControlName="serviceURL"]');

      await confirmCapabilities(page, '.sitmun-service-form-metadata-button');

      await expect(control(page, 'name')).toHaveValue('E2E WMTS Stub', { timeout: 15_000 });
      await expect(control(page, 'description')).toHaveValue('E2E WMTS capabilities stub');
      await attachShot(page, testInfo, `${shot}-after`, '[formControlName="name"]');
    });
  }

  test('registers a WMTS layer with its styles and capabilities default style', async ({
    page,
    request,
    createdResources,
  }, testInfo) => {
    const created = await request.post('/backend/api/services', {
      headers: ADMIN_HEADERS,
      data: {
        name: `e2e-wmts-caps-${Date.now()}`,
        type: 'WMTS',
        serviceURL: WMTS_KVP_URL,
        blocked: false,
        isProxied: false,
      },
    });
    expect(created.ok(), `create service: ${created.status()} ${await created.text()}`).toBeTruthy();
    const serviceId = idFromLocation(created.headers().location, 'services');
    createdResources.push({ collection: 'services', id: serviceId } satisfies CreatedResource);

    const styleResponses: number[] = [];
    const cartographies: number[] = [];
    page.on('response', (response) => {
      if (response.request().method() !== 'POST') return;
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
    await attachShot(page, testInfo, 'wmts-layers-before', '[role="tabpanel"] .ag-root');
    await confirmCapabilities(page, '#capabilitiesButton');

    const panel = page.getByRole('tabpanel');
    const row = panel.locator('.ag-row').filter({ hasText: 'E2E styled layer' });
    await expect(row.first()).toBeVisible({ timeout: 15_000 });
    await attachShot(page, testInfo, 'wmts-layers-after', '#capabilitiesButton');
    await row.first().locator('.ag-checkbox-input').check();
    await panel
      .locator('button')
      .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
      .first()
      .click();
    await page.getByTestId('form-save').click();

    await expect
      .poll(() => styleResponses.length, { timeout: 15_000, message: 'POST /api/cartography-styles' })
      .toBe(2);
    expect(styleResponses.every((status) => status >= 200 && status < 300), `statuses ${styleResponses}`).toBe(true);
    expect(cartographies).toHaveLength(1);

    const cartography = await request.get(`/backend/api/cartographies/${cartographies[0]}`, {
      headers: { 'X-SITMUN-Client': 'admin' },
    });
    expect(cartography.ok()).toBeTruthy();
    const layer = (await cartography.json()) as { name: string; description?: string; layers: string[] };
    expect(layer).toMatchObject({
      name: 'E2E styled layer',
      description: 'Red tiles by default, blue with alt',
      layers: ['styled'],
    });

    const styles = await storedStyles(request, cartographies[0]);
    expect(styles).toMatchObject([
      {
        name: 'alt',
        title: 'Alternative colours',
        description: 'Blue tiles',
        defaultStyle: false,
        legendURL: { format: 'image/png', onlineResource: `${urls.wmtsStub}/legend/alt.png` },
      },
      {
        name: 'default',
        title: 'Default colours',
        defaultStyle: true,
        legendURL: { format: 'image/png', onlineResource: `${urls.wmtsStub}/legend/default.png` },
      },
    ]);

    await page.goto(`/#/layers/${cartographies[0]}/layersForm`);
    await waitForFormReady(page, 'name');
    await page.getByRole('tab', { name: 'Styles', exact: true }).click();
    await expect(page.getByRole('tabpanel').locator('.ag-row').filter({ hasText: 'Default colours' })).toBeVisible();
    await attachShot(page, testInfo, 'wmts-layer-styles-after', '[role="tabpanel"] .ag-root');
  });
});
