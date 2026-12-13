import { expect, type APIRequestContext } from '@playwright/test';

import { readViewerCredentials } from '../fixtures';

/** Logs in as the viewer user and returns a proxy token for `/middleware/proxy` calls. */
export async function proxyToken(viewer: APIRequestContext): Promise<string> {
  const credentials = await readViewerCredentials();
  const login = await viewer.post('/backend/api/authenticate', {
    data: { username: credentials.username, password: credentials.password },
  });
  expect(login.ok(), `viewer login failed: ${login.status()} ${await login.text()}`).toBeTruthy();
  const proxy = await viewer.post('/backend/api/authenticate/proxy');
  expect(proxy.ok(), `proxy token failed: ${proxy.status()} ${await proxy.text()}`).toBeTruthy();
  const body = (await proxy.json()) as { proxy_token?: string };
  expect(body.proxy_token, 'proxy_token missing').toBeTruthy();
  return body.proxy_token as string;
}
