import { expect, test, type APIRequestContext } from '@playwright/test';
import { urls } from '../ports.mjs';
import { APP_ID, TERRITORY_ID } from './fixtures';
import { loginAdmin } from './helpers/tasks';
import { ADMIN, ADMIN_JSON, API, create, publish, removeAccess, setAccess, viewerSession, type Seed } from './helpers/wfs-t';

/**
 * Layer field settings against a real GeoServer (opt-in). Set SITMUN_E2E_GEOSERVER_URL to the OWS
 * endpoint of a GeoServer that publishes the Catalonia municipalities GeoPackage as `cat:municipis`
 * (namespace http://sitmun.e2e/catalunya, fields geom, codimuni, nommuni, nomcomar, aream5000) with
 * WFS-T on; SITMUN_E2E_GEOSERVER_USER and SITMUN_E2E_GEOSERVER_PASSWORD are its login. The layer rows:
 * - codimuni: show, edit
 * - nommuni: show, read only
 * - nomcomar: hidden
 * aream5000 is not listed. Each WFS version describes the feature type and sends an insert, an update and a delete
 * through the proxy.
 */
const GEOSERVER = process.env.SITMUN_E2E_GEOSERVER_URL;
const TYPE_NAME = 'cat:municipis';
const NAMESPACE = 'http://sitmun.e2e/catalunya';

const FIELDS = [
  { name: 'codimuni', value: 'Code', order: 1, options: { show: true, edit: true } },
  { name: 'nommuni', value: 'Name', order: 2, options: { show: true } },
  { name: 'nomcomar', value: 'County', order: 3, options: null },
];

const VERSIONS = [
  {
    version: '1.1.0',
    namespaces: 'xmlns:wfs="http://www.opengis.net/wfs" xmlns:ogc="http://www.opengis.net/ogc" xmlns:gml="http://www.opengis.net/gml"',
    reference: 'Name',
    filter: (fid: string) => `<ogc:Filter><ogc:FeatureId fid="${fid}"/></ogc:Filter>`,
    fid: /fid="([^"]+)"/,
  },
  {
    version: '2.0.0',
    namespaces: 'xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:gml="http://www.opengis.net/gml/3.2"',
    reference: 'ValueReference',
    filter: (fid: string) => `<fes:Filter><fes:ResourceId rid="${fid}"/></fes:Filter>`,
    fid: /rid="([^"]+)"/,
  },
];

const GEOM =
  '<cat:geom><gml:MultiSurface srsName="urn:ogc:def:crs:EPSG::25831"><gml:surfaceMember><gml:Polygon><gml:exterior><gml:LinearRing>' +
  '<gml:posList>400000 4600000 400100 4600000 400100 4600100 400000 4600000</gml:posList>' +
  '</gml:LinearRing></gml:exterior></gml:Polygon></gml:surfaceMember></gml:MultiSurface></cat:geom>';

type Layer = { service: number; cartography: number; permission: number; node: number };

test.describe('Layer field settings on GeoServer', () => {
  test.skip(!GEOSERVER, 'SITMUN_E2E_GEOSERVER_URL is not set');

  let admin: APIRequestContext;
  let layer: Layer | undefined;

  test.beforeAll(async ({ playwright }) => {
    admin = await playwright.request.newContext({ baseURL: urls.viewer });
    await loginAdmin(admin);
    const stamp = Date.now();
    const service = await create(admin, 'services', 'services', {
      name: `e2e-geoserver-${stamp}`,
      type: 'WFS',
      serviceURL: GEOSERVER,
      isProxied: true,
      blocked: false,
      allowTransaction: true,
      user: process.env.SITMUN_E2E_GEOSERVER_USER ?? 'admin',
      password: process.env.SITMUN_E2E_GEOSERVER_PASSWORD ?? 'geoserver',
    });
    // A Transaction body binds cat:, so the service declares it.
    await create(admin, 'service-parameters', 'service-parameters', {
      name: 'NAMESPACES',
      value: `xmlns(cat,${NAMESPACE})`,
      type: 'WFS',
      use: 'REQUEST',
      rule: 'FIXED',
      service: `${API}/services/${service}`,
    });
    const title = `E2E GeoServer municipis ${stamp}`;
    const cartography = await create(admin, 'cartographies', 'cartographies', {
      name: title,
      layers: [TYPE_NAME],
      queryableFeatureAvailable: false,
      queryableFeatureEnabled: false,
      useAllStyles: false,
      blocked: false,
      service: `${API}/services/${service}`,
    });
    for (const field of FIELDS) {
      const response = await admin.post('/backend/api/cartography-parameters', {
        headers: ADMIN_JSON,
        data: { ...field, type: 'INFO', cartography: `${API}/cartographies/${cartography}` },
      });
      expect(response.ok(), `${field.name}: ${response.status()}`).toBeTruthy();
    }
    const permission = await create(admin, 'cartography-groups', 'cartography-groups', { name: `${title} permission`, type: 'C' });
    const members = await admin.post(`/backend/api/cartography-groups/${permission}/members`, {
      headers: { ...ADMIN, 'Content-Type': 'text/uri-list' },
      data: `${API}/cartographies/${cartography}`,
    });
    expect(members.ok()).toBeTruthy();
    const seedPermissions = await admin.get('/backend/api/cartographies/10005/permissions', { headers: ADMIN });
    const seedGroup = JSON.stringify(await seedPermissions.json()).match(/\/cartography-groups\/(\d+)/)?.[1];
    const node = await publish(admin, seedGroup!, cartography, title);
    layer = { service, cartography, permission, node };
    await setAccess(admin, layer as unknown as Seed, 'readWrite');
  });

  test.afterAll(async () => {
    if (layer) {
      await removeAccess(admin, layer as unknown as Seed);
      const remove = (path: string) => admin.delete(`/backend/api/${path}`, { headers: ADMIN }).catch(() => undefined);
      await remove(`tree-nodes/${layer.node}`);
      await remove(`cartography-groups/${layer.permission}`);
      await remove(`cartographies/${layer.cartography}`);
      await remove(`services/${layer.service}`);
    }
    await admin.dispose();
  });

  for (const wfs of VERSIONS) {
    test(`WFS ${wfs.version}: DescribeFeatureType lists only the shown or editable fields and the geometry`, async ({ playwright }) => {
      const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
      try {
        const token = await viewerSession(viewer);
        const response = await viewer.get(
          `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WFS/${layer!.service}/${layer!.cartography}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            params: {
              SERVICE: 'WFS',
              VERSION: wfs.version,
              REQUEST: 'DescribeFeatureType',
              [wfs.version.startsWith('2.') ? 'TYPENAMES' : 'TYPENAME']: TYPE_NAME,
            },
          },
        );
        const schema = await response.text();
        expect(response.status(), schema).toBe(200);
        const names = [...schema.matchAll(/<(?:\w+:)?element\b[^>]*>/g)].map((m) => /name="(\w+)"/.exec(m[0])?.[1]);
        expect(names).toEqual(expect.arrayContaining(['municipis', 'codimuni', 'nommuni', 'geom']));
        expect(names).not.toContain('nomcomar');
        expect(names).not.toContain('aream5000');
      } finally {
        await viewer.dispose();
      }
    });

    test(`WFS ${wfs.version}: the proxy passes allowed changes and refuses the rest`, async ({ playwright }) => {
      const viewer = await playwright.request.newContext({ baseURL: urls.viewer });
      try {
        const token = await viewerSession(viewer);
        const send = async (action: string) => {
          const response = await viewer.post(
            `/middleware/proxy/${APP_ID}/${TERRITORY_ID}/WFS/${layer!.service}/${layer!.cartography}`,
            {
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/xml' },
              data: `<wfs:Transaction service="WFS" version="${wfs.version}" ${wfs.namespaces} xmlns:cat="${NAMESPACE}">${action}</wfs:Transaction>`,
            },
          );
          return { status: response.status(), body: await response.text() };
        };
        const insert = (properties: string) => `<wfs:Insert><cat:municipis>${GEOM}${properties}</cat:municipis></wfs:Insert>`;
        const update = (field: string, value: string, fid: string) =>
          `<wfs:Update typeName="${TYPE_NAME}"><wfs:Property><wfs:${wfs.reference}>cat:${field}</wfs:${wfs.reference}><wfs:Value>${value}</wfs:Value></wfs:Property>${wfs.filter(fid)}</wfs:Update>`;
        const code = `E2E${wfs.version.replaceAll('.', '')}`;

        // Refused before anything reaches GeoServer.
        expect((await send(insert(`<cat:codimuni>${code}</cat:codimuni><cat:aream5000>1</cat:aream5000>`))).status).toBe(403);

        // nommuni is read-only and nomcomar is hidden: their values are dropped.
        const inserted = await send(insert(`<cat:codimuni>${code}</cat:codimuni><cat:nommuni>x</cat:nommuni><cat:nomcomar>me</cat:nomcomar>`));
        expect(inserted.status, inserted.body).toBe(200);
        expect(inserted.body).toContain('totalInserted>1<');
        const fid = inserted.body.match(wfs.fid)?.[1];
        expect(fid, inserted.body).toBeTruthy();
        try {
          const stored = await viewer.get(
            `${GEOSERVER}?service=WFS&version=2.0.0&request=GetFeature&typeNames=${TYPE_NAME}&resourceId=${fid}`,
          );
          const feature = await stored.text();
          expect(feature).toContain(`<cat:codimuni>${code}</cat:codimuni>`);
          expect(feature).not.toContain('<cat:nomcomar>me</cat:nomcomar>');
          expect(feature).not.toContain('<cat:nommuni>x</cat:nommuni>');

          expect((await send(update('nommuni', 'moved', fid!))).status).toBe(403);
          expect((await send(update('nomcomar', 'me', fid!))).status).toBe(403);
          expect((await send(update('codimuni', '', fid!))).status).toBe(200);
          const updated = await send(update('codimuni', `${code}U`, fid!));
          expect(updated.status, updated.body).toBe(200);
          expect(updated.body).toContain('totalUpdated>1<');

          // As OpenLayers writes it: bare names, with a read-only field the proxy drops.
          const bare = await send(
            `<wfs:Update typeName="${TYPE_NAME}"><wfs:Property><wfs:${wfs.reference}>codimuni</wfs:${wfs.reference}><wfs:Value>${code}B</wfs:Value></wfs:Property>` +
              `<wfs:Property><wfs:${wfs.reference}>nommuni</wfs:${wfs.reference}><wfs:Value>moved</wfs:Value></wfs:Property>${wfs.filter(fid!)}</wfs:Update>`,
          );
          expect(bare.status, bare.body).toBe(200);
          expect(bare.body).toContain('totalUpdated>1<');
          const after = await (
            await viewer.get(`${GEOSERVER}?service=WFS&version=2.0.0&request=GetFeature&typeNames=${TYPE_NAME}&resourceId=${fid}`)
          ).text();
          expect(after).toContain(`<cat:codimuni>${code}B</cat:codimuni>`);
          expect(after).not.toContain('<cat:nommuni>moved</cat:nommuni>');
        } finally {
          const deleted = await send(`<wfs:Delete typeName="${TYPE_NAME}">${wfs.filter(fid!)}</wfs:Delete>`);
          expect(deleted.body).toContain('totalDeleted>1<');
        }
      } finally {
        await viewer.dispose();
      }
    });
  }
});
