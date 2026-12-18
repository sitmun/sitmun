import {
  checkRows,
  findReferences,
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
  /**
   * An array of groups edited as one table of rows (`x-sitmun-editor` kind `groupedRows`): each
   * row holds the `columns` of one item and its group's `groupBy` text. Rows with the same group
   * text are stored in one group, in the order the group first appears; empty stores no row.
   */
  | { kind: 'rows'; name: string; option: OptionSchema; key: string; groupBy: GroupByField; rows: string; columns: ItemField[] }
  /**
   * An array of closed objects edited as a list of items, each with the `columns` as its fields;
   * empty stores no row.
   */
  | { kind: 'list'; name: string; option: OptionSchema; key: string; columns: ItemField[] }
  /**
   * One record of a SITMUN reference kind, such as a layer, picked from a search by its id.
   * `labelled`: the reference also stores the record's name, shown when the id names no record.
   */
  | { kind: 'ref'; name: string; option: OptionSchema; key: string; ref: string; labelled: boolean }
  /**
   * A search type (`x-sitmun-editor` kind `searchType`): `false`, an object of settings, or not set.
   * `currentName`: the option a 1.2 name stands for, to which the editor can move the value.
   */
  | { kind: 'searchType'; name: string; option: OptionSchema; key: string; currentName?: string }
  /** The custom search types (`x-sitmun-editor` kind `searchTypes`): a list of settings objects. */
  | { kind: 'searchTypes'; name: string; option: OptionSchema; key: string }
  | { kind: 'raw'; name: string; option: OptionSchema; key: string; rowType: string };

/** The settings of one search type, as stored: its layer reference and SITNA's keys. */
export type SearchTypeSettings = Record<string, unknown>;

/** Editor state of a `searchType` field: off, its settings, or not set. */
export type SearchTypeState = false | SearchTypeSettings | undefined;

/**
 * A column of a `rows` or `list` field: a property of the items it holds. `required`: the item
 * schema requires it.
 */
interface ItemColumn {
  name: string;
  option: OptionSchema;
  key: string;
  required: boolean;
}

/**
 * A `number` holds the typed text, stored once it reads as a JSON number. A `ref` names one record
 * of a SITMUN reference kind, such as a service; `labelled` as for a top-level reference.
 */
export type ItemField =
  | ItemColumn & { kind: 'text' }
  | ItemColumn & { kind: 'number' }
  | ItemColumn & { kind: 'enum'; values: unknown[] }
  | ItemColumn & { kind: 'ref'; ref: string; labelled: boolean };

/** The optional text that names a group of rows, such as dataLoader's `group`. */
export interface GroupByField {
  name: string;
  option: OptionSchema;
  key: string;
}

/** Editor state of one row of a `rows` field: its columns and its group text, by property name. */
export type RowState = Record<string, string | number | null>;

/** The editor a schema declares for an option with `x-sitmun-editor`. */
type EditorDeclaration =
  | { kind: 'groupedRows'; groupBy: string; rows: string }
  | { kind: 'searchType'; currentName?: string }
  | { kind: 'searchTypes' };

/** Editor state of one item: text, an enum value or a record id, by property name. */
export type ItemState = Record<string, string | number | null>;

/** One branch of a oneOf option; 'default' stores no row. */
export type Choice =
  | { kind: 'default'; key: 'default' }
  | { kind: 'text'; key: string; option: OptionSchema }
  | { kind: 'null'; key: string; option: OptionSchema }
  | { kind: 'ref'; key: string; ref: string; description?: string }
  /** A branch with a single enum value, such as `false`: choosing it stores that value. */
  | { kind: 'value'; key: string; option: OptionSchema; value: unknown }
  /** An object branch: its properties are fields, and the row stores those that are set. */
  | { kind: 'object'; key: string; option: OptionSchema; fields: OptionField[] };

export interface ChoiceState {
  choice: string;
  text: string;
  /** An object branch's fields by property name: typed text, or the items of a `list` field. */
  fields?: Record<string, string | ItemState[]>;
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
  /** Options whose stored row has a record name that is out of date; not an edit. */
  private readonly renamed = new Set<string>();
  /** The references each stored row holds, by option name. */
  private readonly storedReferences = new Map<string, StoredReference[]>();
  /** Record names by reference kind and id: the stored labels, then the current names. */
  private readonly names = new Map<string, Map<number, string>>();
  private removed = false;

  constructor(readonly schema: UiOptionsSchema, private readonly stored: unknown[]) {
    this.fields = optionOrder(schema).map((name) => fieldFor(name, schema.properties[name], schema, name));
    for (const check of checkRows(schema, stored)) {
      const field = this.fields.find((f) => f.name === check.name);
      const state = field && !blocking(check.code) ? stateFor(field, check.row as OptionRow, check.value) : undefined;
      if (field && state !== undefined) {
        this.owner.set(check.index, field.name);
        this.values[field.name] = state;
        const references = findReferences(check.value) as StoredReference[];
        this.storedReferences.set(field.name, references);
        for (const reference of references) {
          if (typeof reference.id === 'number' && typeof reference.name === 'string') {
            this.namesOf(String(reference.sitmunRef)).set(reference.id, reference.name);
          }
        }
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

  /**
   * Whether a search type stored under a 1.2 name can move to the option it stands for: it has a
   * value and the current option has none.
   */
  canRename(name: string): boolean {
    const field = this.fields.find((f) => f.name === name);
    return field?.kind === 'searchType' && !!field.currentName
      && this.values[name] != null && this.values[field.currentName] == null;
  }

  /** Moves a search type stored under a 1.2 name to the option it stands for; the next save renames the row. */
  rename(name: string): void {
    const field = this.fields.find((f) => f.name === name);
    if (field?.kind !== 'searchType' || !field.currentName || !this.canRename(name)) {
      return;
    }
    this.set(field.currentName, this.values[name]);
    this.set(name, undefined);
  }

  /** Whether the user changed the option; a stored value counts as not edited. */
  edited(name: string): boolean {
    return this.touched.has(name);
  }

  /** The name of a record: its current one once loaded, else the label a stored row carries. */
  recordName(ref: string, id: number): string | undefined {
    return this.names.get(ref)?.get(id);
  }

  /**
   * Takes the current names of the records of a reference kind. A stored row that names one of
   * them under another name, or none, is written with the current names by the next save; that is
   * not an edit, so it does not make the editor dirty. A reference whose record is not among them
   * keeps its stored label.
   */
  nameRecords(ref: string, records: { id: number; name: string }[]): void {
    const current = new Map(records.map((record) => [record.id, record.name]));
    for (const field of this.fields) {
      const outdated = labels(field, ref) && (this.storedReferences.get(field.name) ?? []).some((reference) =>
        reference.sitmunRef === ref && typeof reference.id === 'number'
        && current.has(reference.id) && current.get(reference.id) !== reference.name);
      if (outdated) {
        this.renamed.add(field.name);
      }
    }
    const names = this.namesOf(ref);
    current.forEach((name, id) => names.set(id, name));
  }

  private namesOf(ref: string): Map<number, string> {
    let names = this.names.get(ref);
    if (!names) {
      names = new Map();
      this.names.set(ref, names);
    }
    return names;
  }

  remove(entry: NotSentRow): void {
    this.notSent = this.notSent.filter((item) => item !== entry);
    this.removed = true;
  }

  /** Why the option's current value does not meet the schema, or null. */
  error(name: string): string | null {
    const field = this.fields.find((f) => f.name === name);
    const row = field ? this.rowFor(field) : null;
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
      } else if (!this.touched.has(name) && !this.renamed.has(name)) {
        rows.push(row);
      } else {
        const next = this.rowFor(this.field(name));
        if (next) rows.push(next);
      }
    });
    const owned = new Set(this.owner.values());
    for (const field of this.fields) {
      if (!owned.has(field.name)) {
        const next = this.rowFor(field);
        if (next) rows.push(next);
      }
    }
    return rows;
  }

  private rowFor(field: OptionField): OptionRow | null {
    return rowFor(field, this.values[field.name], (ref, id) => this.recordName(ref, id));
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
  const editor = option['x-sitmun-editor'] as EditorDeclaration | undefined;
  if (editor?.kind === 'searchType') {
    return { kind: 'searchType', name, option, key, ...(editor.currentName ? { currentName: editor.currentName } : {}) };
  }
  if (editor?.kind === 'searchTypes') {
    return { kind: 'searchTypes', name, option, key };
  }
  if (option.oneOf) {
    const choices: Choice[] = [{ kind: 'default', key: 'default' }];
    for (const branch of option.oneOf) {
      const target = branch.$ref ? schema.$defs?.[branch.$ref.replace('#/$defs/', '')] : branch;
      if (branch.$ref && target?.properties?.['sitmunRef']) {
        for (const ref of option['x-sitmun-refs'] ?? []) {
          choices.push({ kind: 'ref', key: ref.split('.')[0], ref, description: branch.description });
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
      .map(([sub, subOption]) => fieldFor(sub, plainValue(subOption, schema), schema, `${key}-${sub}`));
    return { kind: 'group', name, option, key, fields };
  }
  if (editor?.kind === 'groupedRows') {
    const rows = groupedRowsField(name, option, schema, key, editor);
    if (rows) {
      return rows;
    }
  }
  const reference = recordReference(resolveRef(option, schema));
  if (reference) {
    return { kind: 'ref', name, option, key, ...reference };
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
  return listField(name, option, schema, key)
    ?? { kind: 'raw', name, option, key, rowType: option['x-sitmun-types']?.[0] ?? 'string' };
}

/** The subschema a local `$ref` names, or the schema itself. */
function resolveRef(option: OptionSchema | undefined, schema: UiOptionsSchema): OptionSchema | undefined {
  return option?.$ref ? schema.$defs?.[option.$ref.replace('#/$defs/', '')] : option;
}

/**
 * A text or number property written as a `$ref` with its own title: the subschema it names, under
 * that title. Any other property is returned as it is.
 */
function plainValue(property: OptionSchema, schema: UiOptionsSchema): OptionSchema {
  const target = resolveRef(property, schema);
  if (!property.$ref || !target || !['string', 'number', 'integer'].includes(target.type ?? '')) {
    return property;
  }
  const { $ref: _ref, ...own } = property;
  return { ...target, ...own };
}

/** A reference a stored value holds. */
interface StoredReference {
  sitmunRef?: unknown;
  id?: unknown;
  name?: unknown;
}

/** Gives the name of the record of a reference kind with an id, if known. */
type RecordNames = (ref: string, id: number) => string | undefined;

/**
 * The reference kind of a subschema that names one record, a `sitmunRef` and an `id`, and whether
 * it also takes the record's `name`; undefined for any other subschema.
 */
function recordReference(target: OptionSchema | undefined): { ref: string; labelled: boolean } | undefined {
  const ref = (target?.properties?.['sitmunRef']?.enum as string[] | undefined)?.[0];
  return ref && target?.properties?.['id'] ? { ref, labelled: !!target.properties['name'] } : undefined;
}

/** Whether the field stores the names of the records of kind `ref` it refers to. */
function labels(field: OptionField, ref: string): boolean {
  return field.kind === 'ref'
    ? field.ref === ref && field.labelled
    : (field.kind === 'rows' || field.kind === 'list') && field.columns.some((c) => c.kind === 'ref' && c.ref === ref && c.labelled);
}

/** A reference to a record, with the record's name when the field stores it and it is known. */
function referenceTo(field: { ref: string; labelled: boolean }, id: number, names: RecordNames): Record<string, unknown> {
  const name = field.labelled ? names(field.ref, id) : undefined;
  return { sitmunRef: field.ref, id, ...(name ? { name } : {}) };
}

/**
 * Columns for the objects a `rows` or `list` field holds, or null when a property has a shape the
 * editor cannot show; the option then falls back to its raw text.
 */
function itemFields(object: OptionSchema | undefined, schema: UiOptionsSchema, key: string): ItemField[] | null {
  if (object?.type !== 'object' || !object.properties) {
    return null;
  }
  const required = (object['required'] as string[] | undefined) ?? [];
  const fields: ItemField[] = [];
  for (const [name, property] of Object.entries(object.properties)) {
    const target = resolveRef(property, schema);
    const subKey = `${key}-${name}`;
    const isRequired = required.includes(name);
    const reference = recordReference(target);
    const option = plainValue(property, schema);
    if (reference) {
      fields.push({ kind: 'ref', name, option: property, key: subKey, required: isRequired, ...reference });
    } else if (option.enum) {
      fields.push({ kind: 'enum', name, option, key: subKey, required: isRequired, values: option.enum });
    } else if (option.type === 'string') {
      fields.push({ kind: 'text', name, option, key: subKey, required: isRequired });
    } else if (option.type === 'number' || option.type === 'integer') {
      fields.push({ kind: 'number', name, option, key: subKey, required: isRequired });
    } else {
      return null;
    }
  }
  return fields;
}

/** The `list` field of an array of closed objects; null when an item has a shape the list cannot show. */
function listField(name: string, option: OptionSchema, schema: UiOptionsSchema, key: string): OptionField | null {
  if (option.type !== 'array') {
    return null;
  }
  const columns = itemFields(resolveRef(option['items'] as OptionSchema | undefined, schema), schema, key);
  return columns && !columns.some((c) => c.kind === 'ref') ? { kind: 'list', name, option, key, columns } : null;
}

/**
 * The `rows` field a `groupedRows` declaration names, or null when the groups or their rows have a
 * shape the table cannot show; the option then falls back to the list editor.
 */
function groupedRowsField(
  name: string, option: OptionSchema, schema: UiOptionsSchema, key: string, editor: Extract<EditorDeclaration, { kind: 'groupedRows' }>
): OptionField | null {
  const group = resolveRef(option['items'] as OptionSchema | undefined, schema);
  const groupBy = resolveRef(group?.properties?.[editor.groupBy], schema);
  const rows = resolveRef(group?.properties?.[editor.rows], schema);
  if (group?.type !== 'object' || groupBy?.type !== 'string' || rows?.type !== 'array') {
    return null;
  }
  const columns = itemFields(resolveRef(rows['items'] as OptionSchema | undefined, schema), schema, `${key}-${editor.rows}`);
  if (!columns || columns.some((c) => c.name === editor.groupBy)) {
    return null;
  }
  return {
    kind: 'rows', name, option, key, rows: editor.rows, columns,
    groupBy: { name: editor.groupBy, option: groupBy, key: `${key}-${editor.groupBy}` }
  };
}

/** Rows of stored groups, in order, or undefined when a group does not fit the table. */
function rowsState(field: Extract<OptionField, { kind: 'rows' }>, value: unknown): RowState[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: RowState[] = [];
  for (const group of value) {
    if (!group || typeof group !== 'object' || Array.isArray(group)) return undefined;
    const object = group as Record<string, unknown>;
    if (!Object.keys(object).every((k) => k === field.groupBy.name || k === field.rows)) return undefined;
    const text = object[field.groupBy.name];
    if (text !== undefined && typeof text !== 'string') return undefined;
    const items = listState(field.columns, object[field.rows] ?? []);
    if (!items) return undefined;
    for (const item of items) {
      out.push({ ...(item as RowState), [field.groupBy.name]: (text as string | undefined) ?? '' });
    }
  }
  return out;
}

/**
 * The groups the rows store: rows with the same group text in one group, groups in the order they
 * first appear; a group with empty text stores no group name.
 */
function rowsValue(field: Extract<OptionField, { kind: 'rows' }>, rows: RowState[], names: RecordNames): Record<string, unknown>[] {
  const groups = new Map<string, ItemState[]>();
  for (const row of rows) {
    const text = String(row[field.groupBy.name] ?? '');
    const item: ItemState = { ...row };
    delete item[field.groupBy.name];
    groups.set(text, [...(groups.get(text) ?? []), item]);
  }
  return [...groups.entries()].map(([text, items]) => ({
    ...(text === '' ? {} : { [field.groupBy.name]: text }),
    [field.rows]: listValue(field.columns, items, names)
  }));
}

/** Editor state of stored items, or undefined when an item does not fit the columns. */
function listState(fields: ItemField[], value: unknown): ItemState[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items: ItemState[] = [];
  for (const element of value) {
    if (!element || typeof element !== 'object' || Array.isArray(element)) return undefined;
    const object = element as Record<string, unknown>;
    if (!Object.keys(object).every((name) => fields.some((f) => f.name === name))) return undefined;
    const item: ItemState = {};
    for (const field of fields) {
      const sub = object[field.name];
      if (field.kind === 'text') {
        if (sub !== undefined && typeof sub !== 'string') return undefined;
        item[field.name] = (sub as string | undefined) ?? '';
      } else if (field.kind === 'number') {
        if (sub !== undefined && typeof sub !== 'number') return undefined;
        item[field.name] = sub === undefined ? '' : String(sub);
      } else if (field.kind === 'enum') {
        if (sub !== undefined && !field.values.includes(sub)) return undefined;
        item[field.name] = (sub as string | undefined) ?? '';
      } else {
        const ref = sub as { sitmunRef?: unknown; id?: unknown } | undefined;
        if (sub !== undefined && (ref?.sitmunRef !== field.ref || typeof ref.id !== 'number')) return undefined;
        item[field.name] = (ref?.id as number | undefined) ?? null;
      }
    }
    items.push(item);
  }
  return items;
}

/**
 * The array the items store: each with its set properties, a record id as its SITMUN reference.
 * Unset properties are left out, so the check reports the ones the schema requires.
 */
function listValue(fields: ItemField[], items: ItemState[], names: RecordNames): Record<string, unknown>[] {
  return items.map((item) => {
    const out: Record<string, unknown> = {};
    for (const field of fields) {
      const sub = item[field.name];
      if ((field.kind === 'text' || field.kind === 'enum') && typeof sub === 'string' && sub !== '') {
        out[field.name] = sub;
      } else if (field.kind === 'number' && typeof sub === 'string' && sub.trim() !== '') {
        out[field.name] = numberOrText(sub);
      } else if (field.kind === 'ref' && typeof sub === 'number') {
        out[field.name] = referenceTo(field, sub, names);
      }
    }
    return out;
  });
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
    case 'searchType':
      return value === false || isSettings(value) ? value : undefined;
    case 'searchTypes':
      return Array.isArray(value) && value.every(isSettings) ? value : undefined;
    case 'ref': {
      const reference = value as { sitmunRef?: unknown; id?: unknown } | null;
      return reference?.sitmunRef === field.ref && typeof reference.id === 'number' ? reference.id : undefined;
    }
    case 'rows':
      return rowsState(field, value);
    case 'list':
      return listState(field.columns, value);
    case 'choice': {
      if (row.type === ROW_TYPE_SITMUN) {
        const ref = (value as { sitmunRef?: string }).sitmunRef;
        const choice = field.choices.find((c) => c.kind === 'ref' && c.ref === ref);
        return choice ? { choice: choice.key, text: '' } : undefined;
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
        const fields: Record<string, string | ItemState[]> = {};
        for (const f of objectChoice.fields) {
          const sub = (value as Record<string, unknown>)[f.name];
          if (f.kind === 'list') {
            const items = listState(f.columns, sub ?? []);
            if (!items) return undefined;
            fields[f.name] = items;
          } else {
            fields[f.name] = sub === undefined ? '' : String(sub);
          }
        }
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

/**
 * Whether the field can show the option's schema default as a value, as its hint then does. An
 * empty list shows nothing; the option's description says what none listed means.
 */
export function showsDefault(field: OptionField): boolean {
  const value = field.option.default;
  return value !== undefined && !(Array.isArray(value) && !value.length) && stateFor(field, { name: field.name, type: typeof value, value: null }, value) !== undefined;
}

/** The row for an editor state; null when the option is left unset. */
function rowFor(field: OptionField, state: unknown, names: RecordNames): OptionRow | null {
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
      return typeof state === 'string' && state !== '' ? { name, type: rawRowType(field, state), value: state } : null;
    case 'searchType':
      if (state === false) return { name, type: 'boolean', value: 'false' };
      return isSettings(state) ? { name, type: 'object', value: JSON.stringify(state) } : null;
    case 'searchTypes':
      return Array.isArray(state) && state.length ? { name, type: 'array', value: JSON.stringify(state) } : null;
    case 'ref':
      // Text typed in the search is not a record yet: it stores no row.
      return typeof state === 'number'
        ? { name, type: ROW_TYPE_SITMUN, value: JSON.stringify(referenceTo(field, state, names)) }
        : null;
    case 'rows':
      return Array.isArray(state) && state.length
        ? { name, type: 'array', value: JSON.stringify(rowsValue(field, state as RowState[], names)) }
        : null;
    case 'list':
      return Array.isArray(state) && state.length
        ? { name, type: 'array', value: JSON.stringify(listValue(field.columns, state as ItemState[], names)) }
        : null;
    case 'choice': {
      const current = state as ChoiceState | undefined;
      const choice = field.choices.find((c) => c.key === current?.choice);
      switch (choice?.kind) {
        case 'text':
          return { name, type: 'string', value: current?.text ?? '' };
        case 'null':
          return { name, type: 'null', value: null };
        case 'ref':
          return { name, type: ROW_TYPE_SITMUN, value: JSON.stringify({ sitmunRef: choice.ref }) };
        case 'value':
          return { name, type: typeof choice.value, value: JSON.stringify(choice.value) };
        case 'object':
          return { name, type: 'object', value: JSON.stringify(objectValue(choice.fields, current?.fields ?? {}, names)) };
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
 * The object an object branch stores: each field that is set, a number field read as JSON, a list
 * with at least one item. Text that does not read as a number is kept as text, so the check reports
 * the field.
 */
function objectValue(fields: OptionField[], values: Record<string, string | ItemState[]>, names: RecordNames): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const value = values[field.name];
    if (field.kind === 'list') {
      if (Array.isArray(value) && value.length) out[field.name] = listValue(field.columns, value, names);
      continue;
    }
    const text = String(value ?? '').trim();
    if (text === '') continue;
    out[field.name] = field.kind === 'number' ? numberOrText(text) : text;
  }
  return out;
}

/**
 * The row type of a raw option's text: the JSON type the text reads as when the option declares
 * that type, as `false` or an object for a search type; otherwise the option's first type.
 */
function rawRowType(field: Extract<OptionField, { kind: 'raw' }>, text: string): string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return field.rowType;
  }
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  return field.option['x-sitmun-types']?.includes(type) ? type : field.rowType;
}

/** Whether a value is a plain object, as a search type's settings are. */
function isSettings(value: unknown): value is SearchTypeSettings {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Typed text as the JSON number it reads as; text that is not one is kept, so the check reports it. */
function numberOrText(text: string): unknown {
  try {
    return JSON.parse(text.trim());
  } catch {
    return text;
  }
}
