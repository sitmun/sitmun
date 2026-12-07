import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormBuilder } from '@angular/forms';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { DownloadPage } from './download/download.page';
import { MapPage } from './map/map.page';

jest.mock('@ionic/angular', () => ({
  AlertController: class {},
  LoadingController: class {},
  ToastController: class {},
}));
jest.mock('@capacitor/camera', () => ({
  Camera: { getPhoto: async () => ({}) },
  CameraResultType: {},
  CameraSource: {},
}));
jest.mock('@capacitor/geolocation', () => ({ Geolocation: {} }));
jest.mock('@capacitor/filesystem', () => ({ Filesystem: {}, Directory: {} }));
jest.mock('@capacitor-community/device', () => ({ CommunityDevice: {} }));

const stub = {} as never;
let page: Record<string, unknown>;

@Component({ template: '' })
class DownloadProbe {
  constructor() {
    const router = inject(Router);
    const route = inject(ActivatedRoute);
    page = new DownloadPage(stub, stub, stub, router, route, stub, stub, stub, stub, stub, stub, stub, stub, stub, stub) as never;
  }
}

@Component({ template: '' })
class MapProbe {
  constructor() {
    const router = inject(Router);
    const route = inject(ActivatedRoute);
    page = new MapPage(stub, stub, stub, router, route, stub, stub, stub, stub, stub, inject(FormBuilder), stub, stub, stub) as never;
  }
}

async function open(probe: typeof DownloadProbe | typeof MapProbe, state?: Record<string, unknown>): Promise<Record<string, unknown>> {
  TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'page', component: probe }])] });
  await RouterTestingHarness.create();
  await TestBed.inject(Router).navigateByUrl('/page', { state });
  return page;
}

describe('pages read the navigation state they were opened with', () => {
  const app = { id: 1 };
  const ter = { id: 2 };

  it('download page', async () => {
    const opened = await open(DownloadProbe, {
      app,
      ter,
      zoom: 14,
      bbox: { x: { min: 1, max: 3 }, y: { min: 2, max: 4 } },
      map: 'map-page',
    });
    expect(opened).toEqual(expect.objectContaining({
      app,
      ter,
      zoomValue: 14,
      mapPage: 'map-page',
    }));
    expect(opened['extent']).toEqual(expect.objectContaining({ minX: 1, minY: 2, maxX: 3, maxY: 4 }));
  });

  it('map page', async () => {
    const opened = await open(MapProbe, {
      app,
      ter,
      zoom: 9,
      download: true,
      layers: ['l1'],
      extent: { a: '1', b: '', c: 'x', d: '4' },
      mapProject: 'EPSG:25831',
    });
    expect(opened).toEqual(expect.objectContaining({
      app,
      ter,
      zoom: 9,
      downloadMap: true,
      downloadLayers: ['l1'],
      extent: [1, 4],
      mapProjSelected: 'EPSG:25831',
    }));
  });

  it('map page without state keeps its defaults', async () => {
    const opened = await open(MapProbe);
    expect(opened['extent']).toEqual([]);
    expect(opened['downloadMap']).not.toBe(true);
  });
});
