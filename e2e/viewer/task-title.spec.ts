import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { v4 as uuidv4 } from 'uuid';

import { urls } from '../ports.mjs';
import { loginAndOpenMap } from './helpers/mia';
import { ADMIN_HEADERS, grant, loginAdmin } from './helpers/tasks';

const LOCATOR_TYPE_ID = 4;

async function locatorUiId(admin: APIRequestContext): Promise<number> {
  const response = await admin.get('/backend/api/task-uis?size=500', { headers: ADMIN_HEADERS });
  expect(response.ok(), await response.text()).toBeTruthy();
  const body = (await response.json()) as { _embedded?: { 'task-uis'?: Array<{ id: number; name: string }> } };
  const ui = body._embedded?.['task-uis']?.find((item) => item.name === 'sitmun.locator');
  expect(ui, 'seeded UI control sitmun.locator').toBeTruthy();
  return ui!.id;
}

/** A disposable locator task with an internal name and a display title, granted to the viewer user. */
async function createLocator(admin: APIRequestContext, name: string, title: string): Promise<number> {
  const created = await admin.post('/backend/api/tasks', { headers: ADMIN_HEADERS, data: { name, title } });
  expect(created.ok(), await created.text()).toBeTruthy();
  const id = ((await created.json()) as { id: number }).id;
  for (const [link, target] of [
    ['type', `task-types/${LOCATOR_TYPE_ID}`],
    ['ui', `task-uis/${await locatorUiId(admin)}`],
  ]) {
    const put = await admin.put(`/backend/api/tasks/${id}/${link}`, {
      headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'text/uri-list' },
      data: `http://localhost/api/${target}`,
    });
    expect(put.ok(), `${link}: ${await put.text()}`).toBeTruthy();
  }
  await grant(admin, id);
  return id;
}

/** Opens the left tools panel and expands the locator control, as openPrintPanel does for print. */
async function openLocator(page: Page): Promise<void> {
  const control = page.locator('sitna-locator');
  const heading = control.locator('> h2');
  await heading.waitFor({ state: 'visible', timeout: 90_000 });
  const panel = page.locator('.tc-left-panel');
  const toolsTab = page.locator('#tools-tab');
  await expect
    .poll(async () => {
      if (await panel.evaluate((element) => element.classList.contains('tc-collapsed-left'))) {
        // locator.click() retries after the drawer opens and toggles it shut.
        await toolsTab.evaluate((tab: HTMLElement) => tab.click());
      }
      return panel.evaluate((element) => !element.classList.contains('tc-collapsed-left'));
    })
    .toBe(true);
  await heading.click();
  await expect(control).not.toHaveClass(/tc-collapsed/);
}

test.describe('Task display title in the viewer', () => {
  test('the locator list shows the task title, not its internal name', async ({ page, playwright }, testInfo) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    const suffix = uuidv4().slice(0, 8);
    const name = `e2e-loc-internal-${suffix}`;
    const title = `Parcel finder ${suffix}`;
    let taskId: number | undefined;
    try {
      await loginAdmin(admin);
      taskId = await createLocator(admin, name, title);

      await loginAndOpenMap(page);
      await openLocator(page);
      const select = page.locator('.tc-ctl-loc-select');
      await expect(select).toBeVisible();
      const option = select.locator(`option[value="task/${taskId}"]`);
      await expect(option).toHaveCount(1);
      await select.selectOption(`task/${taskId}`);

      const shotPath = testInfo.outputPath('viewer-locator-title.png');
      await page.locator('sitna-locator').screenshot({ path: shotPath });
      await testInfo.attach('viewer-locator-title', { path: shotPath, contentType: 'image/png' });

      await expect(option).toHaveText(title);
    } finally {
      if (taskId) {
        const removed = await admin.delete(`/backend/api/tasks/${taskId}`, { headers: ADMIN_HEADERS });
        expect(removed.ok(), await removed.text()).toBeTruthy();
      }
      await admin.dispose();
    }
  });
});
