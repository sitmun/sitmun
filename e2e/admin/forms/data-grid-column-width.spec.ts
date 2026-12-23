import { test, expect } from '../fixtures';
import { gotoFormRoute, uniqueValue } from '../helpers/form';

// A relation table whose columns set no width of their own fills its width with the last column.

const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin' };
const TASK_ID = 24;

test("the columns of a task's Roles table fill the table", async ({ page, request, createdResources }, testInfo) => {
  const name = uniqueValue('e2e-width-role');
  const created = await request.post('/backend/api/roles', {
    headers: ADMIN_HEADERS,
    data: { name, description: 'A description long enough to be cut off in a narrow column of the table' },
  });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()) as { id: number };
  createdResources.push({ collection: 'roles', id });
  const linked = await request.post(`/backend/api/tasks/${TASK_ID}/roles`, {
    headers: { ...ADMIN_HEADERS, 'Content-Type': 'text/uri-list' },
    data: `http://localhost/api/roles/${id}`,
  });
  expect(linked.ok(), await linked.text()).toBeTruthy();

  await gotoFormRoute(page, `/#/taskBasic/${TASK_ID}/1`, 'name');
  await page.getByRole('tab', { name: /^(Roles|Rols|Rôles)$/ }).click();
  const grid = page.locator('app-data-grid ag-grid-angular:visible').first();
  await expect(grid.locator('.ag-center-cols-container .ag-row').filter({ hasText: name })).toBeVisible({
    timeout: 30_000,
  });

  const path = testInfo.outputPath('relation-table-width.png');
  await grid.screenshot({ path });
  await testInfo.attach('relation-table-width', { path, contentType: 'image/png' });

  const unused = await grid.evaluate((el) => {
    const right = (selector: string) => el.querySelector(selector)!.getBoundingClientRect().right;
    const cells = [...el.querySelectorAll('.ag-header-cell')].map((cell) => cell.getBoundingClientRect().right);
    return right('.ag-header-viewport') - Math.max(...cells);
  });
  expect(unused).toBeLessThan(20);
});
