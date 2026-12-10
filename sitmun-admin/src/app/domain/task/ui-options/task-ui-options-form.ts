import {
  AbstractControl,
  FormControl,
  FormGroup,
  FormGroupDirective,
  NgForm,
  ValidationErrors,
  ValidatorFn,
  Validators
} from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';

import { checkValue, OptionSchema, UiOptionsSchema } from './task-ui-options';
import { ChoiceState, OptionField, UiOptionsEditor } from './task-ui-options-editor';

/**
 * Reactive controls for the options of a UI control, one per option, with validators taken from
 * the schema. The validators decide validity; OptionErrorStateMatcher decides when it shows.
 *
 * Error keys: `pattern` (Validators.pattern), `required` (a chosen text branch left empty),
 * `schema` (any other way the value fails the option's schema).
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
      return new FormControl((value as string | undefined) ?? numberText(field.option.default), { nonNullable: true, validators: numberValidators(schema, field.name) });
    case 'raw':
      // Stored text of a type the editor has no field for; the backend checks it on save.
      return new FormControl((value as string) ?? '', { nonNullable: true });
    case 'enum':
      return new FormControl(startValue(field.option, value), { nonNullable: true });
    case 'choice': {
      const state = (value as ChoiceState | undefined) ?? { choice: 'default', text: '' };
      const choice = new FormControl(state.choice, { nonNullable: true });
      const branch = field.choices.find((c) => c.kind === 'text');
      const text = new FormControl(state.text ?? '', {
        nonNullable: true,
        validators: branch?.kind === 'text' ? whenChosen(branch.key, [Validators.required, ...patternValidators(branch.option)]) : []
      });
      choice.valueChanges.subscribe(() => text.updateValueAndValidity());
      const choiceGroup = new FormGroup({ choice, text });
      // The text's validator reads the chosen branch, which it can see only now.
      text.updateValueAndValidity({ emitEvent: false });
      return choiceGroup;
    }
    case 'group': {
      const current = (value as Record<string, unknown> | undefined) ?? {};
      const controls: Record<string, AbstractControl> = {};
      for (const sub of field.fields) {
        controls[sub.name] = sub.kind === 'enum'
          ? new FormControl(startValue(sub.option, current[sub.name]), { nonNullable: true })
          : new FormControl((current[sub.name] as string) ?? '', { nonNullable: true, validators: patternValidators(sub.option) });
      }
      return new FormGroup(controls);
    }
  }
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

/** The text must read as a JSON number, as the stored row is read, and meet the option's schema. */
function numberValidators(schema: UiOptionsSchema, name: string): ValidatorFn[] {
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
    return typeof value !== 'number' || checkValue(schema, name, value) ? { schema: true } : null;
  }];
}

/** Applies validators to the text of a oneOf option only while its text branch is chosen. */
function whenChosen(key: string, validators: ValidatorFn[]): ValidatorFn {
  const combined = Validators.compose(validators);
  return (control) => control.parent?.get('choice')?.value === key && combined ? combined(control) : null;
}
