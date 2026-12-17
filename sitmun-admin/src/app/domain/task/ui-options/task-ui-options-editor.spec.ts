import { shippedSchema } from '@app/testing/shipped-task-ui-schemas';

import { UiOptionsSchema } from './task-ui-options';
import { UiOptionsEditor } from './task-ui-options-editor';

const schema = shippedSchema<UiOptionsSchema>('sitna.printMap');

const logoUrl = { name: 'logo', type: 'string', value: 'file:///C:/logos/sitmun.png' };
const legendVisible = { name: 'legend', type: 'object', value: '{"visible":true}' };
const undeclared = { name: 'orientationDefault', type: 'string', value: 'landscape' };

describe('UiOptionsEditor', () => {
  it('builds one field per option, in the schema order', () => {
    const editor = new UiOptionsEditor(schema, []);
    expect(editor.fields.map((f) => [f.name, f.kind])).toEqual([
      ['div', 'text'], ['logo', 'choice'], ['legend', 'group']]);
    const logo = editor.fields[1];
    expect(logo.kind === 'choice' && logo.choices.map((c) => c.key)).toEqual(['default', 'url', 'none', 'application']);
  });

  it('shows an invalid value in its field and lists rows it cannot show', () => {
    const editor = new UiOptionsEditor(schema, [logoUrl, legendVisible, undeclared]);
    expect(editor.values['logo']).toEqual({ choice: 'url', text: 'file:///C:/logos/sitmun.png' });
    expect(editor.error('logo')).not.toBeNull();
    expect(editor.notSent.map((e) => e.name)).toEqual(['legend', 'orientationDefault']);
    expect(editor.valid).toBe(false);
  });

  it('writes untouched rows back unchanged and keeps rows until removed', () => {
    const stored = [undeclared, { name: 'div', type: 'string', value: 'print' }];
    const editor = new UiOptionsEditor(schema, stored);
    expect(editor.rows()).toEqual(stored);
    expect(editor.dirty).toBe(false);

    editor.remove(editor.notSent[0]);
    expect(editor.rows()).toEqual([stored[1]]);
    expect(editor.dirty).toBe(true);
    expect(editor.valid).toBe(true);
  });

  it('keeps stored order and appends new options in schema order', () => {
    const editor = new UiOptionsEditor(schema, [{ name: 'logo', type: 'string', value: 'assets/logos/print.png' }]);
    editor.set('legend', { orientation: 'landscape' });
    editor.set('div', 'print');
    editor.set('logo', { choice: 'application', text: '' });
    expect(editor.rows()).toEqual([
      { name: 'logo', type: 'sitmun', value: '{"sitmunRef":"application.logo"}' },
      { name: 'div', type: 'string', value: 'print' },
      { name: 'legend', type: 'object', value: '{"orientation":"landscape"}' },
    ]);
  });

  it('stores no logo as a JSON null and the viewer default as no row', () => {
    const editor = new UiOptionsEditor(schema, [{ name: 'logo', type: 'null', value: null }]);
    expect(editor.values['logo']).toEqual({ choice: 'none', text: '' });
    editor.set('logo', { choice: 'default', text: '' });
    expect(editor.rows()).toEqual([]);
  });

  it('flags an Element id that is not an id', () => {
    const editor = new UiOptionsEditor(schema, []);
    editor.set('div', '1 print');
    expect(editor.error('div')).not.toBeNull();
    expect(editor.valid).toBe(false);
  });
});

describe('UiOptionsEditor on search types', () => {
  const search = shippedSchema<UiOptionsSchema>('sitna.search');
  const onLayer = { layer: { sitmunRef: 'layer', id: 7 }, outputProperties: ['nom'] };

  it('edits each search type and the custom list as search-type fields; a 1.2 name names its current option', () => {
    const editor = new UiOptionsEditor(search, []);
    const kinds = Object.fromEntries(editor.fields.map((f) => [f.name, f.kind]));
    expect(kinds['placeName']).toBe('searchType');
    expect(kinds['customSearchTypes']).toBe('searchTypes');
    expect(kinds['placeHolder']).toBe('text');
    expect(kinds['minimumPatternLength']).toBe('number');
    const placename = editor.fields.find((f) => f.name === 'placename');
    expect(placename?.kind === 'searchType' && placename.currentName).toBe('placeName');
  });

  it('stores off as false, settings as an object and custom types as an array', () => {
    const editor = new UiOptionsEditor(search, []);
    editor.set('street', false);
    editor.set('placeName', onLayer);
    editor.set('customSearchTypes', [{ ...onLayer, parserPattern: '^a' }]);
    expect(editor.rows()).toEqual([
      { name: 'street', type: 'boolean', value: 'false' },
      { name: 'placeName', type: 'object', value: JSON.stringify(onLayer) },
      { name: 'customSearchTypes', type: 'array', value: JSON.stringify([{ ...onLayer, parserPattern: '^a' }]) }
    ]);
    expect(editor.valid).toBe(true);
  });

  it('moves a type stored under its 1.2 name to the current option on save', () => {
    const stored = [{ name: 'placename', type: 'object', value: JSON.stringify(onLayer) }];
    const editor = new UiOptionsEditor(search, stored);
    expect(editor.values['placename']).toEqual(onLayer);
    expect(editor.rows()).toEqual(stored);
    expect(editor.canRename('placename')).toBe(true);

    editor.rename('placename');
    expect(editor.rows()).toEqual([{ name: 'placeName', type: 'object', value: JSON.stringify(onLayer) }]);
    expect(editor.canRename('placename')).toBe(false);
  });

  it('takes null, as a form control holds for a type not set, as not set', () => {
    const editor = new UiOptionsEditor(search, [{ name: 'placename', type: 'boolean', value: 'false' }]);
    editor.set('placeName', null);
    expect(editor.canRename('placename')).toBe(true);
    editor.set('street', null);
    expect(editor.rows()).toEqual([{ name: 'placename', type: 'boolean', value: 'false' }]);
  });

  it('does not rename a 1.2 name whose current option is already set', () => {
    const editor = new UiOptionsEditor(search, [
      { name: 'placename', type: 'boolean', value: 'false' },
      { name: 'placeName', type: 'object', value: JSON.stringify(onLayer) }
    ]);
    expect(editor.canRename('placename')).toBe(false);
    editor.rename('placename');
    expect(editor.dirty).toBe(false);
  });

  it('reports a type stored as true or {} on its field', () => {
    const editor = new UiOptionsEditor(search, [{ name: 'town', type: 'object', value: '{}' }]);
    expect(editor.values['town']).toEqual({});
    expect(editor.error('town')).not.toBeNull();
  });
});
