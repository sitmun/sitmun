import {
  checkRows,
  OptionRow,
  OptionSchema,
  optionOrder,
  ProblemCode,
  ROW_TYPE_SITMUN,
  UiOptionsSchema
} from './task-ui-options';

/** How an option is edited, chosen from its schema keywords. */
export type OptionField =
  | { kind: 'text'; name: string; option: OptionSchema; key: string }
  | { kind: 'boolean'; name: string; option: OptionSchema; key: string }
  /** Holds the typed text; the row stores it once it reads as a JSON number. */
  | { kind: 'number'; name: string; option: OptionSchema; key: string }
  | { kind: 'enum'; name: string; option: OptionSchema; key: string; values: unknown[] }
  | { kind: 'choice'; name: string; option: OptionSchema; key: string; choices: Choice[] }
  | { kind: 'group'; name: string; option: OptionSchema; key: string; fields: OptionField[] }
  | { kind: 'raw'; name: string; option: OptionSchema; key: string; rowType: string };

/** One branch of a oneOf option; 'default' stores no row. */
export type Choice =
  | { kind: 'default'; key: 'default' }
  | { kind: 'text'; key: string; option: OptionSchema }
  | { kind: 'null'; key: string; option: OptionSchema }
  /** A SITMUN reference; with `id`, the reference names one record, such as a layer. */
  | { kind: 'ref'; key: string; ref: string; description?: string; id: boolean }
  /** A branch with a single enum value, such as `false`: choosing it stores that value. */
  | { kind: 'value'; key: string; option: OptionSchema; value: unknown }
  /** An object branch: its properties are fields, and the row stores those that are set. */
  | { kind: 'object'; key: string; option: OptionSchema; fields: OptionField[] };

export interface ChoiceState {
  choice: string;
  text: string;
  /** The record a reference with an id names. */
  id?: number | null;
  /** Typed text of an object branch's fields, by property name. */
  fields?: Record<string, string>;
}

/** A stored row the schema rejects and the editor cannot show: it is not sent to the viewer. */
export interface NotSentRow {
  index: number;
  row: unknown;
  name: string;
  problem: string;
  code: ProblemCode;
}

/**
 * Editing state for the rows of a basic task whose UI control declares its options.
 *
 * Rows keep their stored order. A row the user does not touch is written back unchanged; new
 * rows follow in the schema's order. Rows the editor cannot show are listed until removed.
 */
export class UiOptionsEditor {
  readonly fields: OptionField[];
  readonly values: Record<string, unknown> = {};
  notSent: NotSentRow[] = [];

  private readonly owner = new Map<number, string>();
  private readonly touched = new Set<string>();
  private removed = false;

  constructor(readonly schema: UiOptionsSchema, private readonly stored: unknown[]) {
    this.fields = optionOrder(schema).map((name) => fieldFor(name, schema.properties[name], schema, name));
    for (const check of checkRows(schema, stored)) {
      const field = this.fields.find((f) => f.name === check.name);
      const state = field && !blocking(check.code) ? stateFor(field, check.row as OptionRow, check.value) : undefined;
      if (field && state !== undefined) {
        this.owner.set(check.index, field.name);
        this.values[field.name] = state;
      } else {
        this.notSent.push({ index: check.index, row: check.row, name: check.name ?? '?', problem: check.problem ?? '', code: check.code ?? 'value' });
      }
    }
  }

  /** Records a new value for an option. */
  set(name: string, value: unknown): void {
    this.values[name] = value;
    this.touched.add(name);
  }

  /** Whether the user changed the option; a stored value counts as not edited. */
  edited(name: string): boolean {
    return this.touched.has(name);
  }

  remove(entry: NotSentRow): void {
    this.notSent = this.notSent.filter((item) => item !== entry);
    this.removed = true;
  }

  /** Why the option's current value does not meet the schema, or null. */
  error(name: string): string | null {
    const field = this.fields.find((f) => f.name === name);
    const row = field ? rowFor(field, this.values[name]) : null;
    if (!row) {
      return null;
    }
    try {
      return checkRows(this.schema, [row])[0].problem ?? null;
    } catch {
      return 'invalid';
    }
  }

  get dirty(): boolean {
    return this.removed || this.touched.size > 0;
  }

  get valid(): boolean {
    return this.notSent.length === 0 && this.fields.every((f) => this.error(f.name) === null);
  }

  /** The rows to store. */
  rows(): unknown[] {
    const kept = new Set(this.notSent.map((entry) => entry.index));
    const rows: unknown[] = [];
    this.stored.forEach((row, index) => {
      const name = this.owner.get(index);
      if (name === undefined) {
        if (kept.has(index)) rows.push(row);
      } else if (!this.touched.has(name)) {
        rows.push(row);
      } else {
        const next = rowFor(this.field(name), this.values[name]);
        if (next) rows.push(next);
      }
    });
    const owned = new Set(this.owner.values());
    for (const field of this.fields) {
      if (!owned.has(field.name)) {
        const next = rowFor(field, this.values[field.name]);
        if (next) rows.push(next);
      }
    }
    return rows;
  }

  private field(name: string): OptionField {
    return this.fields.find((f) => f.name === name) as OptionField;
  }
}

/** Problems that leave the row out of the editor: it cannot be shown as a value of the option. */
function blocking(code: ProblemCode | undefined): boolean {
  return !!code && code !== 'value';
}

function lastSegment(text: string | undefined): string | undefined {
  return text?.split('.').pop();
}

function fieldFor(name: string, option: OptionSchema, schema: UiOptionsSchema, key: string): OptionField {
  if (option.oneOf) {
    const choices: Choice[] = [{ kind: 'default', key: 'default' }];
    for (const branch of option.oneOf) {
      const target = branch.$ref ? schema.$defs?.[branch.$ref.replace('#/$defs/', '')] : branch;
      if (branch.$ref && target?.properties?.['sitmunRef']) {
        for (const ref of option['x-sitmun-refs'] ?? []) {
          choices.push({ kind: 'ref', key: ref.split('.')[0], ref, description: branch.description, id: !!target?.properties?.['id'] });
        }
      } else if (branch.enum?.length === 1) {
        // A value equal to the default would repeat the Viewer default choice.
        if (branch.enum[0] !== option.default) {
          choices.push({ kind: 'value', key: lastSegment(branch.title) ?? String(branch.enum[0]), option: branch, value: branch.enum[0] });
        }
      } else if (branch.type === 'object' && branch.properties) {
        const choiceKey = lastSegment(branch.title) ?? 'object';
        const fields = Object.entries(branch.properties)
          .map(([sub, subOption]) => fieldFor(sub, subOption, schema, `${key}-${choiceKey}-${sub}`));
        choices.push({ kind: 'object', key: choiceKey, option: branch, fields });
      } else if (branch.type === 'null') {
        choices.push({ kind: 'null', key: lastSegment(branch.title) ?? 'none', option: branch });
      } else if (branch.type === 'string') {
        choices.push({ kind: 'text', key: lastSegment(branch.title) ?? 'text', option: branch });
      }
    }
    return { kind: 'choice', name, option, key, choices };
  }
  if (option.enum) {
    return { kind: 'enum', name, option, key, values: option.enum };
  }
  if (option.type === 'object' && option.properties) {
    const fields = Object.entries(option.properties)
      .map(([sub, subOption]) => fieldFor(sub, subOption, schema, `${key}-${sub}`));
    return { kind: 'group', name, option, key, fields };
  }
  if (option.type === 'string') {
    return { kind: 'text', name, option, key };
  }
  if (option.type === 'boolean') {
    return { kind: 'boolean', name, option, key };
  }
  if (option.type === 'number' || option.type === 'integer') {
    return { kind: 'number', name, option, key };
  }
  return { kind: 'raw', name, option, key, rowType: option['x-sitmun-types']?.[0] ?? 'string' };
}

/** The editor state for a stored row, or undefined when the field cannot show it. */
function stateFor(field: OptionField, row: OptionRow, value: unknown): unknown {
  switch (field.kind) {
    case 'text':
      return typeof value === 'string' ? value : undefined;
    case 'enum':
      return field.values.includes(value) ? value : undefined;
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined;
    case 'number':
      return typeof value === 'number' ? row.value : undefined;
    case 'raw':
      return row.value ?? '';
    case 'choice': {
      if (row.type === ROW_TYPE_SITMUN) {
        const { sitmunRef, id } = value as { sitmunRef?: string; id?: unknown };
        const choice = field.choices.find((c) => c.kind === 'ref' && c.ref === sitmunRef);
        if (!choice) return undefined;
        return choice.kind === 'ref' && choice.id
          ? { choice: choice.key, text: '', id: typeof id === 'number' ? id : null }
          : { choice: choice.key, text: '' };
      }
      // A boolean or number equal to the default has no choice of its own (see fieldFor).
      if ((typeof value === 'boolean' || typeof value === 'number') && value === field.option.default) {
        return { choice: 'default', text: '' };
      }
      const valueChoice = field.choices.find((c) => c.kind === 'value' && c.value === value);
      if (valueChoice) {
        return { choice: valueChoice.key, text: '' };
      }
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const objectChoice = field.choices.find((c) => c.kind === 'object');
        if (objectChoice?.kind !== 'object') return undefined;
        const entries = Object.entries(value as Record<string, unknown>);
        if (!entries.every(([sub]) => objectChoice.fields.some((f) => f.name === sub))) return undefined;
        const fields = Object.fromEntries(objectChoice.fields.map((f) => {
          const sub = (value as Record<string, unknown>)[f.name];
          return [f.name, sub === undefined ? '' : String(sub)];
        }));
        return { choice: objectChoice.key, text: '', fields };
      }
      const kind = value === null ? 'null' : typeof value === 'string' ? 'text' : undefined;
      const choice = field.choices.find((c) => c.kind === kind);
      return choice ? { choice: choice.key, text: typeof value === 'string' ? value : '' } : undefined;
    }
    case 'group': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
      const entries = Object.entries(value as Record<string, unknown>);
      const fits = entries.every(([sub, subValue]) => {
        const subField = field.fields.find((f) => f.name === sub);
        return !!subField && stateFor(subField, { name: sub, type: typeof subValue, value: null }, subValue) !== undefined;
      });
      return fits ? { ...(value as object) } : undefined;
    }
  }
}

/** The row for an editor state; null when the option is left unset. */
function rowFor(field: OptionField, state: unknown): OptionRow | null {
  const name = field.name;
  switch (field.kind) {
    case 'text':
      return typeof state === 'string' && state !== '' ? { name, type: 'string', value: state } : null;
    case 'enum':
      if (state === undefined || state === null || state === '') return null;
      return typeof state === 'string'
        ? { name, type: 'string', value: state }
        : { name, type: typeof state, value: JSON.stringify(state) };
    case 'boolean':
      return typeof state === 'boolean' ? { name, type: 'boolean', value: String(state) } : null;
    case 'number':
      return typeof state === 'string' && state.trim() !== '' ? { name, type: 'number', value: state.trim() } : null;
    case 'raw':
      return typeof state === 'string' && state !== '' ? { name, type: field.rowType, value: state } : null;
    case 'choice': {
      const current = state as ChoiceState | undefined;
      const choice = field.choices.find((c) => c.key === current?.choice);
      switch (choice?.kind) {
        case 'text':
          return { name, type: 'string', value: current?.text ?? '' };
        case 'null':
          return { name, type: 'null', value: null };
        case 'ref':
          return {
            name,
            type: ROW_TYPE_SITMUN,
            value: JSON.stringify(choice.id ? { sitmunRef: choice.ref, id: current?.id ?? null } : { sitmunRef: choice.ref })
          };
        case 'value':
          return { name, type: typeof choice.value, value: JSON.stringify(choice.value) };
        case 'object':
          return { name, type: 'object', value: JSON.stringify(objectValue(choice.fields, current?.fields ?? {})) };
        default:
          return null;
      }
    }
    case 'group': {
      const entries = Object.entries((state ?? {}) as Record<string, unknown>)
        .filter(([, value]) => value !== undefined && value !== null && value !== '');
      return entries.length ? { name, type: 'object', value: JSON.stringify(Object.fromEntries(entries)) } : null;
    }
  }
}

/**
 * The object an object branch stores: each field that is set, a number field read as JSON. Text
 * that does not read as a number is kept as text, so the check reports the field.
 */
function objectValue(fields: OptionField[], texts: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const text = (texts[field.name] ?? '').trim();
    if (text === '') continue;
    if (field.kind === 'number') {
      try {
        out[field.name] = JSON.parse(text);
      } catch {
        out[field.name] = text;
      }
    } else {
      out[field.name] = text;
    }
  }
  return out;
}
