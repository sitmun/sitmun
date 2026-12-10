import { readFileSync } from 'fs';
import { resolve } from 'path';

import { UiOptionsSchema } from './task-ui-options';
import { UiOptionsEditor } from './task-ui-options-editor';
import { buildOptionsForm } from './task-ui-options-form';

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

  describe('layer: a reference to one cartography', () => {
    const layer = (stored: unknown[] = []) => {
      const editor = new UiOptionsEditor(read('sitna.WFSEdit'), stored);
      return { editor, form: buildOptionsForm(editor) };
    };

    it('offers none or a layer, and needs a layer once chosen', () => {
      const { editor, form } = layer();
      const field = editor.fields.find((f) => f.name === 'layer');
      expect(field?.kind === 'choice' && field.choices.map((c) => c.key)).toEqual(['default', 'cartography']);
      form.get(['layer', 'choice'])?.setValue('cartography');
      expect(form.get(['layer', 'id'])?.hasError('required')).toBe(true);
      expect(editor.valid).toBe(false);
    });

    it('stores the chosen layer as a sitmun row', () => {
      const { editor, form } = layer();
      form.get(['layer', 'choice'])?.setValue('cartography');
      form.get(['layer', 'id'])?.setValue(42);
      expect(editor.valid).toBe(true);
      expect(editor.rows()).toEqual([
        { name: 'layer', type: 'sitmun', value: '{"sitmunRef":"cartography","id":42}' }]);
    });

    it('reads a stored layer and stores nothing for none', () => {
      const { editor, form } = layer([
        { name: 'layer', type: 'sitmun', value: '{"sitmunRef":"cartography","id":42}' }]);
      expect(form.get(['layer', 'choice'])?.value).toBe('cartography');
      expect(form.get(['layer', 'id'])?.value).toBe(42);
      form.get(['layer', 'choice'])?.setValue('default');
      expect(editor.rows()).toEqual([]);
    });
  });
});
