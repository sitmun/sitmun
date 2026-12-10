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
});
