import type { Page, TestInfo } from '@playwright/test';
import { v4 as uuidv4 } from 'uuid';
import { test, expect } from '../fixtures';
import {
  control,
  gotoCreateForm,
  saveAndCaptureId,
  saveUpdate,
  touchAndClear,
  uniqueValue,
  waitForFormReady,
} from '../helpers/form';

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.locator('.mat-mdc-tab-body-active app-relation-grid').screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test.describe('User form', () => {
  test('keeps save enabled when username is cleared', async ({ page }) => {
    await gotoCreateForm(page, '/#/user/-1/userForm', 'username');
    await touchAndClear(page, 'username');
    await expect(page.getByTestId('form-save')).toBeEnabled();
  });

  test('creates and updates a user', async ({ page, createdResources }) => {
    const username = uniqueValue('e2euser').replace(/-/g, '').slice(0, 50);
    const firstName = uniqueValue('e2e-fn');

    await gotoCreateForm(page, '/#/user/-1/userForm', 'username');
    await control(page, 'username').fill(username);

    const id = await saveAndCaptureId(page, 'users');
    createdResources.push({ collection: 'users', id });

    await page.goto(`/#/user/${id}/userForm`);
    await waitForFormReady(page, 'username');
    await expect(control(page, 'username')).toHaveValue(username);

    await control(page, 'firstName').fill(firstName);
    await saveUpdate(page, 'users', id);

    await page.reload();
    await waitForFormReady(page, 'username');
    await expect(control(page, 'firstName')).toHaveValue(firstName);
  });

  test('keeps create password after password field refocus (#260)', async ({
    page,
    request,
    createdResources,
  }) => {
    const username = uniqueValue('e2epw').replace(/-/g, '').slice(0, 50);
    const password = `Pw-${uuidv4().slice(0, 12)}`;

    await gotoCreateForm(page, '/#/user/-1/userForm', 'username');
    await control(page, 'username').fill(username);

    const passwordField = control(page, 'newPassword');
    await passwordField.fill(password);
    await passwordField.blur();
    await passwordField.focus();
    await passwordField.blur();

    const postPromise = page.waitForResponse((response) => {
      try {
        const pathname = new URL(response.url()).pathname;
        return response.request().method() === 'POST' && pathname === '/backend/api/users';
      } catch {
        return false;
      }
    });

    await page.getByTestId('form-save').click();
    const postResponse = await postPromise;
    const postText = await postResponse.text();
    expect(
      postResponse.ok(),
      `POST /backend/api/users failed: ${postResponse.status()} ${postText}`,
    ).toBeTruthy();

    const postPayload = JSON.parse(postResponse.request().postData() ?? '{}') as {
      password?: string;
    };
    expect(postPayload.password, `create payload missing password: ${postResponse.request().postData()}`).toBe(
      password,
    );

    const created = JSON.parse(postText) as { id?: number };
    expect(typeof created.id, `POST body missing numeric id: ${postText}`).toBe('number');
    const id = created.id as number;
    createdResources.push({ collection: 'users', id });

    const getUser = await request.get(`/backend/api/users/${id}`, {
      headers: { 'X-SITMUN-Client': 'admin' },
    });
    expect(getUser.ok(), `GET user failed: ${getUser.status()}`).toBeTruthy();
    const userBody = (await getUser.json()) as { passwordSet?: boolean };
    expect(userBody.passwordSet).toBe(true);

    const login = await request.post('/backend/api/authenticate', {
      data: { username, password },
    });
    expect(login.ok(), `authenticate failed: ${login.status()} ${await login.text()}`).toBeTruthy();
  });

  // Test data: admin (user 1) has assignments 10000-10002, sharing ids with roles 10001 and 10002.
  test('add-roles dialog lists roles whose id matches an assignment id (#386)', async ({ page }) => {
    await page.goto('/#/user/1/userForm');
    await waitForFormReady(page, 'username');
    await page.getByRole('tab', { name: /Roles per Territory|Roles por Territorio/i }).click();

    const panel = page.getByRole('tabpanel');
    await panel
      .locator('button')
      .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
      .first()
      .click();

    const roles = page.locator('mat-dialog-container ag-grid-angular').first();
    await expect(roles.getByRole('gridcell', { name: 'Role 1', exact: true })).toBeVisible();
    await expect(roles.getByRole('gridcell', { name: 'Role 2', exact: true })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);
  });

  // Test data: admin (user 1) has Role 1 on Provincia A (Comarca), Municipio B (Island Council (Canary))
  // and Otro C (Island Council (Balearic)).
  test('roles by territory list the territory type (#625)', async ({ page }, testInfo) => {
    await page.goto('/#/user/1/userForm');
    await waitForFormReady(page, 'username');
    await page.getByRole('tab', { name: /Roles per Territory|Roles por Territorio/i }).click();

    const grid = page.locator('.mat-mdc-tab-body-active app-relation-grid');
    await expect(grid.locator('.ag-center-cols-container .ag-row', { hasText: 'Otro C' })).toBeVisible();
    await shot(page, testInfo, 'user-roles-territory-type-before');
    await expect(grid.locator('.ag-header-cell-text', { hasText: /^Territory type$/ })).toBeVisible();
    const typeOf = (territory: string) =>
      grid.locator('.ag-center-cols-container .ag-row', { hasText: territory }).locator('[col-id="territoryType"]');
    await expect(typeOf('Provincia A')).toHaveText('Comarca');
    await expect(typeOf('Municipio B')).toHaveText('Island Council (Canary)');
    await expect(typeOf('Otro C')).toHaveText('Island Council (Balearic)');
    await shot(page, testInfo, 'user-roles-territory-type-after');

    await grid
      .locator('button')
      .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
      .first()
      .click();
    const dialog = page.locator('mat-dialog-container');
    const activeGrid = dialog.locator('.mat-mdc-tab-body-active ag-grid-angular');
    await activeGrid.locator('.ag-center-cols-container .ag-row', { hasText: 'Role 2' }).locator('input.ag-checkbox-input').click();
    await dialog.getByRole('tab', { name: 'Territory' }).click();
    await activeGrid
      .locator('.ag-center-cols-container .ag-row', { hasText: 'Municipio B' })
      .locator('input.ag-checkbox-input')
      .click();
    await dialog
      .locator('button')
      .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
      .click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const added = grid.locator('.ag-center-cols-container .ag-row', { hasText: 'Role 2' }).filter({ hasText: 'Municipio B' });
    await expect(added.locator('[col-id="territoryType"]')).toHaveText('Island Council (Canary)');
  });

  test('roles by territory sort and filter by territory type (#625)', async ({ page }, testInfo) => {
    await page.goto('/#/user/1/userForm');
    await waitForFormReady(page, 'username');
    await page.getByRole('tab', { name: /Roles per Territory|Roles por Territorio/i }).click();

    const grid = page.locator('.mat-mdc-tab-body-active app-relation-grid');
    await expect(grid.locator('.ag-center-cols-container .ag-row', { hasText: 'Otro C' })).toBeVisible();
    // AG Grid keeps DOM rows in insertion order; row-index is the displayed order.
    const types = () =>
      grid.locator('.ag-center-cols-container .ag-row').evaluateAll((rows) =>
        rows
          .map((r) => [Number(r.getAttribute('row-index')), r.querySelector('[col-id="territoryType"]')?.textContent?.trim() ?? ''] as const)
          .sort((a, b) => a[0] - b[0])
          .map(([, type]) => type),
      );
    const header = grid.locator('.ag-header-cell[col-id="territoryType"]');

    await header.locator('.ag-header-cell-text').click();
    await expect.poll(types).toEqual(['Comarca', 'Comarca', 'Island Council (Balearic)', 'Island Council (Canary)']);

    await header.locator('.ag-header-icon').first().click();
    await page.locator('.ag-filter input').first().fill('Canary');
    await expect.poll(types).toEqual(['Island Council (Canary)']);
    await shot(page, testInfo, 'user-roles-territory-type-filter');
  });
});
