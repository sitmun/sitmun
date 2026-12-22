import { test, expect } from '@playwright/test';
import { APP_ID, MIA_PARENT_TASK_ID, TERRITORY_ID } from './fixtures';
import {
  installMiaRenderDeferredRoute,
  loadQueryableLeafIntoCapas,
  loginAndOpenMap,
  miaRenderTasksBody,
  selectMiaGfiFeature,
  simulateGetFeatureInfo,
  simulateGetFeatureInfoLayers,
  simulatePartialGetFeatureInfo,
} from './helpers/mia';

/**
 * More Info Advanced map render contract (#162):
 * after FeatureInfo-shaped identify results for Toponímia, viewer opens the MIA
 * overlay and POSTs /more-info-advanced/render with appId/terId + lang.
 *
 * Identify uses simulateGetFeatureInfo (responseCallback). Real map-click GFI
 * is covered by e2e:mia-cross (mia-gfi-click.spec.ts).
 */

test.describe('Viewer MIA render', () => {
  test('opens MIA overlay and POSTs render with appId terId and lang', async ({ page }) => {
    await page.route('**/api/tasks/template/more-info-advanced/render**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tasks: [
            {
              taskId: MIA_PARENT_TASK_ID,
              title: 'E2E MIA',
              html: '<p data-e2e-mia="1">rendered</p>',
            },
          ],
        }),
      });
    });

    await loginAndOpenMap(page);
    await loadQueryableLeafIntoCapas(page);

    const render = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        request.url().includes('/api/tasks/template/more-info-advanced/render'),
    );

    await simulateGetFeatureInfo(page);

    const renderRequest = await render;
    const url = new URL(renderRequest.url());
    expect(url.searchParams.get('lang')).toBe('ca');
    const body = renderRequest.postDataJSON() as {
      appId?: number;
      terId?: number;
      miaTaskIds?: number[];
    };
    expect(body).toMatchObject({
      appId: APP_ID,
      terId: TERRITORY_ID,
      miaTaskIds: [MIA_PARENT_TASK_ID],
    });

    await expect(page.locator('.sitmun-mia-popup-overlay.sitmun-mia-popup-visible')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator('[data-e2e-mia="1"]')).toBeVisible({ timeout: 15_000 });
  });

  test('live backend render returns seeded MIA parent in overlay', async ({ page }) => {
    await loginAndOpenMap(page);
    await loadQueryableLeafIntoCapas(page);

    const render = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().includes('/api/tasks/template/more-info-advanced/render'),
    );

    await simulateGetFeatureInfo(page);

    const renderResponse = await render;
    expect(renderResponse.status(), await renderResponse.text()).toBe(200);
    const json = (await renderResponse.json()) as {
      tasks?: Array<{ taskId?: number; html?: string; error?: string }>;
    };
    expect(json.tasks?.some((task) => task.taskId === MIA_PARENT_TASK_ID)).toBeTruthy();

    await expect(page.locator('.sitmun-mia-popup-overlay.sitmun-mia-popup-visible')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator(`[data-mia-task-id="${MIA_PARENT_TASK_ID}"]`)).toBeVisible({
      timeout: 15_000,
    });
  });

  test('render failure shows error in overlay', async ({ page }) => {
    await page.route('**/api/tasks/template/more-info-advanced/render**', async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'e2e-mia-render-failed' }),
      });
    });

    await loginAndOpenMap(page);
    await loadQueryableLeafIntoCapas(page);
    await simulateGetFeatureInfo(page);

    await expect(page.locator('.sitmun-mia-popup-overlay.sitmun-mia-popup-visible')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator('.sitmun-mia-error')).toBeVisible({ timeout: 15_000 });
  });

  test('close button hides MIA overlay', async ({ page }) => {
    await page.route('**/api/tasks/template/more-info-advanced/render**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tasks: [
            {
              taskId: MIA_PARENT_TASK_ID,
              title: 'E2E MIA',
              html: '<p data-e2e-mia="close">rendered</p>',
            },
          ],
        }),
      });
    });

    await loginAndOpenMap(page);
    await loadQueryableLeafIntoCapas(page);
    await simulateGetFeatureInfo(page);

    const overlay = page.locator('.sitmun-mia-popup-overlay.sitmun-mia-popup-visible');
    await expect(overlay).toBeVisible({ timeout: 15_000 });
    await page.locator('.sitmun-mia-popup-close').click();
    await expect(page.locator('.sitmun-mia-popup-overlay.sitmun-mia-popup-visible')).toHaveCount(0);
  });

  test('re-renders MIA for FeatureInfo currentFeature among multi-feature GFI', async ({
    page,
  }) => {
    await page.route('**/api/tasks/template/more-info-advanced/render**', async (route) => {
      const body = route.request().postDataJSON() as {
        parameters?: { marker?: string };
      };
      const marker = String(body.parameters?.marker ?? 'unknown');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tasks: [
            {
              taskId: MIA_PARENT_TASK_ID,
              title: 'E2E MIA',
              html: `<p data-e2e-mia-marker="${marker}">${marker}</p>`,
            },
          ],
        }),
      });
    });

    await loginAndOpenMap(page);
    await loadQueryableLeafIntoCapas(page);

    const firstRender = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        request.url().includes('/api/tasks/template/more-info-advanced/render'),
    );

    await simulateGetFeatureInfoLayers(page, [
      {
        name: '34_TOPO_TX',
        features: [
          { id: 1, marker: 'first' },
          { id: 2, marker: 'second' },
        ],
      },
    ]);

    const firstBody = (await firstRender).postDataJSON() as {
      parameters?: { marker?: string };
    };
    expect(firstBody.parameters?.marker).toBe('first');
    await expect(page.locator('[data-e2e-mia-marker="first"]')).toBeVisible({
      timeout: 15_000,
    });

    const secondRender = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        request.url().includes('/api/tasks/template/more-info-advanced/render') &&
        (request.postDataJSON() as { parameters?: { marker?: string } })?.parameters
          ?.marker === 'second',
    );

    await selectMiaGfiFeature(page, 1);

    await secondRender;
    await expect(page.locator('[data-e2e-mia-marker="second"]')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator('[data-e2e-mia-marker="first"]')).toHaveCount(0);
  });

  test('late first render does not overwrite a newer identify', async ({ page }) => {
    const deferreds = await installMiaRenderDeferredRoute(page);

    await loginAndOpenMap(page);
    await loadQueryableLeafIntoCapas(page);

    await simulateGetFeatureInfo(page, { id: 1, marker: 'stale' });
    await expect.poll(() => deferreds.length).toBe(1);

    await simulateGetFeatureInfo(page, { id: 2, marker: 'fresh' });
    await expect.poll(() => deferreds.length).toBe(2);

    deferreds[1].resolve(miaRenderTasksBody('fresh'));
    await expect(page.locator('[data-e2e-mia-marker="fresh"]')).toBeVisible({
      timeout: 15_000,
    });

    deferreds[0].resolve(miaRenderTasksBody('stale'));
    await expect(page.locator('[data-e2e-mia-marker="fresh"]')).toBeVisible();
    await expect(page.locator('[data-e2e-mia-marker="stale"]')).toHaveCount(0);
  });

  for (const [state, resolveFirst] of [
    ['shown', true],
    ['still loading', false],
  ] as const) {
    test(`a second layer answering while the report is ${state} joins it (#710)`, async ({
      page,
    }, testInfo) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (/reading 'layers'/.test(message.text())) errors.push(message.text());
      });
      const requested: unknown[] = [];
      page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().includes('/more-info-advanced/render')) {
          requested.push((request.postDataJSON() as { featureBbox?: number[] }).featureBbox);
        }
      });
      const deferreds = await installMiaRenderDeferredRoute(page);

      await loginAndOpenMap(page);
      await loadQueryableLeafIntoCapas(page);

      await simulatePartialGetFeatureInfo(page, [10, 20], [0]);
      await expect.poll(() => deferreds.length).toBe(1);
      if (resolveFirst) {
        deferreds[0].resolve(miaRenderTasksBody('first-layer'));
        await expect(page.locator('[data-e2e-mia-marker="first-layer"]')).toBeVisible();
      }

      await simulatePartialGetFeatureInfo(page, [10, 20], [0, 1]);
      // Past the open delay, so the picture shows what the second response left on screen.
      await page.waitForTimeout(1_000);
      deferreds[1]?.resolve(miaRenderTasksBody('both-layers'));
      if (!resolveFirst) deferreds[0].resolve(miaRenderTasksBody('first-layer'));
      await page.waitForTimeout(500);
      await page.screenshot({ path: testInfo.outputPath(`710-${resolveFirst ? 'shown' : 'loading'}.png`) });

      expect(errors).toEqual([]);
      expect(requested).toEqual([
        [0, 0, 10, 10],
        [0, 0, 20, 20],
      ]);
      await expect(page.locator('[data-e2e-mia-marker="both-layers"]')).toBeVisible();
      await expect(page.locator('[data-e2e-mia-marker="first-layer"]')).toHaveCount(0);
    });
  }

  test('close during load ignores a late render fulfill', async ({ page }) => {
    const deferreds = await installMiaRenderDeferredRoute(page);

    await loginAndOpenMap(page);
    await loadQueryableLeafIntoCapas(page);

    await simulateGetFeatureInfo(page, { id: 1, marker: 'late' });
    await expect.poll(() => deferreds.length).toBe(1);

    const overlay = page.locator('.sitmun-mia-popup-overlay.sitmun-mia-popup-visible');
    await expect(overlay).toBeVisible({ timeout: 15_000 });
    await page.locator('.sitmun-mia-popup-close').click();
    await expect(page.locator('.sitmun-mia-popup-overlay.sitmun-mia-popup-visible')).toHaveCount(
      0,
    );

    deferreds[0].resolve(miaRenderTasksBody('late'));
    await expect(page.locator('.sitmun-mia-popup-overlay.sitmun-mia-popup-visible')).toHaveCount(
      0,
    );
    await expect(page.locator('[data-e2e-mia-marker="late"]')).toHaveCount(0);
  });
});
