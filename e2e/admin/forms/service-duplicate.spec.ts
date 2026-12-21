import type { APIRequestContext } from '@playwright/test';
import { expect, test } from '../fixtures';
import { dismissBlockingOverlays, waitForFormReady } from '../helpers/form';

const ADMIN = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
const API = 'http://localhost/api';

type Parameter = { id: number; name: string; type: string; value?: string; use: string; rule: string };

async function post(request: APIRequestContext, path: string, data: unknown): Promise<number> {
  const response = await request.post(`/backend/api/${path}`, { headers: ADMIN, data });
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return Number(response.headers().location?.match(new RegExp(`/${path}/(\\d+)`))?.[1]);
}

async function related<T>(request: APIRequestContext, serviceId: number, relation: string): Promise<T[]> {
  const response = await request.get(`/backend/api/services/${serviceId}/${relation}`, { headers: ADMIN });
  expect(response.ok(), `${relation}: ${response.status()}`).toBeTruthy();
  const body = (await response.json()) as { _embedded?: Record<string, T[]> };
  return Object.values(body._embedded ?? {}).flat();
}

const comparable = (rows: Parameter[]) =>
  rows.map(({ name, type, value, use, rule }) => ({ name, type, value, use, rule }))
    .sort((a, b) => a.name.localeCompare(b.name));

test.describe('Service duplicate (#682)', () => {
  test('the copy keeps the parameters and not the layers; the original keeps its own', async ({
    page,
    request,
    createdResources,
  }) => {
    const name = `e2e-682-${Date.now()}`;
    const sourceId = await post(request, 'services', {
      name, type: 'WMS', serviceURL: 'https://example.org/e2e-682/wms', blocked: false, isProxied: true,
    });
    createdResources.push({ collection: 'services', id: sourceId });
    for (const [parameter, value] of [['FORMAT', 'image/png'], ['TRANSPARENT', 'true']]) {
      await post(request, 'service-parameters', {
        name: parameter, value, type: 'WMS', use: 'REQUEST', rule: 'FIXED', service: `${API}/services/${sourceId}`,
      });
    }
    const layerId = await post(request, 'cartographies', {
      name: `${name}-layer`, layers: ['e2e_682'], queryableFeatureAvailable: false, queryableFeatureEnabled: false,
      useAllStyles: false, blocked: false, service: `${API}/services/${sourceId}`,
    });
    createdResources.push({ collection: 'cartographies', id: layerId });
    const sourceParameters = await related<Parameter>(request, sourceId, 'parameters');
    expect(sourceParameters).toHaveLength(2);

    await page.goto(`/#/service/-1/serviceForm/${sourceId}`);
    await waitForFormReady(page, 'name');
    await expect(page.locator('[formControlName="name"]')).toHaveValue(`copy_${name}`);
    await page.getByRole('tab', { name: 'Service parameters', exact: true }).click();
    const grid = page.locator('app-relation-grid').filter({ hasText: 'Who sets it' });
    await expect(grid.locator('.ag-center-cols-container .ag-row')).toHaveCount(2, { timeout: 15_000 });
    await page.screenshot({ path: test.info().outputPath('682-duplicate-parameters.png') });

    const created = page.waitForResponse(
      (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/backend/api/services',
    );
    await dismissBlockingOverlays(page);
    await page.getByTestId('form-save').click();
    const response = await created;
    expect(response.ok(), await response.text()).toBeTruthy();
    const copyId = ((await response.json()) as { id: number }).id;
    createdResources.push({ collection: 'services', id: copyId });
    expect(copyId).not.toBe(sourceId);
    // Save turns off once the service exists; its parameter rows are posted after that.
    await expect.poll(async () => comparable(await related<Parameter>(request, copyId, 'parameters')), { timeout: 15_000 })
      .toEqual(comparable(sourceParameters));
    const copyParameters = await related<Parameter>(request, copyId, 'parameters');
    expect(copyParameters.map((row) => row.id)).not.toContain(sourceParameters[0].id);
    expect(copyParameters.map((row) => row.id)).not.toContain(sourceParameters[1].id);
    expect(await related(request, copyId, 'layers')).toHaveLength(0);

    const sourceAfter = await related<Parameter>(request, sourceId, 'parameters');
    expect(sourceAfter.map((row) => row.id).sort()).toEqual(sourceParameters.map((row) => row.id).sort());
    expect(comparable(sourceAfter)).toEqual(comparable(sourceParameters));
    expect(await related(request, sourceId, 'layers')).toHaveLength(1);
  });
});
