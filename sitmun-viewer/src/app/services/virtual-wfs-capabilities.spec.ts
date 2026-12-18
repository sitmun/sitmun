import type { AppCfg } from '@api/model/app-cfg';

import { proxiedWfsCapabilities, proxiedWfsVersion } from './virtual-wfs-capabilities';

describe('proxiedWfsCapabilities', () => {
  const route = 'http://localhost/middleware/proxy/1/2/WFS/6/10';
  const context = (version?: string, type = 'WFS') =>
    ({
      layers: [
        { id: 'layer/10', title: 'Private', layers: ['app:private', 'app:other'], service: 'service/6', url: route },
        { id: 'layer/11', title: 'Direct', layers: ['app:direct'], service: 'service/6' }
      ],
      services: [{ id: 'service/6', url: 'http://up/wfs', type, parameters: version ? { VERSION: version } : {} }]
    }) as unknown as AppCfg;

  it('answers a GetCapabilities on the route with GET operations and the layer feature types', () => {
    const capabilities = proxiedWfsCapabilities(`${route}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetCapabilities`, context());

    expect(capabilities?.Operations['GetFeature']?.DCP.HTTP.Get.href).toBe(route);
    expect(Object.keys(capabilities?.Operations ?? {})).toEqual(['DescribeFeatureType', 'GetFeature']);
    expect(capabilities?.FeatureTypes).toEqual({
      private: { Name: 'app:private', Title: 'Private' },
      other: { Name: 'app:other', Title: 'Private' }
    });
  });

  it('answers nothing for a URL that is not a proxied WFS layer route', () => {
    expect(proxiedWfsCapabilities('http://up/wfs?REQUEST=GetCapabilities', context())).toBeNull();
    expect(proxiedWfsCapabilities(route, context(undefined, 'WMS'))).toBeNull();
  });

  it.each([
    [undefined, '2.0.0'],
    ['1.0.0', '1.0.0'],
    ['2.0.0', '2.0.0'],
    ['1.1.0', '2.0.0']
  ])('reads service VERSION %s as %s', (declared, version) => {
    expect(proxiedWfsVersion(declared)).toBe(version);
    expect(proxiedWfsCapabilities(route, context(declared))?.version).toBe(version);
  });
});
