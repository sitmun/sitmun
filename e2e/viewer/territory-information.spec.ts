import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { isBackendRequest, readViewerCredentials } from './fixtures';

/**
 * #497: the application page's territory list and the dashboard territory dialog open a
 * territory's information page, in the public and the signed-in sections.
 */

type Territory = { id: number; name: string; description?: string | null };
type Application = {
  id: number;
  title?: string;
  name?: string;
  type?: string;
  appPrivate?: boolean;
};
type Section = 'public' | 'user';

const I18N_DIR = path.resolve(__dirname, '../../sitmun-viewer/src/assets/i18n');
const LANGUAGES = ['ca', 'en', 'es', 'fr', 'oc-aranes', 'pt-PT'];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A viewer message in any language, `{{name}}` replaced, as an exact-match pattern. */
function message(key: string, name = ''): RegExp {
  const labels = LANGUAGES.map((lang) => {
    const messages = JSON.parse(readFileSync(path.join(I18N_DIR, `${lang}.json`), 'utf8'));
    return escapeRegExp((messages[key] ?? '__missing__').replace('{{name}}', name));
  });
  return new RegExp(`^(${labels.join('|')})$`);
}

const infoButtonName = (territoryName: string) =>
  message('territory.openInformation', territoryName);

const adminHeaders = {
  'X-SITMUN-Client': 'admin',
  'Content-Type': 'application/merge-patch+json',
};

async function adminLogin(request: APIRequestContext): Promise<void> {
  const login = await request.post('/backend/api/authenticate/admin', {
    data: { username: 'admin', password: 'admin' },
  });
  expect(login.ok(), `admin login failed: ${login.status()}`).toBeTruthy();
}

async function setTerritoryDescription(
  request: APIRequestContext,
  territoryId: number,
  description: string | null,
): Promise<void> {
  const patch = await request.patch(`/backend/api/territories/${territoryId}`, {
    headers: adminHeaders,
    data: { description },
  });
  expect(patch.ok(), `set territory ${territoryId} description: ${patch.status()}`).toBeTruthy();
}

async function openPublicDashboard(page: Page): Promise<void> {
  await page.goto('/auth/login');
  await expect(page.locator('h1')).toBeVisible();
  const dashboardApps = page.waitForResponse(
    (response) =>
      isBackendRequest(response, '/config/client/dashboard/applications', 'GET') &&
      response.ok(),
  );
  await page.getByRole('button', { name: /Acceso público|Public access/i }).click();
  await dashboardApps;
  await expect(page).toHaveURL(/\/public\/dashboard/);
}

async function loginUser(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/auth/login');
  await expect(page.locator('h1')).toBeVisible();
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('form .login-button button').click();
  await expect(page).toHaveURL(/\/user\/dashboard/, { timeout: 30_000 });
}

async function getJson<T>(page: Page, url: string): Promise<T> {
  return page.evaluate(async (target) => {
    const response = await fetch(target, { credentials: 'same-origin' });
    if (!response.ok) throw new Error(`${target}: ${response.status}`);
    return response.json();
  }, url);
}

/** First internal application this session sees with at least two territories. */
async function pickApplication(
  page: Page,
): Promise<{ app: Application; territory: Territory; territoryApps: Application[] }> {
  const dashboard = await getJson<{ content: Application[] }>(
    page,
    '/backend/api/config/client/dashboard/applications?size=200',
  );
  for (const app of dashboard.content.filter((item) => item.type !== 'E')) {
    const territories = await getJson<{ content: Territory[] }>(
      page,
      `/backend/api/config/client/application/${app.id}/territories`,
    );
    if (territories.content.length >= 2) {
      const territory = territories.content[0];
      const territoryApps = await getJson<{ content: Application[] }>(
        page,
        `/backend/api/config/client/territory/${territory.id}/applications`,
      );
      return { app, territory, territoryApps: territoryApps.content };
    }
  }
  throw new Error('no application with two or more territories for this session');
}

/** Signed-in pages list private applications under their own tab. */
async function showApplicationTab(page: Page, app: Application): Promise<void> {
  if (app.appPrivate) {
    await page.getByRole('tab', { name: message('dashboardPage.applicationPrivate') }).click();
  }
}

/** Information buttons line up in one column whether the item shows a logo or the default icon. */
async function expectInfoButtonsAligned(list: Locator): Promise<void> {
  const buttons = list.locator('button.item-info-button');
  await expect
    .poll(async () => {
      const lefts = await buttons.evaluateAll((els) =>
        els.map((el) => Math.round(el.getBoundingClientRect().left)),
      );
      return new Set(lefts).size;
    })
    .toBe(1);
}

async function expectTerritoryPage(
  page: Page,
  section: Section,
  territory: Territory,
  app: Application,
  description: string,
): Promise<void> {
  await expect(page).toHaveURL(new RegExp(`/${section}/territory/${territory.id}$`));
  // No territory dialog opens by itself over the page's application cards.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: territory.name })).toBeVisible();
  await showApplicationTab(page, app);
  const card = page.locator('mat-card.dashboard-item').filter({ hasText: app.title || app.name });
  await expect(card).toBeVisible();
  await expect(page.getByText(description, { exact: true })).toBeVisible();
  await expectDetailsButtonInside(card);
  // The panel sits above the cards, so they keep their width and the primary label shows whole.
  const panelBox = await page.locator('#territory-information').boundingBox();
  const cardBox = await card.boundingBox();
  expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(cardBox!.y);
  const label = card.locator('.primary-button .button-text');
  expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
}

/** The card's details button is not cut off when the information panel narrows the cards. */
async function expectDetailsButtonInside(card: Locator): Promise<void> {
  const cardBox = await card.boundingBox();
  const buttonBox = await card.locator('.secondary-button').boundingBox();
  expect(cardBox && buttonBox).toBeTruthy();
  expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);
}

async function runSection(page: Page, request: APIRequestContext, section: Section) {
  const { app, territory, territoryApps } = await pickApplication(page);
  const territoryApp = territoryApps.find((item) => item.id === app.id) ?? territoryApps[0];
  const description = `E2E #497 ${section} territory description ${Date.now()}`;
  const original = territory.description ?? null;

  await adminLogin(request);
  await setTerritoryDescription(request, territory.id, description);
  try {
    // Application page: the territory list has an information control per territory.
    await page.goto(`/${section}/application/${app.id}`);
    const territoryList = page.locator('#associated-territories');
    await expect(territoryList).toBeVisible({ timeout: 30_000 });
    const listInfo = territoryList.getByRole('button', { name: infoButtonName(territory.name) });
    await expect(listInfo).toBeVisible();
    await expectInfoButtonsAligned(territoryList);
    await listInfo.click();
    await expectTerritoryPage(page, section, territory, territoryApp, description);

    // Dashboard dialog: same control; the dialog closes on navigation.
    await page.goto(`/${section}/dashboard`);
    await showApplicationTab(page, app);
    const card = page
      .locator('mat-card.dashboard-item')
      .filter({ hasText: app.title || app.name })
      .first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card.locator('.primary-button').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const dialogInfo = dialog.getByRole('button', { name: infoButtonName(territory.name) });
    await expect(dialogInfo).toBeVisible();
    await dialogInfo.click();
    await expectTerritoryPage(page, section, territory, territoryApp, description);

    // Selecting the territory itself still opens the map.
    await page.goto(`/${section}/dashboard`);
    await showApplicationTab(page, app);
    await card.locator('.primary-button').click();
    await expect(dialog).toBeVisible();
    await dialog.getByText(territory.name, { exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/${section}/map/${app.id}/${territory.id}$`));
  } finally {
    await setTerritoryDescription(request, territory.id, original);
  }
}

test.describe('Territory information page (#497)', () => {
  test('public: application page and dashboard dialog open the territory page', async ({
    page,
    request,
  }) => {
    await openPublicDashboard(page);
    await runSection(page, request, 'public');
  });

  test('signed-in: application page and dashboard dialog open the territory page', async ({
    page,
    request,
  }) => {
    const credentials = await readViewerCredentials();
    await loginUser(page, credentials.childrenUsername, credentials.childrenPassword);
    await runSection(page, request, 'user');
  });
});
