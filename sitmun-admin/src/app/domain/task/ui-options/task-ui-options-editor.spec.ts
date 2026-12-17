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

  describe('sitna.search', () => {
    const search = shippedSchema<UiOptionsSchema>('sitna.search');
    const placename = { name: 'placename', type: 'object', value: '{"featureType":"toponyms","queryProperties":{"firstQueryWord":["nom"]}}' };

    it('edits each search type, legacy names too, as its JSON', () => {
      const editor = new UiOptionsEditor(search, [placename]);
      const kinds = Object.fromEntries(editor.fields.map((f) => [f.name, f.kind]));
      expect(kinds).toMatchObject({ municipality: 'raw', placename: 'raw', customSearchTypes: 'raw', minimumPatternLength: 'number' });
      expect(editor.values['placename']).toBe(placename.value);
      expect(editor.notSent).toEqual([]);
      expect(editor.rows()).toEqual([placename]);
    });

    it('stores a typed search type as the JSON type it reads as', () => {
      const editor = new UiOptionsEditor(search, []);
      editor.set('street', 'false');
      editor.set('town', '{"featureType":"towns"}');
      expect(editor.rows()).toEqual([
        { name: 'town', type: 'object', value: '{"featureType":"towns"}' },
        { name: 'street', type: 'boolean', value: 'false' },
      ]);
    });

    it('keeps the first type for text that is not JSON, so the check reports it', () => {
      const editor = new UiOptionsEditor(search, []);
      editor.set('street', 'off');
      expect(editor.rows()).toEqual([{ name: 'street', type: 'boolean', value: 'off' }]);
      expect(editor.error('street')).not.toBeNull();
    });
  });
});
