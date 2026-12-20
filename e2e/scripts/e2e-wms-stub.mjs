#!/usr/bin/env node
/**
 * Local secured WMS stub for root Playwright viewer E2E.
 *
 * DiBa/ArcGIS-style behavior for sitmun-viewer-app#164 (CAE1M / PCE5M oracle):
 * - DescribeLayer → RequestNotAllowed
 * - GetCapabilities Style/LegendURL → /legend (distinct from /wms MapServer path)
 * - GetLegendGraphic on /wms fails (native SITNA getLegend path cannot paint)
 * - GET /legend returns a stable PNG (>100 bytes) for Capas + LegendURL fallback
 * - GetFeatureInfo advertised in capabilities (application/json) so SITNA sets INFO_FORMAT;
 *   wrap.getFeatureInfo only parses when Content-Type equals that param.
 * - GetFeatureInfo for 34_TOPO_TX / tu007rts_ccavalls → JSON FeatureCollection (or XML fixture)
 * - GetFeatureInfo for 03_ALTI_LN alone → JSON FeatureCollection (#202 guard)
 * - /last-query → names and values of the last upstream query other than GetCapabilities,
 *   and of recent ones
 * - POST /wms → records a WFS body sent through the proxy (Accept POST) and answers an empty collection
 * - /amb/wms → 307 to /amb/WMSServer, like AMB topografia_1000 (#502): no CORS on the redirect,
 *   capabilities advertise the target, GetMap refuses `STYLES=` and unequal STYLES/LAYERS counts,
 *   and paints red for STYLES `default`, blue for any other style. Each layer lists style `alt`
 *   before `default`; each style's LegendURL, /amb/legend/<style>.png, is a swatch of its colour.
 *   GetLegendGraphic answers a JSON probe with an exception, and an image request with the swatch
 *   of its STYLE; with no STYLE it draws the server default, `default` (#561)
 *
 * /wfs (same process): WFS 2.0.0 GetCapabilities with GetFeature GET and no CountDefault,
 * plus GetFeature GML2 for type e2e_wfs_point (include-list fields code and place, plus secret).
 * /wfs-inspire: DescribeFeatureType only, an XML Schema with no `xsd:` prefix (INSPIRE style, #419).
 * /wfs-private: the /wfs-t feature type behind basic auth with no CORS headers; /wfs-private/log lists its requests
 *   (DELETE clears it).
 * /wfs-t: the /wfs feature type with Transaction advertised and a DescribeFeatureType schema; a POST Transaction answers a
 *   TransactionResponse and is counted in /wfs-t/transactions, which also returns the last body (WFS Edit write access).
 *   GetFeature (GET, XML POST, or the form POST SITNA's search box sends) returns only the properties it names, as a
 *   WFS does; GetFeatureInfo answers JSON with
 *   code, place and secret. /wfs-t/transactions also returns the last other POST body as `lastPost`.
 * /wfs-ign: IGN's INSPIRE place-name WFS replayed from e2e/fixtures/ign (see e2e-ign-wfs.mjs); /wfs-ign/log lists its
 *   requests (DELETE clears it).
 * /wfs-edit: the Android edition layer. GeoServer-style schema (`xsd:` prefix) with optional place, population,
 *   surveyed and photo; GetFeature returns one point at the edition map's opening centre with population 0. Every
 *   POST Transaction body is kept, in order, at /wfs-edit/transactions.
 * /embed/viewer?path=/embedded-map/…: host page that frames the viewer from another origin (#416).
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { urls } from '../ports.mjs';
import { answerWfsIgn, resetWfsIgnLog, wfsIgnLog } from './e2e-ign-wfs.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const GFI_XML_PATH = join(__dirname, '../mia-cross/fixtures/gfi-34_TOPO_TX.xml');
/** GML2 FeatureCollection — id prefix 34_TOPO_TX. maps to the queryable layer. */
const GFI_GML = `<?xml version="1.0" encoding="UTF-8"?>
<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs" xmlns:gml="http://www.opengis.net/gml" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <gml:featureMember>
    <34_TOPO_TX fid="34_TOPO_TX.1">
      <gml:name>e2e-gfi-click</gml:name>
      <id>1</id>
      <name>e2e-gfi-click</name>
    </34_TOPO_TX>
  </gml:featureMember>
</wfs:FeatureCollection>
`;

let GFI_XML = GFI_GML;
try {
  GFI_XML = readFileSync(GFI_XML_PATH, 'utf8');
} catch {
  GFI_XML = GFI_GML;
}

// Coordinates in EPSG:25831 (viewer map CRS) so ol.format.GeoJSON readFeatures does not throw.
const GFI_JSON = JSON.stringify({
  type: 'FeatureCollection',
  crs: { type: 'name', properties: { name: 'EPSG:25831' } },
  features: [
    {
      type: 'Feature',
      id: '34_TOPO_TX.1',
      geometry: {
        type: 'Point',
        coordinates: [422500, 4608500],
      },
      properties: {
        id: 1,
        name: 'e2e-gfi-click',
      },
    },
  ],
});

/** Altimetría (GEO 10007) answer for the shared-service identify guard (#202). */
const GFI_ALTI_JSON = JSON.stringify({
  type: 'FeatureCollection',
  crs: { type: 'name', properties: { name: 'EPSG:25831' } },
  features: [
    {
      type: 'Feature',
      id: '03_ALTI_LN.1',
      geometry: { type: 'Point', coordinates: [422500, 4608500] },
      properties: { id: 2, name: 'e2e-gfi-alti' },
    },
  ],
});

const { hostname: HOST, port: PORT } = new URL(urls.wmsStub);
const USER = 'e2e-wms';
const PASSWORD = 'e2e-wms-secret';
const EXPECTED_AUTH = `Basic ${Buffer.from(`${USER}:${PASSWORD}`).toString('base64')}`;

// OnlineResource must be the stub base URL so proxy middleware can rewrite it to
// the public proxy path (empty OnlineResource made OL GetMap hit the viewer origin).
const STUB_WMS_URL = `${urls.wmsStub}/wms`;
const STUB_LEGEND_URL = `${urls.wmsStub}/legend`;
const STUB_WFS_URL = `${urls.wmsStub}/wfs`;
const WFS_TYPE_NAME = 'e2e_wfs_point';

const WFS_CAPABILITIES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs" xmlns:ows="http://www.opengis.net/ows" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:ServiceIdentification>
    <ows:Title>E2E WFS stub</ows:Title>
    <ows:Abstract>E2E WFS capabilities stub</ows:Abstract>
    <ows:ServiceType>WFS</ows:ServiceType>
    <ows:ServiceTypeVersion>2.0.0</ows:ServiceTypeVersion>
  </ows:ServiceIdentification>
  <ows:OperationsMetadata>
    <ows:Operation name="GetFeature">
      <ows:DCP>
        <ows:HTTP>
          <ows:Get xlink:href="${STUB_WFS_URL}"/>
        </ows:HTTP>
      </ows:DCP>
    </ows:Operation>
    <ows:Operation name="DescribeFeatureType">
      <ows:DCP>
        <ows:HTTP>
          <ows:Get xlink:href="${STUB_WFS_URL}"/>
        </ows:HTTP>
      </ows:DCP>
    </ows:Operation>
  </ows:OperationsMetadata>
  <FeatureTypeList>
    <FeatureType>
      <Name>${WFS_TYPE_NAME}</Name>
      <Title>${WFS_TYPE_NAME}</Title>
    </FeatureType>
  </FeatureTypeList>
</wfs:WFS_Capabilities>
`;

const STUB_WFS_T_URL = `${urls.wmsStub}/wfs-t`;
const WFS_T_CAPABILITIES_XML = WFS_CAPABILITIES_XML.replaceAll(STUB_WFS_URL, STUB_WFS_T_URL).replace(
  '  </ows:OperationsMetadata>',
  `    <ows:Operation name="Transaction">
      <ows:DCP>
        <ows:HTTP>
          <ows:Post xlink:href="${STUB_WFS_T_URL}"/>
        </ows:HTTP>
      </ows:DCP>
    </ows:Operation>
  </ows:OperationsMetadata>`,
);
const WFS_TRANSACTION_RESPONSE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<wfs:TransactionResponse version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0">
  <wfs:TransactionSummary><wfs:totalInserted>1</wfs:totalInserted></wfs:TransactionSummary>
</wfs:TransactionResponse>
`;
let wfsTransactions = 0;
let lastWfsTransaction = '';
let lastWfsPost = '';

/** The feature's GML with only the simple properties a GetFeature names; all of them when it names none. */
function projectWfsGml(names) {
  if (names.length === 0) return WFS_T_GML;
  const local = names.map((name) => name.replace(/^.*:/, ''));
  return WFS_T_GML.replace(/\n\s*<app:(code|place|secret|population|surveyed)>[^<]*<\/app:\1>/g, (line, name) => (local.includes(name) ? line : ''));
}

const WFS_T_GFI_JSON = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: `${WFS_TYPE_NAME}.1`,
      geometry: { type: 'Point', coordinates: [422500, 4608500] },
      properties: { code: 'E2E-1', place: 'e2e-wfs-place', secret: 'hidden-extra' },
    },
  ],
});

/** INSPIRE-style DescribeFeatureType: XSD in the default namespace, no `xsd:` prefix (#419). */
const INSPIRE_TYPE_NAME = 'e2e_inspire_point';
const INSPIRE_SCHEMA_XML = `<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://www.w3.org/2001/XMLSchema" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:app="http://e2e.sitmun/inspire" targetNamespace="http://e2e.sitmun/inspire" elementFormDefault="qualified">
  <import namespace="http://www.opengis.net/gml/3.2" schemaLocation="http://schemas.opengis.net/gml/3.2.1/gml.xsd"/>
  <element name="${INSPIRE_TYPE_NAME}" type="app:${INSPIRE_TYPE_NAME}Type" substitutionGroup="gml:AbstractFeature"/>
  <complexType name="${INSPIRE_TYPE_NAME}Type">
    <complexContent>
      <extension base="gml:AbstractFeatureType">
        <sequence>
          <element name="code" type="string"/>
          <element name="place" type="string"/>
          <element name="geom" type="gml:PointPropertyType"/>
        </sequence>
      </extension>
    </complexContent>
  </complexType>
</schema>
`;

/**
 * DescribeFeatureType of the /wfs-t feature type, which WFS Edit reads to open an edit session. `code` is required;
 * `note` has no value in any feature.
 */
const WFS_T_SCHEMA_XML = INSPIRE_SCHEMA_XML.replaceAll(INSPIRE_TYPE_NAME, WFS_TYPE_NAME)
  .replaceAll('http://e2e.sitmun/inspire', 'http://e2e.sitmun/wfs')
  .replace(
    '<element name="place" type="string"/>',
    '<element name="place" type="string" minOccurs="0"/>\n          <element name="secret" type="string" minOccurs="0" nillable="true"/>\n          <element name="note" type="string" minOccurs="0"/>\n          <element name="population" type="int" minOccurs="0"/>\n          <element name="surveyed" type="date" minOccurs="0"/>',
  );

const WFS_GML = `<?xml version="1.0" encoding="UTF-8"?>
<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs" xmlns:gml="http://www.opengis.net/gml" xmlns:app="http://e2e.sitmun/wfs">
  <gml:featureMember>
    <app:${WFS_TYPE_NAME} fid="${WFS_TYPE_NAME}.1">
      <gml:pointProperty>
        <gml:Point srsName="EPSG:25831">
          <gml:coordinates>422500,4608500</gml:coordinates>
        </gml:Point>
      </gml:pointProperty>
      <code>E2E-1</code>
      <place>e2e-wfs-place</place>
      <secret>hidden-extra</secret>
    </app:${WFS_TYPE_NAME}>
  </gml:featureMember>
</wfs:FeatureCollection>
`;

/** The /wfs-t feature: the /wfs one plus a number and a date, which WFS Query formats by type. */
// Like GeoServer: the feature carries its envelope, and its properties are in the feature type's namespace.
const WFS_T_GML = WFS_GML.replace(
  '<secret>hidden-extra</secret>',
  '<secret>hidden-extra</secret>\n      <population>79007</population>\n      <surveyed>2026-03-01</surveyed>',
)
  .replace(
    `fid="${WFS_TYPE_NAME}.1">`,
    `fid="${WFS_TYPE_NAME}.1">\n      <gml:boundedBy><gml:Envelope srsName="EPSG:25831"><gml:lowerCorner>422500 4608500</gml:lowerCorner><gml:upperCorner>422500 4608500</gml:upperCorner></gml:Envelope></gml:boundedBy>`,
  )
  .replace(/<(\/?)(code|place|secret|population|surveyed)>/g, '<$1app:$2>')
  .replace(/<(\/?)gml:pointProperty>/g, '<$1app:geom>');

/**
 * Answers a /wfs-t key-value request: capabilities, DescribeFeatureType, GetFeatureInfo, or GetFeature projected on
 * PROPERTYNAME, as GeoJSON when OUTPUTFORMAT names json. SITNA's search box sends these keys as a form POST.
 */
function answerWfsT(url, res, method, cors = true) {
  const requestName = requestNameOf(url);
  console.error(`[e2e-wms-stub] ${method} ${cors ? '/wfs-t' : '/wfs-private'} request=${requestName || 'capabilities'}`);
  rememberQuery(url);
  const propertyName = [...url.searchParams].find(([key]) => key.toLowerCase() === 'propertyname')?.[1] ?? '';
  const outputFormat = [...url.searchParams].find(([key]) => key.toLowerCase() === 'outputformat')?.[1] ?? '';
  const json = requestName === 'getfeature' && /json/i.test(outputFormat);
  const names = propertyName.split(',').filter(Boolean);
  const [body, upstream] =
    requestName === 'getfeature'
      ? [json ? projectWfsJson(names) : projectWfsGml(names), 'wfs-t-feature']
      : requestName === 'getfeatureinfo'
        ? [WFS_T_GFI_JSON, 'wfs-t-gfi']
        : requestName === 'describefeaturetype'
          ? [WFS_T_SCHEMA_XML, 'wfs-t-schema']
          : [WFS_T_CAPABILITIES_XML, 'wfs-t-capabilities'];
  res.writeHead(200, {
    'Content-Type': requestName === 'getfeatureinfo' || json ? 'application/json' : 'text/xml',
    'X-E2E-Upstream': upstream,
    ...(cors ? { 'Access-Control-Allow-Origin': '*' } : {}),
  });
  res.end(body);
}

/** Requests /wfs-private received since the last reset, read at /wfs-private/log. */
let wfsPrivateLog = [];

/**
 * Answers /wfs-private: the /wfs-t feature type behind basic auth and with no CORS headers, so a browser reaches it only
 * through the SITMUN proxy. Each request is logged with its method, content type, request name and auth result.
 */
function answerWfsPrivate(req, url, res, body) {
  const form = /application\/x-www-form-urlencoded/i.test(req.headers['content-type'] ?? '');
  const query = form ? new URL(`/wfs-private?${body}`, url) : url;
  const authorization = req.headers.authorization;
  const auth = authorization ? (authorization === EXPECTED_AUTH ? 'accepted' : 'rejected') : 'none';
  wfsPrivateLog.push({
    method: req.method,
    contentType: req.headers['content-type'] ?? '',
    request: requestNameOf(query) || 'capabilities',
    resultType: [...query.searchParams].find(([key]) => key.toLowerCase() === 'resulttype')?.[1] ?? '',
    params: Object.fromEntries(query.searchParams),
    auth,
  });
  if (auth !== 'accepted') {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="e2e"', 'Content-Type': 'text/plain' });
    res.end('basic auth required');
    return;
  }
  if (req.method === 'POST' && !form) {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('only form-encoded POST');
    return;
  }
  answerWfsT(query, res, req.method, false);
}

/** The /wfs-t feature as GeoJSON, which WFS Query asks for, with only the properties named. */
function projectWfsJson(names) {
  const local = names.map((name) => name.replace(/^.*:/, ''));
  const all = { code: 'E2E-1', place: 'e2e-wfs-place', secret: 'hidden-extra', population: 79007, surveyed: '2026-03-01' };
  const properties = Object.fromEntries(Object.entries(all).filter(([name]) => local.length === 0 || local.includes(name)));
  return JSON.stringify({
    type: 'FeatureCollection',
    totalFeatures: 1,
    features: [{ type: 'Feature', id: `${WFS_TYPE_NAME}.1`, geometry: { type: 'Point', coordinates: [422500, 4608500] }, properties }],
  });
}

/** Seed WMS names used by catalog E2E leaves (GEO 4/5/6/7 + situation map). */
const LAYER_NAMES = [
  'DTE50_MUN',
  'DTE50_PROV',
  '02_ALTI_PA',
  '03_ALTI_LN',
  '03_POBL_PA',
  '04_ALTI_LN',
  '04_POBL_PA',
  '05_VEGE_PA',
  '06_VEGE_PA',
  '07_POBL_PA',
  '08_VEGE_PA',
  '09_VEGE_LN',
  '10_VEGE_LN',
  '11_HIDR_PA',
  '12_HIDR_PA',
  '13_ALTI_LN',
  '14_ALTI_LN',
  '15_ALTI_LN',
  '16_ALTI_LN',
  '18_POBL_PA',
  '19_HIDR_PA',
  '20_HIDR_LN',
  '21_HIDR_LN',
  '22_HIDR_LN',
  '23_HIDR_LN',
  '24_POBL_LN',
  '25_POBL_LN',
  '26_ALTI_LN',
  '27_ALTI_LN',
  '28_POBL_LN',
  '29_ALTI_PNTX',
  '29_POBL_LN',
  '30_ALTI_TX',
  '30_POBL_PN',
  '31_VIES_LN',
  '32_VIES_LN',
  '33_VIES_LN',
  '34_TOPO_TX',
  'tu007rts_ccavalls',
  '34_VIES_LN',
  '35_VIES_LN',
  '36_VIES_LN',
  '37_VIES_LN',
  '38_POBL_LN',
  '39_HIDR_LN',
  '40_VIES_LN',
  '41_VIES_LN',
  '42_VIES_LN',
  '43_POBL_LN',
  '44_POBL_LN',
  '45_TOPO_TX',
  '46_PREF_PNTX',
  '48_ALTI_TX',
];

/** 32×32 PNG (>100 bytes) so SITNA getLegend blob size gate accepts Capas/fallback imgs. */
const LEGEND_PNG = Buffer.from(
  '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',
  'base64',
);

function getMapPng(url, rgba = [255, 0, 0, 127]) {
  const size = (name) => {
    const key = [...url.searchParams.keys()].find((k) => k.toLowerCase() === name);
    return Math.min(Math.max(Number.parseInt(url.searchParams.get(key) ?? '', 10) || 1, 1), 4096);
  };
  const [width, height] = [size('width'), size('height')];
  const chunk = (type, data) => {
    const typed = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(typed.length + 8);
    out.writeUInt32BE(data.length, 0);
    typed.copy(out, 4);
    out.writeUInt32BE(crc32(typed), typed.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + width * 4);
  for (let x = 0; x < width; x++) row.set(rgba, 1 + x * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const STUB_WFS_EDIT_URL = `${urls.wmsStub}/wfs-edit`;
const EDIT_TYPE_NAME = 'e2e_edit_point';
const WFS_EDIT_CAPABILITIES_XML = WFS_T_CAPABILITIES_XML.replaceAll(STUB_WFS_T_URL, STUB_WFS_EDIT_URL).replaceAll(
  `>${WFS_TYPE_NAME}<`,
  `>${EDIT_TYPE_NAME}<`,
);
/** GeoServer-style schema: the edition app finds the geometry column among `xsd:element`s. */
const WFS_EDIT_SCHEMA_XML = `<?xml version="1.0" encoding="UTF-8"?>
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:gml="http://www.opengis.net/gml" xmlns:app="http://e2e.sitmun/edit" targetNamespace="http://e2e.sitmun/edit" elementFormDefault="qualified">
  <xsd:import namespace="http://www.opengis.net/gml" schemaLocation="http://schemas.opengis.net/gml/3.1.1/base/gml.xsd"/>
  <xsd:complexType name="${EDIT_TYPE_NAME}Type">
    <xsd:complexContent>
      <xsd:extension base="gml:AbstractFeatureType">
        <xsd:sequence>
          <xsd:element name="code" type="xsd:string" minOccurs="1" nillable="false"/>
          <xsd:element name="place" type="xsd:string" minOccurs="0" nillable="true"/>
          <xsd:element name="population" type="xsd:int" minOccurs="0" nillable="true"/>
          <xsd:element name="surveyed" type="xsd:date" minOccurs="0" nillable="true"/>
          <xsd:element name="photo" type="xsd:string" minOccurs="0" nillable="true"/>
          <xsd:element name="geom" type="gml:PointPropertyType" minOccurs="0" nillable="true"/>
        </xsd:sequence>
      </xsd:extension>
    </xsd:complexContent>
  </xsd:complexType>
  <xsd:element name="${EDIT_TYPE_NAME}" type="app:${EDIT_TYPE_NAME}Type" substitutionGroup="gml:_Feature"/>
</xsd:schema>
`;
// Territory 10001's centre (TER_CENTER), where the edition map opens, so a tap on the map centre hits it.
const WFS_EDIT_FEATURES_JSON = JSON.stringify({
  type: 'FeatureCollection',
  totalFeatures: 1,
  // As GeoServer answers; without it the client reads the coordinates as EPSG:4326.
  crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::25831' } },
  features: [
    {
      type: 'Feature',
      id: `${EDIT_TYPE_NAME}.1`,
      geometry: { type: 'Point', coordinates: [422552, 4623846] },
      properties: {
        code: 'E2E-ZERO',
        place: 'e2e-edit-place',
        population: 0,
        surveyed: '2026-03-01Z',
        photo: `data:image/png;base64,${LEGEND_PNG.toString('base64')}`,
      },
    },
  ],
});
const wfsEditTransactions = [];

/** A TransactionResponse that counts the Insert, Update and Delete actions in the body. */
function wfsEditTransactionResponse(body) {
  const count = (action) => (body.match(new RegExp(`<wfs:${action}[\\s>]`, 'g')) ?? []).length;
  return `<?xml version="1.0" encoding="UTF-8"?>
<wfs:TransactionResponse version="1.1.0" xmlns:wfs="http://www.opengis.net/wfs">
  <wfs:TransactionSummary><wfs:totalInserted>${count('Insert')}</wfs:totalInserted><wfs:totalUpdated>${count('Update')}</wfs:totalUpdated><wfs:totalDeleted>${count('Delete')}</wfs:totalDeleted></wfs:TransactionSummary>
</wfs:TransactionResponse>
`;
}

function layerXml(name) {
  // Capas #92 E2E: Toponímia out-of-scale when OGC scale > 100000 (zoom out).
  const scale =
    name === '34_TOPO_TX'
      ? '\n        <MaxScaleDenominator>100000</MaxScaleDenominator>'
      : '';
  // #164: LegendURL on a distinct servlet-like path (not /wms GetLegendGraphic).
  return `      <Layer queryable="1">
        <Name>${name}</Name>
        <Title>${name}</Title>${scale}
        <Style>
          <Name>default</Name>
          <Title>default</Title>
          <LegendURL width="8" height="8">
            <Format>image/png</Format>
            <OnlineResource xlink:type="simple" xlink:href="${STUB_LEGEND_URL}?layer=${encodeURIComponent(name)}"/>
          </LegendURL>
        </Style>
      </Layer>`;
}

const CAPABILITIES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<WMS_Capabilities version="1.3.0" xmlns:xlink="http://www.w3.org/1999/xlink">
  <Service>
    <Name>WMS</Name>
    <Title>E2E Secured WMS Stub</Title>
  </Service>
  <Capability>
    <Request>
      <GetCapabilities>
        <DCPType>
          <HTTP>
            <Get>
              <OnlineResource xlink:type="simple" xlink:href="${STUB_WMS_URL}?"/>
            </Get>
          </HTTP>
        </DCPType>
      </GetCapabilities>
      <GetMap>
        <DCPType>
          <HTTP>
            <Get>
              <OnlineResource xlink:type="simple" xlink:href="${STUB_WMS_URL}?"/>
            </Get>
          </HTTP>
        </DCPType>
      </GetMap>
      <GetFeatureInfo>
        <Format>application/json</Format>
        <Format>application/vnd.ogc.gml</Format>
        <DCPType>
          <HTTP>
            <Get>
              <OnlineResource xlink:type="simple" xlink:href="${STUB_WMS_URL}?"/>
            </Get>
          </HTTP>
        </DCPType>
      </GetFeatureInfo>
    </Request>
    <Layer>
      <Title>Root</Title>
      <CRS>EPSG:25831</CRS>
      <CRS>EPSG:4326</CRS>
      <CRS>EPSG:3857</CRS>
      <EX_GeographicBoundingBox>
        <westBoundLongitude>-1.5</westBoundLongitude>
        <eastBoundLongitude>3.5</eastBoundLongitude>
        <southBoundLatitude>40.0</southBoundLatitude>
        <northBoundLatitude>43.5</northBoundLatitude>
      </EX_GeographicBoundingBox>
${LAYER_NAMES.map(layerXml).join('\n')}
    </Layer>
  </Capability>
</WMS_Capabilities>
`;

/** AMB topografia_1000 (#502): the published URL redirects; capabilities advertise the target. */
const AMB_PUBLISHED_PATH = '/amb/wms';
const AMB_TARGET_PATH = '/amb/WMSServer';
const AMB_LAYER_NAMES = ['1', '2', '3'];

const AMB_CAPABILITIES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<WMS_Capabilities version="1.3.0" xmlns="http://www.opengis.net/wms" xmlns:xlink="http://www.w3.org/1999/xlink">
  <Service>
    <Name>WMS</Name>
    <Title>E2E AMB-like WMS</Title>
  </Service>
  <Capability>
    <Request>
${['GetCapabilities', 'GetMap']
  .map(
    (operation) => `      <${operation}>
        <Format>${operation === 'GetMap' ? 'image/png' : 'text/xml'}</Format>
        <DCPType><HTTP><Get>
          <OnlineResource xlink:type="simple" xlink:href="${urls.wmsStub}${AMB_TARGET_PATH}?"/>
        </Get></HTTP></DCPType>
      </${operation}>`,
  )
  .join('\n')}
    </Request>
    <Layer>
      <Title>topografia_1000</Title>
      <CRS>EPSG:25831</CRS>
      <EX_GeographicBoundingBox>
        <westBoundLongitude>-1.5</westBoundLongitude>
        <eastBoundLongitude>3.5</eastBoundLongitude>
        <southBoundLatitude>40.0</southBoundLatitude>
        <northBoundLatitude>43.5</northBoundLatitude>
      </EX_GeographicBoundingBox>
      <Layer>
        <Title>group</Title>
${AMB_LAYER_NAMES.map(
  (name) => `        <Layer queryable="0">
          <Name>${name}</Name>
          <Title>AMB ${name}</Title>
${['alt', 'default']
  .map(
    (style) => `          <Style><Name>${style}</Name><Title>${style}</Title>
            <LegendURL width="24" height="24"><Format>image/png</Format>
              <OnlineResource xlink:type="simple" xlink:href="${urls.wmsStub}/amb/legend/${style}.png"/>
            </LegendURL>
          </Style>`,
  )
  .join('\n')}
        </Layer>`,
).join('\n')}
      </Layer>
    </Layer>
  </Capability>
</WMS_Capabilities>
`;

/** ArcGIS Server rules seen on ide.amb.cat: an empty STYLES is refused, counts must match. */
function ambGetMapError(url) {
  const param = (name) => {
    const key = [...url.searchParams.keys()].find((k) => k.toUpperCase() === name);
    return key === undefined ? undefined : url.searchParams.get(key);
  };
  const styles = param('STYLES');
  if (!styles) {
    return serviceException('StylesNotDefined', "Parameter 'styles' is required.");
  }
  if (styles.split(',').length !== (param('LAYERS') ?? '').split(',').length) {
    return serviceException(
      'StyleNotDefined',
      "Parameters 'styles' and 'layers' should have the same number of entries.",
    );
  }
  return null;
}

function serveAmb(url, res) {
  rememberQuery(url);
  if (url.pathname === AMB_PUBLISHED_PATH) {
    // No CORS header on the redirect, as on ide.amb.cat.
    res.writeHead(307, { Location: `${urls.wmsStub}${AMB_TARGET_PATH}${url.search}` });
    res.end();
    return;
  }
  const cors = { 'Access-Control-Allow-Origin': '*' };
  if (requestNameOf(url) === 'getlegendgraphic') {
    const query = new URLSearchParams(url.search.toLowerCase());
    if (query.get('format')?.includes('json')) {
      res.writeHead(200, { 'Content-Type': 'text/xml', ...cors });
      res.end(serviceException('InvalidFormat', "Parameter 'format' contains unacceptable value."));
      return;
    }
    const style = query.get('style') || 'default';
    // 40 px: SITNA drops a legend image under 100 bytes, and a 24 px swatch is 93.
    const swatch = new URL('/?width=40&height=40', urls.wmsStub);
    res.writeHead(200, { 'Content-Type': 'image/png', ...cors });
    res.end(getMapPng(swatch, style === 'default' ? [255, 0, 0, 255] : [0, 64, 255, 255]));
    return;
  }
  if (requestNameOf(url) === 'getmap') {
    const error = ambGetMapError(url);
    if (error) {
      res.writeHead(200, { 'Content-Type': 'text/xml', ...cors });
      res.end(error);
      return;
    }
    const style = new URLSearchParams(url.search.toLowerCase()).get('styles')?.split(',')[0];
    res.writeHead(200, { 'Content-Type': 'image/png', ...cors });
    res.end(getMapPng(url, style === 'default' ? [255, 0, 0, 127] : [0, 64, 255, 127]));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/xml', ...cors });
  res.end(AMB_CAPABILITIES_XML);
}

function serviceException(code, message, version = '1.3.0') {
  return `<?xml version="1.0" encoding="UTF-8"?>
<ServiceExceptionReport version="${version}">
  <ServiceException code="${code}">
${message}
  </ServiceException>
</ServiceExceptionReport>
`;
}

function fail(message) {
  console.error(`[e2e-wms-stub] ${message}`);
  process.exit(1);
}

function requestNameOf(url) {
  return (url.searchParams.get('REQUEST') || url.searchParams.get('request') || '').toLowerCase();
}

let lastQuery = { request: '', names: [], query: {} };
const recentQueries = [];

function rememberQuery(url) {
  const query = {
    request: requestNameOf(url),
    names: [...url.searchParams.keys()],
    query: Object.fromEntries(url.searchParams),
  };
  // The backend's service check probes every stub service with GetCapabilities each second;
  // keeping it out of lastQuery stops a probe landing between a test's request and its read.
  if (query.request !== 'getcapabilities') {
    lastQuery = query;
  }
  recentQueries.push(query);
  if (recentQueries.length > 20) {
    recentQueries.shift();
  }
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', urls.wmsStub);
  const method = req.method ?? 'GET';

  if (method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }

  const ambLegend = /^\/amb\/legend\/(\w+)\.png$/.exec(url.pathname);
  if (method === 'GET' && ambLegend) {
    const swatch = new URL('/?width=24&height=24', urls.wmsStub);
    res.writeHead(200, { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' });
    res.end(getMapPng(swatch, ambLegend[1] === 'default' ? [255, 0, 0, 255] : [0, 64, 255, 255]));
    return;
  }

  if (method === 'GET' && (url.pathname === AMB_PUBLISHED_PATH || url.pathname === AMB_TARGET_PATH)) {
    serveAmb(url, res);
    return;
  }

  if (method === 'POST' && url.pathname === '/wms') {
    // A WFS POST through the proxy (Accept POST): record the body as sent.
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      lastQuery = { request: 'post', names: [], query: { body: body.slice(0, 2000) } };
      recentQueries.push(lastQuery);
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end('<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" numberMatched="0" numberReturned="0"/>');
    });
    return;
  }

  if (method === 'GET' && url.pathname === '/last-query') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ...lastQuery, recent: recentQueries }));
    return;
  }

  if (method === 'GET' && url.pathname === '/embed/allow') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    });
    res.end('<!DOCTYPE html><html><body>e2e-embed-allow</body></html>');
    return;
  }

  if (method === 'GET' && url.pathname === '/embed/deny') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Frame-Options': 'DENY',
      'Access-Control-Allow-Origin': '*',
    });
    res.end('<!DOCTYPE html><html><body>e2e-embed-deny</body></html>');
    return;
  }

  // A real loopback page, not page.route: Chromium blocks a routed page's frame to
  // localhost with ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS.
  if (method === 'GET' && url.pathname === '/embed/viewer') {
    const path = url.searchParams.get('path') ?? '';
    if (!/^\/embedded-map\/\d+\/\d+\/[a-z-]+$/i.test(path)) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('path must be /embedded-map/{app}/{territory}/{lang}');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      `<!DOCTYPE html><html><head><title>host</title></head><body><iframe name="sitmun" src="${urls.viewer}${path}" style="width:1000px;height:700px"></iframe></body></html>`,
    );
    return;
  }

  // Capas / LegendURL fallback: no Basic auth (browser <img> cannot send it).
  if (method === 'GET' && url.pathname === '/legend') {
    console.error(`[e2e-wms-stub] GET /legend layer=${url.searchParams.get('layer') ?? ''}`);
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Access-Control-Allow-Origin': '*',
      'X-E2E-Upstream': 'legend-url',
    });
    res.end(LEGEND_PNG);
    return;
  }

  if (method === 'OPTIONS' && url.pathname === '/wms') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    });
    res.end();
    return;
  }

  if (method === 'GET' && url.pathname === '/wms') {
    const authorization = req.headers.authorization;
    // Proxied E2E sends Basic; direct Menorca solrustic leaf has no browser auth.
    const accepted = !authorization || authorization === EXPECTED_AUTH;
    const requestName = requestNameOf(url);
    console.error(
      `[e2e-wms-stub] ${method} ${url.pathname} request=${requestName || 'capabilities'} basicAuth=${authorization ? (authorization === EXPECTED_AUTH ? 'accepted' : 'rejected') : 'none'}`,
    );

    rememberQuery(url);

    if (!accepted) {
      res.writeHead(401, {
        'Content-Type': 'text/plain',
        'WWW-Authenticate': 'Basic realm="e2e-wms"',
        'Access-Control-Allow-Origin': '*',
      });
      res.end('unauthorized');
      return;
    }

    const cors = { 'Access-Control-Allow-Origin': '*' };

    if (requestName === 'describelayer') {
      res.writeHead(200, {
        'Content-Type': 'text/xml',
        'X-E2E-Upstream': 'secured-wms',
        ...cors,
      });
      res.end(serviceException('RequestNotAllowed', 'The request not allowed.', '1.1.1'));
      return;
    }

    if (requestName === 'getlegendgraphic') {
      const format = (
        url.searchParams.get('FORMAT') ||
        url.searchParams.get('format') ||
        ''
      ).toLowerCase();
      // JSON probe: InvalidFormat XML → SITNA treats as PNG-capable (DiBa).
      // PNG fetch: body must be <100 bytes so Raster.getLegend discards the blob
      // and Capas-parity LegendURL fallback can run (#164).
      if (format.includes('json')) {
        res.writeHead(200, {
          'Content-Type': 'text/xml',
          'X-E2E-Upstream': 'secured-wms',
          ...cors,
        });
        res.end(
          serviceException('InvalidFormat', "Parameter 'format' contains unacceptable value."),
        );
      } else {
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'X-E2E-Upstream': 'secured-wms',
          ...cors,
        });
        res.end(Buffer.alloc(50));
      }
      return;
    }

    if (requestName === 'getmap') {
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'X-E2E-Upstream': 'secured-wms',
        ...cors,
      });
      res.end(getMapPng(url));
      return;
    }

    if (requestName === 'getfeatureinfo') {
      const queryLayers = (
        url.searchParams.get('QUERY_LAYERS') ||
        url.searchParams.get('query_layers') ||
        url.searchParams.get('LAYERS') ||
        url.searchParams.get('layers') ||
        ''
      ).toLowerCase();
      // SITNA requires Content-Type to equal INFO_FORMAT exactly or it treats the body as an error.
      const infoFormat = (
        url.searchParams.get('INFO_FORMAT') ||
        url.searchParams.get('info_format') ||
        'application/json'
      ).trim();
      const infoFormatLower = infoFormat.toLowerCase();
      console.error(
        `[e2e-wms-stub] GetFeatureInfo queryLayers=${queryLayers} infoFormat=${infoFormat}`,
      );
      const isTopo = queryLayers.includes('34_topo_tx');
      const isCcavalls = queryLayers.includes('tu007rts_ccavalls');
      const isAlti = queryLayers.includes('03_alti_ln');
      if (isAlti && !isTopo && infoFormatLower.includes('json')) {
        res.writeHead(200, {
          'Content-Type': infoFormat,
          'X-E2E-Upstream': 'secured-wms-gfi',
          ...cors,
        });
        res.end(GFI_ALTI_JSON);
        return;
      }
      if (!isTopo && !isCcavalls) {
        res.writeHead(200, {
          'Content-Type': infoFormat || 'application/json',
          'X-E2E-Upstream': 'secured-wms',
          ...cors,
        });
        res.end(
          infoFormatLower.includes('json')
            ? JSON.stringify({ type: 'FeatureCollection', features: [] })
            : GFI_XML.replace('e2e-gfi-click', 'empty'),
        );
        return;
      }
      if (infoFormatLower.includes('json')) {
        const body = isCcavalls
          ? JSON.stringify({
              type: 'FeatureCollection',
              crs: { type: 'name', properties: { name: 'EPSG:25831' } },
              features: [
                {
                  type: 'Feature',
                  id: 'tu007rts_ccavalls.1',
                  geometry: {
                    type: 'Point',
                    coordinates: [589000, 4420000],
                  },
                  properties: { id: 1, nomruta: 'e2e-ccavalls' },
                },
              ],
            })
          : GFI_JSON;
        res.writeHead(200, {
          'Content-Type': infoFormat,
          'X-E2E-Upstream': 'secured-wms-gfi',
          ...cors,
        });
        res.end(body);
        return;
      }
      res.writeHead(200, {
        'Content-Type': infoFormat || 'application/vnd.ogc.gml',
        'X-E2E-Upstream': 'secured-wms-gfi',
        ...cors,
      });
      res.end(GFI_XML);
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'application/xml',
      'X-E2E-Upstream': 'secured-wms',
      ...cors,
    });
    res.end(CAPABILITIES_XML);
    return;
  }

  if (method === 'OPTIONS' && url.pathname === '/wfs') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    });
    res.end();
    return;
  }

  if (method === 'GET' && url.pathname === '/wfs-inspire') {
    const requestName = requestNameOf(url);
    console.error(`[e2e-wms-stub] ${method} /wfs-inspire request=${requestName || 'none'}`);
    rememberQuery(url);
    if (requestName !== 'describefeaturetype') {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('only DescribeFeatureType');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/xml', 'X-E2E-Upstream': 'wfs-inspire-schema' });
    res.end(INSPIRE_SCHEMA_XML);
    return;
  }

  if (method === 'GET' && url.pathname === '/wfs-ign/log') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(wfsIgnLog));
    return;
  }

  if (method === 'DELETE' && url.pathname === '/wfs-ign/log') {
    resetWfsIgnLog();
    res.writeHead(204);
    res.end();
    return;
  }

  if ((method === 'GET' || method === 'POST') && url.pathname === '/wfs-ign') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => answerWfsIgn(req, url, res, body, urls.wmsStub));
    return;
  }

  if (method === 'GET' && url.pathname === '/wfs-private/log') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(wfsPrivateLog));
    return;
  }

  if (method === 'DELETE' && url.pathname === '/wfs-private/log') {
    wfsPrivateLog = [];
    res.writeHead(204);
    res.end();
    return;
  }

  if ((method === 'GET' || method === 'POST') && url.pathname === '/wfs-private') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => answerWfsPrivate(req, url, res, body));
    return;
  }

  if (method === 'GET' && url.pathname === '/wfs-edit/transactions') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ count: wfsEditTransactions.length, bodies: wfsEditTransactions }));
    return;
  }

  if (method === 'POST' && url.pathname === '/wfs-edit') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      const transaction = /Transaction/.test(body);
      console.error(`[e2e-wms-stub] POST /wfs-edit transaction=${transaction}`);
      if (transaction) wfsEditTransactions.push(body);
      res.writeHead(transaction ? 200 : 400, {
        'Content-Type': 'text/xml',
        'X-E2E-Upstream': 'wfs-edit-transaction',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(transaction ? wfsEditTransactionResponse(body) : 'only Transaction');
    });
    return;
  }

  if (method === 'GET' && url.pathname === '/wfs-edit') {
    const requestName = requestNameOf(url);
    console.error(`[e2e-wms-stub] GET /wfs-edit request=${requestName || 'capabilities'}`);
    rememberQuery(url);
    const [type, body] =
      requestName === 'getfeature'
        ? ['application/json', WFS_EDIT_FEATURES_JSON]
        : requestName === 'describefeaturetype'
          ? ['text/xml', WFS_EDIT_SCHEMA_XML]
          : ['text/xml', WFS_EDIT_CAPABILITIES_XML];
    res.writeHead(200, {
      'Content-Type': type,
      'X-E2E-Upstream': `wfs-edit-${requestName || 'capabilities'}`,
      'Access-Control-Allow-Origin': '*',
    });
    res.end(body);
    return;
  }

  if (url.pathname === '/wfs-t/transactions') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ count: wfsTransactions, last: lastWfsTransaction, lastPost: lastWfsPost }));
    return;
  }

  if (method === 'POST' && url.pathname === '/wfs-t') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      if (/application\/x-www-form-urlencoded/i.test(req.headers['content-type'] ?? '')) {
        answerWfsT(new URL(`/wfs-t?${body}`, url), res, 'POST');
        return;
      }
      const transaction = /Transaction/.test(body);
      console.error(`[e2e-wms-stub] POST /wfs-t transaction=${transaction}`);
      if (transaction) {
        wfsTransactions += 1;
        lastWfsTransaction = body;
      } else {
        lastWfsPost = body;
      }
      if (!transaction && /GetFeature/.test(body)) {
        const names = [...body.matchAll(/<(?:\w+:)?PropertyName>([^<]*)</g)].map((match) => match[1].trim());
        const json = /outputFormat="[^"]*json/i.test(body);
        res.writeHead(200, {
          'Content-Type': json ? 'application/json' : 'text/xml',
          'X-E2E-Upstream': 'wfs-t-feature',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(json ? projectWfsJson(names) : projectWfsGml(names));
        return;
      }
      res.writeHead(transaction ? 200 : 400, {
        'Content-Type': 'text/xml',
        'X-E2E-Upstream': 'wfs-t-transaction',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(transaction ? WFS_TRANSACTION_RESPONSE_XML : 'only Transaction');
    });
    return;
  }

  if (method === 'GET' && url.pathname === '/wfs-t') {
    answerWfsT(url, res, 'GET');
    return;
  }

  if (method === 'GET' && url.pathname === '/wfs') {
    const authorization = req.headers.authorization;
    const accepted = !authorization || authorization === EXPECTED_AUTH;
    const requestName = requestNameOf(url);
    console.error(
      `[e2e-wms-stub] ${method} /wfs request=${requestName || 'capabilities'} basicAuth=${authorization ? (authorization === EXPECTED_AUTH ? 'accepted' : 'rejected') : 'none'}`,
    );
    rememberQuery(url);
    if (!accepted) {
      res.writeHead(401, {
        'Content-Type': 'text/plain',
        'WWW-Authenticate': 'Basic realm="e2e-wms"',
        'Access-Control-Allow-Origin': '*',
      });
      res.end('unauthorized');
      return;
    }
    const body = requestName === 'getfeature' ? WFS_GML : WFS_CAPABILITIES_XML;
    res.writeHead(200, {
      'Content-Type': 'text/xml',
      'X-E2E-Upstream': requestName === 'getfeature' ? 'wfs-feature' : 'wfs-capabilities',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(body);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

server.on('error', (error) => {
  fail(`listen failed: ${error.message}`);
});

server.listen(PORT, HOST, () => {
  console.error(`[e2e-wms-stub] Listening on ${urls.wmsStub}`);
});

const shutdown = () => {
  console.error('[e2e-wms-stub] Shutting down (SIGTERM)...');
  server.close(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
