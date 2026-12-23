import { readFileSync } from 'fs';
import { join } from 'path';

import { of } from 'rxjs';

import { SessionExpiredError } from '@app/services/login.service';

import { MapPage } from './map.page';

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


describe('MapPage point form', () => {
  function barePage(): MapPage {
    return Object.create(MapPage.prototype);
  }

  it('hides delete while adding a point', () => {
    const html = readFileSync(join(__dirname, 'map.page.html'), 'utf8');
    const beforeDelete = html.slice(0, html.indexOf('del-feat-btn'));
    const enclosingBlock = beforeDelete.slice(beforeDelete.lastIndexOf('@if'));
    expect(enclosingBlock).toMatch(/^@if \(!newPoint\) \{\s*<ion-button[^>}]*$/);
  });

  it('clears the selected point when the form is dismissed', () => {
    const page = barePage();
    const clearSelectedFeatures = jest.fn();
    page.mapa = { getFeatureHandler: () => ({ clearSelectedFeatures }) };
    page.isFeatureModalOpen = true;
    page.newGeometry = { type: 'Point' };

    page.closeFeatureModal(true);

    expect(page.isFeatureModalOpen).toBe(false);
    expect(page.newGeometry).toBeNull();
    expect(clearSelectedFeatures).toHaveBeenCalledTimes(1);
  });

  function formDismissHandler(page: any): (role?: string) => void {
    const html = readFileSync(join(__dirname, 'map.page.html'), 'utf8');
    const modalTag = html.match(/<ion-modal[^>]*\[isOpen\]="isFeatureModalOpen"[^>]*>/)![0];
    const name = modalTag.match(/\(didDismiss\)="(\w+)\(\$event\)"/)?.[1];
    expect(name).toBeDefined();
    return (role) => page[name!]({ detail: { role } });
  }

  function formPage(): any {
    const page = barePage() as any;
    page.mapa = {
      getFeatureHandler: () => ({ clearSelectedFeatures() {} }),
      getCenter: () => ({ x: 3, y: 4 }),
    };
    page.layerEdit = {};
    page.featureAttrForm = { value: {} };
    page.setAttrData = async () => {};
    page.centerMapByFeature = () => {};
    page.disableCameraBtn = () => {};
    return page;
  }

  it('opens the form again with "+" after the back button closed it (#590)', async () => {
    const page = formPage();
    const dismissed = formDismissHandler(page);

    await page.createNewFeature();
    expect(page.isFeatureModalOpen).toBe(true);

    // Ionic closes the modal itself on the hardware back button, with role 'backdrop'.
    dismissed('backdrop');
    expect(page.isFeatureModalOpen).toBe(false);

    await page.createNewFeature();
    expect(page.isFeatureModalOpen).toBe(true);
  });

  it('keeps the reopened form when a place chosen on the map is confirmed before the form finished closing', async () => {
    const page = formPage();
    const dismissed = formDismissHandler(page);

    await page.createNewFeature();
    page.editGeometry();
    page.saveGeom();
    // The close started by editGeometry() ends after the form was reopened; it carries no role.
    dismissed(undefined);

    expect(page.isFeatureModalOpen).toBe(true);
    expect(page.newGeometry).toEqual({ type: 'Point', coordinates: [3, 4] });
  });

  it('keeps the selected point while its geometry is edited', () => {
    const page = barePage();
    const clearSelectedFeatures = jest.fn();
    page.mapa = { getFeatureHandler: () => ({ clearSelectedFeatures }) };
    page.newGeometry = { type: 'Point' };

    page.closeFeatureModal(false);

    expect(page.newGeometry).toEqual({ type: 'Point' });
    expect(clearSelectedFeatures).not.toHaveBeenCalled();
  });

  it('closes the form after the point is saved', async () => {
    const page = barePage() as any;
    page.saving = false;
    page.errorImg = [];
    page.imageAttr = '';
    page.newPoint = false;
    page.featureAttrForm = { markAllAsTouched() {}, valid: true };
    page.languageService = { translateTag: () => of('saved') };
    page.mapService = { createToast() {} };
    page.loadingCtrl = {
      create: async () => ({ present: async () => {}, dismiss: async () => {} }),
    };
    page.saveFeature = jest.fn(async () => true);
    page.closeFeatureModal = jest.fn();

    await page.onSaveModal();

    expect(page.saveFeature).toHaveBeenCalled();
    expect(page.closeFeatureModal).toHaveBeenCalledWith(true);
  });

  it('leaves the form open when the fields are invalid', async () => {
    const page = barePage() as any;
    page.saving = false;
    page.errorImg = [];
    page.imageAttr = '';
    page.featureAttrForm = { markAllAsTouched() {}, valid: false };
    page.languageService = { translateTag: () => of('invalid') };
    page.mapService = { createToast() {} };
    page.saveFeature = jest.fn();
    page.closeFeatureModal = jest.fn();

    await page.onSaveModal();

    expect(page.saveFeature).not.toHaveBeenCalled();
    expect(page.closeFeatureModal).not.toHaveBeenCalled();
  });

  it('leaves the form open when the new point has no position', async () => {
    const page = barePage() as any;
    page.saving = false;
    page.errorImg = [];
    page.imageAttr = '';
    page.newPoint = true;
    page.featureAttrForm = { markAllAsTouched() {}, valid: true };
    page.languageService = { translateTag: () => of('saved') };
    page.mapService = { createToast() {} };
    page.loadingCtrl = {
      create: async () => ({ present: async () => {}, dismiss: async () => {} }),
    };
    page.saveFeature = jest.fn(async () => false);
    page.closeFeatureModal = jest.fn();

    await page.onSaveModal();

    expect(page.closeFeatureModal).not.toHaveBeenCalled();
  });

  it('does not create a point when location fails', async () => {
    const page = barePage() as any;
    page.newPoint = true;
    page.newGeometry = null;
    page.featureAttrForm = { value: {} };
    page.mapService = { getLocation: async () => null };

    expect(await page.saveFeature()).toBe(false);
    expect(page.newPoint).toBe(true);
  });

  it('uses the place the user chose instead of asking for a location', async () => {
    const page = barePage() as any;
    const feature = { setId() {}, setAttribute() {} };
    page.newPoint = true;
    page.newGeometry = { type: 'Point', coordinates: [10, 20] };
    page.featureAttrForm = { value: {} };
    page.mapService = {
      getLocation: jest.fn(),
      transformCoords: (coords: number[]) => coords,
      createFeaturesGeojson: () => [feature],
    };
    page.mapa = { getProjection: () => ({ code: 'EPSG:3857' }) };
    page.layerEdit = { addFeatures() {}, idLayer: 'layer/1' };
    page.centerMapByFeature = () => {};
    page.addFeatureEdition = () => {};

    expect(await page.saveFeature()).toBe(true);
    expect(page.mapService.getLocation).not.toHaveBeenCalled();
    expect(page.newPoint).toBe(false);
  });

  it('lets a new point be placed from the map', () => {
    const page = barePage() as any;
    page.saving = false;
    page.newPoint = true;
    page.feature = null;
    page.mapa = {
      getCenter: () => ({ x: 3, y: 4 }),
      getFeatureHandler: () => ({ clearSelectedFeatures() {} }),
    };
    page.openFeatureModal = jest.fn();
    page.languageService = { translateTag: () => of('wait') };

    page.editGeometry();
    expect(page.geomEdition).toBe(true);
    expect(page.isFeatureModalOpen).toBe(false);

    page.saveGeom();
    expect(page.newGeometry).toEqual({ type: 'Point', coordinates: [3, 4] });
    expect(page.openFeatureModal).toHaveBeenCalledWith(true);
  });
});

describe('MapPage edition deletes', () => {
  function barePage(): any {
    const page = Object.create(MapPage.prototype);
    page.app = { id: 'app' };
    page.ter = { id: 'ter' };
    page.databaseService = {
      insertEdition: jest.fn(async () => {}),
      deleteEditionsByLayer: jest.fn(async () => {}),
    };
    return page;
  }

  function editionFeature() {
    return {
      getId: () => 'f1',
      getAttributes: () => ({}),
      getGeometry: () => null,
    };
  }

  it('drops an unsaved insert without recording a delete', async () => {
    const page = barePage();
    const created = editionFeature();
    page.feature = created;
    page.featureEditions = {
      'layer/1': { inserts: [created], deletes: [], updates: [] },
    };

    await page.addFeatureEdition('layer/1', 'deletes');

    expect(page.featureEditions['layer/1']).toBeUndefined();
    expect(page.databaseService.insertEdition).not.toHaveBeenCalled();
  });

  it('records a delete after removing a pending update', async () => {
    const page = barePage();
    const edited = editionFeature();
    page.feature = edited;
    page.featureEditions = {
      'layer/1': { inserts: [], deletes: [], updates: [edited] },
    };

    await page.addFeatureEdition('layer/1', 'deletes');

    expect(page.featureEditions['layer/1']).toEqual({
      inserts: [],
      deletes: [edited],
      updates: [],
    });
  });

  it('records a delete for a feature that was not edited in this session', async () => {
    const page = barePage();
    const existing = editionFeature();
    page.feature = existing;
    page.featureEditions = {};

    await page.addFeatureEdition('layer/1', 'deletes');

    expect(page.featureEditions['layer/1']).toEqual({
      inserts: [],
      deletes: [existing],
      updates: [],
    });
  });
});

describe('MapPage existing point edits (#188)', () => {
  function editPage(serverAttributes: Record<string, unknown>, formValue: Record<string, unknown>) {
    const page = Object.create(MapPage.prototype) as any;
    page.app = { id: 'app' };
    page.ter = { id: 'ter' };
    page.newPoint = false;
    page.newGeometry = null;
    page.featureEditions = {};
    page.layerEdit = { idLayer: 'layer/1' };
    page.currentEditionTask = {
      fields: {
        nom: { type: 'text' },
        foto: { type: 'image' },
        num_visitants: { type: 'number' },
        data_visita: { type: 'date' },
      },
    };
    page.databaseService = {
      insertEdition: jest.fn(async () => {}),
      deleteEditionsByLayer: jest.fn(async () => {}),
    };
    let attributes = { ...serverAttributes };
    const geometry = { type: 'Point', coordinates: [434123.123456789, 4412345.987654321] };
    page.feature = {
      getId: () => 'punts_prova.7',
      getAttributes: () => attributes,
      setAttributes: jest.fn((next: Record<string, unknown>) => {
        attributes = { ...attributes, ...next };
      }),
      getGeometry: () => geometry,
      setGeometry: jest.fn(),
    };
    page.featureAttrForm = { value: formValue };
    return page;
  }

  const server = {
    nom: 'Talaiot',
    foto: 'data:image/jpeg;base64,AAAA',
    num_visitants: 0,
    data_visita: '2026-10-24Z',
  };

  it('records only the field the user changed and leaves the geometry alone', async () => {
    const page = editPage(server, {
      nom: 'Talaiot nou',
      foto: 'data:image/jpeg;base64,AAAA',
      num_visitants: 0,
      data_visita: '2026-10-24',
    });

    await page.saveFeature();

    expect(page.featureEditions['layer/1'].updates).toEqual([page.feature]);
    expect(page.featureEditions['layer/1'].changes).toEqual({
      'punts_prova.7': { fields: ['nom'], geometry: false },
    });
    expect(page.feature.setGeometry).not.toHaveBeenCalled();
    const persisted = JSON.parse(page.databaseService.insertEdition.mock.calls[0][3]);
    expect(persisted.changes).toEqual({ 'punts_prova.7': { fields: ['nom'], geometry: false } });
  });

  it('adds the geometry and keeps earlier changed fields when the point is moved later', async () => {
    const page = editPage(server, { ...server, nom: 'Talaiot nou', data_visita: '2026-10-24' });
    await page.saveFeature();

    page.featureAttrForm = { value: { ...server, nom: 'Talaiot nou', data_visita: '2026-10-24' } };
    page.newGeometry = { type: 'Point', coordinates: [1, 2] };
    await page.saveFeature();

    expect(page.featureEditions['layer/1'].updates).toEqual([page.feature]);
    expect(page.featureEditions['layer/1'].changes).toEqual({
      'punts_prova.7': { fields: ['nom'], geometry: true },
    });
  });

  it('records nothing when the form is saved without changes', async () => {
    const page = editPage(server, { ...server, data_visita: '2026-10-24' });

    await page.saveFeature();

    expect(page.featureEditions['layer/1']).toBeUndefined();
    expect(page.databaseService.insertEdition).not.toHaveBeenCalled();
  });
});

describe('MapPage expired session (#195)', () => {
  it('sends the user to login with the session message when the profile request finds the session expired', async () => {
    const page = Object.create(MapPage.prototype) as any;
    page.app = { id: 1 };
    page.ter = { id: 2 };
    page.networkService = { getStatus: async () => true, addListener: jest.fn() };
    page.authorizationService = { getProfile: jest.fn(async () => { throw new SessionExpiredError(); }) };
    page.languageService = { translateTag: jest.fn(() => of('Session expired, please log in again')) };
    page.mapService = { createToast: jest.fn() };
    page.router = { navigate: jest.fn() };
    page.databaseService = { getEditionsByAppAndTer: jest.fn(async () => []) };

    await page.initPage();

    expect(page.languageService.translateTag).toHaveBeenCalledWith('map.sessionExpired');
    expect(page.mapService.createToast).toHaveBeenCalledWith('Session expired, please log in again', 'danger', 'top');
    expect(page.router.navigate).toHaveBeenCalledWith(['home']);
  });
});

describe('MapPage placement pin', () => {
  const html = readFileSync(join(__dirname, 'map.page.html'), 'utf8');
  const scss = readFileSync(join(__dirname, 'map.page.scss'), 'utf8');
  const rule = (selector: string) =>
    scss.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';

  // saveGeom() saves mapa.getCenter(), the centre of #map, not of the screen.
  it('puts the pin at the centre of the map element', () => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const box = doc.querySelector('.geomEditionPin')!.parentElement!;
    expect(box).toBe(doc.querySelector('#map')!.parentElement);
    expect(rule(`.${box.classList[0]}`)).toMatch(/position:\s*relative/);

    const pin = rule('.geomEditionPin');
    expect(pin).toMatch(/top:\s*50%/);
    expect(pin).toMatch(/left:\s*50%/);
    expect(pin).not.toMatch(/\dv[hw]/);
  });
});

describe('MapPage saved edits after a new login (#196)', () => {
  class Feature {
    attributes: Record<string, unknown> = {};
    setId() {}
    setAttributes(attributes: Record<string, unknown>) { this.attributes = attributes; }
    setAttribute() {}
    setGeometry() {}
    getAttributes() { return this.attributes; }
  }

  beforeAll(() => {
    (globalThis as any).M = { evt: { LOAD: 'load' }, Feature };
  });

  afterAll(() => {
    delete (globalThis as any).M;
  });

  const savedInsert = {
    id_layer: 'task/1',
    editionjson: JSON.stringify({
      inserts: [{ id: 'new-1', attributes: { code: 'E2E-NEW' }, geometry: { type: 'Point', coordinates: [1, 2] } }],
      updates: [],
      deletes: [],
    }),
  };

  /** A map page whose real createMap runs against stubbed services; loadLayer emits the layer's LOAD. */
  function pageWithSavedInsert(options: { loadDuringInitMap?: boolean } = {}) {
    const page = Object.create(MapPage.prototype) as any;
    const handlers: Array<() => void> = [];
    const layer = {
      idLayer: 'task/1',
      on: (_event: string, handler: () => void) => handlers.push(handler),
      addFeatures: jest.fn(),
    };
    const loadLayer = () => handlers.forEach((handler) => handler());
    const mapa = { getImpl: () => ({ getAllLayerInGroup: () => [layer] }) };
    page.app = { id: 1 };
    page.ter = { id: 2 };
    page.featureEditions = {};
    page.networkService = { getStatus: async () => true, addListener: jest.fn() };
    page.authorizationService = { getProfile: jest.fn(async () => ({ trees: [] })) };
    page.mapService = {
      // The layer starts loading as soon as the map exists; it can finish while initPage awaits.
      initMap: jest.fn(async () => {
        if (options.loadDuringInitMap) setTimeout(loadLayer, 0);
        return mapa;
      }),
      addClickFunctionToEditableLayers: jest.fn(),
    };
    page.treeviewService = { createLayersTreeData: () => [], createBackgroundsTreeData: () => [] };
    page.databaseService = {
      getEditionsByAppAndTer: jest.fn(() => new Promise((resolve) => setTimeout(() => resolve([savedInsert]), 5))),
    };
    return { page, layer, loadLayer };
  }

  it('puts the saved edits on the map when the layer finishes loading before initPage is done', async () => {
    const { page } = pageWithSavedInsert({ loadDuringInitMap: true });

    await page.initPage();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(page.canUpload()).toBe(true);
    expect(page.featureEditions['task/1'].inserts[0].getAttributes()).toEqual({ code: 'E2E-NEW' });
  });

  it('keeps upload off until the layer with the saved edits has loaded them onto the map', async () => {
    const { page, loadLayer } = pageWithSavedInsert();

    await page.initPage();

    expect(page.canUpload()).toBe(false);
    expect(page.canUploadLayer('task/1')).toBe(false);

    loadLayer();

    expect(page.canUpload()).toBe(true);
    expect(page.canUploadLayer('task/1')).toBe(true);
    expect(page.featureEditions['task/1'].inserts[0].getAttributes()).toEqual({ code: 'E2E-NEW' });
  });

  it('puts the saved edits on the map once when the layer loads again', async () => {
    const { page, loadLayer } = pageWithSavedInsert();
    await page.initPage();

    loadLayer();
    const restored = page.featureEditions['task/1'].inserts[0];
    loadLayer();

    expect(page.featureEditions['task/1'].inserts).toEqual([restored]);
    expect(page.mapa.getImpl().getAllLayerInGroup()[0].addFeatures).toHaveBeenCalledTimes(1);
  });

  it('leaves upload on for saved edits of a layer that is not on the map', async () => {
    const { page } = pageWithSavedInsert();
    page.mapService.initMap = jest.fn(async () => ({ getImpl: () => ({ getAllLayerInGroup: () => [] }) }));

    await page.initPage();

    expect(page.canUpload()).toBe(true);
  });
});

describe('MapPage upload', () => {
  function uploadPage(saveFeatures: () => Promise<any>): any {
    const page = Object.create(MapPage.prototype) as any;
    page.featureEditions = { points: { inserts: [{}], updates: [], deletes: [] } };
    page.layersRestoringEditions = new Set();
    page.app = { id: 1 };
    page.ter = { id: 2 };
    page.networkConnected = true;
    page.mapa = {
      getImpl: () => ({ getAllLayerInGroup: () => [{ idLayer: 'points', name: 'Points' }] }),
      getProjection: () => ({ code: 'EPSG:25831' }),
    };
    page.languageService = { translateTag: () => of('text'), translateTagWithParams: () => of('text') };
    page.getWfsTransactionSummary = () => ({});
    page.databaseService = { deleteEditionsByLayer: jest.fn(async () => {}) };
    page.wfsService = { saveFeatures: jest.fn(saveFeatures) };
    page.overlay = { present: jest.fn(async () => {}), dismiss: jest.fn(async () => {}) };
    page.loadingCtrl = { create: jest.fn(async () => page.overlay) };
    return page;
  }

  it.each(['saveAllFeatures', 'saveFeaturesByLayerId'])('%s sends the edits once when it is tapped twice', async (upload) => {
    const page = uploadPage(async () => ({ status: 200 }));

    await Promise.all([page[upload]('points'), page[upload]('points')]);

    expect(page.wfsService.saveFeatures).toHaveBeenCalledTimes(1);
    expect(page.saveSuccesses).toHaveLength(1);
    expect(page.isSaveModalOpen).toBe(true);
  });

  it('covers the map until the upload ends, so no edit is saved while it runs', async () => {
    const page = uploadPage(async () => {
      expect(page.overlay.present).toHaveBeenCalledTimes(1);
      expect(page.overlay.dismiss).not.toHaveBeenCalled();
      return { status: 200 };
    });

    await page.saveAllFeatures();

    expect(page.saveErrors).toEqual([]);
    expect(page.overlay.dismiss).toHaveBeenCalledTimes(1);
  });

  it('can upload again after a failed upload', async () => {
    const page = uploadPage(async () => {
      throw new Error('no answer');
    });
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined).mockImplementationOnce(() => undefined);

    await page.saveAllFeatures();
    await page.saveAllFeatures();

    expect(page.wfsService.saveFeatures).toHaveBeenCalledTimes(2);
    expect(page.featureEditions.points.inserts).toHaveLength(1);
  });
});
