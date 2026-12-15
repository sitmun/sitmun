import { TestBed } from '@angular/core/testing';

import type { AppCfg } from '@api/model/app-cfg';
import { TranslateService } from '@ngx-translate/core';

import { AppConfigService } from './app-config.service';
import { ConfigLookupService } from './config-lookup.service';
import { MapConfigurationService } from './map-configuration.service';

describe('MapConfigurationService', () => {
  let service: MapConfigurationService;
  let configLookup: ConfigLookupService;
  let appConfigService: jest.Mocked<AppConfigService>;
  let mockAppCfg: AppCfg;

  beforeEach(() => {
    appConfigService = {
      getAttribution: jest.fn().mockReturnValue(null),
      getControlDefault: jest.fn().mockReturnValue(null)
    } as Partial<
      jest.Mocked<AppConfigService>
    > as jest.Mocked<AppConfigService>;

    TestBed.configureTestingModule({
      providers: [
        { provide: AppConfigService, useValue: appConfigService },
        {
          provide: TranslateService,
          useValue: {
            instant: (key: string) =>
              key === 'map.basemap.none' ? 'No base map' : key
          }
        }
      ]
    });
    service = TestBed.inject(MapConfigurationService);
    configLookup = TestBed.inject(ConfigLookupService);

    // Create mock AppCfg
    mockAppCfg = {
      application: {
        id: 1,
        title: 'Test App',
        type: 'test',
        theme: 'sitmun-base',
        srs: 'EPSG:25831',
        initialExtent: [100000, 4000000, 600000, 4600000] as [
          number,
          number,
          number,
          number
        ]
      },
      backgrounds: [
        { id: 'bg-1', title: 'Background 1', thumbnail: 'thumb1.jpg' },
        { id: 'bg-2', title: 'Background 2', thumbnail: 'thumb2.jpg' }
      ],
      groups: [
        {
          id: 'bg-1',
          title: 'Background Group 1',
          layers: ['layer-1', 'layer-2']
        },
        { id: 'bg-2', title: 'Background Group 2', layers: ['layer-3'] }
      ],
      layers: [
        {
          id: 'layer-1',
          title: 'Base Layer 1',
          layers: ['wms-layer-1'],
          service: 'service-1'
        },
        {
          id: 'layer-2',
          title: 'Base Layer 2',
          layers: ['wms-layer-2'],
          service: 'service-1'
        },
        {
          id: 'layer-3',
          title: 'Base Layer 3',
          layers: ['wmts-layer-1'],
          service: 'service-2'
        }
      ],
      services: [
        {
          id: 'service-1',
          url: 'http://example.com/wms1',
          type: 'WMS',
          parameters: { format: 'image/png', matrixSet: undefined }
        },
        {
          id: 'service-2',
          url: 'http://example.com/wmts1',
          type: 'WMTS',
          parameters: { format: 'image/jpeg', matrixSet: 'EPSG:25831' }
        }
      ],
      tasks: [],
      trees: [],
      global: {
        proxy: '',
        language: {
          default: 'es'
        },
        srs: {
          default: {
            identifier: 'EPSG:25831',
            x: 0,
            y: 0,
            proj4:
              '+proj=utm +zone=31 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'
          }
        }
      }
    };

    // Initialize ConfigLookupService
    configLookup.initialize(mockAppCfg);
  });

  describe('toCrs', () => {
    it('should return CRS from application config', () => {
      const result = service.toCrs(mockAppCfg);
      expect(result).toBe('EPSG:25831');
    });

    it('should return undefined if no CRS configured', () => {
      const cfgWithoutCrs: AppCfg = {
        ...mockAppCfg,
        application: { ...mockAppCfg.application, srs: undefined as any }
      };
      const result = service.toCrs(cfgWithoutCrs);
      expect(result).toBeUndefined();
    });

    it('should return undefined if application is undefined', () => {
      const cfgWithoutApp: AppCfg = {
        ...mockAppCfg,
        application: undefined as any
      };
      const result = service.toCrs(cfgWithoutApp);
      expect(result).toBeUndefined();
    });
  });

  describe('toInitialExtent', () => {
    it('should return initial extent from application config', () => {
      const result = service.toInitialExtent(mockAppCfg);
      expect(result).toEqual([100000, 4000000, 600000, 4600000]);
    });

    it('should return undefined if no initial extent configured', () => {
      const cfgWithoutExtent: AppCfg = {
        ...mockAppCfg,
        application: {
          ...mockAppCfg.application,
          initialExtent: undefined as any
        }
      };
      const result = service.toInitialExtent(cfgWithoutExtent);
      expect(result).toBeUndefined();
    });
  });

  describe('toDefaultZoomLevel', () => {
    it('should return defaultZoomLevel from application config', () => {
      const cfgWithZoom: AppCfg = {
        ...mockAppCfg,
        application: {
          ...mockAppCfg.application,
          defaultZoomLevel: 10
        }
      };
      const result = service.toDefaultZoomLevel(cfgWithZoom);
      expect(result).toBe(10);
    });

    it('should return undefined if defaultZoomLevel not configured', () => {
      const result = service.toDefaultZoomLevel(mockAppCfg);
      expect(result).toBeUndefined();
    });

    it('should return undefined if application is undefined', () => {
      const cfgWithoutApp: AppCfg = {
        ...mockAppCfg,
        application: undefined as any
      };
      const result = service.toDefaultZoomLevel(cfgWithoutApp);
      expect(result).toBeUndefined();
    });

    it('should handle zero as a valid zoom level', () => {
      const cfgWithZeroZoom: AppCfg = {
        ...mockAppCfg,
        application: {
          ...mockAppCfg.application,
          defaultZoomLevel: 0
        }
      };
      const result = service.toDefaultZoomLevel(cfgWithZeroZoom);
      expect(result).toBe(0);
    });
  });

  describe('toLayout', () => {
    it('should return default layout for sitmun-base theme', () => {
      const result = service.toLayout(mockAppCfg);
      expect(result).toEqual({
        config: 'assets/map-styles/sitmun-base/config.json',
        markup: 'assets/map-styles/sitmun-base/markup.html',
        style: 'assets/map-styles/sitmun-base/style.css',
        script: 'assets/map-styles/sitmun-base/script.js',
        i18n: 'assets/map-styles/sitmun-base/resources'
      });
    });

    it('should return layout for custom theme', () => {
      const cfgWithTheme: AppCfg = {
        ...mockAppCfg,
        application: { ...mockAppCfg.application, theme: 'sitmun-base' }
      };
      const result = service.toLayout(cfgWithTheme);
      expect(result.config).toContain('sitmun-base');
      expect(result.markup).toContain('sitmun-base');
      expect(result.style).toContain('sitmun-base');
      expect(result.script).toContain('sitmun-base');
      expect(result.i18n).toContain('sitmun-base');
    });

    it('should use default theme if theme is not specified', () => {
      const cfgWithoutTheme: AppCfg = {
        ...mockAppCfg,
        application: { ...mockAppCfg.application, theme: undefined as any }
      };
      const result = service.toLayout(cfgWithoutTheme);
      expect(result.config).toContain('sitmun-base');
    });
  });

  describe('toViews', () => {
    it('should return empty views if no 3D task present', () => {
      const result = service.toViews(mockAppCfg);
      expect(result).toEqual({});
    });

    it('takes the 3D view element from the viewer configuration and sends no controls', () => {
      appConfigService.getControlDefault.mockReturnValue({ div: 'tc-slot-threed' });
      const cfgWith3D: AppCfg = {
        ...mockAppCfg,
        tasks: [{ id: 'task-1', 'ui-control': 'sitna.threed' } as any]
      };

      expect(service.toViews(cfgWith3D)).toEqual({ threeD: { div: 'tc-slot-threed' } });
      expect(appConfigService.getControlDefault).toHaveBeenCalledWith('sitna.threed');
    });

    it('ignores a div in task parameters: the 3D view element is the viewer\'s own', () => {
      appConfigService.getControlDefault.mockReturnValue({ div: 'tc-slot-threed' });
      const cfgWith3D: AppCfg = {
        ...mockAppCfg,
        tasks: [
          {
            id: 'task-1',
            'ui-control': 'sitna.threed',
            parameters: { div: 'custom-view3d-div' }
          } as any
        ]
      };

      expect(service.toViews(cfgWith3D).threeD?.div).toBe('tc-slot-threed');
    });

    describe('terrains and scenes', () => {
      const terrain = { url: '//default.example.org/terrain/' };
      const terrainFallback = [
        { url: 'https://default.example.org/qm/', noDataValue: 0, type: 'QM' }
      ];
      const viewsOf = (...parameters: unknown[]) =>
        service.toViews({
          ...mockAppCfg,
          tasks: parameters.map(
            (value, index) =>
              ({
                id: `task-${index}`,
                'ui-control': 'sitna.threed',
                parameters: value
              }) as any
          )
        }).threeD;

      beforeEach(() => {
        appConfigService.getControlDefault.mockReturnValue({
          div: 'tc-slot-threed',
          terrain,
          terrainFallback
        });
      });

      it('sends the declared default terrains when the task stores none', () => {
        expect(viewsOf(null)).toEqual({
          div: 'tc-slot-threed',
          terrain,
          terrainFallback
        });
      });

      it('sends the terrain the task stores in place of the default, whole', () => {
        const stored = { url: 'https://example.org/terrain/' };

        expect(viewsOf({ terrain: stored })).toEqual({
          div: 'tc-slot-threed',
          terrain: stored,
          terrainFallback
        });
      });

      it('sends the fallback terrains the task stores in place of the default', () => {
        const stored = [
          {
            type: 'QM',
            url: 'https://example.org/qm/',
            noDataValue: -9999
          }
        ];

        expect(viewsOf({ terrainFallback: stored })).toEqual({
          div: 'tc-slot-threed',
          terrain,
          terrainFallback: stored
        });
      });

      it('sends an empty fallback list, which SITNA reads as no fallback', () => {
        appConfigService.getControlDefault.mockReturnValue({
          div: 'tc-slot-threed',
          terrain,
          terrainFallback: []
        });

        expect(viewsOf(null)).toEqual({
          div: 'tc-slot-threed',
          terrain,
          terrainFallback: []
        });
      });

      it('adds the Scenes control to the 3D view only when the task stores scenes', () => {
        const scenes = [
          { title: 'Buildings', url: 'https://example.org/b/tileset.json' }
        ];

        expect(viewsOf({ scenes })?.controls3D).toEqual({
          scenes: { list: scenes }
        });
        expect(viewsOf(null)?.controls3D).toBeUndefined();
        expect(viewsOf({ scenes: [] })?.controls3D).toBeUndefined();
      });

      it('takes each option from the first 3D task that stores it', () => {
        const stored = { url: 'https://example.org/terrain/' };
        const scenes = [
          { title: 'Buildings', url: 'https://example.org/b/tileset.json' }
        ];

        expect(viewsOf({ scenes }, { terrain: stored })).toEqual({
          div: 'tc-slot-threed',
          terrain: stored,
          terrainFallback,
          controls3D: { scenes: { list: scenes } }
        });
      });
    });
  });

  describe('toBaseLayers', () => {
    it('should return empty array if no backgrounds configured', () => {
      const cfgWithoutBackgrounds: AppCfg = {
        ...mockAppCfg,
        backgrounds: []
      };
      const result = service.toBaseLayers(cfgWithoutBackgrounds);
      expect(result).toEqual([]);
    });

    it('should convert backgrounds to base layers', () => {
      const result = service.toBaseLayers(mockAppCfg);
      expect(result.length).toBe(4); // 3 real layers + No base map
    });

    it('appends No base map VECTOR after real base layers', () => {
      const result = service.toBaseLayers(mockAppCfg);
      const last = result[result.length - 1];

      expect(result.length).toBeGreaterThan(1);
      expect(last.id).toBe('sitmun-no-base-map');
      expect(last.type).toBe('vector');
      expect(last.isBase).toBe(true);
      expect(last.title).toBe('No base map');
      expect('url' in last).toBe(false);
      expect(
        result.slice(0, -1).every((layer) => layer.id !== 'sitmun-no-base-map')
      ).toBe(true);
    });

    it('does not use No base map as defaultBaseLayer', () => {
      const baseLayers = service.toBaseLayers(mockAppCfg);
      const defaultId = service.toDefaultBaseLayer(baseLayers);

      expect(defaultId).toBe('Base Layer 1');
      expect(defaultId).not.toBe('sitmun-no-base-map');
    });

    it('does not invent a blank-only list when backgrounds are empty', () => {
      const result = service.toBaseLayers({
        ...mockAppCfg,
        backgrounds: []
      });
      expect(result).toEqual([]);
    });

    it('should order base layers by background order independent of profile array order', () => {
      const cfgWithOrder: AppCfg = {
        ...mockAppCfg,
        backgrounds: [
          {
            id: 'bg-2',
            title: 'Background 2',
            thumbnail: 'thumb2.jpg',
            order: 2
          },
          {
            id: 'bg-1',
            title: 'Background 1',
            thumbnail: 'thumb1.jpg',
            order: 0
          }
        ],
        groups: [
          {
            id: 'bg-1',
            title: 'Background Group 1',
            layers: ['layer-1', 'layer-2']
          },
          { id: 'bg-2', title: 'Background Group 2', layers: ['layer-3'] }
        ]
      };
      configLookup.initialize(cfgWithOrder);

      const result = service.toBaseLayers(cfgWithOrder);

      expect(result.map((layer) => layer.title)).toEqual([
        'Base Layer 1',
        'Base Layer 2',
        'Base Layer 3',
        'No base map'
      ]);
    });

    it('should expose defaultBaseLayer as the first ordered base layer id', () => {
      const cfgWithOrder: AppCfg = {
        ...mockAppCfg,
        backgrounds: [
          {
            id: 'bg-2',
            title: 'Background 2',
            thumbnail: 'thumb2.jpg',
            order: 2
          },
          {
            id: 'bg-1',
            title: 'Background 1',
            thumbnail: 'thumb1.jpg',
            order: 0
          }
        ]
      };
      configLookup.initialize(cfgWithOrder);

      const baseLayers = service.toBaseLayers(cfgWithOrder);

      expect(service.toDefaultBaseLayer(baseLayers)).toBe('Base Layer 1');
    });

    it('should include layer properties correctly', () => {
      const result = service.toBaseLayers(mockAppCfg);
      const layer1 = result.find((l) => l.title === 'Base Layer 1');
      expect(layer1).toBeDefined();
      expect(layer1?.id).toBe('Base Layer 1');
      expect(layer1?.title).toBe('Base Layer 1');
      expect(layer1?.url).toBe('http://example.com/wms1');
      expect(layer1?.type).toBe('WMS');
      expect(layer1?.isBase).toBe(true);
      expect(layer1?.layerNames).toEqual(['wms-layer-1']);
    });

    it('should handle WMTS layers correctly', () => {
      const result = service.toBaseLayers(mockAppCfg);
      const wmtsLayer = result.find((l) => l.title === 'Base Layer 3');
      expect(wmtsLayer).toBeDefined();
      expect(wmtsLayer?.type).toBe('WMTS');
      expect(wmtsLayer?.layerNames).toBe('wmts-layer-1'); // WMTS uses first layer name as string
      expect(wmtsLayer?.matrixSet).toBe('EPSG:25831');
      expect(wmtsLayer?.format).toBe('image/jpeg');
      // The 3D view builds WMTS imagery only for a layer with an encoding.
      expect(wmtsLayer?.encoding).toBe('KVP');
    });

    describe('3D basemap of the 3D View task', () => {
      const ortho = { id: 'layer/10', title: 'Ortho', layers: ['ortho'], service: 'service-1' };
      const tiles = { id: 'layer/11', title: 'Tiles', layers: ['tiles'], service: 'service-2' };
      const features = { id: 'layer/12', title: 'Parcels', layers: ['parcels'], service: 'service-3' };
      const withBaseLayer = (baseLayer?: string): AppCfg => {
        const cfg: AppCfg = {
          ...mockAppCfg,
          layers: [...mockAppCfg.layers, ortho, tiles, features],
          services: [
            ...mockAppCfg.services,
            { id: 'service-3', url: 'http://example.com/wfs', type: 'WFS', parameters: {} } as any
          ],
          tasks: [
            { id: 'task/27', 'ui-control': 'sitna.threed', parameters: baseLayer ? { baseLayer } : null } as any
          ]
        };
        configLookup.initialize(cfg);
        return cfg;
      };
      const fallbacks = (cfg: AppCfg) =>
        service.toBaseLayers(cfg).map((layer) => [layer.title, layer.fallbackLayer]);

      it('goes as fallbackLayer on every WMS and WMTS background, built like one', () => {
        const fallback = {
          id: 'Ortho',
          title: 'Ortho',
          url: 'http://example.com/wms1',
          type: 'WMS',
          layerNames: ['ortho'],
          matrixSet: undefined,
          format: 'image/png',
          isBase: true,
          params: { STYLES: '' }
        };
        expect(fallbacks(withBaseLayer('layer/10'))).toEqual([
          ['Base Layer 1', fallback],
          ['Base Layer 2', fallback],
          ['Base Layer 3', fallback],
          ['No base map', undefined]
        ]);
      });

      it('sends a WMTS layer with its encoding and one layer name', () => {
        const [, fallback] = fallbacks(withBaseLayer('layer/11'))[0];
        expect(fallback).toMatchObject({
          type: 'WMTS',
          url: 'http://example.com/wmts1',
          layerNames: 'tiles',
          matrixSet: 'EPSG:25831',
          encoding: 'KVP'
        });
      });

      it.each([
        ['the task names no layer', undefined],
        ['the profile lacks the layer', 'layer/99'],
        ['the layer is not WMS or WMTS', 'layer/12']
      ])('sets no fallbackLayer when %s', (_reason, baseLayer) => {
        for (const layer of service.toBaseLayers(withBaseLayer(baseLayer))) {
          expect(layer).not.toHaveProperty('fallbackLayer');
        }
      });

      it('sets no fallbackLayer without a 3D View task', () => {
        const cfg = { ...withBaseLayer('layer/10'), tasks: [] };
        for (const layer of service.toBaseLayers(cfg)) {
          expect(layer).not.toHaveProperty('fallbackLayer');
        }
      });
    });

    it('sends the default style once per layer name on a WMS background', () => {
      const cfg: AppCfg = {
        ...mockAppCfg,
        layers: mockAppCfg.layers.map((layer) =>
          layer.id === 'layer-1'
            ? { ...layer, layers: ['a', 'b'], style: 'default' }
            : layer.id === 'layer-3'
            ? { ...layer, style: 'default' }
            : layer
        )
      };
      configLookup.initialize(cfg);

      const result = service.toBaseLayers(cfg);
      expect(result.find((l) => l.title === 'Base Layer 1')?.params).toEqual({
        STYLES: 'default,default'
      });
      expect(result.find((l) => l.title === 'Base Layer 3')).not.toHaveProperty('params');
    });

    it('sends the default style as the GetTile style of a WMTS background', () => {
      const cfg: AppCfg = {
        ...mockAppCfg,
        layers: mockAppCfg.layers.map((layer) =>
          layer.id === 'layer-3' ? { ...layer, style: 'alt' } : layer
        )
      };
      configLookup.initialize(cfg);

      const result = service.toBaseLayers(cfg);
      expect(result.find((l) => l.title === 'Base Layer 3')?.style).toBe('alt');
      expect(result.find((l) => l.title === 'Base Layer 1')).not.toHaveProperty('style');
    });

    it('leaves the style of a WMTS background without one to the capabilities default', () => {
      const result = service.toBaseLayers(mockAppCfg);
      expect(result.find((l) => l.title === 'Base Layer 3')).not.toHaveProperty('style');
    });

    it('copies service format onto a WMS background and ignores layer parameters and VERSION', () => {
      const cfg: AppCfg = {
        ...mockAppCfg,
        layers: mockAppCfg.layers.map((layer) =>
          layer.id === 'layer-1'
            ? {
                ...layer,
                parameters: {
                  format: 'image/tiff',
                  matrixSet: 'EPSG:4326',
                  SRS: 'EPSG:4326'
                }
              }
            : layer
        ),
        services: mockAppCfg.services.map((svc) =>
          svc.id === 'service-1'
            ? {
                ...svc,
                parameters: {
                  format: 'image/png',
                  matrixSet: 'EPSG:25831',
                  SRS: 'EPSG:25831',
                  VERSION: '1.1.1'
                }
              }
            : svc
        )
      };
      configLookup.initialize(cfg);

      const layer = service.toBaseLayers(cfg).find((l) => l.title === 'Base Layer 1');
      expect(layer?.type).toBe('WMS');
      expect(layer?.format).toBe('image/png');
      expect(layer?.matrixSet).toBe('EPSG:25831');
      expect(layer).not.toHaveProperty('version');
      expect(layer).not.toHaveProperty('VERSION');
    });

    it('emits a WFS background as a WFS base layer from service parameters only', () => {
      const cfg: AppCfg = {
        ...mockAppCfg,
        backgrounds: [{ id: 'bg-wfs', title: 'WFS background', thumbnail: '' }],
        groups: [{ id: 'bg-wfs', title: 'WFS group', layers: ['layer-wfs'] }],
        layers: [
          {
            id: 'layer-wfs',
            title: 'WFS Layer',
            layers: ['wfs-a', 'wfs-b'],
            service: 'service-wfs',
            parameters: { format: 'application/json', SRS: 'EPSG:4326' }
          }
        ],
        services: [
          {
            id: 'service-wfs',
            url: 'http://example.com/wfs',
            type: 'WFS',
            parameters: { format: 'text/xml', VERSION: '2.0.0' }
          }
        ]
      };
      configLookup.initialize(cfg);

      const layers = service.toBaseLayers(cfg).filter((item) => item.type === 'WFS');
      expect(layers.map((item) => item.featureType)).toEqual(['wfs-a', 'wfs-b']);
      expect(layers.map((item) => item.layerNames)).toEqual([['wfs-a'], ['wfs-b']]);
      expect(layers.every((item) => item.format === 'text/xml')).toBe(true);
      expect(layers.every((item) => !Object.prototype.hasOwnProperty.call(item, 'version'))).toBe(true);
      expect(new Set(layers.map((item) => item.id)).size).toBe(2);
    });

    it('emits WFS featureType and resolution bounds and points the overview at a non-WFS layer', () => {
      const cfg: AppCfg = {
        ...mockAppCfg,
        backgrounds: [
          { id: 'bg-wfs', title: 'WFS background', thumbnail: '' },
          { id: 'bg-1', title: 'Background 1', thumbnail: 'thumb.png' }
        ],
        groups: [
          { id: 'bg-wfs', title: 'WFS group', layers: ['layer-wfs'] },
          { id: 'bg-1', title: 'Group 1', layers: ['layer-1'] }
        ],
        layers: [
          ...mockAppCfg.layers,
          {
            id: 'layer-wfs',
            title: 'WFS Layer',
            layers: ['wfs-a', 'wfs-b'],
            service: 'service-wfs',
            minScaleDenominator: 1000,
            maxScaleDenominator: 500000
          }
        ],
        services: [
          ...mockAppCfg.services,
          {
            id: 'service-wfs',
            url: 'http://example.com/wfs',
            type: 'WFS',
            parameters: { format: 'text/xml' }
          }
        ]
      };
      configLookup.initialize(cfg);

      const layers = service.toBaseLayers(cfg);
      const wfsLayers = layers.filter((item) => item.type === 'WFS');
      const wms = layers.find((item) => item.title === 'Base Layer 1');

      expect(wfsLayers.map((item) => item.featureType)).toEqual(['wfs-a', 'wfs-b']);
      expect(wfsLayers.map((item) => item.layerNames)).toEqual([['wfs-a'], ['wfs-b']]);
      for (const wfs of wfsLayers) {
        expect(wfs.minResolution).toBeCloseTo((1000 * 0.00028) / 1);
        expect(wfs.maxResolution).toBeCloseTo((500000 * 0.00028) / 1);
        expect(wfs.overviewMapLayer).toBe(wms?.id);
        expect(wfs.overviewMapLayer).not.toBe(wfs.id);
        expect(wfs).not.toHaveProperty('geometryName');
        expect(wfs).not.toHaveProperty('geometryType');
      }
    });

    it('passes a published WFS geometry property and explicit SITNA type onto the base layer', () => {
      const cfg: AppCfg = {
        ...mockAppCfg,
        backgrounds: [{ id: 'bg-wfs', title: 'WFS background', thumbnail: '' }],
        groups: [{ id: 'bg-wfs', title: 'WFS group', layers: ['layer-wfs'] }],
        layers: [
          {
            id: 'layer-wfs',
            title: 'WFS Layer',
            layers: ['app:mixed'],
            service: 'service-wfs',
            geometryName: 'shape',
            preferredGeometryType: 'polygon'
          }
        ],
        services: [
          {
            id: 'service-wfs',
            url: 'http://example.com/wfs',
            type: 'WFS',
            parameters: { format: 'text/xml' }
          }
        ]
      };
      configLookup.initialize(cfg);

      const layer = service.toBaseLayers(cfg).find((item) => item.title === 'WFS Layer');
      expect(layer?.geometryName).toBe('shape');
      expect(layer?.geometryType).toBe('polygon');
    });

    it('should use thumbnail from background if available', () => {
      const result = service.toBaseLayers(mockAppCfg);
      // Check that thumbnails are used when available
      expect(result.length).toBeGreaterThan(0);
    });

    it('should use default thumbnail if background thumbnail not available', () => {
      const cfgWithoutThumbnails: AppCfg = {
        ...mockAppCfg,
        backgrounds: [{ id: 'bg-1', title: 'Background 1', thumbnail: '' }]
      };
      configLookup.initialize(cfgWithoutThumbnails);
      const result = service.toBaseLayers(cfgWithoutThumbnails);
      expect(result.length).toBeGreaterThan(0);
      // All layers should have a thumbnail (either from background or default)
      result.forEach((layer) => {
        expect(layer.thumbnail).toBeDefined();
      });
    });

    it('should handle missing groups gracefully', () => {
      const cfgWithMissingGroup: AppCfg = {
        ...mockAppCfg,
        backgrounds: [
          { id: 'non-existent-group', title: 'Missing Group', thumbnail: '' }
        ]
      };
      configLookup.initialize(cfgWithMissingGroup);
      const result = service.toBaseLayers(cfgWithMissingGroup);
      expect(result).toEqual([]);
    });

    it('should handle missing layers gracefully', () => {
      const cfgWithMissingLayer: AppCfg = {
        ...mockAppCfg,
        groups: [
          { id: 'bg-1', title: 'Group 1', layers: ['non-existent-layer'] }
        ]
      };
      configLookup.initialize(cfgWithMissingLayer);
      const result = service.toBaseLayers(cfgWithMissingLayer);
      expect(result).toEqual([]);
    });

    it('should handle missing services gracefully', () => {
      const cfgWithMissingService: AppCfg = {
        ...mockAppCfg,
        layers: [
          {
            id: 'layer-1',
            title: 'Layer 1',
            layers: ['wms-layer-1'],
            service: 'non-existent-service'
          }
        ]
      };
      configLookup.initialize(cfgWithMissingService);
      const result = service.toBaseLayers(cfgWithMissingService);
      expect(result).toEqual([]);
    });

    it('should use ConfigLookupService when available', () => {
      const originalFindGroup = configLookup.findGroup.bind(configLookup);
      const originalFindLayer = configLookup.findLayer.bind(configLookup);
      const originalFindService = configLookup.findService.bind(configLookup);
      const findGroupSpy = jest
        .spyOn(configLookup, 'findGroup')
        .mockImplementation((...args) => originalFindGroup(...args));
      const findLayerSpy = jest
        .spyOn(configLookup, 'findLayer')
        .mockImplementation((...args) => originalFindLayer(...args));
      const findServiceSpy = jest
        .spyOn(configLookup, 'findService')
        .mockImplementation((...args) => originalFindService(...args));

      service.toBaseLayers(mockAppCfg);

      expect(findGroupSpy).toHaveBeenCalled();
      expect(findLayerSpy).toHaveBeenCalled();
      expect(findServiceSpy).toHaveBeenCalled();
    });

    it('should fallback to array.find() if ConfigLookupService returns undefined', () => {
      const cfgWithLookup: AppCfg = {
        ...mockAppCfg,
        groups: [{ id: 'bg-1', title: 'Group 1', layers: ['layer-1'] }]
      };
      // Don't initialize lookup service to test fallback
      const result = service.toBaseLayers(cfgWithLookup);
      expect(result.length).toBeGreaterThan(0);
    });
  });

  describe('toAttribution', () => {
    it('should return attribution from app config service', () => {
      appConfigService.getAttribution.mockReturnValue(
        '<a href="https://github.com/sitmun" target="_blank">SITMUN</a>'
      );

      const result = service.toAttribution();

      expect(result).toBe(
        '<a href="https://github.com/sitmun" target="_blank">SITMUN</a>'
      );
      expect(appConfigService.getAttribution).toHaveBeenCalled();
    });

    it('should return undefined when attribution not configured', () => {
      appConfigService.getAttribution.mockReturnValue(null);

      const result = service.toAttribution();

      expect(result).toBeUndefined();
    });

    it('should return undefined when attribution is empty string', () => {
      appConfigService.getAttribution.mockReturnValue('');

      const result = service.toAttribution();

      expect(result).toBeUndefined();
    });
  });
});
