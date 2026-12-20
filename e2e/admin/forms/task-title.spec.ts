import type { Page, TestInfo } from '@playwright/test';
import { test, expect } from '../fixtures';
import { control, gotoCreateForm, gotoFormRoute, saveUpdate, uniqueValue, waitForFormReady } from '../helpers/form';

// Every task form except the template one, which has had the title since 1.3.0. Type ids from sitmun-admin constants.
const CREATE_FORMS: [string, string][] = [
  ['basic', '/#/taskBasic/-1/1'],
  ['document export', '/#/taskDocumentExport/-1/17'],
  ['edit', '/#/taskEdit/-1/0'],
  ['locator', '/#/tasks/-1/4'],
  ['map image', '/#/taskMapImage/-1/18'],
  ['more info', '/#/tasks/-1/6'],
  ['more info advanced', '/#/tasksMoreInfoAdvanced/-1/16'],
  ['query', '/#/taskQuery/-1/5'],
];

// Seeded basic task on sitna.search.
const SEARCH_TASK_ID = 24;

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.locator('mat-card').first().screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test.describe('Task display title', () => {
  for (const [kind, path] of CREATE_FORMS) {
    test(`${kind} task form offers a translatable title`, async ({ page }) => {
      await gotoCreateForm(page, path, 'name');
      const title = control(page, 'title');
      await expect(title).toBeVisible();
      await expect(page.locator('mat-form-field', { has: title }).locator('.iconTranslate')).toBeVisible();
    });
  }

  test('basic task form saves the title', async ({ page, request }, testInfo) => {
    const before = await request.get(`/backend/api/tasks/${SEARCH_TASK_ID}`, { headers: { 'X-SITMUN-Client': 'admin' } });
    const original = ((await before.json()) as { title?: string | null }).title ?? null;
    try {
      await gotoFormRoute(page, `/#/taskBasic/${SEARCH_TASK_ID}/1`, 'name');
      await waitForFormReady(page, 'name');
      await shot(page, testInfo, 'task-title-before');

      const value = uniqueValue('Cercador');
      await expect(control(page, 'title')).toBeVisible();
      await control(page, 'title').fill(value);
      await shot(page, testInfo, 'task-title-after');
      await saveUpdate(page, 'tasks', SEARCH_TASK_ID);

      const saved = await request.get(`/backend/api/tasks/${SEARCH_TASK_ID}`, { headers: { 'X-SITMUN-Client': 'admin' } });
      expect(((await saved.json()) as { title?: string }).title).toBe(value);
    } finally {
      const reset = await request.patch(`/backend/api/tasks/${SEARCH_TASK_ID}`, {
        headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' },
        data: { title: original },
      });
      expect(reset.ok(), await reset.text()).toBeTruthy();
    }
  });
});
