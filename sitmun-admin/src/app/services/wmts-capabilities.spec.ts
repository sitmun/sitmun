import { mapWmtsCapabilities } from './wmts-capabilities';

// The shape org.json's XML.toJSONObject gives the backend helper: prefixes kept, a repeated
// element as a list and a single one as an object, `true` as a boolean, digits as numbers.
const document = {
  Capabilities: {
    version: '1.0.0',
    'ows:ServiceIdentification': {
      'ows:Title': 'Topographic tiles',
      'ows:Abstract': 'Base maps',
    },
    Contents: {
      Layer: [
        {
          'ows:Title': 'Topographic',
          'ows:Abstract': 'Topographic map',
          'ows:Identifier': 'topo',
          Style: [
            {
              'ows:Title': 'Alternative colours',
              'ows:Abstract': 'Blue tiles',
              'ows:Identifier': 'alt',
              LegendURL: { format: 'image/png', 'xlink:href': 'https://example.org/legend/alt.png' },
            },
            { isDefault: true, 'ows:Title': 'Default colours', 'ows:Identifier': 'default' },
          ],
          TileMatrixSetLink: { TileMatrixSet: 'EPSG:25831' },
        },
        {
          'ows:Identifier': 2024,
          Style: { isDefault: 'true', 'ows:Identifier': 'default' },
        },
      ],
      TileMatrixSet: [
        { 'ows:Identifier': 'EPSG:25831', 'ows:SupportedCRS': 'EPSG:25831' },
        { 'ows:Identifier': 'GoogleMapsCompatible', 'ows:SupportedCRS': 'urn:ogc:def:crs:EPSG::3857' },
        { 'ows:Identifier': 'WebMercator', 'ows:SupportedCRS': 'urn:ogc:def:crs:EPSG:6.18.3:3857' },
      ],
    },
  },
};

describe('mapWmtsCapabilities (#553)', () => {
  it('reads the service title and abstract from ows:ServiceIdentification', () => {
    expect(mapWmtsCapabilities(document)).toMatchObject({
      title: 'Topographic tiles',
      abstract: 'Base maps',
    });
  });

  it('lists each tile matrix set CRS once, as EPSG:<code>', () => {
    expect(mapWmtsCapabilities(document)?.supportedSRS).toEqual(['EPSG:25831', 'EPSG:3857']);
  });

  it('maps each layer identifier, title and abstract', () => {
    expect(mapWmtsCapabilities(document)?.layers.map(({ name, description, layers }) => ({ name, description, layers })))
      .toEqual([
        { name: 'Topographic', description: 'Topographic map', layers: ['topo'] },
        { name: '2024', description: '', layers: ['2024'] },
      ]);
  });

  it('maps each style and marks the isDefault one as the default', () => {
    const [topo, numbered] = mapWmtsCapabilities(document)!.layers;
    expect(topo.styles).toEqual([
      {
        name: 'alt',
        title: 'Alternative colours',
        description: 'Blue tiles',
        defaultStyle: false,
        legendURL: { format: 'image/png', onlineResource: 'https://example.org/legend/alt.png' },
      },
      { name: 'default', title: 'Default colours', description: '', defaultStyle: true },
    ]);
    expect(numbered.styles).toEqual([{ name: 'default', title: '', description: '', defaultStyle: true }]);
  });

  it('accepts a prefixed root element', () => {
    const prefixed = { 'wmts:Capabilities': document.Capabilities };
    expect(mapWmtsCapabilities(prefixed)?.title).toBe('Topographic tiles');
  });

  it('returns null for a document that is not WMTS capabilities', () => {
    expect(mapWmtsCapabilities({ WMS_Capabilities: {} })).toBeNull();
  });
});
