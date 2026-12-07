import type { APIRequestContext, Locator, Page, TestInfo } from '@playwright/test';
import { test, expect } from '../fixtures';
import { uniqueValue } from '../helpers/form';
import { openLiteralTranslations } from '../helpers/literal-csv';

// List grids open without AG Grid console warnings, and link columns render as links.
// Screenshots of each grid are attached so a run can be compared with an earlier one.

const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin' };

async function post(request: APIRequestContext, collection: string, data: object): Promise<number> {
  const response = await request.post(`/backend/api/${collection}`, { headers: ADMIN_HEADERS, data });
  expect(response.ok(), `POST ${collection}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return ((await response.json()) as { id: number }).id;
}

function collectGridWarnings(page: Page): string[] {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.text().startsWith('AG Grid:')) {
      warnings.push(message.text());
    }
  });
  return warnings;
}

async function searchList(page: Page, route: string, text: string): Promise<Locator> {
  await page.goto(route);
  const search = page.getByLabel(/Search|Buscar|Cercar|Rechercher/i);
  await search.waitFor({ state: 'visible', timeout: 15_000 });
  await search.fill(text);
  const grid = page.locator('app-data-grid ag-grid-angular').first();
  await expect(grid.locator('.ag-center-cols-container .ag-row').filter({ hasText: text })).toHaveCount(1, {
    timeout: 30_000,
  });
  return grid;
}

async function attachGrid(grid: Locator, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await grid.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test.describe('Data grid console', () => {
  test('service, role, template and literal lists log no AG Grid warning and keep their layout', async ({
    page,
    request,
    createdResources,
  }, testInfo) => {
    test.setTimeout(90_000);
    const warnings = collectGridWarnings(page);

    const serviceName = uniqueValue('e2e-grid-svc');
    const serviceURL = `https://example.org/${serviceName}/wms`;
    const serviceId = await post(request, 'services', {
      name: serviceName,
      type: 'WMS',
      serviceURL,
      blocked: false,
      isProxied: false,
    });
    createdResources.push({ collection: 'services', id: serviceId });
    const roleName = uniqueValue('e2e-grid-role');
    createdResources.push({ collection: 'roles', id: await post(request, 'roles', { name: roleName }) });

    const services = await searchList(page, '/#/service', serviceName);
    await attachGrid(services, testInfo, 'service-list');
    const row = services.locator('.ag-center-cols-container .ag-row').filter({ hasText: serviceName });
    await expect.soft(row.locator(`a[href="${serviceURL}"]`)).toHaveAttribute('target', '_blank');

    await page.goto('/#/role');
    const healthRequest = page.waitForResponse((r) => /\/api\/services\?.*health=unchecked/.test(r.url()));
    await page.goto('/#/service?health=unchecked');
    await healthRequest;
    const filtered = page.locator('app-data-grid ag-grid-angular').first();
    await expect(filtered.locator('.ag-loading')).toHaveCount(0, { timeout: 30_000 });
    await attachGrid(filtered, testInfo, 'service-list-health-filter');
    await expect.soft(filtered.locator('.ag-header-cell.ag-header-cell-filtered')).toHaveCount(1);

    const roles = await searchList(page, '/#/role', roleName);
    await attachGrid(roles, testInfo, 'role-list');
    await expect.soft(roles.locator('.ag-header-select-all:not(.ag-hidden)')).toHaveCount(0);

    await page.goto('/#/tasksTemplate');
    const templates = page.locator('app-data-grid ag-grid-angular').first();
    await expect(templates.locator('.ag-header-row-column')).toBeVisible({ timeout: 30_000 });
    await attachGrid(templates, testInfo, 'template-task-list');
    await expect.soft(templates.locator('.ag-header-select-all:not(.ag-hidden)')).toHaveCount(0);

    await openLiteralTranslations(page);
    const literals = page.locator('.literal-translations-grid');
    await expect(literals.locator('.ag-header-row-column')).toBeVisible({ timeout: 30_000 });
    await attachGrid(literals, testInfo, 'literal-translation-list');
    await expect.soft(literals.locator('.ag-header-select-all:not(.ag-hidden)')).toHaveCount(0);

    expect.soft(warnings).toEqual([]);
  });
});
