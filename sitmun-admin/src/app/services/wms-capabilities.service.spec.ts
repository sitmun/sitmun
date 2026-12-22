import { TestBed } from '@angular/core/testing';

import { of } from 'rxjs';

import { CapabilitiesService } from '@app/domain';
import { LoggerService } from '@app/services/logger.service';
import { config } from '@config';

import { WMSCapabilitiesService } from './wms-capabilities.service';

describe('WMSCapabilitiesService', () => {
  let service: WMSCapabilitiesService;
  let capabilitiesService: jest.Mocked<Pick<CapabilitiesService, 'getInfo'>>;

  const originalDefaultLang = config.defaultLang;
  const originalLanguagesToUse = config.languagesToUse;

  const multilingualAbstract = [
    { 'xml:lang': 'ca-ES', content: 'Text catala' },
    { 'xml:lang': 'es-ES', content: 'Texto castellano' },
  ];

  const multilingualTitle = [
    { 'xml:lang': 'ca-ES', content: 'Titol catala' },
    { 'xml:lang': 'es-ES', content: 'Titulo castellano' },
  ];

  function mockCapabilitiesResponse(service: Record<string, unknown>) {
    capabilitiesService.getInfo.mockReturnValue(
      of({
        asJson: {
          WMS_Capabilities: {
            Service: service,
            Capability: { Layer: { CRS: ['EPSG:25831'] } },
          },
        },
      } as never)
    );
  }

  beforeEach(() => {
    config.languagesToUse = [
      { shortname: 'ca', name: 'Catala' } as never,
      { shortname: 'es', name: 'Castellano' } as never,
      { shortname: 'en', name: 'English' } as never,
      { shortname: 'oc-aranes', name: 'Aranes' } as never,
    ];

    capabilitiesService = {
      getInfo: jest.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        WMSCapabilitiesService,
        { provide: CapabilitiesService, useValue: capabilitiesService },
        {
          provide: LoggerService,
          useValue: { debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
        },
      ],
    });

    service = TestBed.inject(WMSCapabilitiesService);
  });

  afterEach(() => {
    config.defaultLang = originalDefaultLang;
    config.languagesToUse = originalLanguagesToUse;
    jest.restoreAllMocks();
  });

  describe('processWMSServiceMetadata multilingual Abstract', () => {
    beforeEach(() => {
      mockCapabilitiesResponse({
        Title: 'Plain title',
        Abstract: multilingualAbstract,
      });
    });

    it('case A: uses default-language match as main and other langs as translations', async () => {
      config.defaultLang = 'ca';

      const result = await service.processWMSServiceMetadata({
        url: 'https://example.org/wms',
        type: 'WMS',
      });

      expect(typeof result.abstract).toBe('string');
      expect(result.abstract).toBe('Text catala');
      expect(result.abstractTranslations.get('es')).toBe('Texto castellano');
      expect(result.abstractTranslations.has('ca')).toBe(false);
    });

    it('case B: uses first entry as main and fills its language translation row', async () => {
      config.defaultLang = 'en';

      const result = await service.processWMSServiceMetadata({
        url: 'https://example.org/wms',
        type: 'WMS',
      });

      expect(result.abstract).toBe('Text catala');
      expect(result.abstractTranslations.get('ca')).toBe('Text catala');
      expect(result.abstractTranslations.get('es')).toBe('Texto castellano');
    });

    it('case C: keeps plain string abstract without translations', async () => {
      mockCapabilitiesResponse({
        Title: 'Plain title',
        Abstract: 'Plain abstract',
      });

      const result = await service.processWMSServiceMetadata({
        url: 'https://example.org/wms',
        type: 'WMS',
      });

      expect(result.abstract).toBe('Plain abstract');
      expect(result.abstractTranslations.size).toBe(0);
    });

    it('accepts text from content, _, and #text keys', async () => {
      mockCapabilitiesResponse({
        Title: 'Plain title',
        Abstract: [
          { 'xml:lang': 'ca-ES', _: 'Text catala underscore' },
          { 'xml:lang': 'es-ES', '#text': 'Texto hash text' },
        ],
      });
      config.defaultLang = 'ca';

      const result = await service.processWMSServiceMetadata({
        url: 'https://example.org/wms',
        type: 'WMS',
      });

      expect(result.abstract).toBe('Text catala underscore');
      expect(result.abstractTranslations.get('es')).toBe('Texto hash text');
    });
  });

  describe('processWMSServiceMetadata multilingual Title', () => {
    it('parses title main text and titleTranslations', async () => {
      mockCapabilitiesResponse({
        Title: multilingualTitle,
        Abstract: 'Plain abstract',
      });
      config.defaultLang = 'ca';

      const result = await service.processWMSServiceMetadata({
        url: 'https://example.org/wms',
        type: 'WMS',
      });

      expect(typeof result.title).toBe('string');
      expect(result.title).toBe('Titol catala');
      expect(result.titleTranslations.get('es')).toBe('Titulo castellano');
    });
  });

  describe('language normalization', () => {
    it('maps ca-ES to configured ca without reducing oc-aranes to oc', async () => {
      mockCapabilitiesResponse({
        Title: 'Plain title',
        Abstract: [
          { 'xml:lang': 'oc-aranes-ES', content: 'Text aranes' },
          { 'xml:lang': 'ca-ES', content: 'Text catala' },
        ],
      });
      config.defaultLang = 'oc-aranes';

      const result = await service.processWMSServiceMetadata({
        url: 'https://example.org/wms',
        type: 'WMS',
      });

      expect(result.abstract).toBe('Text aranes');
      expect(result.abstractTranslations.get('ca')).toBe('Text catala');
      expect(result.abstractTranslations.has('oc-aranes')).toBe(false);
    });

    it('maps ISO 639-2 cat tag to configured ca and selects it as main', async () => {
      mockCapabilitiesResponse({
        Title: 'Plain title',
        Abstract: [
          { 'xml:lang': 'en', content: 'English abstract' },
          { 'xml:lang': 'es-ES', content: 'Spanish abstract' },
          { 'xml:lang': 'cat-ES', content: 'Catalan abstract' },
        ],
      });
      config.defaultLang = 'ca';

      const result = await service.processWMSServiceMetadata({
        url: 'https://example.org/wms',
        type: 'WMS',
      });

      expect(result.abstract).toBe('Catalan abstract');
      expect(result.abstractTranslations.get('en')).toBe('English abstract');
      expect(result.abstractTranslations.get('es')).toBe('Spanish abstract');
      expect(result.abstractTranslations.has('ca')).toBe(false);
    });
  });

  describe('coordinate systems of the service', () => {
    async function read(CRS: string | string[]): Promise<string[]> {
      capabilitiesService.getInfo.mockReturnValue(
        of({ asJson: { WMS_Capabilities: { Service: { Title: 'Any' }, Capability: { Layer: { CRS } } } } } as never)
      );
      return (await service.processWMSServiceMetadata({ url: 'https://example.org/wms', type: 'WMS' })).supportedSRS;
    }

    it('keeps a list that fits as the server sends it', async () => {
      expect(await read(['EPSG:25831', 'EPSG:4326'])).toEqual(['EPSG:25831', 'EPSG:4326']);
    });

    it('reads a single code', async () => {
      expect(await read('EPSG:25831')).toEqual(['EPSG:25831']);
    });

    it('cuts a longer list to the size of the column, the common codes first', async () => {
      const codes = [...Array.from({ length: 8000 }, (_, i) => `EPSG:${2000 + i}`), 'EPSG:25831', 'CRS:84'];

      const kept = await read(codes);

      expect(kept.join(',').length).toBeLessThanOrEqual(1000);
      expect(kept).toEqual(expect.arrayContaining(['CRS:84', 'EPSG:4326', 'EPSG:3857', 'EPSG:25831', 'EPSG:2000']));
      expect(new Set(kept).size).toBe(kept.length);
    });
  });

  describe('layer styles (#384)', () => {
    it('marks no style as default: WMS capabilities have no default marker (#502)', async () => {
      capabilitiesService.getInfo.mockReturnValue(
        of({
          asJson: {
            WMS_Capabilities: {
              Capability: {
                Layer: {
                  CRS: ['EPSG:25831'],
                  Layer: {
                    Name: 'AU.AdministrativeUnit',
                    Title: 'Unidades administrativas',
                    Style: [
                      { Name: 'default', Title: 'Default' },
                      { Name: 'border', Title: 'Border' },
                      { Name: 'label', Title: 'Label' },
                    ],
                  },
                },
              },
            },
          },
        } as never)
      );

      const result = await service.processWMSServiceCapabilities({ url: 'https://example.org/wms', type: 'WMS' });

      expect(result.styles.get('AU.AdministrativeUnit')?.map((style) => [style.name, style.defaultStyle])).toEqual([
        ['default', false],
        ['border', false],
        ['label', false],
      ]);
    });
    it('keeps title and abstract, and marks no style as default (#502)', async () => {
      capabilitiesService.getInfo.mockReturnValue(
        of({
          asJson: {
            WMS_Capabilities: {
              Capability: {
                Layer: {
                  CRS: ['EPSG:25831'],
                  Layer: {
                    Name: 'topografia',
                    Title: 'Topografia',
                    Style: [
                      { Name: 'border', Title: 'Border', Abstract: 'Outlines only' },
                      { Name: 'Default', Title: 'Full symbology', Abstract: 'Server default' },
                    ],
                  },
                },
              },
            },
          },
        } as never)
      );

      const result = await service.processWMSServiceCapabilities({ url: 'https://example.org/wms', type: 'WMS' });

      expect(result.styles.get('topografia')?.map(({ name, title, description, defaultStyle }) =>
        [name, title, description, defaultStyle])).toEqual([
        ['border', 'Border', 'Outlines only', false],
        ['Default', 'Full symbology', 'Server default', false],
      ]);
    });
  });

  describe('capabilities helper payload', () => {
    it('posts the form URL without appending GetCapabilities', async () => {
      mockCapabilitiesResponse({
        Title: 'Plain title',
        Abstract: 'Plain abstract',
      });

      await service.processWMSServiceMetadata({
        url: 'https://example.org/wms?map=/maps/demo.map',
        type: 'WMS',
        authenticationMode: 'None',
      });

      expect(capabilitiesService.getInfo).toHaveBeenCalledWith(
        {
          url: 'https://example.org/wms?map=/maps/demo.map',
          type: 'WMS',
          authenticationMode: 'None',
        },
        {},
      );
    });

    it('passes silent through to the capabilities helper', async () => {
      mockCapabilitiesResponse({ Title: 'Plain title' });

      await service.processWMSServiceCapabilities({ url: 'https://example.org/wms', type: 'WMS' }, { silent: true });

      expect(capabilitiesService.getInfo).toHaveBeenCalledWith(
        { url: 'https://example.org/wms', type: 'WMS' },
        { silent: true },
      );
    });
  });
});
