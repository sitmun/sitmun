import { CartographyParameter, persistedCartographyParameter, withEditableFormatOptions } from './cartography-parameter.model';

describe('cartography parameter format options', () => {
  it('copies stored options onto the grid fields', () => {
    const row = new CartographyParameter();
    row.options = {fractionDigits: 0, padFractionDigits: false, dateStyle: null, width: 12};

    withEditableFormatOptions(row);

    expect(row.fractionDigits).toBe(0);
    expect(row.padFractionDigits).toBe(false);
    expect(row.dateStyle).toBeNull();
  });

  it('persists grid edits as options and keeps unknown keys', () => {
    const row = new CartographyParameter();
    row.name = 'etrsxmax';
    row.options = {width: 12};
    row.fractionDigits = 2;
    row.padFractionDigits = true;
    row.dateStyle = null;

    const saved = persistedCartographyParameter(row);

    expect(saved.options).toEqual({width: 12, fractionDigits: 2, padFractionDigits: true});
    expect(saved.fractionDigits).toBeUndefined();
    expect(row.fractionDigits).toBe(2);
  });

  it('persists image limits and keeps unknown keys', () => {
    const row = new CartographyParameter();
    row.options = {width: 12};
    row.fractionDigits = null;
    row.padFractionDigits = false;
    row.dateStyle = null;
    row.maxWidth = 240;
    row.maxHeight = 160;

    const saved = persistedCartographyParameter(row);

    expect(saved.options).toEqual({width: 12, maxWidth: 240, maxHeight: 160});
    expect(saved.maxWidth).toBeUndefined();
    expect(saved.maxHeight).toBeUndefined();
  });

  it('copies stored image limits onto the grid', () => {
    const row = new CartographyParameter();
    row.options = {maxWidth: 240, maxHeight: 0, width: 12};

    withEditableFormatOptions(row);

    expect(row.maxWidth).toBe(240);
    expect(row.maxHeight).toBeNull();
  });

  it('stores null when the grid has no options', () => {
    const row = new CartographyParameter();
    row.fractionDigits = null;
    row.padFractionDigits = false;
    row.dateStyle = null;

    expect(persistedCartographyParameter(row).options).toBeNull();
  });

  it('round-trips field settings through options and keeps only true flags', () => {
    const row = withEditableFormatOptions(Object.assign(new CartographyParameter(), {
      name: 'owner',
      options: { show: true, required: true, default: '#{USER_NAME}', setOn: 'createAndUpdate', layerGeometry: false }
    }));
    expect(row.show).toBe(true);
    expect(row.edit).toBe(false);
    expect(row.defaultValue).toBe('#{USER_NAME}');
    expect(row.setOn).toBe('createAndUpdate');

    row.edit = true;
    row.show = false;
    expect(persistedCartographyParameter(row).options).toEqual({
      edit: true,
      required: true,
      default: '#{USER_NAME}',
      setOn: 'createAndUpdate',
      layerGeometry: false
    });

    row.defaultValue = '  ';
    const cleared = persistedCartographyParameter(row);
    expect(cleared.options).toEqual({ edit: true, required: true, layerGeometry: false });
    expect(cleared).not.toHaveProperty('defaultValue');
  });
});
