import Ajv2020, { ValidateFunction } from 'ajv/dist/2020';

/**
 * Options schema of a UI control (STM_TSK_UI.TUI_SCHEMA): a closed JSON Schema whose properties
 * are the options a basic task may store as {name, type, value} rows.
 *
 * The backend applies the same checks (TaskUiOptionsChecker); both are tested against
 * sitmun-backend/src/test/resources/task-ui/sitna.printMap.cases.json.
 */
export interface UiOptionsSchema {
  properties: Record<string, OptionSchema>;
  $defs?: Record<string, OptionSchema>;
  'x-sitmun'?: { owner?: string; version?: number; order?: string[]; viewerOnly?: string[] };
  [keyword: string]: unknown;
}

export interface OptionSchema {
  title?: string;
  description?: string;
  type?: string;
  enum?: unknown[];
  pattern?: string;
  default?: unknown;
  properties?: Record<string, OptionSchema>;
  oneOf?: OptionSchema[];
  $ref?: string;
  'x-sitmun-types'?: string[];
  'x-sitmun-refs'?: string[];
  [keyword: string]: unknown;
}

/** A stored row, 1.3.0 format. Value is text, except JSON null for the null type. */
export interface OptionRow {
  name: string;
  type: string;
  value: string | null;
}

export interface RowCheck {
  index: number;
  row: unknown;
  name: string | null;
  /** The converted value, when the row could be read. */
  value?: unknown;
  /** Why the schema rejects the row, in words for logs; absent when accepted. */
  problem?: string;
  /** The same reason as a code, for translated messages; absent when accepted. */
  code?: ProblemCode;
}

/**
 * notRow: not a {name, type, value} row; notDeclared: no such option; duplicate: name stored
 * before; type: row type not listed; parse: value does not read as its type; reference: SITMUN
 * reference not listed; value: the value fails the option's schema.
 */
export type ProblemCode = 'notRow' | 'notDeclared' | 'duplicate' | 'type' | 'parse' | 'reference' | 'value';

export const ROW_TYPE_SITMUN = 'sitmun';
const SITMUN_KEYWORDS = ['x-sitmun', 'x-sitmun-types', 'x-sitmun-refs', 'x-sitmun-layer', 'x-sitmun-editor'];

const ajv = new Ajv2020({ strict: true, allErrors: false });
SITMUN_KEYWORDS.forEach((keyword) => ajv.addKeyword(keyword));
const compiled = new Map<string, ValidateFunction>();

function isRow(row: unknown): row is OptionRow {
  return !!row && typeof row === 'object' && !Array.isArray(row)
    && typeof (row as OptionRow).name === 'string'
    && typeof (row as OptionRow).type === 'string';
}

/** Reads a row's value by its row type, or throws when it does not parse. */
export function convertRow(row: OptionRow): unknown {
  switch (row.type) {
    case 'string':
      if (typeof row.value !== 'string') throw new Error('not a string');
      return row.value;
    case 'null':
      if (row.value !== null) throw new Error('not null');
      return null;
    case 'number':
    case 'boolean':
    case 'array':
    case 'object':
    case ROW_TYPE_SITMUN: {
      if (typeof row.value !== 'string') throw new Error('not text');
      const value = JSON.parse(row.value);
      const ok = row.type === 'number' ? typeof value === 'number'
        : row.type === 'boolean' ? typeof value === 'boolean'
          : row.type === 'array' ? Array.isArray(value)
            : !!value && typeof value === 'object' && !Array.isArray(value);
      if (!ok) throw new Error(`not ${row.type}`);
      return value;
    }
    default:
      throw new Error(`unknown type ${row.type}`);
  }
}

/** First error of {@code value} against option {@code name}, or null when it meets the schema. */
export function checkValue(schema: UiOptionsSchema, name: string, value: unknown): string | null {
  const option = schema.properties?.[name];
  if (!option) {
    return 'not declared';
  }
  return checkOption(schema.$defs ? { ...option, $defs: schema.$defs } : option, value);
}

/** First error of {@code value} against a subschema, or null when it meets it. */
export function checkOption(subschema: OptionSchema, value: unknown): string | null {
  const key = JSON.stringify(subschema);
  let validate = compiled.get(key);
  if (!validate) {
    validate = ajv.compile(subschema);
    compiled.set(key, validate);
  }
  return validate(value) ? null : (validate.errors?.[0]?.message ?? 'invalid');
}

/** Checks each stored row as the backend does; the result keeps row order. */
export function checkRows(schema: UiOptionsSchema, rows: unknown[]): RowCheck[] {
  const seen = new Set<string>();
  return rows.map((row, index) => {
    if (!isRow(row)) {
      return { index, row, name: null, code: 'notRow', problem: 'not a {name, type, value} row' };
    }
    const result: RowCheck = { index, row, name: row.name };
    const option = schema.properties?.[row.name];
    if (!option) {
      return { ...result, code: 'notDeclared', problem: 'not declared' };
    }
    if (seen.has(row.name)) {
      return { ...result, code: 'duplicate', problem: 'stored more than once' };
    }
    seen.add(row.name);
    if (!(option['x-sitmun-types'] ?? []).includes(row.type)) {
      return { ...result, code: 'type', problem: `cannot be of type ${row.type}` };
    }
    let value: unknown;
    try {
      value = convertRow(row);
    } catch {
      return { ...result, code: 'parse', problem: `not a valid ${row.type}` };
    }
    const refs = option['x-sitmun-refs'] ?? [];
    const references = row.type === ROW_TYPE_SITMUN ? [value, ...findReferences(value)] : findReferences(value);
    for (const reference of references) {
      const ref = (reference as { sitmunRef?: unknown })?.sitmunRef;
      if (!refs.includes(ref as string)) {
        return { ...result, value, code: 'reference', problem: `reference ${String(ref)} not accepted` };
      }
    }
    const error = checkValue(schema, row.name, value);
    return error ? { ...result, value, code: 'value', problem: error } : { ...result, value };
  });
}

/**
 * SITMUN references in a value: objects with a `sitmunRef` key, at the top or nested in arrays and
 * objects, in document order; a reference is not searched inside. As SitmunReferences.find in the
 * backend.
 */
export function findReferences(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.flatMap(findReferences);
  }
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return 'sitmunRef' in object ? [object] : Object.values(object).flatMap(findReferences);
  }
  return [];
}

/** Option names in the order the schema asks for, then any others it declares. */
export function optionOrder(schema: UiOptionsSchema): string[] {
  const declared = Object.keys(schema.properties ?? {});
  const order = (schema['x-sitmun']?.order ?? []).filter((name) => declared.includes(name));
  return [...order, ...declared.filter((name) => !order.includes(name))];
}
