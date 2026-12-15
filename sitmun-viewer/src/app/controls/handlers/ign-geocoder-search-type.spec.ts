import {
  CARTOCIUDAD_GEOCODER,
  createIgnSearchType,
  readGeometry,
  toSuggestions,
  type IgnSearchLabels
} from './ign-geocoder-search-type';

const labels: IgnSearchLabels = {
  header: 'Spain (IGN CartoCiudad)',
  kinds: {
    municipality: 'Municipality',
    town: 'Town',
    street: 'Street',
    address: 'Address',
    placeName: 'Place name',
    postcode: 'Postcode'
  }
};

const candidate = (type: string, id: string, address: string | null, postalCode: string | null = null) => ({
  id,
  type,
  address,
  postalCode
});

const realFetch = globalThis.fetch;
const mockFetch = (response: object) => {
  const fetchMock = jest.fn().mockResolvedValue(response);
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
};

describe('IGN CartoCiudad search type', () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('lists each CartoCiudad kind with its label and drops kinds it does not know', () => {
    const suggestions = toSuggestions(
      [
        candidate('Municipio', '8089', 'Gavà, Barcelona'),
        candidate('poblacion', '900001661', 'Gavà, Gavà'),
        candidate('callejero', '80890000481', 'URBANIZACION PARQUE DE GAVA (Gavà)'),
        candidate('portal', '09.08.MUN_080890389615', 'CALLE MAJOR 1, Gavà'),
        candidate('toponimo', 'SEIG_C_5234', 'VISION LENT, Gavà'),
        candidate('Codpost', '8850', '08850', '08850'),
        candidate('Codpost', '8851', null, '08851'),
        candidate('carretera', '1', 'A-2')
      ],
      labels,
      'uid-1'
    );
    expect(suggestions).toEqual([
      { id: 'Municipio|8089', label: 'Gavà, Barcelona (Municipality)', dataRole: 'uid-1' },
      { id: 'poblacion|900001661', label: 'Gavà, Gavà (Town)', dataRole: 'uid-1' },
      { id: 'callejero|80890000481', label: 'URBANIZACION PARQUE DE GAVA (Gavà) (Street)', dataRole: 'uid-1' },
      { id: 'portal|09.08.MUN_080890389615', label: 'CALLE MAJOR 1, Gavà (Address)', dataRole: 'uid-1' },
      { id: 'toponimo|SEIG_C_5234', label: 'VISION LENT, Gavà (Place name)', dataRole: 'uid-1' },
      { id: 'Codpost|8850', label: '08850 (Postcode)', dataRole: 'uid-1' },
      { id: 'Codpost|8851', label: '08851 (Postcode)', dataRole: 'uid-1' }
    ]);
  });

  it('escapes markup in CartoCiudad labels, which SITNA inserts as HTML, and keeps apostrophes', () => {
    const [markup, apostrophe] = toSuggestions(
      [candidate('toponimo', '1', '<img src=x onerror=alert(1)> & co'), candidate('Municipio', '8101', "L'Hospitalet de Llobregat, Barcelona")],
      labels,
      'r'
    );
    expect(markup.label).toBe('&#60;img src=x onerror=alert(1)&#62; &#38; co (Place name)');
    expect(apostrophe.label).toBe("L'Hospitalet de Llobregat, Barcelona (Municipality)");
  });

  it('reads a find answer geometry as coordinates in EPSG:4326', () => {
    expect(readGeometry('POINT(2.005 41.303)')).toEqual({ type: 'Point', coordinates: [2.005, 41.303] });
    expect(readGeometry('MULTIPOLYGON (((1 41,2 41,2 42,1 41)))')).toEqual({
      type: 'MultiPolygon',
      coordinates: [[[[1, 41], [2, 41], [2, 42], [1, 41]]]]
    });
  });

  it('sends only the typed text and a limit to candidates, and tags results with its own type name', async () => {
    const fetchMock = mockFetch({
      ok: true,
      json: async () => [candidate('Municipio', '8089', 'Gavà, Barcelona')]
    });
    const searchType = createIgnSearchType({}, labels);
    const control = {
      allowedSearchTypes: [{ typeName: 'coordinates' }, { typeName: 'uid-7', searchFunction: searchType.searchFunction }],
      searchRequestsAbortController: new AbortController()
    };

    const result = await searchType.searchFunction.call(control, 'gava');

    expect(result).toEqual([{ id: 'Municipio|8089', label: 'Gavà, Barcelona (Municipality)', dataRole: 'uid-7' }]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${CARTOCIUDAD_GEOCODER}/candidates?q=gava&limit=10`);
    expect(init.signal).toBe(control.searchRequestsAbortController.signal);
  });

  it('fails the search when CartoCiudad answers with an error, so SITNA drops the group', async () => {
    mockFetch({ ok: false, status: 500 });
    const searchType = createIgnSearchType({}, labels);
    const control = { allowedSearchTypes: [], searchRequestsAbortController: new AbortController() };
    await expect(searchType.searchFunction.call(control, 'gava')).rejects.toThrow('HTTP 500');
  });

  it('on pick asks find for the id and type, draws the geometry in the map CRS and zooms to it', async () => {
    const fetchMock = mockFetch({
      ok: true,
      json: async () => ({ geom: 'POLYGON((1 41,2 41,2 42,1 41))' })
    });
    const polygon = { id: 'f1' };
    const layer = { addPolygon: jest.fn().mockResolvedValue(polygon) };
    let drawn: Promise<void> = Promise.resolve();
    const map = {
      crs: 'EPSG:25831',
      wait: (fn: () => Promise<void>) => (drawn = fn()),
      trigger: jest.fn(),
      zoomToFeatures: jest.fn()
    };
    const TC = {
      Consts: { layerType: { VECTOR: 'vector' }, event: { LAYERUPDATE: 'layerupdate', FEATURESADD: 'featuresadd' } },
      Util: { reproject: jest.fn((coords: unknown) => ({ reprojected: coords })) }
    };
    const control = { map, layer, getLayer: async () => layer };

    const query = createIgnSearchType(TC, labels).queryFactory.call(control, 'Municipio|8089');
    await drawn;

    expect(query).toEqual({ params: { type: 'vector' }, emptyResultHTML: '' });
    expect(fetchMock.mock.calls[0][0]).toBe(`${CARTOCIUDAD_GEOCODER}/find?type=Municipio&id=8089`);
    expect(TC.Util.reproject).toHaveBeenCalledWith([[[1, 41], [2, 41], [2, 42], [1, 41]]], 'EPSG:4326', 'EPSG:25831');
    expect(layer.addPolygon).toHaveBeenCalledWith({ reprojected: [[[1, 41], [2, 41], [2, 42], [1, 41]]] });
    expect(map.trigger).toHaveBeenCalledWith('featuresadd', { layer, features: [polygon] });
    expect(map.zoomToFeatures).toHaveBeenCalledWith([polygon]);
  });

  it('ignores a suggestion id it did not build', () => {
    expect(createIgnSearchType({}, labels).queryFactory.call({}, 'X622513Y4674183')).toBeNull();
  });
});
