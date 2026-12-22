import { expect, test } from '@playwright/test';
import { cleanUp, createLeaf, loadLeaf, loginAdmin, openMap, type Created } from './helpers/leaf';
import { urls } from '../ports.mjs';

const PUBLISHED = 'DTE50_MUN';
const UNPUBLISHED = 'E2E_NOT_IN_CAPABILITIES';
const TITLE = 'E2E layer with an unpublished name';

for (const isProxied of [false, true])
  test(`a layer name missing from the capabilities does not stop the other names drawing, ${isProxied ? 'proxied' : 'direct'} (#568)`, async ({
  page,
  playwright,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    await createLeaf(admin, created, {
      title: TITLE,
      serviceURL: `${urls.wmsStub}/wms`,
      isProxied,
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
    await expect(page.locator('.tc-map canvas, canvas').first()).toBeVisible();
    const path = testInfo.outputPath('unknown-layer-name.png');
    await page.screenshot({ path });
    await testInfo.attach('unknown-layer-name', { path, contentType: 'image/png' });
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('image/png');
    expect(errors.filter((message) => message.includes('isRaster'))).toEqual([]);
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});
