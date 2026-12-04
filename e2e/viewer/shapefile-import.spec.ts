import path from 'node:path';

import { expect, test } from '@playwright/test';

import { APP_ID, isBackendRequest, readViewerCredentials, TERRITORY_ID } from './fixtures';
import { urls } from '../ports.mjs';
import { grant, loginAdmin } from './helpers/tasks';

const DATA_LOADER_TASK_ID = 5;
// Three WGS84 points (Alfa, Beta, Gamma) written by @mapbox/shp-write as e2e-points.{shp,shx,dbf,prj}.
const SHAPEFILE_ZIP = path.resolve(__dirname, '../fixtures/shapefile/e2e-points.zip');

test('a zipped shapefile opened from Data Loader becomes a work layer with its features', async ({
  page,
  playwright,
}) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    await grant(admin, DATA_LOADER_TASK_ID);
  } finally {
    await admin.dispose();
  }

  const credentials = await readViewerCredentials();
  await page.goto('/auth/login');
  await page.locator('input[name="username"]').fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  await page.locator('form .login-button button').click();
  await expect(page).toHaveURL(/\/user\/dashboard/);

  const profile = page.waitForResponse(
    (response) =>
      isBackendRequest(response, `/config/client/profile/${APP_ID}/${TERRITORY_ID}`, 'GET') &&
      response.ok(),
  );
  await page.goto(`/user/map/${APP_ID}/${TERRITORY_ID}`, { waitUntil: 'domcontentloaded' });
  const profileBody = (await (await profile).json()) as { tasks?: Array<{ 'ui-control'?: string }> };
  expect(profileBody.tasks?.some((task) => task['ui-control'] === 'sitna.dataLoader')).toBeTruthy();

  const fileInput = page.locator('#tc-slot-xdata input[type=file]');
  await fileInput.waitFor({ state: 'attached', timeout: 90_000 });
  await fileInput.setInputFiles(SHAPEFILE_ZIP);

  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const tc = (globalThis as { TC?: { Map: { get(div: Element | null): any } } }).TC;
          const map = tc?.Map.get(document.querySelector('.tc-map'));
          return (map?.workLayers ?? [])
            .flatMap((layer: { features?: Array<{ getData(): Record<string, unknown> }> }) =>
              layer.features ?? [],
            )
            .map((feature: { getData(): Record<string, unknown> }) => String(feature.getData()?.['name']))
            .sort();
        }),
      { timeout: 60_000 },
    )
    .toEqual(['Alfa', 'Beta', 'Gamma']);
});
