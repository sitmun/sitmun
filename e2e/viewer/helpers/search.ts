import { expect, type APIRequest, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';

import { urls } from '../../ports.mjs';
import { APP_ID, SEARCH_TASK_ID, TERRITORY_ID } from '../fixtures';
import { loginAndOpenMap, type ProfileTask } from './print-map';
import { ADMIN_HEADERS, loginAdmin } from './tasks';

export async function setSearchParameters(admin: APIRequestContext, parameters: Array<Record<string, string>> | null): Promise<void> {
  const response = await admin.patch(`/backend/api/tasks/${SEARCH_TASK_ID}`, {
    headers: { ...ADMIN_HEADERS, 'Content-Type': parameters ? 'application/merge-patch+json' : 'application/json' },
    data: { properties: parameters ? { parameters } : null },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

/** Fixture tasks 9041 and 10041 also sit on sitna.search and, listed last, would configure the control instead. */
export async function onlySearchTask(page: Page, taskId = SEARCH_TASK_ID): Promise<void> {
  await page.context().route(`**/config/client/profile/${APP_ID}/${TERRITORY_ID}**`, async (route) => {
    const response = await route.fetch();
    const profile = (await response.json()) as { tasks: ProfileTask[] };
    const tasks = profile.tasks.filter((task) => task['ui-control'] !== 'sitna.search' || task.id === `task/${taskId}`);
    await route.fulfill({ response, json: { ...profile, tasks } });
  });
}

export async function storeSearchParameters(request: APIRequest, parameters: Array<Record<string, string>>): Promise<void> {
  const admin = await request.newContext({ baseURL: urls.viewer });
  await loginAdmin(admin);
  await setSearchParameters(admin, parameters);
  await admin.dispose();
}

/** Opens the map and returns every profile task placed on `sitna.search`. */
export async function openSearch(page: Page): Promise<ProfileTask[]> {
  const profile = await loginAndOpenMap(page);
  await page.locator('#tc-slot-search input.tc-ctl-search-txt').waitFor({ state: 'visible', timeout: 90_000 });
  return profile.tasks?.filter((task) => task['ui-control'] === 'sitna.search') ?? [];
}

export async function type(page: Page, text: string): Promise<void> {
  const input = page.locator('#tc-slot-search input.tc-ctl-search-txt');
  await input.fill('');
  await input.pressSequentially(text, { delay: 50 });
}

export async function attach(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const file = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path: file });
  await testInfo.attach(name, { path: file, contentType: 'image/png' });
}

export const results = (page: Page) => page.locator('ul.tc-ctl-search-results');
