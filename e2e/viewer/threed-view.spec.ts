import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { urls } from '../ports.mjs';
import { APP_ID, isBackendRequest, readViewerCredentials, TERRITORY_ID } from './fixtures';
import { boxTileset } from './helpers/box-tileset';
import { pointCloudTileset } from './helpers/point-cloud-tileset';
import { loginAdmin } from './helpers/tasks';
import { ADMIN_JSON } from './helpers/wfs-t';

/**
 * The 3D view element is the viewer's own (`controlDefaults` `sitna.threed.div`), not a task option:
 * an id the page lacks breaks 3D. Saving a `div` row on the 3D View task answers 400, and the view
 * opens in `#tc-slot-threed`. No seed background has EPSG:4326 tiles, so the globe is blank until
 * the task names a 3D basemap (`baseLayer`): the viewer sends that layer as every basemap's
 * `fallbackLayer`, and SITNA draws it in 3D when it cannot draw the basemap. The basemap test
 * reads the PNOA WMS at www.ign.es, so it needs that service.
 *
 * The task also names the terrain servers (`terrain`, `terrainFallback`) and the 3D Tiles scenes
 * (`scenes`) of SITNA's Scenes control. Those tests answer for hosts under `sitmun.test` themselves.
 * The default terrain is IGN's at qm-mdt.idee.es, so every test that opens 3D with it reads that
 * service.
 */
// Seeded basic task on sitna.threed.
const THREED_TASK_ID = 27;
// Seed layer PNOA (WMS service 10002), which the viewer user's role reaches in the territory.
const PNOA_LAYER_ID = 10003;
const PNOA_URL = 'https://www.ign.es/wms-inspire/pnoa-ma';
const mapUrl = `/user/map/${APP_ID}/${TERRITORY_ID}`;
// IGN's national quantized mesh, the viewer default, and SITNA's own terrain, which it replaces.
const IGN_TERRAIN = 'https://qm-mdt.idee.es/1.0.0/terrain/';
const IGN_ATTRIBUTION = 'CC BY 4.0 scne.es';
const NAVARRA_TERRAIN = 'idena.navarra.es/cesiumTerrain';
const TERRAIN_URL = 'https://terrain.sitmun.test/5m/';
const FALLBACK_URL = 'https://fallback.sitmun.test/terrain/';
const IGN_FALLBACK = { url: IGN_TERRAIN, noDataValue: 0, type: 'QM' };
const SCENE_URL = 'https://scenes.sitmun.test/buildings/tileset.json';
// One red box 200 m wide in Barcelona's Eixample.
const BOX_AT = { lon: 2.1744, lat: 41.4036 };
const BOX = boxTileset(BOX_AT.lon, BOX_AT.lat);
const CLOUD_URL = 'https://scenes.sitmun.test/cloud/tileset.json';
const CLOUD = pointCloudTileset(BOX_AT.lon, BOX_AT.lat);
// The Scenes control's labels for a point cloud in two interface languages. SITNA ships the en-US
// strings; the viewer's map style ships the ca-ES ones, a locale SITNA lacks.
const POINT_CLOUD_LABELS = [
  { language: 'en', locale: 'en-US', heading: '3D Scenes', pointSize: 'Point size', styles: ['RGB', 'Classification', 'Height'] },
  { language: 'ca', locale: 'ca-ES', heading: 'Escenes 3D', pointSize: 'Mida del punt', styles: ['RGB', 'Classificació', 'Alçada'] },
];
// Montserrat's summit as IGN's 25 m WCS grid places it.
const SUMMIT = { lon: 1.8115, lat: 41.6055, height: 1229 };

async function setTaskRows(admin: APIRequestContext, rows: unknown[]): Promise<void> {
  const response = await admin.patch(`/backend/api/tasks/${THREED_TASK_ID}`, {
    headers: ADMIN_JSON,
    data: { properties: rows.length ? { parameters: rows } : null },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

async function openMap(page: Page): Promise<void> {
  const credentials = await readViewerCredentials();
  await page.goto('/auth/login');
  await page.locator('input[name="username"]').fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  const account = page.waitForResponse((response) => isBackendRequest(response, '/account', 'GET') && response.ok());
  await page.locator('form .login-button button').click();
  await account;
  await page.goto(mapUrl, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.tc-ctl-3d-btn')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('.map-loading-overlay')).toBeHidden({ timeout: 90_000 });
}

function on3D(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const TC = (window as unknown as { TC?: { getMap?: (el: Element) => any } }).TC;
    return Array.from(document.querySelectorAll('.tc-map, #mapa'))
      .map((el) => TC?.getMap?.(el))
      .some((map) => map?.on3DView);
  });
}

/**
 * The height at a point of the terrain the 3D view draws: the tile SITNA's terrain provider gives for
 * `level`, read as Cesium's `sampleTerrain` does. A point with no terrain reads 0, the ellipsoid.
 */
function terrainHeight(page: Page, lon: number, lat: number, level = 15): Promise<number> {
  return page.evaluate(async ([lon, lat, level]) => {
    const w = window as unknown as { TC?: { getMap?: (el: Element) => any }; cesium: any };
    const map = Array.from(document.querySelectorAll('.tc-map, #mapa'))
      .map((el) => w.TC?.getMap?.(el))
      .find((candidate) => candidate?.on3DView);
    const provider = map.view3D.viewer.terrainProvider;
    const position = w.cesium.Cartographic.fromDegrees(lon, lat);
    const tile = provider.tilingScheme.positionToTileXY(position, level);
    const data = await provider.requestTileGeometry(tile.x, tile.y, level);
    const rectangle = provider.tilingScheme.tileXYToRectangle(tile.x, tile.y, level);
    return data.interpolateHeight(rectangle, position.longitude, position.latitude);
  }, [lon, lat, level] as const);
}

/** Turns the 3D camera to look at a point from `range` metres, 30° down, and waits for the globe. */
async function lookAt(page: Page, lon: number, lat: number, height: number, range: number): Promise<void> {
  await page.evaluate(([lon, lat, height, range]) => {
    const w = window as unknown as { TC?: { getMap?: (el: Element) => any }; cesium: any };
    const map = Array.from(document.querySelectorAll('.tc-map, #mapa'))
      .map((el) => w.TC?.getMap?.(el))
      .find((candidate) => candidate?.on3DView);
    const viewer = map.view3D.viewer;
    const c = w.cesium;
    viewer.camera.lookAt(c.Cartesian3.fromDegrees(lon, lat, height), new c.HeadingPitchRange(0, c.Math.toRadians(-30), range));
    viewer.camera.lookAtTransform(c.Matrix4.IDENTITY);
    viewer.scene.requestRender();
  }, [lon, lat, height, range] as const);
  await expect.poll(() => globeLoaded(page), { timeout: 90_000 }).toBe(true);
}

/** Whether Cesium has loaded every globe tile the 3D camera sees. */
function globeLoaded(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const w = window as unknown as { TC?: { getMap?: (el: Element) => any } };
    const map = Array.from(document.querySelectorAll('.tc-map, #mapa'))
      .map((el) => w.TC?.getMap?.(el))
      .find((candidate) => candidate?.on3DView);
    map.view3D.viewer.scene.requestRender();
    return map.view3D.viewer.scene.globe.tilesLoaded;
  });
}

/** The root tile of the Cesium tileset loaded from `url`: whether its content and the tileset have loaded. */
function sceneTile(page: Page, url: string): Promise<{ contentReady: boolean; tilesLoaded: boolean } | null> {
  return page.evaluate((url) => {
    const w = window as unknown as { TC?: { getMap?: (el: Element) => any }; cesium: any };
    const map = Array.from(document.querySelectorAll('.tc-map, #mapa'))
      .map((el) => w.TC?.getMap?.(el))
      .find((candidate) => candidate?.on3DView);
    const primitives = (collection: any): any[] => Array.from({ length: collection.length }, (_, i) => collection.get(i))
      .flatMap((primitive) => (typeof primitive?.get === 'function' && 'length' in primitive ? primitives(primitive) : [primitive]));
    const tileset = primitives(map.view3D.viewer.scene.primitives)
      .find((primitive) => primitive instanceof w.cesium.Cesium3DTileset && primitive.resource?.url?.startsWith(url));
    map.view3D.viewer.scene.requestRender();
    return tileset ? { contentReady: !!tileset.root?.contentReady, tilesLoaded: !!tileset.tilesLoaded } : null;
  }, url);
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test.describe('3D view element', () => {
  let admin: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
  });

  test.afterAll(async () => {
    await setTaskRows(admin, []).catch(() => undefined);
    await admin.dispose();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
  });

  test('saving a view element on the 3D View task answers 400', async () => {
    const response = await admin.patch(`/backend/api/tasks/${THREED_TASK_ID}`, {
      headers: ADMIN_JSON,
      data: { properties: { parameters: [{ name: 'div', type: 'string', value: 'map-3d' }] } },
    });
    expect(response.status()).toBe(400);
  });

  test('the 3D view opens in the viewer\'s own element', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await openMap(page);
    await page.locator('.tc-ctl-3d-btn').click();
    await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(true);
    await expect(page.locator('#tc-slot-threed .cesium-widget canvas')).toBeVisible();
    await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
    await shot(page, testInfo, 'threed-view');
  });

  test('with no terrain stored, the 3D view asks IGN\'s terrain and no fallback', async ({ page }) => {
    test.setTimeout(240_000);
    const asked: string[] = [];
    page.on('request', (request) => asked.push(request.url()));
    await openMap(page);
    await page.locator('.tc-ctl-3d-btn').click();
    await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(true);
    await expect.poll(() => asked, { timeout: 90_000 }).toContain(`${IGN_TERRAIN}layer.json`);
    await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
    const layerJsons = asked.filter((url) => url.split('?')[0].endsWith('/layer.json'));
    expect([...new Set(layerJsons.map((url) => url.split('?')[0]))], 'terrain servers asked').toEqual([`${IGN_TERRAIN}layer.json`]);
    expect(asked.filter((url) => url.includes(NAVARRA_TERRAIN)), 'SITNA\'s own terrain is not asked').toEqual([]);
  });

  test('the attribution line credits the terrain while the 3D view is open', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await openMap(page);
    const attribution = page.locator('sitna-attribution');
    await expect(attribution).toBeVisible();
    await expect(attribution).not.toContainText(IGN_ATTRIBUTION);

    await page.locator('.tc-ctl-3d-btn').click();
    await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(true);
    await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
    await attribution.locator('.tc-ctl-attrib-cmd').click();
    await expect(attribution.getByText(IGN_ATTRIBUTION)).toBeVisible();
    await shot(page, testInfo, 'threed-terrain-attribution');

    await page.locator('.tc-ctl-3d-btn').click();
    await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(false);
    await expect(attribution).not.toContainText(IGN_ATTRIBUTION);
  });

  test('the 3D view asks the terrain servers the 3D View task names', async ({ page }) => {
    test.setTimeout(240_000);
    await setTaskRows(admin, [
      { name: 'terrain', type: 'object', value: JSON.stringify({ url: TERRAIN_URL }) },
      // IGN's terrain stays last, so the globe has relief when the two below answer 404.
      { name: 'terrainFallback', type: 'array', value: JSON.stringify([{ type: 'QM', url: FALLBACK_URL, noDataValue: 0 }, IGN_FALLBACK]) },
    ]);
    try {
      const asked: string[] = [];
      page.on('request', (request) => asked.push(request.url()));
      // context.route also sees the request when the viewer service worker makes it (Chromium).
      await page.context().route(/^https:\/\/(terrain|fallback)\.sitmun\.test\//, (route) => route.fulfill({ status: 404 }));

      await openMap(page);
      await page.locator('.tc-ctl-3d-btn').click();
      await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(true);
      await expect.poll(() => asked, { timeout: 90_000 }).toContain(`${TERRAIN_URL}layer.json`);
      await expect.poll(() => asked, { timeout: 90_000 }).toContain(`${FALLBACK_URL}layer.json`);
      await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
      expect(asked.filter((url) => url.includes(NAVARRA_TERRAIN)), 'SITNA\'s own terrain is not asked').toEqual([]);
    } finally {
      await setTaskRows(admin, []);
    }
  });

  test('the 3D view finishes loading when a fallback terrain after IGN\'s has no tiles', async ({ page }) => {
    test.setTimeout(240_000);
    await setTaskRows(admin, [
      { name: 'terrain', type: 'object', value: JSON.stringify({ url: IGN_TERRAIN }) },
      { name: 'terrainFallback', type: 'array', value: JSON.stringify([{ type: 'QM', url: FALLBACK_URL, noDataValue: 0 }]) },
    ]);
    try {
      await page.context().route(/^https:\/\/fallback\.sitmun\.test\//, (route) => route.fulfill({ status: 404 }));
      await openMap(page);
      await page.locator('.tc-ctl-3d-btn').click();
      await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(true);
      await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
      await expect.poll(() => globeLoaded(page), { timeout: 30_000 }).toBe(true);
    } finally {
      await setTaskRows(admin, []);
    }
  });

  test('the globe has the relief of the terrain the 3D View task names', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await setTaskRows(admin, [
      { name: 'baseLayer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'layer', id: PNOA_LAYER_ID }) },
      { name: 'terrain', type: 'object', value: JSON.stringify({ url: IGN_TERRAIN }) },
      { name: 'terrainFallback', type: 'array', value: JSON.stringify([IGN_FALLBACK]) },
    ]);
    try {
      await openMap(page);
      await page.locator('.tc-ctl-3d-btn').click();
      await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(true);
      await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
      expect(Math.abs((await terrainHeight(page, SUMMIT.lon, SUMMIT.lat)) - SUMMIT.height), 'Montserrat summit').toBeLessThan(40);
      await lookAt(page, SUMMIT.lon, SUMMIT.lat, SUMMIT.height, 6_000);
      await shot(page, testInfo, 'threed-terrain-relief');
    } finally {
      await setTaskRows(admin, []);
    }
  });

  test('the 3D view lists the scenes the 3D View task names', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await setTaskRows(admin, [
      { name: 'scenes', type: 'array', value: JSON.stringify([{ title: 'E2E buildings', url: SCENE_URL }]) },
    ]);
    try {
      const asked: string[] = [];
      page.on('request', (request) => asked.push(request.url()));
      await page.context().route(/^https:\/\/scenes\.sitmun\.test\//, (route) => {
        const headers = { 'Access-Control-Allow-Origin': '*' };
        return route.request().url().split('?')[0].endsWith('/box.glb')
          ? route.fulfill({ body: BOX.glb, contentType: 'model/gltf-binary', headers })
          : route.fulfill({ json: BOX.tileset, headers });
      });

      await openMap(page);
      // SITNA adds the control when the 3D view first opens, collapsed, at the end of the Layers panel.
      const scenes = page.locator('sitna-3d-scenes');
      await expect(scenes).toHaveCount(0);
      await page.locator('.tc-ctl-3d-btn').click();
      await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(true);
      await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
      const panel = page.locator('.tc-tools-panel');
      await panel.locator('> h1.tc-panel-tab').click();
      await scenes.locator('h2').click();
      const item = scenes.locator('.tc-ctl-scenes-list-item', { hasText: 'E2E buildings' });
      await expect(item).toBeVisible();
      expect(asked, 'a scene is asked for only once shown').not.toContain(SCENE_URL);

      await item.locator('.tc-ctl-scenes-list-show').click();
      await expect.poll(() => asked, { timeout: 90_000 }).toContain(SCENE_URL);
      await expect(item.locator('.tc-ctl-scenes-list-zoom')).toBeEnabled();
      // The opacity slider's thumb, taller than its 2px track, clears the title above it.
      const title = await item.locator('span').evaluate((span) => {
        const range = document.createRange();
        range.selectNodeContents(span.firstChild as Node);
        return range.getBoundingClientRect().bottom;
      });
      const slider = await item.locator('input[type="range"]').boundingBox();
      expect((slider?.y ?? 0) - title, 'gap between the scene title and its slider').toBeGreaterThanOrEqual(8);
      await panel.evaluate((element) => Promise.all(
        element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)),
      ));
      const path = testInfo.outputPath('threed-scenes-panel.png');
      await panel.screenshot({ path });
      await testInfo.attach('threed-scenes-panel', { path, contentType: 'image/png' });

      // In view, the scene's one tile has its box loaded and drawn by Cesium. The camera is turned to
      // it here: SITNA's zoom button left the box below the camera's view in a browser run.
      await lookAt(page, BOX_AT.lon, BOX_AT.lat, 100, 1_500);
      await expect.poll(() => sceneTile(page, SCENE_URL), { timeout: 90_000 }).toEqual({ contentReady: true, tilesLoaded: true });
      await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
      await shot(page, testInfo, 'threed-scene-box');
    } finally {
      await setTaskRows(admin, []);
    }
  });

  for (const labels of POINT_CLOUD_LABELS) {
    test.describe(`in ${labels.locale}`, () => {
      test('a point cloud scene labels its point size and colour choices', async ({ page }, testInfo) => {
        test.setTimeout(240_000);
        await setTaskRows(admin, [
          { name: 'scenes', type: 'array', value: JSON.stringify([{ title: 'E2E cloud', url: CLOUD_URL }]) },
        ]);
        try {
          await page.context().route(/^https:\/\/scenes\.sitmun\.test\//, (route) => {
            const headers = { 'Access-Control-Allow-Origin': '*' };
            return route.request().url().split('?')[0].endsWith('/cloud.pnts')
              ? route.fulfill({ body: CLOUD.pnts, contentType: 'application/octet-stream', headers })
              : route.fulfill({ json: CLOUD.tileset, headers });
          });
          // The language the viewer's switcher stores, which wins over the browser's.
          await page.addInitScript((language) => localStorage.setItem('language', language), labels.language);
          await openMap(page);
          await page.locator('.tc-ctl-3d-btn').click();
          await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(true);
          await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
          await lookAt(page, BOX_AT.lon, BOX_AT.lat, 10, 1_500);
          const panel = page.locator('.tc-tools-panel');
          await panel.locator('> h1.tc-panel-tab').click();
          const scenes = page.locator('sitna-3d-scenes');
          await scenes.locator('h2').click();
          const item = scenes.locator('.tc-ctl-scenes-list-item', { hasText: 'E2E cloud' });
          await item.locator('.tc-ctl-scenes-list-show').click();
          const pointSize = item.locator('.tc-ctl-scenes-list-pointSize');
          const style = item.locator('.tc-ctl-scenes-list-attribute');
          // SITNA shows both only once the shown tileset declares the point compression extension.
          await expect(pointSize).toBeVisible({ timeout: 90_000 });
          await expect(style).toBeVisible();
          await style.selectOption('2');
          await panel.evaluate((element) => Promise.all(
            element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)),
          ));
          const path = testInfo.outputPath(`threed-scenes-pointcloud-${labels.locale}.png`);
          await scenes.screenshot({ path });
          await testInfo.attach(`threed-scenes-pointcloud-${labels.locale}`, { path, contentType: 'image/png' });

          await expect(scenes.locator('h2')).toHaveText(labels.heading);
          await expect(pointSize).toHaveAttribute('title', labels.pointSize);
          await expect(style.locator('option')).toHaveText(labels.styles);
        } finally {
          await setTaskRows(admin, []);
        }
      });
    });
  }

  test('the globe paints the layer the 3D View task names', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await setTaskRows(admin, [
      { name: 'baseLayer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'layer', id: PNOA_LAYER_ID }) },
    ]);
    try {
      // GetMap requests to PNOA in geographic coordinates: only the 3D view asks for them.
      const pending = new Set<string>();
      let painted = 0;
      const geographic = (url: string): boolean => {
        if (!url.startsWith(PNOA_URL)) return false;
        const params = new Map([...new URL(url).searchParams].map(([key, value]) => [key.toUpperCase(), value]));
        // Cesium asks WMS 1.3.0 for CRS:84, geographic coordinates in longitude, latitude order.
        return params.get('REQUEST') === 'GetMap' && ['CRS:84', 'EPSG:4326'].includes(params.get('CRS') ?? params.get('SRS') ?? '');
      };
      page.on('request', (request) => {
        if (geographic(request.url())) pending.add(request.url());
      });
      page.on('response', (response) => {
        if (pending.delete(response.url()) && response.ok()) painted += 1;
      });
      page.on('requestfailed', (request) => pending.delete(request.url()));

      await openMap(page);
      expect(painted + pending.size, 'no geographic imagery before 3D').toBe(0);
      await page.locator('.tc-ctl-3d-btn').click();
      await expect.poll(() => on3D(page), { timeout: 90_000 }).toBe(true);
      await expect.poll(() => painted, { timeout: 90_000 }).toBeGreaterThan(0);
      await expect(page.locator('.tc-ctl-3d-btn')).toBeEnabled({ timeout: 90_000 });
      await expect.poll(() => pending.size, { timeout: 90_000 }).toBe(0);
      await shot(page, testInfo, 'threed-view-basemap');
    } finally {
      await setTaskRows(admin, []);
    }
  });
});
