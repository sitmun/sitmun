import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnInit } from '@angular/core';
import { FormArray, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';

import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';

import { CartographyProjection } from '@app/domain/cartography/models/cartography.model';
import { CartographyService } from '@app/domain/cartography/services/cartography.service';
import { ServiceService } from '@app/domain/service/services/service.service';
import { SearchTypeCheckReport, SearchTypeCheckResult, SearchTypeCheckService } from '@app/domain/task/services/search-type-check.service';
import { checkValue, OptionSchema } from '@app/domain/task/ui-options/task-ui-options';
import {
  Choice,
  ItemField,
  NotSentRow,
  OptionField,
  SearchTypeSettings,
  SearchTypeState,
  showsDefault,
  UiOptionsEditor
} from '@app/domain/task/ui-options/task-ui-options-editor';
import { addListItem, OptionErrorStateMatcher, rowControl } from '@app/domain/task/ui-options/task-ui-options-form';
import { MaterialModule } from '@app/material-module';

import { SearchTypeDialogComponent, SearchTypeDialogData, SearchTypeLayer } from './search-type-dialog/search-type-dialog.component';

const GENERIC_ERROR = 'entity.task.option.error';
const VIEWER_DEFAULT = 'entity.task.option.viewerDefault';
const DEFAULT_CHOICE = 'entity.task.option.defaultChoice';
const YES = 'entity.task.option.yes';
const NO = 'entity.task.option.no';
const BASE_LAYER = 'entity.task.option.threedBaseLayer';
/** Service types SITNA draws as a 3D basemap. */
const RASTER_TYPES = ['WMS', 'WMTS'];
const SEARCH = 'entity.task.option.search';

type SearchTypeField = Extract<OptionField, { kind: 'searchType' }>;
type SearchTypesField = Extract<OptionField, { kind: 'searchTypes' }>;
/** A search type row's state: not set (no row), off (`false`), or on with its settings. */
export type SearchTypeChoice = 'notSet' | 'off' | 'on';

/** A record a SITMUN reference with an id can name. */
export interface ReferenceTarget {
  id: number;
  name: string;
  /** Translation key of a warning shown when this record is chosen. */
  warning?: string;
  /** Tells apart records with the same name, such as the service of a layer. */
  detail?: string;
}

/**
 * Fields generated from a UI control's options schema. The task form owns `form` (its `options`
 * group, built by buildOptionsForm) and `editor`, which turns the values into stored rows.
 */
@Component({
  selector: 'app-task-ui-options',
  standalone: true,
  imports: [ReactiveFormsModule, MaterialModule, TranslatePipe, NgTemplateOutlet],
  templateUrl: './task-ui-options.component.html',
  styleUrls: ['./task-ui-options.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class TaskUiOptionsComponent implements OnInit {
  @Input({ required: true }) editor!: UiOptionsEditor;
  @Input({ required: true }) form!: FormGroup;
  /** The task's id, to check its search types as one of its roles; none for a task not saved yet. */
  @Input() taskId: number | null = null;

  readonly matcher = new OptionErrorStateMatcher();
  /** A search field shows its error once left, not while the user types a search. */
  readonly searchMatcher: ErrorStateMatcher = {
    isErrorState: (control, form) => !!(control && control.invalid && (control.touched || form?.submitted))
  };
  readonly booleans = [true, false];

  /** Records each reference kind offers, by kind; loaded when a field needs them. */
  readonly targets: Record<string, ReferenceTarget[]> = {};
  /** Ids of the records that exist and cannot be named, such as a WFS service, by reference kind. */
  private readonly unsuitable: Record<string, Set<number>> = {};
  /** Projections the service of each WMS or WMTS layer declares, by layer id. */
  private readonly layerProjections = new Map<number, string[] | null | undefined>();
  /** WFS layers a search type can search; loaded when the control has search types. */
  searchLayers: SearchTypeLayer[] = [];
  readonly searchChoices: SearchTypeChoice[] = ['notSet', 'off', 'on'];
  readonly search = SEARCH;
  /** Whether the viewer gets each search type, by table key; filled after each change. */
  searchChecks: Record<string, SearchTypeCheckResult> = {};
  private checkRun = 0;

  constructor(
    private readonly translate: TranslateService,
    private readonly serviceService: ServiceService,
    private readonly cartographyService: CartographyService,
    private readonly changeDetector: ChangeDetectorRef,
    private readonly dialog: MatDialog,
    private readonly searchTypeCheck: SearchTypeCheckService
  ) {}

  ngOnInit(): void {
    if (this.editor.fields.some((field) => field.kind === 'rows' && field.columns.some((c) => c.kind === 'ref' && c.ref === 'service'))) {
      void this.loadServices();
    }
    if (this.editor.fields.some((field) => field.kind === 'ref' && field.ref === 'layer')) {
      void this.loadLayers();
    }
    if (this.searchTypesField || this.searchTypeFields.length) {
      void this.loadSearchLayers();
      void this.checkSearchTypes();
    }
  }

  /**
   * WFS layers a search type can search, each with its service's address and the feature type it
   * names, to load the type's fields. A blocked service is offered with a warning: the profile
   * leaves its search types out. A proxied one is offered with a note: the profile leaves out a
   * type the proxy would refuse for the user. The backend refuses a layer of another service type.
   */
  private async loadSearchLayers(): Promise<void> {
    const [layers, services] = await Promise.all([
      firstValueFrom(this.cartographyService.fetchAllProjectionItems(CartographyProjection)),
      firstValueFrom(this.serviceService.fetchAllItems()),
    ]);
    const byId = new Map(services.map((service) => [service.id, service]));
    this.searchLayers = layers
      .filter((layer) => (layer.serviceType ?? '').toUpperCase() === 'WFS')
      .map((layer) => {
        const service = byId.get(layer.serviceId);
        const warning = service?.blocked ? `${SEARCH}.dialog.layer.blocked` : undefined;
        const note = !warning && service?.isProxied ? `${SEARCH}.dialog.layer.proxied` : undefined;
        return {
          id: layer.id, name: layer.name, detail: layer.serviceName, serviceUrl: service?.serviceURL,
          serviceType: layer.serviceType, typeName: layer.layers?.[0], ...(warning ? { warning } : {}), ...(note ? { note } : {})
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    this.editor.nameRecords('layer', layers);
    this.changeDetector.markForCheck();
  }

  /** The first search-type field: the Search types table is drawn in its place. */
  get firstSearchField(): OptionField | undefined {
    return this.editor.fields.find((field) => field.kind === 'searchType' || field.kind === 'searchTypes');
  }

  /** The named search types the table lists: every current name, and a 1.2 name the task stores. */
  get searchTypeFields(): SearchTypeField[] {
    return this.editor.fields.filter((field): field is SearchTypeField =>
      field.kind === 'searchType' && (!field.currentName || this.form.get(field.name)?.value != null));
  }

  get searchTypesField(): SearchTypesField | undefined {
    return this.editor.fields.find((field): field is SearchTypesField => field.kind === 'searchTypes');
  }

  /** The custom search types the task stores, in order. */
  get customSearchTypes(): SearchTypeSettings[] {
    const field = this.searchTypesField;
    const value = field ? this.form.get(field.name)?.value : undefined;
    return Array.isArray(value) ? value : [];
  }

  searchTypeChoice(field: SearchTypeField): SearchTypeChoice {
    // A form control holds null for a type that is not set.
    const value = this.form.get(field.name)?.value as SearchTypeState | null;
    return value == null ? 'notSet' : value === false ? 'off' : 'on';
  }

  /** Not set and Off store at once; On opens the dialog, and the type stays as it was if it is cancelled. */
  chooseSearchType(field: SearchTypeField, choice: SearchTypeChoice): void {
    if (choice === 'on') {
      this.editSearchType(field);
      return;
    }
    this.setSearchType(field.name, choice === 'off' ? false : undefined);
  }

  editSearchType(field: SearchTypeField): void {
    const value = this.form.get(field.name)?.value as SearchTypeState;
    this.openSearchTypeDialog({
      title: this.label(field), custom: false, settings: value || {}, layers: this.searchLayers,
      check: (settings) => checkValue(this.editor.schema, field.name, settings),
      checkSearch: this.checkOne(field.name)
    }, (settings) => this.setSearchType(field.name, settings));
  }

  /** Adds a custom type (no index) or edits the one at `index`. */
  editCustomSearchType(index?: number): void {
    const field = this.searchTypesField;
    if (!field) return;
    const types = this.customSearchTypes;
    this.openSearchTypeDialog({
      title: `${SEARCH}.custom`, custom: true, settings: index === undefined ? {} : types[index], layers: this.searchLayers,
      check: (settings) => checkValue(this.editor.schema, field.name, [settings]),
      checkSearch: this.checkOne('custom')
    }, (settings) => this.setSearchType(field.name, index === undefined
      ? [...types, settings]
      : types.map((type, i) => (i === index ? settings : type))));
  }

  removeCustomSearchType(index: number): void {
    const field = this.searchTypesField;
    const left = this.customSearchTypes.filter((_, i) => i !== index);
    if (field) this.setSearchType(field.name, left.length ? left : undefined);
  }

  /**
   * Checks every search type that names a layer, as the backend's default role and territory of the
   * task; named types by name, custom types as `custom-<index>`. A later run replaces an earlier one.
   */
  async checkSearchTypes(): Promise<void> {
    const types: Record<string, SearchTypeSettings> = {};
    for (const field of this.searchTypeFields) {
      const value = this.form.get(field.name)?.value as SearchTypeState | null;
      if (value && typeof value === 'object' && value['layer']) types[field.name] = value;
    }
    this.customSearchTypes.forEach((settings, i) => {
      if (settings['layer']) types[`custom-${i}`] = settings;
    });
    const run = ++this.checkRun;
    if (!Object.keys(types).length) {
      this.searchChecks = {};
      return;
    }
    const report = await this.searchTypeCheck.check(this.taskId, types).catch(() => null);
    if (run !== this.checkRun) return;
    this.searchChecks = report?.types ?? {};
    this.changeDetector.markForCheck();
  }

  /** The dialog's check: one type's settings, as a role and territory the admin may choose. */
  private checkOne(key: string): SearchTypeDialogData['checkSearch'] {
    return (settings, as) => this.searchTypeCheck.check(this.taskId, { [key]: settings }, as)
      .then((report): SearchTypeCheckReport & { result?: SearchTypeCheckResult } => ({ ...report, result: report.types[key] }));
  }

  /** Moves a type stored under its 1.2 name to the option it stands for. */
  renameSearchType(field: SearchTypeField): void {
    this.editor.rename(field.name);
    for (const name of [field.name, field.currentName!]) {
      this.form.get(name)?.setValue(this.editor.values[name], { emitEvent: false });
    }
    this.form.markAsDirty();
    void this.checkSearchTypes();
  }

  canRenameSearchType(field: SearchTypeField): boolean {
    return this.editor.canRename(field.name);
  }

  /** The layer a search type searches, by name; a WFS address typed in its settings; else nothing. */
  searchTypeLayer(settings: unknown): string {
    if (!settings || typeof settings !== 'object') return '';
    const { layer, url } = settings as { layer?: { id?: unknown; name?: unknown }; url?: unknown };
    if (layer && typeof layer.id === 'number') {
      return recordLabel(this.searchLayers, this.editor.recordName('layer', layer.id), layer.id);
    }
    return typeof url === 'string' ? url : '';
  }

  /** The custom type's pattern, which tells custom types apart. */
  customSearchTypeName(settings: SearchTypeSettings): string {
    return typeof settings['parserPattern'] === 'string' ? settings['parserPattern'] : '';
  }

  private openSearchTypeDialog(data: SearchTypeDialogData, done: (settings: SearchTypeSettings) => void): void {
    this.dialog.open<SearchTypeDialogComponent, SearchTypeDialogData, SearchTypeSettings>(SearchTypeDialogComponent, { data, maxWidth: '90vw' })
      .afterClosed().subscribe((settings) => {
        if (settings) done(settings);
        this.changeDetector.markForCheck();
      });
  }

  private setSearchType(name: string, value: unknown): void {
    const control = this.form.get(name);
    control?.setValue(value);
    control?.markAsDirty();
    this.form.markAsDirty();
    void this.checkSearchTypes();
  }

  /**
   * WMS and WMTS layers a layer reference can name (the 3D basemap, the overview map layer), each
   * with its service's name. SITNA draws either as a raster layer, and neither a WFS nor a vector
   * layer; see layerWarning for the 3D basemap's projection check.
   */
  private async loadLayers(): Promise<void> {
    const [layers, services] = await Promise.all([
      firstValueFrom(this.cartographyService.fetchAllProjectionItems(CartographyProjection)),
      firstValueFrom(this.serviceService.fetchAllItems()),
    ]);
    const projections = new Map(services.map((service) => [service.id, service.supportedSRS]));
    const [raster, other] = split(layers, (layer) => RASTER_TYPES.includes((layer.serviceType ?? '').toUpperCase()));
    this.unsuitable['layer'] = new Set(other.map((layer) => layer.id));
    raster.forEach((layer) => this.layerProjections.set(layer.id, projections.get(layer.serviceId)));
    this.targets['layer'] = raster
      .map((layer) => ({ id: layer.id, name: layer.name, detail: layer.serviceName }))
      .sort((a, b) => a.name.localeCompare(b.name));
    this.editor.nameRecords('layer', layers);
    this.redisplayReferences('layer');
    this.changeDetector.markForCheck();
  }

  /**
   * WMS services a dataLoader suggestion can name. The backend refuses another service on save. A proxied
   * or blocked service is not sent to the viewer, so choosing one warns; it is not refused, as
   * either can be turned off later.
   */
  private async loadServices(): Promise<void> {
    const services = await firstValueFrom(this.serviceService.fetchAllItems());
    const [wms, other] = split(services, (service) => (service.type ?? '').toUpperCase() === 'WMS');
    this.unsuitable['service'] = new Set(other.map((service) => service.id));
    this.targets['service'] = wms
      .map((service) => ({
        id: service.id,
        name: service.name,
        ...serviceWarning(service),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    this.editor.nameRecords('service', services);
    this.redisplayReferences('service');
    this.changeDetector.markForCheck();
  }

  /**
   * Writes each record id back into its search field, so a field shown before the records loaded
   * displays the record's name instead of its id.
   */
  private redisplayReferences(ref: string): void {
    for (const field of this.editor.fields) {
      if (field.kind === 'ref' && field.ref === ref) {
        const control = this.form.get(field.name);
        control?.setValue(control.value, { emitEvent: false });
      }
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
    const matches = this.matchingTargets(ref, typed);
    return { sent: matches.filter((t) => !t.warning), notSent: matches.filter((t) => t.warning) };
  }

  /** Records a reference can name that match the text typed in its search field, by name. */
  matchingTargets(ref: string, typed: unknown): ReferenceTarget[] {
    const text = typeof typed === 'string' ? typed.trim().toLowerCase() : '';
    return (this.targets[ref] ?? []).filter((t) => t.name.toLowerCase().includes(text));
  }

  /**
   * Shows a picked record by its name; one not loaded, yet or any more, by the name its stored row
   * carries, else by its id.
   */
  displayTarget(ref: string): (value: unknown) => string {
    return (value) => typeof value === 'number'
      ? recordLabel(this.targets[ref], this.editor.recordName(ref, value), value)
      : String(value ?? '');
  }

  /**
   * The warning of the record a reference names: the record's own, `<title>.unsuitable` when the
   * record exists and cannot be named, or `<title>.missing` when it no longer exists.
   */
  referenceWarning(field: { ref: string; option: OptionSchema; name: string }, stored: unknown): string | undefined {
    const label = this.label(field);
    const warning = recordWarning(this.targets[field.ref], stored, `${label}.missing`,
      { ids: this.unsuitable[field.ref] ?? new Set(), warning: `${label}.unsuitable` });
    // The 3D view draws in EPSG:4326; the overview map draws in the map's own projection.
    if (!warning && label === BASE_LAYER && typeof stored === 'number' && this.layerProjections.has(stored)) {
      return geographicWarning(this.layerProjections.get(stored));
    }
    return warning;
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

  /** The name of a value of an enum column: `<title>.<value>` when translated, else the value. */
  columnValueLabel(column: { name: string; option: OptionSchema }, value: unknown): string {
    const key = `${this.label(column)}.${String(value)}`;
    const text = this.translate.instant(key);
    return text === key ? String(value) : text;
  }

  removeRow(field: OptionField, index: number): void {
    const rows = this.rowsArray(field);
    rows.removeAt(index);
    rows.markAsDirty();
  }

  /** The items of a `list` field at `path` in the form, for the template. */
  listItems(path: string[]): FormArray<FormGroup> {
    return this.form.get(path) as FormArray<FormGroup>;
  }

  /** Adds an empty item; `branch` names the oneOf branch the list belongs to, if any. */
  addItem(items: FormArray<FormGroup>, field: Extract<OptionField, { kind: 'list' }>, branch?: string): void {
    addListItem(items, field, {}, branch);
    items.markAsDirty();
  }

  removeItem(items: FormArray<FormGroup>, index: number): void {
    items.removeAt(index);
    items.markAsDirty();
  }

  /** Moves a dragged item; the stored order follows the table. */
  moveItem(items: FormArray<FormGroup>, event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) {
      return;
    }
    const item = items.at(event.previousIndex);
    items.removeAt(event.previousIndex, { emitEvent: false });
    items.insert(event.currentIndex, item);
    items.markAsDirty();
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

  /**
   * The hint of a group or a list that tells the option's schema `default`, the value the viewer
   * uses when the task stores none, under the names of its fields; null when the fields cannot
   * show that default as a value, as with the selection modes.
   */
  defaultHint(field: OptionField): string | null {
    if (!showsDefault(field)) {
      return null;
    }
    const value = field.option.default;
    const text = field.kind === 'list'
      ? (value as Record<string, unknown>[]).map((item) => this.fieldsText(field.columns, item)).join('; ')
      : field.kind === 'group' ? this.fieldsText(field.fields, value as Record<string, unknown>) : this.defaultText(value);
    return this.translate.instant(VIEWER_DEFAULT, { value: text });
  }

  /** The set values of an object, each after its field's label. */
  private fieldsText(fields: (OptionField | ItemField)[], value: Record<string, unknown>): string {
    return fields
      .filter((field) => value[field.name] !== undefined)
      .map((field) => {
        const sub = value[field.name];
        const text = field.kind === 'enum' ? this.columnValueLabel(field, sub) : this.defaultText(sub);
        return `${this.translate.instant(this.label(field))}: ${text}`;
      })
      .join(', ');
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

/** A record's current name, else the label stored with its id, else `#id`. */
export function recordLabel(targets: ReferenceTarget[] | undefined, stored: string | undefined, id: number): string {
  return targets?.find((t) => t.id === id)?.name ?? stored ?? `#${id}`;
}

/**
 * The warning of the record with id `stored`: its own when it is among the loaded `targets`; else
 * that of `others` when the record is one of those, which exist and cannot be named; else
 * `missing`, as when the record was deleted. Undefined before the records load and for typed text.
 */
export function recordWarning(
  targets: ReferenceTarget[] | undefined,
  stored: unknown,
  missing: string,
  others?: { ids: Set<number>; warning: string },
): string | undefined {
  if (!targets || typeof stored !== 'number') {
    return undefined;
  }
  const target = targets.find((t) => t.id === stored);
  if (target) {
    return target.warning;
  }
  return others?.ids.has(stored) ? others.warning : missing;
}

/** The items that pass a test, and the rest. */
function split<T>(items: T[], test: (item: T) => boolean): [T[], T[]] {
  return [items.filter(test), items.filter((item) => !test(item))];
}

/**
 * Why a layer of a service with these declared projections may not draw as the 3D basemap: they
 * leave out EPSG:4326, or there are none to check. Undefined when the service declares it.
 */
export function geographicWarning(supportedSRS: string[] | null | undefined): string | undefined {
  if (!supportedSRS?.length) {
    return `${BASE_LAYER}.unknownProjections`;
  }
  const geographic = supportedSRS.some((srs) => /^(EPSG:4326|CRS:84)$/i.test(srs.trim()));
  return geographic ? undefined : `${BASE_LAYER}.notGeographic`;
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
