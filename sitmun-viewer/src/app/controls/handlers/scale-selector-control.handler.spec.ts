import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import type { AppCfg, AppTasks } from '@api/model/app-cfg';

import { AppConfigService } from '../../services/app-config.service';
import { SitnaApiService } from '../../services/sitna-api.service';
import { ScaleSelectorControlHandler, selectMapScale } from './scale-selector-control.handler';

describe('ScaleSelectorControlHandler', () => {
  let handler: ScaleSelectorControlHandler;
  let mockSitnaApi: jest.Mocked<SitnaApiService>;
  let mockAppConfigService: jest.Mocked<AppConfigService>;
  let mockAppCfg: AppCfg;

  beforeEach(() => {
    mockSitnaApi = {
      getTC: jest.fn(),
      getSITNA: jest.fn().mockReturnValue({} as any),
      getTCProperty: jest.fn(),
      isReady: jest.fn().mockReturnValue(true)
    } as Partial<jest.Mocked<SitnaApiService>> as jest.Mocked<SitnaApiService>;

    mockAppConfigService = {
      getControlDefault: jest.fn()
    } as Partial<
      jest.Mocked<AppConfigService>
    > as jest.Mocked<AppConfigService>;
    mockAppConfigService.getControlDefault.mockReturnValue({
      div: 'scaleSelector'
    });

    TestBed.configureTestingModule({
            providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        ScaleSelectorControlHandler,
        { provide: SitnaApiService, useValue: mockSitnaApi },
        { provide: AppConfigService, useValue: mockAppConfigService }
      ]
    });

    handler = TestBed.inject(ScaleSelectorControlHandler);

    mockAppCfg = {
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
    it('should have correct control identifier', () => {
      expect(handler.controlIdentifier).toBe('sitna.scaleSelector');
    });
  });

  describe('requiredPatches', () => {
    it('should have no required patches', () => {
      expect(handler.requiredPatches).toBeUndefined();
    });
  });

  describe('buildConfiguration()', () => {
    it('should return configuration with default div', () => {
      const task: AppTasks = {
        'ui-control': 'sitna.scaleSelector',
        parameters: {}
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config).toBeDefined();
      expect(config?.div).toBeDefined();
    });

    it('should merge task parameters', () => {
      const task: AppTasks = {
        'ui-control': 'sitna.scaleSelector',
        parameters: {
          position: 'top-right',
          scales: [1000, 5000, 10000]
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config).toBeDefined();
      expect(config?.['position']).toBe('top-right');
      expect(config?.['scales']).toEqual([1000, 5000, 10000]);
    });

    it('should allow parameters to override div', () => {
      const task: AppTasks = {
        'ui-control': 'sitna.scaleSelector',
        parameters: {
          div: 'custom-scale-selector-div'
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config?.div).toBe('custom-scale-selector-div');
    });
  });

  describe('Integration', () => {
    it('should handle full lifecycle', async () => {
      // Load patches (no-op for native control)
      await handler.loadPatches(mockAppCfg);

      // Build config
      const task: AppTasks = {
        'ui-control': 'sitna.scaleSelector',
        parameters: { custom: 'value' }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);
      expect(config).toBeDefined();
      expect(config?.['custom']).toBe('value');
    });
  });

  describe('selectMapScale()', () => {
    const html = (scales: number[]) =>
      `<select>${scales.map((scale) => `<option value="${scale}">1:${Math.round(scale)}</option>`).join('')}</select>`;
    const read = (markup: string) => {
      const host = document.createElement('div');
      host.innerHTML = markup;
      const select = host.querySelector('select')!;
      return { shown: select.selectedOptions[0]?.text, listed: Array.from(select.options, (o) => o.text) };
    };

    it('selects the scale of the map, or the closest one', () => {
      expect(read(selectMapScale(html([8000, 4000, 2000]), 4000)).shown).toBe('1:4000');
      expect(read(selectMapScale(html([8000, 4000, 2000]), 2100)).shown).toBe('1:2000');
    });

    it('leaves out the scales that round to zero', () => {
      expect(read(selectMapScale(html([2, 1, 0.4, 0.2]), 2)).listed).toEqual(['1:2', '1:1']);
    });
  });
});
