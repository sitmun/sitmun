#!/usr/bin/env node
/**
 * Local WMTS stub for Playwright (Background Map GEO 1/2 layer names topo / orto).
 *
 * Layer `styled` lists style `alt` before the `isDefault` style `default`, with titles unlike
 * their identifiers. GetTile on it paints red for style `default`, blue for `alt`, grey otherwise;
 * each style's LegendURL, /legend/<style>.png, is a swatch of the same colour.
 * /last-query → recent GetTile queries on `styled`, and how many tiles any layer has served. /rest/1.0.0/WMTSCapabilities.xml serves the capabilities
 * RESTful-style; /rest answers no KVP request.
 */
import { createServer } from 'node:http';
import { crc32, deflateSync } from 'node:zlib';
import { urls } from '../ports.mjs';

const { hostname: HOST, port: PORT } = new URL(urls.wmtsStub);

const CAPABILITIES = `<?xml version="1.0" encoding="UTF-8"?>
<Capabilities xmlns="http://www.opengis.net/wmts/1.0"
  xmlns:ows="http://www.opengis.net/ows/1.1"
  xmlns:xlink="http://www.w3.org/1999/xlink"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  version="1.0.0">
  <ows:ServiceIdentification>
    <ows:Title>E2E WMTS Stub</ows:Title>
    <ows:Abstract>E2E WMTS capabilities stub</ows:Abstract>
    <ows:ServiceType>OGC WMTS</ows:ServiceType>
    <ows:ServiceTypeVersion>1.0.0</ows:ServiceTypeVersion>
  </ows:ServiceIdentification>
  <!-- API-SITNA reads OperationsMetadata to pick the request encoding. -->
  <ows:OperationsMetadata>
    <ows:Operation name="GetCapabilities">
      <ows:DCP><ows:HTTP><ows:Get xlink:href="${urls.wmtsStub}/wmts?">
        <ows:Constraint name="GetEncoding"><ows:AllowedValues><ows:Value>KVP</ows:Value></ows:AllowedValues></ows:Constraint>
      </ows:Get></ows:HTTP></ows:DCP>
    </ows:Operation>
    <ows:Operation name="GetTile">
      <ows:DCP><ows:HTTP><ows:Get xlink:href="${urls.wmtsStub}/wmts?">
        <ows:Constraint name="GetEncoding"><ows:AllowedValues><ows:Value>KVP</ows:Value></ows:AllowedValues></ows:Constraint>
      </ows:Get></ows:HTTP></ows:DCP>
    </ows:Operation>
  </ows:OperationsMetadata>
  <Contents>
    <Layer>
      <ows:Title>topo</ows:Title>
      <ows:Identifier>topo</ows:Identifier>
      <Style isDefault="true">
        <ows:Identifier>default</ows:Identifier>
      </Style>
      <Format>image/png</Format>
      <TileMatrixSetLink>
        <TileMatrixSet>EPSG:25831</TileMatrixSet>
      </TileMatrixSetLink>
      <!-- MBTiles downloads only Web Mercator grids (#321); the mobile suites use topo. -->
      <TileMatrixSetLink>
        <TileMatrixSet>EPSG:3857</TileMatrixSet>
      </TileMatrixSetLink>
      <!-- The grid the edition app draws topo with (e2e/scripts/e2e-mobile-android.mjs). -->
      <TileMatrixSetLink>
        <TileMatrixSet>styled-25831</TileMatrixSet>
      </TileMatrixSetLink>
      <ResourceURL format="image/png" resourceType="tile"
        template="${urls.wmtsStub}/wmts/tile/topo/{TileMatrix}/{TileCol}/{TileRow}.png"/>
    </Layer>
    <Layer>
      <ows:Title>orto</ows:Title>
      <ows:Identifier>orto</ows:Identifier>
      <Style isDefault="true">
        <ows:Identifier>default</ows:Identifier>
      </Style>
      <Format>image/png</Format>
      <TileMatrixSetLink>
        <TileMatrixSet>EPSG:25831</TileMatrixSet>
      </TileMatrixSetLink>
      <ResourceURL format="image/png" resourceType="tile"
        template="${urls.wmtsStub}/wmts/tile/orto/{TileMatrix}/{TileCol}/{TileRow}.png"/>
    </Layer>
    <Layer>
      <ows:Title>E2E Layer</ows:Title>
      <ows:Identifier>e2e-layer</ows:Identifier>
      <Style isDefault="true">
        <ows:Identifier>default</ows:Identifier>
      </Style>
      <Format>image/png</Format>
      <TileMatrixSetLink>
        <TileMatrixSet>EPSG:25831</TileMatrixSet>
      </TileMatrixSetLink>
      <ResourceURL format="image/png" resourceType="tile"
        template="${urls.wmtsStub}/wmts/tile/e2e-layer/{TileMatrix}/{TileCol}/{TileRow}.png"/>
    </Layer>
    <Layer>
      <ows:Title>E2E styled layer</ows:Title>
      <ows:Abstract>Red tiles by default, blue with alt</ows:Abstract>
      <ows:Identifier>styled</ows:Identifier>
      <Style>
        <ows:Title>Alternative colours</ows:Title>
        <ows:Abstract>Blue tiles</ows:Abstract>
        <ows:Identifier>alt</ows:Identifier>
        <LegendURL format="image/png" xlink:href="${urls.wmtsStub}/legend/alt.png"/>
      </Style>
      <Style isDefault="true">
        <ows:Title>Default colours</ows:Title>
        <ows:Identifier>default</ows:Identifier>
        <LegendURL format="image/png" xlink:href="${urls.wmtsStub}/legend/default.png"/>
      </Style>
      <Format>image/png</Format>
      <TileMatrixSetLink>
        <TileMatrixSet>styled-25831</TileMatrixSet>
      </TileMatrixSetLink>
    </Layer>
    <!-- Web Mercator only: a WMTS background whose grid differs from the map CRS (#380). -->
    <Layer>
      <ows:Title>merc</ows:Title>
      <ows:Identifier>merc</ows:Identifier>
      <Style isDefault="true">
        <ows:Identifier>default</ows:Identifier>
      </Style>
      <Format>image/png</Format>
      <TileMatrixSetLink>
        <TileMatrixSet>EPSG:3857</TileMatrixSet>
      </TileMatrixSetLink>
      <ResourceURL format="image/png" resourceType="tile"
        template="${urls.wmtsStub}/wmts/tile/merc/{TileMatrix}/{TileCol}/{TileRow}.png"/>
    </Layer>
    <TileMatrixSet>
      <ows:Identifier>EPSG:25831</ows:Identifier>
      <ows:SupportedCRS>EPSG:25831</ows:SupportedCRS>
      <TileMatrix>
        <ows:Identifier>0</ows:Identifier>
        <ScaleDenominator>500000000</ScaleDenominator>
        <TopLeftCorner>-1000000 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>1</MatrixWidth>
        <MatrixHeight>1</MatrixHeight>
      </TileMatrix>
      <!-- API-SITNA reads a single TileMatrix as an object, not a list, and fails. -->
      <TileMatrix>
        <ows:Identifier>1</ows:Identifier>
        <ScaleDenominator>250000000</ScaleDenominator>
        <TopLeftCorner>-1000000 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>2</MatrixWidth>
        <MatrixHeight>2</MatrixHeight>
      </TileMatrix>
    </TileMatrixSet>
    <TileMatrixSet>
      <ows:Identifier>EPSG:3857</ows:Identifier>
      <ows:SupportedCRS>urn:ogc:def:crs:EPSG::3857</ows:SupportedCRS>
      <TileMatrix>
        <ows:Identifier>EPSG:3857:0</ows:Identifier>
        <ScaleDenominator>559082264.0287178</ScaleDenominator>
        <TopLeftCorner>-20037508.3427892 20037508.3427892</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>1</MatrixWidth>
        <MatrixHeight>1</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>EPSG:3857:1</ows:Identifier>
        <ScaleDenominator>279541132.0143589</ScaleDenominator>
        <TopLeftCorner>-20037508.3427892 20037508.3427892</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>2</MatrixWidth>
        <MatrixHeight>2</MatrixHeight>
      </TileMatrix>
    </TileMatrixSet>
    <!-- From a whole-territory view down to a street, so a background or a work layer draws. -->
    <TileMatrixSet>
      <ows:Identifier>styled-25831</ows:Identifier>
      <ows:SupportedCRS>EPSG:25831</ows:SupportedCRS>
      <TileMatrix>
        <ows:Identifier>0</ows:Identifier>
        <ScaleDenominator>7314285.7143</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>2</MatrixWidth>
        <MatrixHeight>2</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>1</ows:Identifier>
        <ScaleDenominator>3657142.8571</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>4</MatrixWidth>
        <MatrixHeight>4</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>2</ows:Identifier>
        <ScaleDenominator>1828571.4286</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>8</MatrixWidth>
        <MatrixHeight>8</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>3</ows:Identifier>
        <ScaleDenominator>914285.7143</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>16</MatrixWidth>
        <MatrixHeight>16</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>4</ows:Identifier>
        <ScaleDenominator>457142.8571</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>31</MatrixWidth>
        <MatrixHeight>31</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>5</ows:Identifier>
        <ScaleDenominator>228571.4286</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>62</MatrixWidth>
        <MatrixHeight>62</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>6</ows:Identifier>
        <ScaleDenominator>114285.7143</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>123</MatrixWidth>
        <MatrixHeight>123</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>7</ows:Identifier>
        <ScaleDenominator>57142.8571</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>245</MatrixWidth>
        <MatrixHeight>245</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>8</ows:Identifier>
        <ScaleDenominator>28571.4286</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>489</MatrixWidth>
        <MatrixHeight>489</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>9</ows:Identifier>
        <ScaleDenominator>14285.7143</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>977</MatrixWidth>
        <MatrixHeight>977</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>10</ows:Identifier>
        <ScaleDenominator>7142.8571</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>1954</MatrixWidth>
        <MatrixHeight>1954</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>11</ows:Identifier>
        <ScaleDenominator>3571.4286</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>3907</MatrixWidth>
        <MatrixHeight>3907</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>12</ows:Identifier>
        <ScaleDenominator>1785.7143</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>7813</MatrixWidth>
        <MatrixHeight>7813</MatrixHeight>
      </TileMatrix>
      <TileMatrix>
        <ows:Identifier>13</ows:Identifier>
        <ScaleDenominator>892.8571</ScaleDenominator>
        <TopLeftCorner>0 5000000</TopLeftCorner>
        <TileWidth>256</TileWidth>
        <TileHeight>256</TileHeight>
        <MatrixWidth>15625</MatrixWidth>
        <MatrixHeight>15625</MatrixHeight>
      </TileMatrix>
    </TileMatrixSet>
  </Contents>
</Capabilities>
`;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const STYLE_COLOURS = { default: [230, 0, 0, 255], alt: [0, 64, 230, 255] };

function tilePng([r, g, b, a], size = 256) {
  const chunk = (type, data) => {
    const typed = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(typed.length + 8);
    out.writeUInt32BE(data.length, 0);
    typed.copy(out, 4);
    out.writeUInt32BE(crc32(typed), typed.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(size).fill([r, g, b, a]).flat())]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(size).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const recentTiles = [];
let tiles = 0;

function fail(message) {
  console.error(`[e2e-wmts-stub] ${message}`);
  process.exit(1);
}

const server = createServer((req, res) => {
  // The viewer suite loads the stub from the browser on the viewer origin.
  res.setHeader('Access-Control-Allow-Origin', '*');
  const url = new URL(req.url ?? '/', urls.wmtsStub);
  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }
  const legend = /^\/legend\/(\w+)\.png$/.exec(url.pathname);
  if (req.method === 'GET' && legend) {
    res.writeHead(200, { 'Content-Type': 'image/png' });
    res.end(tilePng(STYLE_COLOURS[legend[1]] ?? [128, 128, 128, 255], 24));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/rest/1.0.0/WMTSCapabilities.xml') {
    res.writeHead(200, { 'Content-Type': 'application/xml' });
    res.end(CAPABILITIES);
    return;
  }
  if (req.method === 'GET' && url.pathname === '/last-query') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ recent: recentTiles, tiles }));
    return;
  }
  if (req.method === 'GET' && (url.pathname === '/wmts' || url.pathname.startsWith('/wmts/'))) {
    // OpenLayers sends KVP keys in mixed case (`Request=GetTile`).
    const query = Object.fromEntries(
      [...url.searchParams].map(([name, value]) => [name.toLowerCase(), value]),
    );
    const request = (query.request ?? '').toLowerCase();
    if (
      request === 'getcapabilities' ||
      (request === '' && !url.pathname.includes('/tile/'))
    ) {
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end(CAPABILITIES);
      return;
    }
    tiles += 1;
    if (query.layer === 'styled') {
      recentTiles.push(query);
      if (recentTiles.length > 50) recentTiles.shift();
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(tilePng(STYLE_COLOURS[query.style] ?? [128, 128, 128, 255]));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'image/png' });
    res.end(PNG);
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

server.on('error', (error) => fail(`Failed to bind ${HOST}:${PORT}: ${error.message}`));
server.listen(PORT, HOST, () => {
  console.error(`[e2e-wmts-stub] listening on ${urls.wmtsStub}`);
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
