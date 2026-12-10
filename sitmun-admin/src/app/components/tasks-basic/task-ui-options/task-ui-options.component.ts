import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';

import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { OptionSchema } from '@app/domain/task/ui-options/task-ui-options';
import {
  Choice,
  NotSentRow,
  OptionField,
  UiOptionsEditor
} from '@app/domain/task/ui-options/task-ui-options-editor';
import { OptionErrorStateMatcher } from '@app/domain/task/ui-options/task-ui-options-form';
import { MaterialModule } from '@app/material-module';

const GENERIC_ERROR = 'entity.task.option.error';
const VIEWER_DEFAULT = 'entity.task.option.viewerDefault';
const DEFAULT_CHOICE = 'entity.task.option.defaultChoice';
const YES = 'entity.task.option.yes';
const NO = 'entity.task.option.no';

/**
 * Fields generated from a UI control's options schema. The task form owns `form` (its `options`
 * group, built by buildOptionsForm) and `editor`, which turns the values into stored rows.
 */
@Component({
  selector: 'app-task-ui-options',
  standalone: true,
  imports: [ReactiveFormsModule, MaterialModule, TranslatePipe],
  templateUrl: './task-ui-options.component.html',
  styleUrls: ['./task-ui-options.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class TaskUiOptionsComponent {
  @Input({ required: true }) editor!: UiOptionsEditor;
  @Input({ required: true }) form!: FormGroup;

  readonly matcher = new OptionErrorStateMatcher();
  readonly booleans = [true, false];

  constructor(private readonly translate: TranslateService) {}

  remove(entry: NotSentRow): void {
    this.editor.remove(entry);
    this.form.markAsDirty();
  }

  label(field: OptionField): string {
    return field.option.title ?? field.name;
  }

  /** A select value's name; the schema `default`, used when the task stores none, says so. */
  valueLabel(field: OptionField, value: unknown): string {
    const name = this.translate.instant(`${this.label(field)}.${String(value)}`);
    return value === field.option.default ? this.translate.instant(DEFAULT_CHOICE, { value: name }) : name;
  }

  /** Yes or No; the schema `default` says so, as for a select. */
  booleanLabel(field: OptionField, value: boolean): string {
    const name = this.translate.instant(value ? YES : NO);
    return value === field.option.default ? this.translate.instant(DEFAULT_CHOICE, { value: name }) : name;
  }

  chosen(field: OptionField): string {
    return this.form.get([field.name, 'choice'])?.value;
  }

  /** How to fix a value that fails its pattern or schema: `<title>.error`, or a general text. */
  errorText(option: OptionSchema): string {
    const key = option.title ? `${option.title}.error` : null;
    const text = key ? this.translate.instant(key) : null;
    return text && text !== key ? text : this.translate.instant(GENERIC_ERROR);
  }

  /**
   * The translated hint under a radio choice: for the viewer default, the option's schema
   * `default` (the viewer's own value); otherwise the branch's description. A text branch has its
   * hint in its field.
   */
  choiceHint(field: OptionField, choice: Choice): string | null {
    switch (choice.kind) {
      case 'default': {
        const value = field.option.default;
        return value === undefined ? null : this.translate.instant(VIEWER_DEFAULT, { value: this.defaultText(value) });
      }
      case 'null':
      case 'value':
      case 'object':
        return choice.option.description ? this.translate.instant(choice.option.description) : null;
      case 'ref':
        return choice.description ? this.translate.instant(choice.description) : null;
      default:
        return null;
    }
  }

  /** A default as the hint shows it: Yes or No, `resolution: 100` for an object, else the text. */
  private defaultText(value: unknown): string {
    if (typeof value === 'boolean') {
      return this.translate.instant(value ? YES : NO);
    }
    if (value && typeof value === 'object') {
      return Object.entries(value).map(([key, sub]) => `${key}: ${String(sub)}`).join(', ');
    }
    return String(value);
  }

  problemText(entry: NotSentRow): string {
    const row = entry.row as { type?: unknown } | null;
    return this.translate.instant(`entity.task.option.problem.${entry.code}`, { type: row?.type ?? '' });
  }

  rowText(entry: NotSentRow): string {
    const row = entry.row as { type?: unknown; value?: unknown } | null;
    return row && typeof row === 'object' ? `${String(row.type)} · ${String(row.value)}` : JSON.stringify(entry.row);
  }
}
