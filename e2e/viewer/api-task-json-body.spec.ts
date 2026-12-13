import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { v4 as uuidv4 } from 'uuid';

import { APP_ID, TERRITORY_ID, readViewerCredentials } from './fixtures';
import { urls } from '../ports.mjs';
import { ADMIN_HEADERS, grant, loginAdmin } from './helpers/tasks';

type Received = { method?: string; url: URL; contentType?: string; body: string };

/** An API task with body parameters, as sitmun-touristic sends it: a JSON POST through the proxy. */
test.describe('API task JSON body', () => {
  let upstream: Server;
  let received: Received[];

  test.beforeAll(async () => {
    received = [];
    upstream = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        received.push({
          method: req.method,
          url: new URL(req.url ?? '/', 'http://upstream'),
          contentType: req.headers['content-type'],
          body,
        });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ features: [] }));
      });
    });
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  });

  test('sends declared body keys upstream as JSON and refuses an undeclared one', async ({ playwright }) => {
    const admin = await playwright.request.newContext({ baseURL: urls.viewer });
    const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    try {
      await loginAdmin(admin);
      const port = (upstream.address() as AddressInfo).port;
      const task = await createApiTask(admin, {
        scope: 'web-api-query',
        command: `http://127.0.0.1:${port}/search`,
        parameters: [
          { variable: 'lang', type: 'query' },
          { variable: 'text', type: 'body', required: true },
          { variable: 'source', type: 'body', value: 'sitmun', provided: true },
        ],
      });
      const headers = {
        Authorization: `Bearer ${await proxyToken(viewer)}`,
        'Content-Type': 'application/json',
      };
      const url = `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/API/${task}`;

      const sent = await viewer.post(`${url}?lang=ca`, { headers, data: { text: 'rambla' } });
      expect(sent.status(), await sent.text()).toBe(200);
      const last = received.at(-1);
      expect(last?.method).toBe('POST');
      expect(last?.url.pathname).toBe('/search');
      expect(last?.url.searchParams.get('lang')).toBe('ca');
      expect(last?.url.searchParams.has('text')).toBe(false);
      expect(last?.contentType).toContain('application/json');
      expect(JSON.parse(last?.body ?? '')).toEqual({ text: 'rambla', source: 'sitmun' });

      const before = received.length;
      const refused = await viewer.post(url, { headers, data: { text: 'rambla', owner: '2' } });
      expect(refused.status()).toBe(400);
      expect(received).toHaveLength(before);
    } finally {
      await admin.dispose();
      await viewer.dispose();
    }
  });
});

async function createApiTask(admin: APIRequestContext, properties: Record<string, unknown>): Promise<number> {
  const created = await admin.post('/backend/api/tasks', {
    headers: ADMIN_HEADERS,
    data: { name: `e2e-api-json-${Date.now()}-${uuidv4().slice(0, 8)}`, properties },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const body = (await created.json()) as { id?: number; _links?: { self?: { href?: string } } };
  const id = body.id ?? Number(body._links?.self?.href?.match(/\/tasks\/(\d+)/)?.[1]);
  expect(id).toBeTruthy();
  const typePut = await admin.put(`/backend/api/tasks/${id}/type`, {
    headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'text/uri-list' },
    data: 'http://localhost/api/task-types/5',
  });
  expect(typePut.ok() || typePut.status() === 204, await typePut.text()).toBeTruthy();
  await grant(admin, id);
  return id;
}

async function proxyToken(viewer: APIRequestContext): Promise<string> {
  const { username, password } = await readViewerCredentials();
  const login = await viewer.post('/backend/api/authenticate', { data: { username, password } });
  expect(login.ok(), await login.text()).toBeTruthy();
  const proxy = await viewer.post('/backend/api/authenticate/proxy');
  expect(proxy.ok(), await proxy.text()).toBeTruthy();
  return ((await proxy.json()) as { proxy_token: string }).proxy_token;
}
