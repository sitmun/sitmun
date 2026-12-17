import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type APIRequest, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';

import { urls } from '../ports.mjs';
import { APP_ID, SEARCH_TASK_ID, TERRITORY_ID } from './fixtures';
import { ADMIN_HEADERS, loginAdmin } from './helpers/tasks';
import { loginAndOpenMap, type ProfileTask } from './helpers/print-map';

const CARTOCIUDAD = path.join(__dirname, '..', 'fixtures', 'cartociudad');
/** Option keys that choose what the search box searches. */
const SEARCH_TYPE_OPTIONS = /^(customSearchTypes|ignGeocoder|coordinates|municipality|town|street|postalAddress|cadastralParcel)$/;

type Recorded = { idena: string[]; cartociudad: URL[] };

/**
 * Records every request to IDENA's WFS, where SITNA's built-in search types look, and aborts it.
 * Serves CartoCiudad from recorded answers.
 */
async function routeGeocoders(page: Page): Promise<Recorded> {
  const recorded: Recorded = { idena: [], cartociudad: [] };
  const candidates = await readFile(path.join(CARTOCIUDAD, 'candidates-gava.json'), 'utf8');
  const find = await readFile(path.join(CARTOCIUDAD, 'find-municipio-8089.json'), 'utf8');
  await page.context().route(/idena\.navarra\.es\/ogc\/wfs/, async (route) => {
    recorded.idena.push(route.request().url());
    await route.abort();
  });
  await page.context().route(/cartociudad\.es\/geocoder\/api\/geocoder\/(candidates|find)/, async (route) => {
    const url = new URL(route.request().url());
    recorded.cartociudad.push(url);
    const body = url.pathname.endsWith('/find') ? find : candidates;
    await route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body });
  });
  return recorded;
}

async function setSearchParameters(admin: APIRequestContext, parameters: Array<Record<string, string>> | null): Promise<void> {
  const response = await admin.patch(`/backend/api/tasks/${SEARCH_TASK_ID}`, {
    headers: { ...ADMIN_HEADERS, 'Content-Type': parameters ? 'application/merge-patch+json' : 'application/json' },
    data: { properties: parameters ? { parameters } : null },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

/** Fixture task in `e2e/fixtures/40_task_ui_schema_e2e.yaml`: a search task that stores `municipality` as `true`. */
const STORED_TRUE_TASK_ID = 9041;

/** Fixture tasks 9041 and 10041 also sit on sitna.search and, listed last, would configure the control instead. */
async function onlySearchTask(page: Page, taskId = SEARCH_TASK_ID): Promise<void> {
  await page.context().route(`**/config/client/profile/${APP_ID}/${TERRITORY_ID}**`, async (route) => {
    const response = await route.fetch();
    const profile = (await response.json()) as { tasks: ProfileTask[] };
    const tasks = profile.tasks.filter((task) => task['ui-control'] !== 'sitna.search' || task.id === `task/${taskId}`);
    await route.fulfill({ response, json: { ...profile, tasks } });
  });
}

async function storeSearchParameters(request: APIRequest, parameters: Array<Record<string, string>>): Promise<void> {
  const admin = await request.newContext({ baseURL: urls.viewer });
  await loginAdmin(admin);
  await setSearchParameters(admin, parameters);
  await admin.dispose();
}

/** Opens the map and returns every profile task placed on `sitna.search`. */
async function openSearch(page: Page): Promise<ProfileTask[]> {
  const profile = await loginAndOpenMap(page);
  await page.locator('#tc-slot-search input.tc-ctl-search-txt').waitFor({ state: 'visible', timeout: 90_000 });
  return profile.tasks?.filter((task) => task['ui-control'] === 'sitna.search') ?? [];
}

/** Every option key the profile's search tasks store that chooses a search type. */
const storedSearchTypeOptions = (tasks: ProfileTask[]) =>
  tasks.flatMap((task) => Object.keys(task.parameters ?? {})).filter((key) => SEARCH_TYPE_OPTIONS.test(key));

async function type(page: Page, text: string): Promise<void> {
  const input = page.locator('#tc-slot-search input.tc-ctl-search-txt');
  await input.fill('');
  await input.pressSequentially(text, { delay: 50 });
}

async function attach(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const file = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path: file });
  await testInfo.attach(name, { path: file, contentType: 'image/png' });
}

const results = (page: Page) => page.locator('ul.tc-ctl-search-results');

test.describe('Map search box', () => {
  test.afterEach(async ({ playwright }) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
    await setSearchParameters(admin, null);
    await admin.dispose();
  });

  test('with no stored search types searches Spain through CartoCiudad and never calls IDENA', async ({ page }, testInfo) => {
    const recorded = await routeGeocoders(page);
    expect(storedSearchTypeOptions(await openSearch(page))).toEqual([]);

    await type(page, 'gava');
    await expect.poll(() => recorded.idena.length + recorded.cartociudad.length).toBeGreaterThan(0);
    await attach(page, testInfo, 'search-ign-before');
    expect(recorded.idena, 'requests to IDENA').toEqual([]);

    await expect(results(page).locator('li.tc-header').first()).toContainText('Spain (IGN CartoCiudad)');
    const labels = results(page).locator('li[data-role] a');
    await expect(labels).toHaveCount(5);
    expect((await labels.allInnerTexts()).sort()).toEqual([
      'Gavarda, Gavarda (Town)',
      'Gavarda, València/Valencia (Municipality)',
      'Gavà, Barcelona (Municipality)',
      'Gavà, Gavà (Town)',
      'URBANIZACION PARQUE DE GAVA (Gavà) (Street)',
    ]);
    // Only the typed text leaves the browser while typing.
    expect(recorded.cartociudad.map((url) => [...url.searchParams.keys()].sort())).toEqual([['limit', 'q']]);
    expect(recorded.cartociudad[0].searchParams.get('q')).toBe('gava');
    await attach(page, testInfo, 'search-ign-after');

    await labels.filter({ hasText: 'Gavà, Barcelona (Municipality)' }).click();
    await expect.poll(() => recorded.cartociudad.at(-1)?.pathname).toMatch(/\/find$/);
    expect(Object.fromEntries(recorded.cartociudad.at(-1)!.searchParams)).toEqual({ type: 'Municipio', id: '8089' });

    await expect.poll(() => drawnResult(page)).toEqual({ features: 1, centreInsideExtent: true });
    await attach(page, testInfo, 'search-ign-result');
    expect(recorded.idena, 'requests to IDENA').toEqual([]);
  });

  test('with no stored search types still finds coordinates', async ({ page }) => {
    const recorded = await routeGeocoders(page);
    expect(storedSearchTypeOptions(await openSearch(page))).toEqual([]);
    await type(page, '622513 4674183');
    await expect(results(page).locator('li[data-role] a').first()).toContainText('622513');
    expect(recorded.idena, 'requests to IDENA').toEqual([]);
  });

  test('with only a custom type and ignGeocoder false calls neither IDENA nor CartoCiudad', async ({ page, playwright }) => {
    await storeSearchParameters(playwright.request, [
      {
        name: 'customSearchTypes',
        type: 'array',
        value: JSON.stringify([{ url: `${urls.wmsStub}/wfs`, featureType: ['parcel'], parserPattern: '^ZZZ[0-9]{3}$' }]),
      },
      { name: 'ignGeocoder', type: 'boolean', value: 'false' },
    ]);
    await onlySearchTask(page);

    const recorded = await routeGeocoders(page);
    const [task, ...others] = await openSearch(page);
    expect(others).toEqual([]);
    expect(task.parameters, 'the backend stores and returns ignGeocoder').toMatchObject({ ignGeocoder: false });
    await type(page, 'gava');
    await type(page, '622513 4674183');
    await expect(results(page).locator('li[data-role] a').first()).toContainText('622513');
    expect(recorded.idena, 'requests to IDENA').toEqual([]);
    expect(recorded.cartociudad, 'requests to CartoCiudad').toEqual([]);
  });

  test('a search type stored as true, which turns on Navarra\'s IDENA settings, is not sent', async ({ page }) => {
    await onlySearchTask(page, STORED_TRUE_TASK_ID);

    const recorded = await routeGeocoders(page);
    const [task] = await openSearch(page);
    expect(task.parameters ?? {}).not.toHaveProperty('municipality');
    await type(page, 'gava');
    await expect(results(page).locator('li.tc-header').first()).toContainText('Spain (IGN CartoCiudad)');
    expect(recorded.idena, 'requests to IDENA').toEqual([]);
  });

  test('a search type on another WFS, stored under its 1.2 name, still searches there', async ({ page, playwright }) => {
    const placename = {
      url: 'https://search.example.org/wfs',
      featurePrefix: 'base',
      geometryName: 'the_geom',
      featureType: 'toponyms',
      dataIdProperty: ['gid'],
      queryProperties: { firstQueryWord: ['nom'] },
      suggestionListHead: { label: 'search.list.placename', color: 'strokeColor' },
      outputProperties: ['nom', 'gid'],
      outputFormatLabel: '{0}',
    };
    await storeSearchParameters(playwright.request, [{ name: 'placename', type: 'object', value: JSON.stringify(placename) }]);
    await onlySearchTask(page);
    const searched: string[] = [];
    await page.context().route(/search\.example\.org/, async (route) => {
      searched.push(route.request().url());
      await route.abort();
    });

    await routeGeocoders(page);
    const [task] = await openSearch(page);
    expect(task.parameters).toMatchObject({ placename });
    await type(page, 'gava');
    // SITNA asks the type's WFS for its capabilities first; this route aborts the request.
    await expect.poll(() => searched[0]).toMatch(/^https:\/\/search\.example\.org\/wfs\?/);
  });
});

/** The search layer's feature count, and whether the map view holds Gavà's centre (1.98 E, 41.30 N). */
function drawnResult(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { TC: any };
    const map = w.TC.Map.get(document.querySelector('.tc-map'));
    const search = map.getControlsByClass('TC.control.Search')[0];
    const [x, y] = w.TC.Util.reproject([1.98, 41.3], 'EPSG:4326', map.crs);
    const [minX, minY, maxX, maxY] = map.getExtent();
    return {
      features: search?.layer?.features?.length ?? 0,
      centreInsideExtent: x > minX && x < maxX && y > minY && y < maxY,
    };
  });
}
