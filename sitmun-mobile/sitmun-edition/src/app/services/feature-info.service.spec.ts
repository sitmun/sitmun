import { FeatureInfoService } from './feature-info.service';

describe('FeatureInfoService', () => {

  const layer = (name: string, source: unknown) => ({
    name,
    url: `https://maps.example/${name}`,
    isVisible: () => true,
    isQueryable: () => true,
    getImpl: () => ({ getOL3Layer: () => ({ getSource: () => source }) })
  });

  function createService() {
    (globalThis as any).M = { utils: { isNullOrEmpty: (value: unknown) => !value } };
    const service = new FeatureInfoService({ getLanguage: () => 'ca' } as any);
    service.controlImpl = {
      format_: 'text/html',
      featureCount_: 10,
      buffer_: 5,
      evt: { coordinate: [1, 2] },
      facadeMap_: {
        getMapImpl: () => ({ getView: () => ({ getResolution: () => 1 }) }),
        getProjection: () => ({ code: 'EPSG:25831' })
      }
    };
    return service;
  }

  afterEach(() => {
    delete (globalThis as any).M;
  });

  it('asks the loaded layers when the service of another layer did not answer', () => {
    const loaded = layer('loaded', { getFeatureInfoUrl: () => 'https://maps.example/info' });

    const requests = createService().buildWMSInfoURL([layer('unreachable', null), loaded]);

    expect(requests).toEqual([undefined, { layer: 'loaded', url: 'https://maps.example/info' }]);
  });
});
