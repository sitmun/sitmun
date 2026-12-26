import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type APIRequestContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { urls } from '../ports.mjs';
import { grant, loginAdmin } from './helpers/tasks';
import { loginAndOpenMap } from './helpers/print-map';
import { ADMIN, ADMIN_JSON, API, addLeaf, removeAccess, seedLayer, setAccess, type Seed } from './helpers/wfs-t';

/**
 * WFS Query results of a layer whose fields have labels: the number and date columns keep the
 * alignment SITNA gives them by type (`tc-numeric`, `tc-date`) under their labels.
 */
const WFS_QUERY_TASK_ID = 29;
const FIELDS = [
  { name: 'code', value: 'Code label', order: 1, options: { show: true } },
  { name: 'population', value: 'Population label', order: 2, options: { show: true } },
  { name: 'surveyed', value: 'Surveyed label', order: 3, options: { show: true } },
];

async function shot(target: Locator, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await target.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

async function runQuery(page: Page, seed: Seed): Promise<Locator> {
  await loginAndOpenMap(page);
  await addLeaf(page, seed.node);
  const row = page.locator('#tc-slot-wlm li.tc-ctl-wlm-elm').filter({ hasText: seed.title });
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.locator('sitna-button.tc-ctl-wlm-btn-more').click();
  await row.locator('sitna-button.tc-ctl-wfsquery-btn-open').click();

  const dialog = page.locator('.tc-ctl-wfsquery-dialog');
  const attribute = dialog.locator('select').filter({ has: page.locator('option[value="code"]') }).first();
  await expect(attribute).toBeAttached({ timeout: 30_000 });
  await attribute.selectOption('code');
  const value = dialog.locator('.tc-ctl-wfsquery-value input').first();
  await expect(value).toBeVisible({ timeout: 30_000 });
  await value.fill('E2E-1');
  await dialog.locator('.tc-ctl-wfsquery-value sitna-button').first().click();
  await dialog.locator('.tc-ctl-wfsquery-btn-launch').click();

  const table = page.locator('.tc-ctl-rpanel-table table.tc-table');
  await expect(table).toBeVisible({ timeout: 60_000 });
  return table;
}

/** Stores the WFS Query task's option rows; an empty list stores none. */
async function setTaskRows(admin: APIRequestContext, rows: unknown[]): Promise<void> {
  const response = await admin.patch(`/backend/api/tasks/${WFS_QUERY_TASK_ID}`, {
    headers: ADMIN_JSON,
    data: { properties: rows.length ? { parameters: rows } : null },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

/** Opens the download dialog of the query results and returns its elevation toggle. */
async function openDownload(page: Page): Promise<Locator> {
  await page.locator('.tc-ctl-wfsquery-results [class*="-btn-dwn"]').first().click();
  // SITNA keeps closed dialogs in the page; the open one is the visible body's window.
  const modal = page.locator('.tc-modal-body:visible').first().locator('xpath=..');
  await expect(modal).toBeVisible({ timeout: 30_000 });
  return modal;
}

/** Clicks **Export to Excel** and returns the downloaded file. */
async function exportToExcel(page: Page, testInfo: TestInfo): Promise<{ filename: string; bytes: Buffer }> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.tc-ctl-wfsquery-results [class*="-btn-csv"]').first().click(),
  ]);
  const filename = download.suggestedFilename();
  const path = testInfo.outputPath(filename);
  await download.saveAs(path);
  await testInfo.attach(filename, { path });
  return { filename, bytes: readFileSync(path) };
}

test.describe('WFS Query results', () => {
  let seed: Seed | undefined;
  let admin: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
    seed = await seedLayer(admin);
    for (const field of FIELDS) {
      const response = await admin.post('/backend/api/cartography-parameters', {
        headers: ADMIN_JSON,
        data: { ...field, type: 'INFO', cartography: `${API}/cartographies/${seed.cartography}` },
      });
      expect(response.ok(), `${field.name}: ${response.status()}`).toBeTruthy();
    }
    await setAccess(admin, seed, 'read');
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

  test('labelled number and date columns keep their type alignment', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const table = await runQuery(page, seed!);
    await shot(page.locator('.tc-ctl-wfsquery-results'), testInfo, 'wfs-query-results-columns');

    const headers = await table.locator('tr').first().locator('th').allInnerTexts();
    const cell = (label: string) => table.locator('tr').nth(1).locator('td').nth(headers.indexOf(label));
    expect(headers).toEqual(expect.arrayContaining(['Code label', 'Population label', 'Surveyed label']));
    await expect(cell('Population label')).toHaveClass(/tc-numeric/);
    await expect(cell('Surveyed label')).toHaveClass(/tc-date/);
    await expect(cell('Code label')).not.toHaveClass(/tc-numeric|tc-date/);
  });

  test('exports the results as an .xlsx workbook with typed columns', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await runQuery(page, seed!);
    const { filename, bytes } = await exportToExcel(page, testInfo);
    expect(filename).toMatch(/\.xlsx$/);

    // jszip belongs to api-sitna, not to the root package.
    const JSZip = createRequire(resolve('sitmun-viewer/node_modules/api-sitna/package.json'))('jszip');
    const sheet: string = await (await JSZip.loadAsync(bytes)).file('xl/worksheets/sheet1.xml').async('string');
    // The columns of the table on screen, without SITNA's h3_ and h4_ source headings.
    const headers = [...sheet.split('</row>')[0].matchAll(/<t [^>]*>([^<]*)<\/t>/g)].map((match) => match[1]);
    expect(headers).toEqual(['Code label', 'Population label', 'Surveyed label']);
    expect(sheet).toMatch(/<c r="[A-Z]+2"><v>79007<\/v><\/c>/);
    // 2026-03-01 as an Excel day number, with the date style.
    expect(sheet).toMatch(/<c r="[A-Z]+2" s="1"><v>46082<\/v><\/c>/);
  });

  test('exports a feature that lacks an attribute under the right headers', async ({ page }) => {
    test.setTimeout(180_000);
    await runQuery(page, seed!);
    const rows = await page.evaluate(() => {
      type Panel = { tableData?: { results: Record<string, unknown>[] }; exportToExcel(): void };
      const { TC } = window as unknown as {
        TC: {
          Map: { get: (el: Element) => { getControlsByClass: (name: string) => Panel[] } };
          tool: { ExcelExport: { prototype: { Save: unknown } } };
        };
      };
      const map = TC.Map.get(document.querySelector('.tc-map')!);
      const panel = map.getControlsByClass('TC.control.ResultsPanel').find((control) => control.tableData)!;
      panel.tableData!.results.push({ 'Code label': 'E2E-2', 'Surveyed label': '2026-03-02' });
      return new Promise<unknown[][]>((done) => {
        TC.tool.ExcelExport.prototype.Save = (_name: string, exported: unknown[][]) => done(exported);
        panel.exportToExcel();
      });
    });
    const [headers, , second] = rows;
    expect(second[headers.indexOf('Population label')]).toBeUndefined();
    expect(second[headers.indexOf('Surveyed label')]).toEqual(new Date('2026-03-02T00:00:00Z'));
  });

  test('without displayElevation the results download offers no elevation', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await setTaskRows(admin, []);
    await runQuery(page, seed!);
    const modal = await openDownload(page);
    await shot(modal, testInfo, 'wfs-query-download-default');
    await expect(modal.locator('[class*="-elev"] sitna-toggle')).toHaveCount(0);
  });

  test('with displayElevation the results download offers elevation', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await setTaskRows(admin, [{ name: 'displayElevation', type: 'boolean', value: 'true' }]);
    try {
      await runQuery(page, seed!);
      const modal = await openDownload(page);
      await expect(modal.locator('[class*="-elev"] sitna-toggle')).toBeVisible();
      await shot(modal, testInfo, 'wfs-query-download-elevation');
    } finally {
      await setTaskRows(admin, []);
    }
  });
});
