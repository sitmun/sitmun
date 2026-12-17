import { SearchTypeSettings } from './task-ui-options-editor';

/** A field of the search type's layer, and the lists of the settings it is in. */
export interface SearchTypeFieldRow {
  name: string;
  /** In `queryProperties.firstQueryWord`, `secondQueryWord`, `thirdQueryWord`. */
  word1: boolean;
  word2: boolean;
  word3: boolean;
  /** In `outputProperties`: shown in the suggestion, `{0}` being the first. */
  show: boolean;
  /** In `dataIdProperty`: picks the feature when a suggestion is chosen. */
  key: boolean;
}

/** The search-type dialog's form: what it edits, and the other settings as JSON text. */
export interface SearchTypeForm {
  layer: { id: number; name?: string } | null;
  fields: SearchTypeFieldRow[];
  template: string;
  header: string;
  colorSource: string;
  pattern: string;
  /** `styles` as JSON text; empty stores none. */
  styles: string;
  /** Settings the form has no field for, as a JSON object; empty stores none. */
  other: string;
}

const WORDS = ['firstQueryWord', 'secondQueryWord', 'thirdQueryWord'] as const;
const FLAGS = ['word1', 'word2', 'word3'] as const;

/**
 * The dialog form for stored settings. A key goes to a form field only when its value has the
 * shape that field writes back, such as a list of names; any other key, or another shape, is
 * kept in `other` so that saving writes it unchanged. Only a custom type's pattern is a form field.
 */
export function searchTypeForm(settings: SearchTypeSettings, custom: boolean): SearchTypeForm {
  const rest: SearchTypeSettings = { ...settings };
  const take = <T>(key: string, fits: (value: unknown) => value is T): T | undefined => {
    const value = rest[key];
    if (value !== undefined && fits(value)) {
      delete rest[key];
      return value;
    }
    return undefined;
  };

  const layer = take('layer', isLayerReference);
  const query = take('queryProperties', isQueryProperties) ?? {};
  const output = take('outputProperties', isNames) ?? [];
  const keys = take('dataIdProperty', isNames) ?? [];
  const template = take('suggestionTemplate', isText) ?? '';
  const header = take('suggestionListHeader', isHeader) ?? {};
  const pattern = custom ? take('parserPattern', isText) ?? '' : '';
  const styles = take('styles', Array.isArray);

  const names = [...output, ...WORDS.flatMap((word) => query[word] ?? []), ...keys];
  const fields = [...new Set(names)].map((name) => fieldRow(name, {
    word1: query.firstQueryWord?.includes(name), word2: query.secondQueryWord?.includes(name),
    word3: query.thirdQueryWord?.includes(name), show: output.includes(name), key: keys.includes(name)
  }));
  return {
    layer: layer ? { id: layer.id, ...(typeof layer.name === 'string' ? { name: layer.name } : {}) } : null,
    fields,
    template,
    header: header.labelKey ?? '',
    colorSource: header.colorSource ?? '',
    pattern,
    styles: styles ? JSON.stringify(styles, null, 2) : '',
    other: Object.keys(rest).length ? JSON.stringify(rest, null, 2) : ''
  };
}

/** A field row with the lists it is in; a field in none is still offered. */
export function fieldRow(name: string, flags: Partial<Record<(typeof FLAGS)[number] | 'show' | 'key', boolean>> = {}): SearchTypeFieldRow {
  return {
    name, word1: !!flags.word1, word2: !!flags.word2, word3: !!flags.word3, show: !!flags.show, key: !!flags.key
  };
}

/**
 * Adds the fields a layer offers after those already listed, in the layer's order; a listed field
 * the layer lacks stays, so a setting is never dropped by loading.
 */
export function withLayerFields(rows: SearchTypeFieldRow[], names: string[]): SearchTypeFieldRow[] {
  const listed = new Set(rows.map((row) => row.name));
  return [...rows, ...names.filter((name) => !listed.has(name)).map((name) => fieldRow(name))];
}

/** Why the form cannot be stored: a JSON box that does not read as its kind, or a bad pattern. */
export type SearchTypeFormProblem = 'styles' | 'other' | 'pattern' | 'patternRequired';

/** The settings a form stores, or the first problem that keeps it from storing them. */
export function searchTypeSettings(form: SearchTypeForm, custom: boolean): { settings: SearchTypeSettings } | { problem: SearchTypeFormProblem } {
  const other = form.other.trim() === '' ? {} : parseJson(form.other);
  if (!other || typeof other !== 'object' || Array.isArray(other)) {
    return { problem: 'other' };
  }
  const styles = form.styles.trim() === '' ? undefined : parseJson(form.styles);
  if (styles !== undefined && !Array.isArray(styles)) {
    return { problem: 'styles' };
  }
  const pattern = form.pattern.trim();
  if (custom && pattern === '') {
    return { problem: 'patternRequired' };
  }
  if (pattern !== '' && !compiles(pattern)) {
    return { problem: 'pattern' };
  }

  const settings: SearchTypeSettings = { ...(other as SearchTypeSettings) };
  if (form.layer) {
    settings['layer'] = { sitmunRef: 'layer', id: form.layer.id, ...(form.layer.name ? { name: form.layer.name } : {}) };
  }
  const query = Object.fromEntries(WORDS
    .map((word, i) => [word, form.fields.filter((row) => row[FLAGS[i]]).map((row) => row.name)] as const)
    .filter(([, names]) => names.length));
  if (Object.keys(query).length) settings['queryProperties'] = query;
  const output = form.fields.filter((row) => row.show).map((row) => row.name);
  if (output.length) settings['outputProperties'] = output;
  const keys = form.fields.filter((row) => row.key).map((row) => row.name);
  if (keys.length) settings['dataIdProperty'] = keys;
  if (form.template.trim()) settings['suggestionTemplate'] = form.template.trim();
  const header = {
    ...(form.header.trim() ? { labelKey: form.header.trim() } : {}),
    ...(form.colorSource.trim() ? { colorSource: form.colorSource.trim() } : {})
  };
  if (Object.keys(header).length) settings['suggestionListHeader'] = header;
  if (styles !== undefined) settings['styles'] = styles;
  if (custom && pattern !== '') settings['parserPattern'] = pattern;
  return { settings };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Whether the viewer can build its parser from the pattern, as `new RegExp(pattern, 'i')` does. */
function compiles(pattern: string): boolean {
  try {
    new RegExp(pattern, 'i');
    return true;
  } catch {
    return false;
  }
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

function isNames(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((name) => typeof name === 'string');
}

function isLayerReference(value: unknown): value is { sitmunRef: 'layer'; id: number; name?: unknown } {
  const reference = value as { sitmunRef?: unknown; id?: unknown } | null;
  return !!reference && typeof reference === 'object' && reference.sitmunRef === 'layer' && typeof reference.id === 'number';
}

function isQueryProperties(value: unknown): value is Partial<Record<(typeof WORDS)[number], string[]>> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(value).every(([key, names]) => (WORDS as readonly string[]).includes(key) && isNames(names));
}

function isHeader(value: unknown): value is { labelKey?: string; colorSource?: string } {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(value).every(([key, text]) => (key === 'labelKey' || key === 'colorSource') && typeof text === 'string');
}
