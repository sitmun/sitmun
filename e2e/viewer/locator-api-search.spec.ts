import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { v4 as uuidv4 } from 'uuid';

import { APP_ID, TERRITORY_ID, readViewerCredentials } from './fixtures';
import { urls } from '../ports.mjs';
import { ADMIN_HEADERS, grant, loginAdmin } from './helpers/tasks';

/** A locator over an API query task: the locator declares the keys, the query task declares none. */
test.describe('Locator search on an API task', () => {
  let upstream: Server;
  let received: URL[];

  test.beforeAll(async () => {
    received = [];
    upstream = createServer((req, res) => {
      received.push(new URL(req.url ?? '/', 'http://upstream'));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ features: [] }));
    });
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  });

  test('sends a declared key the client sent, leaves out one it did not, and refuses an undeclared key', async ({
    playwright,
  }) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      await loginAdmin(admin);
      const port = (upstream.address() as AddressInfo).port;
      const query = await createTask(admin, 5, {
        scope: 'web-api-query',
        command: `http://127.0.0.1:${port}/geocode`,
        parameters: [],
      });
      const locator = await createTask(admin, 4, {
        parameters: [
          { variable: 'resultsPath', value: '/features' },
          { variable: 'text', type: 'request' },
          { variable: 'municipi', type: 'request' },
        ],
      });
      const relation = await admin.post('/backend/api/task-relations', {
        headers: ADMIN_HEADERS,
        data: {
          task: `http://localhost/api/tasks/${locator}`,
          relatedTask: `http://localhost/api/tasks/${query}`,
          relationType: 'query-task',
        },
      });
      expect(relation.ok(), await relation.text()).toBeTruthy();
      const token = await proxyToken(viewer);
      const headers = { Authorization: `Bearer ${token}` };

      const search = await viewer.get(proxyUrl(locator, { text: 'rambla' }), { headers });
      expect(search.status(), await search.text()).toBe(200);
      const sent = received.at(-1);
      expect(sent?.pathname).toBe('/geocode');
      expect(sent?.searchParams.get('text')).toBe('rambla');
      expect(sent?.searchParams.has('municipi')).toBe(false);

      const before = received.length;
      const refused = await viewer.get(proxyUrl(locator, { text: 'rambla', owner: '2' }), { headers });
      expect(refused.status()).toBe(400);
      expect(received).toHaveLength(before);
    } finally {
      await admin.dispose();
      await viewer.dispose();
    }
  });
});

async function createTask(
  admin: APIRequestContext,
  type: number,
  properties: Record<string, unknown>,
): Promise<number> {
  const created = await admin.post('/backend/api/tasks', {
    headers: ADMIN_HEADERS,
    data: { name: `e2e-locator-${Date.now()}-${uuidv4().slice(0, 8)}`, properties },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const body = (await created.json()) as { id?: number; _links?: { self?: { href?: string } } };
  const id = body.id ?? Number(body._links?.self?.href?.match(/\/tasks\/(\d+)/)?.[1]);
  expect(id).toBeTruthy();
  const typePut = await admin.put(`/backend/api/tasks/${id}/type`, {
    headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'text/uri-list' },
    data: `http://localhost/api/task-types/${type}`,
  });
  expect(typePut.ok() || typePut.status() === 204, await typePut.text()).toBeTruthy();
  await grant(admin, id);
  return id;
}

function proxyUrl(taskId: number, params: Record<string, string>): string {
  return `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/API/${taskId}?${new URLSearchParams(params)}`;
}

async function proxyToken(viewer: APIRequestContext): Promise<string> {
  const { username, password } = await readViewerCredentials();
  const login = await viewer.post('/backend/api/authenticate', { data: { username, password } });
  expect(login.ok(), await login.text()).toBeTruthy();
  const proxy = await viewer.post('/backend/api/authenticate/proxy');
  expect(proxy.ok(), await proxy.text()).toBeTruthy();
  return ((await proxy.json()) as { proxy_token: string }).proxy_token;
}
