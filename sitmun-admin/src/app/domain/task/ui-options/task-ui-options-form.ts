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
import { ChoiceState, inVariant, ItemField, ItemState, OptionField, RowState, UiOptionsEditor } from './task-ui-options-editor';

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
          fields.addControl(sub.name, new FormControl(state.fields?.[sub.name] ?? '', {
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
        Object.values(fields.controls).forEach((c) => c.updateValueAndValidity(options));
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
      const group = groupControl(field, (value as Record<string, unknown> | undefined) ?? {});
      // A required field is required only once the group has a value: revalidate it as others change.
      const required = requiredControls(field, group);
      group.valueChanges.subscribe(() => required.forEach((control) => {
        control.updateValueAndValidity({ emitEvent: false });
        if (control.invalid) control.markAsTouched();
      }));
      required.forEach((control) => control.updateValueAndValidity({ emitEvent: false }));
      return group;
    }
  }
}

type GroupField = Extract<OptionField, { kind: 'group' }>;

/** Controls for an object: one per field, a nested object as its own group. */
function groupControl(field: GroupField, current: Record<string, unknown>): FormGroup {
  const controls: Record<string, AbstractControl> = {};
  for (const sub of field.fields) {
    const value = current[sub.name];
    if (sub.kind === 'group') {
      controls[sub.name] = groupControl(sub, (value as Record<string, unknown> | undefined) ?? {});
    } else if (sub.kind === 'enum' || sub.kind === 'boolean') {
      controls[sub.name] = new FormControl(startValue(sub.option, value), { nonNullable: true });
    } else {
      controls[sub.name] = new FormControl((value as string) ?? '', {
        nonNullable: true,
        validators: sub.kind === 'number' ? numberValidators((v) => checkOption(sub.option, v)) : patternValidators(sub.option)
      });
    }
  }
  return new FormGroup(controls);
}

/**
 * The controls of the fields the object's schema requires, each made required while another field
 * of the top group is set: an object with no field set stores no row.
 */
function requiredControls(field: GroupField, group: FormGroup, top: FormGroup = group): AbstractControl[] {
  const names = (field.option['required'] as string[] | undefined) ?? [];
  const whenSet: ValidatorFn = (control) => blank(control.value) && !blank(top.getRawValue()) ? { required: true } : null;
  return field.fields.flatMap((sub) => {
    const control = group.get(sub.name) as AbstractControl;
    if (sub.kind === 'group') {
      return requiredControls(sub, control as FormGroup, top);
    }
    if (!names.includes(sub.name)) {
      return [];
    }
    control.addValidators(whenSet);
    return [control];
  });
}

/** Whether a value, or every value nested in it, is unset. */
function blank(value: unknown): boolean {
  return value && typeof value === 'object'
    ? Object.values(value).every(blank)
    : value === undefined || value === null || value === '';
}

/**
 * Controls for one item: text, an enum value or a record id, by property name; a required property
 * is required. With a `variant` column, a property is checked only in the branches that have it.
 */
function itemControl(columns: ItemField[], state: ItemState, variant?: string): FormGroup {
  const controls: Record<string, AbstractControl> = {};
  const applies = (field: ItemField, validators: ValidatorFn[]): ValidatorFn[] => !variant || !field.variants
    ? validators
    : validators.map((validator) => (control) => inVariant(field, control.parent?.get(variant)?.value) ? validator(control) : null);
  const required = (field: ItemField): ValidatorFn => (control) => {
    const needed = variant && field.variants ? field.variants[String(control.parent?.get(variant)?.value)] : field.required;
    return needed ? Validators.required(control) : null;
  };
  for (const field of columns) {
    const value = state[field.name];
    switch (field.kind) {
      case 'text':
        controls[field.name] = new FormControl((value as string | undefined) ?? '', {
          nonNullable: true,
          validators: applies(field, [required(field), ...patternValidators(field.option)])
        });
        break;
      case 'number':
        controls[field.name] = new FormControl((value as string | undefined) ?? '', {
          nonNullable: true,
          validators: applies(field, [required(field), ...numberValidators((v) => checkOption(field.option, v))])
        });
        break;
      case 'enum':
        controls[field.name] = new FormControl((value as string | undefined) ?? '', {
          nonNullable: true,
          validators: applies(field, [required(field)])
        });
        break;
      case 'ref':
        controls[field.name] = new FormControl<number | string | null>((value as number | undefined) ?? null, {
          validators: [pickedRecord(field.required)]
        });
        break;
    }
  }
  const item = new FormGroup(controls);
  if (variant) {
    // The validators read the variant, which they can see only once the controls share a group.
    const others = Object.entries(controls).filter(([name]) => name !== variant).map(([, control]) => control);
    const revalidate = () => others.forEach((control) => control.updateValueAndValidity({ emitEvent: false }));
    controls[variant].valueChanges.subscribe(revalidate);
    revalidate();
  }
  return item;
}

/** Controls for one item of a `list` field; a new item of a list with variants starts on the first. */
export function listItemControl(field: Extract<OptionField, { kind: 'list' }>, state: ItemState = {}): FormGroup {
  const variant = field.columns.find((column) => column.name === field.variant);
  const first = variant?.kind === 'enum' ? (variant.values[0] as string) : undefined;
  return itemControl(field.columns, variant && state[variant.name] === undefined ? { ...state, [variant.name]: first ?? '' } : state, field.variant);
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
  Object.values((group as FormGroup).controls).some((c) => String(c.value ?? '').trim() !== '') ? null : { required: true };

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
