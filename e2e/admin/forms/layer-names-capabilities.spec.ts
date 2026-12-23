import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, type CreatedResource } from '../fixtures';
import { control, waitForFormReady } from '../helpers/form';

const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };

/** AMB-like tree (#502): group `4` has no `<Name>`, only its children `1` and `2` do. */
const CAPABILITIES = {
  success: true,
  type: 'OGC:WMS 1.3.0',
  asJson: {
    WMS_Capabilities: {
      version: '1.3.0',
      Service: { Title: 'E2E layer names' },
      Capability: {
        Layer: {
          Title: 'root',
          Layer: { Title: 'group 4', Layer: [{ Name: '1', Title: 'one' }, { Name: '2', Title: 'two' }] },
        },
      },
    },
  },
};

async function create(
  request: APIRequestContext,
  createdResources: CreatedResource[],
  collection: 'services' | 'cartographies',
  data: Record<string, unknown>,
): Promise<number> {
  const response = await request.post(`/backend/api/${collection}`, { headers: ADMIN_HEADERS, data });
  expect(response.ok(), `create ${collection}: ${response.status()} ${await response.text()}`).toBeTruthy();
  const id = Number(response.headers().location?.match(new RegExp(`/${collection}/(\\d+)`))?.[1]);
  createdResources.push({ collection, id });
  return id;
}

/** A WMS layer named `1,4`, and a capabilities helper that answers `status` with `body`. */
async function openLayer(
  page: Page,
  request: APIRequestContext,
  createdResources: CreatedResource[],
  status: number,
  body: unknown,
): Promise<void> {
  const serviceId = await create(request, createdResources, 'services', {
    name: `e2e-layer-names-${Date.now()}`,
    type: 'WMS',
    serviceURL: 'https://example.org/layer-names/wms',
    blocked: false,
    isProxied: false,
  });
  const layerId = await create(request, createdResources, 'cartographies', {
    name: `e2e-layer-names-${Date.now()}`,
    layers: ['1', '4'],
    queryableFeatureAvailable: false,
    queryableFeatureEnabled: false,
    blocked: false,
    service: `http://localhost/api/services/${serviceId}`,
  });
  await page.route('**/helpers/capabilities**', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
      : route.continue(),
  );
  const capabilities = page.waitForResponse((response) => response.url().includes('/helpers/capabilities'));
  await page.goto(`/#/layers/${layerId}/layersForm`);
  await waitForFormReady(page, 'name');
  await capabilities;
}

test('warns about layer names the WMS capabilities do not publish (#569)', async ({
  page,
  request,
  createdResources,
}) => {
  await openLayer(page, request, createdResources, 200, CAPABILITIES);

  const warning = page.getByTestId('unpublished-layers-warning');
  await expect(warning).toBeVisible({ timeout: 15_000 });
  await expect(warning).toContainText('4');
  await expect(warning).not.toContainText('1');

  await control(page, 'joinedLayers').fill('1,2');
  await expect(warning).toBeHidden();
});

test('a name with its workspace is not reported when the workspace service lists it without', async ({
  page,
  request,
  createdResources,
}, testInfo) => {
  await openLayer(page, request, createdResources, 200, CAPABILITIES);
  const warning = page.getByTestId('unpublished-layers-warning');
  await expect(warning).toContainText('4', { timeout: 15_000 });

  const names = control(page, 'joinedLayers');
  await names.fill('ws:1,2,ws:4');
  await expect(warning).toContainText('ws:4');
  const path = testInfo.outputPath('workspace-layer-name.png');
  await warning.scrollIntoViewIfNeeded();
  await page.screenshot({ path });
  await testInfo.attach('workspace-layer-name', { path, contentType: 'image/png' });
  await expect(warning).not.toContainText('ws:1');
});

test('an unreachable WMS gives no warning and no error message', async ({
  page,
  request,
  createdResources,
}) => {
  await openLayer(page, request, createdResources, 400, { asJson: null, asText: 'not a WMS' });

  // NotificationService groups errors over 500 ms before it shows them.
  await page.waitForTimeout(1_500);
  await expect(page.locator('mat-snack-bar-container')).toHaveCount(0);
  await expect(page.getByTestId('unpublished-layers-warning')).toHaveCount(0);
});
