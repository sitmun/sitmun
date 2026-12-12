import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import type { AppCfg, AppService, AppTasks } from '@api/model/app-cfg';

import { AppConfigService } from '../../services/app-config.service';
import { SitnaApiService } from '../../services/sitna-api.service';
import { UIStateService } from '../../services/ui-state.service';
import { DataLoaderControlHandler } from './dataloader-control.handler';

const service = (id: number, url: string): AppService => ({
  id: `service/${id}`,
  url,
  type: 'WMS',
  parameters: {}
});

describe('DataLoaderControlHandler', () => {
  let handler: DataLoaderControlHandler;
  let mockAppConfigService: jest.Mocked<AppConfigService>;
  let appCfg: AppCfg;

  const task = (parameters?: Record<string, unknown>): AppTasks =>
    ({ id: 'task/5', 'ui-control': 'sitna.dataLoader', parameters }) as unknown as AppTasks;

  beforeEach(() => {
    mockAppConfigService = {
      getControlDefault: jest.fn()
    } as Partial<jest.Mocked<AppConfigService>> as jest.Mocked<AppConfigService>;
    mockAppConfigService.getControlDefault.mockReturnValue({
      div: 'tc-slot-xdata',
      enableDragAndDrop: true
    });

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        DataLoaderControlHandler,
        {
          provide: SitnaApiService,
          useValue: { getSITNA: jest.fn().mockReturnValue({}), isReady: jest.fn().mockReturnValue(true) }
        },
        { provide: UIStateService, useValue: { enableToolsButton: jest.fn() } },
        { provide: AppConfigService, useValue: mockAppConfigService }
      ]
    });
    handler = TestBed.inject(DataLoaderControlHandler);

    appCfg = {
      application: { id: 1, title: 'App', type: 'test', theme: 'default', srs: 'EPSG:25831', initialExtent: [0, 0, 1, 1] },
      backgrounds: [],
      groups: [],
      layers: [],
      services: [
        service(7, 'https://www.ign.es/wms-inspire/ign-base'),
        service(9, 'http://proxy.example/proxy/1/2/WMS/9')
      ],
      tasks: [],
      trees: []
    } as unknown as AppCfg;
  });

  it('keeps the viewer defaults when the task stores no option', () => {
    expect(handler.buildConfiguration(task(), appCfg)).toEqual({
      div: 'tc-slot-xdata',
      enableDragAndDrop: true,
      wmsSuggestions: []
    });
  });

  it('turns each suggested service into the address the profile gives it', () => {
    const config = handler.buildConfiguration(
      task({
        wmsSuggestions: [
          {
            group: 'Nacional',
            items: [
              { name: 'Mapa base', url: 'service/7' },
              { name: 'Intranet', url: 'service/9' }
            ]
          }
        ]
      }),
      appCfg
    );

    expect(config?.['wmsSuggestions']).toEqual([
      {
        group: 'Nacional',
        items: [
          { name: 'Mapa base', url: 'https://www.ign.es/wms-inspire/ign-base' },
          { name: 'Intranet', url: 'http://proxy.example/proxy/1/2/WMS/9' }
        ]
      }
    ]);
  });

  it('drops a suggestion whose service the profile lacks, and a group left empty', () => {
    const config = handler.buildConfiguration(
      task({
        wmsSuggestions: [
          { group: 'Gone', items: [{ name: 'Missing', url: 'service/8' }] },
          { items: [{ name: 'Missing', url: 'service/8' }, { name: 'Base', url: 'service/7' }] },
          { group: 'Empty', items: [] }
        ]
      }),
      appCfg
    );

    expect(config?.['wmsSuggestions']).toEqual([
      { items: [{ name: 'Base', url: 'https://www.ign.es/wms-inspire/ign-base' }] }
    ]);
  });

  it('never passes a typed address through', () => {
    const config = handler.buildConfiguration(
      task({ wmsSuggestions: [{ items: [{ name: 'Typed', url: 'https://example.org/wms' }] }] }),
      appCfg
    );

    expect(config?.['wmsSuggestions']).toEqual([]);
  });
});
