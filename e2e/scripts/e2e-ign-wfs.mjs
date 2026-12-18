/**
 * /wfs-ign on the WMS stub: answers like IGN's INSPIRE place-name WFS (https://www.ign.es/wfs-inspire/ngbe, deegree),
 * from answers recorded on 2026-12-18 in e2e/fixtures/ign/. No CORS headers, so a browser reaches it only through the
 * SITMUN proxy. Like deegree it answers:
 *
 * - GetFeature in GeoJSON only for OUTPUTFORMAT application/geo+json; any other format is 400;
 * - 500 when a filter is not FES 2.0, or names a property with a prefix it does not declare;
 * - nested INSPIRE properties, filtered on the name path (PropertyIsLike, PropertyIsEqualTo) or the id path.
 *
 * Each request is logged with its method, request name, output format and filter, read at /wfs-ign/log.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/ign');
const UPSTREAM = 'https://www.ign.es/wfs-inspire/ngbe';
const GEOJSON = 'application/geo+json';
const FES = 'http://www.opengis.net/fes/2.0';
const NAME_PATH = 'name/GeographicalName/spelling/SpellingOfName/text';
const ID_PATH = 'inspireId/Identifier/localId';

/**
 * IGN's DescribeFeatureType: only the INSPIRE schemas, included from addresses a browser cannot read (IGN sends no
 * CORS headers). Here they point at the stub, which answers 404, so no test reaches www.ign.es.
 */
const schemaXml = (base) => `<?xml version='1.0' encoding='UTF-8'?>
<schema xmlns="http://www.w3.org/2001/XMLSchema" attributeFormDefault="unqualified" elementFormDefault="qualified" targetNamespace="http://inspire.ec.europa.eu/schemas/gn/4.0">
  <import namespace="http://inspire.ec.europa.eu/schemas/base/3.3" schemaLocation="${base}/wfs-ign/appschemas/BaseTypes.xsd"/>
  <include schemaLocation="${base}/wfs-ign/appschemas/GeographicalNames.xsd"/>
</schema>`;

let capabilities;
let features;

function load() {
  capabilities ??= readFileSync(join(FIXTURES, 'ngbe-capabilities.xml'), 'utf8');
  features ??= JSON.parse(readFileSync(join(FIXTURES, 'ngbe-named-places.geo.json'), 'utf8')).features;
}

/** Requests /wfs-ign received since the last reset. */
export let wfsIgnLog = [];

export function resetWfsIgnLog() {
  wfsIgnLog = [];
}

const param = (query, name) => [...query.searchParams].find(([key]) => key.toLowerCase() === name)?.[1] ?? '';

const escapeXml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

/** An OWS exception report; the text may hold request values, so it is escaped. */
function exception(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'application/xml;charset=UTF-8' });
  res.end(
    `<?xml version='1.0' encoding='UTF-8'?><ows:ExceptionReport xmlns:ows="http://www.opengis.net/ows/1.1" version="2.0.0"><ows:Exception exceptionCode="NoApplicableCode"><ows:ExceptionText>${escapeXml(text)}</ows:ExceptionText></ows:Exception></ows:ExceptionReport>`,
  );
}

/** The value at a slash path of nested properties, prefixes dropped. */
function at(properties, path) {
  return path.split('/').reduce((value, step) => (value == null ? value : value[step.replace(/^[^:]+:/, '')]), properties);
}

const fold = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** The comparisons in a filter, each with the property path it names, the operator and the literal. */
function comparisons(filter) {
  const found = [];
  const pattern =
    /<(?:\w+:)?(PropertyIsLike|PropertyIsEqualTo)\b([^>]*)>\s*<(?:\w+:)?(?:ValueReference|PropertyName)>([^<]*)<\/(?:\w+:)?(?:ValueReference|PropertyName)>\s*<(?:\w+:)?Literal>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))<\/(?:\w+:)?Literal>/g;
  for (const [, operator, attributes, path, cdata, text] of filter.matchAll(pattern)) {
    const literal = cdata ?? text;
    const wildCard = /wildCard="([^"]*)"/.exec(attributes)?.[1] ?? '*';
    found.push({ operator, path: path.trim(), literal, wildCard });
  }
  return found;
}

/** The first prefix a property path in the XML uses without declaring it, or null. */
function undeclaredPrefix(xml) {
  const declared = new Set([...xml.matchAll(/xmlns:(\w+)=/g)].map(([, prefix]) => prefix));
  for (const [, path] of xml.matchAll(/<(?:\w+:)?(?:ValueReference|PropertyName)>([^<]*)</g)) {
    for (const [, prefix] of path.matchAll(/(?:^|\/)(\w+):/g)) {
      if (!declared.has(prefix)) return prefix;
    }
  }
  return null;
}

function matches(feature, comparison) {
  const local = comparison.path.replace(/(^|\/)\w+:/g, '$1');
  if (local !== NAME_PATH && local !== ID_PATH) return false;
  const value = fold(at(feature.properties, local));
  if (comparison.operator === 'PropertyIsEqualTo') return value === fold(comparison.literal);
  const escaped = fold(comparison.literal).replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`^${escaped.split(comparison.wildCard).join('.*')}$`);
  return regex.test(value);
}

/**
 * Answers a /wfs-ign request. A GET is key-value; a POST is a WFS 2.0 GetFeature document, as SITNA sends for a
 * picked result.
 */
export function answerWfsIgn(req, url, res, body, base) {
  load();
  const post = req.method === 'POST';
  const requestName = post ? (/<(?:\w+:)?GetFeature\b/.test(body) ? 'getfeature' : 'unknown') : param(url, 'request').toLowerCase();
  const outputFormat = post ? (/outputFormat="([^"]*)"/.exec(body)?.[1] ?? '') : param(url, 'outputformat');
  const filter = post ? body : param(url, 'filter');
  wfsIgnLog.push({ method: req.method, request: requestName || 'capabilities', outputFormat, filter });

  if (requestName === 'describefeaturetype') {
    res.writeHead(200, { 'Content-Type': 'text/xml; subtype="gml/3.2.1";charset=UTF-8' });
    res.end(schemaXml(base));
    return;
  }
  if (requestName !== 'getfeature') {
    res.writeHead(200, { 'Content-Type': 'text/xml;charset=UTF-8' });
    res.end(capabilities.replaceAll(UPSTREAM, `${base}/wfs-ign`));
    return;
  }
  if (outputFormat !== GEOJSON) {
    exception(res, 400, `Unsupported output format '${outputFormat}'`);
    return;
  }
  const filterElement = /<(\w+):Filter\b[^>]*>/.exec(filter)?.[0] ?? '';
  const fesPrefix = /<(\w+):Filter\b/.exec(filterElement)?.[1];
  if (filterElement && !filterElement.includes(`xmlns:${fesPrefix}="${FES}"`)) {
    exception(res, 500, `Expected namespace '${FES}'`);
    return;
  }
  const prefix = filter ? undeclaredPrefix(filter) : null;
  if (prefix) {
    exception(res, 500, `Cannot resolve namespace prefix '${prefix}'`);
    return;
  }
  const conditions = comparisons(filter);
  if (filter && !conditions.length) {
    exception(res, 500, 'The stub reads no comparison in this filter');
    return;
  }
  const all = /<(?:\w+:)?And\b/.test(filter);
  const selected = conditions.length
    ? features.filter((feature) => (all ? conditions.every((c) => matches(feature, c)) : conditions.some((c) => matches(feature, c))))
    : features;
  res.writeHead(200, { 'Content-Type': `${GEOJSON};charset=UTF-8` });
  res.end(JSON.stringify({ type: 'FeatureCollection', features: selected }));
}
