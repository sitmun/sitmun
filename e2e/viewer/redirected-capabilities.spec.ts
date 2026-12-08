import { expect, test } from '@playwright/test';
import { APP_ID, TERRITORY_ID } from './fixtures';
import { cleanUp, createLeaf, loadLeaf, loginAdmin, openMap, type Created } from './helpers/leaf';
import { urls } from '../ports.mjs';

/**
 * #502: AMB topografia_1000 answers its published URL with a 307, and its capabilities
 * advertise the redirect target. The stub repeats that, refuses `STYLES=`, and wants one
 * STYLES entry per LAYERS name, so a GetMap renders only through the proxy, which adds
 * the service STYLES row.
 */
const LAYERS = ['1', '2'];

test('a proxied WMS whose capabilities come from a redirect draws through the proxy', async ({
  page,
  playwright,
}) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    await createLeaf(admin, created, {
      title: 'E2E AMB redirected WMS',
      serviceURL: `${urls.wmsStub}/amb/wms`,
      isProxied: true,
      layers: LAYERS,
      styles: LAYERS.map(() => 'default').join(','),
    });

    await openMap(page);
    const getMap = page.waitForResponse(
      (response) =>
        /REQUEST=GetMap/i.test(response.url()) &&
        new URL(response.url()).searchParams.get('LAYERS') === LAYERS.join(','),
      { timeout: 60_000 },
    );
    await loadLeaf(page, created);

    const response = await getMap;
    expect(response.url(), 'GetMap must use the proxy, not the redirect target').toContain(
      `${urls.viewer}/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WMS/${created.service}/`,
    );
    expect(response.headers()['content-type']).toBe('image/png');
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});
