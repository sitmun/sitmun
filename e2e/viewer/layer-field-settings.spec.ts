import { expect, test, type APIRequestContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { urls } from '../ports.mjs';
import { APP_ID, TERRITORY_ID } from './fixtures';
import { grant, loginAdmin } from './helpers/tasks';
import { loginAndOpenMap } from './helpers/print-map';
import {
  ADMIN,
  ADMIN_JSON,
  API,
  addLayer,
  addLeaf,
  create,
  profile,
  removeAccess,
  seedLayer,
  setAccess,
  NAMESPACE,
  TYPE_NAME,
  upstreamTransactions,
  viewerSession,
  type Seed,
} from './helpers/wfs-t';

/**
 * Per-field settings of an editable WFS layer, from its Feature information rows:
 * - code: show, edit ("Code label")
 * - place: show, read only ("Place label")
 * - secret: hidden
 * - note: edit, not shown (write-only)
 * `required`, `default` and `setOn` are not field options: the rows below store them, and nothing
 * in the profile or the proxy acts on them.
 * The viewer shows and edits only those fields, with their labels; the proxy drops values the user
 * may not edit and refuses a Transaction that names a field the layer does not list.
 */
const WFS_EDIT_TASK_ID = 28;
const WFS_QUERY_TASK_ID = 29;
const WFS = 'xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:fes="http://www.opengis.net/fes/2.0"';

const FIELDS = [
  { name: 'code', value: 'Code label', order: 1, options: { show: true, edit: true, required: true } },
  { name: 'place', value: 'Place label', order: 2, options: { show: true } },
  { name: 'secret', value: 'Secret label', order: 3, options: { default: '#{USER_NAME}', setOn: 'create' } },
  { name: 'note', value: 'Note label', order: 4, options: { edit: true } },
];

function insert(feature: string, extraNamespaces = `xmlns:app="${NAMESPACE}"`): string {
  return `<wfs:Transaction service="WFS" version="2.0.0" ${WFS} ${extraNamespaces}><wfs:Insert>${feature}</wfs:Insert></wfs:Transaction>`;
}

function update(property: string, value: string): string {
  return `<wfs:Transaction service="WFS" version="2.0.0" ${WFS} xmlns:app="${NAMESPACE}"><wfs:Update typeName="${TYPE_NAME}"><wfs:Property><wfs:ValueReference>${property}</wfs:ValueReference><wfs:Value>${value}</wfs:Value></wfs:Property><fes:Filter><fes:ResourceId rid="e2e_wfs_point.1"/></fes:Filter></wfs:Update></wfs:Transaction>`;
}

function getFeature(query: string): string {
  return `<wfs:GetFeature service="WFS" version="2.0.0" outputFormat="application/json" ${WFS} xmlns:app="${NAMESPACE}"><wfs:Query typeNames="${TYPE_NAME}">${query}</wfs:Query></wfs:GetFeature>`;
}

function like(property: string): string {
  return `<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0"><fes:PropertyIsLike wildCard="*" singleChar="." escapeChar="!"><fes:ValueReference>${property}</fes:ValueReference><fes:Literal>h*</fes:Literal></fes:PropertyIsLike></fes:Filter>`;
}

async function addFields(admin: APIRequestContext, cartography: number): Promise<void> {
  for (const field of FIELDS) {
    const response = await admin.post('/backend/api/cartography-parameters', {
      headers: ADMIN_JSON,
      data: { ...field, type: 'INFO', cartography: `${API}/cartographies/${cartography}` },
    });
    expect(response.ok(), `${field.name}: ${response.status()} ${await response.text()}`).toBeTruthy();
  }
}

async function post(viewer: APIRequestContext, token: string, seed: Seed, body: string): Promise<number> {
  const response = await viewer.post(
    `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WFS/${seed.service}/${seed.cartography}`,
    { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/xml' }, data: body },
  );
  return response.status();
}

async function lastUpstream(viewer: APIRequestContext): Promise<string> {
  const response = await viewer.get(`${urls.wmsStub}/wfs-t/transactions`);
  return ((await response.json()) as { last: string }).last;
}

async function shot(target: Locator | Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await target.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

/** Opens WFS Edit on the seeded layer, as a user does from the Tools tab. */
async function openWfsEdit(page: Page, title: string): Promise<Locator> {
  await page.locator('#tools-tab').click();
  const wfsEdit = page.locator('#tc-slot-wfsedit');
  await expect(wfsEdit).toBeVisible({ timeout: 30_000 });
  if (await wfsEdit.evaluate((el) => el.classList.contains('tc-collapsed'))) {
    await wfsEdit.locator('h2').first().click();
  }
  const select = wfsEdit.locator('select.tc-ctl-wfsedit-layer-sel');
  await expect(select.locator('option').filter({ hasText: title })).toHaveCount(1, { timeout: 30_000 });
  await select.selectOption({ label: title });
  return wfsEdit;
}

/**
 * Centers the map on a map coordinate and returns its pixel in the map viewport. Click it through the
 * viewport locator: the viewport may move on the page between this call and the click.
 */
async function centerOn(page: Page, coordinate: number[]): Promise<{ x: number; y: number }> {
  return page.evaluate((coord) => {
    type OlMap = {
      getView: () => { setCenter: (c: number[]) => void };
      renderSync: () => void;
      getPixelFromCoordinate: (c: number[]) => number[];
    };
    const tc = (window as unknown as { TC: { Map: { get: (el: Element) => { wrap: { map: OlMap } } } } }).TC;
    const map = tc.Map.get(document.querySelector('.tc-map')!).wrap.map;
    map.getView().setCenter(coord);
    map.renderSync();
    const [x, y] = map.getPixelFromCoordinate(coord);
    return { x, y };
  }, coordinate);
}

/** Presses Sync changes and returns the Transaction the viewer sent through the proxy and its status. */
async function sync(page: Page, wfsEdit: Locator): Promise<{ status: number; body: string }> {
  const sent = page.context().waitForEvent('response', {
    predicate: (response) => response.request().method() === 'POST' && /Transaction/.test(response.request().postData() ?? ''),
    timeout: 30_000,
  });
  // SITNA asks with a native confirm, which Playwright dismisses unless the test accepts it.
  page.once('dialog', (dialog) => void dialog.accept().catch(() => undefined));
  const button = wfsEdit.getByRole('button', { name: 'Sync changes' });
  // WFS Edit stores each change before it enables Sync.
  await expect(button).toBeEnabled({ timeout: 30_000 });
  await button.click();
  const response = await sent;
  return { status: response.status(), body: response.request().postData() ?? '' };
}

test.describe('Layer field settings', () => {
  let seed: Seed | undefined;
  let admin: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
    seed = await seedLayer(admin);
    await addFields(admin, seed.cartography);
    await setAccess(admin, seed, 'readWrite');
    await grant(admin, WFS_EDIT_TASK_ID);
    await grant(admin, WFS_QUERY_TASK_ID);
  });

  test.afterAll(async () => {
    if (seed) {
      await removeAccess(admin, seed);
      const remove = (path: string) => admin.delete(`/backend/api/${path}`, { headers: ADMIN }).catch(() => undefined);
      await remove(`tree-nodes/${seed.node}`);
      await remove(`tree-nodes/${seed.readOnly.node}`);
      await remove(`cartography-groups/${seed.permission}`);
      await remove(`cartographies/${seed.cartography}`);
      await remove(`cartographies/${seed.readOnly.cartography}`);
      await remove(`services/${seed.service}`);
    }
    await admin.dispose();
  });

  test('the profile sends show and edit', async ({ playwright }) => {
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      await viewerSession(viewer);
      const layer = (await profile(viewer)).layers?.find((l) => l.id === `layer/${seed!.cartography}`) as
        | { featureInfoFields?: Array<Record<string, unknown>> }
        | undefined;
      expect(layer?.featureInfoFields).toEqual([
        expect.objectContaining({ name: 'code', label: 'Code label', show: true, edit: true }),
        expect.objectContaining({ name: 'place', label: 'Place label', show: true }),
        expect.objectContaining({ name: 'secret', label: 'Secret label' }),
        expect.objectContaining({ name: 'note', label: 'Note label', edit: true }),
      ]);
      const [code, place, secret, note] = layer!.featureInfoFields!;
      expect(code).not.toHaveProperty('required');
      expect(JSON.stringify(layer)).not.toMatch(/USER_NAME|setOn|"default"/);
      expect(place).not.toHaveProperty('edit');
      expect(secret).not.toHaveProperty('show');
      expect(note).not.toHaveProperty('show');
    } finally {
      await viewer.dispose();
    }
  });

  test('the proxy drops locked values and refuses an insert that breaks the field settings', async ({ playwright }) => {
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      const token = await viewerSession(viewer);
      const feature = (body: string) => `<${TYPE_NAME}>${body}</${TYPE_NAME}>`;

      const before = await upstreamTransactions(viewer);
      expect(await post(viewer, token, seed!, insert(feature('<app:code>E2E-3</app:code>')))).toBe(200);
      expect(await upstreamTransactions(viewer)).toBe(before + 1);
      const sent = await lastUpstream(viewer);
      expect(sent).toContain('E2E-3');
      expect(sent).not.toContain('secret');

      // No field is required: an insert without code passes.
      expect(await post(viewer, token, seed!, insert(feature('<app:place>p</app:place>')))).toBe(200);
      expect(await lastUpstream(viewer)).not.toContain('>p<');
      // Values for fields the user may not edit are dropped.
      expect(
        await post(viewer, token, seed!, insert(feature('<app:code>E2E-4</app:code><app:place>x</app:place><app:secret>me</app:secret>'))),
      ).toBe(200);
      const dropped = await lastUpstream(viewer);
      expect(dropped).toContain('E2E-4');
      expect(dropped).not.toContain('secret');
      expect(dropped).not.toMatch(/>x<|>me</);
      // Names must resolve to the feature type's namespace.
      expect(await post(viewer, token, seed!, insert(feature('<code xmlns="">E2E-6</code>')))).toBe(403);
      expect(
        await post(
          viewer,
          token,
          seed!,
          insert(feature('<x:code>E2E-7</x:code>'), `xmlns:app="${NAMESPACE}" xmlns:x="urn:other"`),
        ),
      ).toBe(403);
      // A field the layer does not list.
      expect(await post(viewer, token, seed!, insert(feature('<app:code>E2E-8</app:code><app:unknown>u</app:unknown>')))).toBe(403);
      expect(await upstreamTransactions(viewer)).toBe(before + 3);
    } finally {
      await viewer.dispose();
    }
  });


  test('the proxy passes an update of an editable field and refuses any other', async ({ playwright }) => {
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      const token = await viewerSession(viewer);
      const before = await upstreamTransactions(viewer);
      expect(await post(viewer, token, seed!, update('app:code', 'E2E-9'))).toBe(200);
      expect(await upstreamTransactions(viewer)).toBe(before + 1);
      expect(await lastUpstream(viewer)).not.toContain('secret');
      // A bare name, as OpenLayers writes it, is a property of the feature type.
      expect(await post(viewer, token, seed!, update('code', 'E2E-12'))).toBe(200);
      expect(await lastUpstream(viewer)).toContain('E2E-12');

      expect(await post(viewer, token, seed!, update('app:place', 'moved'))).toBe(403);
      expect(await post(viewer, token, seed!, update('app:secret', 'me'))).toBe(403);
      expect(await post(viewer, token, seed!, update('none:code', 'E2E-10'))).toBe(403);
      expect(await post(viewer, token, seed!, update('app:code/app:part', 'E2E-11'))).toBe(403);
      expect(await upstreamTransactions(viewer)).toBe(before + 2);
      // No field is required: an editable field may be emptied.
      expect(await post(viewer, token, seed!, update('app:code', ''))).toBe(200);
      expect(await upstreamTransactions(viewer)).toBe(before + 3);
    } finally {
      await viewer.dispose();
    }
  });

  test('reads through the proxy return only shown fields and may not name another', async ({ playwright }) => {
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      const token = await viewerSession(viewer);
      const headers = { Authorization: `Bearer ${token}` };
      const layerPath = `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WFS/${seed!.service}/${seed!.cartography}`;
      const get = (params: Record<string, string>, path = layerPath) => viewer.get(path, { headers, params });
      const postBody = (body: string) =>
        viewer.post(layerPath, { headers: { ...headers, 'Content-Type': 'application/xml' }, data: body });
      const lastPost = async () =>
        ((await (await viewer.get(`${urls.wmsStub}/wfs-t/transactions`)).json()) as { lastPost: string }).lastPost;
      const feature = { SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: TYPE_NAME };

      // GetFeature returns the shown fields and never the hidden one, GET or POST.
      const all = await get(feature);
      expect(all.status()).toBe(200);
      const gml = await all.text();
      expect(gml).toContain('E2E-1');
      expect(gml).toContain('e2e-wfs-place');
      expect(gml).not.toContain('hidden-extra');
      const posted = await postBody(getFeature(like('code')));
      expect(posted.status()).toBe(200);
      expect(await posted.text()).not.toContain('hidden-extra');
      expect(await lastPost()).toMatch(/<wfs:PropertyName>code<\/wfs:PropertyName>/);
      expect(await lastPost()).not.toMatch(/PropertyName>[^<]*secret/);

      // A read may name a shown field, never the hidden one.
      expect((await get({ ...feature, PROPERTYNAME: 'code' })).status()).toBe(200);
      expect((await get({ ...feature, PROPERTYNAME: 'secret' })).status()).toBe(403);
      expect((await get({ ...feature, PROPERTYNAME: 'note' })).status()).toBe(403);
      expect((await get({ ...feature, SORTBY: 'code DESC' })).status()).toBe(200);
      expect((await get({ ...feature, SORTBY: 'secret DESC' })).status()).toBe(403);
      expect((await get({ ...feature, FILTER: like('code') })).status()).toBe(200);
      expect((await get({ ...feature, FILTER: like('secret') })).status()).toBe(403);
      expect((await get({ ...feature, CQL_FILTER: "secret LIKE 'h%'" })).status()).toBe(403);
      expect((await postBody(getFeature(like('secret')))).status()).toBe(403);
      expect((await postBody(getFeature('<wfs:PropertyName>secret</wfs:PropertyName>'))).status()).toBe(403);
      const value = { SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetPropertyValue', TYPENAMES: TYPE_NAME };
      expect((await get({ ...value, VALUEREFERENCE: 'code' })).status()).toBe(200);
      expect((await get({ ...value, VALUEREFERENCE: 'secret' })).status()).toBe(403);
      expect((await get({ ...value, VALUEREFERENCE: 'note' })).status()).toBe(403);
      expect((await get({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'LockFeature', TYPENAMES: TYPE_NAME })).status()).toBe(403);

      // GetFeatureInfo answers in a format the proxy can strip, without the hidden field.
      const info = {
        SERVICE: 'WMS',
        VERSION: '1.3.0',
        REQUEST: 'GetFeatureInfo',
        LAYERS: TYPE_NAME,
        QUERY_LAYERS: TYPE_NAME,
        CRS: 'EPSG:25831',
        BBOX: '422000,4608000,423000,4609000',
        WIDTH: '101',
        HEIGHT: '101',
        I: '50',
        J: '50',
      };
      // A request reads as its service's type, so the WFS layer refuses a WMS GetFeatureInfo.
      expect((await get({ ...info, INFO_FORMAT: 'application/json' })).status()).not.toBe(200);
      // The same feature type behind a WMS service, with the same rows, granted by the same permission.
      const wms = await create(admin, 'services', 'services', {
        name: `e2e-wms-fields-${Date.now()}`,
        type: 'WMS',
        serviceURL: `${urls.wmsStub}/wfs-t`,
        isProxied: true,
        blocked: false,
      });
      try {
        const wmsLayer = await addLayer(admin, wms, `E2E WMS fields ${Date.now()}`);
        await addFields(admin, wmsLayer);
        const members = await admin.post(`/backend/api/cartography-groups/${seed!.permission}/members`, {
          headers: { ...ADMIN, 'Content-Type': 'text/uri-list' },
          data: `${API}/cartographies/${wmsLayer}`,
        });
        expect(members.ok(), `members: ${members.status()}`).toBeTruthy();
        const availability = await admin.post('/backend/api/cartography-availabilities', {
          headers: ADMIN_JSON,
          data: { cartography: `${API}/cartographies/${wmsLayer}`, territory: `${API}/territories/${TERRITORY_ID}` },
        });
        expect(availability.status()).toBe(201);
        const wmsPath = `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WMS/${wms}/${wmsLayer}`;
        const json = await get({ ...info, INFO_FORMAT: 'application/json' }, wmsPath);
        expect(json.status(), await json.text()).toBe(200);
        const properties = ((await json.json()) as { features: Array<{ properties: Record<string, unknown> }> }).features[0]
          .properties;
        expect(properties).toEqual({ code: 'E2E-1', place: 'e2e-wfs-place' });
        expect((await get({ ...info, INFO_FORMAT: 'text/html' }, wmsPath)).status()).toBe(403);
      } finally {
        await admin.delete(`/backend/api/services/${wms}`, { headers: ADMIN }).catch(() => undefined);
      }

      // The service path, which skips the layer's rules, may not read the layer.
      const servicePath = `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WFS/${seed!.service}`;
      expect((await get(feature, servicePath)).status()).toBe(403);

      // An update or delete picks its features by id, not by a field's value.
      const before = await upstreamTransactions(viewer);
      const where = (action: string) =>
        `<wfs:Transaction service="WFS" version="2.0.0" ${WFS} xmlns:app="${NAMESPACE}">${action}</wfs:Transaction>`;
      expect(
        await post(
          viewer,
          token,
          seed!,
          where(`<wfs:Update typeName="${TYPE_NAME}"><wfs:Property><wfs:ValueReference>code</wfs:ValueReference><wfs:Value>E2E-13</wfs:Value></wfs:Property>${like('secret')}</wfs:Update>`),
        ),
      ).toBe(403);
      expect(await post(viewer, token, seed!, where(`<wfs:Delete typeName="${TYPE_NAME}">${like('secret')}</wfs:Delete>`))).toBe(403);
      expect(await upstreamTransactions(viewer)).toBe(before);
    } finally {
      await viewer.dispose();
    }
  });

  test('DescribeFeatureType through the proxy lists only the fields with show or edit, and the geometry', async ({ playwright }) => {
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      const token = await viewerSession(viewer);
      const describe = (path: string) =>
        viewer.get(`/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WFS/${seed!.service}${path}`, {
          headers: { Authorization: `Bearer ${token}` },
          params: { SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'DescribeFeatureType', TYPENAMES: TYPE_NAME },
        });
      const response = await describe(`/${seed!.cartography}`);
      expect(response.status()).toBe(200);
      const schema = await response.text();
      const properties = [...schema.matchAll(/<(?:\w+:)?element\b[^>]*>/g)]
        .map((m) => m[0])
        .filter((tag) => !/type="app:/.test(tag))
        .map((tag) => /name="(\w+)"/.exec(tag)?.[1]);
      expect(properties).toEqual(['code', 'place', 'note', 'geom']);
      expect(schema).not.toContain('secret');
      // The service path would list them all, so it refuses a feature type whose layer has field rules.
      expect((await describe('')).status()).toBe(403);
    } finally {
      await viewer.dispose();
    }
  });

  test('WFS Edit shows a new feature the fields it can fill, with their labels', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await loginAndOpenMap(page);
    await addLeaf(page, seed!.node);
    const wfsEdit = await openWfsEdit(page, seed!.title);
    const pointButton = wfsEdit.locator('.tc-ctl-edit-btn-point');
    await expect(pointButton).toBeVisible({ timeout: 30_000 });
    await pointButton.click();
    const map = page.locator('.tc-map').first();
    const box = (await map.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    const form = wfsEdit.locator('.tc-ctl-edit-point sitna-attributes-edit');
    await expect(form.locator('tr[data-attribute-name]').first()).toBeVisible({ timeout: 30_000 });
    await shot(wfsEdit, testInfo, 'wfs-edit-field-settings');
    const rows = form.locator('tr[data-attribute-name]');
    // A read-only field has no value to show on a new feature, so its row is left out.
    expect(await rows.evaluateAll((trs) => trs.map((tr) => tr.getAttribute('data-attribute-name')?.replace(/^.*:/, '')))).toEqual([
      'code',
      'note',
    ]);
    await expect(rows.nth(0).locator('th')).toHaveText('Code label');
    await expect(rows.nth(1).locator('th')).toHaveText('Note label');
    await expect(rows.nth(0).locator('input')).toHaveCount(1);
    await expect(rows.nth(1).locator('input')).toHaveCount(1);
    await expect(wfsEdit.locator('.tc-ctl-attr-edit-remove')).toHaveCount(0);
  });

  test('WFS Query offers the shown fields with their labels', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await loginAndOpenMap(page);
    await addLeaf(page, seed!.node);
    const row = page.locator('#tc-slot-wlm li.tc-ctl-wlm-elm').filter({ hasText: seed!.title });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.locator('sitna-button.tc-ctl-wlm-btn-more').click();
    const open = row.locator('sitna-button.tc-ctl-wfsquery-btn-open');
    await expect(open).toBeVisible({ timeout: 30_000 });
    await open.click();
    const dialog = page.locator('.tc-ctl-wfsquery-dialog');
    const attribute = dialog.locator('select').filter({ has: page.locator('option[value="code"]') }).first();
    await expect(attribute).toBeAttached({ timeout: 30_000 });
    // A headless screenshot cannot catch a native dropdown open; draw the select as a list box instead.
    await attribute.evaluate((select: HTMLSelectElement) => {
      select.size = select.options.length;
      select.style.height = 'auto';
    });
    await shot(dialog.locator('.tc-modal-window'), testInfo, 'wfs-query-field-settings');
    const options = await attribute.locator('option[value]:not([value=""])').evaluateAll((items) =>
      items.map((item) => ({ value: (item as HTMLOptionElement).value, text: (item.textContent ?? '').trim() })),
    );
    const plain = options.filter((option) => !/geom/i.test(option.value));
    expect(plain).toEqual([
      { value: 'code', text: 'Code label' },
      { value: 'place', text: 'Place label' },
    ]);
  });

  test('WFS Edit: Sync changes saves a new feature through the proxy', async ({ page, playwright }, testInfo) => {
    test.setTimeout(180_000);
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      const before = await upstreamTransactions(viewer);
      await loginAndOpenMap(page);
      await addLeaf(page, seed!.node);
      const wfsEdit = await openWfsEdit(page, seed!.title);
      await wfsEdit.locator('.tc-ctl-edit-btn-point').click();
      const map = (await page.locator('.tc-map').first().boundingBox())!;
      await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
      const code = wfsEdit.locator('.tc-ctl-edit-point sitna-attributes-edit tr[data-attribute-name$="code"] input');
      await expect(code).toBeVisible({ timeout: 30_000 });
      // A new feature starts empty: the form does not copy the values of the layer's features.
      await shot(wfsEdit, testInfo, 'wfs-edit-new-feature-form');
      await expect(code).toHaveValue('');
      // The read-only field has no value on a new feature, so the form leaves it out.
      await expect(wfsEdit.locator('.tc-ctl-edit-point sitna-attributes-edit tr[data-attribute-name$="place"]')).toHaveCount(0);
      await code.fill('E2E-SYNC-NEW');
      await code.press('Tab');
      const note = wfsEdit.locator('.tc-ctl-edit-point sitna-attributes-edit tr[data-attribute-name$="note"] input');
      await note.fill('E2E-NOTE');
      await note.press('Tab');

      await shot(wfsEdit, testInfo, 'wfs-edit-sync-new-before');
      const sent = await sync(page, wfsEdit);
      expect(sent.status, sent.body).toBe(200);
      await expect(wfsEdit.getByRole('button', { name: 'Sync changes' })).toBeDisabled();
      await shot(wfsEdit, testInfo, 'wfs-edit-sync-new-after');
      expect(await upstreamTransactions(viewer)).toBe(before + 1);
      const upstream = await lastUpstream(viewer);
      expect(upstream).toMatch(/<(\w+:)?Insert[\s>]/);
      expect(upstream).toContain('E2E-SYNC-NEW');
      expect(upstream).toMatch(/<(\w+:)?note>E2E-NOTE<\/(\w+:)?note>/);
      expect(upstream).not.toContain('secret');
      expect(upstream).not.toContain('e2e-wfs-place');
      expect(upstream).not.toContain('hidden-extra');
    } finally {
      await viewer.dispose();
    }
  });

  test('WFS Edit: Sync changes saves an edited feature through the proxy', async ({ page, playwright }, testInfo) => {
    test.setTimeout(180_000);
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      const before = await upstreamTransactions(viewer);
      await loginAndOpenMap(page);
      await addLeaf(page, seed!.node);
      const wfsEdit = await openWfsEdit(page, seed!.title);
      await wfsEdit.locator('.tc-ctl-edit-btn-modify').click();
      const point = await centerOn(page, [422500, 4608500]);
      await page.locator('.tc-map').first().locator(':scope > .ol-viewport').click({ position: point });
      const code = wfsEdit.locator('.tc-ctl-edit-modify sitna-attributes-edit tr[data-attribute-name$="code"] input');
      await expect(code).toBeVisible({ timeout: 30_000 });
      // An existing feature shows its read-only field, with its value and no input.
      const place = wfsEdit.locator('.tc-ctl-edit-modify sitna-attributes-edit tr[data-attribute-name$="place"]');
      await expect(place.locator('th')).toHaveText('Place label');
      await expect(place).toContainText('e2e-wfs-place');
      await expect(place.locator('input, select, sitna-toggle')).toHaveCount(0);
      await expect(wfsEdit.locator('.tc-ctl-edit-modify .tc-ctl-attr-edit-remove')).toHaveCount(0);
      // The read-only value starts where the inputs above and below it start.
      const valueLeft = await place.locator('td').first().evaluate((td) => {
        const range = document.createRange();
        range.selectNodeContents(td);
        return range.getBoundingClientRect().left;
      });
      const inputLeft = (await code.boundingBox())!.x;
      expect(Math.abs(valueLeft - inputLeft)).toBeLessThan(8);
      await shot(wfsEdit, testInfo, 'wfs-edit-existing-feature-read-only');
      await code.fill('E2E-SYNC-EDIT');
      await code.press('Tab');

      await shot(wfsEdit, testInfo, 'wfs-edit-sync-edit-before');
      const sent = await sync(page, wfsEdit);
      expect(sent.status, sent.body).toBe(200);
      await expect(wfsEdit.getByRole('button', { name: 'Sync changes' })).toBeDisabled();
      await shot(wfsEdit, testInfo, 'wfs-edit-sync-edit-after');
      expect(await upstreamTransactions(viewer)).toBe(before + 1);
      const upstream = await lastUpstream(viewer);
      expect(upstream).toMatch(/<(\w+:)?Update[\s>]/);
      expect(upstream).toContain('E2E-SYNC-EDIT');
      expect(upstream).not.toContain('e2e-wfs-place');
      expect(upstream).not.toContain('hidden-extra');
    } finally {
      await viewer.dispose();
    }
  });


  test('WFS Edit: Sync changes deletes a feature through the proxy', async ({ page, playwright }, testInfo) => {
    test.setTimeout(180_000);
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      const before = await upstreamTransactions(viewer);
      await loginAndOpenMap(page);
      await addLeaf(page, seed!.node);
      const wfsEdit = await openWfsEdit(page, seed!.title);
      await wfsEdit.locator('.tc-ctl-edit-btn-modify').click();
      const point = await centerOn(page, [422500, 4608500]);
      await page.locator('.tc-map').first().locator(':scope > .ol-viewport').click({ position: point });
      // The delete button is enabled before the selection settles; the form shows when it has.
      await expect(wfsEdit.locator('.tc-ctl-edit-modify sitna-attributes-edit tr[data-attribute-name$="code"] input')).toHaveValue(
        'E2E-1',
        { timeout: 30_000 },
      );
      const remove = wfsEdit.locator('.tc-ctl-mod-btn-delete');
      await expect(remove).toBeEnabled();
      // SITNA may confirm the removal as well as the Sync.
      page.on('dialog', (dialog) => void dialog.accept().catch(() => undefined));
      await remove.click();
      await shot(wfsEdit, testInfo, 'wfs-edit-sync-delete-before');

      const sent = await sync(page, wfsEdit);
      expect(sent.status, sent.body).toBe(200);
      await expect(wfsEdit.getByRole('button', { name: 'Sync changes' })).toBeDisabled();
      await shot(wfsEdit, testInfo, 'wfs-edit-sync-delete-after');
      expect(await upstreamTransactions(viewer)).toBe(before + 1);
      const upstream = await lastUpstream(viewer);
      expect(upstream).toMatch(/<(\w+:)?Delete[\s>]/);
      expect(upstream).toContain('e2e_wfs_point.1');
      expect(upstream).not.toMatch(/<(\w+:)?(Insert|Update)[\s>]/);
    } finally {
      await viewer.dispose();
    }
  });

});
