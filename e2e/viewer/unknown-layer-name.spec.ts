import { expect, test } from '@playwright/test';
import { cleanUp, createLeaf, loadLeaf, loginAdmin, openMap, type Created } from './helpers/leaf';
import { urls } from '../ports.mjs';

/**
 * #568: a layer name the WMS does not publish (an ArcGIS group ID in AMB topografia_1000)
 * must not stop the names the WMS does publish from drawing, and the map says which it dropped.
 */
const PUBLISHED = 'DTE50_MUN';
const UNPUBLISHED = 'E2E_NOT_IN_CAPABILITIES';
const TITLE = 'E2E layer with an unpublished name';

test('a layer name missing from the capabilities does not stop the other names drawing', async ({
  page,
  playwright,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    await createLeaf(admin, created, {
      title: TITLE,
      serviceURL: `${urls.wmsStub}/wms`,
      isProxied: false,
      layers: [PUBLISHED, UNPUBLISHED],
    });

    await openMap(page);
    const getMap = page.waitForResponse(
      (response) =>
        /REQUEST=GetMap/i.test(response.url()) &&
        new URL(response.url()).searchParams.get('LAYERS') === PUBLISHED,
      { timeout: 60_000 },
    );
    await loadLeaf(page, created);

    // api-sitna toasts last 5 s, so check before waiting for the GetMap.
    const toast = page.locator('.tc-toast').filter({ hasText: UNPUBLISHED });
    await expect(toast).toBeVisible({ timeout: 30_000 });
    await expect(toast).toContainText(TITLE);
    await expect(toast).not.toContainText(PUBLISHED);

    const response = await getMap;
    expect(response.headers()['content-type']).toBe('image/png');
    expect(errors.filter((message) => message.includes('isRaster'))).toEqual([]);
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});
