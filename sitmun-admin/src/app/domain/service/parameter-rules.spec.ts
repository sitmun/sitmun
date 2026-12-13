import {
  allowedFromFields,
  describeAllowed,
  isInactive,
  overriddenSetting,
  readAllowed,
  rulesFor,
  takesAllowedValues,
  takesValue,
  writeAllowed,
} from './parameter-rules';

const english: Record<string, string> = {
  'entity.parameterRules.describe.enum': 'One of: {{values}}',
  'entity.parameterRules.describe.range': 'Number range: {{min}} – {{max}}',
  'entity.parameterRules.describe.pattern': 'Pattern: {{value}}',
  'entity.parameterRules.allowedUnreadable': 'Cannot be read',
};

function translate(key: string, params?: Record<string, unknown>): string {
  return Object.entries(params ?? {}).reduce(
    (text, [name, value]) => text.replace(`{{${name}}}`, String(value)),
    english[key] ?? key,
  );
}

describe('parameter rules', () => {
  it('offers NARROW on FILTER, ENV and VIEWPARAMS rows, where it stores a value', () => {
    expect(rulesFor('FILTER')).toContain('NARROW');
    expect(rulesFor(' filter ')).toContain('NARROW');
    expect(rulesFor('env')).toContain('NARROW');
    expect(rulesFor('VIEWPARAMS')).toContain('NARROW');
    expect(rulesFor('CQL_FILTER')).not.toContain('NARROW');
    expect(rulesFor(null)).not.toContain('NARROW');
    expect(takesValue('NARROW')).toBe(true);
  });

  it('takes the keys clients may add on a NARROW ENV or VIEWPARAMS row, not on a NARROW FILTER', () => {
    expect(takesAllowedValues('NARROW', 'ENV')).toBe(true);
    expect(takesAllowedValues('NARROW', 'viewparams')).toBe(true);
    expect(takesAllowedValues('NARROW', 'FILTER')).toBe(false);
    expect(takesAllowedValues('NARROW')).toBe(false);
    expect(takesAllowedValues('CLIENT')).toBe(true);
    expect(takesAllowedValues('FIXED', 'ENV')).toBe(false);
  });

  it('writes what the backend reads, and reads it back', () => {
    const cases = [
      allowedFromFields({ allowedKind: 'enum', allowedValues: ' color:default, color:grey ,' }),
      allowedFromFields({ allowedKind: 'range', allowedMin: '72', allowedMax: 300 }),
      allowedFromFields({ allowedKind: 'pattern', allowedPattern: '^EPSG:[0-9]+$' }),
    ];
    expect(cases.map(writeAllowed)).toEqual([
      '{"type":"enum","values":[{"value":"color:default"},{"value":"color:grey"}]}',
      '{"type":"range","min":72,"max":300}',
      '{"type":"pattern","value":"^EPSG:[0-9]+$"}',
    ]);
    expect(cases.map((allowed) => readAllowed(writeAllowed(allowed)))).toEqual(cases);
  });

  it('stores nothing when any value is allowed', () => {
    expect(writeAllowed(allowedFromFields({ allowedKind: 'any' }))).toBeNull();
    expect(readAllowed(null)).toEqual({ kind: 'any' });
  });

  it('does not read what the backend refuses', () => {
    for (const json of ['not json', '[]', '{"type":"enum","values":"a"}', '{"type":"range","min":1.5,"max":2}', '{"type":"x"}']) {
      expect(readAllowed(json)).toBeNull();
    }
  });

  it('describes a stored value in one line', () => {
    expect(describeAllowed('{"type":"enum","values":[{"value":"a","label":"A"},{"value":"b"}]}', translate)).toBe(
      'One of: a, b',
    );
    expect(describeAllowed('{"type":"range","min":72,"max":300}', translate)).toBe('Number range: 72 – 300');
    expect(describeAllowed(null, translate)).toBe('—');
    expect(describeAllowed('{', translate)).toBe('Cannot be read');
  });

  it('treats a row with no use or rule as inactive', () => {
    expect(isInactive({ use: 'REQUEST', rule: 'FIXED' })).toBe(false);
    expect(isInactive({ use: null, rule: 'FIXED' })).toBe(true);
    expect(isInactive({})).toBe(true);
  });

  it('names the setting a STYLES or STYLE row overrides, in any case', () => {
    expect(['STYLES', 'styles', 'Style'].map(overriddenSetting)).toEqual(['layerStyle', 'layerStyle', 'layerStyle']);
    expect(['ENV', 'STYLESHEET', 'STY_LE', '', null].map(overriddenSetting)).toEqual([null, null, null, null, null]);
  });
});
