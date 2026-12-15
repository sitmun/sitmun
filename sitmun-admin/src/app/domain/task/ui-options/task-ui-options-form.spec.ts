import { readFileSync } from 'fs';
import { resolve } from 'path';

import { FormArray } from '@angular/forms';

import { UiOptionsSchema } from './task-ui-options';
import { UiOptionsEditor } from './task-ui-options-editor';
import { buildOptionsForm, rowControl } from './task-ui-options-form';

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
      expect(form.get(['displayElevation', 'fields'])?.value).toEqual({ resolution: '25.5', sampleNumber: '200' });
      expect(editor.notSent).toEqual([]);
    });

    it('shows a stored value equal to the default as the Viewer default and keeps the row', () => {
      const stored = [{ name: 'downloadElevation', type: 'boolean', value: 'true' }];
      const { editor, form } = elevation('sitna.WFSEdit', stored);
      expect(form.get(['downloadElevation', 'choice'])?.value).toBe('default');
      expect(editor.rows()).toEqual(stored);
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
      expect(editor.fields.map((f) => [f.name, f.kind, f.kind === 'ref' && f.ref])).toEqual([['baseLayer', 'ref', 'layer']]);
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
