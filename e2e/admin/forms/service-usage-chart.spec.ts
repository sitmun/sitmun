import type { APIRequestContext, Page } from '@playwright/test';

import { test, expect } from '../fixtures';
import { waitForFormReady } from '../helpers/form';

const USAGE_PATH = /\/api\/services\/\d+\/usage$/;

const SUCCESSFUL = [255, 147, 0];
const FAILED = [198, 40, 40];

function usageView(): unknown {
  const series = Array.from({ length: 30 }, (_, day) => {
    const date = new Date(Date.UTC(2026, 9, 1 + day)).toISOString().slice(0, 10);
    return { index: date, value: 40 + day, failed: day % 3 };
  });
  const total = series.reduce((sum, point) => sum + point.value, 0);
  const failed = series.reduce((sum, point) => sum + point.failed, 0);
  return {
    measured: true,
    total,
    failed,
    lastUsedDay: series[series.length - 1].index,
    viewerLoads: 0,
    series,
    operations: [],
    applications: [],
  };
}

async function serviceIdByName(request: APIRequestContext, name: string): Promise<number> {
  const response = await request.get('/backend/api/services?size=200', {
    headers: { 'X-SITMUN-Client': 'admin' },
  });
  expect(response.ok(), `GET services: ${response.status()}`).toBeTruthy();
  const body = (await response.json()) as { _embedded?: { services?: Array<{ id: number; name: string }> } };
  const service = body._embedded?.services?.find((item) => item.name === name);
  expect(service, `service ${name}`).toBeDefined();
  return service!.id;
}

/** Pixels of each series color in the chart canvas, split at the plot's top edge (grid `top: 10%`). */
async function paintedColors(page: Page): Promise<{ legend: number[]; plot: number[] }> {
  return page.locator('app-chart-card .echarts-instance canvas').first().evaluate(
    (node, colors) => {
      const canvas = node as HTMLCanvasElement;
      const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
      const legend = colors.map(() => 0);
      const plot = colors.map(() => 0);
      if (!data) {
        return { legend, plot };
      }
      const band = Math.floor(canvas.height * 0.1);
      for (let i = 0; i < data.length; i += 4) {
        const row = Math.floor(i / 4 / canvas.width);
        colors.forEach(([r, g, b], index) => {
          if (data[i + 3] > 200 && Math.abs(data[i] - r) < 8 && Math.abs(data[i + 1] - g) < 8 && Math.abs(data[i + 2] - b) < 8) {
            (row < band ? legend : plot)[index]++;
          }
        });
      }
      return { legend, plot };
    },
    [SUCCESSFUL, FAILED],
  );
}

test.describe('Service usage chart', () => {
  test('paints the stacked daily bars and keeps the legend above the plot', async ({ page, request }) => {
    const serviceId = await serviceIdByName(request, 'PNOA');
    await page.route(
      (url) => USAGE_PATH.test(url.pathname),
      (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(usageView()) }),
    );

    await page.goto(`/#/service/${serviceId}/serviceForm`);
    await waitForFormReady(page, 'name');
    await page.getByRole('tab', { name: 'Usage', exact: true }).click();
    await expect(page.getByText('Requests per day', { exact: true })).toBeVisible();

    await expect
      .poll(async () => (await paintedColors(page)).plot.every((count) => count > 0), {
        timeout: 15_000,
        message: 'successful and failed bars painted',
      })
      .toBe(true);
    const { legend } = await paintedColors(page);
    expect(legend.every((count) => count > 0), `legend icons in the top band: ${legend}`).toBe(true);
  });
});
