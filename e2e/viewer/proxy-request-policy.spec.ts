import { expect, test, type APIRequestContext } from '@playwright/test';

import { APP_ID, SERVICE_ID, TERRITORY_ID } from './fixtures';
import { proxyToken } from './helpers/proxy';
import { urls } from '../ports.mjs';

/**
 * The proxy forwards only the OGC requests SITMUN clients send. Seed cartography 10004 is on
 * service SERVICE_ID with layers DTE50_MUN,DTE50_PROV.
 */
const CARTOGRAPHY_ID = 10004;
const LAYERS = 'DTE50_MUN,DTE50_PROV';
const SHARED = `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WMS/${SERVICE_ID}`;
const PER_LAYER = `${SHARED}/${CARTOGRAPHY_ID}`;
const GET_MAP = [
  ['SERVICE', 'WMS'],
  ['VERSION', '1.3.0'],
  ['REQUEST', 'GetMap'],
  ['LAYERS', LAYERS],
  ['STYLES', ''],
  ['CRS', 'EPSG:25831'],
  ['BBOX', '400000,4500000,500000,4700000'],
  ['WIDTH', '2'],
  ['HEIGHT', '2'],
  ['FORMAT', 'image/png'],
];
const SLD =
  '<StyledLayerDescriptor><NamedLayer><Name>not_in_any_cartography</Name></NamedLayer></StyledLayerDescriptor>';

/** Keeps keys as given, including two that differ only in case. */
function query(path: string, pairs: string[][]): string {
  return `${path}?${pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;
}

function replace(pairs: string[][], key: string, value: string): string[][] {
  return pairs.map(([k, v]) => [k, k === key ? value : v]);
}

test.describe('Proxy request policy', () => {
  let viewer: APIRequestContext;
  let headers: Record<string, string>;

  test.beforeAll(async ({ playwright }) => {
    viewer = await playwright.request.newContext({ baseURL: urls.viewer });
    headers = { Authorization: `Bearer ${await proxyToken(viewer)}` };
  });

  test.afterAll(async () => {
    await viewer.dispose();
  });

  test('a request a SITMUN client sends is forwarded', async () => {
    const getMap = await viewer.get(query(PER_LAYER, GET_MAP), { headers });
    expect(getMap.status(), await getMap.text()).toBe(200);
    const capabilities = await viewer.get(
      query(SHARED, [
        ['SERVICE', 'WMS'],
        ['VERSION', '1.3.0'],
        ['REQUEST', 'GetCapabilities'],
      ]),
      { headers },
    );
    expect(capabilities.status(), await capabilities.text()).toBe(200);
  });

  test('a key sent twice is refused with its reason', async () => {
    const response = await viewer.get(
      query(PER_LAYER, [...GET_MAP, ['TRANSPARENT', 'TRUE'], ['TRANSPARENT', 'FALSE']]),
      { headers },
    );
    const text = await response.text();
    expect(response.status(), text).toBe(400);
    expect(JSON.parse(text)).toMatchObject({
      type: 'https://sitmun.org/problems/request-refused',
      detail: 'repeated key TRANSPARENT',
    });
  });

  // 403: the layer checks refuse. 400: the parameter rules refuse, with a reason.
  for (const [name, url, status] of [
    [
      'two REQUEST keys that differ only in case',
      query(SHARED, [
        ['REQUEST', 'GetCapabilities'],
        ['request', 'GetFeatureInfo'],
        ['LAYERS', LAYERS],
        ['QUERY_LAYERS', LAYERS],
      ]),
      400,
    ],
    [
      'an SLD_BODY GetMap that names no LAYERS',
      query(PER_LAYER, [
        ['SERVICE', 'WMS'],
        ['REQUEST', 'GetMap'],
        ['SLD_BODY', SLD],
      ]),
      400,
    ],
    ['the WMS 1.0 operation name map', query(PER_LAYER, replace(GET_MAP, 'REQUEST', 'map')), 403],
    [
      'a parameter no SITMUN client sends',
      query(PER_LAYER, [...GET_MAP, ['VIEWPARAMS', 'a:1']]),
      400,
    ],
  ] as const) {
    test(`${name} is refused`, async () => {
      const response = await viewer.get(url, { headers });
      expect(response.status(), await response.text()).toBe(status);
    });
  }
});
