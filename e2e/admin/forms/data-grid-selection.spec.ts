import { readFile } from 'node:fs/promises';

import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, type CreatedResource } from '../fixtures';
import { uniqueValue, waitForFormReady } from '../helpers/form';

const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin' };

async function create(
  request: APIRequestContext,
  createdResources: CreatedResource[],
  collection: CreatedResource['collection'],
  data: Record<string, unknown>,
): Promise<void> {
  const response = await request.post(`/backend/api/${collection}`, { headers: ADMIN_HEADERS, data });
  expect(response.status(), await response.text()).toBe(201);
  const body = (await response.json()) as { id: number };
  createdResources.push({ collection, id: body.id });
}

async function searchList(page: Page, route: string, text: string): Promise<Locator> {
  await page.goto(route);
  const search = page.getByLabel(/Search|Buscar|Cercar|Rechercher/i);
  await search.waitFor({ state: 'visible', timeout: 15_000 });
  await search.click();
  await search.fill('');
  await search.pressSequentially(text, { delay: 30 });
  const grid = page.locator('app-data-grid ag-grid-angular').first();
  await expect(grid.locator('.ag-overlay-loading-wrapper')).toBeHidden({ timeout: 15_000 });
  return grid;
}

function rowOf(grid: Locator, text: string): Locator {
  return grid.locator('.ag-center-cols-container .ag-row').filter({ hasText: text });
}

async function checkboxOf(grid: Locator, text: string): Promise<Locator> {
  const row = rowOf(grid, text);
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  const index = await row.getAttribute('row-index');
  return grid.locator(`.ag-row[row-index="${index}"] .ag-cell[aria-colindex="1"] input[type="checkbox"]`);
}

function selectionHeader(grid: Locator): Locator {
  return grid.locator('.ag-header-row-column .ag-header-cell[aria-colindex="1"]');
}

function deleteButton(page: Page): Locator {
  return page
    .locator('mat-toolbar button')
    .filter({ has: page.locator('mat-icon', { hasText: /^\s*delete\s*$/ }) })
    .first();
}

test.describe('Data grid row selection', () => {
  test('list grid selects rows only through the first-column checkbox', async ({
    page,
    request,
    createdResources,
  }) => {
    const tag = uniqueValue('e2e-sel-role');
    const first = `${tag}-a`;
    const second = `${tag}-b`;
    for (const name of [first, second]) {
      await create(request, createdResources, 'roles', { name });
    }

    const grid = await searchList(page, '/#/role', tag);
    await expect(grid.locator('.ag-center-cols-container .ag-row')).toHaveCount(2, { timeout: 30_000 });
    await expect(selectionHeader(grid)).toHaveText('');
    await expect(selectionHeader(grid).locator('input[type="checkbox"]')).toBeHidden();
    const firstCheckbox = await checkboxOf(grid, first);
    const secondCheckbox = await checkboxOf(grid, second);
    await expect(firstCheckbox).toBeVisible();
    await expect(secondCheckbox).toBeVisible();
    await expect(deleteButton(page)).toBeDisabled();

    const nameCell = rowOf(grid, first).locator('.ag-cell[aria-colindex="2"]');
    const box = await nameCell.boundingBox();
    await nameCell.click({ position: { x: box!.width - 8, y: box!.height / 2 } });
    await expect(page).toHaveURL(/#\/role$/);
    await expect(firstCheckbox).not.toBeChecked();
    await expect(deleteButton(page)).toBeDisabled();

    await firstCheckbox.click();
    await secondCheckbox.click();
    await expect(firstCheckbox).toBeChecked();
    await expect(secondCheckbox).toBeChecked();
    await expect(deleteButton(page)).toBeEnabled();

    await firstCheckbox.click();
    await expect(secondCheckbox).toBeChecked();
    await expect(deleteButton(page)).toBeEnabled();
    await secondCheckbox.click();
    await expect(deleteButton(page)).toBeDisabled();
  });

  test('user list offers no checkbox for built-in users', async ({ page, request, createdResources }) => {
    const username = uniqueValue('e2e-sel-user');
    await create(request, createdResources, 'users', {
      username,
      password: uniqueValue('Pw1!'),
      administrator: false,
      blocked: false,
      firstName: 'Sel',
      lastName: 'Grid',
      email: `${username.slice(0, 20)}@ex.com`,
    });

    let grid = await searchList(page, '/#/user', username);
    const checkbox = await checkboxOf(grid, username);
    await expect(checkbox).toBeVisible();
    await checkbox.click();
    await expect(checkbox).toBeChecked();
    await expect(deleteButton(page)).toBeEnabled();
    await checkbox.click();
    await expect(deleteButton(page)).toBeDisabled();

    for (const builtIn of ['admin', 'public']) {
      grid = await searchList(page, '/#/user', builtIn);
      const row = rowOf(grid, builtIn).filter({ has: page.getByRole('link', { name: builtIn, exact: true }) });
      await expect(row).toHaveCount(1, { timeout: 30_000 });
      await expect(row.locator('.ag-cell[aria-colindex="1"]')).toBeVisible();
      await expect(row.locator('.ag-cell[aria-colindex="1"] input[type="checkbox"]')).toBeHidden();
      await expect(deleteButton(page)).toBeDisabled();
    }
  });

  test('configuration parameters protect language.default; the infinite grid hides the header checkbox', async ({
    page,
    request,
    createdResources,
  }) => {
    const name = uniqueValue('e2e.sel.param');
    await create(request, createdResources, 'configuration-parameters', { name, value: 'x' });

    let grid = await searchList(page, '/#/configurationParameter', name);
    await expect(selectionHeader(grid).locator('input[type="checkbox"]')).toBeHidden();
    const checkbox = await checkboxOf(grid, name);
    await expect(checkbox).toBeVisible();
    await expect(deleteButton(page)).toBeDisabled();
    await checkbox.click();
    await expect(deleteButton(page)).toBeEnabled();
    await checkbox.click();
    await expect(deleteButton(page)).toBeDisabled();

    grid = await searchList(page, '/#/configurationParameter', 'language.default');
    const row = rowOf(grid, 'language.default');
    await expect(row).toHaveCount(1, { timeout: 30_000 });
    await expect(row.locator('.ag-cell[aria-colindex="1"] input[type="checkbox"]')).toBeHidden();
    await expect(deleteButton(page)).toBeDisabled();
  });

  test('relation dialog grid selects all rows from the header checkbox', async ({ page }) => {
    await page.goto('/#/user/1/userForm');
    await waitForFormReady(page, 'username');
    await page.getByRole('tab', { name: /Roles per Territory|Roles por Territorio/i }).click();
    await page
      .getByRole('tabpanel')
      .locator('button')
      .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
      .first()
      .click();

    const grid = page.locator('mat-dialog-container ag-grid-angular').first();
    await expect(grid.getByRole('gridcell', { name: 'Role 1', exact: true })).toBeVisible();
    const rows = grid.locator('.ag-center-cols-container .ag-row');
    const rowCheckboxes = rows.locator('.ag-cell[aria-colindex="1"] input[type="checkbox"]');
    await expect(rowCheckboxes).toHaveCount(await rows.count());
    const header = selectionHeader(grid).locator('input[type="checkbox"]');
    await expect(header).toBeVisible();

    await grid.getByRole('gridcell', { name: 'Role 1', exact: true }).click();
    await expect(grid.locator('.ag-row-selected')).toHaveCount(0);

    await header.click();
    await expect(grid.locator('.ag-center-cols-container .ag-row-selected')).toHaveCount(await rows.count());
    await header.click();
    await expect(grid.locator('.ag-row-selected')).toHaveCount(0);

    await page.keyboard.press('Escape');
  });

  test('relation grid exports the selected rows with the visible column headers', async ({ page }) => {
    await page.goto('/#/user/1/userForm');
    await waitForFormReady(page, 'username');
    await page.getByRole('tab', { name: /Roles per Territory|Roles por Territorio/i }).click();
    const panel = page.getByRole('tabpanel');
    const grid = panel.locator('ag-grid-angular').first();
    const firstCheckbox = grid.locator('.ag-center-cols-container .ag-row[row-index="0"] .ag-cell[aria-colindex="1"] input[type="checkbox"]');
    await firstCheckbox.click();
    await expect(firstCheckbox).toBeChecked();

    const headers = (await grid.locator('.ag-header-row-column .ag-header-cell-text').allInnerTexts())
      .map((text) => text.trim())
      .filter(Boolean);
    const downloadPromise = page.waitForEvent('download');
    await panel
      .locator('button')
      .filter({ has: page.locator('mat-icon', { hasText: /^\s*file_download\s*$/ }) })
      .first()
      .click();
    const download = await downloadPromise;
    const csv = await readFile((await download.path())!, 'utf8');
    const lines = csv.split(/\r?\n/).filter(Boolean);
    expect(lines[0]).toBe(`\uFEFF${headers.map((header) => `"${header}"`).join(',')}`);
    expect(lines).toHaveLength(2);
  });
});

