import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { urls } from '../ports.mjs';
import { PRINT_MAP_TASK_ID } from './fixtures';
import { loginAdmin } from './helpers/tasks';
import { loginAndOpenMap, openPrintPanel } from './helpers/print-map';
import { cleanUp, createLeaf, loadLeaf, openMap, type Created } from './helpers/leaf';

/**
 * sitna.printMap declares its options in STM_TSK_UI.TUI_SCHEMA. The profile carries only
 * declared, valid rows, and the `sitmun` row `application.logo` resolves to the
 * application's logo (application 10001 in the H2 fixtures).
 */
const APPLICATION_LOGO = 'https://sitmun.org/Documents/Imatges/8480img1320220524090127.jpg';
const SETUP_ROWS = [{ name: 'legend', type: 'object', value: '{"orientation":"portrait"}' }];
const TEST_ROWS = [
  { name: 'logo', type: 'sitmun', value: '{"sitmunRef":"application.logo"}' },
  { name: 'legend', type: 'object', value: '{"orientation":"landscape"}' },
];
// 1×1 transparent PNG served in place of the external logo.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

async function patchPrintTask(
  playwright: import('@playwright/test').PlaywrightWorkerArgs['playwright'],
  parameters: unknown[],
): Promise<number> {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const response = await admin.patch(`/backend/api/tasks/${PRINT_MAP_TASK_ID}`, {
      headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/merge-patch+json' },
      data: { properties: { parameters } },
    });
    return response.status();
  } finally {
    await admin.dispose();
  }
}

type PrintedLogo = { option: unknown; image: boolean; width: number };

/**
 * What SITNA puts in the logo slot of the print sheet: PrintMap.getLogo() loads `options.logo`
 * and embeds it as a data URL, the same step a PDF print runs. No logo gives an empty slot.
 */
async function printedLogo(page: import('@playwright/test').Page): Promise<PrintedLogo> {
  // Print opens SITNA's preview, which sets the page format the sheet layout needs.
  await page.locator('#tc-slot-print sitna-button.tc-ctl-prnmap-btn').click();
  await page.locator('#mapa.tc-ctl-prnmap-printing').waitFor({ timeout: 40_000 });
  return page.evaluate(async () => {
    const w = window as unknown as {
      TC: {
        Map: {
          get(el: Element | null): {
            getControlsByClass(c: string): Array<{
              options: Record<string, unknown>;
              getLogo(): Promise<{ image?: string; width: number }>;
            }>;
          };
        };
      };
    };
    const control = w.TC.Map.get(document.querySelector('.tc-map')).getControlsByClass('TC.control.PrintMap')[0];
    const column = await control.getLogo();
    return {
      option: control.options.logo,
      image: typeof column.image === 'string' && column.image.startsWith('data:image/'),
      width: column.width,
    };
  });
}

test.describe('sitna.printMap options in the client profile', () => {
  test.afterEach(async ({ playwright }) => {
    expect(await patchPrintTask(playwright, SETUP_ROWS)).toBe(200);
  });

  test('rejects an undeclared option on save', async ({ playwright }) => {
    expect(
      await patchPrintTask(playwright, [{ name: 'orientationDefault', type: 'string', value: 'landscape' }]),
    ).toBe(400);
  });

  test('sends a null logo as null, so SITNA prints none', async ({ page, playwright }) => {
    expect(await patchPrintTask(playwright, [{ name: 'logo', type: 'null', value: null }])).toBe(200);

    const profile = await loginAndOpenMap(page);
    const task = profile.tasks?.find((t) => t.id === `task/${PRINT_MAP_TASK_ID}`);
    expect(task?.parameters).toEqual({ logo: null });

    await openPrintPanel(page);
    expect(await printedLogo(page)).toEqual({ option: null, image: false, width: 0 });
  });

  test('prints the viewer default logo when the task stores none', async ({ page }) => {
    // afterEach leaves only the legend row, so the viewer's controlDefaults logo applies.
    const profile = await loginAndOpenMap(page);
    const task = profile.tasks?.find((t) => t.id === `task/${PRINT_MAP_TASK_ID}`);
    expect(task?.parameters).not.toHaveProperty('logo');

    await openPrintPanel(page);
    const logo = await printedLogo(page);
    expect(logo.option).toBe('assets/logos/logo_orange.png');
    expect(logo.image).toBe(true);
  });

  test('sends the application logo and declared options to SITNA', async ({ page, playwright }, testInfo) => {
    expect(await patchPrintTask(playwright, TEST_ROWS)).toBe(200);
    let logoRequests = 0;
    await page.route(APPLICATION_LOGO, (route) => {
      logoRequests += 1;
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    });

    const profile = await loginAndOpenMap(page);
    const task = profile.tasks?.find((t) => t.id === `task/${PRINT_MAP_TASK_ID}`);
    expect(task?.parameters).toEqual({ logo: APPLICATION_LOGO, legend: { orientation: 'landscape' } });

    await openPrintPanel(page);
    const options = await page.evaluate(() => {
      const w = window as unknown as {
        TC: { Map: { get(el: Element | null): { getControlsByClass(c: string): Array<{ options: Record<string, unknown> }> } } };
      };
      const control = w.TC.Map.get(document.querySelector('.tc-map')).getControlsByClass('TC.control.PrintMap')[0];
      return { logo: control.options.logo, legend: control.options.legend };
    });
    expect(options).toEqual({ logo: APPLICATION_LOGO, legend: { orientation: 'landscape' } });

    // The panel, before Print opens the preview and hides it.
    const path = testInfo.outputPath('print-with-logo-after.png');
    await page.locator('#tc-slot-print').screenshot({ path });
    await testInfo.attach('print-with-logo-after', { path, contentType: 'image/png' });

    // SITNA loads the application's logo into the sheet's logo slot.
    const logo = await printedLogo(page);
    expect(logo).toMatchObject({ option: APPLICATION_LOGO, image: true });
    expect(logo.width).toBeGreaterThan(0);
    expect(logoRequests).toBeGreaterThan(0);
  });

  /**
   * SITNA adds a legend page to the PDF when a visible WMS layer is in scale, turned to
   * `legend.orientation` (portrait when unset, PrintMap.js). The map page is printed portrait,
   * so only the option can turn the legend page.
   */
  for (const { stored, expected } of [
    { stored: 'landscape', expected: 'landscape' },
    { stored: undefined, expected: 'portrait' },
  ] as const) {
    test(`prints the legend page ${expected} when legend.orientation is ${stored ?? 'not stored'}`, async ({
      page,
      playwright,
    }, testInfo) => {
      test.setTimeout(180_000);
      const rows = stored ? [{ name: 'legend', type: 'object', value: JSON.stringify({ orientation: stored }) }] : [];
      expect(await patchPrintTask(playwright, rows)).toBe(200);

      const admin = await playwright.request.newContext({ baseURL: urls.viewer });
      const created: Created = {};
      try {
        await loginAdmin(admin);
        await createLeaf(admin, created, {
          title: `E2E legend page ${expected}`,
          serviceURL: `${urls.wmsStub}/wms`,
          isProxied: false,
          layers: ['DTE50_MUN'],
        });

        await openMap(page);
        const getMap = page.waitForResponse(
          (response) =>
            /REQUEST=GetMap/i.test(response.url()) &&
            new URL(response.url()).searchParams.get('LAYERS') === 'DTE50_MUN',
          { timeout: 60_000 },
        );
        await loadLeaf(page, created);
        await getMap;

        await openPrintPanel(page);
        await page.selectOption('#print-design', 'portrait');
        await page.selectOption('#print-size', 'a4');
        await page.locator('#tc-slot-print sitna-button.tc-ctl-prnmap-btn').click();
        await page.locator('#mapa.tc-ctl-prnmap-printing').waitFor({ timeout: 40_000 });

        const download = page.waitForEvent('download', { timeout: 120_000 });
        await page.locator('.tc-ctl-prnmap-btn-pdf').click();
        const pdfPath = testInfo.outputPath(`legend-${expected}.pdf`);
        await (await download).saveAs(pdfPath);
        await testInfo.attach(`legend-${expected}.pdf`, { path: pdfPath, contentType: 'application/pdf' });

        const pages = pageOrientations(readFileSync(pdfPath));
        expect(pages[0], 'map page').toBe('portrait');
        expect(pages.length, 'map page plus legend page').toBeGreaterThanOrEqual(2);
        expect(pages.slice(1), 'legend pages').toEqual(pages.slice(1).map(() => expected));
      } finally {
        await cleanUp(admin, created);
        await admin.dispose();
      }
    });
  }
});

/** Each page's orientation, in order, from the `/MediaBox` pdfmake writes in plain text. */
function pageOrientations(pdf: Buffer): Array<'portrait' | 'landscape'> {
  const boxes = [...pdf.toString('latin1').matchAll(/\/MediaBox \[\s*[\d.]+ [\d.]+ ([\d.]+) ([\d.]+)\s*\]/g)];
  return boxes.map(([, width, height]) => (Number(width) > Number(height) ? 'landscape' : 'portrait'));
}
