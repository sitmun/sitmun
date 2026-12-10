import { Injectable } from '@angular/core';

import type { AppCfg } from '@api/model/app-cfg';

import { SitnaApiService } from '../../services/sitna-api.service';
import type { Meld, MeldJoinPoint } from '../../types/meld.types';
import { ControlHandlerBase } from '../control-handler-base';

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
 * Handler for the native SITNA WFSEdit control.
 * Allows users to edit WFS layer features (create, modify, delete).
 *
 * Control Type: sitna.WFSEdit
 * Patches: WFSEdit.addLayer and WFSEdit.render (the layer list holds only loaded layers the
 * profile marks editable), WFSEdit.setLayer and WorkLayerManager.addItemTool (no edit of any
 * other layer)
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

  constructor(sitnaApi: SitnaApiService) {
    super(sitnaApi);
  }

  override async loadPatches(context: AppCfg): Promise<void> {
    this.access = WFSEditAccess.from(context);
    this.withTC((TC) => {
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
