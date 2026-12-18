import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

import { TranslatePipe } from '@ngx-translate/core';

import { FeatureTypeFieldsService } from '@app/components/layers/layers-form/feature-type-fields.service';
import {
  fieldRow,
  SearchTypeForm,
  searchTypeForm,
  SearchTypeFormProblem,
  searchTypeSettings,
  withLayerFields
} from '@app/domain/task/ui-options/search-type-settings';
import { SearchTypeSettings } from '@app/domain/task/ui-options/task-ui-options-editor';
import { MaterialModule } from '@app/material-module';

import { LayerShownFieldsService } from './layer-shown-fields.service';

/** A WFS layer a search type can search, with what is needed to load its fields. */
export interface SearchTypeLayer {
  id: number;
  name: string;
  /** The layer's service, to tell apart layers with the same name. */
  detail?: string;
  /** Translation key of a warning shown with the layer, as for a blocked service. */
  warning?: string;
  /** Translation key of a note shown with the layer, as for a proxied service; `<key>.short` in the list. */
  note?: string;
  serviceUrl?: string;
  serviceType?: string;
  /** The feature type the layer names, as saved (`prefix:name`). */
  typeName?: string;
}

export interface SearchTypeDialogData {
  /** Translation key of the type's name, or the custom type's. */
  title: string;
  custom: boolean;
  settings: SearchTypeSettings;
  layers: SearchTypeLayer[];
  /** Why settings fail the option's schema, or null. */
  check: (settings: SearchTypeSettings) => string | null;
}

const KEY = 'entity.task.option.search.dialog';

/**
 * Edits one search type: its WFS layer, the layer's fields it queries, shows and picks by, its
 * suggestion template, header, pattern (custom types) and styles. Settings the form has no field
 * for stay in Other settings. Closes with the new settings, or with nothing when cancelled.
 */
@Component({
  selector: 'app-search-type-dialog',
  standalone: true,
  imports: [FormsModule, MaterialModule, TranslatePipe],
  templateUrl: './search-type-dialog.component.html',
  styleUrls: ['./search-type-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class SearchTypeDialogComponent {
  readonly data = inject<SearchTypeDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<SearchTypeDialogComponent, SearchTypeSettings>);
  private readonly featureTypeFields = inject(FeatureTypeFieldsService);
  private readonly shownFields = inject(LayerShownFieldsService);
  private readonly changeDetector = inject(ChangeDetectorRef);

  readonly form: SearchTypeForm = searchTypeForm(this.data.settings, this.data.custom);
  readonly key = KEY;
  layerId: number | null = this.form.layer?.id ?? null;
  newField = '';
  loading = false;
  /** Translation key of why the layer's fields did not load. */
  fieldsMessage: string | null = null;
  /** Translation key of a note on the fields offered, as when the layer offers only those marked Show. */
  fieldsNote: string | null = null;

  constructor() {
    if (this.layerId !== null) {
      void this.loadFields();
    }
  }

  get layer(): SearchTypeLayer | undefined {
    return this.data.layers.find((layer) => layer.id === this.layerId);
  }

  /** The stored layer's name when the layer is not among those offered, as when it was deleted. */
  get missingLayer(): string | null {
    return this.layerId !== null && !this.layer ? this.form.layer?.name ?? `#${this.layerId}` : null;
  }

  layerChanged(): void {
    const layer = this.layer;
    this.form.layer = layer ? { id: layer.id, name: layer.name } : null;
    void this.loadFields();
  }

  /**
   * Offers the fields of the chosen layer's feature type, after those already listed. On a layer
   * with field settings, only the fields marked Show: the proxy refuses a search naming another.
   */
  async loadFields(): Promise<void> {
    const layer = this.layer;
    this.fieldsMessage = null;
    this.fieldsNote = null;
    if (!layer?.typeName) {
      return;
    }
    this.loading = true;
    this.changeDetector.markForCheck();
    try {
      const [resolved, shown] = await Promise.all([
        this.featureTypeFields.describe(layer.serviceUrl, layer.serviceType, layer.typeName),
        this.shownFields.shown(layer.id).catch(() => null)
      ]);
      const names = shown ? (resolved?.names ?? []).filter((name) => shown.includes(name)) : resolved?.names;
      if (shown) {
        this.fieldsNote = `${KEY}.fieldsShownOnly`;
      }
      if (names?.length) {
        this.form.fields = withLayerFields(this.form.fields, names);
      } else {
        this.fieldsMessage = `${KEY}.fieldsFailed`;
      }
    } finally {
      this.loading = false;
      this.changeDetector.markForCheck();
    }
  }

  addField(): void {
    const name = this.newField.trim();
    if (name && !this.form.fields.some((row) => row.name === name)) {
      this.form.fields = [...this.form.fields, fieldRow(name)];
    }
    this.newField = '';
  }

  /** The settings to store, or why they cannot be stored: a form problem or the schema's check. */
  get result(): { settings: SearchTypeSettings } | { problem: SearchTypeFormProblem } | { schema: string } {
    const built = searchTypeSettings(this.form, this.data.custom);
    if ('problem' in built) {
      return built;
    }
    const error = this.data.check(built.settings);
    return error ? { schema: error } : built;
  }

  get problem(): string | null {
    const result = this.result;
    if ('problem' in result) return `${KEY}.problem.${result.problem}`;
    if ('schema' in result) return `${KEY}.problem.schema`;
    return null;
  }

  save(): void {
    const result = this.result;
    if ('settings' in result) {
      this.dialogRef.close(result.settings);
    }
  }
}
