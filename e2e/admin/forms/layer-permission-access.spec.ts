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

/** Links another role with read access, so the grid shows both levels. */
async function linkReadRole(request: APIRequestContext, permission: number): Promise<string> {
  const roles = await request.get('/backend/api/roles?size=50', { headers: ADMIN });
  expect(roles.ok()).toBeTruthy();
  const other = ((await roles.json()) as { _embedded: { roles: Array<{ id: number; name: string }> } })._embedded.roles.find(
    (role) => role.id !== ROLE_ID,
  );
  expect(other).toBeDefined();
  const linked = await request.post('/backend/api/cartography-group-roles', {
    headers: ADMIN_JSON,
    data: {
      permission: `/api/cartography-groups/${permission}`,
      role: `/api/roles/${other!.id}`,
      access: 'read',
    },
  });
  expect(linked.ok(), await linked.text()).toBeTruthy();
  return other!.name;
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
    const reader = await linkReadRole(request, permission);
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
      await expect(grid.locator('.ag-row', { hasText: reader }).locator('[col-id="access"]')).toHaveText('Read');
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
      const saved = page
        .locator('.mat-mdc-tab-body-active app-relation-grid .ag-row', { hasText: name })
        .locator('[col-id="access"]');
      await expect(saved).toHaveText('Read and write');

      // A saved link changes with a PATCH, which a browser sends with an Origin header.
      await saved.dblclick();
      await saved.locator('.ag-picker-field-wrapper').click();
      await page.locator('.ag-select-list .ag-list-item').filter({ hasText: /^Read$/ }).click();
      if ((await saved.locator('.ag-cell-editor').count()) > 0) {
        await page.keyboard.press('Enter');
      }
      await expect(saved).toHaveText('Read');
      const patched = page.waitForResponse(
        (response) => response.request().method() === 'PATCH' && response.url().endsWith(linkUrl.split('/backend')[1]),
      );
      await page.getByTestId('form-save').click();
      expect((await patched).status()).toBe(200);
      await expect
        .poll(
          async () => {
            const link = await request.get(linkUrl, { headers: ADMIN });
            return link.ok() ? ((await link.json()) as { access: string }).access : link.status();
          },
          { timeout: 15_000 },
        )
        .toBe('read');
    } finally {
      await request.delete(`/backend/api/cartography-groups/${permission}`, { headers: ADMIN });
    }
  });
});
