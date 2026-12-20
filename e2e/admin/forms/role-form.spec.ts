import type { APIRequestContext, Page, TestInfo } from '@playwright/test';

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

const ADMIN = { 'X-SITMUN-Client': 'admin' };
const SEED_PERMISSION = { id: 10001, name: 'Cartography Group' };
const SEED_TREE = { id: 10001, name: 'Provincial' };

async function createRole(request: APIRequestContext, name: string): Promise<number> {
  const created = await request.post('/backend/api/roles', {
    headers: { ...ADMIN, 'Content-Type': 'application/json' },
    data: { name },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  return Number((created.headers().location ?? '').match(/\/roles\/(\d+)/)?.[1]);
}

/** Links the role to one seeded target and checks the role's REST link lists it. */
async function linkRole(
  request: APIRequestContext,
  role: number,
  relation: 'permissions' | 'trees',
  target: string,
  name: string,
): Promise<void> {
  const linked = await request.put(`/backend/api/roles/${role}/${relation}`, {
    headers: { ...ADMIN, 'Content-Type': 'text/uri-list' },
    data: `/api/${target}`,
  });
  expect(linked.ok(), `${relation}: ${linked.status()} ${await linked.text()}`).toBeTruthy();
  const listed = await request.get(`/backend/api/roles/${role}/${relation}`, { headers: ADMIN });
  expect(listed.ok()).toBeTruthy();
  expect(JSON.stringify(await listed.json())).toContain(name);
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.locator('mat-tab-group').first().screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test.describe('Role form', () => {
  test('disables save when name is cleared', async ({ page }) => {
    await gotoCreateForm(page, '/#/role/-1/roleForm', 'name');
    await touchAndClear(page, 'name');
    await expect(page.getByTestId('form-save')).toBeDisabled();
  });

  test('creates and updates a role', async ({ page, createdResources }) => {
    const name = uniqueValue('e2e-role');
    const description = uniqueValue('e2e-role-desc');
    const updatedDescription = uniqueValue('e2e-role-updated');

    await gotoCreateForm(page, '/#/role/-1/roleForm', 'name');
    await control(page, 'name').fill(name);
    await control(page, 'description').fill(description);

    const id = await saveAndCaptureId(page, 'roles');
    createdResources.push({ collection: 'roles', id });

    await page.goto(`/#/role/${id}/roleForm`);
    await waitForFormReady(page, 'name');
    await expect(control(page, 'name')).toHaveValue(name);
    await expect(control(page, 'description')).toHaveValue(description);

    await control(page, 'description').fill(updatedDescription);
    await saveUpdate(page, 'roles', id);

    await page.reload();
    await waitForFormReady(page, 'name');
    await expect(control(page, 'description')).toHaveValue(updatedDescription);
  });

  test('lists the role permissions and trees read-only', async ({ page, request, createdResources }, testInfo) => {
    const role = await createRole(request, uniqueValue('e2e-role-tabs'));
    createdResources.push({ collection: 'roles', id: role });
    await linkRole(request, role, 'permissions', `cartography-groups/${SEED_PERMISSION.id}`, SEED_PERMISSION.name);
    await linkRole(request, role, 'trees', `trees/${SEED_TREE.id}`, SEED_TREE.name);

    // Wide enough that the tab bar shows every tab without scrolling, for the screenshots.
    await page.setViewportSize({ width: 1680, height: 900 });
    await page.goto(`/#/role/${role}/roleForm`);
    await waitForFormReady(page, 'name');
    await shot(page, testInfo, 'role-tabs-before');

    const activeTab = page.locator('.mat-mdc-tab-body-active');
    const cases = [
      { tab: 'Permissions', row: SEED_PERMISSION.name, route: `/layersPermits/${SEED_PERMISSION.id}/layersPermitsForm`, shotName: 'role-permissions-after' },
      { tab: 'Trees', row: SEED_TREE.name, route: `/trees/${SEED_TREE.id}/treesForm`, shotName: 'role-trees-after' },
    ];
    for (const { tab, row, route, shotName } of cases) {
      const tabLabel = page.getByRole('tab', { name: tab, exact: true });
      await expect(tabLabel).toBeVisible();
      await tabLabel.click();
      const link = activeTab.getByRole('link', { name: row, exact: true });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', new RegExp(`${route}$`));
      await expect(activeTab.locator('mat-icon').filter({ hasText: /^\s*(add_circle_outline|delete)\s*$/ })).toHaveCount(0);
      await shot(page, testInfo, shotName);
    }
  });
});
