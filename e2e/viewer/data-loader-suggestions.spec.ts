import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { urls } from '../ports.mjs';
import { ADMIN_HEADERS, grant, loginAdmin } from './helpers/tasks';
import { loginAndOpenMap } from './helpers/print-map';

const DATA_LOADER_TASK_ID = 5;

type ProfileTask = { id: string; parameters?: { wmsSuggestions?: unknown } };
type ProfileService = { id: string; url: string };
type Services = { proxied: number; direct: number; blocked: number };

async function createService(admin: APIRequestContext, name: string, isProxied: boolean, blocked: boolean): Promise<number> {
  const response = await admin.post('/backend/api/services', {
    headers: ADMIN_HEADERS,
    data: { name, type: 'WMS', serviceURL: `${urls.wmsStub}/wms`, isProxied, blocked },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return Number((response.headers().location ?? '').match(/\/services\/(\d+)/)?.[1]);
}

const suggestion = (name: string, id: number) => ({ name, url: { sitmunRef: 'service', id } });

async function setSuggestions(admin: APIRequestContext, services: Services): Promise<void> {
  const value = JSON.stringify([
    { group: 'Intranet', items: [suggestion('Proxied suggestion', services.proxied), suggestion('Direct suggestion', services.direct)] },
    { items: [suggestion('Blocked suggestion', services.blocked)] },
  ]);
  const response = await admin.patch(`/backend/api/tasks/${DATA_LOADER_TASK_ID}`, {
    headers: { ...ADMIN_HEADERS, 'Content-Type': 'application/merge-patch+json' },
    data: { properties: { parameters: [{ name: 'wmsSuggestions', type: 'array', value }] } },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

/** Opens the Layers panel, where Data Loader shows as Add Maps. */
async function openDataLoader(page: Page): Promise<void> {
  const slot = page.locator('#tc-slot-xdata');
  await slot.locator('select option').first().waitFor({ state: 'attached', timeout: 90_000 });
  const panel = page.locator('.tc-tools-panel');
  await panel.evaluate((element) => element.classList.remove('tc-collapsed-right'));
  await expect(panel).not.toHaveClass(/tc-collapsed-right/);
  // Add Maps starts collapsed under the layer panels; its heading toggles it.
  await slot.getByRole('heading', { name: 'Add Maps' }).click();
  await expect(slot.locator('select').first()).toBeVisible();
}

test('dataLoader suggests direct SITMUN services and leaves out proxied and blocked ones', async ({ page, playwright }, testInfo) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const stamp = Date.now();
  let services: Services | undefined;
  try {
    await loginAdmin(admin);
    await grant(admin, DATA_LOADER_TASK_ID);
    services = {
      proxied: await createService(admin, `e2e-suggested-proxied-${stamp}`, true, false),
      direct: await createService(admin, `e2e-suggested-direct-${stamp}`, false, false),
      blocked: await createService(admin, `e2e-suggested-blocked-${stamp}`, false, true),
    };
    await setSuggestions(admin, services);

    const profile = (await loginAndOpenMap(page)) as { tasks?: ProfileTask[]; services?: ProfileService[] };

    const task = profile.tasks?.find((t) => t.id === `task/${DATA_LOADER_TASK_ID}`);
    // The group keeps only the direct service; the group of the blocked one is left empty.
    expect(task?.parameters?.wmsSuggestions).toEqual([
      { group: 'Intranet', items: [{ name: 'Direct suggestion', url: `service/${services.direct}` }] },
      { items: [] },
    ]);
    const address = (id: number) => profile.services?.find((s) => s.id === `service/${id}`)?.url;
    expect(address(services.direct)).toBe(`${urls.wmsStub}/wms`);
    expect(address(services.proxied)).toBeUndefined();
    expect(address(services.blocked)).toBeUndefined();

    await openDataLoader(page);
    const options = page.locator('#tc-slot-xdata select option');
    await expect(page.locator('#tc-slot-xdata select optgroup[label="Intranet"] option')).toHaveText(['Direct suggestion']);
    expect(await options.evaluateAll((all) =>
      (all as HTMLOptionElement[]).filter((o) => o.textContent?.includes('suggestion')).map((o) => [o.textContent, o.value]))).toEqual([
      ['Direct suggestion', `${urls.wmsStub}/wms`],
    ]);

    // Picking the suggestion fills in the service's stored address.
    await page.locator('#tc-slot-xdata select:has(optgroup)').selectOption({ label: 'Direct suggestion' });
    await expect(page.locator('#tc-slot-xdata input.tc-textbox[type=url]')).toHaveValue(`${urls.wmsStub}/wms`);

    const path = testInfo.outputPath('data-loader-suggestions-viewer.png');
    await page.locator('#tc-slot-xdata').screenshot({ path });
    await testInfo.attach('data-loader-suggestions-viewer', { path, contentType: 'image/png' });
  } finally {
    const reset = await admin.patch(`/backend/api/tasks/${DATA_LOADER_TASK_ID}`, {
      headers: { ...ADMIN_HEADERS, 'Content-Type': 'application/json' },
      data: { properties: null },
    });
    expect(reset.ok(), await reset.text()).toBeTruthy();
    for (const id of Object.values(services ?? {})) {
      await admin.delete(`/backend/api/services/${id}`, { headers: ADMIN_HEADERS });
    }
    await admin.dispose();
  }
});
