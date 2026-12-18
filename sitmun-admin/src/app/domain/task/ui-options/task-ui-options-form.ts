import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  FormGroupDirective,
  NgForm,
  ValidationErrors,
  ValidatorFn,
  Validators
} from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';

import { checkOption, checkValue, OptionSchema, UiOptionsSchema } from './task-ui-options';
import { ChoiceState, ItemField, ItemState, OptionField, RowState, UiOptionsEditor } from './task-ui-options-editor';

type ListField = Extract<OptionField, { kind: 'list' }>;

/**
 * Reactive controls for the options of a UI control, one per option, with validators taken from
 * the schema. The validators decide validity; OptionErrorStateMatcher decides when it shows.
 *
 * Error keys: `pattern` (Validators.pattern), `required` (a chosen text branch left empty, a
 * chosen object branch with no field set, or a required field of a row, an item or a group that
 * has another field set), `schema` (any other way the value fails the option's schema).
 */
export function buildOptionsForm(editor: UiOptionsEditor): FormGroup {
  const group = new FormGroup<Record<string, AbstractControl>>({});
  for (const field of editor.fields) {
    const control = controlFor(field, editor.schema, editor.values[field.name]);
    // Keep the rows in step with what the user edits.
    control.valueChanges.subscribe(() => editor.set(field.name, withoutDefaults(field, control.getRawValue())));
    group.addControl(field.name, control, { emitEvent: false });
  }
  // A stored value the schema rejects shows its error at once, as if the user had left the field.
  for (const control of Object.values(group.controls)) {
    if (control.invalid) {
      control.markAllAsTouched();
    }
  }
  return group;
}

/**
 * Shows an invalid option while the user types, as in Angular Material's "Input with a custom
 * ErrorStateMatcher" example: invalid and dirty, touched, or submitted.
 */
export class OptionErrorStateMatcher implements ErrorStateMatcher {
  isErrorState(control: AbstractControl | null, form: FormGroupDirective | NgForm | null): boolean {
    return !!(control && control.invalid && (control.dirty || control.touched || form?.submitted));
  }
}

function controlFor(field: OptionField, schema: UiOptionsSchema, value: unknown): AbstractControl {
  switch (field.kind) {
    case 'text':
      return new FormControl(startValue(field.option, value) as string, { nonNullable: true, validators: textValidators(field.option, schema, field.name) });
    case 'boolean':
      return new FormControl(startValue(field.option, value), { nonNullable: true });
    case 'number':
      return new FormControl((value as string | undefined) ?? numberText(field.option.default), { nonNullable: true, validators: numberValidators((v) => checkValue(schema, field.name, v)) });
    case 'raw':
      // Stored text of a type the editor has no field for; the backend checks it on save.
      return new FormControl((value as string) ?? '', { nonNullable: true });
    case 'searchType':
    case 'searchTypes':
      // The value is set as a whole from the search-type dialog; not set stores no row.
      return new FormControl<unknown>(value, { validators: [(control) => {
        const error = control.value == null ? null : checkValue(schema, field.name, control.value);
        return error ? { schema: error } : null;
      }] });
    case 'enum':
      return new FormControl(startValue(field.option, value), { nonNullable: true });
    case 'ref':
      return new FormControl<number | string | null>((value as number | undefined) ?? null, { validators: [pickedRecord(false)] });
    case 'choice': {
      const state = (value as ChoiceState | undefined) ?? { choice: 'default', text: '' };
      const choice = new FormControl(state.choice, { nonNullable: true });
      const branch = field.choices.find((c) => c.kind === 'text');
      const text = new FormControl(state.text ?? '', {
        nonNullable: true,
        validators: branch?.kind === 'text' ? whenChosen(branch.key, [Validators.required, ...patternValidators(branch.option)]) : []
      });
      const objectBranch = field.choices.find((c) => c.kind === 'object');
      const fields = new FormGroup<Record<string, AbstractControl>>({});
      if (objectBranch?.kind === 'object') {
        for (const sub of objectBranch.fields) {
          if (sub.kind === 'list') {
            const items = (state.fields?.[sub.name] as ItemState[] | undefined) ?? [];
            fields.addControl(sub.name, new FormArray(items.map((item) => listItemControl(sub, item, objectBranch.key))));
            continue;
          }
          fields.addControl(sub.name, new FormControl((state.fields?.[sub.name] as string | undefined) ?? '', {
            nonNullable: true,
            validators: whenChosen(objectBranch.key, sub.kind === 'number'
              ? numberValidators((v) => checkOption(sub.option, v))
              : patternValidators(sub.option))
          }));
        }
        fields.addValidators(whenChosen(objectBranch.key, [atLeastOne]));
      }
      const revalidate = (options = {}) => {
        text.updateValueAndValidity(options);
        Object.values(fields.controls).forEach((c) => revalidateAll(c, options));
        fields.updateValueAndValidity(options);
      };
      choice.valueChanges.subscribe(() => revalidate());
      const choiceGroup = new FormGroup({ choice, text, fields });
      // The validators read the chosen branch, which they can see only now.
      revalidate({ emitEvent: false });
      return choiceGroup;
    }
    case 'rows':
      // No rows store no row, so it starts with none.
      return new FormArray(((value as RowState[] | undefined) ?? []).map((row) => rowControl(field, row)));
    case 'list':
      return new FormArray(((value as ItemState[] | undefined) ?? []).map((item) => listItemControl(field, item)));
    case 'group': {
      const current = (value as Record<string, unknown> | undefined) ?? {};
      const controls: Record<string, AbstractControl> = {};
      for (const sub of field.fields) {
        controls[sub.name] = sub.kind === 'enum' || sub.kind === 'boolean'
          ? new FormControl(startValue(sub.option, current[sub.name]), { nonNullable: true })
          : new FormControl((current[sub.name] as string) ?? '', { nonNullable: true, validators: patternValidators(sub.option) });
      }
      const group = new FormGroup(controls);
      // A field the schema requires is required only once the group has a value: an empty group stores no row.
      const unset = (v: unknown): boolean => v === undefined || v === null || v === '';
      const whenSet: ValidatorFn = (control) => unset(control.value) && !Object.values(group.getRawValue()).every(unset) ? { required: true } : null;
      const required = ((field.option['required'] as string[] | undefined) ?? []).map((name) => controls[name]);
      const revalidate = () => required.forEach((control) => {
        control.updateValueAndValidity({ emitEvent: false });
        if (control.invalid) control.markAsTouched();
      });
      required.forEach((control) => control.addValidators(whenSet));
      group.valueChanges.subscribe(revalidate);
      revalidate();
      return group;
    }
  }
}

/**
 * Controls for one item: text, an enum value or a record id, by property name; a required property
 * is required. `branch`: the item belongs to that oneOf branch and is checked only while it is chosen.
 */
function itemControl(columns: ItemField[], state: ItemState, branch?: string): FormGroup {
  const controls: Record<string, AbstractControl> = {};
  const checked = (validators: ValidatorFn[]) => (branch ? [whenChosen(branch, validators)] : validators);
  const required = (field: ItemField): ValidatorFn[] => (field.required ? [Validators.required] : []);
  for (const field of columns) {
    const value = state[field.name];
    switch (field.kind) {
      case 'text':
        controls[field.name] = new FormControl((value as string | undefined) ?? '', {
          nonNullable: true,
          validators: checked([...required(field), ...patternValidators(field.option)])
        });
        break;
      case 'number':
        controls[field.name] = new FormControl((value as string | undefined) ?? '', {
          nonNullable: true,
          validators: checked([...required(field), ...numberValidators((v) => checkOption(field.option, v))])
        });
        break;
      case 'enum':
        controls[field.name] = new FormControl((value as string | undefined) ?? '', {
          nonNullable: true,
          validators: checked(required(field))
        });
        break;
      case 'ref':
        controls[field.name] = new FormControl<number | string | null>((value as number | undefined) ?? null, {
          validators: [pickedRecord(field.required)]
        });
        break;
    }
  }
  return new FormGroup(controls);
}

/**
 * Adds an item to a `list` field and checks it in place, as its branch check reads the choice
 * above it; `branch` as for itemControl.
 */
export function addListItem(items: FormArray, field: ListField, state: ItemState = {}, branch?: string): void {
  const item = listItemControl(field, state, branch);
  items.push(item);
  revalidateAll(item, {});
}

/** Revalidates a control and every control below it, deepest first. */
function revalidateAll(control: AbstractControl, options: object): void {
  if (control instanceof FormGroup || control instanceof FormArray) {
    Object.values(control.controls).forEach((child) => revalidateAll(child, options));
  }
  control.updateValueAndValidity(options);
}

/**
 * Controls for one item of a `list` field; a new item starts each enum of one value on that value.
 * `branch` as for itemControl.
 */
export function listItemControl(field: ListField, state: ItemState = {}, branch?: string): FormGroup {
  const single = field.columns
    .filter((column) => column.kind === 'enum' && column.values.length === 1 && state[column.name] === undefined)
    .map((column) => [column.name, String((column as Extract<ItemField, { kind: 'enum' }>).values[0])]);
  return itemControl(field.columns, { ...Object.fromEntries(single), ...state }, branch);
}

/** Controls for one row of a `rows` field: its columns, as a list item, and its group text. */
export function rowControl(field: Extract<OptionField, { kind: 'rows' }>, state: RowState = {}): FormGroup {
  const row = itemControl(field.columns, state);
  row.addControl(field.groupBy.name, new FormControl((state[field.groupBy.name] as string | undefined) ?? '', {
    nonNullable: true,
    validators: patternValidators(field.groupBy.option)
  }));
  return row;
}

/**
 * A reference holds a record id; text typed in its search field is not one yet. Reported as
 * `required` when the reference is required or holds text.
 */
function pickedRecord(required: boolean): ValidatorFn {
  return (control) => {
    const value = control.value;
    if (typeof value === 'number') return null;
    return required || (typeof value === 'string' && value.trim() !== '') ? { required: true } : null;
  };
}

/** A field starts on the stored value, else on the schema default, else empty. */
function startValue(option: OptionSchema, value: unknown): unknown {
  return value ?? option.default ?? '';
}

/**
 * The edited value with each field that equals its schema default turned back into "no value",
 * so a task left on, or set back to, a default follows the viewer's default.
 */
function withoutDefaults(field: OptionField, value: unknown): unknown {
  if (field.kind === 'enum' || field.kind === 'text' || field.kind === 'boolean') {
    return value === field.option.default ? '' : value;
  }
  if (field.kind === 'number') {
    return value === numberText(field.option.default) ? '' : value;
  }
  if (field.kind === 'group') {
    const out = { ...(value as Record<string, unknown>) };
    for (const sub of field.fields) {
      if (sub.option.default !== undefined && out[sub.name] === sub.option.default) {
        out[sub.name] = '';
      }
    }
    return out;
  }
  return value;
}

function patternValidators(option: OptionSchema): ValidatorFn[] {
  return option.pattern ? [Validators.pattern(new RegExp(option.pattern))] : [];
}

/** Pattern first, as Angular reports it; then the rest of the option's schema. */
function textValidators(option: OptionSchema, schema: UiOptionsSchema, name: string): ValidatorFn[] {
  const schemaValidator: ValidatorFn = (control): ValidationErrors | null => {
    const value = control.value;
    if (value === '' || value == null || control.hasError('pattern')) {
      return null;
    }
    return checkValue(schema, name, value) ? { schema: true } : null;
  };
  return [...patternValidators(option), schemaValidator];
}

function numberText(value: unknown): string {
  return typeof value === 'number' ? String(value) : '';
}

/** The text must read as a JSON number, as the stored row is read, and pass {@code check}. */
function numberValidators(check: (value: number) => string | null): ValidatorFn[] {
  return [(control): ValidationErrors | null => {
    const text = String(control.value ?? '').trim();
    if (text === '') {
      return null;
    }
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return { schema: true };
    }
    return typeof value !== 'number' || check(value) ? { schema: true } : null;
  }];
}

/** An object branch stores at least one of its fields. */
const atLeastOne: ValidatorFn = (group) =>
  Object.values((group as FormGroup).controls).some((c) => Array.isArray(c.value) ? c.value.length > 0 : String(c.value ?? '').trim() !== '')
    ? null
    : { required: true };

/** Applies validators to a part of a oneOf option only while its branch is chosen. */
function whenChosen(key: string, validators: ValidatorFn[]): ValidatorFn {
  const combined = Validators.compose(validators);
  return (control) => chosenBranch(control) === key && combined ? combined(control) : null;
}

/** The branch chosen in the nearest choice group above {@code control}. */
function chosenBranch(control: AbstractControl): unknown {
  let parent = control.parent;
  while (parent && !parent.get('choice')) {
    parent = parent.parent;
  }
  return parent?.get('choice')?.value;
}
