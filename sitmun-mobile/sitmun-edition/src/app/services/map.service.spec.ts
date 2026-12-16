import { ToastController } from '@ionic/angular';

import { FeatureInfoService } from './feature-info.service';
import { InstancesService } from './instances.service';
import { LanguageService } from './language.service';
import { MapService } from './map.service';

jest.mock('@ionic/angular', () => ({ ToastController: class {} }));
jest.mock('@capacitor/geolocation', () => ({ Geolocation: {} }));
jest.mock('@capacitor/filesystem', () => ({ Filesystem: {}, Directory: {} }));

const units: Record<string, string> = {
  'EPSG:3857': 'm',
  'EPSG:25831': 'm',
  'EPSG:4326': 'degrees',
};

describe('MapService.initMap projection', () => {
  let mapCtor: jest.Mock;
  let facade: { setBbox: jest.Mock; setZoom: jest.Mock; setCenter: jest.Mock; addLayers: jest.Mock; addPlugin: jest.Mock };
  let transformSources: string[];
  let service: MapService;

  const profile = (srs: string | null) => ({
    application: {
      srs,
      pointOfInterest: { x: 600000, y: 4420000 },
      initialExtent: [570000, 4400000, 610000, 4440000],
    },
    trees: [],
    layers: [],
    services: [],
    tasks: [],
  });

  beforeEach(() => {
    jest.useFakeTimers();
    transformSources = [];
    facade = {
      setBbox: jest.fn(),
      setZoom: jest.fn(),
      setCenter: jest.fn(),
      addLayers: jest.fn(),
      addPlugin: jest.fn(),
    };
    mapCtor = jest.fn(() => facade);
    (globalThis as any).M = {
      config: jest.fn(),
      proxy: jest.fn(),
      map: mapCtor,
      plugin: { Information: jest.fn() },
      layer: { LayerGroup: jest.fn((opts) => opts) },
    };
    (globalThis as any).ol = {
      proj: {
        get: (code: string) => (units[code] ? { getUnits: () => units[code] } : null),
        transform: (c: number[], from: string) => {
          if (!units[from]) throw new TypeError("Cannot read properties of null (reading 'getCode')");
          transformSources.push(from);
          return c;
        },
      },
    };
    service = new MapService(
      {} as ToastController,
      {} as LanguageService,
      { init: jest.fn() } as unknown as FeatureInfoService,
      {} as InstancesService,
    );
  });

  afterEach(() => jest.useRealTimers());

  it('creates the map in the application projection', async () => {
    await service.initMap('map', profile('EPSG:25831'), 9, [], '');
    expect(mapCtor).toHaveBeenCalledWith(expect.objectContaining({ projection: 'EPSG:25831*m' }));
    expect(service.mapProj).toBe('EPSG:25831');
  });

  it('uses degree units for a geographic application projection', async () => {
    await service.initMap('map', profile('EPSG:4326'), 9, [], '');
    expect(mapCtor).toHaveBeenCalledWith(expect.objectContaining({ projection: 'EPSG:4326*d' }));
  });

  it('falls back to Web Mercator when the projection is unknown', async () => {
    await service.initMap('map', profile('EPSG:99999'), 9, [], '');
    expect(mapCtor).toHaveBeenCalledWith(expect.objectContaining({ projection: 'EPSG:3857*m' }));
    expect(service.mapProj).toBe('EPSG:3857');
  });

  it('reads the profile extent as EPSG:25831 and adds the layers when there is no projection', async () => {
    const layer = { id: 'layer/1', service: 'service/1', title: 'Roads' };
    jest.spyOn(service, 'createLayer').mockReturnValue(layer);
    const noSrs = {
      ...profile(null),
      trees: [{ title: 'Edition', rootNode: 'node/1', nodes: { 'node/1': { title: 'Roads', resource: 'layer/1' } } }],
      layers: [layer],
      services: [{ id: 'service/1', type: 'WMS' }],
    };

    await service.initMap('map', noSrs, 9, [], '');

    expect(service.mapProj).toBe('EPSG:3857');
    expect(transformSources).toEqual(['EPSG:25831', 'EPSG:25831', 'EPSG:25831']);
    expect(facade.setBbox).toHaveBeenCalledWith([570000, 4400000, 610000, 4440000]);
    expect(facade.addLayers).toHaveBeenCalledWith([
      expect.objectContaining({ name: 'Edition', layers: [expect.objectContaining({ layers: [layer] })] }),
    ]);
  });
});

describe('MapService.createLayer parameters', () => {
  it('passes the service parameters and ignores layer parameters, which the proxy applies', () => {
    const service = new MapService(
      {} as ToastController,
      {} as LanguageService,
      {} as FeatureInfoService,
      {} as InstancesService,
    );
    const build = jest.spyOn(service as any, 'buildLayerByType').mockReturnValue({});

    service.createLayer(
      { type: 'WMS', url: '/svc', parameters: { matrixSet: 'UTM' } },
      { id: 'layer/1', url: '/svc/1', layers: ['roads'], title: 'Roads', parameters: { CQL_FILTER: 'muni=1' } },
    );

    expect(build).toHaveBeenCalledWith('WMS', expect.anything(), { matrixSet: 'UTM' });
  });
});
