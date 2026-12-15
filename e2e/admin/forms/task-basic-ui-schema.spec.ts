import type { APIRequestContext, Locator, Page, TestInfo } from '@playwright/test';
import { test, expect, type CreatedResource } from '../fixtures';
import { gotoFormRoute, saveUpdate, waitForFormReady } from '../helpers/form';

// UI control 20 is sitna.printMap; its options schema ships in TUI_SCHEMA.
const PRINT_MAP_UI_PATH = '/#/task-ui/20/taskUIForm';
// Fixture e2e/fixtures/40_task_ui_schema_e2e.yaml: a print task with rows the schema rejects.
const STORED_ROWS_TASK_ID = 9040;
// Seeded basic task on sitna.dataLoader, a UI control without a schema.
const DATA_LOADER_TASK_ID = 5;
// Seeded basic task on sitna.search.
const SEARCH_TASK_ID = 24;
// Seeded basic task on sitna.attribution, a UI control that declares no options.
const ATTRIBUTION_TASK_ID = 1;
// Seeded basic tasks on sitna.overviewMap (its layer) and sitna.streetView (Google Maps key).
const OVERVIEW_MAP_TASK_ID = 18;
const STREET_VIEW_TASK_ID = 26;
// Seeded basic task on sitna.scaleBar, a control whose only option is div.
const SCALE_BAR_TASK_ID = 22;
// Seeded basic tasks on sitna.layerCatalog (boolean enableSearch) and sitna.offlineMapMaker (number averageTileSize).
const LAYER_CATALOG_TASK_ID = 11;
const OFFLINE_MAP_TASK_ID = 17;
// Seeded basic tasks on sitna.measure and sitna.WFSEdit (elevation options).
const MEASURE_TASK_ID = 14;
const WFS_EDIT_TASK_ID = 28;
// Seeded basic tasks on sitna.featureInfo and sitna.multiFeatureInfo.
const FEATURE_INFO_TASK_ID = 8;
const MULTI_FEATURE_INFO_TASK_ID = 15;
// Seeded basic tasks on sitna.threed (its 3D basemap layer; div is viewer-only) and sitna.WFSQuery.
// Seed layer PNOA; its WMS service declares no projections.
const THREED_TASK_ID = 27;
const PNOA_LAYER_ID = 10003;
const WFS_QUERY_TASK_ID = 29;

const basicTaskPath = (id: number) => `/#/taskBasic/${id}/1`;

async function shot(page: Page, testInfo: TestInfo, name: string, target = page.locator('mat-tab-group').first()): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await target.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

async function storedRows(request: APIRequestContext, taskId: number): Promise<unknown[]> {
  const get = await request.get(`/backend/api/tasks/${taskId}`, {
    headers: { 'X-SITMUN-Client': 'admin' },
  });
  expect(get.ok(), await get.text()).toBeTruthy();
  const task = (await get.json()) as { properties?: { parameters?: unknown[] } };
  return task.properties?.parameters ?? [];
}

/** A disposable basic task on UI control 20 (sitna.printMap), with no stored options. */
async function createPrintMapTask(request: APIRequestContext, createdResources: CreatedResource[]): Promise<number> {
  const created = await request.post('/backend/api/tasks', {
    headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' },
    data: { name: `E2E print map ${Date.now()}` },
  });
  expect(created.status(), await created.text()).toBe(201);
  const id = ((await created.json()) as { id: number }).id;
  createdResources.push({ collection: 'tasks', id });
  for (const [link, target] of [
    ['type', 'task-types/1'],
    ['group', 'task-groups/1'],
    ['ui', 'task-uis/20'],
  ]) {
    const put = await request.put(`/backend/api/tasks/${id}/${link}`, {
      headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'text/uri-list' },
      data: `http://localhost/api/${target}`,
    });
    expect(put.ok(), `${link}: ${await put.text()}`).toBeTruthy();
  }
  return id;
}

/** Waits until no finite animation runs, such as a field's hint fading in after its error. */
async function animationsSettled(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getAnimations()
    .every((animation) => animation.playState !== 'running' || animation.effect?.getTiming().iterations === Infinity));
}

/** Puts a seeded task back to no stored options. */
async function resetTask(request: APIRequestContext, taskId: number): Promise<void> {
  const reset = await request.patch(`/backend/api/tasks/${taskId}`, {
    headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' },
    data: { properties: null },
  });
  expect(reset.ok(), await reset.text()).toBeTruthy();
}

/** Stores option rows on a seeded task through the API, as an earlier save would have. */
async function setRows(request: APIRequestContext, taskId: number, rows: unknown[]): Promise<void> {
  const patch = await request.patch(`/backend/api/tasks/${taskId}`, {
    headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' },
    data: { properties: { parameters: rows } },
  });
  expect(patch.ok(), await patch.text()).toBeTruthy();
}

/** Waits for a form-field hint's fade-in to end, so a screenshot shows it at full strength. */
async function faded(hint: Locator): Promise<void> {
  await hint.evaluate((element) => Promise.all(
    (element.closest('mat-form-field') ?? element).getAnimations({ subtree: true }).map((animation) => animation.finished),
  ));
}

/** Waits for the options form's animations (hint fade-in, tab ripple) to end before a screenshot. */
async function settled(page: Page): Promise<void> {
  await page.locator('mat-tab-group').first().evaluate((element) => Promise.all(
    element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)),
  ));
}

test.describe('Basic task options declared by the UI control', () => {
  test('UI control form shows the printMap options schema read-only', async ({ page }, testInfo) => {
    await gotoFormRoute(page, PRINT_MAP_UI_PATH, 'name');
    await waitForFormReady(page, 'name');
    await shot(page, testInfo, 'options-schema-tab-before');

    await page.getByRole('tab', { name: /Options schema/i }).click();
    const editor = page.getByTestId('task-ui-schema-editor');
    await expect(editor).toContainText('"x-sitmun-types"');
    // CodeMirror draws only the lines in view; the full text is checked by the backend tests.
    await expect(editor).toContainText('"div"');
    await expect(page.getByTestId('task-ui-schema-owner')).toContainText('SITMUN');
    await expect(editor.locator('[contenteditable="true"]')).toHaveCount(0);
    await shot(page, testInfo, 'options-schema-tab-after');
  });

  test('stored rows the schema rejects are listed and block Save until removed', async ({
    page,
    request,
  }, testInfo) => {
    // The API refuses these rows, so only the H2 fixture can store them.
    test.skip(!!process.env.SITMUN_E2E_DATASOURCE_URL, 'an external database does not load the E2E fixtures');
    await gotoFormRoute(page, basicTaskPath(STORED_ROWS_TASK_ID), 'name');
    await waitForFormReady(page, 'name');
    // Before 1.3.1 the rows sit in the Parameters grid; afterwards the tab is named after the control.
    await page.getByRole('tab', { name: /^(Parameters|Print Map)/ }).click();
    await shot(page, testInfo, 'not-sent-list-before');
    const notSent = page.getByTestId('ui-options-not-sent');
    await expect(notSent.getByRole('row', { name: /orientationDefault/ })).toBeVisible();
    await expect(notSent.getByRole('row', { name: /legend/ })).toBeVisible();
    await expect(page.getByTestId('ui-option-logo-url')).toHaveValue('file:///C:/logos/sitmun.png');
    await expect(page.getByTestId('ui-option-logo-url-error')).toBeVisible();
    await expect(page.getByTestId('form-save')).toBeDisabled();
    await shot(page, testInfo, 'not-sent-list-after');

    await page.getByTestId('ui-option-logo-url').fill('assets/logos/print.png');
    await expect(page.getByTestId('ui-option-logo-url-error')).toHaveCount(0);
    await notSent.getByRole('row', { name: /orientationDefault/ }).getByRole('button').click();
    await notSent.getByRole('row', { name: /legend/ }).getByRole('button').click();
    await expect(notSent).toHaveCount(0);
    await shot(page, testInfo, 'generated-parameters-after');

    await saveUpdate(page, 'tasks', STORED_ROWS_TASK_ID);
    expect(await storedRows(request, STORED_ROWS_TASK_ID)).toEqual([
      { name: 'logo', type: 'string', value: 'assets/logos/print.png' },
    ]);
  });

  test('Element id shows the schema default and options save as 1.3.0 rows', async ({
    page,
    request,
    createdResources,
  }) => {
    const taskId = await createPrintMapTask(request, createdResources);
    const patch = await request.patch(`/backend/api/tasks/${taskId}`, {
      headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' },
      data: { properties: { parameters: [{ name: 'logo', type: 'string', value: 'assets/logos/print.png' }] } },
    });
    expect(patch.ok(), await patch.text()).toBeTruthy();

    await gotoFormRoute(page, basicTaskPath(taskId), 'name');
    await waitForFormReady(page, 'name');
    await page.getByRole('tab', { name: /^Print Map/ }).click();

    const div = page.getByTestId('ui-option-div');
    // No div is stored: the field shows the default the viewer uses.
    await expect(div).toHaveValue('tc-slot-print');
    await div.fill('1 print');
    await expect(page.getByTestId('ui-option-div-error')).toBeVisible();
    await div.fill('print');
    await page.getByTestId('ui-option-logo-choice-application').click();
    // No orientation is stored: the select shows the default the print uses.
    await expect(page.getByTestId('ui-option-legend-orientation')).toHaveText('Portrait (default)');
    await page.getByTestId('ui-option-legend-orientation').click();
    await expect(page.getByRole('option', { name: /Not set/i })).toHaveCount(0);
    await page.getByRole('option', { name: /Landscape/i }).click();

    await saveUpdate(page, 'tasks', taskId);
    expect(await storedRows(request, taskId)).toEqual([
      { name: 'logo', type: 'sitmun', value: '{"sitmunRef":"application.logo"}' },
      { name: 'div', type: 'string', value: 'print' },
      { name: 'legend', type: 'object', value: '{"orientation":"landscape"}' },
    ]);

    await page.reload();
    await waitForFormReady(page, 'name');
    await page.getByRole('tab', { name: /^Print Map/ }).click();
    await expect(page.getByTestId('ui-option-div')).toHaveValue('print');
    await expect(page.getByTestId('ui-option-logo-choice-application').locator('input')).toBeChecked();
  });

  test('a control whose only option is div gets an Element id field', async ({ page, request }, testInfo) => {
    await gotoFormRoute(page, basicTaskPath(SCALE_BAR_TASK_ID), 'name');
    await waitForFormReady(page, 'name');
    await shot(page, testInfo, 'div-only-control-before');

    await page.getByRole('tab', { name: /^Scale Bar/ }).click();
    const div = page.getByTestId('ui-option-div');
    await expect(div).toHaveValue('tc-slot-scalebar');
    await expect(page.getByTestId('ui-option-logo-url')).toHaveCount(0);
    await shot(page, testInfo, 'div-only-control-after');

    await div.fill('scalebar');
    await saveUpdate(page, 'tasks', SCALE_BAR_TASK_ID);
    expect(await storedRows(request, SCALE_BAR_TASK_ID)).toEqual([
      { name: 'div', type: 'string', value: 'scalebar' },
    ]);

    await resetTask(request, SCALE_BAR_TASK_ID);
  });

  test('a boolean option is a Yes/No select that stores a boolean row', async ({ page, request }, testInfo) => {
    await gotoFormRoute(page, basicTaskPath(LAYER_CATALOG_TASK_ID), 'name');
    await waitForFormReady(page, 'name');
    await shot(page, testInfo, 'boolean-option-before');

    await page.getByRole('tab', { name: /^Layer Catalog/ }).click();
    const search = page.getByTestId('ui-option-enableSearch');
    // No row is stored: the select shows the viewer default.
    await expect(search).toHaveText('Yes (default)');
    await search.click();
    await expect(page.getByRole('option', { name: /Not set/i })).toHaveCount(0);
    await page.getByRole('option', { name: /^No$/ }).click();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(search).toHaveText('No');
    await shot(page, testInfo, 'boolean-option-after');

    await saveUpdate(page, 'tasks', LAYER_CATALOG_TASK_ID);
    expect(await storedRows(request, LAYER_CATALOG_TASK_ID)).toEqual([
      { name: 'enableSearch', type: 'boolean', value: 'false' },
    ]);
    await resetTask(request, LAYER_CATALOG_TASK_ID);
  });

  test('a number option checks its value and stores a number row', async ({ page, request }, testInfo) => {
    await gotoFormRoute(page, basicTaskPath(OFFLINE_MAP_TASK_ID), 'name');
    await waitForFormReady(page, 'name');
    await page.getByRole('tab', { name: /^Offline Map Maker/ }).click();

    const size = page.getByTestId('ui-option-averageTileSize');
    await expect(size).toHaveValue('');
    await size.fill('big');
    await expect(page.getByTestId('ui-option-averageTileSize-error')).toBeVisible();
    await size.fill('0');
    await expect(page.getByTestId('ui-option-averageTileSize-error')).toBeVisible();
    await expect(page.getByTestId('form-save')).toBeDisabled();
    await size.fill('50000');
    await expect(page.getByTestId('ui-option-averageTileSize-error')).toHaveCount(0);
    await shot(page, testInfo, 'number-option-after');

    await saveUpdate(page, 'tasks', OFFLINE_MAP_TASK_ID);
    expect(await storedRows(request, OFFLINE_MAP_TASK_ID)).toEqual([
      { name: 'averageTileSize', type: 'number', value: '50000' },
    ]);
    await resetTask(request, OFFLINE_MAP_TASK_ID);
  });

  test('elevation offers off, SITNA settings, or a checked resolution', async ({ page, request }, testInfo) => {
    await gotoFormRoute(page, basicTaskPath(MEASURE_TASK_ID), 'name');
    await waitForFormReady(page, 'name');
    await shot(page, testInfo, 'elevation-option-before');

    await page.getByRole('tab', { name: /^Measure/ }).click();
    await expect(page.getByTestId('ui-option-displayElevation-choice-default').locator('input')).toBeChecked();
    await expect(page.getByText('The viewer uses resolution: 100')).toBeVisible();

    await page.getByTestId('ui-option-displayElevation-choice-custom').click();
    const resolution = page.getByTestId('ui-option-displayElevation-custom-resolution');
    await resolution.fill('0');
    await expect(page.getByTestId('ui-option-displayElevation-custom-resolution-error')).toBeVisible();
    await expect(page.getByTestId('form-save')).toBeDisabled();
    await resolution.fill('50');
    await expect(page.getByTestId('ui-option-displayElevation-custom-resolution-error')).toHaveCount(0);
    await shot(page, testInfo, 'elevation-option-after');

    await saveUpdate(page, 'tasks', MEASURE_TASK_ID);
    expect(await storedRows(request, MEASURE_TASK_ID)).toEqual([
      { name: 'displayElevation', type: 'object', value: '{"resolution":50}' },
    ]);
    await resetTask(request, MEASURE_TASK_ID);
  });

  test('elevation off stores a boolean row; a default true is not offered twice', async ({ page, request }) => {
    await gotoFormRoute(page, basicTaskPath(WFS_EDIT_TASK_ID), 'name');
    await waitForFormReady(page, 'name');
    await page.getByRole('tab', { name: /^WFS Edit/ }).click();
    // A hint that wraps pushes the next field down instead of running into its label.
    const hint = await page.getByTestId('ui-option-highlightChanges').locator('xpath=ancestor::mat-form-field').locator('mat-hint').boundingBox();
    const next = await page.getByTestId('ui-option-showOriginalFeatures').locator('xpath=ancestor::mat-form-field').boundingBox();
    expect(hint!.y + hint!.height).toBeLessThanOrEqual(next!.y);

    await expect(page.getByTestId('ui-option-downloadElevation-choice-default').locator('input')).toBeChecked();
    await expect(page.getByTestId('ui-option-downloadElevation-choice-on')).toHaveCount(0);
    await page.getByTestId('ui-option-downloadElevation-choice-off').click();
    await page.getByTestId('ui-option-snapping').click();
    await page.getByRole('option', { name: /^No$/ }).click();

    await saveUpdate(page, 'tasks', WFS_EDIT_TASK_ID);
    expect(await storedRows(request, WFS_EDIT_TASK_ID)).toEqual([
      { name: 'downloadElevation', type: 'boolean', value: 'false' },
      { name: 'snapping', type: 'boolean', value: 'false' },
    ]);
    await resetTask(request, WFS_EDIT_TASK_ID);
  });

  test('WFS Edit names no layer: the viewer lists the loaded layers the user may edit', async ({ page }, testInfo) => {
    await gotoFormRoute(page, basicTaskPath(WFS_EDIT_TASK_ID), 'name');
    await waitForFormReady(page, 'name');
    await page.getByRole('tab', { name: /^WFS Edit/ }).click();
    await expect(page.getByTestId('ui-option-div')).toBeVisible({ timeout: 15_000 });
    await shot(page, testInfo, 'wfs-edit-options');
    await expect(page.locator('[data-testid^="ui-option-layer"]')).toHaveCount(0);
  });

  test('dataLoader suggestions are table rows: searched WMS service, group, drag to reorder', async ({ page, request }, testInfo) => {
    const stamp = Date.now();
    const create = async (name: string, type: string, isProxied = false) => {
      const response = await request.post('/backend/api/services', {
        headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' },
        data: { name, type, serviceURL: `http://localhost/${type.toLowerCase()}`, isProxied, blocked: false },
      });
      expect(response.ok(), await response.text()).toBeTruthy();
      return Number((response.headers().location ?? '').match(/\/services\/(\d+)/)?.[1]);
    };
    const wmsName = `E2E suggested WMS ${stamp}`;
    const wfsName = `E2E not a WMS ${stamp}`;
    const wmsId = await create(wmsName, 'WMS');
    const wfsId = await create(wfsName, 'WFS');
    const proxiedName = `E2E proxied WMS ${stamp}`;
    const proxiedId = await create(proxiedName, 'WMS', true);
    try {
      await gotoFormRoute(page, basicTaskPath(DATA_LOADER_TASK_ID), 'name');
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: /^Data Loader/ }).click();
      await expect(page.getByTestId('ui-option-enableDragAndDrop')).toContainText('Yes (default)');
      await shot(page, testInfo, 'data-loader-suggestions-before');

      const add = page.getByTestId('ui-option-wmsSuggestions-add');
      const name = (i: number) => page.getByTestId(`ui-option-wmsSuggestions-items-name-${i}`);
      const service = (i: number) => page.getByTestId(`ui-option-wmsSuggestions-items-url-${i}`);
      const group = (i: number) => page.getByTestId(`ui-option-wmsSuggestions-group-${i}`);
      const warning = page.getByTestId('ui-option-wmsSuggestions-items-url-0-warning');
      const panelClosed = () => expect(page.locator('.cdk-overlay-pane mat-option')).toHaveCount(0);

      // Row 0: the search lists WMS services only, the proxied one apart and with a warning.
      await add.click();
      await service(0).fill(String(stamp));
      await expect(page.getByRole('option', { name: wfsName })).toHaveCount(0);
      await expect(page.getByRole('group', { name: 'Proxied or blocked: not sent to the viewer' }).getByRole('option'))
        .toHaveText([`${proxiedName}Proxied`]);
      // The search panel is an overlay outside the tab, so this one is a page screenshot.
      await expect(page.locator('.ui-option-targets-panel')).toHaveCSS('opacity', '1');
      await expect(service(0)).not.toHaveAttribute('aria-invalid', 'true');
      const searchShot = testInfo.outputPath('data-loader-suggestions-search.png');
      await page.screenshot({ path: searchShot });
      await testInfo.attach('data-loader-suggestions-search', { path: searchShot, contentType: 'image/png' });
      await page.getByRole('option', { name: proxiedName }).click();
      await expect(warning).toContainText('proxied');
      // Picking a service names an empty row after it.
      await expect(name(0)).toHaveValue(proxiedName);
      await panelClosed();
      await faded(warning);
      await shot(page, testInfo, 'data-loader-suggestions-proxied');

      await service(0).fill(wmsName);
      await page.getByRole('option', { name: wmsName }).click();
      await expect(service(0)).toHaveValue(wmsName);
      await expect(warning).toHaveCount(0);
      await name(0).fill('Cadastre');
      await group(0).fill('Intranet');

      // Row 1 joins the group offered by the group search, then is dragged above row 0.
      await add.click();
      await service(1).fill(wmsName);
      await page.getByRole('option', { name: wmsName }).click();
      await name(1).fill('Topography');
      await group(1).fill('Int');
      await page.getByRole('option', { name: 'Intranet' }).click();
      await expect(group(1)).toHaveValue('Intranet');
      await panelClosed();
      const handle = page.getByTestId('ui-option-wmsSuggestions-row-1').locator('[cdkDragHandle], .cdk-drag-handle').first();
      const target = page.getByTestId('ui-option-wmsSuggestions-row-0');
      const from = await handle.boundingBox();
      const to = await target.boundingBox();
      if (!from || !to) throw new Error('rows not laid out');
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2, to.y + 4, { steps: 12 });
      await page.mouse.up();
      await expect(name(0)).toHaveValue('Topography');
      await expect(name(1)).toHaveValue('Cadastre');
      await shot(page, testInfo, 'data-loader-suggestions-after');

      await saveUpdate(page, 'tasks', DATA_LOADER_TASK_ID);
      expect(await storedRows(request, DATA_LOADER_TASK_ID)).toEqual([{
        name: 'wmsSuggestions',
        type: 'array',
        value: JSON.stringify([{ group: 'Intranet', items: [
          { name: 'Topography', url: { sitmunRef: 'service', id: wmsId, name: wmsName } },
          { name: 'Cadastre', url: { sitmunRef: 'service', id: wmsId, name: wmsName } },
        ] }]),
      }]);

      await page.reload();
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: /^Data Loader/ }).click();
      await expect(name(0)).toHaveValue('Topography');
      await expect(group(1)).toHaveValue('Intranet');
      await expect(service(1)).toHaveValue(wmsName);

      // A WFS service is refused on save too.
      const refused = await request.patch(`/backend/api/tasks/${DATA_LOADER_TASK_ID}`, {
        headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/merge-patch+json' },
        data: { properties: { parameters: [{
          name: 'wmsSuggestions',
          type: 'array',
          value: JSON.stringify([{ items: [{ name: 'Not a WMS', url: { sitmunRef: 'service', id: wfsId } }] }]),
        }] } },
      });
      expect(refused.status()).toBe(400);
    } finally {
      await resetTask(request, DATA_LOADER_TASK_ID);
      await request.delete(`/backend/api/services/${wmsId}`, { headers: { 'X-SITMUN-Client': 'admin' } });
      await request.delete(`/backend/api/services/${wfsId}`, { headers: { 'X-SITMUN-Client': 'admin' } });
      await request.delete(`/backend/api/services/${proxiedId}`, { headers: { 'X-SITMUN-Client': 'admin' } });
    }
  });

  test('a suggestion keeps the name of a deleted service, warns, and still saves', async ({ page, request }, testInfo) => {
    const headers = { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/json' };
    const serviceName = `E2E deleted WMS ${Date.now()}`;
    const created = await request.post('/backend/api/services', {
      headers,
      data: { name: serviceName, type: 'WMS', serviceURL: 'http://localhost/wms', isProxied: false, blocked: false },
    });
    expect(created.ok(), await created.text()).toBeTruthy();
    const serviceId = Number((created.headers().location ?? '').match(/\/services\/(\d+)/)?.[1]);
    const suggestions = (shown: string) => [{
      name: 'wmsSuggestions',
      type: 'array',
      value: JSON.stringify([{ items: [{ name: shown, url: { sitmunRef: 'service', id: serviceId, name: serviceName } }] }]),
    }];
    try {
      const saved = await request.patch(`/backend/api/tasks/${DATA_LOADER_TASK_ID}`, {
        headers,
        data: { properties: { parameters: suggestions('Orthophoto') } },
      });
      expect(saved.ok(), await saved.text()).toBeTruthy();
      const deleted = await request.delete(`/backend/api/services/${serviceId}`, { headers });
      expect(deleted.ok(), await deleted.text()).toBeTruthy();

      await gotoFormRoute(page, basicTaskPath(DATA_LOADER_TASK_ID), 'name');
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: /^Data Loader/ }).click();
      const shown = page.getByTestId('ui-option-wmsSuggestions-items-name-0');
      await expect(shown).toHaveValue('Orthophoto');
      await shot(page, testInfo, 'dataloader-missing-service-before');

      await expect(page.getByTestId('ui-option-wmsSuggestions-items-url-0')).toHaveValue(serviceName);
      const gone = page.getByTestId('ui-option-wmsSuggestions-items-url-0-warning');
      await expect(gone).toHaveText('This service no longer exists: the viewer will not list it.');
      await faded(gone);
      await shot(page, testInfo, 'dataloader-missing-service-after');

      // Opening the task changed nothing to save; an edit saves, and keeps the stored service name.
      await shown.fill('Orthophoto 2024');
      await saveUpdate(page, 'tasks', DATA_LOADER_TASK_ID);
      expect(await storedRows(request, DATA_LOADER_TASK_ID)).toEqual(suggestions('Orthophoto 2024'));
    } finally {
      await resetTask(request, DATA_LOADER_TASK_ID);
      await request.delete(`/backend/api/services/${serviceId}`, { headers: { 'X-SITMUN-Client': 'admin' } });
    }
  });

  test('feature info offers sharing, highlights and elevation', async ({ page, request }, testInfo) => {
    await gotoFormRoute(page, basicTaskPath(FEATURE_INFO_TASK_ID), 'name');
    await waitForFormReady(page, 'name');
    await shot(page, testInfo, 'feature-info-options-before');

    await page.getByRole('tab', { name: /^Feature ?Info/i }).click();
    await expect(page.getByTestId('ui-option-persistentHighlights')).toHaveText('No (default)');
    await expect(page.getByTestId('ui-option-displayElevation-choice-default').locator('input')).toBeChecked();
    const share = page.getByTestId('ui-option-share');
    // SITNA reads share but sets no default: the select starts on Not set.
    await expect(share).toHaveText('Not set');
    await share.click();
    await page.getByRole('option', { name: /^No$/ }).click();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await shot(page, testInfo, 'feature-info-options-after');

    await saveUpdate(page, 'tasks', FEATURE_INFO_TASK_ID);
    expect(await storedRows(request, FEATURE_INFO_TASK_ID)).toEqual([
      { name: 'share', type: 'boolean', value: 'false' },
    ]);
    await resetTask(request, FEATURE_INFO_TASK_ID);
  });

  test('multi feature info turns a selection mode off and keeps the others', async ({ page, request }, testInfo) => {
    await gotoFormRoute(page, basicTaskPath(MULTI_FEATURE_INFO_TASK_ID), 'name');
    await waitForFormReady(page, 'name');
    await shot(page, testInfo, 'multi-feature-info-modes-before');

    await page.getByRole('tab', { name: /^Multi ?Feature ?Info/i }).click();
    await expect(page.getByTestId('ui-option-share')).toHaveText('Yes (default)');
    for (const mode of ['point', 'polyline', 'polygon']) {
      await expect(page.getByTestId(`ui-option-modes-${mode}`)).toHaveText('Not set');
    }
    await page.getByTestId('ui-option-modes-polyline').click();
    await page.getByRole('option', { name: /^No$/ }).click();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(page.getByTestId('ui-option-modes-polyline')).toHaveText('No');
    await shot(page, testInfo, 'multi-feature-info-modes-after', page.locator('fieldset', { hasText: 'Selection modes' }));

    await saveUpdate(page, 'tasks', MULTI_FEATURE_INFO_TASK_ID);
    expect(await storedRows(request, MULTI_FEATURE_INFO_TASK_ID)).toEqual([
      { name: 'modes', type: 'object', value: '{"polyline":false}' },
    ]);
    await resetTask(request, MULTI_FEATURE_INFO_TASK_ID);
  });

  test('3D View names the layer of its 3D basemap', async ({ page, request }, testInfo) => {
    // The name beside the id is a label, shown when the layer no longer exists.
    const stored = [{ name: 'baseLayer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'layer', id: PNOA_LAYER_ID, name: 'PNOA' }) }];
    try {
      await gotoFormRoute(page, basicTaskPath(THREED_TASK_ID), 'name');
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: /^3D View/ }).click();
      await expect(page.getByTestId('ui-options-form')).toBeVisible();
      await shot(page, testInfo, 'threed-baselayer-before');

      // The view element and its controls are the viewer's own: an id the page lacks breaks 3D.
      await expect(page.getByTestId('ui-option-div')).toHaveCount(0);
      await expect(page.getByTestId('ui-option-controls')).toHaveCount(0);
      const layer = page.getByTestId('ui-option-baseLayer');
      await layer.fill('PNOA');
      // The option reads the layer's name, then its service's: both are PNOA.
      const option = page.getByRole('option', { name: /^PNOA/ });
      await expect(option).toBeVisible();
      await option.click();
      await expect(layer).toHaveValue('PNOA');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      // A warning, not a refusal: the service of PNOA declares no projections.
      await expect(page.getByTestId('ui-option-baseLayer-warning')).toContainText('EPSG:4326');
      await shot(page, testInfo, 'threed-baselayer-after');

      await saveUpdate(page, 'tasks', THREED_TASK_ID);
      expect(await storedRows(request, THREED_TASK_ID)).toEqual(stored);

      await page.reload();
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: /^3D View/ }).click();
      await expect(layer).toHaveValue('PNOA');

      // Text that names no layer does not save.
      await layer.fill('no such layer');
      await layer.blur();
      await expect(page.getByTestId('ui-option-baseLayer-error')).toBeVisible();
    } finally {
      await resetTask(request, THREED_TASK_ID);
    }
  });

  test('3D View declares its terrain, fallback terrains and scenes', async ({ page, request }, testInfo) => {
    const terrain = { url: 'https://terrain.example.org/5m/', attribution: 'Example terrain' };
    const fallback = [{ type: 'QM', url: 'https://fallback.example.org/terrain/', noDataValue: 0 }];
    const scenes = [{ title: 'Buildings', url: '//scenes.example.org/b/tileset.json', height: 40 }];
    // Tall enough for the whole tab, so the screenshots are not cut by the page header.
    await page.setViewportSize({ width: 1280, height: 1500 });
    try {
      await gotoFormRoute(page, basicTaskPath(THREED_TASK_ID), 'name');
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: /^3D View/ }).click();
      await expect(page.getByTestId('ui-options-form')).toBeVisible();
      await settled(page);
      await shot(page, testInfo, 'threed-terrain-scenes-before');

      // With no stored row the viewer uses the declared defaults: IGN's terrain with its attribution, and no fallback.
      await expect(page.getByTestId('ui-option-terrain-default')).toContainText('https://qm-mdt.idee.es/1.0.0/terrain/');
      await expect(page.getByTestId('ui-option-terrain-default')).toContainText('CC BY 4.0 scne.es');
      await expect(page.getByTestId('ui-option-terrainFallback-default')).toHaveCount(0);
      await expect(page.getByTestId('ui-option-terrainFallback')).toContainText('With none listed, the 3D view asks no other server.');
      await expect(page.getByTestId('ui-option-scenes-default')).toHaveCount(0);

      // The terrain has an address and the attribution SITMUN shows; SITNA 4.10 reads no no-data value or attributions for it, and shows no credit.
      await expect(page.getByTestId('ui-option-terrain-noDataValue')).toHaveCount(0);
      await expect(page.getByTestId('ui-option-terrain-attributions-name')).toHaveCount(0);
      await expect(page.getByTestId('ui-option-terrain-credit')).toHaveCount(0);
      const terrainUrl = page.getByTestId('ui-option-terrain-url');
      await terrainUrl.fill(terrain.url);
      await page.getByTestId('ui-option-terrain-attribution').fill(terrain.attribution);

      await page.getByTestId('ui-option-terrainFallback-add').click();
      // A new fallback starts as a quantized mesh, the only kind.
      await expect(page.getByTestId('ui-option-terrainFallback-type-0')).toContainText('QM');
      await page.getByTestId('ui-option-terrainFallback-url-0').fill(fallback[0].url);
      await page.getByTestId('ui-option-terrainFallback-noDataValue-0').fill(String(fallback[0].noDataValue));

      await page.getByTestId('ui-option-scenes-add').click();
      await page.getByTestId('ui-option-scenes-title-0').fill(scenes[0].title);
      await page.getByTestId('ui-option-scenes-url-0').fill(scenes[0].url);
      const height = page.getByTestId('ui-option-scenes-height-0');
      await height.fill(String(scenes[0].height));
      await height.blur();
      await settled(page);
      await shot(page, testInfo, 'threed-terrain-scenes-after');

      await saveUpdate(page, 'tasks', THREED_TASK_ID);
      expect(await storedRows(request, THREED_TASK_ID)).toEqual([
        { name: 'terrain', type: 'object', value: JSON.stringify(terrain) },
        { name: 'terrainFallback', type: 'array', value: JSON.stringify(fallback) },
        { name: 'scenes', type: 'array', value: JSON.stringify(scenes) },
      ]);

      await page.reload();
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: /^3D View/ }).click();
      await expect(terrainUrl).toHaveValue(terrain.url);
      await expect(page.getByTestId('ui-option-terrain-attribution')).toHaveValue(terrain.attribution);
      await expect(page.getByTestId('ui-option-terrainFallback-url-0')).toHaveValue(fallback[0].url);
      await expect(page.getByTestId('ui-option-scenes-title-0')).toHaveValue(scenes[0].title);
      await expect(page.getByTestId('ui-option-scenes-height-0')).toHaveValue(String(scenes[0].height));

      // A fallback is a quantized mesh: SITNA 4.10 draws no WCS coverage.
      await page.getByTestId('ui-option-terrainFallback-type-0').click();
      await expect(page.getByRole('option')).toHaveText([/^QM/]);
      await page.keyboard.press('Escape');

      // A plain http address is refused: the browser blocks it on an https viewer.
      await terrainUrl.fill('http://terrain.example.org/5m/');
      await terrainUrl.blur();
      await expect(page.getByTestId('ui-option-terrain-url-error')).toBeVisible();
    } finally {
      await resetTask(request, THREED_TASK_ID);
    }
  });

  test('WFS Query offers elevation in result downloads', async ({ page, request }, testInfo) => {
    await gotoFormRoute(page, basicTaskPath(WFS_QUERY_TASK_ID), 'name');
    await waitForFormReady(page, 'name');
    await shot(page, testInfo, 'wfs-query-options-before');

    await page.getByRole('tab', { name: /^WFS Query/ }).click();
    await expect(page.getByTestId('ui-option-displayElevation-choice-default').locator('input')).toBeChecked();
    await expect(page.getByTestId('ui-option-div')).toHaveCount(0);
    await page.getByTestId('ui-option-displayElevation-choice-on').click();
    await shot(page, testInfo, 'wfs-query-options-after');

    await saveUpdate(page, 'tasks', WFS_QUERY_TASK_ID);
    expect(await storedRows(request, WFS_QUERY_TASK_ID)).toEqual([
      { name: 'displayElevation', type: 'boolean', value: 'true' },
    ]);
    await resetTask(request, WFS_QUERY_TASK_ID);
  });

  test('elevation asks the services listed, in order, each at its own or another https address', async ({ page, request }, testInfo) => {
    try {
      await gotoFormRoute(page, basicTaskPath(MEASURE_TASK_ID), 'name');
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: /^Measure/ }).click();
      await page.getByTestId('ui-option-displayElevation-choice-custom').click();
      const custom = page.locator('fieldset.ui-option-choice').filter({ has: page.getByTestId('ui-option-displayElevation-choice-custom') });
      await shot(page, testInfo, 'elevation-services-before', custom);

      const add = page.getByTestId('ui-option-displayElevation-custom-services-add');
      await add.click();
      await page.getByTestId('ui-option-displayElevation-custom-services-name-0').click();
      await page.getByRole('option', { name: 'IGN Spain' }).click();
      await add.click();
      await page.getByTestId('ui-option-displayElevation-custom-services-name-1').click();
      await page.getByRole('option', { name: 'IDENA (Navarre)' }).click();
      // Google is left out until its key is settled.
      await page.getByTestId('ui-option-displayElevation-custom-services-name-1').click();
      await expect(page.getByRole('option')).toHaveText(['IDENA (Navarre)', 'IGN Spain', 'IGN France']);
      await page.keyboard.press('Escape');

      const url = page.getByTestId('ui-option-displayElevation-custom-services-url-1');
      await url.fill('http://idena.example.org/ogc/wps');
      await url.blur();
      await expect(page.getByTestId('ui-option-displayElevation-custom-services-url-1-error')).toBeVisible();
      await expect(page.getByTestId('form-save')).toBeDisabled();
      await url.fill('https://idena.example.org/ogc/wps');
      await expect(page.getByTestId('ui-option-displayElevation-custom-services-url-1-error')).toHaveCount(0);
      await shot(page, testInfo, 'elevation-services-after', custom);

      await saveUpdate(page, 'tasks', MEASURE_TASK_ID);
      expect(await storedRows(request, MEASURE_TASK_ID)).toEqual([
        {
          name: 'displayElevation',
          type: 'object',
          value: '{"services":[{"name":"elevationServiceIGNEs"},{"name":"elevationServiceIDENA","url":"https://idena.example.org/ogc/wps"}]}',
        },
      ]);

      await page.reload();
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: /^Measure/ }).click();
      await expect(page.getByTestId('ui-option-displayElevation-choice-custom').locator('input')).toBeChecked();
      await expect(page.getByTestId('ui-option-displayElevation-custom-services-name-0')).toContainText('IGN Spain');
      await expect(page.getByTestId('ui-option-displayElevation-custom-services-url-1')).toHaveValue('https://idena.example.org/ogc/wps');
    } finally {
      await resetTask(request, MEASURE_TASK_ID);
    }
  });

  test('Overview Map names its layer among the WMS and WMTS layers', async ({ page, request }, testInfo) => {
    const stored = [{ name: 'layer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'layer', id: PNOA_LAYER_ID, name: 'PNOA' }) }];
    try {
      await gotoFormRoute(page, basicTaskPath(OVERVIEW_MAP_TASK_ID), 'name');
      await waitForFormReady(page, 'name');
      await shot(page, testInfo, 'overview-layer-before');

      await page.getByRole('tab', { name: /^Overview Map/ }).click();
      await expect(page.getByTestId('ui-options-form')).toBeVisible();
      await expect(page.getByTestId('ui-option-div')).toHaveValue('tc-slot-ovmap');
      await expect(page.getByLabel('Overview map layer')).toBeVisible();
      const layer = page.getByTestId('ui-option-layer');
      await layer.fill('PNOA');
      const option = page.getByRole('option', { name: /^PNOA/ });
      await expect(option).toBeVisible();
      await option.click();
      await expect(layer).toHaveValue('PNOA');
      // The 3D basemap's EPSG:4326 check is not the overview's: the overview draws in the map's projection.
      await expect(page.getByTestId('ui-option-layer-warning')).toHaveCount(0);
      await shot(page, testInfo, 'overview-layer-after');

      await saveUpdate(page, 'tasks', OVERVIEW_MAP_TASK_ID);
      expect(await storedRows(request, OVERVIEW_MAP_TASK_ID)).toEqual(stored);

      // A layer deleted after the save: the row still saves, and the field shows its stored name.
      await setRows(request, OVERVIEW_MAP_TASK_ID, [
        { name: 'layer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'layer', id: 999999, name: 'Old situation map' }) },
      ]);
      await page.reload();
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: /^Overview Map/ }).click();
      await expect(layer).toHaveValue('Old situation map');
      const warning = page.getByTestId('ui-option-layer-warning');
      await expect(warning).toContainText('no longer exists');
      await shot(page, testInfo, 'overview-layer-missing-after');
    } finally {
      await resetTask(request, OVERVIEW_MAP_TASK_ID);
    }
  });

  test('Street View takes a Google Maps key and the size of the map beside it', async ({ page, request }, testInfo) => {
    try {
      await gotoFormRoute(page, basicTaskPath(STREET_VIEW_TASK_ID), 'name');
      await waitForFormReady(page, 'name');
      await shot(page, testInfo, 'street-view-options-before');

      await page.getByRole('tab', { name: /^Street View/ }).click();
      await expect(page.getByTestId('ui-option-div')).toHaveValue('tc-slot-streetview');
      await expect(page.getByTestId('ui-option-viewDiv')).toHaveCount(0);
      await expect(page.getByLabel('Google Maps key')).toBeVisible();
      const key = page.getByTestId('ui-option-googleMapsKey');
      // SITNA appends the key to the Google Maps address as it is: no & or = may reach it.
      await key.fill('AIzaSyD&callback=alert');
      await key.blur();
      await expect(page.getByTestId('ui-option-googleMapsKey-error')).toBeVisible();
      await expect(page.getByTestId('form-save')).toBeDisabled();
      await key.fill('AIzaSyD-e2e_TestKey0123456789abcdefghi');
      await expect(page.getByTestId('ui-option-googleMapsKey-error')).toHaveCount(0);
      const width = page.getByTestId('ui-option-ovmapW');
      await width.fill('40');
      await width.blur();
      await expect(page.getByTestId('ui-option-ovmapW-error')).toBeVisible();
      await width.fill('40vw');
      await width.blur();
      await expect(page.getByTestId('ui-option-ovmapW-error')).toHaveCount(0);
      await expect(page.getByText('Every viewer user receives it')).toBeVisible();
      await animationsSettled(page);
      await shot(page, testInfo, 'street-view-options-after');

      await saveUpdate(page, 'tasks', STREET_VIEW_TASK_ID);
      expect(await storedRows(request, STREET_VIEW_TASK_ID)).toEqual([
        { name: 'googleMapsKey', type: 'string', value: 'AIzaSyD-e2e_TestKey0123456789abcdefghi' },
        { name: 'ovmapW', type: 'string', value: '40vw' },
      ]);
    } finally {
      await resetTask(request, STREET_VIEW_TASK_ID);
    }
  });

  test('Search offers the box options and keeps a search type stored in 1.2 as its JSON', async ({ page, request }, testInfo) => {
    const placename = JSON.stringify({
      url: 'https://ide.example.org/wfs', featurePrefix: 'base', geometryName: 'the_geom', featureType: 'toponyms',
      dataIdProperty: ['gid'], queryProperties: { firstQueryWord: ['nom'] },
      suggestionListHead: { label: 'search.list.placename', color: 'strokeColor' }, outputProperties: ['nom', 'gid'], outputFormatLabel: '{0}',
    });
    try {
      await setRows(request, SEARCH_TASK_ID, [{ name: 'placename', type: 'object', value: placename }]);
      await gotoFormRoute(page, basicTaskPath(SEARCH_TASK_ID), 'name');
      await waitForFormReady(page, 'name');
      await shot(page, testInfo, 'search-options-before');

      await page.getByRole('tab', { name: /^Search/ }).click();
      await expect(page.getByTestId('ui-option-div')).toHaveValue('tc-slot-search');
      await expect(page.getByLabel('Search coordinates')).toBeVisible();
      await expect(page.getByLabel('Search Spain with IGN CartoCiudad')).toBeVisible();
      await expect(page.getByTestId('ui-option-placename')).toHaveValue(placename);
      await expect(page.getByTestId('ui-option-municipality')).toHaveValue('');
      const length = page.getByTestId('ui-option-minimumPatternLength');
      await length.fill('0');
      await length.blur();
      await expect(page.getByTestId('ui-option-minimumPatternLength-error')).toBeVisible();
      await expect(page.getByTestId('form-save')).toBeDisabled();
      await length.fill('2');
      await length.blur();
      await expect(page.getByTestId('ui-option-minimumPatternLength-error')).toHaveCount(0);
      await page.getByTestId('ui-option-street').fill('false');
      await animationsSettled(page);
      await shot(page, testInfo, 'search-options-after');
      const placenameField = page.locator('mat-form-field', { has: page.getByTestId('ui-option-placename') });
      await placenameField.scrollIntoViewIfNeeded();
      await shot(page, testInfo, 'search-options-placename-after', placenameField);

      await saveUpdate(page, 'tasks', SEARCH_TASK_ID);
      expect(await storedRows(request, SEARCH_TASK_ID)).toEqual([
        { name: 'placename', type: 'object', value: placename },
        { name: 'minimumPatternLength', type: 'number', value: '2' },
        { name: 'street', type: 'boolean', value: 'false' },
      ]);
    } finally {
      await resetTask(request, SEARCH_TASK_ID);
    }
  });

  test('a UI control without a schema keeps the Parameters grid', async ({ page }) => {
    await gotoFormRoute(page, basicTaskPath(ATTRIBUTION_TASK_ID), 'name');
    await waitForFormReady(page, 'name');
    await expect(page.getByRole('tab', { name: /^Parameters/ })).toBeVisible();
    await expect(page.getByTestId('ui-options-form')).toHaveCount(0);
  });
});
