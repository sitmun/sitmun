import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import type { AppCfg, AppTasks } from '@api/model/app-cfg';
import { TranslateService } from '@ngx-translate/core';


import { AppConfigService } from '../../services/app-config.service';
import { SitnaApiService } from '../../services/sitna-api.service';
import { SitnaCapabilitiesInterceptor } from '../../services/sitna-capabilities-interceptor.service';
import { SearchControlHandler } from './search-control.handler';

describe('SearchControlHandler', () => {
  let handler: SearchControlHandler;
  let mockSitnaApi: jest.Mocked<SitnaApiService>;
  let mockAppConfig: jest.Mocked<AppConfigService>;
  let _mockAppCfg: AppCfg;

  beforeEach(() => {
    mockSitnaApi = {
      getTC: jest.fn(),
      getSITNA: jest.fn().mockReturnValue({} as any),
      getTCProperty: jest.fn(),
      isReady: jest.fn().mockReturnValue(true)
    } as Partial<jest.Mocked<SitnaApiService>> as jest.Mocked<SitnaApiService>;
    mockAppConfig = {
      getControlDefault: jest.fn().mockReturnValue({ div: 'tc-slot-search' })
    } as Partial<
      jest.Mocked<AppConfigService>
    > as jest.Mocked<AppConfigService>;

    const mockTC = {
      control: { Search: {} }
    };
    (window as any).TC = mockTC;
    mockSitnaApi.getTC.mockReturnValue(mockTC as any);

    TestBed.configureTestingModule({
            providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        SearchControlHandler,
        { provide: SitnaApiService, useValue: mockSitnaApi },
        { provide: AppConfigService, useValue: mockAppConfig },
        { provide: TranslateService, useValue: { instant: (key: string) => key } },
        { provide: SitnaCapabilitiesInterceptor, useValue: { ensurePatched: jest.fn() } }
      ]
    });

    handler = TestBed.inject(SearchControlHandler);

    _mockAppCfg = {
      application: {
        id: 1,
        title: 'Test App',
        type: 'test',
        theme: 'default',
        srs: 'EPSG:25831',
        initialExtent: [0, 0, 100, 100]
      },
      backgrounds: [],
      groups: [],
      layers: [],
      services: [],
      tasks: [],
      trees: []
    };
  });

  it('should be created', () => {
    expect(handler).toBeTruthy();
  });

  describe('controlIdentifier', () => {
    it('should have correct control type', () => {
      expect(handler.controlIdentifier).toBe('sitna.search');
    });
  });

  describe('requiredPatches', () => {
    it('should have no patches (native control)', () => {
      expect(handler.requiredPatches).toBeUndefined();
    });
  });

  describe('buildConfiguration()', () => {
    it('should return configuration with default div', () => {
      const task: AppTasks = {
        'ui-control': 'sitna.search',
        parameters: {}
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config).toEqual({ div: 'tc-slot-search' });
    });

    it('should merge search-specific parameters', () => {
      const task: AppTasks = {
        'ui-control': 'sitna.search',
        parameters: {
          searchUrl: 'https://api.example.com/search',
          searchFields: ['name', 'description'],
          minLength: 3
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config).toEqual({
        div: 'tc-slot-search',
        searchUrl: 'https://api.example.com/search',
        searchFields: ['name', 'description'],
        minLength: 3
      });
    });

    it('should allow parameters to override div', () => {
      const task: AppTasks = {
        'ui-control': 'sitna.search',
        parameters: {
          div: 'custom-search'
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config?.div).toBe('custom-search');
    });
  });

  describe('buildConfiguration() over the shipped default', () => {
    const shippedDefault = {
      div: 'tc-slot-search',
      coordinates: true,
      ignGeocoder: true,
      municipality: false,
      town: false,
      street: false,
      postalAddress: false,
      cadastralParcel: false
    };
    const build = (parameters: Record<string, unknown>) =>
      handler.buildConfiguration({ 'ui-control': 'sitna.search', parameters } as any, {} as any)!;

    beforeEach(() => mockAppConfig.getControlDefault.mockReturnValue(shippedDefault));

    it('a task with no options gets coordinates, the IDENA types off and the IGN type, without ignGeocoder', () => {
      const { customSearchTypes, ...options } = build({});

      expect(options).toEqual({
        div: 'tc-slot-search',
        coordinates: true,
        municipality: false,
        town: false,
        street: false,
        postalAddress: false,
        cadastralParcel: false
      });
      expect(customSearchTypes).toHaveLength(1);
      expect(customSearchTypes[0].suggestionListHeader()).toEqual({ labelKey: 'map.search.ign.header', colorSource: '#c60b1e' });
      expect(typeof customSearchTypes[0].searchFunction).toBe('function');
      expect(typeof customSearchTypes[0].queryFactory).toBe('function');
    });

    it('keeps the default coordinates and IGN type when the task stores only custom types, and puts the IGN type last', () => {
      const config = build({ customSearchTypes: [{ featureType: ['parcel'], parserPattern: '^P[0-9]+$' }] });

      expect(config['coordinates']).toBe(true);
      expect(config['customSearchTypes']).toHaveLength(2);
      const [custom, ign] = config['customSearchTypes'];
      expect(custom).not.toHaveProperty('parserPattern');
      expect(custom.parser(' p12 ')).toEqual(['P12']);
      expect(custom.parser('gava')).toBeNull();
      expect(typeof ign.searchFunction).toBe('function');
    });

    it('leaves the IGN type out when the task sets ignGeocoder false', () => {
      const config = build({ ignGeocoder: false });

      expect(config).not.toHaveProperty('customSearchTypes');
      expect(config).not.toHaveProperty('ignGeocoder');
      expect(config['coordinates']).toBe(true);
    });

    it('lets a task option replace a default key whole', () => {
      const municipality = { url: 'https://example.org/wfs', featureType: ['municipis'] };
      expect(build({ municipality })['municipality']).toBe(municipality);
    });

    it('does not change the shipped default object', () => {
      build({ customSearchTypes: [{ parserPattern: '^A$' }] });
      expect(shippedDefault).toHaveProperty('ignGeocoder', true);
      expect(shippedDefault).not.toHaveProperty('customSearchTypes');
    });
  });

  describe('buildConfiguration() with search types on layers', () => {
    const context = {
      layers: [
        { id: 'layer/7', title: 'Places', layers: ['app:places'], service: 'service/3', geometryName: 'geom' },
        { id: 'layer/8', title: 'Parcels', layers: ['parcels'], service: 'service/4' },
        { id: 'layer/9', title: 'Ortho', layers: ['ortho'], service: 'service/5' },
        {
          id: 'layer/10',
          title: 'Private',
          layers: ['app:private'],
          service: 'service/6',
          url: 'http://localhost/middleware/proxy/1/2/WFS/6/10'
        }
      ],
      services: [
        { id: 'service/3', url: 'https://wfs.example.org/wfs', type: 'WFS', parameters: { VERSION: '1.1.0' } },
        { id: 'service/4', url: 'https://other.example.org/wfs', type: 'wfs', parameters: {} },
        { id: 'service/5', url: 'https://wms.example.org/wms', type: 'WMS', parameters: {} },
        {
          id: 'service/6',
          url: 'http://localhost/middleware/proxy/1/2/WFS/6',
          type: 'WFS',
          parameters: { VERSION: '1.1.0' }
        }
      ]
    } as unknown as AppCfg;
    const build = (parameters: Record<string, unknown>) =>
      handler.buildConfiguration({ 'ui-control': 'sitna.search', parameters } as AppTasks, context);

    it('a named type reads its WFS address, type name, version and geometry from the layer', () => {
      const config = build({ placeName: { layer: 'layer/7', outputProperties: ['nom'] } });

      expect(config?.['placeName']).toEqual({
        outputFormat: 'JSON',
        outputProperties: ['nom'],
        url: 'https://wfs.example.org/wfs',
        featurePrefix: '',
        featureType: 'app:places',
        version: '1.1.0',
        geometryName: 'geom'
      });
    });

    it('a custom type on a layer keeps its parser and leaves out what the layer does not give', () => {
      const config = build({ customSearchTypes: [{ layer: 'layer/8', parserPattern: '^[0-9]+$' }], ignGeocoder: false });
      const [type] = config?.['customSearchTypes'] as Array<Record<string, unknown>>;

      expect(type).toEqual({
        outputFormat: 'JSON',
        url: 'https://other.example.org/wfs',
        featurePrefix: '',
        featureType: 'parcels',
        parser: expect.any(Function)
      });
    });

    it('a type on a proxied layer searches its layer route, in a version other than 1.1.0', () => {
      const config = build({ placeName: { layer: 'layer/10' } });

      expect(config?.['placeName']).toEqual({
        outputFormat: 'JSON',
        url: 'http://localhost/middleware/proxy/1/2/WFS/6/10',
        featurePrefix: '',
        featureType: 'app:private',
        version: '2.0.0'
      });
    });

    it('turns a named type off and drops a custom type when the layer is missing or not on a WFS', () => {
      const config = build({
        street: { layer: 'layer/99' },
        town: { layer: 'layer/9' },
        customSearchTypes: [{ layer: 'layer/99', parserPattern: '^a' }],
        ignGeocoder: false
      });

      expect(config?.['street']).toBe(false);
      expect(config?.['town']).toBe(false);
      expect(config).not.toHaveProperty('customSearchTypes');
    });
  });

  describe('loadPatches()', () => {
    it('restores Map.trigger and guard marker on cleanup', async () => {
      const trigger = jest.fn();
      const mapProto = { trigger } as {
        trigger: jest.Mock;
        __sitmunFeaturesAddPatched?: boolean;
      };
      const mockTC = {
        control: { Search: {} },
        Map: { prototype: mapProto },
        Consts: { event: { FEATURESADD: 'featuresadd' } }
      };
      mockSitnaApi.getTC.mockReturnValue(mockTC as any);

      await handler.loadPatches(_mockAppCfg);

      expect(mapProto.trigger).not.toBe(trigger);
      expect(mapProto.__sitmunFeaturesAddPatched).toBe(true);

      handler.cleanup();

      expect(mapProto.trigger).toBe(trigger);
      expect(mapProto.__sitmunFeaturesAddPatched).toBeUndefined();
    });
  });

  describe('Integration', () => {
    it('should handle full native search workflow', () => {
      const task: AppTasks = {
        'ui-control': 'sitna.search',
        parameters: {
          searchUrl: 'https://api.example.com/search',
          minLength: 3
        }
      } as any;
      const context: AppCfg = {} as any;

      // Build config
      const config = handler.buildConfiguration(task, context);

      expect(config).toBeDefined();
      expect(config?.div).toBe('tc-slot-search');
      expect(config?.searchUrl).toBe('https://api.example.com/search');
      expect(config?.minLength).toBe(3);
    });
  });
});
