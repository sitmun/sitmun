import { expect, type Page } from '@playwright/test';
import { APP_ID, isBackendRequest, readViewerCredentials, TERRITORY_ID } from '../fixtures';

export type ProfileTask = { id?: string; 'ui-control'?: string; parameters?: Record<string, unknown> };

/** Logs in as the viewer user, opens the map and returns the profile it loaded. */
export async function loginAndOpenMap(page: Page): Promise<{ tasks?: ProfileTask[] }> {
  const credentials = await readViewerCredentials();

  await page.goto('/auth/login');
  await expect(page.locator('h1')).toBeVisible();

  await page.locator('input[name="username"]').fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);

  const authenticate = page.waitForResponse(
    (response) => isBackendRequest(response, '/authenticate', 'POST') && response.ok(),
  );
  const account = page.waitForResponse(
    (response) => isBackendRequest(response, '/account', 'GET') && response.ok(),
  );

  await page.locator('form .login-button button').click();
  await Promise.all([authenticate, account]);
  await expect(page).toHaveURL(/\/user\/dashboard/);

  const profile = page.waitForResponse(
    (response) =>
      isBackendRequest(
        response,
        `/config/client/profile/${APP_ID}/${TERRITORY_ID}`,
        'GET',
      ) && response.ok(),
  );

  await page.goto(`/user/map/${APP_ID}/${TERRITORY_ID}`, {
    waitUntil: 'domcontentloaded',
  });

  const profileBody = (await (await profile).json()) as { tasks?: ProfileTask[] };
  expect(
    profileBody.tasks?.some((task) => task['ui-control'] === 'sitna.printMap'),
    'profile must include sitna.printMap (setup task-availability)',
  ).toBeTruthy();

  await page.locator('#tc-slot-print').waitFor({ state: 'attached', timeout: 90_000 });
  return profileBody;
}

/** Opens the left tools panel and expands the print control. */
export async function openPrintPanel(page: Page): Promise<void> {
  const printSlot = page.locator('#tc-slot-print');
  // API-SITNA 4.10 renders PrintMap as sitna-print-map inside the slot and
  // toggles tc-collapsed on that element.
  const printControl = printSlot.locator('sitna-print-map');
  const printHeading = printControl.locator('> h2');
  await printHeading.waitFor({ state: 'visible', timeout: 90_000 });

  const panel = page.locator('.tc-left-panel');
  const toolsTab = page.locator('#tools-tab');
  await expect
    .poll(async () => {
      if (
        await panel.evaluate((element) => element.classList.contains('tc-collapsed-left'))
      ) {
        // locator.click() retries after the drawer opens and toggles it shut.
        await toolsTab.evaluate((tab: HTMLElement) => tab.click());
      }
      return panel.evaluate((element) => !element.classList.contains('tc-collapsed-left'));
    })
    .toBe(true);

  await printHeading.click();
  await expect(printControl).not.toHaveClass(/tc-collapsed/);
}
