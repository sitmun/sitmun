import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { APP_ID, isBackendRequest, readViewerCredentials, TERRITORY_ID } from './fixtures';

/**
 * Back and Next move the map to the previous and next extent the user viewed (#181).
 * The seed application has `sitna.navBar`; the buttons sit in the toolbar column under Home.
 */
type Extent = [number, number, number, number];

async function login(page: Page): Promise<void> {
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
}

function readExtent(page: Page): Promise<Extent | null> {
  return page.evaluate(() => {
    const TC = (window as unknown as { TC?: { getMap?: (el: Element) => any } }).TC;
    const map = Array.from(document.querySelectorAll('.tc-map, #mapa'))
      .map((el) => TC?.getMap?.(el))
      .find((candidate) => candidate && !candidate.div?.closest?.('.tc-ctl-ovmap') && candidate.baseLayers?.length);
    return (map?.getExtent?.() as Extent | undefined) ?? null;
  });
}

/** Same view within 1% of the extent width: setExtent fits to the viewport. */
function near(actual: Extent | null, expected: Extent): boolean {
  if (!actual) {
    return false;
  }
  const tolerance = (expected[2] - expected[0]) * 0.01;
  return actual.every((value, i) => Math.abs(value - expected[i]!) <= tolerance);
}

async function attachControls(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const home = page.locator('.tc-ctl-nav-home-btn');
  const box = (await home.boundingBox())!;
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({
    path,
    clip: { x: 0, y: Math.max(0, box.y - 200), width: 260, height: 420 },
  });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test.describe('Map extent history (#181)', () => {
  test('Back returns to the extent before a pan and Next goes forward again', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await login(page);
    await page.goto(`/user/map/${APP_ID}/${TERRITORY_ID}`, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => readExtent(page), { timeout: 90_000 }).not.toBeNull();
    await expect(page.locator('.map-loading-overlay')).toBeHidden({ timeout: 90_000 });
    await expect(page.locator('.tc-ctl-nav-home-btn')).toBeVisible({ timeout: 30_000 });
    await attachControls(page, testInfo, 'extent-history-before');

    const back = page.getByRole('button', { name: 'Previous view' });
    const next = page.getByRole('button', { name: 'Next view' });
    await expect(back).toBeDisabled();
    await expect(next).toBeDisabled();
    // Same toolbar column as Home and zoom+, one 44px step apart: Home, Back, Next, zoom+.
    const column = await Promise.all(
      [page.locator('.tc-ctl-nav-home-btn'), back, next, page.locator('.tc-ctl-nav .tc-ctl-nav-btn-zoomin')].map(
        async (button) => (await button.boundingBox())!,
      ),
    );
    for (const box of column) {
      expect(box.x, 'toolbar column x').toBeCloseTo(column[0]!.x, 0);
      expect(box.width, 'toolbar button width').toBeCloseTo(column[0]!.width, 0);
    }
    for (const [i, box] of column.slice(1).entries()) {
      expect(box.y - column[i]!.y, 'toolbar step').toBeCloseTo(44, 0);
    }

    const start = (await readExtent(page))!;
    await page.mouse.move(720, 500);
    await page.mouse.down();
    await page.mouse.move(520, 400, { steps: 10 });
    await page.mouse.up();
    await expect.poll(() => readExtent(page)).not.toEqual(start);
    await expect(back).toBeEnabled();
    const panned = (await readExtent(page))!;
    expect(near(panned, start)).toBe(false);

    await attachControls(page, testInfo, 'extent-history-after');

    await back.click();
    await expect.poll(async () => near(await readExtent(page), start)).toBe(true);
    await expect(back).toBeDisabled();
    await expect(next).toBeEnabled();

    await next.click();
    await expect.poll(async () => near(await readExtent(page), panned)).toBe(true);
    await expect(next).toBeDisabled();
    await expect(back).toBeEnabled();
  });
});
