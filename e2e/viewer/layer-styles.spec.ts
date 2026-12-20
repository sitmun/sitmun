import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from '@playwright/test';
import {
  APP_ID,
  CHECKBOX_LOAD_FOLDER_TITLE,
  CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID,
  NON_RADIO_ROOT_FOLDER_TITLE,
  TERRITORY_ID,
  isBackendRequest,
  readViewerCredentials,
} from './fixtures';
import { urls } from '../ports.mjs';
import { openLegendPanel, waitLegendSettled } from './helpers/legend';

/**
 * The layer Styles tab reaches GetMap. The stub's /amb/WMSServer refuses `STYLES=` and wants one
 * STYLES entry per LAYERS name, like the ArcGIS Server behind AMB topografia_1000 (#502).
 */
const ADMIN_HEADERS = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
const API = 'http://localhost/api';
const LAYERS = ['1', '2'];

type Created = { service?: number; cartography?: number; node?: number };

/** Seed cartography group `Background Map` (type F), the background of APP_ID. */
const BACKGROUND_GROUP_ID = 10002;

for (const isProxied of [false, true]) {
  test(`the default style reaches GetMap once per layer name (${isProxied ? 'proxied' : 'direct'})`, async ({
    page,
    playwright,
  }) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    const created: Created = {};
    try {
      await loginAdmin(admin);
      await createStyledLeaf(admin, created, { isProxied });

      const response = await loadLeaf(page, created);
      expect(new URL(response.url()).searchParams.get('STYLES')).toBe('default,default');
      expect(response.headers()['content-type']).toBe('image/png');

      const narrowed = page.waitForResponse(
        (next) =>
          /REQUEST=GetMap/i.test(next.url()) &&
          new URL(next.url()).searchParams.get('LAYERS') === '2',
        { timeout: 30_000 },
      );
      await page.evaluate(async () => {
        const TC = (window as unknown as { TC?: { Map?: { get: (el: Element) => any } } }).TC;
        const map = TC?.Map?.get(document.querySelector('.tc-map') as Element);
        const layer = map?.workLayers?.find(
          (candidate: { names?: string[] }) => candidate.names?.join(',') === '1,2',
        );
        await layer.setLayerNames(['2']);
      });
      const afterChange = await narrowed;
      expect(new URL(afterChange.url()).searchParams.get('STYLES')).toBe('default');
      // The proxy answers a layer's URL only for its full name set, so only the direct case draws.
      if (!isProxied) {
        expect(afterChange.headers()['content-type']).toBe('image/png');
      }
    } finally {
      await cleanUp(admin, created);
      await admin.dispose();
    }
  });
}

for (const isProxied of [false, true]) {
  test(`a tree node style overrides the layer default style (${isProxied ? 'proxied' : 'direct'})`, async ({
    page,
    playwright,
  }) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    const created: Created = {};
    try {
      await loginAdmin(admin);
      await createStyledLeaf(admin, created, { isProxied, nodeStyle: 'alt' });

      const response = await loadLeaf(page, created);
      expect(new URL(response.url()).searchParams.get('STYLES')).toBe('alt,alt');
      expect(response.headers()['content-type']).toBe('image/png');
    } finally {
      await cleanUp(admin, created);
      await admin.dispose();
    }
  });
}

for (const isProxied of [false, true]) {
  test(`with no style, STYLES has one empty entry per layer name (${isProxied ? 'proxied' : 'direct'})`, async ({
    page,
    playwright,
  }) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    const created: Created = {};
    try {
      await loginAdmin(admin);
      await createStyledLeaf(admin, created, { isProxied, noDefaultStyle: true });

      // WMS 1.3.0 7.3.3.4 allows `STYLES=,` for two default styles; AMB refuses a bare `STYLES=`.
      const response = await loadLeaf(page, created);
      expect(new URL(response.url()).searchParams.get('STYLES')).toBe(',');
      expect(response.headers()['content-type']).toBe('image/png');

      const narrowed = page.waitForResponse(
        (next) =>
          /REQUEST=GetMap/i.test(next.url()) &&
          new URL(next.url()).searchParams.get('LAYERS') === '1,2,3',
        { timeout: 30_000 },
      );
      await page.evaluate(async () => {
        const TC = (window as unknown as { TC?: { Map?: { get: (el: Element) => any } } }).TC;
        const map = TC?.Map?.get(document.querySelector('.tc-map') as Element);
        const layer = map?.workLayers?.find(
          (candidate: { names?: string[] }) => candidate.names?.join(',') === '1,2',
        );
        await layer.setLayerNames(['1', '2', '3']);
      });
      const afterChange = await narrowed;
      expect(new URL(afterChange.url()).searchParams.get('STYLES')).toBe(',,');
    } finally {
      await cleanUp(admin, created);
      await admin.dispose();
    }
  });
}

/**
 * The Loaded Layers legend of a WMS layer is the LegendURL of the style GetMap asks for. The stub
 * lists `alt` before `default`, so a legend taken from the first style shows the wrong swatch.
 */
for (const [name, options, expected] of [
  ['its default style', {}, 'default'],
  ['the tree node style', { nodeStyle: 'alt' }, 'alt'],
] as const) {
  test(`a WMS layer legend shows ${name}`, async ({ page, playwright }, testInfo) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    const created: Created = {};
    try {
      await loginAdmin(admin);
      await createStyledLeaf(admin, created, { isProxied: false, ...options });

      const response = await loadLeaf(page, created);
      expect(new URL(response.url()).searchParams.get('STYLES')).toBe(`${expected},${expected}`);
      const row = page.locator('#tc-slot-wlm li.tc-ctl-wlm-elm[data-layer-id]').first();
      await row.locator('sitna-toggle.tc-ctl-wlm-cb-info').click();
      const path = testInfo.outputPath(`wms-legend-${expected}.png`);
      await row.locator('.tc-ctl-wlm-info').screenshot({ path });
      await testInfo.attach(`wms-legend-${expected}`, { path, contentType: 'image/png' });
      const swatches = row.locator('.tc-ctl-wlm-legend img');
      await expect(swatches).toHaveCount(LAYERS.length, { timeout: 30_000 });
      for (const swatch of await swatches.all()) {
        expect(await swatch.getAttribute('data-img')).toBe(`${urls.wmsStub}/amb/legend/${expected}.png`);
      }
    } finally {
      await cleanUp(admin, created);
      await admin.dispose();
    }
  });
}

/**
 * The Legend panel of a WMS layer drawn in its tree node style `alt`, not the default style (#561).
 * LEGENDURL shows that style's capabilities LegendURL; LEGENDGRAPHIC asks GetLegendGraphic for
 * that STYLE. The stub draws `alt` blue and the server default red.
 */
test('the Legend panel shows the LegendURL of the style GetMap asks for', async ({ page, playwright }, testInfo) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    await createStyledLeaf(admin, created, { isProxied: false, nodeStyle: 'alt', legendType: 'LEGENDURL' });
    const response = await loadLeaf(page, created);
    expect(new URL(response.url()).searchParams.get('STYLES')).toBe('alt,alt');

    await openLegendPanel(page);
    await waitLegendSettled(page);
    const images = page.locator('#tc-slot-legend sitna-layer-legend img');
    await expect(images.first()).toBeAttached({ timeout: 60_000 });
    await attachLegend(page, testInfo, 'legend-url');
    for (const image of await images.all()) {
      expect((await image.getAttribute('src')) || (await image.getAttribute('data-img'))).toBe(
        `${urls.wmsStub}/amb/legend/alt.png`,
      );
    }
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});

test('the Legend panel asks GetLegendGraphic for the style GetMap asks for', async ({ page, playwright }, testInfo) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  const legendGraphics: URL[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    const param = (name: string) => [...url.searchParams].find(([key]) => key.toUpperCase() === name)?.[1] ?? '';
    if (/^getlegendgraphic$/i.test(param('REQUEST')) && param('FORMAT') === 'image/png') {
      legendGraphics.push(url);
    }
  });
  try {
    await loginAdmin(admin);
    await createStyledLeaf(admin, created, { isProxied: false, nodeStyle: 'alt', legendType: 'LEGENDGRAPHIC' });
    const response = await loadLeaf(page, created);
    expect(new URL(response.url()).searchParams.get('STYLES')).toBe('alt,alt');

    await openLegendPanel(page);
    await expect.poll(() => legendGraphics.length, { timeout: 60_000 }).toBeGreaterThan(0);
    await waitLegendSettled(page);
    await attachLegend(page, testInfo, 'legend-graphic');
    for (const url of legendGraphics) {
      const style = [...url.searchParams].find(([key]) => key.toUpperCase() === 'STYLE')?.[1];
      expect(style, url.toString()).toBe('alt');
    }
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});

/**
 * A fixed legend image on the layer's legend form overrides the style legend, in Loaded Layers
 * as in the Legend panel, even when the capabilities list a LegendURL for the style (#561).
 */
test('Loaded Layers shows the fixed legend image instead of the style legend', async ({ page, playwright }, testInfo) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  const fixed = `${urls.wmsStub}/legend?static=link`;
  try {
    await loginAdmin(admin);
    await createStyledLeaf(admin, created, { isProxied: false, nodeStyle: 'alt', legendType: 'LINK', legendURL: fixed });
    const response = await loadLeaf(page, created);
    expect(new URL(response.url()).searchParams.get('STYLES')).toBe('alt,alt');

    const row = page.locator('#tc-slot-wlm li.tc-ctl-wlm-elm[data-layer-id]').first();
    await row.locator('sitna-toggle.tc-ctl-wlm-cb-info').click();
    const images = row.locator('.tc-ctl-wlm-legend img, .tc-ctl-wlm-custom-legend img');
    await expect(images.first()).toBeAttached({ timeout: 30_000 });
    const path = testInfo.outputPath('wlm-fixed-legend.png');
    await images.first().scrollIntoViewIfNeeded();
    await images.first().screenshot({ path });
    await testInfo.attach('wlm-fixed-legend', { path, contentType: 'image/png' });
    for (const image of await images.all()) {
      expect((await image.getAttribute('data-img')) || (await image.getAttribute('src'))).toBe(fixed);
    }
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});

test('a STYLES row in Service parameters overrides the Styles tab', async ({ page, playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    await createStyledLeaf(admin, created, { isProxied: true, stylesRow: 'custom,custom' });

    const response = await loadLeaf(page, created);
    expect(response.headers()['content-type']).toBe('image/png');
    const upstream = await admin.get(`${urls.wmsStub}/last-query`);
    const { recent } = (await upstream.json()) as {
      recent: Array<{ request?: string; query: Record<string, string> }>;
    };
    const getMaps = recent.filter(
      (query) => query.request === 'getmap' && query.query.LAYERS === LAYERS.join(','),
    );
    expect(getMaps.length).toBeGreaterThan(0);
    expect(getMaps.at(-1)?.query.STYLES).toBe('custom,custom');
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});

/**
 * The Styles tab reaches WMTS GetTile `Style`. The stub layer `styled` lists `alt` before the
 * `isDefault` style `default`, with titles unlike their identifiers, and paints red for
 * `default` and blue for `alt`.
 */
test('a WMTS layer sends its default style as GetTile Style', async ({ page, playwright }, testInfo) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    const title = await createWmtsBackground(admin, created, 'alt');

    const tile = await showBackground(page, title);
    expect(tile.searchParams.get('style')).toBe('alt');
    await attachMap(page, testInfo, 'wmts-style-alt');
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});

test('a WMTS layer with no style sends the capabilities default style', async ({
  page,
  playwright,
}, testInfo) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    const title = await createWmtsBackground(admin, created);

    const tile = await showBackground(page, title);
    expect(tile.searchParams.get('style')).toBe('default');
    await attachMap(page, testInfo, 'wmts-style-default');
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});

test('a WMTS style the capabilities do not list falls back to their default style', async ({
  page,
  playwright,
}) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    const title = await createWmtsBackground(admin, created, 'missing');

    const tile = await showBackground(page, title);
    expect(tile.searchParams.get('style')).toBe('default');
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});

test('a WMTS layer loads from the catalog with its default style (#558)', async ({
  page,
  playwright,
}, testInfo) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    await createWmtsLeaf(admin, created, { defaultStyle: 'alt' });

    const tile = await loadWmtsLeaf(page, created);
    expect(tile.searchParams.get('style')).toBe('alt');
    await attachMap(page, testInfo, 'wmts-leaf-default-style-alt');
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});

test('a tree node style overrides the WMTS layer default style (#558)', async ({
  page,
  playwright,
}) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const created: Created = {};
  try {
    await loginAdmin(admin);
    await createWmtsLeaf(admin, created, { defaultStyle: 'default', nodeStyle: 'alt' });

    const tile = await loadWmtsLeaf(page, created);
    expect(tile.searchParams.get('style')).toBe('alt');
  } finally {
    await cleanUp(admin, created);
    await admin.dispose();
  }
});

/**
 * The Loaded Layers legend of a WMTS layer is the LegendURL of the style its tiles use. The stub's
 * first style is `alt`, so a legend taken from the first style shows the wrong swatch.
 */
for (const [name, options, expected] of [
  ['its default style', { defaultStyle: 'default' }, 'default'],
  ['the tree node style', { defaultStyle: 'default', nodeStyle: 'alt' }, 'alt'],
  ['the capabilities default style when it has none', {}, 'default'],
] as const) {
  test(`a WMTS layer legend shows ${name}`, async ({ page, playwright }, testInfo) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    const created: Created = {};
    try {
      await loginAdmin(admin);
      await createWmtsLeaf(admin, created, options);

      const tile = await loadWmtsLeaf(page, created);
      expect(tile.searchParams.get('style')).toBe(expected);
      const row = page.locator('#tc-slot-wlm li.tc-ctl-wlm-elm[data-layer-id]').first();
      const swatch = row.locator('.tc-ctl-wlm-legend img').first();
      await expect(swatch).toBeAttached({ timeout: 30_000 });
      expect(await swatch.getAttribute('data-img')).toBe(`${urls.wmtsStub}/legend/${expected}.png`);
      await row.locator('sitna-toggle.tc-ctl-wlm-cb-info').click();
      await expect(swatch).toBeVisible();
      const path = testInfo.outputPath(`wmts-legend-${expected}.png`);
      await row.locator('.tc-ctl-wlm-info').screenshot({ path });
      await testInfo.attach(`wmts-legend-${expected}`, { path, contentType: 'image/png' });
    } finally {
      await cleanUp(admin, created);
      await admin.dispose();
    }
  });
}

/** A WMTS layer of the stub in the seed background group; returns its title. */
async function createWmtsBackground(
  admin: APIRequestContext,
  created: Created,
  defaultStyle?: string,
): Promise<string> {
  const { title, cartography } = await createWmtsLayer(
    admin,
    created,
    defaultStyle ? [defaultStyle] : [],
  );
  const linked = await admin.post(`/backend/api/cartography-groups/${BACKGROUND_GROUP_ID}/members`, {
    headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'text/uri-list' },
    data: cartography,
  });
  expect(linked.ok(), `link background group failed: ${linked.status()}`).toBeTruthy();
  const availability = await admin.post('/backend/api/cartography-availabilities', {
    headers: ADMIN_HEADERS,
    data: { cartography, territory: `${API}/territories/${TERRITORY_ID}` },
  });
  expect([201, 204, 409]).toContain(availability.status());
  return title;
}

/** A WMTS layer of the stub in the seed tree folder `CHECKBOX_LOAD_FOLDER_TITLE`. */
async function createWmtsLeaf(
  admin: APIRequestContext,
  created: Created,
  options: { defaultStyle?: string; nodeStyle?: string },
): Promise<void> {
  const styles = [options.defaultStyle, options.nodeStyle].filter(
    (style): style is string => !!style,
  );
  const { title, cartography } = await createWmtsLayer(admin, created, styles);
  await shareLikeSeedLayer(admin, cartography);
  created.node = await create(admin, '/backend/api/tree-nodes', 'tree-nodes', {
    name: title,
    order: 99,
    active: false,
    type: 'cartography',
    tree: `${API}/trees/${APP_ID}`,
    parent: `${API}/tree-nodes/${CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID}`,
    cartography,
    style: options.nodeStyle,
  });
}

/** A WMTS service and layer `styled` of the stub; the first of `styles` is the default style. */
async function createWmtsLayer(
  admin: APIRequestContext,
  created: Created,
  styles: string[],
): Promise<{ title: string; cartography: string }> {
  const title = `E2E styled WMTS ${Date.now()}`;
  created.service = await create(admin, '/backend/api/services', 'services', {
    name: `e2e-wmts-styles-${Date.now()}`,
    type: 'WMTS',
    serviceURL: `${urls.wmtsStub}/wmts`,
    isProxied: false,
    blocked: false,
    supportedSRS: ['EPSG:25831'],
  });
  const service = `${API}/services/${created.service}`;
  for (const [name, value] of [
    ['matrixSet', 'styled-25831'],
    ['format', 'image/png'],
  ]) {
    await create(admin, '/backend/api/service-parameters', 'service-parameters', {
      name,
      value,
      type: 'WMTS',
      service,
    });
  }
  created.cartography = await create(admin, '/backend/api/cartographies', 'cartographies', {
    name: title,
    layers: ['styled'],
    queryableFeatureAvailable: false,
    queryableFeatureEnabled: false,
    useAllStyles: false,
    blocked: false,
    service,
  });
  const cartography = `${API}/cartographies/${created.cartography}`;
  for (const [index, name] of styles.entries()) {
    await create(admin, '/backend/api/cartography-styles', 'cartography-styles', {
      name,
      title: name,
      defaultStyle: index === 0,
      cartography,
    });
  }
  return { title, cartography };
}

/** Opens the map, switches the base layer to `title`, and returns its first GetTile URL. */
async function showBackground(page: Page, title: string): Promise<URL> {
  await openMap(page);
  const tile = styledTile(page);
  await expect
    .poll(
      () =>
        page.evaluate(async (wanted) => {
          const TC = (window as unknown as { TC?: { Map?: { get: (el: Element) => any } } }).TC;
          const map = TC?.Map?.get(document.querySelector('.tc-map') as Element);
          const layer = map?.baseLayers?.find(
            (candidate: { title?: string }) => candidate.title === wanted,
          );
          if (!layer) return false;
          await map.setBaseLayer(layer);
          return true;
        }, title),
      { message: `base layer ${title} is published`, timeout: 60_000 },
    )
    .toBe(true);
  return new URL((await tile).url());
}

function styledTile(page: Page) {
  return page.waitForRequest(
    (request) =>
      request.url().startsWith(urls.wmtsStub) &&
      /[?&]request=GetTile(&|$)/i.test(request.url()) &&
      new URL(request.url()).searchParams.get('layer') === 'styled',
    { timeout: 60_000 },
  );
}

async function attachMap(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  // Let the tiles paint before the screenshot; the map keeps polling, so idle may never come.
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  // OpenLayers fades new tiles in.
  await page.waitForTimeout(1_000);
  const path = testInfo.outputPath(`${name}.png`);
  await page.locator('.tc-map').screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

async function loadLeaf(page: Page, created: Created) {
  await openMap(page);
  const getMap = page.waitForResponse(
    (response) =>
      /REQUEST=GetMap/i.test(response.url()) &&
      new URL(response.url()).searchParams.get('LAYERS') === LAYERS.join(','),
    { timeout: 60_000 },
  );
  await clickLeaf(page, created);
  return getMap;
}

/** Loads the WMTS leaf from the catalog and returns its first GetTile URL. */
async function loadWmtsLeaf(page: Page, created: Created): Promise<URL> {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await openMap(page);
  const tile = styledTile(page).catch(() => null);
  await clickLeaf(page, created);
  const request = await tile;
  expect(request, `no GetTile for the WMTS leaf; console errors: ${errors.join(' | ')}`).not.toBeNull();
  return new URL(request!.url());
}

async function clickLeaf(page: Page, created: Created): Promise<void> {
  await page.locator('#tc-slot-wlm').evaluate((el) => el.classList.remove('tc-collapsed'));
  await expandNodeByTitle(page, NON_RADIO_ROOT_FOLDER_TITLE);
  await expandNodeByTitle(page, CHECKBOX_LOAD_FOLDER_TITLE);
  const leafLoad = page.locator(
    `#tc-slot-toc input.sitmun-lcat-leaf-load[data-layer-name="node/${created.node}"]`,
  );
  await expect(leafLoad).toBeVisible({ timeout: 30_000 });
  await leafLoad.click();
}

async function loginAdmin(admin: APIRequestContext): Promise<void> {
  const login = await admin.post('/backend/api/authenticate/admin', {
    data: { username: 'admin', password: 'admin' },
  });
  expect(login.ok(), `admin login failed: ${login.status()}`).toBeTruthy();
}

async function createStyledLeaf(
  admin: APIRequestContext,
  created: Created,
  options: {
    isProxied: boolean;
    stylesRow?: string;
    nodeStyle?: string;
    noDefaultStyle?: boolean;
    legendType?: 'LEGENDURL' | 'LEGENDGRAPHIC' | 'LINK';
    legendURL?: string;
  },
): Promise<void> {
  const title = `E2E styled WMS ${Date.now()}`;
  created.service = await create(admin, '/backend/api/services', 'services', {
    name: `e2e-styles-${Date.now()}`,
    type: 'WMS',
    serviceURL: `${urls.wmsStub}/amb/WMSServer`,
    isProxied: options.isProxied,
    blocked: false,
    supportedSRS: ['EPSG:25831'],
  });
  created.cartography = await create(admin, '/backend/api/cartographies', 'cartographies', {
    name: title,
    layers: LAYERS,
    queryableFeatureAvailable: false,
    queryableFeatureEnabled: false,
    useAllStyles: false,
    blocked: false,
    service: `${API}/services/${created.service}`,
    ...(options.legendType ? { legendType: options.legendType } : {}),
    ...(options.legendURL ? { legendURL: options.legendURL } : {}),
  });
  const cartography = `${API}/cartographies/${created.cartography}`;
  if (!options.noDefaultStyle) {
    await create(admin, '/backend/api/cartography-styles', 'cartography-styles', {
      name: 'default',
      title: 'default',
      defaultStyle: true,
      cartography,
    });
  }
  if (options.nodeStyle) {
    await create(admin, '/backend/api/cartography-styles', 'cartography-styles', {
      name: options.nodeStyle,
      title: options.nodeStyle,
      defaultStyle: false,
      cartography,
    });
  }
  if (options.stylesRow) {
    await create(
      admin,
      '/backend/api/cartography-service-parameters',
      'cartography-service-parameters',
      { name: 'STYLES', value: options.stylesRow, type: 'WMS', cartography },
    );
  }
  await shareLikeSeedLayer(admin, cartography);

  created.node = await create(admin, '/backend/api/tree-nodes', 'tree-nodes', {
    name: title,
    order: 99,
    active: false,
    type: 'cartography',
    tree: `${API}/trees/${APP_ID}`,
    parent: `${API}/tree-nodes/${CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID}`,
    cartography,
    style: options.nodeStyle,
  });
}

/** Same permission group and territory as seed cartography 10005, so the profile publishes it. */
async function shareLikeSeedLayer(admin: APIRequestContext, cartography: string): Promise<void> {
  const permissions = await admin.get('/backend/api/cartographies/10005/permissions', {
    headers: { 'X-SITMUN-Client': 'admin' },
  });
  expect(permissions.ok(), `permissions lookup failed: ${permissions.status()}`).toBeTruthy();
  const group = JSON.stringify(await permissions.json()).match(/\/cartography-groups\/(\d+)/);
  expect(group, 'seed permission group missing').toBeTruthy();
  const linked = await admin.post(`/backend/api/cartography-groups/${group?.[1]}/members`, {
    headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'text/uri-list' },
    data: cartography,
  });
  expect(linked.ok(), `link permission failed: ${linked.status()}`).toBeTruthy();
  const availability = await admin.post('/backend/api/cartography-availabilities', {
    headers: ADMIN_HEADERS,
    data: { cartography, territory: `${API}/territories/${TERRITORY_ID}` },
  });
  expect([201, 204, 409]).toContain(availability.status());
}

async function create(
  admin: APIRequestContext,
  path: string,
  collection: string,
  data: Record<string, unknown>,
): Promise<number> {
  const response = await admin.post(path, { headers: ADMIN_HEADERS, data });
  expect(response.ok(), `${path} failed: ${response.status()} ${await response.text()}`).toBeTruthy();
  const id = (response.headers().location ?? '').match(new RegExp(`/${collection}/(\\d+)`));
  expect(id, `${path} returned no ${collection} id`).toBeTruthy();
  return Number(id?.[1]);
}

async function cleanUp(admin: APIRequestContext, created: Created): Promise<void> {
  const remove = (path: string) =>
    admin.delete(path, { headers: { 'X-SITMUN-Client': 'admin' } }).catch(() => undefined);
  if (created.node) await remove(`/backend/api/tree-nodes/${created.node}`);
  if (created.cartography) await remove(`/backend/api/cartographies/${created.cartography}`);
  if (created.service) await remove(`/backend/api/services/${created.service}`);
}

async function openMap(page: Page): Promise<void> {
  const credentials = await readViewerCredentials();
  await page.goto('/auth/login');
  await page.locator('input[name="username"]').fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  const account = page.waitForResponse(
    (response) => isBackendRequest(response, '/account', 'GET') && response.ok(),
  );
  await page.locator('form .login-button button').click();
  await account;
  await expect(page).toHaveURL(/\/user\/dashboard/);
  await page.goto(`/user/map/${APP_ID}/${TERRITORY_ID}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#tc-slot-toc').waitFor({ state: 'attached', timeout: 90_000 });
  await page.locator('.tc-tools-panel').evaluate((panel) => {
    panel.classList.remove('tc-collapsed-right');
  });
  await expect(page.getByText(NON_RADIO_ROOT_FOLDER_TITLE, { exact: true })).toBeVisible({
    timeout: 90_000,
  });
}

async function expandNodeByTitle(page: Page, title: string): Promise<void> {
  const item = page.locator('#tc-slot-toc li').filter({
    has: page.locator(':scope > span, :scope > .tc-ctl-lcat-node-title').filter({
      hasText: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    }),
  });
  await expect(item).toBeVisible({ timeout: 30_000 });
  const branch = item.locator(':scope > ul').first();
  if ((await branch.count()) > 0 && (await branch.isVisible())) {
    return;
  }
  await item.getByRole('button', { name: /Expandir|Expand|Desplegar/i }).click();
  await expect(branch).toBeVisible({ timeout: 15_000 });
}

async function attachLegend(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.locator('#tc-slot-legend').screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}
