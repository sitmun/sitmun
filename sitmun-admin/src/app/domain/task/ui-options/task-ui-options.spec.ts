import { readFileSync } from 'fs';
import { resolve } from 'path';

import { checkRows, checkValue, optionOrder, UiOptionsSchema } from './task-ui-options';

// The backend checker reads the same files, so the admin and the backend cannot drift apart.
const backend = resolve(__dirname, '../../../../../../sitmun-backend/src');
const schema: UiOptionsSchema = JSON.parse(
  readFileSync(`${backend}/main/resources/task-ui/sitna.printMap.schema.json`, 'utf8'));
const cases: { reason: string; valid: boolean; invalid?: string[]; rows: unknown[] }[] = JSON.parse(
  readFileSync(`${backend}/test/resources/task-ui/sitna.printMap.cases.json`, 'utf8'));

describe('UI control options checked against TUI_SCHEMA', () => {
  it.each(cases.map((c) => [c.reason, c] as const))('%s', (_reason, c) => {
    const rejected = checkRows(schema, c.rows).filter((r) => r.problem).map((r) => r.name);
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
