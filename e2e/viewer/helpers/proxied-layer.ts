import { expect, type APIRequestContext, type Page, type Response } from '@playwright/test';

import { APP_ID, CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID, ROLE_ID, TERRITORY_ID } from '../fixtures';
import { ADMIN, ADMIN_JSON, API, addLayer, create } from './wfs-t';

/** A proxied WFS layer granted to the viewer role through its own permission, so the grant can be taken away. */
export type ProxiedLayer = { service: number; cartography: number; permission: number; node: number };

export type ProxiedLayerOptions = {
  /** The service name and layer title start with this. */
  name: string;
  serviceURL: string;
  typeName: string;
  /** Upstream basic auth, when the service needs it. */
  credentials?: { user: string; password: string };
};

/** Seeds a proxied WFS service with one layer, granted to the viewer role and listed in the viewer's tree. */
export async function seedProxiedLayer(admin: APIRequestContext, options: ProxiedLayerOptions): Promise<ProxiedLayer> {
  const stamp = Date.now();
  const title = `${options.name} ${stamp}`;
  const service = await create(admin, 'services', 'services', {
    name: `${options.name}-${stamp}`.toLowerCase().replace(/\s+/g, '-'),
    type: 'WFS',
    serviceURL: options.serviceURL,
    isProxied: true,
    blocked: false,
    ...(options.credentials
      ? { authenticationMode: 'HTTP Basic authentication', user: options.credentials.user, password: options.credentials.password }
      : {}),
  });
  const cartography = await addLayer(admin, service, title, options.typeName);
  const permission = await create(admin, 'cartography-groups', 'cartography-groups', { name: `${title} permission`, type: 'C' });
  const members = await admin.post(`/backend/api/cartography-groups/${permission}/members`, {
    headers: { ...ADMIN, 'Content-Type': 'text/uri-list' },
    data: `${API}/cartographies/${cartography}`,
  });
  expect(members.ok(), `members: ${members.status()}`).toBeTruthy();
  await grant(admin, permission);
  const availability = await admin.post('/backend/api/cartography-availabilities', {
    headers: ADMIN_JSON,
    data: { cartography: `${API}/cartographies/${cartography}`, territory: `${API}/territories/${TERRITORY_ID}` },
  });
  expect([201, 204, 409]).toContain(availability.status());
  const node = await create(admin, 'tree-nodes', 'tree-nodes', {
    name: title,
    order: 99,
    active: false,
    type: 'cartography',
    tree: `${API}/trees/${APP_ID}`,
    parent: `${API}/tree-nodes/${CHECKBOX_LOAD_FOLDER_TREE_NODE_DB_ID}`,
    cartography: `${API}/cartographies/${cartography}`,
  });
  return { service, cartography, permission, node };
}

export async function grant(admin: APIRequestContext, permission: number): Promise<void> {
  const response = await admin.post('/backend/api/cartography-group-roles', {
    headers: ADMIN_JSON,
    data: { permission: `${API}/cartography-groups/${permission}`, role: `${API}/roles/${ROLE_ID}`, access: 'read' },
  });
  expect(response.ok(), `grant: ${response.status()} ${await response.text()}`).toBeTruthy();
}

export async function revoke(admin: APIRequestContext, permission: number): Promise<void> {
  const response = await admin.delete(`/backend/api/cartography-group-roles/${permission}-${ROLE_ID}`, { headers: ADMIN });
  expect([204, 404]).toContain(response.status());
}

export async function removeLayer(admin: APIRequestContext, layer: ProxiedLayer): Promise<void> {
  const remove = (path: string) => admin.delete(`/backend/api/${path}`, { headers: ADMIN }).catch(() => undefined);
  await remove(`tree-nodes/${layer.node}`);
  await remove(`cartography-group-roles/${layer.permission}-${ROLE_ID}`);
  await remove(`cartography-groups/${layer.permission}`);
  await remove(`cartographies/${layer.cartography}`);
  await remove(`services/${layer.service}`);
}

export const layerRoute = (layer: ProxiedLayer) => `/proxy/${APP_ID}/${TERRITORY_ID}/WFS/${layer.service}/${layer.cartography}`;

export type RoutedRequest = { response: Response; method: string; request: string; params: URLSearchParams };

/** Responses from the layer route, with the request's name read from its query or its form body. */
export function recordLayerRoute(page: Page, layer: ProxiedLayer): RoutedRequest[] {
  const seen: RoutedRequest[] = [];
  page.on('response', (response) => {
    const request = response.request();
    const url = new URL(request.url());
    if (!url.pathname.endsWith(layerRoute(layer))) return;
    const form = /x-www-form-urlencoded/i.test(request.headers()['content-type'] ?? '');
    const params = form ? new URLSearchParams(request.postData() ?? '') : url.searchParams;
    const xml = /<(?:\w+:)?GetFeature\b/.test(request.postData() ?? '') ? 'getfeature' : '';
    const name = [...params].find(([key]) => /^request$/i.test(key))?.[1]?.toLowerCase() ?? xml;
    seen.push({ response, method: request.method(), request: name, params });
  });
  return seen;
}
