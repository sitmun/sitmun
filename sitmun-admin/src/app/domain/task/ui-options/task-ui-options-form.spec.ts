import { readFileSync } from 'fs';
import { resolve } from 'path';

import { FormArray } from '@angular/forms';

import { UiOptionsSchema } from './task-ui-options';
import { OptionField, showsDefault, UiOptionsEditor } from './task-ui-options-editor';
import { addListItem, buildOptionsForm, listItemControl, rowControl } from './task-ui-options-form';

const read = (control: string): UiOptionsSchema => JSON.parse(readFileSync(
  resolve(__dirname, `../../../../../../sitmun-backend/src/main/resources/task-ui/${control}.schema.json`), 'utf8'));
const schema = read('sitna.printMap');

describe('buildOptionsForm', () => {
  it('starts a select on its schema default without storing it', () => {
    const editor = new UiOptionsEditor(schema, []);
    const form = buildOptionsForm(editor);
    expect(form.get(['legend', 'orientation'])?.value).toBe('portrait');
    expect(editor.rows()).toEqual([]);
    expect(editor.dirty).toBe(false);
  });

  it('stores a select value other than the default', () => {
    const editor = new UiOptionsEditor(schema, []);
    const form = buildOptionsForm(editor);
    form.get(['legend', 'orientation'])?.setValue('landscape');
    expect(editor.rows()).toEqual([{ name: 'legend', type: 'object', value: '{"orientation":"landscape"}' }]);
  });

  it('stores no row when a select is set back to its default', () => {
    const stored = [{ name: 'legend', type: 'object', value: '{"orientation":"landscape"}' }];
    const editor = new UiOptionsEditor(schema, stored);
    const form = buildOptionsForm(editor);
    expect(form.get(['legend', 'orientation'])?.value).toBe('landscape');
    form.get(['legend', 'orientation'])?.setValue('portrait');
    expect(editor.rows()).toEqual([]);
  });

  it('starts a text field on its default and stores only another value', () => {
    const editor = new UiOptionsEditor(schema, []);
    const form = buildOptionsForm(editor);
    const div = form.get('div');
    expect(div?.value).toBe('tc-slot-print');
    div?.setValue('my-print');
    expect(editor.rows()).toEqual([{ name: 'div', type: 'string', value: 'my-print' }]);
    div?.setValue('tc-slot-print');
    expect(editor.rows()).toEqual([]);
    div?.setValue('');
    expect(editor.rows()).toEqual([]);
  });

  it('keeps a stored default the user does not touch', () => {
    const stored = [{ name: 'legend', type: 'object', value: '{"orientation":"portrait"}' }];
    const editor = new UiOptionsEditor(schema, stored);
    buildOptionsForm(editor);
    expect(editor.rows()).toEqual(stored);
  });

  it('starts a boolean on its default and stores only the other value', () => {
    const editor = new UiOptionsEditor(read('sitna.layerCatalog'), []);
    expect(editor.fields.map((f) => [f.name, f.kind])).toEqual([['div', 'text'], ['enableSearch', 'boolean']]);
    const form = buildOptionsForm(editor);
    const search = form.get('enableSearch');
    expect(search?.value).toBe(true);
    search?.setValue(false);
    expect(editor.rows()).toEqual([{ name: 'enableSearch', type: 'boolean', value: 'false' }]);
    search?.setValue(true);
    expect(editor.rows()).toEqual([]);
  });

  it('reads a stored boolean', () => {
    const editor = new UiOptionsEditor(read('sitna.layerCatalog'), [{ name: 'enableSearch', type: 'boolean', value: 'false' }]);
    expect(buildOptionsForm(editor).get('enableSearch')?.value).toBe(false);
  });

  it('checks a number and stores it as a number row', () => {
    const editor = new UiOptionsEditor(read('sitna.offlineMapMaker'), []);
    expect(editor.fields.map((f) => [f.name, f.kind])).toEqual([
      ['div', 'text'], ['offlineMapHintDiv', 'text'], ['averageTileSize', 'number']]);
    const form = buildOptionsForm(editor);
    const size = form.get('averageTileSize');
    expect(size?.value).toBe('');
    size?.setValue('big');
    expect(size?.hasError('schema')).toBe(true);
    size?.setValue('0');
    expect(size?.hasError('schema')).toBe(true);
    expect(editor.valid).toBe(false);
    size?.setValue('50000');
    expect(size?.valid).toBe(true);
    expect(editor.rows()).toEqual([{ name: 'averageTileSize', type: 'number', value: '50000' }]);
    size?.setValue('');
    expect(editor.rows()).toEqual([]);
  });

  describe('selection modes: an object of booleans', () => {
    const multi = read('sitna.multiFeatureInfo');

    it('starts each mode on Not set and stores only the modes set', () => {
      const editor = new UiOptionsEditor(multi, []);
      const form = buildOptionsForm(editor);
      expect(form.get(['modes', 'polyline'])?.value).toBe('');
      form.get(['modes', 'polyline'])?.setValue(false);
      expect(editor.rows()).toEqual([{ name: 'modes', type: 'object', value: '{"polyline":false}' }]);
      expect(editor.valid).toBe(true);
    });

    it('stores no row when every mode is back to Not set', () => {
      const stored = [{ name: 'modes', type: 'object', value: '{"point":true}' }];
      const editor = new UiOptionsEditor(multi, stored);
      const form = buildOptionsForm(editor);
      expect(form.get(['modes', 'point'])?.value).toBe(true);
      form.get(['modes', 'point'])?.setValue('');
      expect(editor.rows()).toEqual([]);
    });

    it('lists a mode stored as an options object as not sent', () => {
      const stored = [{ name: 'modes', type: 'object', value: '{"polygon":{"active":true}}' }];
      const editor = new UiOptionsEditor(multi, stored);
      expect(editor.notSent.map((entry) => entry.name)).toEqual(['modes']);
    });
  });

  describe('elevation: a choice of off, on or custom settings', () => {
    const elevation = (control: string, stored: unknown[] = []) => {
      const editor = new UiOptionsEditor(read(control), stored);
      return { editor, form: buildOptionsForm(editor) };
    };

    it('offers each branch, and no second choice for a default value', () => {
      const choices = (control: string, name: string) => {
        const field = new UiOptionsEditor(read(control), []).fields.find((f) => f.name === name);
        return field?.kind === 'choice' ? field.choices.map((c) => c.key) : null;
      };
      expect(choices('sitna.measure', 'displayElevation')).toEqual(['default', 'off', 'on', 'custom']);
      expect(choices('sitna.WFSEdit', 'downloadElevation')).toEqual(['default', 'off', 'custom']);
    });

    it('stores off as a boolean row', () => {
      const { editor, form } = elevation('sitna.measure');
      form.get(['displayElevation', 'choice'])?.setValue('off');
      expect(editor.rows()).toEqual([{ name: 'displayElevation', type: 'boolean', value: 'false' }]);
    });

    it('stores custom settings as an object of the fields that are set', () => {
      const { editor, form } = elevation('sitna.measure');
      form.get(['displayElevation', 'choice'])?.setValue('custom');
      expect(form.get(['displayElevation', 'fields'])?.hasError('required')).toBe(true);
      expect(editor.valid).toBe(false);
      const resolution = form.get(['displayElevation', 'fields', 'resolution']);
      resolution?.setValue('0');
      expect(resolution?.hasError('schema')).toBe(true);
      resolution?.setValue('50');
      expect(resolution?.valid).toBe(true);
      expect(editor.valid).toBe(true);
      expect(editor.rows()).toEqual([{ name: 'displayElevation', type: 'object', value: '{"resolution":50}' }]);
    });

    it('rejects a number of points that is not whole', () => {
      const { editor, form } = elevation('sitna.measure');
      form.get(['displayElevation', 'choice'])?.setValue('custom');
      const points = form.get(['displayElevation', 'fields', 'sampleNumber']);
      points?.setValue('2.5');
      expect(points?.hasError('schema')).toBe(true);
      expect(editor.valid).toBe(false);
    });

    it('checks a custom field only while custom is chosen', () => {
      const { editor, form } = elevation('sitna.measure');
      form.get(['displayElevation', 'choice'])?.setValue('custom');
      form.get(['displayElevation', 'fields', 'resolution'])?.setValue('0');
      form.get(['displayElevation', 'choice'])?.setValue('off');
      expect(form.get('displayElevation')?.valid).toBe(true);
      expect(editor.valid).toBe(true);
    });

    it('reads stored custom settings into their fields', () => {
      const { editor, form } = elevation('sitna.measure', [
        { name: 'displayElevation', type: 'object', value: '{"resolution":25.5,"sampleNumber":200}' }]);
      expect(form.get(['displayElevation', 'choice'])?.value).toBe('custom');
      expect(form.get(['displayElevation', 'fields'])?.value).toEqual({ resolution: '25.5', sampleNumber: '200', services: [] });
      expect(editor.notSent).toEqual([]);
    });

    describe('services: an ordered list of SITNA services, each with an optional address', () => {
      const services = (form: ReturnType<typeof elevation>['form']) =>
        form.get(['displayElevation', 'fields', 'services']) as FormArray;
      const add = (form: ReturnType<typeof elevation>['form'], item: Record<string, string> = {}) =>
        addListItem(services(form), listOf('sitna.measure'), item, 'custom');
      const listOf = (control: string) => {
        const field = new UiOptionsEditor(read(control), []).fields.find((f) => f.name === 'displayElevation');
        const custom = field?.kind === 'choice' ? field.choices.find((c) => c.kind === 'object') : undefined;
        const list = custom?.kind === 'object' ? custom.fields.find((f) => f.name === 'services') : undefined;
        if (list?.kind !== 'list') throw new Error(`${control} has no services list`);
        return list as Extract<OptionField, { kind: 'list' }>;
      };
      const columnsOf = (control: string) => listOf(control).columns;

      it('lists the services SITNA knows, Google left out, and an address', () => {
        expect(columnsOf('sitna.measure').map((c) => [c.name, c.kind, c.required])).toEqual([
          ['name', 'enum', true], ['url', 'text', false]]);
        const name = columnsOf('sitna.measure')[0];
        expect(name.kind === 'enum' ? name.values : []).toEqual(['elevationServiceIDENA', 'elevationServiceIGNEs', 'elevationServiceIGNFr']);
      });

      it.each(['elevationServiceIDENA', 'elevationServiceIGNEs', 'elevationServiceIGNFr'])('stores %s alone', (name) => {
        const { editor, form } = elevation('sitna.measure');
        form.get(['displayElevation', 'choice'])?.setValue('custom');
        add(form, { name });
        expect(editor.valid).toBe(true);
        expect(editor.rows()).toEqual([{ name: 'displayElevation', type: 'object', value: JSON.stringify({ services: [{ name }] }) }]);
      });

      it('stores services in the order of the list, an address only where one is typed', () => {
        const { editor, form } = elevation('sitna.measure');
        form.get(['displayElevation', 'choice'])?.setValue('custom');
        form.get(['displayElevation', 'fields', 'resolution'])?.setValue('50');
        add(form, { name: 'elevationServiceIGNEs' });
        add(form, { name: 'elevationServiceIDENA', url: 'https://idena.example.org/ogc/wps' });
        expect(editor.rows()).toEqual([{
          name: 'displayElevation', type: 'object',
          value: '{"resolution":50,"services":[{"name":"elevationServiceIGNEs"},{"name":"elevationServiceIDENA","url":"https://idena.example.org/ogc/wps"}]}'
        }]);
      });

      it('needs a service and an https address', () => {
        const { editor, form } = elevation('sitna.measure');
        form.get(['displayElevation', 'choice'])?.setValue('custom');
        add(form);
        const item = services(form).at(0);
        expect(item.get('name')?.hasError('required')).toBe(true);
        item.get('name')?.setValue('elevationServiceIGNFr');
        item.get('url')?.setValue('http://alti.example.org');
        expect(item.get('url')?.hasError('pattern')).toBe(true);
        expect(editor.valid).toBe(false);
      });

      it('a list alone is enough for custom settings, and its items are checked only while custom is chosen', () => {
        const { editor, form } = elevation('sitna.measure');
        form.get(['displayElevation', 'choice'])?.setValue('custom');
        add(form);
        expect(form.get(['displayElevation', 'fields'])?.hasError('required')).toBe(false);
        form.get(['displayElevation', 'choice'])?.setValue('off');
        expect(form.get('displayElevation')?.valid).toBe(true);
        expect(editor.valid).toBe(true);
      });

      it('reads stored services into the list, in order', () => {
        const value = '{"services":[{"name":"elevationServiceIGNFr","url":"https://alti.example.org/elevation.json"},{"name":"elevationServiceIDENA"}]}';
        const { editor, form } = elevation('sitna.WFSQuery', [{ name: 'displayElevation', type: 'object', value }]);
        expect(form.get(['displayElevation', 'choice'])?.value).toBe('custom');
        expect(services(form).value).toEqual([
          { name: 'elevationServiceIGNFr', url: 'https://alti.example.org/elevation.json' },
          { name: 'elevationServiceIDENA', url: '' }]);
        expect(editor.notSent).toEqual([]);
        expect(editor.rows()).toEqual([{ name: 'displayElevation', type: 'object', value }]);
      });

      it('lists a stored service SITMUN does not offer as not sent', () => {
        const { editor } = elevation('sitna.measure', [
          { name: 'displayElevation', type: 'object', value: '{"services":[{"name":"elevationServiceGoogle"}]}' }]);
        expect(editor.notSent.map((entry) => entry.name)).toEqual(['displayElevation']);
      });
    });

    it('shows a stored value equal to the default as the Viewer default and keeps the row', () => {
      const stored = [{ name: 'downloadElevation', type: 'boolean', value: 'true' }];
      const { editor, form } = elevation('sitna.WFSEdit', stored);
      expect(form.get(['downloadElevation', 'choice'])?.value).toBe('default');
      expect(editor.rows()).toEqual(stored);
    });
  });

  describe('threed terrain: an object with a required field', () => {
    const IGN = 'https://qm-mdt.idee.es/1.0.0/terrain/';
    const stored = [{ name: 'terrain', type: 'object', value: '{"url":"https://example.org/t/"}' }];
    const threed = (rows: unknown[] = []) => {
      const editor = new UiOptionsEditor(read('sitna.threed'), rows);
      const form = buildOptionsForm(editor);
      return { editor, form, terrain: form.get('terrain') };
    };

    it('has text fields for its address and its attribution', () => {
      const { editor } = threed();
      const terrain = editor.fields.find((f) => f.name === 'terrain');
      expect(terrain?.kind === 'group' && terrain.fields.map((f) => [f.name, f.kind])).toEqual([['url', 'text'], ['attribution', 'text']]);
    });

    it('starts empty and stores no row: the viewer uses the declared default', () => {
      const { editor, form, terrain } = threed();
      expect(terrain?.value).toEqual({ url: '', attribution: '' });
      expect(form.valid).toBe(true);
      expect(editor.rows()).toEqual([]);
      const field = editor.fields.find((f) => f.name === 'terrain');
      expect(field && showsDefault(field)).toBe(true);
      expect(field?.option.default).toEqual({ url: IGN, attribution: 'CC BY 4.0 scne.es' });
    });

    it('stores the address', () => {
      const { editor, form, terrain } = threed();
      terrain?.get('url')?.setValue('https://example.org/t/');
      expect(form.valid).toBe(true);
      expect(editor.rows()).toEqual(stored);
    });

    it('stores an attribution with the address, and needs the address once the attribution is set', () => {
      const { editor, form, terrain } = threed();
      terrain?.get('attribution')?.setValue('Example terrain');
      expect(terrain?.get('url')?.hasError('required')).toBe(true);
      expect(form.valid).toBe(false);
      terrain?.get('url')?.setValue('https://example.org/t/');
      expect(form.valid).toBe(true);
      expect(editor.rows()).toEqual([{ name: 'terrain', type: 'object', value: '{"url":"https://example.org/t/","attribution":"Example terrain"}' }]);
    });

    it('refuses a plain http address', () => {
      const { terrain } = threed(stored);
      terrain?.get('url')?.setValue('http://example.org/t/');
      expect(terrain?.get('url')?.hasError('pattern')).toBe(true);
    });

    it('shows a stored terrain, keeps its row untouched, and stores none once emptied', () => {
      const { editor, form, terrain } = threed(stored);
      expect(terrain?.value).toEqual({ url: 'https://example.org/t/', attribution: '' });
      expect(editor.rows()).toEqual(stored);
      expect(editor.dirty).toBe(false);

      terrain?.setValue({ url: '', attribution: '' });
      expect(form.valid).toBe(true);
      expect(editor.rows()).toEqual([]);
    });

    it('does not tell a default its fields cannot show, as the selection modes', () => {
      const editor = new UiOptionsEditor(read('sitna.multiFeatureInfo'), []);
      const modes = editor.fields.find((f) => f.name === 'modes');
      expect(modes && showsDefault(modes)).toBe(false);
    });
  });

  describe('threed terrainFallback: a list of quantized meshes', () => {
    const QM = { type: 'QM', url: 'https://example.org/qm/', noDataValue: 0 };
    const OTHER = { type: 'QM', url: '//example.org/other/', noDataValue: -9999 };
    const threed = (rows: unknown[] = []) => {
      const editor = new UiOptionsEditor(read('sitna.threed'), rows);
      const form = buildOptionsForm(editor);
      const field = editor.fields.find((f) => f.name === 'terrainFallback');
      if (field?.kind !== 'list') throw new Error('terrainFallback is not a list');
      const items = form.get('terrainFallback') as FormArray;
      return { editor, form, field, items, add: () => { items.push(listItemControl(field)); return items.at(items.length - 1); } };
    };
    const rowOf = (...items: unknown[]) => [{ name: 'terrainFallback', type: 'array', value: JSON.stringify(items) }];

    it('has a column per property of a quantized mesh', () => {
      const { field } = threed();
      expect(field.columns.map((c) => [c.name, c.kind, c.required])).toEqual([
        ['type', 'enum', true],
        ['url', 'text', true],
        ['noDataValue', 'number', true],
      ]);
      expect(field.option.default).toEqual([]);
      expect(showsDefault(field)).toBe(false);
    });

    it('starts with no item and stores no row', () => {
      const { editor, form, items } = threed();
      expect(items.length).toBe(0);
      expect(form.valid).toBe(true);
      expect(editor.rows()).toEqual([]);
    });

    it('adds a quantized mesh, which needs an address and a no-data value', () => {
      const { editor, form, add } = threed();
      const item = add();
      expect(item.get('type')?.value).toBe('QM');
      expect(item.get('url')?.hasError('required')).toBe(true);
      expect(item.get('noDataValue')?.hasError('required')).toBe(true);
      expect(form.valid).toBe(false);

      item.patchValue({ url: QM.url, noDataValue: '0' });
      expect(form.valid).toBe(true);
      expect(editor.rows()).toEqual(rowOf(QM));

      item.get('noDataValue')?.setValue('none');
      expect(item.get('noDataValue')?.valid).toBe(false);
    });

    it('shows stored items in order and keeps their row untouched', () => {
      const { editor, items } = threed(rowOf(OTHER, QM));
      expect(items.length).toBe(2);
      expect(items.at(0).value).toMatchObject({ type: 'QM', url: OTHER.url, noDataValue: '-9999' });
      expect(items.at(1).value).toMatchObject({ type: 'QM', url: QM.url });
      expect(editor.rows()).toEqual(rowOf(OTHER, QM));
      expect(editor.dirty).toBe(false);
    });

    it('stores no row once its last item is removed', () => {
      const { editor, items } = threed(rowOf(QM));
      items.removeAt(0);
      expect(editor.rows()).toEqual([]);
    });
  });

  describe('threed scenes: a list of items of one kind', () => {
    const threed = (rows: unknown[] = []) => {
      const editor = new UiOptionsEditor(read('sitna.threed'), rows);
      const form = buildOptionsForm(editor);
      const field = editor.fields.find((f) => f.name === 'scenes');
      if (field?.kind !== 'list') throw new Error('scenes is not a list');
      return { editor, form, field, items: form.get('scenes') as FormArray };
    };

    it('has a title, an address and a height, and no default', () => {
      const { field } = threed();
      expect(field.columns.map((c) => [c.name, c.kind, c.required])).toEqual([
        ['title', 'text', true], ['url', 'text', true], ['height', 'number', false],
      ]);
      expect(showsDefault(field)).toBe(false);
    });

    it('stores a scene once it has a title and an address', () => {
      const { editor, form, field, items } = threed();
      items.push(listItemControl(field));
      expect(form.valid).toBe(false);
      items.at(0).patchValue({ title: 'Buildings', url: '//example.org/b/tileset.json' });
      expect(form.valid).toBe(true);
      expect(editor.rows()).toEqual([{ name: 'scenes', type: 'array', value: '[{"title":"Buildings","url":"//example.org/b/tileset.json"}]' }]);

      items.at(0).get('height')?.setValue('40');
      expect(editor.rows()).toEqual([{ name: 'scenes', type: 'array', value: '[{"title":"Buildings","url":"//example.org/b/tileset.json","height":40}]' }]);
    });
  });

  describe('threed baseLayer: one layer picked from a search', () => {
    const stored = [{ name: 'baseLayer', type: 'sitmun', value: '{"sitmunRef":"layer","id":10003}' }];
    const threed = (rows: unknown[] = []) => {
      const editor = new UiOptionsEditor(read('sitna.threed'), rows);
      const form = buildOptionsForm(editor);
      return { editor, form, layer: form.get('baseLayer') };
    };

    it('is a reference to a layer', () => {
      const { editor } = threed();
      expect(editor.fields.map((f) => [f.name, f.kind, f.kind === 'ref' && f.ref])[0]).toEqual(['baseLayer', 'ref', 'layer']);
    });

    it('starts unset and stores the picked layer as a sitmun row', () => {
      const { editor, layer } = threed();
      expect(layer?.value).toBeNull();
      expect(editor.rows()).toEqual([]);
      layer?.setValue(10003);
      expect(layer?.valid).toBe(true);
      expect(editor.rows()).toEqual(stored);
    });

    it('shows a stored layer and keeps its row untouched', () => {
      const { editor, layer } = threed(stored);
      expect(layer?.value).toBe(10003);
      expect(editor.rows()).toEqual(stored);
      expect(editor.dirty).toBe(false);
    });

    it('does not accept text that names no layer, and a cleared search stores no row', () => {
      const { editor, layer } = threed(stored);
      layer?.setValue('pno');
      expect(layer?.hasError('required')).toBe(true);
      layer?.setValue('');
      expect(layer?.valid).toBe(true);
      expect(editor.rows()).toEqual([]);
    });

    describe('the name beside the id is a label', () => {
      const labelled = (name: string) => [{ name: 'baseLayer', type: 'sitmun', value: JSON.stringify({ sitmunRef: 'layer', id: 10003, name }) }];

      it('stores the picked layer with its current name', () => {
        const { editor, layer } = threed();
        editor.nameRecords('layer', [{ id: 10003, name: 'PNOA' }]);
        layer?.setValue(10003);
        expect(editor.rows()).toEqual(labelled('PNOA'));
      });

      it('takes a renamed layer\'s name on load without an edit: the next save writes it', () => {
        const { editor, form, layer } = threed(labelled('Old name'));
        expect(editor.recordName('layer', 10003)).toBe('Old name');
        editor.nameRecords('layer', [{ id: 10003, name: 'PNOA' }]);
        expect(editor.recordName('layer', 10003)).toBe('PNOA');
        expect(layer?.value).toBe(10003);
        expect(form.pristine).toBe(true);
        expect(editor.dirty).toBe(false);
        expect(editor.rows()).toEqual(labelled('PNOA'));
      });

      it('gives a stored row without a name its layer\'s name', () => {
        const { editor } = threed(stored);
        editor.nameRecords('layer', [{ id: 10003, name: 'PNOA' }]);
        expect(editor.dirty).toBe(false);
        expect(editor.rows()).toEqual(labelled('PNOA'));
      });

      it('keeps the stored name of a layer that no longer exists', () => {
        const { editor, form } = threed(labelled('Old name'));
        editor.nameRecords('layer', [{ id: 7, name: 'Topo' }]);
        expect(editor.recordName('layer', 10003)).toBe('Old name');
        expect(form.pristine).toBe(true);
        expect(editor.rows()).toEqual(labelled('Old name'));
      });
    });

    it('lists a stored reference of another kind as not sent', () => {
      const { editor } = threed([{ name: 'baseLayer', type: 'sitmun', value: '{"sitmunRef":"service","id":7}' }]);
      expect(editor.notSent.map((e) => [e.name, e.code])).toEqual([['baseLayer', 'reference']]);
    });
  });

  describe('wmsSuggestions: one table row per suggested service', () => {
    const value = (groups: unknown) => ({ name: 'wmsSuggestions', type: 'array', value: JSON.stringify(groups) });
    const service = (id: number) => ({ sitmunRef: 'service', id });
    const stored = [value([
      { group: 'Nacional', items: [{ name: 'Mapa base', url: service(7) }, { name: 'PNOA', url: service(2) }] },
      { items: [{ name: 'Catastro', url: service(9) }] }
    ])];
    const loader = (rows: unknown[] = []) => {
      const editor = new UiOptionsEditor(read('sitna.dataLoader'), rows);
      const field = editor.fields.find((f) => f.name === 'wmsSuggestions');
      if (field?.kind !== 'rows') throw new Error(`not rows: ${field?.kind}`);
      const form = buildOptionsForm(editor);
      return { editor, form, field, rows: form.get('wmsSuggestions') as FormArray };
    };

    it('declares a table of name and service, grouped by group', () => {
      const { field } = loader();
      expect(field.columns.map((c) => [c.name, c.kind, c.required])).toEqual([['name', 'text', true], ['url', 'ref', true]]);
      expect(field.groupBy.name).toBe('group');
      expect(field.rows).toBe('items');
    });

    it('starts with no rows and stores nothing', () => {
      const { editor, rows } = loader();
      expect(rows.length).toBe(0);
      expect(editor.rows()).toEqual([]);
      expect(editor.valid).toBe(true);
    });

    it('shows stored groups as rows and keeps them untouched', () => {
      const { editor, rows } = loader(stored);
      expect(rows.value).toEqual([
        { name: 'Mapa base', url: 7, group: 'Nacional' },
        { name: 'PNOA', url: 2, group: 'Nacional' },
        { name: 'Catastro', url: 9, group: '' }
      ]);
      expect(editor.notSent).toEqual([]);
      expect(editor.rows()).toEqual(stored);
    });

    it('stores rows with the same group together, in the order groups first appear', () => {
      const { editor, field, rows } = loader();
      rows.push(rowControl(field, { name: 'A', url: 1, group: 'Uno' }));
      rows.push(rowControl(field, { name: 'B', url: 2, group: '' }));
      rows.push(rowControl(field, { name: 'C', url: 3, group: 'Uno' }));
      expect(editor.valid).toBe(true);
      expect(editor.rows()).toEqual([value([
        { group: 'Uno', items: [{ name: 'A', url: service(1) }, { name: 'C', url: service(3) }] },
        { items: [{ name: 'B', url: service(2) }] }
      ])]);
    });

    it('stores a moved row in its new place', () => {
      const { editor, rows } = loader(stored);
      const moved = rows.at(1);
      rows.removeAt(1, { emitEvent: false });
      rows.insert(0, moved);
      expect(editor.rows()).toEqual([value([
        { group: 'Nacional', items: [{ name: 'PNOA', url: service(2) }, { name: 'Mapa base', url: service(7) }] },
        { items: [{ name: 'Catastro', url: service(9) }] }
      ])]);
    });

    it('needs a name and a picked service; typed text is not a service', () => {
      const { editor, field, rows } = loader();
      rows.push(rowControl(field));
      const row = rows.at(0);
      expect(row.get('name')?.hasError('required')).toBe(true);
      expect(row.get('url')?.hasError('required')).toBe(true);
      row.patchValue({ name: 'Catastro', url: 'Catas' });
      expect(row.get('url')?.hasError('required')).toBe(true);
      expect(editor.valid).toBe(false);
      row.patchValue({ url: 9 });
      expect(editor.valid).toBe(true);
    });

    it('stores nothing once the last row is removed', () => {
      const { editor, rows } = loader(stored);
      rows.clear();
      expect(editor.rows()).toEqual([]);
    });

    it('lists a typed address as not sent', () => {
      const { editor } = loader([value([{ items: [{ name: 'IGN', url: 'www.ign.es/wms-inspire/ign-base' }] }])]);
      expect(editor.notSent.map((entry) => entry.name)).toEqual(['wmsSuggestions']);
    });

    describe('the name beside a service id is a label', () => {
      const named = (id: number, name?: string) => ({ sitmunRef: 'service', id, ...(name ? { name } : {}) });
      const suggestion = (url: unknown) => [value([{ items: [{ name: 'Base', url }] }])];

      it('stores a picked service with its current name', () => {
        const { editor, field, rows } = loader();
        editor.nameRecords('service', [{ id: 7, name: 'IGN base' }]);
        const row = rowControl(field);
        rows.push(row);
        row.patchValue({ name: 'Base', url: 7 });
        expect(editor.rows()).toEqual(suggestion(named(7, 'IGN base')));
      });

      it('takes a renamed service\'s name on load without an edit: the next save writes it', () => {
        const { editor, form } = loader(suggestion(named(7, 'Old name')));
        expect(editor.recordName('service', 7)).toBe('Old name');
        editor.nameRecords('service', [{ id: 7, name: 'IGN base' }]);
        expect(form.pristine).toBe(true);
        expect(editor.dirty).toBe(false);
        expect(editor.rows()).toEqual(suggestion(named(7, 'IGN base')));
      });

      it('gives a stored suggestion without a service name the service\'s name', () => {
        const { editor } = loader(suggestion(named(7)));
        editor.nameRecords('service', [{ id: 7, name: 'IGN base' }]);
        expect(editor.rows()).toEqual(suggestion(named(7, 'IGN base')));
      });

      it('keeps the stored name of a service that no longer exists, through an edit too', () => {
        const { editor, form, rows } = loader(suggestion(named(7, 'Old name')));
        editor.nameRecords('service', [{ id: 9, name: 'Catastro' }]);
        expect(editor.recordName('service', 7)).toBe('Old name');
        expect(form.pristine).toBe(true);
        expect(editor.rows()).toEqual(suggestion(named(7, 'Old name')));
        rows.at(0).get('name')?.setValue('Base map');
        expect(editor.rows()).toEqual([value([{ items: [{ name: 'Base map', url: named(7, 'Old name') }] }])]);
      });

      it('writes no name for a schema whose service reference declares none', () => {
        const schema = read('sitna.dataLoader');
        delete (schema.$defs?.['service'].properties as Record<string, unknown>)['name'];
        const editor = new UiOptionsEditor(schema, suggestion(named(7)));
        const form = buildOptionsForm(editor);
        editor.nameRecords('service', [{ id: 7, name: 'IGN base' }]);
        (form.get('wmsSuggestions') as FormArray).at(0).get('name')?.setValue('Base map');
        expect(editor.rows()).toEqual([value([{ items: [{ name: 'Base map', url: named(7) }] }])]);
      });
    });
  });

});
