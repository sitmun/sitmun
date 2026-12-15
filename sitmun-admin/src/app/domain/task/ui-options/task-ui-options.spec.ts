import { schemaCases, shippedSchema } from '@app/testing/shipped-task-ui-schemas';

import { checkRows, checkValue, optionOrder, UiOptionsSchema } from './task-ui-options';

const schema = shippedSchema<UiOptionsSchema>('sitna.printMap');
type Case = { reason: string; valid: boolean; invalid?: string[]; rows: unknown[] };
const controls = ['sitna.printMap', 'sitna.layerCatalog', 'sitna.offlineMapMaker', 'sitna.measure', 'sitna.WFSEdit', 'sitna.dataLoader', 'sitna.multiFeatureInfo', 'sitna.threed', 'sitna.WFSQuery'];
const cases = controls.flatMap((control) => {
  const controlSchema = shippedSchema<UiOptionsSchema>(control);
  return schemaCases<Case[]>(control)
    .map((c) => [`${control}: ${c.reason}`, controlSchema, c] as const);
});

describe('UI control options checked against TUI_SCHEMA', () => {
  it.each(cases)('%s', (_reason, controlSchema, c) => {
    const rejected = checkRows(controlSchema, c.rows).filter((r) => r.problem).map((r) => r.name);
    if (c.valid) {
      expect(rejected).toEqual([]);
    } else {
      expect([...rejected].sort()).toEqual([...(c.invalid ?? [])].sort());
    }
  });

  it('checks a single value against its option', () => {
    expect(checkValue(schema, 'div', 'print')).toBeNull();
    expect(checkValue(schema, 'div', '1 print')).not.toBeNull();
    expect(checkValue(schema, 'orientationDefault', 'landscape')).toBe('not declared');
  });

  it('lists options in the order the schema declares', () => {
    expect(optionOrder(schema)).toEqual(['div', 'logo', 'legend']);
  });
});
