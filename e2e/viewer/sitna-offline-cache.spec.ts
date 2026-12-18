import { test, expect, type ConsoleMessage, type Page, type TestInfo } from '@playwright/test';
import {
  APP_ID,
  fetchCapabilities,
  readViewerCredentials,
  TERRITORY_ID,
  waitForMiddlewareUrlInIndexedDb,
  waitForProxyTokenInIndexedDb,
  waitForServiceWorkerControl,
} from './fixtures';

const CACHE_NAME = 'e2e-offline-map';
const CACHED_PATH = '/favicon.ico';

async function attach(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const file = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path: file });
  await testInfo.attach(name, { path: file, contentType: 'image/png' });
}

/** SITNA logs `<scope> register` when its worker registers and `Could not register service worker` when it does not. */
const sitnaRegistration = (message: ConsoleMessage) =>
  / register$/.test(message.text()) || message.text().startsWith('Could not register service worker');

test.describe('SITNA offline map cache', () => {
  test('SITNA shares the viewer service worker, which still authorizes proxy requests', async ({ page }, testInfo) => {
    const credentials = await readViewerCredentials();
    await page.goto('/auth/login');
    await page.locator('input[name="username"]').fill(credentials.username);
    await page.locator('input[name="password"]').fill(credentials.password);
    await page.locator('form .login-button button').click();
    await expect(page).toHaveURL(/\/user\/dashboard/, { timeout: 30_000 });

    const registration = page.waitForEvent('console', { predicate: sitnaRegistration, timeout: 60_000 });
    await page.goto(`/user/map/${APP_ID}/${TERRITORY_ID}`, { waitUntil: 'domcontentloaded' });
    const registered = (await registration).text();
    await page.locator('.tc-map').first().waitFor({ timeout: 30_000 });
    await attach(page, testInfo, 'sitna-offline-cache-before');

    expect(registered, 'SITNA registers its service worker').toMatch(/ register$/);
    await expect(page.getByText('must be accessed through HTTPS'), 'no HTTPS warning').toHaveCount(0);

    const scripts = await page.evaluate(async () =>
      (await navigator.serviceWorker.getRegistrations()).map((r) => [new URL(r.scope).pathname, r.active?.scriptURL ?? '']),
    );
    expect(scripts, 'one worker, the viewer one, at the root').toEqual([['/', expect.stringMatching(/\/ServiceWorker\.js$/)]]);

    await waitForServiceWorkerControl(page);
    await waitForMiddlewareUrlInIndexedDb(page);
    await waitForProxyTokenInIndexedDb(page);
    const capabilities = await fetchCapabilities(page);
    expect(capabilities.status, 'the proxy still answers with the token').toBe(200);
    expect(capabilities.body).toContain('E2E Secured WMS Stub');

    const cacheThrough = (action: 'create' | 'delete', done: 'cached' | 'deleted') =>
      page.evaluate(
        ({ action, done, name, path }) =>
          new Promise<void>((resolve, reject) => {
            const listener = (event: MessageEvent) => {
              if (event.data?.name !== name || event.data.event === 'progress') return;
              navigator.serviceWorker.removeEventListener('message', listener);
              if (event.data.event === done) resolve();
              else reject(new Error(JSON.stringify(event.data)));
            };
            navigator.serviceWorker.addEventListener('message', listener);
            navigator.serviceWorker.controller!.postMessage({ action, name, list: [new URL(path, location.href).href] });
          }),
        { action, done, name: CACHE_NAME, path: CACHED_PATH },
      );
    await cacheThrough('create', 'cached');
    await page.context().setOffline(true);
    const offline = await page.evaluate((path) => fetch(path).then((r) => r.status, (e: Error) => e.message), CACHED_PATH);
    await page.context().setOffline(false);
    await cacheThrough('delete', 'deleted');
    expect(offline, 'offline, a file in an offline map cache is answered from it').toBe(200);
    await attach(page, testInfo, 'sitna-offline-cache-after');
  });
});
