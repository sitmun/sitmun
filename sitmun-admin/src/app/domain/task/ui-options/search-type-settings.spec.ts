import { fieldRow, searchTypeForm, searchTypeSettings, withLayerFields } from './search-type-settings';

describe('search type settings', () => {
  const onLayer = {
    layer: { sitmunRef: 'layer', id: 7, name: 'Places' },
    queryProperties: { firstQueryWord: ['nom'], secondQueryWord: ['mun'] },
    outputProperties: ['nom', 'mun'],
    dataIdProperty: ['gid'],
    suggestionTemplate: '{0} ({1})',
    suggestionListHeader: { labelKey: 'Places', colorSource: 'strokeColor' },
    styles: [{ point: { strokeColor: '#ff0000' } }],
    searchWeight: 4
  };

  it('reads each setting into its form field and keeps the others as JSON', () => {
    const form = searchTypeForm(onLayer, false);
    expect(form.layer).toEqual({ id: 7, name: 'Places' });
    expect(form.fields).toEqual([
      fieldRow('nom', { word1: true, show: true }),
      fieldRow('mun', { word2: true, show: true }),
      fieldRow('gid', { key: true })
    ]);
    expect(form.template).toBe('{0} ({1})');
    expect([form.header, form.colorSource]).toEqual(['Places', 'strokeColor']);
    expect(JSON.parse(form.styles)).toEqual(onLayer.styles);
    expect(JSON.parse(form.other)).toEqual({ searchWeight: 4 });
  });

  it('writes back the same settings it read', () => {
    const result = searchTypeSettings(searchTypeForm(onLayer, false), false);
    expect(result).toEqual({ settings: onLayer });
  });

  it('keeps a setting in a shape the form does not edit, such as a per-feature-type list, unchanged', () => {
    const settings = { outputProperties: { roads: ['name'] }, url: 'https://ide.example.org/wfs', parserPattern: '^a' };
    const form = searchTypeForm(settings, false);
    expect(form.fields).toEqual([]);
    expect(form.pattern).toBe('');
    expect(searchTypeSettings(form, false)).toEqual({ settings });
  });

  it('offers a loaded layer field after those listed, and keeps a listed field the layer lacks', () => {
    const rows = [fieldRow('old', { show: true }), fieldRow('nom', { word1: true })];
    expect(withLayerFields(rows, ['gid', 'nom']).map((row) => row.name)).toEqual(['old', 'nom', 'gid']);
  });

  it('needs a pattern that compiles on a custom type, and stores it', () => {
    const form = searchTypeForm({}, true);
    expect(searchTypeSettings(form, true)).toEqual({ problem: 'patternRequired' });
    form.pattern = '^[0-9';
    expect(searchTypeSettings(form, true)).toEqual({ problem: 'pattern' });
    form.pattern = '^[0-9]{14}$';
    expect(searchTypeSettings(form, true)).toEqual({ settings: { parserPattern: '^[0-9]{14}$' } });
  });

  it('refuses styles that are not a list and other settings that are not an object', () => {
    const form = searchTypeForm({}, false);
    form.styles = '{"point":{}}';
    expect(searchTypeSettings(form, false)).toEqual({ problem: 'styles' });
    form.styles = '';
    form.other = '[1]';
    expect(searchTypeSettings(form, false)).toEqual({ problem: 'other' });
  });

  it('stores no layer when none is chosen, and no empty list', () => {
    const form = searchTypeForm({}, false);
    form.fields = [fieldRow('nom')];
    expect(searchTypeSettings(form, false)).toEqual({ settings: {} });
  });
});
