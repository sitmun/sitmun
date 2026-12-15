import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { urls } from '../ports.mjs';
import { APP_ID, TERRITORY_ID } from './fixtures';
import { grant, loginAdmin } from './helpers/tasks';
import { loginAndOpenMap } from './helpers/print-map';
import {
  ADMIN,
  addLeaf,
  profile,
  seedLayer,
  setAccess,
  NAMESPACE,
  TYPE_NAME,
  upstreamTransactions,
  viewerSession,
  type Seed,

} from './helpers/wfs-t';

/**
 * WFS Edit write access. A layer reaches a role through a permission with an access level,
 * `read` or `readWrite`. The proxy passes a WFS Transaction on the layer path only with
 * `readWrite`; the profile marks such a layer `editable`; the WFS Edit layer list offers the loaded
 * layers the profile marks `editable`, and no others. The task names no layer.
 *
 * Both layers are proxied WFS layers on the stub's /wfs-t, which advertises Transaction. The
 * editable one is in its own permission, granted `readWrite`; the read-only one is only in the seed
 * permission, which reaches the viewer role with `read`.
 */
// Seeded basic task on sitna.WFSEdit.
const WFS_EDIT_TASK_ID = 28;
const TRANSACTION = `<wfs:Transaction service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:app="${NAMESPACE}"><wfs:Insert><${TYPE_NAME}><app:code>E2E-2</app:code></${TYPE_NAME}></wfs:Insert></wfs:Transaction>`;

async function saveTaskRows(admin: APIRequestContext, parameters: unknown[]): Promise<number> {
  const response = await admin.patch(`/backend/api/tasks/${WFS_EDIT_TASK_ID}`, {
    headers: { ...ADMIN, 'Content-Type': 'application/merge-patch+json' },
    data: { properties: { parameters } },
  });
  return response.status();
}

async function cleanUp(admin: APIRequestContext, seed: Seed | undefined): Promise<void> {
  await saveTaskRows(admin, []);
  if (!seed) return;
  const remove = (path: string) => admin.delete(`/backend/api/${path}`, { headers: ADMIN }).catch(() => undefined);
  await remove(`tree-nodes/${seed.node}`);
  await remove(`tree-nodes/${seed.readOnly.node}`);
  await remove(`cartography-groups/${seed.permission}`);
  await remove(`cartographies/${seed.cartography}`);
  await remove(`cartographies/${seed.readOnly.cartography}`);
  await remove(`services/${seed.service}`);
}

async function transaction(viewer: APIRequestContext, token: string, seed: Seed): Promise<number> {
  const response = await viewer.post(
    `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WFS/${seed.service}/${seed.cartography}`,
    { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/xml' }, data: TRANSACTION },
  );
  return response.status();
}

test.describe('WFS Edit write access', () => {
  let seed: Seed | undefined;
  let admin: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
    seed = await seedLayer(admin);
    await grant(admin, WFS_EDIT_TASK_ID);
  });

  test.afterAll(async () => {
    await cleanUp(admin, seed);
    await admin.dispose();
  });

  test('the WFS Edit task takes no layer; the profile marks only read/write layers editable', async ({ playwright }) => {
    const layerRow = { name: 'layer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'cartography', id: seed!.cartography }) };
    expect(await saveTaskRows(admin, [layerRow])).toBe(400);
    await setAccess(admin, seed!, 'readWrite');
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      await viewerSession(viewer);
      const body = await profile(viewer);
      expect(body.tasks?.find((t) => t.id === `task/${WFS_EDIT_TASK_ID}`)?.parameters ?? {}).not.toHaveProperty('layer');
      expect(body.layers?.find((l) => l.id === `layer/${seed!.cartography}`)?.editable).toBe(true);
      // A read grant publishes the layer without `editable`.
      const readOnly = body.layers?.find((l) => l.id === `layer/${seed!.readOnly.cartography}`);
      expect(readOnly).toBeTruthy();
      expect(readOnly).not.toHaveProperty('editable');
    } finally {
      await viewer.dispose();
    }
  });

  test('the proxy passes a Transaction with a read/write grant and refuses it with read', async ({ playwright }) => {
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      await setAccess(admin, seed!, 'readWrite');
      let token = await viewerSession(viewer);
      expect(
        (await profile(viewer)).layers?.find((l) => l.id === `layer/${seed!.cartography}`)?.editable,
      ).toBe(true);
      const before = await upstreamTransactions(viewer);
      expect(await transaction(viewer, token, seed!)).toBe(200);
      expect(await upstreamTransactions(viewer)).toBe(before + 1);

      await setAccess(admin, seed!, 'read');
      token = await viewerSession(viewer);
      expect(await transaction(viewer, token, seed!)).toBe(403);
      expect(await upstreamTransactions(viewer)).toBe(before + 1);
    } finally {
      await viewer.dispose();
    }
  });

  test('WFS Edit lists the loaded layers the user may edit, and no others', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await setAccess(admin, seed!, 'readWrite');
    await loginAndOpenMap(page);
    await addLeaf(page, seed!.node);
    await addLeaf(page, seed!.readOnly.node);

    const rows = page.locator('#tc-slot-wlm li.tc-ctl-wlm-elm');
    const editable = rows.filter({ hasText: seed!.title });
    const readOnly = rows.filter({ hasText: seed!.readOnly.title });
    await expect(editable).toBeVisible({ timeout: 30_000 });
    await expect(readOnly).toBeVisible({ timeout: 30_000 });
    for (const row of [editable, readOnly]) {
      // The edit toggle sits among the row's other tools.
      await row.locator('sitna-button.tc-ctl-wlm-btn-more').click();
      await expect(row.locator('sitna-toggle.tc-ctl-wfsedit-btn-edit')).toBeAttached({ timeout: 30_000 });
    }
    for (const [name, row] of [['wfs-edit-loaded-editable', editable], ['wfs-edit-loaded-read-only', readOnly]] as const) {
      const path = testInfo.outputPath(`${name}.png`);
      await row.screenshot({ path });
      await testInfo.attach(name, { path, contentType: 'image/png' });
    }
    await expect(editable.locator('sitna-toggle.tc-ctl-wfsedit-btn-edit')).toBeVisible();
    await expect(readOnly.locator('sitna-toggle.tc-ctl-wfsedit-btn-edit')).toBeHidden();

    // WFS Edit lives in the left tools panel, like the other editing tools, not over the map.
    const wfsEdit = page.locator('#tc-slot-wfsedit');
    await page.locator('#tools-tab').click();
    await expect(wfsEdit).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await page.locator('.tc-left-panel').boundingBox())?.x, { timeout: 10_000 }).toBe(0);
    if (await wfsEdit.evaluate((el) => el.classList.contains('tc-collapsed'))) {
      await wfsEdit.locator('h2').first().click();
    }
    await expect(wfsEdit).not.toHaveClass(/tc-collapsed/);
    const select = wfsEdit.locator('select.tc-ctl-wfsedit-layer-sel');
    const options = select.locator('option');
    await expect(options.filter({ hasText: seed!.title })).toHaveCount(1, { timeout: 30_000 });
    // SITNA adds an option once the layer's WFS answers; give the read-only layer the same time.
    await page.waitForTimeout(3000);
    const listed = testInfo.outputPath('wfs-edit-layer-list.png');
    // A native drop-down does not paint in a screenshot; show the options as a list box instead.
    await select.evaluate((el: HTMLSelectElement) => {
      el.size = el.options.length;
      el.style.height = 'auto';
    });
    await wfsEdit.screenshot({ path: listed });
    await select.evaluate((el: HTMLSelectElement) => {
      el.removeAttribute('size');
      el.style.height = '';
    });
    await testInfo.attach('wfs-edit-layer-list', { path: listed, contentType: 'image/png' });
    await expect(options.filter({ hasText: seed!.readOnly.title })).toHaveCount(0);

    // Choosing the layer opens an edit session.
    await select.selectOption({ label: seed!.title });
    await expect.poll(() => editedLayer(page), { timeout: 30_000 }).toBe(`layer/${seed!.cartography}`);
    await expect(wfsEdit.locator('.tc-ctl-wfsedit-edit')).toBeVisible({ timeout: 30_000 });
    const search = await page.locator('#tc-slot-search').boundingBox();
    const box = await wfsEdit.boundingBox();
    expect(
      box!.y + box!.height <= search!.y ||
        search!.y + search!.height <= box!.y ||
        box!.x + box!.width <= search!.x ||
        search!.x + search!.width <= box!.x,
    ).toBe(true);
    const inUse = testInfo.outputPath('wfs-edit-in-use.png');
    await page.screenshot({ path: inUse });
    await testInfo.attach('wfs-edit-in-use', { path: inUse, contentType: 'image/png' });
  });
});

test.describe('WFS Edit new feature form', () => {
  let seed: Seed | undefined;
  let admin: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
    seed = await seedLayer(admin);
    await grant(admin, WFS_EDIT_TASK_ID);
    await setAccess(admin, seed, 'readWrite');
  });

  test.afterAll(async () => {
    await cleanUp(admin, seed);
    await admin.dispose();
  });

  // The stub answers GetFeature like GeoServer: prefixed properties and a gml:boundedBy envelope.
  test('a layer without field rows offers each schema field once, unprefixed, and not the envelope', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const wfsEdit = await openLoadedLayer(page, seed!);

    await wfsEdit.locator('.tc-ctl-edit-btn-point').click();
    const map = (await page.locator('.tc-map').boundingBox())!;
    await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
    const rows = wfsEdit.locator('tr[data-attribute-name]');
    await expect(rows.first()).toBeVisible({ timeout: 30_000 });
    const path = testInfo.outputPath('wfs-edit-new-feature-form.png');
    await wfsEdit.screenshot({ path });
    await testInfo.attach('wfs-edit-new-feature-form', { path, contentType: 'image/png' });

    const names = await rows.evaluateAll((trs) => trs.map((tr) => tr.getAttribute('data-attribute-name')));
    expect(names.sort()).toEqual(['code', 'note', 'place', 'population', 'secret', 'surveyed']);
    await expect(wfsEdit.locator('.tc-ctl-attr-edit-remove')).toHaveCount(0);
  });

  // The viewer default, downloadElevation true, passes elevation with no resolution to the download dialog.
  test('the download dialog opens with the default elevation option', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const wfsEdit = await openLoadedLayer(page, seed!);
    await wfsEdit.locator('.tc-ctl-edit-btn-other').click();
    await wfsEdit.locator('.tc-ctl-edit-btn-dl').click();
    const modal = page.locator('.tc-modal-body:visible').first().locator('xpath=..');
    await expect(modal).toBeVisible({ timeout: 30_000 });
    await expect(modal.locator('[class*="-elev"] sitna-toggle')).toBeVisible();
    const path = testInfo.outputPath('wfs-edit-download-elevation.png');
    await modal.screenshot({ path });
    await testInfo.attach('wfs-edit-download-elevation', { path, contentType: 'image/png' });
  });

  test('an existing feature shows each field once, unprefixed, without the envelope or a remove button', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const wfsEdit = await openLoadedLayer(page, seed!);
    await wfsEdit.locator('.tc-ctl-edit-btn-modify').click();
    const point = await centerOn(page, [422500, 4608500]);
    await page.locator('.tc-map').first().locator(':scope > .ol-viewport').click({ position: point });
    const form = wfsEdit.locator('.tc-ctl-edit-modify sitna-attributes-edit');
    await expect(form.locator('tr[data-attribute-name$="code"] input')).toHaveValue('E2E-1', { timeout: 30_000 });
    const path = testInfo.outputPath('wfs-edit-existing-feature-form.png');
    await wfsEdit.screenshot({ path });
    await testInfo.attach('wfs-edit-existing-feature-form', { path, contentType: 'image/png' });

    const headers = await form.locator('tr[data-attribute-name] > th').allTextContents();
    expect(headers.map((h) => h.trim()).sort()).toEqual(['code', 'note', 'place', 'population', 'secret', 'surveyed']);
    await expect(form.locator('tr[data-attribute-name$="place"] input')).toHaveValue('e2e-wfs-place');
    // A removed field would reach the server as an Update with no property: nothing changes.
    await expect(form.locator('.tc-ctl-attr-edit-remove')).toHaveCount(0);

    // The form shows `code`, and the Update still names the property the feature was read with.
    // A cleared number sets the property to null: a Property with no Value.
    const code = form.locator('tr[data-attribute-name$="code"] input');
    await code.fill('E2E-EXISTING');
    await code.press('Tab');
    const population = form.locator('tr[data-attribute-name$="population"] input');
    await population.fill('');
    await population.press('Tab');
    const sent = page.context().waitForEvent('response', {
      predicate: (response) => response.request().method() === 'POST' && /Transaction/.test(response.request().postData() ?? ''),
      timeout: 30_000,
    });
    page.once('dialog', (dialog) => void dialog.accept().catch(() => undefined));
    const sync = wfsEdit.getByRole('button', { name: 'Sync changes' });
    await expect(sync).toBeEnabled({ timeout: 30_000 });
    await sync.click();
    const response = await sent;
    expect(response.status()).toBe(200);
    const body = response.request().postData() ?? '';
    expect(body).toMatch(/<Property><Name>app:code<\/Name><Value>E2E-EXISTING<\/Value><\/Property>/);
    // A cleared number is no value, not NaN.
    expect(body).not.toContain('NaN');
    expect(body).toMatch(/<Property><Name>app:population<\/Name><\/Property>/);
  });
});

/** Opens WFS Edit on the seeded layer and waits for its features, from which the form infers fields. */
async function openLoadedLayer(page: Page, seed: Seed): Promise<Locator> {
  await loginAndOpenMap(page);
  await addLeaf(page, seed.node);
  const wfsEdit = page.locator('#tc-slot-wfsedit');
  await page.locator('#tools-tab').click();
  await expect(wfsEdit).toBeVisible({ timeout: 30_000 });
  if (await wfsEdit.evaluate((el) => el.classList.contains('tc-collapsed'))) {
    await wfsEdit.locator('h2').first().click();
  }
  const select = wfsEdit.locator('select.tc-ctl-wfsedit-layer-sel');
  await expect(select.locator('option').filter({ hasText: seed.title })).toHaveCount(1, { timeout: 30_000 });
  await select.selectOption({ label: seed.title });
  await expect(wfsEdit.locator('.tc-ctl-wfsedit-edit')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => loadedFeatures(page), { timeout: 30_000 }).toBeGreaterThan(0);
  return wfsEdit;
}

/** Centers the map on a map coordinate and returns its pixel in the map viewport. */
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

/** The number of features WFS Edit's layer holds. */
async function loadedFeatures(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as unknown as {
      TC: { Map: { get(el: Element | null): { getControlsByClass(c: string): Array<{ layer?: { features?: unknown[] } }> } } };
    };
    const control = w.TC.Map.get(document.querySelector('.tc-map')).getControlsByClass('TC.control.WFSEdit')[0];
    return control?.layer?.features?.length ?? 0;
  });
}

/** The profile layer id of the layer WFS Edit is editing, or null. */
async function editedLayer(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const w = window as unknown as {
      TC: { Map: { get(el: Element | null): { getControlsByClass(c: string): Array<{ layer?: { options?: { profileLayerId?: string }; wmsLayer?: { options?: { profileLayerId?: string } } } }> } } };
    };
    const control = w.TC.Map.get(document.querySelector('.tc-map')).getControlsByClass('TC.control.WFSEdit')[0];
    const layer = control?.layer;
    return layer?.options?.profileLayerId ?? layer?.wmsLayer?.options?.profileLayerId ?? null;
  });
}
