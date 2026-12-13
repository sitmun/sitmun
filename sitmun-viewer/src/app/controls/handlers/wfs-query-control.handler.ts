import { Injectable } from '@angular/core';

import type { AppCfg, AppTasks, FeatureInfoField } from '@api/model/app-cfg';

import { SitnaApiService } from '../../services/sitna-api.service';
import type { Meld, MeldJoinPoint } from '../../types/meld.types';
import { ControlHandlerBase } from '../control-handler-base';
import { SitnaControlConfig } from '../control-handler.interface';
import { localName } from './feature-info-fields';
import { profileLayerIdOf } from './wfs-edit-control.handler';

declare function require(module: string): unknown;
const meld = require('meld') as Meld;

function shownFields(fields: FeatureInfoField[] | null | undefined): FeatureInfoField[] {
  return (fields ?? []).filter((field) => field.show === true && field.format !== 'Geometry');
}

/**
 * The query form's attributes for a layer with field settings: the geometry, then the shown
 * fields in the profile's order. Undefined when the layer lists no fields.
 */
export function queryAttributes(
  attributes: Record<string, any>,
  fields: FeatureInfoField[] | null | undefined
): Record<string, any> | undefined {
  if (!fields?.length) {
    return undefined;
  }
  const entries = Object.entries(attributes);
  const result: Record<string, any> = {};
  entries
    .filter(([, value]) => value?.isGeometry)
    .forEach(([key, value]) => (result[key] = value));
  for (const field of shownFields(fields)) {
    const entry = entries.find(([key]) => localName(key) === field.name);
    if (entry && !entry[1]?.isGeometry) {
      result[entry[0]] = entry[1];
    }
  }
  return result;
}

/**
 * Result rows for a layer with field settings: the service and layer heading keys, then the shown
 * fields named by their labels, in the profile's order. Undefined when the layer lists no fields.
 */
export function resultRows(
  rows: Array<Record<string, unknown>>,
  fields: FeatureInfoField[] | null | undefined
): Array<Record<string, unknown>> | undefined {
  if (!fields?.length) {
    return undefined;
  }
  const shown = shownFields(fields);
  return rows.map((row) => {
    const result: Record<string, unknown> = {};
    const keys = Object.keys(row);
    keys
      .filter((key) => key.startsWith('h3_') || key.startsWith('h4_'))
      .forEach((key) => (result[key] = row[key]));
    for (const field of shown) {
      const key = keys.find((name) => localName(name) === field.name);
      if (key !== undefined) {
        result[field.label || field.name] = row[key];
      }
    }
    return result;
  });
}

/**
 * The field behind each labelled result column, which the patched SITNA reads to align a column
 * by its field's type. Empty when the layer lists no fields.
 */
export function resultColumnFields(
  rows: Array<Record<string, unknown>>,
  fields: FeatureInfoField[] | null | undefined
): Record<string, string> {
  const keys = Object.keys(rows[0] ?? {});
  const columns: Record<string, string> = {};
  for (const field of shownFields(fields)) {
    const key = keys.find((name) => localName(name) === field.name);
    if (key !== undefined) {
      columns[field.label || field.name] = key;
    }
  }
  return columns;
}

/**
 * Handler for the native SITNA WFSQuery control.
 * Enables alphanumeric queries on WFS layers from the workLayerManager control.
 *
 * Control Type: sitna.WFSQuery
 * Patches: WFSQuery.getRenderedHtml (the attribute list follows the layer's field settings) and
 * WFSQuery.showResultsPanel (results show only shown fields, with their labels)
 * Configuration: boolean | WFSQueryOptions
 *
 * Supported options (from SITNA 4.8):
 * - styles?: VectorStyleOptions - Style options for query result geometries
 * - highlightStyles?: VectorStyleOptions - Style options for highlighted geometries
 * - highLightStyles?: VectorStyleOptions - Legacy alias (capital L) for highlightStyles
 *
 * If no parameters are provided, returns boolean true to enable the control.
 * If parameters are provided, returns an options object with the provided properties.
 */
@Injectable({
  providedIn: 'root'
})
export class WFSQueryControlHandler extends ControlHandlerBase {
  readonly controlIdentifier = 'sitna.WFSQuery';
  readonly sitnaConfigKey = 'WFSQuery';
  readonly requiredPatches = undefined;

  private fields = new Map<string, FeatureInfoField[]>();

  constructor(sitnaApi: SitnaApiService) {
    super(sitnaApi);
  }

  override async loadPatches(context: AppCfg): Promise<void> {
    this.fields = new Map(
      (context.layers ?? [])
        .filter((layer) => layer.featureInfoFields?.length)
        .map((layer) => [layer.id, layer.featureInfoFields!])
    );
    this.withTC((TC) => {
      const proto = TC?.control?.WFSQuery?.prototype;
      this.patchForm(proto);
      this.patchResults(proto);
    });
  }

  private fieldsOf(control: any): FeatureInfoField[] | undefined {
    const id = profileLayerIdOf(control?.getCurrentQuery?.()?.layer);
    return id === undefined ? undefined : this.fields.get(id);
  }

  private patchForm(proto: any): void {
    if (!proto?.getRenderedHtml || proto.__sitmunWfsQueryFields) {
      return;
    }
    const fieldsOf = (control: any) => this.fieldsOf(control);
    const advice = meld.around(proto, 'getRenderedHtml', function (jp: MeldJoinPoint) {
      const control = jp.target as any;
      const [templateId, data, callback] = jp.args as [string, any, ((html: string) => void) | undefined];
      if (templateId !== `${control.CLASS}-form` || !data?.attributes) {
        return jp.proceed();
      }
      const fields = fieldsOf(control);
      const attributes = queryAttributes(data.attributes, fields);
      if (!fields || !attributes) {
        return jp.proceed();
      }
      const labels = new Map(fields.map((field) => [field.name, field.label]));
      const relabel = (html: string) => {
        const template = document.createElement('template');
        template.innerHTML = html;
        template.content.querySelectorAll('option[value]').forEach((option) => {
          const label = labels.get(localName((option as HTMLOptionElement).value));
          if (label) {
            option.textContent = label;
          }
        });
        return template.innerHTML;
      };
      return Promise.resolve(
        jp.proceedApply([
        templateId,
        { ...data, attributes },
        callback && ((html: string) => callback(relabel(html)))
      ])
      ).then((html: unknown) => (typeof html === 'string' ? relabel(html) : html));
    });
    proto.__sitmunWfsQueryFields = true;
    this.patchManager.add(() => {
      advice.remove();
      delete proto.__sitmunWfsQueryFields;
    });
  }

  private patchResults(proto: any): void {
    if (!proto?.showResultsPanel || proto.__sitmunWfsQueryResults) {
      return;
    }
    const fieldsOf = (control: any) => this.fieldsOf(control);
    const advice = meld.around(proto, 'showResultsPanel', function (jp: MeldJoinPoint) {
      const [rows, layerName] = jp.args as [Array<Record<string, unknown>>, string];
      const control = jp.target as { resultsColumnFields?: Record<string, string> };
      const fields = fieldsOf(control);
      const shown = Array.isArray(rows) ? resultRows(rows, fields) : undefined;
      control.resultsColumnFields = shown ? resultColumnFields(rows, fields) : undefined;
      return shown ? jp.proceedApply([shown, layerName]) : jp.proceed();
    });
    proto.__sitmunWfsQueryResults = true;
    this.patchManager.add(() => {
      advice.remove();
      delete proto.__sitmunWfsQueryResults;
    });
  }

  /**
   * Build configuration for WFSQuery control.
   * Returns boolean true if no parameters, otherwise returns options object.
   * Supports styles, highlightStyles, and legacy highLightStyles alias.
   */
  override buildConfiguration(
    task: AppTasks,
    _context: AppCfg
  ): SitnaControlConfig | null {
    // If parameters exist, return options object (pass through all keys)
    if (!this.areParametersEmpty(task.parameters)) {
      return this.mergeWithParameters({}, task.parameters);
    }
    // Otherwise return boolean true to enable control
    return true as any;
  }
}
