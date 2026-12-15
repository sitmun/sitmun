import { expect, test, type APIRequestContext } from '@playwright/test';
import { APP_ID, FEATURE_INFO_TASK_ID, TERRITORY_ID, isBackendRequest } from './fixtures';
import { openMap } from './helpers/leaf';
import { grant, loginAdmin } from './helpers/tasks';
import { urls } from '../ports.mjs';

const MULTI_FEATURE_INFO_TASK_ID = 15;

/** The task's role links as a uri-list, so `finally` can put them back. */
async function roleLinks(admin: APIRequestContext, taskId: number): Promise<string> {
  const response = await admin.get(`/backend/api/tasks/${taskId}/roles`, {
    headers: { 'X-SITMUN-Client': 'admin' },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  const body = (await response.json()) as { _embedded?: { roles?: Array<{ id: number }> } };
  return (body._embedded?.roles ?? []).map((role) => `http://localhost/api/roles/${role.id}`).join('\n');
}

test('Feature Information and Multi Feature Information together load the map without an error', async ({
  page,
  playwright,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('GlobalErrorHandler')) errors.push(message.text());
  });
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const taskIds = [FEATURE_INFO_TASK_ID, MULTI_FEATURE_INFO_TASK_ID];
  const saved = new Map<number, string>();
  try {
    await loginAdmin(admin);
    for (const id of taskIds) {
      saved.set(id, await roleLinks(admin, id));
      await grant(admin, id);
    }

    const profile = page.waitForResponse(
      (response) =>
        isBackendRequest(response, `/config/client/profile/${APP_ID}/${TERRITORY_ID}`, 'GET') && response.ok(),
    );
    await openMap(page);
    const { tasks } = (await (await profile).json()) as { tasks?: Array<{ 'ui-control'?: string }> };
    expect(tasks?.map((task) => task['ui-control'])).toEqual(
      expect.arrayContaining(['sitna.featureInfo', 'sitna.multiFeatureInfo']),
    );
    await expect(page.locator('.tc-ctl-m-finfo').first()).toBeAttached({ timeout: 60_000 });

    expect(errors).toEqual([]);
  } finally {
    for (const [id, links] of saved) {
      await admin.put(`/backend/api/tasks/${id}/roles`, {
        headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'text/uri-list' },
        data: links,
      });
    }
    await admin.dispose();
  }
});
