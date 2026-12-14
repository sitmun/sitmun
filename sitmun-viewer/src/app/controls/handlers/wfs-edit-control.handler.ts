import { Injectable } from '@angular/core';

import type { AppCfg, FeatureInfoField } from '@api/model/app-cfg';

import { SitnaApiService } from '../../services/sitna-api.service';
import type { Meld, MeldJoinPoint } from '../../types/meld.types';
import { ControlHandlerBase } from '../control-handler-base';
import { localName } from './feature-info-fields';

declare function require(module: string): unknown;
const meld = require('meld') as Meld;

const CONTROL = 'sitna.WFSEdit';

/** Profile layer id of a SITNA layer, or of the WMS layer an editing WFS layer stands for. */
export function profileLayerIdOf(layer: any): string | undefined {
  return (
    layer?.options?.profileLayerId ?? layer?.wmsLayer?.options?.profileLayerId
  );
}

/**
 * Write access as the profile sends it: only profile layers it marks editable. The proxy refuses a
 * Transaction without it, so this only keeps the viewer from offering an edit the proxy would
 * refuse. Layers outside the profile (user uploads, external services) are not offered.
 */
export class WFSEditAccess {
  constructor(private readonly editable: ReadonlySet<string>) {}

  static from(context: AppCfg): WFSEditAccess {
    return new WFSEditAccess(
      new Set((context.layers ?? []).filter((l) => l.editable).map((l) => l.id))
    );
  }

  allows(layer: any): boolean {
    const id = profileLayerIdOf(layer);
    return id !== undefined && this.editable.has(id);
  }
}

/**
 * The edit form rows of a WFS layer: its schema's fields, without the GML properties a feature
 * read from GML carries (gml:boundedBy), and none removable. A WFS Update names only the
 * properties it sets, so a removed field would change nothing on the server.
 */
export function wfsFormAttributes(attributes: any[]): any[] {
  return attributes
    .filter((attribute) => !String(attribute?.name).startsWith('gml:'))
    .map((attribute) => ({ ...attribute, optional: false }));
}

/**
 * The edit form rows of a layer with field settings: fields with show or edit, in the profile's
 * order; a field without edit is read only, and left out when the feature has no value for it, as
 * a new feature has none. Undefined when the layer lists no fields.
 */
export function editFormAttributes(
  attributes: any[],
  fields: FeatureInfoField[] | null | undefined
): any[] | undefined {
  if (!fields?.length) {
    return undefined;
  }
  const byName = new Map(attributes.map((a) => [localName(String(a?.name)), a]));
  return fields
    .filter((field) => field.show === true || field.edit === true)
    .flatMap((field) => {
      const attribute = byName.get(field.name);
      if (!attribute) {
        return [];
      }
      if (field.edit === true) {
        return [attribute];
      }
      return attribute.value === undefined || attribute.value === null || attribute.value === ''
        ? []
        : [{ ...attribute, readOnly: true, optional: false }];
    });
}

/**
 * Handler for the native SITNA WFSEdit control.
 * Allows users to edit WFS layer features (create, modify, delete).
 *
 * Control Type: sitna.WFSEdit
 * Patches: WFSEdit.addLayer and WFSEdit.render (the layer list holds only loaded layers the
 * profile marks editable), WFSEdit.setLayer and WorkLayerManager.addItemTool (no edit of any
 * other layer), AttributesEdit.renderData (the form follows the layer's field settings)
 * Configuration: div + optional parameters
 *
 * Supported options (from SITNA 4.8):
 * - div?: HTMLElement | string - Element to create the control in
 * - downloadElevation?: ElevationOptions | boolean - Enable elevation download (default: false)
 * - highlightChanges?: boolean - Highlight modified features (default: true)
 * - showOriginalFeatures?: boolean - Show original features alongside modified (default: false)
 * - snapping?: boolean - Enable vertex snapping during editing (default: true)
 * - styles?: StyleOptions - Style options for edited features by geometry type
 */
@Injectable({
  providedIn: 'root'
})
export class WFSEditControlHandler extends ControlHandlerBase {
  readonly controlIdentifier = CONTROL;
  readonly sitnaConfigKey = 'WFSEdit';
  readonly requiredPatches = undefined;

  private access = new WFSEditAccess(new Set());
  private fields = new Map<string, FeatureInfoField[]>();

  constructor(sitnaApi: SitnaApiService) {
    super(sitnaApi);
  }

  override async loadPatches(context: AppCfg): Promise<void> {
    this.access = WFSEditAccess.from(context);
    this.fields = new Map(
      (context.layers ?? [])
        .filter((layer) => layer.featureInfoFields?.length)
        .map((layer) => [layer.id, layer.featureInfoFields!])
    );
    this.withTC((TC) => {
      this.patchAttributesForm(TC?.control?.AttributesEdit?.prototype, TC?.Consts?.layerType?.WFS);
      const wfsEdit = TC?.control?.WFSEdit?.prototype;
      this.patchAddLayer(wfsEdit);
      this.patchRender(wfsEdit);
      this.patchSetLayer(wfsEdit);
      // SITNA names the edit toggle `${WFSEdit CLASS}-btn-edit`.
      this.patchItemTools(
        TC?.control?.WorkLayerManager?.prototype,
        `${wfsEdit?.CLASS}-btn-edit`,
        TC?.Consts?.classes?.HIDDEN
      );
    });
  }

  /**
   * Filters the edit form rows of a WFS layer at render: SITNA merges the feature's own keys into
   * the form, prefixed and with the GML envelope. The proxy refuses a Transaction that breaks the
   * field settings; this keeps the form from offering one.
   */
  private patchAttributesForm(proto: any, wfsType: string | undefined): void {
    if (!proto?.renderData || proto.__sitmunWfsEditFields) {
      return;
    }
    const fieldsOf = (control: any) => {
      const id = profileLayerIdOf(control?.feature?.layer);
      return id === undefined ? undefined : this.fields.get(id);
    };
    const advice = meld.around(proto, 'renderData', function (jp: MeldJoinPoint) {
      const control = jp.target as any;
      const [data, callback] = jp.args as [any, (() => void) | undefined];
      if (control?.feature?.layer?.type !== wfsType || !Array.isArray(data?.value)) {
        return jp.proceed();
      }
      const fields = fieldsOf(control);
      const attributes = wfsFormAttributes(data.value);
      const value = editFormAttributes(attributes, fields) ?? attributes;
      const labels = new Map((fields ?? []).map((field) => [field.name, field.label]));
      return jp.proceedApply([
        { ...data, value, sealed: true },
        function (this: unknown) {
          control
            .querySelectorAll?.('tr[data-attribute-name]')
            .forEach((row: HTMLElement) => {
              const name = localName(row.dataset['attributeName'] ?? '');
              const header = row.querySelector(':scope > th');
              if (header) {
                header.textContent = labels.get(name) || name;
              }
            });
          return callback?.apply(this);
        }
      ]);
    });
    proto.__sitmunWfsEditFields = true;
    this.patchManager.add(() => {
      advice.remove();
      delete proto.__sitmunWfsEditFields;
    });
  }

  private patchAddLayer(proto: any): void {
    if (!proto?.addLayer || proto.__sitmunWfsEditAddLayer) {
      return;
    }
    const access = () => this.access;
    const advice = meld.around(proto, 'addLayer', function (jp: MeldJoinPoint) {
      const [layer] = jp.args as [any];
      return access().allows(layer) ? jp.proceed() : undefined;
    });
    proto.__sitmunWfsEditAddLayer = true;
    this.patchManager.add(() => {
      advice.remove();
      delete proto.__sitmunWfsEditAddLayer;
    });
  }

  /** render lists every WFS work layer itself, without addLayer. */
  private patchRender(proto: any): void {
    if (!proto?.render || proto.__sitmunWfsEditRender) {
      return;
    }
    const access = () => this.access;
    const advice = meld.around(proto, 'render', function (jp: MeldJoinPoint) {
      const control = jp.target as any;
      return Promise.resolve(jp.proceed()).then((result) => {
        control.div
          ?.querySelectorAll?.(`.${control.CLASS}-layer-sel option[value]`)
          .forEach((option: HTMLOptionElement) => {
            const layer = option.value && control.map?.getLayer?.(option.value);
            if (layer && !access().allows(layer)) {
              option.remove();
            }
          });
        return result;
      });
    });
    proto.__sitmunWfsEditRender = true;
    this.patchManager.add(() => {
      advice.remove();
      delete proto.__sitmunWfsEditRender;
    });
  }

  private patchSetLayer(proto: any): void {
    if (!proto?.setLayer || proto.__sitmunWfsEditSetLayer) {
      return;
    }
    const access = () => this.access;
    const advice = meld.around(proto, 'setLayer', function (jp: MeldJoinPoint) {
      const control = jp.target as any;
      const [layer] = jp.args as [any];
      const resolved =
        typeof layer === 'string' ? control.map?.getLayer?.(layer) : layer;
      return resolved && !access().allows(resolved)
        ? jp.proceedApply([null])
        : jp.proceed();
    });
    proto.__sitmunWfsEditSetLayer = true;
    this.patchManager.add(() => {
      advice.remove();
      delete proto.__sitmunWfsEditSetLayer;
    });
  }

  private patchItemTools(
    proto: any,
    editToggleClass: string,
    hiddenClass: string | undefined
  ): void {
    if (!proto?.addItemTool || !hiddenClass || proto.__sitmunWfsEditItemTool) {
      return;
    }
    const access = () => this.access;
    const advice = meld.around(
      proto,
      'addItemTool',
      function (jp: MeldJoinPoint) {
        const wlm = jp.target as any;
        const [tool] = jp.args as [any];
        const render = tool?.renderFn;
        if (typeof render !== 'function') {
          return jp.proceed();
        }
        const wrapped = {
          ...tool,
          renderFn: function (this: any, container: any, layerId: string) {
            const element = render.call(this, container, layerId);
            if (
              element?.classList?.contains(editToggleClass) &&
              !access().allows(wlm.map?.getLayer?.(layerId))
            ) {
              element.classList.add(hiddenClass);
            }
            return element;
          }
        };
        return jp.proceedApply([wrapped]);
      }
    );
    proto.__sitmunWfsEditItemTool = true;
    this.patchManager.add(() => {
      advice.remove();
      delete proto.__sitmunWfsEditItemTool;
    });
  }
}
