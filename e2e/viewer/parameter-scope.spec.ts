import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  APP_ID,
  SERVICE_ID,
  TERRITORY_ID,
  UPSTREAM_PASSWORD,
  UPSTREAM_URL,
  UPSTREAM_USER,
} from './fixtures';
import { proxyToken } from './helpers/proxy';
import { grant } from './helpers/tasks';
import {
  NAMESPACE as WFS_T_NAMESPACE,
  TYPE_NAME as WFS_T_TYPE,
  removeAccess,
  seedLayer,
  setAccess,
  upstreamTransactions,
  type Seed,
} from './helpers/wfs-t';
import { urls } from '../ports.mjs';

const ADMIN_HEADERS = {
  'X-SITMUN-Client': 'admin',
  'Content-Type': 'application/json',
};

/** Seed cartography on service 3: layers DTE50_MUN,DTE50_PROV. */
const CARTOGRAPHY_ID = 10004;
const LAYERS = 'DTE50_MUN,DTE50_PROV';
const STUB_LAST_QUERY = `${urls.wmsStub}/last-query`;
const PROXY_CARTOGRAPHY = `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WMS/${SERVICE_ID}/${CARTOGRAPHY_ID}`;

test('a service check probe between a request and its read leaves the last query alone', async ({ playwright }) => {
  // ServiceCheckDispatcher probes stub services with GetCapabilities every second.
  const stub = await playwright.request.newContext();
  try {
    const getMap = await stub.get(`${urls.wmsStub}/wms?SERVICE=WMS&REQUEST=GetMap&LAYERS=E2E_PROBE_RACE&STYLES=`);
    expect(getMap.status()).toBeLessThan(500);
    await stub.get(`${urls.wmsStub}/wms?service=WMS&request=GetCapabilities`);
    const body = (await (await stub.get(STUB_LAST_QUERY)).json()) as {
      request: string;
      query: Record<string, string>;
      recent: { request?: string }[];
    };
    expect(body.request).toBe('getmap');
    expect(body.query.LAYERS).toBe('E2E_PROBE_RACE');
    expect(body.recent.at(-1)?.request).toBe('getcapabilities');
  } finally {
    await stub.dispose();
  }
});

test('WMS rows apply to both operations; INFO and GETMAP stay on theirs; UI rows stay off', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await createScopedParameters(admin);
    const token = await proxyToken(viewer);

    const getMap = await viewer.get(wmsUrl('GetMap'), {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(getMap.ok(), `GetMap failed: ${getMap.status()} ${await getMap.text()}`).toBeTruthy();
    const getMapNames = await upstreamNames(viewer);
    expect(getMapNames).toEqual(expect.arrayContaining(['E2E_PROTOCOL', 'E2E_GETMAP', 'E2E_LAYER']));
    expect(getMapNames).toEqual(expect.not.arrayContaining(['E2E_INFO', 'E2E_LAYER_INFO', 'E2E_OLPARAM']));

    const getFeatureInfo = await viewer.get(wmsUrl('GetFeatureInfo'), {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(
      getFeatureInfo.ok(),
      `GetFeatureInfo failed: ${getFeatureInfo.status()} ${await getFeatureInfo.text()}`,
    ).toBeTruthy();
    const infoNames = await upstreamNames(viewer);
    expect(infoNames).toEqual(
      expect.arrayContaining(['E2E_PROTOCOL', 'E2E_INFO', 'E2E_LAYER', 'E2E_LAYER_INFO']),
    );
    expect(infoNames).toEqual(expect.not.arrayContaining(['E2E_GETMAP', 'E2E_OLPARAM']));
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('WFS protocol reaches upstream and a UI row does not', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const cartographyId = await createProxiedCartography(admin, 'WFS', 'E2E_WFS_LAYER');
    const service = await serviceUri(admin, cartographyId);
    await postParameter(admin, '/backend/api/service-parameters', {
      name: 'E2E_WFS_PROTOCOL',
      value: 'protocol',
      type: 'WFS',
      service,
    });
    await postParameter(admin, '/backend/api/service-parameters', {
      name: 'E2E_WFS_OLPARAM',
      value: 'ol',
      type: 'WFS',
      use: 'UI',
      rule: 'FIXED',
      service,
    });

    const token = await proxyToken(viewer);
    const response = await viewer.get(
      proxyUrl('WFS', await serviceIdOf(admin, cartographyId), cartographyId, {
        SERVICE: 'WFS',
        VERSION: '2.0.0',
        REQUEST: 'GetFeature',
        TYPENAME: 'E2E_WFS_LAYER',
      }),
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(response.ok(), `WFS failed: ${response.status()} ${await response.text()}`).toBeTruthy();
    const names = await upstreamNamesFor(viewer, 'getfeature');
    expect(names).toEqual(expect.arrayContaining(['E2E_WFS_PROTOCOL']));
    expect(names).toEqual(expect.not.arrayContaining(['E2E_WFS_OLPARAM']));
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('a WFS body follows the service Accept POST setting', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const cartographyId = await createProxiedCartography(admin, 'WFS', 'E2E_WFS_POST');
    const serviceId = await serviceIdOf(admin, cartographyId);
    const url = proxyUrl('WFS', serviceId, cartographyId, {});
    const body = `<wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"><wfs:Query typeNames="E2E_WFS_POST"/></wfs:GetFeature>`;
    const post = async (token?: string) =>
      viewer.post(url, {
        headers: {
          'Content-Type': 'application/xml',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        data: body,
      });
    const token = await proxyToken(viewer);

    const off = await post(token);
    expect(off.status()).toBe(400);
    expect(await off.text()).toContain('does not accept a request body');

    await patchService(admin, serviceId, { acceptPost: 'AUTHENTICATED' });
    const authenticated = await post(token);
    expect(authenticated.ok(), `${authenticated.status()} ${await authenticated.text()}`).toBeTruthy();
    const sent = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { request: string; query: { body?: string } };
    expect(sent.request).toBe('post');
    expect(sent.query.body).toContain('E2E_WFS_POST');
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('a WFS GetPropertyValue passes as KVP and as a text/xml body', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const cartographyId = await createProxiedCartography(admin, 'WFS', 'E2E_WFS_GPV');
    const serviceId = await serviceIdOf(admin, cartographyId);
    const token = await proxyToken(viewer);
    const auth = { Authorization: `Bearer ${token}` };

    const kvp = await viewer.get(
      proxyUrl('WFS', serviceId, cartographyId, {
        SERVICE: 'WFS',
        VERSION: '2.0.0',
        REQUEST: 'GetPropertyValue',
        TYPENAMES: 'E2E_WFS_GPV',
        VALUEREFERENCE: 'name',
      }),
      { headers: auth },
    );
    expect(kvp.ok(), `${kvp.status()} ${await kvp.text()}`).toBeTruthy();
    const got = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { query: Record<string, string> };
    expect(got.query.REQUEST).toBe('GetPropertyValue');
    expect(got.query.VALUEREFERENCE).toBe('name');

    await patchService(admin, serviceId, { acceptPost: 'AUTHENTICATED' });
    const posted = await viewer.post(proxyUrl('WFS', serviceId, cartographyId, {}), {
      headers: { ...auth, 'Content-Type': 'text/xml; charset=UTF-8' },
      data: `<wfs:GetPropertyValue service="WFS" version="2.0.0" valueReference="name" xmlns:wfs="http://www.opengis.net/wfs/2.0"><wfs:Query typeNames="E2E_WFS_GPV"/></wfs:GetPropertyValue>`,
    });
    expect(posted.ok(), `${posted.status()} ${await posted.text()}`).toBeTruthy();
    const sent = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { request: string; query: { body?: string } };
    expect(sent.request).toBe('post');
    expect(sent.query.body).toContain('wfs:GetPropertyValue');
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('a client CQL_FILTER on a WFS read goes upstream as an FES FILTER, and a function call is refused', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const cartographyId = await createProxiedCartography(admin, 'WFS', 'E2E_WFS_CQL');
    const serviceId = await serviceIdOf(admin, cartographyId);
    const auth = { Authorization: `Bearer ${await proxyToken(viewer)}` };
    const search = (cql: string) =>
      viewer.get(
        proxyUrl('WFS', serviceId, cartographyId, {
          SERVICE: 'WFS',
          VERSION: '2.0.0',
          REQUEST: 'GetFeature',
          TYPENAMES: 'E2E_WFS_CQL',
          CQL_FILTER: cql,
        }),
        { headers: auth },
      );

    const translated = await search("CMUNICIPIO=31001 OR CMUNICIPIO='31002'");
    expect(translated.ok(), `${translated.status()} ${await translated.text()}`).toBeTruthy();
    const got = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { query: Record<string, string> };
    expect(got.query.CQL_FILTER).toBeUndefined();
    expect(got.query.FILTER).toMatch(
      /<fes:Filter xmlns:fes="http:\/\/www.opengis.net\/fes\/2.0"><fes:Or><fes:PropertyIsEqualTo><fes:ValueReference>CMUNICIPIO<\/fes:ValueReference><fes:Literal>31001</,
    );

    const refused = await search("querySingle('roads','geom','id=1') = 1");
    expect(refused.status()).toBe(400);
    expect(await refused.text()).toContain('CQL_FILTER is outside the supported subset');
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('a WFS read on a filtered layer: a FIXED FILTER row refuses a client filter, a NARROW one is joined to it', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const cartographyId = await createProxiedCartography(admin, 'WFS', 'E2E_WFS_FILTERED');
    const serviceId = await serviceIdOf(admin, cartographyId);
    await patchService(admin, serviceId, { acceptPost: 'EVERYONE' });
    const auth = { Authorization: `Bearer ${await proxyToken(viewer)}` };
    const cql = await admin.post('/backend/api/cartography-service-parameters', {
      headers: ADMIN_HEADERS,
      data: {
        name: 'CQL_FILTER',
        value: "muni='1'",
        type: 'WFS',
        cartography: `http://localhost/api/cartographies/${cartographyId}`,
      },
    });
    expect(cql.ok(), `${cql.status()} ${await cql.text()}`).toBeTruthy();

    const kvp = await viewer.get(
      proxyUrl('WFS', serviceId, cartographyId, {
        SERVICE: 'WFS',
        VERSION: '2.0.0',
        REQUEST: 'GetFeature',
        TYPENAMES: 'E2E_WFS_FILTERED',
      }),
      { headers: auth },
    );
    expect(kvp.ok(), `${kvp.status()} ${await kvp.text()}`).toBeTruthy();
    const got = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { query: Record<string, string> };
    expect(got.query.CQL_FILTER).toBe("muni='1'");

    const body = await viewer.post(proxyUrl('WFS', serviceId, cartographyId, {}), {
      headers: { ...auth, 'Content-Type': 'application/xml' },
      data: `<wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"><wfs:Query typeNames="E2E_WFS_FILTERED"/></wfs:GetFeature>`,
    });
    expect(body.status()).toBe(400);
    expect(await body.text()).toContain('needs the layer filter as a NARROW FILTER row');

    const filterRow = {
      name: 'FILTER',
      value:
        '<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0"><fes:PropertyIsEqualTo><fes:ValueReference>muni</fes:ValueReference><fes:Literal>1</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>',
      type: 'WFS',
      cartography: `http://localhost/api/cartographies/${cartographyId}`,
    };
    const beside = await admin.post('/backend/api/cartography-service-parameters', {
      headers: ADMIN_HEADERS,
      data: filterRow,
    });
    expect(beside.status()).toBe(422);
    expect(await beside.text()).toContain('CQL_FILTER and FILTER cannot both filter one request');
    const removed = await admin.delete(`/backend/api/cartography-service-parameters/${idFrom(cql.headers().location ?? '', 'cartography-service-parameters')}`, {
      headers: { 'X-SITMUN-Client': 'admin' },
    });
    expect(removed.ok(), `${removed.status()} ${await removed.text()}`).toBeTruthy();
    const fixed = await admin.post('/backend/api/cartography-service-parameters', {
      headers: ADMIN_HEADERS,
      data: { ...filterRow, use: 'REQUEST', rule: 'FIXED' },
    });
    expect(fixed.ok(), `${fixed.status()} ${await fixed.text()}`).toBeTruthy();
    const getFeature = `<wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"><wfs:Query typeNames="E2E_WFS_FILTERED"/></wfs:GetFeature>`;
    const search =
      '<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0"><fes:PropertyIsLike wildCard="*" singleChar="." escapeChar="!"><fes:ValueReference>name</fes:ValueReference><fes:Literal>N*</fes:Literal></fes:PropertyIsLike></fes:Filter>';
    const searchUrl = proxyUrl('WFS', serviceId, cartographyId, {
      SERVICE: 'WFS',
      VERSION: '2.0.0',
      REQUEST: 'GetFeature',
      TYPENAMES: 'E2E_WFS_FILTERED',
      FILTER: search,
    });

    const fixedBody = await viewer.post(proxyUrl('WFS', serviceId, cartographyId, {}), {
      headers: { ...auth, 'Content-Type': 'application/xml' },
      data: getFeature,
    });
    expect(fixedBody.status()).toBe(400);
    expect(await fixedBody.text()).toContain('a request body is refused beside a FIXED FILTER row');
    const fixedSearch = await viewer.get(searchUrl, { headers: auth });
    expect(fixedSearch.status()).toBe(400);
    expect(await fixedSearch.text()).toContain('a client FILTER is refused beside a FIXED FILTER row');

    const fixedId = idFrom(fixed.headers().location ?? '', 'cartography-service-parameters');
    const toNarrow = await admin.patch(`/backend/api/cartography-service-parameters/${fixedId}`, {
      headers: { ...ADMIN_HEADERS, 'Content-Type': 'application/merge-patch+json' },
      data: { use: 'REQUEST', rule: 'NARROW' },
    });
    expect(toNarrow.ok(), `${toNarrow.status()} ${await toNarrow.text()}`).toBeTruthy();
    const narrowed = await viewer.post(proxyUrl('WFS', serviceId, cartographyId, {}), {
      headers: { ...auth, 'Content-Type': 'application/xml' },
      data: `<wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"><wfs:Query typeNames="E2E_WFS_FILTERED"/></wfs:GetFeature>`,
    });
    expect(narrowed.ok(), `${narrowed.status()} ${await narrowed.text()}`).toBeTruthy();
    const sent = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { request: string; query: { body?: string } };
    expect(sent.request).toBe('post');
    expect(sent.query.body).toMatch(/<wfs:Query typeNames="E2E_WFS_FILTERED"><fes:Filter[^>]*><fes:PropertyIsEqualTo><fes:ValueReference>muni</);

    const narrowSearch = await viewer.get(searchUrl, { headers: auth });
    expect(narrowSearch.ok(), `${narrowSearch.status()} ${await narrowSearch.text()}`).toBeTruthy();
    const joined = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { query: Record<string, string> };
    expect(joined.query.FILTER).toMatch(
      /<fes:And><fes:PropertyIsEqualTo><fes:ValueReference>muni<\/fes:ValueReference>.*<fes:PropertyIsLike[^>]*><fes:ValueReference>name</,
    );

    const boxed = await viewer.get(
      proxyUrl('WFS', serviceId, cartographyId, {
        SERVICE: 'WFS',
        VERSION: '2.0.0',
        REQUEST: 'GetFeature',
        TYPENAMES: 'E2E_WFS_FILTERED',
        BBOX: '1,2,3,4,EPSG:4326',
      }),
      { headers: auth },
    );
    expect(boxed.ok(), `${boxed.status()} ${await boxed.text()}`).toBeTruthy();
    const folded = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { query: Record<string, string> };
    expect(Object.keys(folded.query).map((k) => k.toUpperCase())).not.toContain('BBOX');
    expect(folded.query.FILTER).toMatch(
      /<fes:And><fes:PropertyIsEqualTo>.*<\/fes:PropertyIsEqualTo><fes:BBOX><gml:Envelope srsName="EPSG:4326">/,
    );
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('a NARROW row with a list variable is written per territory code, in KVP and in a body', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const json = async (path: string) => {
      const response = await admin.get(path, { headers: { 'X-SITMUN-Client': 'admin' } });
      expect(response.ok(), `${path}: ${response.status()}`).toBeTruthy();
      return response.json();
    };
    const territory = (await json(`/backend/api/territories/${TERRITORY_ID}`)) as { code: string };
    const application = (await json(`/backend/api/applications/${APP_ID}`)) as { accessChildrenTerritory?: boolean };
    const members = application.accessChildrenTerritory
      ? Object.values(
          ((await json(`/backend/api/territories/${TERRITORY_ID}/members`)) as {
            _embedded?: Record<string, { code?: string }[]>;
          })._embedded ?? {},
        ).flat()
      : [];
    const codes = [territory.code, ...[...new Set(members.map((m) => m.code).filter((c): c is string => !!c && c !== territory.code))].sort()];

    const cartographyId = await createProxiedCartography(admin, 'WFS', 'E2E_WFS_LIST');
    const serviceId = await serviceIdOf(admin, cartographyId);
    await patchService(admin, serviceId, { acceptPost: 'EVERYONE' });
    const auth = { Authorization: `Bearer ${await proxyToken(viewer)}` };
    await postParameter(admin, '/backend/api/cartography-service-parameters', {
      name: 'FILTER',
      value:
        '<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:sitmun="http://sitmun.org"><fes:PropertyIsEqualTo><fes:ValueReference>sitmun:MUN_INE</fes:ValueReference><fes:Literal>#{MUN_INES}</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>',
      type: 'WFS',
      use: 'REQUEST',
      rule: 'NARROW',
      cartography: `http://localhost/api/cartographies/${cartographyId}`,
    });
    const literals = (xml: string) => [...xml.matchAll(/<fes:Literal>([^<]*)<\/fes:Literal>/g)].map((m) => m[1]);

    const kvp = await viewer.get(
      proxyUrl('WFS', serviceId, cartographyId, {
        SERVICE: 'WFS',
        VERSION: '2.0.0',
        REQUEST: 'GetFeature',
        TYPENAMES: 'E2E_WFS_LIST',
        CQL_FILTER: "name LIKE 'N%'",
      }),
      { headers: auth },
    );
    expect(kvp.ok(), `${kvp.status()} ${await kvp.text()}`).toBeTruthy();
    const got = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { query: Record<string, string> };
    expect(got.query.FILTER).not.toContain('#{');
    expect(got.query.FILTER).toContain('<fes:ValueReference>sitmun:MUN_INE</fes:ValueReference>');
    expect(got.query.FILTER).toContain('<fes:And>');
    expect(literals(got.query.FILTER).slice(0, codes.length)).toEqual(codes);

    const body = await viewer.post(proxyUrl('WFS', serviceId, cartographyId, {}), {
      headers: { ...auth, 'Content-Type': 'application/xml' },
      data: `<wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"><wfs:Query typeNames="E2E_WFS_LIST"/></wfs:GetFeature>`,
    });
    expect(body.ok(), `${body.status()} ${await body.text()}`).toBeTruthy();
    const sent = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { query: { body?: string } };
    expect(sent.query.body).not.toContain('#{');
    expect(literals(sent.query.body ?? '')).toEqual(codes);

    const injected = await viewer.post(proxyUrl('WFS', serviceId, cartographyId, {}), {
      headers: { ...auth, 'Content-Type': 'application/xml' },
      data: `<wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:fes="http://www.opengis.net/fes/2.0"><wfs:Query typeNames="E2E_WFS_LIST"><fes:Filter><fes:PropertyIsEqualTo><fes:ValueReference>x</fes:ValueReference><fes:Literal>#{MUN_INES}</fes:Literal></fes:PropertyIsEqualTo></fes:Filter></wfs:Query></wfs:GetFeature>`,
    });
    expect(injected.status()).toBe(400);
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('a FIXED WMS FILTER row as the 1.3.1 FILTRO conversion writes it is written per territory code on GetMap and GetFeatureInfo', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const territory = (await (
      await admin.get(`/backend/api/territories/${TERRITORY_ID}`, { headers: { 'X-SITMUN-Client': 'admin' } })
    ).json()) as { code: string };
    const cartographyId = await createProxiedCartography(admin, 'WMS', 'E2E_WMS_MUNI');
    const serviceId = await serviceIdOf(admin, cartographyId);
    const auth = { Authorization: `Bearer ${await proxyToken(viewer)}` };
    const saved = await admin.post('/backend/api/cartography-service-parameters', {
      headers: ADMIN_HEADERS,
      data: {
        name: 'FILTER',
        value:
          '<ogc:Filter xmlns:ogc="http://www.opengis.net/ogc"><ogc:Or>' +
          '<ogc:PropertyIsEqualTo><ogc:PropertyName>sitmun:MUN_INE</ogc:PropertyName><ogc:Literal>#{MUN_INES}</ogc:Literal></ogc:PropertyIsEqualTo>' +
          '<ogc:PropertyIsEqualTo><ogc:PropertyName>COD_MUNI</ogc:PropertyName><ogc:Literal>#{MUN_INES}</ogc:Literal></ogc:PropertyIsEqualTo>' +
          '</ogc:Or></ogc:Filter>',
        type: 'WMS',
        use: 'REQUEST',
        rule: 'FIXED',
        cartography: `http://localhost/api/cartographies/${cartographyId}`,
      },
    });
    expect(saved.ok(), `save: ${saved.status()} ${await saved.text()}`).toBeTruthy();
    const common = { SERVICE: 'WMS', VERSION: '1.3.0', LAYERS: 'E2E_WMS_MUNI', STYLES: '', CRS: 'EPSG:4326', BBOX: '0,0,1,1', WIDTH: '10', HEIGHT: '10' };
    const sentFilter = async (request: string) => {
      const body = (await (await viewer.get(STUB_LAST_QUERY)).json()) as {
        recent?: { request?: string; query?: Record<string, string> }[];
      };
      const entry = [...(body.recent ?? [])].reverse().find((e) => e.request === request);
      expect(entry, `stub has no ${request}`).toBeTruthy();
      return Object.entries(entry?.query ?? {}).find(([k]) => k.toUpperCase() === 'FILTER')?.[1] ?? '';
    };

    const getMap = await viewer.get(proxyUrl('WMS', serviceId, cartographyId, { ...common, REQUEST: 'GetMap', FORMAT: 'image/png' }), { headers: auth });
    expect(getMap.ok(), `GetMap: ${getMap.status()} ${await getMap.text()}`).toBeTruthy();
    const mapFilter = await sentFilter('getmap');
    expect(mapFilter).not.toContain('#{');
    expect(mapFilter).toContain(`<ogc:PropertyName>sitmun:MUN_INE</ogc:PropertyName><ogc:Literal>${territory.code}</ogc:Literal>`);
    expect(mapFilter).toContain(`<ogc:PropertyName>COD_MUNI</ogc:PropertyName><ogc:Literal>${territory.code}</ogc:Literal>`);

    const info = await viewer.get(
      proxyUrl('WMS', serviceId, cartographyId, {
        ...common,
        REQUEST: 'GetFeatureInfo',
        QUERY_LAYERS: 'E2E_WMS_MUNI',
        INFO_FORMAT: 'application/json',
        I: '5',
        J: '5',
      }),
      { headers: auth },
    );
    expect(info.ok(), `GetFeatureInfo: ${info.status()} ${await info.text()}`).toBeTruthy();
    const infoFilter = await sentFilter('getfeatureinfo');
    expect(infoFilter).not.toContain('#{');
    expect(infoFilter).toContain(`<ogc:Literal>${territory.code}</ogc:Literal>`);
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('a NARROW ENV row sends its pairs and adds only listed client keys on GetMap', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const territory = (await (
      await admin.get(`/backend/api/territories/${TERRITORY_ID}`, { headers: { 'X-SITMUN-Client': 'admin' } })
    ).json()) as { code: string };
    const cartographyId = await createProxiedCartography(admin, 'WMS', 'E2E_WMS_ENV');
    const serviceId = await serviceIdOf(admin, cartographyId);
    const auth = { Authorization: `Bearer ${await proxyToken(viewer)}` };
    await postParameter(admin, '/backend/api/cartography-service-parameters', {
      name: 'ENV',
      value: 'muni:#{TERR_COD}',
      type: 'WMS',
      use: 'REQUEST',
      rule: 'NARROW',
      allowed: JSON.stringify({ type: 'enum', values: [{ value: 'color' }] }),
      cartography: `http://localhost/api/cartographies/${cartographyId}`,
    });
    const getMap = (env?: string) =>
      viewer.get(
        proxyUrl('WMS', serviceId, cartographyId, {
          SERVICE: 'WMS',
          VERSION: '1.3.0',
          REQUEST: 'GetMap',
          LAYERS: 'E2E_WMS_ENV',
          STYLES: '',
          CRS: 'EPSG:4326',
          BBOX: '0,0,1,1',
          WIDTH: '10',
          HEIGHT: '10',
          FORMAT: 'image/png',
          ...(env === undefined ? {} : { env }),
        }),
        { headers: auth },
      );
    const sentEnv = async () => {
      const body = (await (await viewer.get(STUB_LAST_QUERY)).json()) as {
        recent?: { request?: string; query?: Record<string, string> }[];
      };
      const entry = [...(body.recent ?? [])]
        .reverse()
        .find((e) => e.request === 'getmap' && Object.entries(e.query ?? {}).some(([k, v]) => k.toUpperCase() === 'LAYERS' && v === 'E2E_WMS_ENV'));
      expect(entry, 'stub has no GetMap for E2E_WMS_ENV').toBeTruthy();
      return Object.entries(entry?.query ?? {})
        .filter(([k]) => k.toUpperCase() === 'ENV')
        .map(([, v]) => v);
    };

    const alone = await getMap();
    expect(alone.ok(), `${alone.status()} ${await alone.text()}`).toBeTruthy();
    expect(await sentEnv()).toEqual([`muni:${territory.code}`]);

    const added = await getMap('color:red');
    expect(added.ok(), `${added.status()} ${await added.text()}`).toBeTruthy();
    expect(await sentEnv()).toEqual([`muni:${territory.code};color:red`]);

    const override = await getMap('muni:99999');
    expect(override.status()).toBe(400);
    expect(await override.text()).toContain('muni is set by the row');
    const unlisted = await getMap('all:true');
    expect(unlisted.status()).toBe(400);
    expect(await unlisted.text()).toContain('all is not among the keys clients may add');
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('a layer with INFO rows takes only its own styles and no client ENV, and save refuses a row that opens one', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const cartographyId = await createProxiedCartography(admin, 'WMS', 'E2E_WMS_FIELDS');
    const cartography = `http://localhost/api/cartographies/${cartographyId}`;
    const serviceId = await serviceIdOf(admin, cartographyId);
    const auth = { Authorization: `Bearer ${await proxyToken(viewer)}` };
    const style = await admin.post('/backend/api/cartography-styles', {
      headers: ADMIN_HEADERS,
      data: { name: 'plain', title: 'plain', defaultStyle: true, cartography },
    });
    expect(style.ok(), `create style failed: ${style.status()} ${await style.text()}`).toBeTruthy();
    const info = { name: 'NAME', value: 'Name', format: 'T', type: 'INFO' };
    await postParameter(admin, '/backend/api/cartography-parameters', { ...info, cartography });
    const getMap = (extra: Record<string, string>) =>
      viewer.get(
        proxyUrl('WMS', serviceId, cartographyId, {
          SERVICE: 'WMS',
          VERSION: '1.3.0',
          REQUEST: 'GetMap',
          LAYERS: 'E2E_WMS_FIELDS',
          STYLES: '',
          CRS: 'EPSG:4326',
          BBOX: '0,0,1,1',
          WIDTH: '10',
          HEIGHT: '10',
          FORMAT: 'image/png',
          ...extra,
        }),
        { headers: auth },
      );

    for (const styles of ['', 'plain']) {
      const drawn = await getMap({ STYLES: styles });
      expect(drawn.ok(), `STYLES=${styles}: ${drawn.status()} ${await drawn.text()}`).toBeTruthy();
    }
    const otherStyle = await getMap({ STYLES: 'by_owner' });
    expect(otherStyle.status()).toBe(400);
    expect(await otherStyle.text()).toContain('names a style not set up on the layer');
    const env = await getMap({ env: 'color:red' });
    expect(env.status()).toBe(400);
    expect(await env.text()).toContain('is refused on a layer with field rules');

    const narrowEnv = {
      name: 'ENV',
      value: 'muni:1',
      type: 'WMS',
      use: 'REQUEST',
      rule: 'NARROW',
      allowed: JSON.stringify({ type: 'enum', values: [{ value: 'color' }] }),
    };
    const opening = await admin.post('/backend/api/cartography-service-parameters', {
      headers: ADMIN_HEADERS,
      data: { ...narrowEnv, cartography },
    });
    expect(opening.status()).toBe(422);
    expect(await opening.text()).toContain('has field rules');

    const openId = await createProxiedCartography(admin, 'WMS', 'E2E_WMS_OPEN');
    const open = `http://localhost/api/cartographies/${openId}`;
    await postParameter(admin, '/backend/api/cartography-service-parameters', { ...narrowEnv, cartography: open });
    const rule = await admin.post('/backend/api/cartography-parameters', {
      headers: ADMIN_HEADERS,
      data: { ...info, cartography: open },
    });
    expect(rule.status()).toBe(422);
    expect(await rule.text()).toContain('Field rules need ENV closed to clients');
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('a WFS form POST is checked as KVP and reaches the server as the service declares', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const cartographyId = await createProxiedCartography(admin, 'WFS', 'E2E_WFS_FORM');
    const serviceId = await serviceIdOf(admin, cartographyId);
    await postParameter(admin, '/backend/api/cartography-service-parameters', {
      name: 'CQL_FILTER',
      value: "muni='1'",
      type: 'WFS',
      cartography: `http://localhost/api/cartographies/${cartographyId}`,
    });
    const headers = {
      Authorization: `Bearer ${await proxyToken(viewer)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    const url = proxyUrl('WFS', serviceId, cartographyId, {});
    const form = new URLSearchParams({
      SERVICE: 'WFS',
      VERSION: '2.0.0',
      REQUEST: 'GetFeature',
      TYPENAMES: 'E2E_WFS_FORM',
    }).toString();

    const posted = await viewer.post(url, { headers, data: form });
    expect(posted.ok(), `${posted.status()} ${await posted.text()}`).toBeTruthy();
    const sent = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { request: string; query: Record<string, string> };
    expect(sent.request).toBe('post');
    const upstream = new URLSearchParams(sent.query.body);
    expect(upstream.get('REQUEST')).toBe('GetFeature');
    expect(upstream.get('TYPENAMES')).toBe('E2E_WFS_FORM');
    expect(upstream.get('CQL_FILTER')).toBe("muni='1'");

    const querySingle = new URLSearchParams({
      SERVICE: 'WFS',
      VERSION: '2.0.0',
      REQUEST: 'GetFeature',
      TYPENAMES: 'E2E_WFS_FORM',
      FILTER:
        '<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0"><fes:PropertyIsEqualTo><fes:Function name="querySingle"><fes:Literal>secret</fes:Literal><fes:Literal>name</fes:Literal><fes:Literal>INCLUDE</fes:Literal></fes:Function><fes:Literal>x</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>',
    }).toString();
    const refused = await viewer.post(url, { headers, data: querySingle });
    const asQuery = await viewer.get(
      proxyUrl('WFS', serviceId, cartographyId, Object.fromEntries(new URLSearchParams(querySingle))),
      { headers: { Authorization: headers.Authorization } },
    );
    expect(refused.ok()).toBe(false);
    expect(refused.status()).toBe(asQuery.status());

    const repeated = await viewer.post(proxyUrl('WFS', serviceId, cartographyId, { REQUEST: 'GetFeature' }), {
      headers,
      data: form,
    });
    expect(await repeated.text()).toContain('repeated key');
    expect(repeated.status()).toBe(400);

    await patchService(admin, serviceId, { formPostUpstream: false });
    const asGet = await viewer.post(url, { headers, data: form });
    expect(asGet.ok(), `${asGet.status()} ${await asGet.text()}`).toBeTruthy();
    const got = (await (await viewer.get(STUB_LAST_QUERY)).json()) as { request: string; query: Record<string, string> };
    expect(got.request).not.toBe('post');
    expect(got.query.TYPENAMES).toBe('E2E_WFS_FORM');
    expect(got.query.CQL_FILTER).toBe("muni='1'");
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('a WFS body calling querySingle is refused', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const cartographyId = await createProxiedCartography(admin, 'WFS', 'E2E_WFS_QL');
    const serviceId = await serviceIdOf(admin, cartographyId);
    await patchService(admin, serviceId, { acceptPost: 'EVERYONE' });
    const auth = { Authorization: `Bearer ${await proxyToken(viewer)}` };

    const refused = await viewer.post(proxyUrl('WFS', serviceId, cartographyId, {}), {
      headers: { ...auth, 'Content-Type': 'application/xml' },
      data: `<wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:fes="http://www.opengis.net/fes/2.0"><wfs:Query typeNames="E2E_WFS_QL"><fes:Filter><fes:PropertyIsEqualTo><fes:Function name="querySingle"><fes:Literal>secret</fes:Literal><fes:Literal>name</fes:Literal><fes:Literal>INCLUDE</fes:Literal></fes:Function><fes:Literal>x</fes:Literal></fes:PropertyIsEqualTo></fes:Filter></wfs:Query></wfs:GetFeature>`,
    });
    expect(refused.status()).toBe(400);
    expect(await refused.text()).toContain('reads outside the grant');
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

test('a WFS Transaction needs Allow Transaction and read/write access on the layer', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  let seed: Seed | undefined;
  try {
    await loginAdmin(admin);
    seed = await seedLayer(admin);
    const url = `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WFS/${seed.service}/${seed.cartography}`;
    const body = `<wfs:Transaction service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:app="${WFS_T_NAMESPACE}"><wfs:Insert><${WFS_T_TYPE}><app:code>E2E-SCOPE</app:code></${WFS_T_TYPE}></wfs:Insert></wfs:Transaction>`;
    const token = await proxyToken(viewer);
    const post = async () =>
      viewer.post(url, {
        headers: { 'Content-Type': 'application/xml', Authorization: `Bearer ${token}` },
        data: body,
      });

    await patchService(admin, seed.service, { allowTransaction: false });
    await setAccess(admin, seed, 'readWrite');
    const off = await post();
    expect(off.status()).toBe(400);
    expect(await off.text()).toContain('does not allow a Transaction');

    await patchService(admin, seed.service, { allowTransaction: true });
    await setAccess(admin, seed, 'read');
    expect((await post()).status(), 'a read grant alone must not write').toBe(403);

    await setAccess(admin, seed, 'readWrite');
    const before = await upstreamTransactions(viewer);
    const written = await post();
    expect(written.ok(), `${written.status()} ${await written.text()}`).toBeTruthy();
    expect(await upstreamTransactions(viewer)).toBe(before + 1);
  } finally {
    if (seed) await dropSeed(admin, seed);
    await admin.dispose();
    await viewer.dispose();
  }
});

async function dropSeed(admin: APIRequestContext, seed: Seed): Promise<void> {
  await removeAccess(admin, seed);
  const remove = (path: string) => admin.delete(`/backend/api/${path}`, { headers: ADMIN_HEADERS }).catch(() => undefined);
  await remove(`tree-nodes/${seed.node}`);
  await remove(`tree-nodes/${seed.readOnly.node}`);
  await remove(`cartography-groups/${seed.permission}`);
  await remove(`cartographies/${seed.cartography}`);
  await remove(`cartographies/${seed.readOnly.cartography}`);
  await remove(`services/${seed.service}`);
}

async function patchService(admin: APIRequestContext, serviceId: number, data: Record<string, unknown>): Promise<void> {
  const patched = await admin.patch(`/backend/api/services/${serviceId}`, {
    headers: { 'X-SITMUN-Client': 'admin', 'Content-Type': 'application/merge-patch+json' },
    data,
  });
  expect(patched.ok(), `${patched.status()} ${await patched.text()}`).toBeTruthy();
}

test('a + in a client value reaches the WFS server as +, not as a space', async ({ playwright }) => {
  // SITNA WFS Edit asks for this format; read with a space, GeoServer answers 400.
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const cartographyId = await createProxiedCartography(admin, 'WFS', 'E2E_WFS_PLUS');
    const token = await proxyToken(viewer);
    const outputFormat = 'application/gml+xml; version=3.2';
    const response = await viewer.get(
      proxyUrl('WFS', await serviceIdOf(admin, cartographyId), cartographyId, {
        SERVICE: 'WFS',
        VERSION: '2.0.0',
        REQUEST: 'DescribeFeatureType',
        TYPENAME: 'E2E_WFS_PLUS',
        outputFormat,
      }),
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(response.ok(), `WFS failed: ${response.status()} ${await response.text()}`).toBeTruthy();
    const body = await lastQuery(viewer);
    const sent = [...(body.recent ?? [])].reverse().find((entry) => entry.request === 'describefeaturetype');
    expect(sent?.query?.outputFormat).toBe(outputFormat);
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});


test('a WMTS profile row is absent from the upstream request', async ({ playwright }) => {
  const admin = await playwright.request.newContext({ baseURL: urls.viewer });
  const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
  try {
    await loginAdmin(admin);
    const cartographyId = await createProxiedCartography(admin, 'WMTS', 'E2E_WMTS_LAYER');
    const service = await serviceUri(admin, cartographyId);
    await postParameter(admin, '/backend/api/service-parameters', {
      name: 'E2E_WMTS_MATRIX',
      value: 'EPSG:25831',
      type: 'WMTS',
      use: 'UI',
      rule: 'FIXED',
      service,
    });
    await postParameter(admin, '/backend/api/service-parameters', {
      name: 'E2E_WMTS_OLPARAM',
      value: 'ol',
      type: 'WMTS',
      use: 'UI',
      rule: 'FIXED',
      service,
    });

    const token = await proxyToken(viewer);
    const response = await viewer.get(
      proxyUrl('WMTS', await serviceIdOf(admin, cartographyId), cartographyId, {
        SERVICE: 'WMTS',
        REQUEST: 'GetTile',
        LAYER: 'E2E_WMTS_LAYER',
        TILEMATRIXSET: 'EPSG:25831',
        TILEMATRIX: '0',
        TILEROW: '0',
        TILECOL: '0',
        FORMAT: 'image/png',
      }),
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(response.ok(), `WMTS failed: ${response.status()} ${await response.text()}`).toBeTruthy();
    const names = await upstreamNamesFor(viewer, 'gettile');
    expect(names).toEqual(expect.not.arrayContaining(['E2E_WMTS_MATRIX', 'E2E_WMTS_OLPARAM']));
  } finally {
    await admin.dispose();
    await viewer.dispose();
  }
});

async function createScopedParameters(admin: APIRequestContext): Promise<void> {
  const login = await admin.post('/backend/api/authenticate/admin', {
    data: { username: 'admin', password: 'admin' },
  });
  expect(login.ok(), `admin login failed: ${login.status()}`).toBeTruthy();

  const service = `http://localhost/api/services/${SERVICE_ID}`;
  const cartography = `http://localhost/api/cartographies/${CARTOGRAPHY_ID}`;
  await postParameter(admin, '/backend/api/service-parameters', {
    name: 'E2E_PROTOCOL',
    value: 'protocol',
    type: 'WMS',
    service,
  });
  await postParameter(admin, '/backend/api/service-parameters', {
    name: 'E2E_INFO',
    value: 'info',
    type: 'INFO',
    service,
  });
  await postParameter(admin, '/backend/api/service-parameters', {
    name: 'E2E_GETMAP',
    value: 'getmap',
    type: 'GETMAP',
    service,
  });
  await postParameter(admin, '/backend/api/service-parameters', {
    name: 'E2E_OLPARAM',
    value: 'ol',
    type: 'WMS',
    use: 'UI',
    rule: 'FIXED',
    service,
  });
  await postParameter(admin, '/backend/api/cartography-service-parameters', {
    name: 'E2E_LAYER',
    value: 'layer',
    type: 'WMS',
    cartography,
  });
  await postParameter(admin, '/backend/api/cartography-service-parameters', {
    name: 'E2E_LAYER_INFO',
    value: 'layer-info',
    type: 'INFO',
    cartography,
  });
}

async function loginAdmin(admin: APIRequestContext): Promise<void> {
  const login = await admin.post('/backend/api/authenticate/admin', {
    data: { username: 'admin', password: 'admin' },
  });
  expect(login.ok(), `admin login failed: ${login.status()}`).toBeTruthy();
}

async function createProxiedCartography(
  admin: APIRequestContext,
  type: 'WFS' | 'WMTS' | 'WMS',
  layerName: string,
  upstream: { url: string; basicAuth: boolean } = { url: UPSTREAM_URL, basicAuth: true },
): Promise<number> {
  const createdService = await admin.post('/backend/api/services', {
    headers: ADMIN_HEADERS,
    data: {
      name: `e2e-${type.toLowerCase()}-${Date.now()}`,
      type,
      serviceURL: upstream.url,
      isProxied: true,
      blocked: false,
      ...(upstream.basicAuth
        ? { authenticationMode: 'HTTP Basic authentication', user: UPSTREAM_USER, password: UPSTREAM_PASSWORD }
        : {}),
    },
  });
  expect(
    createdService.ok(),
    `create ${type} service failed: ${createdService.status()} ${await createdService.text()}`,
  ).toBeTruthy();
  const serviceId = idFrom(createdService.headers().location ?? '', 'services');
  const service = `http://localhost/api/services/${serviceId}`;

  const createdLayer = await admin.post('/backend/api/cartographies', {
    headers: ADMIN_HEADERS,
    data: {
      name: `e2e-${type.toLowerCase()}-layer-${Date.now()}`,
      layers: [layerName],
      queryableFeatureAvailable: false,
      queryableFeatureEnabled: false,
      useAllStyles: false,
      blocked: false,
      service,
    },
  });
  expect(
    createdLayer.ok(),
    `create ${type} cartography failed: ${createdLayer.status()} ${await createdLayer.text()}`,
  ).toBeTruthy();
  const cartographyId = idFrom(createdLayer.headers().location ?? '', 'cartographies');
  const cartography = `http://localhost/api/cartographies/${cartographyId}`;

  const permissions = await admin.get('/backend/api/cartographies/10004/permissions', {
    headers: { 'X-SITMUN-Client': 'admin' },
  });
  expect(permissions.ok(), `permissions lookup failed: ${permissions.status()}`).toBeTruthy();
  const permissionId = firstPermissionId(await permissions.json());
  const linked = await admin.post(`/backend/api/cartography-groups/${permissionId}/members`, {
    headers: {
      'X-SITMUN-Client': 'admin',
      'Content-Type': 'text/uri-list',
    },
    data: cartography,
  });
  expect(linked.ok(), `link permission failed: ${linked.status()} ${await linked.text()}`).toBeTruthy();

  const availability = await admin.post('/backend/api/cartography-availabilities', {
    headers: ADMIN_HEADERS,
    data: {
      cartography,
      territory: `http://localhost/api/territories/${TERRITORY_ID}`,
    },
  });
  expect(
    [201, 204, 409].includes(availability.status()),
    `availability failed: ${availability.status()} ${await availability.text()}`,
  ).toBeTruthy();
  return cartographyId;
}

async function serviceUri(admin: APIRequestContext, cartographyId: number): Promise<string> {
  return `http://localhost/api/services/${await serviceIdOf(admin, cartographyId)}`;
}

async function serviceIdOf(admin: APIRequestContext, cartographyId: number): Promise<number> {
  const cartography = await admin.get(`/backend/api/cartographies/${cartographyId}/service`, {
    headers: { 'X-SITMUN-Client': 'admin' },
  });
  expect(cartography.ok(), `cartography service failed: ${cartography.status()}`).toBeTruthy();
  const body = (await cartography.json()) as { id?: number };
  expect(body.id, 'service id missing').toBeTruthy();
  return body.id as number;
}

function proxyUrl(
  type: 'WFS' | 'WMTS',
  serviceId: number,
  cartographyId: number,
  params: Record<string, string>,
): string {
  return `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/${type}/${serviceId}/${cartographyId}?${new URLSearchParams(params).toString()}`;
}

function firstPermissionId(body: unknown): number {
  const hrefs: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === 'string' && value.includes('/cartography-groups/')) {
      hrefs.push(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (value != null && typeof value === 'object') {
      Object.values(value).forEach(walk);
    }
  };
  walk(body);
  expect(hrefs[0], `permission link missing: ${JSON.stringify(body).slice(0, 500)}`).toBeTruthy();
  return idFrom(hrefs[0], 'cartography-groups');
}

function idFrom(location: string, collection: string): number {
  const match = location.match(new RegExp(`/${collection}/(\\d+)`));
  expect(match, `id missing from ${location}`).toBeTruthy();
  return Number(match?.[1]);
}

async function postParameter(
  admin: APIRequestContext,
  path: string,
  data: Record<string, string>,
): Promise<void> {
  const created = await admin.post(path, { headers: ADMIN_HEADERS, data });
  expect(created.ok(), `${path} ${data.name} failed: ${created.status()} ${await created.text()}`).toBeTruthy();
}

function wmsUrl(requestName: 'GetMap' | 'GetFeatureInfo'): string {
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: requestName,
    LAYERS: LAYERS,
    STYLES: '',
    CRS: 'EPSG:25831',
    BBOX: '400000,4500000,500000,4700000',
    WIDTH: '2',
    HEIGHT: '2',
    FORMAT: 'image/png',
  });
  if (requestName === 'GetFeatureInfo') {
    params.set('QUERY_LAYERS', LAYERS);
    params.set('I', '1');
    params.set('J', '1');
    params.set('INFO_FORMAT', 'text/plain');
  }
  return `${PROXY_CARTOGRAPHY}?${params.toString()}`;
}

async function upstreamNames(viewer: APIRequestContext): Promise<string[]> {
  const body = await lastQuery(viewer);
  return (body.names ?? []).map((name) => name.toUpperCase());
}

async function upstreamNamesFor(viewer: APIRequestContext, requestName: string): Promise<string[]> {
  const body = await lastQuery(viewer);
  const match = [...(body.recent ?? [])].reverse().find((entry) => entry.request === requestName);
  expect(match, `stub has no ${requestName} query`).toBeTruthy();
  return (match?.names ?? []).map((name) => name.toUpperCase());
}

type StubQuery = { request?: string; names?: string[]; query?: Record<string, string> };

async function lastQuery(viewer: APIRequestContext): Promise<StubQuery & { recent?: StubQuery[] }> {
  const last = await viewer.get(STUB_LAST_QUERY);
  expect(last.ok(), `stub last-query failed: ${last.status()}`).toBeTruthy();
  return (await last.json()) as StubQuery & { recent?: StubQuery[] };
}
