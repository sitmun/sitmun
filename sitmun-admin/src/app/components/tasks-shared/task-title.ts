import { FormControl, Validators } from '@angular/forms';

/** Task properties with per-language values: the internal name and the title users see in the viewer. */
export const TASK_TRANSLATED_PROPERTIES = ['name', 'title'];

/** Creates the optional display title control; the viewer shows the name when it is empty. */
export function taskTitleControl(title: string | null | undefined): FormControl<string> {
  return new FormControl(title ?? '', {
    validators: [Validators.maxLength(250)],
    nonNullable: true,
  });
}
