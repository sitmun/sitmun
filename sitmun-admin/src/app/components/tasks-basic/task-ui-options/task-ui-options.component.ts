import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnInit } from '@angular/core';
import { FormArray, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { ErrorStateMatcher } from '@angular/material/core';

import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';

import { CartographyProjection } from '@app/domain/cartography/models/cartography.model';
import { CartographyService } from '@app/domain/cartography/services/cartography.service';
import { ServiceService } from '@app/domain/service/services/service.service';
import { OptionSchema } from '@app/domain/task/ui-options/task-ui-options';
import {
  Choice,
  NotSentRow,
  OptionField,
  UiOptionsEditor
} from '@app/domain/task/ui-options/task-ui-options-editor';
import { OptionErrorStateMatcher, rowControl } from '@app/domain/task/ui-options/task-ui-options-form';
import { MaterialModule } from '@app/material-module';

const GENERIC_ERROR = 'entity.task.option.error';
const VIEWER_DEFAULT = 'entity.task.option.viewerDefault';
const DEFAULT_CHOICE = 'entity.task.option.defaultChoice';
const YES = 'entity.task.option.yes';
const NO = 'entity.task.option.no';

/** A record a SITMUN reference with an id can name. */
export interface ReferenceTarget {
  id: number;
  name: string;
  /** Translation key of a warning shown when this record is chosen. */
  warning?: string;
}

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
export class TaskUiOptionsComponent implements OnInit {
  @Input({ required: true }) editor!: UiOptionsEditor;
  @Input({ required: true }) form!: FormGroup;

  readonly matcher = new OptionErrorStateMatcher();
  /** A search field shows its error once left, not while the user types a search. */
  readonly searchMatcher: ErrorStateMatcher = {
    isErrorState: (control, form) => !!(control && control.invalid && (control.touched || form?.submitted))
  };
  readonly booleans = [true, false];

  /** Records each reference kind offers, by kind; loaded when a field needs them. */
  readonly targets: Record<string, ReferenceTarget[]> = {};

  constructor(
    private readonly translate: TranslateService,
    private readonly cartographyService: CartographyService,
    private readonly serviceService: ServiceService,
    private readonly changeDetector: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    const refs = this.editor.fields.flatMap((field) =>
      field.kind === 'choice' ? field.choices.filter((c) => c.kind === 'ref' && c.id).map((c) => (c as { ref: string }).ref) : []);
    if (refs.includes('cartography')) {
      void this.loadLayers();
    }
    if (this.editor.fields.some((field) => field.kind === 'rows' && field.columns.some((c) => c.kind === 'ref' && c.ref === 'service'))) {
      void this.loadServices();
    }
  }

  /**
   * Layers WFS Edit can edit: those with a WFS, their own service or their spatial selection
   * service. The backend checks the same on save.
   */
  private async loadLayers(): Promise<void> {
    const layers = await firstValueFrom(this.cartographyService.fetchProjectionItems(CartographyProjection));
    this.targets['cartography'] = layers
      .filter((layer) => layer.serviceType === 'WFS' || layer.spatialSelectionServiceType === 'WFS')
      .map((layer) => ({ id: layer.id, name: layer.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    this.changeDetector.markForCheck();
  }

  /**
   * WMS services a dataLoader suggestion can name. The backend checks the same on save. A proxied
   * or blocked service is not sent to the viewer, so choosing one warns; it is not refused, as
   * either can be turned off later.
   */
  private async loadServices(): Promise<void> {
    const services = await firstValueFrom(this.serviceService.fetchWmsItems());
    this.targets['service'] = services
      .map((service) => ({
        id: service.id,
        name: service.name,
        ...serviceWarning(service),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    this.redisplayReferences('service');
    this.changeDetector.markForCheck();
  }

  /**
   * Writes each row's record id back into its search field, so a field shown before the records
   * loaded displays the record's name instead of its id.
   */
  private redisplayReferences(ref: string): void {
    for (const field of this.editor.fields) {
      if (field.kind !== 'rows') continue;
      const columns = field.columns.filter((c) => c.kind === 'ref' && c.ref === ref);
      for (const row of this.rowsArray(field).controls) {
        for (const column of columns) {
          const control = row.get(column.name);
          control?.setValue(control.value, { emitEvent: false });
        }
      }
    }
  }

  /**
   * Records a row's reference can name that match the text typed in its search field, split into
   * those the viewer gets and those it does not (with a warning), each sorted by name.
   */
  searchTargets(ref: string, typed: unknown): { sent: ReferenceTarget[]; notSent: ReferenceTarget[] } {
    const text = typeof typed === 'string' ? typed.trim().toLowerCase() : '';
    const matches = (this.targets[ref] ?? []).filter((t) => t.name.toLowerCase().includes(text));
    return { sent: matches.filter((t) => !t.warning), notSent: matches.filter((t) => t.warning) };
  }

  /** Shows a picked record by its name; a record not loaded (yet) by its id. */
  displayTarget(ref: string): (value: unknown) => string {
    return (value) => typeof value === 'number'
      ? this.targets[ref]?.find((t) => t.id === value)?.name ?? `#${value}`
      : String(value ?? '');
  }

  /** The warning of the record a row's reference names, if any. */
  targetWarning(ref: string, stored: unknown): string | undefined {
    return typeof stored === 'number' ? this.targets[ref]?.find((t) => t.id === stored)?.warning : undefined;
  }

  /** A record picked for a row: an empty first text column takes its name. */
  picked(field: Extract<OptionField, { kind: 'rows' }>, row: FormGroup, event: MatAutocompleteSelectedEvent, ref: string): void {
    const name = field.columns.find((c) => c.kind === 'text');
    const control = name ? row.get(name.name) : null;
    const target = this.targets[ref]?.find((t) => t.id === event.option.value);
    if (control && target && !String(control.value ?? '').trim()) {
      control.setValue(target.name);
    }
  }

  /** The rows of a `rows` field, as a form array, for the template. */
  rowsArray(field: OptionField): FormArray<FormGroup> {
    return this.form.get(field.name) as FormArray<FormGroup>;
  }

  /** Group texts already used, matching what is typed, in the order they first appear. */
  groupNames(field: Extract<OptionField, { kind: 'rows' }>, typed: unknown): string[] {
    const text = typeof typed === 'string' ? typed.trim().toLowerCase() : '';
    const names = this.rowsArray(field).controls
      .map((row) => String(row.get(field.groupBy.name)?.value ?? '').trim())
      .filter((name) => name !== '' && name.toLowerCase().includes(text));
    return [...new Set(names)].filter((name) => name.toLowerCase() !== text);
  }

  addRow(field: Extract<OptionField, { kind: 'rows' }>): void {
    const rows = this.rowsArray(field);
    rows.push(rowControl(field));
    rows.markAsDirty();
  }

  removeRow(field: OptionField, index: number): void {
    const rows = this.rowsArray(field);
    rows.removeAt(index);
    rows.markAsDirty();
  }

  /** Moves a dragged row; the stored order, and the order of groups, follow the table. */
  moveRow(field: OptionField, event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) {
      return;
    }
    const rows = this.rowsArray(field);
    const row = rows.at(event.previousIndex);
    rows.removeAt(event.previousIndex, { emitEvent: false });
    rows.insert(event.currentIndex, row);
    rows.markAsDirty();
  }

  /** The records a reference can name, with the stored one first when it is not among them. */
  referenceTargets(field: OptionField, ref: string): ReferenceTarget[] {
    const targets = this.targets[ref] ?? [];
    const stored = this.form.get([field.name, 'id'])?.value as number | null;
    return stored == null || targets.some((t) => t.id === stored) ? targets : [{ id: stored, name: `#${stored}` }, ...targets];
  }

  remove(entry: NotSentRow): void {
    this.editor.remove(entry);
    this.form.markAsDirty();
  }

  label(field: { name: string; option: OptionSchema }): string {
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

/** Why the viewer would not get a suggested service, as a target warning. */
function serviceWarning(service: { isProxied?: boolean; blocked?: boolean }): { warning?: string } {
  if (service.blocked) {
    return { warning: 'entity.task.option.wmsSuggestions.service.blocked' };
  }
  if (service.isProxied) {
    return { warning: 'entity.task.option.wmsSuggestions.service.proxied' };
  }
  return {};
}
