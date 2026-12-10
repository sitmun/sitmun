import { readFileSync } from 'fs';
import { resolve } from 'path';

import { UiOptionsSchema } from './task-ui-options';
import { UiOptionsEditor } from './task-ui-options-editor';
import { buildOptionsForm } from './task-ui-options-form';

const schema: UiOptionsSchema = JSON.parse(readFileSync(
  resolve(__dirname, '../../../../../../sitmun-backend/src/main/resources/task-ui/sitna.printMap.schema.json'), 'utf8'));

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
});
