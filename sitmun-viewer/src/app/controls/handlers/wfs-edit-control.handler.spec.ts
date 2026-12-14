import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import type { AppCfg, AppTasks } from '@api/model/app-cfg';

import { AppConfigService } from '../../services/app-config.service';
import { SitnaApiService } from '../../services/sitna-api.service';
import {
  editFormAttributes,
  wfsFormAttributes,
  WFSEditAccess,
  WFSEditControlHandler
} from './wfs-edit-control.handler';

describe('WFSEditControlHandler', () => {
  let handler: WFSEditControlHandler;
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
    mockAppConfigService.getControlDefault.mockReturnValue(null);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        WFSEditControlHandler,
        { provide: SitnaApiService, useValue: mockSitnaApi },
        { provide: AppConfigService, useValue: mockAppConfigService }
      ]
    });

    handler = TestBed.inject(WFSEditControlHandler);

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
      expect(handler.controlIdentifier).toBe('sitna.WFSEdit');
    });
  });

  describe('sitnaConfigKey', () => {
    it('should have correct sitna config key', () => {
      expect(handler.sitnaConfigKey).toBe('WFSEdit');
    });
  });

  describe('requiredPatches', () => {
    it('should have no required patches', () => {
      expect(handler.requiredPatches).toBeUndefined();
    });
  });

  describe('buildConfiguration()', () => {
    it('should return configuration with default div when available', () => {
      mockAppConfigService.getControlDefault.mockReturnValue({
        div: 'wfsedit'
      });

      const task: AppTasks = {
        'ui-control': 'sitna.WFSEdit',
        parameters: {}
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config).toBeDefined();
      expect(config?.div).toBe('wfsedit');
    });

    it('should return empty config when no default div configured', () => {
      mockAppConfigService.getControlDefault.mockReturnValue(null);

      const task: AppTasks = {
        'ui-control': 'sitna.WFSEdit',
        parameters: {}
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config).toBeDefined();
      expect(config).toEqual({});
    });

    it('should merge task parameters', () => {
      mockAppConfigService.getControlDefault.mockReturnValue({
        div: 'wfsedit'
      });

      const task: AppTasks = {
        'ui-control': 'sitna.WFSEdit',
        parameters: {
          div: 'custom-wfsedit-div',
          customOption: 'value'
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config).toBeDefined();
      expect(config?.div).toBe('custom-wfsedit-div');
      expect(config?.['customOption']).toBe('value');
    });

    it('should allow parameters to override default div', () => {
      mockAppConfigService.getControlDefault.mockReturnValue({
        div: 'wfsedit'
      });

      const task: AppTasks = {
        'ui-control': 'sitna.WFSEdit',
        parameters: {
          div: 'overridden-wfsedit-div'
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config?.div).toBe('overridden-wfsedit-div');
    });

    it('should pass through downloadElevation option', () => {
      mockAppConfigService.getControlDefault.mockReturnValue({
        div: 'wfsedit'
      });

      const task: AppTasks = {
        'ui-control': 'sitna.WFSEdit',
        parameters: {
          downloadElevation: {
            resolution: 20
          }
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config?.['downloadElevation']).toEqual({ resolution: 20 });
    });

    it('should pass through highlightChanges option', () => {
      mockAppConfigService.getControlDefault.mockReturnValue({
        div: 'wfsedit'
      });

      const task: AppTasks = {
        'ui-control': 'sitna.WFSEdit',
        parameters: {
          highlightChanges: false
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config?.['highlightChanges']).toBe(false);
    });

    it('should pass through showOriginalFeatures option', () => {
      mockAppConfigService.getControlDefault.mockReturnValue({
        div: 'wfsedit'
      });

      const task: AppTasks = {
        'ui-control': 'sitna.WFSEdit',
        parameters: {
          showOriginalFeatures: true
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config?.['showOriginalFeatures']).toBe(true);
    });

    it('should pass through snapping option', () => {
      mockAppConfigService.getControlDefault.mockReturnValue({
        div: 'wfsedit'
      });

      const task: AppTasks = {
        'ui-control': 'sitna.WFSEdit',
        parameters: {
          snapping: false
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config?.['snapping']).toBe(false);
    });

    it('should pass through styles option', () => {
      mockAppConfigService.getControlDefault.mockReturnValue({
        div: 'wfsedit'
      });

      const task: AppTasks = {
        'ui-control': 'sitna.WFSEdit',
        parameters: {
          styles: {
            point: {
              fillColor: '#0000aa',
              radius: 6
            },
            polygon: {
              strokeColor: '#0000aa',
              strokeWidth: 2
            }
          }
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config?.['styles']).toBeDefined();
      expect(config?.['styles']?.['point']?.fillColor).toBe('#0000aa');
      expect(config?.['styles']?.['polygon']?.strokeColor).toBe('#0000aa');
    });

    it('should pass through all WFSEdit options together', () => {
      mockAppConfigService.getControlDefault.mockReturnValue({
        div: 'wfsedit'
      });

      const task: AppTasks = {
        'ui-control': 'sitna.WFSEdit',
        parameters: {
          div: 'custom-wfsedit',
          downloadElevation: true,
          highlightChanges: false,
          showOriginalFeatures: true,
          snapping: false,
          styles: {
            point: { fillColor: '#ff0000' }
          }
        }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);

      expect(config?.div).toBe('custom-wfsedit');
      expect(config?.['downloadElevation']).toBe(true);
      expect(config?.['highlightChanges']).toBe(false);
      expect(config?.['showOriginalFeatures']).toBe(true);
      expect(config?.['snapping']).toBe(false);
      expect(config?.['styles']).toBeDefined();
    });
  });

  describe('Integration', () => {
    it('should handle full lifecycle', async () => {
      mockAppConfigService.getControlDefault.mockReturnValue({
        div: 'wfsedit'
      });

      // Load patches (no-op for native control)
      await handler.loadPatches(mockAppCfg);

      // Build config
      const task: AppTasks = {
        'ui-control': 'sitna.WFSEdit',
        parameters: { custom: 'value' }
      } as any;
      const context: AppCfg = {} as any;

      const config = handler.buildConfiguration(task, context);
      expect(config).toBeDefined();
      expect(config?.['custom']).toBe('value');
    });
  });

  describe('WFSEditAccess', () => {
    const context = {
      layers: [{ id: 'layer/42', editable: true }, { id: 'layer/7' }]
    } as any;
    const layer = (id: string) => ({ options: { profileLayerId: id } });

    it('allows only profile layers marked editable', () => {
      const access = WFSEditAccess.from(context);

      expect(access.allows(layer('layer/42'))).toBe(true);
      expect(access.allows(layer('layer/7'))).toBe(false);
      expect(access.allows({ options: {} })).toBe(false);
      expect(access.allows({ options: {}, wmsLayer: layer('layer/42') })).toBe(
        true
      );
    });
  });

  describe('patches', () => {
    function fakeTC() {
      class WFSEdit {
        map: any;
        layer: any = 'unset';
        async register(map: any) {
          this.map = map;
          return this;
        }
        sessions = 0;
        setLayer(layer: any) {
          this.layer = layer;
          return Promise.resolve(layer);
        }
        openEditSession() {
          this.sessions += 1;
          return Promise.resolve();
        }
        added: any[] = [];
        addLayer(layer: any) {
          this.added.push(layer);
        }
        div = document.createElement('div');
        async render() {
          this.div.innerHTML =
            '<select class="tc-ctl-wfsedit-layer-sel"><option value="">Select</option>' +
            this.map.layers
              .map((l: any) => `<option value="${l.id}">${l.id}</option>`)
              .join('') +
            '</select>';
        }
      }
      (WFSEdit.prototype as any).CLASS = 'tc-ctl-wfsedit';
      class WorkLayerManager {
        map: any;
        tools: any[] = [];
        addItemTool(tool: any) {
          this.tools.push(tool);
        }
      }
      return {
        Consts: {
          event: { LAYERADD: 'sitna:layeradd' },
          classes: { HIDDEN: 'tc-hidden' }
        },
        control: { WFSEdit, WorkLayerManager }
      };
    }

    function fakeMap(layers: any[]) {
      const listeners: Record<string, Array<(e: any) => void>> = {};
      return {
        on: (event: string, fn: (e: any) => void) => {
          (listeners[event] ??= []).push(fn);
        },
        emit: (event: string, e: any) =>
          listeners[event]?.forEach((fn) => fn(e)),
        layers,
        getLayer: (id: any) => layers.find((l) => l.id === id || l === id)
      };
    }

    const context = {
      layers: [{ id: 'layer/42', editable: true }, { id: 'layer/7' }]
    } as any;
    const transactional = (id: string, profileLayerId?: string) => ({
      id,
      type: 'WFS',
      options: profileLayerId ? { profileLayerId } : {}
    });

    afterEach(() => handler.cleanup());

    it('lists only loaded layers the profile marks editable', async () => {
      const TC = fakeTC();
      mockSitnaApi.getTC.mockReturnValue(TC as any);
      await handler.loadPatches(context);
      const editable = transactional('a', 'layer/42');
      const readOnly = transactional('c', 'layer/7');
      const external = transactional('x');
      const control = new (TC.control.WFSEdit as any)();
      await control.register(fakeMap([editable, readOnly, external]));

      [editable, readOnly, external].forEach((l) => control.addLayer(l));
      expect(control.added).toEqual([editable]);

      await control.render();
      const values = Array.from(
        control.div.querySelectorAll('option') as NodeListOf<HTMLOptionElement>
      ).map((o) => o.value);
      expect(values).toEqual(['', 'a']);
    });

    it('does not edit a profile layer the profile does not mark editable', async () => {
      const TC = fakeTC();
      mockSitnaApi.getTC.mockReturnValue(TC as any);
      await handler.loadPatches(context);
      const readOnly = transactional('c', 'layer/7');
      const control = new (TC.control.WFSEdit as any)();
      control.map = fakeMap([readOnly]);

      await control.setLayer('c');
      expect(control.layer).toBeNull();
    });

    it('hides the edit toggle of a profile layer the profile does not mark editable', async () => {
      const TC = fakeTC();
      mockSitnaApi.getTC.mockReturnValue(TC as any);
      await handler.loadPatches(context);
      const wlm = new (TC.control.WorkLayerManager as any)();
      wlm.map = fakeMap([
        transactional('a', 'layer/42'),
        transactional('c', 'layer/7')
      ]);
      const toggle = () => {
        const el = document.createElement('div');
        el.classList.add('tc-ctl-wfsedit-btn-edit');
        return el;
      };
      wlm.addItemTool({ renderFn: toggle });

      expect(wlm.tools[0].renderFn(null, 'a').classList).not.toContain(
        'tc-hidden'
      );
      expect(wlm.tools[0].renderFn(null, 'c').classList).toContain('tc-hidden');
    });
  });
});

describe('wfsFormAttributes', () => {
  it('drops the GML properties and makes no field removable', () => {
    expect(
      wfsFormAttributes([
        { name: 'gml:boundedBy', type: 'object', value: [] },
        { name: 'app:place', type: 'string', value: 'p', optional: true },
        { name: 'note', type: 'string', optional: true }
      ])
    ).toEqual([
      { name: 'app:place', type: 'string', value: 'p', optional: false },
      { name: 'note', type: 'string', optional: false }
    ]);
  });
});

describe('editFormAttributes', () => {
  const attributes = [
    { name: 'secret', type: 'string', value: 'x' },
    { name: 'app:place', type: 'string', value: 'p', optional: true },
    { name: 'code', type: 'string', value: 'c' }
  ];

  it('keeps fields with show or edit in profile order; fields without edit are read only', () => {
    expect(
      editFormAttributes(attributes, [
        { name: 'code', label: 'Code', show: true, edit: true },
        { name: 'place', label: 'Place', show: true },
        { name: 'secret', label: 'Secret' }
      ])
    ).toEqual([
      { name: 'code', type: 'string', value: 'c' },
      { name: 'app:place', type: 'string', value: 'p', optional: false, readOnly: true }
    ]);
  });

  it('leaves out a read-only field without a value, as on a new feature', () => {
    const fields = [
      { name: 'code', label: 'Code', show: true, edit: true },
      { name: 'place', label: 'Place', show: true }
    ];
    for (const value of [undefined, null, '']) {
      expect(
        editFormAttributes(
          [
            { name: 'code', type: 'string', value },
            { name: 'app:place', type: 'string', value }
          ],
          fields
        )
      ).toEqual([{ name: 'code', type: 'string', value }]);
    }
  });

  it('leaves the form alone when the layer lists no fields', () => {
    expect(editFormAttributes(attributes, [])).toBeUndefined();
    expect(editFormAttributes(attributes, undefined)).toBeUndefined();
  });
});
