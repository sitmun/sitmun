import { expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';

import { test } from '../fixtures';
import { gotoFormRoute, waitForFormReady } from '../helpers/form';

const ADMIN = { 'X-SITMUN-Client': 'admin' };
const ADMIN_JSON = { ...ADMIN, 'Content-Type': 'application/json' };
const ROLES_TAB = /^(Roles|Rols|Rôles|Ròtles)$/i;
const ROLE_ID = 10001;

async function createPermission(request: APIRequestContext): Promise<number> {
  const created = await request.post('/backend/api/cartography-groups', {
    headers: ADMIN_JSON,
    data: { name: `E2E access ${Date.now()}`, type: 'C' },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  return Number((created.headers().location ?? '').match(/\/cartography-groups\/(\d+)/)?.[1]);
}

async function roleName(request: APIRequestContext): Promise<string> {
  const response = await request.get(`/backend/api/roles/${ROLE_ID}`, { headers: ADMIN });
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { name: string }).name;
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.locator('.mat-mdc-tab-body-active app-relation-grid').screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test.describe('Layer permission access level', () => {
  test('a role on a layer permission reads by default and can be set to read and write', async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(90_000);
    const permission = await createPermission(request);
    const name = await roleName(request);
    try {
      await gotoFormRoute(page, `/#/layersPermits/${permission}/layersPermitsForm`, 'name');
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: ROLES_TAB }).click();
      const grid = page.locator('.mat-mdc-tab-body-active app-relation-grid');
      await expect(grid).toBeVisible({ timeout: 15_000 });
      await grid
        .locator('button')
        .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
        .click();
      const dialog = page.locator('mat-dialog-container');
      await dialog.locator('input').first().fill(name);
      await dialog.locator('input').first().dispatchEvent('keyup');
      await dialog.locator('.ag-center-cols-container .ag-row', { hasText: name }).first().locator('input.ag-checkbox-input').click();
      await dialog
        .locator('button')
        .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
        .click();
      await expect(dialog).toBeHidden({ timeout: 15_000 });
      const row = grid.locator('.ag-center-cols-container .ag-row', { hasText: name });
      await expect(row).toBeVisible();
      await shot(page, testInfo, 'permission-access-before');

      await expect(grid.locator('.ag-header-cell-text', { hasText: /^Access$/ })).toBeVisible();
      const access = row.locator('[col-id="access"]');
      await expect(access).toHaveText('Read');
      await access.dblclick();
      await access.locator('.ag-picker-field-wrapper').click();
      await page.locator('.ag-select-list .ag-list-item', { hasText: 'Read and write' }).click();
      if ((await access.locator('.ag-cell-editor').count()) > 0) {
        await page.keyboard.press('Enter');
      }
      await expect(access).toHaveText('Read and write');
      await shot(page, testInfo, 'permission-access-after');

      await page.getByTestId('form-save').click();
      await expect(page.getByTestId('form-save')).toBeDisabled({ timeout: 30_000 });
      // The save button disables before the link request finishes.
      const linkUrl = `/backend/api/cartography-group-roles/${permission}-${ROLE_ID}`;
      await expect
        .poll(
          async () => {
            const link = await request.get(linkUrl, { headers: ADMIN });
            return link.ok() ? ((await link.json()) as { access: string }).access : link.status();
          },
          { timeout: 15_000 },
        )
        .toBe('readWrite');

      await page.reload();
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: ROLES_TAB }).click();
      await expect(
        page.locator('.mat-mdc-tab-body-active app-relation-grid .ag-row', { hasText: name }).locator('[col-id="access"]'),
      ).toHaveText('Read and write');
    } finally {
      await request.delete(`/backend/api/cartography-groups/${permission}`, { headers: ADMIN });
    }
  });
});
