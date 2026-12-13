import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { dismissBlockingOverlays, waitForFormReady } from '../helpers/form';

const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };

type StoredRow = { name: string; type: string; use: string; rule: string; value?: string; allowed?: string };

async function createWmsService(
  request: APIRequestContext,
  createdResources: { collection: 'services'; id: number }[],
  type = 'WMS',
  isProxied = true,
): Promise<number> {
  const created = await request.post('/backend/api/services', {
    headers: ADMIN_HEADERS,
    data: {
      name: `e2e-parameter-rules-${Date.now()}`,
      type,
      serviceURL: `https://example.org/e2e-parameter-rules/${type.toLowerCase()}`,
      blocked: false,
      isProxied,
    },
  });
  expect(created.ok(), `create service: ${created.status()} ${await created.text()}`).toBeTruthy();
  const id = Number(created.headers().location?.match(/\/services\/(\d+)/)?.[1]);
  expect(id, 'service id').toBeGreaterThan(0);
  createdResources.push({ collection: 'services', id });
  return id;
}

async function openParameterDialog(page: Page, serviceId: number): Promise<Locator> {
  await page.goto(`/#/service/${serviceId}/serviceForm`);
  await waitForFormReady(page, 'name');
  await page.getByRole('tab', { name: 'Service parameters', exact: true }).click();
  const grid = page.locator('app-relation-grid').filter({ hasText: 'Who sets it' });
  await expect(grid).toBeVisible({ timeout: 15_000 });
  await dismissBlockingOverlays(page);
  await grid
    .locator('button')
    .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
    .first()
    .click();
  const dialog = page
    .locator('mat-dialog-container')
    .filter({ has: page.locator('[formControlName="rule"]') })
    .last();
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(dialog).not.toHaveClass(/mdc-dialog--opening/);
  return dialog;
}

async function choose(page: Page, dialog: Locator, control: string, option: string): Promise<void> {
  await dialog.locator(`[formControlName="${control}"]`).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function storedRows(
  request: APIRequestContext,
  serviceId: number,
): Promise<StoredRow[]> {
  const response = await request.get(`/backend/api/services/${serviceId}/parameters`, {
    headers: ADMIN_HEADERS,
  });
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as { _embedded?: Record<string, StoredRow[]> };
  return Object.values(body._embedded ?? {}).flat();
}

test.describe('Service parameter rules', () => {
  test('a new parameter stores who sets it and the client values allowed', async ({
    page,
    request,
    createdResources,
  }) => {
    const serviceId = await createWmsService(request, createdResources);
    const dialog = await openParameterDialog(page, serviceId);

    await dialog.locator('[formControlName="name"]').fill('ENV');
    await choose(page, dialog, 'type', 'GetMap');
    await choose(page, dialog, 'use', 'Request');
    await choose(page, dialog, 'rule', 'Admin default, client may change');
    await dialog.locator('[formControlName="value"]').fill('color:default');
    await choose(page, dialog, 'allowedKind', 'One of');
    await dialog.locator('[formControlName="allowedValues"]').fill('color:default, color:grey');
    await dialog
      .locator('mat-dialog-actions button')
      .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
      .click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const grid = page.locator('app-relation-grid').filter({ hasText: 'Who sets it' });
    await expect(grid).toContainText('Admin default, client may change');
    await expect(grid).toContainText('One of: color:default, color:grey');

    await dismissBlockingOverlays(page);
    await page.getByTestId('form-save').click();
    await expect(page.getByTestId('form-save')).toBeDisabled({ timeout: 30_000 });

    await expect
      .poll(async () => (await storedRows(request, serviceId)).find((row) => row.name === 'ENV'), {
        timeout: 15_000,
      })
      .toMatchObject({ type: 'GETMAP', use: 'REQUEST', rule: 'DEFAULT', value: 'color:default' });
    const env = (await storedRows(request, serviceId)).find((row) => row.name === 'ENV');
    expect(JSON.parse(env?.allowed ?? 'null')).toEqual({
      type: 'enum',
      values: [{ value: 'color:default' }, { value: 'color:grey' }],
    });
  });

  test('a STYLES row is stored and warned as an override of the layer style settings', async ({
    page,
    request,
    createdResources,
  }) => {
    const serviceId = await createWmsService(request, createdResources);
    const dialog = await openParameterDialog(page, serviceId);
    const warning = "Overrides the layer's style settings";

    await dialog.locator('[formControlName="name"]').fill('ENV');
    await expect(dialog).not.toContainText(warning);
    await dialog.locator('[formControlName="name"]').fill('STYLES');
    await expect(dialog).toContainText(warning);
    await choose(page, dialog, 'type', 'GetMap');
    await dialog.locator('[formControlName="value"]').fill('custom');
    await dialog
      .locator('mat-dialog-actions button')
      .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
      .click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const grid = page.locator('app-relation-grid').filter({ hasText: 'Who sets it' });
    await expect(grid.locator(`.ag-cell.parameter-override [title^="${warning}"]`)).toHaveText('STYLES ⚠');

    await dismissBlockingOverlays(page);
    await page.getByTestId('form-save').click();
    await expect(page.getByTestId('form-save')).toBeDisabled({ timeout: 30_000 });
    await expect
      .poll(async () => (await storedRows(request, serviceId)).find((row) => row.name === 'STYLES'), {
        timeout: 15_000,
      })
      .toMatchObject({ type: 'GETMAP', use: 'REQUEST', rule: 'FIXED', value: 'custom' });
  });

  test('a FILTER row may be narrowed by admin, and a CQL_FILTER row may not', async ({
    page,
    request,
    createdResources,
  }) => {
    const serviceId = await createWmsService(request, createdResources, 'WFS');
    const dialog = await openParameterDialog(page, serviceId);
    const narrowed = 'Narrowed by admin';

    await dialog.locator('[formControlName="name"]').fill('CQL_FILTER');
    await dialog.locator('[formControlName="rule"]').click();
    await page.getByRole('option').first().waitFor({ state: 'visible', timeout: 15_000 });
    await expect(page.getByRole('option', { name: narrowed, exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await dialog.locator('[formControlName="name"]').fill('FILTER');
    await dialog.locator('[formControlName="type"]').click();
    await page.getByRole('option').first().click();
    await choose(page, dialog, 'rule', narrowed);
    await dialog
      .locator('[formControlName="value"]')
      .fill('<Filter xmlns="http://www.opengis.net/fes/2.0"><PropertyIsEqualTo><ValueReference>muni</ValueReference><Literal>1</Literal></PropertyIsEqualTo></Filter>');
    await expect(dialog).toContainText("joins this filter to the client's FILTER with And");
    await dialog.screenshot({ path: test.info().outputPath('parameter-rule-narrow.png') });
    await dialog
      .locator('mat-dialog-actions button')
      .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
      .click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    await dismissBlockingOverlays(page);
    await page.getByTestId('form-save').click();
    await expect(page.getByTestId('form-save')).toBeDisabled({ timeout: 30_000 });
    await expect
      .poll(async () => (await storedRows(request, serviceId)).find((row) => row.name === 'FILTER'), {
        timeout: 15_000,
      })
      .toMatchObject({ use: 'REQUEST', rule: 'NARROW' });
  });

  test('an ENV row narrowed by admin stores its pairs and the keys clients may add', async ({
    page,
    request,
    createdResources,
  }) => {
    const serviceId = await createWmsService(request, createdResources);
    const dialog = await openParameterDialog(page, serviceId);

    await dialog.locator('[formControlName="name"]').fill('ENV');
    await choose(page, dialog, 'type', 'GetMap');
    await choose(page, dialog, 'use', 'Request');
    await choose(page, dialog, 'rule', 'Narrowed by admin');
    await dialog.locator('[formControlName="value"]').fill('muni:#{TERR_COD}');
    await expect(dialog).toContainText('adds the client\'s pairs only for the keys in Client values allowed');
    await choose(page, dialog, 'allowedKind', 'One of');
    await dialog.locator('[formControlName="allowedValues"]').fill('color, size');
    await dialog.screenshot({ path: test.info().outputPath('parameter-rule-narrow-env.png') });
    await dialog
      .locator('mat-dialog-actions button')
      .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
      .click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const grid = page.locator('app-relation-grid').filter({ hasText: 'Who sets it' });
    await expect(grid).toContainText('One of: color, size');
    await dismissBlockingOverlays(page);
    await page.getByTestId('form-save').click();
    await expect(page.getByTestId('form-save')).toBeDisabled({ timeout: 30_000 });
    await expect
      .poll(async () => (await storedRows(request, serviceId)).find((row) => row.name === 'ENV'), {
        timeout: 15_000,
      })
      .toMatchObject({ type: 'GETMAP', use: 'REQUEST', rule: 'NARROW', value: 'muni:#{TERR_COD}' });
    const env = (await storedRows(request, serviceId)).find((row) => row.name === 'ENV');
    expect(JSON.parse(env?.allowed ?? 'null')).toEqual({
      type: 'enum',
      values: [{ value: 'color' }, { value: 'size' }],
    });
  });

  test('a value longer than 250 characters is stored whole, and one over 4000 is refused in the editor', async ({
    page,
    request,
    createdResources,
  }) => {
    const serviceId = await createWmsService(request, createdResources);
    const dialog = await openParameterDialog(page, serviceId);
    const value = dialog.locator('[formControlName="value"]');
    const long = `color:${'a'.repeat(294)}`;

    await dialog.locator('[formControlName="name"]').fill('ENV');
    await choose(page, dialog, 'type', 'GetMap');
    await value.fill('x'.repeat(4001));
    await value.blur();
    await expect(dialog).toContainText('At most 4000 characters');
    await expect(dialog.locator('mat-error').locator('..')).toHaveCSS('opacity', '1');
    await dialog.screenshot({ path: test.info().outputPath('parameter-value-too-long.png') });

    await value.fill(long);
    await expect(dialog).toContainText('300/4000');
    await expect(dialog).not.toContainText('At most 4000 characters');
    await dialog
      .locator('mat-dialog-actions button')
      .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
      .click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await dismissBlockingOverlays(page);
    await page.getByTestId('form-save').click();
    await expect(page.getByTestId('form-save')).toBeDisabled({ timeout: 30_000 });
    await expect
      .poll(async () => (await storedRows(request, serviceId)).find((row) => row.name === 'ENV')?.value, {
        timeout: 15_000,
      })
      .toBe(long);
  });

  test('a service that is not proxied refuses an ENV row and still saves a TRANSPARENT row', async ({
    page,
    request,
    createdResources,
  }) => {
    const serviceId = await createWmsService(request, createdResources, 'WMS', false);
    const addRow = async (name: string, value: string) => {
      const dialog = await openParameterDialog(page, serviceId);
      await dialog.locator('[formControlName="name"]').fill(name);
      await choose(page, dialog, 'type', 'GetMap');
      await dialog.locator('[formControlName="value"]').fill(value);
      await dialog
        .locator('mat-dialog-actions button')
        .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
        .click();
      await expect(dialog).toBeHidden({ timeout: 15_000 });
      await dismissBlockingOverlays(page);
      await page.getByTestId('form-save').click();
    };

    const refused = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/backend/api/service-parameters',
    );
    await addRow('ENV', 'key:#{TERR_COD}');
    expect((await refused).status()).toBe(422);
    const message = page.locator('mat-snack-bar-container').first();
    await expect(message).toContainText(
      'ENV needs a proxied service. Turn proxy on for the service, or remove the parameter.',
    );
    await expect(message).not.toContainText('database constraints');
    await expect(message).not.toHaveClass(/mat-snack-bar-container-animating/);
    await page.screenshot({ path: test.info().outputPath('parameter-needs-proxy.png') });
    expect((await storedRows(request, serviceId)).map((row) => row.name)).not.toContain('ENV');

    await page.goto('about:blank');
    await addRow('TRANSPARENT', 'true');
    await expect
      .poll(async () => (await storedRows(request, serviceId)).map((row) => row.name), { timeout: 15_000 })
      .toContain('TRANSPARENT');
  });

  test('a WMS service offers no OLPARAM or VARY type', async ({ page, request, createdResources }) => {
    const serviceId = await createWmsService(request, createdResources);
    const dialog = await openParameterDialog(page, serviceId);
    await dialog.locator('[formControlName="type"]').click();
    const options = page.getByRole('option');
    await options.first().waitFor({ state: 'visible', timeout: 15_000 });
    expect(await options.count()).toBe(3);
  });
});
