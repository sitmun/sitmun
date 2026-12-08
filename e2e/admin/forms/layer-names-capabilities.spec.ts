import type { APIRequestContext } from '@playwright/test';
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

test('warns about layer names the WMS capabilities do not publish (#569)', async ({
  page,
  request,
  createdResources,
}) => {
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
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CAPABILITIES) })
      : route.continue(),
  );

  await page.goto(`/#/layers/${layerId}/layersForm`);
  await waitForFormReady(page, 'name');

  const warning = page.getByTestId('unpublished-layers-warning');
  await expect(warning).toBeVisible({ timeout: 15_000 });
  await expect(warning).toContainText('4');
  await expect(warning).not.toContainText('1');

  await control(page, 'joinedLayers').fill('1,2');
  await expect(warning).toBeHidden();
});
