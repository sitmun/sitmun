import { expect, test, type APIRequestContext } from '@playwright/test';

import { urls } from '../ports.mjs';
import { type ProfileTask } from './helpers/print-map';
import { type ProxiedLayer, recordLayerRoute, removeLayer, seedProxiedLayer } from './helpers/proxied-layer';
import { attach, onlySearchTask, openSearch, results, setSearchParameters, type } from './helpers/search';
import { loginAdmin } from './helpers/tasks';

type IgnRequest = { method: string; request: string; outputFormat: string; filter: string };

const GN = 'http://inspire.ec.europa.eu/schemas/gn/4.0';
const BASE = 'http://inspire.ec.europa.eu/schemas/base/3.3';
const NAME = 'gn:name/gn:GeographicalName/gn:spelling/gn:SpellingOfName/gn:text';
const ID = 'gn:inspireId/base:Identifier/base:localId';

/**
 * A place-name type on IGN's INSPIRE WFS: GeoJSON as IGN names it, fields named by their path in the nested
 * properties, and the namespaces of the path prefixes.
 */
const placeNames = (cartography: number) => ({
  layer: { sitmunRef: 'layer', id: cartography },
  outputFormat: 'application/geo+json',
  namespaces: { gn: GN, base: BASE },
  dataIdProperty: [ID],
  queryProperties: { firstQueryWord: [NAME] },
  outputProperties: [NAME],
  suggestionListHeader: { labelKey: 'IGN place names', colorSource: 'strokeColor' },
  suggestionTemplate: '{0}',
  styles: [{ point: { radius: 6, strokeColor: '#c62828', strokeWidth: 2, fillColor: '#c62828', fillOpacity: 0.3 } }],
  parserPattern: '^[A-Za-z]',
});

async function ignLog(admin: APIRequestContext): Promise<IgnRequest[]> {
  const response = await admin.get(`${urls.wmsStub}/wfs-ign/log`);
  return (await response.json()) as IgnRequest[];
}

test.describe('Map search box on an IGN INSPIRE WFS layer', () => {
  let admin: APIRequestContext;
  const layers: ProxiedLayer[] = [];

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
  });

  test.afterEach(async () => {
    await setSearchParameters(admin, null);
  });

  test.afterAll(async () => {
    for (const layer of layers) await removeLayer(admin, layer);
    await admin.dispose();
  });

  test('a place-name type lists IGN names read from nested properties and loads the picked place', async ({ page }, testInfo) => {
    const layer = await seedProxiedLayer(admin, { name: 'E2E IGN place names', serviceURL: `${urls.wmsStub}/wfs-ign`, typeName: 'gn:NamedPlace' });
    layers.push(layer);
    await setSearchParameters(admin, [
      { name: 'customSearchTypes', type: 'array', value: JSON.stringify([placeNames(layer.cartography)]) },
      // CartoCiudad also finds Gavarda; only this layer may answer.
      { name: 'ignGeocoder', type: 'boolean', value: 'false' },
    ]);
    await onlySearchTask(page);
    const tasks: ProfileTask[] = await openSearch(page);
    expect(tasks[0].parameters?.['customSearchTypes'], 'the profile keeps the type').toEqual([
      expect.objectContaining({ layer: `layer/${layer.cartography}`, namespaces: { gn: GN, base: BASE } }),
    ]);
    await admin.delete(`${urls.wmsStub}/wfs-ign/log`);
    const routed = recordLayerRoute(page, layer);

    await type(page, 'Gavar');
    await page.waitForLoadState('networkidle');
    await attach(page, testInfo, 'search-inspire-before');
    const suggestion = results(page).locator('li[data-role] a', { hasText: 'Gavarda' });
    await expect(suggestion.first(), 'a suggestion read from the nested name').toBeVisible({ timeout: 30_000 });
    await expect(results(page).locator('li[data-role] a', { hasText: 'Gavadà' }), 'Gavar* leaves Gavadà out').toHaveCount(0);
    await attach(page, testInfo, 'search-inspire-after');

    const typing = (await ignLog(admin)).find((entry) => entry.request === 'getfeature');
    expect(typing?.outputFormat, 'the typing GetFeature asks for GeoJSON as IGN names it').toBe('application/geo+json');
    expect(typing?.filter, 'the filter declares the gn prefix').toContain(`xmlns:gn="${GN}"`);

    await admin.delete(`${urls.wmsStub}/wfs-ign/log`);
    const typed = routed.length;
    await suggestion.first().click();
    await expect.poll(() => routed.slice(typed).filter((seen) => seen.request === 'getfeature').length).toBeGreaterThan(0);
    const pick = routed.slice(typed).find((seen) => seen.request === 'getfeature')!;
    expect(pick.response.status(), 'the picked place is read through the layer route').toBe(200);
    const picked = (await ignLog(admin)).filter((entry) => entry.request === 'getfeature');
    expect(picked.map((entry) => entry.outputFormat), 'the picked place asks for GeoJSON').toContain('application/geo+json');
    expect(picked.some((entry) => entry.filter.includes(`xmlns:base="${BASE}"`)), JSON.stringify(picked)).toBe(true);
    await attach(page, testInfo, 'search-inspire-result');
  });
});
