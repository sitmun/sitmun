import { readFileSync } from 'fs';
import { resolve } from 'path';

import { checkRows, checkValue, optionOrder, UiOptionsSchema } from './task-ui-options';

// The backend checker reads the same files, so the admin and the backend cannot drift apart.
const backend = resolve(__dirname, '../../../../../../sitmun-backend/src');
const read = (path: string) => JSON.parse(readFileSync(`${backend}/${path}`, 'utf8'));
const schema: UiOptionsSchema = read('main/resources/task-ui/sitna.printMap.schema.json');
type Case = { reason: string; valid: boolean; invalid?: string[]; rows: unknown[] };
const controls = ['sitna.printMap', 'sitna.layerCatalog', 'sitna.offlineMapMaker', 'sitna.measure', 'sitna.WFSEdit', 'sitna.dataLoader', 'sitna.multiFeatureInfo', 'sitna.threed', 'sitna.WFSQuery'];
const cases = controls.flatMap((control) => {
  const controlSchema: UiOptionsSchema = read(`main/resources/task-ui/${control}.schema.json`);
  return (read(`test/resources/task-ui/${control}.cases.json`) as Case[])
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
