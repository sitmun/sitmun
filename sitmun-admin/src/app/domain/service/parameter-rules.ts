/** Who a parameter row is for: the proxy's upstream request, the viewer, or both. */
export type ParameterUse = 'REQUEST' | 'UI' | 'BOTH';

/**
 * Who sets the value upstream: the admin, the admin unless the client sends one, the client, nobody,
 * or the admin's value narrowed by the client's: a FILTER joined with And, or ENV and VIEWPARAMS
 * pairs the client adds for listed keys.
 */
export type ParameterRule = 'FIXED' | 'DEFAULT' | 'CLIENT' | 'DENY' | 'NARROW';

export const PARAMETER_USES: readonly ParameterUse[] = ['REQUEST', 'UI', 'BOTH'];
/** The longest value the backend stores for a service or layer parameter (PSE_VALUE, GS_VALUE). */
export const PARAMETER_VALUE_MAX = 4000;

export const PARAMETER_RULES: readonly ParameterRule[] = ['FIXED', 'DEFAULT', 'CLIENT', 'DENY', 'NARROW'];

/** Keys whose NARROW row holds key:value pairs; the client may add pairs for listed keys. */
const NARROW_PAIR_KEYS = ['ENV', 'VIEWPARAMS'];

function keyOf(name: string | null | undefined): string {
  return (name ?? '').trim().toUpperCase();
}

/** The rules a row may take: the backend accepts NARROW only on FILTER, ENV and VIEWPARAMS rows. */
export function rulesFor(name: string | null | undefined): readonly ParameterRule[] {
  return keyOf(name) === 'FILTER' || NARROW_PAIR_KEYS.includes(keyOf(name))
    ? PARAMETER_RULES
    : PARAMETER_RULES.filter((rule) => rule !== 'NARROW');
}

/** The ALLOWED column, as the backend's ConstraintJson reads it. */
export type AllowedValues =
  | { kind: 'any' }
  | { kind: 'enum'; values: { value: string; label?: string }[] }
  | { kind: 'range'; min: number; max: number }
  | { kind: 'pattern'; value: string };

export type AllowedKind = AllowedValues['kind'];
export const ALLOWED_KINDS: readonly AllowedKind[] = ['any', 'enum', 'range', 'pattern'];

/**
 * The values a client may send apply where the client sets the value, and on a NARROW ENV or
 * VIEWPARAMS row, where they list the keys (or key:value pairs) the client may add.
 */
export function takesAllowedValues(
  rule: ParameterRule | null | undefined,
  name?: string | null,
): boolean {
  return (
    rule === 'DEFAULT' || rule === 'CLIENT' || (rule === 'NARROW' && NARROW_PAIR_KEYS.includes(keyOf(name)))
  );
}

/** A value is stored only where the admin sets it. */
export function takesValue(rule: ParameterRule | null | undefined): boolean {
  return rule === 'FIXED' || rule === 'DEFAULT' || rule === 'NARROW';
}

/** A setting outside the parameter table that also sets a request key. */
export type OverriddenSetting = 'layerStyle';

/**
 * Keys another setting manages. The backend accepts a row for them, and the row wins over that
 * setting, so the admin warns. Keys the platform sets from the layer grant or the service type
 * take no row at all (backend PlatformBaseline, PlatformRefuseList).
 */
const MANAGED_KEYS: Readonly<Record<string, OverriddenSetting>> = {
  STYLES: 'layerStyle',
  STYLE: 'layerStyle',
};

export function overriddenSetting(name: string | null | undefined): OverriddenSetting | null {
  return MANAGED_KEYS[(name ?? '').toUpperCase()] ?? null;
}

/** A row with no use or rule predates 1.3.1 rules and does nothing. */
export function isInactive(row: { use?: string | null; rule?: string | null }): boolean {
  return row.use == null || row.rule == null;
}

/** Reads a stored ALLOWED value; null when the backend would refuse to read it too. */
export function readAllowed(json: string | null | undefined): AllowedValues | null {
  if (json == null || json.trim() === '') {
    return { kind: 'any' };
  }
  let node: unknown;
  try {
    node = JSON.parse(json);
  } catch {
    return null;
  }
  if (node == null || typeof node !== 'object' || Array.isArray(node)) {
    return null;
  }
  const constraint = node as Record<string, unknown>;
  switch (constraint.type) {
    case 'enum':
      return Array.isArray(constraint.values) &&
        constraint.values.every((entry) => typeof entry?.value === 'string')
        ? { kind: 'enum', values: constraint.values as { value: string; label?: string }[] }
        : null;
    case 'range':
      return Number.isInteger(constraint.min) && Number.isInteger(constraint.max)
        ? { kind: 'range', min: constraint.min as number, max: constraint.max as number }
        : null;
    case 'pattern':
      return typeof constraint.value === 'string' ? { kind: 'pattern', value: constraint.value } : null;
    default:
      return null;
  }
}

/** The ALLOWED value to store; null when any value is allowed. */
export function writeAllowed(allowed: AllowedValues): string | null {
  switch (allowed.kind) {
    case 'any':
      return null;
    case 'enum':
      return JSON.stringify({ type: 'enum', values: allowed.values });
    case 'range':
      return JSON.stringify({ type: 'range', min: allowed.min, max: allowed.max });
    case 'pattern':
      return JSON.stringify({ type: 'pattern', value: allowed.value });
  }
}

/** Builds the allowed values from the dialog fields: a comma-separated list, two integers, or a pattern. */
export function allowedFromFields(fields: {
  allowedKind?: AllowedKind | null;
  allowedValues?: string | null;
  allowedMin?: string | number | null;
  allowedMax?: string | number | null;
  allowedPattern?: string | null;
}): AllowedValues {
  switch (fields.allowedKind) {
    case 'enum':
      return {
        kind: 'enum',
        values: (fields.allowedValues ?? '')
          .split(',')
          .map((value) => value.trim())
          .filter((value) => value !== '')
          .map((value) => ({ value })),
      };
    case 'range':
      return { kind: 'range', min: Number(fields.allowedMin), max: Number(fields.allowedMax) };
    case 'pattern':
      return { kind: 'pattern', value: fields.allowedPattern ?? '' };
    default:
      return { kind: 'any' };
  }
}

/** One line for the table: "One of: a, b", "Number range: 1 – 5", "Pattern: ^x$", or "—". */
export function describeAllowed(
  json: string | null | undefined,
  translate: (key: string, params?: Record<string, unknown>) => string,
): string {
  const allowed = readAllowed(json);
  if (allowed == null) {
    return translate('entity.parameterRules.allowedUnreadable');
  }
  switch (allowed.kind) {
    case 'any':
      return '—';
    case 'enum':
      return translate('entity.parameterRules.describe.enum', {
        values: allowed.values.map((entry) => entry.value).join(', '),
      });
    case 'range':
      return translate('entity.parameterRules.describe.range', { min: allowed.min, max: allowed.max });
    case 'pattern':
      return translate('entity.parameterRules.describe.pattern', { value: allowed.value });
  }
}
